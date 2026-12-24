use crate::models::{Teammate, VoiceConfigResponse, VoiceTranscriptLine};
use crate::theme::{
    bold_font, field_label, medium_font, mono_font, paint_modal_backdrop, paint_status_pill,
    popover_shadow, regular_font, styled_text_input, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
    BG_HOVER, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED,
    TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{
    paint_chevron_down, paint_chevron_up, paint_close, paint_external_link, paint_mic,
    paint_mic_off, paint_phone_off, paint_send_arrow, paint_volume, paint_volume_off,
    paint_waveform,
};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum VoicePhase {
    #[default]
    Idle,
    Connecting,
    Listening,
    Thinking,
    Speaking,
    Error,
}

impl VoicePhase {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Idle => "Idle",
            Self::Connecting => "Connecting",
            Self::Listening => "Listening",
            Self::Thinking => "Thinking",
            Self::Speaking => "Speaking",
            Self::Error => "Error",
        }
    }

    pub fn color(&self) -> Color32 {
        match self {
            Self::Idle => TEXT_MUTED(),
            Self::Connecting => ACCENT_AMBER(),
            Self::Listening => ACCENT_GREEN(),
            Self::Thinking => ACCENT_BLUE(),
            Self::Speaking => ACCENT_BLUE(),
            Self::Error => ACCENT_RED(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct VoiceState {
    pub active: bool,
    pub minimized: bool,
    pub phase: VoicePhase,
    pub call_id: Option<String>,
    pub agent_name: String,
    pub agent_id: Option<String>,
    pub conversation_id: Option<String>,
    pub muted: bool,
    pub tts_enabled: bool,
    pub dictation_active: bool,
    pub live_caption: String,
    pub status_note: Option<String>,
    pub error: Option<String>,
    pub transcript: Vec<VoiceTranscriptLine>,
    pub manual_utterance: String,
    pub config_modal_open: bool,
    pub config: Option<VoiceConfigResponse>,
    pub cfg_url: String,
    pub cfg_api_key: String,
    pub cfg_api_secret: String,
    pub cfg_saving: bool,
    pub last_poll_at: f64,
    pub started_at: f64,
    pub listen_in_flight: bool,
    pub turn_counter: u64,
}

impl Default for VoiceState {
    fn default() -> Self {
        Self {
            active: false,
            minimized: false,
            phase: VoicePhase::Idle,
            call_id: None,
            agent_name: String::new(),
            agent_id: None,
            conversation_id: None,
            muted: false,
            tts_enabled: true,
            dictation_active: false,
            live_caption: String::new(),
            status_note: None,
            error: None,
            transcript: Vec::new(),
            manual_utterance: String::new(),
            config_modal_open: false,
            config: None,
            cfg_url: String::new(),
            cfg_api_key: String::new(),
            cfg_api_secret: String::new(),
            cfg_saving: false,
            last_poll_at: 0.0,
            started_at: 0.0,
            listen_in_flight: false,
            turn_counter: 0,
        }
    }
}

impl VoiceState {
    pub fn reset_call(&mut self) {
        self.active = false;
        self.minimized = false;
        self.phase = VoicePhase::Idle;
        self.call_id = None;
        self.listen_in_flight = false;
        self.live_caption.clear();
        self.status_note = None;
        self.error = None;
        self.manual_utterance.clear();
    }

    pub fn next_turn_id(&mut self) -> String {
        self.turn_counter += 1;
        format!("win-turn-{}-{}", self.turn_counter, uuid::Uuid::new_v4().simple())
    }

    pub fn push_transcript(&mut self, role: &str, text: &str) {
        let clean = text.trim();
        if clean.is_empty() {
            return;
        }
        self.transcript.push(VoiceTranscriptLine {
            role: role.to_string(),
            text: clean.to_string(),
        });
        if self.transcript.len() > 200 {
            let drain = self.transcript.len() - 200;
            self.transcript.drain(0..drain);
        }
    }

    pub fn elapsed_display(&self, now: f64) -> String {
        let secs = ((now - self.started_at).max(0.0)) as u64;
        format!("{:02}:{:02}", secs / 60, secs % 60)
    }

    pub fn stage_height(&self) -> f32 {
        if !self.active {
            0.0
        } else if self.minimized {
            46.0
        } else {
            let has_tx = if self.transcript.is_empty() { 0.0 } else { 42.0 };
            166.0 + has_tx
        }
    }
}

#[derive(Debug, Default)]
pub struct VoiceAction {
    pub toggle_mute: bool,
    pub toggle_tts: bool,
    pub toggle_minimize: bool,
    pub end_call: bool,
    pub listen_now: bool,
    pub send_spoken_text: Option<String>,
    pub open_config: bool,
    pub save_config: Option<(String, String, String)>,
    pub open_web_voice: bool,
}

pub fn show_voice_stage(
    ui: &mut egui::Ui,
    state: &mut VoiceState,
    agent: Option<&Teammate>,
    time: f64,
) -> VoiceAction {
    let mut action = VoiceAction::default();
    if !state.active {
        return action;
    }

    let phase_col = if state.muted && state.phase == VoicePhase::Listening {
        TEXT_MUTED()
    } else {
        state.phase.color()
    };
    let phase_label = if state.muted && state.phase == VoicePhase::Listening {
        "Muted"
    } else {
        state.phase.label()
    };
    let animated = matches!(state.phase, VoicePhase::Listening | VoicePhase::Speaking | VoicePhase::Thinking)
        && !state.muted;

    if state.minimized {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(egui::Margin::symmetric(12, 6))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.horizontal(|ui| {
                    let (wr, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                    paint_waveform(ui.painter(), wr.center(), 13.0, phase_col, time, animated);
                    let display_name = if state.agent_name.is_empty() {
                        agent.map(|a| a.name.as_str()).unwrap_or("Assistant")
                    } else {
                        state.agent_name.as_str()
                    };
                    ui.label(egui::RichText::new(format!("Talking with {display_name}")).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                    paint_status_pill(ui, phase_label, phase_col);
                    ui.label(egui::RichText::new(state.elapsed_display(time)).font(mono_font(10.5)).color(TEXT_MUTED()));

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        // End call
                        let (er, eresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                        let eresp = eresp.on_hover_text("End voice call").on_hover_cursor(CursorIcon::PointingHand);
                        ui.painter().rect_filled(er, CornerRadius::same(13), if eresp.hovered() { ACCENT_RED() } else { with_alpha(ACCENT_RED(), 32) });
                        paint_phone_off(ui.painter(), er.center(), 12.0, if eresp.hovered() { Color32::WHITE } else { ACCENT_RED() });
                        if eresp.clicked() {
                            action.end_call = true;
                        }
                        // Expand
                        let (xr, xresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                        let xresp = xresp.on_hover_text("Expand voice stage").on_hover_cursor(CursorIcon::PointingHand);
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(8), BG_HOVER());
                        }
                        paint_chevron_up(ui.painter(), xr.center(), 11.0, TEXT_SECONDARY());
                        if xresp.clicked() {
                            action.toggle_minimize = true;
                        }
                        // Mute
                        let (mr, mresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                        let mresp = mresp.on_hover_text(if state.muted { "Unmute" } else { "Mute" }).on_hover_cursor(CursorIcon::PointingHand);
                        ui.painter().rect_filled(mr, CornerRadius::same(8), if state.muted { with_alpha(ACCENT_RED(), 28) } else if mresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                        if state.muted {
                            paint_mic_off(ui.painter(), mr.center(), 12.0, ACCENT_RED());
                        } else {
                            paint_mic(ui.painter(), mr.center(), 12.0, TEXT_PRIMARY());
                        }
                        if mresp.clicked() {
                            action.toggle_mute = true;
                        }
                    });
                });
            });
        return action;
    }

    // Expanded docked Voice Stage card.
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(egui::Margin::symmetric(14, 10))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());

            // Top row: avatar + name + status pill + timer + config/min/end controls.
            ui.horizontal(|ui| {
                let (ar, _) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::hover());
                let expr = match state.phase {
                    VoicePhase::Speaking => AvatarExpression::Speaking,
                    VoicePhase::Thinking | VoicePhase::Connecting => AvatarExpression::Thinking,
                    _ => AvatarExpression::Idle,
                };
                paint_agent_avatar(ui.ctx(), ui.painter(), ar, agent, expr, time, if state.phase == VoicePhase::Speaking { 0.85 } else { 0.0 });
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 1.0;
                    let display_name = if state.agent_name.is_empty() {
                        agent.map(|a| a.name.as_str()).unwrap_or("Assistant")
                    } else {
                        state.agent_name.as_str()
                    };
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(display_name).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                        paint_status_pill(ui, phase_label, phase_col);
                    });
                    ui.label(egui::RichText::new(format!("Voice Mode · {}", state.elapsed_display(time))).font(mono_font(10.0)).color(TEXT_MUTED()));
                });

                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("End Call").font(medium_font(11.0)).color(Color32::WHITE))
                                .fill(ACCENT_RED())
                                .corner_radius(CornerRadius::same(14))
                                .min_size(vec2(72.0, 26.0)),
                        )
                        .clicked()
                    {
                        action.end_call = true;
                    }
                    let (min_r, min_resp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                    let min_resp = min_resp.on_hover_text("Type while talking").on_hover_cursor(CursorIcon::PointingHand);
                    if min_resp.hovered() {
                        ui.painter().rect_filled(min_r, CornerRadius::same(7), BG_HOVER());
                    }
                    paint_chevron_down(ui.painter(), min_r.center(), 11.0, TEXT_MUTED());
                    if min_resp.clicked() {
                        action.toggle_minimize = true;
                    }
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Settings").font(regular_font(11.0)).color(TEXT_SECONDARY()))
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(7))
                                .min_size(vec2(62.0, 26.0)),
                        )
                        .clicked()
                    {
                        action.open_config = true;
                    }
                });
            });

            ui.add_space(6.0);

            // Animated 18-bar spectrum visualizer + live caption.
            let avail_w = ui.available_width();
            let (viz_r, _) = ui.allocate_exact_size(vec2(avail_w, 34.0), Sense::hover());
            let bar_count = 18usize;
            let bar_gap = 4.0;
            let bar_w = 4.0;
            let total_w = bar_count as f32 * bar_w + (bar_count - 1) as f32 * bar_gap;
            let start_x = viz_r.center().x - total_w * 0.5;
            for i in 0..bar_count {
                let norm = (i as f32 - (bar_count as f32 - 1.0) * 0.5).abs() / (bar_count as f32 * 0.5);
                let envelope = (1.0 - norm * 0.65).max(0.25);
                let h = if animated {
                    let speed = if state.phase == VoicePhase::Speaking { 9.5 } else { 5.2 };
                    let wave = ((time * speed + i as f64 * 0.65).sin().abs() as f32) * 0.72 + 0.28;
                    (wave * envelope * 28.0).max(5.0)
                } else {
                    4.0 + envelope * 4.0
                };
                let x = start_x + i as f32 * (bar_w + bar_gap);
                let br = Rect::from_center_size(pos2(x + bar_w * 0.5, viz_r.center().y), vec2(bar_w, h));
                ui.painter().rect_filled(br, CornerRadius::same(2), with_alpha(phase_col, if animated { 215 } else { 95 }));
            }

            let caption = if let Some(err) = state.error.as_deref() {
                err
            } else if !state.live_caption.is_empty() {
                state.live_caption.as_str()
            } else if let Some(note) = state.status_note.as_deref() {
                note
            } else if state.phase == VoicePhase::Listening {
                if state.muted {
                    "Microphone muted. Unmute or type a spoken message below."
                } else {
                    "Listening on your default Windows microphone..."
                }
            } else {
                "Ready."
            };
            let cap_col = if state.error.is_some() { ACCENT_RED() } else { TEXT_SECONDARY() };
            ui.centered_and_justified(|ui| {
                ui.label(egui::RichText::new(caption).font(regular_font(11.5)).color(cap_col));
            });

            if !state.transcript.is_empty() {
                ui.add_space(2.0);
                let start = state.transcript.len().saturating_sub(2);
                for line in &state.transcript[start..] {
                    let who = if line.role == "user" { "You" } else { state.agent_name.as_str() };
                    let clipped: String = if line.text.chars().count() > 110 {
                        format!("{}…", line.text.chars().take(109).collect::<String>())
                    } else {
                        line.text.clone()
                    };
                    ui.label(
                        egui::RichText::new(format!("{who}: {clipped}"))
                            .font(regular_font(10.5))
                            .color(if line.role == "user" { TEXT_MUTED() } else { TEXT_SECONDARY() }),
                    );
                }
            }

            ui.add_space(6.0);

            // Bottom control strip: Mute | Voice Out | Listen | Quick typed utterance | Web Call.
            ui.horizontal(|ui| {
                let mute_bg = if state.muted { with_alpha(ACCENT_RED(), 28) } else { BG_ELEVATED() };
                let mute_fg = if state.muted { ACCENT_RED() } else { TEXT_PRIMARY() };
                let (mr, mresp) = ui.allocate_exact_size(vec2(76.0, 28.0), Sense::click());
                let mresp = mresp.on_hover_cursor(CursorIcon::PointingHand);
                ui.painter().rect_filled(mr, CornerRadius::same(8), if mresp.hovered() { BG_HOVER() } else { mute_bg });
                ui.painter().rect_stroke(mr, CornerRadius::same(8), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                if state.muted {
                    paint_mic_off(ui.painter(), pos2(mr.min.x + 16.0, mr.center().y), 12.0, mute_fg);
                } else {
                    paint_mic(ui.painter(), pos2(mr.min.x + 16.0, mr.center().y), 12.0, mute_fg);
                }
                ui.painter().text(pos2(mr.min.x + 28.0, mr.center().y), Align2::LEFT_CENTER, if state.muted { "Unmute" } else { "Mute" }, medium_font(11.0), mute_fg);
                if mresp.clicked() {
                    action.toggle_mute = true;
                }

                let (tr, tresp) = ui.allocate_exact_size(vec2(84.0, 28.0), Sense::click());
                let tresp = tresp.on_hover_cursor(CursorIcon::PointingHand);
                ui.painter().rect_filled(tr, CornerRadius::same(8), if tresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                ui.painter().rect_stroke(tr, CornerRadius::same(8), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                let tfg = if state.tts_enabled { TEXT_PRIMARY() } else { TEXT_MUTED() };
                if state.tts_enabled {
                    paint_volume(ui.painter(), pos2(tr.min.x + 16.0, tr.center().y), 12.0, tfg);
                } else {
                    paint_volume_off(ui.painter(), pos2(tr.min.x + 16.0, tr.center().y), 12.0, tfg);
                }
                ui.painter().text(pos2(tr.min.x + 28.0, tr.center().y), Align2::LEFT_CENTER, if state.tts_enabled { "Audio On" } else { "Audio Off" }, medium_font(11.0), tfg);
                if tresp.clicked() {
                    action.toggle_tts = true;
                }

                if ui
                    .add_enabled(
                        !state.listen_in_flight && !state.muted,
                        egui::Button::new(egui::RichText::new(if state.listen_in_flight { "Listening..." } else { "Speak Now" }).font(medium_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(78.0, 28.0)),
                    )
                    .clicked()
                {
                    action.listen_now = true;
                }

                // Fallback quick spoken input (handy when no microphone is attached).
                let input_w = (ui.available_width() - 122.0).max(90.0);
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(8, 4))
                    .show(ui, |ui| {
                        ui.set_width((input_w - 16.0).max(60.0));
                        let r = ui.add(
                            TextEdit::singleline(&mut state.manual_utterance)
                                .id(Id::new("voice_manual_input"))
                                .frame(false)
                                .font(regular_font(11.5))
                                .text_color(TEXT_PRIMARY())
                                .hint_text(egui::RichText::new("Or type spoken turn...").color(TEXT_FAINT()))
                                .desired_width(f32::INFINITY),
                        );
                        if r.has_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                            let txt = state.manual_utterance.trim().to_string();
                            if !txt.is_empty() {
                                action.send_spoken_text = Some(txt);
                                state.manual_utterance.clear();
                            }
                        }
                    });
                let (sr, sresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                let sresp = sresp.on_hover_text("Send spoken turn").on_hover_cursor(CursorIcon::PointingHand);
                ui.painter().circle_filled(sr.center(), 12.0, BG_ELEVATED());
                paint_send_arrow(ui.painter(), sr.center(), 10.5, TEXT_PRIMARY());
                if sresp.clicked() {
                    let txt = state.manual_utterance.trim().to_string();
                    if !txt.is_empty() {
                        action.send_spoken_text = Some(txt);
                        state.manual_utterance.clear();
                    }
                }

                // Web LiveKit Call button
                let (wr, wresp) = ui.allocate_exact_size(vec2(66.0, 26.0), Sense::click());
                let wresp = wresp.on_hover_text("Open browser LiveKit WebRTC call").on_hover_cursor(CursorIcon::PointingHand);
                if wresp.hovered() {
                    ui.painter().rect_filled(wr, CornerRadius::same(7), BG_HOVER());
                }
                paint_external_link(ui.painter(), pos2(wr.min.x + 12.0, wr.center().y), 11.0, TEXT_MUTED());
                ui.painter().text(pos2(wr.min.x + 22.0, wr.center().y), Align2::LEFT_CENTER, "Web Call", regular_font(10.5), TEXT_MUTED());
                if wresp.clicked() {
                    action.open_web_voice = true;
                }
            });
        });

    action
}

pub fn show_voice_config_modal(ctx: &egui::Context, state: &mut VoiceState) -> VoiceAction {
    let mut action = VoiceAction::default();
    if !state.config_modal_open {
        return action;
    }

    if paint_modal_backdrop(ctx, "voice_cfg_backdrop") {
        state.config_modal_open = false;
        return action;
    }

    let screen = ctx.screen_rect();
    let modal_w = 460.0_f32.min(screen.width() - 32.0);
    egui::Window::new("voice_config_modal")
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
                .inner_margin(egui::Margin::same(18))
                .shadow(popover_shadow()),
        )
        .show(ctx, |ui| {
            ui.set_width(modal_w);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Voice Mode Settings").font(bold_font(16.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (cr, cresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                    let cresp = cresp.on_hover_cursor(CursorIcon::PointingHand);
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(7), BG_HOVER());
                    }
                    paint_close(ui.painter(), cr.center(), 12.0, TEXT_MUTED());
                    if cresp.clicked() {
                        state.config_modal_open = false;
                    }
                });
            });
            ui.add_space(6.0);

            // Backend status pill.
            if let Some(cfg) = &state.config {
                let (lbl, col) = if cfg.configured {
                    if cfg.mode == "pikpam" {
                        ("Pikpam Managed Voice Ready", ACCENT_GREEN())
                    } else {
                        ("LiveKit BYOK Configured", ACCENT_GREEN())
                    }
                } else {
                    ("Not Configured", ACCENT_AMBER())
                };
                ui.horizontal(|ui| {
                    paint_status_pill(ui, lbl, col);
                    if let Some(w) = &cfg.worker {
                        if !w.message.is_empty() {
                            ui.label(egui::RichText::new(&w.message).font(regular_font(11.0)).color(TEXT_MUTED()));
                        }
                    }
                });
            } else {
                ui.label(egui::RichText::new("Uses Windows Speech Recognition + TTS natively, or connect LiveKit for WebRTC calls.").font(regular_font(11.5)).color(TEXT_MUTED()));
            }

            if let Some(err) = state.error.as_deref() {
                ui.add_space(6.0);
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_RED(), 22))
                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 80)))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::same(8))
                    .show(ui, |ui| {
                        ui.label(egui::RichText::new(err).font(regular_font(11.5)).color(ACCENT_RED()));
                    });
            }

            ui.add_space(10.0);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Speak agent replies (Windows TTS)").font(medium_font(12.0)).color(TEXT_SECONDARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    crate::theme::paint_toggle_switch(ui, &mut state.tts_enabled, "voice_cfg_tts");
                });
            });

            ui.add_space(12.0);
            ui.label(egui::RichText::new("Optional: LiveKit BYOK Credentials").font(bold_font(12.5)).color(TEXT_PRIMARY()));
            ui.label(egui::RichText::new("Required only if you want WebRTC calls without Pikpam Managed Voice.").font(regular_font(11.0)).color(TEXT_MUTED()));
            ui.add_space(6.0);

            field_label(ui, "LiveKit URL", false, Some("wss://your-project.livekit.cloud"));
            styled_text_input(ui, &mut state.cfg_url, "wss://...", false, f32::INFINITY);
            ui.add_space(6.0);
            field_label(ui, "API Key", false, None);
            styled_text_input(ui, &mut state.cfg_api_key, "API key", false, f32::INFINITY);
            ui.add_space(6.0);
            field_label(ui, "API Secret", false, None);
            styled_text_input(ui, &mut state.cfg_api_secret, "API secret", true, f32::INFINITY);

            ui.add_space(14.0);
            ui.horizontal(|ui| {
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Open Web Call").font(regular_font(11.5)).color(TEXT_SECONDARY()))
                            .fill(BG_ELEVATED())
                            .corner_radius(CornerRadius::same(8)),
                    )
                    .clicked()
                {
                    action.open_web_voice = true;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_save = !state.cfg_saving
                        && !state.cfg_url.trim().is_empty()
                        && !state.cfg_api_key.trim().is_empty()
                        && !state.cfg_api_secret.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_save,
                            egui::Button::new(egui::RichText::new(if state.cfg_saving { "Saving..." } else { "Save LiveKit" }).font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(104.0, 30.0)),
                        )
                        .clicked()
                    {
                        action.save_config = Some((
                            state.cfg_url.trim().to_string(),
                            state.cfg_api_key.trim().to_string(),
                            state.cfg_api_secret.trim().to_string(),
                        ));
                    }
                    if ui
                        .add(
                            egui::Button::new("Close")
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(68.0, 30.0)),
                        )
                        .clicked()
                    {
                        state.config_modal_open = false;
                    }
                });
            });
        });

    action
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn voice_state_transitions_and_transcript_cap() {
        let mut st = VoiceState::default();
        assert!(!st.active);
        assert_eq!(st.phase, VoicePhase::Idle);
        assert_eq!(st.stage_height(), 0.0);

        st.active = true;
        st.phase = VoicePhase::Listening;
        assert!(st.stage_height() > 140.0);

        st.minimized = true;
        assert_eq!(st.stage_height(), 46.0);

        let id1 = st.next_turn_id();
        let id2 = st.next_turn_id();
        assert_ne!(id1, id2);
        assert!(id1.starts_with("win-turn-1-"));

        for i in 0..205 {
            st.push_transcript("user", &format!("line {i}"));
        }
        assert_eq!(st.transcript.len(), 200);
        assert_eq!(st.transcript.first().unwrap().text, "line 5");

        st.reset_call();
        assert!(!st.active);
        assert_eq!(st.phase, VoicePhase::Idle);
        assert!(st.call_id.is_none());
    }
}
