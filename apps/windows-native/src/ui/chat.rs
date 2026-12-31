use crate::models::{
    AgentComputerStatus, ConnectedAppsResponse, CoworkCodingTask, ModelsCatalogResponse, Run,
    SkillItem, TeamArtifact, TeamConversation, TeamFolder, TeamMessage, TeamMission, TeamProgress,
    TeamRequest, TeamThread, TeamWidget, TeamWorkItem, Teammate,
};
use crate::theme::{
    auto_contrast_ink, bold_font, highlight_text_bg, is_light_mode, medium_font, mono_font, paint_curved_canvas,
    paint_status_pill, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED,
    BG_HOVER, BG_INPUT, BG_RAIL, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE,
    COWORK_BUBBLE, COWORK_BUBBLE_EDGE, COWORK_CANVAS, COWORK_COMPOSER_BORDER, COWORK_LINK,
    COWORK_MUTED, COWORK_SIDEBAR, COWORK_SOFT, COWORK_STRONG, COWORK_TEXT, SHELL_GUTTER,
    TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::a2ui::{
    doc_badge_for_name, format_bytes_short, parse_cowork_rich_blocks, show_image_preview_card,
    show_rich_block, A2uiRuntimeState, PreviewAction,
};
use crate::ui::app_logos::{extract_host_domain, AppLogoCache};
use crate::ui::computer::{show_computer_panel, ComputerPanelAction, ComputerPanelState};
use crate::ui::cowork_cards::{show_cowork_request_card, CardAction, CardInteractionState};
use crate::ui::icons::{
    paint_check, paint_chevron_down, paint_close, paint_code_brackets, paint_copy, paint_eye,
    paint_folder, paint_globe, paint_key, paint_mail, paint_mic, paint_monitor, paint_pencil,
    paint_plug, paint_plus, paint_search, paint_send_arrow, paint_sparkle, paint_stop_square,
    paint_terminal, paint_user, paint_wand, paint_waveform,
};
use crate::ui::lang_icons::{
    detect_lang_from_command, detect_lang_from_path, paint_lang_icon_mono, LangKind,
};
use crate::ui::markdown::{
    measure_markdown_width, render_rich_markdown, strip_protocol_noise, MarkdownStyle,
};
use crate::ui::mascots::{effective_avatar_for_agent, paint_agent_avatar};
use crate::ui::voice::{show_voice_stage, VoiceAction, VoiceState};
use crate::ui::AvatarExpression;
use base64::Engine as _;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit, TextureHandle,
};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct CoworkPreviewModal {
    pub key: String,
    pub title: String,
    pub subtitle: String,
    pub badge: String,
    pub html: Option<String>,
    pub url: Option<String>,
    pub external_url: Option<String>,
    pub loading: bool,
    pub error: Option<String>,
}

#[derive(Default)]
pub struct ChatState {
    pub composer_text: String,
    pub model_picker_open: bool,
    pub model_search: String,
    pub plus_menu_open: bool,
    pub refining_prompt: bool,
    pub slash_selected_idx: usize,
    pub inspector_open: bool,
    pub widgets_panel_open: bool,
    /// User-dragged width of the Cowork right panel (computer/widgets/inspector).
    /// `None` keeps each panel's sensible default width.
    pub right_panel_width: Option<f32>,
    pub active_widget_viewer: Option<(String, String)>, // (owner_conv_id, widget_id)
    pub widget_webview_rect: Option<Rect>,
    pub widget_webview_error: Option<String>,
    pub asset_preview: Option<CoworkPreviewModal>,
    pub asset_webview_rect: Option<Rect>,
    pub asset_webview_error: Option<String>,
    pub attachments: Vec<PathBuf>,
    /// Quoted/referenced messages attached to the next outgoing chat message: `(msg_id, sender_name, snippet)`.
    pub referenced_messages: Vec<(String, String, String)>,
    /// Currently open `⋯` action popover on a chat bubble: `(msg_id, trigger_pos, is_user)`.
    pub open_msg_menu: Option<(String, egui::Pos2, bool)>,
    pub selected_effort: String,
    pub last_effort_agent_id: Option<String>,
    pub show_reasoning: bool,
    pub new_thread_open: bool,
    pub new_thread_title: String,
    pub a2ui: A2uiRuntimeState,
    pub cards: CardInteractionState,
    pub copied_hint: Option<(String, f64)>,
    pub expanded_system_ids: HashSet<String>,
    pub expanded_user_prompts: HashSet<String>,
    pub image_textures: HashMap<String, (TextureHandle, [usize; 2])>,
    pub image_loading: HashSet<String>,
    pub image_failed: HashSet<String>,
    pub lightbox: Option<(String, String)>,       // (url, title)
    pub snippet_modal: Option<(String, String)>,  // (title, content)
    pub mission_modal_open: bool,
    pub mission_goal_draft: String,
    pub mission_criteria_draft: String,
    pub mission_turns_draft: String,
    pub mission_budget_draft: String,
    pub mission_banner_expanded: bool,
}

impl ChatState {
    pub fn new() -> Self {
        Self {
            selected_effort: "Medium".to_string(),
            mission_turns_draft: "12".to_string(),
            ..Default::default()
        }
    }
}

#[derive(Debug, Default)]
pub struct ChatAction {
    pub toggle_sidebar: bool,
    pub create_thread: Option<String>,
    pub send_message: Option<(String, Vec<(String, String, String)>, Vec<String>)>, // (text, files, referenced_msg_ids)
    pub refine_prompt: Option<String>,
    pub start_mission: Option<String>,
    pub start_mission_full: Option<(String, Vec<String>, u32, Option<f64>)>,
    pub pause_mission: Option<String>,
    pub resume_mission: Option<(String, Option<String>)>,
    pub cancel_mission: Option<String>,
    pub raise_mission_budget: Option<(String, f64)>,
    pub run_slash_nav: Option<String>, // "schedule" | "connect" | "profile" | "clear"
    pub stop_generation: bool,
    pub card_action: Option<CardAction>,
    pub computer_action: Option<ComputerPanelAction>,
    pub retry_message: Option<(String, i64)>, // (msg_id, attempt)
    pub delete_message: Option<String>,
    pub open_coding_run: Option<String>,
    pub open_edit_agent: Option<String>,
    pub open_tag_picker: bool,
    pub open_add_widget: bool,
    pub open_providers_settings: bool,
    pub select_conv_id: Option<String>,
    pub toggle_widget_item: Option<(String, String, usize, bool)>, // (conv_id, widget_id, item_index, done)
    pub toggle_widget_shared: Option<(String, String, bool)>,      // (conv_id, widget_id, shared)
    pub trigger_widget_action: Option<(String, String, String, String)>, // (conv_id, widget_id, action_name, prompt)
    pub delete_widget: Option<(String, String)>,                   // (conv_id, widget_id)
    pub remove_folder: Option<String>,
    pub open_artifact: Option<String>,
    pub open_url: Option<String>,
    pub open_html_preview: Option<(String, String)>, // (title, html)
    pub open_external_url: Option<String>,
    pub open_external_html: Option<(String, String)>,
    pub fetch_image_urls: Vec<String>,
    pub fetch_logo_urls: Vec<String>,
    pub save_model: Option<(String, String)>,
    pub set_effort: Option<String>,
    pub toggle_dictation: bool,
    pub toggle_voice_mode: bool,
    pub voice_action: Option<VoiceAction>,
}

fn encode_attachments(paths: &[PathBuf]) -> Vec<(String, String, String)> {
    const MAX_BYTES: u64 = 25 * 1024 * 1024;
    let mut out = Vec::new();
    for p in paths {
        let Ok(meta) = std::fs::metadata(p) else { continue };
        if meta.len() == 0 || meta.len() > MAX_BYTES {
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
            "svg" => "image/svg+xml",
            "pdf" => "application/pdf",
            "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "doc" => "application/msword",
            "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xls" => "application/vnd.ms-excel",
            "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "ppt" => "application/vnd.ms-powerpoint",
            "odt" => "application/vnd.oasis.opendocument.text",
            "ods" => "application/vnd.oasis.opendocument.spreadsheet",
            "odp" => "application/vnd.oasis.opendocument.presentation",
            "rtf" => "application/rtf",
            "zip" => "application/zip",
            "json" => "application/json",
            "csv" => "text/csv",
            "xml" => "application/xml",
            "html" | "htm" => "text/html",
            "md" => "text/markdown",
            "txt" | "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "toml" | "yaml" | "yml"
            | "css" | "scss" | "sql" | "sh" | "ps1" | "c" | "cpp" | "h" | "java" | "go"
            | "rb" | "php" | "log" => "text/plain",
            _ => "application/octet-stream",
        }
        .to_string();
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        out.push((name, mime.clone(), format!("data:{mime};base64,{b64}")));
    }
    out
}

#[derive(Debug, Clone)]
pub struct SlashCommandDef {
    pub cmd: String,
    pub label: String,
    pub desc: String,
    pub inserts_prefix: bool,
    pub is_skill: bool,
}

pub fn build_dynamic_slash_commands(skills: &[SkillItem]) -> Vec<SlashCommandDef> {
    let mut cmds = vec![
        SlashCommandDef {
            cmd: "/mission".into(),
            label: "Mission".into(),
            desc: "Start an autonomous mission goal in this chat".into(),
            inserts_prefix: true,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/compact".into(),
            label: "Compact Context".into(),
            desc: "Summarize progress and trim context to save tokens".into(),
            inserts_prefix: false,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/handoff".into(),
            label: "Handoff Task".into(),
            desc: "Hand off the next milestone to another teammate".into(),
            inserts_prefix: true,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/compare".into(),
            label: "Compare Teammates".into(),
            desc: "Ask teammates to compare independent approaches".into(),
            inserts_prefix: true,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/schedule".into(),
            label: "Schedule".into(),
            desc: "Open Schedule to create a recurring or timed task".into(),
            inserts_prefix: false,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/connect".into(),
            label: "Connections".into(),
            desc: "Manage connected apps, accounts, and custom APIs".into(),
            inserts_prefix: false,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/model".into(),
            label: "Switch Model".into(),
            desc: "Open the Model & Reasoning Effort picker".into(),
            inserts_prefix: false,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/profile".into(),
            label: "Agent Profile".into(),
            desc: "Edit active agent proactivity, learning, skills & profile".into(),
            inserts_prefix: false,
            is_skill: false,
        },
        SlashCommandDef {
            cmd: "/clear".into(),
            label: "New Session".into(),
            desc: "Start a fresh conversation with this agent".into(),
            inserts_prefix: false,
            is_skill: false,
        },
    ];
    for sk in skills {
        let slug = sk.name.trim();
        if slug.is_empty() {
            continue;
        }
        let cmd = format!("/{slug}");
        if cmds.iter().any(|c| c.cmd.eq_ignore_ascii_case(&cmd)) {
            continue;
        }
        cmds.push(SlashCommandDef {
            cmd,
            label: slug.to_string(),
            desc: if sk.description.trim().is_empty() {
                format!("Invoke {slug} skill")
            } else {
                sk.description.trim().to_string()
            },
            inserts_prefix: true,
            is_skill: true,
        });
    }
    cmds
}

pub fn filter_slash_commands<'a>(text: &str, all: &'a [SlashCommandDef]) -> Vec<&'a SlashCommandDef> {
    if !text.starts_with('/') || text.contains(char::is_whitespace) {
        return Vec::new();
    }
    let q = text.to_ascii_lowercase();
    let q_bare = &q[1..];
    all.iter()
        .filter(|c| {
            q_bare.is_empty()
                || c.cmd.to_ascii_lowercase().starts_with(&q)
                || c.label.to_ascii_lowercase().contains(q_bare)
                || c.desc.to_ascii_lowercase().contains(q_bare)
        })
        .collect()
}

fn dispatch_chat_composer(
    state: &mut ChatState,
    action: &mut ChatAction,
    agents: &[Teammate],
    active_agent: Option<&Teammate>,
    skills: &[SkillItem],
) {
    let raw = state.composer_text.trim_end_matches('\n').trim().to_string();
    if raw.is_empty() && state.attachments.is_empty() {
        state.composer_text.clear();
        return;
    }
    if raw.starts_with('/') {
        let mut parts = raw.splitn(2, char::is_whitespace);
        let cmd = parts.next().unwrap_or("").to_ascii_lowercase();
        let rest = parts.next().map(str::trim).unwrap_or("");
        match cmd.as_str() {
            "/mission" => {
                if rest.is_empty() {
                    state.mission_modal_open = true;
                    if state.mission_turns_draft.trim().is_empty() {
                        state.mission_turns_draft = "12".to_string();
                    }
                    state.composer_text.clear();
                    return;
                }
                action.start_mission = Some(rest.to_string());
                state.composer_text.clear();
                state.attachments.clear();
                return;
            }
            "/compact" => {
                let files = encode_attachments(&state.attachments);
                let prompt = if rest.is_empty() {
                    "Summarize our progress, decisions, and pending items into a concise checkpoint so we can continue with a clean context.".to_string()
                } else {
                    format!("Summarize our progress and compact context focusing on: {rest}")
                };
                action.send_message = Some((prompt, files, state.referenced_messages.iter().map(|(id, _, _)| id.clone()).collect()));
                state.composer_text.clear();
                state.attachments.clear();
                state.referenced_messages.clear();
                return;
            }
            "/handoff" => {
                let other = agents
                    .iter()
                    .find(|a| active_agent.is_none_or(|cur| cur.id != a.id))
                    .or_else(|| agents.first());
                let prefix = other.map(|a| format!("@{} ", a.name)).unwrap_or_default();
                let prompt = if rest.is_empty() {
                    format!("{prefix}Handoff request — please review the latest steps and take over the next milestone.")
                } else {
                    format!("{prefix}Handoff request — {rest}")
                };
                let files = encode_attachments(&state.attachments);
                action.send_message = Some((prompt, files, state.referenced_messages.iter().map(|(id, _, _)| id.clone()).collect()));
                state.composer_text.clear();
                state.attachments.clear();
                state.referenced_messages.clear();
                return;
            }
            "/compare" => {
                let names: String = agents.iter().take(2).map(|a| format!("@{}", a.name)).collect::<Vec<_>>().join(" ");
                let prompt = if rest.is_empty() {
                    format!("{names} Compare approaches and provide independent recommendations.").trim().to_string()
                } else {
                    format!("{names} Compare approaches and provide independent recommendations for: {rest}").trim().to_string()
                };
                let files = encode_attachments(&state.attachments);
                action.send_message = Some((prompt, files, state.referenced_messages.iter().map(|(id, _, _)| id.clone()).collect()));
                state.composer_text.clear();
                state.attachments.clear();
                state.referenced_messages.clear();
                return;
            }
            "/schedule" => {
                action.run_slash_nav = Some("schedule".into());
                state.composer_text.clear();
                return;
            }
            "/connect" => {
                action.run_slash_nav = Some("connect".into());
                state.composer_text.clear();
                return;
            }
            "/model" => {
                state.model_picker_open = true;
                state.composer_text.clear();
                return;
            }
            "/profile" => {
                action.run_slash_nav = Some("profile".into());
                state.composer_text.clear();
                return;
            }
            "/clear" => {
                action.run_slash_nav = Some("clear".into());
                state.composer_text.clear();
                return;
            }
            other_cmd => {
                let bare = &other_cmd[1..];
                if let Some(sk) = skills.iter().find(|s| s.name.eq_ignore_ascii_case(bare)) {
                    let prompt = if rest.is_empty() {
                        format!("Use the `{}` skill for this conversation.", sk.name)
                    } else {
                        format!("Use the `{}` skill: {rest}", sk.name)
                    };
                    let files = encode_attachments(&state.attachments);
                    let ref_ids: Vec<String> = state.referenced_messages.iter().map(|(id, _, _)| id.clone()).collect();
                    action.send_message = Some((prompt, files, ref_ids));
                    state.composer_text.clear();
                    state.attachments.clear();
                    state.referenced_messages.clear();
                    return;
                }
            }
        }
    }
    let files = encode_attachments(&state.attachments);
    let ref_ids: Vec<String> = state.referenced_messages.iter().map(|(id, _, _)| id.clone()).collect();
    action.send_message = Some((raw, files, ref_ids));
    state.composer_text.clear();
    state.attachments.clear();
    state.referenced_messages.clear();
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

fn handle_markdown_link(url: &str, action: &mut ChatAction) {
    if let Some(run_id) = url.strip_prefix("#run=") {
        let run_id = run_id.trim();
        if !run_id.is_empty() {
            action.open_coding_run = Some(run_id.to_string());
        }
    }
}

fn paint_cowork_panel(painter: &egui::Painter, rect: Rect) {
    let fill = if is_light_mode() { crate::theme::BG_APP() } else { COWORK_SIDEBAR() };
    painter.rect_filled(rect, CornerRadius::same(20), fill);
    painter.rect_stroke(
        rect,
        CornerRadius::same(20),
        Stroke::new(1.0, crate::theme::BORDER_SUBTLE()),
        StrokeKind::Inside,
    );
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
    _threads: &[TeamThread],
    _active_thread_id: &str,
    messages: &[TeamMessage],
    requests: &[TeamRequest],
    missions: &[TeamMission],
    progresses: &[TeamProgress],
    work_history: &[TeamWorkItem],
    coding_tasks: &[CoworkCodingTask],
    runs: &[Run],
    folders: &[TeamFolder],
    widgets: &[TeamWidget],
    all_conv_widgets: &HashMap<String, Vec<TeamWidget>>,
    artifacts: &[TeamArtifact],
    busy: bool,
    models: Option<&ModelsCatalogResponse>,
    skills: &[SkillItem],
    connected_apps: Option<&ConnectedAppsResponse>,
    app_logos: &mut AppLogoCache,
    pending_auth_links: &HashMap<String, String>,
    dismissed_request_ids: &HashSet<String>,
    ssh_fingerprints: &HashMap<String, (String, Result<String, String>)>,
    time: f64,
) -> ChatAction {
    let mut action = ChatAction::default();

    // Stage files dragged and dropped onto the Cowork Chat window.
    let dropped_paths: Vec<PathBuf> = ctx.input(|i| {
        i.raw
            .dropped_files
            .iter()
            .filter_map(|file| file.path.clone())
            .collect()
    });
    if !dropped_paths.is_empty() {
        crate::ui::coding::stage_attachments(&mut state.attachments, dropped_paths);
    }

    // Files copied in Explorer land on the clipboard as CF_HDROP (or an image as
    // PNG/DIBV5/DIB), which egui's text-only paste event drops. Catch the paste
    // gesture unconditionally so focus state stays in sync, then stage files into
    // the composer whenever it is focused or no other text input owns focus.
    if crate::ui::coding::clipboard_paste_gesture(ctx) {
        let composer_focused = ctx.memory(|m| m.has_focus(Id::new("chat_composer_input")));
        if composer_focused || !ctx.wants_keyboard_input() {
            let clipboard_paths = crate::ui::coding::clipboard_attachment_paths();
            if crate::ui::coding::stage_attachments(&mut state.attachments, clipboard_paths) > 0 {
                state.plus_menu_open = false;
                ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
            }
        }
    }

    let active_conv = active_conv_id.and_then(|id| conversations.iter().find(|c| c.id == id));
    let active_agent = active_conv
        .and_then(|c| c.member_ids.first())
        .and_then(|aid| agents.iter().find(|a| &a.id == aid))
        .or_else(|| agents.first());
    let agent_name = active_agent.map(|a| a.name.as_str()).unwrap_or("Assistant");

    // Keep composer effort pill synced with the active agent's saved effort when switching agents.
    if let Some(a) = active_agent {
        if state.last_effort_agent_id.as_deref() != Some(a.id.as_str()) {
            state.last_effort_agent_id = Some(a.id.clone());
            state.selected_effort = match a.effort.as_deref().unwrap_or("medium").to_ascii_lowercase().as_str() {
                "low" => "Low".to_string(),
                "high" => "High".to_string(),
                "max" => "Max".to_string(),
                _ => "Medium".to_string(),
            };
        }
    }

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
    let mut plus_btn_anchor = pos2(60.0, 620.0);
    let mut plus_btn_rect = Rect::NOTHING;
    let mut slash_menu_anchor = pos2(60.0, 620.0);
    let mut slash_menu_width = 360.0_f32;
    let all_slash_cmds = build_dynamic_slash_commands(skills);
    let slash_matches_count = filter_slash_commands(&state.composer_text, &all_slash_cmds).len();
    state.widget_webview_rect = None;
    state.asset_webview_rect = None;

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
            let default_right_panel_w = if comp_docked {
                380.0_f32.min((full.width() * 0.42).max(290.0))
            } else if state.widgets_panel_open {
                316.0
            } else if state.inspector_open {
                276.0
            } else {
                0.0
            };
            let max_right_panel_w = (full.width() - 260.0).clamp(220.0, 780.0);
            let min_right_panel_w = 220.0_f32.min(max_right_panel_w);
            let right_panel_w = if default_right_panel_w > 0.0 {
                state
                    .right_panel_width
                    .unwrap_or(default_right_panel_w)
                    .clamp(min_right_panel_w, max_right_panel_w)
            } else {
                0.0
            };
            let right_gap = if right_panel_w > 0.0 { SHELL_GUTTER } else { 0.0 };
            let canvas_rect = Rect::from_min_max(full.min, pos2(full.max.x - right_panel_w - right_gap, full.max.y));
            let right_panel_rect = Rect::from_min_max(pos2(full.max.x - right_panel_w, full.min.y), full.max);

            // Signature curved workspace frame starts directly beneath the single unified top bar.
            let chat_canvas_rect = canvas_rect;
            paint_curved_canvas(ui.painter(), chat_canvas_rect);
            if !is_light_mode() {
                ui.painter().rect_filled(
                    chat_canvas_rect,
                    CornerRadius::same(crate::theme::CANVAS_RADIUS),
                    COWORK_CANVAS(),
                );
                ui.painter().rect_stroke(
                    chat_canvas_rect,
                    CornerRadius::same(crate::theme::CANVAS_RADIUS),
                    Stroke::new(1.0, BORDER_SUBTLE()),
                    StrokeKind::Inside,
                );
            }

            let _ = (sidebar_open, comp_running, comp_handoff);
            let chat_col = Rect::from_min_max(
                pos2(chat_canvas_rect.min.x + 2.0, chat_canvas_rect.min.y + 2.0),
                pos2(chat_canvas_rect.max.x - 2.0, chat_canvas_rect.max.y - 2.0),
            );
            let voice_h = voice_state.stage_height();
            let composer_col_w = (chat_col.width() - 48.0).clamp(260.0, 780.0);
            let chat_text_width = (composer_col_w - 32.0).max(160.0);
            let chat_rows = crate::ui::wrapped_text_rows(ctx, &state.composer_text, chat_text_width).clamp(1, 8);
            let pill_h = 56.0 + chat_rows as f32 * 20.0;
            let composer_h = pill_h + 30.0
                + if state.attachments.is_empty() { 0.0 } else { 36.0 }
                + if state.referenced_messages.is_empty() { 0.0 } else { 32.0 }
                + if voice_h > 0.0 { voice_h + 8.0 } else { 0.0 };
            model_btn_anchor = pos2(chat_col.center().x - composer_col_w * 0.5 + 48.0, chat_col.max.y - 60.0);
            let composer_rect = Rect::from_min_max(pos2(chat_col.min.x, chat_col.max.y - composer_h), chat_col.max);

            let active_mission = missions
                .iter()
                .find(|m| m.status == "blocked")
                .or_else(|| missions.iter().find(|m| m.status == "running"))
                .or_else(|| missions.iter().find(|m| m.status == "paused"))
                .or_else(|| missions.iter().find(|m| m.status == "failed" && m.stopped_for_budget));
            let blocked_mission_id = missions
                .iter()
                .find(|m| m.status == "blocked")
                .map(|m| m.id.as_str());
            let mission_banner_h = if let Some(m) = active_mission {
                let extra = if state.mission_banner_expanded && !m.criteria.is_empty() {
                    (m.criteria.len().min(6) as f32 * 18.0) + 10.0
                } else {
                    0.0
                };
                66.0 + extra
            } else {
                0.0
            };
            let banner_rect = Rect::from_min_max(chat_col.min, pos2(chat_col.max.x, chat_col.min.y + mission_banner_h));
            let timeline_rect = Rect::from_min_max(pos2(chat_col.min.x, banner_rect.max.y), pos2(chat_col.max.x, composer_rect.min.y));

            if let Some(m) = active_mission {
                let b_row_w = (banner_rect.width() - 32.0).clamp(260.0, 800.0);
                let b_pad = ((banner_rect.width() - b_row_w) * 0.5).max(16.0);
                let (status_label, status_col) = match m.status.as_str() {
                    "running" => ("Running", ACCENT_GREEN()),
                    "blocked" => ("Needs input", ACCENT_AMBER()),
                    "paused" => ("Paused", ACCENT_BLUE()),
                    _ => ("Budget reached", ACCENT_RED()),
                };
                let criteria_total = m.criteria.len();
                let criteria_done = m.criteria_met.iter().filter(|&&v| v).count();
                let mut meta = format!("Session {}/{}", m.turns, m.max_turns.max(1));
                if criteria_total > 0 {
                    meta.push_str(&format!(" · {criteria_done}/{criteria_total} criteria"));
                }
                if let Some(spent) = m.budget_spent_usd {
                    if let Some(b) = &m.budget {
                        meta.push_str(&format!(" · ${spent:.2} / ${:.2}", b.max_cost_usd));
                    } else {
                        meta.push_str(&format!(" · ${spent:.2}"));
                    }
                }
                let detail = if m.status == "blocked" {
                    m.blockers.as_deref().unwrap_or(&m.progress)
                } else if m.status == "failed" {
                    m.result.as_deref().unwrap_or(&m.progress)
                } else if !m.progress.trim().is_empty() {
                    m.progress.as_str()
                } else {
                    "Working autonomously toward this goal…"
                };
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(banner_rect), |ui| {
                    ui.set_clip_rect(banner_rect);
                    ui.add_space(6.0);
                    ui.horizontal(|ui| {
                        ui.add_space(b_pad);
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, with_alpha(status_col, 115)))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::symmetric(12, 8))
                            .show(ui, |ui| {
                                ui.set_width((b_row_w - 24.0).max(220.0));
                                ui.vertical(|ui| {
                                    ui.horizontal(|ui| {
                                        let (dr, _) = ui.allocate_exact_size(vec2(8.0, 8.0), Sense::hover());
                                        ui.painter().circle_filled(dr.center(), 3.5, status_col);
                                        ui.label(egui::RichText::new(status_label).font(bold_font(11.5)).color(status_col));
                                        let goal_preview = if m.goal.chars().count() > 54 {
                                            format!("{}…", m.goal.chars().take(53).collect::<String>())
                                        } else {
                                            m.goal.clone()
                                        };
                                        ui.label(egui::RichText::new(goal_preview).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                        ui.label(egui::RichText::new(&meta).font(mono_font(10.5)).color(TEXT_MUTED()));
                                        if criteria_total > 0 {
                                            let toggle_lbl = if state.mission_banner_expanded { "Hide" } else { "Criteria" };
                                            if ui
                                                .add(
                                                    egui::Button::new(egui::RichText::new(toggle_lbl).font(medium_font(10.5)).color(COWORK_LINK()))
                                                        .fill(Color32::TRANSPARENT)
                                                        .frame(false),
                                                )
                                                .clicked()
                                            {
                                                state.mission_banner_expanded = !state.mission_banner_expanded;
                                            }
                                        }
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.spacing_mut().item_spacing.x = 6.0;
                                            if matches!(m.status.as_str(), "running" | "paused" | "blocked") {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Cancel").font(medium_font(11.0)).color(ACCENT_RED()))
                                                            .fill(with_alpha(ACCENT_RED(), 18))
                                                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 70)))
                                                            .corner_radius(CornerRadius::same(7)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.cancel_mission = Some(m.id.clone());
                                                }
                                            }
                                            if m.status == "running" {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Pause").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                                            .fill(BG_ELEVATED())
                                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                            .corner_radius(CornerRadius::same(7)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.pause_mission = Some(m.id.clone());
                                                }
                                            } else if m.status == "paused" || m.status == "blocked" {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Resume").font(medium_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(7)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.resume_mission = Some((m.id.clone(), None));
                                                }
                                            } else if m.status == "failed" && m.stopped_for_budget {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("+$5 & Resume").font(medium_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(7)),
                                                    )
                                                    .clicked()
                                                {
                                                    let base = m.budget.as_ref().map(|b| b.max_cost_usd).unwrap_or(0.0).max(m.budget_spent_usd.unwrap_or(0.0));
                                                    action.raise_mission_budget = Some((m.id.clone(), ((base + 5.0) * 100.0).round() / 100.0));
                                                }
                                            }
                                        });
                                    });
                                    let detail_line = detail.lines().next().unwrap_or(detail).trim();
                                    let detail_short = if detail_line.chars().count() > 110 {
                                        format!("{}…", detail_line.chars().take(109).collect::<String>())
                                    } else {
                                        detail_line.to_string()
                                    };
                                    ui.add_space(2.0);
                                    ui.label(egui::RichText::new(detail_short).font(regular_font(11.0)).color(TEXT_MUTED()));
                                    if state.mission_banner_expanded && !m.criteria.is_empty() {
                                        ui.add_space(4.0);
                                        for (i, crit) in m.criteria.iter().take(6).enumerate() {
                                            let met = m.criteria_met.get(i).copied().unwrap_or(false);
                                            let mark = if met { "✓" } else { "○" };
                                            let col = if met { ACCENT_GREEN() } else { TEXT_MUTED() };
                                            ui.label(egui::RichText::new(format!("{mark} {crit}")).font(regular_font(11.0)).color(col));
                                        }
                                    }
                                });
                            });
                    });
                });
            }

            if state.mission_modal_open {
                let mut close_mm = ctx.input(|i| i.key_pressed(Key::Escape));
                let mut submit_mm = false;
                egui::Window::new("new_mission_modal")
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
                            .inner_margin(egui::Margin::same(16))
                            .shadow(egui::epaint::Shadow {
                                offset: [0, 14],
                                blur: 34,
                                spread: 0,
                                color: crate::theme::popover_shadow().color,
                            }),
                    )
                    .show(ctx, |ui| {
                        ui.set_width(400.0);
                        ui.label(egui::RichText::new("New Autonomous Mission").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                        ui.label(
                            egui::RichText::new("The teammate works across bounded sessions until every criterion is met, paused, or out of budget.")
                                .font(regular_font(11.0))
                                .color(TEXT_MUTED()),
                        );
                        ui.add_space(10.0);
                        ui.label(egui::RichText::new("Goal").font(medium_font(11.5)).color(TEXT_SECONDARY()));
                        ui.add(
                            TextEdit::multiline(&mut state.mission_goal_draft)
                                .desired_rows(3)
                                .desired_width(f32::INFINITY)
                                .hint_text("Describe what done looks like…"),
                        );
                        ui.add_space(8.0);
                        ui.label(egui::RichText::new("Acceptance criteria (optional, one per line)").font(medium_font(11.5)).color(TEXT_SECONDARY()));
                        ui.add(
                            TextEdit::multiline(&mut state.mission_criteria_draft)
                                .desired_rows(3)
                                .desired_width(f32::INFINITY)
                                .hint_text("Build succeeds\nAll tests pass"),
                        );
                        ui.add_space(8.0);
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.label(egui::RichText::new("Max sessions").font(medium_font(11.0)).color(TEXT_SECONDARY()));
                                ui.add(TextEdit::singleline(&mut state.mission_turns_draft).desired_width(110.0).hint_text("12"));
                            });
                            ui.add_space(12.0);
                            ui.vertical(|ui| {
                                ui.label(egui::RichText::new("Spend cap USD (optional)").font(medium_font(11.0)).color(TEXT_SECONDARY()));
                                ui.add(TextEdit::singleline(&mut state.mission_budget_draft).desired_width(150.0).hint_text("5.00"));
                            });
                        });
                        ui.add_space(12.0);
                        ui.horizontal(|ui| {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let can_start = !state.mission_goal_draft.trim().is_empty();
                                if ui
                                    .add_enabled(
                                        can_start,
                                        egui::Button::new(egui::RichText::new("Start mission").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(if can_start { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                            .corner_radius(CornerRadius::same(8)),
                                    )
                                    .clicked()
                                {
                                    submit_mm = true;
                                }
                                if ui.add(egui::Button::new("Cancel").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                                    close_mm = true;
                                }
                            });
                        });
                    });
                if submit_mm && !state.mission_goal_draft.trim().is_empty() {
                    let criteria: Vec<String> = state
                        .mission_criteria_draft
                        .lines()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .collect();
                    let max_turns = state.mission_turns_draft.trim().parse::<u32>().ok().filter(|&n| n >= 1).unwrap_or(12);
                    let budget = state
                        .mission_budget_draft
                        .trim()
                        .trim_start_matches('$')
                        .parse::<f64>()
                        .ok()
                        .filter(|b| b.is_finite() && *b > 0.0);
                    action.start_mission_full = Some((state.mission_goal_draft.trim().to_string(), criteria, max_turns, budget));
                    state.mission_goal_draft.clear();
                    state.mission_criteria_draft.clear();
                    state.mission_turns_draft = "12".to_string();
                    state.mission_budget_draft.clear();
                    state.mission_modal_open = false;
                } else if close_mm {
                    state.mission_modal_open = false;
                }
            }

            if state.new_thread_open {
                let mut close_th = ctx.input(|i| i.key_pressed(Key::Escape));
                let mut submit_th = false;
                egui::Window::new("new_thread_modal")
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
                            .inner_margin(egui::Margin::same(16))
                            .shadow(egui::epaint::Shadow {
                                offset: [0, 14],
                                blur: 34,
                                spread: 0,
                                color: crate::theme::popover_shadow().color,
                            }),
                    )
                    .show(ctx, |ui| {
                        ui.set_width(320.0);
                        ui.label(egui::RichText::new("New Thread").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                        ui.label(egui::RichText::new("Branch a focused sub-thread inside this conversation.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        ui.add_space(10.0);
                        let resp = ui.add(
                            TextEdit::singleline(&mut state.new_thread_title)
                                .id(Id::new("new_thread_title_input"))
                                .hint_text("Thread topic…")
                                .desired_width(f32::INFINITY),
                        );
                        if resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                            submit_th = true;
                        }
                        ui.add_space(10.0);
                        ui.horizontal(|ui| {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let can_create = !state.new_thread_title.trim().is_empty();
                                if ui
                                    .add_enabled(
                                        can_create,
                                        egui::Button::new(egui::RichText::new("Create Thread").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(if can_create { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                            .corner_radius(CornerRadius::same(8)),
                                    )
                                    .clicked()
                                {
                                    submit_th = true;
                                }
                                if ui.add(egui::Button::new("Cancel").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                                    close_th = true;
                                }
                            });
                        });
                    });
                if submit_th && !state.new_thread_title.trim().is_empty() {
                    action.create_thread = Some(state.new_thread_title.trim().to_string());
                    state.new_thread_title.clear();
                    state.new_thread_open = false;
                } else if close_th {
                    state.new_thread_open = false;
                }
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

                        let last_visible_id = messages
                            .iter()
                            .rev()
                            .find(|m| !m.is_voice_only())
                            .map(|m| m.id.clone());
                        for msg in messages.iter().filter(|m| !m.is_voice_only()) {
                            if msg.role == "system" {
                                let is_latest = last_visible_id.as_deref() == Some(msg.id.as_str());
                                ui.horizontal(|ui| {
                                    ui.add_space(row_pad);
                                    show_system_event_row(
                                        ui,
                                        state,
                                        msg,
                                        artifacts,
                                        coding_tasks,
                                        runs,
                                        is_latest,
                                        if open_req_count == 0 { blocked_mission_id } else { None },
                                        row_w,
                                        time,
                                        &mut action,
                                    );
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
                                    messages,
                                    msg_agent,
                                    artifacts,
                                    row_w,
                                    time,
                                    &mut action,
                                    &mut triggered_a2ui,
                                );
                                if let Some(txt) = triggered_a2ui {
                                    action.send_message = Some((txt, Vec::new(), Vec::new()));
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
                                let (activity_icon, status_label) = resolve_live_activity(
                                    prog,
                                    &cleaned_prog,
                                    is_status_placeholder,
                                    has_streaming_prose,
                                );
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
                                    let halo_alpha = (36.0 + pulse * 62.0) as u8;
                                    let silver_halo = if is_light_mode() {
                                        Color32::from_rgb(0x94, 0xA3, 0xB8)
                                    } else {
                                        Color32::from_rgb(0xD8, 0xDF, 0xEC)
                                    };
                                    ui.painter().circle_stroke(
                                        ar.center(),
                                        halo_r,
                                        Stroke::new(1.5, with_alpha(silver_halo, halo_alpha)),
                                    );
                                    let av_r = Rect::from_center_size(ar.center(), vec2(26.0, 26.0));
                                    paint_agent_avatar(ui.ctx(), ui.painter(), av_r, p_agent, expr, time, if has_streaming_prose { 0.45 } else { 0.3 });
                                    ui.add_space(10.0);
                                    ui.vertical(|ui| {
                                        ui.add_space(4.0);
                                        let prefix_name = if !prog.agent_name.trim().is_empty() && active_list.len() > 1 {
                                            Some(prog.agent_name.as_str())
                                        } else {
                                            None
                                        };
                                        paint_silver_shimmer_activity_row(
                                            ui,
                                            app_logos,
                                            &activity_icon,
                                            prefix_name,
                                            &status_label,
                                            (content_max - 54.0).max(180.0),
                                            time,
                                            &mut action.fetch_logo_urls,
                                        );

                                        // Live streaming text inside the SAME soft faded colorless bubble.
                                        if has_streaming_prose {
                                            ui.add_space(5.0);
                                            let live_md_style = MarkdownStyle {
                                                body_size: 14.5,
                                                text_color: COWORK_TEXT(),
                                                strong_color: COWORK_STRONG(),
                                                muted_color: COWORK_SOFT(),
                                                accent_color: COWORK_SOFT(),
                                                code_bg: BG_ELEVATED(),
                                                code_fg: COWORK_STRONG(),
                                                quote_bg: BG_CARD(),
                                                link_color: COWORK_LINK(),
                                                highlight_bg: highlight_text_bg(),
                                                highlight_fg: COWORK_STRONG(),
                                                thick_body: false,
                                            };
                                            let blocks = parse_cowork_rich_blocks(&cleaned_prog, true);
                                            let mut p_actions = Vec::new();
                                            egui::Frame::NONE
                                                .fill(COWORK_BUBBLE())
                                                .stroke(Stroke::new(1.0, COWORK_BUBBLE_EDGE()))
                                                .corner_radius(CornerRadius::same(16))
                                                .inner_margin(egui::Margin::symmetric(18, 14))
                                                .show(ui, |ui| {
                                                    ui.set_max_width(content_max - 48.0);
                                                    let inner_w = (content_max - 80.0).max(200.0);
                                                    for (bi, blk) in blocks.iter().enumerate() {
                                                        if let crate::ui::a2ui::RichBlock::Text(t) = blk {
                                                            if let Some(url) = render_rich_markdown(ui, t, &live_md_style, inner_w) {
                                                                handle_markdown_link(&url, &mut action);
                                                            }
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
                                                        ui.painter().rect_filled(cr, CornerRadius::same(2), with_alpha(COWORK_MUTED(), 190));
                                                    }
                                                });
                                            dispatch_preview_actions(state, &mut action, p_actions);
                                        }

                                        if let Some(reason) = prog.reasoning.as_deref().filter(|s| !s.trim().is_empty()) {
                                            if ui
                                                .add(egui::Button::new(egui::RichText::new(if state.show_reasoning { "Hide reasoning" } else { "Show reasoning" }).font(regular_font(12.0)).color(COWORK_MUTED())).frame(false))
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
                                ui.add_space(row_pad + 4.0);
                                let (ar, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::hover());
                                paint_agent_avatar(
                                    ui.ctx(),
                                    ui.painter(),
                                    ar,
                                    active_agent,
                                    AvatarExpression::Idle,
                                    time,
                                    0.2,
                                );
                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("Waiting").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                ui.label(egui::RichText::new("for your answer").font(regular_font(12.5)).color(TEXT_MUTED()));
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

                        ui.add_space(28.0);
                    });
            });

            // 3. Bottom-Pinned Voice Stage + Pill Composer.
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(composer_rect), |ui| {
                if voice_state.active {
                    let stage_rect = Rect::from_min_max(
                        pos2(composer_rect.min.x + 20.0, composer_rect.min.y + 4.0),
                        pos2(
                            composer_rect.max.x - 20.0,
                            composer_rect.max.y - pill_h - 12.0 - 8.0 - if state.attachments.is_empty() { 0.0 } else { 36.0 },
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
                if !state.referenced_messages.is_empty() {
                    let comp_left_ref = composer_rect.center().x - composer_col_w * 0.5;
                    ui.horizontal(|ui| {
                        ui.add_space((comp_left_ref - composer_rect.min.x).max(20.0));
                        let mut remove_ref = None;
                        for (i, (_rid, sender, snippet)) in state.referenced_messages.iter().enumerate() {
                            egui::Frame::NONE
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_COBALT(), 110)))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::symmetric(8, 3))
                                .show(ui, |ui| {
                                    ui.horizontal(|ui| {
                                        ui.spacing_mut().item_spacing.x = 5.0;
                                        ui.label(egui::RichText::new(format!("↩ {sender}:")).font(medium_font(10.8)).color(ACCENT_COBALT()));
                                        ui.label(egui::RichText::new(snippet).font(regular_font(10.8)).color(TEXT_SECONDARY()));
                                        if ui.add(egui::Button::new(egui::RichText::new("×").color(TEXT_MUTED())).frame(false)).clicked() {
                                            remove_ref = Some(i);
                                        }
                                    });
                                });
                        }
                        if let Some(idx) = remove_ref {
                            state.referenced_messages.remove(idx);
                        }
                    });
                    ui.add_space(4.0);
                }
                let comp_left = composer_rect.center().x - composer_col_w * 0.5;
                if !state.attachments.is_empty() {
                    let chip_y = composer_rect.max.y - 18.0 - pill_h - 34.0;
                    let chip_rect = Rect::from_min_max(
                        pos2(comp_left, chip_y),
                        pos2(comp_left + composer_col_w, chip_y + 32.0),
                    );
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(chip_rect), |ui| {
                        egui::ScrollArea::horizontal()
                            .id_salt("chat_staged_attach_scroll")
                            .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    crate::ui::coding::show_staged_attachment_chips(ui, &mut state.attachments);
                                });
                            });
                    });
                }

                let pill_rect = Rect::from_min_max(
                    pos2(comp_left, composer_rect.max.y - 18.0 - pill_h),
                    pos2(comp_left + composer_col_w, composer_rect.max.y - 18.0),
                );
                let composer_focused = ui.memory(|m| m.has_focus(Id::new("chat_composer_input")));
                ui.painter().rect_filled(pill_rect, CornerRadius::same(16), Color32::TRANSPARENT);
                ui.painter().rect_stroke(
                    pill_rect,
                    CornerRadius::same(16),
                    Stroke::new(
                        1.0,
                        if composer_focused {
                            COWORK_COMPOSER_BORDER()
                        } else {
                            with_alpha(COWORK_COMPOSER_BORDER(), 195)
                        },
                    ),
                    StrokeKind::Inside,
                );

                // Bottom toolbar row inside the composer: left = + menu (files, tag folder, /mission, / commands) + Model/Effort; right = Voice + Mic + crisp circular Send.
                let toolbar_y = pill_rect.max.y - 20.0;
                let plus_r = Rect::from_center_size(pos2(pill_rect.min.x + 22.0, toolbar_y), vec2(26.0, 26.0));
                plus_btn_rect = plus_r;
                plus_btn_anchor = pos2(pill_rect.min.x, pill_rect.min.y - 8.0);
                slash_menu_anchor = pos2(pill_rect.min.x, pill_rect.min.y - 8.0);
                slash_menu_width = pill_rect.width().clamp(280.0, 440.0);
                let presp = ui
                    .interact(plus_r, Id::new("composer_attach"), Sense::click())
                    .on_hover_text("Attach files, tag folder, /mission, or / commands");
                if state.plus_menu_open || presp.hovered() {
                    ui.painter().rect_filled(plus_r, CornerRadius::same(6), BG_ELEVATED());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(
                    ui.painter(),
                    plus_r.center(),
                    12.0,
                    if state.plus_menu_open || presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if presp.clicked() {
                    state.plus_menu_open = !state.plus_menu_open;
                    if state.plus_menu_open {
                        state.model_picker_open = false;
                    }
                }

                // Model & Effort selector with true model lab icon.
                let model_display = current_model_label(models, active_agent);
                let active_model_id = active_agent
                    .and_then(|a| a.model.as_deref())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .or_else(|| models.and_then(ModelsCatalogResponse::effective_model))
                    .unwrap_or_default();
                let active_prov_id = active_agent
                    .and_then(|a| a.provider.as_deref())
                    .filter(|s| !s.trim().is_empty())
                    .map(String::from)
                    .or_else(|| models.and_then(ModelsCatalogResponse::effective_provider));
                let selector_text = format!("{model_display}  {}", state.selected_effort);
                let sel_max_w = (pill_rect.width() - 208.0).clamp(118.0, 260.0);
                let sel_w = (selector_text.len() as f32 * 5.9 + 46.0).clamp(118.0, sel_max_w);
                let sr = Rect::from_min_size(pos2(plus_r.max.x + 6.0, toolbar_y - 12.0), vec2(sel_w, 24.0));
                model_btn_rect = sr;
                model_btn_anchor = pos2(sr.min.x, pill_rect.min.y - 8.0);
                let sresp = ui.interact(sr, Id::new("chat_composer_model_btn"), Sense::click());
                if state.model_picker_open || sresp.hovered() {
                    ui.painter().rect_filled(sr, CornerRadius::same(8), BG_ELEVATED());
                }
                let icon_rect = Rect::from_center_size(pos2(sr.min.x + 12.0, sr.center().y), vec2(15.0, 15.0));
                if let Some(cat) = models {
                    if !active_model_id.is_empty() {
                        let (bid, iurl) = cat.resolve_model_brand(active_prov_id.as_deref(), &active_model_id);
                        app_logos.paint_model_brand_icon(ui.painter(), icon_rect, &bid, &iurl, &mut action.fetch_logo_urls);
                    } else {
                        paint_sparkle(ui.painter(), icon_rect.center(), 11.0, ACCENT_COBALT());
                    }
                } else {
                    paint_sparkle(ui.painter(), icon_rect.center(), 11.0, ACCENT_COBALT());
                }
                let max_mc = ((sr.width() - 40.0) / 5.9).max(8.0) as usize;
                let clip_sel: String = if selector_text.chars().count() > max_mc {
                    format!("{}…", selector_text.chars().take(max_mc.saturating_sub(1)).collect::<String>())
                } else {
                    selector_text
                };
                ui.painter().text(
                    pos2(sr.min.x + 25.0, sr.center().y),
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
                    if state.model_picker_open {
                        state.plus_menu_open = false;
                    }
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
                        dispatch_chat_composer(state, &mut action, agents, active_agent, skills);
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

                // Refine Prompt wand button in Cowork Chat composer
                let can_refine = !state.refining_prompt && !state.composer_text.trim().is_empty();
                let refine_r = Rect::from_center_size(pos2(wave_r.min.x - 16.0, toolbar_y), vec2(26.0, 26.0));
                let refine_resp = ui
                    .interact(refine_r, Id::new("chat_composer_refine_btn"), Sense::click())
                    .on_hover_text(if state.refining_prompt {
                        "Refining prompt with AI…"
                    } else if can_refine {
                        "Refine prompt with AI"
                    } else {
                        "Type a prompt first to refine it with AI"
                    });
                if state.refining_prompt {
                    let pulse = (140.0 + ((time * 5.0).sin() as f32 * 0.5 + 0.5) * 100.0) as u8;
                    ui.painter().circle_filled(refine_r.center(), 12.0, with_alpha(ACCENT_COBALT(), 42));
                    paint_wand(ui.painter(), refine_r.center(), 12.5, with_alpha(ACCENT_COBALT(), pulse));
                    ui.ctx().request_repaint();
                } else {
                    if can_refine && refine_resp.hovered() {
                        ui.painter().circle_filled(refine_r.center(), 12.0, BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    let wand_col = if !can_refine {
                        TEXT_FAINT()
                    } else if refine_resp.hovered() {
                        ACCENT_COBALT()
                    } else {
                        TEXT_MUTED()
                    };
                    paint_wand(ui.painter(), refine_r.center(), 12.5, wand_col);
                    if can_refine && refine_resp.clicked() {
                        state.refining_prompt = true;
                        action.refine_prompt = Some(state.composer_text.trim().to_string());
                    }
                }

                let edit_rect = Rect::from_min_max(
                    pos2(pill_rect.min.x + 14.0, pill_rect.min.y + 8.0),
                    pos2(pill_rect.max.x - 14.0, toolbar_y - 16.0),
                );
                let hint = if open_req_count > 0 {
                    "Type your answer".to_string()
                } else if blocked_mission_id.is_some() {
                    "Reply with guidance to unblock the mission…".to_string()
                } else {
                    format!("Message {agent_name}, / for commands & missions")
                };
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                    ui.visuals_mut().extreme_bg_color = Color32::TRANSPARENT;
                    let tag_accent = crate::theme::parse_hex_color(
                        active_agent.and_then(|a| a.avatar.color.as_deref()),
                        ACCENT_COBALT(),
                    );
                    let mut composer_layouter = |ui: &egui::Ui, text: &str, wrap_width: f32| {
                        crate::ui::tag_picker::layout_highlighted_composer(ui, text, wrap_width, tag_accent)
                    };
                    egui::ScrollArea::vertical()
                        .id_salt("chat_composer_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            let resp = ui.add(
                                TextEdit::multiline(&mut state.composer_text)
                                    .id(Id::new("chat_composer_input"))
                                    .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                                    .frame(false)
                                    .background_color(Color32::TRANSPARENT)
                                    .layouter(&mut composer_layouter)
                                    .desired_rows(chat_rows)
                                    .desired_width(edit_rect.width()),
                            );
                            if resp.has_focus() && slash_matches_count > 0 {
                                if ui.input(|i| i.key_pressed(Key::ArrowDown)) {
                                    state.slash_selected_idx = (state.slash_selected_idx + 1) % slash_matches_count;
                                }
                                if ui.input(|i| i.key_pressed(Key::ArrowUp)) {
                                    state.slash_selected_idx = (state.slash_selected_idx + slash_matches_count - 1) % slash_matches_count;
                                }
                                if ui.input(|i| i.key_pressed(Key::Tab)) {
                                    let matches = filter_slash_commands(&state.composer_text, &all_slash_cmds);
                                    if let Some(chosen) = matches.get(state.slash_selected_idx % matches.len()) {
                                        state.composer_text = if chosen.inserts_prefix {
                                            format!("{} ", chosen.cmd)
                                        } else {
                                            chosen.cmd.clone()
                                        };
                                    }
                                }
                            }
                            if resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter) && !i.modifiers.shift) {
                                let trimmed = state.composer_text.trim_end_matches('\n').trim();
                                let matches = filter_slash_commands(trimmed, &all_slash_cmds);
                                let exact = matches.iter().any(|c| c.cmd.eq_ignore_ascii_case(trimmed));
                                if !matches.is_empty() && !exact {
                                    if let Some(chosen) = matches.get(state.slash_selected_idx % matches.len()) {
                                        if chosen.inserts_prefix {
                                            state.composer_text = format!("{} ", chosen.cmd);
                                        } else {
                                            state.composer_text = chosen.cmd.clone();
                                            dispatch_chat_composer(state, &mut action, agents, active_agent, skills);
                                        }
                                    }
                                } else {
                                    dispatch_chat_composer(state, &mut action, agents, active_agent, skills);
                                }
                            }
                        });
                });
            });

            // Drag-and-drop affordance: highlight the composer while files hover the window.
            if ctx.input(|i| !i.raw.hovered_files.is_empty()) {
                let drop_rect = composer_rect.expand2(vec2(6.0, 6.0));
                ui.painter().rect_filled(drop_rect, CornerRadius::same(20), with_alpha(ACCENT_COBALT(), 26));
                ui.painter().rect_stroke(
                    drop_rect,
                    CornerRadius::same(20),
                    Stroke::new(1.5, ACCENT_COBALT()),
                    StrokeKind::Inside,
                );
                ui.painter().text(
                    drop_rect.center(),
                    Align2::CENTER_CENTER,
                    "Drop files or images to attach",
                    bold_font(13.0),
                    TEXT_PRIMARY(),
                );
            }

            // 4. Right Pane: Docked Computer Panel OR Inspector Drawer in a curved frame.
            if comp_docked {
                paint_cowork_panel(ui.painter(), right_panel_rect);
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
            } else if state.widgets_panel_open {
                paint_cowork_panel(ui.painter(), right_panel_rect);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_panel_rect.shrink(14.0)), |ui| {
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new("Widgets").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let (xr, xresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                            if xresp.hovered() {
                                ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                            if xresp.clicked() {
                                state.widgets_panel_open = false;
                            }
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("+ Add")
                                            .font(bold_font(11.0))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(7))
                                    .min_size(vec2(58.0, 24.0)),
                                )
                                .on_hover_text("Create a new widget card")
                                .clicked()
                            {
                                action.open_add_widget = true;
                            }
                        });
                    });
                    ui.add_space(4.0);
                    ui.label(
                        egui::RichText::new("Live notes, checklists, stats, links, and apps pinned to your chats.")
                            .font(regular_font(11.0))
                            .color(TEXT_MUTED()),
                    );
                    ui.add_space(10.0);

                    // Collect active conversation widgets + any shared widgets + widgets from other conversations.
                    let active_cid = active_conv_id.unwrap_or("");
                    let mut seen_ids: HashSet<String> = HashSet::new();
                    let mut primary_widgets: Vec<(String, &TeamWidget)> = Vec::new();
                    for w in widgets {
                        if seen_ids.insert(w.id.clone()) {
                            let owner = if w.conversation_id.is_empty() {
                                active_cid.to_string()
                            } else {
                                w.conversation_id.clone()
                            };
                            primary_widgets.push((owner, w));
                        }
                    }
                    for (cid, list) in all_conv_widgets {
                        for w in list {
                            if w.shared && seen_ids.insert(w.id.clone()) {
                                let owner = if w.conversation_id.is_empty() {
                                    cid.clone()
                                } else {
                                    w.conversation_id.clone()
                                };
                                primary_widgets.push((owner, w));
                            }
                        }
                    }
                    let mut other_widgets: Vec<(String, String, &TeamWidget)> = Vec::new();
                    for (cid, list) in all_conv_widgets {
                        if cid == active_cid {
                            continue;
                        }
                        let conv_title = conversations
                            .iter()
                            .find(|c| c.id == *cid)
                            .map(|c| {
                                if c.title.trim().is_empty() {
                                    "Chat".to_string()
                                } else {
                                    c.title.clone()
                                }
                            })
                            .unwrap_or_else(|| "Chat".to_string());
                        for w in list {
                            if seen_ids.insert(w.id.clone()) {
                                other_widgets.push((cid.clone(), conv_title.clone(), w));
                            }
                        }
                    }

                    egui::ScrollArea::vertical()
                        .id_salt("widgets_drawer_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            if primary_widgets.is_empty() && other_widgets.is_empty() {
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(14))
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        ui.label(egui::RichText::new("No widgets created yet").font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Click + Add above or More → Add Widget to pin a note, checklist, progress tracker, stats card, or link list.")
                                                .font(regular_font(11.0))
                                                .color(TEXT_MUTED()),
                                        );
                                    });
                            } else {
                                if !primary_widgets.is_empty() {
                                    ui.label(egui::RichText::new("THIS CHAT & SHARED").font(bold_font(9.5)).color(TEXT_FAINT()));
                                    ui.add_space(6.0);
                                    for (owner_cid, w) in &primary_widgets {
                                        show_inspector_widget_card(ui, state, w, owner_cid, server_url, &mut action);
                                        ui.add_space(8.0);
                                    }
                                }
                                if !other_widgets.is_empty() {
                                    if !primary_widgets.is_empty() {
                                        ui.add_space(8.0);
                                    }
                                    ui.label(egui::RichText::new("OTHER CONVERSATIONS").font(bold_font(9.5)).color(TEXT_FAINT()));
                                    ui.add_space(6.0);
                                    for (owner_cid, conv_title, w) in &other_widgets {
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(conv_title).font(regular_font(10.5)).color(TEXT_MUTED()));
                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                if ui
                                                    .add(egui::Button::new(egui::RichText::new("Open chat").font(regular_font(10.0)).color(ACCENT_BLUE())).frame(false))
                                                    .clicked()
                                                {
                                                    action.select_conv_id = Some(owner_cid.clone());
                                                }
                                            });
                                        });
                                        show_inspector_widget_card(ui, state, w, owner_cid, server_url, &mut action);
                                        ui.add_space(8.0);
                                    }
                                }
                            }
                        });
                });
            } else if state.inspector_open {
                paint_cowork_panel(ui.painter(), right_panel_rect);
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

                        // Workspace Folders & Files (only from added projects).
                        ui.add_space(14.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("TAGGED FOLDERS & FILES").font(bold_font(10.0)).color(TEXT_FAINT()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("+ Tag").font(regular_font(10.5)).color(ACCENT_BLUE())).frame(false))
                                    .on_hover_text("Tag an added project folder or file inside it (online or Local PC)")
                                    .clicked()
                                {
                                    action.open_tag_picker = true;
                                }
                            });
                        });
                        if folders.is_empty() {
                            ui.label(egui::RichText::new("No tagged folders or files. Use + Tag to choose an added project or file.").font(regular_font(11.0)).color(TEXT_MUTED()));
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

                        // Pinned Widgets (from More -> Add Widget or agent widget_manage).
                        ui.add_space(14.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("WIDGETS").font(bold_font(10.0)).color(TEXT_FAINT()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("+ Add").font(regular_font(10.5)).color(ACCENT_BLUE())).frame(false))
                                    .on_hover_text("Add a live widget card to this chat")
                                    .clicked()
                                {
                                    action.open_add_widget = true;
                                }
                            });
                        });
                        if widgets.is_empty() {
                            ui.label(egui::RichText::new("No pinned widgets yet. Use More → Add Widget or + Add.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            ui.add_space(4.0);
                            let active_cid = active_conv_id.unwrap_or("");
                            for w in widgets {
                                let owner = if w.conversation_id.is_empty() { active_cid } else { w.conversation_id.as_str() };
                                show_inspector_widget_card(ui, state, w, owner, server_url, &mut action);
                                ui.add_space(6.0);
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
                        ui.add_space(4.0);
                        if artifacts.is_empty() {
                            ui.label(egui::RichText::new("No artifacts yet.").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            for art in artifacts {
                                let (badge, bcol) = doc_badge_for_name(&art.mime, &art.name);
                                let row_w = ui.available_width().max(120.0);
                                let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 28.0), Sense::click());
                                if rresp.hovered() {
                                    ui.painter().rect_filled(rr, CornerRadius::same(7), BG_ELEVATED());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                let br = Rect::from_min_size(pos2(rr.min.x + 4.0, rr.center().y - 9.0), vec2(32.0, 18.0));
                                ui.painter().rect_filled(br, CornerRadius::same(5), with_alpha(bcol, 28));
                                ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(8.2), bcol);
                                let max_c = ((rr.width() - 48.0) / 6.1).max(8.0) as usize;
                                let clip_n: String = if art.name.chars().count() > max_c {
                                    format!("{}…", art.name.chars().take(max_c.saturating_sub(1)).collect::<String>())
                                } else {
                                    art.name.clone()
                                };
                                ui.painter().text(
                                    pos2(br.max.x + 7.0, rr.center().y),
                                    Align2::LEFT_CENTER,
                                    clip_n,
                                    regular_font(11.5),
                                    if rresp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                if rresp.on_hover_text(format!("Preview {} in app", art.name)).clicked() {
                                    action.open_artifact = Some(art.id.clone());
                                }
                            }
                        }
                    });
                });
            }

            // Draggable splitter for the Cowork right panel (Computer / Widgets / Inspector).
            // Rendered last so the panel content cannot block the drag.
            if right_panel_w > 0.0 {
                let bx = right_panel_rect.min.x - right_gap * 0.5;
                let splitter_r = Rect::from_min_max(pos2(bx - 4.0, full.min.y), pos2(bx + 4.0, full.max.y));
                let sresp = ui.interact(splitter_r, Id::new("cowork_right_splitter"), Sense::click_and_drag());
                if sresp.hovered() || sresp.dragged() {
                    ui.ctx().set_cursor_icon(CursorIcon::ResizeHorizontal);
                    let line_col = if sresp.dragged() {
                        with_alpha(TEXT_PRIMARY(), 110)
                    } else {
                        BORDER_STRONG()
                    };
                    ui.painter().line_segment(
                        [pos2(bx, full.min.y), pos2(bx, full.max.y)],
                        Stroke::new(2.0, line_col),
                    );
                    let pill_r = Rect::from_center_size(pos2(bx, full.center().y), vec2(3.0, 32.0));
                    ui.painter().rect_filled(pill_r, CornerRadius::same(2), line_col);
                }
                if sresp.dragged() {
                    let next = (right_panel_w - sresp.drag_delta().x)
                        .clamp(min_right_panel_w, max_right_panel_w);
                    state.right_panel_width = Some(next);
                }
                if sresp.double_clicked() {
                    state.right_panel_width = None;
                }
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

    // Sleek frameless Cowork '+' Menu popover (Files, Tag folder, /mission, dynamic / commands).
    if state.plus_menu_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let pop_resp = egui::Window::new("chat_plus_menu_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(plus_btn_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(10))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(264.0);
                ui.label(egui::RichText::new("ATTACH & CONTEXT").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);

                // Attach files / images
                let (fr, fresp) = ui.allocate_exact_size(vec2(ui.available_width(), 34.0), Sense::click());
                if fresp.hovered() {
                    ui.painter().rect_filled(fr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(ui.painter(), pos2(fr.min.x + 14.0, fr.center().y), 10.5, ACCENT_COBALT());
                ui.painter().text(pos2(fr.min.x + 28.0, fr.center().y), Align2::LEFT_CENTER, "Add files & images", medium_font(12.0), TEXT_PRIMARY());
                if fresp.clicked() {
                    if let Some(files) = rfd::FileDialog::new().pick_files() {
                        for f in &files {
                            let mention = crate::ui::tag_picker::format_tag_mention(&f.to_string_lossy(), &[]);
                            crate::ui::tag_picker::insert_tag_mention(&mut state.composer_text, &mention);
                        }
                        crate::ui::coding::stage_attachments(&mut state.attachments, files);
                    }
                    close_now = true;
                }

                // Paste image or file from clipboard
                let (pr, presp) = ui.allocate_exact_size(vec2(ui.available_width(), 34.0), Sense::click());
                if presp.hovered() {
                    ui.painter().rect_filled(pr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_copy(ui.painter(), pos2(pr.min.x + 14.0, pr.center().y), 10.5, ACCENT_BLUE());
                ui.painter().text(pos2(pr.min.x + 28.0, pr.center().y), Align2::LEFT_CENTER, "Paste from clipboard", medium_font(12.0), TEXT_PRIMARY());
                ui.painter().text(pos2(pr.max.x - 10.0, pr.center().y), Align2::RIGHT_CENTER, "Ctrl+V", mono_font(10.0), TEXT_MUTED());
                if presp.clicked() {
                    let paths = crate::ui::coding::clipboard_attachment_paths();
                    if crate::ui::coding::stage_attachments(&mut state.attachments, paths) > 0 {
                        ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                    }
                    close_now = true;
                }

                // Tag added project or file
                let (tr, tresp) = ui.allocate_exact_size(vec2(ui.available_width(), 34.0), Sense::click());
                if tresp.hovered() {
                    ui.painter().rect_filled(tr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(ui.painter(), pos2(tr.min.x + 14.0, tr.center().y), 10.5, ACCENT_GREEN());
                ui.painter().text(pos2(tr.min.x + 28.0, tr.center().y), Align2::LEFT_CENTER, "Tag project or file", medium_font(12.0), TEXT_PRIMARY());
                if tresp.clicked() {
                    action.open_tag_picker = true;
                    close_now = true;
                }

                ui.add_space(6.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(6.0);

                ui.label(egui::RichText::new("ACTIONS & / COMMANDS").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);

                // Mission (/mission) — inserts /mission into the composer.
                let (mr, mresp) = ui.allocate_exact_size(vec2(ui.available_width(), 38.0), Sense::click());
                if mresp.hovered() {
                    ui.painter().rect_filled(mr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                ui.painter().text(pos2(mr.min.x + 10.0, mr.min.y + 13.0), Align2::LEFT_CENTER, "Mission", bold_font(12.0), TEXT_PRIMARY());
                ui.painter().text(pos2(mr.max.x - 10.0, mr.min.y + 13.0), Align2::RIGHT_CENTER, "/mission", mono_font(10.5), ACCENT_COBALT());
                ui.painter().text(pos2(mr.min.x + 10.0, mr.min.y + 27.0), Align2::LEFT_CENTER, "Autonomous multi-step mission", regular_font(10.0), TEXT_MUTED());
                if mresp.clicked() {
                    state.mission_modal_open = true;
                    if state.mission_turns_draft.trim().is_empty() {
                        state.mission_turns_draft = "12".to_string();
                    }
                    close_now = true;
                }

                // Dynamic slash commands preview
                for item in all_slash_cmds.iter().skip(1).take(6) {
                    let (cr, cresp) = ui.allocate_exact_size(vec2(ui.available_width(), 28.0), Sense::click());
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(7), BG_HOVER());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().text(pos2(cr.min.x + 10.0, cr.center().y), Align2::LEFT_CENTER, &item.label, regular_font(11.5), TEXT_PRIMARY());
                    ui.painter().text(pos2(cr.max.x - 10.0, cr.center().y), Align2::RIGHT_CENTER, &item.cmd, mono_font(10.5), TEXT_MUTED());
                    if cresp.clicked() {
                        if item.inserts_prefix {
                            state.composer_text = format!("{} ", item.cmd);
                            ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                        } else {
                            state.composer_text = item.cmd.clone();
                            dispatch_chat_composer(state, &mut action, agents, active_agent, skills);
                        }
                        close_now = true;
                    }
                }
                ui.add_space(4.0);
                ui.label(
                    egui::RichText::new("Tip: Type / in the box for all commands & skills")
                        .font(regular_font(10.0))
                        .color(TEXT_FAINT()),
                );
            });
        if let Some(inner) = pop_resp {
            let pop_rect = inner.response.rect;
            if ctx.input(|i| {
                i.pointer.primary_clicked()
                    && i.pointer.interact_pos().is_some_and(|p| !pop_rect.contains(p) && !plus_btn_rect.contains(p))
            }) {
                close_now = true;
            }
        }
        if close_now {
            state.plus_menu_open = false;
        }
    }

    // Dynamic '/' Slash Command Autocomplete Popover (built-in commands + all server skills).
    let slash_matches = filter_slash_commands(&state.composer_text, &all_slash_cmds);
    if !slash_matches.is_empty() && !state.plus_menu_open && !state.model_picker_open {
        let selected_i = state.slash_selected_idx % slash_matches.len();
        egui::Window::new("chat_slash_autocomplete_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(slash_menu_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(6))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 28,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(slash_menu_width);
                egui::ScrollArea::vertical()
                    .id_salt("chat_slash_list_scroll")
                    .max_height(240.0)
                    .show(ui, |ui| {
                        for (idx, item) in slash_matches.iter().enumerate() {
                            let is_sel = idx == selected_i;
                            let (rr, rresp) = ui.allocate_exact_size(vec2(ui.available_width(), 32.0), Sense::click());
                            if is_sel {
                                ui.painter().rect_filled(rr, CornerRadius::same(8), BG_ELEVATED());
                            } else if rresp.hovered() {
                                ui.painter().rect_filled(rr, CornerRadius::same(8), BG_HOVER());
                            }
                            if rresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                state.slash_selected_idx = idx;
                            }
                            ui.painter().text(
                                pos2(rr.min.x + 10.0, rr.center().y),
                                Align2::LEFT_CENTER,
                                &item.cmd,
                                mono_font(11.5),
                                if item.is_skill { ACCENT_GREEN() } else { ACCENT_COBALT() },
                            );
                            let cmd_px = (item.cmd.len() as f32 * 7.2 + 22.0).max(94.0);
                            let desc_x = rr.min.x + cmd_px;
                            let max_desc = (((rr.max.x - desc_x - 10.0) / 6.0) as usize).max(12);
                            let desc_clip: String = if item.desc.chars().count() > max_desc {
                                format!("{}…", item.desc.chars().take(max_desc.saturating_sub(1)).collect::<String>())
                            } else {
                                item.desc.clone()
                            };
                            ui.painter().text(
                                pos2(desc_x, rr.center().y),
                                Align2::LEFT_CENTER,
                                desc_clip,
                                regular_font(11.0),
                                TEXT_MUTED(),
                            );
                            if rresp.clicked() {
                                if item.inserts_prefix {
                                    state.composer_text = format!("{} ", item.cmd);
                                    ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                                } else {
                                    state.composer_text = item.cmd.clone();
                                    dispatch_chat_composer(state, &mut action, agents, active_agent, skills);
                                }
                            }
                        }
                    });
            });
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
                ui.set_width(332.0);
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
                            let seg_w = (ui.available_width() - 9.0) / 4.0;
                            for eff in ["Low", "Medium", "High", "Max"] {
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
                                    action.set_effort = Some(eff.to_ascii_lowercase());
                                }
                            }
                        });
                    });

                ui.add_space(12.0);
                // Hairline divider
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);

                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("MODELS").font(bold_font(9.5)).color(TEXT_FAINT()));
                    if let Some(cat) = models {
                        let total: usize = cat.connected_providers().iter().map(|p| p.models.len()).sum();
                        if total > 0 {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                ui.label(egui::RichText::new(format!("{total} available")).font(regular_font(10.0)).color(TEXT_FAINT()));
                            });
                        }
                    }
                });
                ui.add_space(5.0);
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(8, 4))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let (icon_r, _) = ui.allocate_exact_size(vec2(13.0, 13.0), Sense::hover());
                            paint_search(ui.painter(), icon_r.center(), 10.0, TEXT_FAINT());
                            ui.add(
                                TextEdit::singleline(&mut state.model_search)
                                    .hint_text(egui::RichText::new("Filter models or providers…").color(TEXT_FAINT()))
                                    .frame(false)
                                    .desired_width(ui.available_width() - 18.0),
                            );
                            if !state.model_search.is_empty() {
                                let (clr, clresp) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::click());
                                paint_close(ui.painter(), clr.center(), 7.5, TEXT_MUTED());
                                if clresp.clicked() {
                                    state.model_search.clear();
                                }
                            }
                        });
                    });
                ui.add_space(6.0);

                egui::ScrollArea::vertical().id_salt("chat_models_list_scroll").max_height(300.0).show(ui, |ui| {
                    if let Some(cat) = models {
                        let connected = cat.connected_providers();
                        if connected.is_empty() {
                            ui.add_space(6.0);
                            ui.label(
                                egui::RichText::new("No model providers connected yet. Add an API key or sign in under Settings → Providers & Models.")
                                    .font(regular_font(11.5))
                                    .color(TEXT_MUTED()),
                            );
                            ui.add_space(8.0);
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Configure Providers").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(7))
                                        .min_size(vec2(ui.available_width(), 28.0)),
                                )
                                .clicked()
                            {
                                action.open_providers_settings = true;
                                close_now = true;
                            }
                        } else {
                            let cur_model = cat.effective_model();
                            let q = state.model_search.trim().to_ascii_lowercase();
                            let mut any_shown = false;
                            for (p_idx, prov) in connected.iter().enumerate() {
                                let prov_matches = !q.is_empty()
                                    && (prov.label.to_ascii_lowercase().contains(&q)
                                        || prov.id.to_ascii_lowercase().contains(&q));
                                let matching_models: Vec<_> = prov
                                    .models
                                    .iter()
                                    .filter(|m| {
                                        q.is_empty()
                                            || prov_matches
                                            || m.id.to_ascii_lowercase().contains(&q)
                                            || m.display_label().to_ascii_lowercase().contains(&q)
                                            || m.resolved_brand_id(&prov.id).contains(&q)
                                    })
                                    .collect();
                                if matching_models.is_empty() {
                                    continue;
                                }
                                any_shown = true;
                                if p_idx > 0 {
                                    ui.add_space(8.0);
                                }
                                // Provider group header with TRUE provider icon!
                                ui.horizontal(|ui| {
                                    let (pr, _) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::hover());
                                    let p_brand = prov.resolved_brand_id();
                                    let p_icon = prov.resolved_icon_url();
                                    app_logos.paint_model_brand_icon(ui.painter(), pr, &p_brand, &p_icon, &mut action.fetch_logo_urls);
                                    ui.label(
                                        egui::RichText::new(&prov.label)
                                            .font(bold_font(10.5))
                                            .color(TEXT_MUTED()),
                                    );
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(
                                            egui::RichText::new(format!("{}", matching_models.len()))
                                                .font(mono_font(9.5))
                                                .color(TEXT_FAINT()),
                                        );
                                    });
                                });
                                ui.add_space(4.0);
                                let cap = if q.is_empty() { 40 } else { 80 };
                                for m in matching_models.iter().take(cap) {
                                    let label = m.display_label();
                                    let is_cur = cur_model.as_deref() == Some(m.id.as_str());
                                    let row_w = ui.available_width();
                                    let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 30.0), Sense::click());
                                    if is_cur {
                                        ui.painter().rect_filled(rr, CornerRadius::same(8), BG_ELEVATED());
                                        ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                                    } else if rresp.hovered() {
                                        ui.painter().rect_filled(rr, CornerRadius::same(8), crate::theme::hover_tint());
                                    }
                                    if rresp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    // True model lab icon on every model row!
                                    let m_icon_rect = Rect::from_center_size(pos2(rr.min.x + 15.0, rr.center().y), vec2(18.0, 18.0));
                                    let m_brand = m.resolved_brand_id(&prov.id);
                                    let m_icon = m.resolved_icon_url(&prov.id);
                                    app_logos.paint_model_brand_icon(ui.painter(), m_icon_rect, &m_brand, &m_icon, &mut action.fetch_logo_urls);

                                    let clip_label: String = if label.chars().count() > 30 {
                                        format!("{}…", label.chars().take(29).collect::<String>())
                                    } else {
                                        label
                                    };
                                    ui.painter().text(
                                        pos2(rr.min.x + 30.0, rr.center().y),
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
                                if matching_models.len() > cap {
                                    ui.label(
                                        egui::RichText::new(format!("+{} more — type above to filter", matching_models.len() - cap))
                                            .font(regular_font(10.0))
                                            .color(TEXT_FAINT()),
                                    );
                                }
                            }
                            if !any_shown {
                                ui.add_space(8.0);
                                ui.label(egui::RichText::new("No models match your filter.").font(regular_font(11.5)).color(TEXT_MUTED()));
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

    // Floating `⋯` Message Action Popover (Reference / Copy / Retry / Delete)
    if let Some((menu_msg_id, anchor, is_user_msg)) = state.open_msg_menu.clone() {
        let mut close_menu = ctx.input(|i| i.key_pressed(Key::Escape));
        if let Some(target_msg) = messages.iter().find(|m| m.id == menu_msg_id) {
            let menu_w = 152.0;
            let screen = ctx.screen_rect();
            let pos_x = if is_user_msg {
                (anchor.x - menu_w + 22.0).clamp(screen.min.x + 8.0, (screen.max.x - menu_w - 8.0).max(screen.min.x + 8.0))
            } else {
                anchor.x.clamp(screen.min.x + 8.0, (screen.max.x - menu_w - 8.0).max(screen.min.x + 8.0))
            };
            let est_h = if is_user_msg { 98.0 } else { 128.0 };
            let pos_y = if anchor.y + est_h + 12.0 > screen.max.y {
                (anchor.y - est_h - 6.0).max(screen.min.y + 8.0)
            } else {
                anchor.y + 4.0
            };
            let area_resp = egui::Area::new(Id::new("chat_msg_action_menu"))
                .order(egui::Order::Foreground)
                .fixed_pos(pos2(pos_x, pos_y))
                .show(ctx, |ui| {
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_STRONG()))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::same(5))
                        .shadow(crate::theme::popover_shadow())
                        .show(ui, |ui| {
                            ui.set_width(menu_w - 10.0);
                            let menu_row = |ui: &mut egui::Ui, id_suffix: &str, label: &str, col: Color32| -> bool {
                                let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 26.0), Sense::click());
                                if resp.hovered() {
                                    ui.painter().rect_filled(r, CornerRadius::same(6), BG_ELEVATED());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                ui.painter().text(pos2(r.min.x + 10.0, r.center().y), Align2::LEFT_CENTER, label, medium_font(11.8), col);
                                let _ = id_suffix;
                                resp.clicked()
                            };

                            if menu_row(ui, "ref", "↩  Reference", TEXT_PRIMARY()) {
                                let sender = if target_msg.role == "user" {
                                    "You".to_string()
                                } else {
                                    target_msg
                                        .agent_name
                                        .clone()
                                        .filter(|s| !s.trim().is_empty())
                                        .or_else(|| {
                                            target_msg
                                                .agent_id
                                                .as_deref()
                                                .and_then(|aid| agents.iter().find(|a| a.id == aid))
                                                .map(|a| a.name.clone())
                                        })
                                        .unwrap_or_else(|| "Assistant".to_string())
                                };
                                let raw_snip = strip_protocol_noise(&target_msg.text);
                                let clean_line = raw_snip.split_whitespace().collect::<Vec<_>>().join(" ");
                                let snippet = if clean_line.chars().count() > 44 {
                                    format!("{}…", clean_line.chars().take(43).collect::<String>())
                                } else if clean_line.is_empty() {
                                    "Attachment".to_string()
                                } else {
                                    clean_line
                                };
                                if !state.referenced_messages.iter().any(|(id, _, _)| id == &target_msg.id) {
                                    state.referenced_messages.push((target_msg.id.clone(), sender, snippet));
                                }
                                ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                                close_menu = true;
                            }
                            if menu_row(ui, "copy", "Copy", TEXT_PRIMARY()) {
                                ui.ctx().copy_text(target_msg.text.clone());
                                state.copied_hint = Some((target_msg.id.clone(), time));
                                close_menu = true;
                            }
                            if !is_user_msg && menu_row(ui, "retry", "Retry", TEXT_PRIMARY()) {
                                action.retry_message = Some((target_msg.id.clone(), target_msg.attempt + 1));
                                close_menu = true;
                            }
                            if menu_row(ui, "del", "Delete", ACCENT_RED()) {
                                action.delete_message = Some(target_msg.id.clone());
                                close_menu = true;
                            }
                        });
                });
            if ctx.input(|i| i.pointer.any_pressed()) && !area_resp.response.contains_pointer() {
                close_menu = true;
            }
        } else {
            close_menu = true;
        }
        if close_menu {
            state.open_msg_menu = None;
        }
    }

    // In-App Widget Viewer (renders all widget kinds natively + live embedded WebView2 for kind="app").
    if let Some((owner_cid, wid)) = state.active_widget_viewer.clone() {
        let found_widget = widgets
            .iter()
            .find(|w| w.id == wid)
            .or_else(|| {
                all_conv_widgets
                    .values()
                    .flat_map(|list| list.iter())
                    .find(|w| w.id == wid)
            })
            .cloned();
        if let Some(widget) = found_widget {
            let mut close_viewer = ctx.input(|i| i.key_pressed(Key::Escape));
            let screen = ctx.screen_rect();
            let vw = (screen.width() - 96.0).clamp(420.0, 960.0);
            let vh = (screen.height() - 96.0).clamp(360.0, 720.0);
            let popups_obscuring = state.model_picker_open
                || state.plus_menu_open
                || state.new_thread_open
                || state.lightbox.is_some()
                || state.asset_preview.is_some();

            egui::Window::new("in_app_widget_viewer")
                .title_bar(false)
                .collapsible(false)
                .resizable(false)
                .order(egui::Order::Foreground)
                .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
                .fixed_size(vec2(vw, vh))
                .frame(
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_STRONG()))
                        .corner_radius(CornerRadius::same(16))
                        .inner_margin(egui::Margin::same(16))
                        .shadow(egui::epaint::Shadow {
                            offset: [0, 18],
                            blur: 42,
                            spread: 0,
                            color: crate::theme::popover_shadow().color,
                        }),
                )
                .show(ctx, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(&widget.title).font(bold_font(15.5)).color(TEXT_PRIMARY()));
                        let kind_lbl = match widget.kind.as_str() {
                            "app" => "Interactive App",
                            "rich" => "Rich Card",
                            "stats" => "Stats",
                            "list" => "Checklist",
                            "progress" => "Progress",
                            "links" => "Links",
                            _ => "Note",
                        };
                        paint_status_pill(ui, kind_lbl, ACCENT_COBALT());
                        if widget.shared {
                            paint_status_pill(ui, "Shared", ACCENT_GREEN());
                        }
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let (xr, xresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                            if xresp.hovered() {
                                ui.painter().rect_filled(xr, CornerRadius::same(7), BG_HOVER());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_close(ui.painter(), xr.center(), 10.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                            if xresp.clicked() {
                                close_viewer = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Delete").font(medium_font(11.0)).color(ACCENT_RED()))
                                        .fill(BG_ELEVATED())
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                action.delete_widget = Some((owner_cid.clone(), widget.id.clone()));
                                close_viewer = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(if widget.shared { "Unshare" } else { "Share across chats" })
                                            .font(medium_font(11.0))
                                            .color(TEXT_SECONDARY()),
                                    )
                                    .fill(BG_ELEVATED())
                                    .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                action.toggle_widget_shared = Some((owner_cid.clone(), widget.id.clone(), !widget.shared));
                            }
                        });
                    });

                    ui.add_space(10.0);
                    let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                    ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                    ui.add_space(10.0);

                    if widget.kind == "app" {
                        let actions_list: Vec<(String, String, String)> = widget
                            .data
                            .get("actions")
                            .and_then(|v| v.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|item| {
                                        let name = item.get("name")?.as_str()?.to_string();
                                        let label = item.get("label").and_then(|v| v.as_str()).unwrap_or(&name).to_string();
                                        let prompt = item.get("prompt")?.as_str()?.to_string();
                                        Some((name, label, prompt))
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        let footer_h = if actions_list.is_empty() { 0.0 } else { 42.0 };
                        let avail_h = (ui.available_height() - footer_h).max(160.0);
                        let (vp_rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), avail_h), Sense::hover());
                        ui.painter().rect_filled(vp_rect, CornerRadius::same(10), BG_INPUT());
                        ui.painter().rect_stroke(vp_rect, CornerRadius::same(10), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);

                        if let Some(err) = state.widget_webview_error.as_deref() {
                            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(vp_rect.shrink(16.0)), |ui| {
                                ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_AMBER()));
                                ui.add_space(6.0);
                                let raw_text = strip_html_tags(widget.data.get("html").and_then(|v| v.as_str()).unwrap_or(""));
                                if !raw_text.is_empty() {
                                    egui::ScrollArea::vertical().id_salt("widget_app_fallback_text").show(ui, |ui| {
                                        ui.label(egui::RichText::new(raw_text).font(regular_font(12.0)).color(TEXT_SECONDARY()));
                                    });
                                }
                            });
                        } else if !popups_obscuring {
                            state.widget_webview_rect = Some(vp_rect.shrink(1.0));
                            ui.painter().text(
                                vp_rect.center(),
                                Align2::CENTER_CENTER,
                                "Rendering widget in app…",
                                regular_font(12.0),
                                TEXT_FAINT(),
                            );
                        }

                        if !actions_list.is_empty() {
                            ui.add_space(8.0);
                            ui.horizontal_wrapped(|ui| {
                                for (name, label, prompt) in actions_list {
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new(&label).font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(8)),
                                        )
                                        .clicked()
                                    {
                                        action.trigger_widget_action = Some((owner_cid.clone(), widget.id.clone(), name, prompt));
                                        close_viewer = true;
                                    }
                                }
                            });
                        }
                    } else {
                        egui::ScrollArea::vertical()
                            .id_salt("in_app_widget_viewer_scroll")
                            .auto_shrink([false, false])
                            .show(ui, |ui| {
                                render_widget_body(ui, state, &widget, &owner_cid, server_url, true, &mut action);
                            });
                    }
                });

            if close_viewer {
                state.active_widget_viewer = None;
                state.widget_webview_rect = None;
    state.asset_webview_rect = None;
            }
        } else {
            state.active_widget_viewer = None;
            state.widget_webview_rect = None;
    state.asset_webview_rect = None;
        }
    }

    // In-App Cowork Asset, HTML, PDF, Document, Audio & Video / Embedded Video Preview Modal.
    if let Some(preview) = state.asset_preview.clone() {
        let mut close_preview = ctx.input(|i| i.key_pressed(Key::Escape));
        let screen = ctx.screen_rect();
        let pw = (screen.width() - 88.0).clamp(480.0, 1080.0);
        let ph = (screen.height() - 88.0).clamp(380.0, 760.0);
        let popups_obscuring = state.model_picker_open
            || state.plus_menu_open
            || state.new_thread_open
            || state.lightbox.is_some()
            || state.snippet_modal.is_some();

        egui::Window::new("in_app_cowork_asset_preview")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .fixed_size(vec2(pw, ph))
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(16))
                    .inner_margin(egui::Margin::same(16))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 18],
                        blur: 42,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.add(
                        egui::Label::new(
                            egui::RichText::new(&preview.title)
                                .font(bold_font(14.0))
                                .color(TEXT_PRIMARY()),
                        )
                        .truncate(),
                    );
                    if !preview.badge.is_empty() {
                        paint_status_pill(ui, &preview.badge, ACCENT_COBALT());
                    }
                    if !preview.subtitle.is_empty() {
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(&preview.subtitle)
                                    .font(regular_font(11.0))
                                    .color(TEXT_MUTED()),
                            )
                            .truncate(),
                        );
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(7), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_close(
                            ui.painter(),
                            xr.center(),
                            10.0,
                            if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                        );
                        if xresp.on_hover_text("Close preview (Esc)").clicked() {
                            close_preview = true;
                        }
                        if let Some(ext) = preview.external_url.clone().filter(|s| !s.is_empty()) {
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Open in Browser")
                                            .font(medium_font(11.0))
                                            .color(TEXT_SECONDARY()),
                                    )
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                action.open_external_url = Some(ext);
                            }
                        } else if let Some(h) = preview.html.clone() {
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Open in Browser")
                                            .font(medium_font(11.0))
                                            .color(TEXT_SECONDARY()),
                                    )
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                action.open_external_html = Some((preview.title.clone(), h));
                            }
                        }
                    });
                });

                ui.add_space(10.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);

                let avail_h = ui.available_height().max(180.0);
                let (vp_rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), avail_h), Sense::hover());
                ui.painter().rect_filled(vp_rect, CornerRadius::same(10), BG_INPUT());
                ui.painter().rect_stroke(
                    vp_rect,
                    CornerRadius::same(10),
                    Stroke::new(1.0, BORDER_SUBTLE()),
                    StrokeKind::Inside,
                );

                if preview.loading {
                    ctx.request_repaint_after(Duration::from_millis(60));
                    ui.painter().text(
                        vp_rect.center(),
                        Align2::CENTER_CENTER,
                        "Loading preview in app…",
                        medium_font(12.5),
                        TEXT_MUTED(),
                    );
                } else if let Some(err) = preview
                    .error
                    .as_deref()
                    .or(state.asset_webview_error.as_deref())
                {
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(vp_rect.shrink(20.0)), |ui| {
                        ui.vertical_centered(|ui| {
                            ui.add_space(36.0);
                            ui.label(
                                egui::RichText::new("Preview could not load inline")
                                    .font(bold_font(13.5))
                                    .color(TEXT_PRIMARY()),
                            );
                            ui.add_space(6.0);
                            ui.label(
                                egui::RichText::new(err)
                                    .font(regular_font(12.0))
                                    .color(ACCENT_AMBER()),
                            );
                            if let Some(ext) = preview.external_url.clone().filter(|s| !s.is_empty()) {
                                ui.add_space(12.0);
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new("Open in Browser")
                                                .font(medium_font(11.5))
                                                .color(ACCENT_WHITE_BTN_TEXT()),
                                        )
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(8)),
                                    )
                                    .clicked()
                                {
                                    action.open_external_url = Some(ext);
                                }
                            }
                        });
                    });
                } else if !popups_obscuring {
                    state.asset_webview_rect = Some(vp_rect.shrink(1.0));
                    ui.painter().text(
                        vp_rect.center(),
                        Align2::CENTER_CENTER,
                        "Rendering preview in app…",
                        regular_font(12.0),
                        TEXT_FAINT(),
                    );
                }
            });

        if close_preview {
            state.asset_preview = None;
            state.asset_webview_rect = None;
            state.asset_webview_error = None;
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
                                if lb_url.starts_with("http://") || lb_url.starts_with("https://") || lb_url.starts_with("/api/") {
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("Open in Browser")
                                                    .font(medium_font(11.0))
                                                    .color(TEXT_SECONDARY()),
                                            )
                                            .fill(BG_CARD())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(8)),
                                        )
                                        .clicked()
                                    {
                                        action.open_external_url = Some(lb_url.clone());
                                    }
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
                        } else if state.image_failed.contains(&lb_url) {
                            ui.add_space(48.0);
                            ui.label(
                                egui::RichText::new("Could not load image preview inline.")
                                    .font(medium_font(13.0))
                                    .color(ACCENT_AMBER()),
                            );
                        } else {
                            if !state.image_loading.contains(&lb_url) {
                                state.image_loading.insert(lb_url.clone());
                                action.fetch_image_urls.push(lb_url.clone());
                            }
                            ui.add_space(48.0);
                            ui.label(
                                egui::RichText::new("Loading image…")
                                    .font(medium_font(13.0))
                                    .color(TEXT_MUTED()),
                            );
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
            PreviewAction::SendPrompt(p) => action.send_message = Some((p, Vec::new(), Vec::new())),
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

#[allow(clippy::too_many_arguments)]
fn show_message_bubble(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    msg: &TeamMessage,
    all_messages: &[TeamMessage],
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
        let agent_accent = agent
            .map(|a| effective_avatar_for_agent(a).color)
            .unwrap_or_else(ACCENT_COBALT);
        let bubble_fill = if is_light_mode() {
            blend_color(Color32::WHITE, agent_accent, 0.16)
        } else {
            agent_accent
        };
        let bubble_border = if is_light_mode() {
            with_alpha(agent_accent, 155)
        } else {
            Color32::from_rgba_unmultiplied(255, 255, 255, 20)
        };
        let ink = auto_contrast_ink(bubble_fill);
        let bubble_code_bg = with_alpha(ink, if is_light_mode() { 18 } else { 32 });
        let toggle_label_col = blend_color(ink, agent_accent, 0.45);

        let collapsed_preview = collapse_long_prompt(&msg.text);
        let is_collapsible = collapsed_preview.is_some();
        let is_expanded = state.expanded_user_prompts.contains(&msg.id);
        let shown_text: &str = if is_collapsible && !is_expanded {
            collapsed_preview.as_deref().unwrap_or(&msg.text)
        } else {
            &msg.text
        };

        let md_style = MarkdownStyle {
            body_size: 14.5,
            text_color: ink,
            strong_color: ink,
            muted_color: with_alpha(ink, 195),
            accent_color: ink,
            code_bg: bubble_code_bg,
            code_fg: ink,
            quote_bg: with_alpha(ink, 24),
            link_color: ink,
            highlight_bg: with_alpha(ink, 30),
            highlight_fg: ink,
            thick_body: true,
        };
        let max_text_w = (row_w * 0.62).clamp(160.0, 540.0);
        let user_arts: &[String] = msg.artifact_ids.as_deref().unwrap_or(&[]);
        let has_user_arts = !user_arts.is_empty();
        let user_refs: &[String] = msg.referenced_message_ids.as_deref().unwrap_or(&[]);
        let has_user_refs = !user_refs.is_empty();
        let min_w = if has_user_arts {
            280.0_f32.min(max_text_w)
        } else if has_user_refs || is_collapsible {
            188.0_f32.min(max_text_w)
        } else {
            28.0
        };
        let text_w = if shown_text.trim().is_empty() {
            0.0
        } else {
            measure_markdown_width(ui, shown_text, &md_style, max_text_w)
        };
        let inner_w = text_w.clamp(min_w, max_text_w);
        let rounding = CornerRadius::same(20);
        let mut p_actions: Vec<PreviewAction> = Vec::new();

        ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::right_to_left(egui::Align::TOP), |ui| {
            ui.vertical(|ui| {
                let frame_resp = ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                    egui::Frame::NONE
                        .fill(bubble_fill)
                        .stroke(Stroke::new(1.0, bubble_border))
                        .corner_radius(rounding)
                        .inner_margin(egui::Margin::symmetric(16, 9))
                        .show(ui, |ui| {
                            ui.set_width(inner_w);
                            ui.with_layout(egui::Layout::top_down(egui::Align::LEFT), |ui| {
                                if has_user_refs {
                                    for rid in user_refs {
                                        let quoted = all_messages.iter().find(|m| &m.id == rid);
                                        let q_sender = quoted
                                            .map(|q| {
                                                if q.role == "user" {
                                                    "You".to_string()
                                                } else {
                                                    q.agent_name.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "Assistant".into())
                                                }
                                            })
                                            .unwrap_or_else(|| "Message".into());
                                        let q_snip = quoted
                                            .map(|q| {
                                                let clean = strip_protocol_noise(&q.text).split_whitespace().collect::<Vec<_>>().join(" ");
                                                if clean.chars().count() > 72 {
                                                    format!("{}…", clean.chars().take(71).collect::<String>())
                                                } else {
                                                    clean
                                                }
                                            })
                                            .unwrap_or_else(|| "Referenced message".into());
                                        egui::Frame::NONE
                                            .fill(with_alpha(BG_CARD(), 180))
                                            .stroke(Stroke::new(1.0, with_alpha(agent_accent, 90)))
                                            .corner_radius(CornerRadius::same(8))
                                            .inner_margin(egui::Margin::symmetric(8, 5))
                                            .show(ui, |ui| {
                                                ui.set_width((inner_w - 16.0).max(120.0));
                                                ui.label(egui::RichText::new(format!("↩ {q_sender}")).font(medium_font(10.0)).color(agent_accent));
                                                ui.label(egui::RichText::new(q_snip).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                                            });
                                        ui.add_space(4.0);
                                    }
                                }
                                if !shown_text.trim().is_empty() {
                                    if let Some(url) = render_rich_markdown(ui, shown_text, &md_style, inner_w) {
                                        handle_markdown_link(&url, action);
                                    }
                                }
                                if has_user_arts {
                                    if !shown_text.trim().is_empty() {
                                        ui.add_space(8.0);
                                    }
                                    for aid in user_arts {
                                        let meta = artifacts.iter().find(|a| &a.id == aid);
                                        let art_name = meta.map(|m| m.name.as_str()).unwrap_or(aid.as_str());
                                        let art_mime = meta.map(|m| m.mime.as_str()).unwrap_or("");
                                        let art_size = meta
                                            .filter(|m| m.size > 0)
                                            .map(|m| format_bytes_short(m.size))
                                            .unwrap_or_default();
                                        let is_pending = aid.starts_with("pending-");
                                        let is_image = !is_pending
                                            && crate::ui::widget_webview::is_inline_previewable_image(art_mime, art_name);
                                        if is_image {
                                            let img_url = format!("/api/cowork/artifacts/{aid}?inline=1");
                                            show_image_preview_card(
                                                ui,
                                                Some(art_name),
                                                &img_url,
                                                art_name,
                                                None,
                                                inner_w,
                                                260.0,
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
                                                    ui.set_width((inner_w - 20.0).max(150.0));
                                                    ui.horizontal(|ui| {
                                                        let (br, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                                                        ui.painter().rect_filled(br, CornerRadius::same(7), with_alpha(bcol, 28));
                                                        ui.painter().rect_stroke(br, CornerRadius::same(7), Stroke::new(1.0, with_alpha(bcol, 70)), StrokeKind::Inside);
                                                        ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(9.0), bcol);
                                                        ui.vertical(|ui| {
                                                            ui.spacing_mut().item_spacing.y = 1.0;
                                                            ui.add(
                                                                egui::Label::new(
                                                                    egui::RichText::new(art_name)
                                                                        .font(medium_font(12.0))
                                                                        .color(TEXT_PRIMARY()),
                                                                )
                                                                .truncate(),
                                                            );
                                                            let sub = if is_pending {
                                                                if art_size.is_empty() { "Uploading…".to_string() } else { format!("{art_size} · Uploading…") }
                                                            } else {
                                                                art_size.clone()
                                                            };
                                                            if !sub.is_empty() {
                                                                ui.label(egui::RichText::new(sub).font(regular_font(10.5)).color(TEXT_MUTED()));
                                                            }
                                                        });
                                                        if !is_pending {
                                                            let cta_lbl = if crate::ui::widget_webview::is_video_asset(art_mime, art_name) {
                                                                "Watch in App"
                                                            } else if crate::ui::widget_webview::is_audio_asset(art_mime, art_name) {
                                                                "Play in App"
                                                            } else {
                                                                "Preview"
                                                            };
                                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                                if ui
                                                                    .add(
                                                                        egui::Button::new(egui::RichText::new(cta_lbl).font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                                                            .fill(BG_ELEVATED())
                                                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                                            .corner_radius(CornerRadius::same(7)),
                                                                    )
                                                                    .clicked()
                                                                {
                                                                    action.open_artifact = Some(aid.clone());
                                                                }
                                                            });
                                                        }
                                                    });
                                                });
                                            ui.add_space(4.0);
                                        }
                                    }
                                }
                                if is_collapsible {
                                    ui.add_space(6.0);
                                    let (sep_r, _) = ui.allocate_exact_size(vec2(inner_w, 1.0), Sense::hover());
                                    ui.painter().rect_filled(sep_r, CornerRadius::ZERO, with_alpha(agent_accent, 65));
                                    ui.add_space(4.0);
                                    let line_count = msg.text.lines().count().max(1);
                                    let toggle_text = if is_expanded {
                                        "Collapse prompt".to_string()
                                    } else if line_count > 3 {
                                        format!("Show full prompt ({line_count} lines)")
                                    } else {
                                        format!("Show full prompt ({} chars)", msg.text.chars().count())
                                    };
                                    let (tr, _) = ui.allocate_exact_size(vec2(inner_w, 22.0), Sense::empty());
                                    let tresp = ui
                                        .interact(tr, Id::new(("usr_prompt_toggle", &msg.id)), Sense::click())
                                        .on_hover_cursor(CursorIcon::PointingHand);
                                    if tresp.hovered() {
                                        ui.painter().rect_filled(tr, CornerRadius::same(6), with_alpha(agent_accent, 34));
                                    }
                                    paint_prompt_chevron(
                                        ui.painter(),
                                        pos2(tr.min.x + 8.0, tr.center().y),
                                        is_expanded,
                                        toggle_label_col,
                                    );
                                    ui.painter().text(
                                        pos2(tr.min.x + 19.0, tr.center().y),
                                        Align2::LEFT_CENTER,
                                        toggle_text,
                                        medium_font(11.0),
                                        toggle_label_col,
                                    );
                                    if tresp.clicked() {
                                        if is_expanded {
                                            state.expanded_user_prompts.remove(&msg.id);
                                        } else {
                                            state.expanded_user_prompts.insert(msg.id.clone());
                                        }
                                    }
                                }
                            });
                        })
                });
                let rect = frame_resp.inner.response.rect;
                let menu_open_here = state.open_msg_menu.as_ref().is_some_and(|(id, _, _)| id == &msg.id);
                let hovered = ui.rect_contains_pointer(rect.expand2(vec2(10.0, 26.0))) || is_copied || menu_open_here;

                // Fixed-height 22px footer anchored DIRECTLY beneath the user bubble's right edge.
                let (_, _) = ui.allocate_exact_size(vec2(1.0, 24.0), Sense::hover());
                let foot_w = rect.width().max(110.0);
                let foot_r = Rect::from_min_max(
                    pos2((rect.max.x - foot_w).max(rect.min.x - 40.0), rect.max.y + 2.0),
                    pos2(rect.max.x, rect.max.y + 24.0),
                );
                ui.allocate_new_ui(
                    egui::UiBuilder::new()
                        .max_rect(foot_r)
                        .layout(egui::Layout::right_to_left(egui::Align::Center)),
                    |ui| {
                        ui.spacing_mut().item_spacing.x = 5.0;
                        if hovered {
                            let (mr, mresp) = ui.allocate_exact_size(vec2(22.0, 20.0), Sense::click());
                            if menu_open_here || mresp.hovered() {
                                ui.painter().rect_filled(mr, CornerRadius::same(6), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            let dot_col = if menu_open_here || mresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
                            for dx in [-4.5_f32, 0.0, 4.5] {
                                ui.painter().circle_filled(pos2(mr.center().x + dx, mr.center().y), 1.35, dot_col);
                            }
                            if mresp.on_hover_text("Message actions (Reference, Copy, Delete)").clicked() {
                                if menu_open_here {
                                    state.open_msg_menu = None;
                                } else {
                                    state.open_msg_menu = Some((msg.id.clone(), pos2(mr.min.x, mr.max.y), true));
                                }
                            }
                        }
                        if is_copied {
                            ui.label(egui::RichText::new("Copied").font(medium_font(11.0)).color(ACCENT_GREEN()));
                        } else if !short_ts.is_empty() {
                            ui.label(egui::RichText::new(&short_ts).font(regular_font(12.0)).color(COWORK_MUTED()));
                        }
                    },
                );
            });
        });
        if !p_actions.is_empty() {
            dispatch_preview_actions(state, action, p_actions);
        }
    } else {
        // Soft, almost-faded colorless bubble around agent text — color appears ONLY on highlights.
        // Static agent avatar stays hidden on completed/idle turns.
        let sender_name = msg
            .agent_name
            .as_deref()
            .filter(|s| !s.is_empty())
            .or_else(|| agent.map(|a| a.name.as_str()))
            .unwrap_or("Assistant");
        let visible_text = strip_protocol_noise(&msg.text);
        let blocks = parse_cowork_rich_blocks(&visible_text, false);
        let has_wide_block = blocks.iter().any(|b| {
            matches!(
                b,
                crate::ui::a2ui::RichBlock::Table { .. }
                    | crate::ui::a2ui::RichBlock::AdaptiveResult(_)
                    | crate::ui::a2ui::RichBlock::Chart { .. }
                    | crate::ui::a2ui::RichBlock::A2ui(_)
                    | crate::ui::a2ui::RichBlock::EmailDigest { .. }
                    | crate::ui::a2ui::RichBlock::Gallery { .. }
            )
        });
        let content_max = if has_wide_block {
            (row_w - 8.0).clamp(280.0, 1220.0)
        } else {
            (row_w * 0.84).clamp(280.0, 760.0)
        };

        let md_style = MarkdownStyle {
            body_size: 14.5,
            text_color: COWORK_TEXT(),
            strong_color: COWORK_STRONG(),
            muted_color: COWORK_SOFT(),
            accent_color: COWORK_SOFT(),
            code_bg: BG_ELEVATED(),
            code_fg: COWORK_STRONG(),
            quote_bg: BG_CARD(),
            link_color: COWORK_LINK(),
            highlight_bg: highlight_text_bg(),
            highlight_fg: COWORK_STRONG(),
            thick_body: false,
        };

        let mut p_actions: Vec<PreviewAction> = Vec::new();
        ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::left_to_right(egui::Align::TOP), |ui| {
            ui.vertical(|ui| {
                // Minimal sender name + muted timestamp above the soft bubble.
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.spacing_mut().item_spacing.x = 8.0;
                    ui.label(egui::RichText::new(sender_name).font(medium_font(12.0)).color(COWORK_MUTED()));
                    if !short_ts.is_empty() {
                        ui.label(egui::RichText::new(&short_ts).font(regular_font(12.0)).color(COWORK_MUTED()));
                    }
                });
                ui.add_space(4.0);

                let frame_resp = egui::Frame::NONE
                    .fill(COWORK_BUBBLE())
                    .stroke(Stroke::new(1.0, COWORK_BUBBLE_EDGE()))
                    .corner_radius(CornerRadius::same(16))
                    .inner_margin(egui::Margin::symmetric(18, 14))
                    .show(ui, |ui| {
                        ui.set_max_width(content_max);
                        let inner_w = (content_max - 36.0).max(220.0);
                        ui.vertical(|ui| {
                            for (bi, block) in blocks.iter().enumerate() {
                                if let crate::ui::a2ui::RichBlock::Text(t) = block {
                                    if let Some(url) = render_rich_markdown(ui, t, &md_style, inner_w) {
                                        handle_markdown_link(&url, action);
                                    }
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
                                        let is_image = crate::ui::widget_webview::is_inline_previewable_image(art_mime, art_name);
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
                                                        let cta_lbl = if crate::ui::widget_webview::is_video_asset(art_mime, art_name) {
                                                            "Watch in App"
                                                        } else if crate::ui::widget_webview::is_audio_asset(art_mime, art_name) {
                                                            "Play in App"
                                                        } else {
                                                            "Preview"
                                                        };
                                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                            if ui
                                                                .add(
                                                                    egui::Button::new(egui::RichText::new(cta_lbl).font(medium_font(11.0)).color(TEXT_PRIMARY()))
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

                            if !msg.learned.is_empty() {
                                ui.add_space(6.0);
                                crate::ui::coding::show_learned_hint(
                                    ui,
                                    ("chat_learned", &msg.id),
                                    &msg.learned,
                                    inner_w,
                                );
                            }
                        });
                    });

                let rect = frame_resp.response.rect;
                let menu_open_here = state.open_msg_menu.as_ref().is_some_and(|(id, _, _)| id == &msg.id);
                let hovered = ui.rect_contains_pointer(rect.expand2(vec2(10.0, 26.0))) || is_copied || menu_open_here;

                // Fixed-height 22px footer anchored directly beneath the assistant bubble's left edge.
                let (_, _) = ui.allocate_exact_size(vec2(1.0, 24.0), Sense::hover());
                let foot_r = Rect::from_min_max(
                    pos2(rect.min.x, rect.max.y + 2.0),
                    pos2(rect.max.x.max(rect.min.x + 120.0), rect.max.y + 24.0),
                );
                if hovered {
                    ui.allocate_new_ui(
                        egui::UiBuilder::new()
                            .max_rect(foot_r)
                            .layout(egui::Layout::left_to_right(egui::Align::Center)),
                        |ui| {
                            ui.spacing_mut().item_spacing.x = 5.0;
                            let (mr, mresp) = ui.allocate_exact_size(vec2(22.0, 20.0), Sense::click());
                            if menu_open_here || mresp.hovered() {
                                ui.painter().rect_filled(mr, CornerRadius::same(6), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            let dot_col = if menu_open_here || mresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
                            for dx in [-4.5_f32, 0.0, 4.5] {
                                ui.painter().circle_filled(pos2(mr.center().x + dx, mr.center().y), 1.35, dot_col);
                            }
                            if mresp.on_hover_text("Message actions (Reference, Copy, Retry, Delete)").clicked() {
                                if menu_open_here {
                                    state.open_msg_menu = None;
                                } else {
                                    state.open_msg_menu = Some((msg.id.clone(), pos2(mr.min.x, mr.max.y), false));
                                }
                            }
                            if is_copied {
                                ui.label(egui::RichText::new("Copied").font(medium_font(10.0)).color(ACCENT_GREEN()));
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

#[allow(clippy::too_many_arguments)]
fn show_system_event_row(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    msg: &TeamMessage,
    artifacts: &[TeamArtifact],
    coding_tasks: &[CoworkCodingTask],
    runs: &[Run],
    is_latest: bool,
    blocked_mission_id: Option<&str>,
    row_w: f32,
    time: f64,
    action: &mut ChatAction,
) {
    let max_pill_w = row_w.min(640.0);
    let trimmed = msg.text.trim();

    ui.allocate_ui_with_layout(vec2(row_w, 0.0), egui::Layout::top_down(egui::Align::Center), |ui| {
        if let Some((prefix, run_id)) = extract_coding_run_link(trimmed) {
            let ct = coding_tasks.iter().find(|t| t.run_id == run_id);
            let run_opt = runs.iter().find(|r| r.run_id == run_id);
            let status = ct
                .map(|t| t.status.as_str())
                .or_else(|| run_opt.map(|r| r.status.as_str()))
                .unwrap_or("completed");
            let is_live = matches!(status, "running" | "waiting_for_model" | "queued");
            let is_done = status == "completed";
            let is_failed = matches!(status, "failed" | "blocked" | "stalled" | "aborted" | "cancelled");
            let needs_attn = ct.is_some_and(|t| t.needs_attention);

            if is_live {
                let (shimmer_base, shimmer_mid, shimmer_peak) = silver_shimmer_palette();
                let cycle = 2.0_f64;
                let phase = ((time % cycle) / cycle) as f32;
                let wave = ((time * 2.4).sin() as f32) * 0.5 + 0.5;
                let border_col = if needs_attn {
                    with_alpha(ACCENT_AMBER(), (135.0 + wave * 95.0) as u8)
                } else {
                    with_alpha(shimmer_peak, (72.0 + wave * 115.0) as u8)
                };
                let fill_col = if is_light_mode() {
                    Color32::from_rgb(0xF5, 0xF7, 0xFA)
                } else {
                    Color32::from_rgb(0x16, 0x19, 0x20)
                };

                let frame_out = egui::Frame::NONE
                    .fill(fill_col)
                    .stroke(Stroke::new(1.15, border_col))
                    .corner_radius(CornerRadius::same(14))
                    .inner_margin(egui::Margin::symmetric(14, 10))
                    .show(ui, |ui| {
                        ui.set_max_width(max_pill_w);
                        ui.horizontal(|ui| {
                            // Shimmering language icon (when editing a specific file) or `< >` coding badge.
                            let (icon_rect, _) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::hover());
                            let icon_col = crate::ui::rail::lerp_color(shimmer_base, shimmer_peak, wave);
                            ui.painter().rect_filled(
                                icon_rect,
                                CornerRadius::same(8),
                                with_alpha(shimmer_mid, if is_light_mode() { 34 } else { 44 }),
                            );
                            ui.painter().rect_stroke(
                                icon_rect,
                                CornerRadius::same(8),
                                Stroke::new(1.0, with_alpha(icon_col, 130)),
                                StrokeKind::Inside,
                            );
                            if let Some(af) = ct.and_then(|t| t.active_file.as_deref()) {
                                if let Some(lang) = detect_lang_from_path(af) {
                                    paint_lang_icon_mono(ui.painter(), icon_rect.center(), 14.0, lang, icon_col);
                                } else {
                                    paint_code_brackets(ui.painter(), icon_rect.center(), 13.0, icon_col);
                                }
                            } else {
                                paint_code_brackets(ui.painter(), icon_rect.center(), 13.0, icon_col);
                            }

                            ui.add_space(10.0);
                            ui.vertical(|ui| {
                                let detail_line = if needs_attn {
                                    "Coding Agent · Waiting for your approval".to_string()
                                } else if let Some(det) = ct.and_then(|t| t.active_detail.as_deref()).filter(|s| !s.trim().is_empty()) {
                                    format!("Coding Agent · {det}")
                                } else {
                                    "Coding Agent · Working on task…".to_string()
                                };
                                // Shimmering per-character silver sweep across the live status line.
                                let font = medium_font(12.2);
                                let galley = ui.painter().layout_no_wrap(detail_line.clone(), font.clone(), shimmer_base);
                                let text_w = galley.rect.width().min((max_pill_w - 175.0).max(120.0));
                                let (tr, _) = ui.allocate_exact_size(vec2(text_w, 17.0), Sense::hover());
                                let band_w = (text_w * 0.55).clamp(70.0, 170.0);
                                let wave_cx = tr.min.x - band_w * 0.5 + phase * (text_w + band_w);
                                let mut cx_draw = tr.min.x;
                                let p_clip = ui.painter().with_clip_rect(tr);
                                for ch in detail_line.chars() {
                                    let s = ch.to_string();
                                    let cw = ui.painter().layout_no_wrap(s.clone(), font.clone(), shimmer_base).rect.width();
                                    let (ch_col, _) = silver_shimmer_wave(
                                        shimmer_base,
                                        shimmer_mid,
                                        shimmer_peak,
                                        (cx_draw + cw * 0.5) - wave_cx,
                                        band_w * 0.5,
                                    );
                                    p_clip.text(pos2(cx_draw, tr.center().y), Align2::LEFT_CENTER, s, font.clone(), ch_col);
                                    cx_draw += cw;
                                    if cx_draw > tr.max.x + 2.0 {
                                        break;
                                    }
                                }

                                let mut sub_parts: Vec<String> = Vec::new();
                                if let (Some(done), Some(tot)) = (ct.and_then(|t| t.steps_done), ct.and_then(|t| t.steps_total)) {
                                    if tot > 0 {
                                        sub_parts.push(format!("{done}/{tot} steps"));
                                    }
                                }
                                if let Some(fc) = ct.and_then(|t| t.files_changed_count) {
                                    if fc > 0 {
                                        sub_parts.push(format!("{fc} file{}", if fc == 1 { "" } else { "s" }));
                                    }
                                }
                                if let Some(g) = ct.map(|t| t.goal.as_str()).filter(|s| !s.is_empty()) {
                                    let clip: String = g.chars().take(54).collect();
                                    sub_parts.push(clip);
                                } else if !prefix.is_empty() {
                                    let clip: String = prefix.chars().take(54).collect();
                                    sub_parts.push(clip);
                                }
                                if !sub_parts.is_empty() {
                                    ui.label(egui::RichText::new(sub_parts.join(" · ")).font(regular_font(10.8)).color(TEXT_MUTED()));
                                }
                            });

                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new(if needs_attn { "Review" } else { "Watch live" })
                                                .font(medium_font(11.0))
                                                .color(if needs_attn { ACCENT_AMBER() } else { shimmer_peak }),
                                        )
                                        .fill(if needs_attn {
                                            with_alpha(ACCENT_AMBER(), 26)
                                        } else {
                                            with_alpha(shimmer_mid, 38)
                                        })
                                        .stroke(Stroke::new(
                                            1.0,
                                            if needs_attn {
                                                with_alpha(ACCENT_AMBER(), 110)
                                            } else {
                                                with_alpha(shimmer_peak, 95)
                                            },
                                        ))
                                        .corner_radius(CornerRadius::same(10)),
                                    )
                                    .clicked()
                                {
                                    action.open_coding_run = Some(run_id.clone());
                                }
                            });
                        });
                    });

                // Subtle sweeping top-edge metallic sheen across the live card.
                let card_r = frame_out.response.rect;
                let sheen_w = (card_r.width() * 0.32).clamp(60.0, 150.0);
                let sx = card_r.min.x + phase * (card_r.width() - sheen_w).max(1.0);
                ui.painter().line_segment(
                    [pos2(sx, card_r.min.y + 0.8), pos2((sx + sheen_w).min(card_r.max.x - 10.0), card_r.min.y + 0.8)],
                    Stroke::new(1.5, with_alpha(shimmer_peak, 145)),
                );
                ui.ctx().request_repaint();
                return;
            }

            // Settled coding task pill (completed / failed / stopped).
            egui::Frame::NONE
                .fill(with_alpha(BG_CARD(), 210))
                .stroke(Stroke::new(
                    1.0,
                    if is_done {
                        with_alpha(ACCENT_GREEN(), 70)
                    } else if is_failed {
                        with_alpha(ACCENT_RED(), 70)
                    } else {
                        BORDER_SUBTLE()
                    },
                ))
                .corner_radius(CornerRadius::same(14))
                .inner_margin(egui::Margin::symmetric(12, 6))
                .show(ui, |ui| {
                    ui.set_max_width(max_pill_w);
                    ui.horizontal_wrapped(|ui| {
                        if is_done {
                            let (cr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                            paint_check(ui.painter(), cr.center(), 11.0, ACCENT_GREEN());
                        }
                        let mut label = prefix;
                        if let Some(fc) = ct.and_then(|t| t.files_changed_count) {
                            if fc > 0 {
                                label = format!("{label} · {fc} file{}", if fc == 1 { "" } else { "s" });
                            }
                        }
                        ui.label(egui::RichText::new(label).font(regular_font(11.5)).color(TEXT_MUTED()));
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("View coding task").font(medium_font(11.0)).color(COWORK_LINK()))
                                    .fill(with_alpha(COWORK_LINK(), 22))
                                    .stroke(Stroke::new(1.0, with_alpha(COWORK_LINK(), 85)))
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

        if let Some((title, accent)) = mission_notice_kind(trimmed) {
            show_mission_notice_card(ui, state, msg, trimmed, title, accent, artifacts, is_latest, blocked_mission_id, max_pill_w, action);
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
                            ui.label(egui::RichText::new(&short_ts).font(regular_font(12.0)).color(COWORK_MUTED()));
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
                    if msg.artifact_ids.as_ref().is_some_and(|a| !a.is_empty()) {
                        ui.add_space(6.0);
                        let mut p_actions: Vec<PreviewAction> = Vec::new();
                        show_system_attachments(
                            ui,
                            msg,
                            artifacts,
                            (max_pill_w - 24.0).max(180.0),
                            &state.image_textures,
                            &state.image_failed,
                            &mut p_actions,
                            action,
                        );
                        if !p_actions.is_empty() {
                            dispatch_preview_actions(state, action, p_actions);
                        }
                    }
                });
            });
    });
}

fn mission_notice_kind(text: &str) -> Option<(&'static str, Color32)> {
    let t = text.trim_start();
    if t.starts_with("Mission started") {
        Some(("Mission started", ACCENT_COBALT()))
    } else if t.starts_with("Mission paused") {
        Some(("Mission paused", ACCENT_AMBER()))
    } else if t.starts_with("Mission complete") {
        Some(("Mission complete", ACCENT_GREEN()))
    } else if t.starts_with("Mission stopped") {
        Some(("Mission stopped", ACCENT_RED()))
    } else if t.starts_with("Mission cancelled") {
        Some(("Mission cancelled", ACCENT_RED()))
    } else if t.starts_with("Mission unblocked") || t.starts_with("Mission resumed") {
        Some(("Mission resumed", ACCENT_BLUE()))
    } else {
        None
    }
}

fn mission_notice_body<'a>(text: &'a str, title: &str) -> &'a str {
    let t = text.trim_start();
    let rest = t
        .strip_prefix(title)
        .or_else(|| t.strip_prefix("Mission unblocked"))
        .unwrap_or(text)
        .trim_start();
    rest.trim_start_matches(|c: char| matches!(c, '—' | '–' | '-' | ':') || c.is_whitespace())
}

#[allow(clippy::too_many_arguments)]
fn show_mission_notice_card(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    msg: &TeamMessage,
    text: &str,
    title: &str,
    accent: Color32,
    artifacts: &[TeamArtifact],
    is_latest: bool,
    blocked_mission_id: Option<&str>,
    max_w: f32,
    action: &mut ChatAction,
) {
    let card_w = max_w.min(640.0);
    let raw_body = mission_notice_body(text, title);
    let body = if title == "Mission paused" && raw_body.trim_start().starts_with("needs your input") {
        "The agent did not say what it needs. Reply in this chat with the answer or approval it should use, and the mission continues."
    } else {
        raw_body
    };
    let short_ts = format_short_ts(&msg.ts);
    let mut p_actions: Vec<PreviewAction> = Vec::new();

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, with_alpha(accent, 120)))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(egui::Margin::symmetric(14, 12))
        .show(ui, |ui| {
            ui.set_max_width(card_w);
            ui.vertical(|ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 8.0;
                    let (dr, _) = ui.allocate_exact_size(vec2(8.0, 8.0), Sense::hover());
                    ui.painter().circle_filled(dr.center(), 3.4, accent);
                    ui.label(egui::RichText::new(title).font(bold_font(12.5)).color(accent));
                    if !short_ts.is_empty() {
                        ui.label(egui::RichText::new(&short_ts).font(regular_font(12.0)).color(COWORK_MUTED()));
                    }
                });
                if !body.trim().is_empty() {
                    ui.add_space(5.0);
                    ui.add(
                        egui::Label::new(egui::RichText::new(body.trim()).font(regular_font(12.5)).color(COWORK_TEXT()))
                            .selectable(true)
                            .wrap(),
                    );
                }
                if msg.artifact_ids.as_ref().is_some_and(|a| !a.is_empty()) {
                    ui.add_space(8.0);
                    show_system_attachments(
                        ui,
                        msg,
                        artifacts,
                        (card_w - 28.0).max(180.0),
                        &state.image_textures,
                        &state.image_failed,
                        &mut p_actions,
                        action,
                    );
                }
                if title == "Mission paused" && is_latest {
                    if let Some(mid) = blocked_mission_id {
                        ui.add_space(10.0);
                        let approve = ui.add(
                            egui::Button::new(
                                egui::RichText::new("Approve and continue")
                                    .font(medium_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8)),
                        );
                        if approve.clicked() {
                            action.resume_mission = Some((mid.to_string(), Some("Approved. Continue with the mission.".to_string())));
                        }
                    }
                }
            });
        });
    if !p_actions.is_empty() {
        dispatch_preview_actions(state, action, p_actions);
    }
}

#[allow(clippy::too_many_arguments)]
fn show_system_attachments(
    ui: &mut egui::Ui,
    msg: &TeamMessage,
    artifacts: &[TeamArtifact],
    width: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    p_actions: &mut Vec<PreviewAction>,
    action: &mut ChatAction,
) {
    let Some(arts) = msg.artifact_ids.as_ref() else { return };
    for aid in arts {
        let meta = artifacts.iter().find(|a| &a.id == aid);
        let art_name = meta.map(|m| m.name.as_str()).unwrap_or(aid.as_str());
        let art_mime = meta.map(|m| m.mime.as_str()).unwrap_or("");
        let art_size = meta
            .filter(|m| m.size > 0)
            .map(|m| format_bytes_short(m.size))
            .unwrap_or_default();
        let is_pending = aid.starts_with("pending-");
        let is_image = !is_pending
            && crate::ui::widget_webview::is_inline_previewable_image(art_mime, art_name);
        if is_image {
            let img_url = format!("/api/cowork/artifacts/{aid}?inline=1");
            show_image_preview_card(
                ui,
                Some(art_name),
                &img_url,
                art_name,
                None,
                width.min(360.0),
                260.0,
                image_textures,
                image_failed,
                p_actions,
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
                    ui.set_width((width - 20.0).max(160.0));
                    ui.horizontal(|ui| {
                        let (br, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                        ui.painter().rect_filled(br, CornerRadius::same(7), with_alpha(bcol, 28));
                        ui.painter().rect_stroke(br, CornerRadius::same(7), Stroke::new(1.0, with_alpha(bcol, 70)), StrokeKind::Inside);
                        ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(9.0), bcol);
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.add(
                                egui::Label::new(egui::RichText::new(art_name).font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                    .truncate(),
                            );
                            let sub = if is_pending {
                                if art_size.is_empty() { "Uploading…".to_string() } else { format!("{art_size} · Uploading…") }
                            } else {
                                art_size.clone()
                            };
                            if !sub.is_empty() {
                                ui.label(egui::RichText::new(sub).font(regular_font(10.5)).color(TEXT_MUTED()));
                            }
                        });
                        if !is_pending {
                            let cta_lbl = if crate::ui::widget_webview::is_video_asset(art_mime, art_name) {
                                "Watch in App"
                            } else if crate::ui::widget_webview::is_audio_asset(art_mime, art_name) {
                                "Play in App"
                            } else {
                                "Preview"
                            };
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(cta_lbl).font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                            .fill(BG_ELEVATED())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(7)),
                                    )
                                    .clicked()
                                {
                                    action.open_artifact = Some(aid.clone());
                                }
                            });
                        }
                    });
                });
            ui.add_space(4.0);
        }
    }
}

/// Blends `tint` over `base` by `amount` (`0.0..=1.0`) for cohesive agent-colored bubbles.
pub fn blend_color(base: Color32, tint: Color32, amount: f32) -> Color32 {
    let t = amount.clamp(0.0, 1.0);
    let mix = |a: u8, b: u8| -> u8 { (a as f32 + (b as f32 - a as f32) * t).round().clamp(0.0, 255.0) as u8 };
    Color32::from_rgb(
        mix(base.r(), tint.r()),
        mix(base.g(), tint.g()),
        mix(base.b(), tint.b()),
    )
}

/// Returns a compact preview when a user prompt is long (> 220 chars or > 4 lines),
/// or `None` when the prompt is already short enough to show in full.
pub fn collapse_long_prompt(text: &str) -> Option<String> {
    const MAX_CHARS: usize = 220;
    const MAX_LINES: usize = 4;
    const PREVIEW_CHARS: usize = 185;
    const PREVIEW_LINES: usize = 3;

    let trimmed = text.trim();
    let total_chars = trimmed.chars().count();
    let lines: Vec<&str> = trimmed.lines().collect();
    if total_chars <= MAX_CHARS && lines.len() <= MAX_LINES {
        return None;
    }

    let mut out = String::new();
    let mut used = 0usize;
    for (idx, line) in lines.iter().take(PREVIEW_LINES).enumerate() {
        if idx > 0 {
            if used + 1 >= PREVIEW_CHARS {
                break;
            }
            out.push('\n');
            used += 1;
        }
        let rem = PREVIEW_CHARS.saturating_sub(used);
        if line.chars().count() <= rem {
            out.push_str(line);
            used += line.chars().count();
        } else {
            let taken: String = line.chars().take(rem).collect();
            let clipped = taken
                .rfind(char::is_whitespace)
                .filter(|&pos| pos > taken.len() / 2)
                .map(|pos| &taken[..pos])
                .unwrap_or(&taken)
                .trim_end();
            out.push_str(clipped);
            break;
        }
    }
    let final_preview = out.trim_end();
    if final_preview.is_empty() {
        Some(format!("{}…", trimmed.chars().take(PREVIEW_CHARS).collect::<String>().trim_end()))
    } else {
        Some(format!("{final_preview}…"))
    }
}

pub fn paint_prompt_chevron(painter: &egui::Painter, c: egui::Pos2, expanded: bool, col: Color32) {
    let st = Stroke::new(1.5, col);
    if expanded {
        // Upward chevron (^)
        painter.line_segment([pos2(c.x - 3.6, c.y + 1.8), pos2(c.x, c.y - 2.0)], st);
        painter.line_segment([pos2(c.x, c.y - 2.0), pos2(c.x + 3.6, c.y + 1.8)], st);
    } else {
        // Downward chevron (v)
        painter.line_segment([pos2(c.x - 3.6, c.y - 1.8), pos2(c.x, c.y + 2.0)], st);
        painter.line_segment([pos2(c.x, c.y + 2.0), pos2(c.x + 3.6, c.y - 1.8)], st);
    }
}

fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn render_widget_body(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    w: &TeamWidget,
    owner_conv_id: &str,
    server_url: &str,
    expanded: bool,
    action: &mut ChatAction,
) {
    match w.kind.as_str() {
        "stats" => {
            if let Some(items) = w.data.get("items").and_then(|v| v.as_array()) {
                for row in items {
                    let lbl = row.get("label").and_then(|v| v.as_str()).unwrap_or("");
                    let val = row.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(lbl).font(regular_font(if expanded { 12.5 } else { 10.8 })).color(TEXT_MUTED()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(egui::RichText::new(val).font(bold_font(if expanded { 14.0 } else { 11.2 })).color(TEXT_PRIMARY()));
                        });
                    });
                }
            }
        }
        "list" => {
            if let Some(items) = w.data.get("items").and_then(|v| v.as_array()) {
                for (idx, row) in items.iter().enumerate() {
                    let txt = row.get("text").and_then(|v| v.as_str()).unwrap_or("");
                    let mut done = row.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
                    let was_done = done;
                    let resp = ui.checkbox(
                        &mut done,
                        egui::RichText::new(txt)
                            .font(regular_font(if expanded { 12.5 } else { 11.0 }))
                            .color(if was_done { TEXT_MUTED() } else { TEXT_PRIMARY() }),
                    );
                    if resp.changed() {
                        action.toggle_widget_item = Some((owner_conv_id.to_string(), w.id.clone(), idx, done));
                    }
                }
            }
        }
        "progress" => {
            let lbl = w.data.get("label").and_then(|v| v.as_str()).unwrap_or("Progress");
            let pct = w.data.get("value").and_then(|v| v.as_f64()).unwrap_or(0.0).clamp(0.0, 100.0) as f32;
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(lbl).font(regular_font(if expanded { 12.5 } else { 10.8 })).color(TEXT_SECONDARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(egui::RichText::new(format!("{}%", pct.round() as i32)).font(mono_font(if expanded { 12.0 } else { 10.5 })).color(TEXT_PRIMARY()));
                });
            });
            ui.add_space(4.0);
            let (br, _) = ui.allocate_exact_size(vec2(ui.available_width(), if expanded { 8.0 } else { 6.0 }), Sense::hover());
            ui.painter().rect_filled(br, CornerRadius::same(4), BG_ELEVATED());
            let fill_w = (br.width() * (pct / 100.0)).max(if pct > 0.0 { 4.0 } else { 0.0 });
            ui.painter().rect_filled(
                Rect::from_min_size(br.min, vec2(fill_w, br.height())),
                CornerRadius::same(4),
                ACCENT_COBALT(),
            );
        }
        "links" => {
            if let Some(items) = w.data.get("items").and_then(|v| v.as_array()) {
                for row in items {
                    let lbl = row.get("label").and_then(|v| v.as_str()).unwrap_or("Link");
                    let url = row.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    if !url.is_empty()
                        && ui
                            .link(egui::RichText::new(lbl).font(regular_font(if expanded { 12.5 } else { 11.2 })).color(ACCENT_BLUE()))
                            .on_hover_text(url)
                            .clicked()
                    {
                        action.open_url = Some(url.to_string());
                    }
                }
            }
        }
        "rich" => {
            if let Some(txt) = w.data.get("text").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                let style = widget_markdown_style(if expanded { 13.0 } else { 11.5 });
                render_rich_markdown(ui, txt, &style, ui.available_width().max(120.0));
                ui.add_space(6.0);
            }
            if let Some(stats) = w.data.get("stats").and_then(|v| v.as_array()) {
                for row in stats {
                    let lbl = row.get("label").and_then(|v| v.as_str()).unwrap_or("");
                    let val = row.get("value").and_then(|v| v.as_str()).unwrap_or("");
                    if !lbl.is_empty() {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(lbl).font(regular_font(11.0)).color(TEXT_MUTED()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                ui.label(egui::RichText::new(val).font(bold_font(11.5)).color(TEXT_PRIMARY()));
                            });
                        });
                    }
                }
                if !stats.is_empty() {
                    ui.add_space(6.0);
                }
            }
            if let Some(sched) = w.data.get("schedule").and_then(|v| v.as_array()) {
                for ev in sched {
                    let lbl = ev.get("label").and_then(|v| v.as_str()).unwrap_or("");
                    let when = ev.get("when").and_then(|v| v.as_str()).unwrap_or("");
                    let note = ev.get("note").and_then(|v| v.as_str()).unwrap_or("");
                    let url = ev.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    if !lbl.is_empty() {
                        if !url.is_empty() {
                            if ui.link(egui::RichText::new(lbl).font(medium_font(11.5)).color(ACCENT_BLUE())).clicked() {
                                action.open_url = Some(url.to_string());
                            }
                        } else {
                            ui.label(egui::RichText::new(lbl).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                        }
                        if !when.is_empty() {
                            ui.label(egui::RichText::new(when).font(mono_font(10.0)).color(TEXT_MUTED()));
                        }
                        if !note.is_empty() {
                            ui.label(egui::RichText::new(note).font(regular_font(10.5)).color(TEXT_SECONDARY()));
                        }
                        ui.add_space(4.0);
                    }
                }
            }
            if let Some(items) = w.data.get("items").and_then(|v| v.as_array()) {
                for item in items {
                    let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("link");
                    let title = item.get("title").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("Attachment");
                    let caption = item.get("caption").and_then(|v| v.as_str()).unwrap_or("");
                    let raw_url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    let resolved_url = if raw_url.starts_with("/api/") && !server_url.is_empty() {
                        format!("{}{raw_url}", server_url.trim_end_matches('/'))
                    } else {
                        raw_url.to_string()
                    };
                    if kind == "image" && !resolved_url.is_empty() {
                        let tex = state.image_textures.get(&resolved_url).map(|(t, s)| (t.clone(), *s));
                        let loading = state.image_loading.contains(&resolved_url);
                        let failed = state.image_failed.contains(&resolved_url);
                        if tex.is_none() && !loading && !failed {
                            state.image_loading.insert(resolved_url.clone());
                            action.fetch_image_urls.push(resolved_url.clone());
                        }
                        if let Some((handle, [iw, ih])) = tex {
                            let max_w = ui.available_width().min(if expanded { 640.0 } else { 260.0 });
                            let aspect = (iw.max(1) as f32) / (ih.max(1) as f32);
                            let draw_w = max_w;
                            let draw_h = (draw_w / aspect).clamp(64.0, if expanded { 420.0 } else { 180.0 });
                            let (ir, iresp) = ui.allocate_exact_size(vec2(draw_w, draw_h), Sense::click());
                            egui::Image::new((handle.id(), ir.size()))
                                .corner_radius(CornerRadius::same(8))
                                .paint_at(ui, ir);
                            if iresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if iresp.on_hover_text("Click to zoom").clicked() {
                                state.lightbox = Some((resolved_url.clone(), title.to_string()));
                            }
                        } else if loading {
                            ui.label(egui::RichText::new(format!("Loading {title}…")).font(regular_font(10.5)).color(TEXT_MUTED()));
                        } else if ui.link(egui::RichText::new(title).font(regular_font(11.0)).color(ACCENT_BLUE())).clicked() {
                            action.open_url = Some(resolved_url);
                        }
                        if !caption.is_empty() {
                            ui.label(egui::RichText::new(caption).font(regular_font(10.2)).color(TEXT_MUTED()));
                        }
                    } else if kind == "map" {
                        let q = item.get("q").and_then(|v| v.as_str()).unwrap_or("");
                        let coords = match (item.get("lat").and_then(|v| v.as_f64()), item.get("lon").and_then(|v| v.as_f64())) {
                            (Some(lat), Some(lon)) => format!("{lat:.4}, {lon:.4}"),
                            _ => String::new(),
                        };
                        let map_url = if !resolved_url.is_empty() {
                            resolved_url
                        } else if !coords.is_empty() {
                            format!("https://www.openstreetmap.org/?mlat={}&mlon={}", item.get("lat").and_then(|v| v.as_f64()).unwrap_or(0.0), item.get("lon").and_then(|v| v.as_f64()).unwrap_or(0.0))
                        } else if !q.is_empty() {
                            format!("https://www.openstreetmap.org/search?query={}", crate::api::pikpam::urlencoding_component(q))
                        } else {
                            String::new()
                        };
                        ui.label(egui::RichText::new(format!("📍 {title}")).font(medium_font(11.2)).color(TEXT_PRIMARY()));
                        if !coords.is_empty() {
                            ui.label(egui::RichText::new(coords).font(mono_font(10.0)).color(TEXT_MUTED()));
                        }
                        if !map_url.is_empty() && ui.link(egui::RichText::new("Open map").font(regular_font(10.8)).color(ACCENT_BLUE())).clicked() {
                            action.open_url = Some(map_url);
                        }
                    } else if !resolved_url.is_empty() {
                        if ui.link(egui::RichText::new(format!("↗ {title}")).font(regular_font(11.2)).color(ACCENT_BLUE())).on_hover_text(&resolved_url).clicked() {
                            action.open_url = Some(resolved_url);
                        }
                        if !caption.is_empty() {
                            ui.label(egui::RichText::new(caption).font(regular_font(10.2)).color(TEXT_MUTED()));
                        }
                    }
                    ui.add_space(4.0);
                }
            }
        }
        "app" => {
            let desc = w
                .data
                .get("description")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Interactive mini-app widget.");
            ui.label(egui::RichText::new(desc).font(regular_font(11.0)).color(TEXT_SECONDARY()));
            if let Some(actions) = w.data.get("actions").and_then(|v| v.as_array()) {
                if !actions.is_empty() {
                    ui.add_space(4.0);
                    ui.horizontal_wrapped(|ui| {
                        for item in actions {
                            if let (Some(name), Some(prompt)) = (
                                item.get("name").and_then(|v| v.as_str()),
                                item.get("prompt").and_then(|v| v.as_str()),
                            ) {
                                let lbl = item.get("label").and_then(|v| v.as_str()).unwrap_or(name);
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(lbl).font(regular_font(10.5)).color(TEXT_PRIMARY()))
                                            .fill(BG_ELEVATED())
                                            .corner_radius(CornerRadius::same(6)),
                                    )
                                    .clicked()
                                {
                                    action.trigger_widget_action = Some((
                                        owner_conv_id.to_string(),
                                        w.id.clone(),
                                        name.to_string(),
                                        prompt.to_string(),
                                    ));
                                }
                            }
                        }
                    });
                }
            }
            ui.add_space(6.0);
            if ui
                .add(
                    egui::Button::new(egui::RichText::new("Open Widget in App").font(bold_font(11.2)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(7))
                        .min_size(vec2(ui.available_width(), 28.0)),
                )
                .clicked()
            {
                state.active_widget_viewer = Some((owner_conv_id.to_string(), w.id.clone()));
                state.widget_webview_error = None;
            }
        }
        _ => {
            let body = w.data.get("text").and_then(|v| v.as_str()).unwrap_or("");
            if !body.is_empty() {
                if expanded {
                    let style = widget_markdown_style(13.0);
                    render_rich_markdown(ui, body, &style, ui.available_width().max(120.0));
                } else {
                    ui.label(egui::RichText::new(body).font(regular_font(11.2)).color(TEXT_SECONDARY()));
                }
            } else {
                ui.label(egui::RichText::new(format!("{} widget", w.kind)).font(regular_font(10.8)).color(TEXT_MUTED()));
            }
        }
    }
}

fn widget_markdown_style(body_size: f32) -> MarkdownStyle {
    MarkdownStyle {
        body_size,
        text_color: TEXT_PRIMARY(),
        strong_color: COWORK_STRONG(),
        muted_color: TEXT_MUTED(),
        accent_color: TEXT_SECONDARY(),
        code_bg: BG_ELEVATED(),
        code_fg: TEXT_PRIMARY(),
        quote_bg: BG_CARD(),
        link_color: ACCENT_BLUE(),
        highlight_bg: highlight_text_bg(),
        highlight_fg: TEXT_PRIMARY(),
        thick_body: false,
    }
}

fn show_inspector_widget_card(
    ui: &mut egui::Ui,
    state: &mut ChatState,
    w: &TeamWidget,
    owner_conv_id: &str,
    server_url: &str,
    action: &mut ChatAction,
) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(egui::Margin::same(10))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(&w.title).font(bold_font(11.8)).color(TEXT_PRIMARY()))
                            .frame(false),
                    )
                    .on_hover_text("Open widget in app")
                    .clicked()
                {
                    state.active_widget_viewer = Some((owner_conv_id.to_string(), w.id.clone()));
                    state.widget_webview_error = None;
                }
                if w.shared {
                    paint_status_pill(ui, "Shared", ACCENT_COBALT());
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(egui::Button::new(egui::RichText::new("×").font(bold_font(12.0)).color(TEXT_MUTED())).frame(false))
                        .on_hover_text("Delete widget")
                        .clicked()
                    {
                        action.delete_widget = Some((owner_conv_id.to_string(), w.id.clone()));
                    }
                    if ui
                        .add(egui::Button::new(egui::RichText::new("Open").font(regular_font(10.2)).color(ACCENT_BLUE())).frame(false))
                        .on_hover_text("Expand widget in app")
                        .clicked()
                    {
                        state.active_widget_viewer = Some((owner_conv_id.to_string(), w.id.clone()));
                        state.widget_webview_error = None;
                    }
                });
            });
            ui.add_space(4.0);
            render_widget_body(ui, state, w, owner_conv_id, server_url, false, action);
        });
}

fn format_short_ts(iso: &str) -> String {
    crate::ui::format_local_hhmm(iso)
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

    #[test]
    fn dynamic_slash_commands_include_mission_and_server_skills() {
        let skills = vec![
            crate::models::SkillItem {
                name: "frontend-design".into(),
                description: "Build rich interfaces".into(),
                scope: "global".into(),
                ..Default::default()
            },
            crate::models::SkillItem {
                name: "seo-audit".into(),
                description: "Audit organic traffic".into(),
                scope: "project".into(),
                ..Default::default()
            },
        ];
        let cmds = super::build_dynamic_slash_commands(&skills);
        assert!(cmds.iter().any(|c| c.cmd == "/mission"));
        assert!(cmds.iter().any(|c| c.cmd == "/frontend-design" && c.is_skill));
        assert!(cmds.iter().any(|c| c.cmd == "/seo-audit" && c.is_skill));

        let m_matches = super::filter_slash_commands("/mis", &cmds);
        assert_eq!(m_matches.len(), 1);
        assert_eq!(m_matches[0].cmd, "/mission");

        let s_matches = super::filter_slash_commands("/seo", &cmds);
        assert_eq!(s_matches.len(), 1);
        assert_eq!(s_matches[0].cmd, "/seo-audit");

        let mut st = super::ChatState::new();
        st.composer_text = "/mission Build a landing page".into();
        let mut act = super::ChatAction::default();
        super::dispatch_chat_composer(&mut st, &mut act, &[], None, &skills);
        assert_eq!(act.start_mission.as_deref(), Some("Build a landing page"));
        assert!(st.composer_text.is_empty());
    }

    #[test]
    fn collapses_only_long_user_prompts_with_clean_preview() {
        assert!(super::collapse_long_prompt("Short question").is_none());
        assert!(super::collapse_long_prompt("Line 1\nLine 2\nLine 3\nLine 4").is_none());

        let many_lines = "Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6";
        let preview = super::collapse_long_prompt(many_lines).expect("5+ lines should auto-collapse");
        assert!(preview.ends_with('…'));
        assert!(preview.lines().count() <= 3);

        let long_para = "word ".repeat(70);
        let preview_para = super::collapse_long_prompt(&long_para).expect(">220 chars should auto-collapse");
        assert!(preview_para.ends_with('…'));
        assert!(preview_para.chars().count() <= 190);
    }

    #[test]
    fn encodes_document_attachments_with_office_and_pdf_mimes() {
        let dir = std::env::temp_dir().join(format!("pikpam-chat-att-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let pdf = dir.join("proposal.pdf");
        let docx = dir.join("spec.docx");
        let xlsx = dir.join("budget.xlsx");
        std::fs::write(&pdf, b"%PDF-1.4 demo").unwrap();
        std::fs::write(&docx, b"PK\x03\x04demo").unwrap();
        std::fs::write(&xlsx, b"PK\x03\x04demo").unwrap();

        let encoded = super::encode_attachments(&[pdf.clone(), docx.clone(), xlsx.clone()]);
        assert_eq!(encoded.len(), 3);
        assert_eq!(encoded[0].0, "proposal.pdf");
        assert_eq!(encoded[0].1, "application/pdf");
        assert!(encoded[0].2.starts_with("data:application/pdf;base64,"));
        assert_eq!(encoded[1].1, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        assert_eq!(encoded[2].1, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolves_live_activity_icons_for_websites_apps_and_tools() {
        let web_prog = super::TeamProgress {
            agent_name: "Scout".into(),
            tool: Some("browse".into()),
            web_url: Some("https://docs.stripe.com/api".into()),
            ..Default::default()
        };
        let (icon, label) = super::resolve_live_activity(&web_prog, "", true, false);
        assert_eq!(
            icon,
            super::LiveToolIcon::Website { host: Some("docs.stripe.com".into()) }
        );
        assert_eq!(label, "Browsing docs.stripe.com");

        let detail_url_prog = super::TeamProgress {
            agent_name: "Scout".into(),
            tool: Some("web_fetch".into()),
            detail: Some("fetch https://www.github.com/openai/codex".into()),
            ..Default::default()
        };
        let (icon2, label2) = super::resolve_live_activity(&detail_url_prog, "", true, false);
        assert_eq!(
            icon2,
            super::LiveToolIcon::Website { host: Some("github.com".into()) }
        );
        assert_eq!(label2, "Fetching github.com");

        let app_prog = super::TeamProgress {
            agent_name: "PA".into(),
            tool: Some("connected_apps".into()),
            app_service: Some("gmail".into()),
            detail: Some("app gmail · gmail_list_messages".into()),
            ..Default::default()
        };
        let (icon3, label3) = super::resolve_live_activity(&app_prog, "", true, false);
        assert_eq!(
            icon3,
            super::LiveToolIcon::BrandApp {
                slug: "gmail".into(),
                host: None,
                fallback_mail: true,
            }
        );
        assert!(label3.starts_with("Using Gmail"));

        let mcp_prog = super::TeamProgress {
            agent_name: "Dev".into(),
            tool: Some("mcp_call".into()),
            mcp_server: Some("linear".into()),
            detail: Some("mcp linear_create_issue".into()),
            ..Default::default()
        };
        let (icon4, label4) = super::resolve_live_activity(&mcp_prog, "", true, false);
        assert_eq!(
            icon4,
            super::LiveToolIcon::BrandApp {
                slug: "linear".into(),
                host: None,
                fallback_mail: false,
            }
        );
        assert!(label4.starts_with("Using Linear"));

        let cmd_prog = super::TeamProgress {
            agent_name: "Dev".into(),
            tool: Some("run_command".into()),
            detail: Some("$ cargo test".into()),
            ..Default::default()
        };
        let (icon5, label5) = super::resolve_live_activity(&cmd_prog, "", true, false);
        assert_eq!(icon5, super::LiveToolIcon::Language(super::LangKind::Rust));
        assert_eq!(label5, "Running · cargo test");

        let plain_cmd_prog = super::TeamProgress {
            agent_name: "Dev".into(),
            tool: Some("run_command".into()),
            detail: Some("$ echo hello".into()),
            ..Default::default()
        };
        let (icon5b, label5b) = super::resolve_live_activity(&plain_cmd_prog, "", true, false);
        assert_eq!(icon5b, super::LiveToolIcon::Terminal);
        assert_eq!(label5b, "Running · echo hello");

        let edit_prog = super::TeamProgress {
            agent_name: "Dev".into(),
            tool: Some("apply_edit".into()),
            detail: Some("edit src/ui/chat.rs".into()),
            ..Default::default()
        };
        let (icon6, label6) = super::resolve_live_activity(&edit_prog, "", true, false);
        assert_eq!(icon6, super::LiveToolIcon::Language(super::LangKind::Rust));
        assert_eq!(label6, "Editing src/ui/chat.rs");

        let plain_edit_prog = super::TeamProgress {
            agent_name: "Dev".into(),
            tool: Some("apply_edit".into()),
            detail: Some("edit notes.txt".into()),
            ..Default::default()
        };
        let (icon6b, label6b) = super::resolve_live_activity(&plain_edit_prog, "", true, false);
        assert_eq!(icon6b, super::LiveToolIcon::FileEdit);
        assert_eq!(label6b, "Editing notes.txt");
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum LiveToolIcon {
    Website { host: Option<String> },
    BrandApp { slug: String, host: Option<String>, fallback_mail: bool },
    Language(LangKind),
    Terminal,
    Desktop,
    FileRead,
    FileEdit,
    Folder,
    Search,
    Code,
    Vault,
    Checklist,
    Mail,
    Team,
    Sparkle,
}

fn extract_url_host_from_text(raw: &str) -> Option<String> {
    if let Some(h) = extract_host_domain(raw) {
        return Some(h);
    }
    for token in raw.split_whitespace() {
        let cleaned = token.trim_matches(|c: char| matches!(c, '"' | '\'' | '(' | ')' | '[' | ']' | '<' | '>' | ',' | ';'));
        if cleaned.starts_with("https://") || cleaned.starts_with("http://") {
            if let Some(h) = extract_host_domain(cleaned) {
                return Some(h);
            }
        }
    }
    None
}

fn pretty_service_name(raw: &str) -> String {
    let key = raw.trim();
    if key.is_empty() {
        return String::new();
    }
    let low: String = key
        .to_ascii_lowercase()
        .chars()
        .filter(|c| !matches!(c, ' ' | '_' | '-'))
        .collect();
    let known = match low.as_str() {
        "gmail" | "googlemail" => Some("Gmail"),
        "mail" => Some("Mail"),
        "github" => Some("GitHub"),
        "gitlab" => Some("GitLab"),
        "bitbucket" => Some("Bitbucket"),
        "youtube" => Some("YouTube"),
        "hubspot" => Some("HubSpot"),
        "openai" => Some("OpenAI"),
        "whatsapp" => Some("WhatsApp"),
        "googlecalendar" | "gcalendar" => Some("Google Calendar"),
        "googledrive" | "gdrive" => Some("Google Drive"),
        "googledocs" => Some("Google Docs"),
        "googlesheets" => Some("Google Sheets"),
        "googleslides" => Some("Google Slides"),
        "googlemeet" => Some("Google Meet"),
        "microsoftteams" | "teams" => Some("Microsoft Teams"),
        "linkedin" => Some("LinkedIn"),
        "sendgrid" => Some("SendGrid"),
        "cloudflare" => Some("Cloudflare"),
        "notion" => Some("Notion"),
        "slack" => Some("Slack"),
        "linear" => Some("Linear"),
        "jira" => Some("Jira"),
        "figma" => Some("Figma"),
        "stripe" => Some("Stripe"),
        "shopify" => Some("Shopify"),
        "dropbox" => Some("Dropbox"),
        "outlook" => Some("Outlook"),
        "resend" => Some("Resend"),
        "vercel" => Some("Vercel"),
        "netlify" => Some("Netlify"),
        "supabase" => Some("Supabase"),
        "airtable" => Some("Airtable"),
        "zoom" => Some("Zoom"),
        "discord" => Some("Discord"),
        "telegram" => Some("Telegram"),
        "coolify" => Some("Coolify"),
        "mcp" => Some("MCP"),
        _ => None,
    };
    if let Some(name) = known {
        return name.to_string();
    }
    key.replace(['_', '-'], " ")
        .split_whitespace()
        .map(|w| {
            let mut chs = w.chars();
            match chs.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chs.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn short_activity_target(raw: &str, max_chars: usize) -> String {
    let trimmed = raw.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let normalized = trimmed.replace('\\', "/");
    let parts: Vec<&str> = normalized.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() > 2 {
        let tail = format!("…/{}/{}", parts[parts.len() - 2], parts[parts.len() - 1]);
        if tail.chars().count() <= max_chars {
            return tail;
        }
    }
    let mut out: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn pretty_action_words(raw_op: &str, raw_svc: &str) -> String {
    let mut op = raw_op.trim();
    if op.is_empty() {
        return String::new();
    }
    if let Some(rest) = op.strip_prefix("mcp:") {
        let segs: Vec<&str> = rest.split(':').collect();
        if segs.len() >= 2 {
            op = segs.last().copied().unwrap_or(op);
        }
    }
    let svc_low = raw_svc.trim().to_ascii_lowercase();
    let tokens: Vec<String> = op
        .split(|c: char| matches!(c, '_' | ':' | '-' | ' '))
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
        .collect();
    let trimmed_tokens: &[String] = if !svc_low.is_empty() && tokens.len() > 1 && tokens[0] == svc_low {
        &tokens[1..]
    } else {
        &tokens[..]
    };
    let joined = trimmed_tokens.join(" ");
    let mut chs = joined.chars();
    match chs.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chs.as_str()),
        None => String::new(),
    }
}

fn resolve_live_activity(
    prog: &TeamProgress,
    cleaned_prog: &str,
    is_status_placeholder: bool,
    has_streaming_prose: bool,
) -> (LiveToolIcon, String) {
    let tool = prog.tool.as_deref().map(str::trim).unwrap_or("");
    let detail = prog.detail.as_deref().map(str::trim).unwrap_or("");
    let service = prog.app_service.as_deref().map(str::trim).unwrap_or("");
    let mcp = prog.mcp_server.as_deref().map(str::trim).unwrap_or("");
    let host = prog
        .web_url
        .as_deref()
        .and_then(extract_url_host_from_text)
        .or_else(|| extract_url_host_from_text(detail));

    // 1. Connected apps & custom service integrations (real app logo / favicon)
    if !service.is_empty() || matches!(tool, "connected_apps" | "query_connection") {
        let svc_name = if !service.is_empty() {
            pretty_service_name(service)
        } else if let Some(h) = host.as_deref() {
            h.to_string()
        } else {
            "connected app".to_string()
        };
        let raw_act = detail
            .strip_prefix("app ")
            .or_else(|| detail.strip_prefix("conn "))
            .and_then(|s| s.split('·').nth(1))
            .unwrap_or("");
        let act = pretty_action_words(raw_act, service);
        let label = if act.is_empty() {
            format!("Using {svc_name}")
        } else {
            format!("Using {svc_name} · {}", short_activity_target(&act, 36))
        };
        let is_mail = matches!(
            service.to_ascii_lowercase().as_str(),
            "mail" | "gmail" | "googlemail" | "outlook" | "imap" | "smtp"
        );
        return (
            LiveToolIcon::BrandApp {
                slug: service.to_ascii_lowercase(),
                host,
                fallback_mail: is_mail,
            },
            label,
        );
    }

    // 2. MCP server tools (real server brand logo / favicon)
    if !mcp.is_empty() || tool == "mcp_call" {
        let srv_name = if !mcp.is_empty() {
            pretty_service_name(mcp)
        } else {
            "MCP".to_string()
        };
        let raw_op = detail.strip_prefix("mcp ").unwrap_or("");
        let act = pretty_action_words(raw_op, mcp);
        let label = if act.is_empty() {
            format!("Using {srv_name}")
        } else {
            format!("Using {srv_name} · {}", short_activity_target(&act, 36))
        };
        return (
            LiveToolIcon::BrandApp {
                slug: mcp.to_ascii_lowercase(),
                host,
                fallback_mail: false,
            },
            label,
        );
    }

    // 3. Websites & web browsing (real website favicon)
    if matches!(tool, "browse" | "browser" | "web_fetch" | "request_browser_auth") || (host.is_some() && !matches!(tool, "run_command" | "ssh_exec")) {
        let label = if let Some(h) = host.as_deref() {
            if tool == "web_fetch" {
                format!("Fetching {h}")
            } else if tool == "request_browser_auth" {
                format!("Signing in to {h}")
            } else if tool.starts_with("connection_") {
                format!("Connecting to {h}")
            } else {
                format!("Browsing {h}")
            }
        } else if tool == "web_fetch" {
            "Fetching web page".to_string()
        } else {
            "Browsing the web".to_string()
        };
        return (LiveToolIcon::Website { host }, label);
    }

    // 4. Native tools with real tool icons
    if !tool.is_empty() {
        let (icon, label) = match tool {
            "search_web" | "web_search" => {
                let q = detail.strip_prefix("search web ").unwrap_or("").trim();
                let lbl = if q.is_empty() {
                    "Searching the web".to_string()
                } else {
                    format!("Searching web · {}", short_activity_target(q, 42))
                };
                (LiveToolIcon::Search, lbl)
            }
            "read_file" | "lsp_diagnostics" | "lsp_definition" | "lsp_references" | "lsp_hover"
            | "lsp_symbols" | "inspect_connection_response" => {
                let target = detail.strip_prefix("read ").unwrap_or(detail).trim();
                let lbl = if !target.is_empty() && tool == "read_file" {
                    format!("Reading {}", short_activity_target(target, 42))
                } else if tool == "inspect_connection_response" {
                    "Inspecting response".to_string()
                } else {
                    "Inspecting files".to_string()
                };
                let icon = detect_lang_from_path(target)
                    .map(LiveToolIcon::Language)
                    .unwrap_or(LiveToolIcon::FileRead);
                (icon, lbl)
            }
            "write_file" | "apply_edit" | "edit_file" | "create_document" => {
                let target = detail
                    .strip_prefix("write ")
                    .or_else(|| detail.strip_prefix("edit "))
                    .or_else(|| detail.strip_prefix("create "))
                    .unwrap_or("")
                    .trim();
                let verb = if tool == "write_file" {
                    "Writing"
                } else if tool == "create_document" {
                    "Preparing"
                } else {
                    "Editing"
                };
                let lbl = if target.is_empty() {
                    format!("{verb} file")
                } else {
                    format!("{verb} {}", short_activity_target(target, 42))
                };
                let icon = detect_lang_from_path(target)
                    .map(LiveToolIcon::Language)
                    .unwrap_or(LiveToolIcon::FileEdit);
                (icon, lbl)
            }
            "list_files" | "folder_manage" => {
                let target = detail.strip_prefix("list ").unwrap_or("").trim();
                let lbl = if target.is_empty() {
                    "Listing files".to_string()
                } else {
                    format!("Listing {}", short_activity_target(target, 40))
                };
                (LiveToolIcon::Folder, lbl)
            }
            "search_files" | "search_history" | "agent_memory" => {
                let target = detail.strip_prefix("search ").unwrap_or("").trim();
                let lbl = if tool == "agent_memory" {
                    "Checking memory".to_string()
                } else if target.is_empty() {
                    "Searching files".to_string()
                } else {
                    format!("Searching {}", short_activity_target(target, 40))
                };
                (LiveToolIcon::Search, lbl)
            }
            "run_command" | "computer_process" | "computer_status" | "ssh_exec" => {
                let cmd = detail.strip_prefix("$ ").unwrap_or(detail).trim();
                let lbl = if tool == "ssh_exec" {
                    if cmd.is_empty() {
                        "Running on server".to_string()
                    } else {
                        format!("SSH · {}", short_activity_target(cmd, 42))
                    }
                } else if cmd.is_empty() {
                    "Running command".to_string()
                } else {
                    format!("Running · {}", short_activity_target(cmd, 42))
                };
                let icon = detect_lang_from_command(cmd)
                    .map(LiveToolIcon::Language)
                    .unwrap_or(LiveToolIcon::Terminal);
                (icon, lbl)
            }
            "desktop_screenshot" | "desktop_input" | "computer_handoff" | "switch_computer" | "local_pc" => {
                let lbl = match tool {
                    "local_pc" => "Working on your PC".to_string(),
                    "desktop_screenshot" => "Viewing desktop screen".to_string(),
                    "switch_computer" => "Switching computer".to_string(),
                    _ => "Operating desktop".to_string(),
                };
                (LiveToolIcon::Desktop, lbl)
            }
            "gitu_task" | "create_skill" | "update_skill" | "use_skill" | "list_skills" | "widget_manage" => {
                let lbl = if tool == "gitu_task" {
                    let g = detail.strip_prefix("gitu ").unwrap_or("").trim();
                    if g.is_empty() {
                        "Running coding task".to_string()
                    } else {
                        format!("Coding · {}", short_activity_target(g, 42))
                    }
                } else if tool == "widget_manage" {
                    "Updating widget".to_string()
                } else {
                    "Using skill".to_string()
                };
                (LiveToolIcon::Code, lbl)
            }
            "vault_list" | "vault_fill" | "request_credential" | "request_permission" => {
                let lbl = match tool {
                    "vault_list" => "Checking Vault".to_string(),
                    "vault_fill" => "Autofilling from Vault".to_string(),
                    "request_permission" => "Requesting approval".to_string(),
                    _ => "Connecting account".to_string(),
                };
                (LiveToolIcon::Vault, lbl)
            }
            "todo_manage" => (LiveToolIcon::Checklist, "Updating checklist".to_string()),
            "spawn_sub_agent" | "spawn_subagent" | "message_teammate" | "user_profile" | "team_manage" => {
                let lbl = match tool {
                    "message_teammate" => "Messaging teammate".to_string(),
                    "user_profile" => "Updating profile".to_string(),
                    _ => "Coordinating teammate".to_string(),
                };
                (LiveToolIcon::Team, lbl)
            }
            t if t.starts_with("mail_") => (LiveToolIcon::Mail, "Working with mail".to_string()),
            t if t.starts_with("connection_") || t == "update_connection" => {
                (LiveToolIcon::BrandApp { slug: String::new(), host: None, fallback_mail: false }, "Using connection".to_string())
            }
            other => {
                let nice = pretty_action_words(other, "");
                let lbl = if nice.is_empty() {
                    "Working".to_string()
                } else {
                    nice
                };
                (LiveToolIcon::Sparkle, lbl)
            }
        };
        return (icon, label);
    }

    // 5. Phase-based status when no tool is currently running
    let phase_label = if has_streaming_prose {
        "Responding".to_string()
    } else {
        match prog.phase.as_deref() {
            Some("reasoning") => "Reasoning".to_string(),
            Some("thinking") => "Thinking".to_string(),
            Some("responding") => "Responding".to_string(),
            _ if !is_status_placeholder => short_activity_target(cleaned_prog.trim(), 56),
            _ => "Working".to_string(),
        }
    };
    (LiveToolIcon::Sparkle, phase_label)
}

fn blend_silver(a: Color32, b: Color32, t: f32) -> Color32 {
    let t = t.clamp(0.0, 1.0);
    let lerp = |x: u8, y: u8| -> u8 { (x as f32 + (y as f32 - x as f32) * t).round() as u8 };
    Color32::from_rgba_unmultiplied(
        lerp(a.r(), b.r()),
        lerp(a.g(), b.g()),
        lerp(a.b(), b.b()),
        lerp(a.a(), b.a()),
    )
}

fn silver_shimmer_palette() -> (Color32, Color32, Color32) {
    if is_light_mode() {
        (
            Color32::from_rgb(0x64, 0x74, 0x8B), // cool slate-silver base
            Color32::from_rgb(0x94, 0xA3, 0xB8), // metallic mid silver
            Color32::from_rgb(0x1E, 0x29, 0x3B), // crisp specular ink peak
        )
    } else {
        (
            Color32::from_rgb(0x85, 0x85, 0x8E), // subordinate muted silver base
            Color32::from_rgb(0xC2, 0xC6, 0xD2), // bright sterling silver
            Color32::from_rgb(0xF4, 0xF6, 0xFA), // specular white-silver highlight
        )
    }
}

fn silver_shimmer_wave(base: Color32, mid: Color32, peak: Color32, dist: f32, half_band: f32) -> (Color32, f32) {
    let t = (1.0 - (dist.abs() / half_band.max(1.0))).clamp(0.0, 1.0);
    let col = if t > 0.62 {
        blend_silver(mid, peak, (t - 0.62) / 0.38)
    } else {
        blend_silver(base, mid, t / 0.62)
    };
    (col, t)
}

fn paint_vector_tool_icon(painter: &egui::Painter, icon: &LiveToolIcon, center: egui::Pos2, size: f32, col: Color32) {
    match icon {
        LiveToolIcon::Website { .. } => paint_globe(painter, center, size, col),
        LiveToolIcon::BrandApp { fallback_mail: true, .. } | LiveToolIcon::Mail => {
            paint_mail(painter, center, size, col)
        }
        LiveToolIcon::BrandApp { .. } => paint_plug(painter, center, size, col),
        LiveToolIcon::Language(lang) => paint_lang_icon_mono(painter, center, size * 1.05, *lang, col),
        LiveToolIcon::Terminal => paint_terminal(painter, center, size, col),
        LiveToolIcon::Desktop => paint_monitor(painter, center, size, col),
        LiveToolIcon::FileRead => paint_eye(painter, center, size, col),
        LiveToolIcon::FileEdit => paint_pencil(painter, center, size * 0.85, col),
        LiveToolIcon::Folder => paint_folder(painter, center, size, col),
        LiveToolIcon::Search => paint_search(painter, center, size * 0.85, col),
        LiveToolIcon::Code => paint_code_brackets(painter, center, size * 0.9, col),
        LiveToolIcon::Vault => paint_key(painter, center, size * 0.9, col),
        LiveToolIcon::Checklist => paint_check(painter, center, size * 0.85, col),
        LiveToolIcon::Team => paint_user(painter, center, size * 0.9, col),
        LiveToolIcon::Sparkle => paint_sparkle(painter, center, size * 0.85, col),
    }
}

#[allow(clippy::too_many_arguments)]
fn paint_silver_shimmer_activity_row(
    ui: &mut egui::Ui,
    app_logos: &mut AppLogoCache,
    icon: &LiveToolIcon,
    agent_prefix: Option<&str>,
    label: &str,
    max_width: f32,
    time: f64,
    fetch_logo_urls: &mut Vec<String>,
) {
    let (shimmer_base, shimmer_mid, shimmer_peak) = silver_shimmer_palette();
    let full_text = match agent_prefix {
        Some(name) => format!("{name} · {label}"),
        None => label.to_string(),
    };
    let font = medium_font(12.0);
    let avail_text_w = (max_width - 34.0).max(100.0);
    // Clip text neatly so it never overflows the timeline column.
    let mut display_text = full_text.clone();
    let mut base_galley = ui
        .painter()
        .layout_no_wrap(display_text.clone(), font.clone(), shimmer_base);
    if base_galley.rect.width() > avail_text_w {
        let mut clipped = String::new();
        for ch in full_text.chars() {
            let mut next = clipped.clone();
            next.push(ch);
            next.push('…');
            let w = ui
                .painter()
                .layout_no_wrap(next, font.clone(), shimmer_base)
                .rect
                .width();
            if w > avail_text_w {
                break;
            }
            clipped.push(ch);
        }
        display_text = if clipped.is_empty() {
            "…".to_string()
        } else {
            format!("{clipped}…")
        };
        base_galley = ui
            .painter()
            .layout_no_wrap(display_text.clone(), font.clone(), shimmer_base);
    }

    let text_w = base_galley.rect.width();
    let icon_box_sz = 20.0_f32;
    let gap = 8.0_f32;
    let total_w = (icon_box_sz + gap + text_w + 6.0).min(max_width);
    let (row_rect, _) = ui.allocate_exact_size(vec2(total_w, 24.0), Sense::hover());

    // Continuous brushed-silver shimmer wave sweeping left-to-right across icon + label.
    let cycle = 1.9_f64;
    let phase = ((time % cycle) / cycle) as f32;
    let band_w = (total_w * 0.52).clamp(76.0, 180.0);
    let wave_center = row_rect.min.x - band_w * 0.5 + phase * (total_w + band_w);

    let icon_rect = Rect::from_center_size(
        pos2(row_rect.min.x + icon_box_sz * 0.5, row_rect.center().y),
        vec2(icon_box_sz, icon_box_sz),
    );
    let (icon_col, icon_shimmer_t) = silver_shimmer_wave(
        shimmer_base,
        shimmer_mid,
        shimmer_peak,
        icon_rect.center().x - wave_center,
        band_w * 0.52,
    );

    // Paint real website favicon or connected app / MCP brand logo when available;
    // otherwise paint a silver-shimmering native tool icon badge.
    let painted_brand = match icon {
        LiveToolIcon::Website { host: Some(h) } => app_logos.paint_shimmer_brand_icon(
            ui.painter(),
            icon_rect,
            "",
            None,
            Some(h.as_str()),
            icon_shimmer_t,
            icon_col,
            fetch_logo_urls,
        ),
        LiveToolIcon::BrandApp { slug, host, .. } if !slug.is_empty() || host.is_some() => {
            app_logos.paint_shimmer_brand_icon(
                ui.painter(),
                icon_rect,
                slug.as_str(),
                None,
                host.as_deref(),
                icon_shimmer_t,
                icon_col,
                fetch_logo_urls,
            )
        }
        _ => false,
    };

    if !painted_brand {
        let badge_fill = if is_light_mode() {
            with_alpha(shimmer_mid, (28.0 + icon_shimmer_t * 36.0) as u8)
        } else {
            with_alpha(shimmer_mid, (20.0 + icon_shimmer_t * 42.0) as u8)
        };
        let badge_stroke = with_alpha(icon_col, (95.0 + icon_shimmer_t * 125.0) as u8);
        ui.painter()
            .rect_filled(icon_rect, CornerRadius::same(6), badge_fill);
        ui.painter().rect_stroke(
            icon_rect,
            CornerRadius::same(6),
            Stroke::new(1.0, badge_stroke),
            StrokeKind::Inside,
        );
        paint_vector_tool_icon(ui.painter(), icon, icon_rect.center(), 12.5, icon_col);
    }

    // Paint silver-shimmering label text (base + mid wave + bright specular peak).
    let text_pos = pos2(
        icon_rect.max.x + gap,
        row_rect.center().y - base_galley.rect.height() * 0.5,
    );
    ui.painter().galley(text_pos, base_galley, shimmer_base);

    let mid_clip = Rect::from_min_max(
        pos2((wave_center - band_w * 0.5).max(text_pos.x), row_rect.min.y),
        pos2((wave_center + band_w * 0.5).min(text_pos.x + text_w), row_rect.max.y),
    );
    if mid_clip.width() > 1.0 {
        let mid_galley = ui
            .painter()
            .layout_no_wrap(display_text.clone(), font.clone(), shimmer_mid);
        ui.painter()
            .with_clip_rect(mid_clip)
            .galley(text_pos, mid_galley, shimmer_mid);
    }

    let peak_half = band_w * 0.24;
    let peak_clip = Rect::from_min_max(
        pos2((wave_center - peak_half).max(text_pos.x), row_rect.min.y),
        pos2((wave_center + peak_half).min(text_pos.x + text_w), row_rect.max.y),
    );
    if peak_clip.width() > 1.0 {
        let peak_galley = ui
            .painter()
            .layout_no_wrap(display_text, font, shimmer_peak);
        ui.painter()
            .with_clip_rect(peak_clip)
            .galley(text_pos, peak_galley, shimmer_peak);
    }

    ui.ctx().request_repaint();
}
