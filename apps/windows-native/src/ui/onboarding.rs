use crate::models::PikpamAccountState;
use crate::system::open_url;
use crate::theme::{
    blend, bold_font, regular_font, with_alpha, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_APP, BG_CARD, BG_ELEVATED, BG_INPUT,
    BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
};
use crate::ui::mascots::{paint_pikpam_logo, paint_squiggly_loader, paint_team_lineup};
use crate::ui::OnboardingStep;
use eframe::egui::{
    self, pos2, vec2, Align, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense,
    Stroke, StrokeKind, TextEdit,
};

pub const LANGUAGES: &[(&str, &str, &str)] = &[
    ("zh-CN", "CN", "简体中文"),
    ("zh-HK", "HK", "繁體中文"),
    ("en", "GB", "English"),
    ("ar", "SA", "العربية"),
    ("de", "DE", "Deutsch"),
    ("fr", "FR", "Français"),
    ("es", "ES", "Español"),
    ("ja", "JP", "日本語"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SignInMode {
    #[default]
    SignIn,
    Register,
    LocalServer,
}

#[derive(Debug, Default)]
pub struct OnboardingState {
    pub language_index: usize, // defaults to 2 (English) in ::new()
    pub email: String,
    pub password: String,
    pub name: String,
    pub show_password: bool,
    pub sign_in_mode: SignInMode,
    pub local_url: String,
    pub local_access_key: String,
    pub invite_modal_open: bool,
    pub invite_code: String,
    pub auth_busy: bool,
    pub auth_error: Option<String>,
    pub splash_status: String,
    pub splash_error: Option<String>,
}

impl OnboardingState {
    pub fn new(language_code: &str, local_url: &str) -> Self {
        let language_index = LANGUAGES
            .iter()
            .position(|(code, _, _)| *code == language_code)
            .unwrap_or(2);
        Self {
            language_index,
            local_url: if local_url.trim().is_empty() {
                "http://127.0.0.1:8321".to_string()
            } else {
                local_url.to_string()
            },
            splash_status: "Opening Pikpam...".to_string(),
            ..Default::default()
        }
    }
}

#[derive(Debug, Default)]
pub struct OnboardingActions {
    pub next_step: Option<OnboardingStep>,
    pub submit_pikpam_login: Option<(String, String)>,
    pub submit_pikpam_register: Option<(String, String, String)>,
    pub start_browser_oauth: bool,
    pub connect_local_server: Option<(String, String, String, String)>, // url, email, pass, key
    pub connect_cloud_instance: Option<String>, // vps_id
    pub claim_free_cloud: bool,
    pub set_ai_mode: Option<String>,
    pub toggle_telemetry: bool,
    pub retry_splash: bool,
}

pub fn show_onboarding(
    ctx: &egui::Context,
    step: OnboardingStep,
    state: &mut OnboardingState,
    account: Option<&PikpamAccountState>,
    ai_mode: &str,
    telemetry_opt_in: bool,
    time: f64,
) -> OnboardingActions {
    let mut actions = OnboardingActions::default();

    egui::CentralPanel::default()
        .frame(egui::Frame::NONE.fill(BG_APP))
        .show(ctx, |ui| {
            match step {
                OnboardingStep::Language => show_language_step(ui, state, &mut actions),
                OnboardingStep::SignIn => show_sign_in_step(ui, state, &mut actions),
                OnboardingStep::SetupTeam => {
                    show_setup_team_step(ui, state, account, ai_mode, telemetry_opt_in, time, &mut actions)
                }
                OnboardingStep::Splash => show_splash_step(ui, state, time, &mut actions),
            }
        });

    actions
}

// ---------------------------------------------------------------------------
// Screen 1: Language Picker Wheel (Image 1)
// ---------------------------------------------------------------------------
fn show_language_step(ui: &mut egui::Ui, state: &mut OnboardingState, actions: &mut OnboardingActions) {
    let full = ui.max_rect();

    // Handle keyboard arrows & mouse wheel.
    if ui.input(|i| i.key_pressed(Key::ArrowUp)) && state.language_index > 0 {
        state.language_index -= 1;
    }
    if ui.input(|i| i.key_pressed(Key::ArrowDown)) && state.language_index + 1 < LANGUAGES.len() {
        state.language_index += 1;
    }
    let scroll_y = ui.input(|i| i.smooth_scroll_delta.y);
    if scroll_y.abs() > 14.0 {
        if scroll_y < 0.0 && state.language_index + 1 < LANGUAGES.len() {
            state.language_index += 1;
        } else if scroll_y > 0.0 && state.language_index > 0 {
            state.language_index -= 1;
        }
    }

    let center_x = full.center().x;
    let base_y = full.center().y - 155.0;

    // Brand row: lavender square logo + bold "Pikpam".
    let logo_rect = Rect::from_center_size(pos2(center_x - 74.0, base_y), vec2(58.0, 58.0));
    paint_pikpam_logo(ui.painter(), logo_rect);
    ui.painter().text(
        pos2(center_x - 28.0, base_y),
        Align2::LEFT_CENTER,
        "Pikpam",
        bold_font(34.0),
        TEXT_PRIMARY,
    );

    // Subtitle.
    ui.painter().text(
        pos2(center_x, base_y + 66.0),
        Align2::CENTER_CENTER,
        "Choose your language",
        regular_font(13.5),
        TEXT_MUTED,
    );

    // 5-row wheel centered on state.language_index.
    let wheel_cy = base_y + 186.0;
    let row_h = 44.0;
    let pill_w = 290.0;

    for offset in -2..=2_isize {
        let idx = state.language_index as isize + offset;
        if idx < 0 || idx >= LANGUAGES.len() as isize {
            continue;
        }
        let (_, code, label) = LANGUAGES[idx as usize];
        let ry = wheel_cy + offset as f32 * row_h;
        let row_rect = Rect::from_center_size(pos2(center_x, ry), vec2(pill_w, row_h - 4.0));

        let (alpha, font_size, is_selected) = match offset.abs() {
            0 => (255u8, 21.0, true),
            1 => (185u8, 17.5, false),
            _ => (85u8, 15.0, false),
        };

        if is_selected {
            ui.painter().rect_filled(row_rect, CornerRadius::same(12), BG_ELEVATED);
            ui.painter().rect_stroke(row_rect, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE), StrokeKind::Inside);
        }

        let resp = ui.interact(row_rect, Id::new(("lang_row", idx)), Sense::click());
        if resp.hovered() && !is_selected {
            ui.painter().rect_filled(row_rect, CornerRadius::same(12), with_alpha(BG_ELEVATED, 90));
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if resp.clicked() {
            state.language_index = idx as usize;
        }

        // Country code badge + native label centered together.
        let code_color = with_alpha(TEXT_MUTED, alpha);
        let label_color = with_alpha(TEXT_PRIMARY, alpha);
        ui.painter().text(
            pos2(center_x - 38.0, ry),
            Align2::RIGHT_CENTER,
            code,
            bold_font(if is_selected { 12.0 } else { 10.5 }),
            code_color,
        );
        ui.painter().text(
            pos2(center_x - 24.0, ry),
            Align2::LEFT_CENTER,
            label,
            if is_selected { bold_font(font_size) } else { regular_font(font_size) },
            label_color,
        );
    }

    // Up / Down chevron buttons to the right of the selected pill.
    let chev_x = center_x + pill_w * 0.5 + 24.0;
    let up_rect = Rect::from_center_size(pos2(chev_x, wheel_cy - 14.0), vec2(26.0, 24.0));
    let dn_rect = Rect::from_center_size(pos2(chev_x, wheel_cy + 14.0), vec2(26.0, 24.0));

    let up_resp = ui.interact(up_rect, Id::new("lang_up"), Sense::click());
    let up_col = if up_resp.hovered() { TEXT_PRIMARY } else { TEXT_MUTED };
    ui.painter().line_segment([pos2(chev_x - 5.0, wheel_cy - 11.0), pos2(chev_x, wheel_cy - 16.0)], Stroke::new(1.5, up_col));
    ui.painter().line_segment([pos2(chev_x, wheel_cy - 16.0), pos2(chev_x + 5.0, wheel_cy - 11.0)], Stroke::new(1.5, up_col));
    if up_resp.clicked() && state.language_index > 0 {
        state.language_index -= 1;
    }

    let dn_resp = ui.interact(dn_rect, Id::new("lang_down"), Sense::click());
    let dn_col = if dn_resp.hovered() { TEXT_PRIMARY } else { TEXT_MUTED };
    ui.painter().line_segment([pos2(chev_x - 5.0, wheel_cy + 11.0), pos2(chev_x, wheel_cy + 16.0)], Stroke::new(1.5, dn_col));
    ui.painter().line_segment([pos2(chev_x, wheel_cy + 16.0), pos2(chev_x + 5.0, wheel_cy + 11.0)], Stroke::new(1.5, dn_col));
    if dn_resp.clicked() && state.language_index + 1 < LANGUAGES.len() {
        state.language_index += 1;
    }

    // White pill "Continue ->" button.
    let btn_rect = Rect::from_center_size(pos2(center_x, wheel_cy + 136.0), vec2(256.0, 44.0));
    let btn_resp = ui.interact(btn_rect, Id::new("lang_continue"), Sense::click());
    let bg = if btn_resp.hovered() { blend(ACCENT_WHITE_BTN, Color32::WHITE, 0.3) } else { ACCENT_WHITE_BTN };
    ui.painter().rect_filled(btn_rect, CornerRadius::same(22), bg);
    ui.painter().text(
        btn_rect.center(),
        Align2::CENTER_CENTER,
        "Continue  →",
        bold_font(14.0),
        ACCENT_WHITE_BTN_TEXT,
    );
    if btn_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    if btn_resp.clicked() || ui.input(|i| i.key_pressed(Key::Enter)) {
        actions.next_step = Some(OnboardingStep::SignIn);
    }
}

// ---------------------------------------------------------------------------
// Screen 2: Sign in to Pikpam (Image 2)
// ---------------------------------------------------------------------------
fn show_sign_in_step(ui: &mut egui::Ui, state: &mut OnboardingState, actions: &mut OnboardingActions) {
    let full = ui.max_rect();
    let cx = full.center().x;
    let cy = full.center().y - 30.0;

    let form_w = 340.0;
    let area_rect = Rect::from_center_size(pos2(cx, cy), vec2(form_w, 460.0));
    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(area_rect), |ui| {
        ui.vertical_centered(|ui| {
            // Logo + title row.
            let (row_rect, _) = ui.allocate_exact_size(vec2(230.0, 64.0), Sense::hover());
            let logo_rect = Rect::from_center_size(pos2(row_rect.center().x - 66.0, row_rect.center().y), vec2(56.0, 56.0));
            paint_pikpam_logo(ui.painter(), logo_rect);
            ui.painter().text(
                pos2(row_rect.center().x - 22.0, row_rect.center().y),
                Align2::LEFT_CENTER,
                "Pikpam",
                bold_font(32.0),
                TEXT_PRIMARY,
            );

            ui.add_space(18.0);
            let heading = match state.sign_in_mode {
                SignInMode::SignIn => "Sign in to Pikpam",
                SignInMode::Register => "Create Pikpam account",
                SignInMode::LocalServer => "Connect Local Server",
            };
            ui.label(egui::RichText::new(heading).font(bold_font(22.0)).color(TEXT_PRIMARY));
            ui.add_space(6.0);
            let subtitle = match state.sign_in_mode {
                SignInMode::SignIn => "Use your Pikpam email and password, or continue in your browser.",
                SignInMode::Register => "Create a free Pikpam account to sync agents and cloud access.",
                SignInMode::LocalServer => "Connect directly to your local or self-hosted Agent Gitu server.",
            };
            ui.label(egui::RichText::new(subtitle).font(regular_font(12.5)).color(TEXT_MUTED));
            ui.add_space(16.0);

            // Compact mode tabs.
            ui.horizontal(|ui| {
                ui.add_space(28.0);
                for (mode, label) in [
                    (SignInMode::SignIn, "Sign in"),
                    (SignInMode::Register, "Register"),
                    (SignInMode::LocalServer, "Local"),
                ] {
                    let selected = state.sign_in_mode == mode;
                    let fill = if selected { BG_ELEVATED } else { Color32::TRANSPARENT };
                    let col = if selected { TEXT_PRIMARY } else { TEXT_MUTED };
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(label).font(if selected { bold_font(12.5) } else { regular_font(12.5) }).color(col))
                                .fill(fill)
                                .stroke(if selected { Stroke::new(1.0, BORDER_SUBTLE) } else { Stroke::NONE })
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(88.0, 30.0)),
                        )
                        .clicked()
                    {
                        state.sign_in_mode = mode;
                        state.auth_error = None;
                    }
                }
            });

            ui.add_space(14.0);

            if state.sign_in_mode == SignInMode::LocalServer {
                styled_input(ui, &mut state.local_url, "http://127.0.0.1:8321", false, form_w);
                ui.add_space(8.0);
            }
            if state.sign_in_mode == SignInMode::Register {
                styled_input(ui, &mut state.name, "Your name", false, form_w);
                ui.add_space(8.0);
            }

            styled_input(ui, &mut state.email, "you@example.com", false, form_w);
            ui.add_space(8.0);

            // Password with show/hide toggle.
            ui.horizontal(|ui| {
                let edit = TextEdit::singleline(&mut state.password)
                    .hint_text(egui::RichText::new("Password").color(TEXT_FAINT))
                    .password(!state.show_password)
                    .margin(egui::Margin::symmetric(12, 10))
                    .desired_width(form_w - 58.0);
                let resp = ui.add_sized([form_w - 58.0, 40.0], edit);
                if resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                    trigger_sign_in_submit(state, actions);
                }
                let eye_label = if state.show_password { "Hide" } else { "Show" };
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new(eye_label).font(regular_font(11.5)).color(TEXT_MUTED))
                            .fill(BG_INPUT)
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(50.0, 40.0)),
                    )
                    .clicked()
                {
                    state.show_password = !state.show_password;
                }
            });

            if state.sign_in_mode == SignInMode::LocalServer {
                ui.add_space(8.0);
                styled_input(ui, &mut state.local_access_key, "Access key (optional)", true, form_w);
            }

            if let Some(err) = &state.auth_error {
                ui.add_space(8.0);
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_RED, 26))
                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED, 95)))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(12, 8))
                    .show(ui, |ui| {
                        ui.set_width(form_w - 24.0);
                        ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_RED));
                    });
            }

            ui.add_space(12.0);

            let primary_label = if state.auth_busy {
                "Signing in..."
            } else {
                match state.sign_in_mode {
                    SignInMode::SignIn => "Sign in",
                    SignInMode::Register => "Create account",
                    SignInMode::LocalServer => "Connect server",
                }
            };
            let ready = match state.sign_in_mode {
                SignInMode::LocalServer => !state.local_url.trim().is_empty(),
                _ => !state.email.trim().is_empty() && !state.password.is_empty(),
            };
            let btn_fill = if ready && !state.auth_busy {
                ACCENT_WHITE_BTN
            } else {
                Color32::from_rgb(0x6E, 0x6E, 0x73)
            };
            let btn_fg = ACCENT_WHITE_BTN_TEXT;
            if ui
                .add_enabled(
                    !state.auth_busy && ready,
                    egui::Button::new(egui::RichText::new(primary_label).font(bold_font(13.5)).color(btn_fg))
                        .fill(btn_fill)
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(form_w, 40.0)),
                )
                .clicked()
            {
                trigger_sign_in_submit(state, actions);
            }

            if state.sign_in_mode == SignInMode::SignIn {
                ui.add_space(10.0);
                if ui
                    .add_enabled(
                        !state.auth_busy,
                        egui::Button::new(
                            egui::RichText::new("Continue in Browser (Pikpam OAuth)")
                                .font(regular_font(12.5))
                                .color(TEXT_PRIMARY),
                        )
                        .fill(BG_CARD)
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE))
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(form_w, 36.0)),
                    )
                    .clicked()
                {
                    state.auth_error = None;
                    actions.start_browser_oauth = true;
                }
            }
        });
    });

    // Bottom bar: left "Invite code", center privacy note, right skip to setup.
    let bottom_y = full.max.y - 26.0;
    let inv_rect = Rect::from_min_size(pos2(full.min.x + 20.0, bottom_y - 12.0), vec2(110.0, 24.0));
    let inv_resp = ui.interact(inv_rect, Id::new("invite_code_btn"), Sense::click());
    let inv_col = if inv_resp.hovered() { TEXT_PRIMARY } else { TEXT_MUTED };
    ui.painter().text(inv_rect.left_center(), Align2::LEFT_CENTER, "Invite code", regular_font(12.0), inv_col);
    if inv_resp.clicked() {
        state.invite_modal_open = true;
    }

    ui.painter().text(
        pos2(cx, bottom_y),
        Align2::CENTER_CENTER,
        "Your chats and files stay on the computer that runs Pikpam.",
        regular_font(11.5),
        TEXT_MUTED,
    );

    let skip_rect = Rect::from_min_size(pos2(full.max.x - 130.0, bottom_y - 12.0), vec2(110.0, 24.0));
    let skip_resp = ui.interact(skip_rect, Id::new("skip_signin_btn"), Sense::click());
    ui.painter().text(
        skip_rect.right_center(),
        Align2::RIGHT_CENTER,
        "Skip for now →",
        regular_font(11.5),
        if skip_resp.hovered() { TEXT_PRIMARY } else { TEXT_FAINT },
    );
    if skip_resp.clicked() {
        actions.next_step = Some(OnboardingStep::SetupTeam);
    }

    // Optional invite code modal.
    if state.invite_modal_open {
        egui::Window::new("Enter invite code")
            .collapsible(false)
            .resizable(false)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .show(ui.ctx(), |ui| {
                ui.set_width(300.0);
                ui.label(egui::RichText::new("Paste a workspace invite code or URL.").font(regular_font(12.5)).color(TEXT_MUTED));
                ui.add_space(8.0);
                ui.add(TextEdit::singleline(&mut state.invite_code).hint_text("PKP-XXXX-XXXX").desired_width(f32::INFINITY));
                ui.add_space(12.0);
                ui.horizontal(|ui| {
                    if ui.button("Cancel").clicked() {
                        state.invite_modal_open = false;
                    }
                    if ui.add(egui::Button::new(egui::RichText::new("Continue").color(ACCENT_WHITE_BTN_TEXT)).fill(ACCENT_WHITE_BTN)).clicked() {
                        state.invite_modal_open = false;
                        if !state.invite_code.trim().is_empty() {
                            actions.next_step = Some(OnboardingStep::SetupTeam);
                        }
                    }
                });
            });
    }
}

fn trigger_sign_in_submit(state: &mut OnboardingState, actions: &mut OnboardingActions) {
    state.auth_error = None;
    match state.sign_in_mode {
        SignInMode::SignIn => {
            if !state.email.trim().is_empty() && !state.password.is_empty() {
                actions.submit_pikpam_login = Some((state.email.trim().to_string(), state.password.clone()));
            }
        }
        SignInMode::Register => {
            if !state.email.trim().is_empty() && !state.password.is_empty() {
                actions.submit_pikpam_register = Some((
                    state.name.trim().to_string(),
                    state.email.trim().to_string(),
                    state.password.clone(),
                ));
            }
        }
        SignInMode::LocalServer => {
            actions.connect_local_server = Some((
                state.local_url.trim().to_string(),
                state.email.trim().to_string(),
                state.password.clone(),
                state.local_access_key.trim().to_string(),
            ));
        }
    }
}

fn styled_input(ui: &mut egui::Ui, value: &mut String, hint: &str, secret: bool, width: f32) {
    let edit = TextEdit::singleline(value)
        .hint_text(egui::RichText::new(hint).color(TEXT_FAINT))
        .password(secret)
        .margin(egui::Margin::symmetric(12, 10))
        .desired_width(width);
    ui.add_sized([width, 40.0], edit);
}

// ---------------------------------------------------------------------------
// Screen 3: Build your AI team. (Image 3)
// ---------------------------------------------------------------------------
fn show_setup_team_step(
    ui: &mut egui::Ui,
    state: &mut OnboardingState,
    account: Option<&PikpamAccountState>,
    ai_mode: &str,
    telemetry_opt_in: bool,
    time: f64,
    actions: &mut OnboardingActions,
) {
    let full = ui.max_rect();
    let cx = full.center().x;

    // 7-character mascot lineup (positioned so footer always fits inside 760px height).
    let lineup_y = full.center().y - 208.0;
    paint_team_lineup(ui.ctx(), ui.painter(), pos2(cx, lineup_y), 0.94, time);

    // Hero heading.
    ui.painter().text(
        pos2(cx, lineup_y + 88.0),
        Align2::CENTER_CENTER,
        "Build your AI team.",
        bold_font(42.0),
        TEXT_PRIMARY,
    );
    ui.painter().text(
        pos2(cx, lineup_y + 130.0),
        Align2::CENTER_CENTER,
        "Pikpam is free for personal use. Choose the AI for your agents.",
        regular_font(13.5),
        TEXT_MUTED,
    );

    // Grouped dark rounded card (matching Image 3).
    let card_w = 400.0;
    let card_top = lineup_y + 160.0;
    let card_rect = Rect::from_min_size(pos2(cx - card_w * 0.5, card_top), vec2(card_w, 340.0));

    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(card_rect), |ui| {
        egui::Frame::NONE
            .fill(Color32::from_rgb(0x1B, 0x1B, 0x1E))
            .stroke(Stroke::new(1.0, BORDER_SUBTLE))
            .corner_radius(CornerRadius::same(12))
            .show(ui, |ui| {
                ui.set_width(card_w);

                // Row 1: Connect to Pikpam Cloud.
                let cloud_sub = if let Some(acc) = account {
                    if let Some(inst) = acc.instances.iter().find(|i| i.is_active()) {
                        format!("Active: {}", inst.name)
                    } else if acc.free_claim.as_ref().is_some_and(|f| f.eligible && !f.claimed) {
                        "Claim your free Cloud Agent.".to_string()
                    } else {
                        "Manage or launch a cloud agent.".to_string()
                    }
                } else {
                    "Sign in to connect a cloud workspace.".to_string()
                };
                if setup_row(ui, "Connect to Pikpam Cloud", &cloud_sub, account.is_some_and(|a| !a.instances.is_empty()), false) {
                    if let Some(acc) = account {
                        if let Some(inst) = acc.instances.iter().find(|i| i.is_active()) {
                            actions.connect_cloud_instance = Some(inst.id.clone());
                        } else if acc.free_claim.as_ref().is_some_and(|f| f.eligible && !f.claimed) {
                            actions.claim_free_cloud = true;
                        } else {
                            actions.next_step = Some(OnboardingStep::Splash);
                        }
                    } else {
                        actions.next_step = Some(OnboardingStep::SignIn);
                    }
                }

                row_divider(ui);

                // Row 2: Connect to Local Server.
                let local_sub = format!("Use {}", state.local_url);
                if setup_row(ui, "Connect to Local Server", &local_sub, false, false) {
                    actions.connect_local_server = Some((
                        state.local_url.clone(),
                        state.email.clone(),
                        state.password.clone(),
                        state.local_access_key.clone(),
                    ));
                }

                row_divider(ui);

                // Row 3: Use free models (from Image 3).
                if setup_row(ui, "Use free models", "No AI subscription needed.", ai_mode == "free", false) {
                    actions.set_ai_mode = Some("free".to_string());
                    actions.next_step = Some(OnboardingStep::Splash);
                }

                row_divider(ui);

                // Row 4: Use my AI subscription (from Image 3).
                if setup_row(ui, "Use my AI subscription", "ChatGPT, Claude, or Grok", ai_mode == "subscription", true) {
                    actions.set_ai_mode = Some("subscription".to_string());
                    actions.next_step = Some(OnboardingStep::Splash);
                }

                row_divider(ui);

                // Row 5: Telemetry checkbox row (from Image 3).
                let (chk_rect, chk_resp) = ui.allocate_exact_size(vec2(card_w, 52.0), Sense::click());
                if chk_resp.hovered() {
                    ui.painter().rect_filled(chk_rect, CornerRadius::same(8), with_alpha(Color32::WHITE, 10));
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                let box_rect = Rect::from_center_size(pos2(chk_rect.min.x + 24.0, chk_rect.center().y), vec2(16.0, 16.0));
                ui.painter().rect_stroke(box_rect, CornerRadius::same(4), Stroke::new(1.2, if telemetry_opt_in { ACCENT_BLUE } else { BORDER_STRONG }), StrokeKind::Inside);
                if telemetry_opt_in {
                    ui.painter().rect_filled(box_rect, CornerRadius::same(4), ACCENT_BLUE);
                    ui.painter().text(box_rect.center(), Align2::CENTER_CENTER, "✓", bold_font(11.0), Color32::WHITE);
                }
                ui.painter().text(
                    pos2(chk_rect.min.x + 42.0, chk_rect.min.y + 17.0),
                    Align2::LEFT_CENTER,
                    "Help make Pikpam better",
                    bold_font(12.5),
                    TEXT_PRIMARY,
                );
                ui.painter().text(
                    pos2(chk_rect.min.x + 42.0, chk_rect.min.y + 34.0),
                    Align2::LEFT_CENTER,
                    "Share usage with your account. Never chats or files.",
                    regular_font(11.5),
                    TEXT_MUTED,
                );
                if chk_resp.clicked() {
                    actions.toggle_telemetry = true;
                }
            });

        ui.add_space(12.0);
        ui.vertical_centered(|ui| {
            ui.horizontal_wrapped(|ui| {
                ui.add_space(18.0);
                ui.label(egui::RichText::new("By continuing, you accept the").font(regular_font(11.0)).color(TEXT_MUTED));
                if ui.link(egui::RichText::new("Terms of Service").font(regular_font(11.0)).color(TEXT_PRIMARY)).clicked() {
                    open_url("https://pikpam.com/terms");
                }
                ui.label(egui::RichText::new("and").font(regular_font(11.0)).color(TEXT_MUTED));
                if ui.link(egui::RichText::new("Privacy Policy").font(regular_font(11.0)).color(TEXT_PRIMARY)).clicked() {
                    open_url("https://pikpam.com/privacy");
                }
            });
        });
    });
}

fn setup_row(ui: &mut egui::Ui, title: &str, subtitle: &str, highlighted: bool, show_badges: bool) -> bool {
    let w = ui.available_width();
    let (rect, resp) = ui.allocate_exact_size(vec2(w, 54.0), Sense::click());
    if resp.hovered() {
        ui.painter().rect_filled(rect, CornerRadius::same(8), with_alpha(Color32::WHITE, 12));
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().text(
        pos2(rect.min.x + 16.0, rect.min.y + 19.0),
        Align2::LEFT_CENTER,
        title,
        bold_font(13.0),
        TEXT_PRIMARY,
    );
    ui.painter().text(
        pos2(rect.min.x + 16.0, rect.min.y + 36.0),
        Align2::LEFT_CENTER,
        subtitle,
        regular_font(11.5),
        if highlighted { ACCENT_GREEN } else { TEXT_MUTED },
    );
    if show_badges {
        let bx = rect.max.x - 76.0;
        let by = rect.center().y;
        let colors = [Color32::from_rgb(0xE4, 0xE4, 0xE7), Color32::from_rgb(0xD9, 0x77, 0x57), Color32::from_rgb(0x94, 0xA3, 0xB8)];
        for (i, c) in colors.into_iter().enumerate() {
            ui.painter().circle_filled(pos2(bx + i as f32 * 18.0, by), 6.0, c);
        }
    }
    ui.painter().text(pos2(rect.max.x - 16.0, rect.center().y), Align2::CENTER_CENTER, "›", regular_font(18.0), TEXT_MUTED);
    resp.clicked()
}

fn row_divider(ui: &mut egui::Ui) {
    let w = ui.available_width();
    let (rect, _) = ui.allocate_exact_size(vec2(w, 1.0), Sense::hover());
    ui.painter().line_segment([rect.left_center(), rect.right_center()], Stroke::new(1.0, BORDER_SUBTLE));
}

// ---------------------------------------------------------------------------
// Screen 4: Opening Pikpam... Splash (Image 4)
// ---------------------------------------------------------------------------
fn show_splash_step(ui: &mut egui::Ui, state: &mut OnboardingState, time: f64, actions: &mut OnboardingActions) {
    let full = ui.max_rect();
    let cx = full.center().x;
    let cy = full.center().y - 18.0;

    paint_team_lineup(ui.ctx(), ui.painter(), pos2(cx, cy - 28.0), 0.98, time);

    let loader_rect = Rect::from_center_size(pos2(cx, cy + 52.0), vec2(96.0, 12.0));
    paint_squiggly_loader(ui.painter(), loader_rect, time);

    ui.painter().text(
        pos2(cx, cy + 78.0),
        Align2::CENTER_CENTER,
        &state.splash_status,
        regular_font(13.5),
        TEXT_MUTED,
    );

    if let Some(err) = &state.splash_error {
        let box_rect = Rect::from_center_size(pos2(cx, cy + 136.0), vec2(360.0, 88.0));
        ui.allocate_new_ui(egui::UiBuilder::new().max_rect(box_rect).layout(egui::Layout::top_down(Align::Center)), |ui| {
            ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_RED));
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                ui.add_space(80.0);
                if ui.button("Back").clicked() {
                    actions.next_step = Some(OnboardingStep::SetupTeam);
                }
                if ui.add(egui::Button::new(egui::RichText::new("Retry").color(ACCENT_WHITE_BTN_TEXT)).fill(ACCENT_WHITE_BTN)).clicked() {
                    actions.retry_splash = true;
                }
            });
        });
    }
}
