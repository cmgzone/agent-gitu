use crate::models::{
    PikpamClaimResponse, PikpamMobileLinks, PikpamOffer, PikpamOfferClaim, PikpamOffersResponse,
};
use crate::theme::{
    bold_font, is_light_mode, medium_font, mono_font, paint_status_pill, regular_font,
    show_curved_workspace_panel, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use eframe::egui::{
    self, pos2, vec2, Align, Align2, Color32, CornerRadius, Layout, Rect, RichText, Sense, Stroke,
};
use std::collections::HashMap;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[derive(Debug, Default)]
pub struct OffersState {
    pub offers: Vec<PikpamOffer>,
    pub loading: bool,
    pub loaded: bool,
    pub error: Option<String>,
    pub claiming: HashMap<String, bool>,
    pub celebration: Option<OfferCelebration>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CelebrationShape {
    Ribbon,
    Circle,
    Sparkle,
}

#[derive(Debug, Clone)]
struct CelebrationParticle {
    origin_x: f32,
    origin_y: f32,
    vx: f32,
    vy: f32,
    gravity: f32,
    drag: f32,
    size: f32,
    angle: f32,
    spin: f32,
    flutter: f32,
    delay: f32,
    shape: CelebrationShape,
    color: Color32,
}

#[derive(Debug, Clone)]
pub struct OfferCelebration {
    pub started_at: f64,
    pub duration: f64,
    pub title: String,
    pub reward_label: String,
    pub subtitle: String,
    particles: Vec<CelebrationParticle>,
}

fn next_lcg(state: &mut u64) -> f32 {
    *state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    (((*state >> 33) as u32) as f32) / (u32::MAX as f32)
}

fn build_celebration_particles(seed: u64) -> Vec<CelebrationParticle> {
    const PALETTE: [Color32; 6] = [
        Color32::from_rgb(0xFB, 0xBF, 0x24), // warm gold
        Color32::from_rgb(0x34, 0xD3, 0x99), // emerald
        Color32::from_rgb(0xF9, 0x73, 0x16), // coral orange
        Color32::from_rgb(0x60, 0xA5, 0xFA), // cobalt blue
        Color32::from_rgb(0xC0, 0x84, 0xFC), // violet
        Color32::from_rgb(0xF8, 0xFA, 0xFC), // bright sparkle white
    ];
    let mut rng = seed ^ 0x9E37_79B9_7F4A_7C15;
    let mut out = Vec::with_capacity(84);
    for i in 0..84 {
        let emitter = i % 3;
        let (origin_x, origin_y, angle_rad, speed) = match emitter {
            // Left cannon shooting up-right
            0 => (
                0.08 + next_lcg(&mut rng) * 0.06,
                0.86 + next_lcg(&mut rng) * 0.08,
                -1.28 + next_lcg(&mut rng) * 0.56,
                560.0 + next_lcg(&mut rng) * 340.0,
            ),
            // Right cannon shooting up-left
            1 => (
                0.86 + next_lcg(&mut rng) * 0.06,
                0.86 + next_lcg(&mut rng) * 0.08,
                -std::f32::consts::PI + 0.72 + next_lcg(&mut rng) * 0.56,
                560.0 + next_lcg(&mut rng) * 340.0,
            ),
            // Top-center radial burst around the reward pill
            _ => (
                0.44 + next_lcg(&mut rng) * 0.12,
                0.18 + next_lcg(&mut rng) * 0.06,
                next_lcg(&mut rng) * std::f32::consts::TAU,
                220.0 + next_lcg(&mut rng) * 360.0,
            ),
        };
        let shape = match i % 5 {
            0 => CelebrationShape::Sparkle,
            1 => CelebrationShape::Circle,
            _ => CelebrationShape::Ribbon,
        };
        let color = PALETTE[(next_lcg(&mut rng) * PALETTE.len() as f32) as usize % PALETTE.len()];
        out.push(CelebrationParticle {
            origin_x,
            origin_y,
            vx: angle_rad.cos() * speed,
            vy: angle_rad.sin() * speed - if emitter == 2 { 110.0 } else { 0.0 },
            gravity: 540.0 + next_lcg(&mut rng) * 260.0,
            drag: 0.9 + next_lcg(&mut rng) * 0.75,
            size: match shape {
                CelebrationShape::Ribbon => 6.0 + next_lcg(&mut rng) * 5.0,
                CelebrationShape::Circle => 3.0 + next_lcg(&mut rng) * 3.0,
                CelebrationShape::Sparkle => 5.0 + next_lcg(&mut rng) * 4.5,
            },
            angle: next_lcg(&mut rng) * std::f32::consts::TAU,
            spin: (next_lcg(&mut rng) - 0.5) * 14.0,
            flutter: 2.2 + next_lcg(&mut rng) * 3.5,
            delay: next_lcg(&mut rng) * 0.16,
            shape,
            color,
        });
    }
    out
}

impl OffersState {
    pub fn apply_loaded(&mut self, result: Result<PikpamOffersResponse, String>) {
        self.loading = false;
        self.loaded = true;
        match result {
            Ok(resp) => {
                self.offers = resp.offers;
                self.error = None;
            }
            Err(err) => {
                self.error = Some(err);
            }
        }
    }

    pub fn apply_claimed(&mut self, offer_id: &str, result: &Result<PikpamClaimResponse, String>) {
        self.claiming.remove(offer_id);
        if let Ok(resp) = result {
            if let Some(updated) = resp.offer.as_ref() {
                if let Some(existing) = self.offers.iter_mut().find(|o| o.id == updated.id) {
                    *existing = updated.clone();
                } else {
                    self.offers.push(updated.clone());
                }
            }
        }
    }

    pub fn trigger_celebration(
        &mut self,
        time: f64,
        title: String,
        reward_label: String,
        subtitle: String,
    ) {
        let seed = (time.to_bits() ^ 0x517C_C1B7_2722_0A95)
            .wrapping_add(title.len() as u64 * 31)
            .wrapping_add(reward_label.len() as u64 * 17);
        self.celebration = Some(OfferCelebration {
            started_at: time,
            duration: 2.9,
            title,
            reward_label,
            subtitle,
            particles: build_celebration_particles(seed),
        });
    }
}

pub struct MobileLinksState {
    pub links: Option<PikpamMobileLinks>,
    pub loading: bool,
    pub error: Option<String>,
    pub qr_loading: bool,
    pub qr_request_key: Option<String>,
    pub qr_for: Option<String>,
    pub qr_error: Option<String>,
    pub qr_texture: Option<egui::TextureHandle>,
}

impl Default for MobileLinksState {
    fn default() -> Self {
        Self {
            links: None,
            loading: false,
            error: None,
            qr_loading: false,
            qr_request_key: None,
            qr_for: None,
            qr_error: None,
            qr_texture: None,
        }
    }
}

impl MobileLinksState {
    pub fn reset_qr(&mut self) {
        self.qr_loading = false;
        self.qr_request_key = None;
        self.qr_for = None;
        self.qr_error = None;
        self.qr_texture = None;
    }
}

#[derive(Debug, Default)]
pub struct OffersAction {
    pub refresh: bool,
    pub claim: Option<String>,
    pub sign_in: bool,
    pub open_url: Option<String>,
    pub open_mobile: bool,
}

#[derive(Debug, Default)]
pub struct MobileModalAction {
    pub close: bool,
    pub switch_platform: Option<&'static str>,
    pub toggle_qr_mode: bool,
    pub open_url: Option<String>,
    pub copy: Option<String>,
    pub retry: bool,
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

pub fn format_offer_credits(v: f64) -> String {
    if v <= 0.0 {
        return "0".to_string();
    }
    if (v - v.round()).abs() < 0.005 {
        let s = format!("{}", v.round() as i64);
        let mut out = String::with_capacity(s.len() + s.len() / 3);
        for (i, ch) in s.chars().rev().enumerate() {
            if i > 0 && i % 3 == 0 {
                out.push(',');
            }
            out.push(ch);
        }
        return out.chars().rev().collect();
    }
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn format_offer_date(iso: &str) -> Option<String> {
    let date = iso.trim().get(..10)?;
    let mut parts = date.split('-');
    let year = parts.next()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let month_name = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ][(month - 1) as usize];
    Some(format!("{month_name} {day}, {year}"))
}

fn primary_button(ui: &mut egui::Ui, label: &str, min_w: f32) -> bool {
    ui.add(
        egui::Button::new(
            RichText::new(label)
                .font(medium_font(12.0))
                .color(ACCENT_WHITE_BTN_TEXT()),
        )
        .fill(ACCENT_WHITE_BTN())
        .stroke(Stroke::NONE)
        .corner_radius(CornerRadius::same(8))
        .min_size(vec2(min_w, 32.0)),
    )
    .clicked()
}

fn outline_button(ui: &mut egui::Ui, label: &str, min_w: f32) -> bool {
    ui.add(
        egui::Button::new(RichText::new(label).font(medium_font(11.5)).color(TEXT_PRIMARY()))
            .fill(BG_ELEVATED())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(8))
            .min_size(vec2(min_w, 30.0)),
    )
    .clicked()
}

fn small_outline_button(ui: &mut egui::Ui, label: &str) -> bool {
    let resp = ui.add(
        egui::Button::new(RichText::new(label).font(medium_font(10.5)).color(TEXT_SECONDARY()))
            .fill(BG_ELEVATED())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(6))
            .min_size(vec2(0.0, 24.0)),
    );
    if resp.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    resp.clicked()
}

fn info_card(ui: &mut egui::Ui, title: &str, body: &str, show_retry: bool) -> bool {
    let mut retry = false;
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(24))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.label(RichText::new(title).font(bold_font(14.5)).color(TEXT_PRIMARY()));
            ui.add_space(4.0);
            ui.add(egui::Label::new(RichText::new(body).font(regular_font(12.0)).color(TEXT_MUTED())).wrap());
            if show_retry {
                ui.add_space(12.0);
                if outline_button(ui, "Refresh", 96.0) {
                    retry = true;
                }
            }
        });
    retry
}

// ---------------------------------------------------------------------------
// Offers & Claim Cards view
// ---------------------------------------------------------------------------

#[derive(Debug, Default)]
struct CardAction {
    claim: bool,
    sign_in: bool,
    open_url: Option<String>,
}

fn paint_sparkle_emblem(painter: &egui::Painter, center: egui::Pos2, r: f32, color: Color32) {
    // 4-point diamond star emblem
    let inner = r * 0.28;
    let pts = vec![
        pos2(center.x, center.y - r),
        pos2(center.x + inner, center.y - inner),
        pos2(center.x + r, center.y),
        pos2(center.x + inner, center.y + inner),
        pos2(center.x, center.y + r),
        pos2(center.x - inner, center.y + inner),
        pos2(center.x - r, center.y),
        pos2(center.x - inner, center.y - inner),
    ];
    painter.add(egui::Shape::convex_polygon(pts, color, Stroke::NONE));
    // Secondary tiny accent glint
    let g = pos2(center.x + r * 0.72, center.y - r * 0.68);
    let gr = r * 0.28;
    painter.line_segment([pos2(g.x - gr, g.y), pos2(g.x + gr, g.y)], Stroke::new(1.3, color));
    painter.line_segment([pos2(g.x, g.y - gr), pos2(g.x, g.y + gr)], Stroke::new(1.3, color));
}

fn paint_dashed_divider(painter: &egui::Painter, rect: Rect, color: Color32) {
    let y = rect.center().y;
    let mut x = rect.min.x;
    while x < rect.max.x {
        let x2 = (x + 5.0).min(rect.max.x);
        painter.line_segment([pos2(x, y), pos2(x2, y)], Stroke::new(1.0, color));
        x += 9.0;
    }
}

fn claim_strip(ui: &mut egui::Ui, claim: &PikpamOfferClaim) {
    let green = ACCENT_GREEN();
    let light = is_light_mode();
    let fill = if light { with_alpha(green, 20) } else { with_alpha(green, 16) };
    egui::Frame::NONE
        .fill(fill)
        .stroke(Stroke::new(1.0, with_alpha(green, 85)))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::symmetric(14, 11))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.label(
                    RichText::new("VERIFIED VOUCHER")
                        .font(bold_font(9.5))
                        .color(green),
                );
                if claim.credits_awarded > 0.0 {
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        ui.label(
                            RichText::new(format!("+{} credits credited", format_offer_credits(claim.credits_awarded)))
                                .font(medium_font(10.5))
                                .color(green),
                        );
                    });
                }
            });
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(RichText::new("Claim code").font(regular_font(10.0)).color(TEXT_MUTED()));
                    ui.label(
                        RichText::new(claim.claim_code.trim())
                            .font(mono_font(13.0))
                            .color(TEXT_PRIMARY()),
                    );
                });
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if small_outline_button(ui, "Copy") {
                        ui.ctx().copy_text(claim.claim_code.clone());
                    }
                });
            });
            if let Some(code) = claim
                .reward_code
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                ui.add_space(6.0);
                let (dash, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                paint_dashed_divider(ui.painter(), dash, with_alpha(green, 55));
                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(RichText::new("Reward code").font(regular_font(10.0)).color(TEXT_MUTED()));
                        ui.label(RichText::new(code).font(mono_font(13.0)).color(green));
                    });
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        if small_outline_button(ui, "Copy") {
                            ui.ctx().copy_text(code.to_string());
                        }
                    });
                });
            }
        });
}

fn render_offer_card(ui: &mut egui::Ui, offer: &PikpamOffer, claiming: bool) -> CardAction {
    let mut act = CardAction::default();
    let card_w = ui.available_width();
    let light = is_light_mode();
    let gold = Color32::from_rgb(0xFB, 0xBF, 0x24);
    let coral = Color32::from_rgb(0xF9, 0x73, 0x16);
    let emerald = ACCENT_GREEN();

    let is_claimed = offer.claimed_by_me || offer.claim_state == "claimed";
    let is_live_claimable = offer.can_claim && !is_claimed;
    let accent = if is_claimed {
        emerald
    } else if is_live_claimable {
        gold
    } else if offer.claim_state == "upcoming" {
        ACCENT_BLUE()
    } else {
        TEXT_MUTED()
    };

    // Reserve a background layer shape slot so we can paint an ambient luxury
    // glow and metallic border behind the card once its exact rect is known.
    let bg_slot = ui.painter().add(egui::Shape::Noop);
    let glow_slot_a = ui.painter().add(egui::Shape::Noop);
    let glow_slot_b = ui.painter().add(egui::Shape::Noop);
    let accent_bar_slot = ui.painter().add(egui::Shape::Noop);
    let border_slot = ui.painter().add(egui::Shape::Noop);

    let frame_resp = egui::Frame::NONE
        .fill(Color32::TRANSPARENT)
        .stroke(Stroke::NONE)
        .corner_radius(CornerRadius::same(18))
        .inner_margin(egui::Margin::symmetric(22, 20))
        .show(ui, |ui| {
            ui.set_width((card_w - 44.0).max(220.0));

            // 1. Top emblem + badge row
            let badge = offer.badge.as_deref().map(str::trim).filter(|s| !s.is_empty());
            ui.horizontal(|ui| {
                // Sculpted circular metallic emblem
                let (emblem_rect, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                ui.painter().circle_filled(emblem_rect.center(), 17.0, with_alpha(accent, if light { 34 } else { 28 }));
                ui.painter().circle_stroke(emblem_rect.center(), 17.0, Stroke::new(1.0, with_alpha(accent, 110)));
                paint_sparkle_emblem(ui.painter(), emblem_rect.center(), 8.5, accent);

                ui.add_space(4.0);
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 2.0;
                    let kicker = badge
                        .map(|b| b.to_ascii_uppercase())
                        .unwrap_or_else(|| if is_claimed { "REWARD COLLECTED".to_string() } else { "LIMITED REWARD".to_string() });
                    ui.label(
                        RichText::new(kicker)
                            .font(bold_font(10.0))
                            .color(accent),
                    );
                    if let Some(ends) = offer.ends_at.as_deref().and_then(format_offer_date) {
                        let date_lbl = if offer.claim_state == "upcoming" {
                            offer
                                .starts_at
                                .as_deref()
                                .and_then(format_offer_date)
                                .map(|s| format!("Opens {s}"))
                                .unwrap_or_else(|| format!("Ends {ends}"))
                        } else {
                            format!("Valid until {ends}")
                        };
                        ui.label(RichText::new(date_lbl).font(regular_font(10.5)).color(TEXT_MUTED()));
                    } else if offer.claim_count > 0 {
                        ui.label(
                            RichText::new(format!("{} claimed", offer.claim_count))
                                .font(regular_font(10.5))
                                .color(TEXT_MUTED()),
                        );
                    }
                });

                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    let (st_lbl, st_col) = if is_claimed {
                        ("Claimed", emerald)
                    } else if is_live_claimable {
                        ("Available", gold)
                    } else {
                        match offer.claim_state.as_str() {
                            "sold_out" => ("Sold out", coral),
                            "upcoming" => ("Coming soon", ACCENT_BLUE()),
                            "ended" => ("Ended", TEXT_MUTED()),
                            _ => ("Unavailable", TEXT_MUTED()),
                        }
                    };
                    paint_status_pill(ui, st_lbl, st_col);
                });
            });

            // 2. Hero Reward Value Callout
            if offer.reward_credits > 0.0 {
                ui.add_space(14.0);
                egui::Frame::NONE
                    .fill(with_alpha(accent, if light { 18 } else { 14 }))
                    .stroke(Stroke::new(1.0, with_alpha(accent, if light { 65 } else { 52 })))
                    .corner_radius(CornerRadius::same(14))
                    .inner_margin(egui::Margin::symmetric(14, 12))
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(format!("+{}", format_offer_credits(offer.reward_credits)))
                                    .font(bold_font(28.0))
                                    .color(accent),
                            );
                            ui.add_space(4.0);
                            ui.vertical(|ui| {
                                ui.add_space(4.0);
                                ui.label(
                                    RichText::new("BONUS CREDITS")
                                        .font(bold_font(10.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.label(
                                    RichText::new(if is_claimed {
                                        "Added to your Pikpam balance"
                                    } else {
                                        "Instant credit to your account"
                                    })
                                    .font(regular_font(10.5))
                                    .color(TEXT_MUTED()),
                                );
                            });
                        });
                    });
            }

            // 3. Title, subtitle & description
            ui.add_space(14.0);
            let title = offer.title.trim();
            ui.add(
                egui::Label::new(
                    RichText::new(if title.is_empty() { "Offer" } else { title })
                        .font(bold_font(18.0))
                        .color(TEXT_PRIMARY()),
                )
                .wrap(),
            );
            if let Some(sub) = offer
                .subtitle
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                ui.add_space(3.0);
                ui.add(
                    egui::Label::new(
                        RichText::new(sub)
                            .font(medium_font(12.5))
                            .color(TEXT_SECONDARY()),
                    )
                    .wrap(),
                );
            }
            let desc = offer.description.trim();
            if !desc.is_empty() {
                ui.add_space(6.0);
                ui.add(
                    egui::Label::new(
                        RichText::new(desc)
                            .font(regular_font(12.0))
                            .color(TEXT_MUTED()),
                    )
                    .wrap(),
                );
            }

            // 4. Scarcity progress bar (when total_limit & remaining exist) + metadata chips
            if let (Some(rem), Some(total)) = (offer.remaining, offer.total_limit) {
                if total > 0 {
                    ui.add_space(12.0);
                    let frac = (rem.max(0) as f32 / total as f32).clamp(0.0, 1.0);
                    ui.horizontal(|ui| {
                        ui.label(
                            RichText::new(format!("{rem} of {total} remaining"))
                                .font(medium_font(10.5))
                                .color(if rem <= 0 { ACCENT_RED() } else { TEXT_SECONDARY() }),
                        );
                        let per_user = offer.per_user_limit_or_default();
                        if per_user > 1 {
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                ui.label(
                                    RichText::new(format!("{per_user} per account"))
                                        .font(regular_font(10.5))
                                        .color(TEXT_MUTED()),
                                );
                            });
                        }
                    });
                    ui.add_space(4.0);
                    let (bar_r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 5.0), Sense::hover());
                    ui.painter().rect_filled(bar_r, CornerRadius::same(3), with_alpha(TEXT_FAINT(), 45));
                    if frac > 0.0 {
                        let fill_r = Rect::from_min_size(bar_r.min, vec2(bar_r.width() * frac, bar_r.height()));
                        ui.painter().rect_filled(fill_r, CornerRadius::same(3), accent);
                    }
                }
            } else {
                let mut meta: Vec<(String, Color32)> = Vec::new();
                if let Some(rem) = offer.remaining {
                    meta.push((
                        format!("{rem} left"),
                        if rem <= 0 { ACCENT_RED() } else { TEXT_MUTED() },
                    ));
                }
                let per_user = offer.per_user_limit_or_default();
                if per_user > 1 {
                    meta.push((format!("{per_user} per account"), TEXT_MUTED()));
                }
                if !meta.is_empty() {
                    ui.add_space(10.0);
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing = vec2(12.0, 4.0);
                        for (txt, col) in &meta {
                            ui.label(RichText::new(txt).font(regular_font(11.0)).color(*col));
                        }
                    });
                }
            }

            if let Some(terms) = offer
                .terms
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                ui.add_space(8.0);
                ui.add(
                    egui::Label::new(
                        RichText::new(format!("Terms: {terms}"))
                            .font(regular_font(10.5))
                            .color(TEXT_FAINT()),
                    )
                    .wrap(),
                );
            }

            // 5. Claimed voucher strip
            if offer.claimed_by_me {
                if let Some(claim) = offer.my_claim.as_ref() {
                    ui.add_space(12.0);
                    claim_strip(ui, claim);
                }
            }

            // 6. Perforated voucher divider + prominent CTA row
            ui.add_space(14.0);
            let (divider, _) =
                ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
            paint_dashed_divider(ui.painter(), divider, with_alpha(accent, if is_live_claimable { 65 } else { 35 }));
            ui.add_space(12.0);

            let has_url = offer
                .cta_url
                .as_deref()
                .map(str::trim)
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));

            ui.horizontal(|ui| {
                let cta_label = offer
                    .cta_label
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Claim reward");
                let cta_w = if has_url.is_some() {
                    (ui.available_width() - 108.0).max(140.0)
                } else {
                    ui.available_width()
                };
                if claiming {
                    ui.add_enabled(
                        false,
                        egui::Button::new(
                            RichText::new("Claiming reward…")
                                .font(bold_font(12.5))
                                .color(TEXT_MUTED()),
                        )
                        .fill(BG_ELEVATED())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(10))
                        .min_size(vec2(cta_w, 38.0)),
                    );
                } else if offer.can_claim {
                    let btn_lbl = if offer.requires_sign_in { "Sign in to claim" } else { cta_label };
                    let btn_fill = if is_live_claimable && !offer.requires_sign_in {
                        gold
                    } else {
                        ACCENT_WHITE_BTN()
                    };
                    let btn_ink = if is_live_claimable && !offer.requires_sign_in {
                        Color32::from_rgb(0x14, 0x14, 0x17)
                    } else {
                        ACCENT_WHITE_BTN_TEXT()
                    };
                    let resp = ui.add(
                        egui::Button::new(
                            RichText::new(btn_lbl)
                                .font(bold_font(12.5))
                                .color(btn_ink),
                        )
                        .fill(btn_fill)
                        .stroke(Stroke::NONE)
                        .corner_radius(CornerRadius::same(10))
                        .min_size(vec2(cta_w, 38.0)),
                    );
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                    }
                    if resp.clicked() {
                        if offer.requires_sign_in {
                            act.sign_in = true;
                        } else {
                            act.claim = true;
                        }
                    }
                } else if is_claimed {
                    egui::Frame::NONE
                        .fill(with_alpha(emerald, 18))
                        .stroke(Stroke::new(1.0, with_alpha(emerald, 80)))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::symmetric(14, 9))
                        .show(ui, |ui| {
                            ui.label(
                                RichText::new("✓  Reward claimed")
                                    .font(bold_font(12.0))
                                    .color(emerald),
                            );
                        });
                } else {
                    let (label, color) = match offer.claim_state.as_str() {
                        "sold_out" => ("All claimed", coral),
                        "upcoming" => ("Opening soon", ACCENT_BLUE()),
                        "ended" => ("Offer ended", TEXT_MUTED()),
                        _ => ("Unavailable", TEXT_MUTED()),
                    };
                    paint_status_pill(ui, label, color);
                }

                if let Some(url) = has_url {
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        let resp = ui.add(
                            egui::Button::new(RichText::new("Details").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(10))
                                .min_size(vec2(96.0, 38.0)),
                        );
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                        }
                        if resp.clicked() {
                            act.open_url = Some(url.to_string());
                        }
                    });
                }
            });
        });

    let rect = frame_resp.response.rect;
    let hovered = ui.rect_contains_pointer(rect);
    let card_bg = if light {
        BG_CARD()
    } else if is_live_claimable {
        Color32::from_rgb(0x16, 0x16, 0x1B)
    } else {
        BG_CARD()
    };
    let border_alpha = if hovered && is_live_claimable {
        175
    } else if is_live_claimable {
        115
    } else if is_claimed {
        90
    } else {
        50
    };
    ui.painter().set(
        bg_slot,
        egui::Shape::rect_filled(rect, CornerRadius::same(18), card_bg),
    );
    // Subtle top ambient sheen wash strictly inside the rounded card corners
    let top_wash_h = 76.0_f32.min(rect.height() * 0.45);
    let glow_a = if is_live_claimable || is_claimed {
        egui::Shape::rect_filled(
            Rect::from_min_max(rect.min, pos2(rect.max.x, rect.min.y + top_wash_h)),
            CornerRadius { nw: 18, ne: 18, sw: 0, se: 0 },
            with_alpha(accent, if light { 16 } else { 18 }),
        )
    } else {
        egui::Shape::Noop
    };
    let glow_b = if is_live_claimable {
        let r = 44.0_f32.min(rect.height() * 0.25).min(rect.width() * 0.2);
        egui::Shape::circle_filled(
            pos2(rect.max.x - r - 12.0, rect.min.y + r + 8.0),
            r,
            with_alpha(coral, if light { 10 } else { 14 }),
        )
    } else {
        egui::Shape::Noop
    };
    // Crisp top metallic highlight line
    let sheen = if is_live_claimable || is_claimed {
        egui::Shape::rect_filled(
            Rect::from_min_max(pos2(rect.min.x + 22.0, rect.min.y), pos2(rect.max.x - 22.0, rect.min.y + 2.5)),
            CornerRadius::same(2),
            with_alpha(accent, if hovered { 235 } else { 175 }),
        )
    } else {
        egui::Shape::Noop
    };
    ui.painter().set(glow_slot_a, glow_a);
    ui.painter().set(glow_slot_b, glow_b);
    ui.painter().set(accent_bar_slot, sheen);
    ui.painter().set(
        border_slot,
        egui::Shape::rect_stroke(
            rect,
            CornerRadius::same(18),
            Stroke::new(
                if is_live_claimable { 1.25 } else { 1.0 },
                if is_live_claimable || is_claimed {
                    with_alpha(accent, border_alpha)
                } else {
                    BORDER_SUBTLE()
                },
            ),
            egui::StrokeKind::Inside,
        ),
    );

    act
}

pub fn show_offers_view(
    ctx: &egui::Context,
    state: &OffersState,
    signed_in: bool,
    credits_label: &str,
) -> OffersAction {
    let mut action = OffersAction::default();
    let gold = Color32::from_rgb(0xFB, 0xBF, 0x24);
    let emerald = ACCENT_GREEN();
    let claimable_count = state.offers.iter().filter(|o| o.can_claim && !o.claimed_by_me).count();
    let claimed_count = state.offers.iter().filter(|o| o.claimed_by_me || o.claim_state == "claimed").count();

    show_curved_workspace_panel(ctx, egui::Margin::same(24), |ui| {
        let avail_w = ui.available_width();
        let content_w = avail_w.clamp(420.0, 1180.0);
        let side_pad = ((avail_w - content_w) * 0.5).max(0.0);
        egui::ScrollArea::vertical()
            .id_salt("offers_page_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    if side_pad > 0.0 {
                        ui.add_space(side_pad);
                    }
                    ui.vertical(|ui| {
                        ui.set_width(content_w);

                        // Premium Rewards Vault Hero Banner
                        let hero_bg_slot = ui.painter().add(egui::Shape::Noop);
                        let hero_glow_slot = ui.painter().add(egui::Shape::Noop);
                        let hero_border_slot = ui.painter().add(egui::Shape::Noop);
                        let hero_resp = egui::Frame::NONE
                            .fill(Color32::TRANSPARENT)
                            .corner_radius(CornerRadius::same(18))
                            .inner_margin(egui::Margin::symmetric(22, 18))
                            .show(ui, |ui| {
                                ui.set_width((content_w - 44.0).max(320.0));
                                ui.horizontal(|ui| {
                                    ui.vertical(|ui| {
                                        ui.horizontal(|ui| {
                                            let (er, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                                            paint_sparkle_emblem(ui.painter(), er.center(), 7.0, gold);
                                            ui.label(
                                                RichText::new("PIKPAM REWARDS VAULT")
                                                    .font(bold_font(10.5))
                                                    .color(gold),
                                            );
                                        });
                                        ui.add_space(4.0);
                                        ui.label(
                                            RichText::new("Offers & Rewards")
                                                .font(bold_font(24.0))
                                                .color(TEXT_PRIMARY()),
                                        );
                                        ui.add_space(2.0);
                                        ui.label(
                                            RichText::new(
                                                "Collect bonus credits, exclusive promo drops, and limited rewards.",
                                            )
                                            .font(regular_font(12.0))
                                            .color(TEXT_MUTED()),
                                        );
                                        if !state.offers.is_empty() {
                                            ui.add_space(10.0);
                                            ui.horizontal_wrapped(|ui| {
                                                ui.spacing_mut().item_spacing = vec2(8.0, 4.0);
                                                if claimable_count > 0 {
                                                    paint_status_pill(
                                                        ui,
                                                        &format!(
                                                            "{claimable_count} {} ready to claim",
                                                            if claimable_count == 1 { "reward" } else { "rewards" }
                                                        ),
                                                        gold,
                                                    );
                                                }
                                                if claimed_count > 0 {
                                                    paint_status_pill(
                                                        ui,
                                                        &format!("{claimed_count} collected"),
                                                        emerald,
                                                    );
                                                }
                                            });
                                        }
                                    });
                                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                        ui.spacing_mut().item_spacing.x = 8.0;
                                        let label = if state.loading { "Refreshing…" } else { "Refresh" };
                                        let refresh_btn = egui::Button::new(
                                            RichText::new(label)
                                                .font(medium_font(11.5))
                                                .color(if state.loading { TEXT_MUTED() } else { TEXT_PRIMARY() }),
                                        )
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(10))
                                        .min_size(vec2(88.0, 34.0));
                                        if ui.add_enabled(!state.loading, refresh_btn).clicked() {
                                            action.refresh = true;
                                        }
                                        if outline_button(ui, "Link phone", 92.0) {
                                            action.open_mobile = true;
                                        }
                                        if signed_in {
                                            egui::Frame::NONE
                                                .fill(with_alpha(emerald, 16))
                                                .stroke(Stroke::new(1.0, with_alpha(emerald, 80)))
                                                .corner_radius(CornerRadius::same(10))
                                                .inner_margin(egui::Margin::symmetric(12, 7))
                                                .show(ui, |ui| {
                                                    ui.horizontal(|ui| {
                                                        ui.label(
                                                            RichText::new("Balance")
                                                                .font(regular_font(11.0))
                                                                .color(TEXT_MUTED()),
                                                        );
                                                        ui.label(
                                                            RichText::new(credits_label.trim())
                                                                .font(bold_font(12.5))
                                                                .color(emerald),
                                                        );
                                                    });
                                                });
                                        }
                                    });
                                });
                            });
                        let hrect = hero_resp.response.rect;
                        let hero_fill = if is_light_mode() {
                            BG_CARD()
                        } else {
                            Color32::from_rgb(0x14, 0x14, 0x19)
                        };
                        ui.painter().set(hero_bg_slot, egui::Shape::rect_filled(hrect, CornerRadius::same(18), hero_fill));
                        ui.painter().set(
                            hero_glow_slot,
                            egui::Shape::rect_filled(
                                Rect::from_min_max(hrect.min, pos2(hrect.max.x, (hrect.min.y + 44.0).min(hrect.max.y))),
                                CornerRadius { nw: 18, ne: 18, sw: 0, se: 0 },
                                with_alpha(gold, if is_light_mode() { 14 } else { 16 }),
                            ),
                        );
                        ui.painter().set(
                            hero_border_slot,
                            egui::Shape::rect_stroke(
                                hrect,
                                CornerRadius::same(18),
                                Stroke::new(1.0, with_alpha(gold, 75)),
                                egui::StrokeKind::Inside,
                            ),
                        );
                        ui.add_space(18.0);

                        if !signed_in {
                            egui::Frame::NONE
                                .fill(with_alpha(ACCENT_AMBER(), 18))
                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 70)))
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(egui::Margin::same(14))
                                .show(ui, |ui| {
                                    ui.set_width(ui.available_width());
                                    ui.horizontal(|ui| {
                                        ui.vertical(|ui| {
                                            ui.label(
                                                RichText::new("Sign in to claim")
                                                    .font(bold_font(13.0))
                                                    .color(TEXT_PRIMARY()),
                                            );
                                            ui.label(
                                                RichText::new(
                                                    "Sign in with your Pikpam account to claim offers and receive credits.",
                                                )
                                                .font(regular_font(11.5))
                                                .color(TEXT_SECONDARY()),
                                            );
                                        });
                                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                            if primary_button(ui, "Sign in", 104.0) {
                                                action.sign_in = true;
                                            }
                                        });
                                    });
                                });
                            ui.add_space(12.0);
                        }

                        if let Some(err) = state.error.as_deref() {
                            if !state.offers.is_empty() {
                                egui::Frame::NONE
                                    .fill(with_alpha(ACCENT_RED(), 16))
                                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 70)))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(10))
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        ui.add(
                                            egui::Label::new(
                                                RichText::new(format!(
                                                    "Could not refresh offers: {err}"
                                                ))
                                                .font(regular_font(11.5))
                                                .color(TEXT_SECONDARY()),
                                            )
                                            .wrap(),
                                        );
                                    });
                                ui.add_space(12.0);
                            }
                        }

                        if state.offers.is_empty() {
                            if state.loading {
                                if info_card(
                                    ui,
                                    "Loading offers…",
                                    "Fetching the latest claim cards from Pikpam.",
                                    false,
                                ) {
                                    action.refresh = true;
                                }
                            } else if let Some(err) = state.error.as_deref() {
                                if info_card(
                                    ui,
                                    "Couldn't load offers",
                                    err,
                                    true,
                                ) {
                                    action.refresh = true;
                                }
                            } else if state.loaded {
                                if info_card(
                                    ui,
                                    "No offers available right now",
                                    "New claim cards from the Pikpam team will appear here as soon as they go live.",
                                    true,
                                ) {
                                    action.refresh = true;
                                }
                            } else if info_card(
                                ui,
                                "Offers & Claim Cards",
                                "Refresh to load active claim cards from Pikpam.",
                                true,
                            ) {
                                action.refresh = true;
                            }
                        } else {
                            let two_cols = content_w >= 860.0;
                            if two_cols {
                                ui.columns(2, |cols| {
                                    for (idx, offer) in state.offers.iter().enumerate() {
                                        let col = idx % 2;
                                        let claiming = state
                                            .claiming
                                            .get(&offer.id)
                                            .copied()
                                            .unwrap_or(false);
                                        let card =
                                            render_offer_card(&mut cols[col], offer, claiming);
                                        if card.claim {
                                            action.claim = Some(offer.id.clone());
                                        }
                                        if card.sign_in {
                                            action.sign_in = true;
                                        }
                                        if let Some(url) = card.open_url {
                                            action.open_url = Some(url);
                                        }
                                        cols[col].add_space(14.0);
                                    }
                                });
                            } else {
                                for offer in &state.offers {
                                    let claiming = state
                                        .claiming
                                        .get(&offer.id)
                                        .copied()
                                        .unwrap_or(false);
                                    let card = render_offer_card(ui, offer, claiming);
                                    if card.claim {
                                        action.claim = Some(offer.id.clone());
                                    }
                                    if card.sign_in {
                                        action.sign_in = true;
                                    }
                                    if let Some(url) = card.open_url {
                                        action.open_url = Some(url);
                                    }
                                    ui.add_space(14.0);
                                }
                            }
                        }

                        ui.add_space(10.0);
                    });
                });
            });
    });
    action
}

// ---------------------------------------------------------------------------
// Mobile linking modal
// ---------------------------------------------------------------------------

pub fn platform_is_android(platform: &str) -> bool {
    !(platform.eq_ignore_ascii_case("iphone") || platform.eq_ignore_ascii_case("ios"))
}

/// Query value (`app`, `android`, `ios`) used for `/api/mobile/qr` and the
/// cache key that keeps late QR responses from overwriting the active mode.
pub fn mobile_qr_key(platform: &str, qr_app_mode: bool) -> String {
    if platform_is_android(platform) {
        if qr_app_mode {
            "app".to_string()
        } else {
            "android".to_string()
        }
    } else {
        "ios".to_string()
    }
}

pub fn show_mobile_connect_modal(
    ctx: &egui::Context,
    platform: &'static str,
    state: &MobileLinksState,
    server_url: &str,
    qr_app_mode: bool,
) -> MobileModalAction {
    let mut action = MobileModalAction::default();
    let is_android = platform_is_android(platform);
    egui::Window::new("Link your phone")
        .collapsible(false)
        .resizable(false)
        .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
        .show(ctx, |ui| {
            ui.set_width(452.0);

            // Platform selector
            ui.horizontal(|ui| {
                for p in ["Android", "iPhone"] {
                    let selected = (p == "Android") == is_android;
                    let btn = egui::Button::new(
                        RichText::new(p)
                            .font(medium_font(12.0))
                            .color(if selected { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                    )
                    .fill(if selected { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(8))
                    .min_size(vec2(96.0, 30.0));
                    if ui.add(btn).clicked() && !selected {
                        action.switch_platform = Some(if p == "Android" { "Android" } else { "iPhone" });
                    }
                }
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    let label = if is_android {
                        "Pikpam for Android"
                    } else {
                        "Pikpam for iPhone"
                    };
                    ui.label(RichText::new(label).font(regular_font(11.0)).color(TEXT_MUTED()));
                });
            });
            ui.add_space(10.0);

            // QR + server panel
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(12))
                .inner_margin(egui::Margin::same(14))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        let qr_size = 172.0;
                        let (qr_rect, _) =
                            ui.allocate_exact_size(vec2(qr_size, qr_size), Sense::hover());
                        ui.painter().rect_filled(
                            qr_rect,
                            CornerRadius::same(10),
                            Color32::from_rgb(0xF2, 0xF3, 0xF5),
                        );
                        if let Some(tex) = state.qr_texture.as_ref() {
                            let img_size = tex.size_vec2();
                            let scale = (qr_rect.width() - 14.0) / img_size.x.max(1.0);
                            let draw_size = img_size * scale;
                            let draw_rect =
                                egui::Rect::from_center_size(qr_rect.center(), draw_size);
                            ui.put(draw_rect, egui::Image::new((tex.id(), draw_size)));
                        } else if state.qr_loading {
                            ui.painter().text(
                                qr_rect.center(),
                                Align2::CENTER_CENTER,
                                "Generating QR…",
                                regular_font(11.0),
                                TEXT_MUTED(),
                            );
                        } else if state.qr_error.is_some() {
                            ui.painter().text(
                                qr_rect.center(),
                                Align2::CENTER_CENTER,
                                "QR unavailable",
                                medium_font(11.5),
                                ACCENT_RED(),
                            );
                        } else {
                            ui.painter().text(
                                qr_rect.center(),
                                Align2::CENTER_CENTER,
                                "QR loading…",
                                regular_font(11.0),
                                TEXT_MUTED(),
                            );
                        }
                        ui.add_space(14.0);
                        ui.vertical(|ui| {
                            ui.set_width((ui.available_width() - 4.0).max(160.0));
                            let mode_title = if is_android && qr_app_mode {
                                "Scan inside the Android app"
                            } else if is_android {
                                "Scan with your phone camera"
                            } else {
                                "Scan with your iPhone camera"
                            };
                            ui.label(
                                RichText::new(mode_title)
                                    .font(bold_font(13.5))
                                    .color(TEXT_PRIMARY()),
                            );
                            ui.add_space(4.0);
                            let hint = if is_android && qr_app_mode {
                                "Open Pikpam on Android, go to Connect, and tap Scan QR to link this server instantly."
                            } else if is_android {
                                "Opens the Pikpam Android install page with your server pre-filled, then links the app."
                            } else {
                                "Opens the Pikpam iPhone page with your server pre-filled, then links the app."
                            };
                            ui.add(
                                egui::Label::new(
                                    RichText::new(hint)
                                        .font(regular_font(11.5))
                                        .color(TEXT_SECONDARY()),
                                )
                                .wrap(),
                            );
                            if let Some(err) = state.qr_error.as_deref() {
                                ui.add_space(6.0);
                                ui.add(
                                    egui::Label::new(
                                        RichText::new(err).font(regular_font(10.5)).color(ACCENT_RED()),
                                    )
                                    .wrap(),
                                );
                                ui.add_space(4.0);
                                if small_outline_button(ui, "Retry QR") {
                                    action.retry = true;
                                }
                            }
                            if is_android {
                                ui.add_space(8.0);
                                let toggle_label = if qr_app_mode {
                                    "Use camera QR (/mobile)"
                                } else {
                                    "Use in-app QR (agentgitu://)"
                                };
                                if small_outline_button(ui, toggle_label) {
                                    action.toggle_qr_mode = true;
                                }
                            }
                            let server_show = if !server_url.trim().is_empty() {
                                server_url.trim().to_string()
                            } else {
                                state
                                    .links
                                    .as_ref()
                                    .map(|l| l.server_url.clone())
                                    .unwrap_or_default()
                            };
                            if !server_show.is_empty() {
                                ui.add_space(10.0);
                                ui.label(
                                    RichText::new("Server").font(regular_font(10.5)).color(TEXT_MUTED()),
                                );
                                ui.add(
                                    egui::Label::new(
                                        RichText::new(&server_show)
                                            .font(mono_font(11.0))
                                            .color(TEXT_PRIMARY()),
                                    )
                                    .wrap(),
                                );
                                ui.add_space(4.0);
                                if small_outline_button(ui, "Copy server URL") {
                                    action.copy = Some(server_show);
                                }
                            }
                        });
                    });
                });
            ui.add_space(10.0);

            // Links + actions
            if state.links.is_none() && state.loading {
                ui.label(
                    RichText::new("Loading mobile app links…")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
            } else if state.links.is_none() {
                if let Some(err) = state.error.as_deref() {
                    ui.add(
                        egui::Label::new(
                            RichText::new(format!("Could not load mobile app links: {err}"))
                                .font(regular_font(11.5))
                                .color(ACCENT_RED()),
                        )
                        .wrap(),
                    );
                } else {
                    ui.label(
                        RichText::new("Mobile app links are not loaded yet.")
                            .font(regular_font(11.5))
                            .color(TEXT_MUTED()),
                    );
                }
                ui.add_space(6.0);
                if outline_button(ui, "Retry", 88.0) {
                    action.retry = true;
                }
            } else if let Some(links) = state.links.as_ref() {
                let platform_key = if is_android { "android" } else { "ios" };
                let active = links.platforms.get(platform_key);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(8.0, 6.0);
                    if is_android {
                        if let Some(dl) = active.and_then(|p| p.download_url.clone()) {
                            if primary_button(ui, "Download Android APK", 184.0) {
                                action.open_url = Some(dl);
                            }
                        }
                        if let Some(store) = active.and_then(|p| p.store_url.clone()) {
                            if outline_button(ui, "Google Play", 110.0) {
                                action.open_url = Some(store);
                            }
                        }
                    } else if let Some(store) = active.and_then(|p| {
                        p.download_url
                            .clone()
                            .or_else(|| p.store_url.clone())
                    }) {
                        if primary_button(ui, "Get iPhone app", 150.0) {
                            action.open_url = Some(store);
                        }
                    }
                    if let Some(page) = active
                        .map(|p| p.page_url.clone())
                        .filter(|u| !u.trim().is_empty())
                    {
                        if outline_button(ui, "Open install page", 136.0) {
                            action.open_url = Some(page);
                        }
                    }
                    if outline_button(ui, "Copy connect link", 136.0) {
                        action.copy = Some(links.connect_url.clone());
                    }
                });
                ui.add_space(8.0);
                ui.add(
                    egui::Label::new(
                        RichText::new(format!("Connect link: {}", links.connect_url))
                            .font(mono_font(10.5))
                            .color(TEXT_MUTED()),
                    )
                    .wrap(),
                );
            }
            ui.add_space(12.0);
            ui.horizontal(|ui| {
                if outline_button(ui, "Close", 80.0) {
                    action.close = true;
                }
            });
        });
    action
}

/// Click-through 60fps confetti & glowing reward badge celebration shown across
/// the window whenever the user claims a Pikpam bonus offer.
pub fn show_offer_celebration_overlay(ctx: &egui::Context, state: &mut OffersState, time: f64) {
    let Some(burst) = state.celebration.as_ref() else {
        return;
    };
    let elapsed = (time - burst.started_at).max(0.0);
    if elapsed >= burst.duration {
        state.celebration = None;
        return;
    }

    let screen = ctx.screen_rect();
    let painter = ctx.layer_painter(egui::LayerId::new(
        egui::Order::Foreground,
        egui::Id::new("pikpam_offer_celebration"),
    ));
    let t_total = elapsed as f32;
    let dur = burst.duration as f32;

    // 1. Soft radial glow pulse near the top-center reward banner.
    let glow_center = egui::pos2(screen.center().x, screen.min.y + 108.0);
    let glow_fade = if t_total < 0.25 {
        t_total / 0.25
    } else if t_total < 1.5 {
        1.0 - ((t_total - 0.25) / 1.25) * 0.45
    } else {
        (1.0 - (t_total - 1.5) / (dur - 1.5)).max(0.0) * 0.55
    };
    if glow_fade > 0.01 {
        let r = 90.0 + (t_total * 55.0).min(80.0);
        painter.circle_filled(glow_center, r, with_alpha(ACCENT_AMBER(), (32.0 * glow_fade) as u8));
        painter.circle_filled(glow_center, r * 0.58, with_alpha(ACCENT_GREEN(), (38.0 * glow_fade) as u8));
    }

    // 2. Confetti ribbons, dots, and 4-point sparkles.
    for p in &burst.particles {
        let pt = t_total - p.delay;
        if pt <= 0.0 {
            continue;
        }
        let life_left = ((dur - p.delay - pt) / 0.75).clamp(0.0, 1.0);
        let alpha = (life_left * 245.0) as u8;
        if alpha < 4 {
            continue;
        }
        // Damped ballistic motion + gentle horizontal flutter.
        let damp = (1.0 - (-p.drag * pt).exp()) / p.drag.max(0.1);
        let x = screen.min.x
            + p.origin_x * screen.width()
            + p.vx * damp
            + (pt * p.flutter + p.angle).sin() * 14.0 * pt.min(1.4);
        let y = screen.min.y
            + p.origin_y * screen.height()
            + p.vy * damp
            + 0.5 * p.gravity * pt * pt;
        if !screen.expand(40.0).contains(egui::pos2(x, y)) {
            continue;
        }
        let col = with_alpha(p.color, alpha);
        let center = egui::pos2(x, y);
        match p.shape {
            CelebrationShape::Circle => {
                painter.circle_filled(center, p.size, col);
            }
            CelebrationShape::Ribbon => {
                let rot = p.angle + p.spin * pt;
                let tumble = (rot * 1.9).cos().abs().max(0.28);
                let hw = p.size * 0.75;
                let hh = p.size * 0.36 * tumble;
                let (s, c) = rot.sin_cos();
                let corners = [
                    egui::pos2(x + (-hw * c - -hh * s), y + (-hw * s + -hh * c)),
                    egui::pos2(x + (hw * c - -hh * s), y + (hw * s + -hh * c)),
                    egui::pos2(x + (hw * c - hh * s), y + (hw * s + hh * c)),
                    egui::pos2(x + (-hw * c - hh * s), y + (-hw * s + hh * c)),
                ];
                painter.add(egui::Shape::convex_polygon(corners.to_vec(), col, Stroke::NONE));
            }
            CelebrationShape::Sparkle => {
                let r = p.size * (0.75 + 0.35 * (pt * 9.0 + p.angle).sin().abs());
                let stroke = Stroke::new(1.6, col);
                painter.line_segment([egui::pos2(x - r, y), egui::pos2(x + r, y)], stroke);
                painter.line_segment([egui::pos2(x, y - r), egui::pos2(x, y + r)], stroke);
                let d = r * 0.45;
                painter.line_segment([egui::pos2(x - d, y - d), egui::pos2(x + d, y + d)], Stroke::new(1.0, col));
                painter.line_segment([egui::pos2(x + d, y - d), egui::pos2(x - d, y + d)], Stroke::new(1.0, col));
            }
        }
    }

    // 3. Spring-pop floating celebration pill at top-center.
    let enter = (t_total / 0.24).clamp(0.0, 1.0);
    let pop_scale = if enter < 1.0 {
        let inv = 1.0 - enter;
        1.0 - inv * inv * inv * 0.16 + (enter * std::f32::consts::PI).sin() * 0.05
    } else {
        1.0
    };
    let exit_alpha = if t_total > dur - 0.55 {
        ((dur - t_total) / 0.55).clamp(0.0, 1.0)
    } else {
        enter
    };
    let y_offset = (1.0 - enter) * 16.0 - ((t_total - (dur - 0.55)).max(0.0) * 18.0);
    let pill_w = (310.0 * pop_scale).min((screen.width() - 48.0).max(200.0));
    let pill_h = 74.0 * pop_scale;
    let pill_rect = egui::Rect::from_center_size(
        egui::pos2(screen.center().x, screen.min.y + 92.0 + y_offset),
        vec2(pill_w, pill_h),
    );
    let card_alpha = (exit_alpha * 246.0) as u8;
    let border_alpha = (exit_alpha * 210.0) as u8;
    let text_alpha = (exit_alpha * 255.0) as u8;
    painter.rect_filled(pill_rect, CornerRadius::same(16), with_alpha(BG_CARD(), card_alpha));
    painter.rect_stroke(
        pill_rect,
        CornerRadius::same(16),
        Stroke::new(1.4, with_alpha(ACCENT_AMBER(), border_alpha)),
        egui::StrokeKind::Inside,
    );
    painter.text(
        egui::pos2(pill_rect.center().x, pill_rect.min.y + 18.0),
        Align2::CENTER_CENTER,
        "BONUS CLAIMED",
        bold_font(10.0),
        with_alpha(ACCENT_AMBER(), text_alpha),
    );
    let headline = if !burst.reward_label.is_empty() {
        burst.reward_label.as_str()
    } else {
        burst.title.as_str()
    };
    painter.text(
        egui::pos2(pill_rect.center().x, pill_rect.center().y + 2.0),
        Align2::CENTER_CENTER,
        headline,
        bold_font(17.5),
        with_alpha(ACCENT_GREEN(), text_alpha),
    );
    let sub = if !burst.reward_label.is_empty() {
        burst.title.as_str()
    } else {
        burst.subtitle.as_str()
    };
    if !sub.is_empty() {
        painter.text(
            egui::pos2(pill_rect.center().x, pill_rect.max.y - 14.0),
            Align2::CENTER_CENTER,
            sub,
            regular_font(11.0),
            with_alpha(TEXT_SECONDARY(), text_alpha),
        );
    }

    ctx.request_repaint();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn celebration_spawns_particles_and_expires_after_duration() {
        let mut st = OffersState::default();
        st.trigger_celebration(
            10.0,
            "Weekend Bonus".into(),
            "+250 credits".into(),
            "+250 credits added".into(),
        );
        let burst = st.celebration.as_ref().expect("celebration should be active");
        assert_eq!(burst.particles.len(), 84);
        assert_eq!(burst.reward_label, "+250 credits");

        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut raw = egui::RawInput::default();
        raw.screen_rect = Some(egui::Rect::from_min_size(egui::pos2(0.0, 0.0), vec2(1280.0, 720.0)));
        let _ = ctx.run(raw.clone(), |ctx| {
            show_offer_celebration_overlay(ctx, &mut st, 10.6);
        });
        assert!(st.celebration.is_some(), "celebration stays active mid-animation");

        let _ = ctx.run(raw, |ctx| {
            show_offer_celebration_overlay(ctx, &mut st, 13.5);
        });
        assert!(st.celebration.is_none(), "celebration clears automatically once finished");
    }
}
