use crate::models::{AgentActivity, CoworkSpace, TeamConversation, Teammate};
use crate::system::{open_windows_storage_settings, DiskUsage};
use crate::theme::{
    bold_font, medium_font, regular_font, with_alpha, ACCENT_AMBER, BG_CARD, BG_ELEVATED, BG_SIDEBAR,
    BORDER_STRONG, BORDER_SUBTLE, SIDEBAR_WIDTH, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
};
use crate::ui::icons::{
    paint_close, paint_filter_funnel, paint_plus, paint_search, paint_sidebar_toggle, paint_sliders,
};
use crate::ui::mascots::{paint_agent_avatar, paint_mobile_promo_mascots};
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Pos2, Rect, Sense, Stroke,
    TextEdit,
};
use std::collections::HashMap;

#[derive(Debug, Default)]
pub struct SidebarAction {
    pub toggle_sidebar: bool,
    pub select_conv_id: Option<String>,
    pub open_new_chat_modal: bool,
    /// Start a fresh session with this agent id.
    pub new_session_agent: Option<String>,
    pub dismiss_storage_card: bool,
    pub dismiss_mobile_card: bool,
    pub open_mobile_connect: Option<&'static str>, // "iPhone" | "Android"
    pub switch_space: Option<String>,
    pub create_space: Option<String>,
    /// User picked an agent in the Agents strip: show only its sessions.
    pub select_agent: Option<String>,
}

/// The agent that owns a conversation (first member, matching the rest of the app).
pub fn conv_agent_id(conv: &TeamConversation) -> Option<&str> {
    conv.member_ids.first().map(String::as_str)
}

#[derive(Debug, Default)]
pub struct SidebarState {
    pub search: String,
    /// "New session" tab: pick an agent to start a fresh session.
    pub new_session_tab: bool,
    pub new_space_name: String,
    pub show_new_space: bool,
    /// Agent whose sessions are listed. `None` falls back to the active
    /// conversation's agent, then the first agent.
    pub agent_filter: Option<String>,
}

#[allow(clippy::too_many_arguments)]
pub fn show_sidebar(
    ctx: &egui::Context,
    state: &mut SidebarState,
    agents: &[Teammate],
    conversations: &[TeamConversation],
    active_conv_id: Option<&str>,
    waiting_agent_ids: &[String],
    busy_agent_ids: &[String],
    activities: &HashMap<String, AgentActivity>,
    open_request_counts: &HashMap<String, usize>,
    last_message_preview: &HashMap<String, (String, String)>,
    spaces: &[CoworkSpace],
    active_space_id: Option<&str>,
    disk: Option<DiskUsage>,
    dismissed_storage: bool,
    dismissed_mobile: bool,
    time: f64,
) -> SidebarAction {
    let mut action = SidebarAction::default();
    let selected_agent = state
        .agent_filter
        .as_deref()
        .and_then(|aid| agents.iter().find(|a| a.id == aid))
        .or_else(|| {
            active_conv_id
                .and_then(|id| conversations.iter().find(|c| c.id == id))
                .and_then(conv_agent_id)
                .and_then(|aid| agents.iter().find(|a| a.id == aid))
        })
        .or_else(|| agents.first());
    let selected_agent_id = selected_agent.map(|a| a.id.as_str());

    egui::SidePanel::left("pikpam_sidebar")
        .resizable(true)
        .default_width(SIDEBAR_WIDTH)
        .width_range(200.0..=380.0)
        .show_separator_line(false)
        .frame(egui::Frame::NONE.fill(BG_SIDEBAR()))
        .show(ctx, |ui| {
            let full = ui.max_rect();

            // Top bar: Space switcher / Chats title + collapse toggle (seamless #111113 sidebar).
            let top_bar = Rect::from_min_size(pos2(full.min.x, full.min.y + 4.0), vec2(full.width(), 34.0));

            if !spaces.is_empty() {
                let active_label = spaces
                    .iter()
                    .find(|s| active_space_id == Some(s.id.as_str()))
                    .or_else(|| spaces.first())
                    .map(|s| s.name.as_str())
                    .unwrap_or("Chats");
                let sp_w = (top_bar.width() - 52.0).clamp(110.0, 260.0);
                let sp_rect = Rect::from_min_size(pos2(top_bar.min.x + 12.0, top_bar.min.y + 5.0), vec2(sp_w, 24.0));
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(sp_rect), |ui| {
                    egui::ComboBox::from_id_salt("sb_space_combo")
                        .width(sp_w - 6.0)
                        .selected_text(egui::RichText::new(active_label).font(bold_font(14.5)).color(TEXT_PRIMARY()))
                        .show_ui(ui, |ui| {
                            for sp in spaces {
                                let sel = active_space_id == Some(sp.id.as_str());
                                if ui.selectable_label(sel, &sp.name).clicked() {
                                    action.switch_space = Some(sp.id.clone());
                                }
                            }
                            ui.separator();
                            if ui.button("+ New space").clicked() {
                                state.show_new_space = !state.show_new_space;
                            }
                        });
                });
            } else {
                ui.painter().text(
                    pos2(top_bar.min.x + 14.0, top_bar.center().y),
                    Align2::LEFT_CENTER,
                    "AI Agents",
                    bold_font(15.5),
                    TEXT_PRIMARY(),
                );
            }
            if state.show_new_space {
                egui::Window::new("Create Space")
                    .collapsible(false)
                    .resizable(false)
                    .anchor(Align2::LEFT_TOP, vec2(66.0, 76.0))
                    .show(ctx, |ui| {
                        ui.add(TextEdit::singleline(&mut state.new_space_name).hint_text("Space name...").desired_width(180.0));
                        ui.horizontal(|ui| {
                            if ui.button("Create").clicked() && !state.new_space_name.trim().is_empty() {
                                action.create_space = Some(state.new_space_name.trim().to_string());
                                state.new_space_name.clear();
                                state.show_new_space = false;
                            }
                            if ui.button("Cancel").clicked() {
                                state.show_new_space = false;
                            }
                        });
                    });
            }

            let tog_r = Rect::from_center_size(pos2(top_bar.max.x - 20.0, top_bar.center().y), vec2(28.0, 28.0));
            let tog_resp = ui.interact(tog_r, Id::new("sb_collapse"), Sense::click()).on_hover_text("Collapse sidebar");
            if tog_resp.hovered() {
                ui.painter().rect_filled(tog_r, CornerRadius::same(6), BG_CARD());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_sidebar_toggle(ui.painter(), tog_r.center(), 14.0, if tog_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if tog_resp.clicked() {
                action.toggle_sidebar = true;
            }

            // Primary Action: full-width "New Conversation" card button matching design spec.
            let new_btn_y = top_bar.max.y + 8.0;
            let new_btn_rect = Rect::from_min_size(pos2(full.min.x + 10.0, new_btn_y), vec2(full.width() - 20.0, 36.0));
            let plus_tip = selected_agent
                .map(|a| format!("New conversation with {}", a.name))
                .unwrap_or_else(|| "New conversation".to_string());
            let new_resp = ui.interact(new_btn_rect, Id::new("sb_new_chat"), Sense::click()).on_hover_text(plus_tip);
            ui.painter().rect_filled(
                new_btn_rect,
                CornerRadius::same(12),
                if new_resp.hovered() { BG_ELEVATED() } else { BG_CARD() },
            );
            ui.painter().rect_stroke(
                new_btn_rect,
                CornerRadius::same(12),
                Stroke::new(1.0, if new_resp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                egui::StrokeKind::Inside,
            );
            paint_plus(ui.painter(), pos2(new_btn_rect.min.x + 18.0, new_btn_rect.center().y), 12.0, TEXT_MUTED());
            ui.painter().text(
                pos2(new_btn_rect.min.x + 34.0, new_btn_rect.center().y),
                Align2::LEFT_CENTER,
                "New Conversation",
                medium_font(13.0),
                TEXT_PRIMARY(),
            );
            if new_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if new_resp.clicked() {
                if let Some(agent) = selected_agent {
                    action.new_session_agent = Some(agent.id.clone());
                } else {
                    action.open_new_chat_modal = true;
                }
            }

            // Compact rounded-md Search bar beneath the primary button.
            let search_y = new_btn_rect.max.y + 8.0;
            let search_rect = Rect::from_min_size(pos2(full.min.x + 10.0, search_y), vec2(full.width() - 20.0, 32.0));
            ui.painter().rect_filled(search_rect, CornerRadius::same(10), BG_CARD());
            ui.painter().rect_stroke(search_rect, CornerRadius::same(10), Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);
            paint_search(ui.painter(), pos2(search_rect.min.x + 15.0, search_rect.center().y), 12.0, TEXT_MUTED());

            let edit_rect = Rect::from_min_max(pos2(search_rect.min.x + 28.0, search_rect.min.y + 4.0), pos2(search_rect.max.x - 24.0, search_rect.max.y - 4.0));
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                ui.add(
                    TextEdit::singleline(&mut state.search)
                        .hint_text(egui::RichText::new("Search conversations").color(TEXT_FAINT()))
                        .frame(false)
                        .desired_width(edit_rect.width()),
                );
            });
            if !state.search.is_empty() {
                let clr_r = Rect::from_center_size(pos2(search_rect.max.x - 13.0, search_rect.center().y), vec2(20.0, 20.0));
                let clr_resp = ui.interact(clr_r, Id::new("sb_search_clear"), Sense::click()).on_hover_text("Clear search");
                if clr_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_close(ui.painter(), clr_r.center(), 9.0, if clr_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                if clr_resp.clicked() {
                    state.search.clear();
                }
            } else {
                paint_filter_funnel(ui.painter(), pos2(search_rect.max.x - 13.0, search_rect.center().y), 11.0, TEXT_FAINT());
            }

            // Filter tabs row: Agents / New session + right sliders icon.
            let tabs_y = search_rect.max.y + 10.0;
            let tabs_rect = Rect::from_min_size(pos2(full.min.x + 10.0, tabs_y), vec2(full.width() - 20.0, 26.0));
            let mut tx = tabs_rect.min.x + 2.0;
            for (is_new_session, label) in [(false, "Agents"), (true, "New session")] {
                let active = state.new_session_tab == is_new_session;
                let w = if is_new_session { 84.0 } else { 52.0 };
                let r = Rect::from_min_size(pos2(tx, tabs_rect.min.y), vec2(w, tabs_rect.height()));
                let resp = ui.interact(r, Id::new(("sb_tab", label)), Sense::click());
                if active {
                    ui.painter().rect_filled(r, CornerRadius::same(8), BG_ELEVATED());
                } else if resp.hovered() {
                    ui.painter().rect_filled(r, CornerRadius::same(8), BG_CARD());
                }
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                ui.painter().text(
                    r.center(),
                    Align2::CENTER_CENTER,
                    label,
                    if active { medium_font(12.0) } else { regular_font(12.0) },
                    if active { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if resp.clicked() {
                    state.new_session_tab = is_new_session;
                }
                tx += w + 6.0;
            }
            let sl_r = Rect::from_center_size(pos2(tabs_rect.max.x - 10.0, tabs_rect.center().y), vec2(22.0, 22.0));
            let sl_resp = ui
                .interact(sl_r, Id::new("sb_tab_toggle"), Sense::click())
                .on_hover_text(if state.new_session_tab { "Show agent sessions" } else { "Pick agent for new session" });
            if sl_resp.hovered() {
                ui.painter().rect_filled(sl_r, CornerRadius::same(6), BG_CARD());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_sliders(ui.painter(), sl_r.center(), 12.0, if sl_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if sl_resp.clicked() {
                state.new_session_tab = !state.new_session_tab;
            }

            // Per-agent "needs you" counts for the agent strip badges.
            let mut agent_waiting: HashMap<&str, usize> = HashMap::new();
            for conv in conversations {
                if let Some(aid) = conv_agent_id(conv) {
                    let cnt = open_request_counts.get(&conv.id).copied().unwrap_or(0);
                    if cnt > 0 {
                        *agent_waiting.entry(aid).or_default() += cnt;
                    }
                }
            }

            // Agents strip: pick one agent; the list below shows only its sessions.
            let strip_h = if !state.new_session_tab && !agents.is_empty() { 70.0 } else { 0.0 };
            if strip_h > 0.0 {
                let strip_rect = Rect::from_min_size(pos2(full.min.x, tabs_rect.max.y + 2.0), vec2(full.width(), strip_h));
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(strip_rect), |ui| {
                    egui::ScrollArea::horizontal()
                        .id_salt("sb_agent_strip")
                        .auto_shrink([false, true])
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 2.0;
                                ui.add_space(8.0);
                                for (idx, ag) in agents.iter().enumerate() {
                                    let is_sel = selected_agent_id == Some(ag.id.as_str());
                                    let (rect, resp) = ui.allocate_exact_size(vec2(58.0, 64.0), Sense::click());
                                    let resp = resp.on_hover_text(format!("{} sessions", ag.name));
                                    if is_sel {
                                        ui.painter().rect_filled(rect, CornerRadius::same(12), BG_ELEVATED());
                                    } else if resp.hovered() {
                                        ui.painter().rect_filled(rect, CornerRadius::same(12), BG_CARD());
                                    }
                                    if resp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    let busy = busy_agent_ids.contains(&ag.id);
                                    let av_rect = Rect::from_center_size(pos2(rect.center().x, rect.min.y + 22.0), vec2(32.0, 32.0));
                                    paint_agent_avatar(
                                        ui.ctx(),
                                        ui.painter(),
                                        av_rect,
                                        Some(ag),
                                        if busy { AvatarExpression::Thinking } else { AvatarExpression::Idle },
                                        time,
                                        idx as f64 * 0.6,
                                    );
                                    let waiting = agent_waiting.get(ag.id.as_str()).copied().unwrap_or(0)
                                        + usize::from(waiting_agent_ids.contains(&ag.id) && !agent_waiting.contains_key(ag.id.as_str()));
                                    if waiting > 0 {
                                        let bc = pos2(av_rect.max.x, av_rect.min.y + 2.0);
                                        ui.painter().circle_filled(bc, 7.0, ACCENT_AMBER());
                                        ui.painter().text(bc, Align2::CENTER_CENTER, waiting.min(9).to_string(), bold_font(9.0), Color32::from_rgb(0x18, 0x18, 0x1B));
                                    }
                                    let name_clip: String = ag.name.chars().take(8).collect();
                                    ui.painter().text(
                                        pos2(rect.center().x, rect.max.y - 10.0),
                                        Align2::CENTER_CENTER,
                                        name_clip,
                                        if is_sel { bold_font(10.5) } else { regular_font(10.5) },
                                        if is_sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                    if resp.clicked() {
                                        state.agent_filter = Some(ag.id.clone());
                                        action.select_agent = Some(ag.id.clone());
                                    }
                                }
                                ui.add_space(8.0);
                            });
                        });
                });
            }

            // Split the selected agent's conversations into Needs you, New sessions
            // (no messages yet) and Regular. Other agents' sessions are hidden.
            let query = state.search.trim().to_ascii_lowercase();
            let mut needs_you = Vec::new();
            let mut new_sessions = Vec::new();
            let mut regular = Vec::new();

            for conv in conversations {
                if selected_agent_id.is_some() && conv_agent_id(conv) != selected_agent_id {
                    continue;
                }
                let agent = conv_agent_id(conv).and_then(|aid| agents.iter().find(|a| a.id == aid));
                let title = if !conv.title.trim().is_empty() {
                    conv.title.as_str()
                } else {
                    agent.map(|a| a.name.as_str()).unwrap_or("Conversation")
                };
                if !query.is_empty() && !title.to_ascii_lowercase().contains(&query) {
                    continue;
                }
                let req_cnt = open_request_counts.get(&conv.id).copied().unwrap_or(0);
                let is_waiting = req_cnt > 0
                    || agent.is_some_and(|a| waiting_agent_ids.contains(&a.id));

                if is_waiting {
                    needs_you.push((conv, agent, req_cnt.max(1)));
                } else if is_new_session_conv(conv, last_message_preview) {
                    new_sessions.push((conv, agent));
                } else {
                    regular.push((conv, agent));
                }
            }

            // Bottom card reservation (exact geometry so cards NEVER clip).
            let show_storage = !dismissed_storage && disk.is_some_and(|d| d.percent >= 80.0);
            let show_mobile = !show_storage && !dismissed_mobile;
            let bottom_card_h = if show_storage { 122.0 } else if show_mobile { 164.0 } else { 0.0 };
            let card_margin = 12.0;
            let list_top = tabs_rect.max.y + strip_h + 6.0;
            let list_bottom = if bottom_card_h > 0.0 {
                full.max.y - bottom_card_h - card_margin * 2.0
            } else {
                full.max.y - 10.0
            };
            let list_rect = Rect::from_min_max(pos2(full.min.x, list_top), pos2(full.max.x, list_bottom.max(list_top + 60.0)));

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(list_rect), |ui| {
                egui::ScrollArea::vertical()
                    .id_salt("sb_list_scroll")
                    .max_height(list_rect.height())
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.add_space(4.0);
                        if state.new_session_tab {
                            // "New session" tab: pick the agent to start a fresh session with.
                            ui.horizontal(|ui| {
                                ui.add_space(14.0);
                                ui.label(egui::RichText::new("Start a new session").font(bold_font(11.5)).color(TEXT_MUTED()));
                            });
                            ui.add_space(4.0);
                            if agents.is_empty() {
                                ui.horizontal(|ui| {
                                    ui.add_space(14.0);
                                    ui.label(egui::RichText::new("No agents yet").font(regular_font(11.5)).color(TEXT_MUTED()));
                                });
                            }
                            for (idx, ag) in agents.iter().enumerate() {
                                let is_sel = selected_agent.map(|a| a.id == ag.id).unwrap_or(false);
                                let w = ui.available_width() - 16.0;
                                ui.horizontal(|ui| {
                                    ui.add_space(8.0);
                                    let (rect, resp) = ui.allocate_exact_size(vec2(w, 48.0), Sense::click());
                                    if is_sel {
                                        ui.painter().rect_filled(rect, CornerRadius::same(12), BG_ELEVATED());
                                    } else if resp.hovered() {
                                        ui.painter().rect_filled(rect, CornerRadius::same(12), BG_CARD());
                                    }
                                    if resp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    let av_rect = Rect::from_center_size(pos2(rect.min.x + 24.0, rect.center().y), vec2(30.0, 30.0));
                                    paint_agent_avatar(ui.ctx(), ui.painter(), av_rect, Some(ag), AvatarExpression::Idle, time, idx as f64 * 0.6);
                                    let name_clip: String = ag.name.chars().take(18).collect();
                                    ui.painter().text(
                                        pos2(rect.min.x + 46.0, rect.min.y + 17.0),
                                        Align2::LEFT_CENTER,
                                        name_clip,
                                        bold_font(12.5),
                                        TEXT_PRIMARY(),
                                    );
                                    ui.painter().text(
                                        pos2(rect.min.x + 46.0, rect.min.y + 34.0),
                                        Align2::LEFT_CENTER,
                                        if is_sel { "Selected agent · new session" } else { "New session" },
                                        regular_font(10.5),
                                        if is_sel { crate::theme::ACCENT_BLUE() } else { TEXT_MUTED() },
                                    );
                                    if resp.clicked() {
                                        action.new_session_agent = Some(ag.id.clone());
                                    }
                                });
                            }
                            if !new_sessions.is_empty() {
                                ui.add_space(8.0);
                                ui.horizontal(|ui| {
                                    ui.add_space(14.0);
                                    ui.label(egui::RichText::new("New sessions").font(bold_font(11.5)).color(TEXT_MUTED()));
                                });
                                ui.add_space(4.0);
                                for (idx, (conv, agent)) in new_sessions.into_iter().enumerate() {
                                    if conv_row(
                                        ui,
                                        conv,
                                        agent,
                                        active_conv_id == Some(conv.id.as_str()),
                                        false,
                                        false,
                                        activities,
                                        last_message_preview,
                                        time,
                                        idx as f64 * 0.7,
                                    ) {
                                        action.select_conv_id = Some(conv.id.clone());
                                    }
                                }
                            }
                        } else {
                        let had_other_sections = !needs_you.is_empty() || !new_sessions.is_empty();
                        if !needs_you.is_empty() {
                            ui.horizontal(|ui| {
                                ui.add_space(14.0);
                                ui.label(egui::RichText::new("Needs you").font(bold_font(11.5)).color(TEXT_MUTED()));
                                let (br, _) = ui.allocate_exact_size(vec2(17.0, 15.0), Sense::hover());
                                ui.painter().circle_filled(br.center(), 7.5, ACCENT_AMBER());
                                ui.painter().text(br.center(), Align2::CENTER_CENTER, needs_you.len().to_string(), bold_font(9.5), Color32::from_rgb(0x18, 0x18, 0x1B));
                            });
                            ui.add_space(4.0);
                            for (idx, (conv, agent, _cnt)) in needs_you.into_iter().enumerate() {
                                if conv_row(
                                    ui,
                                    conv,
                                    agent,
                                    active_conv_id == Some(conv.id.as_str()),
                                    true,
                                    false,
                                    activities,
                                    last_message_preview,
                                    time,
                                    idx as f64 * 0.7,
                                ) {
                                    action.select_conv_id = Some(conv.id.clone());
                                }
                            }
                            ui.add_space(6.0);
                        }

                        if !new_sessions.is_empty() {
                            ui.horizontal(|ui| {
                                ui.add_space(14.0);
                                ui.label(egui::RichText::new("New session").font(bold_font(11.5)).color(TEXT_MUTED()));
                            });
                            ui.add_space(4.0);
                            for (idx, (conv, agent)) in new_sessions.into_iter().enumerate() {
                                if conv_row(
                                    ui,
                                    conv,
                                    agent,
                                    active_conv_id == Some(conv.id.as_str()),
                                    false,
                                    false,
                                    activities,
                                    last_message_preview,
                                    time,
                                    idx as f64 * 0.7,
                                ) {
                                    action.select_conv_id = Some(conv.id.clone());
                                }
                            }
                            ui.add_space(6.0);
                        }

                        if regular.is_empty() && !had_other_sections {
                            ui.add_space(28.0);
                            ui.vertical_centered(|ui| {
                                let empty_label = match selected_agent {
                                    Some(a) if query.is_empty() => format!("No sessions with {} yet", a.name),
                                    Some(_) => "No matching sessions".to_string(),
                                    None => "No conversations yet".to_string(),
                                };
                                ui.label(egui::RichText::new(empty_label).font(regular_font(12.5)).color(TEXT_MUTED()));
                                ui.add_space(6.0);
                                if ui.button("+ New session").clicked() {
                                    if let Some(a) = selected_agent {
                                        action.new_session_agent = Some(a.id.clone());
                                    } else {
                                        state.new_session_tab = true;
                                    }
                                }
                            });
                        } else {
                            for (idx, (conv, agent)) in regular.into_iter().enumerate() {
                                let is_busy = agent.is_some_and(|a| busy_agent_ids.contains(&a.id));
                                if conv_row(
                                    ui,
                                    conv,
                                    agent,
                                    active_conv_id == Some(conv.id.as_str()),
                                    false,
                                    is_busy,
                                    activities,
                                    last_message_preview,
                                    time,
                                    idx as f64 * 0.9,
                                ) {
                                    action.select_conv_id = Some(conv.id.clone());
                                }
                            }
                        }
                        }
                    });
            });

            // Bottom smart card anchored cleanly to bottom edge with full padding.
            if show_storage {
                if let Some(d) = disk {
                    let card_rect = Rect::from_min_max(
                        pos2(full.min.x + card_margin, full.max.y - bottom_card_h - card_margin),
                        pos2(full.max.x - card_margin, full.max.y - card_margin),
                    );
                    ui.painter().rect_filled(card_rect, CornerRadius::same(12), BG_CARD());
                    ui.painter().rect_stroke(card_rect, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);

                    let gc = pos2(card_rect.min.x + 34.0, card_rect.min.y + 42.0);
                    ui.painter().circle_stroke(gc, 20.0, Stroke::new(4.2, Color32::from_rgb(0x32, 0x32, 0x38)));
                    let sweep = (d.percent / 100.0).clamp(0.05, 1.0) * std::f32::consts::TAU;
                    let steps = 32;
                    let pts: Vec<Pos2> = (0..=steps)
                        .map(|i| {
                            let a = -std::f32::consts::FRAC_PI_2 + (i as f32 / steps as f32) * sweep;
                            pos2(gc.x + a.cos() * 20.0, gc.y + a.sin() * 20.0)
                        })
                        .collect();
                    for w in pts.windows(2) {
                        ui.painter().line_segment([w[0], w[1]], Stroke::new(4.2, ACCENT_AMBER()));
                    }
                    ui.painter().text(gc, Align2::CENTER_CENTER, format!("{}%", d.percent.round() as u32), bold_font(10.5), TEXT_PRIMARY());

                    // Dismiss button.
                    let xr = Rect::from_center_size(pos2(card_rect.max.x - 16.0, card_rect.min.y + 16.0), vec2(18.0, 18.0));
                    let xresp = ui.interact(xr, Id::new("storage_close"), Sense::click());
                    paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if xresp.clicked() {
                        action.dismiss_storage_card = true;
                    }

                    ui.painter().text(pos2(card_rect.min.x + 66.0, card_rect.min.y + 24.0), Align2::LEFT_CENTER, "Storage almost full", bold_font(12.0), TEXT_PRIMARY());
                    let txt_rect = Rect::from_min_max(pos2(card_rect.min.x + 66.0, card_rect.min.y + 36.0), pos2(card_rect.max.x - 12.0, card_rect.min.y + 72.0));
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(txt_rect), |ui| {
                        ui.label(
                            egui::RichText::new(format!("{:.1} GB of {:.1} GB used on this computer.", d.used_gb, d.total_gb))
                                .font(regular_font(10.5))
                                .color(TEXT_MUTED()),
                        );
                    });

                    let btn_rect = Rect::from_min_max(pos2(card_rect.min.x + 12.0, card_rect.max.y - 38.0), pos2(card_rect.max.x - 12.0, card_rect.max.y - 10.0));
                    let bresp = ui.interact(btn_rect, Id::new("storage_free_btn"), Sense::click());
                    ui.painter().rect_filled(btn_rect, CornerRadius::same(8), if bresp.hovered() { Color32::from_rgb(0x2E, 0x2E, 0x34) } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(btn_rect, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);
                    ui.painter().text(btn_rect.center(), Align2::CENTER_CENTER, "Free up space", bold_font(11.5), TEXT_PRIMARY());
                    if bresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if bresp.clicked() {
                        open_windows_storage_settings();
                    }
                }
            } else if show_mobile {
                let card_rect = Rect::from_min_max(
                    pos2(full.min.x + card_margin, full.max.y - bottom_card_h - card_margin),
                    pos2(full.max.x - card_margin, full.max.y - card_margin),
                );
                ui.painter().rect_filled(card_rect, CornerRadius::same(12), BG_CARD());
                ui.painter().rect_stroke(card_rect, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);

                let x_rect = Rect::from_center_size(pos2(card_rect.max.x - 16.0, card_rect.min.y + 16.0), vec2(18.0, 18.0));
                let x_resp = ui.interact(x_rect, Id::new("mobile_card_close"), Sense::click());
                paint_close(ui.painter(), x_rect.center(), 9.0, if x_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                if x_resp.clicked() {
                    action.dismiss_mobile_card = true;
                }

                let mascot_r = Rect::from_min_size(pos2(card_rect.min.x + 12.0, card_rect.min.y + 14.0), vec2(card_rect.width() - 24.0, 74.0));
                paint_mobile_promo_mascots(ui.ctx(), ui.painter(), mascot_r, time);

                ui.painter().text(
                    pos2(card_rect.center().x, card_rect.max.y - 54.0),
                    Align2::CENTER_CENTER,
                    "Your agents, in your pocket",
                    bold_font(12.0),
                    TEXT_PRIMARY(),
                );

                let btn_gap = 8.0;
                let bw = (card_rect.width() - 24.0 - btn_gap) * 0.5;
                for (i, platform) in ["iPhone", "Android"].into_iter().enumerate() {
                    let br = Rect::from_min_size(
                        pos2(card_rect.min.x + 12.0 + i as f32 * (bw + btn_gap), card_rect.max.y - 38.0),
                        vec2(bw, 28.0),
                    );
                    let resp = ui.interact(br, Id::new(("mob_btn", platform)), Sense::click());
                    ui.painter().rect_filled(br, CornerRadius::same(8), if resp.hovered() { crate::theme::BG_HOVER() } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(br, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);
                    ui.painter().text(br.center(), Align2::CENTER_CENTER, platform, bold_font(11.5), TEXT_PRIMARY());
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if resp.clicked() {
                        action.open_mobile_connect = Some(platform);
                    }
                }
            }
        });

    action
}

fn is_new_session_conv(
    conv: &TeamConversation,
    last_message_preview: &HashMap<String, (String, String)>,
) -> bool {
    if let Some(empty) = conv.empty {
        return empty;
    }
    if let Some(count) = conv.message_count {
        return count == 0;
    }
    let title = conv.title.trim();
    (title.is_empty()
        || title.eq_ignore_ascii_case("New chat")
        || title.eq_ignore_ascii_case("New session"))
        && !last_message_preview.contains_key(&conv.id)
}

#[allow(clippy::too_many_arguments)]
fn conv_row(
    ui: &mut egui::Ui,
    conv: &TeamConversation,
    agent: Option<&Teammate>,
    selected: bool,
    waiting: bool,
    busy: bool,
    activities: &HashMap<String, AgentActivity>,
    last_message_preview: &HashMap<String, (String, String)>,
    time: f64,
    phase: f64,
) -> bool {
    let w = ui.available_width() - 16.0;
    ui.horizontal(|ui| {
        ui.add_space(8.0);
        let (rect, resp) = ui.allocate_exact_size(vec2(w, 56.0), Sense::click());
        let bg = if selected {
            crate::theme::BG_ELEVATED()
        } else if resp.hovered() {
            crate::theme::BG_CARD()
        } else {
            Color32::TRANSPARENT
        };
        ui.painter().rect_filled(rect, CornerRadius::same(12), bg);
        if resp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }

        let av_rect = Rect::from_center_size(pos2(rect.min.x + 26.0, rect.center().y), vec2(34.0, 34.0));
        let expr = if busy {
            AvatarExpression::Thinking
        } else {
            AvatarExpression::Idle
        };
        paint_agent_avatar(
            ui.ctx(),
            ui.painter(),
            av_rect,
            agent,
            expr,
            time,
            phase,
        );

        if waiting {
            let bc = pos2(av_rect.max.x - 1.0, av_rect.max.y - 1.0);
            ui.painter().circle_filled(bc, 7.0, ACCENT_AMBER());
            ui.painter().text(bc, Align2::CENTER_CENTER, "?", bold_font(9.5), Color32::from_rgb(0x18, 0x18, 0x1B));
        }

        let title = if !conv.title.trim().is_empty() {
            conv.title.as_str()
        } else {
            agent.map(|a| a.name.as_str()).unwrap_or("Conversation")
        };
        let (preview, ts) = last_message_preview
            .get(&conv.id)
            .cloned()
            .unwrap_or_else(|| {
                let p = if waiting {
                    "Waiting for your answer".to_string()
                } else if busy {
                    agent
                        .and_then(|a| activities.get(&a.id))
                        .map(|act| act.label())
                        .unwrap_or_else(|| "Working...".to_string())
                } else {
                    "No messages yet".to_string()
                };
                let t = format_short_time(&conv.updated_at);
                (p, t)
            });

        let text_x = rect.min.x + 52.0;
        let title_clip: String = title.chars().take(18).collect();
        ui.painter().text(
            pos2(text_x, rect.min.y + 19.0),
            Align2::LEFT_CENTER,
            title_clip,
            bold_font(12.5),
            TEXT_PRIMARY(),
        );

        if waiting {
            let bc = pos2(rect.max.x - 14.0, rect.min.y + 19.0);
            ui.painter().circle_filled(bc, 7.0, with_alpha(ACCENT_AMBER(), 42));
            ui.painter().text(bc, Align2::CENTER_CENTER, "?", bold_font(9.5), ACCENT_AMBER());
        } else if !ts.is_empty() {
            ui.painter().text(
                pos2(rect.max.x - 10.0, rect.min.y + 19.0),
                Align2::RIGHT_CENTER,
                &ts,
                regular_font(10.5),
                TEXT_FAINT(),
            );
        }

        let prev_clip: String = preview.replace('\n', " ").chars().take(26).collect();
        ui.painter().text(
            pos2(text_x, rect.min.y + 37.0),
            Align2::LEFT_CENTER,
            prev_clip,
            regular_font(11.5),
            if waiting { ACCENT_AMBER() } else { TEXT_MUTED() },
        );

        resp.clicked()
    })
    .inner
}

fn format_short_time(iso: &str) -> String {
    if iso.len() >= 16 {
        if let Some(t_idx) = iso.find('T') {
            let rest = &iso[t_idx + 1..];
            if rest.len() >= 5 {
                return rest[..5].to_string();
            }
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conv(title: &str, empty: Option<bool>, count: Option<i64>) -> TeamConversation {
        TeamConversation {
            id: "c1".into(),
            title: title.into(),
            empty,
            message_count: count,
            ..Default::default()
        }
    }

    #[test]
    fn classifies_new_sessions_from_server_flags_or_fallback() {
        let no_preview: HashMap<String, (String, String)> = HashMap::new();
        assert!(is_new_session_conv(&conv("New session", Some(true), Some(0)), &no_preview));
        assert!(!is_new_session_conv(&conv("New session", Some(false), Some(2)), &no_preview));
        assert!(is_new_session_conv(&conv("New chat", None, None), &no_preview));
        assert!(is_new_session_conv(&conv("", None, None), &no_preview));
        assert!(!is_new_session_conv(&conv("Launch plan", None, None), &no_preview));

        let mut with_preview: HashMap<String, (String, String)> = HashMap::new();
        with_preview.insert("c1".to_string(), ("hello".to_string(), "10:00".to_string()));
        assert!(!is_new_session_conv(&conv("New chat", None, None), &with_preview));
    }

    #[test]
    fn clicking_new_conversation_button_triggers_new_session_or_modal() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = SidebarState::default();
        let agents = vec![Teammate {
            id: "ag-1".into(),
            name: "Nova".into(),
            ..Default::default()
        }];
        let conversations: Vec<TeamConversation> = Vec::new();
        let waiting: Vec<String> = Vec::new();
        let busy: Vec<String> = Vec::new();
        let activities = HashMap::new();
        let open_reqs = HashMap::new();
        let previews = HashMap::new();
        let spaces = Vec::new();

        let mut raw = egui::RawInput {
            screen_rect: Some(Rect::from_min_size(pos2(0.0, 0.0), vec2(1200.0, 800.0))),
            ..Default::default()
        };
        let _ = ctx.run(raw.clone(), |ctx| {
            show_sidebar(
                ctx, &mut state, &agents, &conversations, None, &waiting, &busy,
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, 0.0,
            );
        });

        let click_pos = pos2(120.0, 64.0);
        raw.events = vec![
            egui::Event::PointerMoved(click_pos),
            egui::Event::PointerButton {
                pos: click_pos,
                button: egui::PointerButton::Primary,
                pressed: true,
                modifiers: egui::Modifiers::NONE,
            },
        ];
        let _ = ctx.run(raw.clone(), |ctx| {
            show_sidebar(
                ctx, &mut state, &agents, &conversations, None, &waiting, &busy,
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, 0.016,
            );
        });

        raw.events = vec![egui::Event::PointerButton {
            pos: click_pos,
            button: egui::PointerButton::Primary,
            pressed: false,
            modifiers: egui::Modifiers::NONE,
        }];
        let mut captured = SidebarAction::default();
        let _ = ctx.run(raw, |ctx| {
            captured = show_sidebar(
                ctx, &mut state, &agents, &conversations, None, &waiting, &busy,
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, 0.032,
            );
        });
        assert_eq!(captured.new_session_agent.as_deref(), Some("ag-1"));
    }
}
