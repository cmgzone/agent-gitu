use crate::api::gitu::GituApiClient;
use futures_util::StreamExt;
use std::time::Duration;
use tokio::sync::watch;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseFrame {
    pub event: String,
    pub data: String,
}

#[derive(Debug, Default)]
pub struct SseParser {
    byte_buf: Vec<u8>,
    current_event: String,
    data_lines: Vec<String>,
}

impl SseParser {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feeds a chunk of UTF-8 text into the parser and returns any complete SSE frames.
    #[allow(dead_code)]
    pub fn push(&mut self, chunk: &str) -> Vec<SseFrame> {
        self.push_bytes(chunk.as_bytes())
    }

    /// Feeds raw bytes into the parser, preserving multi-byte UTF-8 characters split
    /// across TCP/HTTP chunk boundaries by only decoding complete lines.
    pub fn push_bytes(&mut self, bytes: &[u8]) -> Vec<SseFrame> {
        self.byte_buf.extend_from_slice(bytes);
        let mut frames = Vec::new();

        while let Some(pos) = self.byte_buf.iter().position(|&b| b == b'\n') {
            let mut raw_line: Vec<u8> = self.byte_buf.drain(..=pos).collect();
            raw_line.pop(); // drop '\n'
            if raw_line.last() == Some(&b'\r') {
                raw_line.pop();
            }
            let line = String::from_utf8_lossy(&raw_line);

            if line.is_empty() {
                if !self.data_lines.is_empty() {
                    let event = if self.current_event.is_empty() {
                        "message".to_string()
                    } else {
                        std::mem::take(&mut self.current_event)
                    };
                    let data = self.data_lines.join("\n");
                    self.data_lines.clear();
                    frames.push(SseFrame { event, data });
                } else {
                    self.current_event.clear();
                }
                continue;
            }

            if line.starts_with(':') {
                continue;
            }
            if let Some(rest) = line.strip_prefix("event:") {
                self.current_event = rest.trim().to_string();
            } else if let Some(rest) = line.strip_prefix("data:") {
                let value = rest.strip_prefix(' ').unwrap_or(rest);
                self.data_lines.push(value.to_string());
            }
        }

        frames
    }
}

/// Spawns a resilient SSE background task that reconnects with capped exponential backoff
/// (1s -> 15s) until `cancel_rx` becomes `true`.
pub fn spawn_sse_stream<F>(
    client: GituApiClient,
    path: String,
    cancel_rx: watch::Receiver<bool>,
    on_frame: F,
) -> tokio::task::JoinHandle<()>
where
    F: FnMut(SseFrame) + Send + 'static,
{
    spawn_sse_stream_dynamic(client, move || path.clone(), cancel_rx, on_frame)
}

/// Spawns a resilient SSE background task whose request path is recomputed on every
/// connect/reconnect attempt so streams can resume from their latest cursor.
pub fn spawn_sse_stream_dynamic<P, F>(
    client: GituApiClient,
    path_fn: P,
    mut cancel_rx: watch::Receiver<bool>,
    mut on_frame: F,
) -> tokio::task::JoinHandle<()>
where
    P: Fn() -> String + Send + 'static,
    F: FnMut(SseFrame) + Send + 'static,
{
    tokio::spawn(async move {
        let mut backoff = Duration::from_secs(1);
        let max_backoff = Duration::from_secs(15);

        loop {
            if *cancel_rx.borrow() {
                break;
            }

            let path = path_fn();
            let url = format!("{}{path}", client.base_url());
            let req = client
                .sse_http()
                .get(&url)
                .headers(client.build_auth_headers())
                .header("Accept", "text/event-stream")
                .header("Cache-Control", "no-cache");

            let resp_opt = tokio::select! {
                _ = cancel_rx.changed() => {
                    if *cancel_rx.borrow() { break; }
                    continue;
                }
                res = req.send() => res.ok(),
            };

            if let Some(resp) = resp_opt {
                if resp.status().is_success() {
                    backoff = Duration::from_secs(1);
                    let mut parser = SseParser::new();
                    let mut stream = resp.bytes_stream();
                    loop {
                        tokio::select! {
                            _ = cancel_rx.changed() => {
                                if *cancel_rx.borrow() { return; }
                            }
                            item = stream.next() => {
                                match item {
                                    Some(Ok(bytes)) => {
                                        for frame in parser.push_bytes(&bytes) {
                                            on_frame(frame);
                                        }
                                    }
                                    Some(Err(_)) | None => break,
                                }
                            }
                        }
                    }
                }
            }

            tokio::select! {
                _ = cancel_rx.changed() => {
                    if *cancel_rx.borrow() { break; }
                }
                _ = tokio::time::sleep(backoff) => {}
            }
            backoff = (backoff * 2).min(max_backoff);
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chunked_and_multiline_sse_frames() {
        let mut parser = SseParser::new();
        assert!(parser.push(": keep-alive\n\n").is_empty());
        assert!(parser.push("event: inbox\nda").is_empty());
        let f1 = parser.push("ta: {\"roomId\":\"r1\"}\ndata: line2\n\n");
        assert_eq!(f1.len(), 1);
        assert_eq!(f1[0].event, "inbox");
        assert_eq!(f1[0].data, "{\"roomId\":\"r1\"}\nline2");

        let f2 = parser.push("data: hello\r\n\r\n");
        assert_eq!(f2.len(), 1);
        assert_eq!(f2[0].event, "message");
        assert_eq!(f2[0].data, "hello");
    }

    #[test]
    fn preserves_split_multibyte_utf8_across_chunks() {
        let mut parser = SseParser::new();
        let full = "data: Hello — world 🚀\n\n".as_bytes();
        // Split right inside the em-dash (3-byte UTF-8) and rocket emoji (4-byte UTF-8).
        let em_pos = full.windows(3).position(|w| w == "—".as_bytes()).unwrap();
        let emoji_pos = full.windows(4).position(|w| w == "🚀".as_bytes()).unwrap();

        assert!(parser.push_bytes(&full[..em_pos + 1]).is_empty());
        assert!(parser.push_bytes(&full[em_pos + 1..emoji_pos + 2]).is_empty());
        let frames = parser.push_bytes(&full[emoji_pos + 2..]);
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].data, "Hello — world 🚀");
    }
}
