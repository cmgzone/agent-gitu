use crate::models::{
    ChiefDecisionItem, ChiefSettingsResponse, CodingPermissions, ConnectedAppsResponse,
    CoworkLearningResponse, CustomConnectionProfile, HostDesktopSettingsResponse,
    LocalLinkPairCodeResponse, LocalLinkStatusResponse, McpResponse, ModelsCatalogResponse,
    PendingSkillItem, PersonalVaultListResponse, PikpamAccountState, Run, RunEvent, RunFile,
    SkillItem, SpecialistDef, TeamArtifact, TeamConversation, TeamProfileData, Teammate, UsageSummaryResponse,
};
use crate::system::open_url;
use crate::theme::{
    bold_font, medium_font, mono_font, paint_curved_canvas, paint_status_pill, regular_font,
    show_curved_workspace_panel, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_HOVER, BG_INPUT, BG_RAIL,
    BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, SHELL_GUTTER, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::connections::{show_connections_section, ConnectionsAction, ConnectionsViewState};
use crate::ui::icons::{
    paint_check, paint_close, paint_code_brackets, paint_cpu, paint_external_link, paint_globe,
    paint_memory, paint_refresh, paint_search, paint_sparkle, paint_storage,
};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::onboarding::LANGUAGES;
use crate::ui::vault::{show_vault_section, VaultAction, VaultViewState};
use crate::ui::AvatarExpression;
use eframe::egui::{self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, Sense, Stroke, StrokeKind, TextEdit, TextureHandle};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SettingsSection {
    #[default]
    General,
    ProvidersModels,
    ChiefSafety,
    PersonalVault,
    ConnectionsApps,
    SkillsMcp,
    LocalLinkHost,
}

#[derive(Debug, Clone, Default)]
pub struct PendingOAuthFlow {
    pub login_id: String,
    pub auth_url: Option<String>,
    pub user_code: Option<String>,
    pub needs_code: bool,
    pub instructions: Option<String>,
}

#[derive(Debug, Default)]
pub struct SecondaryViewState {
    pub selected_inbox_room_id: Option<String>,
    pub inbox_composer: String,
    pub inbox_new_room_open: bool,
    pub inbox_new_room_title: String,
    pub inbox_workspace_open: bool,
    pub inbox_ui: crate::ui::inbox::InboxUiState,

    pub agents_search: String,
    pub agents_section: String, // "" | "all" | "agents" | "skills" | "apps"

    pub library_agent_filter: String, // "" | "all" | agent_id | "__coding__"
    pub library_kind_filter: String,  // "" | "all" | "images" | "videos" | "audio" | "files"
    pub library_search: String,
    pub library_lightbox: Option<(String, String)>, // (url, title)

    pub selected_project: Option<String>,
    pub local_link_connect_input: String,
    pub local_link_code_input: String,
    pub local_link_device_name: String,
    pub local_link_other_pc_open: bool,

    pub settings_tab: SettingsSection,
    pub settings_local_url: String,
    pub settings_access_key: String,
    pub server_installed_version: Option<String>,
    pub server_update_info: Option<crate::local_server::LocalServerUpdateInfo>,
    pub server_download: Option<crate::local_server::ServerDownloadProgress>,
    pub server_download_busy: bool,
    pub server_update_checking: bool,
    pub app_update_progress: Option<crate::app_updater::AppUpdateProgress>,
    pub app_update_ready: Option<crate::app_updater::ReadyAppUpdate>,
    pub app_update_checking: bool,
    pub app_update_applying: bool,
    pub pikfly_enabled: bool,
    pub pikfly_mode: String,
    pub pikfly_allow_drive: bool,
    pub pikfly_speak_replies: bool,
    pub pikfly_live_mode: bool,
    pub pikfly_verify_steps: bool,
    pub pikfly_stt_provider: String,
    pub pikfly_whisper_url: String,
    pub pikfly_stt_language: String,
    pub pikfly_private_app: String,
    pub pikfly_excluded_input: String,
    pub pikfly_excluded_apps: Vec<String>,
    pub pikfly_note_app_input: String,
    pub pikfly_note_text_input: String,
    pub pikfly_app_notes: HashMap<String, Vec<String>>,

    // Chief rules inputs
    pub chief_answer_pattern: String,
    pub chief_answer_value: String,
    pub chief_cmd_prefix: String,

    // Connections & Vault sub-view state
    pub connections: ConnectionsViewState,
    pub vault: VaultViewState,

    // MCP / Skills inputs
    pub mcp_name: String,
    pub mcp_cmd: String,
    pub mcp_args: String,
    pub skill_name: String,
    pub skill_desc: String,
    pub skill_instructions: String,

    // Team profile inputs
    pub profile_name: String,
    pub profile_about: String,
    pub profile_prefs: String,
    pub profile_loaded: bool,

    // Coding Specialists editor state
    pub spec_edit_open: bool,
    pub spec_edit_id: Option<String>,
    pub spec_edit_is_builtin: bool,
    pub spec_edit_name: String,
    pub spec_edit_role: String,
    pub spec_edit_provider: String,
    pub spec_edit_model: String,
    pub spec_edit_effort: String,

    // Settings -> Providers & Models state
    pub provider_filter_tab: String, // "" | "all" | "connected" | "subscriptions" | "cli" | "apikeys"
    pub provider_search: String,
    pub expanded_provider_models: HashSet<String>,
    pub provider_key_inputs: HashMap<String, String>,
    pub provider_key_reveal: HashSet<String>,
    pub provider_oauth_pending: HashMap<String, PendingOAuthFlow>,
    pub provider_oauth_code_inputs: HashMap<String, String>,
    pub provider_cli_installing: HashSet<String>,
    pub custom_prov_open: bool,
    pub custom_prov_id: String,
    pub custom_prov_label: String,
    pub custom_prov_base_url: String,
    pub custom_prov_model: String,
    pub custom_prov_env_var: String,
    pub custom_prov_api_key: String,
    pub custom_prov_tool_mode: String,
}

#[derive(Debug, Default)]
pub struct SecondaryAction {
    pub open_agent_chat: Option<String>,
    pub open_create_agent: bool,
    pub open_edit_agent: Option<String>,
    pub create_all_team: bool,

    pub select_inbox_room: Option<String>,
    pub send_inbox_msg: Option<(String, String, bool)>, // (room_id, text, owner_only_whisper)
    pub send_inbox_typing: Option<(String, bool)>,      // (room_id, typing)
    pub toggle_inbox_reaction: Option<(String, String, String)>, // (room_id, message_id, emoji)
    pub create_inbox_room: Option<crate::ui::inbox::CreateInboxRoomRequest>,
    pub update_inbox_room: Option<(String, serde_json::Value)>,
    pub delete_inbox_room: Option<String>,
    pub summarize_inbox_room: Option<String>,
    pub load_inbox_workspace: Option<String>,
    pub open_inbox_preview_url: Option<String>,
    pub load_inbox_files: Option<(String, String)>, // (room_id, rel_dir)
    pub read_inbox_file: Option<(String, String)>,  // (room_id, rel_path)
    pub create_inbox_note: Option<(String, String, String, String)>, // (room_id, kind, title, content)
    pub share_inbox_note: Option<(String, String, bool)>,            // (room_id, note_id, include_tasks)
    pub delete_inbox_note: Option<(String, String)>,                 // (room_id, note_id)
    pub create_inbox_task: Option<(String, String, String, String, String)>, // (room_id, title, desc, kind, assignee)
    pub update_inbox_task_status: Option<(String, String, String)>,  // (room_id, task_id, status)
    pub delete_inbox_task: Option<(String, String)>,                 // (room_id, task_id)
    pub delegate_inbox_task_code: Option<(String, String, Option<String>)>, // (room_id, task_id, project_path)
    pub delegate_inbox_task_subagent: Option<(String, String)>,      // (room_id, task_id)
    pub start_inbox_project_run: Option<(String, String, String, Option<String>, String)>, // (room_id, title, goal, project_path, mode)
    pub create_inbox_invite: Option<(String, String, String, Option<String>, String, i32)>, // (label, email, scope, room_id, policy, max_uses)
    pub revoke_inbox_invite: Option<String>,
    pub update_inbox_member: Option<(String, serde_json::Value)>,

    pub browse_files: Option<(String, String)>, // (root, path)
    pub save_file: Option<(String, String, Option<String>, String)>, // root, path, rev, content
    pub create_project: Option<String>,
    pub add_project_folder: Option<String>,
    pub local_link_pair_this_pc: bool,
    pub local_link_connect: Option<(String, String, String)>, // input, pair code, device name
    pub local_link_disconnect: bool,
    pub local_link_policy_patch: Option<(&'static str, bool)>,
    pub local_link_add_folder: Option<String>,
    pub local_link_remove_folder: Option<String>,
    pub local_link_test_peer: Option<String>,
    pub local_link_revoke_peer: Option<String>,
    pub local_link_add_project: Option<(String, String)>, // (peer_id, folder)

    pub refresh_cloud: bool,
    pub connect_cloud_vps: Option<String>,
    pub claim_free_cloud: bool,
    pub order_plan: Option<String>,
    pub connect_local: Option<(String, String)>,
    pub download_local_server: bool,
    pub check_server_update: bool,
    pub check_app_update: bool,
    pub install_app_update: bool,
    pub save_model: Option<(String, String)>,
    pub set_language: Option<String>,
    pub set_theme: Option<String>,
    pub set_accent: Option<String>,
    pub set_ui_scale: Option<String>,
    pub open_setup_wizard: bool,
    pub sign_out: bool,
    pub open_sign_in: bool,
    pub open_onboarding: bool,
    pub refresh_data: bool,
    pub open_run_id: Option<String>,
    pub open_cloud: bool,
    pub open_library_url: Option<String>,
    pub fetch_library_image_urls: Vec<String>,

    // Settings console actions
    pub load_settings_console: bool,
    pub save_coding_perms: Option<String>,
    pub save_team_profile: Option<TeamProfileData>,
    pub save_chief_settings: Option<(String, bool)>,
    pub add_chief_answer_rule: Option<(String, String)>,
    pub delete_chief_answer_rule: Option<String>,
    pub add_chief_cmd_rule: Option<String>,
    pub delete_chief_cmd_rule: Option<String>,
    pub revoke_chief_decision: Option<String>,
    pub connections_action: ConnectionsAction,
    pub vault_action: VaultAction,
    pub fetch_logo_urls: Vec<String>,
    pub add_mcp_server: Option<(String, String, Vec<String>)>,
    pub delete_mcp_server: Option<String>,
    pub save_skill: Option<(String, String, String)>,
    pub delete_skill: Option<String>,
    pub resolve_pending_skill: Option<(String, bool)>,
    pub generate_pair_code: bool,
    pub save_host_desktop: Option<(bool, bool, bool)>,

    // Specialists CRUD actions
    pub save_specialist: Option<(Option<String>, String, String, Option<String>, Option<String>, Option<String>)>,
    pub delete_specialist: Option<String>,

    // Providers & Models settings actions
    pub refresh_models: bool,
    pub save_provider_key: Option<(String, String)>,        // (env_var, key)
    pub delete_provider_key: Option<String>,                // env_var
    pub start_provider_oauth: Option<String>,               // provider_id
    pub submit_provider_oauth_code: Option<(String, String, String)>, // (provider_id, login_id, code)
    pub disconnect_provider_auth: Option<String>,           // provider_id
    pub install_provider_cli: Option<String>,               // provider_id
    pub save_custom_provider: Option<(String, String, String, String, String, String, String)>, // (id, label, base_url, model, env_var, api_key, tool_mode)
    pub delete_custom_provider: Option<String>,
    pub test_custom_provider: Option<String>,

    // Pikfly companion settings actions
    pub toggle_pikfly: Option<bool>,
    pub set_pikfly_mode: Option<String>,
    pub set_pikfly_allow_drive: Option<bool>,
    pub set_pikfly_speak: Option<bool>,
    pub set_pikfly_live: Option<bool>,
    pub set_pikfly_verify: Option<bool>,
    pub set_pikfly_stt: Option<(String, String, String)>, // (provider, whisper_url, language)
    pub set_pikfly_private_app: Option<String>,
    pub add_pikfly_excluded_app: Option<String>,
    pub remove_pikfly_excluded_app: Option<String>,
    pub add_pikfly_app_note: Option<(String, String)>,
    pub remove_pikfly_app_note: Option<(String, usize)>,
}

// ---------------------------------------------------------------------------
// Agents, Specialists, Skills & Connected Apps
// ---------------------------------------------------------------------------
/// Responsive Workspace Skills grid shared by the Agents & Skills page and
/// Settings → Skills so both render identical cards and actions.
fn render_skill_cards_grid(
    ui: &mut egui::Ui,
    skills: &[&SkillItem],
    empty_text: &str,
    action: &mut SecondaryAction,
) {
    if skills.is_empty() {
        empty_card(ui, empty_text);
        return;
    }
    let avail = ui.available_width();
    let gap = 12.0;
    let cols = if avail >= 980.0 { 3 } else if avail >= 600.0 { 2 } else { 1 };
    let card_w = ((avail - gap * (cols - 1) as f32) / cols as f32).max(240.0);
    let card_h = 132.0;
    for row in skills.chunks(cols) {
        let (row_rect, _) = ui.allocate_exact_size(vec2(avail, card_h), Sense::empty());
        for (ri, s) in row.iter().enumerate() {
            let cr = Rect::from_min_size(
                pos2(row_rect.min.x + ri as f32 * (card_w + gap), row_rect.min.y),
                vec2(card_w, card_h),
            );
            let hovered = ui.rect_contains_pointer(cr);
            ui.painter().rect_filled(cr, CornerRadius::same(12), if hovered { BG_ELEVATED() } else { BG_CARD() });
            ui.painter().rect_stroke(
                cr,
                CornerRadius::same(12),
                Stroke::new(1.0, if hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                StrokeKind::Inside,
            );
            let inner = cr.shrink(14.0);
            let lname = s.name.to_ascii_lowercase();
            let (accent, kind_idx) = if lname.contains("browser") || lname.contains("web") || lname.contains("site") {
                (ACCENT_BLUE(), 0)
            } else if lname.contains("strategy") || lname.contains("code") || lname.contains("frontend") || lname.contains("test") || lname.contains("bug") || lname.contains("refactor") {
                (ACCENT_GREEN(), 1)
            } else {
                (ACCENT_AMBER(), 2)
            };
            let mut card_ui = ui.new_child(egui::UiBuilder::new().max_rect(inner));
            card_ui.vertical(|ui| {
                ui.horizontal(|ui| {
                    let (ir, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
                    ui.painter().rect_filled(ir, CornerRadius::same(8), with_alpha(accent, 28));
                    ui.painter().rect_stroke(ir, CornerRadius::same(8), Stroke::new(1.0, with_alpha(accent, 75)), StrokeKind::Inside);
                    match kind_idx {
                        0 => paint_globe(ui.painter(), ir.center(), 13.0, accent),
                        1 => paint_code_brackets(ui.painter(), ir.center(), 13.0, accent),
                        _ => paint_sparkle(ui.painter(), ir.center(), 13.0, accent),
                    }
                    let scope_lbl = if s.scope.trim().is_empty() { "Skill" } else { s.scope.trim() };
                    let max_name = ((inner.width() - 108.0) / 7.2).max(10.0) as usize;
                    let clipped_name: String = if s.name.chars().count() > max_name {
                        format!("{}…", s.name.chars().take(max_name.saturating_sub(1)).collect::<String>())
                    } else {
                        s.name.clone()
                    };
                    ui.label(egui::RichText::new(clipped_name).font(bold_font(13.0)).color(TEXT_PRIMARY()))
                        .on_hover_text(&s.name);
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        paint_status_pill(ui, scope_lbl, accent);
                    });
                });
                ui.add_space(7.0);
                let desc = if s.description.trim().is_empty() {
                    "No description provided."
                } else {
                    s.description.trim()
                };
                let clip_desc: String = if desc.chars().count() > 142 {
                    format!("{}…", desc.chars().take(140).collect::<String>())
                } else {
                    desc.to_string()
                };
                ui.add(
                    egui::Label::new(
                        egui::RichText::new(clip_desc)
                            .font(regular_font(11.5))
                            .color(TEXT_MUTED()),
                    )
                    .wrap(),
                )
                .on_hover_text(desc);
                ui.add_space(2.0);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new("Delete")
                                    .font(regular_font(10.5))
                                    .color(ACCENT_RED()),
                            )
                            .frame(false),
                        )
                        .on_hover_text("Delete this skill")
                        .clicked()
                    {
                        action.delete_skill = Some(s.name.clone());
                    }
                });
            });
        }
        ui.add_space(gap);
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_agents_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    agents: &[Teammate],
    specialists: &[SpecialistDef],
    models: Option<&ModelsCatalogResponse>,
    skills: &[SkillItem],
    apps: Option<&ConnectedAppsResponse>,
    app_logos: &mut AppLogoCache,
    time: f64,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    let q = state.agents_search.trim().to_ascii_lowercase();
    let sec = if state.agents_section.is_empty() {
        "all".to_string()
    } else {
        state.agents_section.clone()
    };

    let filtered_agents: Vec<&Teammate> = agents
        .iter()
        .filter(|a| {
            q.is_empty()
                || a.name.to_ascii_lowercase().contains(&q)
                || a.tagline.to_ascii_lowercase().contains(&q)
                || a.skills.iter().any(|s| s.to_ascii_lowercase().contains(&q))
        })
        .collect();
    let filtered_specialists: Vec<&SpecialistDef> = specialists
        .iter()
        .filter(|s| {
            q.is_empty()
                || s.name.to_ascii_lowercase().contains(&q)
                || s.role.to_ascii_lowercase().contains(&q)
                || s.provider.as_deref().unwrap_or("").to_ascii_lowercase().contains(&q)
                || s.model.as_deref().unwrap_or("").to_ascii_lowercase().contains(&q)
        })
        .collect();
    let filtered_skills: Vec<&SkillItem> = skills
        .iter()
        .filter(|s| {
            q.is_empty()
                || s.name.to_ascii_lowercase().contains(&q)
                || s.description.to_ascii_lowercase().contains(&q)
                || s.scope.to_ascii_lowercase().contains(&q)
        })
        .collect();
    let all_accounts_len = apps.map(|a| a.accounts.len()).unwrap_or(0);
    let filtered_accounts: Vec<&crate::models::ConnectedAppAccount> = apps
        .map(|a| {
            a.accounts
                .iter()
                .filter(|acc| {
                    if q.is_empty() {
                        return true;
                    }
                    let svc_name = a
                        .services
                        .iter()
                        .find(|s| s.slug.eq_ignore_ascii_case(&acc.toolkit))
                        .map(|s| s.name.as_str())
                        .unwrap_or(&acc.toolkit);
                    svc_name.to_ascii_lowercase().contains(&q)
                        || acc.toolkit.to_ascii_lowercase().contains(&q)
                        || acc.address.as_deref().unwrap_or("").to_ascii_lowercase().contains(&q)
                        || acc.label.as_deref().unwrap_or("").to_ascii_lowercase().contains(&q)
                })
                .collect()
        })
        .unwrap_or_default();

    show_curved_workspace_panel(ctx, egui::Margin::symmetric(28, 22), |ui| {
            egui::ScrollArea::vertical()
                .id_salt("agents_skills_scroll")
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    // Header & Overview Bar
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 2.0;
                            ui.label(egui::RichText::new("Agents & Skills").font(bold_font(22.0)).color(TEXT_PRIMARY()));
                            ui.label(
                                egui::RichText::new("Manage your AI teammates, workspace skills, and connected apps.")
                                    .font(regular_font(12.5))
                                    .color(TEXT_MUTED()),
                            );
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 8.0;
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+ Create Agent").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(120.0, 32.0)),
                                )
                                .clicked()
                            {
                                action.open_create_agent = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Deploy 10 Specialists").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(150.0, 32.0)),
                                )
                                .clicked()
                            {
                                action.create_all_team = true;
                            }
                            let (rr, rresp) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::click());
                            ui.painter().rect_filled(rr, CornerRadius::same(8), if rresp.hovered() { BG_ELEVATED() } else { BG_CARD() });
                            ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                            paint_refresh(ui.painter(), rr.center(), 13.0, if rresp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                            if rresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if rresp.on_hover_text("Refresh agents, skills, and apps").clicked() {
                                action.refresh_data = true;
                            }
                        });
                    });

                    ui.add_space(16.0);

                    // Search & Section Filter Strip
                    ui.horizontal(|ui| {
                        ui.spacing_mut().item_spacing.x = 10.0;
                        let search_w = (ui.available_width() * 0.34).clamp(210.0, 320.0);
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(egui::Margin::symmetric(10, 6))
                            .show(ui, |ui| {
                                ui.set_width(search_w);
                                ui.horizontal(|ui| {
                                    let (sr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                                    paint_search(ui.painter(), sr.center(), 11.5, TEXT_FAINT());
                                    let cw = if state.agents_search.is_empty() { 0.0 } else { 18.0 };
                                    ui.add(
                                        TextEdit::singleline(&mut state.agents_search)
                                            .hint_text(egui::RichText::new("Search teammates, skills, or apps…").color(TEXT_FAINT()))
                                            .font(regular_font(12.0))
                                            .frame(false)
                                            .desired_width((search_w - cw - 24.0).max(80.0)),
                                    );
                                    if !state.agents_search.is_empty() {
                                        let (xr, xresp) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::click());
                                        if xresp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        paint_close(ui.painter(), xr.center(), 8.0, TEXT_MUTED());
                                        if xresp.clicked() {
                                            state.agents_search.clear();
                                        }
                                    }
                                });
                            });

                        let tabs = [
                            ("all", "All".to_string()),
                            ("agents", format!("Teammates ({})", agents.len())),
                            ("specialists", format!("Specialists ({})", specialists.len())),
                            ("skills", format!("Skills ({})", skills.len())),
                            ("apps", format!("Apps ({all_accounts_len})")),
                        ];
                        for (tid, tlbl) in tabs {
                            let sel = sec == tid;
                            let tw = (tlbl.len() as f32 * 6.5 + 22.0).max(54.0);
                            let (pr, presp) = ui.allocate_exact_size(vec2(tw, 30.0), Sense::click());
                            if sel {
                                ui.painter().rect_filled(pr, CornerRadius::same(15), BG_ELEVATED());
                                ui.painter().rect_stroke(pr, CornerRadius::same(15), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                            } else if presp.hovered() {
                                ui.painter().rect_filled(pr, CornerRadius::same(15), BG_HOVER());
                            } else {
                                ui.painter().rect_filled(pr, CornerRadius::same(15), BG_CARD());
                                ui.painter().rect_stroke(pr, CornerRadius::same(15), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                            }
                            ui.painter().text(
                                pr.center(),
                                Align2::CENTER_CENTER,
                                tlbl,
                                if sel { medium_font(11.5) } else { regular_font(11.5) },
                                if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                            );
                            if presp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if presp.clicked() {
                                state.agents_section = tid.to_string();
                            }
                        }
                    });

                    let show_agents = sec == "all" || sec == "agents";
                    let show_specialists = sec == "all" || sec == "specialists";
                    let show_skills = sec == "all" || sec == "skills";
                    let show_apps = sec == "all" || sec == "apps";

                    // Section 1: AI Teammates
                    if show_agents {
                        ui.add_space(22.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Your AI Teammates").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(format!("{}", filtered_agents.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                        });
                        ui.add_space(10.0);
                        if filtered_agents.is_empty() {
                            empty_card(ui, if agents.is_empty() { "No teammates loaded yet. Connect to a server or click + Create Agent." } else { "No teammates match your search." });
                        } else {
                            let avail = ui.available_width();
                            let gap = 12.0;
                            let cols = if avail >= 1040.0 { 4 } else if avail >= 700.0 { 3 } else if avail >= 460.0 { 2 } else { 1 };
                            let card_w = ((avail - gap * (cols - 1) as f32) / cols as f32).max(200.0);
                            let card_h = 142.0;
                            for row in filtered_agents.chunks(cols) {
                                let (row_rect, _) = ui.allocate_exact_size(vec2(avail, card_h), Sense::empty());
                                for (ri, ag) in row.iter().enumerate() {
                                    let cr = Rect::from_min_size(
                                        pos2(row_rect.min.x + ri as f32 * (card_w + gap), row_rect.min.y),
                                        vec2(card_w, card_h),
                                    );
                                    let hovered = ui.rect_contains_pointer(cr);
                                    ui.painter().rect_filled(cr, CornerRadius::same(12), if hovered { BG_ELEVATED() } else { BG_CARD() });
                                    ui.painter().rect_stroke(
                                        cr,
                                        CornerRadius::same(12),
                                        Stroke::new(1.0, if hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                                        StrokeKind::Inside,
                                    );
                                    let inner = cr.shrink(14.0);
                                    let mut card_ui = ui.new_child(egui::UiBuilder::new().max_rect(inner));
                                    card_ui.vertical(|ui| {
                                        ui.horizontal(|ui| {
                                            let (ar, _) = ui.allocate_exact_size(vec2(38.0, 38.0), Sense::hover());
                                            paint_agent_avatar(
                                                ui.ctx(),
                                                ui.painter(),
                                                ar,
                                                Some(ag),
                                                AvatarExpression::Idle,
                                                time,
                                                ri as f64 * 0.6,
                                            );
                                            ui.vertical(|ui| {
                                                ui.spacing_mut().item_spacing.y = 2.0;
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new(&ag.name).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                                    if ag.chief_of_staff {
                                                        paint_status_pill(ui, "Chief", ACCENT_AMBER());
                                                    }
                                                });
                                                if !ag.tagline.is_empty() {
                                                    let max_t = ((inner.width() - 52.0) / 6.2).max(12.0) as usize;
                                                    let clip: String = if ag.tagline.chars().count() > max_t {
                                                        format!("{}…", ag.tagline.chars().take(max_t.saturating_sub(1)).collect::<String>())
                                                    } else {
                                                        ag.tagline.clone()
                                                    };
                                                    ui.label(egui::RichText::new(clip).font(regular_font(11.0)).color(TEXT_MUTED()));
                                                }
                                            });
                                        });
                                        if !ag.skills.is_empty() {
                                            ui.add_space(8.0);
                                            ui.horizontal_wrapped(|ui| {
                                                ui.spacing_mut().item_spacing = vec2(5.0, 4.0);
                                                for sk in ag.skills.iter().take(2) {
                                                    let label: String = sk.chars().take(18).collect();
                                                    egui::Frame::NONE
                                                        .fill(BG_INPUT())
                                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                                        .corner_radius(CornerRadius::same(6))
                                                        .inner_margin(egui::Margin::symmetric(6, 2))
                                                        .show(ui, |ui| {
                                                            ui.label(egui::RichText::new(label).font(mono_font(9.5)).color(TEXT_SECONDARY()));
                                                        });
                                                }
                                                if ag.skills.len() > 2 {
                                                    ui.label(egui::RichText::new(format!("+{}", ag.skills.len() - 2)).font(mono_font(9.5)).color(TEXT_FAINT()));
                                                }
                                            });
                                        }
                                    });
                                    let btn_h = 28.0;
                                    let btn_gap = 8.0;
                                    let bw = (inner.width() - btn_gap) * 0.5;
                                    let btn_y = inner.max.y - btn_h;
                                    let chat_r = Rect::from_min_size(pos2(inner.min.x, btn_y), vec2(bw, btn_h));
                                    let edit_r = Rect::from_min_size(pos2(inner.min.x + bw + btn_gap, btn_y), vec2(bw, btn_h));
                                    let mut chat_ui = ui.new_child(
                                        egui::UiBuilder::new()
                                            .max_rect(chat_r)
                                            .layout(egui::Layout::centered_and_justified(egui::Direction::LeftToRight)),
                                    );
                                    if chat_ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Chat").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                                .fill(ACCENT_WHITE_BTN())
                                                .corner_radius(CornerRadius::same(7)),
                                        )
                                        .clicked()
                                    {
                                        action.open_agent_chat = Some(ag.id.clone());
                                    }
                                    let mut edit_ui = ui.new_child(
                                        egui::UiBuilder::new()
                                            .max_rect(edit_r)
                                            .layout(egui::Layout::centered_and_justified(egui::Direction::LeftToRight)),
                                    );
                                    if edit_ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Edit").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                                .fill(BG_INPUT())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7)),
                                        )
                                        .clicked()
                                    {
                                        action.open_edit_agent = Some(ag.id.clone());
                                    }
                                }
                                ui.add_space(gap);
                            }
                        }
                    }

                    // Section 1b: Coding Specialists (delegatable Agent Gitu workers)
                    if show_specialists {
                        ui.add_space(24.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Coding Specialists").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(format!("{}", filtered_specialists.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("+ New Specialist").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                            .fill(BG_ELEVATED())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(7))
                                            .min_size(vec2(124.0, 28.0)),
                                    )
                                    .clicked()
                                {
                                    state.spec_edit_open = true;
                                    state.spec_edit_id = None;
                                    state.spec_edit_is_builtin = false;
                                    state.spec_edit_name.clear();
                                    state.spec_edit_role.clear();
                                    state.spec_edit_provider.clear();
                                    state.spec_edit_model.clear();
                                    state.spec_edit_effort.clear();
                                }
                            });
                        });
                        ui.label(
                            egui::RichText::new("Named sub-agents Agent Gitu delegates parallel coding, review, test, and research tasks to. Configure each specialist's role, model, and reasoning effort.")
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                        );
                        ui.add_space(10.0);

                        if state.spec_edit_open {
                            egui::Frame::NONE
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(egui::Margin::same(16))
                                .show(ui, |ui| {
                                    ui.set_width(ui.available_width());
                                    let heading = if state.spec_edit_id.is_some() {
                                        format!("Configure Specialist · @{}", state.spec_edit_name)
                                    } else {
                                        "Create Custom Specialist".to_string()
                                    };
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(heading).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                        if state.spec_edit_is_builtin {
                                            paint_status_pill(ui, "Built-in override", ACCENT_BLUE());
                                        }
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            if ui.add(egui::Button::new("Cancel").fill(BG_ELEVATED())).clicked() {
                                                state.spec_edit_open = false;
                                            }
                                        });
                                    });
                                    ui.add_space(10.0);

                                    ui.horizontal(|ui| {
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("NAME (SLUG)").font(bold_font(9.5)).color(TEXT_FAINT()));
                                            ui.add_enabled(
                                                !state.spec_edit_is_builtin,
                                                TextEdit::singleline(&mut state.spec_edit_name)
                                                    .hint_text("e.g. security, mobile, sql")
                                                    .desired_width(210.0),
                                            );
                                        });
                                        ui.add_space(12.0);
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("PROVIDER & MODEL").font(bold_font(9.5)).color(TEXT_FAINT()));
                                            ui.horizontal(|ui| {
                                                let connected_provs = models.map(ModelsCatalogResponse::connected_providers).unwrap_or_default();
                                                let prov_lbl = if state.spec_edit_provider.is_empty() {
                                                    "Inherit active run model".to_string()
                                                } else {
                                                    connected_provs
                                                        .iter()
                                                        .find(|p| p.id == state.spec_edit_provider)
                                                        .map(|p| p.label.clone())
                                                        .unwrap_or_else(|| state.spec_edit_provider.clone())
                                                };
                                                egui::ComboBox::from_id_salt("spec_provider_combo")
                                                    .selected_text(prov_lbl)
                                                    .width(190.0)
                                                    .show_ui(ui, |ui| {
                                                        if ui.selectable_label(state.spec_edit_provider.is_empty(), "Inherit active run model").clicked() {
                                                            state.spec_edit_provider.clear();
                                                            state.spec_edit_model.clear();
                                                        }
                                                        for p in &connected_provs {
                                                            if ui.selectable_label(state.spec_edit_provider == p.id, &p.label).clicked() {
                                                                state.spec_edit_provider = p.id.clone();
                                                                state.spec_edit_model = p.default_model.clone();
                                                            }
                                                        }
                                                    });

                                                if !state.spec_edit_provider.is_empty() {
                                                    let prov_models = connected_provs
                                                        .iter()
                                                        .find(|p| p.id == state.spec_edit_provider)
                                                        .map(|p| p.models.as_slice())
                                                        .unwrap_or(&[]);
                                                    egui::ComboBox::from_id_salt("spec_model_combo")
                                                        .selected_text(if state.spec_edit_model.is_empty() {
                                                            "Provider default"
                                                        } else {
                                                            state.spec_edit_model.as_str()
                                                        })
                                                        .width(210.0)
                                                        .show_ui(ui, |ui| {
                                                            if ui.selectable_label(state.spec_edit_model.is_empty(), "Provider default").clicked() {
                                                                state.spec_edit_model.clear();
                                                            }
                                                            for m in prov_models {
                                                                if ui.selectable_label(state.spec_edit_model == m.id, m.display_label()).clicked() {
                                                                    state.spec_edit_model = m.id.clone();
                                                                }
                                                            }
                                                        });
                                                }
                                            });
                                        });
                                    });
                                    ui.add_space(8.0);

                                    ui.label(egui::RichText::new("REASONING EFFORT").font(bold_font(9.5)).color(TEXT_FAINT()));
                                    ui.add_space(4.0);
                                    ui.horizontal_wrapped(|ui| {
                                        for (val, lbl) in [("", "Inherit"), ("low", "Low"), ("medium", "Medium"), ("high", "High"), ("max", "Max")] {
                                            let sel = state.spec_edit_effort == val;
                                            if ui
                                                .add(
                                                    egui::Button::new(
                                                        egui::RichText::new(lbl)
                                                            .font(if sel { bold_font(11.0) } else { medium_font(11.0) })
                                                            .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                                                    )
                                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                                    .corner_radius(CornerRadius::same(14))
                                                    .min_size(vec2(58.0, 26.0)),
                                                )
                                                .clicked()
                                            {
                                                state.spec_edit_effort = val.to_string();
                                            }
                                        }
                                    });
                                    ui.add_space(8.0);

                                    ui.label(egui::RichText::new("ROLE & INSTRUCTIONS").font(bold_font(9.5)).color(TEXT_FAINT()));
                                    ui.add_space(4.0);
                                    ui.add(
                                        TextEdit::multiline(&mut state.spec_edit_role)
                                            .hint_text("Describe this specialist's focus, constraints, and verification standards…")
                                            .desired_rows(3)
                                            .desired_width(f32::INFINITY),
                                    );
                                    ui.add_space(10.0);

                                    let can_save = !state.spec_edit_name.trim().is_empty() && !state.spec_edit_role.trim().is_empty();
                                    ui.horizontal(|ui| {
                                        if ui
                                            .add_enabled(
                                                can_save,
                                                egui::Button::new(
                                                    egui::RichText::new("Save Specialist")
                                                        .font(bold_font(12.0))
                                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                                )
                                                .fill(if can_save { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                                .corner_radius(CornerRadius::same(8))
                                                .min_size(vec2(124.0, 30.0)),
                                            )
                                            .clicked()
                                        {
                                            let prov = if state.spec_edit_provider.trim().is_empty() {
                                                None
                                            } else {
                                                Some(state.spec_edit_provider.trim().to_string())
                                            };
                                            let mdl = if state.spec_edit_model.trim().is_empty() {
                                                None
                                            } else {
                                                Some(state.spec_edit_model.trim().to_string())
                                            };
                                            let eff = if state.spec_edit_effort.trim().is_empty() {
                                                None
                                            } else {
                                                Some(state.spec_edit_effort.trim().to_string())
                                            };
                                            action.save_specialist = Some((
                                                state.spec_edit_id.clone(),
                                                state.spec_edit_name.trim().to_string(),
                                                state.spec_edit_role.trim().to_string(),
                                                prov,
                                                mdl,
                                                eff,
                                            ));
                                            state.spec_edit_open = false;
                                        }
                                        if ui.button("Cancel").clicked() {
                                            state.spec_edit_open = false;
                                        }
                                    });
                                });
                            ui.add_space(12.0);
                        }

                        if filtered_specialists.is_empty() {
                            empty_card(
                                ui,
                                if specialists.is_empty() {
                                    "Connect to a server to load Agent Gitu's coding specialists."
                                } else {
                                    "No specialists match your search."
                                },
                            );
                        } else {
                            let avail = ui.available_width();
                            let gap = 12.0;
                            let cols = if avail >= 980.0 { 3 } else if avail >= 600.0 { 2 } else { 1 };
                            let card_w = ((avail - gap * (cols - 1) as f32) / cols as f32).max(240.0);
                            let card_h = 136.0;
                            for row in filtered_specialists.chunks(cols) {
                                let (row_rect, _) = ui.allocate_exact_size(vec2(avail, card_h), Sense::empty());
                                for (ri, sp) in row.iter().enumerate() {
                                    let cr = Rect::from_min_size(
                                        pos2(row_rect.min.x + ri as f32 * (card_w + gap), row_rect.min.y),
                                        vec2(card_w, card_h),
                                    );
                                    let hovered = ui.rect_contains_pointer(cr);
                                    ui.painter().rect_filled(cr, CornerRadius::same(12), if hovered { BG_ELEVATED() } else { BG_CARD() });
                                    ui.painter().rect_stroke(
                                        cr,
                                        CornerRadius::same(12),
                                        Stroke::new(1.0, if hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                                        StrokeKind::Inside,
                                    );
                                    let inner = cr.shrink(14.0);
                                    let mut card_ui = ui.new_child(egui::UiBuilder::new().max_rect(inner));
                                    card_ui.vertical(|ui| {
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(format!("@{}", sp.name)).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                                            paint_status_pill(
                                                ui,
                                                if sp.builtin { "Built-in" } else { "Custom" },
                                                if sp.builtin { ACCENT_BLUE() } else { ACCENT_GREEN() },
                                            );
                                            if let Some(eff) = sp.effort.as_deref().filter(|s| !s.is_empty()) {
                                                ui.label(egui::RichText::new(eff).font(mono_font(9.5)).color(TEXT_FAINT()));
                                            }
                                        });
                                        ui.add_space(4.0);
                                        let max_r = ((inner.width() / 5.9) as usize * 2).clamp(48, 128);
                                        let role_clip: String = if sp.role.chars().count() > max_r {
                                            format!("{}…", sp.role.chars().take(max_r.saturating_sub(1)).collect::<String>())
                                        } else {
                                            sp.role.clone()
                                        };
                                        ui.label(egui::RichText::new(role_clip).font(regular_font(11.0)).color(TEXT_MUTED()));
                                        ui.add_space(4.0);
                                        let model_tag = match (sp.provider.as_deref(), sp.model.as_deref()) {
                                            (Some(p), Some(m)) if !p.is_empty() && !m.is_empty() => format!("{p} / {m}"),
                                            (Some(p), _) if !p.is_empty() => format!("{p} (default)"),
                                            (_, Some(m)) if !m.is_empty() => m.to_string(),
                                            _ => "Inherits coding run model".to_string(),
                                        };
                                        let clip_m: String = model_tag.chars().take(34).collect();
                                        ui.label(egui::RichText::new(clip_m).font(mono_font(9.8)).color(TEXT_FAINT()));
                                    });

                                    let btn_h = 26.0;
                                    let btn_y = inner.max.y - btn_h;
                                    let cfg_w = if sp.builtin { inner.width() } else { (inner.width() - 8.0) * 0.65 };
                                    let cfg_r = Rect::from_min_size(pos2(inner.min.x, btn_y), vec2(cfg_w, btn_h));
                                    let mut cfg_ui = ui.new_child(
                                        egui::UiBuilder::new()
                                            .max_rect(cfg_r)
                                            .layout(egui::Layout::centered_and_justified(egui::Direction::LeftToRight)),
                                    );
                                    if cfg_ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Configure").font(medium_font(11.2)).color(TEXT_PRIMARY()))
                                                .fill(BG_INPUT())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7)),
                                        )
                                        .clicked()
                                    {
                                        state.spec_edit_open = true;
                                        state.spec_edit_id = Some(sp.id.clone());
                                        state.spec_edit_is_builtin = sp.builtin;
                                        state.spec_edit_name = sp.name.clone();
                                        state.spec_edit_role = sp.role.clone();
                                        state.spec_edit_provider = sp.provider.clone().unwrap_or_default();
                                        state.spec_edit_model = sp.model.clone().unwrap_or_default();
                                        state.spec_edit_effort = sp.effort.clone().unwrap_or_default();
                                    }
                                    if !sp.builtin {
                                        let del_r = Rect::from_min_size(
                                            pos2(inner.min.x + cfg_w + 8.0, btn_y),
                                            vec2(inner.width() - cfg_w - 8.0, btn_h),
                                        );
                                        let mut del_ui = ui.new_child(
                                            egui::UiBuilder::new()
                                                .max_rect(del_r)
                                                .layout(egui::Layout::centered_and_justified(egui::Direction::LeftToRight)),
                                        );
                                        if del_ui
                                            .add(
                                                egui::Button::new(egui::RichText::new("Delete").font(medium_font(11.0)).color(ACCENT_RED()))
                                                    .fill(BG_INPUT())
                                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                                    .corner_radius(CornerRadius::same(7)),
                                            )
                                            .clicked()
                                        {
                                            action.delete_specialist = Some(sp.id.clone());
                                        }
                                    }
                                }
                                ui.add_space(gap);
                            }
                        }
                    }

                    // Section 2: Workspace Skills (Responsive full-width equal-height grid)
                    if show_skills {
                        ui.add_space(24.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Workspace Skills").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(format!("{}", filtered_skills.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                        });
                        ui.add_space(10.0);
                        render_skill_cards_grid(
                            ui,
                            &filtered_skills,
                            if skills.is_empty() {
                                "No skills configured on this workspace."
                            } else {
                                "No skills match your search."
                            },
                            &mut action,
                        );
                    }

                    // Section 3: Connected Apps (Responsive full-width equal-height grid)
                    if show_apps {
                        ui.add_space(24.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Connected Apps").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(format!("{}", filtered_accounts.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                        });
                        ui.add_space(10.0);
                        if let Some(a) = apps {
                            app_logos.remember_service_logos(&a.services);
                            if filtered_accounts.is_empty() {
                                empty_card(ui, if a.accounts.is_empty() { "No external app accounts connected yet." } else { "No connected apps match your search." });
                            } else {
                                let avail = ui.available_width();
                                let gap = 12.0;
                                let cols = if avail >= 980.0 { 3 } else if avail >= 600.0 { 2 } else { 1 };
                                let card_w = ((avail - gap * (cols - 1) as f32) / cols as f32).max(240.0);
                                let card_h = 68.0;
                                for row in filtered_accounts.chunks(cols) {
                                    let (row_rect, _) = ui.allocate_exact_size(vec2(avail, card_h), Sense::empty());
                                    for (ri, acc) in row.iter().enumerate() {
                                        let cr = Rect::from_min_size(
                                            pos2(row_rect.min.x + ri as f32 * (card_w + gap), row_rect.min.y),
                                            vec2(card_w, card_h),
                                        );
                                        let hovered = ui.rect_contains_pointer(cr);
                                        ui.painter().rect_filled(cr, CornerRadius::same(12), if hovered { BG_ELEVATED() } else { BG_CARD() });
                                        ui.painter().rect_stroke(
                                            cr,
                                            CornerRadius::same(12),
                                            Stroke::new(1.0, if hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                                            StrokeKind::Inside,
                                        );
                                        let svc = a.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&acc.toolkit));
                                        let name = svc.map(|s| s.name.as_str()).unwrap_or(&acc.toolkit);
                                        let status_col = if acc.status.eq_ignore_ascii_case("active") && !acc.disabled {
                                            ACCENT_GREEN()
                                        } else {
                                            ACCENT_AMBER()
                                        };
                                        let mut card_ui = ui.new_child(egui::UiBuilder::new().max_rect(cr.shrink2(vec2(14.0, 12.0))));
                                        card_ui.horizontal_centered(|ui| {
                                            let (lr, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                                            app_logos.paint_logo_tile(
                                                ui.painter(),
                                                lr,
                                                name,
                                                &acc.toolkit,
                                                svc.and_then(|s| s.logo.as_deref()),
                                                None,
                                                &mut action.fetch_logo_urls,
                                            );
                                            ui.vertical(|ui| {
                                                ui.spacing_mut().item_spacing.y = 1.0;
                                                let max_n = ((card_w - 150.0) / 6.8).max(10.0) as usize;
                                                let clip_n: String = if name.chars().count() > max_n {
                                                    format!("{}…", name.chars().take(max_n.saturating_sub(1)).collect::<String>())
                                                } else {
                                                    name.to_string()
                                                };
                                                ui.label(egui::RichText::new(clip_n).font(medium_font(12.8)).color(TEXT_PRIMARY()));
                                                let sub = acc.address.as_deref().or(acc.label.as_deref()).unwrap_or(&acc.id);
                                                let clip_s: String = if sub.chars().count() > max_n + 4 {
                                                    format!("{}…", sub.chars().take(max_n + 3).collect::<String>())
                                                } else {
                                                    sub.to_string()
                                                };
                                                ui.label(egui::RichText::new(clip_s).font(regular_font(11.0)).color(TEXT_MUTED()));
                                            });
                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                paint_status_pill(ui, if acc.disabled { "Disabled" } else { &acc.status }, status_col);
                                            });
                                        });
                                    }
                                    ui.add_space(gap);
                                }
                            }
                        } else {
                            empty_card(ui, "Connect to a server to inspect connected apps.");
                        }
                    }

                    ui.add_space(18.0);
                });
        });
    action
}

// ---------------------------------------------------------------------------
// Usage & Activity (real Pikpam Credits + Tokens + Clickable Runs)
// ---------------------------------------------------------------------------
fn format_commas(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (i, ch) in s.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

fn format_credits_exact(v: f64) -> String {
    if v == 0.0 {
        return "0".to_string();
    }
    if v < 0.01 {
        let s = format!("{v:.4}");
        return s.trim_end_matches('0').trim_end_matches('.').to_string();
    }
    if (v - v.round()).abs() < 0.005 {
        return format_commas(v.round() as u64);
    }
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

pub fn show_activity_view(
    ctx: &egui::Context,
    runs: &[Run],
    usage: Option<&UsageSummaryResponse>,
    busy_agent_ids: &[String],
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    show_curved_workspace_panel(ctx, egui::Margin::same(24), |ui| {
        let avail_w = ui.available_width();
        let content_w = avail_w.clamp(420.0, 1340.0);
        let side_pad = ((avail_w - content_w) * 0.5).max(0.0);
        egui::ScrollArea::vertical().id_salt("usage_page_scroll").show(ui, |ui| {
            ui.horizontal(|ui| {
                if side_pad > 0.0 {
                    ui.add_space(side_pad);
                }
                ui.vertical(|ui| {
                    ui.set_width(content_w);
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.label(egui::RichText::new("Usage").font(bold_font(22.0)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new("Live credit balance, token mix, and usage graphs.").font(regular_font(12.0)).color(TEXT_MUTED()));
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Refresh").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                        .fill(BG_CARD())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(76.0, 30.0)),
                                )
                                .clicked()
                            {
                                action.refresh_data = true;
                            }
                        });
                    });
                    ui.add_space(16.0);

                    // Pikpam Credits Card
                    let credits = usage.and_then(|u| u.credits.as_ref());
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(12))
                        .inner_margin(egui::Margin::same(18))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new("Pikpam Credits").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                                let (badge_txt, badge_col) = if credits.is_some() {
                                    ("Connected", ACCENT_GREEN())
                                } else {
                                    ("Not connected", TEXT_MUTED())
                                };
                                egui::Frame::NONE
                                    .fill(with_alpha(badge_col, 24))
                                    .stroke(Stroke::new(1.0, with_alpha(badge_col, 70)))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::symmetric(8, 2))
                                    .show(ui, |ui| {
                                        ui.label(egui::RichText::new(badge_txt).font(medium_font(10.5)).color(badge_col));
                                    });
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("Top up / Cloud")
                                                    .font(medium_font(11.5))
                                                    .color(ACCENT_WHITE_BTN_TEXT()),
                                            )
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(8))
                                            .min_size(vec2(114.0, 28.0)),
                                        )
                                        .clicked()
                                    {
                                        action.open_cloud = true;
                                    }
                                });
                            });
                            ui.add_space(12.0);
                            if let Some(c) = credits {
                                let avail = c.available.or(c.balance).unwrap_or(0.0).max(0.0);
                                let usd = c.usd_value.unwrap_or(avail / 100.0);
                                let spent = c.lifetime_spent_credits.unwrap_or(0.0).max(0.0);
                                ui.columns(3, |cols| {
                                    cols[0].vertical(|ui| {
                                        ui.label(egui::RichText::new("Available credits").font(regular_font(11.5)).color(TEXT_MUTED()));
                                        ui.label(egui::RichText::new(format_credits_exact(avail)).font(bold_font(22.0)).color(TEXT_PRIMARY()));
                                        ui.label(egui::RichText::new(c.credit_rate.as_deref().unwrap_or("100 Credits = $1.00 USD")).font(regular_font(10.5)).color(TEXT_FAINT()));
                                    });
                                    cols[1].vertical(|ui| {
                                        ui.label(egui::RichText::new("USD value").font(regular_font(11.5)).color(TEXT_MUTED()));
                                        ui.label(egui::RichText::new(format!("${usd:.2}")).font(bold_font(22.0)).color(TEXT_PRIMARY()));
                                        ui.label(egui::RichText::new("Approximate spendable value").font(regular_font(10.5)).color(TEXT_FAINT()));
                                    });
                                    cols[2].vertical(|ui| {
                                        ui.label(egui::RichText::new("Lifetime spent").font(regular_font(11.5)).color(TEXT_MUTED()));
                                        ui.label(egui::RichText::new(format_credits_exact(spent)).font(bold_font(22.0)).color(TEXT_PRIMARY()));
                                        let calls_txt = c
                                            .total_usage_calls
                                            .map(|n| format!("{} model calls", format_commas(n)))
                                            .unwrap_or_else(|| "Across Pikpam models".to_string());
                                        ui.label(egui::RichText::new(calls_txt).font(regular_font(10.5)).color(TEXT_FAINT()));
                                    });
                                });
                                ui.add_space(14.0);
                                // Credit utilization progress bar graph
                                let total_pool = (avail + spent).max(1.0);
                                let remain_frac = (avail / total_pool).clamp(0.0, 1.0) as f32;
                                let spent_frac = (spent / total_pool).clamp(0.0, 1.0) as f32;
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(format!("Remaining {:.0}%", remain_frac * 100.0)).font(medium_font(11.0)).color(ACCENT_GREEN()));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(egui::RichText::new(format!("Lifetime spent {:.0}%", spent_frac * 100.0)).font(regular_font(11.0)).color(TEXT_MUTED()));
                                    });
                                });
                                ui.add_space(4.0);
                                let (bar_r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 10.0), Sense::hover());
                                ui.painter().rect_filled(bar_r, CornerRadius::same(5), BG_INPUT());
                                let fill_w = (bar_r.width() * remain_frac).max(if remain_frac > 0.0 { 6.0 } else { 0.0 });
                                if fill_w > 0.0 {
                                    ui.painter().rect_filled(
                                        Rect::from_min_size(bar_r.min, vec2(fill_w, bar_r.height())),
                                        CornerRadius::same(5),
                                        ACCENT_GREEN(),
                                    );
                                }
                            } else {
                                ui.label(egui::RichText::new("Sign in to Pikpam to load your real credit balance.").font(regular_font(12.0)).color(TEXT_MUTED()));
                            }
                        });

                    ui.add_space(16.0);
                    ui.label(egui::RichText::new("Tokens").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                    ui.add_space(8.0);
                    let tok = usage.map(|u| &u.tokens);
                    let in_tok = tok.map(|t| t.input_tokens).unwrap_or(0);
                    let out_tok = tok.map(|t| t.output_tokens).unwrap_or(0);
                    let cache_tok = tok.map(|t| t.cached_tokens).unwrap_or(0);
                    ui.columns(4, |cols| {
                        metric_card(&mut cols[0], "Input tokens", &format_commas(in_tok), ACCENT_BLUE());
                        metric_card(&mut cols[1], "Output tokens", &format_commas(out_tok), ACCENT_AMBER());
                        metric_card(&mut cols[2], "Cached tokens", &format_commas(cache_tok), TEXT_SECONDARY());
                        metric_card(&mut cols[3], "Active agents", &busy_agent_ids.len().to_string(), ACCENT_GREEN());
                    });
                    ui.add_space(6.0);
                    if let Some(t) = tok {
                        ui.label(
                            egui::RichText::new(format!(
                                "Across {} runs and {} Cowork turns on this device ({} messages).",
                                format_commas(t.sessions.max(0) as u64),
                                format_commas(t.cowork_turns.max(0) as u64),
                                format_commas(t.messages)
                            ))
                            .font(regular_font(11.0))
                            .color(TEXT_FAINT()),
                        );
                    }

                    // Visual Usage Graphs (2-column analytics dashboard filling the page cleanly)
                    ui.add_space(18.0);
                    ui.label(egui::RichText::new("Usage Analytics").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                    ui.add_space(8.0);
                    ui.columns(2, |cols| {
                        // Graph 1: Token Mix & Cache Efficiency Bar Graph
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::same(18))
                            .show(&mut cols[0], |ui| {
                                ui.set_width(ui.available_width());
                                let total_tok = (in_tok + out_tok + cache_tok).max(1) as f64;
                                let cache_hit = if in_tok + cache_tok > 0 {
                                    (cache_tok as f64 / (in_tok + cache_tok) as f64) * 100.0
                                } else {
                                    0.0
                                };
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Token Distribution").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        paint_status_pill(ui, &format!("{cache_hit:.0}% cache hit"), ACCENT_GREEN());
                                    });
                                });
                                ui.add_space(10.0);

                                // Stacked proportional bar
                                let (stack_r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 16.0), Sense::hover());
                                ui.painter().rect_filled(stack_r, CornerRadius::same(6), BG_INPUT());
                                let in_w = stack_r.width() * (in_tok as f64 / total_tok) as f32;
                                let out_w = stack_r.width() * (out_tok as f64 / total_tok) as f32;
                                let cache_w = (stack_r.width() - in_w - out_w).max(0.0);
                                let mut sx = stack_r.min.x;
                                for (w, col) in [(in_w, ACCENT_BLUE()), (out_w, ACCENT_AMBER()), (cache_w, ACCENT_GREEN())] {
                                    if w > 1.0 {
                                        ui.painter().rect_filled(
                                            Rect::from_min_size(pos2(sx, stack_r.min.y), vec2(w, stack_r.height())),
                                            CornerRadius::same(4),
                                            col,
                                        );
                                        sx += w;
                                    }
                                }

                                ui.add_space(14.0);
                                let max_bar = in_tok.max(out_tok).max(cache_tok).max(1) as f64;
                                for (lbl, val, col) in [
                                    ("Input Tokens", in_tok, ACCENT_BLUE()),
                                    ("Output Tokens", out_tok, ACCENT_AMBER()),
                                    ("Cached Tokens", cache_tok, ACCENT_GREEN()),
                                ] {
                                    let pct = (val as f64 / total_tok) * 100.0;
                                    let frac = (val as f64 / max_bar).clamp(0.0, 1.0) as f32;
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(lbl).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.label(
                                                egui::RichText::new(format!("{}  ({pct:.1}%)", format_commas(val)))
                                                    .font(mono_font(11.0))
                                                    .color(TEXT_PRIMARY()),
                                            );
                                        });
                                    });
                                    ui.add_space(3.0);
                                    let (br, _) = ui.allocate_exact_size(vec2(ui.available_width(), 8.0), Sense::hover());
                                    ui.painter().rect_filled(br, CornerRadius::same(4), BG_INPUT());
                                    let fw = (br.width() * frac).max(if val > 0 { 4.0 } else { 0.0 });
                                    if fw > 0.0 {
                                        ui.painter().rect_filled(
                                            Rect::from_min_size(br.min, vec2(fw, br.height())),
                                            CornerRadius::same(4),
                                            col,
                                        );
                                    }
                                    ui.add_space(8.0);
                                }
                            });

                        // Graph 2: Session Token Volume Bar Chart
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::same(18))
                            .show(&mut cols[1], |ui| {
                                ui.set_width(ui.available_width());
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Token Volume by Session").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(egui::RichText::new("Input + Output").font(regular_font(10.5)).color(TEXT_FAINT()));
                                    });
                                });
                                ui.add_space(10.0);

                                let points: Vec<(String, u64, u64, f64)> = runs
                                    .iter()
                                    .take(12)
                                    .rev()
                                    .filter_map(|r| {
                                        let u = r.usage.as_ref()?;
                                        let inp = u.input_tokens.unwrap_or(0);
                                        let out = u.output_tokens.unwrap_or(0);
                                        let cost = u.cost_usd.unwrap_or(0.0);
                                        if inp + out == 0 {
                                            return None;
                                        }
                                        let lbl: String = r.goal.chars().take(18).collect();
                                        Some((lbl, inp, out, cost))
                                    })
                                    .collect();

                                let chart_h = 152.0;
                                let (chart_r, _) = ui.allocate_exact_size(vec2(ui.available_width(), chart_h), Sense::hover());
                                ui.painter().rect_filled(chart_r, CornerRadius::same(8), BG_INPUT());

                                // Horizontal subtle gridlines
                                for step in 1..=3 {
                                    let gy = chart_r.min.y + chart_r.height() * (step as f32 / 4.0);
                                    ui.painter().line_segment(
                                        [pos2(chart_r.min.x + 8.0, gy), pos2(chart_r.max.x - 8.0, gy)],
                                        Stroke::new(1.0, BORDER_HAIRLINE()),
                                    );
                                }

                                if points.is_empty() {
                                    // Fallback proportional 3-bar visual from aggregate usage tokens
                                    let bars = [
                                        ("Input", in_tok, ACCENT_BLUE()),
                                        ("Output", out_tok, ACCENT_AMBER()),
                                        ("Cached", cache_tok, ACCENT_GREEN()),
                                    ];
                                    let max_v = bars.iter().map(|b| b.1).max().unwrap_or(1).max(1) as f64;
                                    let slot_w = (chart_r.width() - 32.0) / bars.len() as f32;
                                    let bar_w = (slot_w * 0.42).clamp(24.0, 68.0);
                                    for (idx, (lbl, val, col)) in bars.iter().enumerate() {
                                        let cx = chart_r.min.x + 16.0 + slot_w * (idx as f32 + 0.5);
                                        let h = ((chart_r.height() - 38.0) * (*val as f64 / max_v) as f32).max(if *val > 0 { 6.0 } else { 2.0 });
                                        let br = Rect::from_min_max(
                                            pos2(cx - bar_w * 0.5, chart_r.max.y - 24.0 - h),
                                            pos2(cx + bar_w * 0.5, chart_r.max.y - 24.0),
                                        );
                                        ui.painter().rect_filled(br, CornerRadius::same(5), *col);
                                        ui.painter().text(
                                            pos2(cx, chart_r.max.y - 11.0),
                                            Align2::CENTER_CENTER,
                                            *lbl,
                                            regular_font(10.5),
                                            TEXT_MUTED(),
                                        );
                                    }
                                } else {
                                    let max_v = points.iter().map(|p| p.1 + p.2).max().unwrap_or(1).max(1) as f64;
                                    let n = points.len();
                                    let slot_w = (chart_r.width() - 24.0) / n as f32;
                                    let bar_w = (slot_w * 0.58).clamp(10.0, 38.0);
                                    for (idx, (lbl, inp, out, cost)) in points.iter().enumerate() {
                                        let total = inp + out;
                                        let cx = chart_r.min.x + 12.0 + slot_w * (idx as f32 + 0.5);
                                        let usable_h = chart_r.height() - 28.0;
                                        let total_h = (usable_h * (total as f64 / max_v) as f32).max(6.0);
                                        let out_h = total_h * (*out as f64 / total.max(1) as f64) as f32;
                                        let base_y = chart_r.max.y - 18.0;
                                        let full_bar = Rect::from_min_max(
                                            pos2(cx - bar_w * 0.5, base_y - total_h),
                                            pos2(cx + bar_w * 0.5, base_y),
                                        );
                                        let resp = ui.interact(full_bar.expand2(vec2(3.0, 4.0)), Id::new(("usage_bar", idx)), Sense::hover());
                                        ui.painter().rect_filled(full_bar, CornerRadius::same(4), ACCENT_BLUE());
                                        if out_h > 1.5 {
                                            ui.painter().rect_filled(
                                                Rect::from_min_max(pos2(full_bar.min.x, full_bar.min.y), pos2(full_bar.max.x, full_bar.min.y + out_h)),
                                                CornerRadius::same(4),
                                                ACCENT_AMBER(),
                                            );
                                        }
                                        ui.painter().text(
                                            pos2(cx, chart_r.max.y - 8.0),
                                            Align2::CENTER_CENTER,
                                            format!("#{}", idx + 1),
                                            mono_font(9.5),
                                            TEXT_FAINT(),
                                        );
                                        resp.on_hover_text(format!(
                                            "{lbl}\nInput: {} · Output: {}\nEst. cost: ${cost:.4}",
                                            format_commas(*inp),
                                            format_commas(*out)
                                        ));
                                    }
                                }
                                ui.add_space(8.0);
                                ui.horizontal(|ui| {
                                    for (col, txt) in [(ACCENT_BLUE(), "Input"), (ACCENT_AMBER(), "Output"), (ACCENT_GREEN(), "Cached")] {
                                        let (dr, _) = ui.allocate_exact_size(vec2(10.0, 10.0), Sense::hover());
                                        ui.painter().circle_filled(dr.center(), 3.5, col);
                                        ui.label(egui::RichText::new(txt).font(regular_font(10.5)).color(TEXT_MUTED()));
                                        ui.add_space(6.0);
                                    }
                                });
                            });
                    });
                });
            });
        });
    });
    action
}

// ---------------------------------------------------------------------------
// Library: Media, Files & Assets Categorized by Agents
// ---------------------------------------------------------------------------
#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct LibraryAsset {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub kind: &'static str, // "images" | "videos" | "audio" | "files"
    pub size: u64,
    pub created_at: String,
    pub agent_id: String,
    pub agent_name: String,
    pub source_label: String,
    pub preview_url: String,
    pub inline_url: String,
    pub download_url: String,
}

pub fn classify_library_kind(mime: &str, name: &str) -> &'static str {
    let m = mime.trim().to_ascii_lowercase();
    let lower_name = name.trim().to_ascii_lowercase();
    if m.starts_with("image/")
        || lower_name.ends_with(".png")
        || lower_name.ends_with(".jpg")
        || lower_name.ends_with(".jpeg")
        || lower_name.ends_with(".webp")
        || lower_name.ends_with(".gif")
        || lower_name.ends_with(".svg")
    {
        "images"
    } else if m.starts_with("video/")
        || lower_name.ends_with(".mp4")
        || lower_name.ends_with(".webm")
        || lower_name.ends_with(".mov")
    {
        "videos"
    } else if m.starts_with("audio/")
        || lower_name.ends_with(".mp3")
        || lower_name.ends_with(".wav")
        || lower_name.ends_with(".ogg")
        || lower_name.ends_with(".m4a")
    {
        "audio"
    } else {
        "files"
    }
}

pub fn collect_library_assets(
    agents: &[Teammate],
    conversations: &[TeamConversation],
    conv_artifacts: &HashMap<String, Vec<TeamArtifact>>,
    runs: &[Run],
    run_events: &HashMap<String, Vec<RunEvent>>,
    server_url: &str,
) -> Vec<LibraryAsset> {
    let base = server_url.trim_end_matches('/');
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    for (cid, arts) in conv_artifacts {
        let conv = conversations.iter().find(|c| &c.id == cid);
        let agent_id = conv
            .and_then(|c| c.member_ids.first())
            .cloned()
            .unwrap_or_else(|| "__workspace__".to_string());
        let agent_name = agents
            .iter()
            .find(|a| a.id == agent_id)
            .map(|a| a.name.clone())
            .or_else(|| conv.map(|c| c.title.clone()).filter(|s| !s.trim().is_empty()))
            .unwrap_or_else(|| "Assistant".to_string());
        let source_label = conv
            .map(|c| c.title.clone())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Conversation".to_string());

        for art in arts {
            let key = format!("art:{}", art.id);
            if !seen.insert(key.clone()) {
                continue;
            }
            let enc = crate::api::pikpam::urlencoding_component(&art.id);
            let inline_url = format!("/api/cowork/artifacts/{enc}?inline=1");
            let preview_url = if base.is_empty() {
                format!("/api/cowork/artifacts/{enc}/preview")
            } else {
                format!("{base}/api/cowork/artifacts/{enc}/preview")
            };
            let download_url = if base.is_empty() {
                format!("/api/cowork/artifacts/{enc}")
            } else {
                format!("{base}/api/cowork/artifacts/{enc}")
            };
            items.push(LibraryAsset {
                id: key,
                kind: classify_library_kind(&art.mime, &art.name),
                name: art.name.clone(),
                mime: art.mime.clone(),
                size: art.size,
                created_at: art.created_at.clone(),
                agent_id: agent_id.clone(),
                agent_name: agent_name.clone(),
                source_label: source_label.clone(),
                preview_url,
                inline_url,
                download_url,
            });
        }
    }

    for (rid, events) in run_events {
        let run = runs.iter().find(|r| &r.run_id == rid);
        let source_label = run
            .map(|r| r.goal.clone())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Coding session".to_string());
        for ev in events {
            let Some(raw_json) = ev.text.strip_prefix("file ") else { continue };
            let Ok(rf) = serde_json::from_str::<RunFile>(raw_json) else { continue };
            let key = format!("runfile:{rid}:{}", rf.id);
            if !seen.insert(key.clone()) {
                continue;
            }
            let resolve = |u: &str| {
                if u.starts_with("http://") || u.starts_with("https://") || base.is_empty() {
                    u.to_string()
                } else {
                    format!("{base}{u}")
                }
            };
            let dl = resolve(&rf.download_url);
            let pv = rf.preview_url.as_deref().map(resolve).unwrap_or_else(|| dl.clone());
            items.push(LibraryAsset {
                id: key,
                kind: classify_library_kind(&rf.mime, &rf.name),
                name: rf.name,
                mime: rf.mime,
                size: rf.size,
                created_at: ev.t.clone(),
                agent_id: "__coding__".to_string(),
                agent_name: "Coding Agent".to_string(),
                source_label: source_label.clone(),
                preview_url: pv.clone(),
                inline_url: pv,
                download_url: dl,
            });
        }
    }

    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    items
}

#[allow(clippy::too_many_arguments)]
pub fn show_library_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    agents: &[Teammate],
    conversations: &[TeamConversation],
    conv_artifacts: &HashMap<String, Vec<TeamArtifact>>,
    runs: &[Run],
    run_events: &HashMap<String, Vec<RunEvent>>,
    server_url: &str,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_loading: &mut HashSet<String>,
    image_failed: &HashSet<String>,
    time: f64,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    let all_assets = collect_library_assets(agents, conversations, conv_artifacts, runs, run_events, server_url);

    // Count items per agent category.
    let mut agent_counts: HashMap<String, usize> = HashMap::new();
    for asset in &all_assets {
        *agent_counts.entry(asset.agent_id.clone()).or_default() += 1;
    }

    let selected_agent = if state.library_agent_filter.is_empty() {
        "all".to_string()
    } else {
        state.library_agent_filter.clone()
    };
    let selected_kind = if state.library_kind_filter.is_empty() {
        "all".to_string()
    } else {
        state.library_kind_filter.clone()
    };
    let q = state.library_search.trim().to_ascii_lowercase();

    let filtered: Vec<&LibraryAsset> = all_assets
        .iter()
        .filter(|a| {
            let agent_ok = selected_agent == "all" || a.agent_id == selected_agent;
            let kind_ok = selected_kind == "all" || a.kind == selected_kind;
            let query_ok = q.is_empty()
                || a.name.to_ascii_lowercase().contains(&q)
                || a.agent_name.to_ascii_lowercase().contains(&q)
                || a.source_label.to_ascii_lowercase().contains(&q);
            agent_ok && kind_ok && query_ok
        })
        .collect();

    show_curved_workspace_panel(ctx, egui::Margin::same(24), |ui| {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(egui::RichText::new("Library").font(bold_font(22.0)).color(TEXT_PRIMARY()));
                ui.label(
                    egui::RichText::new("Media, documents, and assets generated or shared by your agents.")
                        .font(regular_font(12.0))
                        .color(TEXT_MUTED()),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Refresh").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(76.0, 30.0)),
                    )
                    .clicked()
                {
                    action.refresh_data = true;
                }
                ui.add_space(6.0);
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(10, 5))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let (sr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                            paint_search(ui.painter(), sr.center(), 11.0, TEXT_MUTED());
                            ui.add(
                                TextEdit::singleline(&mut state.library_search)
                                    .hint_text(egui::RichText::new("Search library…").color(TEXT_FAINT()))
                                    .frame(false)
                                    .desired_width(180.0),
                            );
                            if !state.library_search.is_empty() {
                                let (xr, xresp) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::click());
                                paint_close(ui.painter(), xr.center(), 8.5, TEXT_MUTED());
                                if xresp.clicked() {
                                    state.library_search.clear();
                                }
                            }
                        });
                    });
            });
        });

        ui.add_space(14.0);

        // Agent category pills.
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
            let mut categories: Vec<(String, String, Option<&Teammate>, usize)> = vec![(
                "all".to_string(),
                "All Agents".to_string(),
                None,
                all_assets.len(),
            )];
            for ag in agents {
                let cnt = agent_counts.get(&ag.id).copied().unwrap_or(0);
                categories.push((ag.id.clone(), ag.name.clone(), Some(ag), cnt));
            }
            if let Some(&coding_cnt) = agent_counts.get("__coding__") {
                if coding_cnt > 0 {
                    categories.push(("__coding__".to_string(), "Coding Agent".to_string(), None, coding_cnt));
                }
            }
            for (cat_id, cat_name, ag_opt, cnt) in categories {
                let is_sel = selected_agent == cat_id;
                let label = format!("{cat_name} ({cnt})");
                let pill_w = (label.chars().count() as f32 * 6.8 + if ag_opt.is_some() { 38.0 } else { 22.0 }).clamp(74.0, 200.0);
                let (pr, presp) = ui.allocate_exact_size(vec2(pill_w, 30.0), Sense::click());
                if is_sel {
                    ui.painter().rect_filled(pr, CornerRadius::same(10), BG_ELEVATED());
                    ui.painter().rect_stroke(pr, CornerRadius::same(10), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                } else if presp.hovered() {
                    ui.painter().rect_filled(pr, CornerRadius::same(10), BG_CARD());
                    ui.painter().rect_stroke(pr, CornerRadius::same(10), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                } else {
                    ui.painter().rect_filled(pr, CornerRadius::same(10), BG_CARD());
                    ui.painter().rect_stroke(pr, CornerRadius::same(10), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                }
                if presp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                let text_x = if let Some(ag) = ag_opt {
                    let av_r = Rect::from_center_size(pos2(pr.min.x + 15.0, pr.center().y), vec2(18.0, 18.0));
                    paint_agent_avatar(ui.ctx(), ui.painter(), av_r, Some(ag), AvatarExpression::Idle, time, 0.0);
                    pr.min.x + 28.0
                } else {
                    pr.min.x + 11.0
                };
                ui.painter().text(
                    pos2(text_x, pr.center().y),
                    Align2::LEFT_CENTER,
                    label,
                    if is_sel { medium_font(11.5) } else { regular_font(11.5) },
                    if is_sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if presp.clicked() {
                    state.library_agent_filter = cat_id;
                }
            }
        });

        ui.add_space(10.0);

        // Media kind filter pills.
        ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 6.0;
            for (kid, klbl) in [
                ("all", "All"),
                ("images", "Images"),
                ("videos", "Videos"),
                ("audio", "Audio"),
                ("files", "Documents & Files"),
            ] {
                let is_sel = selected_kind == kid;
                if ui
                    .add(
                        egui::Button::new(
                            egui::RichText::new(klbl)
                                .font(if is_sel { medium_font(11.5) } else { regular_font(11.5) })
                                .color(if is_sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                        )
                        .fill(if is_sel { ACCENT_WHITE_BTN() } else { BG_CARD() })
                        .stroke(Stroke::new(1.0, if is_sel { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                        .corner_radius(CornerRadius::same(14))
                        .min_size(vec2(0.0, 26.0)),
                    )
                    .clicked()
                {
                    state.library_kind_filter = kid.to_string();
                }
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.label(
                    egui::RichText::new(format!(
                        "{} {}",
                        filtered.len(),
                        if filtered.len() == 1 { "item" } else { "items" }
                    ))
                    .font(regular_font(11.0))
                    .color(TEXT_FAINT()),
                );
            });
        });

        ui.add_space(14.0);

        if filtered.is_empty() {
            let msg = if all_assets.is_empty() {
                "No media or files in your library yet. Pictures, screenshots, PDFs, and files shared by your agents will appear here categorized by agent."
            } else {
                "No items match your current agent or media filter."
            };
            empty_card(ui, msg);
            return;
        }

        egui::ScrollArea::vertical()
            .id_salt("library_assets_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                let avail_w = ui.available_width().max(260.0);
                let gap = 14.0_f32;
                let cols = if avail_w >= 860.0 {
                    3
                } else if avail_w >= 540.0 {
                    2
                } else {
                    1
                };
                let card_w = (avail_w - gap * (cols - 1) as f32) / cols as f32;

                for row in filtered.chunks(cols) {
                    ui.horizontal_top(|ui| {
                        ui.spacing_mut().item_spacing.x = gap;
                        for asset in row {
                            let inner_w = (card_w - 22.0).max(160.0);
                            egui::Frame::NONE
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(egui::Margin::same(10))
                                .show(ui, |ui| {
                                    ui.vertical(|ui| {
                                        ui.set_width(inner_w);
                                        let thumb_w = inner_w;
                                        let thumb_h = 136.0;

                                        // Preview / Thumbnail stage.
                                        let (tr, tresp) = ui.allocate_exact_size(vec2(thumb_w, thumb_h), Sense::click());
                                        ui.painter().rect_filled(tr, CornerRadius::same(8), BG_INPUT());
                                        if tresp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }

                                        if asset.kind == "images" {
                                            if let Some((tex, sz)) = image_textures.get(&asset.inline_url) {
                                                let iw = sz[0].max(1) as f32;
                                                let ih = sz[1].max(1) as f32;
                                                let scale = (tr.width() / iw).min(tr.height() / ih);
                                                let draw_r = Rect::from_center_size(tr.center(), vec2(iw * scale, ih * scale));
                                                ui.painter().image(
                                                    tex.id(),
                                                    draw_r,
                                                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                                                    Color32::WHITE,
                                                );
                                            } else if image_failed.contains(&asset.inline_url) {
                                                ui.painter().text(tr.center(), Align2::CENTER_CENTER, "IMAGE", bold_font(12.0), TEXT_MUTED());
                                            } else {
                                                if image_loading.insert(asset.inline_url.clone()) {
                                                    action.fetch_library_image_urls.push(asset.inline_url.clone());
                                                }
                                                ui.painter().text(tr.center(), Align2::CENTER_CENTER, "Loading…", regular_font(11.0), TEXT_FAINT());
                                            }
                                        } else {
                                            let badge = match asset.kind {
                                                "videos" => "VIDEO",
                                                "audio" => "AUDIO",
                                                _ => "FILE",
                                            };
                                            let ext_lbl = if asset.kind == "files" {
                                                let ext = asset.name.rsplit('.').next().unwrap_or("FILE").to_ascii_uppercase();
                                                if ext.len() <= 5 && asset.name.contains('.') { ext } else { badge.to_string() }
                                            } else {
                                                badge.to_string()
                                            };
                                            let pill = Rect::from_center_size(tr.center(), vec2(66.0, 28.0));
                                            ui.painter().rect_filled(pill, CornerRadius::same(8), BG_ELEVATED());
                                            ui.painter().rect_stroke(pill, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                                            ui.painter().text(pill.center(), Align2::CENTER_CENTER, ext_lbl, bold_font(11.5), ACCENT_BLUE());
                                        }

                                        // Corner agent badge on thumbnail.
                                        let ag_tag: String = asset.agent_name.chars().take(14).collect();
                                        let tag_w = (ag_tag.chars().count() as f32 * 6.0 + 16.0).clamp(44.0, 120.0);
                                        let tag_r = Rect::from_min_size(pos2(tr.min.x + 8.0, tr.min.y + 8.0), vec2(tag_w, 20.0));
                                        ui.painter().rect_filled(tag_r, CornerRadius::same(10), Color32::from_rgba_unmultiplied(12, 12, 14, 210));
                                        ui.painter().text(tag_r.center(), Align2::CENTER_CENTER, ag_tag, medium_font(10.0), TEXT_PRIMARY());

                                        if tresp.on_hover_text("Click to preview").clicked() {
                                            if asset.kind == "images" && image_textures.contains_key(&asset.inline_url) {
                                                state.library_lightbox = Some((asset.inline_url.clone(), asset.name.clone()));
                                            } else {
                                                action.open_library_url = Some(asset.preview_url.clone());
                                            }
                                        }

                                        ui.add_space(8.0);
                                        let max_name = ((thumb_w / 7.2) as usize).max(16);
                                        let clip_name: String = if asset.name.chars().count() > max_name {
                                            format!("{}…", asset.name.chars().take(max_name.saturating_sub(1)).collect::<String>())
                                        } else {
                                            asset.name.clone()
                                        };
                                        ui.add(
                                            egui::Label::new(egui::RichText::new(clip_name).font(medium_font(12.5)).color(TEXT_PRIMARY()))
                                                .truncate(),
                                        )
                                        .on_hover_text(&asset.name);

                                        ui.add_space(4.0);
                                        let size_txt = crate::ui::a2ui::format_bytes_short(asset.size);
                                        let date_txt = crate::ui::parse_local_datetime(&asset.created_at)
                                            .map(|dt| dt.format("%Y-%m-%d").to_string())
                                            .unwrap_or_else(|| {
                                                if asset.created_at.len() >= 10 {
                                                    asset.created_at[..10].to_string()
                                                } else {
                                                    String::new()
                                                }
                                            });
                                        let meta = if date_txt.is_empty() {
                                            size_txt
                                        } else {
                                            format!("{size_txt} · {date_txt}")
                                        };
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(meta).font(regular_font(10.5)).color(TEXT_MUTED()));
                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                ui.spacing_mut().item_spacing.x = 5.0;
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Download").font(regular_font(10.5)).color(TEXT_SECONDARY()))
                                                            .fill(BG_ELEVATED())
                                                            .corner_radius(CornerRadius::same(6))
                                                            .min_size(vec2(62.0, 22.0)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.open_library_url = Some(asset.download_url.clone());
                                                }
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Open").font(regular_font(10.5)).color(TEXT_PRIMARY()))
                                                            .fill(BG_CARD())
                                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                            .corner_radius(CornerRadius::same(6))
                                                            .min_size(vec2(44.0, 22.0)),
                                                    )
                                                    .clicked()
                                                {
                                                    if asset.kind == "images" && image_textures.contains_key(&asset.inline_url) {
                                                        state.library_lightbox = Some((asset.inline_url.clone(), asset.name.clone()));
                                                    } else {
                                                        action.open_library_url = Some(asset.preview_url.clone());
                                                    }
                                                }
                                            });
                                        });
                                    });
                                });
                        }
                    });
                    ui.add_space(gap);
                }
            });
    });

    // Image lightbox modal when clicking an image in Library.
    if let Some((img_url, title)) = state.library_lightbox.clone() {
        let mut close_lb = ctx.input(|i| i.key_pressed(egui::Key::Escape));
        egui::Window::new("library_image_lightbox")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .order(egui::Order::Foreground)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(16))
                    .inner_margin(egui::Margin::same(14)),
            )
            .show(ctx, |ui| {
                let screen = ctx.screen_rect();
                let max_w = (screen.width() - 120.0).clamp(320.0, 960.0);
                let max_h = (screen.height() - 140.0).clamp(240.0, 680.0);
                ui.set_max_width(max_w);
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new(&title).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.button("Close").clicked() {
                            close_lb = true;
                        }
                        if ui.button("Open in Browser").clicked() {
                            action.open_library_url = Some(img_url.clone());
                        }
                    });
                });
                ui.add_space(8.0);
                if let Some((tex, sz)) = image_textures.get(&img_url) {
                    let iw = sz[0].max(1) as f32;
                    let ih = sz[1].max(1) as f32;
                    let scale = (max_w / iw).min((max_h - 48.0) / ih).min(1.0);
                    ui.add(egui::Image::new((tex.id(), vec2(iw * scale, ih * scale))).corner_radius(CornerRadius::same(10)));
                }
            });
        if close_lb {
            state.library_lightbox = None;
        }
    }

    action
}

// ---------------------------------------------------------------------------
// Pikpam Cloud & Plans
// ---------------------------------------------------------------------------
fn format_spec_num(v: f64) -> String {
    if (v - v.round()).abs() < 0.01 {
        format!("{}", v.round() as i64)
    } else {
        format!("{v:.1}")
    }
}

fn cloud_plan_spec_row(
    ui: &mut egui::Ui,
    paint_icon: impl FnOnce(&egui::Painter, egui::Pos2, f32, Color32),
    label: &str,
    value: &str,
) {
    ui.horizontal(|ui| {
        let (ir, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
        paint_icon(ui.painter(), ir.center(), 12.5, TEXT_MUTED());
        ui.label(egui::RichText::new(label).font(regular_font(12.0)).color(TEXT_MUTED()));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.label(egui::RichText::new(value).font(medium_font(12.0)).color(TEXT_PRIMARY()));
        });
    });
}

pub fn show_cloud_view(
    ctx: &egui::Context,
    account: Option<&PikpamAccountState>,
    connected_vps_id: Option<&str>,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    show_curved_workspace_panel(ctx, egui::Margin::same(0), |ui| {
            egui::ScrollArea::vertical()
                .id_salt("cloud_plans_scroll")
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    let avail_w = ui.available_width();
                    let pad_x = 28.0_f32;
                    let content_w = (avail_w - pad_x * 2.0).clamp(360.0, 1180.0);
                    let side_space = ((avail_w - content_w) * 0.5).max(pad_x);

                    ui.add_space(18.0);
                    ui.horizontal(|ui| {
                        ui.add_space(side_space);
                        ui.vertical(|ui| {
                            ui.set_width(content_w);

                            // Header
                            ui.horizontal(|ui| {
                                ui.vertical(|ui| {
                                    ui.spacing_mut().item_spacing.y = 2.0;
                                    ui.label(egui::RichText::new("Pikpam Cloud & Plans").font(bold_font(21.0)).color(TEXT_PRIMARY()));
                                    ui.label(
                                        egui::RichText::new("Manage credits, active cloud agents, and dedicated infrastructure.")
                                            .font(regular_font(12.0))
                                            .color(TEXT_MUTED()),
                                    );
                                });
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    // Primary CTA: Top up credits
                                    let (tr, _) = ui.allocate_exact_size(vec2(138.0, 32.0), Sense::empty());
                                    let tresp = ui.interact(tr, Id::new("cloud_topup_btn"), Sense::click());
                                    ui.painter().rect_filled(
                                        tr,
                                        CornerRadius::same(8),
                                        if tresp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() },
                                    );
                                    paint_external_link(ui.painter(), pos2(tr.min.x + 15.0, tr.center().y), 12.0, ACCENT_WHITE_BTN_TEXT());
                                    ui.painter().text(
                                        pos2(tr.min.x + 28.0, tr.center().y),
                                        Align2::LEFT_CENTER,
                                        "Top up credits",
                                        medium_font(12.0),
                                        ACCENT_WHITE_BTN_TEXT(),
                                    );
                                    if tresp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if tresp.clicked() {
                                        open_url("https://pikpam.com/billing");
                                    }

                                    ui.add_space(4.0);

                                    // Secondary CTA: Refresh
                                    let (rr, _) = ui.allocate_exact_size(vec2(88.0, 32.0), Sense::empty());
                                    let rresp = ui.interact(rr, Id::new("cloud_refresh_btn"), Sense::click());
                                    ui.painter().rect_filled(rr, CornerRadius::same(8), if rresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                                    ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, if rresp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                                    paint_refresh(ui.painter(), pos2(rr.min.x + 15.0, rr.center().y), 12.0, TEXT_SECONDARY());
                                    ui.painter().text(
                                        pos2(rr.min.x + 28.0, rr.center().y),
                                        Align2::LEFT_CENTER,
                                        "Refresh",
                                        medium_font(12.0),
                                        TEXT_PRIMARY(),
                                    );
                                    if rresp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if rresp.clicked() {
                                        action.refresh_cloud = true;
                                    }

                                    if account.is_some() {
                                        ui.add_space(4.0);
                                        let (lr, _) = ui.allocate_exact_size(vec2(78.0, 32.0), Sense::empty());
                                        let lresp = ui.interact(lr, Id::new("cloud_logout_btn"), Sense::click());
                                        ui.painter().rect_filled(
                                            lr,
                                            CornerRadius::same(8),
                                            if lresp.hovered() { with_alpha(ACCENT_RED(), 28) } else { BG_ELEVATED() },
                                        );
                                        ui.painter().rect_stroke(
                                            lr,
                                            CornerRadius::same(8),
                                            Stroke::new(1.0, if lresp.hovered() { with_alpha(ACCENT_RED(), 140) } else { BORDER_SUBTLE() }),
                                            StrokeKind::Inside,
                                        );
                                        ui.painter().text(
                                            lr.center(),
                                            Align2::CENTER_CENTER,
                                            "Log out",
                                            medium_font(12.0),
                                            ACCENT_RED(),
                                        );
                                        if lresp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if lresp.clicked() {
                                            action.sign_out = true;
                                        }
                                    }
                                });
                            });

                            ui.add_space(16.0);

                            let Some(acc) = account else {
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(12))
                                    .inner_margin(egui::Margin::same(24))
                                    .show(ui, |ui| {
                                        ui.set_width(content_w - 48.0);
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("Connect your Pikpam account").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.label(egui::RichText::new("Sign in with your Pikpam account to manage credits, view cloud agents, and deploy dedicated plans.").font(regular_font(12.5)).color(TEXT_MUTED()));
                                            ui.add_space(14.0);
                                            if ui
                                                .add(
                                                    egui::Button::new(egui::RichText::new("Sign in to Pikpam").font(medium_font(12.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                                        .fill(ACCENT_WHITE_BTN())
                                                        .corner_radius(CornerRadius::same(8))
                                                        .min_size(vec2(148.0, 34.0)),
                                                )
                                                .clicked()
                                            {
                                                action.open_sign_in = true;
                                            }
                                        });
                                    });
                                return;
                            };

                            // Summary Metrics Row (2 equal-width cards spanning full content_w, explicit Rect positioning)
                            let metric_gap = 14.0;
                            let metric_w = (content_w - metric_gap) * 0.5;
                            let metric_h = 88.0;
                            let bal = acc.credits.as_ref().map(|c| c.effective_balance()).unwrap_or(0.0);
                            let bal_str = acc
                                .credits
                                .as_ref()
                                .and_then(|c| c.currency_formatted.clone())
                                .unwrap_or_else(|| format!("${bal:.2}"));
                            let credits_sub = acc
                                .credits
                                .as_ref()
                                .and_then(|c| c.bonus_balance.filter(|b| *b > 0.0))
                                .map(|bonus| format!("Includes ${bonus:.2} promotional credits"))
                                .unwrap_or_else(|| "Available for cloud compute and AI usage".to_string());
                            let active_count = acc.instances.iter().filter(|i| i.is_active()).count();

                            let (metrics_row, _) = ui.allocate_exact_size(vec2(content_w, metric_h), Sense::empty());
                            let c1 = Rect::from_min_size(metrics_row.min, vec2(metric_w, metric_h));
                            let c2 = Rect::from_min_size(pos2(metrics_row.min.x + metric_w + metric_gap, metrics_row.min.y), vec2(metric_w, metric_h));

                            // Pikpam Credits card
                            ui.painter().rect_filled(c1, CornerRadius::same(12), BG_CARD());
                            ui.painter().rect_stroke(c1, CornerRadius::same(12), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                            let mut c1_ui = ui.new_child(egui::UiBuilder::new().max_rect(c1.shrink2(vec2(18.0, 14.0))));
                            c1_ui.vertical(|ui| {
                                ui.spacing_mut().item_spacing.y = 3.0;
                                ui.label(egui::RichText::new("PIKPAM CREDITS").font(bold_font(10.0)).color(TEXT_MUTED()));
                                ui.label(egui::RichText::new(&bal_str).font(bold_font(24.0)).color(TEXT_PRIMARY()));
                                ui.label(egui::RichText::new(credits_sub).font(regular_font(11.0)).color(TEXT_FAINT()));
                            });

                            // Cloud Agents card
                            ui.painter().rect_filled(c2, CornerRadius::same(12), BG_CARD());
                            ui.painter().rect_stroke(c2, CornerRadius::same(12), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                            let mut c2_ui = ui.new_child(egui::UiBuilder::new().max_rect(c2.shrink2(vec2(18.0, 14.0))));
                            c2_ui.vertical(|ui| {
                                ui.spacing_mut().item_spacing.y = 3.0;
                                ui.label(egui::RichText::new("CLOUD AGENTS").font(bold_font(10.0)).color(TEXT_MUTED()));
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new(acc.instances.len().to_string()).font(bold_font(24.0)).color(TEXT_PRIMARY()));
                                    if active_count > 0 {
                                        ui.add_space(6.0);
                                        paint_status_pill(ui, &format!("{active_count} active"), ACCENT_GREEN());
                                    }
                                });
                                ui.label(egui::RichText::new("Isolated private agent workspaces").font(regular_font(11.0)).color(TEXT_FAINT()));
                            });

                            // Free Cloud Eligibility Banner
                            if let Some(fc) = &acc.free_claim {
                                if fc.eligible && !fc.claimed {
                                    ui.add_space(16.0);
                                    let (br, _) = ui.allocate_exact_size(vec2(content_w, 64.0), Sense::hover());
                                    ui.painter().rect_filled(br, CornerRadius::same(12), crate::theme::card_highlight_bg());
                                    ui.painter().rect_stroke(br, CornerRadius::same(12), Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 80)), StrokeKind::Inside);
                                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(br.shrink2(vec2(18.0, 12.0))), |ui| {
                                        ui.horizontal_centered(|ui| {
                                            let (sr, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                                            paint_sparkle(ui.painter(), sr.center(), 14.0, ACCENT_BLUE());
                                            ui.add_space(6.0);
                                            ui.vertical(|ui| {
                                                ui.spacing_mut().item_spacing.y = 2.0;
                                                ui.label(egui::RichText::new("Free Pikpam Cloud Agent available").font(bold_font(13.0)).color(TEXT_PRIMARY()));
                                                let msg = fc.message.as_deref().filter(|s| !s.is_empty()).unwrap_or("Your account is eligible for a complimentary shared VPS workspace.");
                                                ui.label(egui::RichText::new(msg).font(regular_font(11.5)).color(TEXT_MUTED()));
                                            });
                                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Claim free agent").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(8))
                                                            .min_size(vec2(132.0, 32.0)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.claim_free_cloud = true;
                                                }
                                            });
                                        });
                                    });
                                }
                            }

                            // Your Cloud Instances
                            ui.add_space(16.0);
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new("Your Cloud Instances").font(bold_font(14.0)).color(TEXT_PRIMARY()));
                                ui.add_space(4.0);
                                egui::Frame::NONE
                                    .fill(BG_ELEVATED())
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::symmetric(7, 1))
                                    .show(ui, |ui| {
                                        ui.label(egui::RichText::new(acc.instances.len().to_string()).font(medium_font(10.5)).color(TEXT_MUTED()));
                                    });
                            });
                            ui.add_space(8.0);

                            if acc.instances.is_empty() {
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(12))
                                    .inner_margin(egui::Margin::same(18))
                                    .show(ui, |ui| {
                                        ui.set_width(content_w - 36.0);
                                        ui.label(egui::RichText::new("No cloud instances deployed yet. Pick a plan below to launch your first workspace.").font(regular_font(12.5)).color(TEXT_MUTED()));
                                    });
                            } else {
                                for inst in &acc.instances {
                                    let is_conn = connected_vps_id == Some(inst.id.as_str());
                                    let is_active = inst.is_active();
                                    let (rr, _) = ui.allocate_exact_size(vec2(content_w, 60.0), Sense::empty());
                                    let hovered = ui.rect_contains_pointer(rr);
                                    ui.painter().rect_filled(rr, CornerRadius::same(12), BG_CARD());
                                    ui.painter().rect_stroke(
                                        rr,
                                        CornerRadius::same(12),
                                        Stroke::new(1.0, if is_conn || hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                                        StrokeKind::Inside,
                                    );
                                    if is_conn {
                                        let bar = Rect::from_min_max(
                                            pos2(rr.min.x + 1.0, rr.min.y + 12.0),
                                            pos2(rr.min.x + 4.0, rr.max.y - 12.0),
                                        );
                                        ui.painter().rect_filled(bar, CornerRadius::same(2), ACCENT_GREEN());
                                    }

                                    let mut row_ui = ui.new_child(egui::UiBuilder::new().max_rect(rr.shrink2(vec2(18.0, 10.0))));
                                    row_ui.horizontal_centered(|ui| {
                                        ui.vertical(|ui| {
                                            ui.spacing_mut().item_spacing.y = 2.0;
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(&inst.name).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                                let (dot_col, lbl) = if is_conn {
                                                    (ACCENT_GREEN(), "Connected")
                                                } else if is_active {
                                                    (ACCENT_GREEN(), "Active")
                                                } else {
                                                    (ACCENT_AMBER(), inst.status.as_str())
                                                };
                                                paint_status_pill(ui, lbl, dot_col);
                                            });
                                            let mut meta = vec![inst.plan.clone()];
                                            if let Some(d) = inst.custom_domain.as_deref().or(inst.domain.as_deref()).filter(|s| !s.is_empty()) {
                                                meta.push(d.to_string());
                                            }
                                            ui.label(egui::RichText::new(meta.join("  ·  ")).font(regular_font(11.5)).color(TEXT_MUTED()));
                                        });

                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            if is_active {
                                                if is_conn {
                                                    let (br, _) = ui.allocate_exact_size(vec2(108.0, 30.0), Sense::empty());
                                                    let bresp = ui.interact(br, Id::new(("vps_conn", &inst.id)), Sense::click());
                                                    ui.painter().rect_filled(br, CornerRadius::same(8), with_alpha(ACCENT_GREEN(), 20));
                                                    ui.painter().rect_stroke(br, CornerRadius::same(8), Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 65)), StrokeKind::Inside);
                                                    paint_check(ui.painter(), pos2(br.min.x + 18.0, br.center().y), 11.0, ACCENT_GREEN());
                                                    ui.painter().text(pos2(br.min.x + 30.0, br.center().y), Align2::LEFT_CENTER, "Connected", medium_font(11.5), ACCENT_GREEN());
                                                    if bresp.hovered() {
                                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                                    }
                                                    if bresp.clicked() {
                                                        action.connect_cloud_vps = Some(inst.id.clone());
                                                    }
                                                } else if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Connect").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(8))
                                                            .min_size(vec2(108.0, 30.0)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.connect_cloud_vps = Some(inst.id.clone());
                                                }
                                            }
                                        });
                                    });
                                    ui.add_space(8.0);
                                }
                            }

                            // Available Cloud Plans — Responsive Equal-Height Grid (explicit Rect positioning)
                            if !acc.plans.is_empty() {
                                ui.add_space(16.0);
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Available Cloud Plans").font(bold_font(14.0)).color(TEXT_PRIMARY()));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        ui.label(egui::RichText::new("Dedicated resources · Instant provisioning").font(regular_font(11.0)).color(TEXT_FAINT()));
                                    });
                                });
                                ui.add_space(10.0);

                                let gap = 14.0_f32;
                                let max_cols = acc.plans.len().clamp(1, 4);
                                let cols = if content_w >= 860.0 {
                                    max_cols
                                } else if content_w >= 540.0 {
                                    max_cols.min(2)
                                } else {
                                    1
                                };
                                let card_w = (content_w - gap * (cols - 1) as f32) / cols as f32;
                                let card_h = 278.0_f32;

                                for row in acc.plans.chunks(cols) {
                                    let (row_rect, _) = ui.allocate_exact_size(vec2(content_w, card_h), Sense::empty());
                                    for (ci, plan) in row.iter().enumerate() {
                                        let is_current = connected_vps_id.is_some_and(|cid| {
                                            acc.instances.iter().any(|i| {
                                                i.id == cid
                                                    && (i.plan.eq_ignore_ascii_case(&plan.id)
                                                        || i.plan.eq_ignore_ascii_case(&plan.name))
                                            })
                                        });
                                        let is_recommended = plan.is_popular;
                                        let is_highlighted = is_recommended || is_current;

                                        let cr = Rect::from_min_size(
                                            pos2(row_rect.min.x + ci as f32 * (card_w + gap), row_rect.min.y),
                                            vec2(card_w, card_h),
                                        );
                                        let hovered = ui.rect_contains_pointer(cr);

                                        let bg = if is_highlighted {
                                            crate::theme::card_highlight_bg()
                                        } else {
                                            BG_CARD()
                                        };
                                        let border_col = if is_recommended {
                                            with_alpha(ACCENT_BLUE(), if hovered { 145 } else { 105 })
                                        } else if is_current {
                                            with_alpha(ACCENT_GREEN(), if hovered { 130 } else { 90 })
                                        } else if hovered {
                                            BORDER_STRONG()
                                        } else {
                                            BORDER_HAIRLINE()
                                        };

                                        ui.painter().rect_filled(cr, CornerRadius::same(12), bg);
                                        ui.painter().rect_stroke(cr, CornerRadius::same(12), Stroke::new(1.0, border_col), StrokeKind::Inside);

                                        if is_recommended {
                                            ui.painter().line_segment(
                                                [pos2(cr.min.x + 14.0, cr.min.y + 1.0), pos2(cr.max.x - 14.0, cr.min.y + 1.0)],
                                                Stroke::new(1.5, with_alpha(ACCENT_BLUE(), 130)),
                                            );
                                        }

                                        let inner = cr.shrink(16.0);
                                        let cta_h = 34.0;
                                        let body_rect = Rect::from_min_max(inner.min, pos2(inner.max.x, inner.max.y - cta_h - 10.0));
                                        let cta_rect = Rect::from_min_max(pos2(inner.min.x, inner.max.y - cta_h), inner.max);

                                        let mut body_ui = ui.new_child(egui::UiBuilder::new().max_rect(body_rect));
                                        body_ui.vertical(|ui| {
                                            ui.spacing_mut().item_spacing.y = 2.0;
                                            // 1. Plan name + optional badge
                                            ui.horizontal(|ui| {
                                                let badge_w = if is_recommended { 88.0 } else if is_current { 62.0 } else { 0.0 };
                                                let max_chars = (((inner.width() - badge_w) / 7.8) as usize).max(10);
                                                let name_disp: String = if plan.name.chars().count() > max_chars {
                                                    format!("{}…", plan.name.chars().take(max_chars.saturating_sub(1)).collect::<String>())
                                                } else {
                                                    plan.name.clone()
                                                };
                                                ui.label(egui::RichText::new(name_disp).font(bold_font(14.0)).color(TEXT_PRIMARY()));
                                                if is_recommended {
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        egui::Frame::NONE
                                                            .fill(with_alpha(ACCENT_BLUE(), 28))
                                                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 75)))
                                                            .corner_radius(CornerRadius::same(8))
                                                            .inner_margin(egui::Margin::symmetric(7, 2))
                                                            .show(ui, |ui| {
                                                                ui.label(egui::RichText::new("Recommended").font(medium_font(9.5)).color(Color32::from_rgb(0xA5, 0xB8, 0xFF)));
                                                            });
                                                    });
                                                } else if is_current {
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        egui::Frame::NONE
                                                            .fill(with_alpha(ACCENT_GREEN(), 24))
                                                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 70)))
                                                            .corner_radius(CornerRadius::same(8))
                                                            .inner_margin(egui::Margin::symmetric(7, 2))
                                                            .show(ui, |ui| {
                                                                ui.label(egui::RichText::new("Current").font(medium_font(9.5)).color(ACCENT_GREEN()));
                                                            });
                                                    });
                                                }
                                            });

                                            ui.add_space(10.0);

                                            // 2. Price block (never wraps into specs)
                                            ui.horizontal(|ui| {
                                                ui.spacing_mut().item_spacing.x = 3.0;
                                                let price_str = if plan.price_usd <= 0.0 {
                                                    "Free".to_string()
                                                } else {
                                                    format!("${:.2}", plan.price_usd)
                                                };
                                                let suffix = if plan.price_usd <= 0.0 { " /shared" } else { " /mo" };
                                                ui.label(egui::RichText::new(price_str).font(bold_font(24.0)).color(TEXT_PRIMARY()));
                                                ui.vertical(|ui| {
                                                    ui.add_space(8.0);
                                                    ui.label(egui::RichText::new(suffix).font(regular_font(11.5)).color(TEXT_MUTED()));
                                                });
                                            });

                                            ui.add_space(2.0);
                                            let sub_line = if plan.included_credits > 0.0 {
                                                format!("Includes ${:.0} credits/mo", plan.included_credits)
                                            } else if let Some(desc) = plan.description.as_deref().filter(|s| !s.trim().is_empty()) {
                                                let clip: String = desc.chars().take(36).collect();
                                                clip
                                            } else if plan.price_usd <= 0.0 {
                                                "Starter shared workspace".to_string()
                                            } else {
                                                "Dedicated cloud workspace".to_string()
                                            };
                                            ui.label(egui::RichText::new(sub_line).font(regular_font(11.0)).color(TEXT_MUTED()));

                                            ui.add_space(10.0);

                                            // 3. Hairline divider
                                            let (div_r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                                            ui.painter().rect_filled(div_r, CornerRadius::ZERO, BORDER_HAIRLINE());

                                            ui.add_space(10.0);

                                            // 4. Structured Spec List (one clean row per metric)
                                            let vcpu_val = format!("{} vCPU", format_spec_num(plan.v_cpus));
                                            let ram_val = format!("{} GB", format_spec_num(plan.ram_gb));
                                            let st_type = if plan.storage_type.trim().is_empty() {
                                                "SSD"
                                            } else {
                                                plan.storage_type.trim()
                                            };
                                            let storage_val = format!("{} GB {}", format_spec_num(plan.storage_gb), st_type);

                                            cloud_plan_spec_row(ui, paint_cpu, "CPU", &vcpu_val);
                                            ui.add_space(4.0);
                                            cloud_plan_spec_row(ui, paint_memory, "RAM", &ram_val);
                                            ui.add_space(4.0);
                                            cloud_plan_spec_row(ui, paint_storage, "Storage", &storage_val);
                                        });

                                        // 5. Full-width CTA pinned cleanly to bottom baseline (mt-auto)
                                        let cta_resp = ui.interact(cta_rect, Id::new(("deploy_plan", &plan.id)), Sense::click());
                                        let (cta_bg, cta_stroke, cta_fg, cta_label) = if is_recommended {
                                            let fill = if cta_resp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() };
                                            (fill, Stroke::NONE, ACCENT_WHITE_BTN_TEXT(), "Deploy plan")
                                        } else if is_current {
                                            let fill = if cta_resp.hovered() { BG_HOVER() } else { BG_ELEVATED() };
                                            (fill, Stroke::new(1.0, BORDER_SUBTLE()), TEXT_SECONDARY(), "Current plan")
                                        } else {
                                            let fill = if cta_resp.hovered() { BG_HOVER() } else { BG_ELEVATED() };
                                            let stroke_c = if cta_resp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() };
                                            (fill, Stroke::new(1.0, stroke_c), TEXT_PRIMARY(), "Deploy plan")
                                        };
                                        ui.painter().rect_filled(cta_rect, CornerRadius::same(8), cta_bg);
                                        if cta_stroke != Stroke::NONE {
                                            ui.painter().rect_stroke(cta_rect, CornerRadius::same(8), cta_stroke, StrokeKind::Inside);
                                        }
                                        ui.painter().text(cta_rect.center(), Align2::CENTER_CENTER, cta_label, medium_font(12.0), cta_fg);
                                        if cta_resp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if cta_resp.clicked() {
                                            action.order_plan = Some(plan.id.clone());
                                        }
                                    }
                                    ui.add_space(gap);
                                }
                            }

                            ui.add_space(20.0);
                        });
                    });
                });
        });
    action
}

// ---------------------------------------------------------------------------
// Full Multi-Tab Settings Console
// ---------------------------------------------------------------------------
#[allow(clippy::too_many_arguments)]
pub fn show_settings_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    account: Option<&PikpamAccountState>,
    signed_in: bool,
    server_url: &str,
    server_mode: &str,
    connected: bool,
    language: &str,
    theme_mode: &str,
    accent_color: &str,
    ui_scale: &str,
    models: Option<&ModelsCatalogResponse>,
    coding_perms: Option<&CodingPermissions>,
    team_profile: Option<&TeamProfileData>,
    chief: Option<&ChiefSettingsResponse>,
    chief_decisions: &[ChiefDecisionItem],
    vault: Option<&PersonalVaultListResponse>,
    apps: Option<&ConnectedAppsResponse>,
    custom_conns: &[CustomConnectionProfile],
    agents: &[Teammate],
    app_logos: &mut AppLogoCache,
    skills: &[SkillItem],
    pending_skills: &[PendingSkillItem],
    learning: Option<&CoworkLearningResponse>,
    mcp: Option<&McpResponse>,
    local_link: Option<&LocalLinkStatusResponse>,
    pair_code: Option<&LocalLinkPairCodeResponse>,
    host_desktop: Option<&HostDesktopSettingsResponse>,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();

    if !state.profile_loaded {
        if let Some(p) = team_profile {
            state.profile_name = p.name.clone();
            state.profile_about = p.about.clone();
            state.profile_prefs = p.preferences.clone();
            state.profile_loaded = true;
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
            let nav_w = 248.0_f32;
            let nav_rect = Rect::from_min_max(full.min, pos2(full.min.x + nav_w, full.max.y));
            let body_rect = Rect::from_min_max(pos2(nav_rect.max.x + SHELL_GUTTER, full.min.y), full.max);

            ui.painter().rect_filled(nav_rect, CornerRadius::ZERO, BG_SIDEBAR());
            paint_curved_canvas(ui.painter(), body_rect);

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(nav_rect.shrink2(vec2(10.0, 10.0))), |ui| {
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new("Settings Console").font(bold_font(15.5)).color(TEXT_PRIMARY()));
                });
                ui.add_space(12.0);
                let nav_items: &[(SettingsSection, &str)] = &[
                    (SettingsSection::General, "General & Workspace"),
                    (SettingsSection::ProvidersModels, "Providers & Models"),
                    (SettingsSection::ChiefSafety, "Chief & Safety"),
                    (SettingsSection::PersonalVault, "Personal Vault"),
                    (SettingsSection::ConnectionsApps, "Connections & Apps"),
                    (SettingsSection::SkillsMcp, "Skills, Learning & MCP"),
                    (SettingsSection::LocalLinkHost, "Local Link & Host"),
                ];
                for (tab, label) in nav_items {
                    let sel = state.settings_tab == *tab;
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(*label)
                                    .font(if sel { medium_font(12.5) } else { regular_font(12.5) })
                                    .color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                            )
                            .fill(if sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                            .stroke(Stroke::NONE)
                            .corner_radius(CornerRadius::same(12))
                            .min_size(vec2(ui.available_width(), 36.0)),
                        )
                        .clicked()
                    {
                        state.settings_tab = *tab;
                        action.load_settings_console = true;
                    }
                    ui.add_space(3.0);
                }
            });

            let inner_body = body_rect.shrink(2.0);
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(inner_body), |ui| {
                ui.set_clip_rect(inner_body);
                egui::ScrollArea::vertical()
                    .id_salt("settings_console_scroll")
                    .max_height(inner_body.height())
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.add_space(26.0);
                            ui.vertical(|ui| {
                                ui.set_max_width((body_rect.width() - 52.0).clamp(360.0, 980.0));
                                ui.add_space(22.0);
                                match state.settings_tab {
                                    SettingsSection::General => {
                                        ui.label(egui::RichText::new("General & Workspace").font(bold_font(20.0)).color(TEXT_PRIMARY()));
                                        ui.add_space(12.0);

                                        settings_section(ui, "Pikpam Account", |ui| {
                                            let acc_user = account.and_then(|a| a.user.as_ref());
                                            let display_name = acc_user
                                                .map(|u| u.display_name())
                                                .unwrap_or_else(|| {
                                                    if signed_in {
                                                        "Pikpam Account".to_string()
                                                    } else {
                                                        "Not signed in".to_string()
                                                    }
                                                });
                                            let email = acc_user
                                                .map(|u| u.email.as_str())
                                                .filter(|s| !s.trim().is_empty())
                                                .unwrap_or("");
                                            let initial = acc_user
                                                .map(|u| u.initial())
                                                .unwrap_or_else(|| if signed_in { "P".to_string() } else { "?".to_string() });
                                            let mode_label = if crate::local_link::is_cloud_mode(server_mode) {
                                                "Pikpam Cloud"
                                            } else {
                                                "Local PC"
                                            };

                                            ui.horizontal(|ui| {
                                                let (av, _) = ui.allocate_exact_size(vec2(36.0, 36.0), Sense::hover());
                                                ui.painter().circle_filled(
                                                    av.center(),
                                                    18.0,
                                                    if signed_in { ACCENT_AMBER() } else { BG_ELEVATED() },
                                                );
                                                ui.painter().text(
                                                    av.center(),
                                                    Align2::CENTER_CENTER,
                                                    &initial,
                                                    bold_font(14.0),
                                                    if signed_in { Color32::from_rgb(0x14, 0x10, 0x06) } else { TEXT_MUTED() },
                                                );
                                                ui.add_space(6.0);
                                                ui.vertical(|ui| {
                                                    ui.spacing_mut().item_spacing.y = 2.0;
                                                    ui.label(egui::RichText::new(&display_name).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                                    let sub = if !email.is_empty() {
                                                        format!("{email} · {mode_label}")
                                                    } else if signed_in || connected {
                                                        format!("Connected via {mode_label}")
                                                    } else {
                                                        "Sign in with your Pikpam account to sync credits and cloud agents.".to_string()
                                                    };
                                                    ui.label(egui::RichText::new(sub).font(regular_font(11.5)).color(TEXT_MUTED()));
                                                });
                                            });
                                            ui.add_space(10.0);
                                            ui.horizontal_wrapped(|ui| {
                                                if signed_in || connected {
                                                    if ui
                                                        .add(
                                                            egui::Button::new(
                                                                egui::RichText::new("Log out from this laptop")
                                                                    .font(medium_font(12.0))
                                                                    .color(ACCENT_RED()),
                                                            )
                                                            .fill(with_alpha(ACCENT_RED(), 22))
                                                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 110)))
                                                            .corner_radius(CornerRadius::same(8)),
                                                        )
                                                        .clicked()
                                                    {
                                                        action.sign_out = true;
                                                    }
                                                } else if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new("Sign in with Pikpam")
                                                                .font(medium_font(12.0))
                                                                .color(ACCENT_WHITE_BTN_TEXT()),
                                                        )
                                                        .fill(ACCENT_WHITE_BTN())
                                                        .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.open_sign_in = true;
                                                }
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new("Switch workspace")
                                                                .font(medium_font(12.0))
                                                                .color(TEXT_PRIMARY()),
                                                        )
                                                        .fill(BG_ELEVATED())
                                                        .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.open_onboarding = true;
                                                }
                                            });
                                            ui.add_space(4.0);
                                            ui.label(
                                                egui::RichText::new(
                                                    "Logging out removes your saved Pikpam token, active sessions, and Local Link pairing from this laptop so another account can sign in cleanly.",
                                                )
                                                .font(regular_font(11.0))
                                                .color(TEXT_MUTED()),
                                            );
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Appearance", |ui| {
                                            ui.label(egui::RichText::new("Choose a workspace theme, accent color, and interface size.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            ui.add_space(8.0);
                                            if let Some(picked) = crate::theme::paint_appearance_picker(ui, theme_mode, "settings_appearance") {
                                                action.set_theme = Some(picked);
                                            }
                                            ui.add_space(14.0);
                                            ui.label(egui::RichText::new("ACCENT COLOR").font(bold_font(9.5)).color(TEXT_FAINT()));
                                            ui.add_space(4.0);
                                            if let Some(picked) = crate::theme::paint_accent_picker(ui, accent_color, "settings_accent") {
                                                action.set_accent = Some(picked);
                                            }
                                            ui.add_space(14.0);
                                            ui.label(egui::RichText::new("INTERFACE SCALE").font(bold_font(9.5)).color(TEXT_FAINT()));
                                            ui.add_space(4.0);
                                            if let Some(picked) = crate::theme::paint_scale_picker(ui, ui_scale, "settings_scale") {
                                                action.set_ui_scale = Some(picked);
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Pikpam Desktop App", |ui| {
                                            let os_label = if cfg!(windows) { "Windows" } else { "Linux" };
                                            ui.horizontal(|ui| {
                                                ui.label(
                                                    egui::RichText::new(format!(
                                                        "Installed app: Pikpam v{} ({os_label})",
                                                        crate::app_updater::CURRENT_APP_VERSION
                                                    ))
                                                    .font(regular_font(12.0))
                                                    .color(TEXT_SECONDARY()),
                                                );
                                                if let Some(ready) = &state.app_update_ready {
                                                    ui.label(
                                                        egui::RichText::new(format!(
                                                            "· v{} downloaded & ready",
                                                            ready.version
                                                        ))
                                                        .font(medium_font(11.5))
                                                        .color(ACCENT_GREEN()),
                                                    );
                                                } else if state.app_update_checking {
                                                    ui.label(
                                                        egui::RichText::new("· Checking / downloading…")
                                                            .font(regular_font(11.5))
                                                            .color(ACCENT_BLUE()),
                                                    );
                                                }
                                            });
                                            ui.add_space(6.0);
                                            ui.horizontal_wrapped(|ui| {
                                                if let Some(ready) = &state.app_update_ready {
                                                    let apply_lbl = if state.app_update_applying {
                                                        "Installing & restarting…".to_string()
                                                    } else {
                                                        format!("Update & Restart (v{})", ready.version)
                                                    };
                                                    if ui
                                                        .add_enabled(
                                                            !state.app_update_applying,
                                                            egui::Button::new(
                                                                egui::RichText::new(apply_lbl)
                                                                    .font(medium_font(12.0))
                                                                    .color(ACCENT_WHITE_BTN_TEXT()),
                                                            )
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(8)),
                                                        )
                                                        .clicked()
                                                    {
                                                        action.install_app_update = true;
                                                    }
                                                    if !ready.release_url.is_empty()
                                                        && ui
                                                            .link(
                                                                egui::RichText::new("Release notes")
                                                                    .font(regular_font(11.5))
                                                                    .color(ACCENT_BLUE()),
                                                            )
                                                            .clicked()
                                                    {
                                                        open_url(&ready.release_url);
                                                    }
                                                }
                                                let check_app_lbl = if state.app_update_checking {
                                                    "Checking…"
                                                } else {
                                                    "Check for app updates"
                                                };
                                                if ui
                                                    .add_enabled(
                                                        !state.app_update_checking && !state.app_update_applying,
                                                        egui::Button::new(
                                                            egui::RichText::new(check_app_lbl)
                                                                .font(medium_font(12.0))
                                                                .color(TEXT_PRIMARY()),
                                                        )
                                                        .fill(BG_ELEVATED())
                                                        .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.check_app_update = true;
                                                }
                                            });
                                            if let Some(progress) = &state.app_update_progress {
                                                if progress.stage != "ready" || state.app_update_ready.is_none() {
                                                    ui.add_space(8.0);
                                                    let pct = progress.percent.unwrap_or(0).min(100);
                                                    let frac = (pct as f32) / 100.0;
                                                    ui.horizontal(|ui| {
                                                        let c = if progress.stage == "error" {
                                                            ACCENT_RED()
                                                        } else {
                                                            TEXT_MUTED()
                                                        };
                                                        ui.label(
                                                            egui::RichText::new(&progress.message)
                                                                .font(regular_font(11.5))
                                                                .color(c),
                                                        );
                                                        ui.with_layout(
                                                            egui::Layout::right_to_left(egui::Align::Center),
                                                            |ui| {
                                                                let right = if progress.percent.is_some() {
                                                                    format!("{pct}%")
                                                                } else if progress.stage == "error" {
                                                                    "Failed".to_string()
                                                                } else {
                                                                    "Working…".to_string()
                                                                };
                                                                ui.label(
                                                                    egui::RichText::new(right)
                                                                        .font(bold_font(11.5))
                                                                        .color(TEXT_PRIMARY()),
                                                                );
                                                            },
                                                        );
                                                    });
                                                    ui.add_space(4.0);
                                                    let (bar_rect, _) = ui.allocate_exact_size(
                                                        vec2(ui.available_width(), 7.0),
                                                        Sense::hover(),
                                                    );
                                                    ui.painter().rect_filled(
                                                        bar_rect,
                                                        CornerRadius::same(4),
                                                        BG_INPUT(),
                                                    );
                                                    let fill_w = (bar_rect.width() * frac)
                                                        .max(if frac > 0.0 { 8.0 } else { 0.0 });
                                                    if fill_w > 0.0 {
                                                        let fill_c = if progress.stage == "error" {
                                                            ACCENT_RED()
                                                        } else {
                                                            ACCENT_BLUE()
                                                        };
                                                        ui.painter().rect_filled(
                                                            Rect::from_min_size(
                                                                bar_rect.min,
                                                                vec2(fill_w, bar_rect.height()),
                                                            ),
                                                            CornerRadius::same(4),
                                                            fill_c,
                                                        );
                                                    }
                                                }
                                            } else {
                                                ui.add_space(4.0);
                                                ui.label(
                                                    egui::RichText::new(
                                                        "Pikpam checks GitHub Releases automatically, downloads new updates in the background, and asks before installing and restarting.",
                                                    )
                                                    .font(regular_font(11.5))
                                                    .color(TEXT_MUTED()),
                                                );
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Workspace Connection", |ui| {
                                            let dot_c = if connected { ACCENT_GREEN() } else { ACCENT_RED() };
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(if connected { "Connected" } else { "Offline" }).font(bold_font(12.5)).color(dot_c));
                                                ui.label(egui::RichText::new(format!("Mode: {server_mode} · {server_url}")).font(regular_font(12.0)).color(TEXT_MUTED()));
                                            });
                                            ui.add_space(8.0);
                                            ui.horizontal(|ui| {
                                                ui.add(TextEdit::singleline(&mut state.settings_local_url).hint_text("http://127.0.0.1:8321").desired_width(250.0));
                                                ui.add(TextEdit::singleline(&mut state.settings_access_key).password(true).hint_text("Access key (optional)").desired_width(170.0));
                                                if ui.add(egui::Button::new(egui::RichText::new("Connect").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                                                    action.connect_local = Some((state.settings_local_url.trim().to_string(), state.settings_access_key.trim().to_string()));
                                                }
                                            });
                                            ui.add_space(8.0);
                                            let installed_label = match state.server_installed_version.as_deref() {
                                                Some(ver) => format!("Installed local server: v{ver}"),
                                                None => "Installed local server: not installed yet".to_string(),
                                            };
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(installed_label).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                                if let Some(info) = &state.server_update_info {
                                                    if info.update_available {
                                                        let size_suffix = if info.archive_size > 0 {
                                                            format!(" ({})", crate::local_server::format_bytes(info.archive_size))
                                                        } else {
                                                            String::new()
                                                        };
                                                        ui.label(
                                                            egui::RichText::new(format!("· Update available: v{}{}", info.latest_version, size_suffix))
                                                                .font(medium_font(11.5))
                                                                .color(ACCENT_AMBER()),
                                                        );
                                                        if !info.release_url.is_empty()
                                                            && ui
                                                                .link(egui::RichText::new("Release notes").font(regular_font(11.5)).color(ACCENT_BLUE()))
                                                                .clicked()
                                                        {
                                                            open_url(&info.release_url);
                                                        }
                                                    } else {
                                                        ui.label(
                                                            egui::RichText::new("· Up to date")
                                                                .font(regular_font(11.5))
                                                                .color(ACCENT_GREEN()),
                                                        );
                                                    }
                                                }
                                            });
                                            ui.add_space(6.0);
                                            let install_btn_label = if state.server_download_busy {
                                                match state.server_download.as_ref().and_then(|p| p.percent) {
                                                    Some(pct) => format!("Downloading… {pct}%"),
                                                    None => "Preparing update…".to_string(),
                                                }
                                            } else if let Some(info) = state.server_update_info.as_ref().filter(|i| i.update_available) {
                                                if state.server_installed_version.is_some() {
                                                    format!("Update server to v{}", info.latest_version)
                                                } else {
                                                    format!("Install server v{}", info.latest_version)
                                                }
                                            } else if state.server_installed_version.is_some() {
                                                "Update / run local server".to_string()
                                            } else {
                                                "Install & run local server".to_string()
                                            };
                                            ui.horizontal_wrapped(|ui| {
                                                if ui
                                                    .add(
                                                        egui::Button::new(egui::RichText::new("Run Setup Wizard").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                                            .fill(ACCENT_WHITE_BTN())
                                                            .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.open_setup_wizard = true;
                                                }
                                                if ui
                                                    .add_enabled(
                                                        !state.server_download_busy,
                                                        egui::Button::new(egui::RichText::new(install_btn_label).font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                                            .fill(BG_ELEVATED())
                                                            .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.download_local_server = true;
                                                }
                                                let check_label = if state.server_update_checking { "Checking…" } else { "Check for updates" };
                                                if ui
                                                    .add_enabled(
                                                        !state.server_update_checking && !state.server_download_busy,
                                                        egui::Button::new(egui::RichText::new(check_label).font(medium_font(12.0)).color(TEXT_SECONDARY()))
                                                            .fill(BG_ELEVATED())
                                                            .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.check_server_update = true;
                                                }
                                                if ui.button("Switch workspace / Onboarding").clicked() {
                                                    action.open_onboarding = true;
                                                }
                                                if ui.add(egui::Button::new(egui::RichText::new("Log out from this laptop").color(ACCENT_RED()))).clicked() {
                                                    action.sign_out = true;
                                                }
                                            });
                                            if let Some(progress) = &state.server_download {
                                                ui.add_space(8.0);
                                                let pct = progress.percent.unwrap_or(0).min(100);
                                                let frac = (pct as f32) / 100.0;
                                                ui.horizontal(|ui| {
                                                    let msg_color = if progress.stage == "error" { ACCENT_RED() } else { TEXT_MUTED() };
                                                    ui.label(egui::RichText::new(&progress.message).font(regular_font(11.5)).color(msg_color));
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        let right = if progress.percent.is_some() {
                                                            format!("{pct}%")
                                                        } else if progress.stage == "error" {
                                                            "Failed".to_string()
                                                        } else {
                                                            "Working…".to_string()
                                                        };
                                                        ui.label(egui::RichText::new(right).font(bold_font(11.5)).color(TEXT_PRIMARY()));
                                                    });
                                                });
                                                ui.add_space(4.0);
                                                let (bar_rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 8.0), Sense::hover());
                                                ui.painter().rect_filled(bar_rect, CornerRadius::same(4), BG_INPUT());
                                                let fill_w = (bar_rect.width() * frac).max(if frac > 0.0 { 8.0 } else { 0.0 });
                                                if fill_w > 0.0 {
                                                    let fill_color = if progress.stage == "error" {
                                                        ACCENT_RED()
                                                    } else if progress.stage == "ready" {
                                                        ACCENT_GREEN()
                                                    } else {
                                                        ACCENT_BLUE()
                                                    };
                                                    ui.painter().rect_filled(
                                                        Rect::from_min_size(bar_rect.min, vec2(fill_w, bar_rect.height())),
                                                        CornerRadius::same(4),
                                                        fill_color,
                                                    );
                                                }
                                            } else {
                                                ui.add_space(4.0);
                                                ui.label(egui::RichText::new("No server yet? Installs or updates the local server from the latest GitHub release and starts it automatically.").font(regular_font(11.5)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Pikfly · Voice & Screen Companion", |ui| {
                                            ui.label(
                                                egui::RichText::new("Native Rust voice + screen companion (full Freefall feature set + your Agent’s brain). Global Ctrl+Space to talk and Esc × 2 anywhere to stop.")
                                                    .font(regular_font(11.5))
                                                    .color(TEXT_MUTED()),
                                            );
                                            ui.add_space(8.0);
                                            ui.horizontal_wrapped(|ui| {
                                                let enabled = state.pikfly_enabled;
                                                let btn_lbl = if enabled { "Pikfly: ON (Turn Off)" } else { "Pikfly: OFF (Turn On)" };
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new(btn_lbl)
                                                                .font(bold_font(12.0))
                                                                .color(if enabled { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                                        )
                                                        .fill(if enabled { ACCENT_GREEN() } else { BG_ELEVATED() })
                                                        .corner_radius(CornerRadius::same(8)),
                                                    )
                                                    .clicked()
                                                {
                                                    action.toggle_pikfly = Some(!enabled);
                                                }
                                                let mut allow_drive = state.pikfly_allow_drive;
                                                if ui.checkbox(&mut allow_drive, "Allow Drive mode").changed() {
                                                    action.set_pikfly_allow_drive = Some(allow_drive);
                                                }
                                                let mut speak = state.pikfly_speak_replies;
                                                if ui.checkbox(&mut speak, "Speak replies").changed() {
                                                    action.set_pikfly_speak = Some(speak);
                                                }
                                                let mut live = state.pikfly_live_mode;
                                                if ui.checkbox(&mut live, "Live voice & stream").changed() {
                                                    action.set_pikfly_live = Some(live);
                                                }
                                                let mut verify = state.pikfly_verify_steps;
                                                if ui.checkbox(&mut verify, "Auto-verify steps").changed() {
                                                    action.set_pikfly_verify = Some(verify);
                                                }
                                            });
                                            ui.add_space(6.0);
                                            ui.horizontal_wrapped(|ui| {
                                                ui.label(egui::RichText::new("Mode:").font(medium_font(11.5)).color(TEXT_SECONDARY()));
                                                for (val, lbl) in [
                                                    ("dry-run", "Dry-run"),
                                                    ("guide", "Guide"),
                                                    ("background", "Background"),
                                                    ("drive", "Drive"),
                                                ] {
                                                    let sel = state.pikfly_mode.eq_ignore_ascii_case(val);
                                                    if ui
                                                        .add(
                                                            egui::Button::new(
                                                                egui::RichText::new(lbl)
                                                                    .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                                            )
                                                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }),
                                                        )
                                                        .clicked()
                                                    {
                                                        action.set_pikfly_mode = Some(val.to_string());
                                                    }
                                                }
                                            });

                                            ui.add_space(10.0);
                                            ui.label(egui::RichText::new("Voice Recognition (STT) & Language").font(bold_font(11.5)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.horizontal_wrapped(|ui| {
                                                for (val, lbl) in [("windows", "Windows Offline Dictation"), ("whisper-local", "Local Whisper (127.0.0.1 only)")] {
                                                    let sel = state.pikfly_stt_provider.eq_ignore_ascii_case(val);
                                                    if ui
                                                        .add(
                                                            egui::Button::new(egui::RichText::new(lbl).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }))
                                                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }),
                                                        )
                                                        .clicked()
                                                    {
                                                        state.pikfly_stt_provider = val.to_string();
                                                        action.set_pikfly_stt = Some((
                                                            state.pikfly_stt_provider.clone(),
                                                            state.pikfly_whisper_url.clone(),
                                                            state.pikfly_stt_language.clone(),
                                                        ));
                                                    }
                                                }
                                            });
                                            if state.pikfly_stt_provider.eq_ignore_ascii_case("whisper-local") {
                                                ui.add_space(4.0);
                                                ui.horizontal(|ui| {
                                                    ui.add(
                                                        TextEdit::singleline(&mut state.pikfly_whisper_url)
                                                            .hint_text("http://127.0.0.1:8178/v1")
                                                            .desired_width(240.0),
                                                    );
                                                    if ui.button("Save Whisper URL").clicked() {
                                                        action.set_pikfly_stt = Some((
                                                            state.pikfly_stt_provider.clone(),
                                                            state.pikfly_whisper_url.clone(),
                                                            state.pikfly_stt_language.clone(),
                                                        ));
                                                    }
                                                });
                                            }
                                            ui.add_space(4.0);
                                            ui.horizontal_wrapped(|ui| {
                                                ui.label(egui::RichText::new("Language:").font(regular_font(11.5)).color(TEXT_MUTED()));
                                                for (code, label) in crate::pikfly::PIKFLY_LANGUAGES {
                                                    let sel = state.pikfly_stt_language.eq_ignore_ascii_case(code);
                                                    if ui
                                                        .add(
                                                            egui::Button::new(egui::RichText::new(*label).font(regular_font(11.0)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                                                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }),
                                                        )
                                                        .clicked()
                                                    {
                                                        state.pikfly_stt_language = (*code).to_string();
                                                        action.set_pikfly_stt = Some((
                                                            state.pikfly_stt_provider.clone(),
                                                            state.pikfly_whisper_url.clone(),
                                                            state.pikfly_stt_language.clone(),
                                                        ));
                                                    }
                                                }
                                            });

                                            ui.add_space(10.0);
                                            ui.label(egui::RichText::new("Privacy: Single-App Lock & Excluded Apps").font(bold_font(11.5)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.horizontal(|ui| {
                                                ui.add(
                                                    TextEdit::singleline(&mut state.pikfly_private_app)
                                                        .hint_text("Lock capture to one app (e.g. Chrome, Excel — blank = full screen)")
                                                        .desired_width(300.0),
                                                );
                                                if ui.button("Apply").clicked() {
                                                    action.set_pikfly_private_app = Some(state.pikfly_private_app.trim().to_string());
                                                }
                                                if !state.pikfly_private_app.trim().is_empty() && ui.button("Clear").clicked() {
                                                    state.pikfly_private_app.clear();
                                                    action.set_pikfly_private_app = Some(String::new());
                                                }
                                            });
                                            ui.add_space(4.0);
                                            ui.horizontal(|ui| {
                                                ui.add(
                                                    TextEdit::singleline(&mut state.pikfly_excluded_input)
                                                        .hint_text("Hide app from capture (e.g. 1Password, KeePass)...")
                                                        .desired_width(260.0),
                                                );
                                                if ui.button("+ Exclude").clicked() && !state.pikfly_excluded_input.trim().is_empty() {
                                                    let v = std::mem::take(&mut state.pikfly_excluded_input).trim().to_string();
                                                    action.add_pikfly_excluded_app = Some(v);
                                                }
                                            });
                                            if !state.pikfly_excluded_apps.is_empty() {
                                                ui.add_space(4.0);
                                                ui.horizontal_wrapped(|ui| {
                                                    for ex in &state.pikfly_excluded_apps {
                                                        if ui.button(format!("{ex} ×")).on_hover_text("Remove excluded app").clicked() {
                                                            action.remove_pikfly_excluded_app = Some(ex.clone());
                                                        }
                                                    }
                                                });
                                            }

                                            ui.add_space(10.0);
                                            ui.label(egui::RichText::new("Per-App Notes (sent only when that app is active)").font(bold_font(11.5)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.horizontal(|ui| {
                                                ui.add(
                                                    TextEdit::singleline(&mut state.pikfly_note_app_input)
                                                        .hint_text("App (e.g. Mail)")
                                                        .desired_width(110.0),
                                                );
                                                ui.add(
                                                    TextEdit::singleline(&mut state.pikfly_note_text_input)
                                                        .hint_text("Rule (e.g. Sign emails with 'Best, Sam')")
                                                        .desired_width(240.0),
                                                );
                                                if ui.button("+ Add Note").clicked()
                                                    && !state.pikfly_note_app_input.trim().is_empty()
                                                    && !state.pikfly_note_text_input.trim().is_empty()
                                                {
                                                    let a = state.pikfly_note_app_input.trim().to_string();
                                                    let n = std::mem::take(&mut state.pikfly_note_text_input).trim().to_string();
                                                    action.add_pikfly_app_note = Some((a, n));
                                                }
                                            });
                                            for (app_name, notes) in &state.pikfly_app_notes {
                                                for (idx, note) in notes.iter().enumerate() {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(format!("{app_name}:")).font(bold_font(11.0)).color(TEXT_SECONDARY()));
                                                        ui.label(egui::RichText::new(note).font(regular_font(11.0)).color(TEXT_MUTED()));
                                                        if ui.small_button("×").clicked() {
                                                            action.remove_pikfly_app_note = Some((app_name.clone(), idx));
                                                        }
                                                    });
                                                }
                                            }

                                            ui.add_space(8.0);
                                            let mcp_url = format!("{}/api/pikfly/mcp", server_url.trim_end_matches('/'));
                                            ui.label(
                                                egui::RichText::new(format!("MCP endpoint for Claude Code / Cursor / Codex: POST {mcp_url}"))
                                                    .font(mono_font(10.5))
                                                    .color(TEXT_FAINT()),
                                            );
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Coding Permissions", |ui| {
                                            let cur = coding_perms.map(|p| p.access.as_str()).unwrap_or("ask");
                                            ui.label(
                                                egui::RichText::new("Ask before commands and edits, or give coding runs full access inside your projects.")
                                                    .font(regular_font(12.0))
                                                    .color(TEXT_MUTED()),
                                            );
                                            ui.add_space(8.0);
                                            ui.horizontal_wrapped(|ui| {
                                                for (val, lbl, hint) in [
                                                    ("ask", "Ask before edits", "Approve shell commands and file changes step by step."),
                                                    ("full", "Full access", "Run edits and commands inside your project without prompts."),
                                                ] {
                                                    let sel = cur == val;
                                                    if ui
                                                        .add(egui::Button::new(egui::RichText::new(lbl).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() })).fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }))
                                                        .on_hover_text(hint)
                                                        .clicked()
                                                        && !sel
                                                    {
                                                        action.save_coding_perms = Some(val.to_string());
                                                    }
                                                }
                                            });
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Team Profile", |ui| {
                                            ui.add(TextEdit::singleline(&mut state.profile_name).hint_text("Your name / team name").desired_width(280.0));
                                            ui.add_space(4.0);
                                            ui.add(TextEdit::multiline(&mut state.profile_about).hint_text("About you & your goals...").desired_rows(2).desired_width(f32::INFINITY));
                                            ui.add_space(4.0);
                                            ui.add(TextEdit::multiline(&mut state.profile_prefs).hint_text("Global preferences for all agents...").desired_rows(2).desired_width(f32::INFINITY));
                                            ui.add_space(6.0);
                                            if ui.add(egui::Button::new(egui::RichText::new("Save Profile").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                                                action.save_team_profile = Some(TeamProfileData {
                                                    name: state.profile_name.clone(),
                                                    about: state.profile_about.clone(),
                                                    preferences: state.profile_prefs.clone(),
                                                });
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Language & Default Model", |ui| {
                                            ui.horizontal_wrapped(|ui| {
                                                for (code, flag, label) in LANGUAGES {
                                                    let active = language == *code;
                                                    if ui
                                                        .add(egui::Button::new(egui::RichText::new(format!("{flag} {label}")).color(if active { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() })).fill(if active { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }))
                                                        .clicked()
                                                    {
                                                        action.set_language = Some((*code).to_string());
                                                    }
                                                }
                                            });
                                            ui.add_space(10.0);
                                            if let Some(cat) = models {
                                                let connected = cat.connected_providers();
                                                let cur = cat.effective_model().unwrap_or_else(|| "Unset".into());
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new(format!("Default model: {cur}")).font(regular_font(12.0)).color(TEXT_SECONDARY()));
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        if ui.button("Configure Providers →").clicked() {
                                                            state.settings_tab = SettingsSection::ProvidersModels;
                                                        }
                                                    });
                                                });
                                                ui.add_space(4.0);
                                                if connected.is_empty() {
                                                    ui.label(egui::RichText::new("No providers connected yet. Configure an API key or sign in under Providers & Models.").font(regular_font(11.5)).color(TEXT_MUTED()));
                                                } else {
                                                    ui.horizontal_wrapped(|ui| {
                                                        for p in connected {
                                                            for m in p.models.iter().take(6) {
                                                                let sel = cur == m.id;
                                                                if ui
                                                                    .add(
                                                                        egui::Button::new(
                                                                            egui::RichText::new(m.display_label())
                                                                                .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                                                        )
                                                                        .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }),
                                                                    )
                                                                    .clicked()
                                                                {
                                                                    action.save_model = Some((p.id.clone(), m.id.clone()));
                                                                }
                                                            }
                                                        }
                                                    });
                                                }
                                            }
                                        });
                                    }
                                    SettingsSection::ProvidersModels => {
                                        show_providers_models_section(ui, state, models, app_logos, &mut action);
                                    }
                                    SettingsSection::ChiefSafety => {
                                        ui.label(egui::RichText::new("Chief & Safety").font(bold_font(20.0)).color(TEXT_PRIMARY()));
                                        ui.add_space(12.0);
                                        if let Some(ch) = chief {
                                            settings_section(ui, "Safety Preset", |ui| {
                                                let mut adv = ch.settings.advisor_enabled;
                                                ui.horizontal_wrapped(|ui| {
                                                    for preset in ["careful", "balanced", "autonomous"] {
                                                        let sel = ch.settings.preset == preset;
                                                        if ui
                                                            .add(egui::Button::new(egui::RichText::new(preset).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() })).fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }))
                                                            .clicked()
                                                        {
                                                            action.save_chief_settings = Some((preset.to_string(), adv));
                                                        }
                                                    }
                                                });
                                                if ui.checkbox(&mut adv, "Enable Chief Advisor review").changed() {
                                                    action.save_chief_settings = Some((ch.settings.preset.clone(), adv));
                                                }
                                            });
                                            ui.add_space(12.0);

                                            settings_section(ui, "Answer Rules", |ui| {
                                                ui.horizontal(|ui| {
                                                    ui.add(TextEdit::singleline(&mut state.chief_answer_pattern).hint_text("Question pattern...").desired_width(220.0));
                                                    ui.add(TextEdit::singleline(&mut state.chief_answer_value).hint_text("Default answer...").desired_width(220.0));
                                                    if ui.button("+ Add").clicked() && !state.chief_answer_pattern.trim().is_empty() {
                                                        action.add_chief_answer_rule = Some((state.chief_answer_pattern.clone(), state.chief_answer_value.clone()));
                                                        state.chief_answer_pattern.clear();
                                                        state.chief_answer_value.clear();
                                                    }
                                                });
                                                for r in &ch.settings.answer_rules {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(format!("{} -> {}", r.pattern, r.answer)).font(mono_font(11.5)).color(TEXT_SECONDARY()));
                                                        if ui.button("Delete").clicked() {
                                                            action.delete_chief_answer_rule = Some(r.id.clone());
                                                        }
                                                    });
                                                }
                                            });
                                            ui.add_space(12.0);

                                            settings_section(ui, "Allowed Command Prefixes", |ui| {
                                                ui.horizontal(|ui| {
                                                    ui.add(TextEdit::singleline(&mut state.chief_cmd_prefix).hint_text("e.g. cargo test").desired_width(260.0));
                                                    if ui.button("+ Add").clicked() && !state.chief_cmd_prefix.trim().is_empty() {
                                                        action.add_chief_cmd_rule = Some(state.chief_cmd_prefix.clone());
                                                        state.chief_cmd_prefix.clear();
                                                    }
                                                });
                                                for r in &ch.settings.command_rules {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(&r.prefix).font(mono_font(11.5)).color(TEXT_SECONDARY()));
                                                        if ui.button("Delete").clicked() {
                                                            action.delete_chief_cmd_rule = Some(r.id.clone());
                                                        }
                                                    });
                                                }
                                            });
                                            ui.add_space(12.0);

                                            settings_section(ui, "Recent Chief Decisions", |ui| {
                                                if chief_decisions.is_empty() {
                                                    ui.label(egui::RichText::new("No automated decisions logged.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                                } else {
                                                    for d in chief_decisions.iter().take(20) {
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(format!("[{}] {}", d.decision.action, d.summary)).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                                            if d.revoked_at.is_none() && ui.button("Revoke").clicked() {
                                                                action.revoke_chief_decision = Some(d.id.clone());
                                                            }
                                                        });
                                                    }
                                                }
                                            });
                                        } else {
                                            empty_card(ui, "Connect to a server to configure Chief & Safety rules.");
                                            if ui.button("Load Settings").clicked() {
                                                action.load_settings_console = true;
                                            }
                                        }
                                    }
                                    SettingsSection::PersonalVault => {
                                        let va = show_vault_section(
                                            ui,
                                            ctx,
                                            &mut state.vault,
                                            vault,
                                            app_logos,
                                        );
                                        action.fetch_logo_urls.extend(va.fetch_logo_urls.clone());
                                        action.vault_action = va;
                                    }
                                    SettingsSection::ConnectionsApps => {
                                        let ca = show_connections_section(
                                            ui,
                                            ctx,
                                            &mut state.connections,
                                            agents,
                                            apps,
                                            custom_conns,
                                            app_logos,
                                        );
                                        action.fetch_logo_urls.extend(ca.fetch_logo_urls.clone());
                                        action.connections_action = ca;
                                    }
                                    SettingsSection::SkillsMcp => {
                                        ui.label(egui::RichText::new("Skills, Learning & MCP").font(bold_font(20.0)).color(TEXT_PRIMARY()));
                                        ui.add_space(12.0);

                                        settings_section(ui, "Pending Learned Skills", |ui| {
                                            if let Some(l) = learning {
                                                ui.label(egui::RichText::new(format!("Learning mode: {}", l.mode)).font(mono_font(11.0)).color(TEXT_MUTED()));
                                            }
                                            if pending_skills.is_empty() {
                                                ui.label(egui::RichText::new("No pending skill proposals.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            } else {
                                                for ps in pending_skills {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(format!("{} (from {}): {}", ps.name, ps.agent_name, ps.description)).font(regular_font(12.0)).color(TEXT_PRIMARY()));
                                                        if ui.button("Approve").clicked() {
                                                            action.resolve_pending_skill = Some((ps.id.clone(), true));
                                                        }
                                                        if ui.button("Reject").clicked() {
                                                            action.resolve_pending_skill = Some((ps.id.clone(), false));
                                                        }
                                                    });
                                                }
                                            }
                                        });
                                        ui.add_space(12.0);

                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new("Workspace Skills").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                                            ui.label(egui::RichText::new(format!("{}", skills.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                                        });
                                        ui.add_space(8.0);
                                        egui::Frame::NONE
                                            .fill(BG_CARD())
                                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                            .corner_radius(CornerRadius::same(12))
                                            .inner_margin(egui::Margin::same(12))
                                            .show(ui, |ui| {
                                                ui.horizontal(|ui| {
                                                    ui.add(TextEdit::singleline(&mut state.skill_name).hint_text("Skill name").desired_width(160.0));
                                                    ui.add(TextEdit::singleline(&mut state.skill_desc).hint_text("Short description").desired_width(240.0));
                                                });
                                                ui.add_space(4.0);
                                                ui.add(TextEdit::multiline(&mut state.skill_instructions).hint_text("Instructions...").desired_rows(2).desired_width(f32::INFINITY));
                                                ui.add_space(4.0);
                                                if ui.button("+ Save Skill").clicked() && !state.skill_name.trim().is_empty() {
                                                    action.save_skill = Some((state.skill_name.clone(), state.skill_desc.clone(), state.skill_instructions.clone()));
                                                    state.skill_name.clear();
                                                    state.skill_desc.clear();
                                                    state.skill_instructions.clear();
                                                }
                                            });
                                        ui.add_space(10.0);
                                        let skill_refs: Vec<&SkillItem> = skills.iter().collect();
                                        render_skill_cards_grid(ui, &skill_refs, "No skills configured on this workspace.", &mut action);
                                        ui.add_space(12.0);
                                        settings_section(ui, "MCP Servers", |ui| {
                                            ui.horizontal(|ui| {
                                                ui.add(TextEdit::singleline(&mut state.mcp_name).hint_text("Name").desired_width(120.0));
                                                ui.add(TextEdit::singleline(&mut state.mcp_cmd).hint_text("Command (npx/python)").desired_width(180.0));
                                                ui.add(TextEdit::singleline(&mut state.mcp_args).hint_text("Args (space-sep)").desired_width(180.0));
                                                if ui.button("+ Add").clicked() && !state.mcp_name.trim().is_empty() {
                                                    let args = state.mcp_args.split_whitespace().map(String::from).collect();
                                                    action.add_mcp_server = Some((state.mcp_name.clone(), state.mcp_cmd.clone(), args));
                                                    state.mcp_name.clear();
                                                    state.mcp_cmd.clear();
                                                    state.mcp_args.clear();
                                                }
                                            });
                                            if let Some(m) = mcp {
                                                for srv in &m.servers {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(format!("{} ({} {})", srv.name, srv.command, srv.args.join(" "))).font(mono_font(11.0)).color(TEXT_SECONDARY()));
                                                        if ui.button("Remove").clicked() {
                                                            action.delete_mcp_server = Some(srv.name.clone());
                                                        }
                                                    });
                                                }
                                            }
                                        });
                                    }
                                    SettingsSection::LocalLinkHost => {
                                        ui.label(egui::RichText::new("Local Link & Host Desktop").font(bold_font(20.0)).color(TEXT_PRIMARY()));
                                        ui.label(egui::RichText::new("Connect this PC or another computer to your Cloud Agent. You only need the Pikpam app on each PC — no extra server install is required.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                        ui.add_space(12.0);

                                        // Card 1: This PC (one-click link in Cloud mode + clear 3-step setup).
                                        settings_section(ui, "This PC", |ui| {
                                            if let Some(ll) = local_link {
                                                let cl = &ll.client;
                                                let is_cloud = server_mode == "cloud";
                                                if cl.configured {
                                                    let status_text = if cl.connected { "Connected" } else { "Connecting…" };
                                                    let status_col = if cl.connected { ACCENT_GREEN() } else { ACCENT_AMBER() };
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(&cl.device_name).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                                                        ui.label(egui::RichText::new(format!("· {status_text}")).font(medium_font(12.0)).color(status_col));
                                                        if let Some(url) = cl.cloud_url.as_deref().filter(|s| !s.is_empty()) {
                                                            ui.label(egui::RichText::new(format!("· {url}")).font(regular_font(11.0)).color(TEXT_FAINT()));
                                                        }
                                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                            if ui.add(egui::Button::new("Disconnect")).clicked() {
                                                                action.local_link_disconnect = true;
                                                            }
                                                        });
                                                    });
                                                    if let Some(err) = cl.last_error.as_deref().filter(|s| !s.trim().is_empty()) {
                                                        ui.add_space(4.0);
                                                        ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
                                                    }

                                                    ui.add_space(10.0);
                                                    let step1_col = if cl.connected { ACCENT_GREEN() } else { ACCENT_AMBER() };
                                                    let step2_col = if cl.policy.allowed_folders.is_empty() { TEXT_MUTED() } else { ACCENT_GREEN() };
                                                    ui.label(egui::RichText::new(format!("{} 1. Linked to Cloud Agent", if cl.connected { "✓" } else { "…" })).font(medium_font(11.5)).color(step1_col));
                                                    ui.label(egui::RichText::new(format!("{} 2. Share at least one folder ({} shared)", if cl.policy.allowed_folders.is_empty() { "○" } else { "✓" }, cl.policy.allowed_folders.len())).font(medium_font(11.5)).color(step2_col));
                                                    ui.label(egui::RichText::new("✓ 3. Choose what agents are allowed to do").font(medium_font(11.5)).color(TEXT_SECONDARY()));

                                                    ui.add_space(10.0);
                                                    ui.label(egui::RichText::new("SHARED FOLDERS").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                    if cl.policy.allowed_folders.is_empty() {
                                                        ui.label(egui::RichText::new("No folders shared yet. Click Add Folder… so agents can work with files on this PC.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                    }
                                                    for f in &cl.policy.allowed_folders {
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(f).font(mono_font(11.0)).color(TEXT_SECONDARY()));
                                                            if ui.add(egui::Button::new("Remove")).clicked() {
                                                                action.local_link_remove_folder = Some(f.clone());
                                                            }
                                                        });
                                                    }
                                                    ui.add_space(4.0);
                                                    if ui.add(egui::Button::new("Add Folder…")).clicked() {
                                                        if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                                                            action.local_link_add_folder = Some(folder.to_string_lossy().to_string());
                                                        }
                                                    }

                                                    ui.add_space(10.0);
                                                    ui.label(egui::RichText::new("PERMISSIONS FOR THE CLOUD AGENT").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                    let mut p = cl.policy.clone();
                                                    let mut patch: Option<(&'static str, bool)> = None;
                                                    if ui.checkbox(&mut p.allow_read_files, "Read files in shared folders").changed() { patch = Some(("allowReadFiles", p.allow_read_files)); }
                                                    if ui.checkbox(&mut p.allow_writes, "Write files in shared folders").changed() { patch = Some(("allowWrites", p.allow_writes)); }
                                                    if ui.checkbox(&mut p.allow_commands, "Run local shell commands").changed() { patch = Some(("allowCommands", p.allow_commands)); }
                                                    if ui.checkbox(&mut p.allow_open_url, "Open web links on this PC").changed() { patch = Some(("allowOpenUrl", p.allow_open_url)); }
                                                    if ui.checkbox(&mut p.allow_agent_chat, "Talk to local agents").changed() { patch = Some(("allowAgentChat", p.allow_agent_chat)); }
                                                    if ui.checkbox(&mut p.allow_screen_control, "Full screen, mouse and keyboard control").changed() { patch = Some(("allowScreenControl", p.allow_screen_control)); }
                                                    if let Some(p) = patch { action.local_link_policy_patch = Some(p); }
                                                } else if is_cloud {
                                                    ui.label(egui::RichText::new("Link this computer directly to your Cloud Agent in one click. No pair code needed.").font(regular_font(12.0)).color(TEXT_SECONDARY()));
                                                    ui.add_space(8.0);
                                                    ui.horizontal(|ui| {
                                                        ui.add(TextEdit::singleline(&mut state.local_link_device_name).hint_text("Optional PC name (e.g. Work Laptop)").desired_width(240.0));
                                                        if ui.add(egui::Button::new(egui::RichText::new("Link this PC").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(8))).clicked() {
                                                            action.local_link_pair_this_pc = true;
                                                        }
                                                    });
                                                } else {
                                                    ui.label(egui::RichText::new("You are currently using a local server on this PC, so agents already have local access here.").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                                    ui.label(egui::RichText::new("To link this PC to a remote Cloud Agent instead, open “Pair another PC” below and paste its link code.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                }
                                            } else {
                                                ui.label(egui::RichText::new("Connect to a server first to manage Local Link.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        // Card 2: All linked PCs visible to the connected server.
                                        settings_section(ui, "Linked PCs", |ui| {
                                            if let Some(ll) = local_link {
                                                if ll.hub.peers.is_empty() {
                                                    ui.label(egui::RichText::new("No PCs are linked yet. Click “Link this PC” above or pair another computer below.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                                }
                                                for p in &ll.hub.peers {
                                                    ui.horizontal(|ui| {
                                                        ui.label(egui::RichText::new(format!("• {}", p.device_name)).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                                                        ui.label(egui::RichText::new(if p.online { "Online" } else { "Offline" }).font(regular_font(11.5)).color(if p.online { ACCENT_GREEN() } else { TEXT_MUTED() }));
                                                        if p.screen_control_supported == Some(true) {
                                                            ui.label(egui::RichText::new("· screen control ready").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                        }
                                                        if p.online && ui.add(egui::Button::new("Test")).clicked() {
                                                            action.local_link_test_peer = Some(p.id.clone());
                                                        }
                                                        if ui.add(egui::Button::new("Revoke")).clicked() {
                                                            action.local_link_revoke_peer = Some(p.id.clone());
                                                        }
                                                    });
                                                    if p.shared_folders.is_empty() {
                                                        ui.label(egui::RichText::new("No shared folders yet on this PC.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                    }
                                                    for f in &p.shared_folders {
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(f).font(mono_font(10.5)).color(TEXT_SECONDARY()));
                                                            if ui.add(egui::Button::new("Add as Project")).on_hover_text("Add this folder as a project in Coding Agent").clicked() {
                                                                action.local_link_add_project = Some((p.id.clone(), f.clone()));
                                                            }
                                                        });
                                                    }
                                                }
                                            } else {
                                                ui.label(egui::RichText::new("Connect to a server to view linked PCs.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        // Card 3: Pair another PC (collapsible so the main flow stays clean).
                                        settings_section(ui, "Pair another PC", |ui| {
                                            let toggle_lbl = if state.local_link_other_pc_open { "Hide pairing options" } else { "Show pairing code & manual link options" };
                                            if ui.add(egui::Button::new(toggle_lbl)).clicked() {
                                                state.local_link_other_pc_open = !state.local_link_other_pc_open;
                                            }
                                            if state.local_link_other_pc_open {
                                                ui.add_space(10.0);
                                                ui.label(egui::RichText::new("On the other PC, install only the Pikpam desktop app (not the full server), open Settings → Local Link, and paste the link code below.").font(regular_font(11.2)).color(TEXT_MUTED()));
                                                ui.add_space(8.0);

                                                ui.label(egui::RichText::new("A. GENERATE A CODE FOR ANOTHER PC").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                if local_link.is_some() {
                                                    if ui.add(egui::Button::new(egui::RichText::new("Generate Pair Code").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                                                        action.generate_pair_code = true;
                                                    }
                                                    if let Some(pc) = pair_code {
                                                        ui.add_space(4.0);
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(format!("Pair code: {}", pc.code)).font(mono_font(13.0)).color(ACCENT_GREEN()));
                                                            if ui.small_button("Copy").clicked() {
                                                                ctx.copy_text(pc.code.clone());
                                                            }
                                                        });
                                                        ui.horizontal(|ui| {
                                                            ui.add(egui::Label::new(egui::RichText::new(format!("Link code: {}", pc.bundle)).font(mono_font(10.0)).color(TEXT_MUTED())).wrap());
                                                            if ui.small_button("Copy link").clicked() {
                                                                ctx.copy_text(pc.bundle.clone());
                                                            }
                                                        });
                                                    }
                                                } else {
                                                    ui.label(egui::RichText::new("Connect to a server first to generate a pair code.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                }

                                                ui.add_space(10.0);
                                                ui.label(egui::RichText::new("B. PASTE A CODE FROM ANOTHER CLOUD AGENT").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                ui.add(TextEdit::singleline(&mut state.local_link_connect_input).hint_text("Paste gitu-link://… or Cloud URL").desired_width(f32::INFINITY));
                                                ui.add(TextEdit::singleline(&mut state.local_link_code_input).hint_text("Pair code (only if using a plain Cloud URL)").desired_width(f32::INFINITY));
                                                ui.add(TextEdit::singleline(&mut state.local_link_device_name).hint_text("PC name (optional)").desired_width(f32::INFINITY));
                                                ui.add_space(4.0);
                                                let can_connect = !state.local_link_connect_input.trim().is_empty();
                                                if ui.add_enabled(can_connect, egui::Button::new("Connect with code")).clicked() {
                                                    action.local_link_connect = Some((
                                                        state.local_link_connect_input.trim().to_string(),
                                                        state.local_link_code_input.trim().to_string(),
                                                        state.local_link_device_name.trim().to_string(),
                                                    ));
                                                    state.local_link_connect_input.clear();
                                                    state.local_link_code_input.clear();
                                                }
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Host Desktop Control", |ui| {
                                            if let Some(hd) = host_desktop {
                                                let mut en = hd.enabled;
                                                let mut live = hd.auto_open_live_bar;
                                                let mut yield_m = hd.mouse_yield;
                                                let changed = ui.checkbox(&mut en, "Enable Host Desktop control").changed()
                                                    | ui.checkbox(&mut live, "Auto-open live control bar").changed()
                                                    | ui.checkbox(&mut yield_m, "Yield immediately on mouse movement").changed();
                                                if changed {
                                                    action.save_host_desktop = Some((en, live, yield_m));
                                                }
                                            } else {
                                                ui.label(egui::RichText::new("Host desktop settings load when connected.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "About Pikpam for Windows", |ui| {
                                            ui.label(egui::RichText::new("Pikpam Native Windows App v0.1.0 (Pure Rust · egui/eframe wgpu)").font(regular_font(12.5)).color(TEXT_SECONDARY()));
                                            ui.label(egui::RichText::new("Zero WebView overhead · Real Agent Gitu characters · DPAPI session vault · System tray").font(regular_font(11.5)).color(TEXT_FAINT()));
                                        });
                                    }
                                }
                                ui.add_space(28.0);
                            });
                        });
                    });
            });
        });

    action
}

fn settings_section(ui: &mut egui::Ui, title: &str, body: impl FnOnce(&mut egui::Ui)) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(16))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(egui::RichText::new(title).font(bold_font(14.0)).color(TEXT_PRIMARY()));
            ui.add_space(8.0);
            body(ui);
        });
}

fn metric_card(ui: &mut egui::Ui, label: &str, value: &str, color: Color32) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(16))
        .show(ui, |ui| {
            ui.set_min_width(156.0);
            ui.label(egui::RichText::new(label.to_uppercase()).font(bold_font(9.5)).color(TEXT_MUTED()));
            ui.add_space(4.0);
            ui.label(egui::RichText::new(value).font(bold_font(22.0)).color(color));
        });
}

fn empty_card(ui: &mut egui::Ui, text: &str) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(18))
        .show(ui, |ui| {
            ui.label(egui::RichText::new(text).font(regular_font(12.5)).color(TEXT_MUTED()));
        });
}

fn provider_category_subtitle(p: &crate::models::ModelProviderInfo) -> String {
    if p.pi_native_subscription {
        "Built-in subscription · no CLI download".to_string()
    } else if p.auth == "cli-harness" {
        format!("CLI harness · {}", p.cli_command.as_deref().unwrap_or("cli"))
    } else if p.auth == "antigravity-subscription" {
        "Google Antigravity · agy CLI".to_string()
    } else if p.custom {
        if p.base_url.is_empty() {
            "Custom OpenAI-compatible endpoint".to_string()
        } else {
            p.base_url.clone()
        }
    } else if let Some(env_var) = p.primary_env_var() {
        format!("API key · {env_var}")
    } else {
        p.id.clone()
    }
}

#[allow(clippy::too_many_arguments)]
fn paint_model_select_chip(
    ui: &mut egui::Ui,
    app_logos: &mut AppLogoCache,
    brand_id: &str,
    icon_url: &str,
    label: &str,
    selected: bool,
    fetch_queue: &mut Vec<String>,
) -> bool {
    let disp: String = if label.chars().count() > 26 {
        format!("{}…", label.chars().take(25).collect::<String>())
    } else {
        label.to_string()
    };
    let text_w = disp.chars().count() as f32 * 6.2;
    let check_extra = if selected { 16.0 } else { 0.0 };
    let chip_w = (text_w + 34.0 + check_extra).clamp(84.0, 232.0);
    let (rect, resp) = ui.allocate_exact_size(vec2(chip_w, 28.0), Sense::click());
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    let (fill, stroke_col, fg) = if selected {
        (ACCENT_WHITE_BTN(), ACCENT_WHITE_BTN(), ACCENT_WHITE_BTN_TEXT())
    } else if resp.hovered() {
        (BG_ELEVATED(), BORDER_STRONG(), TEXT_PRIMARY())
    } else {
        (BG_INPUT(), BORDER_HAIRLINE(), TEXT_SECONDARY())
    };
    ui.painter().rect_filled(rect, CornerRadius::same(14), fill);
    ui.painter().rect_stroke(rect, CornerRadius::same(14), Stroke::new(1.0, stroke_col), StrokeKind::Inside);

    let icon_rect = Rect::from_center_size(pos2(rect.min.x + 14.0, rect.center().y), vec2(16.0, 16.0));
    app_logos.paint_model_brand_icon(ui.painter(), icon_rect, brand_id, icon_url, fetch_queue);

    ui.painter().text(
        pos2(rect.min.x + 27.0, rect.center().y),
        Align2::LEFT_CENTER,
        &disp,
        if selected { bold_font(11.2) } else { medium_font(11.2) },
        fg,
    );
    if selected {
        paint_check(ui.painter(), pos2(rect.max.x - 11.0, rect.center().y), 9.5, fg);
    }
    resp.clicked()
}

fn show_providers_models_section(
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    models: Option<&ModelsCatalogResponse>,
    app_logos: &mut AppLogoCache,
    action: &mut SecondaryAction,
) {
    // 1. Clean CueDesign Header Row
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Providers & Models").font(bold_font(21.0)).color(TEXT_PRIMARY()));
                if let Some(cat) = models {
                    let connected_n = cat.providers.iter().filter(|p| p.is_connected()).count();
                    let total_models: usize = cat
                        .providers
                        .iter()
                        .filter(|p| p.is_connected())
                        .map(|p| p.models.len())
                        .sum();
                    ui.add_space(4.0);
                    paint_status_pill(
                        ui,
                        &format!("{connected_n} connected · {total_models} models"),
                        if connected_n > 0 { ACCENT_GREEN() } else { ACCENT_AMBER() },
                    );
                }
            });
            ui.label(
                egui::RichText::new("Built-in OAuth subscriptions, local CLI harnesses, and API keys — every model shows its true brand icon.")
                    .font(regular_font(12.0))
                    .color(TEXT_MUTED()),
            );
        });
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(if state.custom_prov_open { "Close Custom" } else { "+ Custom" })
                            .font(medium_font(11.5))
                            .color(ACCENT_WHITE_BTN_TEXT()),
                    )
                    .fill(ACCENT_WHITE_BTN())
                    .corner_radius(CornerRadius::same(16))
                    .min_size(vec2(88.0, 30.0)),
                )
                .clicked()
            {
                state.custom_prov_open = !state.custom_prov_open;
                if state.custom_prov_tool_mode.is_empty() {
                    state.custom_prov_tool_mode = "auto".to_string();
                }
            }
            ui.add_space(6.0);
            if ui
                .add(
                    egui::Button::new(egui::RichText::new("Refresh").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(16))
                        .min_size(vec2(76.0, 30.0)),
                )
                .clicked()
            {
                action.refresh_models = true;
            }
        });
    });

    ui.add_space(14.0);

    let Some(cat) = models else {
        empty_card(ui, "Connect to a local or cloud Agent Gitu server to configure model providers.");
        return;
    };

    // 2. CueDesign Hero Card: Active Default Model (AgentBudget-inspired elevated card)
    let connected = cat.connected_providers();
    let cur_prov = cat.effective_provider().unwrap_or_default();
    let cur_model = cat.effective_model().unwrap_or_default();
    let active_prov_obj = cat.providers.iter().find(|p| p.id == cur_prov);
    let active_model_obj = active_prov_obj.and_then(|p| p.models.iter().find(|m| m.id == cur_model));

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(16))
        .inner_margin(egui::Margin::same(16))
        .show(ui, |ui| {
            ui.set_width((ui.available_width() - 32.0).max(240.0));
            ui.horizontal(|ui| {
                let (hero_icon_r, _) = ui.allocate_exact_size(vec2(40.0, 40.0), Sense::hover());
                if !cur_model.is_empty() {
                    let (bid, iurl) = cat.resolve_model_brand(Some(&cur_prov), &cur_model);
                    app_logos.paint_model_brand_icon(ui.painter(), hero_icon_r, &bid, &iurl, &mut action.fetch_logo_urls);
                } else {
                    app_logos.paint_model_brand_icon(ui.painter(), hero_icon_r, "pikrouter", "/api/model-icons/provider/pikrouter.svg", &mut action.fetch_logo_urls);
                }
                ui.add_space(10.0);
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new("ACTIVE DEFAULT MODEL").font(bold_font(9.5)).color(TEXT_FAINT()));
                    let title = active_model_obj
                        .map(|m| m.display_label())
                        .filter(|s| !s.is_empty())
                        .or_else(|| (!cur_model.is_empty()).then(|| cur_model.clone()))
                        .unwrap_or_else(|| "No model selected".to_string());
                    ui.label(egui::RichText::new(title).font(bold_font(16.0)).color(TEXT_PRIMARY()));
                    if let Some(p) = active_prov_obj {
                        ui.horizontal(|ui| {
                            let (pr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                            let pb = p.resolved_brand_id();
                            let pi = p.resolved_icon_url();
                            app_logos.paint_model_brand_icon(ui.painter(), pr, &pb, &pi, &mut action.fetch_logo_urls);
                            ui.label(egui::RichText::new(&p.label).font(regular_font(11.5)).color(TEXT_MUTED()));
                            if active_model_obj.is_some_and(|m| m.vision) {
                                ui.label(egui::RichText::new("· Vision").font(medium_font(10.5)).color(ACCENT_BLUE()));
                            }
                        });
                    }
                });
            });

            if !connected.is_empty() {
                ui.add_space(12.0);
                let (hr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(hr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);
                ui.label(egui::RichText::new("QUICK SWITCH").font(bold_font(9.0)).color(TEXT_FAINT()));
                ui.add_space(6.0);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
                    for p in &connected {
                        for m in p.models.iter().take(4) {
                            let is_sel = cur_prov == p.id && cur_model == m.id;
                            let bid = m.resolved_brand_id(&p.id);
                            let iurl = m.resolved_icon_url(&p.id);
                            if paint_model_select_chip(
                                ui,
                                app_logos,
                                &bid,
                                &iurl,
                                &m.display_label(),
                                is_sel,
                                &mut action.fetch_logo_urls,
                            ) {
                                action.save_model = Some((p.id.clone(), m.id.clone()));
                            }
                        }
                    }
                });
            }
        });

    ui.add_space(14.0);

    // 3. Collapsible CueDesign SiteFill-style Custom Provider Card
    if state.custom_prov_open {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 110)))
            .corner_radius(CornerRadius::same(16))
            .inner_margin(egui::Margin::same(16))
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new("Add Custom OpenAI-Compatible Provider").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                        ui.label(
                            egui::RichText::new("Connect Ollama, vLLM, LiteLLM, Azure, or any OpenAI-compatible gateway.")
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                        );
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        paint_close(ui.painter(), xr.center(), 10.0, TEXT_MUTED());
                        if xresp.clicked() {
                            state.custom_prov_open = false;
                        }
                    });
                });
                ui.add_space(10.0);
                ui.horizontal_wrapped(|ui| {
                    ui.add(TextEdit::singleline(&mut state.custom_prov_id).hint_text("ID (e.g. custom-ollama)").desired_width(180.0));
                    ui.add(TextEdit::singleline(&mut state.custom_prov_label).hint_text("Display label").desired_width(180.0));
                    ui.add(TextEdit::singleline(&mut state.custom_prov_model).hint_text("Default model ID").desired_width(200.0));
                });
                ui.add_space(6.0);
                ui.horizontal_wrapped(|ui| {
                    ui.add(TextEdit::singleline(&mut state.custom_prov_base_url).hint_text("Base URL (https://... or http://localhost:11434/v1)").desired_width(350.0));
                    ui.add(TextEdit::singleline(&mut state.custom_prov_env_var).hint_text("Key var (HERMES_CUSTOM_...)").desired_width(210.0));
                });
                ui.add_space(8.0);
                ui.horizontal_wrapped(|ui| {
                    ui.add(
                        TextEdit::singleline(&mut state.custom_prov_api_key)
                            .password(true)
                            .hint_text("API key (saved immediately)")
                            .desired_width(280.0),
                    );
                    egui::ComboBox::from_id_salt("custom_prov_tool_mode")
                        .selected_text(format!(
                            "Tools: {}",
                            if state.custom_prov_tool_mode.is_empty() { "auto" } else { state.custom_prov_tool_mode.as_str() }
                        ))
                        .show_ui(ui, |ui| {
                            for mode in ["auto", "native", "structured_text", "text"] {
                                if ui.selectable_label(state.custom_prov_tool_mode == mode, mode).clicked() {
                                    state.custom_prov_tool_mode = mode.to_string();
                                }
                            }
                        });
                    let can_add = !state.custom_prov_id.trim().is_empty()
                        && !state.custom_prov_base_url.trim().is_empty()
                        && !state.custom_prov_model.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_add,
                            egui::Button::new(
                                egui::RichText::new("Save Provider")
                                    .font(bold_font(11.5))
                                    .color(if can_add { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                            )
                            .fill(if can_add { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(16))
                            .min_size(vec2(106.0, 30.0)),
                        )
                        .clicked()
                    {
                        let mut id = state.custom_prov_id.trim().to_ascii_lowercase();
                        if !id.starts_with("custom-") {
                            id = format!("custom-{id}");
                        }
                        let label = if state.custom_prov_label.trim().is_empty() {
                            id.clone()
                        } else {
                            state.custom_prov_label.trim().to_string()
                        };
                        let mut env_var = state.custom_prov_env_var.trim().to_ascii_uppercase();
                        if env_var.is_empty() {
                            let suffix: String = id
                                .trim_start_matches("custom-")
                                .chars()
                                .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' })
                                .collect();
                            env_var = format!("HERMES_CUSTOM_{suffix}");
                        } else if !env_var.starts_with("HERMES_CUSTOM_") {
                            env_var = format!("HERMES_CUSTOM_{env_var}");
                        }
                        action.save_custom_provider = Some((
                            id,
                            label,
                            state.custom_prov_base_url.trim().to_string(),
                            state.custom_prov_model.trim().to_string(),
                            env_var,
                            state.custom_prov_api_key.trim().to_string(),
                            if state.custom_prov_tool_mode.is_empty() {
                                "auto".to_string()
                            } else {
                                state.custom_prov_tool_mode.clone()
                            },
                        ));
                        state.custom_prov_id.clear();
                        state.custom_prov_label.clear();
                        state.custom_prov_base_url.clear();
                        state.custom_prov_model.clear();
                        state.custom_prov_env_var.clear();
                        state.custom_prov_api_key.clear();
                        state.custom_prov_open = false;
                    }
                });
            });
        ui.add_space(14.0);
    }

    // 4. CueDesign Magnetic Pill Filter Bar + Inline Search Pill
    let active_tab = if state.provider_filter_tab.is_empty() {
        "all".to_string()
    } else {
        state.provider_filter_tab.clone()
    };
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
        for (tab_id, tab_lbl) in [
            ("all", "All"),
            ("connected", "Connected"),
            ("subscriptions", "Subscriptions"),
            ("cli", "CLI Harnesses"),
            ("apikeys", "API Keys"),
        ] {
            let sel = active_tab == tab_id;
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(tab_lbl)
                            .font(if sel { bold_font(11.5) } else { medium_font(11.5) })
                            .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                    )
                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_CARD() })
                    .stroke(Stroke::new(1.0, if sel { ACCENT_WHITE_BTN() } else { BORDER_HAIRLINE() }))
                    .corner_radius(CornerRadius::same(16))
                    .min_size(vec2(0.0, 28.0)),
                )
                .clicked()
            {
                state.provider_filter_tab = tab_id.to_string();
            }
        }
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(16))
                .inner_margin(egui::Margin::symmetric(10, 5))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        let (sr, _) = ui.allocate_exact_size(vec2(13.0, 13.0), Sense::hover());
                        paint_search(ui.painter(), sr.center(), 10.5, TEXT_MUTED());
                        ui.add(
                            TextEdit::singleline(&mut state.provider_search)
                                .hint_text(egui::RichText::new("Search providers or models…").color(TEXT_FAINT()))
                                .frame(false)
                                .desired_width(185.0),
                        );
                        if !state.provider_search.is_empty() {
                            let (xr, xresp) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::click());
                            paint_close(ui.painter(), xr.center(), 8.0, TEXT_MUTED());
                            if xresp.clicked() {
                                state.provider_search.clear();
                            }
                        }
                    });
                });
        });
    });

    ui.add_space(12.0);

    // 5. Filter & sort providers (connected first, then built-in subs, CLI harnesses, API keys, custom)
    let q = state.provider_search.trim().to_ascii_lowercase();
    let mut filtered: Vec<&crate::models::ModelProviderInfo> = cat
        .providers
        .iter()
        .filter(|p| {
            let tab_ok = match active_tab.as_str() {
                "connected" => p.is_connected(),
                "subscriptions" => p.pi_native_subscription || p.auth == "antigravity-subscription",
                "cli" => p.auth == "cli-harness",
                "apikeys" => !p.is_subscription(),
                _ => true,
            };
            if !tab_ok {
                return false;
            }
            if q.is_empty() {
                return true;
            }
            p.label.to_ascii_lowercase().contains(&q)
                || p.id.to_ascii_lowercase().contains(&q)
                || p.resolved_brand_id().contains(&q)
                || p.models.iter().any(|m| {
                    m.id.to_ascii_lowercase().contains(&q)
                        || m.display_label().to_ascii_lowercase().contains(&q)
                        || m.resolved_brand_id(&p.id).contains(&q)
                })
        })
        .collect();
    filtered.sort_by_key(|p| {
        let tier = if p.is_connected() {
            0
        } else if p.pi_native_subscription {
            1
        } else if p.auth == "cli-harness" || p.cli_installable {
            2
        } else if !p.custom {
            3
        } else {
            4
        };
        (tier, p.custom)
    });

    if filtered.is_empty() {
        empty_card(ui, "No providers or models match this filter.");
        return;
    }

    // 6. Responsive 2-Column CueDesign Bento Card Grid
    let avail_w = ui.available_width().max(280.0);
    let gap = 12.0_f32;
    let cols = if avail_w >= 760.0 { 2 } else { 1 };
    let card_w = (avail_w - gap * (cols - 1) as f32) / cols as f32;

    for row in filtered.chunks(cols) {
        ui.horizontal_top(|ui| {
            ui.spacing_mut().item_spacing.x = gap;
            for p in row {
                render_provider_bento_card(
                    ui,
                    state,
                    p,
                    &cur_prov,
                    &cur_model,
                    &q,
                    card_w,
                    app_logos,
                    action,
                );
            }
        });
        ui.add_space(gap);
    }
}

#[allow(clippy::too_many_arguments)]
fn render_provider_bento_card(
    ui: &mut egui::Ui,
    state: &mut SecondaryViewState,
    p: &crate::models::ModelProviderInfo,
    cur_prov: &str,
    cur_model: &str,
    search_q: &str,
    card_w: f32,
    app_logos: &mut AppLogoCache,
    action: &mut SecondaryAction,
) {
    let is_conn = p.is_connected();
    let has_pending_oauth = state.provider_oauth_pending.contains_key(&p.id);
    let border_col = if has_pending_oauth {
        with_alpha(ACCENT_BLUE(), 145)
    } else if is_conn {
        with_alpha(ACCENT_GREEN(), 76)
    } else {
        BORDER_SUBTLE()
    };
    let inner_w = (card_w - 28.0).max(200.0);

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, border_col))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(egui::Margin::same(14))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.vertical(|ui| {
                // Card Header: 36px true provider icon well + name/subtitle + status pill
                ui.horizontal(|ui| {
                    let (icon_r, _) = ui.allocate_exact_size(vec2(36.0, 36.0), Sense::hover());
                    let p_brand = p.resolved_brand_id();
                    let p_icon = p.resolved_icon_url();
                    app_logos.paint_model_brand_icon(ui.painter(), icon_r, &p_brand, &p_icon, &mut action.fetch_logo_urls);
                    ui.add_space(8.0);
                    ui.vertical(|ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(&p.label).font(bold_font(13.2)).color(TEXT_PRIMARY()));
                            if p.custom {
                                paint_status_pill(ui, "Custom", ACCENT_BLUE());
                            }
                        });
                        ui.label(
                            egui::RichText::new(provider_category_subtitle(p))
                                .font(regular_font(11.0))
                                .color(TEXT_MUTED()),
                        );
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Min), |ui| {
                        ui.vertical(|ui| {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if is_conn {
                                    let badge = match p.plan_type.as_deref().filter(|s| !s.is_empty()) {
                                        Some(plan) => format!("Connected · {plan}"),
                                        None if p.auth == "cli-harness" => "Attached".to_string(),
                                        None if p.signed_in => "Signed in".to_string(),
                                        None => "Connected".to_string(),
                                    };
                                    paint_status_pill(ui, &badge, ACCENT_GREEN());
                                } else if p.auth == "cli-harness" && p.available {
                                    paint_status_pill(ui, "Sign in required", ACCENT_AMBER());
                                } else if p.cli_installable && !p.available {
                                    paint_status_pill(ui, "Not installed", TEXT_MUTED());
                                } else {
                                    paint_status_pill(ui, "Not connected", TEXT_MUTED());
                                }
                            });
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let count_txt = if p.live && !p.models.is_empty() {
                                    format!("{} models · live", p.models.len())
                                } else {
                                    format!("{} models", p.models.len())
                                };
                                ui.label(egui::RichText::new(count_txt).font(mono_font(10.0)).color(TEXT_FAINT()));
                            });
                        });
                    });
                });

                if let Some(err) = p.error.as_deref().filter(|s| !s.trim().is_empty()) {
                    ui.add_space(6.0);
                    ui.add(egui::Label::new(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_AMBER())).wrap());
                }

                // Model pills preview when connected (with TRUE lab icons!)
                if is_conn && !p.models.is_empty() {
                    ui.add_space(10.0);
                    let matching: Vec<_> = p
                        .models
                        .iter()
                        .filter(|m| {
                            search_q.is_empty()
                                || p.label.to_ascii_lowercase().contains(search_q)
                                || p.id.to_ascii_lowercase().contains(search_q)
                                || m.id.to_ascii_lowercase().contains(search_q)
                                || m.display_label().to_ascii_lowercase().contains(search_q)
                                || m.resolved_brand_id(&p.id).contains(search_q)
                        })
                        .collect();
                    let expanded = state.expanded_provider_models.contains(&p.id);
                    let preview_limit = if expanded { matching.len().min(120) } else { 5 };
                    if expanded && matching.len() > 8 {
                        egui::ScrollArea::vertical()
                            .id_salt(("prov_models_scroll", &p.id))
                            .max_height(180.0)
                            .show(ui, |ui| {
                                ui.horizontal_wrapped(|ui| {
                                    ui.spacing_mut().item_spacing = vec2(5.0, 5.0);
                                    for m in matching.iter().take(preview_limit) {
                                        let is_sel = cur_prov == p.id && cur_model == m.id;
                                        let bid = m.resolved_brand_id(&p.id);
                                        let iurl = m.resolved_icon_url(&p.id);
                                        if paint_model_select_chip(
                                            ui,
                                            app_logos,
                                            &bid,
                                            &iurl,
                                            &m.display_label(),
                                            is_sel,
                                            &mut action.fetch_logo_urls,
                                        ) {
                                            action.save_model = Some((p.id.clone(), m.id.clone()));
                                        }
                                    }
                                });
                            });
                    } else {
                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing = vec2(5.0, 5.0);
                            for m in matching.iter().take(preview_limit) {
                                let is_sel = cur_prov == p.id && cur_model == m.id;
                                let bid = m.resolved_brand_id(&p.id);
                                let iurl = m.resolved_icon_url(&p.id);
                                if paint_model_select_chip(
                                    ui,
                                    app_logos,
                                    &bid,
                                    &iurl,
                                    &m.display_label(),
                                    is_sel,
                                    &mut action.fetch_logo_urls,
                                ) {
                                    action.save_model = Some((p.id.clone(), m.id.clone()));
                                }
                            }
                        });
                    }
                    if matching.len() > 5 {
                        ui.add_space(4.0);
                        let toggle_lbl = if expanded {
                            "Show fewer models".to_string()
                        } else {
                            format!("Browse all {} models →", matching.len())
                        };
                        if ui
                            .add(egui::Button::new(egui::RichText::new(toggle_lbl).font(medium_font(10.8)).color(ACCENT_BLUE())).frame(false))
                            .clicked()
                        {
                            if expanded {
                                state.expanded_provider_models.remove(&p.id);
                            } else {
                                state.expanded_provider_models.insert(p.id.clone());
                            }
                        }
                    }
                }

                ui.add_space(10.0);
                let (hr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(hr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);

                // Action Footer (Subscription / CLI Harness / API Key)
                if p.is_subscription() {
                    ui.horizontal_wrapped(|ui| {
                        if p.cli_installable && !p.available {
                            let installing = state.provider_cli_installing.contains(&p.id);
                            let btn_label = if installing {
                                format!("Installing {}…", p.cli_command.as_deref().unwrap_or("CLI"))
                            } else {
                                p.cli_install_label
                                    .clone()
                                    .unwrap_or_else(|| format!("Download & Attach {}", p.cli_command.as_deref().unwrap_or("CLI")))
                            };
                            if ui
                                .add_enabled(
                                    !installing,
                                    egui::Button::new(
                                        egui::RichText::new(btn_label)
                                            .font(bold_font(11.5))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(16))
                                    .min_size(vec2(0.0, 30.0)),
                                )
                                .clicked()
                            {
                                state.provider_cli_installing.insert(p.id.clone());
                                action.install_provider_cli = Some(p.id.clone());
                            }
                        } else if p.auth == "cli-harness" {
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Sign in / Auth CLI")
                                            .font(medium_font(11.2))
                                            .color(TEXT_PRIMARY()),
                                    )
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(16))
                                    .min_size(vec2(0.0, 28.0)),
                                )
                                .clicked()
                            {
                                action.start_provider_oauth = Some(p.id.clone());
                            }
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Refresh models")
                                            .font(medium_font(11.2))
                                            .color(TEXT_SECONDARY()),
                                    )
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(16))
                                    .min_size(vec2(0.0, 28.0)),
                                )
                                .clicked()
                            {
                                action.refresh_models = true;
                            }
                        } else if p.signed_in {
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Sign out").font(medium_font(11.2)).color(ACCENT_RED()))
                                        .fill(BG_ELEVATED())
                                        .corner_radius(CornerRadius::same(16))
                                        .min_size(vec2(0.0, 28.0)),
                                )
                                .clicked()
                            {
                                action.disconnect_provider_auth = Some(p.id.clone());
                            }
                        } else if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new("Sign in")
                                        .font(bold_font(11.5))
                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                )
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(16))
                                .min_size(vec2(88.0, 30.0)),
                            )
                            .clicked()
                        {
                            action.start_provider_oauth = Some(p.id.clone());
                        }
                    });

                    // Inline CueDesign Verification Code & Code Paste Panel (works for EVERY provider)
                    if let Some(pending) = state.provider_oauth_pending.get(&p.id).cloned() {
                        ui.add_space(10.0);
                        egui::Frame::NONE
                            .fill(BG_INPUT())
                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 100)))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::same(12))
                            .show(ui, |ui| {
                                if let Some(inst) = pending.instructions.as_deref().filter(|s| !s.trim().is_empty()) {
                                    ui.add(egui::Label::new(egui::RichText::new(inst).font(regular_font(11.2)).color(TEXT_SECONDARY())).wrap());
                                    ui.add_space(6.0);
                                }
                                if let Some(uc) = pending.user_code.as_deref().filter(|s| !s.trim().is_empty()) {
                                    ui.label(egui::RichText::new("VERIFICATION CODE").font(bold_font(9.2)).color(TEXT_FAINT()));
                                    ui.add_space(4.0);
                                    ui.horizontal_wrapped(|ui| {
                                        egui::Frame::NONE
                                            .fill(BG_ELEVATED())
                                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 140)))
                                            .corner_radius(CornerRadius::same(8))
                                            .inner_margin(egui::Margin::symmetric(12, 6))
                                            .show(ui, |ui| {
                                                ui.label(egui::RichText::new(uc).font(mono_font(17.0)).color(TEXT_PRIMARY()));
                                            });
                                        if ui
                                            .add(
                                                egui::Button::new(egui::RichText::new("Copy Code").font(bold_font(11.2)).color(ACCENT_WHITE_BTN_TEXT()))
                                                    .fill(ACCENT_WHITE_BTN())
                                                    .corner_radius(CornerRadius::same(16))
                                                    .min_size(vec2(0.0, 28.0)),
                                            )
                                            .clicked()
                                        {
                                            ui.ctx().copy_text(uc.to_string());
                                        }
                                        if let Some(url) = pending.auth_url.as_deref() {
                                            if ui
                                                .add(
                                                    egui::Button::new(egui::RichText::new("Open Sign-in").font(medium_font(11.2)).color(TEXT_PRIMARY()))
                                                        .fill(BG_ELEVATED())
                                                        .corner_radius(CornerRadius::same(16))
                                                        .min_size(vec2(0.0, 28.0)),
                                                )
                                                .clicked()
                                            {
                                                open_url(url);
                                            }
                                        }
                                    });
                                    ui.add_space(4.0);
                                    ui.label(
                                        egui::RichText::new("Waiting for browser confirmation… Settings updates automatically once approved.")
                                            .font(regular_font(10.5))
                                            .color(TEXT_MUTED()),
                                    );
                                }
                                if pending.needs_code || pending.user_code.is_none() {
                                    ui.add_space(6.0);
                                    let code_buf = state.provider_oauth_code_inputs.entry(p.id.clone()).or_default();
                                    ui.horizontal_wrapped(|ui| {
                                        let te = ui.add(
                                            TextEdit::singleline(code_buf)
                                                .hint_text("Paste authorization code or redirect URL…")
                                                .desired_width((inner_w - 130.0).clamp(150.0, 280.0)),
                                        );
                                        let submit_enter = te.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                                        if (ui
                                            .add(
                                                egui::Button::new(egui::RichText::new("Submit").font(bold_font(11.2)).color(ACCENT_WHITE_BTN_TEXT()))
                                                    .fill(ACCENT_WHITE_BTN())
                                                    .corner_radius(CornerRadius::same(16))
                                                    .min_size(vec2(0.0, 28.0)),
                                            )
                                            .clicked()
                                            || submit_enter)
                                            && !code_buf.trim().is_empty()
                                        {
                                            action.submit_provider_oauth_code = Some((
                                                p.id.clone(),
                                                pending.login_id.clone(),
                                                code_buf.trim().to_string(),
                                            ));
                                            code_buf.clear();
                                        }
                                        if let Some(url) = pending.auth_url.as_deref() {
                                            if pending.user_code.is_none()
                                                && ui
                                                    .add(egui::Button::new("Reopen").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(16)))
                                                    .clicked()
                                            {
                                                open_url(url);
                                            }
                                        }
                                    });
                                }
                            });
                    }
                } else if let Some(env_var) = p.primary_env_var() {
                    // SiteFill-inspired rounded pill API key input row
                    let key_buf = state.provider_key_inputs.entry(p.id.clone()).or_default();
                    let reveal = state.provider_key_reveal.contains(&p.id);
                    let can_save_key = !key_buf.trim().is_empty();
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(18))
                        .inner_margin(egui::Margin::symmetric(10, 4))
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                let field_w = (inner_w - 166.0).max(96.0);
                                let te = ui.add(
                                    TextEdit::singleline(key_buf)
                                        .password(!reveal)
                                        .frame(false)
                                        .hint_text(if p.has_key {
                                            "Key saved · paste to replace".to_string()
                                        } else {
                                            format!("Paste {env_var}…")
                                        })
                                        .desired_width(field_w),
                                );
                                let enter = te.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                                if ui
                                    .add(egui::Button::new(egui::RichText::new(if reveal { "Hide" } else { "Show" }).font(regular_font(10.5)).color(TEXT_MUTED())).frame(false))
                                    .clicked()
                                {
                                    if reveal {
                                        state.provider_key_reveal.remove(&p.id);
                                    } else {
                                        state.provider_key_reveal.insert(p.id.clone());
                                    }
                                }
                                if ui
                                    .add_enabled(
                                        can_save_key,
                                        egui::Button::new(
                                            egui::RichText::new("Connect")
                                                .font(bold_font(11.0))
                                                .color(if can_save_key { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                                        )
                                        .fill(if can_save_key { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                        .corner_radius(CornerRadius::same(14))
                                        .min_size(vec2(66.0, 26.0)),
                                    )
                                    .clicked()
                                    || (enter && can_save_key)
                                {
                                    action.save_provider_key = Some((env_var.to_string(), key_buf.trim().to_string()));
                                    key_buf.clear();
                                }
                            });
                        });
                    if p.has_key || p.custom {
                        ui.add_space(6.0);
                        ui.horizontal_wrapped(|ui| {
                            if p.has_key {
                                if p.id == "pikrouter" {
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("Disconnect").font(regular_font(11.0)).color(ACCENT_RED())).frame(false))
                                        .clicked()
                                    {
                                        action.disconnect_provider_auth = Some(p.id.clone());
                                    }
                                } else if ui
                                    .add(egui::Button::new(egui::RichText::new("Remove key").font(regular_font(11.0)).color(ACCENT_RED())).frame(false))
                                    .clicked()
                                {
                                    action.delete_provider_key = Some(env_var.to_string());
                                }
                            }
                            if p.custom {
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("Test endpoint").font(regular_font(11.0)).color(ACCENT_BLUE())).frame(false))
                                    .clicked()
                                {
                                    action.test_custom_provider = Some(p.id.clone());
                                }
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("Delete").font(regular_font(11.0)).color(ACCENT_RED())).frame(false))
                                    .clicked()
                                {
                                    action.delete_custom_provider = Some(p.id.clone());
                                }
                            }
                        });
                    }
                }
            });
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_categorizes_media_and_files_by_agent() {
        let agents = vec![
            Teammate { id: "ag-pa".into(), name: "P.A".into(), ..Default::default() },
            Teammate { id: "ag-lyra".into(), name: "Lyra".into(), ..Default::default() },
        ];
        let convs = vec![
            TeamConversation { id: "c1".into(), title: "Brief".into(), member_ids: vec!["ag-pa".into()], ..Default::default() },
            TeamConversation { id: "c2".into(), title: "Deck".into(), member_ids: vec!["ag-lyra".into()], ..Default::default() },
        ];
        let mut arts = HashMap::new();
        arts.insert("c1".into(), vec![
            TeamArtifact { id: "a1".into(), name: "screen.png".into(), mime: "image/png".into(), size: 2048, created_at: "2026-12-25T10:00:00Z".into() },
        ]);
        arts.insert("c2".into(), vec![
            TeamArtifact { id: "a2".into(), name: "pitch.pdf".into(), mime: "application/pdf".into(), size: 8192, created_at: "2026-12-25T11:00:00Z".into() },
        ]);
        let runs = vec![Run { run_id: "r1".into(), goal: "Build UI".into(), ..Default::default() }];
        let mut revents = HashMap::new();
        revents.insert("r1".into(), vec![RunEvent {
            i: 1,
            t: "2026-12-25T12:00:00Z".into(),
            text: r#"file {"id":"f1","name":"demo.mp4","mime":"video/mp4","size":4096,"downloadUrl":"/api/runs/r1/files/f1"}"#.into(),
            typed: None,
        }]);

        let items = collect_library_assets(&agents, &convs, &arts, &runs, &revents, "http://127.0.0.1:4150");
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].agent_name, "Coding Agent");
        assert_eq!(items[0].kind, "videos");
        assert_eq!(items[1].agent_name, "Lyra");
        assert_eq!(items[1].kind, "files");
        assert_eq!(items[2].agent_name, "P.A");
        assert_eq!(items[2].kind, "images");
    }
}
