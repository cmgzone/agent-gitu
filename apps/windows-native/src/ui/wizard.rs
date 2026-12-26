use crate::models::ModelsCatalogResponse;
use crate::theme::{
    bold_font, card_highlight_bg, field_label, medium_font, paint_appearance_picker,
    paint_curved_canvas, popover_shadow, regular_font, styled_multiline_input, styled_text_input,
    with_alpha, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT,
    BG_CARD, BG_ELEVATED, BG_HOVER, BG_RAIL, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE,
    SHELL_GUTTER, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::agent_editor::{normalize_avatar_hex, AVATAR_SWATCHES, PIKPAM_TEMPLATES};
use crate::ui::icons::{
    paint_check, paint_close, paint_copy, paint_plus, paint_refresh, paint_wand,
};
use crate::ui::mascots::{
    canonical_dot_shape, default_accent_hex_for, paint_character_with_color, paint_clay_avatar,
    paint_pikpam_logo, resolve_character_key, CHARACTER_KEYS,
};
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Rect, Sense, Stroke, StrokeKind,
};
use serde_json::{json, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum WizardAgentMode {
    #[default]
    Pick,
    Team,
    Custom,
}

#[derive(Debug, Clone)]
pub struct CustomWizardAgent {
    pub name: String,
    pub tagline: String,
    pub shape: String,
    pub color: String,
    pub custom_color_picked: bool,
    pub system_prompt: String,
}

impl Default for CustomWizardAgent {
    fn default() -> Self {
        Self {
            name: String::new(),
            tagline: String::new(),
            shape: "orb".to_string(),
            color: "#ff6b57".to_string(),
            custom_color_picked: false,
            system_prompt: String::new(),
        }
    }
}

impl CustomWizardAgent {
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
}

#[derive(Debug, Clone)]
pub struct SetupWizardState {
    pub open: bool,
    pub step: usize, // 0 = Agents, 1 = PikRouter, 2 = Finish
    pub agent_mode: WizardAgentMode,
    pub selected_agent_indices: Vec<usize>,
    pub custom_draft: CustomWizardAgent,
    pub custom_agents: Vec<CustomWizardAgent>,
    pub provider: String,
    pub model: String,
    pub api_key: String,
    pub show_key: bool,
    pub start_mode: String, // "cowork" | "coding"
    pub busy: bool,
    pub status_message: Option<String>,
    pub error_message: Option<String>,
    pub can_dismiss: bool,
    pub from_onboarding: bool,
}

impl Default for SetupWizardState {
    fn default() -> Self {
        Self {
            open: false,
            step: 0,
            agent_mode: WizardAgentMode::Pick,
            selected_agent_indices: vec![0, 1, 3], // Starter 3: P.A, Atlas, Forge (matches Web UI)
            custom_draft: CustomWizardAgent::default(),
            custom_agents: Vec::new(),
            provider: "pikrouter".to_string(),
            model: String::new(),
            api_key: String::new(),
            show_key: false,
            start_mode: "cowork".to_string(),
            busy: false,
            status_message: None,
            error_message: None,
            can_dismiss: true,
            from_onboarding: false,
        }
    }
}

impl SetupWizardState {
    pub fn open_fresh(&mut self, can_dismiss: bool, current_model: Option<&str>) {
        self.open_with_mode(can_dismiss, false, current_model);
    }

    pub fn open_for_onboarding(&mut self, current_model: Option<&str>) {
        self.open_with_mode(true, true, current_model);
    }

    pub fn open_with_mode(
        &mut self,
        can_dismiss: bool,
        from_onboarding: bool,
        current_model: Option<&str>,
    ) {
        let mut next = Self {
            open: true,
            can_dismiss,
            from_onboarding,
            ..Default::default()
        };
        if let Some(m) = current_model.filter(|s| !s.is_empty()) {
            if let Some((prov, model_id)) = m.split_once("::") {
                next.provider = prov.to_string();
                next.model = model_id.to_string();
            } else {
                next.model = m.to_string();
            }
        }
        *self = next;
    }

    pub fn summary_text(&self) -> String {
        match self.agent_mode {
            WizardAgentMode::Team => format!(
                "Full Pikpam Team: all {} ready-made agents + shared team chat will be created.",
                PIKPAM_TEMPLATES.len()
            ),
            WizardAgentMode::Custom => {
                let queued = self.custom_agents.len()
                    + usize::from(!self.custom_draft.name.trim().is_empty());
                let count = queued.max(1);
                format!(
                    "Custom Agent mode: {} custom teammate{} ready to create.",
                    count,
                    if count == 1 { "" } else { "s" }
                )
            }
            WizardAgentMode::Pick => format!(
                "Ready-made Pikpam Agents: {} of {} selected.",
                self.selected_agent_indices.len(),
                PIKPAM_TEMPLATES.len()
            ),
        }
    }
}

/// Builds the exact API payloads for the wizard's chosen agents.
/// Returns `(agent_payloads, should_create_team_chat)`.
pub fn build_wizard_agent_specs(state: &SetupWizardState) -> (Vec<Value>, bool) {
    let mut specs = Vec::new();
    let mut create_team_chat = false;

    match state.agent_mode {
        WizardAgentMode::Team => {
            create_team_chat = true;
            for tpl in PIKPAM_TEMPLATES {
                specs.push(json!({
                    "name": tpl.name,
                    "tagline": tpl.tagline,
                    "description": tpl.description,
                    "systemPrompt": tpl.prompt,
                    "avatar": { "shape": canonical_dot_shape(tpl.shape), "color": tpl.color },
                    "skills": tpl.skills,
                    "allowShell": tpl.allow_shell,
                    "allowWrites": tpl.allow_writes,
                    "allowConfig": tpl.allow_config,
                    "useHostComputer": tpl.use_host_computer,
                    "chiefOfStaff": tpl.chief_of_staff,
                    "delegateOnly": tpl.delegate_only,
                }));
            }
        }
        WizardAgentMode::Custom => {
            let mut list = state.custom_agents.clone();
            if !state.custom_draft.name.trim().is_empty() {
                list.push(state.custom_draft.clone());
            }
            for a in list {
                let name = a.name.trim();
                if name.is_empty() {
                    continue;
                }
                let tagline = if a.tagline.trim().is_empty() {
                    "Custom specialist"
                } else {
                    a.tagline.trim()
                };
                let prompt = if a.system_prompt.trim().is_empty() {
                    format!("You are {name}, a helpful Pikpam specialist.")
                } else {
                    a.system_prompt.trim().to_string()
                };
                specs.push(json!({
                    "name": name,
                    "tagline": tagline,
                    "description": "",
                    "systemPrompt": prompt,
                    "avatar": {
                        "shape": canonical_dot_shape(&a.shape),
                        "color": normalize_avatar_hex(&a.color).unwrap_or_else(|| default_accent_hex_for(&a.shape).to_string()),
                    },
                    "skills": ["browser-workflow", "pikpam-ecosystem"],
                    "allowShell": true,
                    "allowWrites": true,
                    "allowConfig": false,
                    "useHostComputer": true,
                    "chiefOfStaff": false,
                }));
            }
        }
        WizardAgentMode::Pick => {
            for &idx in &state.selected_agent_indices {
                if let Some(tpl) = PIKPAM_TEMPLATES.get(idx) {
                    specs.push(json!({
                        "name": tpl.name,
                        "tagline": tpl.tagline,
                        "description": tpl.description,
                        "systemPrompt": tpl.prompt,
                        "avatar": { "shape": canonical_dot_shape(tpl.shape), "color": tpl.color },
                        "skills": tpl.skills,
                        "allowShell": tpl.allow_shell,
                        "allowWrites": tpl.allow_writes,
                        "allowConfig": tpl.allow_config,
                        "useHostComputer": tpl.use_host_computer,
                        "chiefOfStaff": tpl.chief_of_staff,
                        "delegateOnly": tpl.delegate_only,
                    }));
                }
            }
            if state.selected_agent_indices.len() == PIKPAM_TEMPLATES.len() {
                create_team_chat = true;
            }
        }
    }

    (specs, create_team_chat)
}

#[derive(Debug, Default)]
pub struct SetupWizardAction {
    pub close: bool,
    pub back_to_connection: bool,
    pub skip_onboarding: bool,
    pub refresh_models: bool,
    pub start_pik_oauth: bool,
    pub save_api_key: Option<(String, String)>, // (provider_id, key)
    pub set_theme: Option<String>,
    pub copy_server_url: bool,
    pub finish: bool,
}

#[allow(clippy::too_many_arguments)]
pub fn show_setup_wizard(
    ctx: &egui::Context,
    state: &mut SetupWizardState,
    models: Option<&ModelsCatalogResponse>,
    current_theme: &str,
    server_url: &str,
    existing_agents_count: usize,
    time: f64,
) -> SetupWizardAction {
    let mut action = SetupWizardAction::default();
    if !state.open {
        return action;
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
            let outer = ui.max_rect();
            paint_curved_canvas(ui.painter(), outer);
            // Subtle shadow feel via single outer frame.
            let _ = popover_shadow();

            let header_h = 60.0;
            let footer_h = 66.0;
            let header_rect = Rect::from_min_max(outer.min, pos2(outer.max.x, outer.min.y + header_h));
            let footer_rect = Rect::from_min_max(pos2(outer.min.x, outer.max.y - footer_h), outer.max);
            let body_rect = Rect::from_min_max(pos2(outer.min.x, header_rect.max.y), pos2(outer.max.x, footer_rect.min.y));

            // Header: Brand left | Floating pill stepper center | Subtitle + close right.
            ui.painter().line_segment(
                [pos2(header_rect.min.x + 16.0, header_rect.max.y - 0.5), pos2(header_rect.max.x - 16.0, header_rect.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(header_rect.shrink2(vec2(20.0, 0.0))), |ui| {
                let hr = ui.max_rect();
                // Left brand (official Pikpam icon).
                let logo_r = Rect::from_center_size(pos2(hr.min.x + 16.0, hr.center().y), vec2(28.0, 28.0));
                paint_pikpam_logo(ui.ctx(), ui.painter(), logo_r);
                ui.painter().text(pos2(logo_r.max.x + 9.0, hr.center().y), Align2::LEFT_CENTER, "Pikpam", bold_font(14.0), TEXT_PRIMARY());

                // Center pill stepper.
                let steps = ["Agents", "PikRouter", "Finish"];
                let pill_w = 312.0;
                let pill_h = 38.0;
                let pill_r = Rect::from_center_size(hr.center(), vec2(pill_w, pill_h));
                ui.painter().rect_filled(pill_r, CornerRadius::same(19), BG_ELEVATED());
                ui.painter().rect_stroke(pill_r, CornerRadius::same(19), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);

                let seg_w = (pill_w - 8.0) / 3.0;
                for (i, label) in steps.iter().enumerate() {
                    let sr = Rect::from_min_size(pos2(pill_r.min.x + 4.0 + i as f32 * seg_w, pill_r.min.y + 4.0), vec2(seg_w, pill_h - 8.0));
                    let active = i == state.step;
                    let done = i < state.step;
                    let sresp = if done && !state.busy {
                        let resp = ui.interact(sr, egui::Id::new(("wizard_step_pill", i)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
                        if resp.hovered() {
                            ui.painter().rect_filled(sr, CornerRadius::same(15), BG_HOVER());
                        }
                        Some(resp)
                    } else {
                        None
                    };
                    if active {
                        ui.painter().rect_filled(sr, CornerRadius::same(15), ACCENT_WHITE_BTN());
                    }
                    let fg = if active { ACCENT_WHITE_BTN_TEXT() } else if done { TEXT_PRIMARY() } else { TEXT_MUTED() };
                    let num_c = pos2(sr.min.x + 16.0, sr.center().y);
                    ui.painter().circle_filled(num_c, 9.5, if active { ACCENT_WHITE_BTN_TEXT() } else if done { ACCENT_GREEN() } else { Color32::TRANSPARENT });
                    if !active && !done {
                        ui.painter().circle_stroke(num_c, 9.5, Stroke::new(1.0, BORDER_STRONG()));
                    }
                    if done {
                        paint_check(ui.painter(), num_c, 10.0, Color32::WHITE);
                    } else {
                        ui.painter().text(num_c, Align2::CENTER_CENTER, (i + 1).to_string(), bold_font(10.0), if active { ACCENT_WHITE_BTN() } else { TEXT_MUTED() });
                    }
                    ui.painter().text(pos2(num_c.x + 16.0, sr.center().y), Align2::LEFT_CENTER, *label, if active { bold_font(12.0) } else { medium_font(12.0) }, fg);
                    if sresp.is_some_and(|r| r.clicked()) {
                        state.error_message = None;
                        state.step = i;
                    }
                }

                // Right caption / onboarding Step 3 of 3 + optional close.
                let mut rx = hr.max.x;
                if state.can_dismiss {
                    let cr = Rect::from_center_size(pos2(rx - 14.0, hr.center().y), vec2(28.0, 28.0));
                    let cresp = ui
                        .interact(cr, egui::Id::new("wizard_close"), Sense::click())
                        .on_hover_text(if state.from_onboarding { "Skip Setup Wizard" } else { "Close Setup Wizard" })
                        .on_hover_cursor(CursorIcon::PointingHand);
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(8), BG_HOVER());
                    }
                    paint_close(ui.painter(), cr.center(), 12.0, TEXT_MUTED());
                    if cresp.clicked() {
                        if state.from_onboarding {
                            action.skip_onboarding = true;
                        } else {
                            action.close = true;
                        }
                    }
                    rx -= 38.0;
                }
                if hr.width() >= 900.0 {
                    if state.from_onboarding {
                        ui.painter().text(
                            pos2(rx, hr.center().y),
                            Align2::RIGHT_CENTER,
                            "Step 3 of 3 · Setup Wizard",
                            medium_font(11.5),
                            TEXT_SECONDARY(),
                        );
                    } else {
                        ui.painter().text(
                            pos2(rx, hr.center().y),
                            Align2::RIGHT_CENTER,
                            "Your Pikpam team. Powered by PikRouter.",
                            regular_font(11.0),
                            TEXT_MUTED(),
                        );
                    }
                }
            });

            // Scrollable body.
            let is_narrow = state.step != 0;
            let content_w = if is_narrow {
                (body_rect.width() - 48.0).clamp(360.0, 640.0)
            } else {
                (body_rect.width() - 48.0).clamp(400.0, 1060.0)
            };
            let side_pad = ((body_rect.width() - content_w) * 0.5).max(24.0);

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(body_rect), |ui| {
                ui.set_clip_rect(body_rect);
                egui::ScrollArea::vertical()
                    .id_salt("setup_wizard_scroll")
                    .max_height(body_rect.height())
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.add_space(side_pad);
                            ui.vertical(|ui| {
                                ui.set_width(content_w);
                                ui.add_space(22.0);

                                let (title, desc) = match state.step {
                                    0 => (
                                        "Choose your Pikpam agents",
                                        "Pick from 10 ready-made pikpam.com agents, launch the full 10-agent team, or create your own custom agent.",
                                    ),
                                    1 => (
                                        "Connect PikRouter AI",
                                        "PikRouter (pikpam.com) is the primary AI provider for your workspace and agents.",
                                    ),
                                    _ => (
                                        "Make yourself at home",
                                        "Choose your workspace theme. Your selected agents will open right inside Cowork.",
                                    ),
                                };
                                ui.label(egui::RichText::new(title).font(bold_font(24.0)).color(TEXT_PRIMARY()));
                                ui.add_space(4.0);
                                ui.label(egui::RichText::new(desc).font(regular_font(13.0)).color(TEXT_MUTED()));
                                if state.from_onboarding && state.step == 0 && existing_agents_count > 0 {
                                    ui.add_space(12.0);
                                    egui::Frame::NONE
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(12))
                                        .inner_margin(egui::Margin::symmetric(14, 10))
                                        .show(ui, |ui| {
                                            ui.set_width(ui.available_width());
                                            ui.horizontal(|ui| {
                                                ui.label(
                                                    egui::RichText::new(format!(
                                                        "This workspace already has {existing_agents_count} agent{}. Add or update specialists below, or skip straight to your workspace.",
                                                        if existing_agents_count == 1 { "" } else { "s" }
                                                    ))
                                                    .font(regular_font(12.0))
                                                    .color(TEXT_SECONDARY()),
                                                );
                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                    if ui
                                                        .add(
                                                            egui::Button::new(egui::RichText::new("Open Workspace").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                                                .fill(ACCENT_WHITE_BTN())
                                                                .corner_radius(CornerRadius::same(8)),
                                                        )
                                                        .clicked()
                                                    {
                                                        action.skip_onboarding = true;
                                                    }
                                                });
                                            });
                                        });
                                }
                                ui.add_space(18.0);

                                match state.step {
                                    0 => show_step_agents(ui, state, content_w, time),
                                    1 => show_step_pikrouter(ui, state, models, &mut action),
                                    _ => show_step_finish(ui, state, current_theme, server_url, &mut action),
                                }

                                if let Some(err) = state.error_message.as_deref() {
                                    ui.add_space(14.0);
                                    egui::Frame::NONE
                                        .fill(with_alpha(ACCENT_RED(), 22))
                                        .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 85)))
                                        .corner_radius(CornerRadius::same(12))
                                        .inner_margin(egui::Margin::symmetric(14, 10))
                                        .show(ui, |ui| {
                                            ui.label(egui::RichText::new(err).font(regular_font(12.5)).color(ACCENT_RED()));
                                        });
                                } else if let Some(msg) = state.status_message.as_deref() {
                                    ui.add_space(14.0);
                                    egui::Frame::NONE
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(12))
                                        .inner_margin(egui::Margin::symmetric(14, 10))
                                        .show(ui, |ui| {
                                            ui.label(egui::RichText::new(msg).font(regular_font(12.5)).color(TEXT_PRIMARY()));
                                        });
                                }

                                ui.add_space(24.0);
                            });
                        });
                    });
            });

            // Footer: Back | Set up later (step 1) | Continue / Open Cowork.
            ui.painter().line_segment(
                [pos2(footer_rect.min.x + 16.0, footer_rect.min.y + 0.5), pos2(footer_rect.max.x - 16.0, footer_rect.min.y + 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(footer_rect.shrink2(vec2(28.0, 0.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    if state.step > 0
                        && ui
                            .add_enabled(
                                !state.busy,
                                egui::Button::new(egui::RichText::new("Back").font(medium_font(12.5)).color(TEXT_SECONDARY()))
                                    .fill(Color32::TRANSPARENT)
                                    .corner_radius(CornerRadius::same(18))
                                    .min_size(vec2(72.0, 36.0)),
                            )
                            .clicked()
                    {
                        state.error_message = None;
                        state.step -= 1;
                    } else if state.step == 0
                        && state.from_onboarding
                        && ui
                            .add_enabled(
                                !state.busy,
                                egui::Button::new(egui::RichText::new("Back to server").font(medium_font(12.5)).color(TEXT_SECONDARY()))
                                    .fill(Color32::TRANSPARENT)
                                    .corner_radius(CornerRadius::same(18))
                                    .min_size(vec2(106.0, 36.0)),
                            )
                            .clicked()
                    {
                        state.error_message = None;
                        action.back_to_connection = true;
                    }

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let next_lbl = if state.step == 2 {
                            if state.busy {
                                "Creating workspace..."
                            } else if state.start_mode == "coding" {
                                "Open Coding"
                            } else {
                                "Open Cowork"
                            }
                        } else {
                            "Continue"
                        };
                        if ui
                            .add_enabled(
                                !state.busy,
                                egui::Button::new(egui::RichText::new(next_lbl).font(bold_font(12.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(19))
                                    .min_size(vec2(126.0, 38.0)),
                            )
                            .clicked()
                        {
                            state.error_message = None;
                            if state.step == 0 {
                                match state.agent_mode {
                                    WizardAgentMode::Pick if state.selected_agent_indices.is_empty() => {
                                        state.error_message = Some("Select at least one ready-made Pikpam agent, choose the full team, or create a custom agent.".into());
                                    }
                                    WizardAgentMode::Custom
                                        if state.custom_draft.name.trim().is_empty()
                                            && state.custom_agents.is_empty() =>
                                    {
                                        state.error_message = Some("Enter a name for your custom agent before continuing.".into());
                                    }
                                    _ => {
                                        state.step = 1;
                                        if models.is_none() {
                                            action.refresh_models = true;
                                        }
                                    }
                                }
                            } else if state.step == 1 {
                                if !state.api_key.trim().is_empty() {
                                    state.error_message = Some("Save your API key before continuing.".into());
                                } else {
                                    state.step = 2;
                                }
                            } else {
                                state.busy = true;
                                state.status_message = Some("Creating your Pikpam workspace...".into());
                                action.finish = true;
                            }
                        }

                        if state.step == 1
                            && ui
                                .add_enabled(
                                    !state.busy,
                                    egui::Button::new(egui::RichText::new("Set up later").font(medium_font(12.5)).color(TEXT_MUTED()))
                                        .fill(Color32::TRANSPARENT)
                                        .corner_radius(CornerRadius::same(18))
                                        .min_size(vec2(96.0, 36.0)),
                                )
                                .clicked()
                        {
                            state.error_message = None;
                            state.step = 2;
                        } else if state.step == 0
                            && state.from_onboarding
                            && ui
                                .add_enabled(
                                    !state.busy,
                                    egui::Button::new(egui::RichText::new("Skip setup").font(medium_font(12.5)).color(TEXT_MUTED()))
                                        .fill(Color32::TRANSPARENT)
                                        .corner_radius(CornerRadius::same(18))
                                        .min_size(vec2(92.0, 36.0)),
                                )
                                .clicked()
                        {
                            state.error_message = None;
                            action.skip_onboarding = true;
                        }
                    });
                });
            });
        });

    action
}

fn show_step_agents(ui: &mut egui::Ui, state: &mut SetupWizardState, content_w: f32, time: f64) {
    // Mode pill switch (matches .setup-agent-modes).
    egui::Frame::NONE
        .fill(BG_ELEVATED())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(19))
        .inner_margin(egui::Margin::same(4))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 2.0;
                for (mode, label) in [
                    (WizardAgentMode::Pick, "Choose Agents (10)"),
                    (WizardAgentMode::Team, "Choose Full Team"),
                    (WizardAgentMode::Custom, "Create Custom Agent"),
                ] {
                    let active = state.agent_mode == mode;
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(label)
                                    .font(if active { bold_font(12.0) } else { medium_font(12.0) })
                                    .color(if active { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                            )
                            .fill(if active { ACCENT_WHITE_BTN() } else { Color32::TRANSPARENT })
                            .stroke(Stroke::NONE)
                            .corner_radius(CornerRadius::same(16))
                            .min_size(vec2(138.0, 32.0)),
                        )
                        .clicked()
                    {
                        state.agent_mode = mode;
                        state.error_message = None;
                        if mode == WizardAgentMode::Team {
                            state.selected_agent_indices = (0..PIKPAM_TEMPLATES.len()).collect();
                        }
                    }
                }
            });
        });

    ui.add_space(16.0);

    if state.agent_mode == WizardAgentMode::Custom {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(16))
            .inner_margin(egui::Margin::same(18))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                let active_accent = crate::theme::parse_hex_color(Some(&state.custom_draft.color), ACCENT_BLUE());
                ui.horizontal(|ui| {
                    let (pr, _) = ui.allocate_exact_size(vec2(54.0, 54.0), Sense::hover());
                    ui.painter().rect_filled(pr, CornerRadius::same(14), with_alpha(active_accent, 24));
                    ui.painter().rect_stroke(pr, CornerRadius::same(14), Stroke::new(1.2, with_alpha(active_accent, 115)), StrokeKind::Inside);
                    paint_clay_avatar(
                        ui.ctx(),
                        ui.painter(),
                        pr.shrink(3.0),
                        Some(&state.custom_draft.shape),
                        Some(&state.custom_draft.color),
                        AvatarExpression::Happy,
                        time,
                        0.0,
                    );
                    ui.add_space(10.0);
                    ui.vertical(|ui| {
                        ui.set_width((ui.available_width() - 4.0).max(160.0));
                        ui.columns(2, |cols| {
                            field_label(&mut cols[0], "Agent name", true, None);
                            styled_text_input(&mut cols[0], &mut state.custom_draft.name, "e.g. Kira, Orion, Maya…", false, f32::INFINITY);
                            field_label(&mut cols[1], "Role / specialty", false, None);
                            styled_text_input(&mut cols[1], &mut state.custom_draft.tagline, "e.g. Pikpam Store Manager", false, f32::INFINITY);
                        });
                    });
                });
                ui.add_space(12.0);
                field_label(ui, "Character mascot", false, None);
                ui.add_space(4.0);
                let cur_key = resolve_character_key(Some(&state.custom_draft.shape));
                let gap = 8.0_f32;
                let char_cols = if content_w >= 620.0 { 5 } else { 3 };
                let cw = ((ui.available_width() - gap * (char_cols - 1) as f32) / char_cols as f32).max(68.0);
                for chunk in CHARACTER_KEYS.chunks(char_cols) {
                    let (rr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 64.0), Sense::empty());
                    for (ci, (key, label)) in chunk.iter().enumerate() {
                        let cr = Rect::from_min_size(pos2(rr.min.x + ci as f32 * (cw + gap), rr.min.y), vec2(cw, 64.0));
                        let resp = ui.interact(cr, egui::Id::new(("wiz_char", *key)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
                        let sel = cur_key == *key;
                        ui.painter().rect_filled(cr, CornerRadius::same(12), if sel { with_alpha(active_accent, 36) } else if resp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                        ui.painter().rect_stroke(cr, CornerRadius::same(12), Stroke::new(if sel { 1.5 } else { 1.0 }, if sel { active_accent } else { BORDER_HAIRLINE() }), StrokeKind::Inside);
                        paint_character_with_color(
                            ui.ctx(),
                            ui.painter(),
                            key,
                            if sel { Some(&state.custom_draft.color) } else { None },
                            pos2(cr.center().x, cr.min.y + 25.0),
                            34.0,
                        );
                        ui.painter().text(pos2(cr.center().x, cr.max.y - 11.0), Align2::CENTER_CENTER, *label, medium_font(10.5), if sel { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if resp.clicked() {
                            state.custom_draft.select_character(key);
                        }
                    }
                    ui.add_space(gap);
                }
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.label(egui::RichText::new("Character color").font(medium_font(11.5)).color(TEXT_MUTED()));
                    ui.add_space(6.0);
                    for hex in AVATAR_SWATCHES {
                        let col = crate::theme::parse_hex_color(Some(hex), ACCENT_BLUE());
                        let sel = state.custom_draft.color.eq_ignore_ascii_case(hex);
                        let (sr, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::empty());
                        let sresp = ui
                            .interact(sr, egui::Id::new(("wiz_color_swatch", *hex)), Sense::click())
                            .on_hover_cursor(CursorIcon::PointingHand)
                            .on_hover_text(*hex);
                        ui.painter().circle_filled(sr.center(), if sel { 9.0 } else if sresp.hovered() { 8.6 } else { 7.5 }, col);
                        if sel {
                            ui.painter().circle_stroke(sr.center(), 11.2, Stroke::new(1.6, TEXT_PRIMARY()));
                            paint_check(ui.painter(), sr.center(), 8.0, Color32::WHITE);
                        } else if sresp.hovered() {
                            ui.painter().circle_stroke(sr.center(), 10.8, Stroke::new(1.2, BORDER_STRONG()));
                        }
                        if sresp.clicked() {
                            state.custom_draft.select_color(hex);
                        }
                    }
                });
                ui.add_space(12.0);
                field_label(ui, "Instructions (system prompt)", false, None);
                styled_multiline_input(ui, &mut state.custom_draft.system_prompt, "Describe what this agent focuses on and how it should work on Pikpam…", 3);

                if !state.custom_agents.is_empty() {
                    ui.add_space(10.0);
                    let mut remove_idx = None;
                    ui.horizontal_wrapped(|ui| {
                        for (i, a) in state.custom_agents.iter().enumerate() {
                            let label = if a.tagline.is_empty() {
                                a.name.clone()
                            } else {
                                format!("{} · {}", a.name, a.tagline)
                            };
                            egui::Frame::NONE
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(14))
                                .inner_margin(egui::Margin::symmetric(10, 4))
                                .show(ui, |ui| {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new(label).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                                        let (xr, xresp) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::click());
                                        let xresp = xresp.on_hover_cursor(CursorIcon::PointingHand);
                                        paint_close(ui.painter(), xr.center(), 8.0, TEXT_MUTED());
                                        if xresp.clicked() {
                                            remove_idx = Some(i);
                                        }
                                    });
                                });
                        }
                    });
                    if let Some(i) = remove_idx {
                        state.custom_agents.remove(i);
                    }
                }

                ui.add_space(10.0);
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("+ Save & add another custom agent").font(medium_font(12.0)).color(TEXT_PRIMARY()))
                            .fill(BG_ELEVATED())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(16)),
                    )
                    .clicked()
                {
                    if state.custom_draft.name.trim().is_empty() {
                        state.error_message = Some("Enter a name for your custom agent first.".into());
                    } else {
                        let name = state.custom_draft.name.trim().to_string();
                        let shape = state.custom_draft.shape.clone();
                        state.custom_agents.push(state.custom_draft.clone());
                        state.custom_draft = CustomWizardAgent {
                            color: default_accent_hex_for(&shape).to_string(),
                            shape,
                            ..Default::default()
                        };
                        state.error_message = None;
                        state.status_message = Some(format!("Added {name} to your setup queue."));
                    }
                }
            });
        return;
    }

    // Team banner or Pick toolbar.
    if state.agent_mode == WizardAgentMode::Team {
        egui::Frame::NONE
            .fill(BG_ELEVATED())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(14))
            .inner_margin(egui::Margin::symmetric(16, 12))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new("Complete 10-Agent Pikpam Team").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                        ui.label(egui::RichText::new("All 10 Pikpam specialists below will be created together with a shared Pikpam Team room coordinated by P.A.").font(regular_font(11.5)).color(TEXT_MUTED()));
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        for tpl in PIKPAM_TEMPLATES.iter().rev() {
                            let (ar, _) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::hover());
                            paint_clay_avatar(ui.ctx(), ui.painter(), ar, Some(tpl.shape), Some(tpl.color), AvatarExpression::Idle, time, 0.0);
                        }
                    });
                });
            });
    } else {
        ui.horizontal(|ui| {
            ui.label(
                egui::RichText::new(format!("{} of {} Pikpam agents selected", state.selected_agent_indices.len(), PIKPAM_TEMPLATES.len()))
                    .font(medium_font(12.5))
                    .color(TEXT_PRIMARY()),
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Starter 3").font(medium_font(11.5)).color(TEXT_SECONDARY()))
                            .fill(BG_ELEVATED())
                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                            .corner_radius(CornerRadius::same(14)),
                    )
                    .clicked()
                {
                    state.selected_agent_indices = vec![0, 1, 3];
                }
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Select all 10").font(medium_font(11.5)).color(TEXT_SECONDARY()))
                            .fill(BG_ELEVATED())
                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                            .corner_radius(CornerRadius::same(14)),
                    )
                    .clicked()
                {
                    state.selected_agent_indices = (0..PIKPAM_TEMPLATES.len()).collect();
                }
            });
        });
    }
    ui.add_space(12.0);

    // Responsive equal-height card grid of all 10 Pikpam ready-made agents.
    let gap = 12.0_f32;
    let cols = if content_w >= 860.0 { 3 } else if content_w >= 540.0 { 2 } else { 1 };
    let card_w = (content_w - gap * (cols - 1) as f32) / cols as f32;
    let card_h = 104.0_f32;
    let is_team = state.agent_mode == WizardAgentMode::Team;

    let indices: Vec<usize> = (0..PIKPAM_TEMPLATES.len()).collect();
    for row in indices.chunks(cols) {
        let (rr, _) = ui.allocate_exact_size(vec2(content_w, card_h), Sense::empty());
        for (ci, &idx) in row.iter().enumerate() {
            let tpl = &PIKPAM_TEMPLATES[idx];
            let picked = is_team || state.selected_agent_indices.contains(&idx);
            let cr = Rect::from_min_size(pos2(rr.min.x + ci as f32 * (card_w + gap), rr.min.y), vec2(card_w, card_h));
            let resp = ui.interact(cr, egui::Id::new(("wiz_agent", idx)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand);
            let bg = if picked { card_highlight_bg() } else if resp.hovered() { BG_HOVER() } else { BG_CARD() };
            let border = if picked { Stroke::new(1.5, ACCENT_BLUE()) } else if resp.hovered() { Stroke::new(1.0, BORDER_STRONG()) } else { Stroke::new(1.0, BORDER_SUBTLE()) };
            ui.painter().rect_filled(cr, CornerRadius::same(14), bg);
            ui.painter().rect_stroke(cr, CornerRadius::same(14), border, StrokeKind::Inside);

            // Real mascot avatar tile (clean flat container — NO ambient glow).
            let tile = Rect::from_min_size(pos2(cr.min.x + 12.0, cr.min.y + 14.0), vec2(44.0, 44.0));
            ui.painter().rect_filled(tile, CornerRadius::same(12), BG_ELEVATED());
            ui.painter().rect_stroke(tile, CornerRadius::same(12), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
            paint_clay_avatar(ui.ctx(), ui.painter(), tile.shrink(3.0), Some(tpl.shape), Some(tpl.color), AvatarExpression::Idle, time, 0.0);

            let tx = tile.max.x + 12.0;
            let pill_w = if picked { 72.0 } else { 48.0 };
            let pill_r = Rect::from_min_size(pos2(cr.max.x - 12.0 - pill_w, cr.min.y + 13.0), vec2(pill_w, 22.0));
            ui.painter().rect_filled(pill_r, CornerRadius::same(11), if picked { ACCENT_WHITE_BTN() } else { BG_ELEVATED() });
            if !picked {
                ui.painter().rect_stroke(pill_r, CornerRadius::same(11), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
            }
            if picked {
                paint_check(ui.painter(), pos2(pill_r.min.x + 12.0, pill_r.center().y), 9.0, ACCENT_WHITE_BTN_TEXT());
                ui.painter().text(pos2(pill_r.min.x + 22.0, pill_r.center().y), Align2::LEFT_CENTER, "Selected", bold_font(10.0), ACCENT_WHITE_BTN_TEXT());
            } else {
                paint_plus(ui.painter(), pos2(pill_r.min.x + 11.0, pill_r.center().y), 8.5, TEXT_MUTED());
                ui.painter().text(pos2(pill_r.min.x + 20.0, pill_r.center().y), Align2::LEFT_CENTER, "Add", medium_font(10.0), TEXT_MUTED());
            }

            ui.painter().text(pos2(tx, cr.min.y + 24.0), Align2::LEFT_CENTER, tpl.name, bold_font(13.5), TEXT_PRIMARY());
            let max_tag = (((cr.max.x - tx - 14.0) / 6.2) as usize).max(16);
            let tag_clip: String = if tpl.tagline.chars().count() > max_tag {
                format!("{}…", tpl.tagline.chars().take(max_tag - 1).collect::<String>())
            } else {
                tpl.tagline.to_string()
            };
            ui.painter().text(pos2(tx, cr.min.y + 44.0), Align2::LEFT_CENTER, tag_clip, medium_font(11.0), TEXT_SECONDARY());

            let desc_rect = Rect::from_min_max(pos2(tx, cr.min.y + 58.0), pos2(cr.max.x - 12.0, cr.max.y - 10.0));
            let desc_clip: String = if tpl.description.chars().count() > 74 {
                format!("{}…", tpl.description.chars().take(73).collect::<String>())
            } else {
                tpl.description.to_string()
            };
            let galley = ui.painter().layout(desc_clip, regular_font(10.5), TEXT_MUTED(), desc_rect.width());
            ui.painter().galley(desc_rect.min, galley, TEXT_MUTED());

            if resp.clicked() {
                if state.agent_mode == WizardAgentMode::Team {
                    state.agent_mode = WizardAgentMode::Pick;
                }
                if let Some(pos) = state.selected_agent_indices.iter().position(|&i| i == idx) {
                    state.selected_agent_indices.remove(pos);
                } else {
                    state.selected_agent_indices.push(idx);
                    state.selected_agent_indices.sort_unstable();
                }
            }
        }
        ui.add_space(gap);
    }
}

fn show_step_pikrouter(
    ui: &mut egui::Ui,
    state: &mut SetupWizardState,
    models: Option<&ModelsCatalogResponse>,
    action: &mut SetupWizardAction,
) {
    let providers = models.map(|m| m.providers.as_slice()).unwrap_or(&[]);
    let active_provider = providers
        .iter()
        .find(|p| p.id == state.provider)
        .or_else(|| providers.iter().find(|p| p.id == "pikrouter"))
        .or_else(|| providers.first());

    if let Some(p) = active_provider {
        if state.provider.is_empty() || !providers.iter().any(|x| x.id == state.provider) {
            state.provider = p.id.clone();
        }
        if state.model.is_empty() {
            state.model = p
                .models
                .first()
                .map(|m| m.id.clone())
                .unwrap_or_default();
        }
    }

    field_label(ui, "Active provider (PikRouter recommended)", false, None);
    egui::ComboBox::from_id_salt("wizard_provider_combo")
        .width(ui.available_width())
        .selected_text(
            active_provider
                .map(|p| {
                    if p.id == "pikrouter" {
                        format!("{} · Active", p.label)
                    } else {
                        p.label.clone()
                    }
                })
                .unwrap_or_else(|| "PikRouter (loading...)".to_string()),
        )
        .show_ui(ui, |ui| {
    for p in providers {
        let lbl = if p.is_connected() {
            format!("{} · Connected", p.label)
        } else {
            format!("{} · Not connected", p.label)
        };
        if ui.selectable_label(state.provider == p.id, lbl).clicked() {
            state.provider = p.id.clone();
            state.model = p.models.first().map(|m| m.id.clone()).unwrap_or_default();
        }
    }
        });

    ui.add_space(10.0);
    let is_pik = state.provider == "pikrouter" || active_provider.is_none();
    let ready = active_provider.is_some_and(crate::models::ModelProviderInfo::is_connected);

    if ready {
        ui.label(
            egui::RichText::new(if is_pik {
                "Pikpam PikRouter is connected and ready to route all AI requests."
            } else {
                "This provider is connected and ready to use."
            })
            .font(regular_font(12.0))
            .color(ACCENT_GREEN()),
        );
        ui.add_space(8.0);
    }

    if is_pik {
        ui.horizontal(|ui| {
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(if ready { "Switch or Reconnect with Pikpam" } else { "Continue with Pikpam" })
                            .font(bold_font(12.0))
                            .color(ACCENT_WHITE_BTN_TEXT()),
                    )
                    .fill(ACCENT_WHITE_BTN())
                    .corner_radius(CornerRadius::same(18))
                    .min_size(vec2(180.0, 36.0)),
                )
                .clicked()
            {
                action.start_pik_oauth = true;
            }
            let (rr, rresp) = ui.allocate_exact_size(vec2(132.0, 36.0), Sense::click());
            let rresp = rresp.on_hover_cursor(CursorIcon::PointingHand);
            ui.painter().rect_filled(rr, CornerRadius::same(18), if rresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
            ui.painter().rect_stroke(rr, CornerRadius::same(18), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
            paint_refresh(ui.painter(), pos2(rr.min.x + 18.0, rr.center().y), 12.0, TEXT_PRIMARY());
            ui.painter().text(pos2(rr.min.x + 32.0, rr.center().y), Align2::LEFT_CENTER, "Refresh models", medium_font(12.0), TEXT_PRIMARY());
            if rresp.clicked() {
                action.refresh_models = true;
            }
        });
    } else {
        field_label(ui, if ready { "Replace API key (optional)" } else { "API key" }, !ready, None);
        ui.horizontal(|ui| {
            let w = (ui.available_width() - 80.0).max(160.0);
            styled_text_input(ui, &mut state.api_key, "Paste your API key", !state.show_key, w);
            if ui
                .add(egui::Button::new(if state.show_key { "Hide" } else { "Show" }).fill(BG_ELEVATED()).min_size(vec2(66.0, 32.0)))
                .clicked()
            {
                state.show_key = !state.show_key;
            }
        });
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    !state.api_key.trim().is_empty(),
                    egui::Button::new(egui::RichText::new("Save key").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(16)),
                )
                .clicked()
            {
                action.save_api_key = Some((state.provider.clone(), state.api_key.trim().to_string()));
                state.api_key.clear();
            }
            if ui.button("Refresh models").clicked() {
                action.refresh_models = true;
            }
        });
    }

    ui.add_space(16.0);
    field_label(ui, "Default model", false, None);
    let model_list = active_provider.map(|p| p.models.as_slice()).unwrap_or(&[]);
    egui::ComboBox::from_id_salt("wizard_model_combo")
        .width(ui.available_width())
        .selected_text(if state.model.is_empty() {
            "Choose a model..."
        } else {
            state.model.as_str()
        })
        .show_ui(ui, |ui| {
            for m in model_list {
                if ui.selectable_label(state.model == m.id, m.display_label()).clicked() {
                    state.model = m.id.clone();
                }
            }
        });
}

fn show_step_finish(
    ui: &mut egui::Ui,
    state: &mut SetupWizardState,
    current_theme: &str,
    server_url: &str,
    action: &mut SetupWizardAction,
) {
    field_label(ui, "Appearance", false, Some("Switch theme immediately across the entire app."));
    ui.add_space(4.0);
    if let Some(picked) = paint_appearance_picker(ui, current_theme, "wizard_appearance") {
        action.set_theme = Some(picked);
    }

    ui.add_space(14.0);
    egui::Frame::NONE
        .fill(BG_ELEVATED())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(18))
        .inner_margin(egui::Margin::symmetric(14, 7))
        .show(ui, |ui| {
            ui.label(egui::RichText::new(state.summary_text()).font(medium_font(12.0)).color(TEXT_PRIMARY()));
        });

    ui.add_space(16.0);
    field_label(ui, "Starting workspace", false, None);
    ui.add_space(4.0);
    for (id, title, desc) in [
        ("cowork", "Cowork (Recommended)", "Collaborate with your Pikpam agents while coding runs behind the scenes."),
        ("coding", "Coding", "Open directly into local coding mode."),
    ] {
        let sel = state.start_mode == id;
        egui::Frame::NONE
            .fill(if sel { card_highlight_bg() } else { BG_CARD() })
            .stroke(Stroke::new(if sel { 1.5 } else { 1.0 }, if sel { ACCENT_BLUE() } else { BORDER_SUBTLE() }))
            .corner_radius(CornerRadius::same(14))
            .inner_margin(egui::Margin::same(14))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                let resp = ui.horizontal(|ui| {
                    let (rr, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                    ui.painter().circle_stroke(rr.center(), 7.5, Stroke::new(1.5, if sel { ACCENT_BLUE() } else { BORDER_STRONG() }));
                    if sel {
                        ui.painter().circle_filled(rr.center(), 4.0, ACCENT_BLUE());
                    }
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new(title).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                        ui.label(egui::RichText::new(desc).font(regular_font(11.5)).color(TEXT_MUTED()));
                    });
                }).response;
                if ui.interact(resp.rect, egui::Id::new(("wiz_mode", id)), Sense::click()).on_hover_cursor(CursorIcon::PointingHand).clicked() {
                    state.start_mode = id.to_string();
                }
            });
        ui.add_space(8.0);
    }

    if !server_url.trim().is_empty() {
        ui.add_space(8.0);
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(14))
            .inner_margin(egui::Margin::same(14))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    let (wr, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
                    ui.painter().rect_filled(wr, CornerRadius::same(8), BG_ELEVATED());
                    paint_wand(ui.painter(), wr.center(), 14.0, ACCENT_BLUE());
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new("Connect your phone").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                        ui.label(egui::RichText::new(server_url).font(regular_font(11.5)).color(TEXT_MUTED()));
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (cr, cresp) = ui.allocate_exact_size(vec2(82.0, 28.0), Sense::click());
                        let cresp = cresp.on_hover_cursor(CursorIcon::PointingHand);
                        ui.painter().rect_filled(cr, CornerRadius::same(8), if cresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                        paint_copy(ui.painter(), pos2(cr.min.x + 15.0, cr.center().y), 11.0, TEXT_PRIMARY());
                        ui.painter().text(pos2(cr.min.x + 28.0, cr.center().y), Align2::LEFT_CENTER, "Copy URL", medium_font(11.0), TEXT_PRIMARY());
                        if cresp.clicked() {
                            action.copy_server_url = true;
                        }
                    });
                });
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wizard_starter_team_and_custom_specs() {
        let mut st = SetupWizardState::default();
        assert_eq!(st.selected_agent_indices, vec![0, 1, 3]);
        assert!(st.summary_text().contains("3 of 10"));

        let (pick_specs, pick_team) = build_wizard_agent_specs(&st);
        assert_eq!(pick_specs.len(), 3);
        assert!(!pick_team);

        st.agent_mode = WizardAgentMode::Team;
        assert!(st.summary_text().contains("Full Pikpam Team"));
        let (team_specs, is_team) = build_wizard_agent_specs(&st);
        assert_eq!(team_specs.len(), 10);
        assert!(is_team);

        st.agent_mode = WizardAgentMode::Custom;
        st.custom_agents.push(CustomWizardAgent {
            name: "Kira".into(),
            tagline: "Ops".into(),
            shape: "orb".into(),
            color: "#ff6b57".into(),
            custom_color_picked: false,
            system_prompt: "Help with ops.".into(),
        });
        st.custom_draft.name = "Orion".into();
        st.custom_draft.select_color("#29b7ad");
        st.custom_draft.select_character("nova");
        assert!(st.summary_text().contains("2 custom teammates"));
        let (custom_specs, c_team) = build_wizard_agent_specs(&st);
        assert_eq!(custom_specs.len(), 2);
        assert!(!c_team);
        assert_eq!(custom_specs[0]["name"], "Kira");
        assert_eq!(custom_specs[1]["name"], "Orion");
        assert_eq!(custom_specs[1]["avatar"]["shape"], "dot-nova");
        assert_eq!(custom_specs[1]["avatar"]["color"], "#29b7ad");
    }

    #[test]
    fn open_for_onboarding_enables_onboarding_wizard_mode() {
        let mut st = SetupWizardState::default();
        st.step = 2;
        st.open_for_onboarding(Some("pikrouter::subq-savant-1.4"));
        assert!(st.open);
        assert!(st.from_onboarding);
        assert!(st.can_dismiss);
        assert_eq!(st.step, 0);
        assert_eq!(st.provider, "pikrouter");
        assert_eq!(st.model, "subq-savant-1.4");
    }
}
