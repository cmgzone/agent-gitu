use crate::models::{
    AgentComputerStatus, ConnectedAppsResponse, ModelsCatalogResponse, TeamArtifact,
    TeamConversation, TeamFolder, TeamMessage, TeamProgress, TeamRequest, TeamThread, TeamWorkItem,
    Teammate,
};
use crate::theme::{
    bold_font, highlight_text_bg, medium_font, mono_font, paint_curved_canvas, paint_curved_surface,
    paint_status_pill, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_AGENT_BUBBLE, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BG_RAIL, BG_SIDEBAR, BORDER_AGENT_BUBBLE, BORDER_HAIRLINE,
    BORDER_STRONG, BORDER_SUBTLE, SHELL_GUTTER, TABBAR_HEIGHT, TEXT_FAINT, TEXT_MUTED,
    TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::a2ui::{
    doc_badge_for_name, format_bytes_short, parse_cowork_rich_blocks, show_image_preview_card,
    show_rich_block, A2uiRuntimeState, PreviewAction,
};
use crate::ui::computer::{show_computer_panel, ComputerPanelAction, ComputerPanelState};
use crate::ui::cowork_cards::{show_cowork_request_card, CardAction, CardInteractionState};
use crate::ui::icons::{
    paint_check, paint_chevron_down, paint_close, paint_copy, paint_inspector_toggle, paint_mic,
    paint_monitor, paint_plus, paint_retry, paint_send_arrow, paint_sidebar_toggle, paint_sparkle,
    paint_stop_square, paint_trash, paint_waveform,
};
use crate::ui::markdown::{
    measure_markdown_width, render_rich_markdown, strip_protocol_noise, MarkdownStyle,
};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::voice::{show_voice_stage, VoiceAction, VoiceState};
use crate::ui::AvatarExpression;
use base64::Engine as _;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit, TextureHandle,
};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

#[derive(Default)]
pub struct ChatState {
    pub composer_text: String,
    pub model_picker_open: bool,
    pub inspector_open: bool,
    pub attachments: Vec<PathBuf>,
    pub selected_effort: String,
    pub show_reasoning: bool,
    pub new_thread_open: bool,
    pub new_thread_title: String,
    pub a2ui: A2uiRuntimeState,
    pub cards: CardInteractionState,
    pub copied_hint: Option<(String, f64)>,
    pub expanded_system_ids: HashSet<String>,
    pub image_textures: HashMap<String, (TextureHandle, [usize; 2])>,
    pub image_loading: HashSet<String>,
    pub image_failed: HashSet<String>,
    pub lightbox: Option<(String, String)>,       // (url, title)
    pub snippet_modal: Option<(String, String)>,  // (title, content)
}

impl ChatState {
    pub fn new() -> Self {
        Self {
            selected_effort: "Medium".to_string(),
            ..Default::default()
        }
    }
}

#[derive(Debug, Default)]
pub struct ChatAction {
    pub toggle_sidebar: bool,
    pub select_thread_id: Option<String>,
    pub create_thread: Option<String>,
    pub open_new_chat: bool,
    pub send_message: Option<(String, Vec<(String, String, String)>)>,
    pub stop_generation: bool,
    pub card_action: Option<CardAction>,
    pub computer_action: Option<ComputerPanelAction>,
    pub retry_message: Option<(String, i64)>, // (msg_id, attempt)
    pub delete_message: Option<String>,
    pub open_coding_run: Option<String>,
    pub open_edit_agent: Option<String>,
    pub add_folder: Option<String>,
    pub remove_folder: Option<String>,
    pub open_artifact: Option<String>,
    pub open_url: Option<String>,
    pub open_html_preview: Option<(String, String)>, // (title, html)
    pub fetch_image_urls: Vec<String>,
    pub save_model: Option<(String, String)>,
    pub toggle_dictation: bool,
    pub toggle_voice_mode: bool,
    pub voice_action: Option<VoiceAction>,
}

fn encode_attachments(paths: &[PathBuf]) -> Vec<(String, String, String)> {
    const MAX_BYTES: u64 = 8 * 1024 * 1024;
    let mut out = Vec::new();
    for p in paths {
        let Ok(meta) = std::fs::metadata(p) else { continue };
        if meta.len() > MAX_BYTES {
            continue;
        }
        let Ok(bytes) = std::fs::read(p) else { continue };
        let name = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment")
            .to_string();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "pdf" => "application/pdf",
            "json" => "application/json",
            "txt" | "md" | "rs" | "ts" | "tsx" | "js" | "py" | "toml" => "text/plain",
            _ => "application/octet-stream",
        }
        .to_string();
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        out.push((name, mime.clone(), format!("data:{mime};base64,{b64}")));
    }
    out
}

/// Open request cards the user has not acted on yet.
/// App-connection cards stay visible until the server settles or hides them:
/// the workspace-wide connected-app list has no teammate assignments, so an
/// account connected elsewhere must not drop this teammate's card.
fn visible_request_cards<'a>(
    requests: &'a [TeamRequest],
    dismissed_request_ids: &HashSet<String>,
) -> Vec<&'a TeamRequest> {
    requests
        .iter()
        .filter(|r| r.is_open() && !dismissed_request_ids.contains(&r.id))
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub fn show_chat(
    ctx: &egui::Context,
    state: &mut ChatState,
    computer_state: &mut ComputerPanelState,
    voice_state: &mut VoiceState,
    agent_computers: &HashMap<String, AgentComputerStatus>,
    server_url: &str,
    sidebar_open: bool,
    conversations: &[TeamConversation],
    agents: &[Teammate],
    active_conv_id: Option<&str>,
    threads: &[TeamThread],
    active_thread_id: &str,
    messages: &[TeamMessage],
    requests: &[TeamRequest],
    progresses: &[TeamProgress],
    work_history: &[TeamWorkItem],
    folders: &[TeamFolder],
    artifacts: &[TeamArtifact],
    busy: bool,
    models: Option<&ModelsCatalogResponse>,
    connected_apps: Option<&ConnectedAppsResponse>,
    pending_auth_links: &HashMap<String, String>,
    dismissed_request_ids: &HashSet<String>,
    ssh_fingerprints: &HashMap<String, (String, Result<String, String>)>,
    time: f64,
) -> ChatAction {
    let mut action = ChatAction::default();

    let active_conv = active_conv_id.and_then(|id| conversations.iter().find(|c| c.id == id));
    let active_agent = active_conv
        .and_then(|c| c.member_ids.first())
        .and_then(|aid| agents.iter().find(|a| &a.id == aid))
        .or_else(|| agents.first());
    let agent_name = active_agent.map(|a| a.name.as_str()).unwrap_or("Assistant");

    // Keep docked computer panel synced with active agent if it switches.
    if computer_state.open && !computer_state.expanded {
        if let Some(a) = active_agent {
            if computer_state.agent_id.as_deref() != Some(a.id.as_str()) {
                computer_state.agent_id = Some(a.id.clone());
                computer_state.last_fetch_at = 0.0;
                computer_state.last_error = None;
                computer_state.consecutive_errors = 0;
                computer_state.in_flight = false;
            }
        }
    }

    let active_comp_status = active_agent.and_then(|a| agent_computers.get(&a.id));
    let comp_running = active_comp_status.is_some_and(|s| s.state.eq_ignore_ascii_case("running"));
    let comp_handoff = active_comp_status.is_some_and(|s| s.handoff.is_some());

    // Hide any request card once used/answered/dismissed.
    let visible_reqs = visible_request_cards(requests, dismissed_request_ids);
    let open_req_count = visible_reqs.len();
    let mut model_btn_anchor = pos2(80.0, 620.0);
    let mut model_btn_rect = Rect::NOTHING;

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

            let comp_docked = computer_state.open && !computer_state.expanded;
            let right_panel_w = if comp_docked {
                380.0_f32.min((full.width() * 0.42).max(290.0))
            } else if state.inspector_open {
                276.0
            } else {
                0.0
            };
            let right_gap = if right_panel_w > 0.0 { SHELL_GUTTER } else { 0.0 };
            let canvas_rect = Rect::from_min_max(full.min, pos2(full.max.x - right_panel_w - right_gap, full.max.y));
            let right_panel_rect = Rect::from_min_max(pos2(full.max.x - right_panel_w, full.min.y), full.max);

            // Signature curved #0C0C0D workspace frame (24px radius, 1px #27272A border).
            paint_curved_canvas(ui.painter(), canvas_rect);

            let tab_rect = Rect::from_min_max(canvas_rect.min, pos2(canvas_rect.max.x, canvas_rect.min.y + TABBAR_HEIGHT + 4.0));
            let thread_bar_h = if active_conv_id.is_some() && !threads.is_empty() { 30.0 } else { 0.0 };
            let body_top = tab_rect.max.y;
            let chat_col = Rect::from_min_max(pos2(canvas_rect.min.x + 2.0, body_top), pos2(canvas_rect.max.x - 2.0, canvas_rect.max.y - 2.0));
            let thread_rect = Rect::from_min_max(chat_col.min, pos2(chat_col.max.x, chat_col.min.y + thread_bar_h));
            let voice_h = voice_state.stage_height();
            let composer_col_w = (chat_col.width() - 48.0).clamp(260.0, 780.0);
            let chat_text_width = (composer_col_w - 32.0).max(160.0);
            let chat_rows = crate::ui::wrapped_text_rows(ctx, &state.composer_text, chat_text_width).clamp(1, 8);
            let pill_h = 56.0 + chat_rows as f32 * 20.0;
            let composer_h = pill_h + 30.0
                + if state.attachments.is_empty() { 0.0 } else { 30.0 }
                + if voice_h > 0.0 { voice_h + 8.0 } else { 0.0 };
            model_btn_anchor = pos2(chat_col.center().x - composer_col_w * 0.5 + 48.0, chat_col.max.y - 60.0);
            let composer_rect = Rect::from_min_max(pos2(chat_col.min.x, chat_col.max.y - composer_h), chat_col.max);
            let timeline_rect = Rect::from_min_max(pos2(chat_col.min.x, thread_rect.max.y), pos2(chat_col.max.x, composer_rect.min.y));

            // 1. Minimalist Top Breadcrumb Header (matching design spec).
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(tab_rect.shrink2(vec2(16.0, 0.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;

                    if !sidebar_open {
                        let (sr, sresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                        if sresp.hovered() {
                            ui.painter().rect_filled(sr, CornerRadius::same(6), BG_CARD());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_sidebar_toggle(ui.painter(), sr.center(), 14.0, if sresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if sresp.on_hover_text("Open sidebar").clicked() {
                            action.toggle_sidebar = true;
                        }
                    }

                    let conv_title = active_conv
                        .map(|c| c.title.trim())
                        .filter(|s| !s.is_empty())
                        .unwrap_or("New conversation");
                    ui.label(egui::RichText::new(agent_name).font(regular_font(13.0)).color(TEXT_MUTED()));
                    ui.label(egui::RichText::new("/").font(regular_font(13.0)).color(TEXT_FAINT()));
                    let max_tc = ((tab_rect.width() - 320.0) / 7.2).clamp(14.0, 44.0) as usize;
                    let clip_t: String = if conv_title.chars().count() > max_tc {
                        format!("{}…", conv_title.chars().take(max_tc.saturating_sub(1)).collect::<String>())
                    } else {
                        conv_title.to_string()
                    };
                    ui.label(egui::RichText::new(clip_t).font(medium_font(13.0)).color(TEXT_PRIMARY()));
                    if busy {
                        ui.add_space(4.0);
                        paint_status_pill(ui, "Working", ACCENT_GREEN());
                    }

                    // Right side: New session + Inspector + Computer button.
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.spacing_mut().item_spacing.x = 6.0;
                        let (ir, iresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                        if iresp.hovered() || (state.inspector_open && !comp_docked) {
                            ui.painter().rect_filled(ir, CornerRadius::same(6), if state.inspector_open && !comp_docked { BG_ELEVATED() } else { BG_CARD() });
                        }
                        paint_inspector_toggle(ui.painter(), ir.center(), 14.0, if state.inspector_open && !comp_docked || iresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if iresp.on_hover_text("Toggle agent inspector").clicked() {
                            state.inspector_open = !state.inspector_open;
                            if state.inspector_open && comp_docked {
                                computer_state.open = false;
                            }
                        }

                        // Computer / Live Screen toggle button
                        let (cr, cresp) = ui.allocate_exact_size(vec2(106.0, 28.0), Sense::click());
                        let comp_bg = if computer_state.open {
                            BG_ELEVATED()
                        } else if cresp.hovered() {
                            BG_HOVER()
                        } else {
                            BG_CARD()
                        };
                        let comp_border = if computer_state.open {
                            BORDER_STRONG()
                        } else if comp_handoff {
                            with_alpha(ACCENT_AMBER(), 130)
                        } else if cresp.hovered() {
                            BORDER_STRONG()
                        } else {
                            BORDER_SUBTLE()
                        };
                        ui.painter().rect_filled(cr, CornerRadius::same(10), comp_bg);
                        ui.painter().rect_stroke(cr, CornerRadius::same(10), Stroke::new(1.0, comp_border), StrokeKind::Inside);
                        paint_monitor(ui.painter(), pos2(cr.min.x + 15.0, cr.center().y), 13.0, if computer_state.open || comp_running { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                        ui.painter().text(
                            pos2(cr.min.x + 28.0, cr.center().y),
                            Align2::LEFT_CENTER,
                            "Computer",
                            medium_font(11.5),
                            if computer_state.open { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                        );
                        if comp_handoff || comp_running {
                            let dot_c = if comp_handoff { ACCENT_AMBER() } else { ACCENT_GREEN() };
                            ui.painter().circle_filled(pos2(cr.max.x - 10.0, cr.center().y), 3.0, dot_c);
                        }
                        if cresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if cresp.on_hover_text(format!("Open {agent_name}'s live computer")).clicked() {
                            computer_state.open = !computer_state.open;
                            computer_state.agent_id = active_agent.map(|a| a.id.clone());
                            if computer_state.open {
                                computer_state.expanded = false;
                                computer_state.last_fetch_at = 0.0;
                                state.inspector_open = false;
                            }
                        }

                        let (pr, presp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                        if presp.hovered() {
                            ui.painter().rect_filled(pr, CornerRadius::same(6), BG_CARD());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_plus(ui.painter(), pr.center(), 12.0, if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if presp.on_hover_text(format!("New session with {agent_name}")).clicked() {
                            action.open_new_chat = true;
                        }
                    });
                });
            });

            // 1b. Optional Sub-Threads Strip.
            if thread_bar_h > 0.0 {
                ui.painter().line_segment(
                    [pos2(thread_rect.min.x, thread_rect.max.y - 0.5), pos2(thread_rect.max.x, thread_rect.max.y - 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(thread_rect), |ui| {
                    ui.horizontal_centered(|ui| {
                        ui.add_space(16.0);
                        let main_sel = active_thread_id == "main" || active_thread_id.is_empty();
                        if ui.selectable_label(main_sel, egui::RichText::new("Main").font(regular_font(11.0))).clicked() {
                            action.select_thread_id = Some("main".to_string());
                        }
                        for th in threads {
                            let sel = active_thread_id == th.id;
                            let lbl = if th.title.trim().is_empty() { "Thread" } else { th.title.as_str() };
                            if ui.selectable_label(sel, egui::RichText::new(lbl).font(regular_font(11.0))).clicked() {
                                action.select_thread_id = Some(th.id.clone());
                            }
                        }
                        if ui.add(egui::Button::new(egui::RichText::new("+ Thread").font(regular_font(10.5)).color(ACCENT_BLUE())).frame(false)).clicked() {
                            state.new_thread_open = true;
                        }
                    });
                });
            }
            if state.new_thread_open {
                egui::Window::new("New Sub-Thread")
                    .collapsible(false)
                    .resizable(false)
                    .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
                    .show(ctx, |ui| {
                        ui.add(TextEdit::singleline(&mut state.new_thread_title).hint_text("Thread topic...").desired_width(240.0));
                        ui.horizontal(|ui| {
                            if ui.button("Create").clicked() && !state.new_thread_title.trim().is_empty() {
                                action.create_thread = Some(state.new_thread_title.trim().to_string());
                                state.new_thread_title.clear();
                                state.new_thread_open = false;
                            }
                            if ui.button("Cancel").clicked() {
                                state.new_thread_open = false;
                            }
                        });
                    });
            }

            // 2. Centered Spacious Message Timeline (aligned with composer).
            let row_w = (timeline_rect.width() - 48.0).clamp(260.0, 800.0);
            let row_pad = ((timeline_rect.width() - row_w) * 0.5).max(24.0);
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(timeline_rect), |ui| {
                ui.set_clip_rect(timeline_rect);
                egui::ScrollArea::vertical()
                    .id_salt("chat_timeline_scroll")
                    .max_height(timeline_rect.height())
                    .auto_shrink([false, false])
                    .stick_to_bottom(true)
                    .show(ui, |ui| {
                        ui.add_space(18.0);

                        for msg in messages.iter().filter(|m| !m.is_voice_only()) {
                            if msg.role == "system" {
                                ui.horizontal(|ui| {
                                    ui.add_space(row_pad);
                                    show_system_event_row(ui, state, msg, row_w, &mut action);
                                });
                                ui.add_space(10.0);
                                continue;
                            }
                            if msg.role != "user" {
                                let has_arts = msg.artifact_ids.as_ref().is_some_and(|a| !a.is_empty());
                                if !has_arts && strip_protocol_noise(&msg.text).trim().is_empty() {
                                    continue;
                                }
                            }
                            let msg_agent = msg
                                .agent_id
                                .as_deref()
                                .and_then(|aid| agents.iter().find(|a| a.id == aid))
                                .or(active_agent);
                            ui.horizontal(|ui| {
                                ui.add_space(row_pad);
                                let mut triggered_a2ui: Option<String> = None;
                                show_message_bubble(
                                    ui,
                                    state,
                                    msg,
                                    msg_agent,
                                    artifacts,
                                    row_w,
                                    time,
                                    &mut action,
                                    &mut triggered_a2ui,
                                );
                                if let Some(txt) = triggered_a2ui {
                                    action.send_message = Some((txt, Vec::new()));
                                }
                            });
                            ui.add_space(8.0);
                        }

                        // Inline Cowork Request Cards (open & unused only — disappear after user acts).
                        for req in &visible_reqs {
                            let req_agent = agents
                                .iter()
                                .find(|a| a.id == req.agent_id)
                                .or(active_agent);
                            ui.horizontal(|ui| {
                                ui.add_space(row_pad);
                                let ca = show_cowork_request_card(
                                    ui,
                                    &mut state.cards,
                                    req,
                                    req_agent,
                                    connected_apps,
                                    pending_auth_links,
                                    ssh_fingerprints,
                                    row_w.min(600.0),
                                    time,
                                );
                                if ca.resolve_request.is_some()
                                    || ca.connect_app.is_some()
                                    || ca.assign_existing_app.is_some()
                                    || ca.open_manage_apps.is_some()
                                    || ca.open_local_link_settings
                                    || ca.submit_credential.is_some()
                                    || ca.probe_ssh_host_key.is_some()
                                    || ca.submit_ssh_credential.is_some()
                                    || ca.submit_browser_auth.is_some()
                                {
                                    action.card_action = Some(ca);
                                }
                            });
                            ui.add_space(12.0);
                        }

                        // Live Thinking / Working / Streaming indicator — ONLY time the agent avatar appears in the stream.
                        if busy {
                            let active_list: Vec<TeamProgress> = if progresses.is_empty() {
                                vec![TeamProgress {
                                    agent_id: active_agent.map(|a| a.id.clone()),
                                    agent_name: agent_name.to_string(),
                                    phase: Some("thinking".into()),
                                    ..Default::default()
                                }]
                            } else {
                                progresses.to_vec()
                            };

                            for (pi, prog) in active_list.iter().enumerate() {
                                let p_agent = prog
                                    .agent_id
                                    .as_deref()
                                    .and_then(|aid| agents.iter().find(|a| a.id == aid))
                                    .or(active_agent);
                                let raw_prog = prog.text.as_deref().unwrap_or("");
                                let cleaned_prog = strip_protocol_noise(raw_prog);
                                let is_status_placeholder = cleaned_prog.trim().is_empty()
                                    || cleaned_prog.trim().eq_ignore_ascii_case("working...")
                                    || cleaned_prog.trim().eq_ignore_ascii_case("working…")
                                    || cleaned_prog.trim().starts_with("Continuing automatically (checkpoint");
                                let has_streaming_prose = !is_status_placeholder && prog.tool.is_none();
                                let status_label = if let Some(tool) = prog.tool.as_deref().filter(|s| !s.trim().is_empty()) {
                                    if let Some(det) = prog.detail.as_deref().filter(|s| !s.trim().is_empty()) {
                                        format!("Running {tool} · {det}")
                                    } else {
                                        format!("Running {tool}")
                                    }
                                } else if has_streaming_prose {
                                    "Responding".to_string()
                                } else {
                                    match prog.phase.as_deref() {
                                        Some("reasoning") | Some("thinking") => "Thinking".to_string(),
                                        Some("responding") => "Responding".to_string(),
                                        _ if !is_status_placeholder => cleaned_prog.trim().to_string(),
                                        _ => "Working".to_string(),
                                    }
                                };
                                let expr = if has_streaming_prose {
                                    AvatarExpression::Speaking
                                } else {
                                    AvatarExpression::Thinking
                                };
                                let content_max = (row_w * 0.80).clamp(280.0, 720.0);

                                ui.horizontal_top(|ui| {
                                    ui.add_space(24.0);
                                    let (ar, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                                    let pulse = ((time * 3.0).sin() as f32) * 0.5 + 0.5;
                                    let halo_r = 15.0 + pulse * 3.5;
                                    let halo_alpha = (28.0 + pulse * 48.0) as u8;
                                    ui.painter().circle_stroke(
                                        ar.center(),
                                        halo_r,
                                        Stroke::new(1.5, with_alpha(TEXT_SECONDARY(), halo_alpha)),
                                    );
                                    let av_r = Rect::from_center_size(ar.center(), vec2(26.0, 26.0));
                                    paint_agent_avatar(ui.ctx(), ui.painter(), av_r, p_agent, expr, time, if has_streaming_prose { 0.45 } else { 0.3 });
                                    ui.add_space(10.0);
                                    ui.vertical(|ui| {
                                        ui.add_space(5.0);
                                        ui.horizontal(|ui| {
                                            ui.spacing_mut().item_spacing.x = 6.0;
                                            if !prog.agent_name.trim().is_empty() && active_list.len() > 1 {
                                                ui.label(egui::RichText::new(&prog.agent_name).font(medium_font(12.2)).color(TEXT_PRIMARY()));
                                            }
                                            ui.label(egui::RichText::new(&status_label).font(medium_font(12.5)).color(TEXT_SECONDARY()));
                                            let dot_idx = ((time * 2.6) as usize) % 4;
                                            let dots = ".".repeat(dot_idx);
                                            if !dots.is_empty() {
                                                ui.label(egui::RichText::new(dots).font(medium_font(12.5)).color(TEXT_MUTED()));
                                            }
                                        });

                                        // Live streaming text inside the SAME soft faded colorless bubble.
                                        if has_streaming_prose {
                                            ui.add_space(5.0);
                                            let live_md_style = MarkdownStyle {
                                                body_size: 14.0,
                                                text_color: TEXT_PRIMARY(),
                                                muted_color: TEXT_MUTED(),
                                                accent_color: TEXT_SECONDARY(),
                                                code_bg: BG_ELEVATED(),
                                                code_fg: TEXT_PRIMARY(),
                                                quote_bg: BG_CARD(),
                                                link_color: ACCENT_BLUE(),
                                                highlight_bg: highlight_text_bg(),
                                                highlight_fg: TEXT_PRIMARY(),
                                                thick_body: false,
                                            };
                                            let blocks = parse_cowork_rich_blocks(&cleaned_prog, true);
                                            let mut p_actions = Vec::new();
                                            egui::Frame::NONE
                                                .fill(BG_AGENT_BUBBLE())
                                                .stroke(Stroke::new(1.0, BORDER_AGENT_BUBBLE()))
                                                .corner_radius(CornerRadius { nw: 6, ne: 16, sw: 16, se: 16 })
                                                .inner_margin(egui::Margin::symmetric(16, 12))
                                                .show(ui, |ui| {
                                                    ui.set_max_width(content_max - 48.0);
                                                    let inner_w = (content_max - 80.0).max(200.0);
                                                    for (bi, blk) in blocks.iter().enumerate() {
                                                        if let crate::ui::a2ui::RichBlock::Text(t) = blk {
                                                            render_rich_markdown(ui, t, &live_md_style, inner_w);
                                                        } else {
                                                            show_rich_block(
                                                                ui,
                                                                &mut state.a2ui,
                                                                blk,
                                                                &format!("live_{pi}"),
                                                                bi,
                                                                inner_w,
                                                                &state.image_textures,
                                                                &state.image_failed,
                                                                time,
                                                                &mut p_actions,
                                                            );
                                                        }
                                                    }
                                                    // Subtle pulsing streaming caret.
                                                    let caret_on = ((time * 2.2) as usize) % 2 == 0;
                                                    if caret_on {
                                                        let (cr, _) = ui.allocate_exact_size(vec2(7.0, 14.0), Sense::hover());
                                                        ui.painter().rect_filled(cr, CornerRadius::same(2), with_alpha(TEXT_SECONDARY(), 190));
                                                    }
                                                });
                                            dispatch_preview_actions(state, &mut action, p_actions);
                                        }

                                        if let Some(reason) = prog.reasoning.as_deref().filter(|s| !s.trim().is_empty()) {
                                            if ui
                                                .add(egui::Button::new(egui::RichText::new(if state.show_reasoning { "Hide reasoning" } else { "Show reasoning" }).font(regular_font(11.0)).color(TEXT_FAINT())).frame(false))
                                                .clicked()
                                            {
                                                state.show_reasoning = !state.show_reasoning;
                                            }
                                            if state.show_reasoning {
                                                let clip: String = reason.chars().rev().take(400).collect::<String>().chars().rev().collect();
                                                ui.add(egui::Label::new(egui::RichText::new(clip).font(mono_font(11.0)).color(TEXT_FAINT())).selectable(true).wrap());
                                            }
                                        }
                                    });
                                });
                                ui.add_space(6.0);
                            }
                            ui.ctx().request_repaint();
                        } else if open_req_count > 0 {
                            ui.horizontal(|ui| {
                                ui.add_space(28.0);
                                let pulse = ((time * 2.4).sin() as f32) * 0.5 + 0.5;
                                let (dr, _) = ui.allocate_exact_size(vec2(12.0, 18.0), Sense::hover());
                                ui.painter().circle_filled(dr.center(), 5.5, with_alpha(ACCENT_AMBER(), (30.0 + pulse * 45.0) as u8));
                                ui.painter().circle_filled(dr.center(), 3.0, ACCENT_AMBER());
                                ui.add_space(4.0);
                                ui.label(egui::RichText::new("Waiting for your answer").font(medium_font(12.5)).color(TEXT_MUTED()));
                            });
                        } else if messages.is_empty() && visible_reqs.is_empty() {
                            ui.add_space((timeline_rect.height() * 0.28).max(36.0));
                            ui.vertical_centered(|ui| {
                                ui.label(egui::RichText::new(agent_name).font(bold_font(22.0)).color(TEXT_PRIMARY()));
                                ui.add_space(6.0);
                                let tag = active_agent
                                    .map(|a| a.tagline.as_str())
                                    .filter(|s| !s.is_empty())
                                    .unwrap_or("Send a message to get started.");
                                ui.label(egui::RichText::new(tag).font(regular_font(13.5)).color(TEXT_MUTED()));
                            });
                        }

                        ui.add_space(20.0);
                    });
            });

            // 3. Bottom-Pinned Voice Stage + Pill Composer.
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(composer_rect), |ui| {
                if voice_state.active {
                    let stage_rect = Rect::from_min_max(
                        pos2(composer_rect.min.x + 20.0, composer_rect.min.y + 4.0),
                        pos2(
                            composer_rect.max.x - 20.0,
                            composer_rect.max.y - pill_h - 12.0 - 8.0 - if state.attachments.is_empty() { 0.0 } else { 30.0 },
                        ),
                    );
                    let mut va = VoiceAction::default();
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(stage_rect), |ui| {
                        va = show_voice_stage(ui, voice_state, active_agent, time);
                    });
                    if va.toggle_mute
                        || va.toggle_tts
                        || va.toggle_minimize
                        || va.end_call
                        || va.listen_now
                        || va.send_spoken_text.is_some()
                        || va.open_config
                        || va.save_config.is_some()
                        || va.open_web_voice
                    {
                        action.voice_action = Some(va);
                    }
                }
                if !state.attachments.is_empty() {
                    ui.horizontal(|ui| {
                        ui.add_space(22.0);
                        let mut remove_idx = None;
                        for (i, path) in state.attachments.iter().enumerate() {
                            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
                            egui::Frame::NONE
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::symmetric(8, 3))
                                .show(ui, |ui| {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(name).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                                        if ui.add(egui::Button::new("×").frame(false)).clicked() {
                                            remove_idx = Some(i);
                                        }
                                    });
                                });
                        }
                        if let Some(idx) = remove_idx {
                            state.attachments.remove(idx);
                        }
                    });
                    ui.add_space(4.0);
                }

                let comp_left = composer_rect.center().x - composer_col_w * 0.5;
                let pill_rect = Rect::from_min_max(
                    pos2(comp_left, composer_rect.max.y - 18.0 - pill_h),
                    pos2(comp_left + composer_col_w, composer_rect.max.y - 18.0),
                );
                let composer_focused = ui.memory(|m| m.has_focus(Id::new("chat_composer_input")));
                ui.painter().rect_filled(pill_rect, CornerRadius::same(16), BG_CARD());
                ui.painter().rect_stroke(
                    pill_rect,
                    CornerRadius::same(16),
                    Stroke::new(1.0, if composer_focused { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                    StrokeKind::Inside,
                );

                // Bottom toolbar row inside the composer: left = Attach + cobalt-sparkle Model/Effort; right = Voice + Mic + crisp circular Send.
                let toolbar_y = pill_rect.max.y - 20.0;
                let plus_r = Rect::from_center_size(pos2(pill_rect.min.x + 22.0, toolbar_y), vec2(26.0, 26.0));
                let presp = ui.interact(plus_r, Id::new("composer_attach"), Sense::click()).on_hover_text("Attach file");
                if presp.hovered() {
                    ui.painter().rect_filled(plus_r, CornerRadius::same(6), BG_ELEVATED());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(ui.painter(), plus_r.center(), 12.0, if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                if presp.clicked() {
                    if let Some(files) = rfd::FileDialog::new().pick_files() {
                        state.attachments.extend(files);
                    }
                }

                // Model & Effort selector with cobalt sparkle icon matching design spec.
                let model_display = current_model_label(models, active_agent);
                let selector_text = format!("{model_display}  {}", state.selected_effort);
                let sel_max_w = (pill_rect.width() - 172.0).clamp(112.0, 250.0);
                let sel_w = (selector_text.len() as f32 * 5.9 + 42.0).clamp(112.0, sel_max_w);
                let sr = Rect::from_min_size(pos2(plus_r.max.x + 6.0, toolbar_y - 12.0), vec2(sel_w, 24.0));
                model_btn_rect = sr;
                model_btn_anchor = pos2(sr.min.x, pill_rect.min.y - 8.0);
                let sresp = ui.interact(sr, Id::new("chat_composer_model_btn"), Sense::click());
                if state.model_picker_open || sresp.hovered() {
                    ui.painter().rect_filled(sr, CornerRadius::same(8), BG_ELEVATED());
                }
                paint_sparkle(ui.painter(), pos2(sr.min.x + 11.0, sr.center().y), 11.0, ACCENT_COBALT());
                let max_mc = ((sr.width() - 36.0) / 5.9).max(8.0) as usize;
                let clip_sel: String = if selector_text.chars().count() > max_mc {
                    format!("{}…", selector_text.chars().take(max_mc.saturating_sub(1)).collect::<String>())
                } else {
                    selector_text
                };
                ui.painter().text(
                    pos2(sr.min.x + 22.0, sr.center().y),
                    Align2::LEFT_CENTER,
                    clip_sel,
                    medium_font(11.5),
                    TEXT_PRIMARY(),
                );
                paint_chevron_down(ui.painter(), pos2(sr.max.x - 10.0, sr.center().y), 8.0, TEXT_MUTED());
                if sresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if sresp.on_hover_text("Select model & reasoning effort").clicked() {
                    state.model_picker_open = !state.model_picker_open;
                }

                let send_r = Rect::from_center_size(pos2(pill_rect.max.x - 22.0, toolbar_y), vec2(32.0, 32.0));
                let sresp = ui.interact(send_r, Id::new("composer_send"), Sense::click());
                ui.painter().circle_filled(send_r.center(), 15.0, ACCENT_WHITE_BTN());
                if sresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if busy {
                    paint_stop_square(ui.painter(), send_r.center(), 12.0, ACCENT_WHITE_BTN_TEXT());
                    if sresp.on_hover_text("Stop").clicked() {
                        action.stop_generation = true;
                    }
                } else {
                    paint_send_arrow(ui.painter(), send_r.center(), 12.5, ACCENT_WHITE_BTN_TEXT());
                    if sresp.on_hover_text("Send").clicked() {
                        let msg = state.composer_text.trim().to_string();
                        if !msg.is_empty() || !state.attachments.is_empty() {
                            let files = encode_attachments(&state.attachments);
                            action.send_message = Some((msg, files));
                            state.composer_text.clear();
                            state.attachments.clear();
                        }
                    }
                }

                // Interactive Mic (dictation) & Waveform (live Voice Mode) buttons.
                let mic_r = Rect::from_center_size(pos2(send_r.min.x - 20.0, toolbar_y), vec2(26.0, 26.0));
                let mic_resp = ui
                    .interact(mic_r, Id::new("composer_mic_btn"), Sense::click())
                    .on_hover_text(if voice_state.dictation_active { "Listening... click to stop dictation" } else { "Dictate with microphone" });
                if voice_state.dictation_active {
                    ui.painter().circle_filled(mic_r.center(), 12.0, with_alpha(ACCENT_RED(), 38));
                    ui.ctx().request_repaint();
                } else if mic_resp.hovered() {
                    ui.painter().circle_filled(mic_r.center(), 12.0, BG_ELEVATED());
                }
                if mic_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_mic(
                    ui.painter(),
                    mic_r.center(),
                    12.5,
                    if voice_state.dictation_active { ACCENT_RED() } else if mic_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if mic_resp.clicked() {
                    action.toggle_dictation = true;
                }

                let wave_r = Rect::from_center_size(pos2(mic_r.min.x - 16.0, toolbar_y), vec2(26.0, 26.0));
                let wave_resp = ui
                    .interact(wave_r, Id::new("composer_voice_btn"), Sense::click())
                    .on_hover_text(if voice_state.active { "End Live Voice Mode" } else { "Start Live Voice Mode" });
                if voice_state.active {
                    ui.painter().circle_filled(wave_r.center(), 12.0, with_alpha(ACCENT_BLUE(), 38));
                    ui.ctx().request_repaint();
                } else if wave_resp.hovered() {
                    ui.painter().circle_filled(wave_r.center(), 12.0, BG_ELEVATED());
                }
                if wave_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_waveform(
                    ui.painter(),
                    wave_r.center(),
                    13.0,
                    if voice_state.active { ACCENT_BLUE() } else if wave_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                    time,
                    busy || voice_state.active,
                );
                if wave_resp.clicked() {
                    action.toggle_voice_mode = true;
                }

                let edit_rect = Rect::from_min_max(
                    pos2(pill_rect.min.x + 14.0, pill_rect.min.y + 8.0),
                    pos2(pill_rect.max.x - 14.0, toolbar_y - 16.0),
                );
                let hint = if open_req_count > 0 {
                    "Type your answer".to_string()
                } else {
                    format!("Message {agent_name}")
                };
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                    egui::ScrollArea::vertical()
                        .id_salt("chat_composer_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            let resp = ui.add(
                                TextEdit::multiline(&mut state.composer_text)
                                    .id(Id::new("chat_composer_input"))
                                    .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                                    .frame(false)
                                    .desired_rows(chat_rows)
                                    .desired_width(edit_rect.width()),
                            );
                            if resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter) && !i.modifiers.shift) {
                                let msg = state.composer_text.trim_end_matches('\n').trim().to_string();
                                if !msg.is_empty() || !state.attachments.is_empty() {
                                    let files = encode_attachments(&state.attachments);
                                    action.send_message = Some((msg, files));
                                    state.composer_text.clear();
                                    state.attachments.clear();
                                } else {
                                    state.composer_text.clear();
                                }
                            }
                        });
                });
            });

            // 4. Right Pane: Docked Computer Panel OR Inspector Drawer in a curved frame.
            if comp_docked {
                paint_curved_surface(ui.painter(), right_panel_rect, 20);
                let comp_agent = computer_state
                    .agent_id
                    .as_deref()
                    .and_then(|aid| agents.iter().find(|a| a.id == aid))
                    .or(active_agent);
                let comp_status = comp_agent.and_then(|a| agent_computers.get(&a.id));
                let mut comp_act = ComputerPanelAction::default();
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_panel_rect.shrink(4.0)), |ui| {
                    ui.set_clip_rect(right_panel_rect.shrink(1.0));
                    comp_act = show_computer_panel(ui, ctx, computer_state, comp_agent, comp_status, server_url, time);
                });
                if comp_act.close {
                    computer_state.open = false;
                }
                if !comp_act.is_empty() {
                    action.computer_action = Some(comp_act);
                }
            } else if state.inspector_open {
                paint_curved_surface(ui.painter(), right_panel_rect, 20);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_panel_rect.shrink(14.0)), |ui| {
                    egui::ScrollArea::vertical().id_salt("inspector_scroll").show(ui, |ui| {
                        ui.label(egui::RichText::new("Agent Inspector").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                        ui.add_space(10.0);
                        let (ar, _) = ui.allocate_exact_size(vec2(48.0, 48.0), Sense::hover());
                        paint_agent_avatar(ui.ctx(), ui.painter(), ar, active_agent, AvatarExpression::Idle, time, 0.0);
                        ui.add_space(6.0);
                        ui.label(egui::RichText::new(agent_name).font(bold_font(15.0)).color(TEXT_PRIMARY()));
                        if let Some(ag) = active_agent {
                            if !ag.tagline.is_empty() {
                                ui.label(egui::RichText::new(&ag.tagline).font(regular_font(11.5)).color(TEXT_MUTED()));
                            }
                            ui.add_space(6.0);
                            if ui.button("Edit Agent / Profile").clicked() {
                                action.open_edit_agent = Some(ag.id.clone());
                            }
                            ui.add_space(12.0);
                            ui.label(egui::RichText::new("CAPABILITIES").font(bold_font(10.0)).color(TEXT_FAINT()));
                            ui.label(egui::RichText::new(format!("Shell: {}", if ag.allow_shell { "Allowed" } else { "Ask" })).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            ui.label(egui::RichText::new(format!("Writes: {}", if ag.allow_writes { "Allowed" } else { "Ask" })).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                        }

                        // Workspace Folders.
                        ui.add_space(14.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("TAGGED FOLDERS").font(bold_font(10.0)).color(TEXT_FAINT()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.add(egui::Button::new(egui::RichText::new("+ Tag").font(regular_font(10.5)).color(ACCENT_BLUE())).frame(false)).on_hover_text("Tag a folder to this chat (laptop folders are shared through Local Link)").clicked() {
                                    if let Some(dir) = rfd::FileDialog::new().pick_folder() {
                                        action.add_folder = Some(dir.to_string_lossy().to_string());
                                    }
                                }
                            });
                        });
                        if folders.is_empty() {
                            ui.label(egui::RichText::new("No tagged folders. Use + Tag to give this chat access to a folder.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            for f in folders {
                                ui.horizontal(|ui| {
                                    let lbl = f.label.as_deref().filter(|s| !s.is_empty()).unwrap_or(&f.path);
                                    let clip: String = lbl.chars().take(24).collect();
                                    ui.label(egui::RichText::new(clip).font(mono_font(10.5)).color(TEXT_SECONDARY()));
                                    if ui.add(egui::Button::new("×").frame(false)).clicked() {
                                        action.remove_folder = Some(f.id.clone());
                                    }
                                });
                            }
                        }

                        // Work History.
                        ui.add_space(14.0);
                        ui.label(egui::RichText::new("WORK HISTORY").font(bold_font(10.0)).color(TEXT_FAINT()));
                        if work_history.is_empty() {
                            ui.label(egui::RichText::new("No tool calls yet.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            for w in work_history.iter().rev().take(10) {
                                let col = if w.ok { ACCENT_GREEN() } else { ACCENT_RED() };
                                ui.label(egui::RichText::new(format!("• {}", w.tool)).font(mono_font(10.5)).color(col));
                                if !w.public_update.trim().is_empty() {
                                    let clip: String = w.public_update.chars().take(80).collect();
                                    ui.label(egui::RichText::new(clip).font(regular_font(10.5)).color(TEXT_MUTED()));
                                }
                            }
                        }

                        // Artifacts.
                        ui.add_space(14.0);
                        ui.label(egui::RichText::new("ARTIFACTS").font(bold_font(10.0)).color(TEXT_FAINT()));
                        if artifacts.is_empty() {
                            ui.label(egui::RichText::new("No artifacts yet.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            for art in artifacts {
                                if ui.link(&art.name).clicked() {
                                    action.open_artifact = Some(art.id.clone());
                                }
                            }
                        }
                    });
                });
            }
        });

    // Expanded Computer overlay window (responsive to viewport size).
    if computer_state.open && computer_state.expanded {
        let screen = ctx.screen_rect();
        let exp_w = (screen.width() - 64.0).clamp(540.0, 1140.0);
        let exp_h = (screen.height() - 64.0).clamp(400.0, 760.0);
        let comp_agent = computer_state
            .agent_id
            .as_deref()
            .and_then(|aid| agents.iter().find(|a| a.id == aid))
            .or(active_agent);
        let comp_status = comp_agent.and_then(|a| agent_computers.get(&a.id));
        let mut comp_act = ComputerPanelAction::default();
        egui::Window::new("agent_computer_expanded")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .fixed_size(vec2(exp_w, exp_h))
            .frame(
                egui::Frame::NONE
                    .fill(BG_SIDEBAR())
                    .corner_radius(CornerRadius::same(14))
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 16],
                        blur: 36,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                comp_act = show_computer_panel(ui, ctx, computer_state, comp_agent, comp_status, server_url, time);
            });
        if comp_act.close {
            computer_state.open = false;
            computer_state.expanded = false;
        }
        if !comp_act.is_empty() {
            action.computer_action = Some(comp_act);
        }
    }

    // Sleek frameless Model & Effort popover.
    if state.model_picker_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let pop_resp = egui::Window::new("chat_model_effort_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(model_btn_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(14))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(304.0);
                // Header
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("Model & Effort").font(bold_font(13.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_now = true;
                        }
                    });
                });

                ui.add_space(10.0);
                ui.label(egui::RichText::new("REASONING EFFORT").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(5.0);

                // Segmented control inside recessed track
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::same(3))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 3.0;
                            let seg_w = (ui.available_width() - 6.0) / 3.0;
                            for eff in ["Low", "Medium", "High"] {
                                let sel = state.selected_effort == eff;
                                let (sr, sresp) = ui.allocate_exact_size(vec2(seg_w, 26.0), Sense::click());
                                if sel {
                                    ui.painter().rect_filled(sr, CornerRadius::same(6), BG_ELEVATED());
                                    ui.painter().rect_stroke(sr, CornerRadius::same(6), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                                } else if sresp.hovered() {
                                    ui.painter().rect_filled(sr, CornerRadius::same(6), crate::theme::hover_tint());
                                }
                                if sresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                ui.painter().text(
                                    sr.center(),
                                    Align2::CENTER_CENTER,
                                    eff,
                                    if sel { medium_font(11.5) } else { regular_font(11.5) },
                                    if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                );
                                if sresp.clicked() {
                                    state.selected_effort = eff.to_string();
                                }
                            }
                        });
                    });

                ui.add_space(12.0);
                // Hairline divider
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);

                ui.label(egui::RichText::new("MODELS").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);

                egui::ScrollArea::vertical().id_salt("chat_models_list_scroll").max_height(280.0).show(ui, |ui| {
                    if let Some(cat) = models {
                        let cur_model = cat.effective_model();
                        for (p_idx, prov) in cat.providers.iter().enumerate() {
                            if prov.models.is_empty() {
                                continue;
                            }
                            if p_idx > 0 {
                                ui.add_space(8.0);
                            }
                            ui.label(
                                egui::RichText::new(prov.label.to_uppercase())
                                    .font(bold_font(9.5))
                                    .color(TEXT_MUTED()),
                            );
                            ui.add_space(3.0);
                            for m in &prov.models {
                                let label = m.display_label();
                                let is_cur = cur_model.as_deref() == Some(m.id.as_str());
                                let row_w = ui.available_width();
                                let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 28.0), Sense::click());
                                if is_cur {
                                    ui.painter().rect_filled(rr, CornerRadius::same(7), BG_ELEVATED());
                                    ui.painter().rect_stroke(rr, CornerRadius::same(7), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                                } else if rresp.hovered() {
                                    ui.painter().rect_filled(rr, CornerRadius::same(7), crate::theme::hover_tint());
                                }
                                if rresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                let clip_label: String = label.chars().take(34).collect();
                                ui.painter().text(
                                    pos2(rr.min.x + 10.0, rr.center().y),
                                    Align2::LEFT_CENTER,
                                    clip_label,
                                    if is_cur { medium_font(12.0) } else { regular_font(12.0) },
                                    if is_cur { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                if is_cur {
                                    paint_check(ui.painter(), pos2(rr.max.x - 14.0, rr.center().y), 11.0, TEXT_PRIMARY());
                                }
                                if rresp.clicked() {
                                    action.save_model = Some((prov.id.clone(), m.id.clone()));
                                    close_now = true;
                                }
                                ui.add_space(2.0);
                            }
                        }
                    } else {
                        ui.add_space(6.0);
                        ui.label(egui::RichText::new("Connect to a server to load models.").font(regular_font(12.0)).color(TEXT_MUTED()));
                    }
                });
            });

        if close_now {
            state.model_picker_open = false;
        } else if let Some(inner) = pop_resp {
            // Dismiss when clicking cleanly outside both the popover and composer model button.
            let clicked_outside = ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer();
            if clicked_outside {
                let ptr = ctx.input(|i| i.pointer.press_origin());
                let on_trigger = ptr.is_some_and(|p| model_btn_rect.contains(p));
                if !on_trigger {
                    state.model_picker_open = false;
                }
            }
        }
    }

    // Image Lightbox Overlay
    if let Some((lb_url, lb_title)) = state.lightbox.clone() {
        let mut close_lb = ctx.input(|i| i.key_pressed(Key::Escape));
        let screen = ctx.screen_rect();
        egui::Area::new(Id::new("chat_image_lightbox"))
            .order(egui::Order::Foreground)
            .fixed_pos(screen.min)
            .show(ctx, |ui| {
                let bg_resp = ui.allocate_response(screen.size(), Sense::click());
                ui.painter().rect_filled(screen, CornerRadius::ZERO, Color32::from_black_alpha(220));
                if bg_resp.clicked() {
                    close_lb = true;
                }
                let panel = screen.shrink(48.0);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(panel), |ui| {
                    ui.vertical_centered(|ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(&lb_title).font(bold_font(14.0)).color(TEXT_PRIMARY()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.add(egui::Button::new("Close").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                                    close_lb = true;
                                }
                            });
                        });
                        ui.add_space(12.0);
                        if let Some((tex, sz)) = state.image_textures.get(&lb_url) {
                            let iw = sz[0].max(1) as f32;
                            let ih = sz[1].max(1) as f32;
                            let avail = ui.available_size();
                            let scale = ((avail.x - 16.0) / iw).min((avail.y - 16.0) / ih).max(0.1);
                            ui.add(egui::Image::new((tex.id(), vec2(iw * scale, ih * scale))).corner_radius(CornerRadius::same(10)));
                        }
                    });
                });
            });
        if close_lb {
            state.lightbox = None;
        }
    }

    // Snippet Preview Modal Overlay (for inspecting formatted code snippets out-of-band)
    if let Some((sn_title, sn_content)) = state.snippet_modal.clone() {
        let mut close_sn = ctx.input(|i| i.key_pressed(Key::Escape));
        egui::Window::new("chat_snippet_preview_modal")
            .title_bar(false)
            .collapsible(false)
            .resizable(true)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .default_size(vec2(640.0, 440.0))
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(14))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 14],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new(&sn_title).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.add(egui::Button::new("Close").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                            close_sn = true;
                        }
                        if ui.add(egui::Button::new("Copy").fill(BG_INPUT()).corner_radius(CornerRadius::same(7))).clicked() {
                            ui.ctx().copy_text(sn_content.clone());
                        }
                    });
                });
                ui.add_space(8.0);
                egui::ScrollArea::both().max_height(380.0).show(ui, |ui| {
                    ui.add(egui::Label::new(egui::RichText::new(&sn_content).font(mono_font(12.0)).color(TEXT_PRIMARY())).selectable(true));
                });
            });
        if close_sn {
            state.snippet_modal = None;
        }
    }

    action
}

fn dispatch_preview_actions(state: &mut ChatState, action: &mut ChatAction, items: Vec<PreviewAction>) {
    for pa in items {
        match pa {
            PreviewAction::SendPrompt(p) => action.send_message = Some((p, Vec::new())),
            PreviewAction::StagePrompt(p) => {
                if !state.composer_text.trim().is_empty() {
                    state.composer_text.push_str("\n\n");
                }
                state.composer_text.push_str(&p);
            }
            PreviewAction::OpenUrl(u) => action.open_url = Some(u),
            PreviewAction::OpenHtmlPreview { title, html } => action.open_html_preview = Some((title, html)),
            PreviewAction::OpenLightbox { url, title } => state.lightbox = Some((url, title)),
            PreviewAction::OpenSnippetModal { title, content } => state.snippet_modal = Some((title, content)),
            PreviewAction::RequestImage(url) => {
                if !state.image_loading.contains(&url) && !state.image_textures.contains_key(&url) && !state.image_failed.contains(&url) {
                    state.image_loading.insert(url.clone());
                    action.fetch_image_urls.push(url);
                }
            }
        }
    }
}

fn ghost_icon_button(
    ui: &mut egui::Ui,
    id: Id,
    tooltip: &str,
    paint_fn: impl FnOnce(&egui::Painter, egui::Pos2, f32, Color32),
    base_col: Color32,
    hover_col: Color32,
) -> bool {
    let (r, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::empty());
    let resp = ui.interact(r, id, Sense::click());
    if resp.hovered() {
        ui.painter().rect_filled(r, CornerRadius::same(6), BG_ELEVATED());
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    paint_fn(ui.painter(), r.center(), 12.5, if resp.hovered() { hover_col } else { base_col });
    resp.on_hover_text(tooltip).clicked()
}

#[allow(clippy::too_many_arguments)]
fn show_message_bubble(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    msg: &TeamMessage,
    agent: Option<&Teammate>,
    artifacts: &[TeamArtifact],
    row_w: f32,
    time: f64,
    action: &mut ChatAction,
    triggered_a2ui: &mut Option<String>,
) {
    let is_user = msg.role == "user";
    let short_ts = format_short_ts(&msg.ts);
    let is_copied = state
        .copied_hint
        .as_ref()
        .is_some_and(|(id, t)| id == &msg.id && time - t < 1.8);

    if is_user {
        let md_style = MarkdownStyle {
            body_size: 13.8,
            text_color: TEXT_PRIMARY(),
            muted_color: TEXT_MUTED(),
            accent_color: TEXT_SECONDARY(),
            code_bg: BG_INPUT(),
            code_fg: TEXT_PRIMARY(),
            quote_bg: BG_CARD(),
            link_color: ACCENT_BLUE(),
            highlight_bg: highlight_text_bg(),
            highlight_fg: TEXT_PRIMARY(),
            thick_body: false,
        };
        let max_text_w = (row_w * 0.62).clamp(160.0, 540.0);
        let inner_w = measure_markdown_width(ui, &msg.text, &md_style, max_text_w).clamp(28.0, max_text_w);
        let rounding = CornerRadius { nw: 18, ne: 18, sw: 18, se: 6 };

        ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::right_to_left(egui::Align::TOP), |ui| {
            ui.vertical(|ui| {
                let frame_resp = ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                    egui::Frame::NONE
                        .fill(BG_ELEVATED())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(rounding)
                        .inner_margin(egui::Margin::symmetric(15, 10))
                        .show(ui, |ui| {
                            ui.set_width(inner_w);
                            ui.with_layout(egui::Layout::top_down(egui::Align::LEFT), |ui| {
                                render_rich_markdown(ui, &msg.text, &md_style, inner_w);
                            });
                        })
                });
                let rect = frame_resp.inner.response.rect;
                let hovered = ui.rect_contains_pointer(rect.expand2(vec2(8.0, 28.0))) || is_copied;

                // Fixed-height 24px action row below-right so hover never shifts messages.
                ui.add_space(2.0);
                let (foot_r, _) = ui.allocate_exact_size(vec2(rect.width().max(110.0), 24.0), Sense::hover());
                ui.allocate_new_ui(
                    egui::UiBuilder::new()
                        .max_rect(foot_r)
                        .layout(egui::Layout::right_to_left(egui::Align::Center)),
                    |ui| {
                        ui.spacing_mut().item_spacing.x = 2.0;
                        if hovered {
                            if ghost_icon_button(
                                ui,
                                Id::new(("msg_del_u", &msg.id)),
                                "Delete",
                                paint_trash,
                                TEXT_MUTED(),
                                ACCENT_RED(),
                            ) {
                                action.delete_message = Some(msg.id.clone());
                            }
                            if ghost_icon_button(
                                ui,
                                Id::new(("msg_cp_u", &msg.id)),
                                if is_copied { "Copied" } else { "Copy" },
                                if is_copied { paint_check } else { paint_copy },
                                if is_copied { ACCENT_GREEN() } else { TEXT_MUTED() },
                                if is_copied { ACCENT_GREEN() } else { TEXT_PRIMARY() },
                            ) {
                                ui.ctx().copy_text(msg.text.clone());
                                state.copied_hint = Some((msg.id.clone(), time));
                            }
                            if !short_ts.is_empty() {
                                ui.add_space(6.0);
                                ui.label(egui::RichText::new(&short_ts).font(regular_font(10.0)).color(TEXT_FAINT()));
                            }
                        } else if !short_ts.is_empty() {
                            ui.label(egui::RichText::new(&short_ts).font(regular_font(10.0)).color(TEXT_FAINT()));
                        }
                    },
                );
            });
        });
    } else {
        // Soft, almost-faded colorless bubble around agent text — color appears ONLY on highlights.
        // Static agent avatar stays hidden on completed/idle turns.
        let sender_name = msg
            .agent_name
            .as_deref()
            .filter(|s| !s.is_empty())
            .or_else(|| agent.map(|a| a.name.as_str()))
            .unwrap_or("Assistant");
        let content_max = (row_w * 0.82).clamp(280.0, 740.0);
        let visible_text = strip_protocol_noise(&msg.text);
        let blocks = parse_cowork_rich_blocks(&visible_text, false);

        let md_style = MarkdownStyle {
            body_size: 14.0,
            text_color: TEXT_PRIMARY(),
            muted_color: TEXT_MUTED(),
            accent_color: TEXT_SECONDARY(),
            code_bg: BG_ELEVATED(),
            code_fg: TEXT_PRIMARY(),
            quote_bg: BG_CARD(),
            link_color: ACCENT_BLUE(),
            highlight_bg: highlight_text_bg(),
            highlight_fg: TEXT_PRIMARY(),
            thick_body: false,
        };

        let mut p_actions: Vec<PreviewAction> = Vec::new();
        ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::left_to_right(egui::Align::TOP), |ui| {
            ui.vertical(|ui| {
                // Minimal sender name + muted timestamp above the soft faded bubble.
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.spacing_mut().item_spacing.x = 8.0;
                    ui.label(egui::RichText::new(sender_name).font(medium_font(12.2)).color(TEXT_SECONDARY()));
                    if !short_ts.is_empty() {
                        ui.label(egui::RichText::new(&short_ts).font(regular_font(10.5)).color(TEXT_FAINT()));
                    }
                });
                ui.add_space(4.0);

                let frame_resp = egui::Frame::NONE
                    .fill(BG_AGENT_BUBBLE())
                    .stroke(Stroke::new(1.0, BORDER_AGENT_BUBBLE()))
                    .corner_radius(CornerRadius { nw: 6, ne: 16, sw: 16, se: 16 })
                    .inner_margin(egui::Margin::symmetric(16, 12))
                    .show(ui, |ui| {
                        ui.set_max_width(content_max);
                        let inner_w = (content_max - 32.0).max(220.0);
                        ui.vertical(|ui| {
                            for (bi, block) in blocks.iter().enumerate() {
                                if let crate::ui::a2ui::RichBlock::Text(t) = block {
                                    render_rich_markdown(ui, t, &md_style, inner_w);
                                } else {
                                    show_rich_block(
                                        ui,
                                        &mut state.a2ui,
                                        block,
                                        &msg.id,
                                        bi,
                                        inner_w,
                                        &state.image_textures,
                                        &state.image_failed,
                                        time,
                                        &mut p_actions,
                                    );
                                    ui.add_space(6.0);
                                }
                            }

                            if let Some(arts) = &msg.artifact_ids {
                                if !arts.is_empty() {
                                    ui.add_space(6.0);
                                    for aid in arts {
                                        let meta = artifacts.iter().find(|a| &a.id == aid);
                                        let art_name = meta.map(|m| m.name.as_str()).unwrap_or(aid.as_str());
                                        let art_mime = meta.map(|m| m.mime.as_str()).unwrap_or("");
                                        let art_size = meta.map(|m| format_bytes_short(m.size)).unwrap_or_default();
                                        let is_image = art_mime.starts_with("image/")
                                            || [".png", ".jpg", ".jpeg", ".webp", ".gif"]
                                                .iter()
                                                .any(|ext| art_name.to_ascii_lowercase().ends_with(ext));
                                        if is_image {
                                            let img_url = format!("/api/cowork/artifacts/{aid}?inline=1");
                                            show_image_preview_card(
                                                ui,
                                                Some(art_name),
                                                &img_url,
                                                art_name,
                                                None,
                                                inner_w,
                                                300.0,
                                                &state.image_textures,
                                                &state.image_failed,
                                                &mut p_actions,
                                            );
                                            ui.add_space(4.0);
                                        } else {
                                            let (badge, bcol) = doc_badge_for_name(art_mime, art_name);
                                            egui::Frame::NONE
                                                .fill(BG_CARD())
                                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                                .corner_radius(CornerRadius::same(10))
                                                .inner_margin(egui::Margin::symmetric(10, 8))
                                                .show(ui, |ui| {
                                                    ui.set_width((inner_w - 20.0).max(160.0));
                                                    ui.horizontal(|ui| {
                                                        let (br, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                                                        ui.painter().rect_filled(br, CornerRadius::same(7), with_alpha(bcol, 28));
                                                        ui.painter().rect_stroke(br, CornerRadius::same(7), Stroke::new(1.0, with_alpha(bcol, 70)), StrokeKind::Inside);
                                                        ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(9.5), bcol);
                                                        ui.vertical(|ui| {
                                                            ui.spacing_mut().item_spacing.y = 1.0;
                                                            ui.label(egui::RichText::new(art_name).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                                                            if !art_size.is_empty() {
                                                                ui.label(egui::RichText::new(&art_size).font(regular_font(10.5)).color(TEXT_MUTED()));
                                                            }
                                                        });
                                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                            if ui
                                                                .add(
                                                                    egui::Button::new(egui::RichText::new("Preview").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                                                        .fill(BG_ELEVATED())
                                                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                                        .corner_radius(CornerRadius::same(7)),
                                                                )
                                                                .clicked()
                                                            {
                                                                action.open_artifact = Some(aid.clone());
                                                            }
                                                        });
                                                    });
                                                });
                                            ui.add_space(4.0);
                                        }
                                    }
                                }
                            }
                        });
                    });

                let rect = frame_resp.response.rect;
                let hovered = ui.rect_contains_pointer(rect.expand2(vec2(10.0, 28.0))) || is_copied;

                // Fixed-height 24px hover-only icon action bar (Copy / Retry / Delete).
                ui.add_space(2.0);
                let (foot_r, _) = ui.allocate_exact_size(vec2(content_max, 24.0), Sense::hover());
                if hovered {
                    ui.allocate_new_ui(
                        egui::UiBuilder::new()
                            .max_rect(foot_r)
                            .layout(egui::Layout::left_to_right(egui::Align::Center)),
                        |ui| {
                            ui.spacing_mut().item_spacing.x = 2.0;
                            if ghost_icon_button(
                                ui,
                                Id::new(("msg_cp_a", &msg.id)),
                                if is_copied { "Copied" } else { "Copy" },
                                if is_copied { paint_check } else { paint_copy },
                                if is_copied { ACCENT_GREEN() } else { TEXT_MUTED() },
                                if is_copied { ACCENT_GREEN() } else { TEXT_PRIMARY() },
                            ) {
                                ui.ctx().copy_text(msg.text.clone());
                                state.copied_hint = Some((msg.id.clone(), time));
                            }
                            if ghost_icon_button(
                                ui,
                                Id::new(("msg_rt_a", &msg.id)),
                                "Retry",
                                paint_retry,
                                TEXT_MUTED(),
                                TEXT_PRIMARY(),
                            ) {
                                action.retry_message = Some((msg.id.clone(), msg.attempt + 1));
                            }
                            if ghost_icon_button(
                                ui,
                                Id::new(("msg_del_a", &msg.id)),
                                "Delete",
                                paint_trash,
                                TEXT_MUTED(),
                                ACCENT_RED(),
                            ) {
                                action.delete_message = Some(msg.id.clone());
                            }
                        },
                    );
                }
            });
        });

        for pa in p_actions {
            match pa {
                PreviewAction::SendPrompt(p) => *triggered_a2ui = Some(p),
                other => dispatch_preview_actions(state, action, vec![other]),
            }
        }
    }
}

fn extract_coding_run_link(text: &str) -> Option<(String, String)> {
    let marker = "[View task](#run=";
    let start = text.find(marker)?;
    let rest = &text[start + marker.len()..];
    let end = rest.find(')')?;
    let run_id = rest[..end].trim().to_string();
    if run_id.is_empty() {
        return None;
    }
    let prefix = text[..start].trim().to_string();
    Some((prefix, run_id))
}

fn summarize_system_message(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.starts_with("AUTOMATIC CODING REVIEW") {
        let run_id = trimmed
            .split_whitespace()
            .find(|w| w.starts_with("run-"))
            .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric() && c != '-' && c != '_'))
            .unwrap_or("task");
        let goal = trimmed
            .lines()
            .next()
            .and_then(|l| l.split("Goal:").nth(1))
            .map(str::trim)
            .filter(|s| !s.is_empty());
        return match goal {
            Some(g) => {
                let short: String = g.chars().take(48).collect();
                format!("Automatic coding review · {run_id} · {short}")
            }
            None => format!("Automatic coding review · {run_id}"),
        };
    }
    if trimmed.starts_with("NEW EMAIL NOTIFICATION.") {
        if let Some(nl) = trimmed.find('\n') {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&trimmed[nl + 1..]) {
                let parts: Vec<&str> = ["mailbox", "from", "subject"]
                    .iter()
                    .filter_map(|k| v.get(*k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()))
                    .collect();
                if !parts.is_empty() {
                    return format!("New email received · {}", parts.join(" · "));
                }
            }
        }
        return "New email received".to_string();
    }
    if let Some(rest) = trimmed.strip_prefix("Follow-up reminder from @") {
        if let Some(colon) = rest.find(':') {
            let who = rest[..colon].trim();
            return format!("Scheduled follow-up · {who}");
        }
    }
    if trimmed.starts_with("The user responded to your ") {
        return "Teammate resumed work after your response".to_string();
    }
    for prefix in ["Recommendation ", "Question ", "Permission "] {
        if trimmed.starts_with(prefix) {
            let one: String = trimmed.chars().take(120).collect();
            return one;
        }
    }
    let first_line = trimmed.lines().next().unwrap_or(trimmed);
    if first_line.chars().count() > 105 {
        format!("{}…", first_line.chars().take(105).collect::<String>())
    } else {
        first_line.to_string()
    }
}

fn show_system_event_row(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    msg: &TeamMessage,
    row_w: f32,
    action: &mut ChatAction,
) {
    let max_pill_w = row_w.min(640.0);
    let trimmed = msg.text.trim();

    ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::top_down(egui::Align::Center), |ui| {
        if let Some((prefix, run_id)) = extract_coding_run_link(trimmed) {
            egui::Frame::NONE
                .fill(with_alpha(BG_CARD(), 210))
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::symmetric(12, 6))
                .show(ui, |ui| {
                    ui.set_max_width(max_pill_w);
                    ui.horizontal_wrapped(|ui| {
                        ui.label(egui::RichText::new(prefix).font(regular_font(11.5)).color(TEXT_MUTED()));
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("View coding task").font(medium_font(11.0)).color(ACCENT_BLUE()))
                                    .fill(with_alpha(ACCENT_BLUE(), 22))
                                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 85)))
                                    .corner_radius(CornerRadius::same(10)),
                            )
                            .clicked()
                        {
                            action.open_coding_run = Some(run_id);
                        }
                    });
                });
            return;
        }

        let is_collapsible = trimmed.len() > 180 || trimmed.starts_with("AUTOMATIC CODING REVIEW");
        let is_expanded = state.expanded_system_ids.contains(&msg.id);
        let summary = summarize_system_message(trimmed);
        let short_ts = format_short_ts(&msg.ts);

        egui::Frame::NONE
            .fill(crate::theme::card_highlight_bg())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(14))
            .inner_margin(egui::Margin::symmetric(12, 6))
            .show(ui, |ui| {
                ui.set_max_width(max_pill_w);
                ui.vertical(|ui| {
                    ui.horizontal(|ui| {
                        ui.spacing_mut().item_spacing.x = 8.0;
                        let (dr, _) = ui.allocate_exact_size(vec2(6.0, 6.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 2.6, TEXT_FAINT());
                        ui.label(egui::RichText::new(&summary).font(medium_font(11.5)).color(TEXT_MUTED()));
                        if !short_ts.is_empty() {
                            ui.label(egui::RichText::new(&short_ts).font(regular_font(10.0)).color(TEXT_FAINT()));
                        }
                        if is_collapsible {
                            let lbl = if is_expanded { "Hide" } else { "Details" };
                            if ui
                                .add(egui::Button::new(egui::RichText::new(lbl).font(medium_font(10.5)).color(ACCENT_BLUE())).frame(false))
                                .clicked()
                            {
                                if is_expanded {
                                    state.expanded_system_ids.remove(&msg.id);
                                } else {
                                    state.expanded_system_ids.insert(msg.id.clone());
                                }
                            }
                        }
                    });
                    if is_collapsible && is_expanded {
                        ui.add_space(6.0);
                        egui::ScrollArea::vertical()
                            .id_salt(("sys_detail", &msg.id))
                            .max_height(220.0)
                            .show(ui, |ui| {
                                ui.label(egui::RichText::new(trimmed).font(mono_font(10.8)).color(TEXT_SECONDARY()));
                            });
                    }
                });
            });
    });
}

fn format_short_ts(iso: &str) -> String {
    if iso.len() >= 16 {
        if let Some(i) = iso.find('T') {
            if iso.len() >= i + 6 {
                return iso[i + 1..i + 6].to_string();
            }
        }
    }
    String::new()
}

fn current_model_label(models: Option<&ModelsCatalogResponse>, agent: Option<&Teammate>) -> String {
    if let Some(m) = agent.and_then(|a| a.model.as_deref()).filter(|s| !s.is_empty()) {
        return truncate_model(m);
    }
    if let Some(cat) = models {
        if let Some(m) = cat.effective_model() {
            return truncate_model(&m);
        }
    }
    "DeepSeek V4.1 Free".to_string()
}

fn truncate_model(s: &str) -> String {
    if s.chars().count() > 20 {
        format!("{}...", s.chars().take(18).collect::<String>())
    } else {
        s.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::visible_request_cards;
    use crate::models::{TeamAppSuggestion, TeamRequest};
    use std::collections::HashSet;

    fn app_card(id: &str, service: &str, status: &str) -> TeamRequest {
        TeamRequest {
            id: id.into(),
            agent_id: "a1".into(),
            kind: "recommendation".into(),
            title: format!("Connect {service}"),
            app_connection: Some(TeamAppSuggestion {
                service: service.into(),
                name: service.into(),
                reason: "test".into(),
                ..Default::default()
            }),
            status: status.into(),
            ..Default::default()
        }
    }

    #[test]
    fn keeps_open_app_connection_cards_visible() {
        let reqs = vec![
            app_card("r1", "google_calendar", "open"),
            app_card("r2", "github", "accepted"),
            app_card("r3", "gmail", "open"),
        ];
        let mut dismissed = HashSet::new();
        dismissed.insert("r3".to_string());
        let visible = visible_request_cards(&reqs, &dismissed);
        let ids: Vec<&str> = visible.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["r1"]);
    }
}
