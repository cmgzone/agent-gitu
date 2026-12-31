use crate::models::{
    InboxAgentBrief, InboxFileEntry, InboxFileReadResponse, InboxMessage, InboxRoom,
    InboxStateResponse, InboxWorkspaceResponse, Project, TeammateAvatar,
};
use crate::theme::{
    bold_font, medium_font, mono_font, paint_curved_canvas,
    paint_curved_surface, paint_status_pill, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_COBALT, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BG_RAIL, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG,
    BORDER_SUBTLE, SHELL_GUTTER, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{
    paint_check, paint_close, paint_comment, paint_copy, paint_eye, paint_file_text, paint_link,
    paint_plus, paint_refresh, paint_search, paint_send_arrow, paint_sliders, paint_sparkle,
    paint_thumbs_down, paint_thumbs_up, paint_trash,
};
use crate::ui::markdown::{render_rich_markdown, MarkdownStyle};
use crate::ui::mascots::{default_accent_hex_for, paint_teammate_avatar, CHARACTER_KEYS};
use crate::ui::views::{SecondaryAction, SecondaryViewState};
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit,
};
use serde_json::json;
use std::collections::HashSet;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct CreateInboxRoomRequest {
    pub title: String,
    pub kind: String,
    pub agent_ids: Vec<String>,
    pub member_ids: Vec<String>,
    pub trigger_mode: String,
    pub notes_visibility: String,
    pub project_path: Option<String>,
    pub project_collaboration: bool,
    pub memory_mode: String,
    pub guest_can_run_code: bool,
    pub guest_can_view_files: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum InboxDrawerTab {
    #[default]
    Project,
    Files,
    Notes,
    Tasks,
}

#[derive(Debug, Clone)]
pub struct InboxUiState {
    pub search_query: String,
    pub kind_filter: String, // "all" | "group" | "dm"
    pub drawer_tab: InboxDrawerTab,
    pub private_whisper: bool,
    // Create room modal fields
    pub new_room_kind: String, // "group" | "dm"
    pub new_room_trigger: String, // "mention" | "auto" | "watch"
    pub new_room_visibility: String, // "owner_only" | "shared_readonly"
    pub new_room_project: String,
    pub new_room_project_collab: bool,
    pub new_room_memory_mode: String, // "project" | "cowork" | "isolated"
    pub new_room_guest_code: bool,
    pub new_room_guest_files: bool,
    pub new_room_agent_ids: HashSet<String>,
    pub new_room_member_ids: HashSet<String>,
    // Room settings modal
    pub room_settings_open: bool,
    pub edit_room_title: String,
    pub confirm_delete_room: bool,
    // People & Invites modal
    pub people_modal_open: bool,
    pub invite_label: String,
    pub invite_email: String,
    pub invite_scope: String, // "workspace" | "group" | "dm"
    pub invite_room_id: String,
    pub invite_policy: String, // "chat_only" | "read_only" | "standard"
    pub invite_max_uses: String,
    pub latest_invite_url: String,
    // Notes composer
    pub note_form_open: bool,
    pub note_kind: String, // "note" | "decision" | "summary"
    pub note_title: String,
    pub note_content: String,
    // Tasks composer
    pub task_form_open: bool,
    pub task_title: String,
    pub task_desc: String,
    pub task_kind: String, // "action" | "coding" | "research"
    pub task_assignee: String,
    // Live Project Collaboration composer
    pub project_run_goal: String,
    pub project_run_mode: String, // "agent" | "fast"
    pub copied_link_at: Option<f64>,
    // Visual lightbox & read-only project files explorer
    pub lightbox_image: Option<(String, String)>, // (url, label)
    pub files_room_id: String,
    pub files_dir: String,
    pub files_entries: Vec<InboxFileEntry>,
    pub files_loading: bool,
    pub files_error: Option<String>,
    pub selected_file: Option<InboxFileReadResponse>,
    // Typing heartbeat throttling state
    pub last_typing_sent_at: f64,
    pub last_typing_room_id: String,
    pub last_typing_was_active: bool,
}

impl Default for InboxUiState {
    fn default() -> Self {
        Self {
            search_query: String::new(),
            kind_filter: "all".to_string(),
            drawer_tab: InboxDrawerTab::Project,
            private_whisper: false,
            new_room_kind: "group".to_string(),
            new_room_trigger: "mention".to_string(),
            new_room_visibility: "shared_readonly".to_string(),
            new_room_project: String::new(),
            new_room_project_collab: true,
            new_room_memory_mode: "project".to_string(),
            new_room_guest_code: false,
            new_room_guest_files: true,
            new_room_agent_ids: HashSet::new(),
            new_room_member_ids: HashSet::new(),
            room_settings_open: false,
            edit_room_title: String::new(),
            confirm_delete_room: false,
            people_modal_open: false,
            invite_label: String::new(),
            invite_email: String::new(),
            invite_scope: "workspace".to_string(),
            invite_room_id: String::new(),
            invite_policy: "standard".to_string(),
            invite_max_uses: "5".to_string(),
            latest_invite_url: String::new(),
            note_form_open: false,
            note_kind: "note".to_string(),
            note_title: String::new(),
            note_content: String::new(),
            task_form_open: false,
            task_title: String::new(),
            task_desc: String::new(),
            task_kind: "coding".to_string(),
            task_assignee: String::new(),
            project_run_goal: String::new(),
            project_run_mode: "agent".to_string(),
            copied_link_at: None,
            lightbox_image: None,
            files_room_id: String::new(),
            files_dir: String::new(),
            files_entries: Vec::new(),
            files_loading: false,
            files_error: None,
            selected_file: None,
            last_typing_sent_at: -10.0,
            last_typing_room_id: String::new(),
            last_typing_was_active: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InboxSenderKind {
    Owner,
    Agent,
    Member,
    SystemInfo,
    SystemError,
}

pub fn classify_inbox_sender(sender_type: &str, text: &str) -> InboxSenderKind {
    match sender_type.trim().to_ascii_lowercase().as_str() {
        "owner" | "me" | "self" => InboxSenderKind::Owner,
        "agent" | "ai" | "bot" | "assistant" => InboxSenderKind::Agent,
        "system" => {
            let lower = text.to_ascii_lowercase();
            if lower.contains("could not")
                || lower.contains("failed")
                || lower.contains("error")
                || lower.contains("http 4")
                || lower.contains("http 5")
            {
                InboxSenderKind::SystemError
            } else {
                InboxSenderKind::SystemInfo
            }
        }
        _ => InboxSenderKind::Member,
    }
}

/// Extracts local `YYYY-MM-DD` day prefix from an ISO-8601 timestamp string.
pub fn inbox_day_key(raw: &str) -> String {
    let s = raw.trim();
    if let Some(local) = crate::ui::parse_local_datetime(s) {
        return local.format("%Y-%m-%d").to_string();
    }
    if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        s[..10].to_string()
    } else {
        String::new()
    }
}

/// Formats `YYYY-MM-DDTHH:MM...` into local `HH:MM` (or falls back to compact string).
pub fn format_inbox_time(raw: &str) -> String {
    let s = raw.trim();
    if let Some(local) = crate::ui::parse_local_datetime(s) {
        return local.format("%H:%M").to_string();
    }
    if s.len() >= 16 && (s.as_bytes()[10] == b'T' || s.as_bytes()[10] == b' ') && s.as_bytes()[13] == b':' {
        s[11..16].to_string()
    } else if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        s[5..10].to_string()
    } else {
        s.chars().take(10).collect()
    }
}

/// Formats a compact room list timestamp (`MM/DD` in local time, or falls back to `HH:MM`).
pub fn format_inbox_room_time(raw: &str) -> String {
    let s = raw.trim();
    if let Some(local) = crate::ui::parse_local_datetime(s) {
        return local.format("%m/%d").to_string();
    }
    if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        format!("{}/{}", &s[5..7], &s[8..10])
    } else {
        format_inbox_time(s)
    }
}

/// Formats `YYYY-MM-DD` into a readable day separator label like `Dec 24, 2026`.
pub fn format_inbox_day_label(raw: &str) -> String {
    let key = inbox_day_key(raw);
    if key.len() != 10 {
        return String::new();
    }
    let month = match &key[5..7] {
        "01" => "Jan",
        "02" => "Feb",
        "03" => "Mar",
        "04" => "Apr",
        "05" => "May",
        "06" => "Jun",
        "07" => "Jul",
        "08" => "Aug",
        "09" => "Sep",
        "10" => "Oct",
        "11" => "Nov",
        "12" => "Dec",
        _ => return key.to_string(),
    };
    let day = key[8..10].trim_start_matches('0');
    let day = if day.is_empty() { "0" } else { day };
    format!("{month} {day}, {}", &key[0..4])
}

pub fn filter_inbox_rooms<'a>(rooms: &'a [InboxRoom], query: &str, kind_filter: &str) -> Vec<&'a InboxRoom> {
    let q = query.trim().to_ascii_lowercase();
    let kf = kind_filter.trim().to_ascii_lowercase();
    rooms
        .iter()
        .filter(|r| {
            let rk = r.kind.trim().to_ascii_lowercase();
            let kind_ok = match kf.as_str() {
                "group" => rk != "dm" && rk != "direct",
                "dm" | "direct" => rk == "dm" || rk == "direct",
                _ => true,
            };
            if !kind_ok {
                return false;
            }
            if q.is_empty() {
                return true;
            }
            r.title.to_ascii_lowercase().contains(&q)
                || rk.contains(&q)
                || r.project_name
                    .as_deref()
                    .is_some_and(|p| p.to_ascii_lowercase().contains(&q))
        })
        .collect()
}

/// Returns `true` when `curr` should visually stack tightly under `prev` without repeating avatar/sender header.
pub fn should_stack_message(prev: Option<&InboxMessage>, curr: &InboxMessage) -> bool {
    let Some(p) = prev else { return false };
    let prev_kind = classify_inbox_sender(&p.sender_type, &p.text);
    let curr_kind = classify_inbox_sender(&curr.sender_type, &curr.text);
    if matches!(prev_kind, InboxSenderKind::SystemInfo | InboxSenderKind::SystemError)
        || matches!(curr_kind, InboxSenderKind::SystemInfo | InboxSenderKind::SystemError)
    {
        return false;
    }
    if prev_kind != curr_kind || p.visibility != curr.visibility {
        return false;
    }
    if inbox_day_key(&p.ts) != inbox_day_key(&curr.ts) {
        return false;
    }
    if !p.sender_id.is_empty() && !curr.sender_id.is_empty() {
        p.sender_id == curr.sender_id
    } else {
        p.sender_name.eq_ignore_ascii_case(&curr.sender_name)
    }
}

fn deterministic_avatar_color(seed: &str) -> Color32 {
    const PALETTE: &[Color32] = &[
        Color32::from_rgb(0x4F, 0x7C, 0xAC),
        Color32::from_rgb(0x6D, 0x5E, 0xB8),
        Color32::from_rgb(0x2F, 0x8F, 0x7B),
        Color32::from_rgb(0xB4, 0x6A, 0x45),
        Color32::from_rgb(0x8C, 0x58, 0x8A),
        Color32::from_rgb(0x3E, 0x7F, 0x99),
    ];
    let mut hash = 2166136261u32;
    for b in seed.bytes() {
        hash ^= b as u32;
        hash = hash.wrapping_mul(16777619);
    }
    PALETTE[(hash as usize) % PALETTE.len()]
}

fn initials_for_name(name: &str) -> String {
    let parts: Vec<&str> = name.split_whitespace().filter(|s| !s.is_empty()).collect();
    match parts.len() {
        0 => "?".to_string(),
        1 => parts[0]
            .chars()
            .take(2)
            .collect::<String>()
            .to_ascii_uppercase(),
        _ => {
            let mut out = String::new();
            if let Some(c) = parts[0].chars().next() {
                out.push(c);
            }
            if let Some(c) = parts[1].chars().next() {
                out.push(c);
            }
            out.to_ascii_uppercase()
        }
    }
}

fn fallback_avatar_for_inbox_agent(seed: &str) -> TeammateAvatar {
    let mut hash = 2166136261u32;
    for b in seed.bytes() {
        hash ^= b as u32;
        hash = hash.wrapping_mul(16777619);
    }
    let key = CHARACTER_KEYS[(hash as usize) % CHARACTER_KEYS.len()].0;
    TeammateAvatar {
        kind: Some("character".to_string()),
        shape: Some(key.to_string()),
        color: Some(default_accent_hex_for(key).to_string()),
        image_url: None,
    }
}

fn paint_inbox_agent_mascot(
    ctx: &egui::Context,
    painter: &egui::Painter,
    rect: Rect,
    agent: Option<&InboxAgentBrief>,
    fallback_name: &str,
    expression: AvatarExpression,
    time: f64,
    phase: f64,
) {
    let fallback = fallback_avatar_for_inbox_agent(
        agent.map(|a| a.name.as_str()).filter(|s| !s.is_empty()).unwrap_or(fallback_name),
    );
    let av = agent.and_then(|a| a.avatar.as_ref()).unwrap_or(&fallback);
    paint_teammate_avatar(ctx, painter, rect, Some(av), expression, time, phase);
}

fn paint_bouncing_dots(painter: &egui::Painter, origin: egui::Pos2, col: Color32, time: f64) {
    for i in 0..3 {
        let wave = ((time * 5.2 - i as f64 * 0.65).sin() * 0.5 + 0.5) as f32;
        let y_off = -wave * 3.0;
        let alpha = (95.0 + 150.0 * wave) as u8;
        painter.circle_filled(
            pos2(origin.x + i as f32 * 7.0, origin.y + y_off),
            2.2,
            with_alpha(col, alpha),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn render_inbox_message_reactions(
    ui: &mut egui::Ui,
    ctx: &egui::Context,
    room_id: &str,
    msg: &InboxMessage,
    is_owner: bool,
    my_member_id: Option<&str>,
    action: &mut SecondaryAction,
) {
    let likes: Vec<&str> = msg
        .reactions
        .iter()
        .filter(|r| r.emoji == "👍")
        .map(|r| r.actor_name.as_str())
        .collect();
    let dislikes: Vec<&str> = msg
        .reactions
        .iter()
        .filter(|r| r.emoji == "👎")
        .map(|r| r.actor_name.as_str())
        .collect();
    let watchers: Vec<&str> = msg
        .reactions
        .iter()
        .filter(|r| r.emoji == "👀")
        .map(|r| r.actor_name.as_str())
        .collect();

    let is_mine = |emoji: &str| -> bool {
        msg.reactions.iter().any(|r| {
            r.emoji == emoji
                && if is_owner {
                    r.actor_type == "owner"
                } else {
                    r.actor_type == "member" && my_member_id.is_some_and(|id| id == r.actor_id)
                }
        })
    };
    let liked_by_me = is_mine("👍");
    let disliked_by_me = is_mine("👎");

    ui.add_space(3.0);
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 5.0;

        // 👀 Eyes-watching badge left by AI when it stays silent in Auto mode
        if !watchers.is_empty() {
            let label = if watchers.len() == 1 {
                format!("{} watching", clip_text(watchers[0], 14))
            } else {
                format!("{} watching", watchers.len())
            };
            let w = (label.len() as f32 * 5.6 + 26.0).clamp(62.0, 140.0);
            let (er, eresp) = ui.allocate_exact_size(vec2(w, 20.0), Sense::hover());
            ui.painter().rect_filled(er, CornerRadius::same(10), with_alpha(ACCENT_BLUE(), 20));
            ui.painter().rect_stroke(
                er,
                CornerRadius::same(10),
                Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 75)),
                StrokeKind::Inside,
            );
            paint_eye(ui.painter(), pos2(er.min.x + 11.0, er.center().y), 11.5, ACCENT_BLUE());
            ui.painter().text(
                pos2(er.min.x + 21.0, er.center().y),
                Align2::LEFT_CENTER,
                label,
                medium_font(9.8),
                ACCENT_BLUE(),
            );
            eresp.on_hover_text(format!("Watching silently: {}", watchers.join(", ")));
        }

        // 👍 Like button
        let like_w = if likes.is_empty() { 24.0 } else { 36.0 };
        let (lr, lresp) = ui.allocate_exact_size(vec2(like_w, 20.0), Sense::click());
        let l_col = if liked_by_me {
            ACCENT_GREEN()
        } else if lresp.hovered() {
            TEXT_PRIMARY()
        } else {
            TEXT_FAINT()
        };
        if liked_by_me || lresp.hovered() || !likes.is_empty() {
            ui.painter().rect_filled(
                lr,
                CornerRadius::same(10),
                if liked_by_me {
                    with_alpha(ACCENT_GREEN(), 28)
                } else if lresp.hovered() {
                    BG_ELEVATED()
                } else {
                    BG_CARD()
                },
            );
            ui.painter().rect_stroke(
                lr,
                CornerRadius::same(10),
                Stroke::new(
                    1.0,
                    if liked_by_me {
                        with_alpha(ACCENT_GREEN(), 110)
                    } else {
                        BORDER_HAIRLINE()
                    },
                ),
                StrokeKind::Inside,
            );
        }
        let like_icon_x = if likes.is_empty() { lr.center().x } else { lr.min.x + 11.0 };
        paint_thumbs_up(ui.painter(), pos2(like_icon_x, lr.center().y), 11.5, l_col);
        if !likes.is_empty() {
            ui.painter().text(
                pos2(lr.min.x + 21.0, lr.center().y),
                Align2::LEFT_CENTER,
                likes.len().to_string(),
                medium_font(9.8),
                l_col,
            );
        }
        if lresp.hovered() {
            ctx.set_cursor_icon(CursorIcon::PointingHand);
        }
        let like_tip = if likes.is_empty() {
            "Like".to_string()
        } else {
            format!("Liked by {}", likes.join(", "))
        };
        if lresp.on_hover_text(like_tip).clicked() {
            action.toggle_inbox_reaction = Some((room_id.to_string(), msg.id.clone(), "👍".to_string()));
        }

        // 👎 Dislike button
        let dis_w = if dislikes.is_empty() { 24.0 } else { 36.0 };
        let (dr, dresp) = ui.allocate_exact_size(vec2(dis_w, 20.0), Sense::click());
        let d_col = if disliked_by_me {
            ACCENT_RED()
        } else if dresp.hovered() {
            TEXT_PRIMARY()
        } else {
            TEXT_FAINT()
        };
        if disliked_by_me || dresp.hovered() || !dislikes.is_empty() {
            ui.painter().rect_filled(
                dr,
                CornerRadius::same(10),
                if disliked_by_me {
                    with_alpha(ACCENT_RED(), 26)
                } else if dresp.hovered() {
                    BG_ELEVATED()
                } else {
                    BG_CARD()
                },
            );
            ui.painter().rect_stroke(
                dr,
                CornerRadius::same(10),
                Stroke::new(
                    1.0,
                    if disliked_by_me {
                        with_alpha(ACCENT_RED(), 110)
                    } else {
                        BORDER_HAIRLINE()
                    },
                ),
                StrokeKind::Inside,
            );
        }
        let dis_icon_x = if dislikes.is_empty() { dr.center().x } else { dr.min.x + 11.0 };
        paint_thumbs_down(ui.painter(), pos2(dis_icon_x, dr.center().y), 11.5, d_col);
        if !dislikes.is_empty() {
            ui.painter().text(
                pos2(dr.min.x + 21.0, dr.center().y),
                Align2::LEFT_CENTER,
                dislikes.len().to_string(),
                medium_font(9.8),
                d_col,
            );
        }
        if dresp.hovered() {
            ctx.set_cursor_icon(CursorIcon::PointingHand);
        }
        let dis_tip = if dislikes.is_empty() {
            "Dislike".to_string()
        } else {
            format!("Disliked by {}", dislikes.join(", "))
        };
        if dresp.on_hover_text(dis_tip).clicked() {
            action.toggle_inbox_reaction = Some((room_id.to_string(), msg.id.clone(), "👎".to_string()));
        }
    });
}

fn paint_room_avatar(painter: &egui::Painter, rect: Rect, room: &InboxRoom) {
    let is_dm = room.kind.eq_ignore_ascii_case("dm") || room.kind.eq_ignore_ascii_case("direct");
    let base = deterministic_avatar_color(&room.title);
    painter.rect_filled(rect, CornerRadius::same(9), with_alpha(base, 42));
    painter.rect_stroke(
        rect,
        CornerRadius::same(9),
        Stroke::new(1.0, with_alpha(base, 95)),
        StrokeKind::Inside,
    );
    let glyph = if is_dm {
        initials_for_name(&room.title)
    } else {
        "#".to_string()
    };
    let font = if is_dm {
        bold_font(12.0)
    } else {
        bold_font(15.0)
    };
    painter.text(rect.center(), Align2::CENTER_CENTER, glyph, font, base);
}

fn clip_text(s: &str, max_chars: usize) -> String {
    if s.chars().count() > max_chars {
        format!("{}…", s.chars().take(max_chars.saturating_sub(1)).collect::<String>())
    } else {
        s.to_string()
    }
}

fn project_run_status_badge(status: &str) -> (Color32, &'static str) {
    match status.trim().to_ascii_lowercase().as_str() {
        "running" | "waiting_for_model" => (ACCENT_COBALT(), "Working"),
        "completed" | "done" | "succeeded" | "finished" => (ACCENT_GREEN(), "Done"),
        "failed" | "error" => (ACCENT_RED(), "Failed"),
        "stopped" | "cancelled" | "aborted" => (TEXT_MUTED(), "Stopped"),
        _ => (TEXT_MUTED(), "Idle"),
    }
}

fn trigger_mode_label(mode: &str) -> &'static str {
    match mode.trim().to_ascii_lowercase().as_str() {
        "auto" => "Auto reply",
        "watch" => "Silent Watch",
        _ => "@mention",
    }
}

fn policy_label(policy: &str) -> &'static str {
    match policy.trim().to_ascii_lowercase().as_str() {
        "chat_only" => "Chat only",
        "read_only" => "Read-only",
        "standard" => "Standard",
        "custom" => "Custom",
        _ => "Read-only",
    }
}

fn effective_memory_mode<'a>(raw: &'a str, has_project: bool) -> &'a str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "cowork" => "cowork",
        "project" => "project",
        "isolated" => "isolated",
        _ => if has_project { "project" } else { "isolated" },
    }
}

fn paint_inbox_screenshot_thumb(
    ui: &mut egui::Ui,
    app_logos: &mut AppLogoCache,
    fetch_queue: &mut Vec<String>,
    url: &str,
    label: &str,
    size: egui::Vec2,
) -> bool {
    let (rect, resp) = ui.allocate_exact_size(size, Sense::click());
    let rounding = CornerRadius::same(9);
    ui.painter().rect_filled(rect, rounding, BG_INPUT());
    if let Some((tex_id, img_sz)) = app_logos.get_or_fetch_image(url, fetch_queue) {
        let iw = (img_sz[0].max(1)) as f32;
        let ih = (img_sz[1].max(1)) as f32;
        let scale = (rect.width() / iw).min(rect.height() / ih);
        let draw_rect = Rect::from_center_size(rect.center(), vec2(iw * scale, ih * scale));
        ui.painter().with_clip_rect(rect).image(
            tex_id,
            draw_rect,
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
            Color32::WHITE,
        );
    } else {
        ui.painter().text(
            rect.center(),
            Align2::CENTER_CENTER,
            "Loading preview…",
            regular_font(10.5),
            TEXT_FAINT(),
        );
    }
    ui.painter().rect_stroke(
        rect,
        rounding,
        Stroke::new(1.0, if resp.hovered() { ACCENT_BLUE() } else { BORDER_SUBTLE() }),
        StrokeKind::Inside,
    );
    if !label.trim().is_empty() {
        let badge_r = Rect::from_min_max(
            pos2(rect.min.x + 6.0, rect.max.y - 20.0),
            pos2((rect.min.x + 6.0 + label.len() as f32 * 5.8 + 12.0).min(rect.max.x - 6.0), rect.max.y - 5.0),
        );
        ui.painter().rect_filled(badge_r, CornerRadius::same(5), Color32::from_rgba_unmultiplied(15, 16, 20, 200));
        ui.painter().text(
            badge_r.center(),
            Align2::CENTER_CENTER,
            clip_text(label, 22),
            medium_font(9.5),
            Color32::from_rgb(0xEC, 0xEE, 0xF4),
        );
    }
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    resp.on_hover_text("Click to inspect screenshot").clicked()
}

#[allow(clippy::too_many_arguments)]
pub fn show_inbox_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    inbox: Option<&InboxStateResponse>,
    messages: &[InboxMessage],
    workspace: Option<&InboxWorkspaceResponse>,
    projects: &[Project],
    app_logos: &mut AppLogoCache,
    time: f64,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();

    // Merge server inbox projects + coding projects without duplicates.
    let mut available_projects: Vec<(String, String)> = Vec::new();
    let mut seen_paths = HashSet::new();
    if let Some(st) = inbox {
        for p in &st.projects {
            if seen_paths.insert(p.path.clone()) {
                available_projects.push((p.name.clone(), p.path.clone()));
            }
        }
    }
    for p in projects {
        if !p.path.trim().is_empty() && seen_paths.insert(p.path.clone()) {
            available_projects.push((p.name.clone(), p.path.clone()));
        }
    }

    egui::CentralPanel::default()
        .frame(
            egui::Frame::NONE
                .fill(BG_RAIL())
                .inner_margin(egui::Margin {
                    left: 0,
                    right: SHELL_GUTTER as i8,
                    top: 0,
                    bottom: SHELL_GUTTER as i8,
                }),
        )
        .show(ctx, |ui| {
            let full = ui.max_rect();
            let Some(st) = inbox else {
                paint_curved_canvas(ui.painter(), full);
                ui.vertical_centered(|ui| {
                    ui.add_space((full.height() * 0.30).max(56.0));
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(14))
                        .inner_margin(egui::Margin::same(28))
                        .show(ui, |ui| {
                            ui.set_max_width(400.0);
                            ui.vertical_centered(|ui| {
                                let (ir, _) = ui.allocate_exact_size(vec2(38.0, 38.0), Sense::hover());
                                ui.painter().rect_filled(ir, CornerRadius::same(10), BG_ELEVATED());
                                paint_comment(ui.painter(), ir.center(), 18.0, TEXT_SECONDARY());
                                ui.add_space(12.0);
                                ui.label(
                                    egui::RichText::new("Shared Inbox Offline")
                                        .font(bold_font(17.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.add_space(6.0);
                                ui.label(
                                    egui::RichText::new("Connect to a Gitu server to collaborate in shared rooms with teammates and AI agents.")
                                        .font(regular_font(12.5))
                                        .color(TEXT_MUTED()),
                                );
                                ui.add_space(16.0);
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new("Refresh")
                                                .font(medium_font(12.0))
                                                .color(ACCENT_WHITE_BTN_TEXT()),
                                        )
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(104.0, 32.0)),
                                    )
                                    .clicked()
                                {
                                    action.refresh_data = true;
                                }
                            });
                        });
                });
                return;
            };

            let is_owner = st.role.is_empty() || st.role.eq_ignore_ascii_case("owner");
            let ws_open = state.inbox_workspace_open && state.selected_inbox_room_id.is_some();
            let left_w = 256.0_f32.min((full.width() * 0.27).max(206.0));
            let right_w = if ws_open {
                348.0_f32.min((full.width() * 0.35).max(250.0))
            } else {
                0.0
            };
            let right_gap = if ws_open { SHELL_GUTTER } else { 0.0 };
            let left_rect = Rect::from_min_max(full.min, pos2(full.min.x + left_w, full.max.y));
            let center_rect = Rect::from_min_max(
                pos2(left_rect.max.x + SHELL_GUTTER, full.min.y),
                pos2(full.max.x - right_w - right_gap, full.max.y),
            );
            let right_rect = Rect::from_min_max(pos2(full.max.x - right_w, full.min.y), full.max);

            // -----------------------------------------------------------------
            // LEFT PANE: Seamless #111113 Rooms Sidebar
            // -----------------------------------------------------------------
            ui.painter().rect_filled(left_rect, CornerRadius::ZERO, BG_SIDEBAR());
            paint_curved_canvas(ui.painter(), center_rect);

            let header_h = 54.0;
            let left_hdr = Rect::from_min_max(left_rect.min, pos2(left_rect.max.x, left_rect.min.y + header_h));
            ui.allocate_new_ui(
                egui::UiBuilder::new().max_rect(Rect::from_min_max(
                    pos2(left_hdr.min.x + 14.0, left_hdr.min.y + 8.0),
                    pos2(left_hdr.max.x - 10.0, left_hdr.max.y - 8.0),
                )),
                |ui| {
                    ui.horizontal_centered(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(
                                egui::RichText::new("Shared Inbox")
                                    .font(bold_font(15.0))
                                    .color(TEXT_PRIMARY()),
                            );
                            if !st.workspace_name.trim().is_empty() {
                                ui.label(
                                    egui::RichText::new(clip_text(&st.workspace_name, 18))
                                        .font(regular_font(10.5))
                                        .color(TEXT_FAINT()),
                                );
                            }
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 5.0;
                            if is_owner {
                                let (nr, nresp) = ui.allocate_exact_size(vec2(54.0, 26.0), Sense::click());
                                ui.painter().rect_filled(
                                    nr,
                                    CornerRadius::same(7),
                                    if nresp.hovered() {
                                        Color32::from_rgb(0xE6, 0xE6, 0xEB)
                                    } else {
                                        ACCENT_WHITE_BTN()
                                    },
                                );
                                paint_plus(ui.painter(), pos2(nr.min.x + 11.0, nr.center().y), 9.0, ACCENT_WHITE_BTN_TEXT());
                                ui.painter().text(
                                    pos2(nr.min.x + 21.0, nr.center().y),
                                    Align2::LEFT_CENTER,
                                    "New",
                                    medium_font(11.2),
                                    ACCENT_WHITE_BTN_TEXT(),
                                );
                                if nresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if nresp.on_hover_text("Create a new shared room").clicked() {
                                    state.inbox_new_room_open = true;
                                }
                            }

                            let (rr, rresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                            if rresp.hovered() {
                                ui.painter().rect_filled(rr, CornerRadius::same(6), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_refresh(
                                ui.painter(),
                                rr.center(),
                                11.5,
                                if rresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                            );
                            if rresp.on_hover_text("Refresh rooms").clicked() {
                                action.refresh_data = true;
                            }
                        });
                    });
                },
            );

            // Bottom pinned footer: Invite & Members button + Workspace link copy.
            let ws_url_opt = st.workspace_url.as_deref().filter(|u| !u.trim().is_empty());
            let footer_h = if is_owner {
                if ws_url_opt.is_some() { 84.0 } else { 46.0 }
            } else if ws_url_opt.is_some() {
                46.0
            } else {
                0.0
            };
            if footer_h > 0.0 {
                let foot_rect = Rect::from_min_max(
                    pos2(left_rect.min.x, left_rect.max.y - footer_h),
                    pos2(left_rect.max.x - 1.0, left_rect.max.y),
                );
                ui.painter().line_segment(
                    [pos2(foot_rect.min.x, foot_rect.min.y + 0.5), pos2(foot_rect.max.x, foot_rect.min.y + 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                let copied = state.inbox_ui.copied_link_at.is_some_and(|t| time - t < 2.0);
                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(foot_rect.shrink2(vec2(10.0, 8.0))),
                    |ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 6.0;
                            if is_owner {
                                let active_members = st.members.iter().filter(|m| m.status != "revoked").count();
                                let active_invites = st.invites.iter().filter(|i| i.revoked_at.is_none()).count();
                                let lbl = format!("Invite & People ({active_members} · {active_invites})");
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(lbl).font(medium_font(11.2)).color(TEXT_PRIMARY()))
                                            .fill(BG_CARD())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(8))
                                            .min_size(vec2(ui.available_width(), 28.0)),
                                    )
                                    .on_hover_text("Create collaborator invite links and manage member permissions")
                                    .clicked()
                                {
                                    state.inbox_ui.people_modal_open = true;
                                }
                            }
                            if let Some(ws_url) = ws_url_opt {
                                ui.horizontal(|ui| {
                                    let host = ws_url
                                        .trim_start_matches("https://")
                                        .trim_start_matches("http://")
                                        .trim_end_matches('/');
                                    ui.label(
                                        egui::RichText::new(clip_text(host, 20))
                                            .font(mono_font(10.0))
                                            .color(TEXT_FAINT()),
                                    )
                                    .on_hover_text(ws_url);
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        let (cr, cresp) = ui.allocate_exact_size(vec2(72.0, 22.0), Sense::click());
                                        ui.painter().rect_filled(
                                            cr,
                                            CornerRadius::same(6),
                                            if cresp.hovered() { BG_ELEVATED() } else { BG_CARD() },
                                        );
                                        ui.painter().rect_stroke(
                                            cr,
                                            CornerRadius::same(6),
                                            Stroke::new(1.0, BORDER_HAIRLINE()),
                                            StrokeKind::Inside,
                                        );
                                        let ic = if copied { ACCENT_GREEN() } else { TEXT_SECONDARY() };
                                        if copied {
                                            paint_check(ui.painter(), pos2(cr.min.x + 12.0, cr.center().y), 9.5, ic);
                                        } else {
                                            paint_link(ui.painter(), pos2(cr.min.x + 12.0, cr.center().y), 9.5, ic);
                                        }
                                        ui.painter().text(
                                            pos2(cr.min.x + 22.0, cr.center().y),
                                            Align2::LEFT_CENTER,
                                            if copied { "Copied" } else { "Copy link" },
                                            regular_font(10.5),
                                            if copied { ACCENT_GREEN() } else { TEXT_SECONDARY() },
                                        );
                                        if cresp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if cresp.clicked() {
                                            ctx.copy_text(ws_url.to_string());
                                            state.inbox_ui.copied_link_at = Some(time);
                                        }
                                    });
                                });
                            }
                        });
                    },
                );
            }

            // Left pane body: Search + Filter pills + Room cards
            let left_body = Rect::from_min_max(
                pos2(left_rect.min.x + 10.0, left_hdr.max.y + 8.0),
                pos2(left_rect.max.x - 10.0, left_rect.max.y - footer_h - 8.0),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(left_body), |ui| {
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(8, 5))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let (sr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                            paint_search(ui.painter(), sr.center(), 11.0, TEXT_FAINT());
                            let clear_w = if state.inbox_ui.search_query.is_empty() { 0.0 } else { 18.0 };
                            let w = (ui.available_width() - clear_w - 4.0).max(60.0);
                            ui.add(
                                TextEdit::singleline(&mut state.inbox_ui.search_query)
                                    .hint_text(egui::RichText::new("Search rooms or projects…").color(TEXT_FAINT()))
                                    .font(regular_font(12.0))
                                    .frame(false)
                                    .desired_width(w),
                            );
                            if !state.inbox_ui.search_query.is_empty() {
                                let (xr, xresp) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::click());
                                if xresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_close(ui.painter(), xr.center(), 8.0, TEXT_MUTED());
                                if xresp.clicked() {
                                    state.inbox_ui.search_query.clear();
                                }
                            }
                        });
                    });

                ui.add_space(8.0);

                // Filter pills
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 4.0;
                    for (fid, flbl) in [("all", "All"), ("group", "Groups"), ("dm", "Direct")] {
                        let sel = state.inbox_ui.kind_filter == fid;
                        let (pr, presp) = ui.allocate_exact_size(
                            vec2((flbl.len() as f32 * 6.5 + 18.0).max(44.0), 22.0),
                            Sense::click(),
                        );
                        if sel {
                            ui.painter().rect_filled(pr, CornerRadius::same(11), BG_ELEVATED());
                            ui.painter().rect_stroke(pr, CornerRadius::same(11), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                        } else if presp.hovered() {
                            ui.painter().rect_filled(pr, CornerRadius::same(11), BG_HOVER());
                        }
                        ui.painter().text(
                            pr.center(),
                            Align2::CENTER_CENTER,
                            flbl,
                            if sel { medium_font(10.8) } else { regular_font(10.8) },
                            if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                        );
                        if presp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if presp.clicked() {
                            state.inbox_ui.kind_filter = fid.to_string();
                        }
                    }
                });

                ui.add_space(8.0);

                let filtered = filter_inbox_rooms(&st.rooms, &state.inbox_ui.search_query, &state.inbox_ui.kind_filter);
                if filtered.is_empty() {
                    ui.add_space(20.0);
                    ui.vertical_centered(|ui| {
                        let msg = if st.rooms.is_empty() {
                            "No rooms yet.\nClick + New to start a room."
                        } else {
                            "No matching rooms."
                        };
                        ui.label(egui::RichText::new(msg).font(regular_font(11.5)).color(TEXT_MUTED()));
                    });
                } else {
                    egui::ScrollArea::vertical()
                        .id_salt("inbox_rooms_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            ui.spacing_mut().item_spacing.y = 4.0;
                            for room in filtered {
                                let selected = state.selected_inbox_room_id.as_deref() == Some(room.id.as_str());
                                let row_w = ui.available_width();
                                let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 58.0), Sense::click());
                                if selected {
                                    ui.painter().rect_filled(rr, CornerRadius::same(9), BG_ELEVATED());
                                    ui.painter().rect_stroke(rr, CornerRadius::same(9), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                                    ui.painter().rect_filled(
                                        Rect::from_min_max(
                                            pos2(rr.min.x + 1.0, rr.min.y + 10.0),
                                            pos2(rr.min.x + 3.5, rr.max.y - 10.0),
                                        ),
                                        CornerRadius::same(2),
                                        ACCENT_BLUE(),
                                    );
                                } else if rresp.hovered() {
                                    ui.painter().rect_filled(rr, CornerRadius::same(9), crate::theme::hover_tint());
                                }
                                if rresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }

                                let av_r = Rect::from_center_size(pos2(rr.min.x + 26.0, rr.center().y), vec2(34.0, 34.0));
                                paint_room_avatar(ui.painter(), av_r, room);

                                // Overlay the active room AI mascot badge on the corner of the room avatar
                                let lead_agent = room
                                    .active_agent_ids
                                    .first()
                                    .and_then(|aid| st.agents.iter().find(|a| &a.id == aid));
                                let room_ai_working = !room.active_agents.is_empty() || !room.active_agent_turn_ids.is_empty();
                                if let Some(ag) = lead_agent {
                                    let mini_r = Rect::from_center_size(pos2(av_r.max.x - 2.0, av_r.max.y - 2.0), vec2(17.0, 17.0));
                                    ui.painter().circle_filled(mini_r.center(), 9.5, BG_SIDEBAR());
                                    paint_inbox_agent_mascot(
                                        ctx,
                                        ui.painter(),
                                        mini_r,
                                        Some(ag),
                                        &ag.name,
                                        if room_ai_working { AvatarExpression::Thinking } else { AvatarExpression::Idle },
                                        time,
                                        0.3,
                                    );
                                }
                                if room.active_project_run_count > 0 || room_ai_working {
                                    ctx.request_repaint_after(Duration::from_millis(80));
                                    let pulse = (0.65 + 0.35 * (time * 4.0).sin()) as f32;
                                    ui.painter().circle_filled(
                                        pos2(av_r.max.x - 1.0, av_r.min.y + 1.0),
                                        4.0,
                                        with_alpha(ACCENT_GREEN(), (255.0 * pulse) as u8),
                                    );
                                }

                                let time_txt = format_inbox_room_time(&room.updated_at);
                                let time_w = if time_txt.is_empty() { 0.0 } else { 38.0 };
                                let title_x = av_r.max.x + 10.0;
                                let max_title_chars = ((rr.max.x - title_x - time_w - 8.0) / 6.7).max(8.0) as usize;
                                ui.painter().text(
                                    pos2(title_x, rr.min.y + 19.0),
                                    Align2::LEFT_CENTER,
                                    clip_text(&room.title, max_title_chars),
                                    if selected { medium_font(12.8) } else { regular_font(12.8) },
                                    if selected { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                if !time_txt.is_empty() {
                                    ui.painter().text(
                                        pos2(rr.max.x - 10.0, rr.min.y + 19.0),
                                        Align2::RIGHT_CENTER,
                                        time_txt,
                                        regular_font(10.0),
                                        TEXT_FAINT(),
                                    );
                                }

                                // Subtitle metadata row (prioritizes live typing / AI working status!)
                                let is_dm = room.kind.eq_ignore_ascii_case("dm") || room.kind.eq_ignore_ascii_case("direct");
                                let my_mid = st.member.as_ref().map(|m| m.id.as_str());
                                let other_typing: Vec<&str> = room
                                    .typing
                                    .iter()
                                    .filter(|t| {
                                        if is_owner {
                                            t.actor_type != "owner"
                                        } else {
                                            !(t.actor_type == "member" && my_mid == Some(t.actor_id.as_str()))
                                        }
                                    })
                                    .map(|t| t.actor_name.as_str())
                                    .collect();
                                let (meta_str, meta_col) = if !other_typing.is_empty() {
                                    (format!("{} typing…", other_typing.join(", ")), ACCENT_GREEN())
                                } else if let Some(active) = room.active_agents.first() {
                                    (format!("{} · {}", active.agent_name, active.detail), ACCENT_BLUE())
                                } else if room_ai_working {
                                    ("AI working…".to_string(), ACCENT_BLUE())
                                } else {
                                    let mut meta_parts = Vec::new();
                                    if let Some(pn) = room.project_name.as_deref().filter(|s| !s.is_empty()) {
                                        meta_parts.push(format!("Project: {pn}"));
                                    } else {
                                        meta_parts.push(if is_dm { "Direct".to_string() } else { "Group".to_string() });
                                    }
                                    if !room.active_agent_ids.is_empty() {
                                        meta_parts.push(format!("{} AI", room.active_agent_ids.len()));
                                    }
                                    (
                                        meta_parts.join(" · "),
                                        if room.active_project_run_count > 0 { ACCENT_COBALT() } else { TEXT_FAINT() },
                                    )
                                };
                                let max_meta_chars = ((rr.max.x - title_x - 42.0) / 5.7).max(10.0) as usize;
                                ui.painter().text(
                                    pos2(title_x, rr.min.y + 39.0),
                                    Align2::LEFT_CENTER,
                                    clip_text(&meta_str, max_meta_chars),
                                    regular_font(10.5),
                                    meta_col,
                                );

                                // Compact live run / approval / task count badge
                                if room.active_project_run_count > 0 {
                                    let badge_r = Rect::from_center_size(pos2(rr.max.x - 22.0, rr.min.y + 39.0), vec2(30.0, 16.0));
                                    ui.painter().rect_filled(badge_r, CornerRadius::same(8), with_alpha(ACCENT_COBALT(), 36));
                                    ui.painter().text(badge_r.center(), Align2::CENTER_CENTER, "LIVE", bold_font(8.8), ACCENT_COBALT());
                                } else if room.pending_approval_count > 0 || room.open_task_count > 0 {
                                    let (cnt, bcol) = if room.pending_approval_count > 0 {
                                        (room.pending_approval_count, ACCENT_AMBER())
                                    } else {
                                        (room.open_task_count, ACCENT_BLUE())
                                    };
                                    let badge_r = Rect::from_center_size(pos2(rr.max.x - 18.0, rr.min.y + 39.0), vec2(20.0, 16.0));
                                    ui.painter().rect_filled(badge_r, CornerRadius::same(8), with_alpha(bcol, 32));
                                    ui.painter().text(badge_r.center(), Align2::CENTER_CENTER, cnt.to_string(), bold_font(9.5), bcol);
                                }

                                if rresp.clicked() {
                                    state.selected_inbox_room_id = Some(room.id.clone());
                                    state.inbox_ui.files_room_id.clear();
                                    state.inbox_ui.files_dir.clear();
                                    state.inbox_ui.files_entries.clear();
                                    state.inbox_ui.selected_file = None;
                                    state.inbox_ui.files_error = None;
                                    action.select_inbox_room = Some(room.id.clone());
                                    action.load_inbox_workspace = Some(room.id.clone());
                                }
                            }
                        });
                }
            });

            // -----------------------------------------------------------------
            // CENTER PANE: Room Header, Live Project Strip, Messages, Composer
            // -----------------------------------------------------------------
            let active_room = state
                .selected_inbox_room_id
                .as_deref()
                .and_then(|rid| st.rooms.iter().find(|r| r.id == rid));

            let Some(room) = active_room else {
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(center_rect), |ui| {
                    ui.vertical_centered(|ui| {
                        ui.add_space((center_rect.height() * 0.34).max(60.0));
                        let (ir, _) = ui.allocate_exact_size(vec2(44.0, 44.0), Sense::hover());
                        ui.painter().rect_filled(ir, CornerRadius::same(12), BG_CARD());
                        ui.painter().rect_stroke(ir, CornerRadius::same(12), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                        paint_comment(ui.painter(), ir.center(), 20.0, TEXT_MUTED());
                        ui.add_space(12.0);
                        ui.label(egui::RichText::new("Select a room").font(bold_font(16.0)).color(TEXT_PRIMARY()));
                        ui.add_space(4.0);
                        ui.label(
                            egui::RichText::new("Pick a room from the sidebar or create a new one to collaborate on chats & live projects.")
                                .font(regular_font(12.5))
                                .color(TEXT_MUTED()),
                        );
                        ui.add_space(14.0);
                        if is_owner
                            && ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+ New Room").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(114.0, 32.0)),
                                )
                                .clicked()
                        {
                            state.inbox_new_room_open = true;
                        }
                    });
                });
                show_new_room_modal(ctx, state, st, &available_projects, &mut action);
                show_people_invites_modal(ctx, state, st, &mut action);
                return;
            };

            let live_runs = workspace.map(|w| w.live_runs.as_slice()).unwrap_or(&[]);
            let active_live_run = live_runs
                .iter()
                .find(|r| r.status.eq_ignore_ascii_case("running") || r.status.eq_ignore_ascii_case("waiting_for_model"));
            let room_project_name = workspace
                .and_then(|w| w.project_name.as_deref())
                .or(room.project_name.as_deref())
                .filter(|s| !s.trim().is_empty());
            let room_preview_url = workspace
                .and_then(|w| w.preview_url.as_deref())
                .or(room.preview_url.as_deref())
                .filter(|s| !s.trim().is_empty())
                .map(str::to_string);
            let room_can_view_files = workspace
                .map(|w| w.can_view_files)
                .unwrap_or_else(|| room.project_path.is_some() && (is_owner || (room.project_collaboration && room.guest_can_view_files)));

            let room_hdr_h = 56.0;
            let room_hdr = Rect::from_min_max(center_rect.min, pos2(center_rect.max.x, center_rect.min.y + room_hdr_h));
            ui.painter().line_segment(
                [pos2(room_hdr.min.x + 16.0, room_hdr.max.y - 0.5), pos2(room_hdr.max.x - 16.0, room_hdr.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(
                egui::UiBuilder::new().max_rect(Rect::from_min_max(
                    pos2(room_hdr.min.x + 18.0, room_hdr.min.y + 8.0),
                    pos2(room_hdr.max.x - 14.0, room_hdr.max.y - 8.0),
                )),
                |ui| {
                    ui.horizontal_centered(|ui| {
                        let (av_r, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                        paint_room_avatar(ui.painter(), av_r, room);
                        let header_agents: Vec<&InboxAgentBrief> = room
                            .active_agent_ids
                            .iter()
                            .filter_map(|aid| st.agents.iter().find(|a| &a.id == aid))
                            .collect();
                        if !header_agents.is_empty() {
                            ui.add_space(2.0);
                            for (idx, ag) in header_agents.iter().take(3).enumerate() {
                                let is_ag_busy = room.active_agents.iter().any(|a| a.agent_id == ag.id)
                                    || room.active_agent_turn_ids.iter().any(|id| id == &ag.id);
                                let (mr, mresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::hover());
                                paint_inbox_agent_mascot(
                                    ctx,
                                    ui.painter(),
                                    mr,
                                    Some(ag),
                                    &ag.name,
                                    if is_ag_busy { AvatarExpression::Thinking } else { AvatarExpression::Idle },
                                    time,
                                    idx as f64 * 0.7,
                                );
                                mresp.on_hover_text(if is_ag_busy {
                                    format!("{} (working…)", ag.name)
                                } else {
                                    ag.name.clone()
                                });
                            }
                        }
                        ui.add_space(4.0);
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.horizontal(|ui| {
                                ui.label(
                                    egui::RichText::new(clip_text(&room.title, 30))
                                        .font(bold_font(14.5))
                                        .color(TEXT_PRIMARY()),
                                );
                                if let Some(pn) = room_project_name {
                                    paint_status_pill(
                                        ui,
                                        &format!("Project: {pn}"),
                                        if active_live_run.is_some() { ACCENT_COBALT() } else { ACCENT_GREEN() },
                                    );
                                }
                            });
                            let mut sub_parts = vec![trigger_mode_label(&room.agent_trigger_mode).to_string()];
                            if !room.member_ids.is_empty() {
                                let mc = room.member_ids.len();
                                sub_parts.push(if mc == 1 { "1 member".to_string() } else { format!("{mc} members") });
                            }
                            if !room.active_agent_ids.is_empty() {
                                let names: Vec<&str> = room
                                    .active_agent_ids
                                    .iter()
                                    .filter_map(|aid| st.agents.iter().find(|a| &a.id == aid).map(|a| a.name.as_str()))
                                    .collect();
                                if !names.is_empty() {
                                    sub_parts.push(names.join(", "));
                                }
                            }
                            ui.label(
                                egui::RichText::new(clip_text(&sub_parts.join(" · "), 56))
                                    .font(regular_font(10.8))
                                    .color(TEXT_MUTED()),
                            );
                        });

                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;

                            // Room Settings button (owner only)
                            if is_owner {
                                let (gr, gresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                                ui.painter().rect_filled(gr, CornerRadius::same(7), if gresp.hovered() { BG_ELEVATED() } else { BG_CARD() });
                                ui.painter().rect_stroke(gr, CornerRadius::same(7), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                                paint_sliders(ui.painter(), gr.center(), 13.0, if gresp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                                if gresp.hovered() {
                                    ctx.set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if gresp.on_hover_text("Room settings, linked project, agents & members").clicked() {
                                    state.inbox_ui.edit_room_title = room.title.clone();
                                    state.inbox_ui.confirm_delete_room = false;
                                    state.inbox_ui.room_settings_open = true;
                                }
                            }

                            // Workspace / Notes & Tasks drawer toggle
                            let ws_count = workspace
                                .map(|w| w.notes.len() + w.tasks.len())
                                .unwrap_or_else(|| (room.note_count.max(0) + room.open_task_count.max(0)) as usize);
                            let nt_sel = state.inbox_workspace_open && state.inbox_ui.drawer_tab != InboxDrawerTab::Project;
                            let ws_label = if ws_count > 0 { format!("Notes & Tasks ({ws_count})") } else { "Notes & Tasks".to_string() };
                            let (nt_r, nt_resp) = ui.allocate_exact_size(vec2((ws_label.len() as f32 * 6.0 + 28.0).max(108.0), 28.0), Sense::click());
                            ui.painter().rect_filled(nt_r, CornerRadius::same(7), if nt_sel || nt_resp.hovered() { BG_ELEVATED() } else { BG_CARD() });
                            ui.painter().rect_stroke(nt_r, CornerRadius::same(7), Stroke::new(1.0, if nt_sel { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                            paint_file_text(ui.painter(), pos2(nt_r.min.x + 12.0, nt_r.center().y), 11.5, if nt_sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                            ui.painter().text(pos2(nt_r.min.x + 23.0, nt_r.center().y), Align2::LEFT_CENTER, ws_label, medium_font(11.0), if nt_sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                            if nt_resp.hovered() {
                                ctx.set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if nt_resp.clicked() {
                                if nt_sel {
                                    state.inbox_workspace_open = false;
                                } else {
                                    state.inbox_workspace_open = true;
                                    state.inbox_ui.drawer_tab = InboxDrawerTab::Notes;
                                    action.load_inbox_workspace = Some(room.id.clone());
                                }
                            }

                            // Live Project Collaboration drawer button
                            let proj_sel = state.inbox_workspace_open && state.inbox_ui.drawer_tab == InboxDrawerTab::Project;
                            let proj_lbl = if active_live_run.is_some() {
                                "Project · Live"
                            } else if !live_runs.is_empty() {
                                "Project"
                            } else {
                                "Project"
                            };
                            let proj_w = if active_live_run.is_some() { 98.0 } else { 72.0 };
                            let (pr, presp) = ui.allocate_exact_size(vec2(proj_w, 28.0), Sense::click());
                            ui.painter().rect_filled(
                                pr,
                                CornerRadius::same(7),
                                if proj_sel || presp.hovered() { BG_ELEVATED() } else { BG_CARD() },
                            );
                            ui.painter().rect_stroke(
                                pr,
                                CornerRadius::same(7),
                                Stroke::new(1.0, if active_live_run.is_some() { with_alpha(ACCENT_COBALT(), 130) } else if proj_sel { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                                StrokeKind::Inside,
                            );
                            let dot_c = if active_live_run.is_some() { ACCENT_COBALT() } else if room_project_name.is_some() { ACCENT_GREEN() } else { TEXT_FAINT() };
                            ui.painter().circle_filled(pos2(pr.min.x + 12.0, pr.center().y), 3.2, dot_c);
                            ui.painter().text(pos2(pr.min.x + 21.0, pr.center().y), Align2::LEFT_CENTER, proj_lbl, medium_font(11.0), if proj_sel || active_live_run.is_some() { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                            if presp.hovered() {
                                ctx.set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if presp.on_hover_text("Collaborate on a linked project and watch the agent work live").clicked() {
                                if proj_sel {
                                    state.inbox_workspace_open = false;
                                } else {
                                    state.inbox_workspace_open = true;
                                    state.inbox_ui.drawer_tab = InboxDrawerTab::Project;
                                    action.load_inbox_workspace = Some(room.id.clone());
                                }
                            }

                            // Live Web Preview button (when linked project has static HTML entry)
                            if let Some(purl) = room_preview_url.as_deref() {
                                let (pvr, pvresp) = ui.allocate_exact_size(vec2(92.0, 28.0), Sense::click());
                                ui.painter().rect_filled(
                                    pvr,
                                    CornerRadius::same(7),
                                    if pvresp.hovered() { with_alpha(ACCENT_COBALT(), 44) } else { with_alpha(ACCENT_COBALT(), 26) },
                                );
                                ui.painter().rect_stroke(
                                    pvr,
                                    CornerRadius::same(7),
                                    Stroke::new(1.0, with_alpha(ACCENT_COBALT(), 120)),
                                    StrokeKind::Inside,
                                );
                                ui.painter().circle_filled(pos2(pvr.min.x + 11.0, pvr.center().y), 3.2, ACCENT_GREEN());
                                ui.painter().text(
                                    pos2(pvr.min.x + 20.0, pvr.center().y),
                                    Align2::LEFT_CENTER,
                                    "Live Preview",
                                    medium_font(10.8),
                                    TEXT_PRIMARY(),
                                );
                                if pvresp.hovered() {
                                    ctx.set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if pvresp.on_hover_text("Open interactive web preview of the linked project").clicked() {
                                    action.open_inbox_preview_url = Some(purl.to_string());
                                }
                            }

                            // Summarize button (owner only)
                            if is_owner {
                                let (sm_r, sm_resp) = ui.allocate_exact_size(vec2(92.0, 28.0), Sense::click());
                                ui.painter().rect_filled(sm_r, CornerRadius::same(7), if sm_resp.hovered() { BG_ELEVATED() } else { BG_CARD() });
                                ui.painter().rect_stroke(sm_r, CornerRadius::same(7), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                                paint_sparkle(ui.painter(), pos2(sm_r.min.x + 12.0, sm_r.center().y), 11.0, ACCENT_BLUE());
                                ui.painter().text(pos2(sm_r.min.x + 23.0, sm_r.center().y), Align2::LEFT_CENTER, "Summarize", medium_font(11.0), TEXT_PRIMARY());
                                if sm_resp.hovered() {
                                    ctx.set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if sm_resp.on_hover_text("Summarize meeting notes & extract tasks").clicked() {
                                    action.summarize_inbox_room = Some(room.id.clone());
                                    state.inbox_workspace_open = true;
                                    state.inbox_ui.drawer_tab = InboxDrawerTab::Notes;
                                }
                            }
                        });
                    });
                },
            );

            // Live Real-Time Project Collaboration Banner (visible to ALL collaborators when an agent is working!)
            let live_banner_h = if active_live_run.is_some() { 48.0 } else { 0.0 };
            if let Some(lr) = active_live_run {
                let banner_r = Rect::from_min_max(
                    pos2(center_rect.min.x + 14.0, room_hdr.max.y + 6.0),
                    pos2(center_rect.max.x - 14.0, room_hdr.max.y + live_banner_h),
                );
                ui.painter().rect_filled(banner_r, CornerRadius::same(10), with_alpha(ACCENT_COBALT(), 22));
                ui.painter().rect_stroke(banner_r, CornerRadius::same(10), Stroke::new(1.0, with_alpha(ACCENT_COBALT(), 95)), StrokeKind::Inside);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(banner_r.shrink2(vec2(12.0, 5.0))), |ui| {
                    ui.horizontal_centered(|ui| {
                        let pulse = (0.55 + 0.45 * (time * 4.5).sin()) as f32;
                        let (dr, _) = ui.allocate_exact_size(vec2(10.0, 10.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 4.2, with_alpha(ACCENT_COBALT(), (255.0 * pulse) as u8));
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 0.0;
                            ui.label(
                                egui::RichText::new(format!("Coding Agent working on {} · requested by {}", lr.project_name, lr.started_by_name))
                                    .font(bold_font(11.2))
                                    .color(TEXT_PRIMARY()),
                            );
                            let step_preview = if lr.live_step.trim().is_empty() {
                                lr.title.as_str()
                            } else {
                                lr.live_step.as_str()
                            };
                            ui.label(
                                egui::RichText::new(clip_text(step_preview, 84))
                                    .font(regular_font(10.5))
                                    .color(TEXT_SECONDARY()),
                            );
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if is_owner
                                && ui
                                    .add(egui::Button::new(egui::RichText::new("Open in Code").font(medium_font(10.5))).fill(BG_CARD()).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                            {
                                action.open_run_id = Some(lr.run_id.clone());
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Watch Live").font(bold_font(10.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                            {
                                state.inbox_workspace_open = true;
                                state.inbox_ui.drawer_tab = InboxDrawerTab::Project;
                                action.load_inbox_workspace = Some(room.id.clone());
                            }
                        });
                    });
                });
            }

            // Composer sizing (with @mention chips & owner whisper toggle)
            let room_agents: Vec<&crate::models::InboxAgentBrief> = room
                .active_agent_ids
                .iter()
                .filter_map(|aid| st.agents.iter().find(|a| &a.id == aid))
                .collect();
            let chips_bar_h = if !room_agents.is_empty() || is_owner { 26.0 } else { 0.0 };
            let est_lines = (state.inbox_composer.lines().count().max(1)).min(4);
            let comp_h = 46.0 + (est_lines.saturating_sub(1) as f32) * 18.0;
            let comp_outer_h = comp_h + chips_bar_h + 24.0;
            let msg_area = Rect::from_min_max(
                pos2(center_rect.min.x, room_hdr.max.y + live_banner_h),
                pos2(center_rect.max.x, (center_rect.max.y - comp_outer_h).max(room_hdr.max.y + live_banner_h + 80.0)),
            );
            let col_w = (center_rect.width() - 48.0).clamp(280.0, 860.0);
            let side_pad = ((center_rect.width() - col_w) * 0.5).max(20.0);

            // Messages Scroll Area
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(msg_area), |ui| {
                egui::ScrollArea::vertical()
                    .id_salt(("inbox_msgs_scroll", &room.id))
                    .auto_shrink([false, false])
                    .stick_to_bottom(true)
                    .show(ui, |ui| {
                        ui.add_space(14.0);
                        if messages.is_empty() {
                            ui.vertical_centered(|ui| {
                                ui.add_space((msg_area.height() * 0.25).max(32.0));
                                ui.label(
                                    egui::RichText::new(format!("Start of #{}", room.title))
                                        .font(bold_font(15.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.add_space(4.0);
                                ui.label(
                                    egui::RichText::new("Chat with collaborators, summon @AI teammates, or open the Project tab to work on code together in real time.")
                                        .font(regular_font(12.2))
                                        .color(TEXT_MUTED()),
                                );
                            });
                        } else {
                            let mut prev: Option<&InboxMessage> = None;
                            for m in messages {
                                let curr_day = inbox_day_key(&m.ts);
                                let prev_day = prev.map(|p| inbox_day_key(&p.ts)).unwrap_or_default();
                                if !curr_day.is_empty() && curr_day != prev_day {
                                    let day_lbl = format_inbox_day_label(&m.ts);
                                    if !day_lbl.is_empty() {
                                        ui.add_space(8.0);
                                        ui.horizontal(|ui| {
                                            ui.add_space(side_pad);
                                            let (lr, _) = ui.allocate_exact_size(vec2(col_w, 20.0), Sense::hover());
                                            let mid_y = lr.center().y;
                                            let pill_w = (day_lbl.len() as f32 * 6.0 + 22.0).max(88.0);
                                            let pill_r = Rect::from_center_size(lr.center(), vec2(pill_w, 20.0));
                                            ui.painter().line_segment([pos2(lr.min.x, mid_y), pos2(pill_r.min.x - 10.0, mid_y)], Stroke::new(1.0, BORDER_HAIRLINE()));
                                            ui.painter().line_segment([pos2(pill_r.max.x + 10.0, mid_y), pos2(lr.max.x, mid_y)], Stroke::new(1.0, BORDER_HAIRLINE()));
                                            ui.painter().rect_filled(pill_r, CornerRadius::same(10), BG_CARD());
                                            ui.painter().rect_stroke(pill_r, CornerRadius::same(10), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                                            ui.painter().text(pill_r.center(), Align2::CENTER_CENTER, day_lbl, medium_font(10.0), TEXT_MUTED());
                                        });
                                        ui.add_space(10.0);
                                    }
                                }

                                let stacked = should_stack_message(prev, m);
                                let kind = classify_inbox_sender(&m.sender_type, &m.text);
                                let is_whisper = m.visibility.as_deref() == Some("owner_only");
                                let time_str = format_inbox_time(&m.ts);
                                if !stacked && prev.is_some() {
                                    ui.add_space(10.0);
                                } else if prev.is_some() {
                                    ui.add_space(3.0);
                                }

                                let my_member_id = st.member.as_ref().map(|mm| mm.id.as_str());
                                let shared_md_style = MarkdownStyle {
                                    body_size: 13.8,
                                    text_color: TEXT_PRIMARY(),
                                    strong_color: if crate::theme::is_light_mode() { TEXT_PRIMARY() } else { Color32::WHITE },
                                    muted_color: TEXT_MUTED(),
                                    accent_color: ACCENT_COBALT(),
                                    code_bg: BG_INPUT(),
                                    code_fg: TEXT_PRIMARY(),
                                    quote_bg: BG_CARD(),
                                    link_color: ACCENT_BLUE(),
                                    highlight_bg: with_alpha(ACCENT_BLUE(), 30),
                                    highlight_fg: TEXT_PRIMARY(),
                                    thick_body: true,
                                };
                                match kind {
                                    InboxSenderKind::SystemError => {
                                        ui.horizontal(|ui| {
                                            ui.add_space(side_pad);
                                            egui::Frame::NONE
                                                .fill(with_alpha(ACCENT_RED(), 16))
                                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 75)))
                                                .corner_radius(CornerRadius::same(10))
                                                .inner_margin(egui::Margin::symmetric(12, 9))
                                                .show(ui, |ui| {
                                                    ui.set_width((col_w - 24.0).max(180.0));
                                                    ui.vertical(|ui| {
                                                        ui.horizontal(|ui| {
                                                            paint_status_pill(ui, "System Error", ACCENT_RED());
                                                            if !time_str.is_empty() {
                                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                                    ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                                });
                                                            }
                                                        });
                                                        ui.add_space(4.0);
                                                        ui.add(egui::Label::new(egui::RichText::new(&m.text).font(regular_font(12.2)).color(TEXT_SECONDARY())).selectable(true).wrap());
                                                    });
                                                });
                                        });
                                    }
                                    InboxSenderKind::SystemInfo => {
                                        ui.horizontal(|ui| {
                                            ui.add_space(side_pad);
                                            ui.allocate_ui_with_layout(
                                                vec2(col_w, 0.0),
                                                egui::Layout::top_down(egui::Align::Center),
                                                |ui| {
                                                    egui::Frame::NONE
                                                        .fill(BG_CARD())
                                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                                        .corner_radius(CornerRadius::same(12))
                                                        .inner_margin(egui::Margin::symmetric(12, 5))
                                                        .show(ui, |ui| {
                                                            ui.add(egui::Label::new(egui::RichText::new(&m.text).font(regular_font(11.2)).color(TEXT_MUTED())).selectable(true).wrap());
                                                        });
                                                },
                                            );
                                        });
                                    }
                                    InboxSenderKind::Owner => {
                                        let max_bw = (col_w * 0.72).clamp(180.0, 580.0);
                                        ui.horizontal(|ui| {
                                            ui.add_space(side_pad);
                                            ui.allocate_ui_with_layout(
                                                vec2(col_w, 0.0),
                                                egui::Layout::top_down(egui::Align::Max),
                                                |ui| {
                                                    if !stacked {
                                                        ui.horizontal(|ui| {
                                                            if is_whisper {
                                                                paint_status_pill(ui, "Private Whisper", ACCENT_AMBER());
                                                            }
                                                            if !time_str.is_empty() {
                                                                ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                            }
                                                            ui.label(egui::RichText::new("You").font(medium_font(11.2)).color(TEXT_MUTED()));
                                                        });
                                                        ui.add_space(2.0);
                                                    }
                                                    egui::Frame::NONE
                                                        .fill(if is_whisper { with_alpha(ACCENT_AMBER(), 20) } else { BG_ELEVATED() })
                                                        .stroke(Stroke::new(1.0, if is_whisper { with_alpha(ACCENT_AMBER(), 95) } else { BORDER_STRONG() }))
                                                        .corner_radius(CornerRadius::same(14))
                                                        .inner_margin(egui::Margin::symmetric(13, 8))
                                                        .show(ui, |ui| {
                                                            ui.set_max_width(max_bw);
                                                            ui.with_layout(egui::Layout::top_down(egui::Align::LEFT), |ui| {
                                                                render_rich_markdown(ui, &m.text, &shared_md_style, (max_bw - 26.0).max(160.0));
                                                            });
                                                        });
                                                    render_inbox_message_reactions(ui, ctx, &room.id, m, is_owner, my_member_id, &mut action);
                                                },
                                            );
                                        });
                                    }
                                    InboxSenderKind::Agent => {
                                        let max_bw = (col_w * 0.82).clamp(220.0, 680.0);
                                        let agent_brief = st.agents.iter().find(|a| a.id == m.sender_id || a.name.eq_ignore_ascii_case(&m.sender_name));
                                        let card_running = m.coding_card.as_ref().is_some_and(|c| {
                                            c.status.eq_ignore_ascii_case("running") || c.status.eq_ignore_ascii_case("waiting_for_model")
                                        });
                                        ui.horizontal_top(|ui| {
                                            ui.add_space(side_pad);
                                            if stacked {
                                                ui.add_space(40.0);
                                            } else {
                                                let (ar, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                                                paint_inbox_agent_mascot(
                                                    ctx,
                                                    ui.painter(),
                                                    ar,
                                                    agent_brief,
                                                    &m.sender_name,
                                                    if card_running { AvatarExpression::Thinking } else { AvatarExpression::Idle },
                                                    time,
                                                    (m.seq as f64) * 0.35,
                                                );
                                                ui.add_space(8.0);
                                            }
                                            ui.vertical(|ui| {
                                                if !stacked {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(&m.sender_name).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                        paint_status_pill(ui, "AI", ACCENT_BLUE());
                                                        if is_whisper {
                                                            paint_status_pill(ui, "Private", ACCENT_AMBER());
                                                        }
                                                        if !time_str.is_empty() {
                                                            ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                        }
                                                    });
                                                    ui.add_space(3.0);
                                                }
                                                if let Some(card) = m.coding_card.as_ref() {
                                                    let is_card_running = card.status.eq_ignore_ascii_case("running")
                                                        || card.status.eq_ignore_ascii_case("waiting_for_model");
                                                    let (scol, slbl) = project_run_status_badge(&card.status);
                                                    let shimmer_phase = ((time * 1.15).fract()) as f32;
                                                    if is_card_running {
                                                        ctx.request_repaint_after(Duration::from_millis(33));
                                                    }
                                                    let card_border = if is_card_running {
                                                        let pulse = 0.55 + 0.45 * ((time * 3.4).sin() as f32);
                                                        with_alpha(Color32::from_rgb(0xC8, 0xD2, 0xE2), (110.0 + 95.0 * pulse) as u8)
                                                    } else if is_whisper {
                                                        with_alpha(ACCENT_AMBER(), 95)
                                                    } else {
                                                        BORDER_STRONG()
                                                    };
                                                    let card_resp = egui::Frame::NONE
                                                        .fill(BG_CARD())
                                                        .stroke(Stroke::new(1.15, card_border))
                                                        .corner_radius(CornerRadius::same(13))
                                                        .inner_margin(egui::Margin::same(12))
                                                        .show(ui, |ui| {
                                                            ui.set_max_width(max_bw);
                                                            ui.set_min_width((max_bw * 0.68).min(380.0));
                                                            ui.horizontal(|ui| {
                                                                paint_status_pill(ui, slbl, scol);
                                                                ui.label(
                                                                    egui::RichText::new(&card.project_name)
                                                                        .font(mono_font(10.5))
                                                                        .color(TEXT_MUTED()),
                                                                );
                                                            });
                                                            ui.add_space(4.0);
                                                            ui.label(
                                                                egui::RichText::new(&card.title)
                                                                    .font(bold_font(12.8))
                                                                    .color(TEXT_PRIMARY()),
                                                            );
                                                            if let Some(sum) = card.summary.as_deref().filter(|s| !s.trim().is_empty()) {
                                                                ui.add_space(4.0);
                                                                render_rich_markdown(ui, sum, &shared_md_style, (max_bw - 24.0).max(160.0));
                                                            } else if is_card_running {
                                                                ui.add_space(3.0);
                                                                ui.label(
                                                                    egui::RichText::new(format!(
                                                                        "Coding Agent is inspecting and updating {}…",
                                                                        card.project_name
                                                                    ))
                                                                    .font(regular_font(11.5))
                                                                    .color(TEXT_SECONDARY()),
                                                                );
                                                            }
                                                            if !card.files_changed.is_empty() {
                                                                ui.add_space(6.0);
                                                                ui.horizontal_wrapped(|ui| {
                                                                    ui.spacing_mut().item_spacing = vec2(4.0, 4.0);
                                                                    for f in card.files_changed.iter().take(6) {
                                                                        egui::Frame::NONE
                                                                            .fill(BG_ELEVATED())
                                                                            .corner_radius(CornerRadius::same(5))
                                                                            .inner_margin(egui::Margin::symmetric(6, 2))
                                                                            .show(ui, |ui| {
                                                                                ui.label(
                                                                                    egui::RichText::new(f)
                                                                                        .font(mono_font(9.8))
                                                                                        .color(ACCENT_GREEN()),
                                                                                );
                                                                            });
                                                                    }
                                                                    if card.files_changed.len() > 6 {
                                                                        ui.label(
                                                                            egui::RichText::new(format!(
                                                                                "+{} more",
                                                                                card.files_changed.len() - 6
                                                                            ))
                                                                            .font(regular_font(10.0))
                                                                            .color(TEXT_FAINT()),
                                                                        );
                                                                    }
                                                                });
                                                            }
                                                            let card_preview = card.preview_url.as_deref().or(room_preview_url.as_deref());
                                                            if card_preview.is_some() || room_can_view_files || is_owner {
                                                                ui.add_space(8.0);
                                                                ui.horizontal_wrapped(|ui| {
                                                                    ui.spacing_mut().item_spacing = vec2(6.0, 4.0);
                                                                    if let Some(pu) = card_preview {
                                                                        if ui
                                                                            .add(
                                                                                egui::Button::new(
                                                                                    egui::RichText::new("Open Live Preview")
                                                                                        .font(bold_font(10.8))
                                                                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                                                                )
                                                                                .fill(ACCENT_WHITE_BTN())
                                                                                .corner_radius(CornerRadius::same(7)),
                                                                            )
                                                                            .clicked()
                                                                        {
                                                                            action.open_inbox_preview_url = Some(pu.to_string());
                                                                        }
                                                                    }
                                                                    if room_can_view_files
                                                                        && ui
                                                                            .add(
                                                                                egui::Button::new(
                                                                                    egui::RichText::new("Browse Files")
                                                                                        .font(medium_font(10.5)),
                                                                                )
                                                                                .fill(BG_ELEVATED())
                                                                                .corner_radius(CornerRadius::same(7)),
                                                                            )
                                                                            .clicked()
                                                                    {
                                                                        state.inbox_workspace_open = true;
                                                                        state.inbox_ui.drawer_tab = InboxDrawerTab::Files;
                                                                        state.inbox_ui.files_room_id = room.id.clone();
                                                                        action.load_inbox_files = Some((room.id.clone(), String::new()));
                                                                    }
                                                                    if is_owner
                                                                        && ui
                                                                            .add(
                                                                                egui::Button::new(
                                                                                    egui::RichText::new("Open in Code")
                                                                                        .font(medium_font(10.5)),
                                                                                )
                                                                                .fill(BG_ELEVATED())
                                                                                .corner_radius(CornerRadius::same(7)),
                                                                            )
                                                                            .clicked()
                                                                    {
                                                                        action.open_run_id = Some(card.run_id.clone());
                                                                    }
                                                                });
                                                            }
                                                        });
                                                    if is_card_running {
                                                        let rect = card_resp.response.rect;
                                                        let sweep_w = (rect.width() * 0.28).max(48.0);
                                                        let sweep_x = rect.min.x - sweep_w + (rect.width() + sweep_w * 2.0) * shimmer_phase;
                                                        let sheen_r = Rect::from_min_max(
                                                            pos2(sweep_x, rect.min.y),
                                                            pos2(sweep_x + sweep_w, rect.max.y),
                                                        );
                                                        ui.painter().with_clip_rect(rect).rect_filled(
                                                            sheen_r,
                                                            CornerRadius::same(13),
                                                            Color32::from_rgba_unmultiplied(220, 228, 244, 18),
                                                        );
                                                    }
                                                } else {
                                                    egui::Frame::NONE
                                                        .fill(if is_whisper { with_alpha(ACCENT_AMBER(), 14) } else { BG_CARD() })
                                                        .stroke(Stroke::new(1.0, if is_whisper { with_alpha(ACCENT_AMBER(), 85) } else { BORDER_SUBTLE() }))
                                                        .corner_radius(CornerRadius::same(14))
                                                        .inner_margin(egui::Margin::symmetric(13, 9))
                                                        .show(ui, |ui| {
                                                            ui.set_max_width(max_bw);
                                                            render_rich_markdown(ui, &m.text, &shared_md_style, (max_bw - 26.0).max(160.0));
                                                        });
                                                }
                                                if !m.images.is_empty() {
                                                    ui.add_space(6.0);
                                                    ui.horizontal_wrapped(|ui| {
                                                        ui.spacing_mut().item_spacing = vec2(8.0, 6.0);
                                                        for img in &m.images {
                                                            let lbl = img.label.as_deref().unwrap_or("Preview");
                                                            if paint_inbox_screenshot_thumb(
                                                                ui,
                                                                app_logos,
                                                                &mut action.fetch_logo_urls,
                                                                &img.url,
                                                                lbl,
                                                                vec2(210.0, 126.0),
                                                            ) {
                                                                state.inbox_ui.lightbox_image = Some((img.url.clone(), lbl.to_string()));
                                                            }
                                                        }
                                                    });
                                                }
                                                render_inbox_message_reactions(ui, ctx, &room.id, m, is_owner, my_member_id, &mut action);
                                            });
                                        });
                                    }
                                    InboxSenderKind::Member => {
                                        let max_bw = (col_w * 0.72).clamp(180.0, 580.0);
                                        let av_col = deterministic_avatar_color(&m.sender_name);
                                        ui.horizontal_top(|ui| {
                                            ui.add_space(side_pad);
                                            if stacked {
                                                ui.add_space(38.0);
                                            } else {
                                                let (ar, _) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::hover());
                                                ui.painter().circle_filled(ar.center(), 15.0, with_alpha(av_col, 42));
                                                ui.painter().circle_stroke(ar.center(), 15.0, Stroke::new(1.0, with_alpha(av_col, 95)));
                                                ui.painter().text(ar.center(), Align2::CENTER_CENTER, initials_for_name(&m.sender_name), bold_font(10.5), av_col);
                                                ui.add_space(8.0);
                                            }
                                            ui.vertical(|ui| {
                                                if !stacked {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(&m.sender_name).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                        if !time_str.is_empty() {
                                                            ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                        }
                                                    });
                                                    ui.add_space(2.0);
                                                }
                                                egui::Frame::NONE
                                                    .fill(BG_CARD())
                                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                                    .corner_radius(CornerRadius::same(14))
                                                    .inner_margin(egui::Margin::symmetric(13, 8))
                                                    .show(ui, |ui| {
                                                        ui.set_max_width(max_bw);
                                                        render_rich_markdown(ui, &m.text, &shared_md_style, (max_bw - 26.0).max(160.0));
                                                    });
                                                render_inbox_message_reactions(ui, ctx, &room.id, m, is_owner, my_member_id, &mut action);
                                            });
                                        });
                                    }
                                }
                                prev = Some(m);
                            }
                        }

                        // Live AI Working Indicators (always visible when an agent is thinking or using tools!)
                        let working_list: Vec<(String, String, String)> = if !room.active_agents.is_empty() {
                            room.active_agents
                                .iter()
                                .map(|a| (a.agent_id.clone(), a.agent_name.clone(), a.detail.clone()))
                                .collect()
                        } else {
                            room.active_agent_turn_ids
                                .iter()
                                .map(|aid| {
                                    let name = st
                                        .agents
                                        .iter()
                                        .find(|a| &a.id == aid)
                                        .map(|a| a.name.clone())
                                        .unwrap_or_else(|| "AI".to_string());
                                    (aid.clone(), name, "Working…".to_string())
                                })
                                .collect()
                        };
                        if !working_list.is_empty() {
                            ctx.request_repaint_after(Duration::from_millis(50));
                            ui.add_space(10.0);
                            for (idx, (aid, aname, detail)) in working_list.iter().enumerate() {
                                let ab = st.agents.iter().find(|a| &a.id == aid);
                                ui.horizontal_top(|ui| {
                                    ui.add_space(side_pad);
                                    let (ar, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                                    paint_inbox_agent_mascot(
                                        ctx,
                                        ui.painter(),
                                        ar,
                                        ab,
                                        aname,
                                        AvatarExpression::Thinking,
                                        time,
                                        idx as f64 * 0.6,
                                    );
                                    ui.add_space(8.0);
                                    egui::Frame::NONE
                                        .fill(with_alpha(ACCENT_BLUE(), 16))
                                        .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 85)))
                                        .corner_radius(CornerRadius::same(14))
                                        .inner_margin(egui::Margin::symmetric(12, 8))
                                        .show(ui, |ui| {
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(aname).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                paint_status_pill(ui, "Working", ACCENT_BLUE());
                                                ui.label(
                                                    egui::RichText::new(detail)
                                                        .font(regular_font(12.0))
                                                        .color(TEXT_SECONDARY()),
                                                );
                                                let (dr, _) = ui.allocate_exact_size(vec2(22.0, 14.0), Sense::hover());
                                                paint_bouncing_dots(ui.painter(), pos2(dr.min.x + 3.0, dr.center().y), ACCENT_BLUE(), time);
                                            });
                                        });
                                });
                                ui.add_space(6.0);
                            }
                        } else if is_owner && room.watching {
                            ctx.request_repaint_after(Duration::from_millis(80));
                            ui.add_space(8.0);
                            ui.horizontal(|ui| {
                                ui.add_space(side_pad);
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(12))
                                    .inner_margin(egui::Margin::symmetric(10, 6))
                                    .show(ui, |ui| {
                                        ui.horizontal(|ui| {
                                            let (er, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                                            paint_eye(ui.painter(), er.center(), 13.0, ACCENT_BLUE());
                                            ui.label(
                                                egui::RichText::new("Watching & noting silently…")
                                                    .font(regular_font(11.5))
                                                    .color(TEXT_MUTED()),
                                            );
                                        });
                                    });
                            });
                        }

                        // Live Guest / Owner Typing Indicators
                        let my_member_id_tail = st.member.as_ref().map(|mm| mm.id.as_str());
                        let active_typers: Vec<&crate::models::InboxTypingParticipant> = room
                            .typing
                            .iter()
                            .filter(|t| {
                                if is_owner {
                                    t.actor_type != "owner"
                                } else {
                                    !(t.actor_type == "member" && my_member_id_tail == Some(t.actor_id.as_str()))
                                }
                            })
                            .collect();
                        if !active_typers.is_empty() {
                            ctx.request_repaint_after(Duration::from_millis(60));
                            ui.add_space(8.0);
                            let names: Vec<&str> = active_typers.iter().map(|t| t.actor_name.as_str()).collect();
                            let verb = if names.len() == 1 { "is typing" } else { "are typing" };
                            let first_name = names[0];
                            let av_col = deterministic_avatar_color(first_name);
                            ui.horizontal(|ui| {
                                ui.add_space(side_pad);
                                let (ar, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::hover());
                                ui.painter().circle_filled(ar.center(), 12.0, with_alpha(av_col, 42));
                                ui.painter().circle_stroke(ar.center(), 12.0, Stroke::new(1.0, with_alpha(av_col, 95)));
                                ui.painter().text(ar.center(), Align2::CENTER_CENTER, initials_for_name(first_name), bold_font(9.2), av_col);
                                ui.add_space(6.0);
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(12))
                                    .inner_margin(egui::Margin::symmetric(10, 5))
                                    .show(ui, |ui| {
                                        ui.horizontal(|ui| {
                                            ui.label(
                                                egui::RichText::new(format!("{} {verb}", names.join(", ")))
                                                    .font(regular_font(11.5))
                                                    .color(TEXT_SECONDARY()),
                                            );
                                            let (dr, _) = ui.allocate_exact_size(vec2(22.0, 14.0), Sense::hover());
                                            paint_bouncing_dots(ui.painter(), pos2(dr.min.x + 3.0, dr.center().y), TEXT_MUTED(), time);
                                        });
                                    });
                            });
                        }

                        ui.add_space(14.0);
                    });
            });

            // Quick @mention chips (with agent mascots!) + Owner Private Whisper toggle above composer pill
            if chips_bar_h > 0.0 {
                let bar_r = Rect::from_min_max(
                    pos2(center_rect.min.x + side_pad, center_rect.max.y - 12.0 - comp_h - chips_bar_h),
                    pos2(center_rect.min.x + side_pad + col_w, center_rect.max.y - 14.0 - comp_h),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(bar_r), |ui| {
                    ui.horizontal_centered(|ui| {
                        ui.spacing_mut().item_spacing.x = 5.0;
                        for (idx, ag) in room_agents.iter().enumerate() {
                            let label = format!("@{}", ag.name);
                            let chip_w = (label.len() as f32 * 6.4 + 28.0).clamp(64.0, 160.0);
                            let (cr, cresp) = ui.allocate_exact_size(vec2(chip_w, 22.0), Sense::click());
                            ui.painter().rect_filled(
                                cr,
                                CornerRadius::same(11),
                                if cresp.hovered() { with_alpha(ACCENT_BLUE(), 34) } else { with_alpha(ACCENT_BLUE(), 20) },
                            );
                            ui.painter().rect_stroke(
                                cr,
                                CornerRadius::same(11),
                                Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 75)),
                                StrokeKind::Inside,
                            );
                            let mr = Rect::from_center_size(pos2(cr.min.x + 12.0, cr.center().y), vec2(15.0, 15.0));
                            paint_inbox_agent_mascot(
                                ctx,
                                ui.painter(),
                                mr,
                                Some(ag),
                                &ag.name,
                                AvatarExpression::Idle,
                                time,
                                idx as f64 * 0.5,
                            );
                            ui.painter().text(
                                pos2(cr.min.x + 23.0, cr.center().y),
                                Align2::LEFT_CENTER,
                                label,
                                medium_font(10.5),
                                ACCENT_BLUE(),
                            );
                            if cresp.hovered() {
                                ctx.set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if cresp.on_hover_text(format!("Mention @{}", ag.name)).clicked() {
                                if !state.inbox_composer.is_empty() && !state.inbox_composer.ends_with(' ') {
                                    state.inbox_composer.push(' ');
                                }
                                state.inbox_composer.push_str(&format!("@{} ", ag.name));
                                ctx.memory_mut(|m| m.request_focus(Id::new("inbox_composer_input")));
                            }
                        }
                        if is_owner {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let w_on = state.inbox_ui.private_whisper;
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new(if w_on { "Whisper: ON (AI only)" } else { "Whisper (AI only)" })
                                                .font(medium_font(10.5))
                                                .color(if w_on { ACCENT_AMBER() } else { TEXT_MUTED() }),
                                        )
                                        .fill(if w_on { with_alpha(ACCENT_AMBER(), 26) } else { BG_CARD() })
                                        .stroke(Stroke::new(1.0, if w_on { with_alpha(ACCENT_AMBER(), 110) } else { BORDER_HAIRLINE() }))
                                        .corner_radius(CornerRadius::same(10)),
                                    )
                                    .on_hover_text("Send privately to room AI teammates — hidden from invited collaborators")
                                    .clicked()
                                {
                                    state.inbox_ui.private_whisper = !state.inbox_ui.private_whisper;
                                }
                            });
                        }
                    });
                });
            }

            // Bottom-Pinned Floating Pill Composer
            let pill_rect = Rect::from_min_max(
                pos2(center_rect.min.x + side_pad, center_rect.max.y - 12.0 - comp_h),
                pos2(center_rect.min.x + side_pad + col_w, center_rect.max.y - 12.0),
            );
            let comp_focused = ctx.memory(|m| m.has_focus(Id::new("inbox_composer_input")));
            let whisper_active = is_owner && state.inbox_ui.private_whisper;
            ui.painter().rect_filled(pill_rect, CornerRadius::same(14), BG_INPUT());
            ui.painter().rect_stroke(
                pill_rect,
                CornerRadius::same(14),
                Stroke::new(
                    1.0,
                    if whisper_active {
                        with_alpha(ACCENT_AMBER(), 130)
                    } else if comp_focused {
                        BORDER_STRONG()
                    } else {
                        BORDER_SUBTLE()
                    },
                ),
                StrokeKind::Inside,
            );
            let edit_rect = Rect::from_min_max(
                pos2(pill_rect.min.x + 14.0, pill_rect.min.y + 10.0),
                pos2(pill_rect.max.x - 50.0, pill_rect.max.y - 8.0),
            );
            let mut send_now = false;
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                egui::ScrollArea::vertical()
                    .id_salt("inbox_composer_scroll")
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        let hint = if whisper_active {
                            format!("Private whisper to AI in {}… (hidden from guests)", room.title)
                        } else {
                            format!("Message {}… (Enter to send, Shift+Enter for newline)", room.title)
                        };
                        let resp = ui.add(
                            TextEdit::multiline(&mut state.inbox_composer)
                                .id(Id::new("inbox_composer_input"))
                                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                                .font(regular_font(13.0))
                                .frame(false)
                                .desired_rows(est_lines)
                                .desired_width(edit_rect.width()),
                        );
                        if resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter) && !i.modifiers.shift) {
                            send_now = true;
                        }
                    });
            });

            let has_text = !state.inbox_composer.trim().is_empty();
            // Typing indicator heartbeat: emit typing=true while actively typing in a public room,
            // and typing=false immediately when cleared, sent, or unfocused.
            let should_be_typing = has_text && comp_focused && !whisper_active && !send_now;
            if state.inbox_ui.last_typing_was_active && state.inbox_ui.last_typing_room_id != room.id {
                if !state.inbox_ui.last_typing_room_id.is_empty() {
                    action.send_inbox_typing = Some((state.inbox_ui.last_typing_room_id.clone(), false));
                }
                state.inbox_ui.last_typing_was_active = false;
            }
            if should_be_typing {
                if !state.inbox_ui.last_typing_was_active
                    || state.inbox_ui.last_typing_room_id != room.id
                    || (time - state.inbox_ui.last_typing_sent_at) >= 2.5
                {
                    action.send_inbox_typing = Some((room.id.clone(), true));
                    state.inbox_ui.last_typing_sent_at = time;
                    state.inbox_ui.last_typing_room_id = room.id.clone();
                    state.inbox_ui.last_typing_was_active = true;
                }
            } else if state.inbox_ui.last_typing_was_active {
                action.send_inbox_typing = Some((room.id.clone(), false));
                state.inbox_ui.last_typing_was_active = false;
            }
            let send_r = Rect::from_center_size(pos2(pill_rect.max.x - 24.0, pill_rect.max.y - 23.0), vec2(28.0, 28.0));
            let sresp = ui.interact(send_r, Id::new("inbox_send_btn"), Sense::click());
            ui.painter().circle_filled(
                send_r.center(),
                14.0,
                if has_text { ACCENT_WHITE_BTN() } else { BG_ELEVATED() },
            );
            paint_send_arrow(
                ui.painter(),
                send_r.center(),
                12.0,
                if has_text { ACCENT_WHITE_BTN_TEXT() } else { TEXT_FAINT() },
            );
            if sresp.hovered() && has_text {
                ctx.set_cursor_icon(CursorIcon::PointingHand);
            }
            if sresp.on_hover_text("Send message").clicked() {
                send_now = true;
            }
            if send_now {
                let txt = state.inbox_composer.trim_end_matches('\n').trim().to_string();
                if !txt.is_empty() {
                    action.send_inbox_msg = Some((room.id.clone(), txt, whisper_active));
                }
                state.inbox_composer.clear();
                state.inbox_ui.last_typing_was_active = false;
            }

            // -----------------------------------------------------------------
            // RIGHT PANE: Collaborative Project | Notes | Tasks Drawer
            // -----------------------------------------------------------------
            if ws_open {
                paint_curved_surface(ui.painter(), right_rect, 20);
                let dhdr = Rect::from_min_max(
                    pos2(right_rect.min.x + 2.0, right_rect.min.y + 2.0),
                    pos2(right_rect.max.x - 2.0, right_rect.min.y + header_h),
                );
                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(Rect::from_min_max(
                        pos2(dhdr.min.x + 14.0, dhdr.min.y + 8.0),
                        pos2(dhdr.max.x - 10.0, dhdr.max.y - 8.0),
                    )),
                    |ui| {
                        ui.horizontal_centered(|ui| {
                            ui.label(egui::RichText::new("Room Workspace").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let (xr, xresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                                if xresp.hovered() {
                                    ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                                    ctx.set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_close(ui.painter(), xr.center(), 9.5, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if xresp.clicked() {
                                    state.inbox_workspace_open = false;
                                }
                            });
                        });
                    },
                );

                let dbody = Rect::from_min_max(
                    pos2(right_rect.min.x + 12.0, dhdr.max.y + 8.0),
                    pos2(right_rect.max.x - 12.0, right_rect.max.y - 12.0),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(dbody), |ui| {
                    let n_runs = workspace.map(|w| w.live_runs.len()).unwrap_or(0);
                    let n_notes = workspace.map(|w| w.notes.len()).unwrap_or(0);
                    let n_tasks = workspace.map(|w| w.tasks.len()).unwrap_or(0);
                    let mut tabs: Vec<(InboxDrawerTab, String)> = vec![
                        (InboxDrawerTab::Project, format!("Project ({n_runs})")),
                    ];
                    if room_can_view_files {
                        tabs.push((InboxDrawerTab::Files, "Files".to_string()));
                    }
                    tabs.push((InboxDrawerTab::Notes, format!("Notes ({n_notes})")));
                    tabs.push((InboxDrawerTab::Tasks, format!("Tasks ({n_tasks})")));
                    if state.inbox_ui.drawer_tab == InboxDrawerTab::Files && !room_can_view_files {
                        state.inbox_ui.drawer_tab = InboxDrawerTab::Project;
                    }
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(9))
                        .inner_margin(egui::Margin::same(3))
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 3.0;
                                let cnt = tabs.len() as f32;
                                let sw = (ui.available_width() - 3.0 * (cnt - 1.0)) / cnt;
                                for (tab, lbl) in tabs {
                                    let sel = state.inbox_ui.drawer_tab == tab;
                                    let (tr, tresp) = ui.allocate_exact_size(vec2(sw, 26.0), Sense::click());
                                    if sel {
                                        ui.painter().rect_filled(tr, CornerRadius::same(6), BG_ELEVATED());
                                        ui.painter().rect_stroke(tr, CornerRadius::same(6), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                                    } else if tresp.hovered() {
                                        ui.painter().rect_filled(tr, CornerRadius::same(6), crate::theme::hover_tint());
                                    }
                                    ui.painter().text(
                                        tr.center(),
                                        Align2::CENTER_CENTER,
                                        lbl,
                                        if sel { medium_font(10.5) } else { regular_font(10.5) },
                                        if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                    if tresp.hovered() {
                                        ctx.set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if tresp.clicked() {
                                        state.inbox_ui.drawer_tab = tab;
                                        if tab == InboxDrawerTab::Files && state.inbox_ui.files_room_id != room.id {
                                            state.inbox_ui.files_room_id = room.id.clone();
                                            state.inbox_ui.files_dir.clear();
                                            state.inbox_ui.selected_file = None;
                                            action.load_inbox_files = Some((room.id.clone(), String::new()));
                                        }
                                    }
                                }
                            });
                        });

                    ui.add_space(10.0);
                    let Some(ws) = workspace else {
                        ui.label(egui::RichText::new("Loading workspace…").font(regular_font(12.0)).color(TEXT_MUTED()));
                        return;
                    };

                    egui::ScrollArea::vertical()
                        .id_salt("inbox_drawer_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| match state.inbox_ui.drawer_tab {
                            InboxDrawerTab::Project => {
                                show_project_collab_tab(
                                    ctx,
                                    ui,
                                    state,
                                    room,
                                    ws,
                                    is_owner,
                                    &available_projects,
                                    app_logos,
                                    &mut action,
                                );
                            }
                            InboxDrawerTab::Files => {
                                show_files_tab(ui, state, room, ws, &mut action);
                            }
                            InboxDrawerTab::Notes => {
                                show_notes_tab(ui, state, room, ws, is_owner, &mut action);
                            }
                            InboxDrawerTab::Tasks => {
                                show_tasks_tab(ui, state, room, ws, is_owner, &mut action);
                            }
                        });
                });
            }
        });

    if let Some(st) = inbox {
        if let Some(room) = st.rooms.iter().find(|r| Some(r.id.as_str()) == state.selected_inbox_room_id.as_deref()) {
            show_room_settings_modal(ctx, state, st, room, &available_projects, &mut action);
        } else {
            state.inbox_ui.room_settings_open = false;
        }
        show_new_room_modal(ctx, state, st, &available_projects, &mut action);
        show_people_invites_modal(ctx, state, st, &mut action);
    }
    show_screenshot_lightbox_modal(ctx, state, app_logos, &mut action);

    action
}

fn show_screenshot_lightbox_modal(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    app_logos: &mut AppLogoCache,
    action: &mut SecondaryAction,
) {
    let Some((url, label)) = state.inbox_ui.lightbox_image.clone() else {
        return;
    };
    let mut close = crate::theme::paint_modal_backdrop(ctx, "inbox_lightbox_backdrop");
    let modal_w = (ctx.screen_rect().width() - 64.0).clamp(420.0, 900.0);
    let max_h = (ctx.screen_rect().height() - 64.0).clamp(320.0, 680.0);

    egui::Window::new("inbox_screenshot_lightbox")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
        .default_width(modal_w)
        .min_width(modal_w)
        .max_width(modal_w)
        .max_height(max_h)
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::same(16))
                .shadow(crate::theme::popover_shadow()),
        )
        .show(ctx, |ui| {
            ui.set_width((modal_w - 32.0).max(360.0));
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(&label).font(bold_font(14.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.small_button("Close").clicked() {
                        close = true;
                    }
                    if ui.small_button("Open in Browser").clicked() {
                        action.open_inbox_preview_url = Some(url.clone());
                    }
                });
            });
            ui.add_space(10.0);
            let avail_w = ui.available_width();
            let avail_h = (max_h - 90.0).max(220.0);
            let (rect, _) = ui.allocate_exact_size(vec2(avail_w, avail_h), Sense::hover());
            ui.painter().rect_filled(rect, CornerRadius::same(10), BG_INPUT());
            if let Some((tex_id, img_sz)) = app_logos.get_or_fetch_image(&url, &mut action.fetch_logo_urls) {
                let iw = (img_sz[0].max(1)) as f32;
                let ih = (img_sz[1].max(1)) as f32;
                let scale = (rect.width() / iw).min(rect.height() / ih);
                let draw_rect = Rect::from_center_size(rect.center(), vec2(iw * scale, ih * scale));
                ui.painter().with_clip_rect(rect).image(
                    tex_id,
                    draw_rect,
                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                    Color32::WHITE,
                );
            } else {
                ui.painter().text(
                    rect.center(),
                    Align2::CENTER_CENTER,
                    "Loading screenshot…",
                    regular_font(12.0),
                    TEXT_MUTED(),
                );
            }
        });

    if close {
        state.inbox_ui.lightbox_image = None;
    }
}

fn show_files_tab(
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    room: &InboxRoom,
    ws: &InboxWorkspaceResponse,
    action: &mut SecondaryAction,
) {
    let proj_label = ws
        .project_name
        .as_deref()
        .or(room.project_name.as_deref())
        .unwrap_or("Project");
    ui.horizontal(|ui| {
        if !state.inbox_ui.files_dir.is_empty() || state.inbox_ui.selected_file.is_some() {
            if ui.small_button("Back").clicked() {
                if state.inbox_ui.selected_file.is_some() {
                    state.inbox_ui.selected_file = None;
                } else {
                    let parent = state
                        .inbox_ui
                        .files_dir
                        .rsplit_once('/')
                        .map(|(p, _)| p.to_string())
                        .unwrap_or_default();
                    state.inbox_ui.files_room_id = room.id.clone();
                    action.load_inbox_files = Some((room.id.clone(), parent));
                }
            }
        }
        let crumb = if let Some(sf) = state.inbox_ui.selected_file.as_ref() {
            format!("{proj_label}/{}", sf.path)
        } else if state.inbox_ui.files_dir.is_empty() {
            proj_label.to_string()
        } else {
            format!("{proj_label}/{}", state.inbox_ui.files_dir)
        };
        ui.label(egui::RichText::new(clip_text(&crumb, 34)).font(bold_font(11.5)).color(TEXT_PRIMARY()));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let (rr, rresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
            if rresp.hovered() {
                ui.painter().rect_filled(rr, CornerRadius::same(5), BG_ELEVATED());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_refresh(ui.painter(), rr.center(), 10.0, TEXT_MUTED());
            if rresp.on_hover_text("Refresh files").clicked() {
                state.inbox_ui.selected_file = None;
                state.inbox_ui.files_room_id = room.id.clone();
                action.load_inbox_files = Some((room.id.clone(), state.inbox_ui.files_dir.clone()));
            }
        });
    });

    ui.add_space(6.0);
    if let Some(err) = state.inbox_ui.files_error.as_deref() {
        ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
        ui.add_space(6.0);
    }

    if let Some(sf) = state.inbox_ui.selected_file.clone() {
        ui.label(
            egui::RichText::new(format!(
                "{} lines{}",
                sf.line_count,
                if sf.truncated { " (showing first 400)" } else { "" }
            ))
            .font(regular_font(10.0))
            .color(TEXT_FAINT()),
        );
        ui.add_space(4.0);
        egui::Frame::NONE
            .fill(BG_INPUT())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(8))
            .inner_margin(egui::Margin::same(8))
            .show(ui, |ui| {
                ui.set_width((ui.available_width() - 2.0).max(180.0));
                egui::ScrollArea::both()
                    .id_salt(("inbox_file_code", &sf.path))
                    .max_height(420.0)
                    .show(ui, |ui| {
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(&sf.content)
                                    .font(mono_font(10.5))
                                    .color(TEXT_PRIMARY()),
                            )
                            .selectable(true),
                        );
                    });
            });
        return;
    }

    if state.inbox_ui.files_loading {
        ui.label(egui::RichText::new("Loading project files…").font(regular_font(11.2)).color(TEXT_MUTED()));
        return;
    }
    if state.inbox_ui.files_entries.is_empty() {
        if state.inbox_ui.files_room_id != room.id {
            state.inbox_ui.files_room_id = room.id.clone();
            action.load_inbox_files = Some((room.id.clone(), String::new()));
            ui.label(egui::RichText::new("Loading project files…").font(regular_font(11.2)).color(TEXT_MUTED()));
        } else {
            ui.label(egui::RichText::new("No visible files in this folder.").font(regular_font(11.2)).color(TEXT_MUTED()));
        }
        return;
    }

    for entry in state.inbox_ui.files_entries.clone() {
        let is_dir = entry.kind == "dir";
        let (rr, rresp) = ui.allocate_exact_size(vec2(ui.available_width(), 28.0), Sense::click());
        if rresp.hovered() {
            ui.painter().rect_filled(rr, CornerRadius::same(6), BG_ELEVATED());
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        let prefix = if is_dir { "[DIR]" } else { "FILE" };
        ui.painter().text(
            pos2(rr.min.x + 8.0, rr.center().y),
            Align2::LEFT_CENTER,
            prefix,
            mono_font(9.2),
            if is_dir { ACCENT_BLUE() } else { TEXT_FAINT() },
        );
        ui.painter().text(
            pos2(rr.min.x + 48.0, rr.center().y),
            Align2::LEFT_CENTER,
            clip_text(&entry.name, 26),
            if is_dir { medium_font(11.2) } else { regular_font(11.2) },
            if is_dir { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
        );
        if let Some(sz) = entry.size {
            let kb = (sz / 1024).max(1);
            ui.painter().text(
                pos2(rr.max.x - 8.0, rr.center().y),
                Align2::RIGHT_CENTER,
                format!("{kb} KB"),
                regular_font(9.5),
                TEXT_FAINT(),
            );
        }
        if rresp.clicked() {
            if is_dir {
                state.inbox_ui.files_room_id = room.id.clone();
                action.load_inbox_files = Some((room.id.clone(), entry.path));
            } else {
                state.inbox_ui.files_room_id = room.id.clone();
                action.read_inbox_file = Some((room.id.clone(), entry.path));
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn show_project_collab_tab(
    ctx: &egui::Context,
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    room: &InboxRoom,
    ws: &InboxWorkspaceResponse,
    is_owner: bool,
    available_projects: &[(String, String)],
    app_logos: &mut AppLogoCache,
    action: &mut SecondaryAction,
) {
    // 1. Linked Project configuration (owner) or badge (member)
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(egui::Margin::same(10))
        .show(ui, |ui| {
            ui.set_width((ui.available_width() - 2.0).max(180.0));
            ui.label(egui::RichText::new("LINKED PROJECT").font(bold_font(9.5)).color(TEXT_FAINT()));
            ui.add_space(4.0);
            if is_owner {
                let curr_path = ws.project_path.as_deref().or(room.project_path.as_deref()).unwrap_or("");
                let curr_label = available_projects
                    .iter()
                    .find(|(_, p)| p == curr_path)
                    .map(|(n, _)| n.as_str())
                    .or(ws.project_name.as_deref())
                    .unwrap_or("Select a project…");
                egui::ComboBox::from_id_salt(("inbox_proj_pick", &room.id))
                    .selected_text(egui::RichText::new(curr_label).font(medium_font(11.5)))
                    .width(ui.available_width())
                    .show_ui(ui, |ui| {
                        if ui.selectable_label(curr_path.is_empty(), "No project linked").clicked() {
                            action.update_inbox_room = Some((
                                room.id.clone(),
                                json!({ "projectPath": "", "projectCollaboration": false }),
                            ));
                        }
                        for (name, path) in available_projects {
                            if ui.selectable_label(curr_path == path, name).clicked() {
                                action.update_inbox_room = Some((
                                    room.id.clone(),
                                    json!({ "projectPath": path, "projectCollaboration": true }),
                                ));
                            }
                        }
                    });
                ui.add_space(6.0);
                let mut collab = ws.project_collaboration || room.project_collaboration;
                if ui
                    .checkbox(&mut collab, "Live collaboration (previews, screenshots & runs)")
                    .changed()
                {
                    action.update_inbox_room = Some((
                        room.id.clone(),
                        json!({ "projectCollaboration": collab }),
                    ));
                }
                if collab {
                    let mut guest_code = ws.guest_can_run_code || room.guest_can_run_code;
                    if ui
                        .checkbox(&mut guest_code, "Allow guests to run coding tasks directly")
                        .changed()
                    {
                        action.update_inbox_room = Some((
                            room.id.clone(),
                            json!({ "guestCanRunCode": guest_code }),
                        ));
                    }
                    let mut guest_files = ws.guest_can_view_files || room.guest_can_view_files;
                    if ui
                        .checkbox(&mut guest_files, "Allow guests to browse read-only project files")
                        .changed()
                    {
                        action.update_inbox_room = Some((
                            room.id.clone(),
                            json!({ "guestCanViewFiles": guest_files }),
                        ));
                    }
                }
                ui.add_space(6.0);
                ui.label(egui::RichText::new("AGENT MEMORY").font(bold_font(9.2)).color(TEXT_FAINT()));
                ui.add_space(3.0);
                let curr_mem = effective_memory_mode(
                    if ws.memory_mode.is_empty() { &room.memory_mode } else { &ws.memory_mode },
                    !curr_path.is_empty(),
                );
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(4.0, 4.0);
                    for (mid, mlbl) in [
                        ("project", "Room + Project"),
                        ("cowork", "Full Cowork"),
                        ("isolated", "Isolated"),
                    ] {
                        let sel = curr_mem == mid;
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new(mlbl)
                                        .font(medium_font(10.0))
                                        .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                                )
                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(6)),
                            )
                            .clicked()
                            && !sel
                        {
                            action.update_inbox_room = Some((
                                room.id.clone(),
                                json!({ "memoryMode": mid }),
                            ));
                        }
                    }
                });
            } else if let Some(pn) = ws.project_name.as_deref().filter(|s| !s.is_empty()) {
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new(pn).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                    paint_status_pill(ui, "Live shared", ACCENT_GREEN());
                });
            } else {
                ui.label(egui::RichText::new("Ask the room owner to link a project for live collaboration.").font(regular_font(11.2)).color(TEXT_MUTED()));
            }
        });

    ui.add_space(8.0);

    // 1b. Visual Preview Stage (Live Web Preview + Latest Coding Agent Screenshots)
    if ws.has_web_preview || !ws.screenshots.is_empty() {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(10))
            .inner_margin(egui::Margin::same(10))
            .show(ui, |ui| {
                ui.set_width((ui.available_width() - 2.0).max(180.0));
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("LIVE VISUAL PREVIEW").font(bold_font(9.5)).color(TEXT_FAINT()));
                    if let Some(pu) = ws.preview_url.as_deref() {
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Open Live Preview")
                                            .font(bold_font(10.2))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                            {
                                action.open_inbox_preview_url = Some(pu.to_string());
                            }
                        });
                    }
                });
                if let Some(latest) = ws.screenshots.first() {
                    ui.add_space(6.0);
                    let w = ui.available_width();
                    let lbl = latest.label.as_deref().unwrap_or("Latest preview");
                    if paint_inbox_screenshot_thumb(
                        ui,
                        app_logos,
                        &mut action.fetch_logo_urls,
                        &latest.url,
                        lbl,
                        vec2(w, (w * 0.58).clamp(110.0, 175.0)),
                    ) {
                        state.inbox_ui.lightbox_image = Some((latest.url.clone(), lbl.to_string()));
                    }
                } else if ws.has_web_preview {
                    ui.add_space(4.0);
                    ui.label(
                        egui::RichText::new("Interactive HTML preview is ready — click Open Live Preview to inspect in your browser.")
                            .font(regular_font(10.8))
                            .color(TEXT_MUTED()),
                    );
                }
            });
        ui.add_space(8.0);
    }

    // 2. Start a live collaborative coding task right from Shared Inbox
    let has_linked_proj = ws.project_name.as_deref().is_some_and(|s| !s.is_empty())
        || ws.project_path.as_deref().is_some_and(|s| !s.is_empty());
    let can_start_run = is_owner || (ws.can_run_code && has_linked_proj);
    if can_start_run {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(10))
            .inner_margin(egui::Margin::same(10))
            .show(ui, |ui| {
                ui.set_width((ui.available_width() - 2.0).max(180.0));
                ui.label(egui::RichText::new("RUN AGENT ON PROJECT").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                ui.add(
                    TextEdit::multiline(&mut state.inbox_ui.project_run_goal)
                        .hint_text("Describe a feature, bug fix, or review… Everyone in this room will see live progress and output.")
                        .desired_rows(3)
                        .desired_width(f32::INFINITY),
                );
                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    egui::ComboBox::from_id_salt(("inbox_run_mode", &room.id))
                        .selected_text(if state.inbox_ui.project_run_mode == "fast" { "Fast" } else { "Agent" })
                        .width(68.0)
                        .show_ui(ui, |ui| {
                            ui.selectable_value(&mut state.inbox_ui.project_run_mode, "agent".to_string(), "Agent");
                            ui.selectable_value(&mut state.inbox_ui.project_run_mode, "fast".to_string(), "Fast");
                        });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let can_go = !state.inbox_ui.project_run_goal.trim().is_empty() && has_linked_proj;
                        if ui
                            .add_enabled(
                                can_go,
                                egui::Button::new(
                                    egui::RichText::new("Run on Project")
                                        .font(bold_font(11.2))
                                        .color(if can_go { ACCENT_WHITE_BTN_TEXT() } else { TEXT_FAINT() }),
                                )
                                .fill(if can_go { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(7)),
                            )
                            .on_disabled_hover_text(if has_linked_proj { "Enter a task description" } else { "Link a project above first" })
                            .clicked()
                        {
                            let goal = state.inbox_ui.project_run_goal.trim().to_string();
                            let title = clip_text(&goal, 60);
                            let ppath = ws.project_path.clone().or_else(|| room.project_path.clone());
                            action.start_inbox_project_run = Some((
                                room.id.clone(),
                                title,
                                goal,
                                ppath,
                                state.inbox_ui.project_run_mode.clone(),
                            ));
                            state.inbox_ui.project_run_goal.clear();
                        }
                    });
                });
            });
        ui.add_space(10.0);
    }

    // 3. Live & recent project runs (streaming real-time steps & outputs to all collaborators!)
    ui.label(egui::RichText::new("LIVE ACTIVITY & OUTPUTS").font(bold_font(9.5)).color(TEXT_FAINT()));
    ui.add_space(5.0);
    if ws.live_runs.is_empty() {
        ui.label(
            egui::RichText::new("No project runs yet. Start a task above — both collaborators will watch the agent work in real time and receive the output here and in chat.")
                .font(regular_font(11.2))
                .color(TEXT_MUTED()),
        );
    } else {
        for lr in &ws.live_runs {
            let (scol, slbl) = project_run_status_badge(&lr.status);
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, if lr.status == "running" { with_alpha(ACCENT_COBALT(), 110) } else { BORDER_HAIRLINE() }))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width((ui.available_width() - 2.0).max(180.0));
                    ui.horizontal(|ui| {
                        paint_status_pill(ui, slbl, scol);
                        ui.label(egui::RichText::new(&lr.project_name).font(mono_font(10.0)).color(TEXT_MUTED()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(egui::RichText::new(format_inbox_time(&lr.started_at)).font(regular_font(10.0)).color(TEXT_FAINT()));
                        });
                    });
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new(&lr.title).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                    ui.label(egui::RichText::new(format!("Started by {}", lr.started_by_name)).font(regular_font(10.0)).color(TEXT_FAINT()));

                    if !lr.recent_steps.is_empty() {
                        ui.add_space(6.0);
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .corner_radius(CornerRadius::same(7))
                            .inner_margin(egui::Margin::same(7))
                            .show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                let start = lr.recent_steps.len().saturating_sub(6);
                                for step in &lr.recent_steps[start..] {
                                    ui.add(
                                        egui::Label::new(
                                            egui::RichText::new(format!("• {step}"))
                                                .font(mono_font(10.0))
                                                .color(TEXT_SECONDARY()),
                                        )
                                        .wrap(),
                                    );
                                }
                            });
                    }

                    if !lr.files_changed.is_empty() {
                        ui.add_space(5.0);
                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing = vec2(4.0, 3.0);
                            for f in lr.files_changed.iter().take(6) {
                                egui::Frame::NONE
                                    .fill(BG_ELEVATED())
                                    .corner_radius(CornerRadius::same(5))
                                    .inner_margin(egui::Margin::symmetric(5, 2))
                                    .show(ui, |ui| {
                                        ui.label(egui::RichText::new(f).font(mono_font(9.5)).color(ACCENT_GREEN()));
                                    });
                            }
                        });
                    }

                    if !lr.summary.trim().is_empty() {
                        ui.add_space(5.0);
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(clip_text(lr.summary.trim(), 380))
                                    .font(regular_font(11.0))
                                    .color(TEXT_SECONDARY()),
                            )
                            .selectable(true)
                            .wrap(),
                        );
                    }

                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        if !lr.summary.trim().is_empty() {
                            let (cr, cresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                            if cresp.hovered() {
                                ui.painter().rect_filled(cr, CornerRadius::same(5), BG_ELEVATED());
                                ctx.set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_copy(ui.painter(), cr.center(), 10.5, TEXT_MUTED());
                            if cresp.on_hover_text("Copy output summary").clicked() {
                                ctx.copy_text(lr.summary.clone());
                            }
                        }
                        if is_owner {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("Open in Code").font(medium_font(10.5))).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                                {
                                    action.open_run_id = Some(lr.run_id.clone());
                                }
                            });
                        }
                    });
                });
            ui.add_space(7.0);
        }
    }
}

fn show_notes_tab(
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    room: &InboxRoom,
    ws: &InboxWorkspaceResponse,
    is_owner: bool,
    action: &mut SecondaryAction,
) {
    if is_owner {
        ui.horizontal(|ui| {
            let shared = ws.notes_visibility == "shared_readonly";
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(if shared { "Visible to room" } else { "Owner-only pad" })
                            .font(regular_font(10.5))
                            .color(if shared { ACCENT_GREEN() } else { TEXT_MUTED() }),
                    )
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(6)),
                )
                .on_hover_text("Toggle whether invited collaborators can read saved notes & tasks")
                .clicked()
            {
                let next = if shared { "owner_only" } else { "shared_readonly" };
                action.update_inbox_room = Some((room.id.clone(), json!({ "notesVisibility": next })));
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(if state.inbox_ui.note_form_open { "Cancel" } else { "+ Note" }).font(medium_font(11.0)))
                            .fill(BG_ELEVATED())
                            .corner_radius(CornerRadius::same(6)),
                    )
                    .clicked()
                {
                    state.inbox_ui.note_form_open = !state.inbox_ui.note_form_open;
                }
            });
        });
        ui.add_space(6.0);

        if state.inbox_ui.note_form_open {
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width((ui.available_width() - 2.0).max(160.0));
                    ui.horizontal(|ui| {
                        for (k, lbl) in [("note", "Note"), ("decision", "Decision"), ("summary", "Summary")] {
                            let sel = state.inbox_ui.note_kind == k;
                            if ui.selectable_label(sel, lbl).clicked() {
                                state.inbox_ui.note_kind = k.to_string();
                            }
                        }
                    });
                    ui.add_space(4.0);
                    ui.add(TextEdit::singleline(&mut state.inbox_ui.note_title).hint_text("Title…").desired_width(f32::INFINITY));
                    ui.add_space(4.0);
                    ui.add(TextEdit::multiline(&mut state.inbox_ui.note_content).hint_text("Write meeting notes or decisions…").desired_rows(3).desired_width(f32::INFINITY));
                    ui.add_space(6.0);
                    let can_save = !state.inbox_ui.note_content.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_save,
                            egui::Button::new(egui::RichText::new("Save Note").font(bold_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(if can_save { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(6)),
                        )
                        .clicked()
                    {
                        let title = if state.inbox_ui.note_title.trim().is_empty() {
                            "Note".to_string()
                        } else {
                            state.inbox_ui.note_title.trim().to_string()
                        };
                        action.create_inbox_note = Some((
                            room.id.clone(),
                            state.inbox_ui.note_kind.clone(),
                            title,
                            state.inbox_ui.note_content.trim().to_string(),
                        ));
                        state.inbox_ui.note_title.clear();
                        state.inbox_ui.note_content.clear();
                        state.inbox_ui.note_form_open = false;
                    }
                });
            ui.add_space(8.0);
        }
    }

    if ws.notes.is_empty() {
        ui.add_space(14.0);
        ui.vertical_centered(|ui| {
            ui.label(egui::RichText::new("No notes yet").font(bold_font(12.5)).color(TEXT_PRIMARY()));
            ui.add_space(4.0);
            ui.label(
                egui::RichText::new("Add a note above or click Summarize to capture decisions & action items.")
                    .font(regular_font(11.2))
                    .color(TEXT_MUTED()),
            );
            if is_owner {
                ui.add_space(10.0);
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Summarize Meeting").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(7)),
                    )
                    .clicked()
                {
                    action.summarize_inbox_room = Some(room.id.clone());
                }
            }
        });
    } else {
        for n in &ws.notes {
            let (klbl, kcol) = match n.kind.to_ascii_lowercase().as_str() {
                "summary" => ("SUMMARY", ACCENT_BLUE()),
                "decision" => ("DECISION", ACCENT_GREEN()),
                _ => ("NOTE", TEXT_MUTED()),
            };
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width((ui.available_width() - 2.0).max(160.0));
                    ui.horizontal(|ui| {
                        paint_status_pill(ui, klbl, kcol);
                        if n.shared_to_chat {
                            paint_status_pill(ui, "Shared", ACCENT_GREEN());
                        }
                        if is_owner {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let (dr, dresp) = ui.allocate_exact_size(vec2(20.0, 20.0), Sense::click());
                                if dresp.hovered() {
                                    ui.painter().rect_filled(dr, CornerRadius::same(4), with_alpha(ACCENT_RED(), 32));
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_trash(ui.painter(), dr.center(), 10.0, if dresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() });
                                if dresp.on_hover_text("Delete note").clicked() {
                                    action.delete_inbox_note = Some((room.id.clone(), n.id.clone()));
                                }
                            });
                        }
                    });
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new(&n.title).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                    ui.add_space(3.0);
                    ui.add(egui::Label::new(egui::RichText::new(n.content.trim()).font(regular_font(11.2)).color(TEXT_SECONDARY())).selectable(true).wrap());
                    ui.add_space(5.0);
                    ui.horizontal(|ui| {
                        let meta = format!(
                            "{} · {}",
                            if n.created_by_name.is_empty() { "Agent" } else { &n.created_by_name },
                            format_inbox_room_time(&n.created_at)
                        );
                        ui.label(egui::RichText::new(meta).font(regular_font(10.0)).color(TEXT_FAINT()));
                        if is_owner {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("Share to Chat").font(medium_font(10.2))).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                                {
                                    action.share_inbox_note = Some((room.id.clone(), n.id.clone(), true));
                                }
                            });
                        }
                    });
                });
            ui.add_space(7.0);
        }
    }
}

fn show_tasks_tab(
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    room: &InboxRoom,
    ws: &InboxWorkspaceResponse,
    is_owner: bool,
    action: &mut SecondaryAction,
) {
    if is_owner {
        ui.horizontal(|ui| {
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(if state.inbox_ui.task_form_open { "Cancel" } else { "+ Task" }).font(medium_font(11.0)))
                            .fill(BG_ELEVATED())
                            .corner_radius(CornerRadius::same(6)),
                    )
                    .clicked()
                {
                    state.inbox_ui.task_form_open = !state.inbox_ui.task_form_open;
                }
            });
        });
        ui.add_space(6.0);

        if state.inbox_ui.task_form_open {
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width((ui.available_width() - 2.0).max(160.0));
                    ui.horizontal(|ui| {
                        for (k, lbl) in [("coding", "Coding"), ("action", "Action"), ("research", "Research")] {
                            if ui.selectable_label(state.inbox_ui.task_kind == k, lbl).clicked() {
                                state.inbox_ui.task_kind = k.to_string();
                            }
                        }
                    });
                    ui.add_space(4.0);
                    ui.add(TextEdit::singleline(&mut state.inbox_ui.task_title).hint_text("Task title…").desired_width(f32::INFINITY));
                    ui.add_space(4.0);
                    ui.add(TextEdit::multiline(&mut state.inbox_ui.task_desc).hint_text("Details (optional)…").desired_rows(2).desired_width(f32::INFINITY));
                    ui.add_space(4.0);
                    ui.add(TextEdit::singleline(&mut state.inbox_ui.task_assignee).hint_text("Assignee (optional)").desired_width(f32::INFINITY));
                    ui.add_space(6.0);
                    let can_add = !state.inbox_ui.task_title.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_add,
                            egui::Button::new(egui::RichText::new("Add Task").font(bold_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(if can_add { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(6)),
                        )
                        .clicked()
                    {
                        action.create_inbox_task = Some((
                            room.id.clone(),
                            state.inbox_ui.task_title.trim().to_string(),
                            state.inbox_ui.task_desc.trim().to_string(),
                            state.inbox_ui.task_kind.clone(),
                            state.inbox_ui.task_assignee.trim().to_string(),
                        ));
                        state.inbox_ui.task_title.clear();
                        state.inbox_ui.task_desc.clear();
                        state.inbox_ui.task_assignee.clear();
                        state.inbox_ui.task_form_open = false;
                    }
                });
            ui.add_space(8.0);
        }
    }

    if ws.tasks.is_empty() {
        ui.add_space(16.0);
        ui.vertical_centered(|ui| {
            ui.label(egui::RichText::new("No tasks yet").font(bold_font(12.5)).color(TEXT_PRIMARY()));
            ui.add_space(4.0);
            ui.label(
                egui::RichText::new("Create tasks above, extract them with Summarize, or delegate coding tasks to run live.")
                    .font(regular_font(11.2))
                    .color(TEXT_MUTED()),
            );
        });
    } else {
        for t in &ws.tasks {
            let (slbl, scol) = match t.status.to_ascii_lowercase().as_str() {
                "pending_approval" => ("Needs approval", ACCENT_AMBER()),
                "in_progress" => ("In progress", ACCENT_COBALT()),
                "done" => ("Done", ACCENT_GREEN()),
                _ => ("To do", TEXT_MUTED()),
            };
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width((ui.available_width() - 2.0).max(160.0));
                    ui.horizontal(|ui| {
                        paint_status_pill(ui, slbl, scol);
                        if !t.kind.is_empty() {
                            ui.label(egui::RichText::new(t.kind.to_uppercase()).font(mono_font(9.5)).color(TEXT_FAINT()));
                        }
                        if is_owner {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let (dr, dresp) = ui.allocate_exact_size(vec2(20.0, 20.0), Sense::click());
                                if dresp.hovered() {
                                    ui.painter().rect_filled(dr, CornerRadius::same(4), with_alpha(ACCENT_RED(), 32));
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_trash(ui.painter(), dr.center(), 10.0, if dresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() });
                                if dresp.on_hover_text("Delete task").clicked() {
                                    action.delete_inbox_task = Some((room.id.clone(), t.id.clone()));
                                }
                            });
                        }
                    });
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new(&t.title).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                    if let Some(desc) = t.description.as_deref().filter(|s| !s.trim().is_empty()) {
                        ui.add_space(2.0);
                        ui.add(egui::Label::new(egui::RichText::new(desc).font(regular_font(11.0)).color(TEXT_MUTED())).wrap());
                    }
                    if let Some(sum) = t.delegation_summary.as_deref().filter(|s| !s.trim().is_empty()) {
                        ui.add_space(4.0);
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .corner_radius(CornerRadius::same(6))
                            .inner_margin(egui::Margin::same(6))
                            .show(ui, |ui| {
                                ui.add(egui::Label::new(egui::RichText::new(clip_text(sum, 240)).font(regular_font(10.5)).color(TEXT_SECONDARY())).wrap());
                            });
                    }
                    if let Some(assignee) = t.assignee.as_deref().filter(|s| !s.trim().is_empty()) {
                        ui.add_space(3.0);
                        ui.label(egui::RichText::new(format!("Assigned: {assignee}")).font(regular_font(10.0)).color(TEXT_FAINT()));
                    }
                    if is_owner {
                        ui.add_space(6.0);
                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing = vec2(5.0, 4.0);
                            let next_st = match t.status.as_str() {
                                "done" => ("Reopen", "todo"),
                                _ => ("Mark Done", "done"),
                            };
                            if ui.add(egui::Button::new(egui::RichText::new(next_st.0).font(medium_font(10.2))).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6))).clicked() {
                                action.update_inbox_task_status = Some((room.id.clone(), t.id.clone(), next_st.1.to_string()));
                            }
                            if let Some(rid) = t.code_run_id.as_deref().filter(|s| !s.is_empty()) {
                                if ui.add(egui::Button::new(egui::RichText::new("Open Run").font(medium_font(10.2))).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6))).clicked() {
                                    action.open_run_id = Some(rid.to_string());
                                }
                            } else {
                                let run_lbl = if t.status == "pending_approval" { "Approve & Code" } else { "Run in Code" };
                                if ui
                                    .add(egui::Button::new(egui::RichText::new(run_lbl).font(medium_font(10.2)).color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                                {
                                    let ppath = t.project_path.clone().or_else(|| ws.project_path.clone());
                                    action.delegate_inbox_task_code = Some((room.id.clone(), t.id.clone(), ppath));
                                }
                                if ui.add(egui::Button::new(egui::RichText::new("Sub-Agent").font(medium_font(10.2))).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6))).clicked() {
                                    action.delegate_inbox_task_subagent = Some((room.id.clone(), t.id.clone()));
                                }
                            }
                        });
                    }
                });
            ui.add_space(7.0);
        }
    }
}

fn show_room_settings_modal(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    st: &InboxStateResponse,
    room: &InboxRoom,
    available_projects: &[(String, String)],
    action: &mut SecondaryAction,
) {
    if !state.inbox_ui.room_settings_open {
        return;
    }
    let mut close = crate::theme::paint_modal_backdrop(ctx, "inbox_room_settings_backdrop");
    let max_h = (ctx.screen_rect().height() - 64.0).clamp(380.0, 620.0);
    let modal_w = (ctx.screen_rect().width() - 48.0).clamp(340.0, 460.0);

    egui::Window::new("inbox_room_settings_modal")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
        .default_width(modal_w)
        .min_width(modal_w)
        .max_width(modal_w)
        .max_height(max_h)
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::same(18))
                .shadow(crate::theme::popover_shadow()),
        )
        .show(ctx, |ui| {
            let inner_w = (modal_w - 36.0).max(280.0);
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Room Settings").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                    if xresp.hovered() {
                        ui.painter().rect_filled(xr, CornerRadius::same(6), BG_ELEVATED());
                        ctx.set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), xr.center(), 9.5, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if xresp.clicked() {
                        close = true;
                    }
                });
            });
            ui.add_space(10.0);
            egui::ScrollArea::vertical()
                .id_salt("inbox_room_settings_scroll")
                .max_height((max_h - 120.0).max(220.0))
                .auto_shrink([false, true])
                .show(ui, |ui| {
                    ui.set_width(inner_w);

                    ui.label(egui::RichText::new("ROOM NAME").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    ui.horizontal(|ui| {
                        let title_resp = ui.add(
                            TextEdit::singleline(&mut state.inbox_ui.edit_room_title)
                                .desired_width((inner_w - 74.0).max(160.0)),
                        );
                        let enter_save = title_resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter));
                        let save_clicked = ui
                            .add(
                                egui::Button::new(egui::RichText::new("Save").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(7))
                                    .min_size(vec2(58.0, 26.0)),
                            )
                            .on_hover_cursor(CursorIcon::PointingHand)
                            .clicked();
                        if (save_clicked || enter_save) && !state.inbox_ui.edit_room_title.trim().is_empty() {
                            action.update_inbox_room = Some((
                                room.id.clone(),
                                json!({ "title": state.inbox_ui.edit_room_title.trim() }),
                            ));
                        }
                    });

                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("AI REPLY MODE").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                        for (m, lbl) in [("mention", "@mention only"), ("auto", "Auto reply"), ("watch", "Silent Watch")] {
                            let sel = room.agent_trigger_mode.eq_ignore_ascii_case(m);
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(lbl)
                                            .font(medium_font(11.2))
                                            .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                    )
                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                    .stroke(Stroke::new(1.0, if sel { BORDER_STRONG() } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(0.0, 26.0)),
                                )
                                .on_hover_cursor(CursorIcon::PointingHand)
                                .clicked()
                                && !sel
                            {
                                action.update_inbox_room = Some((room.id.clone(), json!({ "agentTriggerMode": m })));
                            }
                        }
                    });

                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("ACTIVE AI TEAMMATES").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                        for ag in &st.agents {
                            let sel = room.active_agent_ids.contains(&ag.id);
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(&ag.name)
                                            .font(medium_font(11.2))
                                            .color(if sel { ACCENT_BLUE() } else { TEXT_SECONDARY() }),
                                    )
                                    .fill(if sel { with_alpha(ACCENT_BLUE(), 28) } else { BG_INPUT() })
                                    .stroke(Stroke::new(1.0, if sel { with_alpha(ACCENT_BLUE(), 110) } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(14))
                                    .min_size(vec2(0.0, 26.0)),
                                )
                                .on_hover_cursor(CursorIcon::PointingHand)
                                .clicked()
                            {
                                let mut next = room.active_agent_ids.clone();
                                if sel {
                                    next.retain(|id| id != &ag.id);
                                } else {
                                    next.push(ag.id.clone());
                                }
                                action.update_inbox_room = Some((room.id.clone(), json!({ "activeAgentIds": next })));
                            }
                        }
                    });

                    if !st.members.is_empty() {
                        ui.add_space(12.0);
                        ui.label(egui::RichText::new("ROOM COLLABORATORS").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(4.0);
                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                            for mem in &st.members {
                                if mem.status == "revoked" {
                                    continue;
                                }
                                let sel = room.member_ids.contains(&mem.id);
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new(&mem.name)
                                                .font(medium_font(11.2))
                                                .color(if sel { ACCENT_GREEN() } else { TEXT_SECONDARY() }),
                                        )
                                        .fill(if sel { with_alpha(ACCENT_GREEN(), 28) } else { BG_INPUT() })
                                        .stroke(Stroke::new(1.0, if sel { with_alpha(ACCENT_GREEN(), 110) } else { BORDER_HAIRLINE() }))
                                        .corner_radius(CornerRadius::same(14))
                                        .min_size(vec2(0.0, 26.0)),
                                    )
                                    .on_hover_cursor(CursorIcon::PointingHand)
                                    .clicked()
                                {
                                    let mut next = room.member_ids.clone();
                                    if sel {
                                        next.retain(|id| id != &mem.id);
                                    } else {
                                        next.push(mem.id.clone());
                                    }
                                    action.update_inbox_room = Some((room.id.clone(), json!({ "memberIds": next })));
                                }
                            }
                        });
                    }

                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("COLLABORATIVE PROJECT").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    let curr_path = room.project_path.as_deref().unwrap_or("");
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                        let none_sel = curr_path.is_empty();
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new("None")
                                        .font(medium_font(11.2))
                                        .color(if none_sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                                )
                                .fill(if none_sel { ACCENT_WHITE_BTN() } else { BG_INPUT() })
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(0.0, 26.0)),
                            )
                            .on_hover_cursor(CursorIcon::PointingHand)
                            .clicked()
                            && !none_sel
                        {
                            action.update_inbox_room = Some((
                                room.id.clone(),
                                json!({ "projectPath": "", "projectCollaboration": false }),
                            ));
                        }
                        for (name, path) in available_projects {
                            let sel = curr_path == path;
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(name)
                                            .font(medium_font(11.2))
                                            .color(if sel { ACCENT_COBALT() } else { TEXT_SECONDARY() }),
                                    )
                                    .fill(if sel { with_alpha(ACCENT_COBALT(), 28) } else { BG_INPUT() })
                                    .stroke(Stroke::new(1.0, if sel { with_alpha(ACCENT_COBALT(), 110) } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(0.0, 26.0)),
                                )
                                .on_hover_cursor(CursorIcon::PointingHand)
                                .clicked()
                                && !sel
                            {
                                action.update_inbox_room = Some((
                                    room.id.clone(),
                                    json!({ "projectPath": path, "projectCollaboration": true }),
                                ));
                            }
                        }
                    });

                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("AGENT MEMORY SCOPE").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    let curr_mem = effective_memory_mode(&room.memory_mode, !curr_path.is_empty());
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                        for (mid, mlbl) in [
                            ("project", "Room + Project"),
                            ("cowork", "Full Cowork Memory"),
                            ("isolated", "Room-Only Isolated"),
                        ] {
                            let sel = curr_mem == mid;
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(mlbl)
                                            .font(medium_font(11.0))
                                            .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                    )
                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                    .stroke(Stroke::new(1.0, if sel { BORDER_STRONG() } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(0.0, 26.0)),
                                )
                                .on_hover_cursor(CursorIcon::PointingHand)
                                .clicked()
                                && !sel
                            {
                                action.update_inbox_room = Some((
                                    room.id.clone(),
                                    json!({ "memoryMode": mid }),
                                ));
                            }
                        }
                    });

                    if !curr_path.is_empty() {
                        ui.add_space(10.0);
                        ui.label(egui::RichText::new("GUEST PROJECT PERMISSIONS").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(4.0);
                        let mut collab = room.project_collaboration;
                        if ui
                            .checkbox(&mut collab, "Share live previews, screenshots & runs with guests")
                            .changed()
                        {
                            action.update_inbox_room = Some((
                                room.id.clone(),
                                json!({ "projectCollaboration": collab }),
                            ));
                        }
                        if collab {
                            let mut guest_code = room.guest_can_run_code;
                            if ui
                                .checkbox(&mut guest_code, "Allow guests to run coding tasks directly")
                                .changed()
                            {
                                action.update_inbox_room = Some((
                                    room.id.clone(),
                                    json!({ "guestCanRunCode": guest_code }),
                                ));
                            }
                            let mut guest_files = room.guest_can_view_files;
                            if ui
                                .checkbox(&mut guest_files, "Allow guests to browse read-only project files")
                                .changed()
                            {
                                action.update_inbox_room = Some((
                                    room.id.clone(),
                                    json!({ "guestCanViewFiles": guest_files }),
                                ));
                            }
                        }
                    }
                });

            ui.add_space(14.0);
            ui.horizontal(|ui| {
                if state.inbox_ui.confirm_delete_room {
                    if ui
                        .add(egui::Button::new(egui::RichText::new("Confirm Delete Room").color(Color32::WHITE)).fill(ACCENT_RED()))
                        .clicked()
                    {
                        action.delete_inbox_room = Some(room.id.clone());
                        state.inbox_ui.room_settings_open = false;
                        state.inbox_ui.confirm_delete_room = false;
                    }
                    if ui.button("Cancel").clicked() {
                        state.inbox_ui.confirm_delete_room = false;
                    }
                } else if ui
                    .add(egui::Button::new(egui::RichText::new("Delete Room").color(ACCENT_RED())).fill(with_alpha(ACCENT_RED(), 24)))
                    .clicked()
                {
                    state.inbox_ui.confirm_delete_room = true;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Done").clicked() {
                        close = true;
                    }
                });
            });
        });

    if close {
        state.inbox_ui.room_settings_open = false;
        state.inbox_ui.confirm_delete_room = false;
    }
}

fn show_people_invites_modal(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    st: &InboxStateResponse,
    action: &mut SecondaryAction,
) {
    if !state.inbox_ui.people_modal_open {
        return;
    }
    let mut close = crate::theme::paint_modal_backdrop(ctx, "inbox_people_backdrop");

    egui::Window::new("inbox_people_modal")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
        .default_width(516.0)
        .min_width(516.0)
        .max_width(516.0)
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::same(18))
                .shadow(crate::theme::popover_shadow()),
        )
        .show(ctx, |ui| {
            ui.set_width(480.0);
            ui.set_max_height(560.0);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Invite & Collaborators").font(bold_font(15.5)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                    paint_close(ui.painter(), xr.center(), 9.5, TEXT_MUTED());
                    if xresp.clicked() {
                        close = true;
                    }
                });
            });
            ui.add_space(10.0);

            egui::ScrollArea::vertical().max_height(480.0).show(ui, |ui| {
                // Create invite link section
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::same(12))
                    .show(ui, |ui| {
                        ui.label(egui::RichText::new("CREATE INVITE LINK").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            ui.add(TextEdit::singleline(&mut state.inbox_ui.invite_label).hint_text("Label (e.g. Frontend dev)").desired_width(210.0));
                            ui.add(TextEdit::singleline(&mut state.inbox_ui.invite_email).hint_text("Email (optional)").desired_width(210.0));
                        });
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            egui::ComboBox::from_id_salt("inbox_inv_scope")
                                .selected_text(format!("Scope: {}", state.inbox_ui.invite_scope))
                                .width(136.0)
                                .show_ui(ui, |ui| {
                                    ui.selectable_value(&mut state.inbox_ui.invite_scope, "workspace".into(), "Workspace");
                                    ui.selectable_value(&mut state.inbox_ui.invite_scope, "group".into(), "Specific room");
                                    ui.selectable_value(&mut state.inbox_ui.invite_scope, "dm".into(), "Direct DM");
                                });
                            egui::ComboBox::from_id_salt("inbox_inv_policy")
                                .selected_text(format!("Tools: {}", policy_label(&state.inbox_ui.invite_policy)))
                                .width(150.0)
                                .show_ui(ui, |ui| {
                                    ui.selectable_value(&mut state.inbox_ui.invite_policy, "standard".into(), "Standard (collaborate)");
                                    ui.selectable_value(&mut state.inbox_ui.invite_policy, "read_only".into(), "Read-only");
                                    ui.selectable_value(&mut state.inbox_ui.invite_policy, "chat_only".into(), "Chat only");
                                });
                            ui.label(egui::RichText::new("Uses:").font(regular_font(11.0)).color(TEXT_MUTED()));
                            ui.add(TextEdit::singleline(&mut state.inbox_ui.invite_max_uses).desired_width(36.0));
                        });
                        if state.inbox_ui.invite_scope == "group" && !st.rooms.is_empty() {
                            ui.add_space(5.0);
                            let sel_r = st.rooms.iter().find(|r| r.id == state.inbox_ui.invite_room_id).map(|r| r.title.as_str()).unwrap_or("Pick a room…");
                            egui::ComboBox::from_id_salt("inbox_inv_room")
                                .selected_text(sel_r)
                                .width(440.0)
                                .show_ui(ui, |ui| {
                                    for r in &st.rooms {
                                        ui.selectable_value(&mut state.inbox_ui.invite_room_id, r.id.clone(), &r.title);
                                    }
                                });
                        }
                        ui.add_space(8.0);
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("Create Invite Link").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(7)),
                            )
                            .clicked()
                        {
                            let uses = state.inbox_ui.invite_max_uses.trim().parse::<i32>().unwrap_or(1).max(1);
                            let rid = (state.inbox_ui.invite_scope == "group" && !state.inbox_ui.invite_room_id.is_empty())
                                .then(|| state.inbox_ui.invite_room_id.clone());
                            action.create_inbox_invite = Some((
                                state.inbox_ui.invite_label.trim().to_string(),
                                state.inbox_ui.invite_email.trim().to_string(),
                                state.inbox_ui.invite_scope.clone(),
                                rid,
                                state.inbox_ui.invite_policy.clone(),
                                uses,
                            ));
                        }
                        if !state.inbox_ui.latest_invite_url.is_empty() {
                            ui.add_space(6.0);
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new(clip_text(&state.inbox_ui.latest_invite_url, 46)).font(mono_font(10.5)).color(ACCENT_GREEN()));
                                if ui.small_button("Copy").clicked() {
                                    ctx.copy_text(state.inbox_ui.latest_invite_url.clone());
                                }
                            });
                        }
                    });

                ui.add_space(12.0);
                ui.label(egui::RichText::new(format!("COLLABORATORS ({})", st.members.len())).font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                if st.members.is_empty() {
                    ui.label(egui::RichText::new("No collaborators have joined yet. Share an invite link above.").font(regular_font(11.5)).color(TEXT_MUTED()));
                } else {
                    for m in &st.members {
                        let revoked = m.status == "revoked";
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(egui::Margin::symmetric(10, 7))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    ui.vertical(|ui| {
                                        ui.label(egui::RichText::new(&m.name).font(bold_font(12.0)).color(if revoked { TEXT_MUTED() } else { TEXT_PRIMARY() }));
                                        if !m.email.is_empty() {
                                            ui.label(egui::RichText::new(&m.email).font(regular_font(10.5)).color(TEXT_FAINT()));
                                        }
                                    });
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if ui
                                            .small_button(if revoked { "Restore" } else { "Revoke" })
                                            .clicked()
                                        {
                                            action.update_inbox_member = Some((
                                                m.id.clone(),
                                                json!({ "status": if revoked { "active" } else { "revoked" } }),
                                            ));
                                        }
                                        let next_pol = match m.tool_policy.as_str() {
                                            "standard" => "read_only",
                                            "read_only" => "chat_only",
                                            _ => "standard",
                                        };
                                        if ui
                                            .small_button(policy_label(&m.tool_policy))
                                            .on_hover_text("Click to cycle tool permission")
                                            .clicked()
                                        {
                                            action.update_inbox_member = Some((
                                                m.id.clone(),
                                                json!({ "toolPolicy": next_pol }),
                                            ));
                                        }
                                    });
                                });
                            });
                        ui.add_space(4.0);
                    }
                }

                if !st.invites.is_empty() {
                    ui.add_space(10.0);
                    ui.label(egui::RichText::new(format!("INVITES ({})", st.invites.len())).font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(4.0);
                    for inv in &st.invites {
                        let is_rev = inv.revoked_at.is_some();
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(egui::Margin::symmetric(10, 6))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    let lbl = inv.label.as_deref().filter(|s| !s.is_empty()).unwrap_or(&inv.scope_type);
                                    ui.label(egui::RichText::new(format!("{lbl} · {}/{} uses · {}", inv.used_count, inv.max_uses, policy_label(&inv.tool_policy))).font(regular_font(11.0)).color(if is_rev { TEXT_FAINT() } else { TEXT_SECONDARY() }));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if !is_rev {
                                            if ui.small_button("Revoke").clicked() {
                                                action.revoke_inbox_invite = Some(inv.id.clone());
                                            }
                                            if let Some(url) = inv.pikpam_invite_url.as_deref().or(inv.code.as_deref()) {
                                                if ui.small_button("Copy").clicked() {
                                                    ctx.copy_text(url.to_string());
                                                }
                                            }
                                        } else {
                                            ui.label(egui::RichText::new("Revoked").font(regular_font(10.0)).color(ACCENT_RED()));
                                        }
                                    });
                                });
                            });
                        ui.add_space(4.0);
                    }
                }
            });
        });

    if close {
        state.inbox_ui.people_modal_open = false;
    }
}

fn show_new_room_modal(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    st: &InboxStateResponse,
    available_projects: &[(String, String)],
    action: &mut SecondaryAction,
) {
    if !state.inbox_new_room_open {
        return;
    }
    let mut close = crate::theme::paint_modal_backdrop(ctx, "inbox_new_room_backdrop");
    let mut submit = false;

    egui::Window::new("inbox_new_room_modal")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
        .default_width(436.0)
        .min_width(436.0)
        .max_width(436.0)
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::same(18))
                .shadow(egui::epaint::Shadow {
                    offset: [0, 14],
                    blur: 36,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                }),
        )
        .show(ctx, |ui| {
            ui.set_width(400.0);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Create Shared Room").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                    if xresp.hovered() {
                        ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                        ctx.set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), xr.center(), 9.5, TEXT_MUTED());
                    if xresp.clicked() {
                        close = true;
                    }
                });
            });
            ui.add_space(12.0);

            ui.label(egui::RichText::new("ROOM NAME").font(bold_font(9.5)).color(TEXT_FAINT()));
            ui.add_space(4.0);
            let title_resp = ui.add(
                TextEdit::singleline(&mut state.inbox_new_room_title)
                    .id(Id::new("inbox_new_room_title_input"))
                    .hint_text("e.g. Launch Planning, API Collaboration")
                    .desired_width(f32::INFINITY),
            );
            if title_resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                submit = true;
            }

            ui.add_space(10.0);
            ui.horizontal(|ui| {
                for (kid, klbl) in [("group", "Group Room"), ("dm", "Direct")] {
                    if ui.selectable_label(state.inbox_ui.new_room_kind == kid, klbl).clicked() {
                        state.inbox_ui.new_room_kind = kid.to_string();
                    }
                }
                ui.add_space(12.0);
                egui::ComboBox::from_id_salt("new_room_trigger")
                    .selected_text(trigger_mode_label(&state.inbox_ui.new_room_trigger))
                    .width(120.0)
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut state.inbox_ui.new_room_trigger, "mention".into(), "@mention");
                        ui.selectable_value(&mut state.inbox_ui.new_room_trigger, "auto".into(), "Auto reply");
                        ui.selectable_value(&mut state.inbox_ui.new_room_trigger, "watch".into(), "Silent Watch");
                    });
            });

            if !available_projects.is_empty() {
                ui.add_space(10.0);
                ui.label(egui::RichText::new("COLLABORATIVE PROJECT (OPTIONAL)").font(bold_font(9.5)).color(TEXT_FAINT()));
                let sel_p = available_projects
                    .iter()
                    .find(|(_, p)| p == &state.inbox_ui.new_room_project)
                    .map(|(n, _)| n.as_str())
                    .unwrap_or("None");
                egui::ComboBox::from_id_salt("new_room_project")
                    .selected_text(sel_p)
                    .width(380.0)
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut state.inbox_ui.new_room_project, String::new(), "None");
                        for (name, path) in available_projects {
                            ui.selectable_value(&mut state.inbox_ui.new_room_project, path.clone(), name);
                        }
                    });
                if !state.inbox_ui.new_room_project.is_empty() {
                    ui.checkbox(&mut state.inbox_ui.new_room_project_collab, "Share live previews, screenshots & runs with guests");
                    if state.inbox_ui.new_room_project_collab {
                        ui.checkbox(&mut state.inbox_ui.new_room_guest_code, "Allow guests to run coding tasks directly");
                        ui.checkbox(&mut state.inbox_ui.new_room_guest_files, "Allow guests to browse read-only project files");
                    }
                }
            }

            ui.add_space(10.0);
            ui.label(egui::RichText::new("AGENT MEMORY SCOPE").font(bold_font(9.5)).color(TEXT_FAINT()));
            ui.add_space(3.0);
            ui.horizontal(|ui| {
                for (mid, mlbl) in [
                    ("project", "Room + Project"),
                    ("cowork", "Full Cowork"),
                    ("isolated", "Isolated"),
                ] {
                    if ui.selectable_label(state.inbox_ui.new_room_memory_mode == mid, mlbl).clicked() {
                        state.inbox_ui.new_room_memory_mode = mid.to_string();
                    }
                }
            });

            if !st.agents.is_empty() {
                ui.add_space(10.0);
                ui.label(egui::RichText::new("AI TEAMMATES").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(6.0, 5.0);
                    for ag in &st.agents {
                        let sel = state.inbox_ui.new_room_agent_ids.contains(&ag.id);
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new(&ag.name).font(medium_font(11.2)).color(if sel { ACCENT_BLUE() } else { TEXT_SECONDARY() }))
                                    .fill(if sel { with_alpha(ACCENT_BLUE(), 28) } else { BG_INPUT() })
                                    .stroke(Stroke::new(1.0, if sel { with_alpha(ACCENT_BLUE(), 110) } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(14)),
                            )
                            .clicked()
                        {
                            if sel {
                                state.inbox_ui.new_room_agent_ids.remove(&ag.id);
                            } else {
                                state.inbox_ui.new_room_agent_ids.insert(ag.id.clone());
                            }
                        }
                    }
                });
            }

            if !st.members.is_empty() {
                ui.add_space(10.0);
                ui.label(egui::RichText::new("COLLABORATORS").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.horizontal_wrapped(|ui| {
                    for m in &st.members {
                        if m.status == "revoked" {
                            continue;
                        }
                        let sel = state.inbox_ui.new_room_member_ids.contains(&m.id);
                        if ui.selectable_label(sel, &m.name).clicked() {
                            if sel {
                                state.inbox_ui.new_room_member_ids.remove(&m.id);
                            } else {
                                state.inbox_ui.new_room_member_ids.insert(m.id.clone());
                            }
                        }
                    }
                });
            }

            ui.add_space(14.0);
            ui.horizontal(|ui| {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_create = !state.inbox_new_room_title.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_create,
                            egui::Button::new(egui::RichText::new("Create Room").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(if can_create { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(106.0, 30.0)),
                        )
                        .clicked()
                    {
                        submit = true;
                    }
                    if ui
                        .add(egui::Button::new("Cancel").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8)).min_size(vec2(72.0, 30.0)))
                        .clicked()
                    {
                        close = true;
                    }
                });
            });
        });

    if submit && !state.inbox_new_room_title.trim().is_empty() {
        let proj = (!state.inbox_ui.new_room_project.trim().is_empty())
            .then(|| state.inbox_ui.new_room_project.trim().to_string());
        let collab = proj.is_some() && state.inbox_ui.new_room_project_collab;
        action.create_inbox_room = Some(CreateInboxRoomRequest {
            title: state.inbox_new_room_title.trim().to_string(),
            kind: state.inbox_ui.new_room_kind.clone(),
            agent_ids: state.inbox_ui.new_room_agent_ids.iter().cloned().collect(),
            member_ids: state.inbox_ui.new_room_member_ids.iter().cloned().collect(),
            trigger_mode: state.inbox_ui.new_room_trigger.clone(),
            notes_visibility: state.inbox_ui.new_room_visibility.clone(),
            project_path: proj,
            project_collaboration: collab,
            memory_mode: state.inbox_ui.new_room_memory_mode.clone(),
            guest_can_run_code: collab && state.inbox_ui.new_room_guest_code,
            guest_can_view_files: collab && state.inbox_ui.new_room_guest_files,
        });
        state.inbox_new_room_title.clear();
        state.inbox_ui.new_room_agent_ids.clear();
        state.inbox_ui.new_room_member_ids.clear();
        state.inbox_new_room_open = false;
    } else if close {
        state.inbox_new_room_open = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_sender_types_and_system_errors() {
        assert_eq!(classify_inbox_sender("owner", "hi"), InboxSenderKind::Owner);
        assert_eq!(classify_inbox_sender("agent", "done"), InboxSenderKind::Agent);
        assert_eq!(classify_inbox_sender("member", "hey"), InboxSenderKind::Member);
        assert_eq!(classify_inbox_sender("system", "Room created"), InboxSenderKind::SystemInfo);
        assert_eq!(
            classify_inbox_sender("system", "Agent could not reply: HTTP 500"),
            InboxSenderKind::SystemError
        );
    }

    #[test]
    fn formats_inbox_timestamps_and_day_labels() {
        let iso = "2026-12-24T09:15:00Z";
        let local = chrono::DateTime::parse_from_rfc3339(iso)
            .unwrap()
            .with_timezone(&chrono::Local);
        assert_eq!(format_inbox_time(iso), local.format("%H:%M").to_string());
        assert_eq!(format_inbox_room_time(iso), local.format("%m/%d").to_string());
        assert_eq!(
            format_inbox_day_label(iso),
            format!("{} {}, {}", local.format("%b"), local.format("%e").to_string().trim(), local.format("%Y"))
        );
    }

    #[test]
    fn filters_rooms_by_query_and_kind() {
        let rooms = vec![
            InboxRoom { id: "1".into(), kind: "group".into(), title: "Design Sync".into(), project_name: Some("api-router".into()), ..Default::default() },
            InboxRoom { id: "2".into(), kind: "dm".into(), title: "Alex".into(), ..Default::default() },
        ];
        assert_eq!(filter_inbox_rooms(&rooms, "", "all").len(), 2);
        assert_eq!(filter_inbox_rooms(&rooms, "", "group").len(), 1);
        assert_eq!(filter_inbox_rooms(&rooms, "api-router", "all").len(), 1);
        assert_eq!(filter_inbox_rooms(&rooms, "alex", "dm").len(), 1);
    }

    #[test]
    fn groups_consecutive_messages_from_same_sender_on_same_day() {
        let m1 = InboxMessage { sender_type: "agent".into(), sender_id: "a1".into(), sender_name: "Nova".into(), ts: "2026-12-24T09:00:00Z".into(), ..Default::default() };
        let m2 = InboxMessage { sender_type: "agent".into(), sender_id: "a1".into(), sender_name: "Nova".into(), ts: "2026-12-24T09:01:00Z".into(), ..Default::default() };
        let m3 = InboxMessage { sender_type: "agent".into(), sender_id: "a1".into(), sender_name: "Nova".into(), visibility: Some("owner_only".into()), ts: "2026-12-24T09:02:00Z".into(), ..Default::default() };
        assert!(should_stack_message(Some(&m1), &m2));
        assert!(!should_stack_message(Some(&m2), &m3));
    }

    #[test]
    fn project_run_status_badge_uses_green_for_done() {
        assert_eq!(project_run_status_badge("completed"), (ACCENT_GREEN(), "Done"));
        assert_eq!(project_run_status_badge("running"), (ACCENT_COBALT(), "Working"));
        assert_eq!(project_run_status_badge("failed"), (ACCENT_RED(), "Failed"));
    }

    #[test]
    fn room_settings_modal_stays_centered_within_viewport_and_does_not_overflow() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = SecondaryViewState::default();
        state.inbox_ui.room_settings_open = true;
        state.inbox_ui.edit_room_title = "Design Room".to_string();

        let room = InboxRoom {
            id: "room-1".into(),
            kind: "group".into(),
            title: "Design Room".into(),
            agent_trigger_mode: "mention".into(),
            active_agent_ids: vec!["agent-1".into()],
            ..Default::default()
        };
        let st = InboxStateResponse {
            agents: vec![
                crate::models::InboxAgentBrief {
                    id: "agent-1".into(),
                    name: "Nova".into(),
                    ..Default::default()
                },
                crate::models::InboxAgentBrief {
                    id: "agent-2".into(),
                    name: "Scout".into(),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let projects = vec![
            ("api-router".to_string(), r"C:\Users\Admin\Documents\api router".to_string()),
            ("agentgitu".to_string(), r"C:\Users\Admin\Documents\monez\agentgitu".to_string()),
        ];

        let mut raw = egui::RawInput::default();
        raw.screen_rect = Some(Rect::from_min_size(pos2(0.0, 0.0), vec2(1280.0, 720.0)));
        let mut action = SecondaryAction::default();
        for _ in 0..2 {
            let _ = ctx.run(raw.clone(), |ctx| {
                show_room_settings_modal(ctx, &mut state, &st, &room, &projects, &mut action);
            });
        }

        let rect = ctx
            .memory(|m| m.area_rect(Id::new("inbox_room_settings_modal")))
            .expect("room settings modal area rect should exist");
        assert!(rect.width() >= 340.0 && rect.width() <= 490.0, "unexpected modal width: {}", rect.width());
        assert!(rect.min.x >= 0.0 && rect.max.x <= 1280.0, "modal overflowed horizontally: {rect:?}");
        assert!(rect.min.y >= 0.0 && rect.max.y <= 720.0, "modal overflowed vertically: {rect:?}");
    }
}
