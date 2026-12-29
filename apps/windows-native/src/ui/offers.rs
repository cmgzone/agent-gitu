use crate::models::{
    PikpamClaimResponse, PikpamMobileLinks, PikpamOffer, PikpamOffersResponse,
};
use crate::theme::{
    bold_font, is_light_mode, medium_font, mono_font, paint_status_pill, regular_font,
    show_curved_workspace_panel, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BORDER_SUBTLE, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_check, paint_copy, paint_external_link};
use crate::ui::mascots::{paint_clay_avatar, paint_pikpam_logo};
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align, Align2, Color32, CornerRadius, CursorIcon, Id, Layout, Mesh, Pos2,
    Rect, RichText, Sense, Shape, Stroke, StrokeKind,
};
use std::collections::HashMap;
use std::f32::consts::{FRAC_PI_2, PI};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum OfferCardTheme {
    #[default]
    Auto,
    ObsidianGold,
    EmeraldMetal,
    SapphirePlatinum,
    VioletChrome,
}

impl OfferCardTheme {
    pub const ALL: [Self; 5] = [
        Self::Auto,
        Self::ObsidianGold,
        Self::EmeraldMetal,
        Self::SapphirePlatinum,
        Self::VioletChrome,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Auto => "Auto",
            Self::ObsidianGold => "Gold",
            Self::EmeraldMetal => "Emerald",
            Self::SapphirePlatinum => "Sapphire",
            Self::VioletChrome => "Violet",
        }
    }

    pub fn swatch(self) -> Color32 {
        match self {
            Self::Auto => Color32::from_rgb(0xE2, 0xE8, 0xF0),
            Self::ObsidianGold => Color32::from_rgb(0xF5, 0xC4, 0x51),
            Self::EmeraldMetal => Color32::from_rgb(0x34, 0xD3, 0x99),
            Self::SapphirePlatinum => Color32::from_rgb(0x60, 0xA5, 0xFA),
            Self::VioletChrome => Color32::from_rgb(0xC0, 0x84, 0xFC),
        }
    }
}

#[derive(Debug, Default)]
pub struct OffersState {
    pub offers: Vec<PikpamOffer>,
    pub loading: bool,
    pub loaded: bool,
    pub error: Option<String>,
    pub claiming: HashMap<String, bool>,
    pub celebration: Option<OfferCelebration>,
    pub card_theme: OfferCardTheme,
    pub copied_code: Option<(String, f64)>,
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

fn format_card_valid_thru(iso: &str) -> Option<String> {
    let date = iso.trim().get(..10)?;
    let mut parts = date.split('-');
    let year = parts.next()?;
    let month: u32 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || year.len() < 4 {
        return None;
    }
    Some(format!("{:02}/{}", month, &year[year.len() - 2..]))
}

fn format_embossed_code(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.contains('-') {
        trimmed
            .split('-')
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("  ·  ")
    } else {
        trimmed.to_string()
    }
}

fn primary_button(ui: &mut egui::Ui, label: &str, min_w: f32) -> bool {
    let resp = ui.add(
        egui::Button::new(
            RichText::new(label)
                .font(medium_font(12.0))
                .color(ACCENT_WHITE_BTN_TEXT()),
        )
        .fill(ACCENT_WHITE_BTN())
        .stroke(Stroke::NONE)
        .corner_radius(CornerRadius::same(10))
        .min_size(vec2(min_w, 34.0)),
    );
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    resp.clicked()
}

fn outline_button(ui: &mut egui::Ui, label: &str, min_w: f32) -> bool {
    let resp = ui.add(
        egui::Button::new(RichText::new(label).font(medium_font(11.5)).color(TEXT_PRIMARY()))
            .fill(BG_ELEVATED())
            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
            .corner_radius(CornerRadius::same(10))
            .min_size(vec2(min_w, 32.0)),
    );
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    resp.clicked()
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
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    resp.clicked()
}

fn info_card(ui: &mut egui::Ui, title: &str, body: &str, show_retry: bool) -> bool {
    let mut retry = false;
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(14))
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
// Luxury Pikpam Metallic Credit Card Renderer
// ---------------------------------------------------------------------------

#[derive(Debug, Default)]
struct CardAction {
    claim: bool,
    sign_in: bool,
    open_url: Option<String>,
    copied_code: Option<String>,
}

#[derive(Clone, Copy)]
struct CardVisualPalette {
    tl: Color32,
    tr: Color32,
    bl: Color32,
    br: Color32,
    sheen: Color32,
    accent: Color32,
    rim: Color32,
    specular: Color32,
    chip_base: Color32,
    chip_hi: Color32,
    chip_line: Color32,
    mascot_key: &'static str,
    mascot_hex: &'static str,
    tier_name: &'static str,
}

fn resolve_card_palette(
    theme: OfferCardTheme,
    offer: &PikpamOffer,
    card_index: usize,
) -> CardVisualPalette {
    let is_claimed = offer.claimed_by_me || offer.claim_state == "claimed";
    let effective = match theme {
        OfferCardTheme::Auto => {
            if is_claimed {
                OfferCardTheme::EmeraldMetal
            } else if offer.claim_state == "upcoming" {
                OfferCardTheme::SapphirePlatinum
            } else {
                match card_index % 3 {
                    0 => OfferCardTheme::ObsidianGold,
                    1 => OfferCardTheme::SapphirePlatinum,
                    _ => OfferCardTheme::VioletChrome,
                }
            }
        }
        other => other,
    };

    match effective {
        OfferCardTheme::ObsidianGold | OfferCardTheme::Auto => CardVisualPalette {
            tl: Color32::from_rgb(0x14, 0x15, 0x1B),
            tr: Color32::from_rgb(0x2D, 0x23, 0x14),
            bl: Color32::from_rgb(0x0B, 0x0C, 0x10),
            br: Color32::from_rgb(0x1E, 0x19, 0x12),
            sheen: Color32::from_rgb(0xF8, 0xD5, 0x7A),
            accent: Color32::from_rgb(0xF5, 0xC4, 0x51),
            rim: Color32::from_rgb(0xD9, 0xA9, 0x45),
            specular: Color32::from_rgb(0xFF, 0xEC, 0xB3),
            chip_base: Color32::from_rgb(0xD4, 0xA5, 0x3A),
            chip_hi: Color32::from_rgb(0xFC, 0xE6, 0x99),
            chip_line: Color32::from_rgb(0x7A, 0x5A, 0x18),
            mascot_key: "orb",
            mascot_hex: "#f97316",
            tier_name: "GOLD METAL",
        },
        OfferCardTheme::EmeraldMetal => CardVisualPalette {
            tl: Color32::from_rgb(0x09, 0x18, 0x15),
            tr: Color32::from_rgb(0x14, 0x3C, 0x31),
            bl: Color32::from_rgb(0x06, 0x0E, 0x0D),
            br: Color32::from_rgb(0x0D, 0x24, 0x1E),
            sheen: Color32::from_rgb(0x6E, 0xE7, 0xB7),
            accent: Color32::from_rgb(0x34, 0xD3, 0x99),
            rim: Color32::from_rgb(0x2A, 0xA8, 0x7C),
            specular: Color32::from_rgb(0xB7, 0xF7, 0xDF),
            chip_base: Color32::from_rgb(0xB8, 0xC4, 0xD0),
            chip_hi: Color32::from_rgb(0xEE, 0xF3, 0xF8),
            chip_line: Color32::from_rgb(0x5B, 0x67, 0x75),
            mascot_key: "hexa",
            mascot_hex: "#3fd68f",
            tier_name: "EMERALD TITANIUM",
        },
        OfferCardTheme::SapphirePlatinum => CardVisualPalette {
            tl: Color32::from_rgb(0x0B, 0x13, 0x26),
            tr: Color32::from_rgb(0x1A, 0x35, 0x6B),
            bl: Color32::from_rgb(0x07, 0x0B, 0x16),
            br: Color32::from_rgb(0x10, 0x1E, 0x3D),
            sheen: Color32::from_rgb(0x93, 0xC5, 0xFD),
            accent: Color32::from_rgb(0x60, 0xA5, 0xFA),
            rim: Color32::from_rgb(0x4B, 0x86, 0xD6),
            specular: Color32::from_rgb(0xDB, 0xEA, 0xFE),
            chip_base: Color32::from_rgb(0xC0, 0xCB, 0xD8),
            chip_hi: Color32::from_rgb(0xF1, 0xF5, 0xF9),
            chip_line: Color32::from_rgb(0x5A, 0x66, 0x78),
            mascot_key: "block",
            mascot_hex: "#4c7df0",
            tier_name: "SAPPHIRE PLATINUM",
        },
        OfferCardTheme::VioletChrome => CardVisualPalette {
            tl: Color32::from_rgb(0x15, 0x0E, 0x24),
            tr: Color32::from_rgb(0x36, 0x1E, 0x63),
            bl: Color32::from_rgb(0x0B, 0x08, 0x14),
            br: Color32::from_rgb(0x1F, 0x13, 0x3B),
            sheen: Color32::from_rgb(0xD8, 0xB4, 0xFE),
            accent: Color32::from_rgb(0xC0, 0x84, 0xFC),
            rim: Color32::from_rgb(0x9E, 0x66, 0xD9),
            specular: Color32::from_rgb(0xF3, 0xE8, 0xFF),
            chip_base: Color32::from_rgb(0xDF, 0xBA, 0xA6),
            chip_hi: Color32::from_rgb(0xFC, 0xE8, 0xDC),
            chip_line: Color32::from_rgb(0x7B, 0x5A, 0x4A),
            mascot_key: "nova",
            mascot_hex: "#9c6df2",
            tier_name: "OBSIDIAN VIOLET",
        },
    }
}

fn lerp_c32(a: Color32, b: Color32, t: f32) -> Color32 {
    let t = t.clamp(0.0, 1.0);
    let f = |x: u8, y: u8| -> u8 { (x as f32 + (y as f32 - x as f32) * t).round() as u8 };
    Color32::from_rgba_unmultiplied(
        f(a.r(), b.r()),
        f(a.g(), b.g()),
        f(a.b(), b.b()),
        f(a.a(), b.a()),
    )
}

fn card_surface_color(p: &CardVisualPalette, u: f32, v: f32, hover_boost: f32) -> Color32 {
    let top = lerp_c32(p.tl, p.tr, u);
    let bot = lerp_c32(p.bl, p.br, u);
    let base = lerp_c32(top, bot, v);
    // Satin brushed-metal diagonal ridge across upper-right quadrant.
    let diag = u * 0.68 + (1.0 - v) * 0.32;
    let ridge = (1.0 - ((diag - 0.72).abs() / 0.38)).clamp(0.0, 1.0);
    let sheen_amt = (ridge * ridge) * (0.14 + hover_boost * 0.08);
    lerp_c32(base, p.sheen, sheen_amt)
}

/// Builds a smooth GPU-interpolated rounded-rectangle gradient mesh so the
/// credit card surface has silky metallic shading with crisp rounded corners.
fn paint_metallic_card_mesh(
    painter: &egui::Painter,
    rect: Rect,
    radius: f32,
    pal: &CardVisualPalette,
    hover_boost: f32,
) {
    let r = radius.min(rect.width() * 0.45).min(rect.height() * 0.45);
    let segs_per_corner = 9usize;
    let mut ring: Vec<Pos2> = Vec::with_capacity((segs_per_corner + 1) * 4);

    let corners = [
        (pos2(rect.max.x - r, rect.min.y + r), -FRAC_PI_2, 0.0),
        (pos2(rect.max.x - r, rect.max.y - r), 0.0, FRAC_PI_2),
        (pos2(rect.min.x + r, rect.max.y - r), FRAC_PI_2, PI),
        (pos2(rect.min.x + r, rect.min.y + r), PI, PI + FRAC_PI_2),
    ];
    for (center, a0, a1) in corners {
        for i in 0..=segs_per_corner {
            let t = i as f32 / segs_per_corner as f32;
            let a = a0 + (a1 - a0) * t;
            ring.push(pos2(center.x + a.cos() * r, center.y + a.sin() * r));
        }
    }

    let mut mesh = Mesh::default();
    let w = rect.width().max(1.0);
    let h = rect.height().max(1.0);
    let center = rect.center();
    mesh.colored_vertex(center, card_surface_color(pal, 0.5, 0.5, hover_boost));
    for pt in &ring {
        let u = ((pt.x - rect.min.x) / w).clamp(0.0, 1.0);
        let v = ((pt.y - rect.min.y) / h).clamp(0.0, 1.0);
        mesh.colored_vertex(*pt, card_surface_color(pal, u, v, hover_boost));
    }
    let n = ring.len() as u32;
    for i in 0..n {
        let next = (i + 1) % n;
        mesh.add_triangle(0, 1 + i, 1 + next);
    }
    painter.add(Shape::mesh(mesh));
}

/// Paints a realistic brushed metallic EMV smart chip (gold or platinum).
fn paint_emv_chip(painter: &egui::Painter, rect: Rect, pal: &CardVisualPalette) {
    let rad = CornerRadius::same(6);
    painter.rect_filled(rect, rad, pal.chip_base);
    // Upper metallic specular sheen
    let hi_rect = Rect::from_min_max(rect.min, pos2(rect.max.x, rect.center().y));
    painter.rect_filled(
        hi_rect,
        CornerRadius { nw: 6, ne: 6, sw: 0, se: 0 },
        with_alpha(pal.chip_hi, 120),
    );
    // Etched contact pad lines
    let st = Stroke::new(1.0, with_alpha(pal.chip_line, 185));
    let x1 = rect.min.x + rect.width() * 0.30;
    let x2 = rect.max.x - rect.width() * 0.30;
    let y1 = rect.min.y + rect.height() * 0.33;
    let y2 = rect.max.y - rect.height() * 0.33;
    painter.line_segment([pos2(rect.min.x + 1.5, y1), pos2(x1, y1)], st);
    painter.line_segment([pos2(rect.min.x + 1.5, y2), pos2(x1, y2)], st);
    painter.line_segment([pos2(x2, y1), pos2(rect.max.x - 1.5, y1)], st);
    painter.line_segment([pos2(x2, y2), pos2(rect.max.x - 1.5, y2)], st);
    painter.line_segment([pos2(x1, rect.min.y + 1.5), pos2(x1, rect.max.y - 1.5)], st);
    painter.line_segment([pos2(x2, rect.min.y + 1.5), pos2(x2, rect.max.y - 1.5)], st);
    // Inner contact core pad
    let core = Rect::from_min_max(pos2(x1, y1), pos2(x2, y2));
    painter.rect_stroke(core, CornerRadius::same(2), st, StrokeKind::Inside);
    // Crisp metallic bevel outline
    painter.rect_stroke(
        rect,
        rad,
        Stroke::new(1.0, with_alpha(pal.chip_hi, 175)),
        StrokeKind::Inside,
    );
}

/// Paints crisp contactless NFC waves (`)))`).
fn paint_contactless_waves(painter: &egui::Painter, origin: Pos2, color: Color32) {
    for (idx, radius) in [5.0_f32, 8.5, 12.0].iter().enumerate() {
        let segs = 10usize;
        let a_start = -0.68_f32;
        let a_end = 0.68_f32;
        let pts: Vec<Pos2> = (0..=segs)
            .map(|i| {
                let a = a_start + (a_end - a_start) * (i as f32 / segs as f32);
                pos2(origin.x + a.cos() * *radius, origin.y + a.sin() * *radius)
            })
            .collect();
        let stroke = Stroke::new(1.4 - idx as f32 * 0.1, color);
        for w in pts.windows(2) {
            painter.line_segment([w[0], w[1]], stroke);
        }
    }
}

/// Paints subtle concentric guilloche / security arcs strictly inside `clip_rect`.
fn paint_card_security_arcs(painter: &egui::Painter, clip_rect: Rect, origin: Pos2, color: Color32) {
    let clipped = painter.with_clip_rect(clip_rect);
    for (idx, r) in [58.0_f32, 84.0, 112.0, 144.0].iter().enumerate() {
        let alpha = (24u8).saturating_sub(idx as u8 * 4);
        clipped.circle_stroke(origin, *r, Stroke::new(0.9, with_alpha(color, alpha)));
    }
}

#[allow(clippy::too_many_arguments)]
fn render_credit_card_offer(
    ui: &mut egui::Ui,
    offer: &PikpamOffer,
    card_index: usize,
    theme: OfferCardTheme,
    cardholder_name: &str,
    claiming: bool,
    copied_code: Option<&(String, f64)>,
    time: f64,
) -> CardAction {
    let mut act = CardAction::default();
    let col_w = ui.available_width();
    // Authentic ISO/IEC 7810 ID-1 credit card aspect ratio (~1.586:1), clamped cleanly.
    let card_w = col_w.clamp(320.0, 500.0);
    let card_h = (card_w / 1.60).clamp(236.0, 294.0);
    let is_claimed = offer.claimed_by_me || offer.claim_state == "claimed";
    let is_live_claimable = offer.can_claim && !is_claimed;
    let pal = resolve_card_palette(theme, offer, card_index);

    ui.vertical(|ui| {
        ui.set_width(card_w);
        ui.spacing_mut().item_spacing.y = 0.0;

        // 1. Physical metallic credit card surface
        let (card_rect, card_resp) = ui.allocate_exact_size(vec2(card_w, card_h), Sense::hover());
        let hovered = ui.rect_contains_pointer(card_rect);
        let hover_boost = if hovered { 1.0 } else { 0.0 };

        // Soft elevation shadow underneath card
        let shadow_off = if hovered { 7.0 } else { 5.0 };
        for (spread, alpha) in [(6.0, 14u8), (3.0, 28u8), (1.0, 44u8)] {
            let sr = card_rect
                .translate(vec2(0.0, shadow_off))
                .expand(spread);
            ui.painter().rect_filled(
                sr,
                CornerRadius::same(22),
                Color32::from_black_alpha(alpha),
            );
        }

        // Smooth GPU metallic gradient surface
        paint_metallic_card_mesh(ui.painter(), card_rect, 20.0, &pal, hover_boost);

        // Inner decorative guilloche arcs + mascot halo (clipped cleanly inside card)
        let mascot_center = pos2(card_rect.max.x - card_w * 0.19, card_rect.min.y + card_h * 0.44);
        let inner_clip = card_rect.shrink(2.0);
        paint_card_security_arcs(ui.painter(), inner_clip, mascot_center, pal.specular);

        // Subtle animated diagonal light sheen sweep across the card
        let clipped = ui.painter().with_clip_rect(inner_clip);
        let sheen_phase = if hovered || is_live_claimable {
            ((time * 0.38 + card_index as f64 * 0.31) % 1.0) as f32
        } else {
            0.28
        };
        let sx = card_rect.min.x - 90.0 + sheen_phase * (card_w + 220.0);
        let band = vec![
            pos2(sx, card_rect.min.y),
            pos2(sx + 54.0, card_rect.min.y),
            pos2(sx - 46.0, card_rect.max.y),
            pos2(sx - 100.0, card_rect.max.y),
        ];
        clipped.add(Shape::convex_polygon(
            band,
            with_alpha(pal.specular, if hovered { 22 } else { 11 }),
            Stroke::NONE,
        ));
        if hovered || is_live_claimable {
            ui.ctx().request_repaint();
        }

        // Soft glowing aura behind the 3D Pikpam character mascot
        for (rad, alpha) in [(56.0_f32, 16u8), (40.0, 26u8), (26.0, 34u8)] {
            clipped.circle_filled(mascot_center, rad, with_alpha(pal.accent, alpha));
        }
        // Subtle metallic medallion ring framing the character
        clipped.circle_stroke(
            mascot_center,
            45.0,
            Stroke::new(1.0, with_alpha(pal.specular, 46)),
        );

        // Real 3D Pikpam character mascot with gentle float
        let bob = ((time * 2.0 + card_index as f64 * 0.9).sin() as f32) * 2.2;
        let mascot_rect = Rect::from_center_size(
            pos2(mascot_center.x, mascot_center.y + bob),
            vec2(72.0, 72.0),
        );
        let mascot_expr = if is_claimed || hovered {
            AvatarExpression::Happy
        } else {
            AvatarExpression::Idle
        };
        paint_clay_avatar(
            ui.ctx(),
            &clipped,
            mascot_rect,
            Some(pal.mascot_key),
            Some(pal.mascot_hex),
            mascot_expr,
            time,
            card_index as f64 * 1.1,
        );

        // Crisp machined-metal card rim + top specular catch-light
        ui.painter().rect_stroke(
            card_rect,
            CornerRadius::same(20),
            Stroke::new(1.3, with_alpha(pal.rim, if hovered { 225 } else { 155 })),
            StrokeKind::Inside,
        );
        ui.painter().line_segment(
            [
                pos2(card_rect.min.x + 24.0, card_rect.min.y + 1.0),
                pos2(card_rect.max.x - 24.0, card_rect.min.y + 1.0),
            ],
            Stroke::new(1.2, with_alpha(pal.specular, if hovered { 185 } else { 115 })),
        );

        // --- TOP BRAND BAR: Pikpam Logo + Wordmark + NFC Waves + Status Badge ---
        let pad_x = 22.0;
        let top_y = card_rect.min.y + 20.0;
        let logo_rect = Rect::from_min_size(pos2(card_rect.min.x + pad_x, top_y), vec2(28.0, 28.0));
        // Subtle ring behind Pikpam logo
        ui.painter().rect_filled(
            logo_rect.expand(1.5),
            CornerRadius::same(8),
            with_alpha(pal.specular, 28),
        );
        paint_pikpam_logo(ui.ctx(), ui.painter(), logo_rect);

        ui.painter().text(
            pos2(logo_rect.max.x + 10.0, top_y + 7.5),
            Align2::LEFT_CENTER,
            "PIKPAM",
            bold_font(13.5),
            Color32::from_rgb(0xF8, 0xFA, 0xFC),
        );
        let badge_tag = offer
            .badge
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|b| format!("{} · {}", pal.tier_name, b.to_ascii_uppercase()))
            .unwrap_or_else(|| pal.tier_name.to_string());
        ui.painter().text(
            pos2(logo_rect.max.x + 10.0, top_y + 21.5),
            Align2::LEFT_CENTER,
            badge_tag,
            bold_font(8.6),
            with_alpha(pal.specular, 190),
        );

        // Right-aligned Status Pill + Contactless NFC Waves
        let (st_text, st_col, st_checked) = if is_claimed {
            ("CLAIMED", pal.accent, true)
        } else if is_live_claimable {
            ("READY", pal.accent, false)
        } else {
            match offer.claim_state.as_str() {
                "sold_out" => ("SOLD OUT", ACCENT_RED(), false),
                "upcoming" => ("SOON", ACCENT_BLUE(), false),
                "ended" => ("ENDED", Color32::from_rgb(0x94, 0xA3, 0xB8), false),
                _ => ("LOCKED", Color32::from_rgb(0x94, 0xA3, 0xB8), false),
            }
        };
        let st_galley = ui.painter().layout_no_wrap(st_text.to_string(), bold_font(9.2), st_col);
        let st_icon_w = if st_checked { 13.0 } else { 0.0 };
        let st_pill_w = st_galley.rect.width() + 16.0 + st_icon_w;
        let st_pill_r = Rect::from_min_size(
            pos2(card_rect.max.x - pad_x - st_pill_w, top_y + 3.0),
            vec2(st_pill_w, 22.0),
        );
        ui.painter().rect_filled(st_pill_r, CornerRadius::same(11), Color32::from_black_alpha(115));
        ui.painter().rect_stroke(
            st_pill_r,
            CornerRadius::same(11),
            Stroke::new(1.0, with_alpha(st_col, 145)),
            StrokeKind::Inside,
        );
        let st_tx = if st_checked {
            paint_check(
                ui.painter(),
                pos2(st_pill_r.min.x + 11.0, st_pill_r.center().y),
                9.0,
                st_col,
            );
            st_pill_r.min.x + 20.0
        } else {
            st_pill_r.min.x + 8.0
        };
        ui.painter().galley(
            pos2(st_tx, st_pill_r.center().y - st_galley.rect.height() * 0.5),
            st_galley,
            st_col,
        );

        paint_contactless_waves(
            ui.painter(),
            pos2(st_pill_r.min.x - 22.0, top_y + 14.0),
            with_alpha(pal.specular, 155),
        );

        // --- MIDDLE LEFT: EMV Metallic Chip + Hero Credits + Offer Title ---
        let chip_rect = Rect::from_min_size(
            pos2(card_rect.min.x + pad_x, card_rect.min.y + 68.0),
            vec2(42.0, 31.0),
        );
        paint_emv_chip(ui.painter(), chip_rect, &pal);

        let left_text_max_x = mascot_center.x - 54.0;
        let reward_x = chip_rect.max.x + 14.0;
        if offer.reward_credits > 0.0 {
            let amt = format!("+{}", format_offer_credits(offer.reward_credits));
            let amt_g = ui.painter().layout_no_wrap(
                amt.clone(),
                bold_font(28.0),
                Color32::from_rgb(0xFF, 0xFF, 0xFF),
            );
            // Subtle engraved text shadow
            ui.painter().text(
                pos2(reward_x + 1.0, chip_rect.center().y - 3.0),
                Align2::LEFT_CENTER,
                &amt,
                bold_font(28.0),
                Color32::from_black_alpha(120),
            );
            ui.painter().galley(
                pos2(reward_x, chip_rect.center().y - amt_g.rect.height() * 0.5 - 4.0),
                amt_g.clone(),
                Color32::from_rgb(0xFF, 0xFF, 0xFF),
            );
            ui.painter().text(
                pos2(reward_x + amt_g.rect.width() + 7.0, chip_rect.center().y - 1.0),
                Align2::LEFT_CENTER,
                "CREDITS",
                bold_font(9.5),
                pal.accent,
            );
        }

        // Offer title + subtitle neatly beneath chip
        let title_y = chip_rect.max.y + 18.0;
        let raw_title = offer.title.trim();
        let title_str = if raw_title.is_empty() { "Pikpam Reward" } else { raw_title };
        let title_clip = Rect::from_min_max(
            pos2(card_rect.min.x + pad_x, title_y - 12.0),
            pos2(left_text_max_x, title_y + 34.0),
        );
        let title_g = ui.painter().layout_no_wrap(
            title_str.to_string(),
            bold_font(15.5),
            Color32::from_rgb(0xF8, 0xFA, 0xFC),
        );
        ui.painter().with_clip_rect(title_clip).galley(
            pos2(card_rect.min.x + pad_x, title_y - title_g.rect.height() * 0.5),
            title_g,
            Color32::from_rgb(0xF8, 0xFA, 0xFC),
        );

        let sub_text = offer
            .subtitle
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| {
                let d = offer.description.trim();
                (!d.is_empty()).then_some(d)
            });
        if let Some(sub) = sub_text {
            let sub_g = ui.painter().layout_no_wrap(
                sub.to_string(),
                regular_font(11.2),
                with_alpha(Color32::WHITE, 185),
            );
            ui.painter().with_clip_rect(title_clip).galley(
                pos2(card_rect.min.x + pad_x, title_y + 16.0 - sub_g.rect.height() * 0.5),
                sub_g,
                with_alpha(Color32::WHITE, 185),
            );
        }

        // --- EMBOSSED CARD / VOUCHER NUMBER LINE ---
        let num_y = card_rect.max.y - 76.0;
        let claim_code_opt = offer
            .my_claim
            .as_ref()
            .map(|c| c.claim_code.trim())
            .filter(|s| !s.is_empty());
        let display_number = if let Some(code) = claim_code_opt {
            format_embossed_code(code)
        } else if offer.reward_credits > 0.0 {
            format!(
                "PIKPAM  ·  ••••  ·  ••••  ·  {:04}",
                (offer.reward_credits.round() as i64).clamp(0, 9999)
            )
        } else {
            "PIKPAM  ·  REWARD  ·  ••••  ·  PASS".to_string()
        };

        // Subtle embossed dark shadow + bright platinum foreground
        ui.painter().text(
            pos2(card_rect.min.x + pad_x + 1.0, num_y + 1.0),
            Align2::LEFT_CENTER,
            &display_number,
            mono_font(14.5),
            Color32::from_black_alpha(150),
        );
        ui.painter().text(
            pos2(card_rect.min.x + pad_x, num_y),
            Align2::LEFT_CENTER,
            &display_number,
            mono_font(14.5),
            if claim_code_opt.is_some() {
                Color32::from_rgb(0xFF, 0xFF, 0xFF)
            } else {
                with_alpha(pal.specular, 200)
            },
        );

        // Inline Copy button right on the embossed code row when claimed!
        if let Some(code) = claim_code_opt {
            let is_copied = copied_code.is_some_and(|(c, t)| c == code && time - *t < 1.8);
            let btn_w = if is_copied { 68.0 } else { 58.0 };
            let copy_r = Rect::from_min_size(
                pos2(card_rect.max.x - pad_x - btn_w, num_y - 11.5),
                vec2(btn_w, 23.0),
            );
            let copy_resp = ui.interact(copy_r, Id::new(("offer_card_copy", &offer.id)), Sense::click());
            if copy_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            ui.painter().rect_filled(
                copy_r,
                CornerRadius::same(7),
                Color32::from_black_alpha(if copy_resp.hovered() { 155 } else { 105 }),
            );
            ui.painter().rect_stroke(
                copy_r,
                CornerRadius::same(7),
                Stroke::new(
                    1.0,
                    with_alpha(
                        if is_copied { ACCENT_GREEN() } else { pal.specular },
                        if copy_resp.hovered() || is_copied { 180 } else { 95 },
                    ),
                ),
                StrokeKind::Inside,
            );
            if is_copied {
                paint_check(ui.painter(), pos2(copy_r.min.x + 12.0, copy_r.center().y), 9.0, ACCENT_GREEN());
                ui.painter().text(
                    pos2(copy_r.min.x + 22.0, copy_r.center().y),
                    Align2::LEFT_CENTER,
                    "Copied",
                    medium_font(10.0),
                    ACCENT_GREEN(),
                );
            } else {
                paint_copy(ui.painter(), pos2(copy_r.min.x + 12.0, copy_r.center().y), 10.0, pal.specular);
                ui.painter().text(
                    pos2(copy_r.min.x + 22.0, copy_r.center().y),
                    Align2::LEFT_CENTER,
                    "Copy",
                    medium_font(10.0),
                    Color32::WHITE,
                );
            }
            if copy_resp.on_hover_text("Copy claim code").clicked() {
                ui.ctx().copy_text(code.to_string());
                act.copied_code = Some(code.to_string());
            }
        }

        // --- BOTTOM CREDIT-CARD FOOTER: CARDHOLDER | VALID THRU | REMAINING ---
        let foot_lbl_y = card_rect.max.y - 42.0;
        let foot_val_y = card_rect.max.y - 26.0;
        let micro_col = with_alpha(pal.specular, 145);
        let val_col = Color32::from_rgb(0xF8, 0xFA, 0xFC);

        // Col 1: CARDHOLDER
        ui.painter().text(
            pos2(card_rect.min.x + pad_x, foot_lbl_y),
            Align2::LEFT_CENTER,
            "CARDHOLDER",
            bold_font(7.8),
            micro_col,
        );
        let holder = if cardholder_name.trim().is_empty() {
            "PIKPAM MEMBER".to_string()
        } else {
            cardholder_name.trim().chars().take(18).collect::<String>().to_ascii_uppercase()
        };
        ui.painter().text(
            pos2(card_rect.min.x + pad_x, foot_val_y),
            Align2::LEFT_CENTER,
            holder,
            bold_font(11.0),
            val_col,
        );

        // Col 2: VALID THRU
        let valid_x = card_rect.min.x + card_w * 0.44;
        let valid_lbl = if offer.claim_state == "upcoming" { "OPENS" } else { "VALID THRU" };
        let valid_val = if offer.claim_state == "upcoming" {
            offer
                .starts_at
                .as_deref()
                .and_then(format_card_valid_thru)
                .unwrap_or_else(|| "SOON".to_string())
        } else {
            offer
                .ends_at
                .as_deref()
                .and_then(format_card_valid_thru)
                .unwrap_or_else(|| "OPEN".to_string())
        };
        ui.painter().text(pos2(valid_x, foot_lbl_y), Align2::LEFT_CENTER, valid_lbl, bold_font(7.8), micro_col);
        ui.painter().text(pos2(valid_x, foot_val_y), Align2::LEFT_CENTER, valid_val, mono_font(11.2), val_col);

        // Col 3 (right-aligned): REMAINING + razor-thin metallic supply bar
        let right_x = card_rect.max.x - pad_x;
        if let (Some(rem), Some(total)) = (offer.remaining, offer.total_limit) {
            if total > 0 {
                let frac = (rem.max(0) as f32 / total as f32).clamp(0.0, 1.0);
                ui.painter().text(
                    pos2(right_x, foot_lbl_y),
                    Align2::RIGHT_CENTER,
                    format!("{rem}/{total} LEFT"),
                    bold_font(8.2),
                    if rem <= 0 { ACCENT_RED() } else { pal.accent },
                );
                let bar_w = 88.0;
                let bar_r = Rect::from_min_size(pos2(right_x - bar_w, foot_val_y - 2.0), vec2(bar_w, 4.0));
                ui.painter().rect_filled(bar_r, CornerRadius::same(2), Color32::from_white_alpha(38));
                if frac > 0.0 {
                    let fill_r = Rect::from_min_size(bar_r.min, vec2(bar_w * frac, 4.0));
                    ui.painter().rect_filled(fill_r, CornerRadius::same(2), pal.accent);
                }
            }
        } else if offer.claim_count > 0 {
            ui.painter().text(pos2(right_x, foot_lbl_y), Align2::RIGHT_CENTER, "ISSUED", bold_font(7.8), micro_col);
            ui.painter().text(
                pos2(right_x, foot_val_y),
                Align2::RIGHT_CENTER,
                format!("{} CLAIMED", offer.claim_count),
                mono_font(10.5),
                val_col,
            );
        }

        let _ = card_resp;

        // 2. Sleek Floating Action Strip Directly Below the Credit Card
        ui.add_space(10.0);
        let has_url = offer
            .cta_url
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"));
        let reward_code_opt = offer
            .my_claim
            .as_ref()
            .and_then(|c| c.reward_code.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty());

        ui.horizontal(|ui| {
            ui.set_width(card_w);
            ui.spacing_mut().item_spacing.x = 8.0;

            if claiming {
                ui.add_enabled(
                    false,
                    egui::Button::new(
                        RichText::new("Claiming reward…")
                            .font(bold_font(12.2))
                            .color(TEXT_MUTED()),
                    )
                    .fill(BG_ELEVATED())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .min_size(vec2(card_w, 38.0)),
                );
            } else if offer.can_claim {
                let cta_w = if has_url.is_some() { (card_w - 102.0).max(160.0) } else { card_w };
                let btn_lbl = if offer.requires_sign_in {
                    "Sign in to claim card".to_string()
                } else if let Some(lbl) = offer.cta_label.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    lbl.to_string()
                } else if offer.reward_credits > 0.0 {
                    format!("Claim +{} Credits", format_offer_credits(offer.reward_credits))
                } else {
                    "Claim Reward".to_string()
                };
                let btn_fill = if !offer.requires_sign_in { pal.accent } else { ACCENT_WHITE_BTN() };
                let btn_ink = if !offer.requires_sign_in {
                    Color32::from_rgb(0x0D, 0x0F, 0x12)
                } else {
                    ACCENT_WHITE_BTN_TEXT()
                };
                let resp = ui.add(
                    egui::Button::new(RichText::new(btn_lbl).font(bold_font(12.5)).color(btn_ink))
                        .fill(btn_fill)
                        .stroke(Stroke::NONE)
                        .corner_radius(CornerRadius::same(12))
                        .min_size(vec2(cta_w, 38.0)),
                );
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if resp.clicked() {
                    if offer.requires_sign_in {
                        act.sign_in = true;
                    } else {
                        act.claim = true;
                    }
                }
            } else if is_claimed {
                // Clean vector-checkmark collected status row (ZERO tofu boxes!)
                let (sr, _) = ui.allocate_exact_size(vec2(20.0, 28.0), Sense::hover());
                ui.painter().circle_filled(sr.center(), 9.0, with_alpha(ACCENT_GREEN(), 34));
                paint_check(ui.painter(), sr.center(), 9.5, ACCENT_GREEN());
                let msg = if let Some(c) = offer.my_claim.as_ref().filter(|c| c.credits_awarded > 0.0) {
                    format!("+{} credits added to your Pikpam balance", format_offer_credits(c.credits_awarded))
                } else {
                    "Added to your Pikpam rewards".to_string()
                };
                ui.label(RichText::new(msg).font(medium_font(11.8)).color(TEXT_SECONDARY()));

                if let Some(rc) = reward_code_opt {
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        let is_copied = copied_code.is_some_and(|(c, t)| c == rc && time - *t < 1.8);
                        let lbl = if is_copied { "Copied code" } else { "Copy reward code" };
                        if outline_button(ui, lbl, 118.0) {
                            ui.ctx().copy_text(rc.to_string());
                            act.copied_code = Some(rc.to_string());
                        }
                    });
                }
            } else {
                let (label, color) = match offer.claim_state.as_str() {
                    "sold_out" => ("All cards claimed", ACCENT_RED()),
                    "upcoming" => ("Dropping soon", ACCENT_BLUE()),
                    "ended" => ("Drop ended", TEXT_MUTED()),
                    _ => ("Unavailable", TEXT_MUTED()),
                };
                paint_status_pill(ui, label, color);
            }

            if let Some(url) = has_url {
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    let (br, bresp) = ui.allocate_exact_size(vec2(92.0, 38.0), Sense::click());
                    ui.painter().rect_filled(br, CornerRadius::same(12), BG_ELEVATED());
                    ui.painter().rect_stroke(
                        br,
                        CornerRadius::same(12),
                        Stroke::new(1.0, BORDER_SUBTLE()),
                        StrokeKind::Inside,
                    );
                    if bresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().text(
                        pos2(br.center().x - 8.0, br.center().y),
                        Align2::CENTER_CENTER,
                        "Details",
                        medium_font(11.5),
                        TEXT_PRIMARY(),
                    );
                    paint_external_link(
                        ui.painter(),
                        pos2(br.max.x - 16.0, br.center().y),
                        10.0,
                        TEXT_MUTED(),
                    );
                    if bresp.clicked() {
                        act.open_url = Some(url.to_string());
                    }
                });
            }
        });

        if let Some(terms) = offer
            .terms
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            ui.add_space(6.0);
            ui.add(
                egui::Label::new(
                    RichText::new(format!("Terms: {terms}"))
                        .font(regular_font(10.5))
                        .color(TEXT_FAINT()),
                )
                .wrap(),
            );
        }
    });

    act
}

pub fn show_offers_view(
    ctx: &egui::Context,
    state: &mut OffersState,
    signed_in: bool,
    credits_label: &str,
    cardholder_name: &str,
    time: f64,
) -> OffersAction {
    let mut action = OffersAction::default();
    let gold = Color32::from_rgb(0xF5, 0xC4, 0x51);
    let emerald = ACCENT_GREEN();
    let claimable_count = state.offers.iter().filter(|o| o.can_claim && !o.claimed_by_me).count();
    let claimed_count = state
        .offers
        .iter()
        .filter(|o| o.claimed_by_me || o.claim_state == "claimed")
        .count();

    show_curved_workspace_panel(ctx, egui::Margin::same(24), |ui| {
        let avail_w = ui.available_width();
        let content_w = avail_w.clamp(380.0, 1080.0);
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

                        // Clean Editorial Header (no muddy box)
                        ui.horizontal(|ui| {
                            let (logo_r, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                            paint_pikpam_logo(ctx, ui.painter(), logo_r);
                            ui.add_space(6.0);
                            ui.vertical(|ui| {
                                ui.spacing_mut().item_spacing.y = 2.0;
                                ui.label(
                                    RichText::new("Pikpam Cards & Rewards")
                                        .font(bold_font(22.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.label(
                                    RichText::new("Collect metallic bonus credit cards and exclusive Pikpam drops.")
                                        .font(regular_font(12.0))
                                        .color(TEXT_MUTED()),
                                );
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
                                .min_size(vec2(84.0, 32.0));
                                if ui.add_enabled(!state.loading, refresh_btn).clicked() {
                                    action.refresh = true;
                                }
                                if outline_button(ui, "Link phone", 90.0) {
                                    action.open_mobile = true;
                                }
                                if signed_in {
                                    egui::Frame::NONE
                                        .fill(with_alpha(emerald, if is_light_mode() { 20 } else { 18 }))
                                        .stroke(Stroke::new(1.0, with_alpha(emerald, 90)))
                                        .corner_radius(CornerRadius::same(10))
                                        .inner_margin(egui::Margin::symmetric(12, 6))
                                        .show(ui, |ui| {
                                            ui.horizontal(|ui| {
                                                ui.label(
                                                    RichText::new(credits_label.trim())
                                                        .font(bold_font(12.5))
                                                        .color(emerald),
                                                );
                                                ui.label(
                                                    RichText::new("Balance")
                                                        .font(regular_font(10.8))
                                                        .color(TEXT_MUTED()),
                                                );
                                            });
                                        });
                                }
                            });
                        });

                        ui.add_space(14.0);

                        // Status counts + Interactive Credit Card Theme Switcher
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 8.0;
                            if claimable_count > 0 {
                                paint_status_pill(
                                    ui,
                                    &format!(
                                        "{claimable_count} {} ready",
                                        if claimable_count == 1 { "card" } else { "cards" }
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

                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                ui.spacing_mut().item_spacing.x = 6.0;
                                for theme in OfferCardTheme::ALL.iter().rev().copied() {
                                    let sel = state.card_theme == theme;
                                    let sw = theme.swatch();
                                    let lbl_g = ui.painter().layout_no_wrap(
                                        theme.label().to_string(),
                                        if sel { medium_font(10.8) } else { regular_font(10.8) },
                                        if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                    let pw = lbl_g.rect.width() + 26.0;
                                    let (pr, presp) = ui.allocate_exact_size(vec2(pw, 26.0), Sense::click());
                                    if presp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    ui.painter().rect_filled(
                                        pr,
                                        CornerRadius::same(13),
                                        if sel { BG_ELEVATED() } else { Color32::TRANSPARENT },
                                    );
                                    ui.painter().rect_stroke(
                                        pr,
                                        CornerRadius::same(13),
                                        Stroke::new(
                                            1.0,
                                            if sel {
                                                with_alpha(sw, 165)
                                            } else if presp.hovered() {
                                                BORDER_SUBTLE()
                                            } else {
                                                with_alpha(BORDER_SUBTLE(), 110)
                                            },
                                        ),
                                        StrokeKind::Inside,
                                    );
                                    ui.painter().circle_filled(pos2(pr.min.x + 11.0, pr.center().y), 4.2, sw);
                                    ui.painter().galley(
                                        pos2(pr.min.x + 19.0, pr.center().y - lbl_g.rect.height() * 0.5),
                                        lbl_g,
                                        if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                    if presp.clicked() {
                                        state.card_theme = theme;
                                    }
                                }
                                ui.label(
                                    RichText::new("Card finish:")
                                        .font(regular_font(11.0))
                                        .color(TEXT_FAINT()),
                                );
                            });
                        });

                        ui.add_space(16.0);
                        let (sep, _) = ui.allocate_exact_size(vec2(content_w, 1.0), Sense::hover());
                        ui.painter().rect_filled(sep, CornerRadius::ZERO, with_alpha(BORDER_SUBTLE(), 150));
                        ui.add_space(22.0);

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
                            ui.add_space(14.0);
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
                                                RichText::new(format!("Could not refresh offers: {err}"))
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
                                    "Loading cards…",
                                    "Fetching the latest Pikpam reward cards.",
                                    false,
                                ) {
                                    action.refresh = true;
                                }
                            } else if let Some(err) = state.error.as_deref() {
                                if info_card(ui, "Couldn't load offers", err, true) {
                                    action.refresh = true;
                                }
                            } else if state.loaded {
                                if info_card(
                                    ui,
                                    "No reward cards available right now",
                                    "New metallic Pikpam bonus drops will appear here as soon as they go live.",
                                    true,
                                ) {
                                    action.refresh = true;
                                }
                            } else if info_card(
                                ui,
                                "Pikpam Cards & Rewards",
                                "Refresh to load active reward cards from Pikpam.",
                                true,
                            ) {
                                action.refresh = true;
                            }
                        } else {
                            let selected_theme = state.card_theme;
                            let copied_snapshot = state.copied_code.clone();
                            let mut newly_copied: Option<String> = None;
                            let two_cols = content_w >= 920.0 && state.offers.len() >= 2;
                            if two_cols {
                                ui.columns(2, |cols| {
                                    for (idx, offer) in state.offers.iter().enumerate() {
                                        let col = idx % 2;
                                        let claiming = state
                                            .claiming
                                            .get(&offer.id)
                                            .copied()
                                            .unwrap_or(false);
                                        let card = render_credit_card_offer(
                                            &mut cols[col],
                                            offer,
                                            idx,
                                            selected_theme,
                                            cardholder_name,
                                            claiming,
                                            copied_snapshot.as_ref(),
                                            time,
                                        );
                                        if card.claim {
                                            action.claim = Some(offer.id.clone());
                                        }
                                        if card.sign_in {
                                            action.sign_in = true;
                                        }
                                        if let Some(url) = card.open_url {
                                            action.open_url = Some(url);
                                        }
                                        if let Some(code) = card.copied_code {
                                            newly_copied = Some(code);
                                        }
                                        cols[col].add_space(20.0);
                                    }
                                });
                            } else {
                                for (idx, offer) in state.offers.iter().enumerate() {
                                    let claiming = state
                                        .claiming
                                        .get(&offer.id)
                                        .copied()
                                        .unwrap_or(false);
                                    let card = render_credit_card_offer(
                                        ui,
                                        offer,
                                        idx,
                                        selected_theme,
                                        cardholder_name,
                                        claiming,
                                        copied_snapshot.as_ref(),
                                        time,
                                    );
                                    if card.claim {
                                        action.claim = Some(offer.id.clone());
                                    }
                                    if card.sign_in {
                                        action.sign_in = true;
                                    }
                                    if let Some(url) = card.open_url {
                                        action.open_url = Some(url);
                                    }
                                    if let Some(code) = card.copied_code {
                                        newly_copied = Some(code);
                                    }
                                    ui.add_space(20.0);
                                }
                            }
                            if let Some(code) = newly_copied {
                                state.copied_code = Some((code, time));
                            }
                        }

                        ui.add_space(16.0);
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

    #[test]
    fn renders_pikpam_credit_card_offer_with_logo_mascot_and_embossed_code() {
        use crate::models::{PikpamOffer, PikpamOfferClaim};

        let mut st = OffersState::default();
        st.loaded = true;
        st.offers.push(PikpamOffer {
            id: "off-1".into(),
            title: "weekend bonus".into(),
            subtitle: Some("use this to build this weekend".into()),
            badge: Some("limited".into()),
            reward_credits: 250.0,
            ends_at: Some("2027-12-28T00:00:00Z".into()),
            total_limit: Some(250),
            remaining: Some(248),
            claimed_by_me: true,
            claim_state: "claimed".into(),
            my_claim: Some(PikpamOfferClaim {
                claim_code: "PKM-9DSX-YHM6".into(),
                credits_awarded: 250.0,
                ..Default::default()
            }),
            ..Default::default()
        });

        assert_eq!(format_card_valid_thru("2027-12-28T00:00:00Z").as_deref(), Some("12/27"));
        assert_eq!(format_embossed_code("PKM-9DSX-YHM6"), "PKM  ·  9DSX  ·  YHM6");

        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut texts = Vec::new();
        for _ in 0..2 {
            let input = egui::RawInput {
                screen_rect: Some(Rect::from_min_size(pos2(0.0, 0.0), vec2(1280.0, 800.0))),
                ..Default::default()
            };
            let out = ctx.run(input, |ctx| {
                show_offers_view(ctx, &mut st, true, "$51.37 USD", "Merishaw", 1.2);
            });
            texts.clear();
            for shape in out.shapes {
                if let egui::Shape::Text(t) = shape.shape {
                    texts.push(t.galley.job.text.clone());
                }
            }
        }
        assert!(texts.iter().any(|t| t == "PIKPAM"));
        assert!(texts.iter().any(|t| t == "PKM  ·  9DSX  ·  YHM6"));
        assert!(texts.iter().any(|t| t == "12/27"));
        assert!(texts.iter().any(|t| t == "MERISHAW"));
        assert!(texts.iter().any(|t| t == "248/250 LEFT"));
        assert!(texts.iter().all(|t| !t.contains('✓')), "must use vector paint_check, never tofu-prone Unicode check");
    }
}
