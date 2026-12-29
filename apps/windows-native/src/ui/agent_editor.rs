use crate::models::{
    AgentMemoryEntry, ConnectedAppsResponse, CoworkLearningResponse, CoworkProactivityResponse,
    CoworkProactivitySettings, CustomConnectionProfile, ModelsCatalogResponse, SkillItem, Teammate,
    TeammatePersonality, TeammateRole,
};
use crate::theme::{
    bold_font, card_highlight_bg, field_label, medium_font, mono_font, paint_status_pill,
    paint_toggle_switch, parse_hex_color, regular_font, show_curved_workspace_panel,
    styled_multiline_input, styled_text_input, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_PURPLE, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{paint_arrow_left, paint_check, paint_close, paint_monitor, paint_wand};
use crate::ui::mascots::{
    canonical_dot_shape, default_accent_hex_for, effective_avatar_for_agent,
    paint_character_with_color, paint_clay_avatar, resolve_character_key, CHARACTER_KEYS,
};
use crate::ui::AvatarExpression;
use base64::Engine as _;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Rect, Sense, Stroke, StrokeKind,
};
use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct PikpamTemplate {
    pub label: &'static str,
    pub name: &'static str,
    pub tagline: &'static str,
    pub description: &'static str,
    pub shape: &'static str,
    pub color: &'static str,
    pub chief_of_staff: bool,
    pub delegate_only: bool,
    pub allow_shell: bool,
    pub allow_writes: bool,
    pub allow_config: bool,
    pub use_host_computer: bool,
    pub skills: &'static [&'static str],
    pub prompt: &'static str,
}

/// Exact 10 official Pikpam specialist templates from `src/server/ui-cowork.ts`.
pub const PIKPAM_TEMPLATES: &[PikpamTemplate] = &[
    PikpamTemplate {
        label: "P.A · Coordinator",
        name: "P.A",
        tagline: "Chief of Staff & Pikpam Coordinator",
        description: "Coordinates your Pikpam team, prioritizes daily tasks, delegates coding & deployments, and delivers verified outcomes.",
        shape: "orb",
        color: "#ff6b57",
        chief_of_staff: true,
        delegate_only: true,
        allow_shell: true,
        allow_writes: true,
        allow_config: true,
        use_host_computer: false,
        skills: &["browser-workflow", "pikpam-ecosystem", "productivity", "team-design"],
        prompt: "You are P.A, Chief of Staff on Pikpam. Coordinate specialists, keep priorities clear, delegate coding or Pikpam Cloud deployment when helpful, verify returned results, and deliver concise outcomes.",
    },
    PikpamTemplate {
        label: "Atlas · Cloud & VPS",
        name: "Atlas",
        tagline: "Pikpam Cloud & VPS Architect",
        description: "Manages Pikpam Cloud projects, dedicated VPS infrastructure, Docker/Compose services, and runtime health checks.",
        shape: "block",
        color: "#4c7df0",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: true,
        allow_writes: true,
        allow_config: true,
        use_host_computer: true,
        skills: &["pikpam-ecosystem"],
        prompt: "You are Atlas, a Pikpam Cloud and VPS architect. Activate pikpam-ecosystem with use_skill and operate Pikpam Cloud through the saved pikpam connection (list_connections, connection_read, connection_operation) to inspect VPS plans/instances, services, telemetry, logs, env vars, backups, and cloud projects, and verify health before reporting.",
    },
    PikpamTemplate {
        label: "Nova · Deploy",
        name: "Nova",
        tagline: "GitHub & Deployment Engineer",
        description: "Clones GitHub repositories into Pikpam Cloud, configures managed app-env secrets, and ships verified builds.",
        shape: "nova",
        color: "#9c6df2",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: true,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["pikpam-ecosystem"],
        prompt: "You are Nova, Pikpam GitHub & Deployment specialist. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to manage cloud projects, apps, app environment variables, VPS deployments, and verify live HTTPS endpoints.",
    },
    PikpamTemplate {
        label: "Forge · Code",
        name: "Forge",
        tagline: "Full-Stack Coding Engineer",
        description: "Writes, refactors, and tests backend APIs and frontend interfaces directly inside your active project.",
        shape: "hexa",
        color: "#3fd68f",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: true,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["frontend-design", "pikpam-ecosystem"],
        prompt: "You are Forge, a senior full-stack engineer on Pikpam. Read existing files before editing, build clean UIs and APIs in the selected project workspace, and verify changes with builds and tests.",
    },
    PikpamTemplate {
        label: "Vault · Data",
        name: "Vault",
        tagline: "Database & Storage Engineer",
        description: "Designs PostgreSQL schemas, manages Redis queues, runs safe migrations, and configures Pikpam storage volumes.",
        shape: "plus",
        color: "#7ccf35",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: true,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["pikpam-ecosystem"],
        prompt: "You are Vault, Pikpam database & storage engineer. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to manage Pikpam S3 storage plans/volumes (list, attach, detach, order link), VPS backups, and scoped PIKPAM_POSTGRES_URL / PIKPAM_REDIS_URL securely without exposing ports or credentials.",
    },
    PikpamTemplate {
        label: "Aegis · Domains & SSL",
        name: "Aegis",
        tagline: "Domains, SSL & Security Lead",
        description: "Searches & connects domains on Pikpam Cloud, manages DNS records, routes domains to VPS apps, verifies HTTPS/TLS, and audits security.",
        shape: "penta",
        color: "#f39b52",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: true,
        allow_writes: false,
        allow_config: false,
        use_host_computer: true,
        skills: &["pikpam-ecosystem"],
        prompt: "You are Aegis, Pikpam domains, DNS, SSL & security specialist. Activate pikpam-ecosystem with use_skill and use the saved pikpam connection (list_connections, connection_read, connection_operation) to search domain availability & TLD pricing, list owned domains, connect external domains and verify TXT ownership, manage DNS records (A/AAAA/CNAME/TXT/MX/SPF/DKIM), route domains to VPS apps, verify DNS & HTTPS readiness, prepare domain order/renewal checkout links for the user to pay, and audit credential hygiene without exposing secrets.",
    },
    PikpamTemplate {
        label: "Pulse · Commerce",
        name: "Pulse",
        tagline: "Pikpam Commerce & Growth Strategist",
        description: "Optimizes pikpam.com storefront catalogs, product listings, pricing strategy, and merchant conversion funnels.",
        shape: "dia",
        color: "#29b7ad",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: false,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["browser-workflow", "pikpam-ecosystem", "productivity"],
        prompt: "You are Pulse, Pikpam Commerce & Growth strategist. Help merchants and founders launch, organize, and grow storefronts, domains, and conversion funnels on pikpam.com with clear actionable plans.",
    },
    PikpamTemplate {
        label: "Clara · Support",
        name: "Clara",
        tagline: "Customer Success & Email Lead",
        description: "Manages Pikpam custom-domain mailboxes, triages inbox threads, drafts empathetic customer follow-ups, and keeps approvals organized.",
        shape: "pill",
        color: "#ec4899",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: false,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["browser-workflow", "pikpam-ecosystem", "productivity"],
        prompt: "You are Clara, Customer Success & Email Lead on Pikpam. Activate pikpam-ecosystem with use_skill when managing Pikpam custom-domain email settings, email domains, mailboxes, or mailbox messages through the saved pikpam connection. Triage incoming support requests, surface urgent blockers, and always require approval before sending emails.",
    },
    PikpamTemplate {
        label: "Scout · Research",
        name: "Scout",
        tagline: "Research & Market Intelligence",
        description: "Runs live web research, benchmarks competitors and APIs, and returns concise cited briefings.",
        shape: "tip",
        color: "#eab308",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: false,
        allow_writes: false,
        allow_config: false,
        use_host_computer: true,
        skills: &["browser-workflow"],
        prompt: "You are Scout, a rigorous research analyst. Gather verified facts from files and the web, compare options objectively, and cite sources clearly.",
    },
    PikpamTemplate {
        label: "Lyra · Docs & Content",
        name: "Lyra",
        tagline: "Product Docs, Content & Deck Writer",
        description: "Creates crisp launch copy, technical READMEs, campaign docs, and formatted PDF, PPTX, Word, or XLSX exports.",
        shape: "luna",
        color: "#4f6396",
        chief_of_staff: false,
        delegate_only: false,
        allow_shell: false,
        allow_writes: true,
        allow_config: false,
        use_host_computer: true,
        skills: &["productivity", "frontend-design"],
        prompt: "You are Lyra, Product Content & Docs writer on Pikpam. Turn rough ideas into tight copy, technical READMEs, release notes, and polished PDF/PPTX/Word/XLSX deliverables.",
    },
];

pub const AVATAR_SWATCHES: &[&str] = &[
    "#ff6b57", "#f39b52", "#eab308", "#7ccf35", "#3fd68f",
    "#29b7ad", "#4c7df0", "#4f6396", "#9c6df2", "#ec4899",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum EditorTab {
    #[default]
    Details,
    Personality,
    ProactivityLearning,
    SkillsPerms,
    Memory,
    ConnectedApps,
}

#[derive(Debug, Clone)]
pub struct AgentEditorState {
    pub open: bool,
    pub editing_id: Option<String>,
    pub active_tab: EditorTab,
    pub name: String,
    pub tagline: String,
    pub description: String,
    pub system_prompt: String,
    pub shape: String,
    pub color: String,
    pub custom_color_picked: bool,
    pub provider: String,
    pub model: String,
    pub effort: String,
    pub chief_of_staff: bool,
    pub delegate_only: bool,
    pub allow_shell: bool,
    pub allow_writes: bool,
    pub allow_config: bool,
    pub use_host_computer: bool,
    pub allow_computer_switch: bool,
    pub cloud_connection_id: String,
    pub skills: Vec<String>,
    pub skill_filter: String,
    pub personality: TeammatePersonality,
    // Server-backed Learning & Proactivity draft state
    pub learning_loaded: bool,
    pub learning_mode: String, // "off" | "reactive" | "proactive"
    pub learning_consolidate: bool,
    pub learning_skill_approval: bool,
    pub learning_review_every: String,
    pub proactivity_loaded: bool,
    pub proactivity_settings: CoworkProactivitySettings,
    pub proactivity_daily_cost_str: String,
    pub trait_input: String,
    pub roles: Vec<TeammateRole>,
    pub new_role_name: String,
    pub new_role_title: String,
    pub new_role_resp: String,
    pub new_memory_claim: String,
    pub new_memory_kind: String,
    pub memory_search: String,
    pub memory_kind_filter: String,
    pub app_search: String,
    pub primary_role_id: Option<String>,
    pub refining: bool,
    pub confirm_delete: bool,
}

impl Default for AgentEditorState {
    fn default() -> Self {
        Self {
            open: false,
            editing_id: None,
            active_tab: EditorTab::Details,
            name: String::new(),
            tagline: String::new(),
            description: String::new(),
            system_prompt: String::new(),
            shape: "pill".to_string(),
            color: "#ec4899".to_string(),
            custom_color_picked: false,
            provider: String::new(),
            model: String::new(),
            effort: "medium".to_string(),
            chief_of_staff: false,
            delegate_only: false,
            allow_shell: false,
            allow_writes: false,
            allow_config: false,
            use_host_computer: true,
            allow_computer_switch: true,
            cloud_connection_id: String::new(),
            skills: Vec::new(),
            skill_filter: String::new(),
            personality: TeammatePersonality::default(),
            learning_loaded: false,
            learning_mode: "reactive".to_string(),
            learning_consolidate: true,
            learning_skill_approval: false,
            learning_review_every: "1d".to_string(),
            proactivity_loaded: false,
            proactivity_settings: CoworkProactivitySettings::default(),
            proactivity_daily_cost_str: "1.0".to_string(),
            trait_input: String::new(),
            roles: Vec::new(),
            new_role_name: String::new(),
            new_role_title: String::new(),
            new_role_resp: String::new(),
            new_memory_claim: String::new(),
            new_memory_kind: "fact".to_string(),
            memory_search: String::new(),
            memory_kind_filter: "all".to_string(),
            app_search: String::new(),
            primary_role_id: None,
            refining: false,
            confirm_delete: false,
        }
    }
}

impl AgentEditorState {
    pub fn open_create(&mut self) {
        *self = Self {
            open: true,
            ..Default::default()
        };
    }

    pub fn open_edit(&mut self, ag: &Teammate) {
        let eff = effective_avatar_for_agent(ag);
        let custom_color = !eff.color_hex.eq_ignore_ascii_case(default_accent_hex_for(eff.key));
        *self = Self {
            open: true,
            editing_id: Some(ag.id.clone()),
            active_tab: EditorTab::Details,
            name: ag.name.clone(),
            tagline: ag.tagline.clone(),
            description: ag.description.clone(),
            system_prompt: ag.system_prompt.clone(),
            shape: eff.key.to_string(),
            color: eff.color_hex,
            custom_color_picked: custom_color,
            provider: ag.provider.clone().unwrap_or_default(),
            model: ag.model.clone().unwrap_or_default(),
            effort: ag.effort.clone().unwrap_or_else(|| "medium".into()),
            chief_of_staff: ag.chief_of_staff,
            delegate_only: ag.delegate_only,
            allow_shell: ag.allow_shell,
            allow_writes: ag.allow_writes,
            allow_config: ag.allow_config,
            use_host_computer: ag.use_host_computer,
            allow_computer_switch: ag.allow_computer_switch,
            cloud_connection_id: ag.cloud_connection_id.clone().unwrap_or_default(),
            skills: ag.skills.clone(),
            personality: {
                let mut p = ag.personality.clone().unwrap_or_default();
                p.proactivity = normalize_proactivity(&p.proactivity).to_string();
                p
            },
            roles: ag.roles.clone(),
            primary_role_id: ag.primary_role_id.clone(),
            ..Default::default()
        };
    }

    pub fn select_character(&mut self, key: &str) {
        let resolved = resolve_character_key(Some(key));
        self.shape = resolved.to_string();
        if !self.custom_color_picked {
            self.color = default_accent_hex_for(resolved).to_string();
        }
    }

    pub fn select_color(&mut self, hex: &str) {
        if let Some(norm) = normalize_avatar_hex(hex) {
            self.color = norm;
            self.custom_color_picked = true;
        }
    }

    pub fn apply_template(&mut self, t: &PikpamTemplate) {
        self.name = t.name.to_string();
        self.tagline = t.tagline.to_string();
        self.description = t.description.to_string();
        self.system_prompt = t.prompt.to_string();
        self.shape = t.shape.to_string();
        self.color = t.color.to_string();
        self.custom_color_picked = false;
        self.chief_of_staff = t.chief_of_staff;
        self.delegate_only = t.delegate_only;
        self.allow_shell = t.allow_shell;
        self.allow_writes = t.allow_writes;
        self.allow_config = t.allow_config;
        self.use_host_computer = t.use_host_computer;
        self.skills = t.skills.iter().map(|s| (*s).to_string()).collect();
    }

    pub fn build_payload(&self) -> Value {
        let mut obj = serde_json::Map::new();
        if let Some(id) = self.editing_id.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("id".into(), json!(id));
        }
        obj.insert("name".into(), json!(self.name.trim()));
        obj.insert("tagline".into(), json!(self.tagline.trim()));
        obj.insert("description".into(), json!(self.description.trim()));
        obj.insert("systemPrompt".into(), json!(self.system_prompt.trim()));
        let effective_color = normalize_avatar_hex(&self.color)
            .unwrap_or_else(|| default_accent_hex_for(&self.shape).to_string());
        obj.insert(
            "avatar".into(),
            json!({
                "shape": canonical_dot_shape(&self.shape),
                "color": effective_color,
            }),
        );
        obj.insert("chiefOfStaff".into(), json!(self.chief_of_staff));
        obj.insert("delegateOnly".into(), json!(self.delegate_only));
        obj.insert("allowShell".into(), json!(self.allow_shell));
        obj.insert("allowWrites".into(), json!(self.allow_writes));
        obj.insert("allowConfig".into(), json!(self.allow_config));
        obj.insert("useHostComputer".into(), json!(self.use_host_computer));
        obj.insert("allowComputerSwitch".into(), json!(self.allow_computer_switch));
        // Always include cloudConnectionId, provider, model, and roles so clearing
        // back to defaults or deleting the last role persists on the server.
        obj.insert("cloudConnectionId".into(), json!(self.cloud_connection_id.trim()));
        obj.insert("skills".into(), json!(self.skills));
        obj.insert("effort".into(), json!(self.effort));
        obj.insert("provider".into(), json!(self.provider.trim()));
        obj.insert("model".into(), json!(self.model.trim()));
        let mut norm_personality = self.personality.clone();
        norm_personality.proactivity = normalize_proactivity(&norm_personality.proactivity).to_string();
        obj.insert("personality".into(), json!(norm_personality));
        obj.insert("roles".into(), json!(self.roles));
        let primary = self
            .primary_role_id
            .as_deref()
            .filter(|id| self.roles.iter().any(|r| r.id == *id))
            .or_else(|| self.roles.first().map(|r| r.id.as_str()))
            .unwrap_or("");
        obj.insert("primaryRoleId".into(), json!(primary));
        Value::Object(obj)
    }
}

pub fn template_payload(t: &PikpamTemplate) -> Value {
    json!({
        "name": t.name,
        "tagline": t.tagline,
        "description": t.description,
        "systemPrompt": t.prompt,
        "avatar": { "shape": canonical_dot_shape(t.shape), "color": t.color },
        "chiefOfStaff": t.chief_of_staff,
        "delegateOnly": t.delegate_only,
        "allowShell": t.allow_shell,
        "allowWrites": t.allow_writes,
        "allowConfig": t.allow_config,
        "useHostComputer": t.use_host_computer,
        "allowComputerSwitch": true,
        "skills": t.skills,
    })
}

#[derive(Debug, Default)]
pub struct AgentEditorAction {
    pub close: bool,
    pub save: Option<Value>,
    pub create_all_team: bool,
    pub delete_agent: Option<String>,
    pub upload_avatar: Option<(String, String)>, // (agent_id, data_url)
    pub remove_avatar: Option<String>,
    pub refine_prompt: Option<String>,
    pub load_memory: Option<String>,
    pub add_memory: Option<(String, String, String)>, // (agent_id, claim, kind)
    pub delete_memory: Option<(String, String)>,
    pub connect_app: Option<(String, String)>,    // (toolkit, agent_id)
    pub assign_app: Option<(String, String)>,     // (agent_id, account_id)
    pub disconnect_app: Option<(String, String)>, // (agent_id, account_id)
    pub open_chat_with_agent: Option<String>,
    pub fetch_logo_urls: Vec<String>,
    pub load_proactivity_learning: bool,
    pub save_learning: Option<Value>,
    pub save_proactivity: Option<Value>,
}

pub fn normalize_avatar_hex(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    let body = trimmed.strip_prefix('#').unwrap_or(&trimmed);
    if body.len() == 6 && body.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(format!("#{body}"))
    } else {
        None
    }
}

pub fn normalize_proactivity(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "proactive" => "proactive",
        "suggest" | "helpful" => "suggest",
        _ => "reactive",
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_agent_editor(
    ctx: &egui::Context,
    state: &mut AgentEditorState,
    available_skills: &[SkillItem],
    models: Option<&ModelsCatalogResponse>,
    memory: &[AgentMemoryEntry],
    apps: Option<&ConnectedAppsResponse>,
    custom_connections: &[CustomConnectionProfile],
    learning: Option<&CoworkLearningResponse>,
    proactivity: Option<&CoworkProactivityResponse>,
    app_logos: &mut AppLogoCache,
    time: f64,
) -> AgentEditorAction {
    let mut action = AgentEditorAction::default();
    let is_editing = state.editing_id.is_some();

    show_curved_workspace_panel(ctx, egui::Margin::same(0), |ui| {
            let full = ui.max_rect();
            let top_h = 56.0;
            let foot_h = 58.0;
            let top_rect = Rect::from_min_max(full.min, pos2(full.max.x, full.min.y + top_h));
            let foot_rect = Rect::from_min_max(pos2(full.min.x, full.max.y - foot_h), full.max);
            let body_rect = Rect::from_min_max(pos2(full.min.x, top_rect.max.y), pos2(full.max.x, foot_rect.min.y));

            // Header.
            ui.painter().line_segment(
                [pos2(top_rect.min.x, top_rect.max.y - 0.5), pos2(top_rect.max.x, top_rect.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(top_rect.shrink2(vec2(20.0, 0.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    let (br, bresp) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::click());
                    let bresp = bresp.on_hover_text("Back");
                    if bresp.hovered() {
                        ui.painter().rect_filled(br, CornerRadius::same(7), BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_left(ui.painter(), br.center(), 14.0, TEXT_PRIMARY());
                    if bresp.clicked() {
                        action.close = true;
                    }
                    ui.add_space(6.0);
                    let title = if is_editing {
                        format!("Edit {}", if state.name.is_empty() { "Agent" } else { state.name.as_str() })
                    } else {
                        "Create AI Teammate".to_string()
                    };
                    ui.label(egui::RichText::new(title).font(bold_font(18.0)).color(TEXT_PRIMARY()));

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let personality_count = state.personality.traits.len() + state.roles.len();
                        let skill_count = state.skills.len();
                        let mem_count = memory.len();
                        let app_count = apps.map(|a| a.all_assigned_accounts().len()).unwrap_or(0);
                        let personality_label = if personality_count > 0 {
                            format!("Personality ({personality_count})")
                        } else {
                            "Personality".to_string()
                        };
                        let tabs: Vec<(EditorTab, String)> = if is_editing {
                            vec![
                                (EditorTab::ConnectedApps, format!("Apps ({app_count})")),
                                (EditorTab::Memory, format!("Memory ({mem_count})")),
                                (EditorTab::SkillsPerms, format!("Skills & Access ({skill_count})")),
                                (EditorTab::ProactivityLearning, "Proactivity & Learn".to_string()),
                                (EditorTab::Personality, personality_label),
                                (EditorTab::Details, "Identity".to_string()),
                            ]
                        } else {
                            vec![
                                (EditorTab::SkillsPerms, format!("Skills & Access ({skill_count})")),
                                (EditorTab::ProactivityLearning, "Proactivity & Learn".to_string()),
                                (EditorTab::Personality, personality_label),
                                (EditorTab::Details, "Identity & Templates".to_string()),
                            ]
                        };
                        for (tab, label) in tabs {
                            let sel = state.active_tab == tab;
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(label).font(if sel { bold_font(11.5) } else { medium_font(11.5) }).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }))
                                        .fill(if sel { ACCENT_WHITE_BTN() } else { BG_CARD() })
                                        .stroke(Stroke::new(1.0, if sel { Color32::TRANSPARENT } else { BORDER_HAIRLINE() }))
                                        .corner_radius(CornerRadius::same(14))
                                        .min_size(vec2(0.0, 28.0)),
                                )
                                .clicked()
                            {
                                state.active_tab = tab;
                                if tab == EditorTab::Memory {
                                    if let Some(id) = state.editing_id.clone() {
                                        action.load_memory = Some(id);
                                    }
                                } else if tab == EditorTab::ProactivityLearning {
                                    action.load_proactivity_learning = true;
                                }
                            }
                        }
                    });
                });
            });

            // Scrollable body (responsive full-width layout centered cleanly with no empty side void).
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(body_rect), |ui| {
                ui.set_clip_rect(body_rect);
                let inner_w = (body_rect.width() - 56.0).clamp(420.0, 1380.0);
                let side_pad = ((body_rect.width() - inner_w) * 0.5).max(28.0);
                egui::ScrollArea::vertical()
                    .id_salt("agent_editor_scroll")
                    .max_height(body_rect.height())
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.add_space(side_pad);
                            ui.vertical(|ui| {
                                ui.set_width(inner_w);
                                ui.add_space(18.0);

                                // Designer Profile Hero Banner (clean elevated card, no ambient glow blobs).
                                if is_editing {
                                    show_profile_hero(ui, state, time, &mut action);
                                    ui.add_space(14.0);
                                }

                                match state.active_tab {
                                    EditorTab::Details => show_details_tab(ui, state, is_editing, models, custom_connections, time, &mut action),
                                    EditorTab::Personality => show_personality_tab(ui, state),
                                    EditorTab::ProactivityLearning => show_proactivity_learning_tab(ui, state, learning, proactivity, &mut action),
                                    EditorTab::SkillsPerms => show_skills_perms_tab(ui, state, available_skills),
                                    EditorTab::Memory => show_memory_tab(ui, state, memory, &mut action),
                                    EditorTab::ConnectedApps => show_apps_tab(ui, state, apps, app_logos, &mut action),
                                }

                                ui.add_space(24.0);
                            });
                        });
                    });
            });

            // Footer bar.
            ui.painter().line_segment(
                [pos2(foot_rect.min.x, foot_rect.min.y + 0.5), pos2(foot_rect.max.x, foot_rect.min.y + 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(foot_rect.shrink2(vec2(24.0, 0.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    if let Some(id) = state.editing_id.clone() {
                        if state.confirm_delete {
                            ui.label(egui::RichText::new("Delete permanently?").font(bold_font(12.0)).color(ACCENT_RED()));
                            if ui.add(egui::Button::new(egui::RichText::new("Confirm Delete").color(Color32::WHITE)).fill(ACCENT_RED()).corner_radius(CornerRadius::same(8))).clicked() {
                                action.delete_agent = Some(id);
                            }
                            if ui.button("Cancel").clicked() {
                                state.confirm_delete = false;
                            }
                        } else if ui
                            .add(egui::Button::new(egui::RichText::new("Delete Agent").color(ACCENT_RED())).fill(BG_CARD()).corner_radius(CornerRadius::same(8)))
                            .clicked()
                        {
                            state.confirm_delete = true;
                        }
                    }

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let can_save = !state.name.trim().is_empty();
                        if ui
                            .add_enabled(
                                can_save,
                                egui::Button::new(egui::RichText::new(if is_editing { "Save Changes" } else { "Create Agent" }).font(bold_font(12.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                    .fill(if can_save { ACCENT_WHITE_BTN() } else { Color32::from_rgb(0x52, 0x52, 0x5B) })
                                    .corner_radius(CornerRadius::same(9))
                                    .min_size(vec2(124.0, 34.0)),
                            )
                            .clicked()
                        {
                            action.save = Some(state.build_payload());
                        }
                        if ui
                            .add(egui::Button::new("Cancel").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(9)).min_size(vec2(82.0, 34.0)))
                            .clicked()
                        {
                            action.close = true;
                        }
                    });
                });
            });
        });

    action
}

fn show_details_tab(
    ui: &mut egui::Ui,
    state: &mut AgentEditorState,
    is_editing: bool,
    models: Option<&ModelsCatalogResponse>,
    custom_connections: &[CustomConnectionProfile],
    time: f64,
    action: &mut AgentEditorAction,
) {
    // 1. Ready-Made Pikpam Specialist Templates (when creating).
    if !is_editing {
        card_frame(ui, |ui| {
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new("Ready-Made Pikpam Specialists").font(bold_font(14.0)).color(TEXT_PRIMARY()));
                    ui.label(egui::RichText::new("Start from an official role template or deploy the entire 10-agent team at once.").font(regular_font(11.5)).color(TEXT_MUTED()));
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Create all 10 specialists (Team)").font(bold_font(11.5)).color(Color32::WHITE))
                                .fill(ACCENT_PURPLE())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(205.0, 30.0)),
                        )
                        .clicked()
                    {
                        action.create_all_team = true;
                    }
                });
            });
            ui.add_space(10.0);
            ui.horizontal_wrapped(|ui| {
                for tpl in PIKPAM_TEMPLATES {
                    let is_sel = state.name == tpl.name;
                    let (r, resp) = ui.allocate_exact_size(vec2(166.0, 56.0), Sense::click());
                    let accent = parse_hex_color(Some(tpl.color), ACCENT_BLUE());
                    ui.painter().rect_filled(r, CornerRadius::same(10), if is_sel { with_alpha(accent, 38) } else if resp.hovered() { BG_ELEVATED() } else { BG_INPUT() });
                    ui.painter().rect_stroke(r, CornerRadius::same(10), Stroke::new(1.0, if is_sel { accent } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    let av_r = Rect::from_center_size(pos2(r.min.x + 26.0, r.center().y), vec2(34.0, 34.0));
                    paint_clay_avatar(ui.ctx(), ui.painter(), av_r, Some(tpl.shape), Some(tpl.color), AvatarExpression::Idle, time, 0.0);
                    ui.painter().text(pos2(r.min.x + 50.0, r.min.y + 21.0), Align2::LEFT_CENTER, tpl.name, bold_font(12.0), TEXT_PRIMARY());
                    let role_short = tpl.label.split('·').nth(1).unwrap_or("").trim();
                    ui.painter().text(pos2(r.min.x + 50.0, r.min.y + 37.0), Align2::LEFT_CENTER, role_short, regular_font(10.5), TEXT_MUTED());
                    if resp.clicked() {
                        state.apply_template(tpl);
                    }
                }
            });
        });
        ui.add_space(14.0);
    }

    // 2. Identity & Real Character Picker.
    card_frame(ui, |ui| {
        let active_accent = parse_hex_color(Some(&state.color), ACCENT_BLUE());
        ui.horizontal(|ui| {
            let (pr, _) = ui.allocate_exact_size(vec2(64.0, 64.0), Sense::hover());
            ui.painter().rect_filled(pr, CornerRadius::same(16), with_alpha(active_accent, 22));
            ui.painter().rect_stroke(pr, CornerRadius::same(16), Stroke::new(1.2, with_alpha(active_accent, 110)), StrokeKind::Inside);
            paint_clay_avatar(ui.ctx(), ui.painter(), pr.shrink(3.0), Some(&state.shape), Some(&state.color), AvatarExpression::Happy, time, 0.0);
            ui.add_space(12.0);
            ui.vertical(|ui| {
                ui.label(egui::RichText::new("Character & Appearance").font(bold_font(14.0)).color(TEXT_PRIMARY()));
                ui.label(egui::RichText::new("Choose one of the 10 real Agent Gitu characters and customize its color or upload a portrait.").font(regular_font(11.5)).color(TEXT_MUTED()));
                if let Some(id) = state.editing_id.clone() {
                    ui.add_space(4.0);
                    ui.horizontal(|ui| {
                        if ui.button("Upload PNG/JPG Avatar").clicked() {
                            if let Some(path) = rfd::FileDialog::new().add_filter("Images", &["png", "jpg", "jpeg"]).pick_file() {
                                if let Ok(bytes) = std::fs::read(&path) {
                                    if bytes.len() <= 4 * 1024 * 1024 {
                                        let mime = if path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("png")) {
                                            "image/png"
                                        } else {
                                            "image/jpeg"
                                        };
                                        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                                        action.upload_avatar = Some((id.clone(), format!("data:{mime};base64,{b64}")));
                                    }
                                }
                            }
                        }
                        if ui.button("Reset Avatar").clicked() {
                            action.remove_avatar = Some(id);
                        }
                    });
                }
            });
        });

        ui.add_space(12.0);
        ui.horizontal_wrapped(|ui| {
            let cur = resolve_character_key(Some(&state.shape));
            for (key, label) in CHARACTER_KEYS {
                let sel = cur == *key;
                let (cr, _) = ui.allocate_exact_size(vec2(58.0, 64.0), Sense::empty());
                let cresp = ui
                    .interact(cr, egui::Id::new(("agent_char_tile", *key)), Sense::click())
                    .on_hover_cursor(CursorIcon::PointingHand);
                ui.painter().rect_filled(
                    cr,
                    CornerRadius::same(10),
                    if sel { with_alpha(active_accent, 38) } else if cresp.hovered() { BG_ELEVATED() } else { BG_INPUT() },
                );
                ui.painter().rect_stroke(
                    cr,
                    CornerRadius::same(10),
                    Stroke::new(if sel { 1.5 } else { 1.0 }, if sel { active_accent } else { BORDER_SUBTLE() }),
                    StrokeKind::Inside,
                );
                paint_character_with_color(
                    ui.ctx(),
                    ui.painter(),
                    key,
                    if sel { Some(&state.color) } else { None },
                    pos2(cr.center().x, cr.min.y + 24.0),
                    36.0,
                );
                ui.painter().text(
                    pos2(cr.center().x, cr.max.y - 11.0),
                    Align2::CENTER_CENTER,
                    *label,
                    if sel { medium_font(10.0) } else { regular_font(10.0) },
                    if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if cresp.clicked() {
                    state.select_character(key);
                }
            }
        });

        ui.add_space(10.0);
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing.x = 6.0;
            ui.label(egui::RichText::new("Character color:").font(medium_font(11.5)).color(TEXT_MUTED()));
            for hex in AVATAR_SWATCHES {
                let col = parse_hex_color(Some(hex), ACCENT_BLUE());
                let sel = state.color.eq_ignore_ascii_case(hex);
                let (sr, _) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::empty());
                let sresp = ui
                    .interact(sr, egui::Id::new(("agent_accent_swatch", *hex)), Sense::click())
                    .on_hover_cursor(CursorIcon::PointingHand)
                    .on_hover_text(*hex);
                let radius = if sel { 9.5 } else if sresp.hovered() { 9.2 } else { 8.0 };
                ui.painter().circle_filled(sr.center(), radius, col);
                if sel {
                    ui.painter().circle_stroke(sr.center(), 12.0, Stroke::new(1.8, TEXT_PRIMARY()));
                    paint_check(ui.painter(), sr.center(), 8.5, Color32::WHITE);
                } else if sresp.hovered() {
                    ui.painter().circle_stroke(sr.center(), 11.5, Stroke::new(1.2, BORDER_STRONG()));
                }
                if sresp.clicked() {
                    state.select_color(hex);
                }
            }
            ui.add_space(4.0);
            let mut hex_edit = state.color.clone();
            let resp = ui.add(
                egui::TextEdit::singleline(&mut hex_edit)
                    .desired_width(74.0)
                    .font(mono_font(11.0))
                    .hint_text("#ff6b57"),
            );
            if resp.changed() {
                if let Some(norm) = normalize_avatar_hex(&hex_edit) {
                    state.select_color(&norm);
                } else {
                    state.color = hex_edit;
                }
            }
        });

        ui.add_space(14.0);
        ui.columns(2, |cols| {
            field_label(&mut cols[0], "Name", true, None);
            styled_text_input(&mut cols[0], &mut state.name, "e.g. Forge", false, f32::INFINITY);
            field_label(&mut cols[1], "Tagline", false, None);
            styled_text_input(&mut cols[1], &mut state.tagline, "e.g. Full-Stack Coding Engineer", false, f32::INFINITY);
        });
        ui.add_space(10.0);
        field_label(ui, "Description", false, None);
        styled_text_input(ui, &mut state.description, "Short summary of what this agent handles", false, f32::INFINITY);

        ui.add_space(12.0);
        ui.horizontal(|ui| {
            field_label(ui, "System Instructions", false, None);
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let label = if state.refining { "Refining..." } else { "Refine with AI" };
                let enabled = !state.refining && !state.system_prompt.trim().is_empty();
                let (wr, wresp) = ui.allocate_exact_size(vec2(108.0, 26.0), Sense::click());
                let wresp = wresp.on_hover_cursor(if enabled { CursorIcon::PointingHand } else { CursorIcon::Default });
                let bg = if enabled {
                    if wresp.hovered() { with_alpha(ACCENT_PURPLE(), 70) } else { with_alpha(ACCENT_PURPLE(), 42) }
                } else {
                    BG_ELEVATED()
                };
                let fg = if enabled { ACCENT_PURPLE() } else { TEXT_FAINT() };
                ui.painter().rect_filled(wr, CornerRadius::same(8), bg);
                ui.painter().rect_stroke(wr, CornerRadius::same(8), Stroke::new(1.0, if enabled { with_alpha(ACCENT_PURPLE(), 100) } else { BORDER_HAIRLINE() }), StrokeKind::Inside);
                paint_wand(ui.painter(), pos2(wr.min.x + 15.0, wr.center().y), 12.0, fg);
                ui.painter().text(pos2(wr.min.x + 28.0, wr.center().y), Align2::LEFT_CENTER, label, bold_font(11.0), fg);
                if enabled && wresp.clicked() {
                    state.refining = true;
                    action.refine_prompt = Some(state.system_prompt.clone());
                }
            });
        });
        styled_multiline_input(ui, &mut state.system_prompt, "Define this teammate's goals, tool habits, and boundaries...", 4);

        ui.add_space(14.0);
        field_label(ui, "Computer Mode", false, Some("Choose where this teammate runs desktop & browser actions."));
        ui.add_space(4.0);
        ui.columns(2, |cols| {
            for (idx, (use_host, title, sub)) in [
                (true, "My Laptop (Host PC)", "Acts directly on this Windows desktop with your approval."),
                (false, "Private Desktop", "Runs in an isolated cloud or container desktop environment."),
            ]
            .into_iter()
            .enumerate()
            {
                let ui_c = &mut cols[idx];
                let sel = state.use_host_computer == use_host;
                let (cr, resp) = ui_c.allocate_exact_size(vec2(ui_c.available_width(), 64.0), Sense::click());
                let resp = resp.on_hover_cursor(CursorIcon::PointingHand);
                ui_c.painter().rect_filled(cr, CornerRadius::same(11), if sel { card_highlight_bg() } else if resp.hovered() { BG_HOVER() } else { BG_INPUT() });
                ui_c.painter().rect_stroke(cr, CornerRadius::same(11), Stroke::new(if sel { 1.5 } else { 1.0 }, if sel { ACCENT_BLUE() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                paint_monitor(ui_c.painter(), pos2(cr.min.x + 22.0, cr.center().y), 16.0, if sel { ACCENT_BLUE() } else { TEXT_MUTED() });
                ui_c.painter().text(pos2(cr.min.x + 42.0, cr.min.y + 22.0), Align2::LEFT_CENTER, title, bold_font(12.0), TEXT_PRIMARY());
                ui_c.painter().text(pos2(cr.min.x + 42.0, cr.min.y + 42.0), Align2::LEFT_CENTER, sub, regular_font(10.5), TEXT_MUTED());
                if resp.clicked() {
                    state.use_host_computer = use_host;
                }
            }
        });

        if !state.use_host_computer && !custom_connections.is_empty() {
            ui.add_space(10.0);
            field_label(ui, "Remote Cloud Desktop (SSH Connection)", false, Some("Optional saved SSH/cloud connection for this agent's private desktop."));
            let cur_lbl = custom_connections
                .iter()
                .find(|c| c.id == state.cloud_connection_id)
                .map(|c| c.label.as_str())
                .unwrap_or("Default local/managed private desktop");
            egui::ComboBox::from_id_salt("agent_cloud_conn_combo")
                .selected_text(cur_lbl)
                .show_ui(ui, |ui| {
                    if ui.selectable_label(state.cloud_connection_id.is_empty(), "Default local/managed private desktop").clicked() {
                        state.cloud_connection_id.clear();
                    }
                    for conn in custom_connections {
                        let sel = state.cloud_connection_id == conn.id;
                        if ui.selectable_label(sel, format!("{} ({})", conn.label, conn.provider)).clicked() {
                            state.cloud_connection_id = conn.id.clone();
                        }
                    }
                });
        }

        ui.add_space(12.0);
        field_label(ui, "Model & Reasoning Effort", false, None);
        ui.horizontal(|ui| {
            for eff in ["low", "medium", "high", "max"] {
                let sel = state.effort == eff;
                let lbl = match eff {
                    "low" => "Low",
                    "high" => "High",
                    "max" => "Max",
                    _ => "Medium",
                };
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(lbl).font(if sel { bold_font(11.5) } else { medium_font(11.5) }).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }))
                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(14))
                            .min_size(vec2(60.0, 28.0)),
                    )
                    .clicked()
                {
                    state.effort = eff.to_string();
                }
            }
            ui.add_space(10.0);
            if let Some(cat) = models {
                let connected = cat.connected_providers();
                egui::ComboBox::from_id_salt("agent_model_combo")
                    .selected_text(if state.model.is_empty() { "Workspace default" } else { state.model.as_str() })
                    .show_ui(ui, |ui| {
                        if ui.selectable_label(state.model.is_empty(), "Workspace default").clicked() {
                            state.provider.clear();
                            state.model.clear();
                        }
                        if connected.is_empty() {
                            ui.label(egui::RichText::new("No connected providers (configure in Settings)").font(regular_font(11.0)).color(TEXT_MUTED()));
                        } else {
                            for p in connected {
                                for m in &p.models {
                                    if ui.selectable_label(state.model == m.id, format!("{} · {}", p.label, m.display_label())).clicked() {
                                        state.provider = p.id.clone();
                                        state.model = m.id.clone();
                                    }
                                }
                            }
                        }
                    });
            }
        });
    });
}

fn show_personality_tab(ui: &mut egui::Ui, state: &mut AgentEditorState) {
    card_frame(ui, |ui| {
        ui.label(egui::RichText::new("Personality & Communication").font(bold_font(14.5)).color(TEXT_PRIMARY()));
        ui.label(egui::RichText::new("Tune how this teammate speaks, collaborates, and takes initiative.").font(regular_font(11.5)).color(TEXT_MUTED()));
        ui.add_space(10.0);

        ui.horizontal(|ui| {
            ui.allocate_ui_with_layout(vec2(92.0, 28.0), egui::Layout::left_to_right(egui::Align::Center), |ui| {
                ui.label(egui::RichText::new("Tone").font(medium_font(12.0)).color(TEXT_SECONDARY()));
            });
            for opt in ["warm", "direct", "playful", "calm", "executive"] {
                let sel = state.personality.tone == opt;
                let cap = {
                    let mut c = opt.chars();
                    match c.next() {
                        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
                        None => String::new(),
                    }
                };
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(cap).font(if sel { bold_font(11.5) } else { medium_font(11.5) }).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(14))
                            .min_size(vec2(0.0, 28.0)),
                    )
                    .clicked()
                {
                    state.personality.tone = opt.to_string();
                }
            }
        });
        ui.add_space(6.0);

        // Server-exact proactivity enum: reactive | suggest | proactive
        let cur_pro = normalize_proactivity(&state.personality.proactivity);
        ui.horizontal(|ui| {
            ui.allocate_ui_with_layout(vec2(92.0, 28.0), egui::Layout::left_to_right(egui::Align::Center), |ui| {
                ui.label(egui::RichText::new("Proactivity").font(medium_font(12.0)).color(TEXT_SECONDARY()));
            });
            for (val, lbl, tip) in [
                ("reactive", "Follow my lead", "Complete requested tasks directly without unsolicited suggestions"),
                ("suggest", "Suggest next steps", "Finish requested tasks and offer useful next steps when evidence is handy"),
                ("proactive", "Proactive", "Take initiative, keep you informed, and propose concrete next steps"),
            ] {
                let sel = cur_pro == val;
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(lbl).font(if sel { bold_font(11.5) } else { medium_font(11.5) }).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(14))
                            .min_size(vec2(0.0, 28.0)),
                    )
                    .on_hover_text(tip)
                    .clicked()
                {
                    state.personality.proactivity = val.to_string();
                }
            }
        });
        ui.add_space(8.0);

        field_label(ui, "Communication Style", false, Some("Custom communication guidance (up to 500 characters) or pick a preset."));
        ui.horizontal(|ui| {
            for (preset_lbl, preset_val) in [
                ("Concise", "Clear, concise, and direct."),
                ("Balanced", "Balanced, structured, and helpful."),
                ("Detailed", "Thorough explanations with concrete reasoning."),
            ] {
                if ui
                    .add(egui::Button::new(egui::RichText::new(preset_lbl).font(regular_font(11.0)).color(TEXT_SECONDARY())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(10)))
                    .clicked()
                {
                    state.personality.communication_style = preset_val.to_string();
                }
            }
        });
        ui.add_space(4.0);
        styled_multiline_input(ui, &mut state.personality.communication_style, "Clear, concise, and warm...", 2);

        ui.add_space(8.0);
        field_label(ui, "Working Habits", false, None);
        styled_multiline_input(ui, &mut state.personality.habits, "Working habits, sign-off style, or verification routines...", 2);

        ui.add_space(10.0);
        field_label(ui, "Traits", false, None);
        ui.horizontal_wrapped(|ui| {
            let mut rem = None;
            for (i, tr) in state.personality.traits.iter().enumerate() {
                egui::Frame::NONE
                    .fill(BG_ELEVATED())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(14))
                    .inner_margin(egui::Margin::symmetric(10, 4))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 5.0;
                            ui.label(egui::RichText::new(tr).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                            let (xr, xresp) = ui.allocate_exact_size(vec2(12.0, 12.0), Sense::click());
                            let xresp = xresp.on_hover_cursor(CursorIcon::PointingHand);
                            paint_close(ui.painter(), xr.center(), 8.0, TEXT_MUTED());
                            if xresp.clicked() {
                                rem = Some(i);
                            }
                        });
                    });
            }
            if let Some(i) = rem {
                state.personality.traits.remove(i);
            }
        });
        ui.add_space(4.0);
        ui.horizontal(|ui| {
            let r = styled_text_input(ui, &mut state.trait_input, "Add trait (e.g. concise, analytical)", false, 260.0);
            let add_enter = r.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
            if (ui.add(egui::Button::new("+ Add").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() || add_enter)
                && !state.trait_input.trim().is_empty()
            {
                state.personality.traits.push(state.trait_input.trim().to_string());
                state.trait_input.clear();
            }
        });
    });

    ui.add_space(14.0);
    card_frame(ui, |ui| {
        ui.label(egui::RichText::new("Assigned Roles").font(bold_font(14.5)).color(TEXT_PRIMARY()));
        ui.label(egui::RichText::new("Define responsibilities and mark a primary role for routing.").font(regular_font(11.5)).color(TEXT_MUTED()));
        ui.add_space(8.0);
        let mut del_idx = None;
        for (i, r) in state.roles.iter().enumerate() {
            let is_primary = state.primary_role_id.as_deref() == Some(r.id.as_str())
                || (state.primary_role_id.is_none() && i == 0);
            egui::Frame::NONE
                .fill(if is_primary { card_highlight_bg() } else { BG_INPUT() })
                .stroke(Stroke::new(1.0, if is_primary { ACCENT_BLUE() } else { BORDER_SUBTLE() }))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(12))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new(format!("{} — {}", r.name, r.title)).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                if is_primary {
                                    paint_status_pill(ui, "Primary", ACCENT_BLUE());
                                }
                            });
                            if !r.responsibilities.is_empty() {
                                ui.label(egui::RichText::new(&r.responsibilities).font(regular_font(11.5)).color(TEXT_MUTED()));
                            }
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.add(egui::Button::new(egui::RichText::new("Remove").color(ACCENT_RED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                                del_idx = Some(i);
                            }
                            if !is_primary && ui.add(egui::Button::new("Set Primary").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                                state.primary_role_id = Some(r.id.clone());
                            }
                        });
                    });
                });
            ui.add_space(6.0);
        }
        if let Some(i) = del_idx {
            let removed_id = state.roles.remove(i).id;
            if state.primary_role_id.as_deref() == Some(removed_id.as_str()) {
                state.primary_role_id = state.roles.first().map(|r| r.id.clone());
            }
        }
        ui.add_space(8.0);
        ui.columns(2, |cols| {
            field_label(&mut cols[0], "Role name", true, None);
            styled_text_input(&mut cols[0], &mut state.new_role_name, "e.g. Deploy Lead", false, f32::INFINITY);
            field_label(&mut cols[1], "Title", false, None);
            styled_text_input(&mut cols[1], &mut state.new_role_title, "e.g. Release Manager", false, f32::INFINITY);
        });
        ui.add_space(6.0);
        field_label(ui, "Responsibilities", false, None);
        ui.horizontal(|ui| {
            let w = (ui.available_width() - 104.0).max(160.0);
            styled_text_input(ui, &mut state.new_role_resp, "What this role owns...", false, w);
            if ui
                .add_enabled(
                    !state.new_role_name.trim().is_empty(),
                    egui::Button::new(egui::RichText::new("+ Add Role").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(92.0, 32.0)),
                )
                .clicked()
            {
                let id = uuid::Uuid::new_v4().to_string();
                if state.roles.is_empty() {
                    state.primary_role_id = Some(id.clone());
                }
                state.roles.push(TeammateRole {
                    id,
                    name: state.new_role_name.trim().to_string(),
                    title: state.new_role_title.trim().to_string(),
                    responsibilities: state.new_role_resp.trim().to_string(),
                    ..Default::default()
                });
                state.new_role_name.clear();
                state.new_role_title.clear();
                state.new_role_resp.clear();
            }
        });
    });
}

fn show_proactivity_learning_tab(
    ui: &mut egui::Ui,
    state: &mut AgentEditorState,
    learning: Option<&CoworkLearningResponse>,
    proactivity: Option<&CoworkProactivityResponse>,
    action: &mut AgentEditorAction,
) {
    // Hydrate local editor draft once server data arrives.
    if !state.learning_loaded {
        if let Some(l) = learning {
            state.learning_mode = if l.mode.is_empty() { "reactive".to_string() } else { l.mode.clone() };
            state.learning_consolidate = l.consolidate;
            state.learning_skill_approval = l.skill_approval;
            state.learning_review_every = if l.review_every.is_empty() { "1d".to_string() } else { l.review_every.clone() };
            state.learning_loaded = true;
        }
    }
    if !state.proactivity_loaded {
        if let Some(p) = proactivity {
            state.proactivity_settings = p.settings.clone();
            state.proactivity_daily_cost_str = format!("{:.2}", p.settings.daily_cost_usd);
            state.proactivity_loaded = true;
        }
    }

    // 1. Per-Agent Proactivity Behavior (saved on agent profile).
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(egui::RichText::new("Agent Proactivity Mode").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.label(
                    egui::RichText::new("Controls how proactive this teammate is during conversations (saved with Save Changes).")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add(egui::Button::new("Sync from server").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                    state.learning_loaded = false;
                    state.proactivity_loaded = false;
                    action.load_proactivity_learning = true;
                }
            });
        });
        ui.add_space(10.0);
        let cur_pro = normalize_proactivity(&state.personality.proactivity);
        ui.columns(3, |cols| {
            for (idx, (val, title, desc)) in [
                ("reactive", "Follow my lead", "Only complete what you explicitly ask."),
                ("suggest", "Suggest next steps", "Offer relevant next steps from current context."),
                ("proactive", "Proactive", "Take initiative, surface blockers & propose actions."),
            ]
            .into_iter()
            .enumerate()
            {
                let c = &mut cols[idx];
                let sel = cur_pro == val;
                let (r, resp) = c.allocate_exact_size(vec2(c.available_width(), 64.0), Sense::click());
                let resp = resp.on_hover_cursor(CursorIcon::PointingHand);
                c.painter().rect_filled(r, CornerRadius::same(10), if sel { card_highlight_bg() } else if resp.hovered() { BG_HOVER() } else { BG_INPUT() });
                c.painter().rect_stroke(r, CornerRadius::same(10), Stroke::new(if sel { 1.4 } else { 1.0 }, if sel { ACCENT_BLUE() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                c.painter().text(pos2(r.min.x + 12.0, r.min.y + 22.0), Align2::LEFT_CENTER, title, bold_font(12.0), TEXT_PRIMARY());
                c.painter().text(pos2(r.min.x + 12.0, r.min.y + 42.0), Align2::LEFT_CENTER, desc, regular_font(10.0), TEXT_MUTED());
                if resp.clicked() {
                    state.personality.proactivity = val.to_string();
                }
            }
        });
    });

    ui.add_space(14.0);

    // 2. Server Auto-Learning Settings (/api/cowork/learning).
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(egui::RichText::new("Auto-Learning (On / Off)").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.label(
                    egui::RichText::new("Control whether agents automatically learn reusable patterns, consolidate memory, and draft skills.")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let is_on = state.learning_mode != "off";
                paint_status_pill(
                    ui,
                    if state.learning_mode == "proactive" {
                        "Proactive"
                    } else if is_on {
                        "On · Each task"
                    } else {
                        "Off"
                    },
                    if is_on { ACCENT_GREEN() } else { TEXT_MUTED() },
                );
            });
        });
        ui.add_space(10.0);

        ui.horizontal(|ui| {
            ui.label(egui::RichText::new("Learning mode:").font(medium_font(12.0)).color(TEXT_SECONDARY()));
            for (val, lbl) in [("off", "Off"), ("reactive", "On (Each task)"), ("proactive", "On (Proactive review)")] {
                let sel = state.learning_mode == val;
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(lbl).font(if sel { bold_font(11.5) } else { medium_font(11.5) }).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(14))
                            .min_size(vec2(0.0, 28.0)),
                    )
                    .clicked()
                {
                    state.learning_mode = val.to_string();
                }
            }
        });
        ui.add_space(10.0);

        for (idx, (title, sub, val, id)) in [
            ("Consolidate Memory", "Merge duplicate durable facts and clean up older notes automatically", &mut state.learning_consolidate, "learn_cons"),
            ("Require Skill Approval", "Ask for your approval before agents save or update shared skills", &mut state.learning_skill_approval, "learn_appr"),
        ]
        .into_iter()
        .enumerate()
        {
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(sub).font(regular_font(11.0)).color(TEXT_MUTED()));
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            paint_toggle_switch(ui, val, (id, idx));
                        });
                    });
                });
            ui.add_space(5.0);
        }

        if state.learning_mode == "proactive" {
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Proactive review cadence:").font(medium_font(12.0)).color(TEXT_SECONDARY()));
                for cad in ["6h", "12h", "1d", "3d", "7d"] {
                    let sel = state.learning_review_every == cad;
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(cad).font(medium_font(11.0)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(42.0, 26.0)),
                        )
                        .clicked()
                    {
                        state.learning_review_every = cad.to_string();
                    }
                }
            });
        }

        ui.add_space(10.0);
        ui.horizontal(|ui| {
            if ui
                .add(
                    egui::Button::new(egui::RichText::new("Save Learning Settings").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(160.0, 30.0)),
                )
                .clicked()
            {
                action.save_learning = Some(json!({
                    "mode": state.learning_mode,
                    "consolidate": state.learning_consolidate,
                    "review": state.learning_mode == "proactive",
                    "reviewEvery": state.learning_review_every,
                    "skillApproval": state.learning_skill_approval,
                }));
            }
        });

        if let Some(l) = learning {
            if !l.recent.is_empty() {
                ui.add_space(12.0);
                ui.label(
                    egui::RichText::new(format!("Recent Learning & Skills ({})", l.recent.len()))
                        .font(bold_font(12.0))
                        .color(TEXT_SECONDARY()),
                );
                ui.add_space(6.0);
                for item in l.recent.iter().take(12) {
                    let (badge, col) = match item.kind.as_str() {
                        "skill_created" => ("Skill created", ACCENT_GREEN()),
                        "skill_updated" => ("Skill improved", ACCENT_GREEN()),
                        "skill_staged" => ("Skill staged", ACCENT_AMBER()),
                        "pattern_promoted" => ("Pattern learned", ACCENT_PURPLE()),
                        "pattern_recorded" => ("Learned", ACCENT_PURPLE()),
                        _ => ("Remembered", ACCENT_BLUE()),
                    };
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(8))
                        .inner_margin(egui::Margin::symmetric(10, 7))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.horizontal(|ui| {
                                paint_status_pill(ui, badge, col);
                                ui.label(egui::RichText::new(&item.title).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if let Some(an) = item.agent_name.as_deref().filter(|s| !s.trim().is_empty()) {
                                        ui.label(egui::RichText::new(an).font(regular_font(10.5)).color(TEXT_MUTED()));
                                    }
                                });
                            });
                            if let Some(det) = item.detail.as_deref().filter(|s| !s.trim().is_empty()) {
                                ui.add_space(2.0);
                                ui.label(egui::RichText::new(det).font(regular_font(10.5)).color(TEXT_MUTED()));
                            }
                        });
                    ui.add_space(4.0);
                }
            }
        }
    });

    ui.add_space(14.0);

    // 3. Server Proactivity & Auto-Review Preferences (/api/cowork/proactivity).
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(egui::RichText::new("Proactive Reviews & Quiet Hours").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.label(
                    egui::RichText::new("Server-enforced background checks, automatic coding reviews, quiet hours, and daily safety caps.")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                paint_status_pill(
                    ui,
                    if state.proactivity_settings.enabled { "Enabled" } else { "Paused" },
                    if state.proactivity_settings.enabled { ACCENT_GREEN() } else { TEXT_MUTED() },
                );
            });
        });
        ui.add_space(10.0);

        for (idx, (title, sub, val, id)) in [
            (
                "Proactive Suggestions & Connected-App Reviews",
                "Allow proactive checks across assigned connected apps within daily limits",
                &mut state.proactivity_settings.enabled,
                "pro_enabled",
            ),
            (
                "Auto-Review Completed Coding Tasks & UI",
                "Automatically inspect completed coding runs and trigger up to two repair passes for verified defects",
                &mut state.proactivity_settings.auto_review,
                "pro_autorev",
            ),
        ]
        .into_iter()
        .enumerate()
        {
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(sub).font(regular_font(11.0)).color(TEXT_MUTED()));
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            paint_toggle_switch(ui, val, (id, idx));
                        });
                    });
                });
            ui.add_space(5.0);
        }

        ui.add_space(8.0);
        ui.columns(2, |cols| {
            cols[0].horizontal(|ui| {
                ui.label(egui::RichText::new("Quiet hours start:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.quiet_start).range(0..=23).suffix(":00"));
                ui.label(egui::RichText::new("End:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.quiet_end).range(0..=23).suffix(":00"));
            });
            cols[1].horizontal(|ui| {
                ui.label(egui::RichText::new("Morning brief:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.morning_hour).range(0..=23).suffix(":00"));
                ui.label(egui::RichText::new("Evening:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.evening_hour).range(0..=23).suffix(":00"));
            });
        });
        ui.add_space(6.0);
        ui.columns(2, |cols| {
            cols[0].horizontal(|ui| {
                ui.label(egui::RichText::new("Daily notices:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.daily_notifications).range(0..=100));
                ui.label(egui::RichText::new("Review calls:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.daily_model_calls).range(0..=100));
            });
            cols[1].horizontal(|ui| {
                ui.label(egui::RichText::new("Daily jobs:").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                ui.add(egui::DragValue::new(&mut state.proactivity_settings.daily_jobs).range(0..=100));
                ui.label(egui::RichText::new("Cost cap ($):").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                styled_text_input(ui, &mut state.proactivity_daily_cost_str, "1.00", false, 70.0);
            });
        });
        ui.add_space(6.0);
        field_label(ui, "Time Zone", false, None);
        styled_text_input(ui, &mut state.proactivity_settings.timezone, "e.g. Africa/Nairobi or America/New_York", false, 280.0);

        if let Some(p) = proactivity {
            ui.add_space(10.0);
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(8))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.label(
                        egui::RichText::new(format!(
                            "Today: {} notices · {} review model calls · {} scheduled jobs · ${:.3} priced spend",
                            p.daily.notifications, p.daily.calls, p.daily.jobs, p.daily.cost_usd
                        ))
                        .font(regular_font(11.0))
                        .color(TEXT_MUTED()),
                    );
                    if !p.reviews.is_empty() {
                        ui.add_space(4.0);
                        for rev in &p.reviews {
                            let st = rev.status.as_deref().unwrap_or("Not checked yet");
                            ui.label(
                                egui::RichText::new(format!("• {} — {}", rev.agent_name, st))
                                    .font(regular_font(10.5))
                                    .color(TEXT_SECONDARY()),
                            );
                        }
                    }
                });
        }

        ui.add_space(10.0);
        if ui
            .add(
                egui::Button::new(egui::RichText::new("Save Proactivity Settings").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                    .fill(ACCENT_WHITE_BTN())
                    .corner_radius(CornerRadius::same(8))
                    .min_size(vec2(180.0, 30.0)),
            )
            .clicked()
        {
            let cost = state
                .proactivity_daily_cost_str
                .trim()
                .parse::<f64>()
                .unwrap_or(state.proactivity_settings.daily_cost_usd)
                .clamp(0.0, 100.0);
            state.proactivity_settings.daily_cost_usd = cost;
            action.save_proactivity = Some(json!({
                "enabled": state.proactivity_settings.enabled,
                "autoReview": state.proactivity_settings.auto_review,
                "quietStart": state.proactivity_settings.quiet_start,
                "quietEnd": state.proactivity_settings.quiet_end,
                "morningHour": state.proactivity_settings.morning_hour,
                "eveningHour": state.proactivity_settings.evening_hour,
                "dailyNotifications": state.proactivity_settings.daily_notifications,
                "dailyModelCalls": state.proactivity_settings.daily_model_calls,
                "dailyCostUsd": cost,
                "dailyJobs": state.proactivity_settings.daily_jobs,
                "timezone": state.proactivity_settings.timezone.trim(),
            }));
        }
    });
}

fn show_skills_perms_tab(
    ui: &mut egui::Ui,
    state: &mut AgentEditorState,
    available_skills: &[SkillItem],
) {
    card_frame(ui, |ui| {
        ui.label(egui::RichText::new("Permissions & Execution Access").font(bold_font(14.5)).color(TEXT_PRIMARY()));
        ui.label(egui::RichText::new("Control what actions this teammate can take autonomously.").font(regular_font(11.5)).color(TEXT_MUTED()));
        ui.add_space(10.0);

        let rows: [(&str, &str, &mut bool, &str); 7] = [
            ("Chief of Staff", "Coordinates & delegates tasks to other specialists", &mut state.chief_of_staff, "perm_cos"),
            ("Delegate Only", "Orchestrates team work instead of editing files directly", &mut state.delegate_only, "perm_del"),
            ("Allow Shell Commands", "Runs terminal commands without asking each time", &mut state.allow_shell, "perm_sh"),
            ("Allow File Writes", "Creates and modifies files in the active workspace", &mut state.allow_writes, "perm_wr"),
            ("Allow Config Changes", "Modifies workspace settings and environment configuration", &mut state.allow_config, "perm_cfg"),
            ("Use Host Computer", "Can operate this Windows desktop when requested", &mut state.use_host_computer, "perm_host"),
            ("Allow Computer Switch", "May switch between Local PC and Private Desktop", &mut state.allow_computer_switch, "perm_sw"),
        ];
        for (idx, (title, sub, val, id)) in rows.into_iter().enumerate() {
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                            ui.label(egui::RichText::new(sub).font(regular_font(11.0)).color(TEXT_MUTED()));
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            paint_toggle_switch(ui, val, (id, idx));
                        });
                    });
                });
            ui.add_space(5.0);
        }
    });

    ui.add_space(14.0);
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(egui::RichText::new(format!("Skills ({} enabled)", state.skills.len())).font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.label(egui::RichText::new("Enable specialized capabilities this agent can invoke.").font(regular_font(11.5)).color(TEXT_MUTED()));
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                styled_text_input(ui, &mut state.skill_filter, "Filter skills...", false, 200.0);
            });
        });
        ui.add_space(10.0);
        let filter = state.skill_filter.trim().to_ascii_lowercase();
        let mut names: Vec<(String, String)> = available_skills
            .iter()
            .map(|s| (s.name.clone(), s.description.clone()))
            .collect();
        for builtin in ["pikpam-ecosystem", "browser-workflow", "productivity", "frontend-design", "team-design"] {
            if !names.iter().any(|(n, _)| n == builtin) {
                names.push((builtin.to_string(), "Built-in Pikpam capability".to_string()));
            }
        }
        names.retain(|(n, d)| filter.is_empty() || n.to_ascii_lowercase().contains(&filter) || d.to_ascii_lowercase().contains(&filter));

        let avail_w = ui.available_width();
        let gap = 10.0_f32;
        let cols = if avail_w >= 540.0 { 2 } else { 1 };
        let cw = (avail_w - gap * (cols - 1) as f32) / cols as f32;
        let ch = 64.0_f32;
        for row in names.chunks(cols) {
            let (rr, _) = ui.allocate_exact_size(vec2(avail_w, ch), Sense::empty());
            for (ci, (name, desc)) in row.iter().enumerate() {
                let enabled = state.skills.iter().any(|s| s == name);
                let cr = Rect::from_min_size(pos2(rr.min.x + ci as f32 * (cw + gap), rr.min.y), vec2(cw, ch));
                let resp = ui.interact(cr, egui::Id::new(("ag_skill_card", name)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
                ui.painter().rect_filled(cr, CornerRadius::same(10), if enabled { card_highlight_bg() } else if resp.hovered() { BG_HOVER() } else { BG_INPUT() });
                ui.painter().rect_stroke(cr, CornerRadius::same(10), Stroke::new(1.0, if enabled { ACCENT_BLUE() } else { BORDER_HAIRLINE() }), StrokeKind::Inside);

                let chk = Rect::from_center_size(pos2(cr.max.x - 22.0, cr.center().y), vec2(20.0, 20.0));
                ui.painter().circle_filled(chk.center(), 9.0, if enabled { ACCENT_BLUE() } else { BG_ELEVATED() });
                if enabled {
                    paint_check(ui.painter(), chk.center(), 10.0, Color32::WHITE);
                } else {
                    ui.painter().circle_stroke(chk.center(), 9.0, Stroke::new(1.0, BORDER_STRONG()));
                }
                ui.painter().text(pos2(cr.min.x + 12.0, cr.min.y + 22.0), Align2::LEFT_CENTER, name, bold_font(12.0), TEXT_PRIMARY());
                let max_d = (((cr.width() - 56.0) / 5.9) as usize).max(18);
                let clip: String = if desc.chars().count() > max_d {
                    format!("{}…", desc.chars().take(max_d - 1).collect::<String>())
                } else {
                    desc.clone()
                };
                ui.painter().text(pos2(cr.min.x + 12.0, cr.min.y + 43.0), Align2::LEFT_CENTER, clip, regular_font(10.5), TEXT_MUTED());
                if resp.clicked() {
                    if enabled {
                        state.skills.retain(|s| s != name);
                    } else {
                        state.skills.push(name.clone());
                    }
                }
            }
            ui.add_space(gap);
        }
    });
}

fn show_memory_tab(
    ui: &mut egui::Ui,
    state: &mut AgentEditorState,
    memory: &[AgentMemoryEntry],
    action: &mut AgentEditorAction,
) {
    let Some(agent_id) = state.editing_id.clone() else { return };
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(egui::RichText::new(format!("Agent Memory ({})", memory.len())).font(bold_font(14.5)).color(TEXT_PRIMARY()));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add(egui::Button::new("Refresh").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                    action.load_memory = Some(agent_id.clone());
                }
            });
        });
        ui.add_space(8.0);
        ui.horizontal(|ui| {
            let input_w = (ui.available_width() - 210.0).max(160.0);
            styled_text_input(ui, &mut state.new_memory_claim, "Add a durable fact, rule, or preference...", false, input_w);
            egui::ComboBox::from_id_salt("mem_kind_combo")
                .width(110.0)
                .selected_text(&state.new_memory_kind)
                .show_ui(ui, |ui| {
                    for k in ["fact", "preference", "rule", "note"] {
                        ui.selectable_value(&mut state.new_memory_kind, k.to_string(), k);
                    }
                });
            if ui
                .add_enabled(
                    !state.new_memory_claim.trim().is_empty(),
                    egui::Button::new(egui::RichText::new("+ Add").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(72.0, 32.0)),
                )
                .clicked()
            {
                action.add_memory = Some((
                    agent_id.clone(),
                    state.new_memory_claim.trim().to_string(),
                    state.new_memory_kind.clone(),
                ));
                state.new_memory_claim.clear();
            }
        });
        ui.add_space(10.0);
        ui.horizontal(|ui| {
            styled_text_input(ui, &mut state.memory_search, "Search memories...", false, 240.0);
            ui.add_space(8.0);
            for (val, lbl) in [("all", "All"), ("fact", "Fact"), ("preference", "Preference"), ("rule", "Rule"), ("note", "Note")] {
                let sel = state.memory_kind_filter == val;
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(lbl).font(medium_font(11.0)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }))
                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .corner_radius(CornerRadius::same(12)),
                    )
                    .clicked()
                {
                    state.memory_kind_filter = val.to_string();
                }
            }
        });
        ui.add_space(10.0);
        let q = state.memory_search.trim().to_ascii_lowercase();
        let filtered: Vec<&AgentMemoryEntry> = memory
            .iter()
            .filter(|m| {
                let mk = m.kind.to_ascii_lowercase();
                let kind_ok = match state.memory_kind_filter.as_str() {
                    "all" => true,
                    "fact" => matches!(mk.as_str(), "fact" | "project" | "architecture"),
                    "preference" => matches!(mk.as_str(), "preference" | "project_convention"),
                    "rule" => matches!(mk.as_str(), "rule" | "constraint"),
                    "note" => matches!(mk.as_str(), "note" | "lesson" | "decision" | "pattern" | "evidence" | "observation" | "task" | "task_result" | "failure"),
                    other => mk == other,
                };
                kind_ok && (q.is_empty() || m.claim.to_ascii_lowercase().contains(&q))
            })
            .collect();
        if filtered.is_empty() {
            ui.label(egui::RichText::new(if memory.is_empty() { "No memories stored for this agent yet." } else { "No memories match your filter." }).font(regular_font(12.0)).color(TEXT_MUTED()));
        } else {
            for m in filtered {
                let kind_col = match m.kind.to_ascii_lowercase().as_str() {
                    "rule" | "constraint" => ACCENT_RED(),
                    "preference" | "project_convention" => ACCENT_BLUE(),
                    "note" | "lesson" | "pattern" | "evidence" => ACCENT_GREEN(),
                    _ => ACCENT_AMBER(),
                };
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::same(12))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.horizontal(|ui| {
                                    paint_status_pill(ui, &m.kind, kind_col);
                                    if !m.created_at.is_empty() {
                                        ui.label(egui::RichText::new(&m.created_at).font(mono_font(10.0)).color(TEXT_FAINT()));
                                    }
                                });
                                ui.add_space(3.0);
                                ui.label(egui::RichText::new(&m.claim).font(regular_font(12.5)).color(TEXT_PRIMARY()));
                            });
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.add(egui::Button::new(egui::RichText::new("Delete").color(ACCENT_RED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                                    action.delete_memory = Some((agent_id.clone(), m.id.clone()));
                                }
                            });
                        });
                    });
                ui.add_space(6.0);
            }
        }
    });
}

fn show_apps_tab(
    ui: &mut egui::Ui,
    state: &mut AgentEditorState,
    apps: Option<&ConnectedAppsResponse>,
    app_logos: &mut AppLogoCache,
    action: &mut AgentEditorAction,
) {
    let Some(agent_id) = state.editing_id.clone() else { return };
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(egui::RichText::new("Connected Apps & Mailboxes").font(bold_font(14.5)).color(TEXT_PRIMARY()));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(
                            egui::RichText::new("+ Connect Mailbox")
                                .font(medium_font(11.5))
                                .color(ACCENT_WHITE_BTN_TEXT()),
                        )
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(7))
                        .min_size(vec2(130.0, 28.0)),
                    )
                    .clicked()
                {
                    action.connect_app = Some(("mail".to_string(), agent_id.clone()));
                }
                ui.add_space(6.0);
                styled_text_input(ui, &mut state.app_search, "Search apps...", false, 200.0);
            });
        });
        ui.add_space(10.0);
        if let Some(a) = apps {
            let q = state.app_search.trim().to_ascii_lowercase();
            app_logos.remember_service_logos(&a.services);
            let assigned_accounts = a.all_assigned_accounts();
            let available_accounts = a.all_available_accounts();
            if !assigned_accounts.is_empty() {
                ui.label(egui::RichText::new("Assigned to this Agent").font(bold_font(11.5)).color(TEXT_SECONDARY()));
                ui.add_space(6.0);
                for acc in &assigned_accounts {
                    let svc = a.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&acc.toolkit));
                    let name = if acc.toolkit.eq_ignore_ascii_case("mail") {
                        "Mailbox"
                    } else {
                        svc.map(|s| s.name.as_str()).unwrap_or(&acc.toolkit)
                    };
                    let detail = acc
                        .address
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| acc.label.as_deref().filter(|s| !s.trim().is_empty()))
                        .or_else(|| acc.alias.as_deref().filter(|s| !s.trim().is_empty()))
                        .unwrap_or(&acc.id);
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(9))
                        .inner_margin(egui::Margin::symmetric(10, 8))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.horizontal(|ui| {
                                let (lr, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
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
                                    ui.label(egui::RichText::new(name).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                                    ui.label(egui::RichText::new(detail).font(regular_font(10.5)).color(TEXT_MUTED()));
                                });
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Remove").font(regular_font(11.0)).color(ACCENT_RED()))
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7))
                                                .min_size(vec2(66.0, 26.0)),
                                        )
                                        .clicked()
                                    {
                                        action.disconnect_app = Some((agent_id.clone(), acc.id.clone()));
                                    }
                                    ui.add_space(6.0);
                                    paint_status_pill(
                                        ui,
                                        if acc.disabled { "Disabled" } else { &acc.status },
                                        if acc.status.eq_ignore_ascii_case("active") && !acc.disabled {
                                            ACCENT_GREEN()
                                        } else {
                                            ACCENT_AMBER()
                                        },
                                    );
                                });
                            });
                        });
                    ui.add_space(5.0);
                }
                ui.add_space(10.0);
            }
            if !available_accounts.is_empty() {
                ui.label(
                    egui::RichText::new("Existing Workspace Accounts & Mailboxes (Assign to this Agent)")
                        .font(bold_font(11.5))
                        .color(TEXT_SECONDARY()),
                );
                ui.add_space(6.0);
                for acc in &available_accounts {
                    let svc = a.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&acc.toolkit));
                    let name = if acc.toolkit.eq_ignore_ascii_case("mail") {
                        "Mailbox"
                    } else {
                        svc.map(|s| s.name.as_str()).unwrap_or(&acc.toolkit)
                    };
                    let detail = acc
                        .address
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| acc.label.as_deref().filter(|s| !s.trim().is_empty()))
                        .or_else(|| acc.alias.as_deref().filter(|s| !s.trim().is_empty()))
                        .unwrap_or(&acc.id);
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(9))
                        .inner_margin(egui::Margin::symmetric(10, 8))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.horizontal(|ui| {
                                let (lr, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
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
                                    ui.label(egui::RichText::new(detail).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                                    ui.label(egui::RichText::new(format!("{name} · Connected in workspace")).font(regular_font(10.5)).color(TEXT_MUTED()));
                                });
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("Assign")
                                                    .font(bold_font(11.5))
                                                    .color(ACCENT_WHITE_BTN_TEXT()),
                                            )
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(7))
                                            .min_size(vec2(74.0, 26.0)),
                                        )
                                        .clicked()
                                    {
                                        action.assign_app = Some((agent_id.clone(), acc.id.clone()));
                                    }
                                });
                            });
                        });
                    ui.add_space(5.0);
                }
                ui.add_space(10.0);
            }
            if !a.services.is_empty() {
                ui.label(egui::RichText::new("Available Services").font(bold_font(11.5)).color(TEXT_SECONDARY()));
                ui.add_space(6.0);
                let avail_w = ui.available_width();
                let gap = 8.0_f32;
                let cols = if avail_w >= 640.0 { 3 } else if avail_w >= 400.0 { 2 } else { 1 };
                let cw = (avail_w - gap * (cols - 1) as f32) / cols as f32;
                let filtered: Vec<_> = a
                    .services
                    .iter()
                    .filter(|s| q.is_empty() || s.name.to_ascii_lowercase().contains(&q) || s.slug.to_ascii_lowercase().contains(&q))
                    .take(36)
                    .collect();
                for row in filtered.chunks(cols) {
                    let (rr, _) = ui.allocate_exact_size(vec2(avail_w, 50.0), Sense::empty());
                    for (ci, svc) in row.iter().enumerate() {
                        let cr = Rect::from_min_size(pos2(rr.min.x + ci as f32 * (cw + gap), rr.min.y), vec2(cw, 50.0));
                        let resp = ui.interact(cr, egui::Id::new(("ag_ed_svc", &svc.slug)), Sense::click());
                        ui.painter().rect_filled(cr, CornerRadius::same(9), if resp.hovered() { BG_ELEVATED() } else { BG_INPUT() });
                        ui.painter().rect_stroke(cr, CornerRadius::same(9), Stroke::new(1.0, if resp.hovered() { BORDER_SUBTLE() } else { BORDER_HAIRLINE() }), StrokeKind::Inside);
                        let lr = Rect::from_center_size(pos2(cr.min.x + 24.0, cr.center().y), vec2(28.0, 28.0));
                        app_logos.paint_logo_tile(
                            ui.painter(),
                            lr,
                            &svc.name,
                            &svc.slug,
                            svc.logo.as_deref(),
                            None,
                            &mut action.fetch_logo_urls,
                        );
                        let max_c = (((cr.max.x - lr.max.x - 16.0) / 6.8) as usize).max(8);
                        let disp: String = if svc.name.chars().count() > max_c {
                            format!("{}…", svc.name.chars().take(max_c - 1).collect::<String>())
                        } else {
                            svc.name.clone()
                        };
                        ui.painter().text(pos2(lr.max.x + 10.0, cr.center().y), Align2::LEFT_CENTER, disp, medium_font(12.0), TEXT_PRIMARY());
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if resp.clicked() {
                            action.connect_app = Some((svc.slug.clone(), agent_id.clone()));
                        }
                    }
                    ui.add_space(gap);
                }
            }
        } else {
            ui.label(egui::RichText::new("Connect to a server to manage app integrations.").font(regular_font(12.0)).color(TEXT_MUTED()));
        }
    });
}

fn show_profile_hero(
    ui: &mut egui::Ui,
    state: &AgentEditorState,
    time: f64,
    action: &mut AgentEditorAction,
) {
    card_frame(ui, |ui| {
        ui.horizontal(|ui| {
            let (av_r, _) = ui.allocate_exact_size(vec2(64.0, 64.0), Sense::hover());
            let tile = av_r;
            ui.painter().rect_filled(tile, CornerRadius::same(16), BG_ELEVATED());
            ui.painter().rect_stroke(tile, CornerRadius::same(16), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
            paint_clay_avatar(ui.ctx(), ui.painter(), tile.shrink(4.0), Some(&state.shape), Some(&state.color), AvatarExpression::Idle, time, 0.0);
            ui.add_space(12.0);
            ui.vertical(|ui| {
                ui.spacing_mut().item_spacing.y = 3.0;
                ui.label(egui::RichText::new(if state.name.trim().is_empty() { "Unnamed Agent" } else { state.name.trim() }).font(bold_font(20.0)).color(TEXT_PRIMARY()));
                if !state.tagline.trim().is_empty() {
                    ui.label(egui::RichText::new(state.tagline.trim()).font(regular_font(12.5)).color(TEXT_MUTED()));
                }
                ui.horizontal_wrapped(|ui| {
                    if state.chief_of_staff {
                        paint_status_pill(ui, "Chief of Staff", ACCENT_PURPLE());
                    }
                    if state.allow_shell {
                        paint_status_pill(ui, "Shell", ACCENT_AMBER());
                    }
                    if state.allow_writes {
                        paint_status_pill(ui, "Writes", ACCENT_GREEN());
                    }
                    paint_status_pill(
                        ui,
                        if state.use_host_computer { "Host PC" } else { "Private Desktop" },
                        ACCENT_BLUE(),
                    );
                });
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if let Some(id) = state.editing_id.clone() {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Start Chat").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(16))
                                .min_size(vec2(104.0, 34.0)),
                        )
                        .clicked()
                    {
                        action.open_chat_with_agent = Some(id);
                    }
                }
            });
        });
    });
}

fn card_frame(ui: &mut egui::Ui, body: impl FnOnce(&mut egui::Ui)) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(16))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            body(ui);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_editor_payload_includes_profile_and_primary_role() {
        let mut st = AgentEditorState::default();
        st.name = "Forge".into();
        st.tagline = "Engineer".into();
        st.use_host_computer = false;
        st.allow_computer_switch = true;
        st.skills = vec!["pikpam-ecosystem".into()];
        st.roles = vec![
            TeammateRole { id: "r1".into(), name: "Lead".into(), title: "Dev".into(), ..Default::default() },
            TeammateRole { id: "r2".into(), name: "QA".into(), title: "Tester".into(), ..Default::default() },
        ];
        st.primary_role_id = Some("r2".into());
        st.personality.tone = "direct".into();

        let payload = st.build_payload();
        assert_eq!(payload["name"], "Forge");
        assert_eq!(payload["useHostComputer"], false);
        assert_eq!(payload["allowComputerSwitch"], true);
        assert_eq!(payload["primaryRoleId"], "r2");
        assert_eq!(payload["personality"]["tone"], "direct");
        assert_eq!(payload["personality"]["proactivity"], "suggest");
        assert_eq!(payload["skills"][0], "pikpam-ecosystem");
        assert_eq!(normalize_proactivity("helpful"), "suggest");
        assert_eq!(normalize_proactivity("proactive"), "proactive");
        assert_eq!(normalize_proactivity("quiet"), "reactive");
    }

    #[test]
    fn create_agent_preserves_custom_character_color_across_shape_changes() {
        let mut st = AgentEditorState::default();
        st.open_create();
        st.name = "Kira".into();
        st.select_color("#3FD68F");
        assert_eq!(st.color, "#3fd68f");
        assert!(st.custom_color_picked);

        // Switching character shape must preserve the color the user picked.
        st.select_character("nova");
        assert_eq!(st.shape, "nova");
        assert_eq!(st.color, "#3fd68f");

        let payload = st.build_payload();
        assert_eq!(payload["avatar"]["shape"], "dot-nova");
        assert_eq!(payload["avatar"]["color"], "#3fd68f");

        // Before picking a custom color, selecting a shape adopts that shape's default accent.
        let mut fresh = AgentEditorState::default();
        fresh.open_create();
        fresh.select_character("block");
        assert_eq!(fresh.color, "#4c7df0");
    }
}
