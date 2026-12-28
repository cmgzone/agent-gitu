use crate::models::{
    PikpamClaimResponse, PikpamMobileLinks, PikpamOffer, PikpamOfferClaim, PikpamOffersResponse,
};
use crate::theme::{
    bold_font, medium_font, mono_font, paint_status_pill, regular_font, show_curved_workspace_panel,
    with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BORDER_HAIRLINE, BORDER_SUBTLE, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use eframe::egui::{
    self, vec2, Align, Align2, Color32, CornerRadius, Layout, RichText, Sense, Stroke,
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

fn claim_strip(ui: &mut egui::Ui, claim: &PikpamOfferClaim) {
    egui::Frame::NONE
        .fill(with_alpha(ACCENT_GREEN(), 14))
        .stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 60)))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(egui::Margin::same(10))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                ui.label(RichText::new("Claim code").font(regular_font(10.5)).color(TEXT_MUTED()));
                ui.label(
                    RichText::new(claim.claim_code.trim())
                        .font(mono_font(12.0))
                        .color(TEXT_PRIMARY()),
                );
                if small_outline_button(ui, "Copy") {
                    ui.ctx().copy_text(claim.claim_code.clone());
                }
            });
            if let Some(code) = claim
                .reward_code
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                ui.add_space(3.0);
                ui.horizontal(|ui| {
                    ui.label(RichText::new("Reward code").font(regular_font(10.5)).color(TEXT_MUTED()));
                    ui.label(RichText::new(code).font(mono_font(12.0)).color(ACCENT_GREEN()));
                    if small_outline_button(ui, "Copy") {
                        ui.ctx().copy_text(code.to_string());
                    }
                });
            }
        });
}

fn render_offer_card(ui: &mut egui::Ui, offer: &PikpamOffer, claiming: bool) -> CardAction {
    let mut act = CardAction::default();
    let card_w = ui.available_width();
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(egui::Margin::same(18))
        .show(ui, |ui| {
            ui.set_width((card_w - 36.0).max(200.0));

            let badge = offer.badge.as_deref().map(str::trim).filter(|s| !s.is_empty());
            let has_reward = offer.reward_credits > 0.0;
            if badge.is_some() || has_reward {
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(6.0, 4.0);
                    if let Some(b) = badge {
                        paint_status_pill(ui, b, ACCENT_AMBER());
                    }
                    if has_reward {
                        paint_status_pill(
                            ui,
                            &format!("+{} credits", format_offer_credits(offer.reward_credits)),
                            ACCENT_GREEN(),
                        );
                    }
                });
                ui.add_space(8.0);
            }

            let title = offer.title.trim();
            ui.add(
                egui::Label::new(
                    RichText::new(if title.is_empty() { "Offer" } else { title })
                        .font(bold_font(17.0))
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
                ui.add_space(2.0);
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
                ui.add_space(8.0);
                ui.add(
                    egui::Label::new(
                        RichText::new(desc)
                            .font(regular_font(12.0))
                            .color(TEXT_SECONDARY()),
                    )
                    .wrap(),
                );
            }

            // Meta line
            let mut meta: Vec<(String, Color32)> = Vec::new();
            if let Some(rem) = offer.remaining {
                let txt = match offer.total_limit {
                    Some(total) => format!("{rem} of {total} left"),
                    None => format!("{rem} left"),
                };
                meta.push((
                    txt,
                    if rem <= 0 { ACCENT_RED() } else { TEXT_MUTED() },
                ));
            } else if offer.claim_count > 0 {
                meta.push((format!("{} claimed", offer.claim_count), TEXT_MUTED()));
            }
            let per_user = offer.per_user_limit_or_default();
            if per_user > 1 {
                meta.push((format!("{per_user} per account"), TEXT_MUTED()));
            }
            if offer.claim_state == "upcoming" {
                if let Some(starts) = offer.starts_at.as_deref().and_then(format_offer_date) {
                    meta.push((format!("Starts {starts}"), ACCENT_BLUE()));
                }
            } else if let Some(ends) = offer.ends_at.as_deref().and_then(format_offer_date) {
                meta.push((format!("Ends {ends}"), TEXT_MUTED()));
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

            if offer.claimed_by_me {
                if let Some(claim) = offer.my_claim.as_ref() {
                    ui.add_space(10.0);
                    claim_strip(ui, claim);
                }
            }

            ui.add_space(12.0);
            let (divider, _) =
                ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
            ui.painter()
                .rect_filled(divider, CornerRadius::ZERO, BORDER_HAIRLINE());
            ui.add_space(10.0);

            ui.horizontal(|ui| {
                let cta_label = offer
                    .cta_label
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Claim offer");
                if claiming {
                    ui.add_enabled(
                        false,
                        egui::Button::new(
                            RichText::new("Claiming…")
                                .font(medium_font(12.0))
                                .color(TEXT_MUTED()),
                        )
                        .fill(BG_ELEVATED())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(148.0, 32.0)),
                    );
                } else if offer.can_claim {
                    if offer.requires_sign_in {
                        if primary_button(ui, "Sign in to claim", 148.0) {
                            act.sign_in = true;
                        }
                    } else if primary_button(ui, cta_label, 148.0) {
                        act.claim = true;
                    }
                } else {
                    let (label, color) = match offer.claim_state.as_str() {
                        "claimed" => ("Claimed", ACCENT_GREEN()),
                        "sold_out" => ("Sold out", ACCENT_AMBER()),
                        "upcoming" => ("Coming soon", ACCENT_BLUE()),
                        "ended" => ("Ended", TEXT_MUTED()),
                        _ => ("Unavailable", TEXT_MUTED()),
                    };
                    paint_status_pill(ui, label, color);
                }
                if let Some(url) = offer
                    .cta_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
                {
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        if outline_button(ui, "Learn more", 96.0) {
                            act.open_url = Some(url.to_string());
                        }
                    });
                }
            });
        });
    act
}

pub fn show_offers_view(
    ctx: &egui::Context,
    state: &OffersState,
    signed_in: bool,
    credits_label: &str,
) -> OffersAction {
    let mut action = OffersAction::default();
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

                        // Header
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.label(
                                    RichText::new("Offers & Claim Cards")
                                        .font(bold_font(22.0))
                                        .color(TEXT_PRIMARY()),
                                );
                                ui.label(
                                    RichText::new(
                                        "Claim bonus credits, promo codes, and rewards posted by the Pikpam team.",
                                    )
                                    .font(regular_font(12.0))
                                    .color(TEXT_MUTED()),
                                );
                            });
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                let label = if state.loading { "Refreshing…" } else { "Refresh" };
                                let refresh_btn = egui::Button::new(
                                    RichText::new(label)
                                        .font(medium_font(11.5))
                                        .color(if state.loading { TEXT_MUTED() } else { TEXT_PRIMARY() }),
                                )
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(92.0, 30.0));
                                if ui.add_enabled(!state.loading, refresh_btn).clicked() {
                                    action.refresh = true;
                                }
                                if outline_button(ui, "Link phone", 92.0) {
                                    action.open_mobile = true;
                                }
                                if signed_in {
                                    let label = format!("Balance: {}", credits_label.trim());
                                    egui::Frame::NONE
                                        .fill(BG_CARD())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .inner_margin(egui::Margin::symmetric(10, 6))
                                        .show(ui, |ui| {
                                            ui.label(
                                                RichText::new(label)
                                                    .font(medium_font(11.5))
                                                    .color(TEXT_SECONDARY()),
                                            );
                                        });
                                }
                            });
                        });
                        ui.add_space(14.0);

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
