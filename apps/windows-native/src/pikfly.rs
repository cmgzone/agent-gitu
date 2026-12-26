//! Pikfly — Full native Rust voice + screen companion agent inside Pikpam
//! (complete native Rust implementation of Freefall's workflow + Pikpam Agent Brain).
//!
//! Capabilities:
//! 1. On/Off toggle (dormant when Off; zero hotkeys, capture, or overlays).
//! 2. Flying transparent click-through full-screen companion overlay + Guide drawings
//!    (`point`, `circle`, `arrow`, `highlight`) + 30s safety confirmation countdown.
//! 3. System-wide Win32 global hotkeys (`Ctrl+Space` talk + `Esc × 2` emergency stop from any app).
//! 4. Instant `<1ms` local command grammar (scroll, tabs, zoom, copy/paste, open app, press, type, click).
//! 5. Per-line streaming AI planner (`/api/pikfly/plan/stream`) + fast decision verifier (`/api/pikfly/decide`).
//! 6. Continuous change-gated screen watcher & Live Voice mode with voice barge-in ("stop" / "pause").
//! 7. Per-app notes (up to 10 apps, 5 notes each), Private single-app window capture, and Excluded apps guard.
//! 8. Strict loopback-only local Whisper STT (`whisper-local` on `127.0.0.1` / `::1`) + STT language selector.
//! 9. Six-clock timing telemetry (`pikfly-runs.jsonl`) + in-dock Clocks/Replay table.

use crate::api::AppEvent;
use crate::local_link::call_local_desktop_worker;
use crate::models::Teammate;
use crate::storage::app_data_dir;
use crate::theme::{
    bold_font, medium_font, mono_font, parse_hex_color, popover_shadow, regular_font, with_alpha,
    ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_HOVER, BG_INPUT, BORDER_HAIRLINE,
    BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_close, paint_mic, paint_send_arrow, paint_stop_square};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Color32, CornerRadius, CursorIcon, Id, Key, Pos2, Rect, Sense, Stroke,
    StrokeKind, TextEdit, ViewportBuilder, ViewportCommand, ViewportId,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::UnboundedSender;

pub const CONFIRM_TIMEOUT_SECS: f64 = 30.0;
pub const PIKFLY_LANGUAGES: &[(&str, &str)] = &[
    ("auto", "Auto"),
    ("en", "English"),
    ("fr", "French"),
    ("es", "Spanish"),
    ("de", "German"),
    ("pt-BR", "Portuguese"),
    ("ar", "Arabic"),
    ("hi", "Hindi"),
    ("zh", "Chinese"),
    ("ja", "Japanese"),
    ("ko", "Korean"),
    ("ru", "Russian"),
];

fn pikfly_violet() -> Color32 {
    Color32::from_rgb(0xC0, 0x84, 0xFC)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PikflyMode {
    #[default]
    DryRun,
    Guide,
    Background,
    Drive,
}

impl PikflyMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::DryRun => "dry-run",
            Self::Guide => "guide",
            Self::Background => "background",
            Self::Drive => "drive",
        }
    }

    pub fn from_str(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "guide" => Self::Guide,
            "background" | "bg" => Self::Background,
            "drive" | "live" => Self::Drive,
            _ => Self::DryRun,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::DryRun => "Dry-run",
            Self::Guide => "Guide",
            Self::Background => "Background",
            Self::Drive => "Drive",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::DryRun => "Plans steps and flies companion to targets without clicking or typing.",
            Self::Guide => "Explains how to do it and draws circles/arrows/highlights — never acts.",
            Self::Background => "Acts via UI Automation elements while your pointer stays put.",
            Self::Drive => "Controls your real mouse & keyboard; move mouse or press Esc × 2 anywhere to stop.",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PikflyPhase {
    #[default]
    Idle,
    Listening,
    Thinking,
    Working,
    Confirm,
    Paused,
    Error,
    Done,
}

impl PikflyPhase {
    pub fn label(self) -> &'static str {
        match self {
            Self::Idle => "Ready",
            Self::Listening => "Listening…",
            Self::Thinking => "Planning…",
            Self::Working => "Flying…",
            Self::Confirm => "Confirm",
            Self::Paused => "Paused",
            Self::Error => "Error",
            Self::Done => "Done",
        }
    }

    pub fn color(self) -> Color32 {
        match self {
            Self::Idle => ACCENT_COBALT(),
            Self::Listening => pikfly_violet(),
            Self::Thinking => ACCENT_BLUE(),
            Self::Working => ACCENT_GREEN(),
            Self::Confirm | Self::Paused => ACCENT_AMBER(),
            Self::Error => ACCENT_RED(),
            Self::Done => ACCENT_GREEN(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PikflyCommand {
    Click {
        x: Option<i32>,
        y: Option<i32>,
        button: i32,
        double: bool,
        label: String,
    },
    ClickElement {
        name: String,
    },
    TypeText {
        text: String,
    },
    PressKey {
        key: String,
    },
    Scroll {
        direction: String,
        amount: i32,
    },
    Drag {
        x: i32,
        y: i32,
        end_x: i32,
        end_y: i32,
    },
    LaunchApp {
        app: String,
    },
    OpenUrl {
        url: String,
    },
    FocusWindow {
        title: String,
    },
    Wait {
        ms: u64,
    },
    Done {
        summary: String,
    },
    PointGuide {
        x: i32,
        y: i32,
        label: String,
    },
    CircleGuide {
        x: i32,
        y: i32,
        radius: i32,
        label: String,
    },
    ArrowGuide {
        x1: i32,
        y1: i32,
        x2: i32,
        y2: i32,
        label: String,
    },
    HighlightGuide {
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        label: String,
    },
    Handoff {
        task: String,
    },
    Say {
        text: String,
    },
}

impl PikflyCommand {
    pub fn describe(&self) -> String {
        match self {
            Self::Click { x, y, button, double, label } => {
                let verb = if *double {
                    "Double-click"
                } else if *button == 3 {
                    "Right-click"
                } else {
                    "Click"
                };
                match (x, y) {
                    (Some(px), Some(py)) if !label.is_empty() => format!("{verb} \"{label}\" ({px}, {py})"),
                    (Some(px), Some(py)) => format!("{verb} ({px}, {py})"),
                    _ if !label.is_empty() => format!("{verb} \"{label}\""),
                    _ => format!("{verb} at cursor"),
                }
            }
            Self::ClickElement { name } => format!("Press UI element \"{name}\""),
            Self::TypeText { text } => {
                let preview: String = if text.chars().count() > 42 {
                    format!("{}…", text.chars().take(40).collect::<String>())
                } else {
                    text.clone()
                };
                format!("Type \"{preview}\"")
            }
            Self::PressKey { key } => format!("Press {key}"),
            Self::Scroll { direction, amount } => format!("Scroll {direction} ({amount})"),
            Self::Drag { x, y, end_x, end_y } => format!("Drag ({x},{y}) → ({end_x},{end_y})"),
            Self::LaunchApp { app } => format!("Open {app}"),
            Self::OpenUrl { url } => format!("Open {url}"),
            Self::FocusWindow { title } => format!("Focus \"{title}\""),
            Self::Wait { ms } => format!("Wait {ms}ms"),
            Self::Done { summary } => {
                if summary.is_empty() {
                    "Task complete".to_string()
                } else {
                    summary.clone()
                }
            }
            Self::PointGuide { x, y, label } => {
                if label.is_empty() {
                    format!("Point to ({x}, {y})")
                } else {
                    format!("Guide: {label} ({x}, {y})")
                }
            }
            Self::CircleGuide { x, y, label, .. } => format!("Circle \"{label}\" at ({x}, {y})"),
            Self::ArrowGuide { x2, y2, label, .. } => format!("Arrow to \"{label}\" ({x2}, {y2})"),
            Self::HighlightGuide { label, .. } => format!("Highlight \"{label}\""),
            Self::Handoff { task } => format!("Hand off to agent: {task}"),
            Self::Say { text } => text.clone(),
        }
    }

    pub fn is_acting(&self) -> bool {
        !matches!(
            self,
            Self::Say { .. }
                | Self::Done { .. }
                | Self::PointGuide { .. }
                | Self::CircleGuide { .. }
                | Self::ArrowGuide { .. }
                | Self::HighlightGuide { .. }
                | Self::Handoff { .. }
        )
    }

    pub fn target_image_point(&self) -> Option<(i32, i32)> {
        match self {
            Self::Click { x: Some(px), y: Some(py), .. } => Some((*px, *py)),
            Self::Drag { x, y, .. } => Some((*x, *y)),
            Self::PointGuide { x, y, .. } | Self::CircleGuide { x, y, .. } => Some((*x, *y)),
            Self::ArrowGuide { x2, y2, .. } => Some((*x2, *y2)),
            Self::HighlightGuide { x, y, w, h, .. } => Some((*x + *w / 2, *y + *h / 2)),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SafetyDecision {
    Allow,
    DryRunOnly,
    RequireConfirm { reason: String },
    Deny { reason: String },
}

pub fn evaluate_safety(cmd: &PikflyCommand, mode: PikflyMode, allow_drive: bool) -> SafetyDecision {
    if !cmd.is_acting() {
        return SafetyDecision::Allow;
    }
    if mode == PikflyMode::Guide {
        return SafetyDecision::Deny {
            reason: "Guide mode explains and draws highlights without clicking or typing.".to_string(),
        };
    }
    if mode == PikflyMode::DryRun {
        return SafetyDecision::DryRunOnly;
    }
    if mode == PikflyMode::Drive && !allow_drive {
        return SafetyDecision::RequireConfirm {
            reason: "Drive mode controls your real mouse & keyboard. Approve to allow Drive mode and run this step.".to_string(),
        };
    }

    let text_blob = match cmd {
        PikflyCommand::Click { label, .. } => label.to_ascii_lowercase(),
        PikflyCommand::ClickElement { name } => name.to_ascii_lowercase(),
        PikflyCommand::TypeText { text } => text.to_ascii_lowercase(),
        PikflyCommand::PressKey { key } => key.to_ascii_lowercase(),
        PikflyCommand::LaunchApp { app } => app.to_ascii_lowercase(),
        _ => String::new(),
    };

    const RISKY_KEYWORDS: &[&str] = &[
        "send", "submit", "post", "publish", "delete", "remove", "trash", "erase", "wipe",
        "format", "pay", "buy", "purchase", "checkout", "order", "transfer", "wire", "password",
        "passcode", "secret", "token", "api key", "credit card", "sign out", "rm -rf", "del /",
    ];
    for kw in RISKY_KEYWORDS {
        if text_blob.contains(kw) {
            return SafetyDecision::RequireConfirm {
                reason: format!("Safety gate paused before sensitive action (matched \"{kw}\")."),
            };
        }
    }
    if let PikflyCommand::PressKey { key } = cmd {
        let k = key.trim().to_ascii_lowercase();
        if matches!(k.as_str(), "alt+f4" | "shift+delete" | "ctrl+shift+delete") {
            return SafetyDecision::RequireConfirm {
                reason: format!("Safety gate paused before destructive shortcut ({key})."),
            };
        }
    }
    SafetyDecision::Allow
}

/// Returns `true` for voice barge-in stop commands ("stop", "pause", "cancel", "freeze").
pub fn is_voice_stop_phrase(raw: &str) -> bool {
    let clean = raw
        .trim()
        .trim_end_matches(['.', '!', '?'])
        .trim()
        .to_ascii_lowercase();
    matches!(
        clean.as_str(),
        "stop" | "stop it" | "stop pikfly" | "pause" | "cancel" | "freeze" | "wait" | "abort" | "nevermind" | "never mind"
    )
}

/// Instant `<1ms` local command grammar (no LLM call, no network, no API key).
pub fn parse_instant_command(raw: &str, last_scroll: Option<(&str, i32)>) -> Option<PikflyCommand> {
    let trimmed = raw.trim().trim_end_matches(['.', '!', '?']).trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();

    if matches!(
        lower.as_str(),
        "again" | "more" | "a little more" | "keep scrolling" | "scroll more"
    ) {
        if let Some((dir, amt)) = last_scroll {
            return Some(PikflyCommand::Scroll {
                direction: dir.to_string(),
                amount: amt,
            });
        }
    }

    if let Some(rest) = lower.strip_prefix("scroll ") {
        let parts: Vec<&str> = rest.split_whitespace().collect();
        if let Some(&dir) = parts.first() {
            if matches!(dir, "down" | "up" | "left" | "right") {
                let mut amount = 4;
                if rest.contains("little") || rest.contains("bit") {
                    amount = 2;
                } else if rest.contains("lot") || rest.contains("far") || rest.contains("fast") {
                    amount = 10;
                } else if let Some(n) = parts.get(1).and_then(|s| s.parse::<i32>().ok()) {
                    amount = n.clamp(1, 20);
                }
                return Some(PikflyCommand::Scroll {
                    direction: dir.to_string(),
                    amount,
                });
            }
        }
    }

    let shortcut = match lower.as_str() {
        "next tab" | "switch tab" => Some("ctrl+tab"),
        "previous tab" | "prev tab" | "last tab" => Some("ctrl+shift+tab"),
        "new tab" | "open tab" => Some("ctrl+t"),
        "close tab" => Some("ctrl+w"),
        "zoom in" => Some("ctrl++"),
        "zoom out" => Some("ctrl+-"),
        "reset zoom" => Some("ctrl+0"),
        "go back" | "back" => Some("alt+left"),
        "go forward" | "forward" => Some("alt+right"),
        "refresh" | "reload" | "reload page" => Some("ctrl+r"),
        "copy" | "copy that" => Some("ctrl+c"),
        "paste" => Some("ctrl+v"),
        "cut" => Some("ctrl+x"),
        "undo" => Some("ctrl+z"),
        "redo" => Some("ctrl+y"),
        "select all" => Some("ctrl+a"),
        "save" | "save file" => Some("ctrl+s"),
        "find" | "search page" => Some("ctrl+f"),
        "escape" | "esc" => Some("escape"),
        "enter" | "return" => Some("enter"),
        _ => None,
    };
    if let Some(k) = shortcut {
        return Some(PikflyCommand::PressKey { key: k.to_string() });
    }

    if lower == "click" || lower == "left click" {
        return Some(PikflyCommand::Click { x: None, y: None, button: 1, double: false, label: String::new() });
    }
    if lower == "double click" || lower == "double-click" {
        return Some(PikflyCommand::Click { x: None, y: None, button: 1, double: true, label: String::new() });
    }
    if lower == "right click" || lower == "right-click" {
        return Some(PikflyCommand::Click { x: None, y: None, button: 3, double: false, label: String::new() });
    }

    if let Some(rest) = lower.strip_prefix("press ") {
        let key = rest
            .trim()
            .replace("cmd+", "ctrl+")
            .replace("command+", "ctrl+")
            .replace("control+", "ctrl+");
        if !key.is_empty() && !key.contains(' ') {
            return Some(PikflyCommand::PressKey { key });
        }
    }

    if lower.starts_with("type ") && trimmed.len() > 5 {
        let payload = trimmed[5..].trim().trim_matches('"');
        if !payload.is_empty() {
            return Some(PikflyCommand::TypeText { text: payload.to_string() });
        }
    }

    for prefix in ["open ", "launch ", "start "] {
        if lower.starts_with(prefix) {
            let target = trimmed[prefix.len()..].trim().trim_matches('"');
            let target_lower = target.to_ascii_lowercase();
            let is_compound = target_lower.contains(" and ")
                || target_lower.contains(" then ")
                || target_lower.contains(" to ")
                || target.split_whitespace().count() > 3;
            if !target.is_empty() && !is_compound {
                return Some(PikflyCommand::LaunchApp { app: target.to_string() });
            }
        }
    }

    for prefix in ["focus ", "switch to "] {
        if lower.starts_with(prefix) {
            let target = trimmed[prefix.len()..].trim().trim_matches('"');
            if !target.is_empty() && target.split_whitespace().count() <= 4 {
                return Some(PikflyCommand::FocusWindow { title: target.to_string() });
            }
        }
    }

    for prefix in ["ask agent ", "handoff ", "hand off ", "delegate "] {
        if lower.starts_with(prefix) && trimmed.len() > prefix.len() {
            let task = trimmed[prefix.len()..].trim().trim_matches('"');
            if !task.is_empty() {
                return Some(PikflyCommand::Handoff { task: task.to_string() });
            }
        }
    }

    None
}

/// Parses one-command-per-line output from `/api/pikfly/plan` or `/api/pikfly/plan/stream`.
pub fn parse_planned_commands(lines: &[String]) -> Vec<PikflyCommand> {
    let mut out = Vec::new();
    for raw in lines {
        let line = raw.trim().trim_start_matches(['-', '*', '•']).trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, char::is_whitespace);
        let verb = parts.next().unwrap_or("").to_ascii_lowercase();
        let rest = parts.next().unwrap_or("").trim();

        match verb.as_str() {
            "click" | "double_click" | "right_click" => {
                let tokens: Vec<&str> = rest.split_whitespace().collect();
                let x = tokens.first().and_then(|s| s.parse::<i32>().ok());
                let y = tokens.get(1).and_then(|s| s.parse::<i32>().ok());
                let label = if x.is_some() && y.is_some() && tokens.len() > 2 {
                    tokens[2..].join(" ").trim_matches('"').to_string()
                } else if x.is_none() {
                    rest.trim_matches('"').to_string()
                } else {
                    String::new()
                };
                out.push(PikflyCommand::Click {
                    x,
                    y,
                    button: if verb == "right_click" { 3 } else { 1 },
                    double: verb == "double_click",
                    label,
                });
            }
            "click_element" => {
                let name = unquote(rest);
                if !name.is_empty() {
                    out.push(PikflyCommand::ClickElement { name });
                }
            }
            "type" => {
                let text = unquote(rest);
                if !text.is_empty() {
                    out.push(PikflyCommand::TypeText { text });
                }
            }
            "press" | "key" => {
                let key = unquote(rest).replace("cmd+", "ctrl+");
                if !key.is_empty() {
                    out.push(PikflyCommand::PressKey { key });
                }
            }
            "scroll" => {
                let tokens: Vec<&str> = rest.split_whitespace().collect();
                let dir = tokens
                    .first()
                    .map(|s| s.to_ascii_lowercase())
                    .filter(|s| matches!(s.as_str(), "down" | "up" | "left" | "right"))
                    .unwrap_or_else(|| "down".to_string());
                let amt = tokens
                    .get(1)
                    .and_then(|s| s.parse::<i32>().ok())
                    .unwrap_or(4)
                    .clamp(1, 20);
                out.push(PikflyCommand::Scroll { direction: dir, amount: amt });
            }
            "drag" => {
                let nums: Vec<i32> = rest.split_whitespace().filter_map(|s| s.parse::<i32>().ok()).collect();
                if nums.len() >= 4 {
                    out.push(PikflyCommand::Drag { x: nums[0], y: nums[1], end_x: nums[2], end_y: nums[3] });
                }
            }
            "launch" | "open" => {
                let app = unquote(rest);
                if !app.is_empty() {
                    if app.starts_with("http://") || app.starts_with("https://") {
                        out.push(PikflyCommand::OpenUrl { url: app });
                    } else {
                        out.push(PikflyCommand::LaunchApp { app });
                    }
                }
            }
            "open_url" | "url" | "navigate" => {
                let url = unquote(rest);
                if url.starts_with("http://") || url.starts_with("https://") {
                    out.push(PikflyCommand::OpenUrl { url });
                }
            }
            "focus" => {
                let title = unquote(rest);
                if !title.is_empty() {
                    out.push(PikflyCommand::FocusWindow { title });
                }
            }
            "wait" | "sleep" => {
                let ms = rest
                    .split_whitespace()
                    .next()
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(600)
                    .clamp(150, 3000);
                out.push(PikflyCommand::Wait { ms });
            }
            "done" | "finish" | "complete" => {
                let summary = unquote(rest);
                out.push(PikflyCommand::Done { summary });
            }
            "point" => {
                let tokens: Vec<&str> = rest.splitn(3, char::is_whitespace).collect();
                if let (Some(x), Some(y)) = (
                    tokens.first().and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(1).and_then(|s| s.parse::<i32>().ok()),
                ) {
                    let label = tokens.get(2).map(|s| unquote(s)).unwrap_or_default();
                    out.push(PikflyCommand::PointGuide { x, y, label });
                }
            }
            "circle" => {
                let tokens: Vec<&str> = rest.splitn(4, char::is_whitespace).collect();
                if let (Some(x), Some(y)) = (
                    tokens.first().and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(1).and_then(|s| s.parse::<i32>().ok()),
                ) {
                    let radius = tokens.get(2).and_then(|s| s.parse::<i32>().ok()).unwrap_or(32).clamp(12, 220);
                    let label = tokens.get(3).map(|s| unquote(s)).unwrap_or_default();
                    out.push(PikflyCommand::CircleGuide { x, y, radius, label });
                }
            }
            "arrow" => {
                let tokens: Vec<&str> = rest.splitn(5, char::is_whitespace).collect();
                if let (Some(x1), Some(y1), Some(x2), Some(y2)) = (
                    tokens.first().and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(1).and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(2).and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(3).and_then(|s| s.parse::<i32>().ok()),
                ) {
                    let label = tokens.get(4).map(|s| unquote(s)).unwrap_or_default();
                    out.push(PikflyCommand::ArrowGuide { x1, y1, x2, y2, label });
                }
            }
            "highlight" => {
                let tokens: Vec<&str> = rest.splitn(5, char::is_whitespace).collect();
                if let (Some(x), Some(y), Some(w), Some(h)) = (
                    tokens.first().and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(1).and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(2).and_then(|s| s.parse::<i32>().ok()),
                    tokens.get(3).and_then(|s| s.parse::<i32>().ok()),
                ) {
                    let label = tokens.get(4).map(|s| unquote(s)).unwrap_or_default();
                    out.push(PikflyCommand::HighlightGuide {
                        x,
                        y,
                        w: w.max(12),
                        h: h.max(12),
                        label,
                    });
                }
            }
            "handoff" | "task" => {
                let task = unquote(rest);
                if !task.is_empty() {
                    out.push(PikflyCommand::Handoff { task });
                }
            }
            "say" => {
                let text = unquote(rest);
                if !text.is_empty() {
                    out.push(PikflyCommand::Say { text });
                }
            }
            _ => {}
        }
    }
    out
}

fn unquote(raw: &str) -> String {
    let t = raw.trim();
    if t.len() >= 2 && ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\''))) {
        t[1..t.len() - 1].replace("\\\"", "\"")
    } else {
        t.to_string()
    }
}

/// Detects `Esc × 2` pressed within 1.0 second as a universal emergency stop.
#[derive(Debug, Default, Clone)]
pub struct EscTwiceDetector {
    last_esc_at: Option<f64>,
}

impl EscTwiceDetector {
    pub fn record_press(&mut self, now: f64) -> bool {
        if let Some(prev) = self.last_esc_at {
            if now >= prev && (now - prev) <= 1.0 {
                self.last_esc_at = None;
                return true;
            }
        }
        self.last_esc_at = Some(now);
        false
    }

    pub fn reset(&mut self) {
        self.last_esc_at = None;
    }
}

/// Per-app notes matcher: returns notes ONLY for the currently active app (max 5).
pub fn match_app_notes(active_window: &str, app_notes: &HashMap<String, Vec<String>>) -> Vec<String> {
    let hay = active_window.trim().to_ascii_lowercase();
    if hay.is_empty() || app_notes.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for (app, notes) in app_notes {
        let key = app.trim().to_ascii_lowercase();
        if !key.is_empty() && hay.contains(&key) {
            for note in notes {
                let n = note.trim();
                if !n.is_empty() {
                    out.push(n.to_string());
                    if out.len() >= 5 {
                        return out;
                    }
                }
            }
        }
    }
    out
}

/// Returns `true` when the active window matches any excluded app name.
pub fn is_app_excluded(active_window: &str, excluded_apps: &[String]) -> bool {
    let hay = active_window.trim().to_ascii_lowercase();
    if hay.is_empty() {
        return false;
    }
    excluded_apps.iter().any(|ex| {
        let k = ex.trim().to_ascii_lowercase();
        !k.is_empty() && hay.contains(&k)
    })
}

/// Fast change-gated frame fingerprint (sampled byte-chunk delta ratio in `[0.0, 1.0]`).
pub fn frame_diff_ratio(prev: &str, curr: &str) -> f32 {
    if prev.is_empty() || curr.is_empty() {
        return 1.0;
    }
    let a = prev.as_bytes();
    let b = curr.as_bytes();
    let min_len = a.len().min(b.len());
    let max_len = a.len().max(b.len()).max(1);
    let step = (min_len / 512).max(1);
    let mut total = 0usize;
    let mut diff = 0usize;
    let mut i = 0usize;
    while i < min_len {
        total += 1;
        if a[i] != b[i] {
            diff += 1;
        }
        i += step;
    }
    let len_penalty = (max_len - min_len) as f32 / max_len as f32;
    let sample_diff = if total == 0 { 0.0 } else { diff as f32 / total as f32 };
    (sample_diff + len_penalty * 0.5).clamp(0.0, 1.0)
}

/// Validates that a `whisper-local` base URL targets a strict literal loopback host (`127.0.0.1` or `::1`)
/// over HTTP, matching Freefall's strict privacy guarantee.
pub fn validate_loopback_whisper_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Local Whisper URL must be a valid http://127.0.0.1:<port>/v1 URL.".to_string())?;
    if parsed.scheme() != "http" {
        return Err("Local Whisper only allows http:// loopback URLs.".to_string());
    }
    let host = parsed.host_str().unwrap_or("");
    if host != "127.0.0.1" && host != "[::1]" && host != "::1" {
        return Err(format!(
            "Local Whisper refuses non-loopback host \"{host}\". Only 127.0.0.1 or ::1 is allowed."
        ));
    }
    Ok(trimmed.to_string())
}

/// Builds a compact RFC 7578 multipart/form-data body for `/audio/transcriptions` without extra crate features.
pub fn build_whisper_multipart_body(wav_bytes: &[u8], language: &str, boundary: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(wav_bytes.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(b"Content-Disposition: form-data; name=\"model\"\r\n\r\nwhisper-1\r\n");
    let lang = language.trim();
    if !lang.is_empty() && !lang.eq_ignore_ascii_case("auto") {
        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(b"Content-Disposition: form-data; name=\"language\"\r\n\r\n");
        body.extend_from_slice(lang.as_bytes());
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"file\"; filename=\"pikfly.wav\"\r\nContent-Type: audio/wav\r\n\r\n",
    );
    body.extend_from_slice(wav_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

#[cfg(target_os = "windows")]
fn record_wav_clip_windows(duration_secs: u32) -> Result<Vec<u8>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let secs = duration_secs.clamp(2, 10);
    let tmp_wav = std::env::temp_dir().join(format!("pikfly-{}.wav", uuid::Uuid::new_v4().simple()));
    let path_str = tmp_wav.to_string_lossy().replace('\'', "''");
    let script = format!(
        "Add-Type -TypeDefinition '\
         using System; using System.Runtime.InteropServices; using System.Text;\
         public class PikflyMci {{\
           [DllImport(\"winmm.dll\", CharSet = CharSet.Unicode)]\
           public static extern int mciSendString(string cmd, StringBuilder ret, int retLen, IntPtr cb);\
         }}';\
         $sb = New-Object System.Text.StringBuilder 256;\
         [PikflyMci]::mciSendString('open new Type waveaudio Alias pikrec', $sb, 256, [IntPtr]::Zero) | Out-Null;\
         [PikflyMci]::mciSendString('set pikrec time format ms bitspersample 16 channels 1 samplespersec 16000', $sb, 256, [IntPtr]::Zero) | Out-Null;\
         [PikflyMci]::mciSendString('record pikrec', $sb, 256, [IntPtr]::Zero) | Out-Null;\
         Start-Sleep -Seconds {secs};\
         [PikflyMci]::mciSendString('save pikrec \"{path_str}\"', $sb, 256, [IntPtr]::Zero) | Out-Null;\
         [PikflyMci]::mciSendString('close pikrec', $sb, 256, [IntPtr]::Zero) | Out-Null;"
    );

    let status = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Could not record audio clip: {e}"))?;
    if !status.success() {
        let _ = std::fs::remove_file(&tmp_wav);
        return Err("Windows microphone capture failed.".to_string());
    }
    let bytes = std::fs::read(&tmp_wav).map_err(|e| format!("Failed reading recorded WAV: {e}"));
    let _ = std::fs::remove_file(&tmp_wav);
    bytes
}

/// Captures speech using either local Whisper (`whisper-local`, loopback-only, zero redirects, no proxy)
/// or built-in Windows `System.Speech` offline dictation.
pub fn listen_pikfly_voice_blocking(
    stt_provider: &str,
    whisper_url: &str,
    language: &str,
    timeout_secs: u32,
) -> Result<Option<String>, String> {
    if stt_provider.eq_ignore_ascii_case("whisper-local") {
        let base = validate_loopback_whisper_url(whisper_url)?;
        #[cfg(target_os = "windows")]
        let wav = record_wav_clip_windows(timeout_secs.min(6))?;
        #[cfg(not(target_os = "windows"))]
        let wav: Vec<u8> = return Err("Local Whisper mic recording is currently supported on Windows.".to_string());

        let boundary = format!("----PikflyBoundary{}", uuid::Uuid::new_v4().simple());
        let body = build_whisper_multipart_body(&wav, language, &boundary);
        let endpoint = if base.ends_with("/audio/transcriptions") {
            base
        } else {
            format!("{base}/audio/transcriptions")
        };

        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("Whisper HTTP client error: {e}"))?;

        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| format!("Runtime error: {e}"))?;

        let text = rt.block_on(async move {
            let resp = client
                .post(&endpoint)
                .header(
                    reqwest::header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(body)
                .send()
                .await
                .map_err(|e| format!("Local Whisper unreachable at {endpoint}: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Local Whisper returned HTTP {}", resp.status()));
            }
            let val: Value = resp
                .json()
                .await
                .map_err(|e| format!("Invalid Whisper JSON response: {e}"))?;
            Ok::<Option<String>, String>(
                val.get("text")
                    .and_then(Value::as_str)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
            )
        })?;
        return Ok(text);
    }

    crate::voice_audio::listen_once_windows(timeout_secs)
}

/// Six-clock performance record (Freefall-compatible timing telemetry written to `pikfly-runs.jsonl`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PikflySixClocks {
    pub timestamp: String,
    pub command: String,
    pub mode: String,
    pub status: String,
    pub observe_ms: u64,
    pub transport_ms: u64,
    pub inference_ms: u64,
    pub dispatch_ms: u64,
    pub app_response_ms: u64,
    pub feedback_ms: u64,
    pub total_ms: u64,
}

fn six_clocks_log_path() -> std::path::PathBuf {
    app_data_dir().join("pikfly-runs.jsonl")
}

pub fn append_six_clock_log(entry: &PikflySixClocks) {
    let path = six_clocks_log_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(line) = serde_json::to_string(entry) {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(f, "{line}");
        }
    }
}

pub fn load_recent_six_clocks(limit: usize) -> Vec<PikflySixClocks> {
    let path = six_clocks_log_path();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    let mut parsed: Vec<PikflySixClocks> = raw
        .lines()
        .rev()
        .take(limit.max(1))
        .filter_map(|l| serde_json::from_str::<PikflySixClocks>(l).ok())
        .collect();
    parsed.reverse();
    parsed
}

/// System-wide global hotkey watcher (`Ctrl+Space` talk + `Esc × 2` stop from ANY app on Windows).
/// Runs ONLY while `active` is true and exits cleanly when Pikfly is turned Off.
pub struct GlobalHotkeyWatcher {
    active: Arc<AtomicBool>,
}

impl GlobalHotkeyWatcher {
    pub fn start(tx: UnboundedSender<AppEvent>, ctx: egui::Context) -> Self {
        let active = Arc::new(AtomicBool::new(true));
        let flag = Arc::clone(&active);

        #[cfg(target_os = "windows")]
        std::thread::spawn(move || {
            use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
                GetAsyncKeyState, VK_CONTROL, VK_ESCAPE, VK_SPACE,
            };

            let mut prev_talk = false;
            let mut prev_esc = false;
            let mut last_esc_at: Option<Instant> = None;

            while flag.load(Ordering::Relaxed) {
                let ctrl_down = unsafe { (GetAsyncKeyState(VK_CONTROL as i32) as u16 & 0x8000) != 0 };
                let space_down = unsafe { (GetAsyncKeyState(VK_SPACE as i32) as u16 & 0x8000) != 0 };
                let esc_down = unsafe { (GetAsyncKeyState(VK_ESCAPE as i32) as u16 & 0x8000) != 0 };

                let talk_now = ctrl_down && space_down;
                if talk_now && !prev_talk {
                    let _ = tx.send(AppEvent::PikflyGlobalHotkeyTalk);
                    ctx.request_repaint();
                }
                prev_talk = talk_now;

                if esc_down && !prev_esc {
                    let now = Instant::now();
                    if let Some(prev) = last_esc_at {
                        if now.duration_since(prev) <= Duration::from_secs(1) {
                            last_esc_at = None;
                            let _ = tx.send(AppEvent::PikflyGlobalHotkeyStop);
                            ctx.request_repaint();
                        } else {
                            last_esc_at = Some(now);
                        }
                    } else {
                        last_esc_at = Some(now);
                    }
                }
                prev_esc = esc_down;

                std::thread::sleep(Duration::from_millis(28));
            }
        });

        #[cfg(not(target_os = "windows"))]
        let _ = (flag, tx, ctx);

        Self { active }
    }

    pub fn stop(&self) {
        self.active.store(false, Ordering::Relaxed);
    }
}

impl Drop for GlobalHotkeyWatcher {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Debug, Clone)]
pub struct ScreenGeometry {
    pub origin_x: i32,
    pub origin_y: i32,
    pub capture_width: i32,
    pub capture_height: i32,
    pub scale_x: f64,
    pub scale_y: f64,
}

impl Default for ScreenGeometry {
    fn default() -> Self {
        Self {
            origin_x: 0,
            origin_y: 0,
            capture_width: 1920,
            capture_height: 1080,
            scale_x: 1.0,
            scale_y: 1.0,
        }
    }
}

impl ScreenGeometry {
    pub fn map_point(&self, x: i32, y: i32) -> (i32, i32) {
        let sx = if self.scale_x.is_finite() && self.scale_x > 0.0 { self.scale_x } else { 1.0 };
        let sy = if self.scale_y.is_finite() && self.scale_y > 0.0 { self.scale_y } else { 1.0 };
        let min_x = self.origin_x;
        let min_y = self.origin_y;
        let max_x = self.origin_x + self.capture_width.max(1) - 1;
        let max_y = self.origin_y + self.capture_height.max(1) - 1;
        (
            (self.origin_x + (x as f64 * sx).round() as i32).clamp(min_x, max_x),
            (self.origin_y + (y as f64 * sy).round() as i32).clamp(min_y, max_y),
        )
    }

    pub fn screen_to_image(&self, sx: i32, sy: i32) -> (i32, i32) {
        let scale_x = if self.scale_x.is_finite() && self.scale_x > 0.0 { self.scale_x } else { 1.0 };
        let scale_y = if self.scale_y.is_finite() && self.scale_y > 0.0 { self.scale_y } else { 1.0 };
        (
            (((sx - self.origin_x) as f64) / scale_x).round() as i32,
            (((sy - self.origin_y) as f64) / scale_y).round() as i32,
        )
    }
}

#[derive(Debug, Clone)]
pub struct PikflyScreenContext {
    pub image_base64: Option<String>,
    pub mime_type: String,
    pub screen_size: String,
    pub active_window: String,
    pub open_windows: Vec<String>,
    pub ui_summary: String,
    pub geo: ScreenGeometry,
    pub excluded_reason: Option<String>,
    pub observe_ms: u64,
}

/// Captures a desktop frame + active window + open windows + image-aligned UI tree
/// respecting Private Single-App mode and Excluded Apps.
pub async fn capture_screen_context_with_privacy(
    private_app: &str,
    excluded_apps: &[String],
) -> PikflyScreenContext {
    let started = Instant::now();
    let mut ctx = PikflyScreenContext {
        image_base64: None,
        mime_type: "image/jpeg".to_string(),
        screen_size: String::new(),
        active_window: String::new(),
        open_windows: Vec::new(),
        ui_summary: String::new(),
        geo: ScreenGeometry::default(),
        excluded_reason: None,
        observe_ms: 0,
    };

    let mut target_hwnd: Option<i64> = None;
    let priv_trimmed = private_app.trim();
    if let Ok(win_res) = call_local_desktop_worker("windows", &json!({}), 8).await {
        if let Some(arr) = win_res.get("windows").and_then(Value::as_array) {
            let needle = priv_trimmed.to_ascii_lowercase();
            for w in arr {
                let title = w.get("title").and_then(Value::as_str).unwrap_or("").trim();
                let proc_name = w.get("processName").and_then(Value::as_str).unwrap_or("").trim();
                let minimized = w.get("minimized").and_then(Value::as_bool).unwrap_or(false);
                let proc_low = proc_name.to_ascii_lowercase();
                let title_low = title.to_ascii_lowercase();
                if proc_low == "pikpam"
                    || proc_low == "cua-driver"
                    || title_low == "pikfly"
                    || title_low == "pikfly overlay"
                {
                    continue;
                }
                if !title.is_empty() && ctx.open_windows.len() < 14 {
                    let state_tag = if minimized { " (minimized)" } else { "" };
                    ctx.open_windows.push(format!("\"{title}\" [{proc_name}]{state_tag}"));
                }
                if !needle.is_empty()
                    && target_hwnd.is_none()
                    && !minimized
                    && (title_low.contains(&needle) || proc_low.contains(&needle))
                {
                    target_hwnd = w.get("hwnd").and_then(Value::as_i64);
                    ctx.active_window = format!("{proc_name}: {title}");
                }
            }
        }
    }
    if !priv_trimmed.is_empty() && target_hwnd.is_none() {
        // Private mode NEVER falls back to sharing the full display.
        ctx.excluded_reason = Some(format!(
            "Private mode is locked to \"{priv_trimmed}\", but no visible window for that app was found."
        ));
        ctx.observe_ms = started.elapsed().as_millis() as u64;
        return ctx;
    }

    let cap_params = if let Some(hwnd) = target_hwnd {
        json!({ "mode": "window", "hwnd": hwnd, "maxWidth": 1280, "quality": 78, "format": "jpeg", "drawGrid": true, "skipPikpam": true })
    } else {
        json!({ "mode": "screen", "maxWidth": 1280, "quality": 78, "format": "jpeg", "drawGrid": true, "skipPikpam": true })
    };

    if let Ok(shot) = call_local_desktop_worker("capture", &cap_params, 12).await {
        if let Some(aw) = shot.get("activeWindow") {
            let title = aw.get("title").and_then(Value::as_str).unwrap_or("");
            let proc_name = aw.get("processName").and_then(Value::as_str).unwrap_or("");
            if !title.is_empty() || !proc_name.is_empty() {
                let label = format!("{proc_name}: {title}");
                if priv_trimmed.is_empty() && is_app_excluded(&label, excluded_apps) {
                    ctx.active_window = label;
                    ctx.excluded_reason = Some(format!(
                        "Capture skipped: foreground app ({proc_name}) is in your Excluded Apps list."
                    ));
                    ctx.observe_ms = started.elapsed().as_millis() as u64;
                    return ctx;
                }
                if ctx.active_window.is_empty() {
                    ctx.active_window = label;
                }
            }
        }
        if let Some(b64) = shot.get("base64").and_then(Value::as_str) {
            ctx.image_base64 = Some(b64.to_string());
        }
        if let Some(mime) = shot.get("mimeType").and_then(Value::as_str) {
            ctx.mime_type = mime.to_string();
        }
        let w = shot.get("width").and_then(Value::as_i64).unwrap_or(0);
        let h = shot.get("height").and_then(Value::as_i64).unwrap_or(0);
        if w > 0 && h > 0 {
            ctx.screen_size = format!("{w}x{h}");
        }
        ctx.geo = ScreenGeometry {
            origin_x: shot.get("originX").and_then(Value::as_i64).unwrap_or(0) as i32,
            origin_y: shot.get("originY").and_then(Value::as_i64).unwrap_or(0) as i32,
            capture_width: shot.get("captureWidth").and_then(Value::as_i64).unwrap_or(1920) as i32,
            capture_height: shot.get("captureHeight").and_then(Value::as_i64).unwrap_or(1080) as i32,
            scale_x: shot.get("scaleX").and_then(Value::as_f64).unwrap_or(1.0),
            scale_y: shot.get("scaleY").and_then(Value::as_f64).unwrap_or(1.0),
        };
    }

    let tree_params = if let Some(hwnd) = target_hwnd {
        json!({ "hwnd": hwnd, "maxDepth": 5, "maxNodes": 60, "budgetMs": 500, "skipPikpam": true })
    } else {
        json!({ "maxDepth": 5, "maxNodes": 60, "budgetMs": 500, "skipPikpam": true })
    };
    if let Ok(tree) = call_local_desktop_worker("ui_tree", &tree_params, 8).await {
        if let Some(elems) = tree.get("elements").and_then(Value::as_array) {
            let mut lines = Vec::new();
            for el in elems.iter().take(50) {
                let name = el.get("name").and_then(Value::as_str).unwrap_or("").trim();
                let kind = el.get("controlType").and_then(Value::as_str).unwrap_or("");
                if name.is_empty() {
                    continue;
                }
                let raw_x = el.pointer("/center/x").and_then(Value::as_i64).unwrap_or(0) as i32;
                let raw_y = el.pointer("/center/y").and_then(Value::as_i64).unwrap_or(0) as i32;
                // Convert physical screen coordinates into the EXACT screenshot coordinate space!
                let (ix, iy) = ctx.geo.screen_to_image(raw_x, raw_y);
                lines.push(format!("- [{kind}] \"{name}\" @({ix},{iy})"));
            }
            ctx.ui_summary = lines.join("\n");
        }
    }

    ctx.observe_ms = started.elapsed().as_millis() as u64;
    ctx
}

pub async fn capture_screen_context() -> PikflyScreenContext {
    capture_screen_context_with_privacy("", &[]).await
}

#[derive(Debug, Clone)]
pub struct PikflyStepOutcome {
    pub summary: String,
    pub spoken: Option<String>,
    pub aborted_by_user: bool,
    pub dry_run_only: bool,
    pub screen_point: Option<(i32, i32)>,
}

/// Executes a single approved `PikflyCommand` on the local desktop worker.
pub async fn execute_pikfly_command(
    cmd: &PikflyCommand,
    mode: PikflyMode,
    geo: &ScreenGeometry,
) -> Result<PikflyStepOutcome, String> {
    if let PikflyCommand::Done { summary } = cmd {
        let msg = if summary.is_empty() { "Done.".to_string() } else { summary.clone() };
        return Ok(PikflyStepOutcome {
            summary: msg.clone(),
            spoken: Some(msg),
            aborted_by_user: false,
            dry_run_only: false,
            screen_point: None,
        });
    }
    if let PikflyCommand::Say { text } = cmd {
        return Ok(PikflyStepOutcome {
            summary: text.clone(),
            spoken: Some(text.clone()),
            aborted_by_user: false,
            dry_run_only: false,
            screen_point: None,
        });
    }
    if let PikflyCommand::PointGuide { x, y, label } = cmd {
        let pt = geo.map_point(*x, *y);
        let msg = if label.is_empty() {
            format!("Look at ({}, {})", pt.0, pt.1)
        } else {
            format!("{label} ({}, {})", pt.0, pt.1)
        };
        return Ok(PikflyStepOutcome {
            summary: msg.clone(),
            spoken: Some(msg),
            aborted_by_user: false,
            dry_run_only: true,
            screen_point: Some(pt),
        });
    }
    if let PikflyCommand::CircleGuide { x, y, label, .. } = cmd {
        let pt = geo.map_point(*x, *y);
        return Ok(PikflyStepOutcome {
            summary: format!("Circled \"{label}\" at ({}, {})", pt.0, pt.1),
            spoken: (!label.is_empty()).then(|| label.clone()),
            aborted_by_user: false,
            dry_run_only: true,
            screen_point: Some(pt),
        });
    }
    if let PikflyCommand::ArrowGuide { x2, y2, label, .. } = cmd {
        let pt = geo.map_point(*x2, *y2);
        return Ok(PikflyStepOutcome {
            summary: format!("Arrow pointing to \"{label}\""),
            spoken: (!label.is_empty()).then(|| label.clone()),
            aborted_by_user: false,
            dry_run_only: true,
            screen_point: Some(pt),
        });
    }
    if let PikflyCommand::HighlightGuide { x, y, w, h, label } = cmd {
        let pt = geo.map_point(*x + *w / 2, *y + *h / 2);
        return Ok(PikflyStepOutcome {
            summary: format!("Highlighted \"{label}\""),
            spoken: (!label.is_empty()).then(|| label.clone()),
            aborted_by_user: false,
            dry_run_only: true,
            screen_point: Some(pt),
        });
    }
    if mode == PikflyMode::DryRun || mode == PikflyMode::Guide {
        let pt = cmd.target_image_point().map(|(ix, iy)| geo.map_point(ix, iy));
        return Ok(PikflyStepOutcome {
            summary: format!("[{}] Would run: {}", mode.label(), cmd.describe()),
            spoken: None,
            aborted_by_user: false,
            dry_run_only: true,
            screen_point: pt,
        });
    }

    let prefer_invoke = mode == PikflyMode::Background;
    match cmd {
        PikflyCommand::ClickElement { name } => {
            let res = call_local_desktop_worker(
                "click_element",
                &json!({ "name": name, "preferInvoke": prefer_invoke, "smooth": mode == PikflyMode::Drive }),
                10,
            )
            .await?;
            tokio::time::sleep(Duration::from_millis(280)).await;
            let aborted = res.get("abortedByUser").and_then(Value::as_bool).unwrap_or(false);
            let pt = res
                .get("x")
                .and_then(Value::as_i64)
                .zip(res.get("y").and_then(Value::as_i64))
                .map(|(x, y)| (x as i32, y as i32));
            Ok(PikflyStepOutcome {
                summary: format!("Clicked \"{name}\""),
                spoken: None,
                aborted_by_user: aborted,
                dry_run_only: false,
                screen_point: pt,
            })
        }
        PikflyCommand::Click { x, y, button, double, label } => {
            if prefer_invoke && !label.is_empty() {
                if let Ok(res) = call_local_desktop_worker(
                    "click_element",
                    &json!({ "name": label, "preferInvoke": true, "smooth": false }),
                    8,
                )
                .await
                {
                    tokio::time::sleep(Duration::from_millis(280)).await;
                    let aborted = res.get("abortedByUser").and_then(Value::as_bool).unwrap_or(false);
                    let pt = res
                        .get("x")
                        .and_then(Value::as_i64)
                        .zip(res.get("y").and_then(Value::as_i64))
                        .map(|(x, y)| (x as i32, y as i32));
                    return Ok(PikflyStepOutcome {
                        summary: format!("Pressed \"{label}\" in background"),
                        spoken: None,
                        aborted_by_user: aborted,
                        dry_run_only: false,
                        screen_point: pt,
                    });
                }
            }
            let (sx, sy) = match (x, y) {
                (Some(ix), Some(iy)) => geo.map_point(*ix, *iy),
                _ => {
                    let cur = call_local_desktop_worker("cursor", &json!({}), 5).await?;
                    (
                        cur.pointer("/cursor/x").and_then(Value::as_i64).unwrap_or(0) as i32,
                        cur.pointer("/cursor/y").and_then(Value::as_i64).unwrap_or(0) as i32,
                    )
                }
            };
            let act = if *double {
                "double_click"
            } else if *button == 3 {
                "right_click"
            } else {
                "click"
            };
            let res = call_local_desktop_worker(
                "input",
                &json!({ "action": act, "x": sx, "y": sy, "button": button, "smooth": mode == PikflyMode::Drive }),
                10,
            )
            .await?;
            tokio::time::sleep(Duration::from_millis(280)).await;
            let aborted = res.get("abortedByUser").and_then(Value::as_bool).unwrap_or(false);
            Ok(PikflyStepOutcome {
                summary: cmd.describe(),
                spoken: None,
                aborted_by_user: aborted,
                dry_run_only: false,
                screen_point: Some((sx, sy)),
            })
        }
        PikflyCommand::TypeText { text } => {
            call_local_desktop_worker("input", &json!({ "action": "type", "text": text, "skipPikpam": true }), 10).await?;
            tokio::time::sleep(Duration::from_millis(160)).await;
            Ok(PikflyStepOutcome {
                summary: cmd.describe(),
                spoken: None,
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::PressKey { key } => {
            call_local_desktop_worker("input", &json!({ "action": "key", "key": key, "skipPikpam": true }), 8).await?;
            tokio::time::sleep(Duration::from_millis(240)).await;
            Ok(PikflyStepOutcome {
                summary: cmd.describe(),
                spoken: None,
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::Scroll { direction, amount } => {
            let cur = call_local_desktop_worker("cursor", &json!({}), 5).await.ok();
            let cx = cur.as_ref().and_then(|v| v.pointer("/cursor/x").and_then(Value::as_i64)).unwrap_or(640) as i32;
            let cy = cur.as_ref().and_then(|v| v.pointer("/cursor/y").and_then(Value::as_i64)).unwrap_or(400) as i32;
            let (dy, dx) = match direction.as_str() {
                "up" => (-*amount, 0),
                "left" => (0, -*amount),
                "right" => (0, *amount),
                _ => (*amount, 0),
            };
            let res = call_local_desktop_worker(
                "input",
                &json!({ "action": "scroll", "x": cx, "y": cy, "delta": dy, "deltaX": dx, "smooth": false }),
                8,
            )
            .await?;
            let aborted = res.get("abortedByUser").and_then(Value::as_bool).unwrap_or(false);
            Ok(PikflyStepOutcome {
                summary: cmd.describe(),
                spoken: None,
                aborted_by_user: aborted,
                dry_run_only: false,
                screen_point: Some((cx, cy)),
            })
        }
        PikflyCommand::Drag { x, y, end_x, end_y } => {
            let (sx, sy) = geo.map_point(*x, *y);
            let (ex, ey) = geo.map_point(*end_x, *end_y);
            let res = call_local_desktop_worker(
                "input",
                &json!({ "action": "drag", "x": sx, "y": sy, "endX": ex, "endY": ey, "smooth": true }),
                10,
            )
            .await?;
            let aborted = res.get("abortedByUser").and_then(Value::as_bool).unwrap_or(false);
            Ok(PikflyStepOutcome {
                summary: cmd.describe(),
                spoken: None,
                aborted_by_user: aborted,
                dry_run_only: false,
                screen_point: Some((ex, ey)),
            })
        }
        PikflyCommand::LaunchApp { app } => {
            call_local_desktop_worker("input", &json!({ "action": "launch", "app": app }), 10).await?;
            tokio::time::sleep(Duration::from_millis(1000)).await;
            Ok(PikflyStepOutcome {
                summary: format!("Opened {app}"),
                spoken: Some(format!("Opened {app}")),
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::OpenUrl { url } => {
            call_local_desktop_worker("input", &json!({ "action": "open_url", "url": url }), 10).await?;
            tokio::time::sleep(Duration::from_millis(1100)).await;
            Ok(PikflyStepOutcome {
                summary: format!("Opened {url}"),
                spoken: None,
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::FocusWindow { title } => {
            call_local_desktop_worker("focus_window", &json!({ "title": title }), 8).await?;
            tokio::time::sleep(Duration::from_millis(240)).await;
            Ok(PikflyStepOutcome {
                summary: format!("Focused {title}"),
                spoken: None,
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::Wait { ms } => {
            tokio::time::sleep(Duration::from_millis((*ms).clamp(150, 3000))).await;
            Ok(PikflyStepOutcome {
                summary: format!("Waited {ms}ms"),
                spoken: None,
                aborted_by_user: false,
                dry_run_only: false,
                screen_point: None,
            })
        }
        PikflyCommand::PointGuide { .. }
        | PikflyCommand::CircleGuide { .. }
        | PikflyCommand::ArrowGuide { .. }
        | PikflyCommand::HighlightGuide { .. }
        | PikflyCommand::Say { .. }
        | PikflyCommand::Done { .. }
        | PikflyCommand::Handoff { .. } => unreachable!(),
    }
}

#[derive(Debug, Clone)]
pub enum GuideOverlayItem {
    Point { x: f32, y: f32, label: String, expires_at: f64 },
    Circle { x: f32, y: f32, radius: f32, label: String, expires_at: f64 },
    Arrow { x1: f32, y1: f32, x2: f32, y2: f32, label: String, expires_at: f64 },
    Highlight { x: f32, y: f32, w: f32, h: f32, label: String, expires_at: f64 },
}

impl GuideOverlayItem {
    pub fn expires_at(&self) -> f64 {
        match self {
            Self::Point { expires_at, .. }
            | Self::Circle { expires_at, .. }
            | Self::Arrow { expires_at, .. }
            | Self::Highlight { expires_at, .. } => *expires_at,
        }
    }
}

#[derive(Debug, Clone)]
pub struct PikflyStepEntry {
    pub label: String,
    pub detail: String,
    pub status: &'static str, // "done" | "preview" | "blocked" | "error"
    pub latency_ms: u64,
}

#[derive(Debug, Clone)]
pub struct PikflyPendingConfirm {
    pub command: PikflyCommand,
    pub reason: String,
    pub enable_drive_on_approve: bool,
    pub expires_at: f64,
    pub screen_point: Option<(i32, i32)>,
}

#[derive(Default)]
pub struct PikflyState {
    pub phase: PikflyPhase,
    pub mode: PikflyMode,
    pub selected_agent_id: Option<String>,
    pub input: String,
    pub status_line: String,
    pub collapsed: bool,
    pub show_clocks: bool,
    pub steps: Vec<PikflyStepEntry>,
    pub recent_clocks: Vec<PikflySixClocks>,
    pub queue: Vec<PikflyCommand>,
    pub pending_confirm: Option<PikflyPendingConfirm>,
    pub last_geo: ScreenGeometry,
    pub last_scroll: Option<(String, i32)>,
    pub esc_detector: EscTwiceDetector,
    pub generation: u64,
    // Multi-turn streaming + verify tracking
    pub active_task_prompt: String,
    pub completed_task_steps: Vec<String>,
    pub verify_round: u8,
    pub plan_streaming: bool,
    pub saw_done: bool,
    pub acted_this_round: bool,
    pub last_observe_ms: u64,
    pub last_inference_ms: u64,
    // Continuous Live mode tracking
    pub last_live_frame_b64: String,
    pub last_live_poll_at: f64,
    pub live_frame_in_flight: bool,
    pub live_listen_in_flight: bool,
    pub live_frames_changed: u64,
    // Flying screen overlay state
    pub companion_pos: Option<Pos2>,
    pub companion_target: Option<Pos2>,
    pub companion_trail: Vec<(Pos2, f64)>,
    pub companion_visible_until: f64,
    pub overlay_items: Vec<GuideOverlayItem>,
    // Global OS hotkey watcher
    pub hotkey_watcher: Option<GlobalHotkeyWatcher>,
}

impl PikflyState {
    pub fn stop_all(&mut self, reason: &str) {
        self.generation = self.generation.wrapping_add(1);
        self.queue.clear();
        self.pending_confirm = None;
        self.plan_streaming = false;
        self.verify_round = 0;
        self.saw_done = false;
        self.acted_this_round = false;
        self.completed_task_steps.clear();
        self.esc_detector.reset();
        self.companion_visible_until = 0.0;
        self.overlay_items.clear();
        self.phase = PikflyPhase::Paused;
        self.status_line = reason.to_string();
    }

    pub fn push_step(&mut self, label: String, detail: String, status: &'static str, latency_ms: u64) {
        self.steps.push(PikflyStepEntry { label, detail, status, latency_ms });
        if self.steps.len() > 24 {
            let excess = self.steps.len() - 24;
            self.steps.drain(0..excess);
        }
    }

    pub fn record_clocks(&mut self, clocks: PikflySixClocks) {
        append_six_clock_log(&clocks);
        self.recent_clocks.push(clocks);
        if self.recent_clocks.len() > 25 {
            let excess = self.recent_clocks.len() - 25;
            self.recent_clocks.drain(0..excess);
        }
    }

    pub fn fly_to(&mut self, sx: i32, sy: i32, now: f64, hold_secs: f64) {
        let pt = pos2(sx as f32, sy as f32);
        if self.companion_pos.is_none() {
            self.companion_pos = Some(pos2((sx as f32 - 120.0).max(40.0), (sy as f32 - 60.0).max(40.0)));
        }
        self.companion_target = Some(pt);
        self.companion_visible_until = self.companion_visible_until.max(now + hold_secs);
    }

    pub fn add_overlay_for_command(&mut self, cmd: &PikflyCommand, now: f64) {
        let expires = now + 7.5;
        match cmd {
            PikflyCommand::PointGuide { x, y, label } => {
                let (sx, sy) = self.last_geo.map_point(*x, *y);
                self.fly_to(sx, sy, now, 7.5);
                self.overlay_items.push(GuideOverlayItem::Point {
                    x: sx as f32,
                    y: sy as f32,
                    label: label.clone(),
                    expires_at: expires,
                });
            }
            PikflyCommand::CircleGuide { x, y, radius, label } => {
                let (sx, sy) = self.last_geo.map_point(*x, *y);
                let r = (*radius as f64 * self.last_geo.scale_x.max(0.5)) as f32;
                self.fly_to(sx, sy, now, 7.5);
                self.overlay_items.push(GuideOverlayItem::Circle {
                    x: sx as f32,
                    y: sy as f32,
                    radius: r.clamp(16.0, 220.0),
                    label: label.clone(),
                    expires_at: expires,
                });
            }
            PikflyCommand::ArrowGuide { x1, y1, x2, y2, label } => {
                let (sx1, sy1) = self.last_geo.map_point(*x1, *y1);
                let (sx2, sy2) = self.last_geo.map_point(*x2, *y2);
                self.fly_to(sx2, sy2, now, 7.5);
                self.overlay_items.push(GuideOverlayItem::Arrow {
                    x1: sx1 as f32,
                    y1: sy1 as f32,
                    x2: sx2 as f32,
                    y2: sy2 as f32,
                    label: label.clone(),
                    expires_at: expires,
                });
            }
            PikflyCommand::HighlightGuide { x, y, w, h, label } => {
                let (sx, sy) = self.last_geo.map_point(*x, *y);
                let sw = (*w as f64 * self.last_geo.scale_x.max(0.5)) as f32;
                let sh = (*h as f64 * self.last_geo.scale_y.max(0.5)) as f32;
                self.fly_to(sx + (sw * 0.5) as i32, sy + (sh * 0.5) as i32, now, 7.5);
                self.overlay_items.push(GuideOverlayItem::Highlight {
                    x: sx as f32,
                    y: sy as f32,
                    w: sw.max(16.0),
                    h: sh.max(16.0),
                    label: label.clone(),
                    expires_at: expires,
                });
            }
            other => {
                if let Some((ix, iy)) = other.target_image_point() {
                    let (sx, sy) = self.last_geo.map_point(ix, iy);
                    self.fly_to(sx, sy, now, 3.2);
                    self.overlay_items.push(GuideOverlayItem::Point {
                        x: sx as f32,
                        y: sy as f32,
                        label: other.describe(),
                        expires_at: now + 3.2,
                    });
                }
            }
        }
        if self.overlay_items.len() > 8 {
            let excess = self.overlay_items.len() - 8;
            self.overlay_items.drain(0..excess);
        }
    }

    pub fn has_active_overlay(&self, now: f64) -> bool {
        now < self.companion_visible_until
            || self.overlay_items.iter().any(|it| now < it.expires_at())
            || self.pending_confirm.as_ref().is_some_and(|c| c.screen_point.is_some())
    }
}

#[derive(Debug, Default)]
pub struct PikflyAction {
    pub submit_prompt: Option<String>,
    pub start_voice: bool,
    pub stop_all: bool,
    pub set_mode: Option<PikflyMode>,
    pub select_agent_id: Option<String>,
    pub toggle_speak: bool,
    pub toggle_live: bool,
    pub approve_confirm: bool,
    pub cancel_confirm: bool,
    pub turn_off: bool,
}

fn paint_pikfly_orb(painter: &egui::Painter, center: Pos2, radius: f32, phase: PikflyPhase, time: f64) {
    let col = phase.color();
    let t = time as f32;
    match phase {
        PikflyPhase::Listening => {
            let r1 = radius + 4.0 + ((t * 4.0).sin() * 0.5 + 0.5) * 5.0;
            let r2 = radius + 8.0 + ((t * 4.0 + 1.4).sin() * 0.5 + 0.5) * 4.0;
            painter.circle_stroke(center, r1, Stroke::new(1.5, with_alpha(col, 130)));
            painter.circle_stroke(center, r2, Stroke::new(1.0, with_alpha(col, 60)));
        }
        PikflyPhase::Thinking | PikflyPhase::Working => {
            let pulse = (t * 5.0).sin() * 0.5 + 0.5;
            painter.circle_filled(center, radius + 3.0 + pulse * 3.0, with_alpha(col, 48));
        }
        PikflyPhase::Confirm => {
            let pulse = (t * 3.0).sin() * 0.5 + 0.5;
            painter.circle_stroke(center, radius + 3.5 + pulse * 2.5, Stroke::new(1.8, with_alpha(col, 170)));
        }
        _ => {
            painter.circle_filled(center, radius + 2.0, with_alpha(col, 32));
        }
    }
    painter.circle_filled(center, radius, col);
    let wing_col = Color32::from_rgb(0x11, 0x12, 0x16);
    let r_eye = (radius * 0.22).max(2.0);
    let eye_dy = match phase {
        PikflyPhase::Working => -radius * 0.12,
        PikflyPhase::Paused => radius * 0.08,
        _ => 0.0,
    };
    painter.circle_filled(pos2(center.x - radius * 0.30, center.y + eye_dy), r_eye, wing_col);
    painter.circle_filled(pos2(center.x + radius * 0.30, center.y + eye_dy), r_eye, wing_col);
}

/// Renders the transparent click-through full-monitor flying companion & Guide overlay
/// whenever Pikfly is flying to a target, drawing Guide shapes, or highlighting a Confirm spot.
pub fn show_pikfly_screen_overlay(
    ctx: &egui::Context,
    state: &mut PikflyState,
    active_agent: Option<&Teammate>,
    time: f64,
) {
    state.overlay_items.retain(|it| time < it.expires_at());
    state.companion_trail.retain(|(_, ts)| time - *ts < 0.65);

    if !state.has_active_overlay(time) {
        return;
    }
    // Never render a full-screen always-on-top overlay while Drive or Background mode
    // is actively capturing, clicking, or typing, so Windows focus, screenshots,
    // and mouse input are never intercepted.
    if matches!(state.mode, PikflyMode::Drive | PikflyMode::Background)
        && matches!(state.phase, PikflyPhase::Working | PikflyPhase::Thinking)
        && state.pending_confirm.is_none()
    {
        return;
    }

    // Spring-glide the flying companion toward target
    if let Some(target) = state.companion_target {
        let cur = state.companion_pos.unwrap_or(target);
        let delta = target - cur;
        let next = if delta.length() < 1.5 {
            target
        } else {
            cur + delta * 0.24
        };
        if (next - cur).length() > 2.0 {
            state.companion_trail.push((cur, time));
            if state.companion_trail.len() > 22 {
                state.companion_trail.remove(0);
            }
        }
        state.companion_pos = Some(next);
    }

    let ppp = ctx.pixels_per_point().max(1.0);
    let mon_x = state.last_geo.origin_x as f32 / ppp;
    let mon_y = state.last_geo.origin_y as f32 / ppp;
    let mon_w = (state.last_geo.capture_width.max(800) as f32 / ppp).max(640.0);
    let mon_h = (state.last_geo.capture_height.max(600) as f32 / ppp).max(480.0);

    let vp_id = ViewportId::from_hash_of("pikfly_screen_overlay");
    let builder = ViewportBuilder::default()
        .with_title("Pikfly Overlay")
        .with_position([mon_x, mon_y])
        .with_inner_size([mon_w, mon_h])
        .with_always_on_top()
        .with_active(false)
        .with_decorations(false)
        .with_transparent(true)
        .with_mouse_passthrough(true)
        .with_taskbar(false)
        .with_resizable(false);

    let accent = active_agent
        .and_then(|a| a.avatar.color.as_deref())
        .map(|c| parse_hex_color(Some(c), ACCENT_COBALT()))
        .unwrap_or_else(ACCENT_COBALT);

    ctx.show_viewport_immediate(vp_id, builder, |ov_ctx, _class| {
        ov_ctx.request_repaint();
        egui::CentralPanel::default()
            .frame(egui::Frame::NONE.fill(Color32::TRANSPARENT))
            .show(ov_ctx, |ui| {
                let p = ui.painter();
                let to_local = |sx: f32, sy: f32| -> Pos2 {
                    pos2((sx / ppp) - mon_x, (sy / ppp) - mon_y)
                };
                let t = time as f32;

                // 1. Draw Guide & Target Annotations
                for item in &state.overlay_items {
                    match item {
                        GuideOverlayItem::Point { x, y, label, .. } => {
                            let c = to_local(*x, *y);
                            let pulse = 10.0 + ((t * 4.0).sin() * 0.5 + 0.5) * 10.0;
                            p.circle_stroke(c, pulse, Stroke::new(2.2, with_alpha(accent, 210)));
                            p.circle_filled(c, 4.0, accent);
                            if !label.is_empty() {
                                paint_overlay_pill(p, pos2(c.x + 16.0, c.y - 18.0), label, accent);
                            }
                        }
                        GuideOverlayItem::Circle { x, y, radius, label, .. } => {
                            let c = to_local(*x, *y);
                            let r = (*radius / ppp).max(16.0);
                            p.circle_filled(c, r, with_alpha(accent, 28));
                            p.circle_stroke(c, r, Stroke::new(2.6, with_alpha(accent, 230)));
                            if !label.is_empty() {
                                paint_overlay_pill(p, pos2(c.x, c.y - r - 18.0), label, accent);
                            }
                        }
                        GuideOverlayItem::Arrow { x1, y1, x2, y2, label, .. } => {
                            let a = to_local(*x1, *y1);
                            let b = to_local(*x2, *y2);
                            p.line_segment([a, b], Stroke::new(3.0, accent));
                            let dir = (b - a).normalized();
                            let perp = vec2(-dir.y, dir.x);
                            let tip1 = b - dir * 12.0 + perp * 6.0;
                            let tip2 = b - dir * 12.0 - perp * 6.0;
                            p.line_segment([b, tip1], Stroke::new(3.0, accent));
                            p.line_segment([b, tip2], Stroke::new(3.0, accent));
                            if !label.is_empty() {
                                paint_overlay_pill(p, pos2(b.x + 12.0, b.y - 16.0), label, accent);
                            }
                        }
                        GuideOverlayItem::Highlight { x, y, w, h, label, .. } => {
                            let tl = to_local(*x, *y);
                            let rect = Rect::from_min_size(tl, vec2(*w / ppp, *h / ppp));
                            p.rect_filled(rect, CornerRadius::same(8), with_alpha(accent, 36));
                            p.rect_stroke(rect, CornerRadius::same(8), Stroke::new(2.4, accent), StrokeKind::Outside);
                            if !label.is_empty() {
                                paint_overlay_pill(p, pos2(rect.min.x, rect.min.y - 18.0), label, accent);
                            }
                        }
                    }
                }

                // 2. Confirm target marker with live countdown badge on screen
                if let Some(pending) = &state.pending_confirm {
                    if let Some((sx, sy)) = pending.screen_point {
                        let c = to_local(sx as f32, sy as f32);
                        let rem = (pending.expires_at - time).max(0.0).ceil() as i32;
                        let pulse = 14.0 + ((t * 4.0).sin() * 0.5 + 0.5) * 6.0;
                        p.circle_stroke(c, pulse, Stroke::new(2.6, ACCENT_AMBER()));
                        paint_overlay_pill(
                            p,
                            pos2(c.x + 18.0, c.y - 20.0),
                            &format!("Confirm ({rem}s): {}", pending.command.describe()),
                            ACCENT_AMBER(),
                        );
                    }
                }

                // 3. Flying Companion trail + active character avatar
                for (trail_pt, ts) in &state.companion_trail {
                    let age = ((time - *ts) / 0.65).clamp(0.0, 1.0) as f32;
                    let alpha = ((1.0 - age) * 140.0) as u8;
                    let r = (1.0 - age) * 5.0 + 1.5;
                    p.circle_filled(to_local(trail_pt.x, trail_pt.y), r, with_alpha(accent, alpha));
                }
                if time < state.companion_visible_until {
                    if let Some(c_pos) = state.companion_pos {
                        let lc = to_local(c_pos.x, c_pos.y);
                        if let Some(ag) = active_agent {
                            p.circle_filled(lc, 17.0, with_alpha(accent, 64));
                            paint_agent_avatar(
                                ov_ctx,
                                p,
                                Rect::from_center_size(lc, vec2(28.0, 28.0)),
                                Some(ag),
                                AvatarExpression::Thinking,
                                time,
                                0.0,
                            );
                        } else {
                            paint_pikfly_orb(p, lc, 12.0, state.phase, time);
                        }
                    }
                }
            });
    });
}

fn paint_overlay_pill(painter: &egui::Painter, anchor: Pos2, text: &str, accent: Color32) {
    let clipped: String = if text.chars().count() > 48 {
        format!("{}…", text.chars().take(46).collect::<String>())
    } else {
        text.to_string()
    };
    let galley = painter.layout_no_wrap(clipped, medium_font(11.5), Color32::WHITE);
    let pad = vec2(9.0, 5.0);
    let rect = Rect::from_min_size(
        pos2(anchor.x.max(8.0), anchor.y.max(8.0)),
        galley.size() + pad * 2.0,
    );
    painter.rect_filled(rect, CornerRadius::same(8), Color32::from_rgba_unmultiplied(15, 16, 22, 232));
    painter.rect_stroke(rect, CornerRadius::same(8), Stroke::new(1.2, with_alpha(accent, 190)), StrokeKind::Inside);
    painter.galley(rect.min + pad, galley, Color32::WHITE);
}

/// Renders the always-on-top native floating Pikfly companion capsule when Pikfly is enabled.
#[allow(clippy::too_many_arguments)]
pub fn show_pikfly_floating_viewport(
    ctx: &egui::Context,
    state: &mut PikflyState,
    agents: &[Teammate],
    active_agent: Option<&Teammate>,
    allow_drive: bool,
    speak_replies: bool,
    live_mode: bool,
    private_app: &str,
    time: f64,
) -> PikflyAction {
    let mut action = PikflyAction::default();
    let has_confirm = state.pending_confirm.is_some();
    let has_steps = !state.steps.is_empty();
    let visible_steps = state.steps.len().min(3);
    let width = if state.collapsed { 196.0 } else { 424.0 };
    let height = if state.collapsed {
        48.0
    } else if state.show_clocks {
        262.0
    } else if has_confirm {
        268.0
    } else if has_steps {
        134.0 + (visible_steps as f32 * 30.0)
    } else {
        132.0
    };

    let vp_id = ViewportId::from_hash_of("pikfly_floating_dock");
    let builder = ViewportBuilder::default()
        .with_title("Pikfly")
        .with_always_on_top()
        .with_decorations(false)
        .with_transparent(true)
        .with_resizable(false)
        .with_inner_size([width, height]);

    ctx.show_viewport_immediate(vp_id, builder, |vp_ctx, _class| {
        if live_mode
            || matches!(
                state.phase,
                PikflyPhase::Listening | PikflyPhase::Thinking | PikflyPhase::Working | PikflyPhase::Confirm
            )
        {
            vp_ctx.request_repaint();
        }

        if vp_ctx.input(|i| i.key_pressed(Key::Escape)) && state.esc_detector.record_press(time) {
            action.stop_all = true;
        }
        if vp_ctx.input(|i| i.modifiers.ctrl && i.key_pressed(Key::Space)) {
            action.start_voice = true;
        }

        egui::CentralPanel::default()
            .frame(egui::Frame::NONE.fill(Color32::TRANSPARENT))
            .show(vp_ctx, |ui| {
                let outer = ui.max_rect().shrink(4.0);
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(16))
                    .shadow(popover_shadow())
                    .inner_margin(egui::Margin::symmetric(10, 8))
                    .show(ui, |ui| {
                        ui.set_min_size(vec2((outer.width() - 20.0).max(140.0), (outer.height() - 16.0).max(28.0)));

                        // Compact single-row header (draggable native floating capsule)
                        let header_resp = ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            let (orb_r, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::hover());
                            if let Some(ag) = active_agent {
                                let aura_col = match state.phase {
                                    PikflyPhase::Idle => parse_hex_color(ag.avatar.color.as_deref(), ACCENT_COBALT()),
                                    other => other.color(),
                                };
                                let t = time as f32;
                                if live_mode
                                    || matches!(
                                        state.phase,
                                        PikflyPhase::Listening | PikflyPhase::Thinking | PikflyPhase::Working | PikflyPhase::Confirm
                                    )
                                {
                                    let pulse = (t * 4.5).sin() * 0.5 + 0.5;
                                    ui.painter().circle_stroke(orb_r.center(), 11.5 + pulse * 2.0, Stroke::new(1.5, with_alpha(aura_col, 150)));
                                }
                                let expr = match state.phase {
                                    PikflyPhase::Thinking | PikflyPhase::Working | PikflyPhase::Listening => AvatarExpression::Thinking,
                                    _ => AvatarExpression::Idle,
                                };
                                paint_agent_avatar(
                                    vp_ctx,
                                    ui.painter(),
                                    Rect::from_center_size(orb_r.center(), vec2(22.0, 22.0)),
                                    Some(ag),
                                    expr,
                                    time,
                                    0.0,
                                );
                            } else {
                                paint_pikfly_orb(ui.painter(), orb_r.center(), 8.5, state.phase, time);
                            }

                            ui.label(egui::RichText::new("Pikfly").font(bold_font(12.5)).color(TEXT_PRIMARY()));

                            // Active teammate brain chip (zero missing Unicode glyphs!)
                            if !state.collapsed {
                                if let Some(ag) = active_agent {
                                    let ag_col = parse_hex_color(ag.avatar.color.as_deref(), ACCENT_COBALT());
                                    let resp = ui
                                        .add(
                                            egui::Button::new(egui::RichText::new(&ag.name).font(medium_font(10.0)).color(ag_col))
                                                .fill(with_alpha(ag_col, 24))
                                                .stroke(Stroke::new(1.0, with_alpha(ag_col, 80)))
                                                .corner_radius(CornerRadius::same(6))
                                                .min_size(vec2(0.0, 19.0)),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand)
                                        .on_hover_text(format!("Using {}'s brain, memory & skills — click to switch teammate", ag.name));
                                    if resp.clicked() && agents.len() > 1 {
                                        let cur_idx = agents.iter().position(|a| a.id == ag.id).unwrap_or(0);
                                        action.select_agent_id = Some(agents[(cur_idx + 1) % agents.len()].id.clone());
                                    }
                                }
                            }

                            // Crisp live status dot + short phase label
                            let (dot_r, _) = ui.allocate_exact_size(vec2(8.0, 16.0), Sense::hover());
                            ui.painter().circle_filled(dot_r.center(), 3.0, state.phase.color());
                            if !state.collapsed {
                                ui.label(egui::RichText::new(state.phase.label()).font(medium_font(10.0)).color(state.phase.color()));
                            }

                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                ui.spacing_mut().item_spacing.x = 4.0;
                                let (xr, xresp) = ui.allocate_exact_size(vec2(20.0, 20.0), Sense::click());
                                if xresp.hovered() {
                                    ui.painter().rect_filled(xr, CornerRadius::same(6), with_alpha(ACCENT_RED(), 32));
                                    vp_ctx.set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_close(ui.painter(), xr.center(), 8.0, if xresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
                                if xresp.on_hover_text("Turn off Pikfly").clicked() {
                                    action.turn_off = true;
                                }

                                let col_lbl = if state.collapsed { "Open" } else { "Mini" };
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(col_lbl).font(medium_font(9.8)).color(TEXT_SECONDARY()))
                                            .fill(BG_ELEVATED())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(32.0, 20.0)),
                                    )
                                    .on_hover_cursor(CursorIcon::PointingHand)
                                    .clicked()
                                {
                                    state.collapsed = !state.collapsed;
                                }

                                if !state.collapsed {
                                    let live_col = if live_mode { pikfly_violet() } else { TEXT_FAINT() };
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new(if live_mode { "Live ON" } else { "Live" })
                                                    .font(medium_font(9.8))
                                                    .color(live_col),
                                            )
                                            .fill(if live_mode { with_alpha(pikfly_violet(), 28) } else { BG_ELEVATED() })
                                            .stroke(Stroke::new(1.0, if live_mode { with_alpha(pikfly_violet(), 110) } else { BORDER_SUBTLE() }))
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(34.0, 20.0)),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand)
                                        .on_hover_text("Always-on voice + change-gated screen stream")
                                        .clicked()
                                    {
                                        action.toggle_live = true;
                                    }

                                    let clk_col = if state.show_clocks { ACCENT_COBALT() } else { TEXT_FAINT() };
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Log").font(medium_font(9.8)).color(clk_col))
                                                .fill(if state.show_clocks { with_alpha(ACCENT_COBALT(), 24) } else { BG_ELEVATED() })
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(6))
                                                .min_size(vec2(30.0, 20.0)),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand)
                                        .on_hover_text("Six-clock timing replay table")
                                        .clicked()
                                    {
                                        state.show_clocks = !state.show_clocks;
                                        if state.show_clocks && state.recent_clocks.is_empty() {
                                            state.recent_clocks = load_recent_six_clocks(20);
                                        }
                                    }

                                    let spk_col = if speak_replies { ACCENT_GREEN() } else { TEXT_FAINT() };
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new(if speak_replies { "TTS" } else { "Mute" })
                                                    .font(medium_font(9.8))
                                                    .color(spk_col),
                                            )
                                            .fill(if speak_replies { with_alpha(ACCENT_GREEN(), 24) } else { BG_ELEVATED() })
                                            .stroke(Stroke::new(1.0, if speak_replies { with_alpha(ACCENT_GREEN(), 85) } else { BORDER_SUBTLE() }))
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(34.0, 20.0)),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand)
                                        .on_hover_text("Toggle spoken replies")
                                        .clicked()
                                    {
                                        action.toggle_speak = true;
                                    }
                                }
                            });
                        }).response;

                        let drag_resp = ui.interact(header_resp.rect, Id::new("pikfly_drag_handle"), Sense::drag());
                        if drag_resp.drag_started() {
                            vp_ctx.send_viewport_cmd(ViewportCommand::StartDrag);
                        }

                        if state.collapsed {
                            return;
                        }

                        ui.add_space(6.0);

                        // Sleek command input capsule (Talk or Type)
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(11))
                            .inner_margin(egui::Margin::symmetric(8, 5))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    let busy = matches!(
                                        state.phase,
                                        PikflyPhase::Listening | PikflyPhase::Thinking | PikflyPhase::Working
                                    );
                                    let edit_w = (ui.available_width() - 62.0).max(120.0);
                                    let ed = ui.add(
                                        TextEdit::singleline(&mut state.input)
                                            .id(Id::new("pikfly_prompt_input"))
                                            .hint_text(
                                                egui::RichText::new("Talk (Ctrl+Space) or type a command…")
                                                    .color(TEXT_FAINT()),
                                            )
                                            .frame(false)
                                            .desired_width(edit_w),
                                    );
                                    let enter_submit = ed.lost_focus() && vp_ctx.input(|i| i.key_pressed(Key::Enter));

                                    let (mr, mresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                                    let mic_active = state.phase == PikflyPhase::Listening;
                                    ui.painter().rect_filled(
                                        mr,
                                        CornerRadius::same(12),
                                        if mic_active {
                                            with_alpha(pikfly_violet(), 46)
                                        } else if mresp.hovered() {
                                            BG_HOVER()
                                        } else {
                                            BG_ELEVATED()
                                        },
                                    );
                                    paint_mic(ui.painter(), mr.center(), 11.5, if mic_active { pikfly_violet() } else { TEXT_PRIMARY() });
                                    if mresp.hovered() {
                                        vp_ctx.set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if mresp.on_hover_text("Talk to Pikfly (global Ctrl+Space)").clicked() {
                                        action.start_voice = true;
                                    }

                                    let (sr, sresp) = ui.allocate_exact_size(vec2(26.0, 24.0), Sense::click());
                                    if busy {
                                        ui.painter().rect_filled(sr, CornerRadius::same(12), with_alpha(ACCENT_RED(), 38));
                                        ui.painter().rect_stroke(sr, CornerRadius::same(12), Stroke::new(1.0, ACCENT_RED()), StrokeKind::Inside);
                                        paint_stop_square(ui.painter(), sr.center(), 8.5, ACCENT_RED());
                                        if sresp.hovered() {
                                            vp_ctx.set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if sresp.on_hover_text("Stop Pikfly (global Esc × 2)").clicked() {
                                            action.stop_all = true;
                                        }
                                    } else {
                                        let can_send = !state.input.trim().is_empty();
                                        ui.painter().rect_filled(
                                            sr,
                                            CornerRadius::same(12),
                                            if can_send { ACCENT_WHITE_BTN() } else { BG_ELEVATED() },
                                        );
                                        paint_send_arrow(
                                            ui.painter(),
                                            sr.center(),
                                            10.5,
                                            if can_send { ACCENT_WHITE_BTN_TEXT() } else { TEXT_FAINT() },
                                        );
                                        if can_send && sresp.hovered() {
                                            vp_ctx.set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if can_send && (sresp.clicked() || enter_submit) {
                                            let prompt = std::mem::take(&mut state.input).trim().to_string();
                                            if !prompt.is_empty() {
                                                action.submit_prompt = Some(prompt);
                                            }
                                        }
                                    }
                                });
                            });

                        ui.add_space(6.0);

                        // Compact mode bar + Clear / Private badge on one clean line
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 4.0;
                            for mode in [PikflyMode::DryRun, PikflyMode::Guide, PikflyMode::Background, PikflyMode::Drive] {
                                let sel = state.mode == mode;
                                let fill = if sel {
                                    if mode == PikflyMode::Drive { with_alpha(ACCENT_AMBER(), 32) } else { BG_ELEVATED() }
                                } else {
                                    Color32::TRANSPARENT
                                };
                                let stroke_col = if sel {
                                    if mode == PikflyMode::Drive { ACCENT_AMBER() } else { BORDER_STRONG() }
                                } else {
                                    BORDER_HAIRLINE()
                                };
                                let txt_col = if sel {
                                    if mode == PikflyMode::Drive { ACCENT_AMBER() } else { TEXT_PRIMARY() }
                                } else {
                                    TEXT_MUTED()
                                };
                                let lbl = if mode == PikflyMode::Drive && !allow_drive { "Drive*" } else { mode.label() };
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(lbl).font(medium_font(10.0)).color(txt_col))
                                            .fill(fill)
                                            .stroke(Stroke::new(1.0, stroke_col))
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(0.0, 21.0)),
                                    )
                                    .on_hover_cursor(CursorIcon::PointingHand)
                                    .on_hover_text(mode.description())
                                    .clicked()
                                {
                                    action.set_mode = Some(mode);
                                }
                            }
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if !state.steps.is_empty() {
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Clear").font(regular_font(9.8)).color(TEXT_FAINT()))
                                                .frame(false),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand)
                                        .clicked()
                                    {
                                        state.steps.clear();
                                        state.status_line.clear();
                                        state.phase = PikflyPhase::Idle;
                                    }
                                }
                                if !private_app.trim().is_empty() {
                                    ui.label(
                                        egui::RichText::new(format!("Lock: {}", private_app.trim()))
                                            .font(medium_font(9.5))
                                            .color(ACCENT_AMBER()),
                                    );
                                } else {
                                    ui.label(egui::RichText::new("Esc × 2 stops").font(regular_font(9.5)).color(TEXT_FAINT()));
                                }
                            });
                        });

                        // Safety confirmation card with 30s countdown
                        if let Some(pending) = state.pending_confirm.clone() {
                            let rem_secs = (pending.expires_at - time).max(0.0).ceil() as i32;
                            if time >= pending.expires_at {
                                action.cancel_confirm = true;
                            }
                            ui.add_space(6.0);
                            egui::Frame::NONE
                                .fill(with_alpha(ACCENT_AMBER(), 22))
                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 110)))
                                .corner_radius(CornerRadius::same(10))
                                .inner_margin(egui::Margin::symmetric(10, 7))
                                .show(ui, |ui| {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("Confirm action").font(bold_font(11.0)).color(ACCENT_AMBER()));
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.label(egui::RichText::new(format!("{rem_secs}s")).font(mono_font(10.0)).color(ACCENT_AMBER()));
                                        });
                                    });
                                    ui.label(egui::RichText::new(pending.command.describe()).font(medium_font(11.0)).color(TEXT_PRIMARY()));
                                    ui.label(egui::RichText::new(&pending.reason).font(regular_font(10.0)).color(TEXT_SECONDARY()));
                                    ui.add_space(5.0);
                                    ui.horizontal(|ui| {
                                        if ui
                                            .add(
                                                egui::Button::new(egui::RichText::new("Approve").font(bold_font(10.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                                    .fill(ACCENT_AMBER())
                                                    .corner_radius(CornerRadius::same(7))
                                                    .min_size(vec2(78.0, 24.0)),
                                            )
                                            .on_hover_cursor(CursorIcon::PointingHand)
                                            .clicked()
                                        {
                                            action.approve_confirm = true;
                                        }
                                        if ui
                                            .add(
                                                egui::Button::new(egui::RichText::new("Cancel").font(medium_font(10.5)).color(TEXT_SECONDARY()))
                                                    .fill(BG_ELEVATED())
                                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                    .corner_radius(CornerRadius::same(7))
                                                    .min_size(vec2(60.0, 24.0)),
                                            )
                                            .on_hover_cursor(CursorIcon::PointingHand)
                                            .clicked()
                                        {
                                            action.cancel_confirm = true;
                                        }
                                    });
                                });
                        }

                        // Six-Clock Timing Replay table OR compact recent steps (max 3 clean rows)
                        if state.show_clocks {
                            ui.add_space(6.0);
                            ui.label(egui::RichText::new("Six-Clock Timing (obs/xport/infer/disp/app/fb)").font(medium_font(9.8)).color(TEXT_MUTED()));
                            ui.add_space(3.0);
                            egui::ScrollArea::vertical()
                                .id_salt("pikfly_clocks_scroll")
                                .max_height(102.0)
                                .stick_to_bottom(true)
                                .show(ui, |ui| {
                                    if state.recent_clocks.is_empty() {
                                        ui.label(egui::RichText::new("No recorded runs yet.").font(regular_font(10.5)).color(TEXT_FAINT()));
                                    } else {
                                        for c in &state.recent_clocks {
                                            let cmd_short: String = if c.command.chars().count() > 24 {
                                                format!("{}…", c.command.chars().take(23).collect::<String>())
                                            } else {
                                                c.command.clone()
                                            };
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(cmd_short).font(regular_font(10.0)).color(TEXT_PRIMARY()));
                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                    ui.label(
                                                        egui::RichText::new(format!(
                                                            "{}/{}/{}/{} = {}ms",
                                                            c.observe_ms, c.inference_ms, c.dispatch_ms, c.feedback_ms, c.total_ms
                                                        ))
                                                        .font(mono_font(9.5))
                                                        .color(TEXT_SECONDARY()),
                                                    );
                                                });
                                            });
                                        }
                                    }
                                });
                        } else if !state.steps.is_empty() {
                            ui.add_space(6.0);
                            let start_idx = state.steps.len().saturating_sub(3);
                            for step in &state.steps[start_idx..] {
                                ui.horizontal(|ui| {
                                    let dot_col = match step.status {
                                        "done" => ACCENT_GREEN(),
                                        "preview" => ACCENT_COBALT(),
                                        "blocked" => ACCENT_AMBER(),
                                        _ => ACCENT_RED(),
                                    };
                                    let (dr, _) = ui.allocate_exact_size(vec2(10.0, 14.0), Sense::hover());
                                    ui.painter().circle_filled(dr.center(), 3.0, dot_col);
                                    let detail_txt = if !step.detail.is_empty() && step.detail != step.label {
                                        format!("{} — {}", step.label, step.detail)
                                    } else {
                                        step.label.clone()
                                    };
                                    let clipped: String = if detail_txt.chars().count() > 46 {
                                        format!("{}…", detail_txt.chars().take(45).collect::<String>())
                                    } else {
                                        detail_txt
                                    };
                                    ui.label(egui::RichText::new(clipped).font(regular_font(10.5)).color(TEXT_PRIMARY()))
                                        .on_hover_text(&step.detail);
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(egui::RichText::new(format!("{}ms", step.latency_ms)).font(mono_font(9.2)).color(TEXT_FAINT()));
                                    });
                                });
                            }
                        }
                    });
            });
    });

    action
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instant_grammar_parses_local_commands_without_llm() {
        assert_eq!(parse_instant_command("scroll down", None), Some(PikflyCommand::Scroll { direction: "down".into(), amount: 4 }));
        assert_eq!(parse_instant_command("again", Some(("down", 4))), Some(PikflyCommand::Scroll { direction: "down".into(), amount: 4 }));
        assert_eq!(parse_instant_command("next tab", None), Some(PikflyCommand::PressKey { key: "ctrl+tab".into() }));
        assert_eq!(parse_instant_command("press cmd+t", None), Some(PikflyCommand::PressKey { key: "ctrl+t".into() }));
        assert_eq!(parse_instant_command("type hello world", None), Some(PikflyCommand::TypeText { text: "hello world".into() }));
        assert_eq!(parse_instant_command("open Calculator", None), Some(PikflyCommand::LaunchApp { app: "Calculator".into() }));
        assert_eq!(parse_instant_command("open Chrome and search for flights to Paris", None), None);
        assert!(is_voice_stop_phrase("Stop!"));
        assert!(is_voice_stop_phrase("pause"));
        assert!(!is_voice_stop_phrase("open calculator"));
    }

    #[test]
    fn planned_commands_parse_multistep_guide_drawings_and_handoff() {
        let lines = vec![
            "click_element \"Search\"".to_string(),
            "type \"hello pikfly\"".to_string(),
            "press enter".to_string(),
            "point 320 180 \"Results list\"".to_string(),
            "circle 400 220 36 \"Save button\"".to_string(),
            "arrow 100 100 300 200 \"Click here\"".to_string(),
            "highlight 50 60 200 40 \"Search bar\"".to_string(),
            "handoff \"Summarize the unread inbox emails\"".to_string(),
            "say \"Done searching.\"".to_string(),
        ];
        let cmds = parse_planned_commands(&lines);
        assert_eq!(cmds.len(), 9);
        assert_eq!(cmds[4], PikflyCommand::CircleGuide { x: 400, y: 220, radius: 36, label: "Save button".into() });
        assert_eq!(cmds[5], PikflyCommand::ArrowGuide { x1: 100, y1: 100, x2: 300, y2: 200, label: "Click here".into() });
        assert_eq!(cmds[6], PikflyCommand::HighlightGuide { x: 50, y: 60, w: 200, h: 40, label: "Search bar".into() });
        assert_eq!(cmds[7], PikflyCommand::Handoff { task: "Summarize the unread inbox emails".into() });
        assert!(!cmds[4].is_acting());
        assert!(!cmds[5].is_acting());
        assert!(!cmds[6].is_acting());
    }

    #[test]
    fn safety_gate_enforces_modes_and_sensitive_confirmations() {
        let benign = PikflyCommand::Scroll { direction: "down".into(), amount: 4 };
        assert_eq!(evaluate_safety(&benign, PikflyMode::DryRun, false), SafetyDecision::DryRunOnly);
        assert!(matches!(evaluate_safety(&benign, PikflyMode::Guide, false), SafetyDecision::Deny { .. }));
        assert_eq!(evaluate_safety(&benign, PikflyMode::Background, false), SafetyDecision::Allow);
        assert!(matches!(evaluate_safety(&benign, PikflyMode::Drive, false), SafetyDecision::RequireConfirm { .. }));
        assert_eq!(evaluate_safety(&benign, PikflyMode::Drive, true), SafetyDecision::Allow);

        let risky_send = PikflyCommand::ClickElement { name: "Send Email".into() };
        assert!(matches!(evaluate_safety(&risky_send, PikflyMode::Drive, true), SafetyDecision::RequireConfirm { .. }));
        let risky_close = PikflyCommand::PressKey { key: "alt+f4".into() };
        assert!(matches!(evaluate_safety(&risky_close, PikflyMode::Background, true), SafetyDecision::RequireConfirm { .. }));
    }

    #[test]
    fn esc_twice_triggers_within_one_second_only() {
        let mut det = EscTwiceDetector::default();
        assert!(!det.record_press(10.0));
        assert!(det.record_press(10.6));
        assert!(!det.record_press(11.0));
        assert!(!det.record_press(12.5));
        assert!(det.record_press(13.2));
    }

    #[test]
    fn per_app_notes_and_excluded_apps_match_only_target_app() {
        let mut map = HashMap::new();
        map.insert("Mail".to_string(), vec!["Sign with Best, Sam".to_string()]);
        map.insert("Slack".to_string(), vec!["Use casual tone".to_string()]);

        let mail_notes = match_app_notes("outlook: Mail - Inbox", &map);
        assert_eq!(mail_notes, vec!["Sign with Best, Sam"]);
        assert!(match_app_notes("chrome: GitHub", &map).is_empty());

        let excluded = vec!["1Password".to_string(), "Bitwarden".to_string()];
        assert!(is_app_excluded("1Password.exe: Personal Vault", &excluded));
        assert!(!is_app_excluded("chrome.exe: Docs", &excluded));
    }

    #[test]
    fn whisper_local_enforces_strict_loopback_and_builds_multipart() {
        assert!(validate_loopback_whisper_url("http://127.0.0.1:8178/v1").is_ok());
        assert!(validate_loopback_whisper_url("http://[::1]:8178/v1").is_ok());
        assert!(validate_loopback_whisper_url("https://api.openai.com/v1").is_err());
        assert!(validate_loopback_whisper_url("http://192.168.1.50:8178/v1").is_err());

        let body = build_whisper_multipart_body(b"RIFFDATA", "fr", "BOUND");
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains("name=\"language\"\r\n\r\nfr"));
        assert!(text.contains("filename=\"pikfly.wav\""));
        assert!(text.contains("RIFFDATA"));
    }

    #[test]
    fn change_gated_frame_diff_detects_identical_vs_changed_frames() {
        let f1 = "A".repeat(2048);
        let f2 = "A".repeat(2048);
        let mut f3 = "A".repeat(1500);
        f3.push_str(&"B".repeat(548));
        assert_eq!(frame_diff_ratio(&f1, &f2), 0.0);
        assert!(frame_diff_ratio(&f1, &f3) > 0.2);
    }

    #[test]
    fn screen_geometry_maps_and_clamps_coordinates_between_image_and_screen() {
        let geo = ScreenGeometry {
            origin_x: 0,
            origin_y: 0,
            capture_width: 1600,
            capture_height: 900,
            scale_x: 1.25,
            scale_y: 1.25,
        };
        assert_eq!(geo.screen_to_image(800, 450), (640, 360));
        assert_eq!(geo.map_point(640, 360), (800, 450));
        // Out-of-bounds image coordinates clamp cleanly to monitor bounds
        assert_eq!(geo.map_point(9999, 9999), (1599, 899));
        assert_eq!(geo.map_point(-50, -50), (0, 0));

        let cmds = parse_planned_commands(&[
            "open_url \"https://facebook.com\"".to_string(),
            "wait 700".to_string(),
            "done \"Opened Facebook\"".to_string(),
        ]);
        assert_eq!(cmds.len(), 3);
        assert_eq!(cmds[0], PikflyCommand::OpenUrl { url: "https://facebook.com".into() });
        assert_eq!(cmds[1], PikflyCommand::Wait { ms: 700 });
        assert_eq!(cmds[2], PikflyCommand::Done { summary: "Opened Facebook".into() });
        assert!(!cmds[2].is_acting());
    }
}
