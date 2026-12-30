use crate::models::{ConnectedAppsResponse, TeamRequest, Teammate};
use crate::system::open_url;
use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_PURPLE, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_INPUT, BORDER_HAIRLINE, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
    TEXT_SECONDARY,
};
use crate::ui::icons::paint_close;
use eframe::egui::{
    self, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Sense, Stroke, TextEdit,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Default)]
pub struct CardInteractionState {
    pub selected_options: HashMap<String, String>,
    pub custom_answers: HashMap<String, String>,
    pub show_technical: HashMap<String, bool>,
    pub remember_chief: HashMap<String, bool>,
    pub chief_pattern: HashMap<String, String>,
    pub chief_scope: HashMap<String, String>,
    pub field_values: HashMap<String, String>, // "{req_id}:{field_id}"
    pub reveal_secret: HashMap<String, bool>,
    pub terms_checked: HashMap<String, bool>,
    pub ssh_confirmed: HashMap<String, bool>,
    pub edited_args: HashMap<String, String>, // "{req_id}:{arg_key}"
    pub submitting_ids: HashSet<String>,
    pub card_errors: HashMap<String, String>,
}

impl CardInteractionState {
    pub fn clear_request_secrets(&mut self, req_id: &str) {
        let prefix = format!("{req_id}:");
        self.field_values.retain(|k, _| !k.starts_with(&prefix));
        self.reveal_secret.retain(|k, _| !k.starts_with(&prefix));
        self.submitting_ids.remove(req_id);
        self.card_errors.remove(req_id);
    }
}

#[derive(Debug, Default)]
pub struct CardAction {
    pub resolve_request: Option<(String, String, Option<String>, Option<Value>, bool, Option<String>, Option<String>)>,
    // (request_id, action, response, reviewed_args, remember_for_chief, chief_pattern, chief_scope)
    pub connect_app: Option<(String, String, String)>, // (agent_id, service, request_id)
    pub assign_existing_app: Option<(String, String, String)>, // (agent_id, account_id, request_id)
    pub open_manage_apps: Option<String>, // agent_id
    pub open_local_link_settings: bool,
    pub submit_credential: Option<(String, String, String, String, String, String, Option<String>, Option<HashMap<String, String>>)>,
    // (request_id, label, provider, base_url, token, val_path, setup_json, values)
    pub probe_ssh_host_key: Option<(String, String)>, // (request_id, base_url)
    pub submit_ssh_credential: Option<(String, String, String, String, String)>, // (req_id, label, base_url, password, fingerprint)
    pub submit_browser_auth: Option<(String, String, HashMap<String, String>, Vec<String>)>, // (req_id, setup_json, values, terms)
}

#[allow(clippy::too_many_arguments)]
pub fn show_cowork_request_card(
    ui: &mut egui::Ui,
    cards: &mut CardInteractionState,
    req: &TeamRequest,
    teammate: Option<&Teammate>,
    connected_apps: Option<&ConnectedAppsResponse>,
    pending_auth_links: &HashMap<String, String>,
    ssh_fingerprints: &HashMap<String, (String, Result<String, String>)>,
    card_w: f32,
    _time: f64,
) -> CardAction {
    let mut action = CardAction::default();
    let agent_name = teammate.map(|a| a.name.as_str()).filter(|s| !s.is_empty()).unwrap_or("Teammate");
    let agent_accent = ACCENT_BLUE();

    ui.horizontal_top(|ui| {
        let inner_w = (card_w - 28.0).clamp(260.0, 560.0);

        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(egui::Margin::same(14))
            .show(ui, |ui| {
                ui.set_width(inner_w);
                ui.vertical(|ui| {
                    // 1. SUGGESTED APP CONNECTION CARD (e.g. Connect GitHub)
                    if let Some(app) = &req.app_connection {
                        render_app_connection_card(
                            ui, req, app, agent_name, connected_apps, pending_auth_links, &mut action,
                        );
                        return;
                    }

                    // 2. SECURE WEBSITE BROWSER AUTH CARD
                    if req.kind == "browser-auth" {
                        render_browser_auth_card(ui, cards, req, agent_name, &mut action);
                        return;
                    }

                    // 3. SECURE CREDENTIAL CARD (API key / multi-field / SSH)
                    if req.kind == "credential" {
                        render_credential_card(ui, cards, req, agent_name, ssh_fingerprints, &mut action);
                        return;
                    }

                    // 4. APP ACTION APPROVAL / EMAIL REVIEW CARD
                    if let Some(app_act) = &req.app_action {
                        render_app_approval_card(ui, cards, req, app_act, agent_name, &mut action);
                        return;
                    }

                    // 5. QUESTION / PERMISSION / RECOMMENDATION / LOCAL ACCESS CARD
                    render_standard_request_card(ui, cards, req, agent_accent, &mut action);
                });
            });
    });

    action
}

fn render_bounded_request_detail(ui: &mut egui::Ui, req_id: &str, detail: &str) {
    let trimmed = detail.trim();
    if trimmed.is_empty() {
        return;
    }
    let line_count = trimmed.lines().count();
    let is_long = line_count > 6 || trimmed.chars().count() > 360;
    if is_long {
        egui::Frame::NONE
            .fill(BG_INPUT())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(8))
            .inner_margin(egui::Margin::symmetric(10, 8))
            .show(ui, |ui| {
                egui::ScrollArea::vertical()
                    .id_salt(("cowork_req_detail_scroll", req_id))
                    .max_height(168.0)
                    .auto_shrink([false, true])
                    .show(ui, |ui| {
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(trimmed)
                                    .font(regular_font(12.0))
                                    .color(TEXT_SECONDARY()),
                            )
                            .wrap(),
                        );
                    });
            });
    } else {
        ui.add(
            egui::Label::new(
                egui::RichText::new(trimmed)
                    .font(regular_font(12.0))
                    .color(TEXT_SECONDARY()),
            )
            .wrap(),
        );
    }
}

fn card_header(ui: &mut egui::Ui, label: &str, badge: &str, badge_color: Color32) {
    ui.horizontal(|ui| {
        ui.label(egui::RichText::new(label).font(bold_font(11.0)).color(TEXT_MUTED()));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            egui::Frame::NONE
                .fill(with_alpha(badge_color, 26))
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(8))
                .inner_margin(egui::Margin::symmetric(7, 2))
                .show(ui, |ui| {
                    ui.label(egui::RichText::new(badge).font(bold_font(9.5)).color(badge_color));
                });
        });
    });
    ui.add_space(6.0);
}

#[allow(clippy::too_many_arguments)]
fn render_app_connection_card(
    ui: &mut egui::Ui,
    req: &TeamRequest,
    app: &crate::models::TeamAppSuggestion,
    agent_name: &str,
    connected_apps: Option<&ConnectedAppsResponse>,
    pending_auth_links: &HashMap<String, String>,
    action: &mut CardAction,
) {
    let svc_slug = app.service.to_ascii_lowercase();
    // `accounts` only lists apps assigned to this teammate when the response was
    // fetched for the same teammate. A workspace-wide response has no assignments.
    let scoped_to_agent = connected_apps.is_some_and(|ca| ca.agent_id.as_deref() == Some(req.agent_id.as_str()));
    let live_connected = scoped_to_agent
        && connected_apps.is_some_and(|ca| {
            ca.all_assigned_accounts().iter().any(|a| {
                a.toolkit.eq_ignore_ascii_case(&svc_slug)
                    && !a.disabled
                    && (a.status.eq_ignore_ascii_case("active") || a.status.eq_ignore_ascii_case("connected"))
            })
        });
    let available_acc = connected_apps.and_then(|ca| {
        ca.all_available_accounts().into_iter().find(|a| {
            a.toolkit.eq_ignore_ascii_case(&svc_slug)
                && !a.disabled
                && (a.status.eq_ignore_ascii_case("active") || a.status.eq_ignore_ascii_case("connected"))
        })
    });
    let is_connected = live_connected
        || req.status.eq_ignore_ascii_case("accepted")
        || req.response.as_deref().is_some_and(|s| s.eq_ignore_ascii_case("connected"));
    let is_dismissed = req.status.eq_ignore_ascii_case("dismissed");
    let auth_link = pending_auth_links.get(&req.id);

    let badge = if is_connected {
        ("Connected", ACCENT_GREEN())
    } else if is_dismissed {
        ("Skipped", TEXT_MUTED())
    } else {
        ("Action needed", ACCENT_BLUE())
    };
    card_header(ui, &format!("{agent_name} · Suggested app"), badge.0, badge.1);

    let app_name = if !app.name.trim().is_empty() {
        app.name.as_str()
    } else if !req.title.trim().is_empty() {
        req.title.as_str()
    } else {
        app.service.as_str()
    };
    ui.label(egui::RichText::new(format!("Connect {app_name}")).font(bold_font(14.5)).color(TEXT_PRIMARY()));
    ui.label(egui::RichText::new(format!("For {agent_name} only")).font(regular_font(11.0)).color(TEXT_FAINT()));

    let reason = if !app.reason.trim().is_empty() {
        app.reason.as_str()
    } else {
        req.detail.as_str()
    };
    if !reason.trim().is_empty() {
        ui.add_space(6.0);
        ui.label(egui::RichText::new(reason).font(regular_font(12.5)).color(TEXT_SECONDARY()));
    }

    ui.add_space(10.0);
    if is_connected || is_dismissed {
        return;
    }

    ui.horizontal_wrapped(|ui| {
        if let Some(link) = auth_link {
            if ui
                .add(
                    egui::Button::new(egui::RichText::new("Continue sign-in").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(16))
                        .min_size(vec2(118.0, 30.0)),
                )
                .clicked()
            {
                open_url(link);
            }
        } else if let Some(avail) = available_acc {
            let lbl = avail
                .address
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .or_else(|| avail.label.as_deref().filter(|s| !s.trim().is_empty()))
                .or_else(|| avail.alias.as_deref().filter(|s| !s.trim().is_empty()))
                .unwrap_or("existing account");
            if ui
                .add(
                    egui::Button::new(egui::RichText::new(format!("Assign {lbl}")).font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(16))
                        .min_size(vec2(110.0, 30.0)),
                )
                .clicked()
            {
                action.assign_existing_app = Some((req.agent_id.clone(), avail.id.clone(), req.id.clone()));
            }
            if ui
                .add(egui::Button::new("New account").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(16)).min_size(vec2(92.0, 30.0)))
                .clicked()
            {
                action.connect_app = Some((req.agent_id.clone(), app.service.clone(), req.id.clone()));
            }
        } else if ui
            .add(
                egui::Button::new(egui::RichText::new(format!("Connect {app_name}")).font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                    .fill(ACCENT_WHITE_BTN())
                    .corner_radius(CornerRadius::same(16))
                    .min_size(vec2(124.0, 30.0)),
            )
            .clicked()
        {
            action.connect_app = Some((req.agent_id.clone(), app.service.clone(), req.id.clone()));
        }

        if ui
            .add(egui::Button::new("Use existing").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(16)).min_size(vec2(88.0, 30.0)))
            .clicked()
        {
            action.open_manage_apps = Some(req.agent_id.clone());
        }
        if ui
            .add(egui::Button::new(egui::RichText::new("Skip").color(TEXT_MUTED())).fill(Color32::TRANSPARENT).corner_radius(CornerRadius::same(16)).min_size(vec2(54.0, 30.0)))
            .clicked()
        {
            action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
        }
    });
}

fn render_browser_auth_card(
    ui: &mut egui::Ui,
    cards: &mut CardInteractionState,
    req: &TeamRequest,
    agent_name: &str,
    action: &mut CardAction,
) {
    let spec = req.browser_auth_spec();
    let setup_json = req.browser_auth_setup_json();
    let settled = req.is_settled();
    card_header(
        ui,
        &format!("{agent_name} · Secure website sign-in"),
        if settled { req.status.as_str() } else { "Secure" },
        if settled { ACCENT_GREEN() } else { ACCENT_PURPLE() },
    );

    let title_prefix = match spec.as_ref().map(|s| s.mode.as_str()) {
        Some("signup") => "Create account",
        Some("verify") => "Verify account",
        _ => "Sign in",
    };
    let origin = spec.as_ref().map(|s| s.origin.as_str()).unwrap_or("Website");
    ui.label(egui::RichText::new(format!("{title_prefix} · {origin}")).font(bold_font(13.5)).color(TEXT_PRIMARY()));
    if !req.detail.trim().is_empty() {
        ui.label(egui::RichText::new(&req.detail).font(regular_font(12.0)).color(TEXT_SECONDARY()));
    }

    if settled {
        if let Some(resp) = &req.response {
            ui.add_space(6.0);
            ui.label(egui::RichText::new(resp).font(regular_font(12.0)).color(ACCENT_GREEN()));
        }
        return;
    }

    if let (Some(card), Some(setup)) = (spec, setup_json) {
        ui.add_space(8.0);
        for f in &card.fields {
            let fkey = format!("{}:{}", req.id, f.id);
            let is_secret = f.r#type.eq_ignore_ascii_case("password");
            let reveal = *cards.reveal_secret.get(&fkey).unwrap_or(&false);
            let lbl = if f.required { f.label.clone() } else { format!("{} (optional)", f.label) };
            ui.label(egui::RichText::new(lbl).font(regular_font(11.0)).color(TEXT_MUTED()));
            ui.horizontal(|ui| {
                let entry = cards.field_values.entry(fkey.clone()).or_default();
                ui.add(TextEdit::singleline(entry).password(is_secret && !reveal).desired_width((ui.available_width() - 62.0).max(140.0)));
                if is_secret && ui.button(if reveal { "Hide" } else { "Show" }).clicked() {
                    cards.reveal_secret.insert(fkey, !reveal);
                }
            });
            ui.add_space(4.0);
        }
        for term in &card.terms {
            let tkey = format!("{}:term:{}", req.id, term.id);
            let mut chk = *cards.terms_checked.get(&tkey).unwrap_or(&false);
            ui.horizontal(|ui| {
                if ui.checkbox(&mut chk, &term.label).changed() {
                    cards.terms_checked.insert(tkey, chk);
                }
                if let Some(url) = term.url.as_deref().filter(|u| u.starts_with("https://")) {
                    if ui.link("Terms").clicked() {
                        open_url(url);
                    }
                }
            });
        }
        ui.add_space(6.0);
        ui.label(egui::RichText::new("Credentials go directly to your agent's private browser, never chat.").font(regular_font(10.5)).color(TEXT_FAINT()));
        ui.add_space(8.0);

        let fields_ok = card.fields.iter().filter(|f| f.required).all(|f| {
            cards.field_values.get(&format!("{}:{}", req.id, f.id)).is_some_and(|v| !v.trim().is_empty())
        });
        let terms_ok = card.terms.iter().filter(|t| t.required).all(|t| {
            *cards.terms_checked.get(&format!("{}:term:{}", req.id, t.id)).unwrap_or(&false)
        });
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    fields_ok && terms_ok,
                    egui::Button::new(egui::RichText::new(format!("{title_prefix} & continue")).font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(16)),
                )
                .clicked()
            {
                let mut vals = HashMap::new();
                for f in &card.fields {
                    let fkey = format!("{}:{}", req.id, f.id);
                    vals.insert(f.id.clone(), cards.field_values.remove(&fkey).unwrap_or_default());
                }
                let accepted: Vec<String> = card.terms.iter().filter(|t| *cards.terms_checked.get(&format!("{}:term:{}", req.id, t.id)).unwrap_or(&false)).map(|t| t.id.clone()).collect();
                action.submit_browser_auth = Some((req.id.clone(), setup, vals, accepted));
            }
            if ui.button("Cancel").clicked() {
                action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
            }
        });
    }
}

fn render_credential_card(
    ui: &mut egui::Ui,
    cards: &mut CardInteractionState,
    req: &TeamRequest,
    agent_name: &str,
    ssh_fingerprints: &HashMap<String, (String, Result<String, String>)>,
    action: &mut CardAction,
) {
    let cred = req.credential_spec();
    let setup_json = req.credential_setup_json();
    let settled = req.is_settled();
    let is_ssh = cred.as_ref().is_some_and(|c| {
        c.provider_hint.eq_ignore_ascii_case("ssh")
            || c.base_url.as_deref().is_some_and(|u| u.starts_with("ssh:"))
    });
    card_header(
        ui,
        &format!("{agent_name} · Secure credential request"),
        if settled { req.status.as_str() } else { "Required" },
        if settled { ACCENT_GREEN() } else { ACCENT_PURPLE() },
    );

    let default_label = cred.as_ref().and_then(|c| c.label.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| req.title.clone());
    ui.label(egui::RichText::new(&default_label).font(bold_font(13.5)).color(TEXT_PRIMARY()));
    if !req.detail.trim().is_empty() {
        ui.label(egui::RichText::new(&req.detail).font(regular_font(12.0)).color(TEXT_SECONDARY()));
    }

    if settled {
        if let Some(resp) = &req.response {
            ui.add_space(6.0);
            ui.label(egui::RichText::new(resp).font(regular_font(12.0)).color(ACCENT_GREEN()));
        }
        return;
    }

    let lbl_key = format!("{}:label", req.id);
    let url_key = format!("{}:baseUrl", req.id);
    let tok_key = format!("{}:token", req.id);
    if !cards.field_values.contains_key(&lbl_key) {
        cards.field_values.insert(lbl_key.clone(), default_label.clone());
    }
    if !cards.field_values.contains_key(&url_key) {
        cards.field_values.insert(url_key.clone(), cred.as_ref().and_then(|c| c.base_url.clone()).unwrap_or_default());
    }

    ui.add_space(8.0);
    if is_ssh {
        ui.label(egui::RichText::new("SSH address (ssh://user@host:22)").font(regular_font(11.0)).color(TEXT_MUTED()));
        ui.add(TextEdit::singleline(cards.field_values.entry(url_key.clone()).or_default()).desired_width(f32::INFINITY));
        ui.add_space(4.0);
        let reveal = *cards.reveal_secret.get(&tok_key).unwrap_or(&false);
        ui.label(egui::RichText::new("SSH password").font(regular_font(11.0)).color(TEXT_MUTED()));
        ui.horizontal(|ui| {
            ui.add(TextEdit::singleline(cards.field_values.entry(tok_key.clone()).or_default()).password(!reveal).desired_width((ui.available_width() - 62.0).max(140.0)));
            if ui.button(if reveal { "Hide" } else { "Show" }).clicked() {
                cards.reveal_secret.insert(tok_key.clone(), !reveal);
            }
        });
        ui.add_space(6.0);
        let cur_url = cards.field_values.get(&url_key).cloned().unwrap_or_default();
        if ui.button("Check server key").clicked() && !cur_url.trim().is_empty() {
            action.probe_ssh_host_key = Some((req.id.clone(), cur_url.trim().to_string()));
        }
        let mut fp_ok = String::new();
        if let Some((probed_addr, res)) = ssh_fingerprints.get(&req.id) {
            match res {
                Ok(fp) if probed_addr == cur_url.trim() => {
                    ui.label(egui::RichText::new(format!("Fingerprint: {fp}")).font(mono_font(10.5)).color(ACCENT_GREEN()));
                    let mut chk = *cards.ssh_confirmed.get(&req.id).unwrap_or(&false);
                    if ui.checkbox(&mut chk, "Fingerprint matches my server key").changed() {
                        cards.ssh_confirmed.insert(req.id.clone(), chk);
                    }
                    if chk {
                        fp_ok = fp.clone();
                    }
                }
                Err(e) => {
                    ui.label(egui::RichText::new(e).font(regular_font(11.0)).color(ACCENT_RED()));
                }
                _ => {}
            }
        }
        ui.add_space(8.0);
        let pw = cards.field_values.get(&tok_key).cloned().unwrap_or_default();
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    !pw.is_empty() && !fp_ok.is_empty(),
                    egui::Button::new(egui::RichText::new("Test & continue").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(16)),
                )
                .clicked()
            {
                let lbl = cards.field_values.get(&lbl_key).cloned().unwrap_or_else(|| default_label.clone());
                let pw_cap = cards.field_values.remove(&tok_key).unwrap_or_default();
                action.submit_ssh_credential = Some((req.id.clone(), lbl, cur_url.trim().to_string(), pw_cap, fp_ok));
            }
            if ui.button("Dismiss").clicked() {
                action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
            }
        });
        return;
    }

    let submitting = cards.submitting_ids.contains(&req.id);
    let mut enter_pressed = false;
    let structured_fields = cred.as_ref().and_then(|c| c.auth.as_ref()).map(|a| a.fields.as_slice()).unwrap_or(&[]);
    if setup_json.is_some() {
        if let Some(base_url) = cred.as_ref().and_then(|c| c.base_url.as_deref()).filter(|s| !s.trim().is_empty()) {
            ui.horizontal_wrapped(|ui| {
                ui.label(egui::RichText::new(base_url).font(mono_font(10.8)).color(TEXT_MUTED()));
                if let Some(doc_url) = cred.as_ref().and_then(|c| c.documentation_url.as_deref()).filter(|u| u.starts_with("https://")) {
                    if ui.link("API docs").clicked() {
                        open_url(doc_url);
                    }
                }
            });
            ui.add_space(4.0);
        }
    }
    if !structured_fields.is_empty() {
        for f in structured_fields {
            let fkey = format!("{}:{}", req.id, f.id);
            let is_secret = f.secret || f.input_type.as_deref() == Some("password");
            let reveal = *cards.reveal_secret.get(&fkey).unwrap_or(&false);
            ui.label(egui::RichText::new(if f.required { f.label.clone() } else { format!("{} (optional)", f.label) }).font(regular_font(11.0)).color(TEXT_MUTED()));
            ui.horizontal(|ui| {
                let resp = ui.add_enabled(
                    !submitting,
                    TextEdit::singleline(cards.field_values.entry(fkey.clone()).or_default())
                        .password(is_secret && !reveal)
                        .desired_width((ui.available_width() - 62.0).max(140.0)),
                );
                if resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                    enter_pressed = true;
                }
                if is_secret && ui.button(if reveal { "Hide" } else { "Show" }).clicked() {
                    cards.reveal_secret.insert(fkey, !reveal);
                }
            });
            ui.add_space(4.0);
        }
    } else {
        if setup_json.is_none() {
            ui.label(egui::RichText::new("API address").font(regular_font(11.0)).color(TEXT_MUTED()));
            ui.add_enabled(!submitting, TextEdit::singleline(cards.field_values.entry(url_key.clone()).or_default()).desired_width(f32::INFINITY));
            ui.add_space(4.0);
        }
        let reveal = *cards.reveal_secret.get(&tok_key).unwrap_or(&false);
        ui.label(egui::RichText::new("API key or access token").font(regular_font(11.0)).color(TEXT_MUTED()));
        ui.horizontal(|ui| {
            let resp = ui.add_enabled(
                !submitting,
                TextEdit::singleline(cards.field_values.entry(tok_key.clone()).or_default())
                    .password(!reveal)
                    .hint_text("Paste your key here")
                    .desired_width((ui.available_width() - 62.0).max(140.0)),
            );
            if resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                enter_pressed = true;
            }
            if ui.button(if reveal { "Hide" } else { "Show" }).clicked() {
                cards.reveal_secret.insert(tok_key.clone(), !reveal);
            }
        });
    }

    if let Some(err) = cards.card_errors.get(&req.id) {
        ui.add_space(6.0);
        egui::Frame::NONE
            .fill(with_alpha(ACCENT_RED(), 22))
            .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 110)))
            .corner_radius(CornerRadius::same(8))
            .inner_margin(egui::Margin::symmetric(10, 6))
            .show(ui, |ui| {
                ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
            });
    }

    ui.add_space(6.0);
    ui.label(egui::RichText::new("Saved securely on server. Never enters chat history.").font(regular_font(10.5)).color(TEXT_FAINT()));
    ui.add_space(8.0);
    let can_submit = !submitting && if !structured_fields.is_empty() {
        let has_req = structured_fields.iter().any(|f| f.required);
        if has_req {
            structured_fields.iter().filter(|f| f.required).all(|f| cards.field_values.get(&format!("{}:{}", req.id, f.id)).is_some_and(|v| !v.trim().is_empty()))
        } else {
            structured_fields.iter().any(|f| cards.field_values.get(&format!("{}:{}", req.id, f.id)).is_some_and(|v| !v.trim().is_empty()))
        }
    } else {
        cards.field_values.get(&tok_key).is_some_and(|v| !v.trim().is_empty())
    };
    let mut trigger_submit = enter_pressed && can_submit;
    ui.horizontal(|ui| {
        let btn_label = if submitting { "Connecting…" } else { "Connect & continue" };
        if ui
            .add_enabled(
                can_submit,
                egui::Button::new(
                    egui::RichText::new(btn_label)
                        .font(bold_font(12.0))
                        .color(if can_submit { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                )
                .fill(if can_submit { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                .stroke(Stroke::new(1.0, if can_submit { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                .corner_radius(CornerRadius::same(16)),
            )
            .clicked()
        {
            trigger_submit = true;
        }
        if ui.add_enabled(!submitting, egui::Button::new("Dismiss")).clicked() {
            cards.clear_request_secrets(&req.id);
            action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
        }
    });
    if trigger_submit {
        cards.submitting_ids.insert(req.id.clone());
        cards.card_errors.remove(&req.id);
        let lbl = cards.field_values.get(&lbl_key).cloned().unwrap_or(default_label);
        let url = cards.field_values.get(&url_key).cloned().unwrap_or_default();
        let prov = cred.as_ref().map(|c| c.provider_hint.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| "custom".into());
        let vp = cred.as_ref().and_then(|c| c.validation_path.clone()).unwrap_or_else(|| "/".into());
        let vals = if !structured_fields.is_empty() {
            let mut m = HashMap::new();
            for f in structured_fields {
                let fkey = format!("{}:{}", req.id, f.id);
                m.insert(f.id.clone(), cards.field_values.get(&fkey).cloned().unwrap_or_default());
            }
            Some(m)
        } else {
            None
        };
        let tok = cards.field_values.get(&tok_key).cloned().unwrap_or_default();
        action.submit_credential = Some((req.id.clone(), lbl, prov, url, tok, vp, setup_json, vals));
    }
}

fn render_app_approval_card(
    ui: &mut egui::Ui,
    cards: &mut CardInteractionState,
    req: &TeamRequest,
    app_act: &crate::models::TeamAppAction,
    agent_name: &str,
    action: &mut CardAction,
) {
    let settled = req.is_settled();
    let is_mail = app_act.tool.to_ascii_lowercase().contains("send") && app_act.service.to_ascii_lowercase().contains("mail");
    card_header(
        ui,
        &format!("{agent_name} · App approval · {}", app_act.service),
        if settled { req.status.as_str() } else { "Review required" },
        if settled { ACCENT_GREEN() } else { ACCENT_AMBER() },
    );
    ui.label(egui::RichText::new(if req.title.is_empty() { &app_act.tool } else { &req.title }).font(bold_font(13.5)).color(TEXT_PRIMARY()));
    ui.add_space(6.0);

    for (k, v) in &app_act.args {
        let akey = format!("{}:arg:{k}", req.id);
        let init_text = match v {
            Value::String(s) => s.clone(),
            other => serde_json::to_string_pretty(other).unwrap_or_else(|_| other.to_string()),
        };
        if !cards.edited_args.contains_key(&akey) {
            cards.edited_args.insert(akey.clone(), init_text);
        }
        ui.label(egui::RichText::new(k).font(regular_font(10.5)).color(TEXT_FAINT()));
        if settled {
            let txt = cards.edited_args.get(&akey).map(String::as_str).unwrap_or("");
            ui.label(egui::RichText::new(txt).font(regular_font(12.0)).color(TEXT_SECONDARY()));
        } else {
            let multiline = matches!(k.as_str(), "body" | "text" | "message_body");
            let entry = cards.edited_args.entry(akey).or_default();
            if multiline {
                ui.add(TextEdit::multiline(entry).desired_rows(3).desired_width(f32::INFINITY));
            } else {
                ui.add(TextEdit::singleline(entry).desired_width(f32::INFINITY));
            }
        }
        ui.add_space(4.0);
    }

    if settled {
        return;
    }

    let build_reviewed = |cards: &CardInteractionState| -> Value {
        let mut out = serde_json::Map::new();
        for (k, orig) in &app_act.args {
            let akey = format!("{}:arg:{k}", req.id);
            let raw = cards.edited_args.get(&akey).map(String::as_str).unwrap_or("");
            if orig.is_string() {
                out.insert(k.clone(), Value::String(raw.to_string()));
            } else {
                out.insert(k.clone(), serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.to_string())));
            }
        }
        Value::Object(out)
    };

    ui.add_space(8.0);
    ui.horizontal_wrapped(|ui| {
        if ui
            .add(
                egui::Button::new(egui::RichText::new(if is_mail { "Approve send" } else { "Accept" }).font(bold_font(12.0)).color(Color32::from_rgb(0x0A, 0x1A, 0x10)))
                    .fill(ACCENT_GREEN())
                    .corner_radius(CornerRadius::same(16)),
            )
            .clicked()
        {
            action.resolve_request = Some((req.id.clone(), "accept".into(), None, Some(build_reviewed(cards)), false, None, None));
        }
        if is_mail && ui.button("Save draft").clicked() {
            action.resolve_request = Some((req.id.clone(), "save-draft".into(), None, Some(build_reviewed(cards)), false, None, None));
        }
        if !is_mail && ui.button("Always allow").clicked() {
            action.resolve_request = Some((req.id.clone(), "always-allow".into(), None, None, false, None, None));
        }
        if ui.button("Dismiss").clicked() {
            action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
        }
    });
}

fn is_welcome_question_card(req: &TeamRequest) -> bool {
    let t = req.title.trim();
    req.kind == "question"
        && (t.starts_with("Hi, I'm ") || t.starts_with("Hi, I’m "))
        && t.ends_with("Where would you like to start?")
}

fn split_option_title_desc(opt: &str) -> (&str, Option<&str>) {
    for sep in [" — ", " – ", " - "] {
        if let Some((head, tail)) = opt.split_once(sep) {
            let h = head.trim();
            let t = tail.trim();
            if !h.is_empty() && !t.is_empty() {
                return (h, Some(t));
            }
        }
    }
    (opt.trim(), None)
}

fn render_standard_request_card(
    ui: &mut egui::Ui,
    cards: &mut CardInteractionState,
    req: &TeamRequest,
    agent_accent: Color32,
    action: &mut CardAction,
) {
    let settled = req.is_settled();
    let is_chief = settled && req.resolved_by.as_deref() == Some("chief");
    let is_question = !matches!(
        req.kind.as_str(),
        "permission" | "approval" | "plan_review" | "recommendation"
    ) && req.local_access.is_none();
    let is_welcome = is_welcome_question_card(req);

    // Clean modern question card header (no redundant "Question / Waiting" pill bar).
    if is_question && !settled {
        ui.horizontal_top(|ui| {
            let avail_w = (ui.available_width() - 28.0).max(160.0);
            ui.allocate_ui_with_layout(
                vec2(avail_w, 0.0),
                egui::Layout::top_down(egui::Align::Min),
                |ui| {
                    ui.add(
                        egui::Label::new(
                            egui::RichText::new(&req.title)
                                .font(bold_font(14.0))
                                .color(TEXT_PRIMARY()),
                        )
                        .wrap(),
                    );
                },
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Min), |ui| {
                let (xr, xresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                if xresp.hovered() {
                    ui.painter().rect_filled(xr, CornerRadius::same(6), BG_ELEVATED());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_close(
                    ui.painter(),
                    xr.center(),
                    11.0,
                    if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if xresp.on_hover_text("Dismiss").clicked() {
                    action.resolve_request = Some((req.id.clone(), "skip".into(), None, None, false, None, None));
                }
            });
        });
        if !is_welcome && !req.detail.trim().is_empty() {
            ui.add_space(4.0);
            render_bounded_request_detail(ui, &req.id, &req.detail);
        }
    } else {
        let label = match req.kind.as_str() {
            "permission" => "Permission request",
            "approval" => "Approval needed",
            "plan_review" => "Plan review",
            "recommendation" => "Recommendation",
            _ if req.local_access.is_some() => "Local PC access",
            _ => "Question",
        };
        let (badge, badge_col) = if is_chief {
            ("Handled by Chief", agent_accent)
        } else if settled {
            (req.status.as_str(), ACCENT_GREEN())
        } else if matches!(req.kind.as_str(), "permission" | "approval" | "plan_review") {
            ("Needs approval", ACCENT_AMBER())
        } else {
            ("Waiting", agent_accent)
        };
        card_header(ui, label, badge, badge_col);

        ui.add(
            egui::Label::new(
                egui::RichText::new(&req.title)
                    .font(bold_font(13.5))
                    .color(TEXT_PRIMARY()),
            )
            .wrap(),
        );
        if !req.detail.trim().is_empty() {
            ui.add_space(4.0);
            render_bounded_request_detail(ui, &req.id, &req.detail);
        }
    }

    if let Some(lm) = &req.local_access {
        ui.add_space(6.0);
        if let Some(dev) = &lm.device_name {
            ui.label(egui::RichText::new(format!("PC: {dev}")).font(mono_font(11.0)).color(ACCENT_BLUE()));
        }
        if !settled && lm.needs_pairing && ui.button("Open Local PC Link setup").clicked() {
            action.open_local_link_settings = true;
        }
    }

    if let Some(perm) = req.permission.as_deref().filter(|s| !s.trim().is_empty()) {
        let show = *cards.show_technical.get(&req.id).unwrap_or(&false);
        ui.add_space(4.0);
        if ui.add(egui::Button::new(egui::RichText::new(if show { "Hide technical details" } else { "Technical details" }).font(regular_font(11.0)).color(TEXT_FAINT())).frame(false)).clicked() {
            cards.show_technical.insert(req.id.clone(), !show);
        }
        if show {
            egui::Frame::NONE
                .fill(BG_INPUT())
                .corner_radius(CornerRadius::same(8))
                .inner_margin(egui::Margin::same(8))
                .show(ui, |ui| {
                    ui.label(egui::RichText::new(perm).font(mono_font(10.5)).color(TEXT_MUTED()));
                });
        }
    }

    if settled {
        if let Some(resp) = req.response.as_deref().filter(|s| !s.trim().is_empty()) {
            ui.add_space(8.0);
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(8))
                .inner_margin(egui::Margin::same(8))
                .show(ui, |ui| {
                    ui.label(egui::RichText::new(if is_chief { "Chief of Staff answered" } else { "Your answer" }).font(bold_font(10.5)).color(TEXT_FAINT()));
                    ui.label(egui::RichText::new(resp).font(regular_font(12.0)).color(TEXT_PRIMARY()));
                });
        }
        return;
    }

    ui.add_space(10.0);
    match req.kind.as_str() {
        "permission" => {
            ui.horizontal(|ui| {
                if ui.add(egui::Button::new(egui::RichText::new("Allow").font(bold_font(12.0)).color(Color32::from_rgb(0x0A, 0x1A, 0x10))).fill(ACCENT_GREEN()).corner_radius(CornerRadius::same(16)).min_size(vec2(82.0, 30.0))).clicked() {
                    action.resolve_request = Some((req.id.clone(), "approve".into(), None, None, false, None, None));
                }
                if ui.add(egui::Button::new(egui::RichText::new("Deny").color(ACCENT_RED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(16)).min_size(vec2(72.0, 30.0))).clicked() {
                    action.resolve_request = Some((req.id.clone(), "deny".into(), None, None, false, None, None));
                }
            });
        }
        "recommendation" => {
            ui.horizontal(|ui| {
                if ui.add(egui::Button::new(egui::RichText::new("Accept").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(16)).min_size(vec2(84.0, 30.0))).clicked() {
                    action.resolve_request = Some((req.id.clone(), "accept".into(), None, None, false, None, None));
                }
                if ui.add(egui::Button::new(egui::RichText::new("Dismiss").color(TEXT_MUTED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(16)).min_size(vec2(76.0, 30.0))).clicked() {
                    action.resolve_request = Some((req.id.clone(), "dismiss".into(), None, None, false, None, None));
                }
            });
        }
        _ => {
            let has_opts = !req.options.is_empty();
            let remember = *cards.remember_chief.get(&req.id).unwrap_or(&false);
            let sel_opt = cards.selected_options.get(&req.id).cloned().unwrap_or_default();
            let full_w = ui.available_width().max(200.0);

            if has_opts {
                for (idx, opt) in req.options.iter().enumerate() {
                    let letter = ((b'A' + (idx.min(25) as u8)) as char).to_string();
                    let (opt_title, opt_desc) = split_option_title_desc(opt);
                    let is_sel = sel_opt == *opt;
                    let row_id = Id::new(("cowork_q_opt", &req.id, idx));

                    let fill = if is_sel {
                        with_alpha(agent_accent, 34)
                    } else {
                        Color32::TRANSPARENT
                    };
                    let stroke_col = if is_sel {
                        with_alpha(agent_accent, 175)
                    } else {
                        Color32::TRANSPARENT
                    };

                    let frame_resp = egui::Frame::NONE
                        .fill(fill)
                        .stroke(Stroke::new(1.0, stroke_col))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::symmetric(8, 8))
                        .show(ui, |ui| {
                            ui.set_width((full_w - 16.0).max(160.0));
                            ui.horizontal_top(|ui| {
                                let (badge_rect, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::hover());
                                let badge_bg = if is_sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() };
                                let badge_fg = if is_sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() };
                                ui.painter().rect_filled(badge_rect, CornerRadius::same(6), badge_bg);
                                ui.painter().rect_stroke(
                                    badge_rect,
                                    CornerRadius::same(6),
                                    Stroke::new(1.0, if is_sel { ACCENT_WHITE_BTN() } else { BORDER_SUBTLE() }),
                                    egui::StrokeKind::Inside,
                                );
                                ui.painter().text(
                                    badge_rect.center(),
                                    Align2::CENTER_CENTER,
                                    &letter,
                                    bold_font(11.0),
                                    badge_fg,
                                );
                                ui.add_space(10.0);
                                ui.vertical(|ui| {
                                    ui.add(
                                        egui::Label::new(
                                            egui::RichText::new(opt_title)
                                                .font(bold_font(12.5))
                                                .color(TEXT_PRIMARY()),
                                        )
                                        .wrap()
                                        .selectable(false),
                                    );
                                    if let Some(desc) = opt_desc {
                                        ui.add_space(2.0);
                                        ui.add(
                                            egui::Label::new(
                                                egui::RichText::new(desc)
                                                    .font(regular_font(11.4))
                                                    .color(TEXT_MUTED()),
                                            )
                                            .wrap()
                                            .selectable(false),
                                        );
                                    }
                                });
                            });
                        })
                        .response;

                    let click_resp = ui.interact(frame_resp.rect, row_id, Sense::click());
                    if click_resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        if !is_sel {
                            ui.painter().rect_filled(
                                frame_resp.rect,
                                CornerRadius::same(10),
                                with_alpha(BG_ELEVATED(), 120),
                            );
                        }
                    }
                    if click_resp.clicked() {
                        let custom_empty = cards
                            .custom_answers
                            .get(&req.id)
                            .map(|s| s.trim().is_empty())
                            .unwrap_or(true);
                        if is_sel && custom_empty && !remember {
                            // Second click on selected option submits immediately.
                            action.resolve_request = Some((
                                req.id.clone(),
                                "answer".into(),
                                Some(opt.clone()),
                                None,
                                false,
                                None,
                                None,
                            ));
                        } else {
                            cards.selected_options.insert(req.id.clone(), opt.clone());
                        }
                    }
                    ui.add_space(2.0);
                }
                ui.add_space(6.0);
            }

            // Inline next-letter "Other" input box (e.g. D | Other) right below A/B/C.
            let other_letter = ((b'A' + (req.options.len().min(25) as u8)) as char).to_string();
            let other_id = Id::new(("cowork_q_other", &req.id));
            let other_focused = ui.memory(|m| m.has_focus(other_id));
            let mut enter_submit = false;
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(
                    1.0,
                    if other_focused { with_alpha(agent_accent, 180) } else { BORDER_SUBTLE() },
                ))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(8, 6))
                .show(ui, |ui| {
                    ui.set_width((full_w - 16.0).max(160.0));
                    ui.horizontal(|ui| {
                        if has_opts {
                            let (badge_rect, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::hover());
                            ui.painter().rect_filled(badge_rect, CornerRadius::same(6), BG_ELEVATED());
                            ui.painter().rect_stroke(
                                badge_rect,
                                CornerRadius::same(6),
                                Stroke::new(1.0, BORDER_SUBTLE()),
                                egui::StrokeKind::Inside,
                            );
                            ui.painter().text(
                                badge_rect.center(),
                                Align2::CENTER_CENTER,
                                &other_letter,
                                bold_font(11.0),
                                TEXT_SECONDARY(),
                            );
                            ui.add_space(6.0);
                        }
                        let entry = cards.custom_answers.entry(req.id.clone()).or_default();
                        let te_resp = ui.add(
                            TextEdit::singleline(entry)
                                .id(other_id)
                                .hint_text(if has_opts { "Other" } else { "Write your answer..." })
                                .frame(false)
                                .desired_width(f32::INFINITY),
                        );
                        if te_resp.changed() && !entry.trim().is_empty() && !is_welcome {
                            // Keep selection intact if user wants to combine, or clear on welcome card.
                        }
                        if te_resp.changed() && !entry.trim().is_empty() && is_welcome {
                            cards.selected_options.remove(&req.id);
                        }
                        if te_resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                            enter_submit = true;
                        }
                    });
                });

            // Optional "Remember for Chief of Staff" (hidden on welcome cards to keep them uncluttered).
            let mut rem = remember;
            if !is_welcome {
                ui.add_space(8.0);
                if ui.checkbox(&mut rem, "Remember this answer for Chief of Staff").changed() {
                    cards.remember_chief.insert(req.id.clone(), rem);
                    cards.chief_pattern.entry(req.id.clone()).or_insert_with(|| req.title.clone());
                    cards.chief_scope.entry(req.id.clone()).or_insert_with(|| "global".to_string());
                }
                if rem {
                    let pat = cards.chief_pattern.entry(req.id.clone()).or_insert_with(|| req.title.clone());
                    ui.add(TextEdit::singleline(pat).hint_text("Match phrase").desired_width(f32::INFINITY));
                    let scope = cards.chief_scope.entry(req.id.clone()).or_insert_with(|| "global".into());
                    ui.horizontal(|ui| {
                        ui.selectable_value(scope, "global".to_string(), "All chats");
                        ui.selectable_value(scope, "conversation".to_string(), "This chat only");
                    });
                }
            }

            ui.add_space(10.0);
            let combined = {
                let s = cards.selected_options.get(&req.id).map(String::as_str).unwrap_or("").trim();
                let c = cards.custom_answers.get(&req.id).map(String::as_str).unwrap_or("").trim();
                match (s.is_empty(), c.is_empty()) {
                    (false, false) => format!("{s}\n{c}"),
                    (false, true) => s.to_string(),
                    (true, false) => c.to_string(),
                    (true, true) => String::new(),
                }
            };
            if enter_submit && !combined.is_empty() {
                let pat = cards.chief_pattern.get(&req.id).cloned();
                let sc = cards.chief_scope.get(&req.id).cloned();
                action.resolve_request = Some((req.id.clone(), "answer".into(), Some(combined), None, rem, pat, sc));
            } else {
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_submit = !combined.is_empty();
                    let done_fill = if can_submit {
                        ACCENT_WHITE_BTN()
                    } else {
                        BG_ELEVATED()
                    };
                    let done_fg = if can_submit {
                        ACCENT_WHITE_BTN_TEXT()
                    } else {
                        TEXT_MUTED()
                    };
                    if ui
                        .add_enabled(
                            can_submit,
                            egui::Button::new(egui::RichText::new("Done").font(bold_font(12.0)).color(done_fg))
                                .fill(done_fill)
                                .corner_radius(CornerRadius::same(16))
                                .min_size(vec2(72.0, 32.0)),
                        )
                        .clicked()
                    {
                        let pat = cards.chief_pattern.get(&req.id).cloned();
                        let sc = cards.chief_scope.get(&req.id).cloned();
                        action.resolve_request = Some((req.id.clone(), "answer".into(), Some(combined), None, rem, pat, sc));
                    }
                    ui.add_space(6.0);
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Skip").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                                .fill(Color32::TRANSPARENT)
                                .corner_radius(CornerRadius::same(16))
                                .min_size(vec2(56.0, 32.0)),
                        )
                        .clicked()
                    {
                        action.resolve_request = Some((req.id.clone(), "skip".into(), None, None, false, None, None));
                    }
                });
            }
        }
    }
}
