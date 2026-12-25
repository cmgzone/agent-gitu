use crate::models::{
    ChiefDecisionItem, ChiefSettingsResponse, CodingPermissions, ConnectedAppsResponse,
    CoworkLearningResponse, CustomConnectionProfile, FileListing, HostDesktopSettingsResponse,
    LocalLinkPairCodeResponse,
    LocalLinkStatusResponse, McpResponse, ModelsCatalogResponse, PendingSkillItem,
    PersonalVaultListResponse, PikpamAccountState, Project, Run, SkillItem, TeamProfileData,
    Teammate, UsageSummaryResponse,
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
use eframe::egui::{self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, Sense, Stroke, StrokeKind, TextEdit};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SettingsSection {
    #[default]
    General,
    ChiefSafety,
    PersonalVault,
    ConnectionsApps,
    SkillsMcp,
    LocalLinkHost,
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

    pub selected_project: Option<String>,
    pub current_file_path: String,
    pub file_editor_buf: String,
    pub file_editor_loaded_key: String,
    pub new_project_open: bool,
    pub new_project_name: String,
    pub local_link_connect_input: String,
    pub local_link_code_input: String,
    pub local_link_device_name: String,

    pub settings_tab: SettingsSection,
    pub settings_local_url: String,
    pub settings_access_key: String,
    pub server_installed_version: Option<String>,
    pub server_update_info: Option<crate::local_server::LocalServerUpdateInfo>,
    pub server_download: Option<crate::local_server::ServerDownloadProgress>,
    pub server_download_busy: bool,
    pub server_update_checking: bool,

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
}

#[derive(Debug, Default)]
pub struct SecondaryAction {
    pub open_agent_chat: Option<String>,
    pub open_create_agent: bool,
    pub open_edit_agent: Option<String>,
    pub create_all_team: bool,

    pub select_inbox_room: Option<String>,
    pub send_inbox_msg: Option<(String, String)>,
    pub create_inbox_room: Option<(String, String, Vec<String>)>, // (title, kind, agent_ids)
    pub summarize_inbox_room: Option<String>,
    pub load_inbox_workspace: Option<String>,

    pub browse_files: Option<(String, String)>, // (root, path)
    pub save_file: Option<(String, String, Option<String>, String)>, // root, path, rev, content
    pub create_project: Option<String>,
    pub add_project_folder: Option<String>,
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
    pub save_model: Option<(String, String)>,
    pub set_language: Option<String>,
    pub set_theme: Option<String>,
    pub set_accent: Option<String>,
    pub set_ui_scale: Option<String>,
    pub open_setup_wizard: bool,
    pub sign_out: bool,
    pub open_onboarding: bool,
    pub refresh_data: bool,
    pub open_run_id: Option<String>,
    pub open_cloud: bool,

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
}

// ---------------------------------------------------------------------------
// Agents, Skills & Connected Apps
// ---------------------------------------------------------------------------
pub fn show_agents_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    agents: &[Teammate],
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

                    // Section 2: Workspace Skills (Responsive full-width equal-height grid)
                    if show_skills {
                        ui.add_space(24.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Workspace Skills").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(format!("{}", filtered_skills.len())).font(mono_font(11.0)).color(TEXT_FAINT()));
                        });
                        ui.add_space(10.0);
                        if filtered_skills.is_empty() {
                            empty_card(ui, if skills.is_empty() { "No skills configured on this workspace." } else { "No skills match your search." });
                        } else {
                            let avail = ui.available_width();
                            let gap = 12.0;
                            let cols = if avail >= 980.0 { 3 } else if avail >= 600.0 { 2 } else { 1 };
                            let card_w = ((avail - gap * (cols - 1) as f32) / cols as f32).max(240.0);
                            let card_h = 110.0;
                            for row in filtered_skills.chunks(cols) {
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
                                    });
                                }
                                ui.add_space(gap);
                            }
                        }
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
            egui::ScrollArea::vertical().show(ui, |ui| {
                ui.set_max_width(980.0);
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new("Usage & Activity").font(bold_font(22.0)).color(TEXT_PRIMARY()));
                        ui.label(egui::RichText::new("Live credit balance, token spend, and recent workspace runs.").font(regular_font(12.0)).color(TEXT_MUTED()));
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

                // Pikpam Credits Card (parity with Web UsageSection.tsx)
                let credits = usage.and_then(|u| u.credits.as_ref());
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(18))
                    .show(ui, |ui| {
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
                            let avail = c.available.or(c.balance).unwrap_or(0.0);
                            let usd = c.usd_value.unwrap_or(avail / 100.0);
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
                                    let spent = c.lifetime_spent_credits.unwrap_or(0.0);
                                    ui.label(egui::RichText::new(format_credits_exact(spent)).font(bold_font(22.0)).color(TEXT_PRIMARY()));
                                    let calls_txt = c
                                        .total_usage_calls
                                        .map(|n| format!("{} model calls", format_commas(n)))
                                        .unwrap_or_else(|| "Across Pikpam models".to_string());
                                    ui.label(egui::RichText::new(calls_txt).font(regular_font(10.5)).color(TEXT_FAINT()));
                                });
                            });
                        } else {
                            ui.label(egui::RichText::new("Sign in to Pikpam to load your real credit balance.").font(regular_font(12.0)).color(TEXT_MUTED()));
                        }
                    });

                ui.add_space(16.0);
                ui.label(egui::RichText::new("Tokens").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.add_space(8.0);
                let tok = usage.map(|u| &u.tokens);
                ui.columns(4, |cols| {
                    metric_card(&mut cols[0], "Input tokens", &format_commas(tok.map(|t| t.input_tokens).unwrap_or(0)), ACCENT_BLUE());
                    metric_card(&mut cols[1], "Output tokens", &format_commas(tok.map(|t| t.output_tokens).unwrap_or(0)), ACCENT_AMBER());
                    metric_card(&mut cols[2], "Cached tokens", &format_commas(tok.map(|t| t.cached_tokens).unwrap_or(0)), TEXT_SECONDARY());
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

                ui.add_space(22.0);
                ui.label(egui::RichText::new("Recent Coding & Task Runs").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.add_space(8.0);
                if runs.is_empty() {
                    empty_card(ui, "No runs recorded yet.");
                } else {
                    for run in runs.iter().take(25) {
                        let status_col = match run.status.as_str() {
                            "running" | "waiting_for_model" => ACCENT_GREEN(),
                            "failed" | "error" => ACCENT_RED(),
                            _ => TEXT_MUTED(),
                        };
                        let resp = egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::symmetric(14, 10))
                            .show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.horizontal(|ui| {
                                    let (dr, _) = ui.allocate_exact_size(vec2(10.0, 14.0), Sense::hover());
                                    ui.painter().circle_filled(dr.center(), 3.2, status_col);
                                    ui.label(egui::RichText::new(&run.goal).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if let Some(u) = &run.usage {
                                            if let Some(c) = u.cost_usd {
                                                ui.label(egui::RichText::new(format!("${c:.4}")).font(mono_font(10.5)).color(TEXT_MUTED()));
                                            }
                                        }
                                        ui.label(egui::RichText::new(run.status.to_uppercase()).font(bold_font(9.5)).color(status_col));
                                    });
                                });
                                let meta = [
                                    run.project.as_deref().unwrap_or(""),
                                    run.model.as_deref().unwrap_or(""),
                                ]
                                .into_iter()
                                .filter(|s| !s.is_empty())
                                .collect::<Vec<_>>()
                                .join(" · ");
                                if !meta.is_empty() {
                                    ui.label(egui::RichText::new(meta).font(regular_font(11.0)).color(TEXT_MUTED()));
                                }
                            })
                            .response
                            .interact(Sense::click());
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if resp.clicked() {
                            action.open_run_id = Some(run.run_id.clone());
                        }
                        ui.add_space(6.0);
                    }
                }
            });
        });
    action
}

// ---------------------------------------------------------------------------
// Projects & Files (with Writable Editor + Save)
// ---------------------------------------------------------------------------
pub fn show_files_view(
    ctx: &egui::Context,
    state: &mut SecondaryViewState,
    projects: &[Project],
    listing: Option<&FileListing>,
    server_mode: &str,
) -> SecondaryAction {
    let mut action = SecondaryAction::default();
    show_curved_workspace_panel(ctx, egui::Margin::same(24), |ui| {
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Files & Projects").font(bold_font(22.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button("Refresh").clicked() {
                        action.refresh_data = true;
                    }
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("+ New Project").color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        state.new_project_open = !state.new_project_open;
                    }
                    let add_label = if server_mode == "cloud" { "Add Laptop Folder" } else { "Add Local Folder" };
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(add_label).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                            action.add_project_folder = Some(folder.to_string_lossy().to_string());
                        }
                    }
                });
            });
            if server_mode == "cloud" {
                ui.label(
                    egui::RichText::new(
                        "New Project creates a cloud project on your Cloud Agent. Add Laptop Folder shares a folder from this PC over Local Link so your Cloud Agent can work on it on your computer too.",
                    )
                    .font(regular_font(11.5))
                    .color(TEXT_MUTED()),
                );
            }

            if state.new_project_open {
                ui.add_space(10.0);
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::same(12))
                    .show(ui, |ui| {
                        ui.label(egui::RichText::new("PROJECT NAME").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(3.0);
                        ui.horizontal(|ui| {
                            ui.add(
                                TextEdit::singleline(&mut state.new_project_name)
                                    .hint_text("e.g. launch-site")
                                    .desired_width(260.0),
                            );
                            let can_create = !state.new_project_name.trim().is_empty();
                            if ui
                                .add_enabled(
                                    can_create,
                                    egui::Button::new(egui::RichText::new("Create").color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                action.create_project = Some(state.new_project_name.trim().to_string());
                                state.new_project_name.clear();
                                state.new_project_open = false;
                            }
                            if ui.button("Cancel").clicked() {
                                state.new_project_open = false;
                            }
                        });
                        let where_to = if server_mode == "cloud" {
                            "Creates the project on your connected Cloud Agent."
                        } else {
                            "Creates the project in the connected server workspace."
                        };
                        ui.label(egui::RichText::new(where_to).font(regular_font(11.0)).color(TEXT_MUTED()));
                    });
            }
            ui.add_space(14.0);

            if projects.is_empty() {
                empty_card(
                    ui,
                    if server_mode == "cloud" {
                        "No projects yet. Create a cloud project or add a laptop folder."
                    } else {
                        "No projects yet. Create a project or add a local folder."
                    },
                );
                return;
            }

            ui.horizontal_top(|ui| {
                ui.vertical(|ui| {
                    ui.set_width(220.0);
                    for p in projects {
                        let sel = state.selected_project.as_deref() == Some(p.path.as_str());
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new(&p.name).color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                    .fill(if sel { BG_ELEVATED() } else { BG_CARD() })
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(210.0, 34.0)),
                            )
                            .on_hover_text(&p.path)
                            .clicked()
                        {
                            state.selected_project = Some(p.path.clone());
                            state.current_file_path.clear();
                            action.browse_files = Some((p.path.clone(), String::new()));
                        }
                        if p.local_pc {
                            let online = p.online.unwrap_or(true);
                            let device = p.device_name.as_deref().unwrap_or("Laptop");
                            let status = if online { "online" } else { "offline" };
                            ui.label(
                                egui::RichText::new(format!("  Laptop · {device} · {status}"))
                                    .font(regular_font(10.5))
                                    .color(if online { ACCENT_GREEN() } else { ACCENT_AMBER() }),
                            );
                        }
                        ui.add_space(4.0);
                    }
                });
                ui.add_space(14.0);
                ui.vertical(|ui| {
                    if let Some(list) = listing {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(format!("{} / {}", list.root, list.path)).font(mono_font(11.5)).color(TEXT_MUTED()));
                            if list.content.is_some() && list.writable {
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("Save File").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(7)))
                                        .clicked()
                                    {
                                        action.save_file = Some((
                                            list.root.clone(),
                                            list.path.clone(),
                                            list.revision.clone(),
                                            state.file_editor_buf.clone(),
                                        ));
                                    }
                                });
                            }
                        });
                        ui.add_space(8.0);
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            if let Some(entries) = &list.entries {
                                for e in entries {
                                    let prefix = if e.directory { "[DIR]  " } else { "       " };
                                    if ui.button(format!("{prefix}{}", e.name)).clicked() {
                                        state.current_file_path = e.path.clone();
                                        action.browse_files = Some((list.root.clone(), e.path.clone()));
                                    }
                                }
                            }
                            if let Some(content) = &list.content {
                                let load_key = format!("{}|{}|{}", list.root, list.path, list.revision.as_deref().unwrap_or(""));
                                if state.file_editor_loaded_key != load_key {
                                    state.file_editor_buf = content.clone();
                                    state.file_editor_loaded_key = load_key;
                                }
                                if list.writable {
                                    ui.add(
                                        TextEdit::multiline(&mut state.file_editor_buf)
                                            .font(mono_font(11.5))
                                            .desired_rows(26)
                                            .desired_width(f32::INFINITY),
                                    );
                                } else {
                                    egui::Frame::NONE
                                        .fill(BG_INPUT())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .inner_margin(egui::Margin::same(12))
                                        .show(ui, |ui| {
                                            ui.label(egui::RichText::new(content).font(mono_font(11.5)).color(TEXT_SECONDARY()));
                                        });
                                }
                            }
                        });
                    } else {
                        empty_card(ui, "Select a project on the left to browse files.");
                    }
                });
            });
        });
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
                                                action.open_onboarding = true;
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
                                                if ui.add(egui::Button::new(egui::RichText::new("Sign out").color(ACCENT_RED()))).clicked() {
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
                                                ui.label(egui::RichText::new("No server yet? Installs or updates the Windows local server from the latest GitHub release and starts it automatically.").font(regular_font(11.5)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Coding Permissions", |ui| {
                                            let cur = coding_perms.map(|p| p.access.as_str()).unwrap_or("ask");
                                            ui.horizontal(|ui| {
                                                for (val, lbl) in [("ask", "Ask before edits"), ("auto", "Auto-approve edits"), ("full", "Full access")] {
                                                    let sel = cur == val;
                                                    if ui
                                                        .add(egui::Button::new(egui::RichText::new(lbl).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() })).fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() }))
                                                        .clicked()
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
                                                let cur = cat.effective_model().unwrap_or_else(|| "Unset".into());
                                                ui.label(egui::RichText::new(format!("Default model: {cur}")).font(regular_font(12.0)).color(TEXT_SECONDARY()));
                                                ui.horizontal_wrapped(|ui| {
                                                    for p in &cat.providers {
                                                        for m in p.models.iter().take(6) {
                                                            if ui.button(m.display_label()).clicked() {
                                                                action.save_model = Some((p.id.clone(), m.id.clone()));
                                                            }
                                                        }
                                                    }
                                                });
                                            }
                                        });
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

                                        settings_section(ui, "Workspace Skills", |ui| {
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
                                            ui.add_space(6.0);
                                            for s in skills {
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new(format!("{} — {}", s.name, s.description)).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                                    if ui.button("Delete").clicked() {
                                                        action.delete_skill = Some(s.name.clone());
                                                    }
                                                });
                                            }
                                        });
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
                                        ui.add_space(12.0);

                                        settings_section(ui, "Use this PC from a Cloud Agent (PC side)", |ui| {
                                            ui.label(egui::RichText::new("Share folders, run local commands, and let a Cloud Agent use this PC through a direct encrypted link. No port forwarding is needed.").font(regular_font(11.5)).color(TEXT_MUTED()));
                                            if server_mode == "cloud" {
                                                ui.label(egui::RichText::new("Built-in Local Link: generate a pair code below, then click “Link this PC” (or paste the code here) to connect this computer directly to your Cloud Agent.").font(regular_font(11.0)).color(TEXT_SECONDARY()));
                                            }
                                            ui.add_space(8.0);
                                            if let Some(ll) = local_link {
                                                let cl = &ll.client;
                                                if cl.configured {
                                                    let state_lbl = if cl.connected { "Connected" } else { "Connecting…" };
                                                    ui.label(egui::RichText::new(format!("{} · {} · {}", cl.device_name, state_lbl, cl.cloud_url.clone().unwrap_or_default())).font(medium_font(12.5)).color(if cl.connected { ACCENT_GREEN() } else { ACCENT_AMBER() }));
                                                    if let Some(err) = cl.last_error.as_deref().filter(|s| !s.trim().is_empty()) {
                                                        ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
                                                    }
                                                    ui.add_space(6.0);
                                                    if ui.add(egui::Button::new("Disconnect")).clicked() {
                                                        action.local_link_disconnect = true;
                                                    }
                                                    ui.add_space(8.0);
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
                                                    ui.add_space(8.0);
                                                    ui.label(egui::RichText::new("SHARED FOLDERS").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                    ui.label(egui::RichText::new(if server_mode == "cloud" { "Folders listed here are shared with your Cloud Agent. Add folders below." } else { "The workspace and active project are always shared. Add more folders below." }).font(regular_font(11.0)).color(TEXT_MUTED()));
                                                    for f in &cl.policy.allowed_folders {
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(f).font(mono_font(11.0)).color(TEXT_SECONDARY()));
                                                            if ui.add(egui::Button::new("Remove")).clicked() {
                                                                action.local_link_remove_folder = Some(f.clone());
                                                            }
                                                        });
                                                    }
                                                    if ui.add(egui::Button::new("Add Folder…")).clicked() {
                                                        if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                                                            action.local_link_add_folder = Some(folder.to_string_lossy().to_string());
                                                        }
                                                    }
                                                } else {
                                                    ui.label(egui::RichText::new("Paste a link code from your Cloud Agent, or enter its URL and pair code. This PC shares its folders, commands and screen options directly through Local Link.").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                                    ui.add_space(6.0);
                                                    ui.add(TextEdit::singleline(&mut state.local_link_connect_input).hint_text("gitu-link://… or https://your-cloud-agent").desired_width(f32::INFINITY));
                                                    ui.add(TextEdit::singleline(&mut state.local_link_code_input).hint_text("Pair code (only for a plain Cloud URL)").desired_width(f32::INFINITY));
                                                    ui.add(TextEdit::singleline(&mut state.local_link_device_name).hint_text("This PC name (optional)").desired_width(f32::INFINITY));
                                                    ui.add_space(6.0);
                                                    let can_connect = !state.local_link_connect_input.trim().is_empty();
                                                    if ui.add_enabled(can_connect, egui::Button::new(egui::RichText::new("Pair this PC").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                                                        action.local_link_connect = Some((
                                                            state.local_link_connect_input.trim().to_string(),
                                                            state.local_link_code_input.trim().to_string(),
                                                            state.local_link_device_name.trim().to_string(),
                                                        ));
                                                        state.local_link_connect_input.clear();
                                                        state.local_link_code_input.clear();
                                                    }
                                                }
                                            } else {
                                                ui.label(egui::RichText::new("Connect to a server to manage Local PC Link.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            }
                                        });
                                        ui.add_space(12.0);

                                        settings_section(ui, "Local PCs on this server (Cloud side)", |ui| {
                                            if let Some(ll) = local_link {
                                                if ui.add(egui::Button::new(egui::RichText::new("Generate Pair Code").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                                                    action.generate_pair_code = true;
                                                }
                                                if let Some(pc) = pair_code {
                                                    ui.label(egui::RichText::new(format!("Pair code: {}", pc.code)).font(mono_font(13.0)).color(ACCENT_GREEN()));
                                                    ui.add(egui::Label::new(egui::RichText::new(format!("Link code: {}", pc.bundle)).font(mono_font(10.0)).color(TEXT_MUTED())).wrap());
                                                    if server_mode == "cloud" {
                                                        if ui.add(egui::Button::new(egui::RichText::new("Link this PC with this code").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).on_hover_text("Pair this Windows app with your Cloud Agent as a Local PC").clicked() {
                                                            action.local_link_connect = Some((
                                                                pc.bundle.clone(),
                                                                String::new(),
                                                                state.local_link_device_name.trim().to_string(),
                                                            ));
                                                        }
                                                    }
                                                }
                                                ui.add_space(6.0);
                                                if ll.hub.peers.is_empty() {
                                                    ui.label(egui::RichText::new("No Local PC is linked yet. Pair a PC to let agents work on its folders.").font(regular_font(12.0)).color(TEXT_MUTED()));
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
                                                        ui.label(egui::RichText::new("No shared folders reported by this PC yet.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                                    }
                                                    for f in &p.shared_folders {
                                                        ui.horizontal(|ui| {
                                                            ui.label(egui::RichText::new(f).font(mono_font(10.5)).color(TEXT_SECONDARY()));
                                                            if ui.add(egui::Button::new("Add as Project")).on_hover_text("Tag this laptop folder to your Cloud Agent as a project").clicked() {
                                                                action.local_link_add_project = Some((p.id.clone(), f.clone()));
                                                            }
                                                        });
                                                    }
                                                }
                                            } else {
                                                ui.label(egui::RichText::new("Connect to a server to inspect Local Link peers.").font(regular_font(12.0)).color(TEXT_MUTED()));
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
