//! Lightweight native Windows speech recognition (dictation) & TTS helper.
//! Uses built-in Windows `System.Speech` via hidden PowerShell so zero heavy
//! native audio/WebRTC crates are added to `Cargo.toml`.

/// Cleans markdown/code noise from an agent reply before sending to TTS.
pub fn clean_for_speech(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len().min(600));
    let mut in_fence = false;
    for line in raw.lines() {
        let t = line.trim();
        if t.starts_with("```") {
            in_fence = !in_fence;
            if in_fence {
                if !out.ends_with(' ') && !out.is_empty() {
                    out.push(' ');
                }
                out.push_str("Code block omitted.");
            }
            continue;
        }
        if in_fence {
            continue;
        }
        // Strip markdown headings, blockquotes, bullets, bold/italic markers.
        let mut s = t
            .trim_start_matches('#')
            .trim_start_matches('>')
            .trim_start_matches("- ")
            .trim_start_matches("* ")
            .trim()
            .to_string();
        if s.is_empty() {
            continue;
        }
        // Replace markdown links [label](url) with label.
        while let Some(open) = s.find('[') {
            if let Some(mid) = s[open..].find("](") {
                let mid = open + mid;
                if let Some(close) = s[mid + 2..].find(')') {
                    let close = mid + 2 + close;
                    let label = s[open + 1..mid].to_string();
                    s.replace_range(open..=close, &label);
                    continue;
                }
            }
            break;
        }
        let cleaned: String = s
            .chars()
            .filter(|c| !matches!(c, '*' | '`' | '_' | '~'))
            .collect();
        let cleaned = cleaned.trim();
        if cleaned.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(cleaned);
        if out.len() >= 520 {
            break;
        }
    }
    let normalized = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().count() > 520 {
        let mut clipped: String = normalized.chars().take(517).collect();
        if let Some(idx) = clipped.rfind(' ') {
            clipped.truncate(idx);
        }
        clipped.push_str("...");
        clipped
    } else {
        normalized
    }
}

#[cfg(windows)]
pub fn listen_once_windows(timeout_secs: u32) -> Result<Option<String>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let timeout = timeout_secs.clamp(3, 30);
    let script = format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
         Add-Type -AssemblyName System.Speech; \
         $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine; \
         try {{ \
           $engine.SetInputToDefaultAudioDevice(); \
           $grammar = New-Object System.Speech.Recognition.DictationGrammar; \
           $engine.LoadGrammar($grammar); \
           $result = $engine.Recognize([TimeSpan]::FromSeconds({timeout})); \
           if ($null -ne $result -and $result.Text) {{ [Console]::Out.Write($result.Text) }} \
         }} finally {{ $engine.Dispose() }}"
    );

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Could not start Windows speech recognition: {e}"))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if err.is_empty() {
            return Err("No microphone or Windows Speech Recognition language pack detected.".to_string());
        }
        return Err(err.lines().next().unwrap_or("Speech recognition failed.").to_string());
    }

    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        Ok(None)
    } else {
        Ok(Some(text))
    }
}

#[cfg(not(windows))]
pub fn listen_once_windows(_timeout_secs: u32) -> Result<Option<String>, String> {
    Err("Native microphone dictation is only supported on Windows.".to_string())
}

#[cfg(windows)]
pub fn spawn_speak_windows(text: &str) -> Result<std::process::Child, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    let spoken = clean_for_speech(text);
    if spoken.is_empty() {
        return Err("Nothing to speak.".to_string());
    }

    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let script = "\
        Add-Type -AssemblyName System.Speech; \
        $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; \
        $s.Rate = 1; \
        if ($env:PIKPAM_TTS_TEXT) { $s.Speak($env:PIKPAM_TTS_TEXT) }; \
        $s.Dispose()";

    Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
        .env("PIKPAM_TTS_TEXT", spoken)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Could not start speech synthesis: {e}"))
}

#[cfg(not(windows))]
pub fn spawn_speak_windows(_text: &str) -> Result<std::process::Child, String> {
    Err("Native speech synthesis is only supported on Windows.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_for_speech_strips_markdown_and_code_blocks() {
        let raw = "## Summary\nHere is a [link](https://example.com) and **bold** text.\n```rust\nfn main() {}\n```\nDone!";
        let cleaned = clean_for_speech(raw);
        assert!(cleaned.contains("Summary"));
        assert!(cleaned.contains("Here is a link and bold text."));
        assert!(cleaned.contains("Code block omitted."));
        assert!(!cleaned.contains("fn main"));
        assert!(!cleaned.contains("**"));
        assert!(!cleaned.contains("https://example.com"));
        assert!(cleaned.ends_with("Done!"));
    }

    #[test]
    fn clean_for_speech_truncates_long_output() {
        let long = "word ".repeat(200);
        let cleaned = clean_for_speech(&long);
        assert!(cleaned.chars().count() <= 525);
        assert!(cleaned.ends_with("..."));
    }
}
