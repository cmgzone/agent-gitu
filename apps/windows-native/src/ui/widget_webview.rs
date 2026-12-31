use base64::Engine as _;
use crate::api::AppEvent;
use crate::models::TeamWidget;
use eframe::egui;
use serde_json::{json, Value};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use tokio::sync::mpsc;

/// Builds a self-contained HTML document for an interactive `kind="app"` widget,
/// injecting the `window.gitu` SDK bridged over native `window.ipc.postMessage`
/// so interactive HTML/CSS/JS widgets run directly inside the Pikpam desktop app
/// with full authenticated state, data source fetching, and agent action support.
pub fn build_native_widget_app_html(widget: &TeamWidget, is_light: bool) -> String {
    let html_raw = widget
        .data
        .get("html")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let css = widget.data.get("css").and_then(Value::as_str).unwrap_or("");
    let js = widget.data.get("js").and_then(Value::as_str).unwrap_or("");
    let state = widget.data.get("state").cloned().unwrap_or_else(|| json!({}));
    let sources = widget
        .data
        .get("sources")
        .cloned()
        .unwrap_or_else(|| json!([]));

    let config = json!({ "state": state, "sources": sources })
        .to_string()
        .replace('<', "\\u003c");
    let bg_hex = if is_light { "#FFFFFF" } else { "#141416" };
    let fg_hex = if is_light { "#111113" } else { "#F4F5F7" };
    let scheme = if is_light { "light" } else { "dark" };

    let sdk = format!(
        r#"<script>(function(){{
  var config={config},state=config.state||{{}},pending={{}},listeners=[],dataListeners=[],queries={{}},seq=0,loaded=false;
  function sendNative(msg){{
    if(window.ipc && typeof window.ipc.postMessage === 'function'){{
      window.ipc.postMessage(JSON.stringify(msg));
      return true;
    }}
    return false;
  }}
  function rpc(method,payload){{
    return new Promise(function(resolve,reject){{
      var id=String(++seq);
      var timer=setTimeout(function(){{delete pending[id];reject(new Error('Widget request timed out'));}},20000);
      pending[id]={{resolve:resolve,reject:reject,timer:timer}};
      if(!sendNative({{id:id,method:method,payload:payload||{{}}}})){{
        clearTimeout(timer);delete pending[id];
        if(method==='state') resolve(state);
        else reject(new Error('Native widget bridge unavailable'));
      }}
    }});
  }}
  window.__gituWidgetReply=function(id,result,error){{
    var p=pending[String(id)];
    if(!p)return;
    clearTimeout(p.timer);delete pending[String(id)];
    if(error)p.reject(new Error(String(error)));
    else p.resolve(result);
  }};
  window.__gituWidgetPushState=function(nextState){{
    if(nextState && JSON.stringify(state)!==JSON.stringify(nextState)) update(nextState);
  }};
  function snapshot(){{return JSON.parse(JSON.stringify(state||{{}}));}}
  function update(next){{state=next||{{}};listeners.forEach(function(fn){{try{{fn(snapshot());}}catch(_e){{}}}});return snapshot();}}
  var ready=rpc('state',{{}}).then(update).catch(function(){{return snapshot();}}),queue=ready;
  var api={{
    ready:ready,
    getState:snapshot,
    setState:function(patch){{
      queue=queue.catch(function(){{}}).then(function(){{return rpc('saveState',patch||{{}});}}).then(update);
      return queue;
    }},
    onState:function(fn){{
      listeners.push(fn);
      return function(){{listeners=listeners.filter(function(item){{return item!==fn;}});}};
    }},
    fetch:function(name,query){{
      if(query)queries[name]=query;
      return rpc('fetch',{{name:name,params:queries[name]||{{}}}});
    }},
    onData:function(fn){{
      dataListeners.push(fn);
      return function(){{dataListeners=dataListeners.filter(function(item){{return item!==fn;}});}};
    }},
    requestAgent:function(name,input){{
      return rpc('agent',{{name:name,input:input||{{}}}});
    }},
    resize:function(height){{
      return rpc('resize',{{height:height}});
    }}
  }};
  api.refresh=function(name){{
    return api.fetch(name).then(function(data){{
      dataListeners.forEach(function(fn){{try{{fn(name,data,null);}}catch(_e){{}}}});
      return data;
    }}).catch(function(error){{
      dataListeners.forEach(function(fn){{try{{fn(name,null,error);}}catch(_e){{}}}});
      throw error;
    }});
  }};
  Object.defineProperty(window,'gitu',{{value:api}});
  window.addEventListener('DOMContentLoaded',function(){{
    loaded=true;
    (config.sources||[]).forEach(function(source){{
      function refresh(){{if(!document.hidden)api.refresh(source.name).catch(function(){{}});}}
      refresh();
      setInterval(refresh,Math.max(5000,Number(source.refreshMs)||60000));
    }});
  }});
}})();</script>"#
    );

    let base = format!(
        r#"<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{{color-scheme:{scheme};background:{bg_hex};color:{fg_hex}}}body{{margin:0;padding:12px;font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;background:{bg_hex};color:{fg_hex}}}*{{box-sizing:border-box}}</style>{sdk}"#
    );

    let body_doc = if html_raw.is_empty() {
        format!(
            "<!doctype html><html><head>{base}</head><body><p style=\"opacity:0.7\">Empty widget app.</p></body></html>"
        )
    } else if let Some(idx) = html_raw.to_ascii_lowercase().find("<head") {
        if let Some(gt_rel) = html_raw[idx..].find('>') {
            let insert_at = idx + gt_rel + 1;
            format!("{}{base}{}", &html_raw[..insert_at], &html_raw[insert_at..])
        } else {
            format!("<!doctype html><html><head>{base}</head><body>{html_raw}</body></html>")
        }
    } else {
        format!("<!doctype html><html><head>{base}</head><body>{html_raw}</body></html>")
    };

    format!("{body_doc}<style>{css}</style><script>{js}</script>")
}

fn widget_html_signature(widget: &TeamWidget, is_light: bool) -> u64 {
    let mut h = DefaultHasher::new();
    widget.id.hash(&mut h);
    is_light.hash(&mut h);
    widget
        .data
        .get("html")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    widget
        .data
        .get("css")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    widget
        .data
        .get("js")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    h.finish()
}

#[cfg(target_os = "windows")]
pub struct EmbeddedWidgetWebView {
    widget_id: Option<String>,
    signature: u64,
    last_bounds: Option<egui::Rect>,
    visible: bool,
    webview: Option<wry::WebView>,
    pub last_error: Option<String>,
}

#[cfg(target_os = "windows")]
impl Default for EmbeddedWidgetWebView {
    fn default() -> Self {
        Self {
            widget_id: None,
            signature: 0,
            last_bounds: None,
            visible: false,
            webview: None,
            last_error: None,
        }
    }
}

#[cfg(target_os = "windows")]
impl EmbeddedWidgetWebView {
    pub fn hide(&mut self) {
        if let Some(wv) = &self.webview {
            if self.visible {
                let _ = wv.set_visible(false);
                self.visible = false;
            }
        }
    }

    pub fn close(&mut self) {
        self.hide();
        self.webview = None;
        self.widget_id = None;
        self.signature = 0;
        self.last_bounds = None;
        self.last_error = None;
    }

    pub fn is_active_for(&self, widget_id: &str) -> bool {
        self.webview.is_some() && self.widget_id.as_deref() == Some(widget_id)
    }

    pub fn sync(
        &mut self,
        frame: &eframe::Frame,
        ctx: &egui::Context,
        widget: &TeamWidget,
        rect: egui::Rect,
        is_light: bool,
        tx: mpsc::UnboundedSender<AppEvent>,
    ) {
        if rect.width() < 48.0 || rect.height() < 48.0 {
            self.hide();
            return;
        }
        let sig = widget_html_signature(widget, is_light);
        let needs_create = self.webview.is_none()
            || self.widget_id.as_deref() != Some(widget.id.as_str())
            || self.signature != sig;

        let bounds = wry::Rect {
            position: wry::dpi::LogicalPosition::new(rect.min.x as f64, rect.min.y as f64).into(),
            size: wry::dpi::LogicalSize::new(rect.width() as f64, rect.height() as f64).into(),
        };

        if needs_create {
            self.close();
            let html = build_native_widget_app_html(widget, is_light);
            let wid = widget.id.clone();
            let ctx_ipc = ctx.clone();
            let bg = if is_light {
                (255, 255, 255, 255)
            } else {
                (20, 20, 22, 255)
            };
            let builder = wry::WebViewBuilder::new()
                .with_bounds(bounds)
                .with_background_color(bg)
                .with_html(html)
                .with_ipc_handler(move |req| {
                    let body = req.body().as_str();
                    if let Ok(v) = serde_json::from_str::<Value>(body) {
                        let rpc_id = v
                            .get("id")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let method = v
                            .get("method")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let payload = v.get("payload").cloned().unwrap_or_else(|| json!({}));
                        if !rpc_id.is_empty() && !method.is_empty() {
                            let _ = tx.send(AppEvent::WidgetIpcRequest {
                                widget_id: wid.clone(),
                                rpc_id,
                                method,
                                payload,
                            });
                            ctx_ipc.request_repaint();
                        }
                    }
                });
            match builder.build_as_child(frame) {
                Ok(wv) => {
                    let _ = wv.set_visible(true);
                    self.webview = Some(wv);
                    self.widget_id = Some(widget.id.clone());
                    self.signature = sig;
                    self.last_bounds = Some(rect);
                    self.visible = true;
                    self.last_error = None;
                }
                Err(err) => {
                    self.last_error = Some(format!("Embedded widget view unavailable: {err}"));
                }
            }
            return;
        }

        if let Some(wv) = &self.webview {
            let moved = self.last_bounds.is_none_or(|prev| {
                (prev.min.x - rect.min.x).abs() > 0.5
                    || (prev.min.y - rect.min.y).abs() > 0.5
                    || (prev.width() - rect.width()).abs() > 0.5
                    || (prev.height() - rect.height()).abs() > 0.5
            });
            if moved {
                let _ = wv.set_bounds(bounds);
                self.last_bounds = Some(rect);
            }
            if !self.visible {
                let _ = wv.set_visible(true);
                self.visible = true;
            }
        }
    }

    pub fn deliver_ipc_reply(&self, widget_id: &str, rpc_id: &str, result: &Result<Value, String>) {
        if self.widget_id.as_deref() != Some(widget_id) {
            return;
        }
        let Some(wv) = &self.webview else { return };
        let id_js = serde_json::to_string(rpc_id).unwrap_or_else(|_| "\"\"".into());
        let script = match result {
            Ok(val) => {
                let val_js = serde_json::to_string(val).unwrap_or_else(|_| "null".into());
                format!(
                    "window.__gituWidgetReply && window.__gituWidgetReply({id_js}, {val_js}, null);"
                )
            }
            Err(err) => {
                let err_js = serde_json::to_string(err).unwrap_or_else(|_| "\"error\"".into());
                format!(
                    "window.__gituWidgetReply && window.__gituWidgetReply({id_js}, null, {err_js});"
                )
            }
        };
        let _ = wv.evaluate_script(&script);
    }

    pub fn push_state(&self, widget_id: &str, state: &Value) {
        if self.widget_id.as_deref() != Some(widget_id) {
            return;
        }
        let Some(wv) = &self.webview else { return };
        let state_js = serde_json::to_string(state).unwrap_or_else(|_| "{}".into());
        let _ = wv.evaluate_script(&format!(
            "window.__gituWidgetPushState && window.__gituWidgetPushState({state_js});"
        ));
    }
}

#[cfg(not(target_os = "windows"))]
#[derive(Default)]
pub struct EmbeddedWidgetWebView {
    pub last_error: Option<String>,
}

#[cfg(not(target_os = "windows"))]
impl EmbeddedWidgetWebView {
    pub fn hide(&mut self) {}
    pub fn close(&mut self) {
        self.last_error = None;
    }
    pub fn is_active_for(&self, _widget_id: &str) -> bool {
        false
    }
    pub fn sync(
        &mut self,
        _frame: &eframe::Frame,
        _ctx: &egui::Context,
        _widget: &TeamWidget,
        _rect: egui::Rect,
        _is_light: bool,
        _tx: mpsc::UnboundedSender<AppEvent>,
    ) {
        self.last_error = Some("Interactive HTML widget rendering is available on Windows WebView2.".into());
    }
    pub fn deliver_ipc_reply(&self, _widget_id: &str, _rpc_id: &str, _result: &Result<Value, String>) {}
    pub fn push_state(&self, _widget_id: &str, _state: &Value) {}
}

/// Target rendered inside `EmbeddedPreviewWebView` (HTML document or direct URL).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EmbeddedPreviewSource<'a> {
    Html(&'a str),
    Url(&'a str),
}

/// Returns true when the asset is a raster image decodable directly into an egui texture.
pub fn is_raster_image_asset(mime: &str, name: &str) -> bool {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    if m.starts_with("image/") && !m.contains("svg") {
        return true;
    }
    [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]
        .iter()
        .any(|ext| n.ends_with(ext))
}

/// Returns true when the asset can render inline as an image card (raster + SVG).
pub fn is_inline_previewable_image(mime: &str, name: &str) -> bool {
    is_raster_image_asset(mime, name)
        || mime.to_ascii_lowercase().contains("svg")
        || name.to_ascii_lowercase().ends_with(".svg")
}

/// Returns true when the asset is a video file.
pub fn is_video_asset(mime: &str, name: &str) -> bool {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    m.starts_with("video/")
        || [".mp4", ".webm", ".mov", ".m4v", ".ogv"]
            .iter()
            .any(|ext| n.ends_with(ext))
}

/// Returns true when the asset is an audio file.
pub fn is_audio_asset(mime: &str, name: &str) -> bool {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    m.starts_with("audio/")
        || [".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac"]
            .iter()
            .any(|ext| n.ends_with(ext))
}

/// Returns true when the asset is an HTML document.
pub fn is_html_asset(mime: &str, name: &str) -> bool {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    m.contains("text/html") || n.ends_with(".html") || n.ends_with(".htm")
}

/// Returns true when the asset is a PDF document.
pub fn is_pdf_asset(mime: &str, name: &str) -> bool {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    m.contains("application/pdf") || n.ends_with(".pdf")
}

/// Extracts an artifact ID from `/api/cowork/artifacts/<id>` (with optional `/preview`, `/html`, or query string).
pub fn extract_cowork_artifact_id(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let path_part = if let Some(idx) = trimmed.find("/api/cowork/artifacts/") {
        &trimmed[idx + "/api/cowork/artifacts/".len()..]
    } else {
        return None;
    };
    let clean = path_part.split(['?', '#']).next().unwrap_or("");
    let id = clean.split('/').next().unwrap_or("").trim();
    if !id.is_empty()
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Some(id.to_string())
    } else {
        None
    }
}

/// Resolves popular video sharing URLs (YouTube, Vimeo, Loom, Dailymotion, Google Drive)
/// into `(provider_label, embed_url)` suitable for direct in-app WebView2 playback.
pub fn resolve_embedded_video_url(raw_url: &str) -> Option<(String, String)> {
    let url = raw_url.trim();
    let lower = url.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return None;
    }

    // Extract host + path + query without adding extra URL crate deps.
    let after_scheme = url.split_once("://")?.1;
    let (host_port, path_and_query) = match after_scheme.find('/') {
        Some(idx) => (&after_scheme[..idx], &after_scheme[idx..]),
        None => (after_scheme, "/"),
    };
    let host = host_port
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let (path_part, query_part) = match path_and_query.split_once('?') {
        Some((p, q)) => (p, q.split('#').next().unwrap_or("")),
        None => (path_and_query.split('#').next().unwrap_or(""), ""),
    };
    let segments: Vec<&str> = path_part
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let query_param = |key: &str| -> Option<String> {
        for pair in query_part.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k.eq_ignore_ascii_case(key) && !v.trim().is_empty() {
                    return Some(v.trim().to_string());
                }
            }
        }
        None
    };
    let valid_id = |s: &str| -> bool {
        !s.is_empty()
            && s.len() <= 64
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };

    // YouTube (youtube.com, m.youtube.com, youtu.be, youtube-nocookie.com)
    let yt_id: Option<String> = if host == "youtu.be" || host == "www.youtu.be" {
        segments.first().copied().filter(|s| valid_id(s)).map(String::from)
    } else if host == "youtube.com"
        || host == "www.youtube.com"
        || host == "m.youtube.com"
        || host == "www.youtube-nocookie.com"
        || host == "youtube-nocookie.com"
    {
        if segments.first() == Some(&"watch") {
            query_param("v").filter(|s| valid_id(s))
        } else if matches!(segments.first(), Some(&"embed" | &"shorts" | &"live")) {
            segments.get(1).copied().filter(|s| valid_id(s)).map(String::from)
        } else {
            None
        }
    } else {
        None
    };
    if let Some(id) = yt_id {
        let mut embed = format!("https://www.youtube-nocookie.com/embed/{id}?rel=0&modestbranding=1");
        if let Some(t) = query_param("t").or_else(|| query_param("start")) {
            let secs = parse_youtube_start_secs(&t);
            if secs > 0 {
                embed.push_str(&format!("&start={secs}"));
            }
        }
        return Some(("YouTube".to_string(), embed));
    }

    // Vimeo
    if host == "vimeo.com" || host == "www.vimeo.com" || host == "player.vimeo.com" {
        let candidate = if host == "player.vimeo.com" && segments.first() == Some(&"video") {
            segments.get(1).copied()
        } else {
            segments.iter().rev().copied().find(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
        };
        if let Some(id) = candidate.filter(|s| s.len() >= 4 && s.chars().all(|c| c.is_ascii_digit())) {
            return Some(("Vimeo".to_string(), format!("https://player.vimeo.com/video/{id}")));
        }
    }

    // Loom
    if host == "loom.com" || host == "www.loom.com" {
        if matches!(segments.first(), Some(&"share" | &"embed")) {
            if let Some(id) = segments.get(1).copied().filter(|s| valid_id(s)) {
                return Some(("Loom".to_string(), format!("https://www.loom.com/embed/{id}")));
            }
        }
    }

    // Dailymotion
    if host == "dailymotion.com" || host == "www.dailymotion.com" || host == "geo.dailymotion.com" {
        if segments.first() == Some(&"video") {
            if let Some(id) = segments.get(1).copied().filter(|s| valid_id(s)) {
                return Some((
                    "Dailymotion".to_string(),
                    format!("https://www.dailymotion.com/embed/video/{id}"),
                ));
            }
        } else if segments.first() == Some(&"embed") && segments.get(1) == Some(&"video") {
            if let Some(id) = segments.get(2).copied().filter(|s| valid_id(s)) {
                return Some((
                    "Dailymotion".to_string(),
                    format!("https://www.dailymotion.com/embed/video/{id}"),
                ));
            }
        }
    } else if host == "dai.ly" {
        if let Some(id) = segments.first().copied().filter(|s| valid_id(s)) {
            return Some((
                "Dailymotion".to_string(),
                format!("https://www.dailymotion.com/embed/video/{id}"),
            ));
        }
    }

    // Google Drive video/file preview embed
    if host == "drive.google.com"
        && segments.first() == Some(&"file")
        && segments.get(1) == Some(&"d")
    {
        if let Some(id) = segments.get(2).copied().filter(|s| valid_id(s)) {
            return Some((
                "Google Drive".to_string(),
                format!("https://drive.google.com/file/d/{id}/preview"),
            ));
        }
    }

    None
}

fn parse_youtube_start_secs(raw: &str) -> u64 {
    let trimmed = raw.trim().to_ascii_lowercase();
    if let Ok(n) = trimmed.parse::<u64>() {
        return n;
    }
    let mut total = 0u64;
    let mut num = 0u64;
    for ch in trimmed.chars() {
        if let Some(d) = ch.to_digit(10) {
            num = num.saturating_mul(10).saturating_add(d as u64);
        } else {
            match ch {
                'h' => total = total.saturating_add(num.saturating_mul(3600)),
                'm' => total = total.saturating_add(num.saturating_mul(60)),
                's' => total = total.saturating_add(num),
                _ => {}
            }
            num = 0;
        }
    }
    total.saturating_add(num)
}

/// Returns true when a URL points directly to a playable video file (`.mp4`, `.webm`, `.mov`, etc.).
pub fn is_direct_video_url(url: &str) -> bool {
    let clean = url.trim().split(['?', '#']).next().unwrap_or("").to_ascii_lowercase();
    [".mp4", ".webm", ".mov", ".m4v", ".ogv"]
        .iter()
        .any(|ext| clean.ends_with(ext))
}

/// Returns true when a URL points directly to a playable audio file.
pub fn is_direct_audio_url(url: &str) -> bool {
    let clean = url.trim().split(['?', '#']).next().unwrap_or("").to_ascii_lowercase();
    [".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac"]
        .iter()
        .any(|ext| clean.ends_with(ext))
}

/// Resolves a local `file:///` URL or Windows absolute path (`C:\...` / `C:/...`) into a `PathBuf`.
pub fn parse_local_file_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed
        .strip_prefix("file:///")
        .or_else(|| trimmed.strip_prefix("FILE:///"))
    {
        let decoded = percent_decode_basic(rest);
        let p = PathBuf::from(decoded.replace('/', "\\"));
        return p.exists().then_some(p);
    }
    if trimmed.len() >= 3
        && trimmed.as_bytes()[0].is_ascii_alphabetic()
        && trimmed.as_bytes()[1] == b':'
        && (trimmed.as_bytes()[2] == b'\\' || trimmed.as_bytes()[2] == b'/')
    {
        let p = PathBuf::from(trimmed);
        return p.exists().then_some(p);
    }
    None
}

fn percent_decode_basic(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Reads a local previewable file safely (capped at `max_bytes`), returning `(filename, mime, bytes)`.
pub fn read_local_preview_file(raw: &str, max_bytes: u64) -> Result<(String, String, Vec<u8>), String> {
    let path = parse_local_file_path(raw).ok_or_else(|| "File not found on disk.".to_string())?;
    let meta = std::fs::metadata(&path).map_err(|e| format!("Cannot read file metadata: {e}"))?;
    if !meta.is_file() {
        return Err("Target path is not a file.".to_string());
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "File is larger than the {} MB inline preview limit.",
            max_bytes / (1024 * 1024)
        ));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("Failed to read file: {e}"))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("asset")
        .to_string();
    let mime = guess_mime_from_filename(&name).to_string();
    Ok((name, mime, bytes))
}

pub fn guess_mime_from_filename(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => "text/html",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "json" => "application/json",
        "csv" => "text/csv",
        "md" | "markdown" => "text/markdown",
        "txt" | "log" => "text/plain",
        _ => "application/octet-stream",
    }
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Builds a clean, self-contained HTML player document for a direct video or audio URL
/// (e.g. `https://.../clip.mp4`, `http://127.0.0.1:.../video.webm`, or `file:///...`).
pub fn build_direct_media_url_html(title: &str, media_url: &str, is_audio: bool, is_light: bool) -> String {
    let bg = if is_light { "#F6F7F9" } else { "#0E0F12" };
    let card = if is_light { "#FFFFFF" } else { "#18191D" };
    let fg = if is_light { "#111216" } else { "#F3F4F6" };
    let muted = if is_light { "#5B606B" } else { "#9CA3AF" };
    let border = if is_light { "#E4E6EB" } else { "#2A2B31" };
    let esc_title = escape_html(title);
    let esc_url = escape_html(media_url);
    if is_audio {
        format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;height:100%;background:{bg};color:{fg};font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center}}
.card{{background:{card};border:1px solid {border};border-radius:16px;padding:24px 28px;width:min(520px,90vw);box-shadow:0 12px 32px rgba(0,0,0,.22)}}
.title{{font-weight:600;margin:0 0 6px;word-break:break-word}}
.sub{{font-size:12px;color:{muted};margin:0 0 18px}}
audio{{width:100%;outline:none}}
</style></head><body><div class="card"><div class="title">{esc_title}</div><div class="sub">Audio Preview</div><audio controls autoplay src="{esc_url}"></audio></div></body></html>"#
        )
    } else {
        format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:100%;height:100%;background:#000;overflow:hidden;display:flex;align-items:center;justify-content:center}}
video{{width:100%;height:100%;max-width:100vw;max-height:100vh;object-fit:contain;outline:none;background:#000}}
</style></head><body><video controls playsinline autoplay src="{esc_url}" title="{esc_title}"></video></body></html>"#
        )
    }
}

/// Builds a self-contained HTML preview document for any fetched Cowork or local asset
/// (HTML, SVG, raster images, PDF, video, audio, or text/code fallback).
pub fn build_in_app_asset_html(
    title: &str,
    mime: &str,
    filename: &str,
    bytes: &[u8],
    is_light: bool,
) -> String {
    let eff_mime = if mime.trim().is_empty() || mime == "application/octet-stream" {
        guess_mime_from_filename(filename)
    } else {
        mime
    };
    let m = eff_mime.to_ascii_lowercase();
    let n = filename.to_ascii_lowercase();
    let bg = if is_light { "#F6F7F9" } else { "#111215" };
    let card = if is_light { "#FFFFFF" } else { "#18191D" };
    let fg = if is_light { "#111216" } else { "#F3F4F6" };
    let muted = if is_light { "#5B606B" } else { "#9CA3AF" };
    let border = if is_light { "#E4E6EB" } else { "#2A2B31" };
    let esc_title = escape_html(title);

    // 1. HTML document (render as-is with UTF-8 meta if missing).
    if is_html_asset(&m, &n) {
        let raw = String::from_utf8_lossy(bytes);
        if raw.to_ascii_lowercase().contains("<html") || raw.to_ascii_lowercase().contains("<!doctype") {
            return raw.into_owned();
        }
        return format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{{color-scheme:{scheme};background:{bg};color:{fg}}}body{{margin:0;padding:16px;font:14px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}}</style></head><body>{raw}</body></html>"#,
            scheme = if is_light { "light" } else { "dark" }
        );
    }

    // 2. SVG vector graphic.
    if m.contains("svg") || n.ends_with(".svg") {
        let svg_text = String::from_utf8_lossy(bytes);
        return format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:100%;height:100%;background:{bg};display:flex;align-items:center;justify-content:center;overflow:auto;padding:16px;box-sizing:border-box}}
.stage{{max-width:100%;max-height:100%;display:flex;align-items:center;justify-content:center;background:{card};border:1px solid {border};border-radius:12px;padding:16px}}
.stage svg{{max-width:calc(100vw - 64px);max-height:calc(100vh - 64px);height:auto;width:auto}}
</style></head><body><div class="stage">{svg_text}</div></body></html>"#
        );
    }

    // 3. Raster images (with click-to-zoom toggle).
    if is_raster_image_asset(&m, &n) {
        let img_mime = if m.starts_with("image/") {
            m.split(';').next().unwrap_or("image/png")
        } else {
            guess_mime_from_filename(filename)
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:100%;height:100%;background:{bg};display:flex;align-items:center;justify-content:center;overflow:auto}}
img{{max-width:96vw;max-height:94vh;object-fit:contain;border-radius:10px;cursor:zoom-in;transition:transform .15s ease}}
img.zoomed{{max-width:none;max-height:none;cursor:zoom-out}}
</style></head><body><img src="data:{img_mime};base64,{b64}" alt="{esc_title}" onclick="this.classList.toggle('zoomed')"></body></html>"#
        );
    }

    // 4. PDF document (rendered by WebView2's native Chromium PDF engine).
    if is_pdf_asset(&m, &n) {
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        return format!(
            r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;width:100%;height:100%;overflow:hidden;background:{bg}}}
embed,iframe{{width:100%;height:100%;border:0;display:block}}
</style></head><body><embed type="application/pdf" src="data:application/pdf;base64,{b64}"></body></html>"#
        );
    }

    // 5. Video asset (HTML5 native video player with controls).
    if is_video_asset(&m, &n) {
        let vid_mime = if m.starts_with("video/") {
            m.split(';').next().unwrap_or("video/mp4")
        } else {
            guess_mime_from_filename(filename)
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        let data_url = format!("data:{vid_mime};base64,{b64}");
        return build_direct_media_url_html(title, &data_url, false, is_light);
    }

    // 6. Audio asset (HTML5 native audio player).
    if is_audio_asset(&m, &n) {
        let aud_mime = if m.starts_with("audio/") {
            m.split(';').next().unwrap_or("audio/mpeg")
        } else {
            guess_mime_from_filename(filename)
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        let data_url = format!("data:{aud_mime};base64,{b64}");
        return build_direct_media_url_html(title, &data_url, true, is_light);
    }

    // 7. Text / JSON / Code fallback (safely escaped).
    let sample = &bytes[..bytes.len().min(512 * 1024)];
    let text = String::from_utf8_lossy(sample);
    let escaped = escape_html(&text);
    let trunc_note = if bytes.len() > sample.len() {
        format!(
            r#"<div class="note">Showing first 512 KB of {:.1} MB</div>"#,
            bytes.len() as f64 / (1024.0 * 1024.0)
        )
    } else {
        String::new()
    };
    format!(
        r#"<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;background:{bg};color:{fg};font:13px/1.55 'Cascadia Code','JetBrains Mono',Consolas,monospace;padding:16px;box-sizing:border-box}}
.note{{font:12px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:{muted};margin-bottom:10px}}
pre{{margin:0;white-space:pre-wrap;word-break:break-word;background:{card};border:1px solid {border};border-radius:10px;padding:14px}}
</style></head><body>{trunc_note}<pre><code>{escaped}</code></pre></body></html>"#
    )
}

fn preview_source_signature(key: &str, src: &EmbeddedPreviewSource<'_>, is_light: bool) -> u64 {
    let mut h = DefaultHasher::new();
    key.hash(&mut h);
    is_light.hash(&mut h);
    match src {
        EmbeddedPreviewSource::Html(html) => {
            0u8.hash(&mut h);
            html.hash(&mut h);
        }
        EmbeddedPreviewSource::Url(url) => {
            1u8.hash(&mut h);
            url.hash(&mut h);
        }
    }
    h.finish()
}

/// Sandboxed native WebView2 child window for in-app Cowork previews
/// (HTML pages, SVG, PDF, Office docs, videos, embedded YouTube/Vimeo/Loom videos, and audio).
/// Deliberately has NO `window.ipc` widget RPC bridge so arbitrary preview content stays isolated.
#[cfg(target_os = "windows")]
#[derive(Default)]
pub struct EmbeddedPreviewWebView {
    active_key: Option<String>,
    signature: u64,
    last_bounds: Option<egui::Rect>,
    visible: bool,
    webview: Option<wry::WebView>,
    pub last_error: Option<String>,
}

#[cfg(target_os = "windows")]
impl EmbeddedPreviewWebView {
    pub fn hide(&mut self) {
        if let Some(wv) = &self.webview {
            if self.visible {
                let _ = wv.set_visible(false);
                self.visible = false;
            }
        }
    }

    pub fn close(&mut self) {
        self.hide();
        self.webview = None;
        self.active_key = None;
        self.signature = 0;
        self.last_bounds = None;
        self.last_error = None;
    }

    pub fn sync(
        &mut self,
        frame: &eframe::Frame,
        key: &str,
        source: EmbeddedPreviewSource<'_>,
        rect: egui::Rect,
        is_light: bool,
    ) {
        if rect.width() < 48.0 || rect.height() < 48.0 {
            self.hide();
            return;
        }
        let sig = preview_source_signature(key, &source, is_light);
        let needs_create = self.webview.is_none()
            || self.active_key.as_deref() != Some(key)
            || self.signature != sig;

        let bounds = wry::Rect {
            position: wry::dpi::LogicalPosition::new(rect.min.x as f64, rect.min.y as f64).into(),
            size: wry::dpi::LogicalSize::new(rect.width() as f64, rect.height() as f64).into(),
        };

        if needs_create {
            self.close();
            let bg = if is_light {
                (255, 255, 255, 255)
            } else {
                (17, 18, 21, 255)
            };
            let builder = wry::WebViewBuilder::new()
                .with_bounds(bounds)
                .with_background_color(bg)
                .with_autoplay(true);
            let builder = match source {
                EmbeddedPreviewSource::Html(html) => builder.with_html(html),
                EmbeddedPreviewSource::Url(url) => builder.with_url(url),
            };
            match builder.build_as_child(frame) {
                Ok(wv) => {
                    let _ = wv.set_visible(true);
                    self.webview = Some(wv);
                    self.active_key = Some(key.to_string());
                    self.signature = sig;
                    self.last_bounds = Some(rect);
                    self.visible = true;
                    self.last_error = None;
                }
                Err(err) => {
                    self.last_error = Some(format!("In-app preview unavailable: {err}"));
                }
            }
            return;
        }

        if let Some(wv) = &self.webview {
            let moved = self.last_bounds.is_none_or(|prev| {
                (prev.min.x - rect.min.x).abs() > 0.5
                    || (prev.min.y - rect.min.y).abs() > 0.5
                    || (prev.width() - rect.width()).abs() > 0.5
                    || (prev.height() - rect.height()).abs() > 0.5
            });
            if moved {
                let _ = wv.set_bounds(bounds);
                self.last_bounds = Some(rect);
            }
            if !self.visible {
                let _ = wv.set_visible(true);
                self.visible = true;
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
#[derive(Default)]
pub struct EmbeddedPreviewWebView {
    pub last_error: Option<String>,
}

#[cfg(not(target_os = "windows"))]
impl EmbeddedPreviewWebView {
    pub fn hide(&mut self) {}
    pub fn close(&mut self) {
        self.last_error = None;
    }
    pub fn sync(
        &mut self,
        _frame: &eframe::Frame,
        _key: &str,
        _source: EmbeddedPreviewSource<'_>,
        _rect: egui::Rect,
        _is_light: bool,
    ) {
        self.last_error = Some("In-app WebView2 preview is available on Windows.".into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_embedded_video_urls_for_major_providers() {
        assert_eq!(
            resolve_embedded_video_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s"),
            Some((
                "YouTube".to_string(),
                "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&start=90"
                    .to_string()
            ))
        );
        assert_eq!(
            resolve_embedded_video_url("https://youtu.be/abc123XYZ_9"),
            Some((
                "YouTube".to_string(),
                "https://www.youtube-nocookie.com/embed/abc123XYZ_9?rel=0&modestbranding=1".to_string()
            ))
        );
        assert_eq!(
            resolve_embedded_video_url("https://vimeo.com/76979871"),
            Some(("Vimeo".to_string(), "https://player.vimeo.com/video/76979871".to_string()))
        );
        assert_eq!(
            resolve_embedded_video_url("https://www.loom.com/share/a1b2c3d4e5"),
            Some(("Loom".to_string(), "https://www.loom.com/embed/a1b2c3d4e5".to_string()))
        );
        assert_eq!(
            resolve_embedded_video_url("https://drive.google.com/file/d/1AbCdEfGhI/view?usp=sharing"),
            Some((
                "Google Drive".to_string(),
                "https://drive.google.com/file/d/1AbCdEfGhI/preview".to_string()
            ))
        );
        assert_eq!(resolve_embedded_video_url("https://example.com/docs"), None);
    }

    #[test]
    fn extracts_cowork_artifact_ids_and_builds_in_app_asset_html() {
        assert_eq!(
            extract_cowork_artifact_id("/api/cowork/artifacts/art_123/preview?theme=dark"),
            Some("art_123".to_string())
        );
        assert_eq!(
            extract_cowork_artifact_id("http://127.0.0.1:8321/api/cowork/artifacts/art-99?inline=1"),
            Some("art-99".to_string())
        );

        let html_doc = build_in_app_asset_html("Landing", "text/html", "index.html", b"<!doctype html><html><body>Hi</body></html>", false);
        assert!(html_doc.contains("<body>Hi</body>"));

        let svg_doc = build_in_app_asset_html("Logo", "image/svg+xml", "logo.svg", b"<svg><circle r=\"10\"/></svg>", false);
        assert!(svg_doc.contains("<svg><circle r=\"10\"/></svg>"));

        let pdf_doc = build_in_app_asset_html("Report", "application/pdf", "report.pdf", b"%PDF-1.4", false);
        assert!(pdf_doc.contains("data:application/pdf;base64,"));

        let vid_doc = build_in_app_asset_html("Demo", "video/mp4", "demo.mp4", b"\x00\x00\x00\x18ftyp", false);
        assert!(vid_doc.contains("<video controls playsinline autoplay"));
        assert!(vid_doc.contains("data:video/mp4;base64,"));

        let txt_doc = build_in_app_asset_html("Notes", "text/plain", "notes.txt", b"<script>alert(1)</script>", false);
        assert!(txt_doc.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!txt_doc.contains("<script>alert(1)</script>"));
    }

    #[test]
    fn builds_native_widget_html_with_ipc_sdk_and_user_code() {
        let widget = TeamWidget {
            id: "cw-test-1".into(),
            title: "Counter".into(),
            kind: "app".into(),
            data: json!({
                "html": "<div id=\"c\">0</div>",
                "css": "#c { font-size: 24px; }",
                "js": "gitu.ready.then(s => document.getElementById('c').textContent = s.n || 0);",
                "state": { "n": 42 },
                "sources": []
            }),
            ..Default::default()
        };
        let doc = build_native_widget_app_html(&widget, false);
        assert!(doc.contains("window.ipc.postMessage"));
        assert!(doc.contains("__gituWidgetReply"));
        assert!(doc.contains("<div id=\"c\">0</div>"));
        assert!(doc.contains("#c { font-size: 24px; }"));
        assert!(doc.contains("\"n\":42"));
    }
}
