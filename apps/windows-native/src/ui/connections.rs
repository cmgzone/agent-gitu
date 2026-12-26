use crate::models::{
    ConnectedAppAccount, ConnectedAppAuthConfig, ConnectedAppsResponse, ConnectedServiceItem,
    CustomConnectionProfile, Teammate,
};
use crate::theme::{
    bold_font, field_label, medium_font, mono_font, paint_modal_backdrop, paint_status_pill,
    regular_font, styled_text_input, styled_text_input_opts, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
    BG_HOVER, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED,
    TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{
    paint_check, paint_close, paint_eye, paint_eye_off, paint_key, paint_link, paint_plug,
    paint_plus, paint_refresh, paint_search, paint_trash,
};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Margin, Rect, Sense, Stroke,
    StrokeKind,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ConnectionsCategory {
    #[default]
    AppsAccounts,
    CustomApis,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum AppsSubTab {
    #[default]
    Available,
    Connected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum CustomAuthMode {
    #[default]
    Auto,
    Bearer,
    Header,
    Query,
    Structured,
}

impl CustomAuthMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Auto => "Service default",
            Self::Bearer => "Bearer token",
            Self::Header => "API key in a header",
            Self::Query => "API key in URL query",
            Self::Structured => "Structured credentials",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct CustomConnectionPreset {
    pub id: &'static str,
    pub name: &'static str,
    pub url: &'static str,
    pub docs: &'static str,
    pub path: &'static str,
    pub capability: &'static str,
    pub readonly_url: bool,
    pub search_hint: bool,
}

pub const CUSTOM_CONNECTION_PRESETS: &[CustomConnectionPreset] = &[
    CustomConnectionPreset {
        id: "custom",
        name: "Custom HTTP API",
        url: "",
        docs: "",
        path: "",
        capability: "connection.discover",
        readonly_url: false,
        search_hint: false,
    },
    CustomConnectionPreset {
        id: "github",
        name: "GitHub",
        url: "https://api.github.com",
        docs: "https://docs.github.com/en/rest",
        path: "/user",
        capability: "connection.discover",
        readonly_url: false,
        search_hint: false,
    },
    CustomConnectionPreset {
        id: "coolify",
        name: "Coolify",
        url: "",
        docs: "https://coolify.io/docs/api-reference",
        path: "/api/v1/servers",
        capability: "servers.read",
        readonly_url: false,
        search_hint: false,
    },
    CustomConnectionPreset {
        id: "vercel",
        name: "Vercel",
        url: "https://api.vercel.com",
        docs: "https://vercel.com/docs/rest-api",
        path: "/v9/projects",
        capability: "projects.read",
        readonly_url: false,
        search_hint: false,
    },
    CustomConnectionPreset {
        id: "brave",
        name: "Brave Search API",
        url: "https://api.search.brave.com",
        docs: "https://api-dashboard.search.brave.com/app/documentation/web-search/get-started",
        path: "/res/v1/web/search",
        capability: "web.search",
        readonly_url: true,
        search_hint: true,
    },
    CustomConnectionPreset {
        id: "tavily",
        name: "Tavily Search API",
        url: "https://api.tavily.com",
        docs: "https://docs.tavily.com/documentation/api-reference/endpoint/search",
        path: "/",
        capability: "web.search",
        readonly_url: true,
        search_hint: true,
    },
];

pub fn find_preset(id: &str) -> &'static CustomConnectionPreset {
    CUSTOM_CONNECTION_PRESETS
        .iter()
        .find(|p| p.id.eq_ignore_ascii_case(id))
        .unwrap_or(&CUSTOM_CONNECTION_PRESETS[0])
}

#[derive(Debug, Clone)]
pub struct CustomConnectionModalState {
    pub open: bool,
    pub editing_id: Option<String>,
    pub editing_profile: Option<CustomConnectionProfile>,
    pub preset_id: String,
    pub label: String,
    pub base_url: String,
    pub token: String,
    pub show_token: bool,
    pub advanced_open: bool,
    pub documentation_url: String,
    pub validation_path: String,
    pub capabilities: String,
    pub auth_mode: CustomAuthMode,
    pub auth_header: String,
    pub auth_prefix: String,
    pub auth_param: String,
    pub structured_auth_json: Option<String>,
    pub saving: bool,
    pub testing: bool,
    pub saved_awaiting_retry: bool,
    pub status_text: Option<String>,
    pub status_is_error: bool,
}

impl Default for CustomConnectionModalState {
    fn default() -> Self {
        Self {
            open: false,
            editing_id: None,
            editing_profile: None,
            preset_id: "custom".to_string(),
            label: String::new(),
            base_url: String::new(),
            token: String::new(),
            show_token: false,
            advanced_open: false,
            documentation_url: String::new(),
            validation_path: "/".to_string(),
            capabilities: "connection.discover".to_string(),
            auth_mode: CustomAuthMode::Auto,
            auth_header: String::new(),
            auth_prefix: String::new(),
            auth_param: "api_key".to_string(),
            structured_auth_json: None,
            saving: false,
            testing: false,
            saved_awaiting_retry: false,
            status_text: None,
            status_is_error: false,
        }
    }
}

impl CustomConnectionModalState {
    pub fn open_create(&mut self) {
        *self = Self {
            open: true,
            ..Default::default()
        };
    }

    pub fn open_edit(&mut self, profile: &CustomConnectionProfile) {
        let preset_match = CUSTOM_CONNECTION_PRESETS
            .iter()
            .find(|p| p.id.eq_ignore_ascii_case(&profile.provider))
            .map(|p| p.id)
            .unwrap_or("custom");

        let val_path = profile
            .operations
            .iter()
            .find(|op| op.id == "validate")
            .or_else(|| {
                profile
                    .operations
                    .iter()
                    .find(|op| op.method.eq_ignore_ascii_case("GET") && op.risk == "read")
            })
            .map(|op| op.path.clone())
            .unwrap_or_else(|| "/".to_string());

        let (auth_mode, auth_header, auth_prefix, auth_param, structured_auth_json) =
            match profile.auth.as_ref() {
                Some(v) => match v.get("type").and_then(|t| t.as_str()).unwrap_or("auto") {
                    "bearer" => (CustomAuthMode::Bearer, String::new(), String::new(), "api_key".into(), None),
                    "header" => (
                        CustomAuthMode::Header,
                        v.get("header").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                        v.get("prefix").and_then(|x| x.as_str()).unwrap_or("").to_string(),
                        "api_key".into(),
                        None,
                    ),
                    "query" => (
                        CustomAuthMode::Query,
                        String::new(),
                        String::new(),
                        v.get("param").and_then(|x| x.as_str()).unwrap_or("api_key").to_string(),
                        None,
                    ),
                    "basic" | "headers" | "oauth2" => (
                        CustomAuthMode::Structured,
                        String::new(),
                        String::new(),
                        "api_key".into(),
                        Some(v.to_string()),
                    ),
                    _ => (CustomAuthMode::Auto, String::new(), String::new(), "api_key".into(), None),
                },
                None => (CustomAuthMode::Auto, String::new(), String::new(), "api_key".into(), None),
            };

        *self = Self {
            open: true,
            editing_id: Some(profile.id.clone()),
            editing_profile: Some(profile.clone()),
            preset_id: preset_match.to_string(),
            label: profile.label.clone(),
            base_url: profile.base_url.clone(),
            token: String::new(),
            show_token: false,
            advanced_open: true,
            documentation_url: profile.documentation_url.clone().unwrap_or_default(),
            validation_path: val_path,
            capabilities: if profile.capabilities.is_empty() {
                "connection.discover".to_string()
            } else {
                profile.capabilities.join(", ")
            },
            auth_mode,
            auth_header,
            auth_prefix,
            auth_param,
            structured_auth_json,
            saving: false,
            testing: false,
            saved_awaiting_retry: false,
            status_text: None,
            status_is_error: false,
        };
    }

    pub fn apply_preset(&mut self, preset_id: &str) {
        let preset = find_preset(preset_id);
        let prev_name = find_preset(&self.preset_id).name;
        let label_matches_any_preset = self.label.trim().is_empty()
            || self.label == prev_name
            || CUSTOM_CONNECTION_PRESETS.iter().any(|p| p.name == self.label);
        self.preset_id = preset.id.to_string();
        self.base_url = preset.url.to_string();
        self.documentation_url = preset.docs.to_string();
        self.validation_path = if preset.path.is_empty() {
            "/".to_string()
        } else {
            preset.path.to_string()
        };
        self.capabilities = preset.capability.to_string();
        self.auth_mode = CustomAuthMode::Auto;
        self.auth_header.clear();
        self.auth_prefix.clear();
        self.structured_auth_json = None;
        if label_matches_any_preset {
            self.label = if preset.id == "custom" {
                String::new()
            } else {
                preset.name.to_string()
            };
        }
        if preset.search_hint {
            self.status_is_error = false;
            self.status_text = Some(
                "Research uses this API without opening the browser. The connection test runs one search."
                    .to_string(),
            );
        } else {
            self.status_text = None;
        }
    }

    pub fn build_payload(&self) -> Result<Value, String> {
        let label = self.label.trim();
        if label.is_empty() {
            return Err("Connection name is required.".to_string());
        }
        let base_url = self.base_url.trim();
        if base_url.is_empty() {
            return Err("API address is required.".to_string());
        }
        let parsed_url = url::Url::parse(base_url)
            .map_err(|_| "Enter a valid API address starting with https:// (or http://localhost).".to_string())?;
        if !matches!(parsed_url.scheme(), "https" | "http") {
            return Err("API address must use https:// (or http:// for localhost).".to_string());
        }
        if self.editing_id.is_none() && self.token.trim().is_empty() {
            return Err("API key or access token is required.".to_string());
        }

        let preset = find_preset(&self.preset_id);
        let mut caps: Vec<String> = self
            .capabilities
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if caps.is_empty() {
            caps.push(preset.capability.to_string());
        }

        let provider = if let Some(ref prof) = self.editing_profile {
            prof.provider.clone()
        } else {
            derive_provider_slug(preset.id, base_url)?
        };

        let auth_val = build_auth_value(
            self.auth_mode,
            &self.auth_header,
            &self.auth_prefix,
            &self.auth_param,
            self.structured_auth_json.as_deref(),
        )?;

        let val_path = if self.validation_path.trim().is_empty() {
            "/".to_string()
        } else {
            self.validation_path.trim().to_string()
        };

        let mut ops: Vec<Value> = Vec::new();
        if let Some(ref prof) = self.editing_profile {
            for op in &prof.operations {
                if op.id != "validate" && caps.iter().any(|c| c == &op.capability) {
                    ops.push(json!({
                        "id": op.id,
                        "label": op.label,
                        "capability": op.capability,
                        "method": op.method,
                        "path": op.path,
                        "risk": op.risk,
                    }));
                }
            }
        }
        ops.push(json!({
            "id": "validate",
            "label": "Test connection",
            "capability": caps[0],
            "method": "GET",
            "path": val_path,
            "risk": "read",
        }));

        let mut obj = serde_json::Map::new();
        if let Some(id) = self.editing_id.as_deref().filter(|s| !s.is_empty()) {
            obj.insert("id".into(), json!(id));
        }
        obj.insert("label".into(), json!(label));
        obj.insert("provider".into(), json!(provider));
        obj.insert("baseUrl".into(), json!(base_url));
        if !self.documentation_url.trim().is_empty() {
            obj.insert("documentationUrl".into(), json!(self.documentation_url.trim()));
        }
        if let Some(a) = auth_val {
            obj.insert("auth".into(), a);
        }
        obj.insert("capabilities".into(), json!(caps));
        obj.insert("operations".into(), Value::Array(ops));
        if !self.token.trim().is_empty() {
            obj.insert("token".into(), json!(self.token.trim()));
        }
        Ok(Value::Object(obj))
    }
}

pub fn derive_provider_slug(preset_id: &str, base_url: &str) -> Result<String, String> {
    if preset_id != "custom" && !preset_id.trim().is_empty() {
        return Ok(preset_id.trim().to_ascii_lowercase());
    }
    let parsed = url::Url::parse(base_url.trim())
        .map_err(|_| "Enter a valid API address.".to_string())?;
    let host = parsed
        .host_str()
        .ok_or_else(|| "API address must include a hostname.".to_string())?
        .to_ascii_lowercase();
    let mut sanitized = String::with_capacity(host.len());
    let mut last_dash = false;
    for ch in host.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            sanitized.push(ch);
            last_dash = ch == '-';
        } else if !last_dash {
            sanitized.push('-');
            last_dash = true;
        }
    }
    let trimmed = sanitized.trim_matches('-');
    let slug = format!("api-{trimmed}");
    Ok(slug.chars().take(63).collect())
}

pub fn build_auth_value(
    mode: CustomAuthMode,
    header: &str,
    prefix: &str,
    param: &str,
    structured_json: Option<&str>,
) -> Result<Option<Value>, String> {
    match mode {
        CustomAuthMode::Auto => Ok(None),
        CustomAuthMode::Bearer => Ok(Some(json!({ "type": "bearer" }))),
        CustomAuthMode::Header => {
            let h = header.trim();
            if h.is_empty() {
                return Err("Authentication header is required for header auth.".to_string());
            }
            let mut obj = serde_json::Map::new();
            obj.insert("type".into(), json!("header"));
            obj.insert("header".into(), json!(h));
            if !prefix.trim().is_empty() {
                obj.insert("prefix".into(), json!(prefix.trim()));
            }
            Ok(Some(Value::Object(obj)))
        }
        CustomAuthMode::Query => {
            let p = if param.trim().is_empty() {
                "api_key"
            } else {
                param.trim()
            };
            Ok(Some(json!({ "type": "query", "param": p })))
        }
        CustomAuthMode::Structured => {
            if let Some(raw) = structured_json {
                let parsed: Value = serde_json::from_str(raw)
                    .map_err(|_| "The saved authentication fields changed. Reopen this connection.".to_string())?;
                Ok(Some(parsed))
            } else {
                Ok(None)
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct AppCredentialModalState {
    pub open: bool,
    pub service_slug: String,
    pub service_name: String,
    pub service_logo: Option<String>,
    pub agent_id: String,
    pub request_id: Option<String>,
    pub auth_config: ConnectedAppAuthConfig,
    pub values: HashMap<String, String>,
    pub alias: String,
    pub show_secrets: bool,
    pub submitting: bool,
    pub error: Option<String>,
}

impl AppCredentialModalState {
    pub fn open_for(service: &ConnectedServiceItem, auth: &ConnectedAppAuthConfig, agent_id: &str) -> Self {
        Self::open_for_request(service, auth, agent_id, None)
    }

    pub fn open_for_request(
        service: &ConnectedServiceItem,
        auth: &ConnectedAppAuthConfig,
        agent_id: &str,
        request_id: Option<String>,
    ) -> Self {
        Self {
            open: true,
            service_slug: service.slug.clone(),
            service_name: service.name.clone(),
            service_logo: service.logo.clone(),
            agent_id: agent_id.to_string(),
            request_id,
            auth_config: auth.clone(),
            values: HashMap::new(),
            alias: String::new(),
            show_secrets: false,
            submitting: false,
            error: None,
        }
    }
}

#[derive(Debug, Default)]
pub struct ConnectionsViewState {
    pub category: ConnectionsCategory,
    pub apps_tab: AppsSubTab,
    pub selected_agent_id: String,
    pub search_query: String,
    pub last_fetched_search: String,
    pub loading_more: bool,
    pub composio_key_input: String,
    pub testing_conn_ids: HashSet<String>,
    pub deleting_conn: Option<CustomConnectionProfile>,
    pub custom_modal: CustomConnectionModalState,
    pub cred_modal: AppCredentialModalState,
}

#[derive(Debug, Default)]
pub struct ConnectionsAction {
    pub load_apps: Option<(String, String, Option<String>, bool)>, // agent_id, search, cursor, append
    pub connect_app_oauth: Option<(String, String)>,               // service_slug, agent_id
    pub open_connect_mailbox: Option<String>,                      // optional agent_id
    pub connect_app_creds: Option<(String, String, String, String, HashMap<String, String>, Option<String>, Option<String>)>,
    pub assign_app: Option<(String, String)>,                      // agent_id, account_id
    pub disconnect_app: Option<(String, String)>,                  // agent_id, account_id
    pub revoke_permission: Option<String>,
    pub configure_composio: Option<String>,
    pub save_and_test_custom: Option<Value>,
    pub test_custom: Option<String>,
    pub delete_custom: Option<String>,
    pub refresh_all: bool,
    pub fetch_logo_urls: Vec<String>,
}

fn service_description(svc: &ConnectedServiceItem) -> String {
    if let Some(d) = svc.description.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        return d.to_string();
    }
    match svc.slug.to_ascii_lowercase().as_str() {
        "gmail" => "Read and manage the email you connect.",
        "github" => "Repository issues, pull requests, and code reviews.",
        "googledrive" => "Work with files, documents, and spreadsheets.",
        "googlecalendar" => "Plan meetings and manage your calendar.",
        "slack" => "Work across your channels and conversations.",
        "facebook" => "Manage the pages and posts you choose.",
        "instagram" => "Work with your content and audience.",
        "outlook" | "outlookemail" => "Read and manage your Outlook email.",
        "mail" => "Read and send from a mailbox you connect over IMAP/SMTP.",
        "notion" => "Find and update pages in your workspace.",
        "linear" => "Track issues, projects, and sprints with your team.",
        "discord" => "Read channels and coordinate messages across servers.",
        "stripe" => "Inspect payments, customers, invoices, and subscriptions.",
        "hubspot" => "Manage CRM contacts, companies, deals, and tickets.",
        "shopify" => "Work with products, orders, inventory, and customers.",
        "figma" => "Inspect design files, components, and comments.",
        _ => "",
    }
    .to_string()
}

fn format_toolkit_name(slug: &str) -> String {
    match slug.to_ascii_lowercase().as_str() {
        "github" => "GitHub".into(),
        "gmail" => "Gmail".into(),
        "googlecalendar" => "Google Calendar".into(),
        "googledrive" => "Google Drive".into(),
        "googlesheets" => "Google Sheets".into(),
        "googledocs" => "Google Docs".into(),
        "outlook" | "outlookemail" => "Outlook Email".into(),
        "mail" => "Mailbox".into(),
        "hubspot" => "HubSpot".into(),
        other => other
            .split(['_', '-'])
            .filter(|s| !s.is_empty())
            .map(|part| {
                let mut ch = part.chars();
                match ch.next() {
                    Some(first) => format!("{}{}", first.to_uppercase(), ch.as_str()),
                    None => String::new(),
                }
            })
            .collect::<Vec<_>>()
            .join(" "),
    }
}

fn service_matches(svc: &ConnectedServiceItem, query: &str) -> bool {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return true;
    }
    svc.name.to_ascii_lowercase().contains(&q)
        || svc.slug.to_ascii_lowercase().contains(&q)
        || svc
            .description
            .as_deref()
            .is_some_and(|d| d.to_ascii_lowercase().contains(&q))
}

fn is_oauth_auth(scheme: &str) -> bool {
    matches!(
        scheme.to_ascii_uppercase().as_str(),
        "OAUTH1" | "OAUTH2" | "DCR_OAUTH" | "CIMD_OAUTH" | "S2S_OAUTH2"
    )
}

fn is_credential_auth(scheme: &str) -> bool {
    matches!(
        scheme.to_ascii_uppercase().as_str(),
        "API_KEY" | "BEARER_TOKEN" | "BASIC"
    )
}

pub fn find_credential_auth_config(svc: &ConnectedServiceItem) -> Option<ConnectedAppAuthConfig> {
    svc.auth_configs
        .iter()
        .find(|c| is_credential_auth(&c.scheme))
        .cloned()
        .or_else(|| {
            svc.auth_schemes
                .iter()
                .find(|s| is_credential_auth(s))
                .map(|scheme| ConnectedAppAuthConfig {
                    id: String::new(),
                    scheme: scheme.clone(),
                    managed: false,
                    fields: Vec::new(),
                })
        })
}

pub fn service_requires_credential_modal(svc: &ConnectedServiceItem) -> Option<ConnectedAppAuthConfig> {
    let has_oauth = svc.auth_configs.iter().any(|c| {
        is_oauth_auth(&c.scheme) && !c.fields.iter().any(|f| f.required)
    }) || svc.auth_schemes.iter().any(|s| is_oauth_auth(s));
    if has_oauth {
        None
    } else {
        find_credential_auth_config(svc)
    }
}

fn account_status_visual(acc: &ConnectedAppAccount) -> (&'static str, Color32) {
    if acc.disabled {
        return ("DISABLED", TEXT_MUTED());
    }
    match acc.status.to_ascii_uppercase().as_str() {
        "ACTIVE" | "CONNECTED" => ("ACTIVE", ACCENT_GREEN()),
        "EXPIRED" | "PENDING" | "INITIATED" | "INITIALIZING" => ("EXPIRED", ACCENT_AMBER()),
        "FAILED" | "REVOKED" => ("FAILED", ACCENT_RED()),
        "UNKNOWN" | "UNAVAILABLE" => ("UNKNOWN", TEXT_MUTED()),
        _ => ("INACTIVE", TEXT_MUTED()),
    }
}

pub fn show_connections_section(
    ui: &mut egui::Ui,
    ctx: &egui::Context,
    state: &mut ConnectionsViewState,
    agents: &[Teammate],
    apps: Option<&ConnectedAppsResponse>,
    custom_conns: &[CustomConnectionProfile],
    app_logos: &mut AppLogoCache,
) -> ConnectionsAction {
    let mut action = ConnectionsAction::default();

    // Auto-select first teammate once loaded so scoped actions work immediately.
    if state.selected_agent_id.is_empty() {
        if let Some(first) = agents.first() {
            state.selected_agent_id = first.id.clone();
        }
    }

    if let Some(a) = apps {
        app_logos.remember_service_logos(&a.services);
    }

    // 1. Page header
    ui.horizontal(|ui| {
        let (badge_r, _) = ui.allocate_exact_size(vec2(38.0, 38.0), Sense::hover());
        ui.painter().rect_filled(badge_r, CornerRadius::same(10), with_alpha(ACCENT_BLUE(), 30));
        ui.painter().rect_stroke(badge_r, CornerRadius::same(10), Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 75)), StrokeKind::Inside);
        paint_link(ui.painter(), badge_r.center(), 18.0, Color32::from_rgb(0x93, 0xB4, 0xFF));

        ui.add_space(6.0);
        ui.vertical(|ui| {
            ui.spacing_mut().item_spacing.y = 2.0;
            ui.label(egui::RichText::new("Connections").font(bold_font(21.0)).color(TEXT_PRIMARY()));
            ui.label(
                egui::RichText::new("Connect apps, accounts, and custom APIs for your workspace.")
                    .font(regular_font(12.0))
                    .color(TEXT_MUTED()),
            );
        });

        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if state.category == ConnectionsCategory::CustomApis {
                let (ar, _) = ui.allocate_exact_size(vec2(138.0, 32.0), Sense::empty());
                let resp = ui.interact(ar, Id::new("conn_add_custom_top"), Sense::click());
                ui.painter().rect_filled(
                    ar,
                    CornerRadius::same(8),
                    if resp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() },
                );
                paint_plus(ui.painter(), pos2(ar.min.x + 16.0, ar.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
                ui.painter().text(
                    pos2(ar.min.x + 28.0, ar.center().y),
                    Align2::LEFT_CENTER,
                    "Add connection",
                    medium_font(12.0),
                    ACCENT_WHITE_BTN_TEXT(),
                );
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if resp.clicked() {
                    state.custom_modal.open_create();
                }
                ui.add_space(6.0);
            } else {
                let (mr, _) = ui.allocate_exact_size(vec2(142.0, 32.0), Sense::empty());
                let mresp = ui.interact(mr, Id::new("conn_connect_mailbox_top"), Sense::click());
                ui.painter().rect_filled(
                    mr,
                    CornerRadius::same(8),
                    if mresp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() },
                );
                paint_plus(ui.painter(), pos2(mr.min.x + 15.0, mr.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
                ui.painter().text(
                    pos2(mr.min.x + 28.0, mr.center().y),
                    Align2::LEFT_CENTER,
                    "Connect Mailbox",
                    medium_font(12.0),
                    ACCENT_WHITE_BTN_TEXT(),
                );
                if mresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if mresp.on_hover_text("Connect any IMAP / SMTP email account").clicked() {
                    action.open_connect_mailbox = Some(state.selected_agent_id.clone());
                }
                ui.add_space(6.0);
            }

            let (rr, _) = ui.allocate_exact_size(vec2(88.0, 32.0), Sense::empty());
            let rresp = ui.interact(rr, Id::new("conn_refresh_btn"), Sense::click());
            ui.painter().rect_filled(rr, CornerRadius::same(8), if rresp.hovered() { BG_HOVER() } else { BG_CARD() });
            ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, if rresp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
            paint_refresh(ui.painter(), pos2(rr.min.x + 15.0, rr.center().y), 12.0, TEXT_SECONDARY());
            ui.painter().text(pos2(rr.min.x + 28.0, rr.center().y), Align2::LEFT_CENTER, "Refresh", medium_font(12.0), TEXT_PRIMARY());
            if rresp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if rresp.clicked() {
                action.refresh_all = true;
            }
        });
    });

    ui.add_space(16.0);

    // 2. Category segmented tabs
    egui::Frame::NONE
        .fill(BG_INPUT())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::same(3))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 4.0;
                let tabs = [
                    (ConnectionsCategory::AppsAccounts, "Apps & accounts".to_string()),
                    (ConnectionsCategory::CustomApis, format!("Custom APIs ({})", custom_conns.len())),
                ];
                for (cat, label) in tabs {
                    let active = state.category == cat;
                    let fill = if active { BG_ELEVATED() } else { Color32::TRANSPARENT };
                    let stroke = if active { Stroke::new(1.0, BORDER_SUBTLE()) } else { Stroke::NONE };
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(label)
                                    .font(if active { medium_font(12.0) } else { regular_font(12.0) })
                                    .color(if active { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                            )
                            .fill(fill)
                            .stroke(stroke)
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(126.0, 28.0)),
                        )
                        .clicked()
                    {
                        state.category = cat;
                    }
                }
            });
        });

    ui.add_space(16.0);

    match state.category {
        ConnectionsCategory::AppsAccounts => {
            show_apps_accounts_tab(ui, state, agents, apps, app_logos, &mut action);
        }
        ConnectionsCategory::CustomApis => {
            show_custom_apis_tab(ui, state, custom_conns, app_logos, &mut action);
        }
    }

    // Modals rendered over the page
    show_custom_connection_modal(ctx, state, app_logos, &mut action);
    show_delete_custom_modal(ctx, state, &mut action);
    show_app_credential_modal(ctx, state, app_logos, &mut action);

    action
}

fn show_apps_accounts_tab(
    ui: &mut egui::Ui,
    state: &mut ConnectionsViewState,
    agents: &[Teammate],
    apps: Option<&ConnectedAppsResponse>,
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    let active_count = apps
        .map(|a| {
            a.all_assigned_accounts()
                .iter()
                .filter(|acc| acc.status.eq_ignore_ascii_case("ACTIVE") && !acc.disabled)
                .count()
        })
        .unwrap_or(0);

    // Control bar: sub-tabs, search, teammate selector
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(8.0, 8.0);

        // Sub-tabs
        for (tab, label) in [
            (AppsSubTab::Available, "Available".to_string()),
            (
                AppsSubTab::Connected,
                if active_count > 0 {
                    format!("Connected ({active_count})")
                } else {
                    "Connected".to_string()
                },
            ),
        ] {
            let active = state.apps_tab == tab;
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(label)
                            .font(if active { medium_font(12.0) } else { regular_font(12.0) })
                            .color(if active { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                    )
                    .fill(if active { ACCENT_WHITE_BTN() } else { BG_CARD() })
                    .stroke(Stroke::new(1.0, if active { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                    .corner_radius(CornerRadius::same(8))
                    .min_size(vec2(96.0, 32.0)),
                )
                .clicked()
            {
                state.apps_tab = tab;
            }
        }

        // Search input box
        let search_w = 240.0_f32;
        egui::Frame::NONE
            .fill(BG_INPUT())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(8))
            .inner_margin(Margin::symmetric(9, 6))
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    let (sr, _) = ui.allocate_exact_size(vec2(13.0, 13.0), Sense::hover());
                    paint_search(ui.painter(), sr.center(), 12.0, TEXT_MUTED());
                    let te = egui::TextEdit::singleline(&mut state.search_query)
                        .frame(false)
                        .font(regular_font(12.0))
                        .text_color(TEXT_PRIMARY())
                        .hint_text(egui::RichText::new("Search GitHub, Calendar, Slack…").color(TEXT_FAINT()))
                        .desired_width(search_w - 50.0);
                    let resp = ui.add(te);
                    if resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) {
                        state.last_fetched_search = state.search_query.trim().to_string();
                        action.load_apps = Some((
                            state.selected_agent_id.clone(),
                            state.last_fetched_search.clone(),
                            None,
                            false,
                        ));
                    }
                    if !state.search_query.is_empty() {
                        let (cr, cresp) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::click());
                        paint_close(ui.painter(), cr.center(), 10.0, if cresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if cresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if cresp.clicked() {
                            state.search_query.clear();
                            if !state.last_fetched_search.is_empty() {
                                state.last_fetched_search.clear();
                                action.load_apps = Some((
                                    state.selected_agent_id.clone(),
                                    String::new(),
                                    None,
                                    false,
                                ));
                            }
                        }
                    }
                });
            });

        if ui
            .add(
                egui::Button::new(egui::RichText::new("Search").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(8))
                    .min_size(vec2(64.0, 32.0)),
            )
            .clicked()
        {
            state.last_fetched_search = state.search_query.trim().to_string();
            action.load_apps = Some((
                state.selected_agent_id.clone(),
                state.last_fetched_search.clone(),
                None,
                false,
            ));
        }

        // Teammate selector
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let sel_name = agents
                .iter()
                .find(|a| a.id == state.selected_agent_id)
                .map(|a| a.name.as_str())
                .unwrap_or("All teammates");
            egui::ComboBox::from_id_salt("conn_teammate_selector")
                .selected_text(sel_name)
                .width(150.0)
                .show_ui(ui, |ui| {
                    if ui
                        .selectable_value(&mut state.selected_agent_id, String::new(), "All teammates")
                        .changed()
                    {
                        action.load_apps = Some((
                            String::new(),
                            state.search_query.trim().to_string(),
                            None,
                            false,
                        ));
                    }
                    for ag in agents {
                        if ui
                            .selectable_value(&mut state.selected_agent_id, ag.id.clone(), &ag.name)
                            .changed()
                        {
                            action.load_apps = Some((
                                ag.id.clone(),
                                state.search_query.trim().to_string(),
                                None,
                                false,
                            ));
                        }
                    }
                });
            ui.label(egui::RichText::new("For teammate").font(regular_font(11.5)).color(TEXT_MUTED()));
        });
    });

    ui.add_space(16.0);

    let Some(data) = apps else {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(Margin::same(22))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    let (ir, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                    paint_plug(ui.painter(), ir.center(), 16.0, TEXT_MUTED());
                    ui.label(
                        egui::RichText::new("Connect to a workspace server to load apps and accounts.")
                            .font(regular_font(12.5))
                            .color(TEXT_MUTED()),
                    );
                });
            });
        return;
    };

    if data.account_status_incomplete || data.catalog_unavailable {
        let msg = format!(
            "{}{}",
            if data.account_status_incomplete {
                "Some account statuses could not be checked. Saved access is preserved. "
            } else {
                ""
            },
            if data.catalog_unavailable {
                "The app catalog is temporarily unavailable."
            } else {
                ""
            }
        );
        egui::Frame::NONE
            .fill(with_alpha(ACCENT_AMBER(), 20))
            .stroke(Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 70)))
            .corner_radius(CornerRadius::same(10))
            .inner_margin(Margin::symmetric(12, 8))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.label(egui::RichText::new(msg.trim()).font(regular_font(11.5)).color(ACCENT_AMBER()));
            });
        ui.add_space(12.0);
    }

    // Native Mailboxes (IMAP / SMTP) work independently of Composio OAuth.
    // Always show saved & assigned mailboxes so users can assign an existing mailbox to any teammate.
    if !data.mail.accounts.is_empty() || !data.mail.available.is_empty() {
        let sel_agent_name = agents
            .iter()
            .find(|a| a.id == state.selected_agent_id)
            .map(|a| a.name.as_str())
            .unwrap_or("teammate");
        ui.label(egui::RichText::new("Mailboxes (IMAP / SMTP)").font(bold_font(14.5)).color(TEXT_PRIMARY()));
        ui.label(
            egui::RichText::new("Assign an already-connected mailbox to this teammate or remove their access without re-entering credentials.")
                .font(regular_font(11.5))
                .color(TEXT_MUTED()),
        );
        ui.add_space(8.0);
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(Margin::same(12))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                for acc in &data.mail.accounts {
                    let detail = acc
                        .address
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| acc.label.as_deref().filter(|s| !s.trim().is_empty()))
                        .unwrap_or(&acc.id);
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(egui::RichText::new(detail).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                            ui.label(
                                egui::RichText::new(format!("Assigned to {sel_agent_name}"))
                                    .font(regular_font(10.5))
                                    .color(ACCENT_GREEN()),
                            );
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if !state.selected_agent_id.is_empty()
                                && ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Remove").font(regular_font(11.0)).color(ACCENT_RED()))
                                            .fill(BG_ELEVATED())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(7))
                                            .min_size(vec2(68.0, 26.0)),
                                    )
                                    .clicked()
                            {
                                action.disconnect_app = Some((state.selected_agent_id.clone(), acc.id.clone()));
                            }
                            ui.add_space(6.0);
                            paint_status_pill(ui, "Connected", ACCENT_GREEN());
                        });
                    });
                    ui.add_space(6.0);
                }
                for acc in &data.mail.available {
                    let detail = acc
                        .address
                        .as_deref()
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| acc.label.as_deref().filter(|s| !s.trim().is_empty()))
                        .unwrap_or(&acc.id);
                    ui.horizontal(|ui| {
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            ui.label(egui::RichText::new(detail).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                            ui.label(
                                egui::RichText::new("Saved workspace mailbox · Ready to assign")
                                    .font(regular_font(10.5))
                                    .color(TEXT_MUTED()),
                            );
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let can_assign = !state.selected_agent_id.is_empty();
                            if ui
                                .add_enabled(
                                    can_assign,
                                    egui::Button::new(
                                        egui::RichText::new(if can_assign {
                                            format!("Assign to {sel_agent_name}")
                                        } else {
                                            "Pick teammate".to_string()
                                        })
                                        .font(medium_font(11.0))
                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(if can_assign { ACCENT_WHITE_BTN() } else { with_alpha(ACCENT_WHITE_BTN(), 100) })
                                    .corner_radius(CornerRadius::same(7))
                                    .min_size(vec2(118.0, 26.0)),
                                )
                                .clicked()
                            {
                                action.assign_app = Some((state.selected_agent_id.clone(), acc.id.clone()));
                            }
                        });
                    });
                    ui.add_space(6.0);
                }
            });
        ui.add_space(16.0);
    }

    if !data.configured {
        show_composio_setup_card(ui, state, data, action);
        if !data.app_permissions.is_empty() {
            ui.add_space(16.0);
            show_permissions_section(ui, &data.app_permissions, app_logos, action);
        }
        return;
    }

    let lookup_service = |slug: &str| -> ConnectedServiceItem {
        data.services
            .iter()
            .find(|s| s.slug.eq_ignore_ascii_case(slug))
            .cloned()
            .unwrap_or_else(|| ConnectedServiceItem {
                slug: slug.to_string(),
                name: format_toolkit_name(slug),
                ..Default::default()
            })
    };

    match state.apps_tab {
        AppsSubTab::Available => {
            // Connected accounts summary table (shown when any accounts exist)
            let mut combined: Vec<(&ConnectedAppAccount, bool)> = Vec::new();
            let mut seen = HashSet::new();
            for acc in data.all_assigned_accounts() {
                if seen.insert(acc.id.as_str()) {
                    combined.push((acc, true));
                }
            }
            for acc in data.all_available_accounts() {
                if seen.insert(acc.id.as_str()) {
                    combined.push((acc, false));
                }
            }
            if !combined.is_empty() {
                ui.label(egui::RichText::new("Connected accounts").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.label(
                    egui::RichText::new("Accessible via scoped OAuth tokens and teammate assignments.")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
                ui.add_space(8.0);
                render_accounts_table(
                    ui,
                    &combined,
                    &lookup_service,
                    &state.selected_agent_id,
                    app_logos,
                    action,
                );
                ui.add_space(20.0);
            }

            // Browse apps responsive 2-column grid
            let filtered: Vec<&ConnectedServiceItem> = data
                .services
                .iter()
                .filter(|s| service_matches(s, &state.search_query))
                .collect();

            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Browse apps").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(
                        egui::RichText::new(format!(
                            "Showing {} app{}",
                            filtered.len(),
                            if filtered.len() == 1 { "" } else { "s" }
                        ))
                        .font(regular_font(11.5))
                        .color(TEXT_FAINT()),
                    );
                });
            });
            ui.add_space(10.0);

            if filtered.is_empty() {
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(Margin::same(22))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(
                            egui::RichText::new(if state.search_query.trim().is_empty() {
                                "No apps returned yet. Click Refresh or Search to browse."
                            } else {
                                "No apps match your search."
                            })
                            .font(regular_font(12.5))
                            .color(TEXT_MUTED()),
                        );
                    });
            } else {
                let avail_w = ui.available_width();
                let gap = 12.0_f32;
                let cols = if avail_w >= 620.0 { 2 } else { 1 };
                let card_w = (avail_w - gap * (cols - 1) as f32) / cols as f32;
                let card_h = 136.0_f32;

                for row in filtered.chunks(cols) {
                    let (row_rect, _) = ui.allocate_exact_size(vec2(avail_w, card_h), Sense::empty());
                    for (ci, svc) in row.iter().enumerate() {
                        let cr = Rect::from_min_size(
                            pos2(row_rect.min.x + ci as f32 * (card_w + gap), row_rect.min.y),
                            vec2(card_w, card_h),
                        );
                        let sel_agent_id = state.selected_agent_id.clone();
                        render_service_card(
                            ui,
                            cr,
                            svc,
                            data,
                            &sel_agent_id,
                            app_logos,
                            state,
                            action,
                        );
                    }
                    ui.add_space(gap);
                }
            }

            if let Some(cursor) = data.cursor.as_deref().filter(|s| !s.is_empty()) {
                ui.add_space(6.0);
                let btn_label = if state.loading_more { "Loading more…" } else { "Load more apps" };
                if ui
                    .add_enabled(
                        !state.loading_more,
                        egui::Button::new(egui::RichText::new(btn_label).font(medium_font(12.0)).color(TEXT_PRIMARY()))
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(140.0, 32.0)),
                    )
                    .clicked()
                {
                    state.loading_more = true;
                    action.load_apps = Some((
                        state.selected_agent_id.clone(),
                        state.search_query.trim().to_string(),
                        Some(cursor.to_string()),
                        true,
                    ));
                }
            }

            if let Some(ks) = data.key_storage.as_deref() {
                if ks == "Pikpam account" {
                    ui.add_space(14.0);
                    ui.horizontal(|ui| {
                        let (dr, _) = ui.allocate_exact_size(vec2(8.0, 12.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 3.0, ACCENT_GREEN());
                        ui.label(
                            egui::RichText::new("Using your Pikpam connected apps. Accounts and provider credentials stay in your Pikpam account.")
                                .font(regular_font(11.0))
                                .color(TEXT_MUTED()),
                        );
                    });
                }
            }
        }
        AppsSubTab::Connected => {
            let own: Vec<(&ConnectedAppAccount, bool)> = data
                .accounts
                .iter()
                .filter(|acc| service_matches(&lookup_service(&acc.toolkit), &state.search_query))
                .map(|acc| (acc, true))
                .collect();
            let existing: Vec<(&ConnectedAppAccount, bool)> = data
                .available_accounts
                .iter()
                .filter(|acc| service_matches(&lookup_service(&acc.toolkit), &state.search_query))
                .map(|acc| (acc, false))
                .collect();

            if !state.selected_agent_id.is_empty() {
                ui.label(egui::RichText::new("Accounts for this teammate").font(bold_font(14.5)).color(TEXT_PRIMARY()));
                ui.add_space(8.0);
                if own.is_empty() {
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(12))
                        .inner_margin(Margin::same(18))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                egui::RichText::new("No apps connected for this teammate yet. Browse Available to connect your first app.")
                                    .font(regular_font(12.5))
                                    .color(TEXT_MUTED()),
                            );
                        });
                } else {
                    render_accounts_table(
                        ui,
                        &own,
                        &lookup_service,
                        &state.selected_agent_id,
                        app_logos,
                        action,
                    );
                }
                ui.add_space(18.0);
            }

            if !existing.is_empty() {
                ui.label(
                    egui::RichText::new(if state.selected_agent_id.is_empty() {
                        "Connected in Pikpam"
                    } else {
                        "Existing accounts available to assign"
                    })
                    .font(bold_font(14.5))
                    .color(TEXT_PRIMARY()),
                );
                ui.add_space(8.0);
                render_accounts_table(
                    ui,
                    &existing,
                    &lookup_service,
                    &state.selected_agent_id,
                    app_logos,
                    action,
                );
            } else if state.selected_agent_id.is_empty() {
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(Margin::same(18))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.label(
                            egui::RichText::new("No connected Pikpam accounts yet. Browse Available to connect an app.")
                                .font(regular_font(12.5))
                                .color(TEXT_MUTED()),
                        );
                    });
            }

            if !data.app_permissions.is_empty() {
                ui.add_space(18.0);
                show_permissions_section(ui, &data.app_permissions, app_logos, action);
            }
        }
    }
}

fn show_composio_setup_card(
    ui: &mut egui::Ui,
    state: &mut ConnectionsViewState,
    data: &ConnectedAppsResponse,
    action: &mut ConnectionsAction,
) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(22))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(egui::RichText::new("Connect your apps").font(bold_font(16.0)).color(TEXT_PRIMARY()));
            ui.add_space(6.0);
            if data.can_configure == Some(false) {
                ui.label(
                    egui::RichText::new("Enable encrypted integration storage in your server settings, or sign in to Pikpam to load connected apps.")
                        .font(regular_font(12.5))
                        .color(TEXT_MUTED()),
                );
                return;
            }
            ui.label(
                egui::RichText::new("Set up Composio once, then choose services and sign in to each account securely.")
                    .font(regular_font(12.5))
                    .color(TEXT_MUTED()),
            );
            ui.add_space(12.0);
            field_label(ui, "Composio API key", true, None);
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                styled_text_input(ui, &mut state.composio_key_input, "Paste your Composio API key", true, 340.0);
                if ui
                    .add_enabled(
                        !state.composio_key_input.trim().is_empty(),
                        egui::Button::new(
                            egui::RichText::new("Set up connections")
                                .font(medium_font(12.0))
                                .color(ACCENT_WHITE_BTN_TEXT()),
                        )
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(142.0, 32.0)),
                    )
                    .clicked()
                {
                    let key = state.composio_key_input.trim().to_string();
                    state.composio_key_input.clear();
                    action.configure_composio = Some(key);
                }
            });
        });
}

fn render_accounts_table(
    ui: &mut egui::Ui,
    rows: &[(&ConnectedAppAccount, bool)],
    lookup_service: &impl Fn(&str) -> ConnectedServiceItem,
    selected_agent_id: &str,
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(0))
        .show(ui, |ui| {
            let full_w = ui.available_width();
            // Header row
            let (hr, _) = ui.allocate_exact_size(vec2(full_w, 34.0), Sense::hover());
            ui.painter().line_segment(
                [pos2(hr.min.x, hr.max.y), pos2(hr.max.x, hr.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            let col_id_x = hr.min.x + (full_w * 0.42).max(200.0);
            let col_st_x = hr.min.x + (full_w * 0.66).max(330.0);
            ui.painter().text(pos2(hr.min.x + 16.0, hr.center().y), Align2::LEFT_CENTER, "APP", bold_font(9.5), TEXT_FAINT());
            ui.painter().text(pos2(col_id_x, hr.center().y), Align2::LEFT_CENTER, "CONNECTION ID", bold_font(9.5), TEXT_FAINT());
            ui.painter().text(pos2(col_st_x, hr.center().y), Align2::LEFT_CENTER, "STATUS", bold_font(9.5), TEXT_FAINT());
            ui.painter().text(pos2(hr.max.x - 16.0, hr.center().y), Align2::RIGHT_CENTER, "ACTION", bold_font(9.5), TEXT_FAINT());

            for (idx, (acc, assigned)) in rows.iter().enumerate() {
                let svc = lookup_service(&acc.toolkit);
                let (rr, _) = ui.allocate_exact_size(vec2(full_w, 58.0), Sense::empty());
                if idx > 0 {
                    ui.painter().line_segment(
                        [pos2(rr.min.x + 14.0, rr.min.y), pos2(rr.max.x - 14.0, rr.min.y)],
                        Stroke::new(1.0, BORDER_HAIRLINE()),
                    );
                }
                if ui.rect_contains_pointer(rr) {
                    ui.painter().rect_filled(rr, CornerRadius::ZERO, crate::theme::hover_tint());
                }

                let logo_r = Rect::from_center_size(pos2(rr.min.x + 33.0, rr.center().y), vec2(34.0, 34.0));
                app_logos.paint_logo_tile(
                    ui.painter(),
                    logo_r,
                    &svc.name,
                    &svc.slug,
                    svc.logo.as_deref(),
                    None,
                    &mut action.fetch_logo_urls,
                );

                let name_x = logo_r.max.x + 12.0;
                let sub = acc
                    .alias
                    .as_deref()
                    .or(acc.address.as_deref())
                    .or(acc.label.as_deref())
                    .unwrap_or("");
                if sub.is_empty() {
                    ui.painter().text(pos2(name_x, rr.center().y), Align2::LEFT_CENTER, &svc.name, medium_font(12.5), TEXT_PRIMARY());
                } else {
                    ui.painter().text(pos2(name_x, rr.center().y - 8.0), Align2::LEFT_CENTER, &svc.name, medium_font(12.5), TEXT_PRIMARY());
                    let sub_clip: String = sub.chars().take(28).collect();
                    ui.painter().text(pos2(name_x, rr.center().y + 9.0), Align2::LEFT_CENTER, sub_clip, regular_font(11.0), TEXT_MUTED());
                }

                // Monospace connection ID pill
                let id_short: String = if acc.id.len() > 16 {
                    format!("{}…{}", &acc.id[..6], &acc.id[acc.id.len() - 6..])
                } else {
                    acc.id.clone()
                };
                ui.painter().text(pos2(col_id_x, rr.center().y), Align2::LEFT_CENTER, id_short, mono_font(10.5), TEXT_SECONDARY());

                // Status pill
                let (st_label, st_col) = account_status_visual(acc);
                let pill_r = Rect::from_min_size(pos2(col_st_x, rr.center().y - 10.0), vec2(78.0, 20.0));
                ui.painter().rect_filled(pill_r, CornerRadius::same(10), with_alpha(st_col, 24));
                ui.painter().rect_stroke(pill_r, CornerRadius::same(10), Stroke::new(1.0, with_alpha(st_col, 68)), StrokeKind::Inside);
                ui.painter().circle_filled(pos2(pill_r.min.x + 10.0, pill_r.center().y), 2.8, st_col);
                ui.painter().text(pos2(pill_r.min.x + 18.0, pill_r.center().y), Align2::LEFT_CENTER, st_label, bold_font(9.2), st_col);

                // Action button
                let btn_r = Rect::from_min_size(pos2(rr.max.x - 108.0, rr.center().y - 14.0), vec2(92.0, 28.0));
                let btn_resp = ui.interact(btn_r, Id::new(("acc_row_btn", &acc.id, *assigned)), Sense::click());
                if btn_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                let reconnect = matches!(
                    acc.status.to_ascii_uppercase().as_str(),
                    "EXPIRED" | "REVOKED" | "INACTIVE" | "FAILED"
                );
                if *assigned && reconnect {
                    ui.painter().rect_filled(btn_r, CornerRadius::same(7), if btn_resp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(btn_r, CornerRadius::same(7), Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 95)), StrokeKind::Inside);
                    ui.painter().text(btn_r.center(), Align2::CENTER_CENTER, "Reconnect", medium_font(11.0), ACCENT_AMBER());
                    if btn_resp.clicked() {
                        action.connect_app_oauth = Some((acc.toolkit.clone(), selected_agent_id.to_string()));
                    }
                } else if *assigned {
                    ui.painter().rect_filled(btn_r, CornerRadius::same(7), if btn_resp.hovered() { with_alpha(ACCENT_RED(), 34) } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(btn_r, CornerRadius::same(7), Stroke::new(1.0, if btn_resp.hovered() { with_alpha(ACCENT_RED(), 110) } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                    ui.painter().text(btn_r.center(), Align2::CENTER_CENTER, "Disconnect", medium_font(11.0), if btn_resp.hovered() { ACCENT_RED() } else { TEXT_SECONDARY() });
                    if btn_resp.clicked() {
                        action.disconnect_app = Some((selected_agent_id.to_string(), acc.id.clone()));
                    }
                } else if !selected_agent_id.is_empty() {
                    ui.painter().rect_filled(btn_r, CornerRadius::same(7), if btn_resp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() });
                    ui.painter().text(btn_r.center(), Align2::CENTER_CENTER, "Assign", medium_font(11.0), ACCENT_WHITE_BTN_TEXT());
                    if btn_resp.clicked() {
                        action.assign_app = Some((selected_agent_id.to_string(), acc.id.clone()));
                    }
                } else {
                    ui.painter().text(btn_r.center(), Align2::CENTER_CENTER, "Pick agent", regular_font(10.5), TEXT_FAINT());
                }
            }
        });
}

#[allow(clippy::too_many_arguments)]
fn render_service_card(
    ui: &mut egui::Ui,
    cr: Rect,
    svc: &ConnectedServiceItem,
    data: &ConnectedAppsResponse,
    selected_agent_id: &str,
    app_logos: &mut AppLogoCache,
    state: &mut ConnectionsViewState,
    action: &mut ConnectionsAction,
) {
    let hovered = ui.rect_contains_pointer(cr);
    ui.painter().rect_filled(cr, CornerRadius::same(12), BG_CARD());
    ui.painter().rect_stroke(
        cr,
        CornerRadius::same(12),
        Stroke::new(1.0, if hovered { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
        StrokeKind::Inside,
    );

    let active_acc = data
        .accounts
        .iter()
        .find(|a| a.toolkit.eq_ignore_ascii_case(&svc.slug) && a.status.eq_ignore_ascii_case("ACTIVE") && !a.disabled);
    let expired_acc = data
        .accounts
        .iter()
        .find(|a| a.toolkit.eq_ignore_ascii_case(&svc.slug) && a.status.eq_ignore_ascii_case("EXPIRED"));
    let ready_acc = if active_acc.is_none() {
        data.available_accounts
            .iter()
            .find(|a| a.toolkit.eq_ignore_ascii_case(&svc.slug) && a.status.eq_ignore_ascii_case("ACTIVE") && !a.disabled)
    } else {
        None
    };

    let inner = cr.shrink(14.0);
    // Logo tile
    let logo_r = Rect::from_min_size(inner.min, vec2(38.0, 38.0));
    app_logos.paint_logo_tile(
        ui.painter(),
        logo_r,
        &svc.name,
        &svc.slug,
        svc.logo.as_deref(),
        None,
        &mut action.fetch_logo_urls,
    );

    // Title + status badge
    let tx = logo_r.max.x + 12.0;
    let max_title_chars = (((inner.max.x - tx - 8.0) / 7.5) as usize).max(12);
    let title_disp: String = if svc.name.chars().count() > max_title_chars {
        format!("{}…", svc.name.chars().take(max_title_chars - 1).collect::<String>())
    } else {
        svc.name.clone()
    };
    ui.painter().text(pos2(tx, logo_r.min.y + 11.0), Align2::LEFT_CENTER, title_disp, bold_font(13.5), TEXT_PRIMARY());

    let (st_txt, st_col) = if active_acc.is_some() {
        ("Connected", ACCENT_GREEN())
    } else if expired_acc.is_some() {
        ("Reconnect needed", ACCENT_AMBER())
    } else if ready_acc.is_some() {
        ("Ready in Pikpam", ACCENT_BLUE())
    } else {
        ("", TEXT_FAINT())
    };
    if !st_txt.is_empty() {
        ui.painter().circle_filled(pos2(tx + 3.5, logo_r.min.y + 28.0), 2.8, st_col);
        ui.painter().text(pos2(tx + 11.0, logo_r.min.y + 28.0), Align2::LEFT_CENTER, st_txt, medium_font(10.5), st_col);
    }

    // Description
    let desc = service_description(svc);
    if !desc.is_empty() {
        let desc_rect = Rect::from_min_max(pos2(inner.min.x, logo_r.max.y + 10.0), pos2(inner.max.x, inner.max.y - 36.0));
        let mut d_ui = ui.new_child(egui::UiBuilder::new().max_rect(desc_rect));
        let max_c = ((desc_rect.width() / 6.2) * 2.0) as usize;
        let clipped: String = if desc.chars().count() > max_c.max(24) {
            format!("{}…", desc.chars().take(max_c.saturating_sub(1).max(20)).collect::<String>())
        } else {
            desc
        };
        d_ui.label(egui::RichText::new(clipped).font(regular_font(11.5)).color(TEXT_MUTED()));
    }

    // Auth scheme analysis
    let has_oauth = svc.auth_configs.iter().any(|c| {
        is_oauth_auth(&c.scheme) && !c.fields.iter().any(|f| f.required)
    }) || svc.auth_schemes.iter().any(|s| is_oauth_auth(s));
    let key_cfg = find_credential_auth_config(svc);
    let api_key_only = !selected_agent_id.is_empty() && ready_acc.is_none() && !has_oauth && key_cfg.is_some();

    // Footer action buttons
    let btn_h = 28.0;
    let btn_y = inner.max.y - btn_h;
    let mut right_cursor = inner.max.x;

    // Optional Disconnect icon button when connected
    if let Some(acc) = active_acc.or(expired_acc) {
        let del_r = Rect::from_min_size(pos2(right_cursor - 28.0, btn_y), vec2(28.0, btn_h));
        let dresp = ui.interact(del_r, Id::new(("svc_del", &svc.slug, &acc.id)), Sense::click()).on_hover_text("Disconnect account");
        ui.painter().rect_filled(del_r, CornerRadius::same(7), if dresp.hovered() { with_alpha(ACCENT_RED(), 34) } else { BG_ELEVATED() });
        ui.painter().rect_stroke(del_r, CornerRadius::same(7), Stroke::new(1.0, if dresp.hovered() { with_alpha(ACCENT_RED(), 110) } else { BORDER_SUBTLE() }), StrokeKind::Inside);
        paint_close(ui.painter(), del_r.center(), 10.5, if dresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
        if dresp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if dresp.clicked() {
            action.disconnect_app = Some((selected_agent_id.to_string(), acc.id.clone()));
        }
        right_cursor -= 34.0;
    }

    // Optional secondary API-key button when OAuth also supports API key
    if !api_key_only && !selected_agent_id.is_empty() {
        if let Some(cfg) = key_cfg.as_ref() {
            let kr = Rect::from_min_size(pos2(right_cursor - 28.0, btn_y), vec2(28.0, btn_h));
            let kresp = ui.interact(kr, Id::new(("svc_key", &svc.slug)), Sense::click()).on_hover_text("Connect with API key");
            ui.painter().rect_filled(kr, CornerRadius::same(7), if kresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
            ui.painter().rect_stroke(kr, CornerRadius::same(7), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
            paint_key(ui.painter(), kr.center(), 12.0, TEXT_SECONDARY());
            if kresp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if kresp.clicked() {
                state.cred_modal = AppCredentialModalState::open_for(svc, cfg, selected_agent_id);
            }
            right_cursor -= 34.0;
        }
    }

    // Main action button
    let main_w = (right_cursor - inner.min.x).min(118.0).max(82.0);
    let main_r = Rect::from_min_size(pos2(inner.min.x, btn_y), vec2(main_w, btn_h));
    let mresp = ui.interact(main_r, Id::new(("svc_main", &svc.slug)), Sense::click());
    if mresp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }

    let (btn_label, primary) = if api_key_only {
        ("Credentials", false)
    } else if let Some(_) = ready_acc {
        if selected_agent_id.is_empty() {
            ("Pick agent", false)
        } else {
            ("Assign", true)
        }
    } else if expired_acc.is_some() {
        ("Reconnect", false)
    } else if active_acc.is_some() {
        ("Add account", false)
    } else {
        ("Connect", true)
    };

    let bg = if primary {
        if mresp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() }
    } else if mresp.hovered() {
        BG_HOVER()
    } else {
        BG_ELEVATED()
    };
    let fg = if primary { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() };
    ui.painter().rect_filled(main_r, CornerRadius::same(7), bg);
    if !primary {
        ui.painter().rect_stroke(main_r, CornerRadius::same(7), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
    }
    ui.painter().text(main_r.center(), Align2::CENTER_CENTER, btn_label, medium_font(11.5), fg);

    if mresp.clicked() {
        if api_key_only {
            if let Some(cfg) = key_cfg.as_ref() {
                state.cred_modal = AppCredentialModalState::open_for(svc, cfg, selected_agent_id);
            }
        } else if let Some(ready) = ready_acc {
            if !selected_agent_id.is_empty() {
                action.assign_app = Some((selected_agent_id.to_string(), ready.id.clone()));
            }
        } else {
            action.connect_app_oauth = Some((svc.slug.clone(), selected_agent_id.to_string()));
        }
    }
}

fn show_permissions_section(
    ui: &mut egui::Ui,
    perms: &[crate::models::ConnectedAppPermission],
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    ui.label(egui::RichText::new("Always allowed actions").font(bold_font(14.5)).color(TEXT_PRIMARY()));
    ui.label(
        egui::RichText::new("These tools can run without asking again for the teammate and account shown.")
            .font(regular_font(11.5))
            .color(TEXT_MUTED()),
    );
    ui.add_space(8.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(10))
        .show(ui, |ui| {
            for (idx, p) in perms.iter().enumerate() {
                if idx > 0 {
                    let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                    ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                }
                ui.horizontal(|ui| {
                    let (lr, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
                    app_logos.paint_logo_tile(
                        ui.painter(),
                        lr,
                        &p.service,
                        &p.service,
                        None,
                        None,
                        &mut action.fetch_logo_urls,
                    );
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 1.0;
                        ui.label(egui::RichText::new(&p.tool).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                        let tail: String = p.account_id.chars().rev().take(8).collect::<String>().chars().rev().collect();
                        ui.label(
                            egui::RichText::new(format!("@{} · {} · Account {tail}", p.agent_name, format_toolkit_name(&p.service)))
                                .font(regular_font(10.5))
                                .color(TEXT_MUTED()),
                        );
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("Revoke").font(medium_font(11.0)).color(TEXT_SECONDARY()))
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(7)),
                            )
                            .clicked()
                        {
                            action.revoke_permission = Some(p.id.clone());
                        }
                    });
                });
            }
        });
}

fn show_custom_apis_tab(
    ui: &mut egui::Ui,
    state: &mut ConnectionsViewState,
    custom_conns: &[CustomConnectionProfile],
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            ui.spacing_mut().item_spacing.y = 2.0;
            ui.label(egui::RichText::new("Saved custom APIs").font(bold_font(15.5)).color(TEXT_PRIMARY()));
            ui.label(
                egui::RichText::new("Connect a service with its own API key or access token.")
                    .font(regular_font(12.0))
                    .color(TEXT_MUTED()),
            );
        });
    });
    ui.add_space(12.0);

    if custom_conns.is_empty() {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(14))
            .inner_margin(Margin::same(32))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.vertical_centered(|ui| {
                    let (ir, _) = ui.allocate_exact_size(vec2(44.0, 44.0), Sense::hover());
                    ui.painter().rect_filled(ir, CornerRadius::same(12), BG_ELEVATED());
                    ui.painter().rect_stroke(ir, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                    paint_link(ui.painter(), ir.center(), 20.0, TEXT_MUTED());
                    ui.add_space(10.0);
                    ui.label(egui::RichText::new("No custom APIs saved").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                    ui.add_space(4.0);
                    ui.label(
                        egui::RichText::new("Add an API key or bearer token to connect private endpoints and internal tools.")
                            .font(regular_font(12.5))
                            .color(TEXT_MUTED()),
                    );
                    ui.add_space(14.0);
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new("+ Add connection")
                                    .font(medium_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(142.0, 34.0)),
                        )
                        .clicked()
                    {
                        state.custom_modal.open_create();
                    }
                });
            });
        return;
    }

    for conn in custom_conns {
        let is_testing = state.testing_conn_ids.contains(&conn.id);
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(Margin::symmetric(16, 14))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    let (lr, _) = ui.allocate_exact_size(vec2(40.0, 40.0), Sense::hover());
                    app_logos.paint_logo_tile(
                        ui.painter(),
                        lr,
                        &conn.label,
                        &conn.provider,
                        None,
                        Some(&conn.base_url),
                        &mut action.fetch_logo_urls,
                    );
                    ui.add_space(6.0);

                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 3.0;
                        ui.horizontal_wrapped(|ui| {
                            ui.label(egui::RichText::new(&conn.label).font(bold_font(13.5)).color(TEXT_PRIMARY()));
                            let (st_lbl, st_col) = match conn.last_validation_status.as_deref() {
                                Some("ok") => ("Validated", ACCENT_GREEN()),
                                Some("failed") => ("Validation failed", ACCENT_RED()),
                                _ => ("Not tested", TEXT_MUTED()),
                            };
                            paint_status_pill(ui, st_lbl, st_col);
                            if conn.has_credential {
                                paint_status_pill(ui, "Key saved", ACCENT_BLUE());
                            } else {
                                paint_status_pill(ui, "Missing key", ACCENT_AMBER());
                            }
                        });

                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            ui.label(egui::RichText::new(&conn.provider).font(mono_font(10.5)).color(TEXT_SECONDARY()));
                            if !conn.capabilities.is_empty() {
                                ui.label(egui::RichText::new("·").color(TEXT_FAINT()));
                                ui.label(
                                    egui::RichText::new(conn.capabilities.join(", "))
                                        .font(regular_font(11.0))
                                        .color(TEXT_MUTED()),
                                );
                            }
                        });

                        ui.horizontal_wrapped(|ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            ui.label(egui::RichText::new(&conn.base_url).font(mono_font(10.5)).color(TEXT_FAINT()));
                            if conn.documentation_url.as_deref().is_some_and(|s| !s.is_empty()) {
                                ui.label(egui::RichText::new("· Docs configured").font(regular_font(10.5)).color(TEXT_FAINT()));
                            }
                        });
                    });

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (tr, tresp) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::click());
                        let tresp = tresp.on_hover_text("Remove connection");
                        ui.painter().rect_filled(tr, CornerRadius::same(7), if tresp.hovered() { with_alpha(ACCENT_RED(), 34) } else { BG_ELEVATED() });
                        ui.painter().rect_stroke(tr, CornerRadius::same(7), Stroke::new(1.0, if tresp.hovered() { with_alpha(ACCENT_RED(), 110) } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                        paint_trash(ui.painter(), tr.center(), 13.0, if tresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
                        if tresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if tresp.clicked() {
                            state.deleting_conn = Some(conn.clone());
                        }

                        if ui
                            .add_enabled(
                                !is_testing,
                                egui::Button::new(
                                    egui::RichText::new(if is_testing { "Testing…" } else { "Test" })
                                        .font(medium_font(11.5))
                                        .color(TEXT_PRIMARY()),
                                )
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(7))
                                .min_size(vec2(66.0, 30.0)),
                            )
                            .clicked()
                        {
                            state.testing_conn_ids.insert(conn.id.clone());
                            action.test_custom = Some(conn.id.clone());
                        }

                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new("Edit")
                                        .font(medium_font(11.5))
                                        .color(TEXT_PRIMARY()),
                                )
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(7))
                                .min_size(vec2(54.0, 30.0)),
                            )
                            .clicked()
                        {
                            state.custom_modal.open_edit(conn);
                        }
                    });
                });
            });
        ui.add_space(8.0);
    }
}

fn show_custom_connection_modal(
    ctx: &egui::Context,
    state: &mut ConnectionsViewState,
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    if !state.custom_modal.open {
        return;
    }
    let dismiss = paint_modal_backdrop(ctx, "custom_conn_backdrop");
    let busy = state.custom_modal.saving || state.custom_modal.testing;
    if dismiss && !busy {
        state.custom_modal.open = false;
        return;
    }

    let is_editing = state.custom_modal.editing_id.is_some();
    let inputs_locked = busy || state.custom_modal.saved_awaiting_retry;

    egui::Window::new("custom_conn_modal")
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
                .inner_margin(Margin::same(0))
                .shadow(egui::epaint::Shadow {
                    offset: [0, 18],
                    blur: 42,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                }),
        )
        .show(ctx, |ui| {
            ui.set_width(580.0);

            // Header
            let (hr, _) = ui.allocate_exact_size(vec2(580.0, 68.0), Sense::hover());
            ui.painter().line_segment(
                [pos2(hr.min.x, hr.max.y), pos2(hr.max.x, hr.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            let mut h_ui = ui.new_child(egui::UiBuilder::new().max_rect(hr.shrink2(vec2(22.0, 14.0))));
            h_ui.horizontal_centered(|ui| {
                let (lr, _) = ui.allocate_exact_size(vec2(38.0, 38.0), Sense::hover());
                let preset = find_preset(&state.custom_modal.preset_id);
                if preset.id == "custom" && state.custom_modal.base_url.trim().is_empty() {
                    ui.painter().rect_filled(lr, CornerRadius::same(10), with_alpha(ACCENT_BLUE(), 30));
                    ui.painter().rect_stroke(lr, CornerRadius::same(10), Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 75)), StrokeKind::Inside);
                    paint_link(ui.painter(), lr.center(), 18.0, Color32::from_rgb(0x93, 0xB4, 0xFF));
                } else {
                    app_logos.paint_logo_tile(
                        ui.painter(),
                        lr,
                        if state.custom_modal.label.is_empty() { preset.name } else { &state.custom_modal.label },
                        if preset.id == "custom" { "" } else { preset.id },
                        None,
                        Some(&state.custom_modal.base_url),
                        &mut action.fetch_logo_urls,
                    );
                }
                ui.add_space(6.0);
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 2.0;
                    ui.label(
                        egui::RichText::new(if is_editing {
                            "Edit custom connection"
                        } else {
                            "Add a custom connection"
                        })
                        .font(bold_font(16.0))
                        .color(TEXT_PRIMARY()),
                    );
                    ui.label(
                        egui::RichText::new("A saved connection gives Gitu access to the service you choose.")
                            .font(regular_font(11.5))
                            .color(TEXT_MUTED()),
                    );
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (cr, cresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(7), BG_HOVER());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), cr.center(), 12.0, TEXT_MUTED());
                    if cresp.clicked() && !busy {
                        state.custom_modal.open = false;
                    }
                });
            });

            // Body
            egui::ScrollArea::vertical()
                .id_salt("custom_conn_modal_scroll")
                .max_height(460.0)
                .show(ui, |ui| {
                    egui::Frame::NONE
                        .inner_margin(Margin::symmetric(22, 18))
                        .show(ui, |ui| {
                            ui.set_width(536.0);

                            // Preset selector
                            field_label(ui, "Service", true, Some("Choose a service, or connect your own HTTP API."));
                            ui.add_space(5.0);
                            let cur_preset = find_preset(&state.custom_modal.preset_id);
                            ui.add_enabled_ui(!is_editing && !inputs_locked, |ui| {
                                egui::ComboBox::from_id_salt("custom_conn_preset")
                                    .selected_text(cur_preset.name)
                                    .width(536.0)
                                    .show_ui(ui, |ui| {
                                        for p in CUSTOM_CONNECTION_PRESETS {
                                            if ui
                                                .selectable_label(state.custom_modal.preset_id == p.id, p.name)
                                                .clicked()
                                            {
                                                state.custom_modal.apply_preset(p.id);
                                            }
                                        }
                                    });
                            });

                            ui.add_space(14.0);

                            // Name & API Address 2-column grid
                            ui.columns(2, |cols| {
                                cols[0].vertical(|ui| {
                                    field_label(ui, "Connection name", true, Some("e.g. Production API"));
                                    ui.add_space(4.0);
                                    styled_text_input_opts(
                                        ui,
                                        &mut state.custom_modal.label,
                                        "Production API",
                                        false,
                                        ui.available_width(),
                                        !inputs_locked,
                                    );
                                });
                                cols[1].vertical(|ui| {
                                    field_label(ui, "API address", true, Some("HTTPS, or HTTP for localhost."));
                                    ui.add_space(4.0);
                                    styled_text_input_opts(
                                        ui,
                                        &mut state.custom_modal.base_url,
                                        "https://api.example.com",
                                        false,
                                        ui.available_width(),
                                        !inputs_locked && !cur_preset.readonly_url,
                                    );
                                });
                            });

                            ui.add_space(14.0);

                            // API key / token with Show/Hide toggle
                            field_label(
                                ui,
                                "API key or access token",
                                !is_editing,
                                Some(if is_editing {
                                    "Leave blank to keep the saved key. Your key never enters a prompt."
                                } else {
                                    "Saved securely. Your key never enters a chat or model prompt."
                                }),
                            );
                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                let w = ui.available_width() - 40.0;
                                styled_text_input_opts(
                                    ui,
                                    &mut state.custom_modal.token,
                                    if is_editing { "Leave blank to keep saved key" } else { "Paste your key or token" },
                                    !state.custom_modal.show_token,
                                    w,
                                    !inputs_locked,
                                );
                                let (er, eresp) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::click());
                                ui.painter().rect_filled(er, CornerRadius::same(8), if eresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                                ui.painter().rect_stroke(er, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                                if state.custom_modal.show_token {
                                    paint_eye_off(ui.painter(), er.center(), 15.0, TEXT_SECONDARY());
                                } else {
                                    paint_eye(ui.painter(), er.center(), 15.0, TEXT_SECONDARY());
                                }
                                if eresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if eresp.clicked() {
                                    state.custom_modal.show_token = !state.custom_modal.show_token;
                                }
                            });

                            ui.add_space(16.0);
                            let (div_r, _) = ui.allocate_exact_size(vec2(536.0, 1.0), Sense::hover());
                            ui.painter().rect_filled(div_r, CornerRadius::ZERO, BORDER_HAIRLINE());
                            ui.add_space(10.0);

                            // Collapsible Advanced settings
                            let adv_resp = ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(if state.custom_modal.advanced_open {
                                            "▾ Advanced connection settings"
                                        } else {
                                            "▸ Advanced connection settings"
                                        })
                                        .font(medium_font(12.0))
                                        .color(TEXT_SECONDARY()),
                                    )
                                    .fill(Color32::TRANSPARENT),
                                );
                            if adv_resp.clicked() {
                                state.custom_modal.advanced_open = !state.custom_modal.advanced_open;
                            }

                            if state.custom_modal.advanced_open {
                                ui.add_space(10.0);
                                ui.columns(2, |cols| {
                                    cols[0].vertical(|ui| {
                                        field_label(ui, "Documentation URL", false, Some("Optional API docs link."));
                                        ui.add_space(4.0);
                                        styled_text_input_opts(
                                            ui,
                                            &mut state.custom_modal.documentation_url,
                                            "https://docs.example.com",
                                            false,
                                            ui.available_width(),
                                            !inputs_locked,
                                        );
                                    });
                                    cols[1].vertical(|ui| {
                                        field_label(ui, "Connection test path", true, Some("Authenticated GET route, e.g. /api/me."));
                                        ui.add_space(4.0);
                                        styled_text_input_opts(
                                            ui,
                                            &mut state.custom_modal.validation_path,
                                            "/api/me",
                                            false,
                                            ui.available_width(),
                                            !inputs_locked,
                                        );
                                    });
                                });

                                ui.add_space(12.0);
                                ui.columns(2, |cols| {
                                    cols[0].vertical(|ui| {
                                        field_label(ui, "Capabilities", false, Some("Comma-separated capabilities."));
                                        ui.add_space(4.0);
                                        styled_text_input_opts(
                                            ui,
                                            &mut state.custom_modal.capabilities,
                                            "connection.discover",
                                            false,
                                            ui.available_width(),
                                            !inputs_locked,
                                        );
                                    });
                                    cols[1].vertical(|ui| {
                                        field_label(ui, "Authentication", false, Some("Default is Bearer for custom APIs."));
                                        ui.add_space(4.0);
                                        if state.custom_modal.auth_mode == CustomAuthMode::Structured {
                                            egui::Frame::NONE
                                                .fill(with_alpha(ACCENT_BLUE(), 18))
                                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 60)))
                                                .corner_radius(CornerRadius::same(8))
                                                .inner_margin(Margin::symmetric(10, 8))
                                                .show(ui, |ui| {
                                                    ui.label(
                                                        egui::RichText::new("Structured credentials preserved. Update via a secure connection card.")
                                                            .font(regular_font(11.0))
                                                            .color(TEXT_SECONDARY()),
                                                    );
                                                });
                                        } else {
                                            ui.add_enabled_ui(!inputs_locked, |ui| {
                                                egui::ComboBox::from_id_salt("custom_conn_auth_mode")
                                                    .selected_text(state.custom_modal.auth_mode.label())
                                                    .width(ui.available_width())
                                                    .show_ui(ui, |ui| {
                                                        for mode in [
                                                            CustomAuthMode::Auto,
                                                            CustomAuthMode::Bearer,
                                                            CustomAuthMode::Header,
                                                            CustomAuthMode::Query,
                                                        ] {
                                                            ui.selectable_value(
                                                                &mut state.custom_modal.auth_mode,
                                                                mode,
                                                                mode.label(),
                                                            );
                                                        }
                                                    });
                                            });
                                        }
                                    });
                                });

                                if state.custom_modal.auth_mode == CustomAuthMode::Header {
                                    ui.add_space(12.0);
                                    ui.columns(2, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Authentication header", true, Some("e.g. X-API-Key"));
                                            ui.add_space(4.0);
                                            styled_text_input_opts(
                                                ui,
                                                &mut state.custom_modal.auth_header,
                                                "X-API-Key",
                                                false,
                                                ui.available_width(),
                                                !inputs_locked,
                                            );
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Authentication prefix", false, Some("e.g. ApiKey or Basic"));
                                            ui.add_space(4.0);
                                            styled_text_input_opts(
                                                ui,
                                                &mut state.custom_modal.auth_prefix,
                                                "Leave blank for raw key",
                                                false,
                                                ui.available_width(),
                                                !inputs_locked,
                                            );
                                        });
                                    });
                                } else if state.custom_modal.auth_mode == CustomAuthMode::Query {
                                    ui.add_space(12.0);
                                    field_label(ui, "Query parameter name", true, Some("e.g. api_key"));
                                    ui.add_space(4.0);
                                    styled_text_input_opts(
                                        ui,
                                        &mut state.custom_modal.auth_param,
                                        "api_key",
                                        false,
                                        260.0,
                                        !inputs_locked,
                                    );
                                }
                            }

                            // Status / error callout
                            if let Some(msg) = state.custom_modal.status_text.clone() {
                                ui.add_space(14.0);
                                let col = if state.custom_modal.status_is_error { ACCENT_RED() } else { ACCENT_BLUE() };
                                egui::Frame::NONE
                                    .fill(with_alpha(col, 22))
                                    .stroke(Stroke::new(1.0, with_alpha(col, 78)))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(Margin::symmetric(12, 9))
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        ui.label(egui::RichText::new(msg).font(regular_font(12.0)).color(col));
                                    });
                            }
                        });
                });

            // Footer
            let (fr, _) = ui.allocate_exact_size(vec2(580.0, 58.0), Sense::hover());
            ui.painter().rect_filled(
                fr,
                CornerRadius { nw: 0, ne: 0, sw: 14, se: 14 },
                BG_INPUT(),
            );
            ui.painter().line_segment(
                [pos2(fr.min.x, fr.min.y), pos2(fr.max.x, fr.min.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            let mut f_ui = ui.new_child(egui::UiBuilder::new().max_rect(fr.shrink2(vec2(22.0, 12.0))));
            f_ui.horizontal_centered(|ui| {
                if ui
                    .add_enabled(
                        !busy,
                        egui::Button::new(egui::RichText::new("Cancel").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                            .fill(Color32::TRANSPARENT)
                            .min_size(vec2(72.0, 32.0)),
                    )
                    .clicked()
                {
                    state.custom_modal.open = false;
                }

                if state.custom_modal.saved_awaiting_retry {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Edit saved connection").font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(150.0, 32.0)),
                        )
                        .clicked()
                    {
                        state.custom_modal.saved_awaiting_retry = false;
                        state.custom_modal.status_is_error = false;
                        state.custom_modal.status_text = Some(
                            "Update the key or settings, then save this existing connection.".to_string(),
                        );
                    }
                }

                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let submit_label = if state.custom_modal.saving {
                        "Saving…"
                    } else if state.custom_modal.testing {
                        "Testing…"
                    } else if state.custom_modal.saved_awaiting_retry {
                        "Retry connection test"
                    } else if is_editing {
                        "Save changes and test"
                    } else {
                        "Save and test connection"
                    };

                    if ui
                        .add_enabled(
                            !busy,
                            egui::Button::new(
                                egui::RichText::new(submit_label)
                                    .font(medium_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(174.0, 34.0)),
                        )
                        .clicked()
                    {
                        if state.custom_modal.saved_awaiting_retry {
                            if let Some(id) = state.custom_modal.editing_id.clone() {
                                state.custom_modal.testing = true;
                                state.custom_modal.status_is_error = false;
                                state.custom_modal.status_text = Some("Checking access to the service…".to_string());
                                action.test_custom = Some(id);
                            }
                        } else {
                            match state.custom_modal.build_payload() {
                                Ok(payload) => {
                                    state.custom_modal.saving = true;
                                    state.custom_modal.status_is_error = false;
                                    state.custom_modal.status_text = Some("Saving your connection…".to_string());
                                    action.save_and_test_custom = Some(payload);
                                }
                                Err(err) => {
                                    state.custom_modal.status_is_error = true;
                                    state.custom_modal.status_text = Some(err);
                                }
                            }
                        }
                    }
                });
            });
        });
}

fn show_delete_custom_modal(
    ctx: &egui::Context,
    state: &mut ConnectionsViewState,
    action: &mut ConnectionsAction,
) {
    let Some(target) = state.deleting_conn.clone() else { return };
    if paint_modal_backdrop(ctx, "delete_custom_conn_backdrop") {
        state.deleting_conn = None;
        return;
    }

    egui::Window::new("delete_custom_conn_modal")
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
                .inner_margin(Margin::same(22))
                .shadow(egui::epaint::Shadow {
                    offset: [0, 14],
                    blur: 36,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                }),
        )
        .show(ctx, |ui| {
            ui.set_width(390.0);
            ui.label(egui::RichText::new("Remove custom connection").font(bold_font(15.5)).color(TEXT_PRIMARY()));
            ui.add_space(8.0);
            ui.label(
                egui::RichText::new(format!(
                    "Remove \"{}\" ({}), its local credential, and its generated global skill?",
                    target.label, target.base_url
                ))
                .font(regular_font(12.5))
                .color(TEXT_SECONDARY()),
            );
            ui.add_space(18.0);
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Remove").font(medium_font(12.0)).color(Color32::WHITE))
                            .fill(ACCENT_RED())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(88.0, 32.0)),
                    )
                    .clicked()
                {
                    action.delete_custom = Some(target.id.clone());
                    state.deleting_conn = None;
                }
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Cancel").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                            .fill(BG_ELEVATED())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(76.0, 32.0)),
                    )
                    .clicked()
                {
                    state.deleting_conn = None;
                }
            });
        });
}

pub fn show_app_credential_modal_overlay(
    ctx: &egui::Context,
    state: &mut ConnectionsViewState,
    app_logos: &mut AppLogoCache,
) -> ConnectionsAction {
    let mut action = ConnectionsAction::default();
    show_app_credential_modal(ctx, state, app_logos, &mut action);
    action
}

fn show_app_credential_modal(
    ctx: &egui::Context,
    state: &mut ConnectionsViewState,
    app_logos: &mut AppLogoCache,
    action: &mut ConnectionsAction,
) {
    if !state.cred_modal.open {
        return;
    }
    let dismiss = paint_modal_backdrop(ctx, "app_cred_backdrop");
    if dismiss && !state.cred_modal.submitting {
        state.cred_modal.open = false;
        return;
    }

    egui::Window::new("app_cred_modal")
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
                .inner_margin(Margin::same(22))
                .shadow(egui::epaint::Shadow {
                    offset: [0, 14],
                    blur: 36,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                }),
        )
        .show(ctx, |ui| {
            ui.set_width(460.0);
            ui.horizontal(|ui| {
                let (lr, _) = ui.allocate_exact_size(vec2(36.0, 36.0), Sense::hover());
                app_logos.paint_logo_tile(
                    ui.painter(),
                    lr,
                    &state.cred_modal.service_name,
                    &state.cred_modal.service_slug,
                    state.cred_modal.service_logo.as_deref(),
                    None,
                    &mut action.fetch_logo_urls,
                );
                ui.add_space(6.0);
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 2.0;
                    ui.label(
                        egui::RichText::new(format!("Connect {}", state.cred_modal.service_name))
                            .font(bold_font(15.5))
                            .color(TEXT_PRIMARY()),
                    );
                    ui.label(
                        egui::RichText::new("Credentials are sent to Pikpam over this secure session.")
                            .font(regular_font(11.0))
                            .color(TEXT_MUTED()),
                    );
                });
            });

            ui.add_space(14.0);
            let fields = if state.cred_modal.auth_config.fields.is_empty() {
                vec![crate::models::ConnectedAppAuthField {
                    name: "api_key".into(),
                    label: if state.cred_modal.auth_config.scheme.eq_ignore_ascii_case("BEARER_TOKEN") {
                        "Bearer token".into()
                    } else {
                        "API key".into()
                    },
                    r#type: "password".into(),
                    description: None,
                    required: true,
                    secret: true,
                }]
            } else {
                state.cred_modal.auth_config.fields.clone()
            };

            for field in &fields {
                field_label(ui, &field.label, field.required, field.description.as_deref());
                ui.add_space(3.0);
                let entry = state.cred_modal.values.entry(field.name.clone()).or_default();
                styled_text_input(ui, entry, &field.label, field.secret && !state.cred_modal.show_secrets, ui.available_width());
                ui.add_space(10.0);
            }

            field_label(ui, "Connection name", false, None);
            ui.add_space(3.0);
            styled_text_input(ui, &mut state.cred_modal.alias, "Optional alias", false, ui.available_width());

            if let Some(err) = state.cred_modal.error.clone() {
                ui.add_space(10.0);
                ui.label(egui::RichText::new(err).font(regular_font(11.5)).color(ACCENT_RED()));
            }

            ui.add_space(16.0);
            ui.horizontal(|ui| {
                let mut show = state.cred_modal.show_secrets;
                if ui.checkbox(&mut show, "Show secrets").changed() {
                    state.cred_modal.show_secrets = show;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add_enabled(
                            !state.cred_modal.submitting,
                            egui::Button::new(
                                egui::RichText::new(if state.cred_modal.submitting { "Connecting…" } else { "Connect app" })
                                    .font(medium_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(114.0, 32.0)),
                        )
                        .clicked()
                    {
                        let missing = fields.iter().find(|f| {
                            f.required
                                && state
                                    .cred_modal
                                    .values
                                    .get(&f.name)
                                    .is_none_or(|v| v.trim().is_empty())
                        });
                        if let Some(mf) = missing {
                            state.cred_modal.error = Some(format!("{} is required.", mf.label));
                        } else {
                            state.cred_modal.error = None;
                            state.cred_modal.submitting = true;
                            action.connect_app_creds = Some((
                                state.cred_modal.service_slug.clone(),
                                state.cred_modal.agent_id.clone(),
                                state.cred_modal.auth_config.id.clone(),
                                state.cred_modal.auth_config.scheme.clone(),
                                state.cred_modal.values.clone(),
                                if state.cred_modal.alias.trim().is_empty() {
                                    None
                                } else {
                                    Some(state.cred_modal.alias.trim().to_string())
                                },
                                state.cred_modal.request_id.clone(),
                            ));
                        }
                    }
                    if ui
                        .add_enabled(
                            !state.cred_modal.submitting,
                            egui::Button::new(egui::RichText::new("Cancel").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                                .fill(Color32::TRANSPARENT)
                                .min_size(vec2(72.0, 32.0)),
                        )
                        .clicked()
                    {
                        state.cred_modal.open = false;
                    }
                });
            });
        });
    let _ = paint_check;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_custom_provider_slug_and_preset_payload() {
        assert_eq!(
            derive_provider_slug("custom", "https://api.example.com/v1").unwrap(),
            "api-api-example-com"
        );
        assert_eq!(
            derive_provider_slug("github", "https://api.github.com").unwrap(),
            "github"
        );

        let mut modal = CustomConnectionModalState::default();
        modal.open_create();
        modal.apply_preset("vercel");
        assert_eq!(modal.base_url, "https://api.vercel.com");
        assert_eq!(modal.validation_path, "/v9/projects");
        assert_eq!(modal.capabilities, "projects.read");

        modal.token = "tok_test_123".into();
        let payload = modal.build_payload().expect("valid preset payload");
        assert_eq!(payload["provider"], "vercel");
        assert_eq!(payload["label"], "Vercel");
        assert_eq!(payload["operations"][0]["id"], "validate");
        assert_eq!(payload["operations"][0]["path"], "/v9/projects");
        assert_eq!(payload["token"], "tok_test_123");
    }

    #[test]
    fn builds_auth_payload_variants() {
        assert!(build_auth_value(CustomAuthMode::Auto, "", "", "", None).unwrap().is_none());
        assert_eq!(
            build_auth_value(CustomAuthMode::Bearer, "", "", "", None).unwrap(),
            Some(json!({ "type": "bearer" }))
        );
        assert_eq!(
            build_auth_value(CustomAuthMode::Header, "X-API-Key", "ApiKey", "", None).unwrap(),
            Some(json!({ "type": "header", "header": "X-API-Key", "prefix": "ApiKey" }))
        );
        assert_eq!(
            build_auth_value(CustomAuthMode::Query, "", "", "token", None).unwrap(),
            Some(json!({ "type": "query", "param": "token" }))
        );
        assert!(build_auth_value(CustomAuthMode::Header, "  ", "", "", None).is_err());
    }
}
