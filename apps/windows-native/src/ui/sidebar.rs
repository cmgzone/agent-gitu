use crate::models::{AgentActivity, CoworkSpace, PikpamOffer, TeamConversation, Teammate};
use crate::system::{open_windows_storage_settings, DiskUsage};
use crate::theme::{
    bold_font, is_light_mode, medium_font, mono_font, regular_font, with_alpha, ACCENT_AMBER,
    ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_SIDEBAR, COWORK_ACTIVE, COWORK_CONTROL_BORDER, COWORK_DIVIDER,
    COWORK_MUTED, COWORK_SIDEBAR, SIDEBAR_WIDTH, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
    TEXT_SECONDARY,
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
    pub delete_conv_id: Option<String>,
    /// Open the New Chat modal (so the user can name the conversation & pick an agent).
    pub open_new_chat_modal: bool,
    /// Open the New Group modal (so the user can name a group & pick multiple agents).
    pub open_new_group_modal: bool,
    pub dismiss_storage_card: bool,
    pub dismiss_mobile_card: bool,
    pub dismiss_offers_card: bool,
    pub open_mobile_connect: Option<&'static str>, // "iPhone" | "Android"
    /// Open the full Offers & Rewards page.
    pub open_offers: bool,
    /// Claim an offer directly from the sidebar claim card.
    pub claim_offer: Option<String>,
    /// Signed-out visitor pressed "Sign in to claim" on the sidebar card.
    pub sign_in_for_offers: bool,
    pub switch_space: Option<String>,
    pub create_space: Option<String>,
    /// User picked an agent in the Agents strip: show only its sessions.
    pub select_agent: Option<String>,
}

/// The agent that owns a DM conversation (first member, matching the rest of the app).
pub fn conv_agent_id(conv: &TeamConversation) -> Option<&str> {
    conv.member_ids.first().map(String::as_str)
}

/// Returns true when a conversation is a multi-agent group chat.
pub fn is_group_conv(conv: &TeamConversation) -> bool {
    conv.kind.eq_ignore_ascii_case("group") || conv.member_ids.len() > 1
}

#[derive(Debug, Default)]
pub struct SidebarState {
    pub search: String,
    /// "Groups" tab: list and create multi-agent group conversations.
    pub groups_tab: bool,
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
    dismissed_offers: bool,
    offers: &[PikpamOffer],
    claiming_offers: &HashMap<String, bool>,
    pikpam_signed_in: bool,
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
        .frame(egui::Frame::NONE.fill(if is_light_mode() { BG_SIDEBAR() } else { COWORK_SIDEBAR() }))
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

            // Primary Action: full-width "New Conversation" (or "New Group") card button.
            let new_btn_y = top_bar.max.y + 8.0;
            let new_btn_rect = Rect::from_min_size(pos2(full.min.x + 10.0, new_btn_y), vec2(full.width() - 20.0, 36.0));
            let new_btn_label = if state.groups_tab {
                "New Group"
            } else {
                "New Conversation"
            };
            let plus_tip = if state.groups_tab {
                "Create a named multi-agent group chat".to_string()
            } else {
                selected_agent
                    .map(|a| format!("Start a named conversation with {}", a.name))
                    .unwrap_or_else(|| "Start a named conversation".to_string())
            };
            let new_resp = ui.interact(new_btn_rect, Id::new("sb_new_chat"), Sense::click()).on_hover_text(plus_tip);
            ui.painter().rect_filled(
                new_btn_rect,
                CornerRadius::same(12),
                if new_resp.hovered() { COWORK_ACTIVE() } else { BG_CARD() },
            );
            ui.painter().rect_stroke(
                new_btn_rect,
                CornerRadius::same(12),
                Stroke::new(1.0, COWORK_CONTROL_BORDER()),
                egui::StrokeKind::Inside,
            );
            paint_plus(ui.painter(), pos2(new_btn_rect.min.x + 18.0, new_btn_rect.center().y), 12.0, TEXT_MUTED());
            ui.painter().text(
                pos2(new_btn_rect.min.x + 34.0, new_btn_rect.center().y),
                Align2::LEFT_CENTER,
                new_btn_label,
                medium_font(13.0),
                TEXT_PRIMARY(),
            );
            if new_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if new_resp.clicked() {
                if state.groups_tab {
                    action.open_new_group_modal = true;
                } else {
                    action.open_new_chat_modal = true;
                }
            }

            // Compact rounded-md Search bar beneath the primary button.
            let search_y = new_btn_rect.max.y + 8.0;
            let search_rect = Rect::from_min_size(pos2(full.min.x + 10.0, search_y), vec2(full.width() - 20.0, 32.0));
            ui.painter().rect_filled(search_rect, CornerRadius::same(10), BG_CARD());
            ui.painter().rect_stroke(search_rect, CornerRadius::same(10), Stroke::new(1.0, COWORK_CONTROL_BORDER()), egui::StrokeKind::Inside);
            paint_search(ui.painter(), pos2(search_rect.min.x + 15.0, search_rect.center().y), 12.0, TEXT_MUTED());

            let edit_rect = Rect::from_min_max(pos2(search_rect.min.x + 28.0, search_rect.min.y + 4.0), pos2(search_rect.max.x - 24.0, search_rect.max.y - 4.0));
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                ui.add(
                    TextEdit::singleline(&mut state.search)
                        .hint_text(egui::RichText::new("Search chats...").color(TEXT_FAINT()))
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

            // Filter tabs row: Agents / Groups + right sliders toggle.
            let group_total = conversations.iter().filter(|c| is_group_conv(c)).count();
            let groups_tab_label = if group_total > 0 {
                format!("Groups ({group_total})")
            } else {
                "Groups".to_string()
            };
            let tabs_y = search_rect.max.y + 10.0;
            let tabs_rect = Rect::from_min_size(pos2(full.min.x + 10.0, tabs_y), vec2(full.width() - 20.0, 26.0));
            let mut tx = tabs_rect.min.x + 2.0;
            for (is_groups, id_key, label) in [
                (false, "Agents", "Agents".to_string()),
                (true, "Groups", groups_tab_label),
            ] {
                let active = state.groups_tab == is_groups;
                let w = if is_groups {
                    (label.chars().count() as f32 * 6.8 + 22.0).max(66.0)
                } else {
                    58.0
                };
                let r = Rect::from_min_size(pos2(tx, tabs_rect.min.y), vec2(w, tabs_rect.height()));
                let resp = ui.interact(r, Id::new(("sb_tab", id_key)), Sense::click());
                if active {
                    ui.painter().rect_filled(r, CornerRadius::same(8), COWORK_ACTIVE());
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
                    state.groups_tab = is_groups;
                }
                tx += w + 6.0;
            }
            let sl_r = Rect::from_center_size(pos2(tabs_rect.max.x - 10.0, tabs_rect.center().y), vec2(22.0, 22.0));
            let sl_resp = ui
                .interact(sl_r, Id::new("sb_tab_toggle"), Sense::click())
                .on_hover_text(if state.groups_tab { "Show agent chats" } else { "Show group chats" });
            if sl_resp.hovered() {
                ui.painter().rect_filled(sl_r, CornerRadius::same(6), BG_CARD());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_sliders(ui.painter(), sl_r.center(), 12.0, if sl_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if sl_resp.clicked() {
                state.groups_tab = !state.groups_tab;
            }

            // Per-agent "needs you" counts for the agent strip badges (DM conversations).
            let mut agent_waiting: HashMap<&str, usize> = HashMap::new();
            for conv in conversations {
                if is_group_conv(conv) {
                    continue;
                }
                if let Some(aid) = conv_agent_id(conv) {
                    let cnt = open_request_counts.get(&conv.id).copied().unwrap_or(0);
                    if cnt > 0 {
                        *agent_waiting.entry(aid).or_default() += cnt;
                    }
                }
            }

            // Agents strip: pick one agent; the list below shows only its DM conversations.
            let strip_h = if !state.groups_tab && !agents.is_empty() { 70.0 } else { 0.0 };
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
                                        ui.painter().rect_filled(rect, CornerRadius::same(12), COWORK_ACTIVE());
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
                                    let name_font = if is_sel { bold_font(10.5) } else { regular_font(10.5) };
                                    let name_clip = truncate_sidebar_text(ui, &ag.name, name_font.clone(), rect.width() - 6.0);
                                    ui.painter().text(
                                        pos2(rect.center().x, rect.max.y - 10.0),
                                        Align2::CENTER_CENTER,
                                        name_clip,
                                        name_font,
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

            // Split conversations: DM conversations for the selected agent vs multi-agent Groups.
            let query = state.search.trim().to_ascii_lowercase();
            let mut needs_you = Vec::new();
            let mut regular = Vec::new();
            let mut group_convs: Vec<(&TeamConversation, Vec<&Teammate>, bool, bool)> = Vec::new();

            for conv in conversations {
                if is_group_conv(conv) {
                    let members: Vec<&Teammate> = conv
                        .member_ids
                        .iter()
                        .filter_map(|mid| agents.iter().find(|a| &a.id == mid))
                        .collect();
                    let title = if !conv.title.trim().is_empty() {
                        conv.title.as_str()
                    } else {
                        "Group chat"
                    };
                    let member_match = members
                        .iter()
                        .any(|m| m.name.to_ascii_lowercase().contains(&query));
                    if !query.is_empty() && !title.to_ascii_lowercase().contains(&query) && !member_match {
                        continue;
                    }
                    let req_cnt = open_request_counts.get(&conv.id).copied().unwrap_or(0);
                    let is_waiting = req_cnt > 0;
                    let is_busy = members.iter().any(|m| busy_agent_ids.contains(&m.id));
                    group_convs.push((conv, members, is_waiting, is_busy));
                    continue;
                }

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
                let req_cnt = open_request_counts
                    .get(&conv.id)
                    .copied()
                    .unwrap_or(0)
                    .max(conv.open_request_count.unwrap_or(0));
                let is_waiting = req_cnt > 0
                    || agent.is_some_and(|a| waiting_agent_ids.contains(&a.id));

                if is_waiting {
                    needs_you.push((conv, agent, req_cnt.max(1)));
                } else {
                    regular.push((conv, agent));
                }
            }

            // Bottom card reservation (exact geometry so cards NEVER clip).
            let show_storage = !dismissed_storage && disk.is_some_and(|d| d.percent >= 80.0);
            let show_offers = !dismissed_offers && !offers.is_empty();
            // The mobile promo shares the secondary slot with the storage
            // warning; active offer claim cards always stay visible.
            let show_mobile = !show_storage && !dismissed_mobile;
            let offers_card_h = 126.0;
            let storage_card_h = 122.0;
            let mobile_card_h = 164.0;
            let card_gap = 8.0;
            let mut bottom_card_h = 0.0;
            let mut card_count = 0;
            for card_h in [
                show_offers.then_some(offers_card_h),
                show_storage.then_some(storage_card_h),
                show_mobile.then_some(mobile_card_h),
            ]
            .into_iter()
            .flatten()
            {
                if card_count > 0 {
                    bottom_card_h += card_gap;
                }
                bottom_card_h += card_h;
                card_count += 1;
            }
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
                        if state.groups_tab {
                            // "Groups" tab: view & create multi-agent group conversations.
                            ui.horizontal(|ui| {
                                ui.add_space(14.0);
                                ui.label(egui::RichText::new("Groups").font(bold_font(11.5)).color(TEXT_MUTED()));
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    ui.add_space(12.0);
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("+ New Group")
                                                    .font(medium_font(10.5))
                                                    .color(crate::theme::ACCENT_BLUE()),
                                            )
                                            .frame(false),
                                        )
                                        .clicked()
                                    {
                                        action.open_new_group_modal = true;
                                    }
                                });
                            });
                            ui.add_space(4.0);
                            if group_convs.is_empty() {
                                ui.add_space(24.0);
                                ui.vertical_centered(|ui| {
                                    let empty_lbl = if query.is_empty() {
                                        "No group chats yet"
                                    } else {
                                        "No matching groups"
                                    };
                                    ui.label(egui::RichText::new(empty_lbl).font(regular_font(12.5)).color(TEXT_MUTED()));
                                    ui.add_space(6.0);
                                    if ui.button("+ Create Group").clicked() {
                                        action.open_new_group_modal = true;
                                    }
                                });
                            } else {
                                for (idx, (conv, members, is_waiting, is_busy)) in group_convs.into_iter().enumerate() {
                                    match group_conv_row(
                                        ui,
                                        conv,
                                        &members,
                                        active_conv_id == Some(conv.id.as_str()),
                                        is_waiting,
                                        is_busy,
                                        last_message_preview,
                                        time,
                                        idx as f64 * 0.7,
                                    ) {
                                        ConvRowAction::Select => action.select_conv_id = Some(conv.id.clone()),
                                        ConvRowAction::Delete => action.delete_conv_id = Some(conv.id.clone()),
                                        ConvRowAction::None => {}
                                    }
                                }
                            }
                        } else {
                        let had_other_sections = !needs_you.is_empty();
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
                                match conv_row(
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
                                    ConvRowAction::Select => action.select_conv_id = Some(conv.id.clone()),
                                    ConvRowAction::Delete => action.delete_conv_id = Some(conv.id.clone()),
                                    ConvRowAction::None => {}
                                }
                            }
                            ui.add_space(6.0);
                        }

                        if regular.is_empty() && !had_other_sections {
                            ui.add_space(28.0);
                            ui.vertical_centered(|ui| {
                                let empty_label = match selected_agent {
                                    Some(a) if query.is_empty() => format!("No chats with {} yet", a.name),
                                    Some(_) => "No matching chats".to_string(),
                                    None => "No conversations yet".to_string(),
                                };
                                ui.label(egui::RichText::new(empty_label).font(regular_font(12.5)).color(TEXT_MUTED()));
                                ui.add_space(6.0);
                                if ui.button("+ New Conversation").clicked() {
                                    action.open_new_chat_modal = true;
                                }
                            });
                        } else {
                            for (idx, (conv, agent)) in regular.into_iter().enumerate() {
                                let is_busy = agent.is_some_and(|a| busy_agent_ids.contains(&a.id));
                                match conv_row(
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
                                    ConvRowAction::Select => action.select_conv_id = Some(conv.id.clone()),
                                    ConvRowAction::Delete => action.delete_conv_id = Some(conv.id.clone()),
                                    ConvRowAction::None => {}
                                }
                            }
                        }
                        }
                    });
            });

            // Bottom smart cards stacked cleanly above the bottom edge with full padding.
            let mut stack_top = full.max.y - bottom_card_h - card_margin;
            if show_offers {
                let offer = &offers[0];
                let card_rect = Rect::from_min_max(
                    pos2(full.min.x + card_margin, stack_top),
                    pos2(full.max.x - card_margin, stack_top + offers_card_h),
                );
                let claiming = claiming_offers.get(&offer.id).copied().unwrap_or(false);
                render_sidebar_offer_card(
                    ui,
                    &mut action,
                    card_rect,
                    offer,
                    offers.len(),
                    claiming,
                    pikpam_signed_in,
                );
                stack_top += offers_card_h + card_gap;
            }
            if show_storage {
                if let Some(d) = disk {
                    let card_rect = Rect::from_min_max(
                        pos2(full.min.x + card_margin, stack_top),
                        pos2(full.max.x - card_margin, stack_top + storage_card_h),
                    );
                    ui.painter().rect_filled(card_rect, CornerRadius::same(12), BG_CARD());
                    ui.painter().rect_stroke(card_rect, CornerRadius::same(12), Stroke::new(1.0, COWORK_DIVIDER()), egui::StrokeKind::Inside);

                    // Dismiss button.
                    let xr = Rect::from_center_size(pos2(card_rect.max.x - 16.0, card_rect.min.y + 16.0), vec2(18.0, 18.0));
                    let xresp = ui.interact(xr, Id::new("storage_close"), Sense::click());
                    paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if xresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if xresp.clicked() {
                        action.dismiss_storage_card = true;
                    }

                    // Header title spans the top row safely left of the dismiss X button.
                    let title_left = card_rect.min.x + 12.0;
                    let title_max_w = (xr.min.x - 6.0 - title_left).max(24.0);
                    let title_text = truncate_sidebar_text(ui, "Storage almost full", bold_font(11.5), title_max_w);
                    ui.painter().text(
                        pos2(title_left, card_rect.min.y + 16.0),
                        Align2::LEFT_CENTER,
                        title_text,
                        bold_font(11.5),
                        TEXT_PRIMARY(),
                    );

                    // Gauge + usage detail row cleanly positioned between header and button.
                    let gauge_r = 17.5;
                    let gc = pos2(card_rect.min.x + 30.0, card_rect.min.y + 56.0);
                    ui.painter().circle_stroke(gc, gauge_r, Stroke::new(3.8, Color32::from_rgb(0x32, 0x32, 0x38)));
                    let sweep = (d.percent / 100.0).clamp(0.05, 1.0) * std::f32::consts::TAU;
                    let steps = 32;
                    let pts: Vec<Pos2> = (0..=steps)
                        .map(|i| {
                            let a = -std::f32::consts::FRAC_PI_2 + (i as f32 / steps as f32) * sweep;
                            pos2(gc.x + a.cos() * gauge_r, gc.y + a.sin() * gauge_r)
                        })
                        .collect();
                    for w in pts.windows(2) {
                        ui.painter().line_segment([w[0], w[1]], Stroke::new(3.8, ACCENT_AMBER()));
                    }
                    ui.painter().text(gc, Align2::CENTER_CENTER, format!("{}%", d.percent.round() as u32), bold_font(10.0), TEXT_PRIMARY());

                    let txt_rect = Rect::from_min_max(
                        pos2(card_rect.min.x + 56.0, card_rect.min.y + 36.0),
                        pos2(card_rect.max.x - 12.0, card_rect.max.y - 42.0),
                    );
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(txt_rect), |ui| {
                        ui.set_clip_rect(txt_rect);
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(format!("{:.1} / {:.1} GB used on this PC.", d.used_gb, d.total_gb))
                                    .font(regular_font(10.5))
                                    .color(TEXT_MUTED()),
                            )
                            .wrap(),
                        );
                    });

                    let btn_rect = Rect::from_min_max(pos2(card_rect.min.x + 12.0, card_rect.max.y - 36.0), pos2(card_rect.max.x - 12.0, card_rect.max.y - 10.0));
                    let bresp = ui.interact(btn_rect, Id::new("storage_free_btn"), Sense::click());
                    ui.painter().rect_filled(btn_rect, CornerRadius::same(8), if bresp.hovered() { Color32::from_rgb(0x2E, 0x2E, 0x34) } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(btn_rect, CornerRadius::same(8), Stroke::new(1.0, COWORK_DIVIDER()), egui::StrokeKind::Inside);
                    let btn_lbl = truncate_sidebar_text(ui, "Free up space", bold_font(11.5), (btn_rect.width() - 12.0).max(20.0));
                    ui.painter().text(btn_rect.center(), Align2::CENTER_CENTER, btn_lbl, bold_font(11.5), TEXT_PRIMARY());
                    if bresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if bresp.clicked() {
                        open_windows_storage_settings();
                    }
                    stack_top += storage_card_h + card_gap;
                }
            }
            if show_mobile {
                let card_rect = Rect::from_min_max(
                    pos2(full.min.x + card_margin, stack_top),
                    pos2(full.max.x - card_margin, full.max.y - card_margin),
                );
                ui.painter().rect_filled(card_rect, CornerRadius::same(12), BG_CARD());
                ui.painter().rect_stroke(card_rect, CornerRadius::same(12), Stroke::new(1.0, COWORK_DIVIDER()), egui::StrokeKind::Inside);

                let x_rect = Rect::from_center_size(pos2(card_rect.max.x - 16.0, card_rect.min.y + 16.0), vec2(18.0, 18.0));
                let x_resp = ui.interact(x_rect, Id::new("mobile_card_close"), Sense::click());
                paint_close(ui.painter(), x_rect.center(), 9.0, if x_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                if x_resp.clicked() {
                    action.dismiss_mobile_card = true;
                }

                let mascot_r = Rect::from_min_size(pos2(card_rect.min.x + 12.0, card_rect.min.y + 14.0), vec2(card_rect.width() - 24.0, 74.0));
                paint_mobile_promo_mascots(ui.ctx(), ui.painter(), mascot_r, time);

                let mobile_title = truncate_sidebar_text(
                    ui,
                    "Your agents, in your pocket",
                    bold_font(12.0),
                    (card_rect.width() - 20.0).max(40.0),
                );
                ui.painter().text(
                    pos2(card_rect.center().x, card_rect.max.y - 54.0),
                    Align2::CENTER_CENTER,
                    mobile_title,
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
                    ui.painter().rect_stroke(br, CornerRadius::same(8), Stroke::new(1.0, COWORK_DIVIDER()), egui::StrokeKind::Inside);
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

/// Shortens `text` with a trailing ellipsis so it fits `max_width` pixels at `font`.
fn truncate_sidebar_text(ui: &egui::Ui, text: &str, font: egui::FontId, max_width: f32) -> String {
    if max_width <= 0.0 {
        return String::new();
    }
    let measure = |s: &str| {
        ui.fonts(|fonts| {
            fonts
                .layout_no_wrap(s.to_string(), font.clone(), TEXT_PRIMARY())
                .size()
                .x
        })
    };
    if measure(text) <= max_width {
        return text.to_string();
    }
    let mut out = String::new();
    for ch in text.chars() {
        let mut candidate = out.clone();
        candidate.push(ch);
        candidate.push('…');
        if measure(&candidate) > max_width {
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        "…".to_string()
    } else {
        format!("{out}…")
    }
}

fn sidebar_offer_pill_button(
    ui: &mut egui::Ui,
    rect: Rect,
    id: Id,
    label: &str,
    primary: bool,
    enabled: bool,
) -> bool {
    let resp = ui.interact(rect, id, Sense::click());
    let hovered = enabled && resp.hovered();
    let (fill, text_col) = if !enabled {
        (BG_ELEVATED(), TEXT_MUTED())
    } else if primary {
        (
            if hovered { with_alpha(ACCENT_WHITE_BTN(), 232) } else { ACCENT_WHITE_BTN() },
            ACCENT_WHITE_BTN_TEXT(),
        )
    } else {
        (if hovered { BG_HOVER() } else { BG_ELEVATED() }, TEXT_PRIMARY())
    };
    ui.painter().rect_filled(rect, CornerRadius::same(8), fill);
    ui.painter().rect_stroke(
        rect,
        CornerRadius::same(8),
        Stroke::new(1.0, if primary && enabled { ACCENT_WHITE_BTN() } else { COWORK_DIVIDER() }),
        egui::StrokeKind::Inside,
    );
    let fitted = truncate_sidebar_text(ui, label, medium_font(10.5), (rect.width() - 10.0).max(8.0));
    ui.painter()
        .text(rect.center(), Align2::CENTER_CENTER, fitted, medium_font(10.5), text_col);
    if hovered {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    enabled && resp.clicked()
}

/// Bottom sidebar claim card for the first active offer posted from the
/// Pikpam admin console. Mirrors the mobile promo card: dismissible, shows the
/// offer summary, and can claim or open the full Offers & Rewards page.
#[allow(clippy::too_many_arguments)]
fn render_sidebar_offer_card(
    ui: &mut egui::Ui,
    action: &mut SidebarAction,
    card_rect: Rect,
    offer: &PikpamOffer,
    offer_count: usize,
    claiming: bool,
    signed_in: bool,
) {
    ui.painter()
        .rect_filled(card_rect, CornerRadius::same(12), BG_CARD());
    ui.painter().rect_stroke(
        card_rect,
        CornerRadius::same(12),
        Stroke::new(1.0, COWORK_DIVIDER()),
        egui::StrokeKind::Inside,
    );

    // Dismiss button.
    let x_rect = Rect::from_center_size(
        pos2(card_rect.max.x - 16.0, card_rect.min.y + 16.0),
        vec2(18.0, 18.0),
    );
    let x_resp = ui.interact(x_rect, Id::new("offers_card_close"), Sense::click());
    paint_close(
        ui.painter(),
        x_rect.center(),
        9.0,
        if x_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
    );
    if x_resp.clicked() {
        action.dismiss_offers_card = true;
    }
    if x_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }

    let inner_left = card_rect.min.x + 12.0;
    let inner_right = card_rect.max.x - 12.0;
    let inner_w = (inner_right - inner_left).max(60.0);

    // Badge pill.
    let badge = offer
        .badge
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Offer");
    let badge_label = truncate_sidebar_text(ui, badge, medium_font(9.5), (inner_w - 20.0).max(20.0));
    let badge_w = ui
        .fonts(|fonts| {
            fonts
                .layout_no_wrap(badge_label.clone(), medium_font(9.5), TEXT_PRIMARY())
                .size()
                .x
        })
        + 14.0;
    let pill_rect = Rect::from_min_size(
        pos2(inner_left, card_rect.min.y + 11.0),
        vec2(badge_w.min((inner_w - 20.0).max(24.0)), 17.0),
    );
    ui.painter()
        .rect_filled(pill_rect, CornerRadius::same(8), with_alpha(ACCENT_AMBER(), 30));
    ui.painter().text(
        pill_rect.center(),
        Align2::CENTER_CENTER,
        badge_label,
        medium_font(9.5),
        ACCENT_AMBER(),
    );

    // Offer title.
    let title = truncate_sidebar_text(ui, offer.title.trim(), bold_font(13.0), inner_w);
    let title_text = if title.is_empty() { "Offer" } else { title.as_str() };
    ui.painter().text(
        pos2(inner_left, card_rect.min.y + 42.0),
        Align2::LEFT_CENTER,
        title_text,
        bold_font(13.0),
        TEXT_PRIMARY(),
    );

    // Reward + description line.
    let meta_y = card_rect.min.y + 61.0;
    let mut meta_x = inner_left;
    if offer.reward_credits > 0.0 {
        let reward = format!("+{} credits", crate::ui::offers::format_offer_credits(offer.reward_credits));
        let reward_w = ui
            .fonts(|fonts| {
                fonts
                    .layout_no_wrap(reward.clone(), medium_font(10.5), TEXT_PRIMARY())
                    .size()
                    .x
            });
        ui.painter()
            .text(pos2(meta_x, meta_y), Align2::LEFT_CENTER, &reward, medium_font(10.5), ACCENT_GREEN());
        meta_x += reward_w + 8.0;
    }
    let description = offer.description.trim();
    let desc_avail = inner_right - meta_x;
    if !description.is_empty() && desc_avail > 16.0 {
        let desc = truncate_sidebar_text(ui, description, regular_font(10.5), desc_avail);
        ui.painter().text(
            pos2(meta_x, meta_y),
            Align2::LEFT_CENTER,
            desc,
            regular_font(10.5),
            TEXT_SECONDARY(),
        );
    }

    // Action row.
    let btn_y = card_rect.max.y - 37.0;
    let btn_h = 26.0;
    let gap = 8.0;
    let view_w = if offer_count > 1 { 68.0 } else { 54.0 };
    let primary_w = (inner_w - view_w - gap).clamp(72.0, 168.0);
    let primary_rect = Rect::from_min_size(pos2(inner_left, btn_y), vec2(primary_w, btn_h));
    let view_rect = Rect::from_min_size(pos2(inner_right - view_w, btn_y), vec2(view_w, btn_h));

    if claiming {
        sidebar_offer_pill_button(ui, primary_rect, Id::new("offers_card_claim"), "Claiming…", true, false);
    } else if offer.can_claim && signed_in && !offer.requires_sign_in {
        let cta = offer
            .cta_label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Claim offer");
        if sidebar_offer_pill_button(ui, primary_rect, Id::new("offers_card_claim"), cta, true, true) {
            action.claim_offer = Some(offer.id.clone());
        }
    } else if offer.can_claim || offer.requires_sign_in {
        if sidebar_offer_pill_button(
            ui,
            primary_rect,
            Id::new("offers_card_signin"),
            "Sign in to claim",
            true,
            true,
        ) {
            action.sign_in_for_offers = true;
        }
    } else {
        let (label, color) = match offer.claim_state.as_str() {
            "claimed" => ("Claimed", ACCENT_GREEN()),
            "sold_out" => ("Sold out", ACCENT_AMBER()),
            "upcoming" => ("Coming soon", ACCENT_BLUE()),
            "ended" => ("Ended", TEXT_MUTED()),
            _ => ("Unavailable", TEXT_MUTED()),
        };
        ui.painter().text(
            pos2(primary_rect.min.x + 2.0, primary_rect.center().y),
            Align2::LEFT_CENTER,
            label,
            medium_font(10.5),
            color,
        );
    }

    let view_label = if offer_count > 1 { format!("View ({offer_count})") } else { "View".to_string() };
    if sidebar_offer_pill_button(
        ui,
        view_rect,
        Id::new("offers_card_view"),
        &view_label,
        false,
        true,
    ) {
        action.open_offers = true;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ConvRowAction {
    None,
    Select,
    Delete,
}

#[allow(clippy::too_many_arguments)]
fn group_conv_row(
    ui: &mut egui::Ui,
    conv: &TeamConversation,
    members: &[&Teammate],
    selected: bool,
    waiting: bool,
    busy: bool,
    last_message_preview: &HashMap<String, (String, String)>,
    time: f64,
    phase: f64,
) -> ConvRowAction {
    let w = ui.available_width() - 16.0;
    ui.horizontal(|ui| {
        ui.add_space(8.0);
        let (rect, resp) = ui.allocate_exact_size(vec2(w, 58.0), Sense::click());
        let xr = Rect::from_center_size(pos2(rect.max.x - 14.0, rect.max.y - 16.0), vec2(20.0, 20.0));
        let xresp = ui
            .interact(xr, Id::new(("del_group_conv", &conv.id)), Sense::click())
            .on_hover_text("Delete session");
        let row_hot = resp.hovered() || xresp.hovered() || selected;
        let bg = if selected {
            COWORK_ACTIVE()
        } else if row_hot {
            BG_CARD()
        } else {
            Color32::TRANSPARENT
        };
        ui.painter().rect_filled(rect, CornerRadius::same(12), bg);
        if resp.hovered() || xresp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }

        // Stacked cluster of up to 2-3 member avatars.
        let expr = if busy {
            AvatarExpression::Thinking
        } else {
            AvatarExpression::Idle
        };
        if members.is_empty() {
            let av_rect = Rect::from_center_size(pos2(rect.min.x + 26.0, rect.center().y), vec2(32.0, 32.0));
            paint_agent_avatar(ui.ctx(), ui.painter(), av_rect, None, expr, time, phase);
        } else if members.len() == 1 {
            let av_rect = Rect::from_center_size(pos2(rect.min.x + 26.0, rect.center().y), vec2(32.0, 32.0));
            paint_agent_avatar(ui.ctx(), ui.painter(), av_rect, Some(members[0]), expr, time, phase);
        } else {
            let a1 = Rect::from_center_size(pos2(rect.min.x + 20.0, rect.center().y - 5.0), vec2(24.0, 24.0));
            let a2 = Rect::from_center_size(pos2(rect.min.x + 32.0, rect.center().y + 6.0), vec2(24.0, 24.0));
            paint_agent_avatar(ui.ctx(), ui.painter(), a1, Some(members[0]), expr, time, phase);
            paint_agent_avatar(ui.ctx(), ui.painter(), a2, Some(members[1]), expr, time, phase + 0.5);
        }

        if waiting {
            let bc = pos2(rect.min.x + 40.0, rect.max.y - 12.0);
            ui.painter().circle_filled(bc, 6.5, ACCENT_AMBER());
            ui.painter().text(bc, Align2::CENTER_CENTER, "?", bold_font(9.0), Color32::from_rgb(0x18, 0x18, 0x1B));
        }

        let title = if !conv.title.trim().is_empty() {
            conv.title.as_str()
        } else {
            "Group chat"
        };
        let _ = resp.clone().on_hover_text(title);
        let member_count = conv.member_ids.len().max(members.len());
        let (preview, ts) = last_message_preview
            .get(&conv.id)
            .cloned()
            .unwrap_or_else(|| {
                let p = if members.is_empty() {
                    format!("{member_count} members")
                } else {
                    let names: Vec<&str> = members.iter().take(3).map(|m| m.name.as_str()).collect();
                    if members.len() > 3 {
                        format!("{} +{}", names.join(", "), members.len() - 3)
                    } else {
                        names.join(", ")
                    }
                };
                let t = format_short_time(&conv.updated_at);
                (p, t)
            });

        let text_x = rect.min.x + 52.0;
        let ts_w = if waiting {
            24.0
        } else if !ts.is_empty() {
            ui.painter()
                .layout_no_wrap(ts.clone(), mono_font(10.5), COWORK_MUTED())
                .size()
                .x
                + 16.0
        } else {
            10.0
        };
        let title_max_x = (rect.max.x - ts_w).max(text_x + 24.0);
        let title_clip = fit_single_line_text(
            ui.painter(),
            title,
            bold_font(12.5),
            (title_max_x - text_x).max(20.0),
        );
        ui.painter()
            .with_clip_rect(Rect::from_min_max(
                pos2(text_x, rect.min.y),
                pos2(title_max_x, rect.max.y),
            ))
            .text(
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
                mono_font(10.5),
                COWORK_MUTED(),
            );
        }

        let prev_clean = strip_preview_markdown(&preview);
        let prev_max_x = (if row_hot { xr.min.x - 6.0 } else { rect.max.x - 10.0 }).max(text_x + 24.0);
        let prev_clip = fit_single_line_text(
            ui.painter(),
            &prev_clean,
            regular_font(11.2),
            (prev_max_x - text_x).max(20.0),
        );
        ui.painter()
            .with_clip_rect(Rect::from_min_max(
                pos2(text_x, rect.min.y),
                pos2(prev_max_x, rect.max.y),
            ))
            .text(
                pos2(text_x, rect.min.y + 38.0),
                Align2::LEFT_CENTER,
                prev_clip,
                regular_font(11.2),
                if waiting { ACCENT_AMBER() } else { TEXT_MUTED() },
            );

        if row_hot {
            if xresp.hovered() {
                ui.painter().circle_filled(xr.center(), 9.0, with_alpha(ACCENT_RED(), 36));
            }
            paint_close(
                ui.painter(),
                xr.center(),
                8.0,
                if xresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() },
            );
        }

        if xresp.clicked() {
            ConvRowAction::Delete
        } else if resp.clicked() {
            ConvRowAction::Select
        } else {
            ConvRowAction::None
        }
    })
    .inner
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
) -> ConvRowAction {
    let w = ui.available_width() - 16.0;
    ui.horizontal(|ui| {
        ui.add_space(8.0);
        let (rect, resp) = ui.allocate_exact_size(vec2(w, 56.0), Sense::click());
        let xr = Rect::from_center_size(pos2(rect.max.x - 14.0, rect.max.y - 16.0), vec2(20.0, 20.0));
        let xresp = ui
            .interact(xr, Id::new(("del_conv", &conv.id)), Sense::click())
            .on_hover_text("Delete session");
        let row_hot = resp.hovered() || xresp.hovered() || selected;
        let bg = if selected {
            COWORK_ACTIVE()
        } else if row_hot {
            BG_CARD()
        } else {
            Color32::TRANSPARENT
        };
        ui.painter().rect_filled(rect, CornerRadius::same(12), bg);
        if resp.hovered() || xresp.hovered() {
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
        let _ = resp.clone().on_hover_text(title);
        let (preview, ts) = last_message_preview
            .get(&conv.id)
            .cloned()
            .unwrap_or_else(|| {
                let p = if let Some(req_title) = conv
                    .open_request_title
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    req_title.to_string()
                } else if waiting {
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
        let ts_w = if waiting {
            70.0
        } else if !ts.is_empty() {
            ui.painter()
                .layout_no_wrap(ts.clone(), mono_font(10.5), COWORK_MUTED())
                .size()
                .x
                + 16.0
        } else {
            10.0
        };
        let title_max_x = (rect.max.x - ts_w).max(text_x + 24.0);
        let title_clip = fit_single_line_text(
            ui.painter(),
            title,
            bold_font(12.5),
            (title_max_x - text_x).max(20.0),
        );
        ui.painter()
            .with_clip_rect(Rect::from_min_max(
                pos2(text_x, rect.min.y),
                pos2(title_max_x, rect.max.y),
            ))
            .text(
                pos2(text_x, rect.min.y + 19.0),
                Align2::LEFT_CENTER,
                title_clip,
                bold_font(12.5),
                TEXT_PRIMARY(),
            );

        if waiting {
            let pill = Rect::from_min_size(
                pos2(rect.max.x - 66.0, rect.min.y + 10.0),
                vec2(58.0, 18.0),
            );
            ui.painter().rect_filled(pill, CornerRadius::same(6), with_alpha(ACCENT_AMBER(), 34));
            ui.painter().rect_stroke(
                pill,
                CornerRadius::same(6),
                Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 75)),
                egui::StrokeKind::Inside,
            );
            ui.painter().text(
                pill.center(),
                Align2::CENTER_CENTER,
                "? Answer",
                bold_font(10.0),
                ACCENT_AMBER(),
            );
        } else if !ts.is_empty() {
            ui.painter().text(
                pos2(rect.max.x - 10.0, rect.min.y + 19.0),
                Align2::RIGHT_CENTER,
                &ts,
                mono_font(10.5),
                COWORK_MUTED(),
            );
        }

        let prev_clean = strip_preview_markdown(&preview);
        let prev_max_x = (if row_hot { xr.min.x - 6.0 } else { rect.max.x - 10.0 }).max(text_x + 24.0);
        let prev_clip = fit_single_line_text(
            ui.painter(),
            &prev_clean,
            regular_font(11.5),
            (prev_max_x - text_x).max(20.0),
        );
        ui.painter()
            .with_clip_rect(Rect::from_min_max(
                pos2(text_x, rect.min.y),
                pos2(prev_max_x, rect.max.y),
            ))
            .text(
                pos2(text_x, rect.min.y + 37.0),
                Align2::LEFT_CENTER,
                prev_clip,
                regular_font(11.5),
                if waiting { ACCENT_AMBER() } else { TEXT_MUTED() },
            );

        if row_hot {
            if xresp.hovered() {
                ui.painter().circle_filled(xr.center(), 9.0, with_alpha(ACCENT_RED(), 36));
            }
            paint_close(
                ui.painter(),
                xr.center(),
                8.0,
                if xresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() },
            );
        }

        if xresp.clicked() {
            ConvRowAction::Delete
        } else if resp.clicked() {
            ConvRowAction::Select
        } else {
            ConvRowAction::None
        }
    })
    .inner
}

fn strip_preview_markdown(raw: &str) -> String {
    let cleaned = raw
        .replace(['\r', '\n'], " ")
        .replace("**", "")
        .replace("__", "")
        .replace('`', "")
        .replace("...", "…");
    let trimmed = cleaned.trim().trim_start_matches(['#', '-', '•', '*']).trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut prev_space = false;
    for ch in trimmed.chars() {
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out
}

fn fit_single_line_text(
    painter: &egui::Painter,
    text: &str,
    font: egui::FontId,
    max_width: f32,
) -> String {
    if text.is_empty() || max_width <= 4.0 {
        return String::new();
    }
    if painter
        .layout_no_wrap(text.to_string(), font.clone(), Color32::WHITE)
        .size()
        .x
        <= max_width
    {
        return text.to_string();
    }
    let budget = (max_width - 2.0).max(1.0);
    let chars: Vec<char> = text.chars().collect();
    let mut lo = 0usize;
    let mut hi = chars.len();
    while lo < hi {
        let mid = (lo + hi + 1) / 2;
        let candidate: String = chars[..mid].iter().collect::<String>() + "…";
        let w = painter
            .layout_no_wrap(candidate, font.clone(), Color32::WHITE)
            .size()
            .x;
        if w <= budget {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    if lo == 0 {
        "…".to_string()
    } else {
        let mut s: String = chars[..lo].iter().collect();
        while s.ends_with(' ') {
            s.pop();
        }
        s.push('…');
        s
    }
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

    fn conv(kind: &str, members: &[&str], title: &str) -> TeamConversation {
        TeamConversation {
            id: "c1".into(),
            kind: kind.into(),
            title: title.into(),
            member_ids: members.iter().map(|s| s.to_string()).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn classifies_group_conversations_cleanly() {
        assert!(is_group_conv(&conv("group", &["a1", "a2"], "Product War Room")));
        assert!(is_group_conv(&conv("group", &["a1"], "Solo Group")));
        assert!(is_group_conv(&conv("dm", &["a1", "a2"], "Two Members")));
        assert!(!is_group_conv(&conv("dm", &["a1"], "Direct Chat")));
        assert_eq!(
            strip_preview_markdown("**Laptop DESKTOP-UQTR6MC**\n- C: drive"),
            "Laptop DESKTOP-UQTR6MC - C: drive"
        );
    }

    #[test]
    fn clicking_new_conversation_button_opens_named_chat_modal() {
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
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, true,
                &[], &HashMap::new(), false, 0.0,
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
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, true,
                &[], &HashMap::new(), false, 0.016,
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
                &activities, &open_reqs, &previews, &spaces, None, None, true, true, true,
                &[], &HashMap::new(), false, 0.032,
            );
        });
        assert!(captured.open_new_chat_modal);
        assert!(!captured.open_new_group_modal);
    }
}
