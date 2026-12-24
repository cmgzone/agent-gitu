use crate::models::PikpamAccountState;
use crate::system::open_url;
use crate::theme::{
    blend, bold_font, medium_font, regular_font, with_alpha, ACCENT_RED, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_TEXT, BG_APP, BG_CARD, BG_ELEVATED, BG_INPUT, BORDER_SUBTLE, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY,
};
use crate::ui::icons::{
    paint_arrow_left, paint_arrow_right, paint_check, paint_cpu, paint_globe,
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

/// Which connection option is selected on the "Build your AI team" setup step.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SetupChoice {
    #[default]
    Cloud,
    Local,
}

#[derive(Debug, Default)]
pub struct OnboardingState {
    pub language_index: usize, // defaults to 2 (English) in ::new()
    pub email: String,
    pub password: String,
    pub name: String,
    pub show_password: bool,
    pub sign_in_mode: SignInMode,
    pub setup_choice: SetupChoice,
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
    pub download_local_server: bool,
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
    let background = if step == OnboardingStep::SetupTeam {
        DESIGN_SURFACE
    } else {
        BG_APP()
    };

    egui::CentralPanel::default()
        .frame(egui::Frame::NONE.fill(background))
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
        TEXT_PRIMARY(),
    );

    // Subtitle.
    ui.painter().text(
        pos2(center_x, base_y + 66.0),
        Align2::CENTER_CENTER,
        "Choose your language",
        regular_font(13.5),
        TEXT_MUTED(),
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
            ui.painter().rect_filled(row_rect, CornerRadius::same(12), BG_ELEVATED());
            ui.painter().rect_stroke(row_rect, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
        }

        let resp = ui.interact(row_rect, Id::new(("lang_row", idx)), Sense::click());
        if resp.hovered() && !is_selected {
            ui.painter().rect_filled(row_rect, CornerRadius::same(12), with_alpha(BG_ELEVATED(), 90));
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if resp.clicked() {
            state.language_index = idx as usize;
        }

        // Country code badge + native label centered together.
        let code_color = with_alpha(TEXT_MUTED(), alpha);
        let label_color = with_alpha(TEXT_PRIMARY(), alpha);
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
    let up_col = if up_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
    ui.painter().line_segment([pos2(chev_x - 5.0, wheel_cy - 11.0), pos2(chev_x, wheel_cy - 16.0)], Stroke::new(1.5, up_col));
    ui.painter().line_segment([pos2(chev_x, wheel_cy - 16.0), pos2(chev_x + 5.0, wheel_cy - 11.0)], Stroke::new(1.5, up_col));
    if up_resp.clicked() && state.language_index > 0 {
        state.language_index -= 1;
    }

    let dn_resp = ui.interact(dn_rect, Id::new("lang_down"), Sense::click());
    let dn_col = if dn_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
    ui.painter().line_segment([pos2(chev_x - 5.0, wheel_cy + 11.0), pos2(chev_x, wheel_cy + 16.0)], Stroke::new(1.5, dn_col));
    ui.painter().line_segment([pos2(chev_x, wheel_cy + 16.0), pos2(chev_x + 5.0, wheel_cy + 11.0)], Stroke::new(1.5, dn_col));
    if dn_resp.clicked() && state.language_index + 1 < LANGUAGES.len() {
        state.language_index += 1;
    }

    // White pill "Continue ->" button.
    let btn_rect = Rect::from_center_size(pos2(center_x, wheel_cy + 136.0), vec2(256.0, 44.0));
    let btn_resp = ui.interact(btn_rect, Id::new("lang_continue"), Sense::click());
    let bg = if btn_resp.hovered() { blend(ACCENT_WHITE_BTN(), Color32::WHITE, 0.3) } else { ACCENT_WHITE_BTN() };
    ui.painter().rect_filled(btn_rect, CornerRadius::same(22), bg);
    ui.painter().text(
        btn_rect.center(),
        Align2::CENTER_CENTER,
        "Continue  →",
        bold_font(14.0),
        ACCENT_WHITE_BTN_TEXT(),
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
                TEXT_PRIMARY(),
            );

            ui.add_space(18.0);
            let heading = match state.sign_in_mode {
                SignInMode::SignIn => "Sign in to Pikpam",
                SignInMode::Register => "Create Pikpam account",
                SignInMode::LocalServer => "Connect Local Server",
            };
            ui.label(egui::RichText::new(heading).font(bold_font(22.0)).color(TEXT_PRIMARY()));
            ui.add_space(6.0);
            let subtitle = match state.sign_in_mode {
                SignInMode::SignIn => "Use your Pikpam email and password, or continue in your browser.",
                SignInMode::Register => "Create a free Pikpam account to sync agents and cloud access.",
                SignInMode::LocalServer => "Connect directly to your local or self-hosted Agent Gitu server.",
            };
            ui.label(egui::RichText::new(subtitle).font(regular_font(12.5)).color(TEXT_MUTED()));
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
                    let fill = if selected { BG_ELEVATED() } else { Color32::TRANSPARENT };
                    let col = if selected { TEXT_PRIMARY() } else { TEXT_MUTED() };
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(label).font(if selected { bold_font(12.5) } else { regular_font(12.5) }).color(col))
                                .fill(fill)
                                .stroke(if selected { Stroke::new(1.0, BORDER_SUBTLE()) } else { Stroke::NONE })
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
                    .hint_text(egui::RichText::new("Password").color(TEXT_FAINT()))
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
                        egui::Button::new(egui::RichText::new(eye_label).font(regular_font(11.5)).color(TEXT_MUTED()))
                            .fill(BG_INPUT())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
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
                ui.add_space(6.0);
                if ui
                    .add_enabled(
                        !state.auth_busy,
                        egui::Button::new(egui::RichText::new("Install & run local server").font(medium_font(12.0)).color(TEXT_PRIMARY()))
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(form_w, 32.0)),
                    )
                    .clicked()
                {
                    actions.download_local_server = true;
                }
                ui.add_space(4.0);
                ui.label(
                    egui::RichText::new("Installs the Windows local server from the latest GitHub release and starts it automatically.")
                        .font(regular_font(11.0))
                        .color(TEXT_MUTED()),
                );
            }

            if let Some(err) = &state.auth_error {
                ui.add_space(8.0);
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_RED(), 26))
                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 95)))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(12, 8))
                    .show(ui, |ui| {
                        ui.set_width(form_w - 24.0);
                        ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_RED()));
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
                ACCENT_WHITE_BTN()
            } else {
                Color32::from_rgb(0x6E, 0x6E, 0x73)
            };
            let btn_fg = ACCENT_WHITE_BTN_TEXT();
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
                                .color(TEXT_PRIMARY()),
                        )
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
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
    let inv_col = if inv_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
    ui.painter().text(inv_rect.left_center(), Align2::LEFT_CENTER, "Invite code", regular_font(12.0), inv_col);
    if inv_resp.clicked() {
        state.invite_modal_open = true;
    }

    ui.painter().text(
        pos2(cx, bottom_y),
        Align2::CENTER_CENTER,
        "Your chats and files stay on the computer that runs Pikpam.",
        regular_font(11.5),
        TEXT_MUTED(),
    );

    let skip_rect = Rect::from_min_size(pos2(full.max.x - 130.0, bottom_y - 12.0), vec2(110.0, 24.0));
    let skip_resp = ui.interact(skip_rect, Id::new("skip_signin_btn"), Sense::click());
    ui.painter().text(
        skip_rect.right_center(),
        Align2::RIGHT_CENTER,
        "Skip for now →",
        regular_font(11.5),
        if skip_resp.hovered() { TEXT_PRIMARY() } else { TEXT_FAINT() },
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
                ui.label(egui::RichText::new("Paste a workspace invite code or URL.").font(regular_font(12.5)).color(TEXT_MUTED()));
                ui.add_space(8.0);
                ui.add(TextEdit::singleline(&mut state.invite_code).hint_text("PKP-XXXX-XXXX").desired_width(f32::INFINITY));
                ui.add_space(12.0);
                ui.horizontal(|ui| {
                    if ui.button("Cancel").clicked() {
                        state.invite_modal_open = false;
                    }
                    if ui.add(egui::Button::new(egui::RichText::new("Continue").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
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
        .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
        .password(secret)
        .margin(egui::Margin::symmetric(12, 10))
        .desired_width(width);
    ui.add_sized([width, 40.0], edit);
}

// ---------------------------------------------------------------------------
// Screen 3: Build your AI team (connect Cloud or Local Server)
// ---------------------------------------------------------------------------

const DESIGN_PRIMARY: Color32 = Color32::from_rgb(0xFF, 0x6B, 0x2C);
const DESIGN_ON_PRIMARY: Color32 = Color32::from_rgb(0x11, 0x12, 0x16);
const DESIGN_SURFACE: Color32 = Color32::from_rgb(0x0E, 0x10, 0x15);
const DESIGN_SURFACE_LOW: Color32 = Color32::from_rgb(0x15, 0x18, 0x21);
const DESIGN_SURFACE_CONTAINER: Color32 = Color32::from_rgb(0x1A, 0x1E, 0x29);
const DESIGN_SURFACE_CONTAINER_HIGH: Color32 = Color32::from_rgb(0x23, 0x28, 0x36);
const DESIGN_SURFACE_VARIANT: Color32 = Color32::from_rgb(0x2C, 0x32, 0x42);
const DESIGN_ON_SURFACE: Color32 = Color32::from_rgb(0xF4, 0xF5, 0xF7);
const DESIGN_ON_SURFACE_VARIANT: Color32 = Color32::from_rgb(0xA1, 0xA8, 0xB8);
const DESIGN_OUTLINE: Color32 = Color32::from_rgb(0x6B, 0x72, 0x80);
const DESIGN_OUTLINE_VARIANT: Color32 = Color32::from_rgb(0x2D, 0x33, 0x43);
const DESIGN_EMERALD: Color32 = Color32::from_rgb(0x34, 0xD3, 0x99);
const DESIGN_EMERALD_CONTAINER: Color32 = Color32::from_rgb(0x11, 0x32, 0x27);
const DESIGN_ON_EMERALD_CONTAINER: Color32 = Color32::from_rgb(0x6E, 0xE7, 0xB7);
const DESIGN_COBALT: Color32 = Color32::from_rgb(0x60, 0xA5, 0xFA);
const DESIGN_COBALT_CONTAINER: Color32 = Color32::from_rgb(0x16, 0x26, 0x42);
const DESIGN_ON_COBALT_CONTAINER: Color32 = Color32::from_rgb(0x93, 0xC5, 0xFD);

fn setup_cloud_subtitle(account: Option<&PikpamAccountState>) -> String {
    if let Some(acc) = account {
        if let Some(inst) = acc.instances.iter().find(|i| i.is_active()) {
            return format!("Active: {}", inst.name);
        }
        if acc.free_claim.as_ref().is_some_and(|f| f.eligible && !f.claimed) {
            return "Claim your free Cloud Agent.".to_string();
        }
        return "Manage or launch a cloud agent.".to_string();
    }
    "Sign in to connect a cloud workspace.".to_string()
}

fn paint_ambient_glow(
    painter: &egui::Painter,
    center: egui::Pos2,
    radius: f32,
    rgb: (u8, u8, u8),
    alpha_center: u8,
) {
    // Smooth radial gradient (opaque-ish center fading to transparent) for the
    // ambient splash orbs.
    let segments = 64u32;
    let mut mesh = egui::Mesh::default();
    let center_color = Color32::from_rgba_unmultiplied(rgb.0, rgb.1, rgb.2, alpha_center);
    let edge_color = Color32::from_rgba_unmultiplied(rgb.0, rgb.1, rgb.2, 0);
    mesh.colored_vertex(center, center_color);
    for i in 0..=segments {
        let angle = i as f32 / segments as f32 * std::f32::consts::TAU;
        mesh.colored_vertex(
            center + vec2(angle.cos() * radius, angle.sin() * radius),
            edge_color,
        );
    }
    for i in 0..segments {
        mesh.add_triangle(0, 1 + i, 2 + i);
    }
    painter.add(egui::Shape::mesh(mesh));
}

fn paint_setup_ambient(painter: &egui::Painter, full: Rect) {
    let (tw, th) = (full.width(), full.height());
    paint_ambient_glow(painter, pos2(full.center().x, full.min.y + th * 0.04), 300.0, (255, 107, 44), 66);
    paint_ambient_glow(painter, pos2(full.min.x + tw * 0.18, full.min.y + th * 0.2), 210.0, (52, 211, 153), 50);
    paint_ambient_glow(painter, pos2(full.min.x + tw * 0.82, full.min.y + th * 0.22), 210.0, (96, 165, 250), 50);
    paint_ambient_glow(painter, pos2(full.center().x, full.max.y - th * 0.04), 240.0, (192, 132, 252), 46);
}

fn paint_setup_toggle(painter: &egui::Painter, rect: Rect, on: bool) {
    let track = if on { DESIGN_PRIMARY } else { DESIGN_SURFACE_CONTAINER_HIGH };
    painter.rect_filled(rect, CornerRadius::same(12), track);
    if !on {
        painter.rect_stroke(rect, CornerRadius::same(12), Stroke::new(1.0, DESIGN_OUTLINE_VARIANT), StrokeKind::Inside);
    }
    let thumb_r = (rect.height() * 0.5 - 3.0).max(4.0);
    let cx = if on {
        rect.max.x - thumb_r - 4.0
    } else {
        rect.min.x + thumb_r + 4.0
    };
    painter.circle_filled(
        pos2(cx, rect.center().y),
        thumb_r,
        if on { DESIGN_ON_PRIMARY } else { DESIGN_ON_SURFACE_VARIANT },
    );
}

#[allow(clippy::too_many_arguments)]
fn setup_connection_card(
    ui: &mut egui::Ui,
    rect: Rect,
    title: &str,
    subtitle: &str,
    selected: bool,
    icon_bg: Color32,
    icon_fg: Color32,
    badge: Option<(&str, bool)>,
    cloud_icon: bool,
    subtitle_color: Color32,
) -> bool {
    let resp = ui.interact(rect, Id::new(("setup_conn_card", title)), Sense::click());
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    let fill = if selected {
        DESIGN_SURFACE_CONTAINER_HIGH
    } else if resp.hovered() {
        Color32::from_rgb(0x1F, 0x24, 0x31)
    } else {
        DESIGN_SURFACE_CONTAINER
    };
    let border = if selected {
        DESIGN_PRIMARY
    } else if resp.hovered() {
        DESIGN_OUTLINE
    } else {
        DESIGN_OUTLINE_VARIANT
    };
    ui.painter().rect_filled(rect, CornerRadius::same(16), fill);
    ui.painter().rect_stroke(
        rect,
        CornerRadius::same(16),
        Stroke::new(if selected { 2.0 } else { 1.0 }, border),
        StrokeKind::Inside,
    );
    if selected {
        ui.painter().rect_stroke(
            rect.expand(2.5),
            CornerRadius::same(18),
            Stroke::new(2.0, with_alpha(DESIGN_PRIMARY, 80)),
            StrokeKind::Outside,
        );
    }

    // Icon tile.
    let tile = Rect::from_min_size(pos2(rect.min.x + 20.0, rect.min.y + 20.0), vec2(44.0, 44.0));
    ui.painter().rect_filled(tile, CornerRadius::same(12), icon_bg);
    if cloud_icon {
        paint_globe(ui.painter(), tile.center(), 11.0, icon_fg);
    } else {
        paint_cpu(ui.painter(), tile.center(), 11.0, icon_fg);
    }

    // Selection indicator (check when selected, forward arrow otherwise).
    let indicator = Rect::from_center_size(pos2(rect.max.x - 34.0, rect.min.y + 32.0), vec2(24.0, 24.0));
    if selected {
        ui.painter().circle_filled(indicator.center(), 12.0, DESIGN_PRIMARY);
        paint_check(ui.painter(), indicator.center(), 7.0, DESIGN_ON_PRIMARY);
    } else {
        ui.painter().circle_stroke(indicator.center(), 12.0, Stroke::new(1.0, DESIGN_OUTLINE_VARIANT));
        paint_arrow_right(ui.painter(), indicator.center(), 6.0, DESIGN_ON_SURFACE_VARIANT);
    }

    // Status badge to the left of the indicator.
    if let Some((badge_text, emerald)) = badge {
        let badge_w = badge_text.chars().count() as f32 * 6.0 + 28.0;
        let badge_rect = Rect::from_min_size(
            pos2(indicator.min.x - 8.0 - badge_w, indicator.center().y - 10.0),
            vec2(badge_w, 20.0),
        );
        if emerald {
            ui.painter().rect_filled(badge_rect, CornerRadius::same(10), DESIGN_EMERALD_CONTAINER);
            ui.painter().circle_filled(pos2(badge_rect.min.x + 10.0, badge_rect.center().y), 3.0, DESIGN_EMERALD);
            ui.painter().text(
                pos2(badge_rect.min.x + 18.0, badge_rect.center().y),
                Align2::LEFT_CENTER,
                badge_text,
                medium_font(10.5),
                DESIGN_ON_EMERALD_CONTAINER,
            );
        } else {
            ui.painter().rect_filled(badge_rect, CornerRadius::same(6), DESIGN_SURFACE_CONTAINER_HIGH);
            ui.painter().rect_stroke(
                badge_rect,
                CornerRadius::same(6),
                Stroke::new(1.0, DESIGN_OUTLINE_VARIANT),
                StrokeKind::Inside,
            );
            ui.painter().text(
                badge_rect.center(),
                Align2::CENTER_CENTER,
                badge_text,
                medium_font(10.5),
                DESIGN_ON_SURFACE_VARIANT,
            );
        }
    }

    // Title + subtitle.
    ui.painter().text(
        pos2(rect.min.x + 20.0, rect.max.y - 48.0),
        Align2::LEFT_BOTTOM,
        title,
        bold_font(16.0),
        DESIGN_ON_SURFACE,
    );
    let max_sub_chars = ((rect.width() - 40.0) / 6.6).max(8.0) as usize;
    let sub: String = if subtitle.chars().count() > max_sub_chars {
        format!("{}…", subtitle.chars().take(max_sub_chars.saturating_sub(1)).collect::<String>())
    } else {
        subtitle.to_string()
    };
    ui.painter().text(
        pos2(rect.min.x + 20.0, rect.max.y - 24.0),
        Align2::LEFT_BOTTOM,
        sub,
        regular_font(12.0),
        subtitle_color,
    );

    resp.clicked()
}

#[allow(clippy::too_many_arguments)]
fn show_setup_team_step(
    ui: &mut egui::Ui,
    state: &mut OnboardingState,
    account: Option<&PikpamAccountState>,
    _ai_mode: &str,
    telemetry_opt_in: bool,
    time: f64,
    actions: &mut OnboardingActions,
) {
    let full = ui.max_rect();
    let cx = full.center().x;
    paint_setup_ambient(ui.painter(), full);

    let compact = full.height() < 700.0;
    let page_w = (full.width() - 64.0).clamp(540.0, 896.0);
    let content_left = cx - page_w * 0.5;

    // Top navigation: Back button, progress dots, step counter.
    let top_y = full.min.y + 22.0;
    let back_rect = Rect::from_min_size(pos2(content_left, top_y), vec2(86.0, 36.0));
    let back_resp = ui.interact(back_rect, Id::new("setup_back_btn"), Sense::click());
    ui.painter().rect_filled(
        back_rect,
        CornerRadius::same(12),
        if back_resp.hovered() {
            DESIGN_SURFACE_CONTAINER_HIGH
        } else {
            DESIGN_SURFACE_CONTAINER
        },
    );
    ui.painter().rect_stroke(
        back_rect,
        CornerRadius::same(12),
        Stroke::new(
            1.0,
            if back_resp.hovered() {
                DESIGN_OUTLINE
            } else {
                DESIGN_OUTLINE_VARIANT
            },
        ),
        StrokeKind::Inside,
    );
    paint_arrow_left(
        ui.painter(),
        pos2(back_rect.min.x + 16.0, back_rect.center().y),
        8.0,
        DESIGN_ON_SURFACE,
    );
    ui.painter().text(
        pos2(back_rect.min.x + 30.0, back_rect.center().y),
        Align2::LEFT_CENTER,
        "Back",
        medium_font(13.0),
        DESIGN_ON_SURFACE,
    );
    if back_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    if back_resp.clicked() {
        actions.next_step = Some(OnboardingStep::SignIn);
    }

    let dots_w = 8.0 + 8.0 + 28.0 + 8.0 * 2.0;
    let mut dx = cx - dots_w * 0.5;
    for active in [false, false, true] {
        let w = if active { 28.0 } else { 8.0 };
        let r = Rect::from_min_size(pos2(dx, top_y + 14.0), vec2(w, 8.0));
        ui.painter().rect_filled(
            r,
            CornerRadius::same(4),
            if active { DESIGN_PRIMARY } else { DESIGN_SURFACE_VARIANT },
        );
        dx += w + 8.0;
    }
    ui.painter().text(
        pos2(content_left + page_w, top_y + 18.0),
        Align2::RIGHT_CENTER,
        "Step 3 of 3",
        regular_font(12.0),
        DESIGN_ON_SURFACE_VARIANT,
    );

    // Mascot cluster + headline.
    let lineup_scale = if compact { 0.62 } else { 0.78 };
    let lineup_center = pos2(cx, top_y + 52.0 + 52.0 * lineup_scale + 26.0);
    paint_team_lineup(ui.ctx(), ui.painter(), lineup_center, lineup_scale, time);

    let headline_y = lineup_center.y + 56.0 * lineup_scale + (if compact { 26.0 } else { 32.0 });
    ui.painter().text(
        pos2(cx, headline_y),
        Align2::CENTER_CENTER,
        "Build your AI team.",
        bold_font(if compact { 30.0 } else { 38.0 }),
        DESIGN_ON_SURFACE,
    );
    ui.painter().text(
        pos2(cx, headline_y + if compact { 24.0 } else { 28.0 }),
        Align2::CENTER_CENTER,
        "Pikpam is free for personal use. Choose how your agents connect.",
        regular_font(13.5),
        DESIGN_ON_SURFACE_VARIANT,
    );

    // Connection option cards.
    let cards_top = headline_y + if compact { 50.0 } else { 58.0 };
    let gap = 16.0;
    let card_w = (page_w - gap) * 0.5;
    let card_h = if compact { 112.0 } else { 122.0 };
    let cloud_rect = Rect::from_min_size(pos2(content_left, cards_top), vec2(card_w, card_h));
    let local_rect = Rect::from_min_size(pos2(content_left + card_w + gap, cards_top), vec2(card_w, card_h));

    let cloud_active = account.is_some_and(|a| a.instances.iter().any(|i| i.is_active()));
    let cloud_sub = setup_cloud_subtitle(account);
    let cloud_selected = state.setup_choice == SetupChoice::Cloud;
    let local_selected = state.setup_choice == SetupChoice::Local;

    if setup_connection_card(
        ui,
        cloud_rect,
        "Connect to Pikpam Cloud",
        &cloud_sub,
        cloud_selected,
        DESIGN_EMERALD_CONTAINER,
        DESIGN_ON_EMERALD_CONTAINER,
        Some((if cloud_active { "Active" } else { "Cloud" }, cloud_active)),
        true,
        if cloud_selected && cloud_active {
            DESIGN_EMERALD
        } else {
            DESIGN_ON_SURFACE_VARIANT
        },
    ) {
        state.setup_choice = SetupChoice::Cloud;
    }

    let local_sub = format!("Use {}", state.local_url.trim());
    if setup_connection_card(
        ui,
        local_rect,
        "Connect to Local Server",
        &local_sub,
        local_selected,
        DESIGN_COBALT_CONTAINER,
        DESIGN_ON_COBALT_CONTAINER,
        Some(("Localhost", false)),
        false,
        DESIGN_ON_SURFACE_VARIANT,
    ) {
        state.setup_choice = SetupChoice::Local;
    }

    // Local server details when the Local Server card is selected.
    let mut content_bottom = cards_top + card_h;
    if local_selected {
        let extra_y = cards_top + card_h + 10.0;
        let extra_rect = Rect::from_min_size(pos2(content_left, extra_y), vec2(page_w, 30.0));
        ui.allocate_new_ui(egui::UiBuilder::new().max_rect(extra_rect), |ui| {
            ui.horizontal_centered(|ui| {
                ui.label(
                    egui::RichText::new("Local server address")
                        .font(regular_font(11.0))
                        .color(DESIGN_ON_SURFACE_VARIANT),
                );
                let url_w = (page_w - 470.0).clamp(150.0, 240.0);
                ui.add(
                    TextEdit::singleline(&mut state.local_url)
                        .hint_text("http://127.0.0.1:8321")
                        .desired_width(url_w)
                        .text_color(DESIGN_ON_SURFACE),
                );
                ui.add(
                    TextEdit::singleline(&mut state.local_access_key)
                        .hint_text("Access key (optional)")
                        .desired_width(140.0)
                        .text_color(DESIGN_ON_SURFACE),
                );
                if ui
                    .add(
                        egui::Button::new(
                            egui::RichText::new("Install & run local server")
                                .font(regular_font(11.0))
                                .color(DESIGN_COBALT),
                        )
                        .frame(false),
                    )
                    .on_hover_text("Downloads the Windows local server from GitHub, installs it and starts it")
                    .clicked()
                {
                    actions.download_local_server = true;
                }
            });
        });
        content_bottom = extra_y + 30.0;
    }

    // Telemetry preference card + primary CTA.
    let bar_top = content_bottom + if compact { 14.0 } else { 22.0 };
    let stack_cta = page_w < 720.0;
    let cta_w = if stack_cta { page_w } else { 250.0 };
    let bar_h = if stack_cta { 132.0 } else { 80.0 };
    let tele_w = if stack_cta { page_w } else { page_w - cta_w - 16.0 };
    let tele_rect = Rect::from_min_size(
        pos2(content_left, bar_top),
        vec2(tele_w, if stack_cta { 66.0 } else { bar_h }),
    );
    let tele_resp = ui.interact(tele_rect, Id::new("setup_telemetry_card"), Sense::click());
    if tele_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().rect_filled(tele_rect, CornerRadius::same(16), DESIGN_SURFACE_LOW);
    ui.painter().rect_stroke(
        tele_rect,
        CornerRadius::same(16),
        Stroke::new(
            1.0,
            if tele_resp.hovered() {
                DESIGN_OUTLINE
            } else {
                DESIGN_OUTLINE_VARIANT
            },
        ),
        StrokeKind::Inside,
    );
    ui.painter().text(
        pos2(tele_rect.min.x + 18.0, tele_rect.min.y + 27.0),
        Align2::LEFT_CENTER,
        "Help make Pikpam better",
        bold_font(14.0),
        DESIGN_ON_SURFACE,
    );
    ui.painter().text(
        pos2(tele_rect.min.x + 18.0, tele_rect.min.y + 47.0),
        Align2::LEFT_CENTER,
        "Share usage metrics. Never chats or files.",
        regular_font(12.0),
        DESIGN_ON_SURFACE_VARIANT,
    );
    let toggle_rect = Rect::from_center_size(
        pos2(tele_rect.max.x - 46.0, tele_rect.min.y + if stack_cta { 33.0 } else { 40.0 }),
        vec2(44.0, 24.0),
    );
    paint_setup_toggle(ui.painter(), toggle_rect, telemetry_opt_in);
    let toggle_resp = ui.interact(
        toggle_rect.expand(4.0),
        Id::new("setup_telemetry_toggle_btn"),
        Sense::click(),
    );
    if toggle_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    if tele_resp.clicked() || toggle_resp.clicked() {
        actions.toggle_telemetry = true;
    }

    let cta_rect = if stack_cta {
        Rect::from_min_size(pos2(content_left, bar_top + 74.0), vec2(page_w, 52.0))
    } else {
        Rect::from_min_size(
            pos2(content_left + page_w - cta_w, bar_top + (bar_h - 52.0) * 0.5),
            vec2(cta_w, 52.0),
        )
    };
    let cta_resp = ui.interact(cta_rect, Id::new("setup_primary_cta"), Sense::click());
    if cta_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().rect_filled(
        cta_rect,
        CornerRadius::same(12),
        if cta_resp.hovered() {
            Color32::from_rgb(0xFF, 0x7D, 0x48)
        } else {
            DESIGN_PRIMARY
        },
    );
    let cta_label = if local_selected {
        "Connect to Local Server"
    } else {
        "Continue with Pikpam Cloud"
    };
    ui.painter().text(
        pos2(cta_rect.center().x - 10.0, cta_rect.center().y),
        Align2::CENTER_CENTER,
        cta_label,
        bold_font(14.5),
        DESIGN_ON_PRIMARY,
    );
    paint_arrow_right(
        ui.painter(),
        pos2(cta_rect.max.x - 22.0, cta_rect.center().y),
        8.0,
        DESIGN_ON_PRIMARY,
    );
    if cta_resp.clicked() {
        if local_selected {
            actions.connect_local_server = Some((
                state.local_url.clone(),
                state.email.clone(),
                state.password.clone(),
                state.local_access_key.clone(),
            ));
        } else if let Some(acc) = account {
            if let Some(inst) = acc.instances.iter().find(|i| i.is_active()) {
                actions.connect_cloud_instance = Some(inst.id.clone());
            } else if acc.free_claim.as_ref().is_some_and(|f| f.eligible && !f.claimed) {
                actions.claim_free_cloud = true;
            } else {
                actions.next_step = Some(OnboardingStep::SignIn);
            }
        } else {
            actions.next_step = Some(OnboardingStep::SignIn);
        }
    }

    // Legal footer pinned near the bottom edge.
    let footer_y = (full.max.y - 24.0).max(bar_top + bar_h + 12.0);
    let footer_rect = Rect::from_min_size(pos2(content_left, footer_y - 12.0), vec2(page_w, 24.0));
    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(footer_rect), |ui| {
        ui.horizontal_centered(|ui| {
            let content_approx = 340.0;
            ui.add_space(((page_w - content_approx) * 0.5).max(0.0));
            ui.label(
                egui::RichText::new("By continuing, you accept the")
                    .font(regular_font(12.0))
                    .color(DESIGN_ON_SURFACE_VARIANT),
            );
            if ui
                .link(egui::RichText::new("Terms of Service").font(regular_font(12.0)).color(DESIGN_ON_SURFACE))
                .clicked()
            {
                open_url("https://pikpam.com/terms");
            }
            ui.label(
                egui::RichText::new("and")
                    .font(regular_font(12.0))
                    .color(DESIGN_ON_SURFACE_VARIANT),
            );
            if ui
                .link(egui::RichText::new("Privacy Policy").font(regular_font(12.0)).color(DESIGN_ON_SURFACE))
                .clicked()
            {
                open_url("https://pikpam.com/privacy");
            }
        });
    });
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
        TEXT_MUTED(),
    );

    if let Some(err) = &state.splash_error {
        let box_rect = Rect::from_center_size(pos2(cx, cy + 136.0), vec2(360.0, 88.0));
        ui.allocate_new_ui(egui::UiBuilder::new().max_rect(box_rect).layout(egui::Layout::top_down(Align::Center)), |ui| {
            ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_RED()));
            ui.add_space(10.0);
            ui.horizontal(|ui| {
                ui.add_space(80.0);
                if ui.button("Back").clicked() {
                    actions.next_step = Some(OnboardingStep::SetupTeam);
                }
                if ui.add(egui::Button::new(egui::RichText::new("Retry").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN())).clicked() {
                    actions.retry_splash = true;
                }
            });
        });
    }
}
