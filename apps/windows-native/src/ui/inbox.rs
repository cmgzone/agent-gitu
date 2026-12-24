use crate::models::{
    InboxMessage, InboxRoom, InboxStateResponse, InboxWorkspaceResponse,
};
use crate::theme::{
    bold_font, highlight_text_bg, medium_font, mono_font, paint_status_pill, regular_font,
    with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_TEXT, BG_APP, BG_CARD, BG_ELEVATED, BG_HOVER, BG_INPUT, BG_SIDEBAR,
    BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
    TEXT_SECONDARY,
};
use crate::ui::icons::{
    paint_check, paint_close, paint_comment, paint_file_text, paint_link, paint_plus,
    paint_refresh, paint_robot, paint_search, paint_send_arrow, paint_sparkle,
};
use crate::ui::markdown::{render_rich_markdown, MarkdownStyle};
use crate::ui::views::{SecondaryAction, SecondaryViewState};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit,
};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum InboxDrawerTab {
    #[default]
    Notes,
    Tasks,
}

#[derive(Debug, Clone)]
pub struct InboxUiState {
    pub search_query: String,
    pub kind_filter: String, // "all" | "group" | "dm"
    pub drawer_tab: InboxDrawerTab,
    pub new_room_kind: String, // "group" | "dm"
    pub new_room_agent_ids: HashSet<String>,
    pub copied_link_at: Option<f64>,
}

impl Default for InboxUiState {
    fn default() -> Self {
        Self {
            search_query: String::new(),
            kind_filter: "all".to_string(),
            drawer_tab: InboxDrawerTab::Notes,
            new_room_kind: "group".to_string(),
            new_room_agent_ids: HashSet::new(),
            copied_link_at: None,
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

/// Extracts `YYYY-MM-DD` day prefix from an ISO-like timestamp string.
pub fn inbox_day_key(raw: &str) -> &str {
    let s = raw.trim();
    if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        &s[..10]
    } else {
        ""
    }
}

/// Formats `YYYY-MM-DDTHH:MM...` into `HH:MM` (or falls back to compact string).
pub fn format_inbox_time(raw: &str) -> String {
    let s = raw.trim();
    if s.len() >= 16 && (s.as_bytes()[10] == b'T' || s.as_bytes()[10] == b' ') && s.as_bytes()[13] == b':' {
        s[11..16].to_string()
    } else if s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' {
        s[5..10].to_string()
    } else {
        s.chars().take(10).collect()
    }
}

/// Formats a compact room list timestamp (`HH:MM` or `MM/DD`).
pub fn format_inbox_room_time(raw: &str) -> String {
    let s = raw.trim();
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
            r.title.to_ascii_lowercase().contains(&q) || rk.contains(&q)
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
    if prev_kind != curr_kind {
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

pub fn show_inbox_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    inbox: Option<&InboxStateResponse>,
    messages: &[InboxMessage],
    workspace: Option<&InboxWorkspaceResponse>,
    time: f64,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    let md_style = MarkdownStyle {
        body_size: 13.0,
        text_color: TEXT_PRIMARY(),
        muted_color: TEXT_MUTED(),
        accent_color: ACCENT_BLUE(),
        code_bg: BG_INPUT(),
        code_fg: TEXT_PRIMARY(),
        quote_bg: BG_ELEVATED(),
        link_color: ACCENT_BLUE(),
        highlight_bg: highlight_text_bg(),
        highlight_fg: TEXT_PRIMARY(),
        thick_body: false,
    };

    egui::CentralPanel::default()
        .frame(egui::Frame::NONE.fill(BG_APP()))
        .show(ctx, |ui| {
            let full = ui.max_rect();
            let Some(st) = inbox else {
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

            let ws_open = state.inbox_workspace_open && state.selected_inbox_room_id.is_some();
            let left_w = 268.0_f32.min((full.width() * 0.30).max(200.0));
            let right_w = if ws_open {
                310.0_f32.min((full.width() * 0.32).max(230.0))
            } else {
                0.0
            };
            let left_rect = Rect::from_min_max(full.min, pos2(full.min.x + left_w, full.max.y));
            let center_rect = Rect::from_min_max(
                pos2(left_rect.max.x, full.min.y),
                pos2(full.max.x - right_w, full.max.y),
            );
            let right_rect = Rect::from_min_max(pos2(center_rect.max.x, full.min.y), full.max);

            // -----------------------------------------------------------------
            // LEFT PANE: Rooms Sidebar
            // -----------------------------------------------------------------
            ui.painter().rect_filled(left_rect, CornerRadius::ZERO, BG_SIDEBAR());
            ui.painter().line_segment(
                [
                    pos2(left_rect.max.x - 0.5, left_rect.min.y),
                    pos2(left_rect.max.x - 0.5, left_rect.max.y),
                ],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );

            let header_h = 54.0;
            let left_hdr = Rect::from_min_max(left_rect.min, pos2(left_rect.max.x - 1.0, left_rect.min.y + header_h));
            ui.painter().line_segment(
                [pos2(left_hdr.min.x, left_hdr.max.y - 0.5), pos2(left_hdr.max.x, left_hdr.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(
                egui::UiBuilder::new().max_rect(Rect::from_min_max(
                    pos2(left_hdr.min.x + 14.0, left_hdr.min.y + 8.0),
                    pos2(left_hdr.max.x - 12.0, left_hdr.max.y - 8.0),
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
                                    egui::RichText::new(clip_text(&st.workspace_name, 22))
                                        .font(regular_font(10.5))
                                        .color(TEXT_FAINT()),
                                );
                            }
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            let (nr, nresp) = ui.allocate_exact_size(vec2(58.0, 26.0), Sense::click());
                            ui.painter().rect_filled(
                                nr,
                                CornerRadius::same(7),
                                if nresp.hovered() {
                                    Color32::from_rgb(0xE6, 0xE6, 0xEB)
                                } else {
                                    ACCENT_WHITE_BTN()
                                },
                            );
                            paint_plus(ui.painter(), pos2(nr.min.x + 12.0, nr.center().y), 9.5, ACCENT_WHITE_BTN_TEXT());
                            ui.painter().text(
                                pos2(nr.min.x + 22.0, nr.center().y),
                                Align2::LEFT_CENTER,
                                "New",
                                medium_font(11.5),
                                ACCENT_WHITE_BTN_TEXT(),
                            );
                            if nresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if nresp.on_hover_text("Create a new shared room").clicked() {
                                state.inbox_new_room_open = true;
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

            // Bottom pinned workspace link bar when available
            let ws_url_opt = st.workspace_url.as_deref().filter(|u| !u.trim().is_empty());
            let footer_h = if ws_url_opt.is_some() { 48.0 } else { 0.0 };
            if let Some(ws_url) = ws_url_opt {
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
                    egui::UiBuilder::new().max_rect(Rect::from_min_max(
                        pos2(foot_rect.min.x + 12.0, foot_rect.min.y + 8.0),
                        pos2(foot_rect.max.x - 12.0, foot_rect.max.y - 8.0),
                    )),
                    |ui| {
                        ui.horizontal_centered(|ui| {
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
                                let (cr, cresp) = ui.allocate_exact_size(vec2(72.0, 24.0), Sense::click());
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
                    },
                );
            }

            // Left pane body: Search + Filter pills + Room cards
            let left_body = Rect::from_min_max(
                pos2(left_rect.min.x + 10.0, left_hdr.max.y + 10.0),
                pos2(left_rect.max.x - 11.0, left_rect.max.y - footer_h - 8.0),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(left_body), |ui| {
                // Search bar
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
                                    .hint_text(egui::RichText::new("Search rooms…").color(TEXT_FAINT()))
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
                                let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 56.0), Sense::click());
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

                                // Subtitle metadata row
                                let is_dm = room.kind.eq_ignore_ascii_case("dm") || room.kind.eq_ignore_ascii_case("direct");
                                let mut meta_parts = vec![if is_dm { "Direct".to_string() } else { "Group".to_string() }];
                                if !room.member_ids.is_empty() {
                                    let mc = room.member_ids.len();
                                    meta_parts.push(if mc == 1 { "1 member".to_string() } else { format!("{mc} members") });
                                }
                                if !room.active_agent_ids.is_empty() {
                                    let ac = room.active_agent_ids.len();
                                    meta_parts.push(format!("{ac} AI"));
                                }
                                let meta_str = meta_parts.join(" · ");
                                let max_meta_chars = ((rr.max.x - title_x - 42.0) / 5.7).max(10.0) as usize;
                                ui.painter().text(
                                    pos2(title_x, rr.min.y + 37.0),
                                    Align2::LEFT_CENTER,
                                    clip_text(&meta_str, max_meta_chars),
                                    regular_font(10.5),
                                    TEXT_FAINT(),
                                );

                                // Compact task / approval count badge
                                if room.pending_approval_count > 0 || room.open_task_count > 0 {
                                    let (cnt, bcol) = if room.pending_approval_count > 0 {
                                        (room.pending_approval_count, ACCENT_AMBER())
                                    } else {
                                        (room.open_task_count, ACCENT_BLUE())
                                    };
                                    let badge_r = Rect::from_center_size(pos2(rr.max.x - 18.0, rr.min.y + 37.0), vec2(20.0, 16.0));
                                    ui.painter().rect_filled(badge_r, CornerRadius::same(8), with_alpha(bcol, 32));
                                    ui.painter().text(badge_r.center(), Align2::CENTER_CENTER, cnt.to_string(), bold_font(9.5), bcol);
                                }

                                if rresp.clicked() {
                                    state.selected_inbox_room_id = Some(room.id.clone());
                                    action.select_inbox_room = Some(room.id.clone());
                                    if state.inbox_workspace_open {
                                        action.load_inbox_workspace = Some(room.id.clone());
                                    }
                                }
                            }
                        });
                }
            });

            // -----------------------------------------------------------------
            // CENTER PANE: Conversation Header, Messages, Bottom-Pinned Composer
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
                            egui::RichText::new("Pick a room from the sidebar or create a new one to start messaging.")
                                .font(regular_font(12.5))
                                .color(TEXT_MUTED()),
                        );
                        ui.add_space(14.0);
                        if ui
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
                show_new_room_modal(ctx, state, st, &mut action);
                return;
            };

            let room_hdr_h = 56.0;
            let room_hdr = Rect::from_min_max(center_rect.min, pos2(center_rect.max.x, center_rect.min.y + room_hdr_h));
            ui.painter().rect_filled(room_hdr, CornerRadius::ZERO, BG_APP());
            ui.painter().line_segment(
                [pos2(room_hdr.min.x, room_hdr.max.y - 0.5), pos2(room_hdr.max.x, room_hdr.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(
                egui::UiBuilder::new().max_rect(Rect::from_min_max(
                    pos2(room_hdr.min.x + 20.0, room_hdr.min.y + 8.0),
                    pos2(room_hdr.max.x - 16.0, room_hdr.max.y - 8.0),
                )),
                |ui| {
                    ui.horizontal_centered(|ui| {
                        let (av_r, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                        paint_room_avatar(ui.painter(), av_r, room);
                        ui.add_space(4.0);
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(
                                egui::RichText::new(clip_text(&room.title, 44))
                                    .font(bold_font(15.0))
                                    .color(TEXT_PRIMARY()),
                            );
                            let is_dm = room.kind.eq_ignore_ascii_case("dm") || room.kind.eq_ignore_ascii_case("direct");
                            let mut sub_parts = vec![if is_dm { "Direct message".to_string() } else { "Group room".to_string() }];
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
                                if names.is_empty() {
                                    sub_parts.push(format!("{} AI", room.active_agent_ids.len()));
                                } else {
                                    sub_parts.push(names.join(", "));
                                }
                            }
                            ui.label(
                                egui::RichText::new(clip_text(&sub_parts.join(" · "), 64))
                                    .font(regular_font(11.0))
                                    .color(TEXT_MUTED()),
                            );
                        });

                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 8.0;

                            let ws_count = workspace
                                .map(|w| w.notes.len() + w.tasks.len())
                                .unwrap_or_else(|| (room.note_count.max(0) + room.open_task_count.max(0)) as usize);
                            let ws_label = if ws_count > 0 {
                                format!("Notes & Tasks ({ws_count})")
                            } else {
                                "Notes & Tasks".to_string()
                            };
                            let (nt_r, nt_resp) = ui.allocate_exact_size(
                                vec2((ws_label.len() as f32 * 6.4 + 34.0).max(118.0), 30.0),
                                Sense::click(),
                            );
                            ui.painter().rect_filled(
                                nt_r,
                                CornerRadius::same(8),
                                if state.inbox_workspace_open || nt_resp.hovered() {
                                    BG_ELEVATED()
                                } else {
                                    BG_CARD()
                                },
                            );
                            ui.painter().rect_stroke(
                                nt_r,
                                CornerRadius::same(8),
                                Stroke::new(1.0, if state.inbox_workspace_open { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                                StrokeKind::Inside,
                            );
                            paint_file_text(
                                ui.painter(),
                                pos2(nt_r.min.x + 14.0, nt_r.center().y),
                                12.0,
                                if state.inbox_workspace_open { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                            );
                            ui.painter().text(
                                pos2(nt_r.min.x + 26.0, nt_r.center().y),
                                Align2::LEFT_CENTER,
                                ws_label,
                                medium_font(11.5),
                                if state.inbox_workspace_open { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                            );
                            if nt_resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if nt_resp.clicked() {
                                state.inbox_workspace_open = !state.inbox_workspace_open;
                                if state.inbox_workspace_open {
                                    action.load_inbox_workspace = Some(room.id.clone());
                                }
                            }

                            let (sm_r, sm_resp) = ui.allocate_exact_size(vec2(102.0, 30.0), Sense::click());
                            ui.painter().rect_filled(
                                sm_r,
                                CornerRadius::same(8),
                                if sm_resp.hovered() { BG_ELEVATED() } else { BG_CARD() },
                            );
                            ui.painter().rect_stroke(
                                sm_r,
                                CornerRadius::same(8),
                                Stroke::new(1.0, BORDER_SUBTLE()),
                                StrokeKind::Inside,
                            );
                            paint_sparkle(ui.painter(), pos2(sm_r.min.x + 14.0, sm_r.center().y), 11.5, ACCENT_BLUE());
                            ui.painter().text(
                                pos2(sm_r.min.x + 26.0, sm_r.center().y),
                                Align2::LEFT_CENTER,
                                "Summarize",
                                medium_font(11.5),
                                TEXT_PRIMARY(),
                            );
                            if sm_resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if sm_resp.on_hover_text("Summarize meeting notes & extract tasks").clicked() {
                                action.summarize_inbox_room = Some(room.id.clone());
                                state.inbox_workspace_open = true;
                            }
                        });
                    });
                },
            );

            // Composer sizing (pinned to bottom of center_rect)
            let est_lines = (state.inbox_composer.lines().count().max(1)).min(4);
            let comp_h = 46.0 + (est_lines.saturating_sub(1) as f32) * 18.0;
            let comp_outer_h = comp_h + 24.0;
            let msg_area = Rect::from_min_max(
                pos2(center_rect.min.x, room_hdr.max.y),
                pos2(center_rect.max.x, (center_rect.max.y - comp_outer_h).max(room_hdr.max.y + 80.0)),
            );
            let col_w = (center_rect.width() - 48.0).clamp(280.0, 860.0);
            let side_pad = ((center_rect.width() - col_w) * 0.5).max(20.0);

            // Messages Scroll Area (strictly fills msg_area height!)
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(msg_area), |ui| {
                egui::ScrollArea::vertical()
                    .id_salt(("inbox_msgs_scroll", &room.id))
                    .auto_shrink([false, false])
                    .stick_to_bottom(true)
                    .show(ui, |ui| {
                        ui.add_space(16.0);
                        if messages.is_empty() {
                            ui.vertical_centered(|ui| {
                                ui.add_space((msg_area.height() * 0.28).max(32.0));
                                ui.label(
                                    egui::RichText::new(format!("Start of #{}", room.title))
                                        .font(bold_font(15.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.add_space(4.0);
                                ui.label(
                                    egui::RichText::new("Send a message below to kick off the conversation.")
                                        .font(regular_font(12.2))
                                        .color(TEXT_MUTED()),
                                );
                            });
                        } else {
                            let mut prev: Option<&InboxMessage> = None;
                            for m in messages {
                                let curr_day = inbox_day_key(&m.ts);
                                let prev_day = prev.map(|p| inbox_day_key(&p.ts)).unwrap_or("");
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
                                let time_str = format_inbox_time(&m.ts);
                                if !stacked && prev.is_some() {
                                    ui.add_space(10.0);
                                } else if prev.is_some() {
                                    ui.add_space(3.0);
                                }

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
                                                        ui.add(
                                                            egui::Label::new(
                                                                egui::RichText::new(&m.text)
                                                                    .font(regular_font(12.2))
                                                                    .color(TEXT_SECONDARY()),
                                                            )
                                                            .selectable(true)
                                                            .wrap(),
                                                        );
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
                                                            ui.add(
                                                                egui::Label::new(
                                                                    egui::RichText::new(&m.text)
                                                                        .font(regular_font(11.2))
                                                                        .color(TEXT_MUTED()),
                                                                )
                                                                .selectable(true)
                                                                .wrap(),
                                                            );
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
                                                            if !time_str.is_empty() {
                                                                ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                            }
                                                            ui.label(egui::RichText::new("You").font(medium_font(11.2)).color(TEXT_MUTED()));
                                                        });
                                                        ui.add_space(2.0);
                                                    }
                                                    egui::Frame::NONE
                                                        .fill(BG_ELEVATED())
                                                        .stroke(Stroke::new(1.0, BORDER_STRONG()))
                                                        .corner_radius(CornerRadius::same(14))
                                                        .inner_margin(egui::Margin::symmetric(13, 8))
                                                        .show(ui, |ui| {
                                                            ui.set_max_width(max_bw);
                                                            ui.add(
                                                                egui::Label::new(
                                                                    egui::RichText::new(&m.text)
                                                                        .font(regular_font(13.0))
                                                                        .color(TEXT_PRIMARY()),
                                                                )
                                                                .selectable(true)
                                                                .wrap(),
                                                            );
                                                        });
                                                },
                                            );
                                        });
                                    }
                                    InboxSenderKind::Agent => {
                                        let max_bw = (col_w * 0.80).clamp(220.0, 660.0);
                                        ui.horizontal_top(|ui| {
                                            ui.add_space(side_pad);
                                            if stacked {
                                                ui.add_space(38.0);
                                            } else {
                                                let (ar, _) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::hover());
                                                ui.painter().circle_filled(ar.center(), 15.0, with_alpha(ACCENT_BLUE(), 28));
                                                ui.painter().circle_stroke(ar.center(), 15.0, Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 90)));
                                                paint_robot(ui.painter(), ar.center(), 14.0, ACCENT_BLUE());
                                                ui.add_space(8.0);
                                            }
                                            ui.vertical(|ui| {
                                                if !stacked {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(&m.sender_name).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                        paint_status_pill(ui, "AI", ACCENT_BLUE());
                                                        if !time_str.is_empty() {
                                                            ui.label(egui::RichText::new(&time_str).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                        }
                                                    });
                                                    ui.add_space(3.0);
                                                }
                                                egui::Frame::NONE
                                                    .fill(BG_CARD())
                                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                    .corner_radius(CornerRadius::same(14))
                                                    .inner_margin(egui::Margin::symmetric(13, 9))
                                                    .show(ui, |ui| {
                                                        ui.set_max_width(max_bw);
                                                        render_rich_markdown(ui, &m.text, &md_style, (max_bw - 26.0).max(160.0));
                                                    });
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
                                                ui.painter().text(
                                                    ar.center(),
                                                    Align2::CENTER_CENTER,
                                                    initials_for_name(&m.sender_name),
                                                    bold_font(10.5),
                                                    av_col,
                                                );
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
                                                        ui.add(
                                                            egui::Label::new(
                                                                egui::RichText::new(&m.text)
                                                                    .font(regular_font(13.0))
                                                                    .color(TEXT_PRIMARY()),
                                                            )
                                                            .selectable(true)
                                                            .wrap(),
                                                        );
                                                    });
                                            });
                                        });
                                    }
                                }
                                prev = Some(m);
                            }
                        }
                        ui.add_space(16.0);
                    });
            });

            // Bottom-Pinned Floating Pill Composer
            let pill_rect = Rect::from_min_max(
                pos2(center_rect.min.x + side_pad, center_rect.max.y - 12.0 - comp_h),
                pos2(center_rect.min.x + side_pad + col_w, center_rect.max.y - 12.0),
            );
            let comp_focused = ctx.memory(|m| m.has_focus(Id::new("inbox_composer_input")));
            ui.painter().rect_filled(pill_rect, CornerRadius::same(14), BG_INPUT());
            ui.painter().rect_stroke(
                pill_rect,
                CornerRadius::same(14),
                Stroke::new(1.0, if comp_focused { BORDER_STRONG() } else { BORDER_SUBTLE() }),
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
                        let resp = ui.add(
                            TextEdit::multiline(&mut state.inbox_composer)
                                .id(Id::new("inbox_composer_input"))
                                .hint_text(
                                    egui::RichText::new(format!("Message {}…  (Enter to send, Shift+Enter for newline)", room.title))
                                        .color(TEXT_FAINT()),
                                )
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
                    action.send_inbox_msg = Some((room.id.clone(), txt));
                }
                state.inbox_composer.clear();
            }

            // -----------------------------------------------------------------
            // RIGHT PANE: Notes & Tasks Drawer
            // -----------------------------------------------------------------
            if ws_open {
                ui.painter().rect_filled(right_rect, CornerRadius::ZERO, BG_SIDEBAR());
                ui.painter().line_segment(
                    [pos2(right_rect.min.x + 0.5, right_rect.min.y), pos2(right_rect.min.x + 0.5, right_rect.max.y)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                let dhdr = Rect::from_min_max(
                    pos2(right_rect.min.x + 1.0, right_rect.min.y),
                    pos2(right_rect.max.x, right_rect.min.y + header_h),
                );
                ui.painter().line_segment(
                    [pos2(dhdr.min.x, dhdr.max.y - 0.5), pos2(dhdr.max.x, dhdr.max.y - 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(Rect::from_min_max(
                        pos2(dhdr.min.x + 14.0, dhdr.min.y + 8.0),
                        pos2(dhdr.max.x - 10.0, dhdr.max.y - 8.0),
                    )),
                    |ui| {
                        ui.horizontal_centered(|ui| {
                            ui.label(egui::RichText::new("Notes & Tasks").font(bold_font(13.5)).color(TEXT_PRIMARY()));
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
                    pos2(right_rect.min.x + 12.0, dhdr.max.y + 10.0),
                    pos2(right_rect.max.x - 12.0, right_rect.max.y - 12.0),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(dbody), |ui| {
                    let n_notes = workspace.map(|w| w.notes.len()).unwrap_or(0);
                    let n_tasks = workspace.map(|w| w.tasks.len()).unwrap_or(0);
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(9))
                        .inner_margin(egui::Margin::same(3))
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 3.0;
                                let sw = (ui.available_width() - 3.0) * 0.5;
                                for (tab, lbl) in [
                                    (InboxDrawerTab::Notes, format!("Notes ({n_notes})")),
                                    (InboxDrawerTab::Tasks, format!("Tasks ({n_tasks})")),
                                ] {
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
                                        if sel { medium_font(11.5) } else { regular_font(11.5) },
                                        if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                    if tresp.hovered() {
                                        ctx.set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if tresp.clicked() {
                                        state.inbox_ui.drawer_tab = tab;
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
                            InboxDrawerTab::Notes => {
                                if ws.notes.is_empty() {
                                    ui.add_space(16.0);
                                    ui.vertical_centered(|ui| {
                                        ui.label(egui::RichText::new("No notes yet").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Summarize this room to capture decisions and action items.")
                                                .font(regular_font(11.2))
                                                .color(TEXT_MUTED()),
                                        );
                                        ui.add_space(10.0);
                                        if ui
                                            .add(
                                                egui::Button::new(
                                                    egui::RichText::new("Summarize Meeting")
                                                        .font(medium_font(11.5))
                                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                                )
                                                .fill(ACCENT_WHITE_BTN())
                                                .corner_radius(CornerRadius::same(7)),
                                            )
                                            .clicked()
                                        {
                                            action.summarize_inbox_room = Some(room.id.clone());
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
                                                paint_status_pill(ui, klbl, kcol);
                                                ui.add_space(4.0);
                                                ui.label(egui::RichText::new(&n.title).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                ui.add_space(3.0);
                                                ui.add(
                                                    egui::Label::new(
                                                        egui::RichText::new(n.content.trim())
                                                            .font(regular_font(11.2))
                                                            .color(TEXT_SECONDARY()),
                                                    )
                                                    .selectable(true)
                                                    .wrap(),
                                                );
                                                let meta = format!(
                                                    "{} · {}",
                                                    if n.created_by_name.is_empty() { "Agent" } else { &n.created_by_name },
                                                    format_inbox_room_time(&n.created_at)
                                                );
                                                ui.add_space(4.0);
                                                ui.label(egui::RichText::new(meta).font(regular_font(10.0)).color(TEXT_FAINT()));
                                            });
                                        ui.add_space(7.0);
                                    }
                                }
                            }
                            InboxDrawerTab::Tasks => {
                                if ws.tasks.is_empty() {
                                    ui.add_space(16.0);
                                    ui.vertical_centered(|ui| {
                                        ui.label(egui::RichText::new("No tasks yet").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Tasks extracted from Summarize Meeting or saved by agents appear here.")
                                                .font(regular_font(11.2))
                                                .color(TEXT_MUTED()),
                                        );
                                    });
                                } else {
                                    for t in &ws.tasks {
                                        let (slbl, scol) = match t.status.to_ascii_lowercase().as_str() {
                                            "pending_approval" => ("Needs approval", ACCENT_AMBER()),
                                            "in_progress" => ("In progress", ACCENT_BLUE()),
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
                                                paint_status_pill(ui, slbl, scol);
                                                ui.add_space(4.0);
                                                ui.label(egui::RichText::new(&t.title).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                                if let Some(desc) = t.description.as_deref().filter(|s| !s.trim().is_empty()) {
                                                    ui.add_space(2.0);
                                                    ui.add(egui::Label::new(egui::RichText::new(desc).font(regular_font(11.0)).color(TEXT_MUTED())).wrap());
                                                }
                                                if let Some(assignee) = t.assignee.as_deref().filter(|s| !s.trim().is_empty()) {
                                                    ui.add_space(4.0);
                                                    ui.label(egui::RichText::new(format!("Assigned: {assignee}")).font(regular_font(10.0)).color(TEXT_FAINT()));
                                                }
                                            });
                                        ui.add_space(7.0);
                                    }
                                }
                            }
                        });
                });
            }
        });

    if let Some(st) = inbox {
        show_new_room_modal(ctx, state, st, &mut action);
    }

    action
}

fn show_new_room_modal(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    st: &InboxStateResponse,
    action: &mut SecondaryAction,
) {
    if !state.inbox_new_room_open {
        return;
    }
    let mut close = ctx.input(|i| i.key_pressed(Key::Escape));
    let mut submit = false;
    let screen = ctx.screen_rect();

    egui::Area::new(Id::new("inbox_new_room_backdrop"))
        .order(egui::Order::Foreground)
        .fixed_pos(screen.min)
        .show(ctx, |ui| {
            let bg = ui.allocate_response(screen.size(), Sense::click());
            ui.painter().rect_filled(screen, CornerRadius::ZERO, crate::theme::modal_scrim());
            if bg.clicked() {
                close = true;
            }
        });

    egui::Window::new("inbox_new_room_modal")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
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
            ui.set_width(380.0);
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
            ui.add_space(14.0);

            ui.label(egui::RichText::new("ROOM NAME").font(bold_font(9.5)).color(TEXT_FAINT()));
            ui.add_space(4.0);
            let title_resp = ui.add(
                TextEdit::singleline(&mut state.inbox_new_room_title)
                    .id(Id::new("inbox_new_room_title_input"))
                    .hint_text("e.g. Launch Planning, Design Sync")
                    .desired_width(f32::INFINITY),
            );
            if title_resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                submit = true;
            }

            ui.add_space(12.0);
            ui.label(egui::RichText::new("ROOM TYPE").font(bold_font(9.5)).color(TEXT_FAINT()));
            ui.add_space(4.0);
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(8))
                .inner_margin(egui::Margin::same(3))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.spacing_mut().item_spacing.x = 3.0;
                        let sw = (ui.available_width() - 3.0) * 0.5;
                        for (kid, klbl) in [("group", "Group Room"), ("dm", "Direct")] {
                            let sel = state.inbox_ui.new_room_kind == kid;
                            let (kr, kresp) = ui.allocate_exact_size(vec2(sw, 28.0), Sense::click());
                            if sel {
                                ui.painter().rect_filled(kr, CornerRadius::same(6), BG_ELEVATED());
                                ui.painter().rect_stroke(kr, CornerRadius::same(6), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                            } else if kresp.hovered() {
                                ui.painter().rect_filled(kr, CornerRadius::same(6), crate::theme::hover_tint());
                            }
                            ui.painter().text(
                                kr.center(),
                                Align2::CENTER_CENTER,
                                klbl,
                                if sel { medium_font(12.0) } else { regular_font(12.0) },
                                if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                            );
                            if kresp.hovered() {
                                ctx.set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if kresp.clicked() {
                                state.inbox_ui.new_room_kind = kid.to_string();
                            }
                        }
                    });
                });

            if !st.agents.is_empty() {
                ui.add_space(12.0);
                ui.label(egui::RichText::new("AI TEAMMATES (OPTIONAL)").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(5.0);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
                    for ag in &st.agents {
                        let sel = state.inbox_ui.new_room_agent_ids.contains(&ag.id);
                        let resp = ui.add(
                            egui::Button::new(
                                egui::RichText::new(&ag.name)
                                    .font(medium_font(11.5))
                                    .color(if sel { ACCENT_BLUE() } else { TEXT_SECONDARY() }),
                            )
                            .fill(if sel { with_alpha(ACCENT_BLUE(), 28) } else { BG_INPUT() })
                            .stroke(Stroke::new(1.0, if sel { with_alpha(ACCENT_BLUE(), 110) } else { BORDER_HAIRLINE() }))
                            .corner_radius(CornerRadius::same(14)),
                        );
                        if resp.clicked() {
                            if sel {
                                state.inbox_ui.new_room_agent_ids.remove(&ag.id);
                            } else {
                                state.inbox_ui.new_room_agent_ids.insert(ag.id.clone());
                            }
                        }
                    }
                });
            }

            ui.add_space(16.0);
            ui.horizontal(|ui| {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_create = !state.inbox_new_room_title.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_create,
                            egui::Button::new(egui::RichText::new("Create Room").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(104.0, 32.0)),
                        )
                        .clicked()
                    {
                        submit = true;
                    }
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Cancel").font(regular_font(12.0)).color(TEXT_SECONDARY()))
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(74.0, 32.0)),
                        )
                        .clicked()
                    {
                        close = true;
                    }
                });
            });
        });

    if submit {
        let title = state.inbox_new_room_title.trim().to_string();
        if !title.is_empty() {
            let agents: Vec<String> = state.inbox_ui.new_room_agent_ids.iter().cloned().collect();
            action.create_inbox_room = Some((title, state.inbox_ui.new_room_kind.clone(), agents));
            state.inbox_new_room_title.clear();
            state.inbox_ui.new_room_agent_ids.clear();
            close = true;
        }
    }
    if close {
        state.inbox_new_room_open = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_room(id: &str, title: &str, kind: &str) -> InboxRoom {
        InboxRoom {
            id: id.into(),
            title: title.into(),
            kind: kind.into(),
            ..Default::default()
        }
    }

    fn mk_msg(sender_type: &str, sender_id: &str, sender_name: &str, text: &str, ts: &str) -> InboxMessage {
        InboxMessage {
            sender_type: sender_type.into(),
            sender_id: sender_id.into(),
            sender_name: sender_name.into(),
            text: text.into(),
            ts: ts.into(),
            ..Default::default()
        }
    }

    #[test]
    fn formats_inbox_timestamps_and_day_labels() {
        assert_eq!(inbox_day_key("2026-12-24T05:57:12Z"), "2026-12-24");
        assert_eq!(format_inbox_time("2026-12-24T05:57:12Z"), "05:57");
        assert_eq!(format_inbox_room_time("2026-12-24T05:57:12Z"), "12/24");
        assert_eq!(format_inbox_day_label("2026-12-24T05:57:12Z"), "Dec 24, 2026");
        assert_eq!(format_inbox_day_label("2026-01-05T08:00:00Z"), "Jan 5, 2026");
        assert_eq!(format_inbox_day_label("invalid"), "");
    }

    #[test]
    fn classifies_sender_types_and_system_errors() {
        assert_eq!(classify_inbox_sender("owner", "hi"), InboxSenderKind::Owner);
        assert_eq!(classify_inbox_sender("agent", "sure!"), InboxSenderKind::Agent);
        assert_eq!(classify_inbox_sender("member", "hello"), InboxSenderKind::Member);
        assert_eq!(classify_inbox_sender("system", "Charles joined the room"), InboxSenderKind::SystemInfo);
        assert_eq!(
            classify_inbox_sender("system", "P.A could not reply: LLM HTTP 400: unsupported parameter"),
            InboxSenderKind::SystemError
        );
    }

    #[test]
    fn filters_rooms_by_query_and_kind() {
        let rooms = vec![
            mk_room("1", "Charles", "dm"),
            mk_room("2", "Launch Team", "group"),
            mk_room("3", "Design Sync", "group"),
        ];
        assert_eq!(filter_inbox_rooms(&rooms, "", "all").len(), 3);
        assert_eq!(filter_inbox_rooms(&rooms, "", "dm").len(), 1);
        assert_eq!(filter_inbox_rooms(&rooms, "", "group").len(), 2);
        let hits = filter_inbox_rooms(&rooms, "launch", "group");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "2");
        assert!(filter_inbox_rooms(&rooms, "launch", "dm").is_empty());
    }

    #[test]
    fn groups_consecutive_messages_from_same_sender_on_same_day() {
        let m1 = mk_msg("member", "u1", "pikpamsocial", "hello", "2026-12-24T05:50:00Z");
        let m2 = mk_msg("member", "u1", "pikpamsocial", "hello again", "2026-12-24T05:51:00Z");
        let m3 = mk_msg("member", "u1", "pikpamsocial", "next day", "2026-12-25T05:51:00Z");
        let m4 = mk_msg("owner", "o1", "Asset", "hi", "2026-12-25T05:52:00Z");
        let sys = mk_msg("system", "sys", "System", "could not reply", "2026-12-25T05:53:00Z");

        assert!(should_stack_message(Some(&m1), &m2));
        assert!(!should_stack_message(Some(&m2), &m3));
        assert!(!should_stack_message(Some(&m3), &m4));
        assert!(!should_stack_message(Some(&m4), &sys));
        assert!(!should_stack_message(Some(&sys), &sys));
    }
}
