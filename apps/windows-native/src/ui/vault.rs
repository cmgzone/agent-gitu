use crate::models::{
    PersonalVaultCustomField, PersonalVaultFields, PersonalVaultItemFull, PersonalVaultItemMeta,
    PersonalVaultListResponse,
};
use crate::theme::{
    bold_font, build_vertical_gradient_rounded_mesh, field_label, medium_font, mono_font,
    paint_modal_backdrop, paint_status_pill, paint_toggle_switch, regular_font,
    styled_multiline_input, styled_text_input, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN,
    ACCENT_PURPLE, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
    BG_HOVER, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED,
    TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{
    paint_close, paint_credit_card, paint_eye, paint_eye_off, paint_file_text, paint_key,
    paint_lock, paint_plus, paint_refresh, paint_search, paint_shield_check, paint_trash,
    paint_user,
};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Margin, Rect, Sense, Stroke,
    StrokeKind,
};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum VaultCategory {
    #[default]
    Login,
    Card,
    Identity,
    Note,
}

impl VaultCategory {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Login => "login",
            Self::Card => "card",
            Self::Identity => "identity",
            Self::Note => "note",
        }
    }

    pub fn from_str(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "card" => Self::Card,
            "identity" => Self::Identity,
            "note" => Self::Note,
            _ => Self::Login,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Login => "Login",
            Self::Card => "Card",
            Self::Identity => "Identity",
            Self::Note => "Secure Note",
        }
    }

    pub fn accent(self) -> Color32 {
        match self {
            Self::Login => ACCENT_BLUE(),
            Self::Card => ACCENT_AMBER(),
            Self::Identity => ACCENT_PURPLE(),
            Self::Note => Color32::from_rgb(0x64, 0x74, 0x8B),
        }
    }
}

#[derive(Debug, Clone)]
pub struct VaultCustomFieldDraft {
    pub key: String,
    pub label: String,
    pub value: String,
    pub secret: bool,
}

#[derive(Debug, Clone, Default)]
pub struct VaultEditorState {
    pub open: bool,
    pub editing_meta: Option<PersonalVaultItemMeta>,
    pub revealed_loaded: bool,
    pub revealing: bool,
    pub saving: bool,
    pub show_secrets: bool,
    pub form_error: Option<String>,

    pub category: VaultCategory,
    pub label: String,
    pub sites_input: String,

    // Login
    pub username: String,
    pub email: String,
    pub password: String,

    // Card
    pub cardholder_name: String,
    pub card_number: String,
    pub exp_month: String,
    pub exp_year: String,
    pub cvv: String,
    pub billing_zip: String,
    pub billing_address: String,

    // Identity
    pub full_name: String,
    pub company: String,
    pub phone: String,
    pub address_line1: String,
    pub address_line2: String,
    pub city: String,
    pub state_region: String,
    pub postal_code: String,
    pub country: String,

    // Shared / Note / Custom
    pub notes: String,
    pub custom_fields: Vec<VaultCustomFieldDraft>,
}

impl VaultEditorState {
    pub fn open_create(&mut self, cat: VaultCategory) {
        *self = Self {
            open: true,
            category: cat,
            ..Default::default()
        };
    }

    pub fn open_edit(&mut self, meta: &PersonalVaultItemMeta) {
        let previews: HashMap<&str, &str> = meta
            .fields
            .iter()
            .filter_map(|f| f.preview.as_deref().map(|p| (f.field.as_str(), p)))
            .collect();
        let get = |k: &str| previews.get(k).copied().unwrap_or("").to_string();
        let cat = VaultCategory::from_str(&meta.category);
        let custom_fields = meta
            .fields
            .iter()
            .filter(|f| f.field.starts_with("custom:"))
            .map(|f| VaultCustomFieldDraft {
                key: f.field[7..].to_string(),
                label: f.label.clone(),
                value: if f.secret {
                    String::new()
                } else {
                    f.preview.clone().unwrap_or_default()
                },
                secret: f.secret,
            })
            .collect();

        *self = Self {
            open: true,
            editing_meta: Some(meta.clone()),
            category: cat,
            label: meta.label.clone(),
            sites_input: meta.sites.join(", "),
            username: get("username"),
            email: get("email"),
            cardholder_name: get("cardholderName"),
            exp_month: get("expMonth"),
            exp_year: get("expYear"),
            billing_zip: get("billingZip"),
            billing_address: get("billingAddress"),
            full_name: get("fullName"),
            phone: get("phone"),
            address_line1: get("addressLine1"),
            address_line2: get("addressLine2"),
            city: get("city"),
            state_region: get("state"),
            postal_code: get("postalCode"),
            country: get("country"),
            company: get("company"),
            notes: if cat == VaultCategory::Note {
                String::new()
            } else {
                get("notes")
            },
            custom_fields,
            ..Default::default()
        };
    }

    pub fn apply_revealed(&mut self, full: &PersonalVaultItemFull) {
        let f = &full.fields;
        self.username = f.username.clone().unwrap_or_default();
        self.email = f.email.clone().unwrap_or_default();
        self.password = f.password.clone().unwrap_or_default();
        self.cardholder_name = f.cardholder_name.clone().unwrap_or_default();
        self.card_number = f.card_number.clone().unwrap_or_default();
        self.exp_month = f.exp_month.clone().unwrap_or_default();
        self.exp_year = f.exp_year.clone().unwrap_or_default();
        self.cvv = f.cvv.clone().unwrap_or_default();
        self.billing_zip = f.billing_zip.clone().unwrap_or_default();
        self.billing_address = f.billing_address.clone().unwrap_or_default();
        self.full_name = f.full_name.clone().unwrap_or_default();
        self.phone = f.phone.clone().unwrap_or_default();
        self.address_line1 = f.address_line1.clone().unwrap_or_default();
        self.address_line2 = f.address_line2.clone().unwrap_or_default();
        self.city = f.city.clone().unwrap_or_default();
        self.state_region = f.state.clone().unwrap_or_default();
        self.postal_code = f.postal_code.clone().unwrap_or_default();
        self.country = f.country.clone().unwrap_or_default();
        self.company = f.company.clone().unwrap_or_default();
        self.notes = f.notes.clone().unwrap_or_default();
        self.custom_fields = f
            .custom_fields
            .clone()
            .unwrap_or_default()
            .into_iter()
            .map(|cf| VaultCustomFieldDraft {
                key: cf.key,
                label: cf.label,
                value: cf.value,
                secret: cf.secret,
            })
            .collect();
        self.revealed_loaded = true;
        self.revealing = false;
        self.show_secrets = true;
    }

    pub fn build_draft_fields(&self) -> PersonalVaultFields {
        let clean_opt = |s: &str| {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        };
        let keep_str = |s: &str| Some(s.to_string());
        let editing = self.editing_meta.is_some();

        let custom: Vec<PersonalVaultCustomField> = self
            .custom_fields
            .iter()
            .enumerate()
            .filter_map(|(idx, cf)| {
                let lbl = cf.label.trim();
                if lbl.is_empty() {
                    return None;
                }
                let raw_key = if cf.key.trim().is_empty() { lbl } else { cf.key.trim() };
                let slug: String = raw_key
                    .to_ascii_lowercase()
                    .chars()
                    .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
                    .collect();
                let key = slug.trim_matches('_').to_string();
                let key = if key.is_empty() {
                    format!("field_{}", idx + 1)
                } else {
                    key
                };
                if cf.value.is_empty() && !(editing && cf.secret) {
                    return None;
                }
                Some(PersonalVaultCustomField {
                    key,
                    label: lbl.to_string(),
                    value: cf.value.clone(),
                    secret: cf.secret,
                })
            })
            .collect();

        let custom_opt = if !custom.is_empty() || editing {
            Some(custom)
        } else {
            None
        };

        match self.category {
            VaultCategory::Login => PersonalVaultFields {
                username: keep_str(&self.username),
                email: keep_str(&self.email),
                password: clean_opt(&self.password),
                notes: keep_str(&self.notes),
                custom_fields: custom_opt,
                ..Default::default()
            },
            VaultCategory::Card => PersonalVaultFields {
                cardholder_name: keep_str(&self.cardholder_name),
                card_number: clean_opt(&self.card_number),
                exp_month: keep_str(&self.exp_month),
                exp_year: keep_str(&self.exp_year),
                cvv: clean_opt(&self.cvv),
                billing_zip: keep_str(&self.billing_zip),
                billing_address: keep_str(&self.billing_address),
                notes: keep_str(&self.notes),
                custom_fields: custom_opt,
                ..Default::default()
            },
            VaultCategory::Identity => PersonalVaultFields {
                full_name: keep_str(&self.full_name),
                company: keep_str(&self.company),
                email: keep_str(&self.email),
                phone: keep_str(&self.phone),
                address_line1: keep_str(&self.address_line1),
                address_line2: keep_str(&self.address_line2),
                city: keep_str(&self.city),
                state: keep_str(&self.state_region),
                postal_code: keep_str(&self.postal_code),
                country: keep_str(&self.country),
                notes: keep_str(&self.notes),
                custom_fields: custom_opt,
                ..Default::default()
            },
            VaultCategory::Note => PersonalVaultFields {
                notes: clean_opt(&self.notes),
                custom_fields: custom_opt,
                ..Default::default()
            },
        }
    }
}

/// Safely merges draft fields with stored decrypted values when editing an item
/// whose full values may not have been revealed, preventing truncation of 80-char
/// previews or accidental erasure of blank secret fields.
pub fn merge_vault_fields(
    editing_meta: &PersonalVaultItemMeta,
    draft: &PersonalVaultFields,
    stored: &PersonalVaultFields,
    revealed_loaded: bool,
) -> PersonalVaultFields {
    if revealed_loaded {
        let mut out = draft.clone();
        if out.password.is_none() {
            out.password = stored.password.clone();
        }
        if out.card_number.is_none() {
            out.card_number = stored.card_number.clone();
        }
        if out.cvv.is_none() {
            out.cvv = stored.cvv.clone();
        }
        return out;
    }

    let previews: HashMap<&str, &str> = editing_meta
        .fields
        .iter()
        .filter_map(|f| f.preview.as_deref().map(|p| (f.field.as_str(), p)))
        .collect();

    let pick = |field_key: &str, d: &Option<String>, s: &Option<String>| -> Option<String> {
        let prev = previews.get(field_key).copied().unwrap_or("");
        match d {
            Some(val) if val == prev => s.clone().or_else(|| Some(val.clone())),
            Some(val) => Some(val.clone()),
            None => s.clone(),
        }
    };

    let merged_custom = draft.custom_fields.as_ref().map(|rows| {
        rows.iter()
            .map(|cf| {
                let ckey = format!("custom:{}", cf.key);
                let prev = previews.get(ckey.as_str()).copied().unwrap_or("");
                let stored_cf = stored
                    .custom_fields
                    .as_ref()
                    .and_then(|arr| arr.iter().find(|x| x.key == cf.key));
                if cf.secret && cf.value.is_empty() {
                    if let Some(sc) = stored_cf {
                        return sc.clone();
                    }
                } else if !cf.secret && cf.value == prev {
                    if let Some(sc) = stored_cf {
                        return sc.clone();
                    }
                }
                cf.clone()
            })
            .collect()
    });

    PersonalVaultFields {
        username: pick("username", &draft.username, &stored.username),
        email: pick("email", &draft.email, &stored.email),
        password: draft.password.clone().or_else(|| stored.password.clone()),
        cardholder_name: pick("cardholderName", &draft.cardholder_name, &stored.cardholder_name),
        card_number: draft.card_number.clone().or_else(|| stored.card_number.clone()),
        exp_month: pick("expMonth", &draft.exp_month, &stored.exp_month),
        exp_year: pick("expYear", &draft.exp_year, &stored.exp_year),
        cvv: draft.cvv.clone().or_else(|| stored.cvv.clone()),
        billing_zip: pick("billingZip", &draft.billing_zip, &stored.billing_zip),
        billing_address: pick("billingAddress", &draft.billing_address, &stored.billing_address),
        full_name: pick("fullName", &draft.full_name, &stored.full_name),
        phone: pick("phone", &draft.phone, &stored.phone),
        address_line1: pick("addressLine1", &draft.address_line1, &stored.address_line1),
        address_line2: pick("addressLine2", &draft.address_line2, &stored.address_line2),
        city: pick("city", &draft.city, &stored.city),
        state: pick("state", &draft.state, &stored.state),
        postal_code: pick("postalCode", &draft.postal_code, &stored.postal_code),
        country: pick("country", &draft.country, &stored.country),
        company: pick("company", &draft.company, &stored.company),
        notes: pick("notes", &draft.notes, &stored.notes),
        custom_fields: merged_custom.or_else(|| stored.custom_fields.clone()),
    }
}

#[derive(Debug, Clone)]
pub struct VaultSaveRequest {
    pub editing_meta: Option<PersonalVaultItemMeta>,
    pub category: String,
    pub label: String,
    pub sites: Vec<String>,
    pub draft_fields: PersonalVaultFields,
    pub revealed_loaded: bool,
}

#[derive(Debug)]
pub struct VaultViewState {
    pub category_filter: String,
    pub search_query: String,
    pub editor: VaultEditorState,
    pub deleting_item: Option<PersonalVaultItemMeta>,
    pub deleting_busy: bool,
}

impl Default for VaultViewState {
    fn default() -> Self {
        Self {
            category_filter: "all".to_string(),
            search_query: String::new(),
            editor: VaultEditorState::default(),
            deleting_item: None,
            deleting_busy: false,
        }
    }
}

#[derive(Debug, Default)]
pub struct VaultAction {
    pub refresh: bool,
    pub save_policy: Option<(bool, bool, bool)>,
    pub reveal_item: Option<String>,
    pub save_item: Option<VaultSaveRequest>,
    pub delete_item: Option<String>,
    pub fetch_logo_urls: Vec<String>,
}

pub fn detect_card_brand(raw: &str) -> &'static str {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return "Card";
    }
    if digits.starts_with('4') {
        return "Visa";
    }
    if digits.len() >= 2 {
        let p2: u32 = digits[..2].parse().unwrap_or(0);
        if (51..=55).contains(&p2) {
            return "Mastercard";
        }
        if p2 == 34 || p2 == 37 {
            return "Amex";
        }
        if p2 == 65 {
            return "Discover";
        }
        if p2 == 35 {
            return "JCB";
        }
    }
    if digits.starts_with("6011") {
        return "Discover";
    }
    if digits.len() >= 4 {
        let p4: u32 = digits[..4].parse().unwrap_or(0);
        if (2221..=2720).contains(&p4) {
            return "Mastercard";
        }
    }
    "Card"
}

pub fn format_masked_card_display(
    raw_number: &str,
    show_secrets: bool,
    fallback_last4: Option<&str>,
) -> String {
    let digits: String = raw_number.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        if let Some(last4) = fallback_last4.filter(|s| !s.is_empty()) {
            return format!("••••  ••••  ••••  {last4}");
        }
        return "••••  ••••  ••••  ••••".to_string();
    }
    if show_secrets {
        digits
            .as_bytes()
            .chunks(4)
            .map(|c| std::str::from_utf8(c).unwrap_or(""))
            .collect::<Vec<_>>()
            .join("  ")
    } else {
        let tail = if digits.len() >= 4 {
            &digits[digits.len() - 4..]
        } else {
            &digits
        };
        format!("••••  ••••  ••••  {tail}")
    }
}

fn paint_category_icon(painter: &egui::Painter, cat: VaultCategory, center: egui::Pos2, size: f32, col: Color32) {
    match cat {
        VaultCategory::Login => paint_key(painter, center, size, col),
        VaultCategory::Card => paint_credit_card(painter, center, size, col),
        VaultCategory::Identity => paint_user(painter, center, size, col),
        VaultCategory::Note => paint_file_text(painter, center, size, col),
    }
}

pub fn show_vault_section(
    ui: &mut egui::Ui,
    ctx: &egui::Context,
    state: &mut VaultViewState,
    vault: Option<&PersonalVaultListResponse>,
    app_logos: &mut AppLogoCache,
) -> VaultAction {
    let mut action = VaultAction::default();

    // Hero Header
    let autofill_on = vault.is_some_and(|v| v.policy.agent_access_enabled);
    ui.horizontal(|ui| {
        let (badge_r, _) = ui.allocate_exact_size(vec2(40.0, 40.0), Sense::hover());
        ui.painter().rect_filled(badge_r, CornerRadius::same(11), with_alpha(ACCENT_BLUE(), 30));
        ui.painter().rect_stroke(badge_r, CornerRadius::same(11), Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 82)), StrokeKind::Inside);
        paint_lock(ui.painter(), badge_r.center(), 18.0, Color32::from_rgb(0x93, 0xB4, 0xFF));

        ui.add_space(6.0);
        ui.vertical(|ui| {
            ui.spacing_mut().item_spacing.y = 3.0;
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new("Personal Vault").font(bold_font(21.0)).color(TEXT_PRIMARY()));
                if vault.is_some() {
                    paint_status_pill(
                        ui,
                        if autofill_on { "Blind autofill on" } else { "Autofill paused" },
                        if autofill_on { ACCENT_GREEN() } else { TEXT_MUTED() },
                    );
                }
                egui::Frame::NONE
                    .fill(BG_ELEVATED())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(Margin::symmetric(7, 2))
                    .show(ui, |ui| {
                        ui.label(egui::RichText::new("AES-256-GCM").font(mono_font(9.5)).color(TEXT_MUTED()));
                    });
            });
            ui.label(
                egui::RichText::new("Store passwords, cards, and identities encrypted. Agents blind-fill forms without ever seeing your secrets.")
                    .font(regular_font(12.0))
                    .color(TEXT_MUTED()),
            );
        });

        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            let (ar, _) = ui.allocate_exact_size(vec2(106.0, 32.0), Sense::empty());
            let aresp = ui.interact(ar, Id::new("vault_add_item_btn"), Sense::click());
            ui.painter().rect_filled(
                ar,
                CornerRadius::same(8),
                if aresp.hovered() { Color32::from_rgb(0xE4, 0xE4, 0xEA) } else { ACCENT_WHITE_BTN() },
            );
            paint_plus(ui.painter(), pos2(ar.min.x + 15.0, ar.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
            ui.painter().text(pos2(ar.min.x + 28.0, ar.center().y), Align2::LEFT_CENTER, "Add item", medium_font(12.0), ACCENT_WHITE_BTN_TEXT());
            if aresp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if aresp.clicked() {
                state.editor.open_create(VaultCategory::Login);
            }

            ui.add_space(6.0);

            let (rr, _) = ui.allocate_exact_size(vec2(86.0, 32.0), Sense::empty());
            let rresp = ui.interact(rr, Id::new("vault_refresh_btn"), Sense::click());
            ui.painter().rect_filled(rr, CornerRadius::same(8), if rresp.hovered() { BG_HOVER() } else { BG_CARD() });
            ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, if rresp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
            paint_refresh(ui.painter(), pos2(rr.min.x + 15.0, rr.center().y), 12.0, TEXT_SECONDARY());
            ui.painter().text(pos2(rr.min.x + 28.0, rr.center().y), Align2::LEFT_CENTER, "Refresh", medium_font(12.0), TEXT_PRIMARY());
            if rresp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if rresp.clicked() {
                action.refresh = true;
            }
        });
    });

    ui.add_space(16.0);

    let Some(data) = vault else {
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(12))
            .inner_margin(Margin::same(24))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                ui.label(
                    egui::RichText::new("Connect to a workspace server to view your encrypted Personal Vault.")
                        .font(regular_font(12.5))
                        .color(TEXT_MUTED()),
                );
            });
        return action;
    };

    // Category summary strip (interactive filter cards)
    let count_of = |cat: &str| data.items.iter().filter(|i| i.category.eq_ignore_ascii_case(cat)).count();
    let cats = [
        ("login", "Logins", VaultCategory::Login, count_of("login")),
        ("card", "Cards", VaultCategory::Card, count_of("card")),
        ("identity", "Identity", VaultCategory::Identity, count_of("identity")),
        ("note", "Secure Notes", VaultCategory::Note, count_of("note")),
    ];
    let avail_w = ui.available_width();
    let gap = 10.0_f32;
    let cw = (avail_w - gap * 3.0) / 4.0;
    let ch = 66.0_f32;
    let (strip_r, _) = ui.allocate_exact_size(vec2(avail_w, ch), Sense::empty());
    for (idx, (key, title, cat_enum, cnt)) in cats.iter().enumerate() {
        let cr = Rect::from_min_size(pos2(strip_r.min.x + idx as f32 * (cw + gap), strip_r.min.y), vec2(cw, ch));
        let selected = state.category_filter == *key;
        let resp = ui.interact(cr, Id::new(("vault_sum_cat", *key)), Sense::click());
        let accent = cat_enum.accent();
        ui.painter().rect_filled(
            cr,
            CornerRadius::same(11),
            if selected {
                with_alpha(accent, 22)
            } else if resp.hovered() {
                BG_ELEVATED()
            } else {
                BG_CARD()
            },
        );
        ui.painter().rect_stroke(
            cr,
            CornerRadius::same(11),
            Stroke::new(1.0, if selected { with_alpha(accent, 110) } else if resp.hovered() { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
            StrokeKind::Inside,
        );
        let ir = Rect::from_center_size(pos2(cr.min.x + 28.0, cr.center().y), vec2(32.0, 32.0));
        ui.painter().rect_filled(ir, CornerRadius::same(8), with_alpha(accent, 28));
        paint_category_icon(ui.painter(), *cat_enum, ir.center(), 15.0, accent);

        ui.painter().text(pos2(ir.max.x + 12.0, cr.center().y - 9.0), Align2::LEFT_CENTER, cnt.to_string(), bold_font(16.0), TEXT_PRIMARY());
        ui.painter().text(pos2(ir.max.x + 12.0, cr.center().y + 10.0), Align2::LEFT_CENTER, *title, regular_font(11.0), TEXT_MUTED());
        if resp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if resp.clicked() {
            state.category_filter = if selected { "all".to_string() } else { (*key).to_string() };
        }
    }

    ui.add_space(16.0);

    // Blind Agent Autofill Controls card
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(18))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.horizontal(|ui| {
                let (sr, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                paint_shield_check(ui.painter(), sr.center(), 16.0, ACCENT_GREEN());
                ui.label(egui::RichText::new("Blind Agent Autofill Controls").font(bold_font(14.0)).color(TEXT_PRIMARY()));
            });
            ui.add_space(12.0);

            let mut acc = data.policy.agent_access_enabled;
            let mut block_http = data.policy.block_insecure_http;
            let mut enforce_site = data.policy.enforce_site_match;
            let mut changed = false;

            changed |= policy_switch_row(
                ui,
                "Allow agents to blind-fill from Vault",
                "Agents see item names and field labels only; secrets are injected directly into browser inputs and redacted from outputs.",
                &mut acc,
                "vault_pol_access",
            );
            policy_divider(ui);
            changed |= policy_switch_row(
                ui,
                "Require HTTPS for secrets",
                "Block pasting passwords, card numbers, or CVVs on unencrypted http:// pages (localhost remains allowed).",
                &mut block_http,
                "vault_pol_http",
            );
            policy_divider(ui);
            changed |= policy_switch_row(
                ui,
                "Restrict items to saved websites",
                "Items with listed websites can only be pasted on matching domains; leave sites empty to allow any site.",
                &mut enforce_site,
                "vault_pol_site",
            );

            if changed {
                action.save_policy = Some((acc, enforce_site, block_http));
            }
        });

    ui.add_space(16.0);

    // Filter pills & search bar
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
        let filters = [
            ("all", format!("All ({})", data.items.len())),
            ("login", "Logins".to_string()),
            ("card", "Cards".to_string()),
            ("identity", "Identity".to_string()),
            ("note", "Notes".to_string()),
        ];
        for (key, lbl) in filters {
            let active = state.category_filter == key;
            if ui
                .add(
                    egui::Button::new(
                        egui::RichText::new(lbl)
                            .font(if active { medium_font(11.5) } else { regular_font(11.5) })
                            .color(if active { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                    )
                    .fill(if active { ACCENT_WHITE_BTN() } else { BG_CARD() })
                    .stroke(Stroke::new(1.0, if active { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                    .corner_radius(CornerRadius::same(8))
                    .min_size(vec2(64.0, 30.0)),
                )
                .clicked()
            {
                state.category_filter = key.to_string();
            }
        }

        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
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
                        ui.add(
                            egui::TextEdit::singleline(&mut state.search_query)
                                .frame(false)
                                .font(regular_font(12.0))
                                .text_color(TEXT_PRIMARY())
                                .hint_text(egui::RichText::new("Search label, email, or site…").color(TEXT_FAINT()))
                                .desired_width(196.0),
                        );
                        if !state.search_query.is_empty() {
                            let (cr, cresp) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::click());
                            paint_close(ui.painter(), cr.center(), 10.0, if cresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                            if cresp.clicked() {
                                state.search_query.clear();
                            }
                        }
                    });
                });
        });
    });

    ui.add_space(12.0);

    // Filtered items list card
    let q = state.search_query.trim().to_ascii_lowercase();
    let filtered: Vec<&PersonalVaultItemMeta> = data
        .items
        .iter()
        .filter(|it| {
            if state.category_filter != "all" && !it.category.eq_ignore_ascii_case(&state.category_filter) {
                return false;
            }
            if q.is_empty() {
                return true;
            }
            it.label.to_ascii_lowercase().contains(&q)
                || it.summary.to_ascii_lowercase().contains(&q)
                || it.sites.iter().any(|s| s.to_ascii_lowercase().contains(&q))
        })
        .collect();

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(if filtered.is_empty() { 30 } else { 6 }))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            if filtered.is_empty() {
                ui.vertical_centered(|ui| {
                    let (ir, _) = ui.allocate_exact_size(vec2(48.0, 48.0), Sense::hover());
                    ui.painter().rect_filled(ir, CornerRadius::same(14), with_alpha(ACCENT_BLUE(), 24));
                    ui.painter().rect_stroke(ir, CornerRadius::same(14), Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 64)), StrokeKind::Inside);
                    paint_lock(ui.painter(), ir.center(), 22.0, Color32::from_rgb(0x93, 0xB4, 0xFF));
                    ui.add_space(12.0);
                    ui.label(
                        egui::RichText::new(if data.items.is_empty() {
                            "Your Personal Vault is empty"
                        } else {
                            "No matching vault entries"
                        })
                        .font(bold_font(15.5))
                        .color(TEXT_PRIMARY()),
                    );
                    ui.add_space(4.0);
                    ui.label(
                        egui::RichText::new(if data.items.is_empty() {
                            "Add a website login, payment card, or billing identity so your agent can paste it securely whenever you ask."
                        } else {
                            "Try clearing your search or switching category filters."
                        })
                        .font(regular_font(12.0))
                        .color(TEXT_MUTED()),
                    );
                    if data.items.is_empty() {
                        ui.add_space(16.0);
                        ui.horizontal(|ui| {
                            let offset = ((ui.available_width() - 344.0) * 0.5).max(0.0);
                            ui.add_space(offset);
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+ Add login").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(106.0, 32.0)),
                                )
                                .clicked()
                            {
                                state.editor.open_create(VaultCategory::Login);
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+ Add card").font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(106.0, 32.0)),
                                )
                                .clicked()
                            {
                                state.editor.open_create(VaultCategory::Card);
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("+ Add identity").font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(8))
                                        .min_size(vec2(116.0, 32.0)),
                                )
                                .clicked()
                            {
                                state.editor.open_create(VaultCategory::Identity);
                            }
                        });
                    }
                });
            } else {
                for (idx, item) in filtered.iter().enumerate() {
                    if idx > 0 {
                        let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                        ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                    }
                    render_vault_item_row(ui, item, state, app_logos, &mut action);
                }
            }
        });

    // Modals
    show_vault_editor_modal(ctx, state, &mut action);
    show_vault_delete_modal(ctx, state, &mut action);

    action
}

fn policy_switch_row(
    ui: &mut egui::Ui,
    title: &str,
    desc: &str,
    value: &mut bool,
    id_salt: &'static str,
) -> bool {
    let before = *value;
    ui.horizontal(|ui| {
        let text_w = (ui.available_width() - 56.0).max(180.0);
        ui.vertical(|ui| {
            ui.set_max_width(text_w);
            ui.spacing_mut().item_spacing.y = 2.0;
            ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
            ui.label(egui::RichText::new(desc).font(regular_font(11.0)).color(TEXT_MUTED()));
        });
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            paint_toggle_switch(ui, value, id_salt);
        });
    });
    *value != before
}

fn policy_divider(ui: &mut egui::Ui) {
    ui.add_space(10.0);
    let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
    ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
    ui.add_space(10.0);
}

fn render_vault_item_row(
    ui: &mut egui::Ui,
    item: &PersonalVaultItemMeta,
    state: &mut VaultViewState,
    app_logos: &mut AppLogoCache,
    action: &mut VaultAction,
) {
    let cat = VaultCategory::from_str(&item.category);
    let full_w = ui.available_width();
    let (rr, _) = ui.allocate_exact_size(vec2(full_w, 60.0), Sense::empty());
    let hovered = ui.rect_contains_pointer(rr);
    if hovered {
        ui.painter().rect_filled(rr, CornerRadius::same(9), crate::theme::hover_tint());
    }

    // Icon or real site favicon
    let icon_r = Rect::from_center_size(pos2(rr.min.x + 30.0, rr.center().y), vec2(36.0, 36.0));
    if let Some(first_site) = item.sites.first() {
        app_logos.paint_logo_tile(
            ui.painter(),
            icon_r,
            &item.label,
            "",
            None,
            Some(first_site),
            &mut action.fetch_logo_urls,
        );
    } else {
        let accent = cat.accent();
        ui.painter().rect_filled(icon_r, CornerRadius::same(9), with_alpha(accent, 28));
        ui.painter().rect_stroke(icon_r, CornerRadius::same(9), Stroke::new(1.0, with_alpha(accent, 70)), StrokeKind::Inside);
        paint_category_icon(ui.painter(), cat, icon_r.center(), 16.0, accent);
    }

    // Text block (clickable area opens editor)
    let text_area = Rect::from_min_max(pos2(icon_r.max.x + 12.0, rr.min.y), pos2(rr.max.x - 190.0, rr.max.y));
    let row_resp = ui.interact(text_area, Id::new(("vault_row_open", &item.id)), Sense::click());
    if row_resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().text(pos2(text_area.min.x, rr.center().y - 9.0), Align2::LEFT_CENTER, &item.label, bold_font(13.0), TEXT_PRIMARY());
    let summary = if item.summary.trim().is_empty() {
        cat.label().to_string()
    } else {
        item.summary.clone()
    };
    ui.painter().text(pos2(text_area.min.x, rr.center().y + 10.0), Align2::LEFT_CENTER, summary, regular_font(11.5), TEXT_MUTED());
    if row_resp.clicked() {
        state.editor.open_edit(item);
    }

    // Category pill badge
    let badge_w = if cat == VaultCategory::Note { 82.0 } else { 58.0 };
    let badge_r = Rect::from_min_size(pos2(rr.max.x - 110.0 - badge_w, rr.center().y - 10.0), vec2(badge_w, 20.0));
    ui.painter().rect_filled(badge_r, CornerRadius::same(8), BG_ELEVATED());
    ui.painter().rect_stroke(badge_r, CornerRadius::same(8), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
    ui.painter().text(badge_r.center(), Align2::CENTER_CENTER, cat.label(), medium_font(10.0), TEXT_SECONDARY());

    // Edit button
    let edit_r = Rect::from_min_size(pos2(rr.max.x - 94.0, rr.center().y - 14.0), vec2(50.0, 28.0));
    let eresp = ui.interact(edit_r, Id::new(("vault_row_edit", &item.id)), Sense::click());
    ui.painter().rect_filled(edit_r, CornerRadius::same(7), if eresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
    ui.painter().rect_stroke(edit_r, CornerRadius::same(7), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
    ui.painter().text(edit_r.center(), Align2::CENTER_CENTER, "Edit", medium_font(11.0), TEXT_PRIMARY());
    if eresp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    if eresp.clicked() {
        state.editor.open_edit(item);
    }

    // Delete icon button
    let del_r = Rect::from_min_size(pos2(rr.max.x - 38.0, rr.center().y - 14.0), vec2(28.0, 28.0));
    let dresp = ui.interact(del_r, Id::new(("vault_row_del", &item.id)), Sense::click()).on_hover_text("Delete item");
    ui.painter().rect_filled(del_r, CornerRadius::same(7), if dresp.hovered() { with_alpha(ACCENT_RED(), 34) } else { BG_ELEVATED() });
    ui.painter().rect_stroke(del_r, CornerRadius::same(7), Stroke::new(1.0, if dresp.hovered() { with_alpha(ACCENT_RED(), 110) } else { BORDER_SUBTLE() }), StrokeKind::Inside);
    paint_trash(ui.painter(), del_r.center(), 12.5, if dresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
    if dresp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    if dresp.clicked() {
        state.deleting_item = Some(item.clone());
    }
}

fn show_vault_editor_modal(
    ctx: &egui::Context,
    state: &mut VaultViewState,
    action: &mut VaultAction,
) {
    if !state.editor.open {
        return;
    }
    let dismiss = paint_modal_backdrop(ctx, "vault_editor_backdrop");
    if dismiss && !state.editor.saving {
        state.editor.open = false;
        return;
    }

    let is_editing = state.editor.editing_meta.is_some();
    let modal_w = 576.0_f32;

    egui::Window::new("vault_editor_modal")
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
            ui.set_width(modal_w);

            // Header
            let (hr, _) = ui.allocate_exact_size(vec2(modal_w, 60.0), Sense::hover());
            ui.painter().line_segment(
                [pos2(hr.min.x, hr.max.y), pos2(hr.max.x, hr.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            let mut h_ui = ui.new_child(egui::UiBuilder::new().max_rect(hr.shrink2(vec2(22.0, 12.0))));
            h_ui.horizontal_centered(|ui| {
                let accent = state.editor.category.accent();
                let (ir, _) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::hover());
                ui.painter().rect_filled(ir, CornerRadius::same(9), with_alpha(accent, 30));
                ui.painter().rect_stroke(ir, CornerRadius::same(9), Stroke::new(1.0, with_alpha(accent, 80)), StrokeKind::Inside);
                paint_category_icon(ui.painter(), state.editor.category, ir.center(), 15.0, accent);
                ui.add_space(6.0);
                let title = if let Some(ref m) = state.editor.editing_meta {
                    format!("Edit {}", m.label)
                } else {
                    "Add to Personal Vault".to_string()
                };
                ui.label(egui::RichText::new(title).font(bold_font(16.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (cr, cresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(7), BG_HOVER());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), cr.center(), 12.0, TEXT_MUTED());
                    if cresp.clicked() && !state.editor.saving {
                        state.editor.open = false;
                    }
                });
            });

            // Scrollable form body
            egui::ScrollArea::vertical()
                .id_salt("vault_editor_scroll")
                .max_height(490.0)
                .show(ui, |ui| {
                    egui::Frame::NONE
                        .inner_margin(Margin::symmetric(22, 18))
                        .show(ui, |ui| {
                            let inner_w = modal_w - 44.0;
                            ui.set_width(inner_w);

                            if let Some(err) = state.editor.form_error.clone() {
                                egui::Frame::NONE
                                    .fill(with_alpha(ACCENT_RED(), 22))
                                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 80)))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(Margin::symmetric(12, 8))
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        ui.label(egui::RichText::new(err).font(regular_font(12.0)).color(ACCENT_RED()));
                                    });
                                ui.add_space(12.0);
                            }

                            // Category picker (create) or badge + reveal/mask controls (edit)
                            if !is_editing {
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(9))
                                    .inner_margin(Margin::same(3))
                                    .show(ui, |ui| {
                                        let seg_w = (inner_w - 18.0) / 4.0;
                                        ui.horizontal(|ui| {
                                            ui.spacing_mut().item_spacing.x = 4.0;
                                            for cat in [
                                                VaultCategory::Login,
                                                VaultCategory::Card,
                                                VaultCategory::Identity,
                                                VaultCategory::Note,
                                            ] {
                                                let active = state.editor.category == cat;
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new(cat.label())
                                                                .font(if active { medium_font(11.5) } else { regular_font(11.5) })
                                                                .color(if active { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                                                        )
                                                        .fill(if active { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                                        .stroke(if active { Stroke::new(1.0, BORDER_SUBTLE()) } else { Stroke::NONE })
                                                        .corner_radius(CornerRadius::same(7))
                                                        .min_size(vec2(seg_w, 28.0)),
                                                    )
                                                    .clicked()
                                                {
                                                    state.editor.category = cat;
                                                }
                                            }
                                        });
                                    });
                            } else if let Some(ref meta) = state.editor.editing_meta.clone() {
                                ui.horizontal(|ui| {
                                    paint_status_pill(ui, state.editor.category.label(), state.editor.category.accent());
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if !state.editor.revealed_loaded {
                                            if ui
                                                .add_enabled(
                                                    !state.editor.revealing,
                                                    egui::Button::new(
                                                        egui::RichText::new(if state.editor.revealing {
                                                            "Decrypting…"
                                                        } else {
                                                            "Reveal saved values"
                                                        })
                                                        .font(medium_font(11.5))
                                                        .color(TEXT_PRIMARY()),
                                                    )
                                                    .fill(BG_ELEVATED())
                                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                    .corner_radius(CornerRadius::same(7))
                                                    .min_size(vec2(138.0, 28.0)),
                                                )
                                                .clicked()
                                            {
                                                state.editor.revealing = true;
                                                state.editor.form_error = None;
                                                action.reveal_item = Some(meta.id.clone());
                                            }
                                        } else if ui
                                            .add(
                                                egui::Button::new(
                                                    egui::RichText::new(if state.editor.show_secrets {
                                                        "Mask secrets"
                                                    } else {
                                                        "Show secrets"
                                                    })
                                                    .font(medium_font(11.5))
                                                    .color(TEXT_SECONDARY()),
                                                )
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7))
                                                .min_size(vec2(108.0, 28.0)),
                                            )
                                            .clicked()
                                        {
                                            state.editor.show_secrets = !state.editor.show_secrets;
                                        }
                                    });
                                });
                            }

                            ui.add_space(14.0);

                            // Live Credit Card Visual Preview
                            if state.editor.category == VaultCategory::Card {
                                render_live_card_preview(ui, &state.editor);
                                ui.add_space(14.0);
                            }

                            // Common fields
                            let label_hint = match state.editor.category {
                                VaultCategory::Card => "Personal Visa",
                                VaultCategory::Identity => "Home Shipping Address",
                                VaultCategory::Note => "Recovery Codes",
                                VaultCategory::Login => "GitHub Account",
                            };
                            field_label(ui, "Label", true, None);
                            ui.add_space(4.0);
                            styled_text_input(ui, &mut state.editor.label, label_hint, false, inner_w);

                            ui.add_space(12.0);
                            field_label(
                                ui,
                                "Websites / domains",
                                false,
                                Some("Comma-separated. Leave empty so agents can fill on any site."),
                            );
                            ui.add_space(4.0);
                            styled_text_input(ui, &mut state.editor.sites_input, "github.com, stripe.com", false, inner_w);

                            ui.add_space(14.0);

                            // Category-specific forms
                            match state.editor.category {
                                VaultCategory::Login => {
                                    ui.columns(2, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Username", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.username, "octocat", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Email", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.email, "you@company.com", false, ui.available_width());
                                        });
                                    });
                                    ui.add_space(12.0);
                                    field_label(ui, "Password", true, None);
                                    ui.add_space(4.0);
                                    secret_input_row(
                                        ui,
                                        &mut state.editor.password,
                                        if is_editing && !state.editor.revealed_loaded {
                                            "Leave blank to keep saved password"
                                        } else {
                                            "Enter password"
                                        },
                                        &mut state.editor.show_secrets,
                                    );
                                }
                                VaultCategory::Card => {
                                    field_label(ui, "Cardholder name", true, None);
                                    ui.add_space(4.0);
                                    styled_text_input(ui, &mut state.editor.cardholder_name, "Alex Rivera", false, inner_w);
                                    ui.add_space(12.0);

                                    let card_ph = if is_editing && !state.editor.revealed_loaded {
                                        state
                                            .editor
                                            .editing_meta
                                            .as_ref()
                                            .and_then(|m| m.card_last4.as_deref())
                                            .map(|l4| format!("Saved •••• {l4} (leave blank to keep)"))
                                            .unwrap_or_else(|| "Leave blank to keep saved card".to_string())
                                    } else {
                                        "4111 1111 1111 1111".to_string()
                                    };
                                    field_label(ui, "Card number", !is_editing, None);
                                    ui.add_space(4.0);
                                    secret_input_row(
                                        ui,
                                        &mut state.editor.card_number,
                                        &card_ph,
                                        &mut state.editor.show_secrets,
                                    );
                                    ui.add_space(12.0);

                                    ui.columns(3, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Exp month", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.exp_month, "MM", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Exp year", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.exp_year, "YYYY", false, ui.available_width());
                                        });
                                        cols[2].vertical(|ui| {
                                            field_label(ui, "CVV", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(
                                                ui,
                                                &mut state.editor.cvv,
                                                if is_editing && !state.editor.revealed_loaded { "•••" } else { "123" },
                                                !state.editor.show_secrets,
                                                ui.available_width(),
                                            );
                                        });
                                    });
                                    ui.add_space(12.0);
                                    ui.columns(2, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Billing ZIP", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.billing_zip, "94107", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Billing address", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.billing_address, "123 Market St", false, ui.available_width());
                                        });
                                    });
                                }
                                VaultCategory::Identity => {
                                    ui.columns(2, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Full name", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.full_name, "Alex Rivera", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Company", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.company, "Pikpam Inc.", false, ui.available_width());
                                        });
                                    });
                                    ui.add_space(10.0);
                                    ui.columns(2, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "Email", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.email, "alex@company.com", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "Phone", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.phone, "+1 415 555 0100", false, ui.available_width());
                                        });
                                    });
                                    ui.add_space(10.0);
                                    field_label(ui, "Street address", false, None);
                                    ui.add_space(4.0);
                                    styled_text_input(ui, &mut state.editor.address_line1, "123 Market St", false, inner_w);
                                    ui.add_space(10.0);
                                    field_label(ui, "Address line 2", false, None);
                                    ui.add_space(4.0);
                                    styled_text_input(ui, &mut state.editor.address_line2, "Apt 4B", false, inner_w);
                                    ui.add_space(10.0);
                                    ui.columns(4, |cols| {
                                        cols[0].vertical(|ui| {
                                            field_label(ui, "City", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.city, "San Francisco", false, ui.available_width());
                                        });
                                        cols[1].vertical(|ui| {
                                            field_label(ui, "State", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.state_region, "CA", false, ui.available_width());
                                        });
                                        cols[2].vertical(|ui| {
                                            field_label(ui, "Postal code", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.postal_code, "94107", false, ui.available_width());
                                        });
                                        cols[3].vertical(|ui| {
                                            field_label(ui, "Country", false, None);
                                            ui.add_space(4.0);
                                            styled_text_input(ui, &mut state.editor.country, "US", false, ui.available_width());
                                        });
                                    });
                                }
                                VaultCategory::Note => {}
                            }

                            ui.add_space(12.0);
                            let is_note = state.editor.category == VaultCategory::Note;
                            field_label(
                                ui,
                                if is_note { "Encrypted note" } else { "Notes" },
                                is_note,
                                None,
                            );
                            ui.add_space(4.0);
                            let note_ph = if is_note && is_editing && !state.editor.revealed_loaded {
                                "Click \"Reveal saved values\" above to view or edit this note"
                            } else {
                                "Optional details or backup codes"
                            };
                            styled_multiline_input(
                                ui,
                                &mut state.editor.notes,
                                note_ph,
                                if is_note { 5 } else { 3 },
                            );

                            // Custom fields builder
                            ui.add_space(16.0);
                            let (div_r, _) = ui.allocate_exact_size(vec2(inner_w, 1.0), Sense::hover());
                            ui.painter().rect_filled(div_r, CornerRadius::ZERO, BORDER_HAIRLINE());
                            ui.add_space(10.0);

                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new("Custom fields").font(medium_font(12.0)).color(TEXT_SECONDARY()));
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("+ Add field").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7)),
                                        )
                                        .clicked()
                                    {
                                        let next_idx = state.editor.custom_fields.len() + 1;
                                        state.editor.custom_fields.push(VaultCustomFieldDraft {
                                            key: format!("field_{next_idx}"),
                                            label: String::new(),
                                            value: String::new(),
                                            secret: true,
                                        });
                                    }
                                });
                            });

                            let mut remove_idx: Option<usize> = None;
                            for (i, cf) in state.editor.custom_fields.iter_mut().enumerate() {
                                ui.add_space(8.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(Margin::same(12))
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        ui.horizontal(|ui| {
                                            let half = (ui.available_width() - 44.0) * 0.5;
                                            styled_text_input(ui, &mut cf.label, "Field name (e.g. PIN)", false, half);
                                            styled_text_input(
                                                ui,
                                                &mut cf.value,
                                                if is_editing && cf.secret && !state.editor.revealed_loaded {
                                                    "Leave blank to keep"
                                                } else {
                                                    "Value"
                                                },
                                                cf.secret && !state.editor.show_secrets,
                                                half,
                                            );
                                            let (dr, dresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                                            ui.painter().rect_filled(dr, CornerRadius::same(6), if dresp.hovered() { with_alpha(ACCENT_RED(), 34) } else { BG_ELEVATED() });
                                            paint_trash(ui.painter(), dr.center(), 12.0, if dresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
                                            if dresp.clicked() {
                                                remove_idx = Some(i);
                                            }
                                        });
                                        ui.add_space(8.0);
                                        ui.horizontal(|ui| {
                                            paint_toggle_switch(ui, &mut cf.secret, ("vault_cf_sec", i));
                                            ui.label(
                                                egui::RichText::new("Treat as secret (blind-fill & redact)")
                                                    .font(regular_font(11.0))
                                                    .color(TEXT_MUTED()),
                                            );
                                        });
                                    });
                            }
                            if let Some(i) = remove_idx {
                                state.editor.custom_fields.remove(i);
                            }
                        });
                });

            // Anchored footer
            let (fr, _) = ui.allocate_exact_size(vec2(modal_w, 58.0), Sense::hover());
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
                        !state.editor.saving,
                        egui::Button::new(egui::RichText::new("Cancel").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                            .fill(Color32::TRANSPARENT)
                            .min_size(vec2(72.0, 32.0)),
                    )
                    .clicked()
                {
                    state.editor.open = false;
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add_enabled(
                            !state.editor.saving,
                            egui::Button::new(
                                egui::RichText::new(if state.editor.saving { "Saving…" } else { "Save to Vault" })
                                    .font(medium_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(128.0, 34.0)),
                        )
                        .clicked()
                    {
                        if state.editor.label.trim().is_empty() {
                            state.editor.form_error = Some("Item label is required.".to_string());
                        } else {
                            state.editor.form_error = None;
                            state.editor.saving = true;
                            let sites: Vec<String> = state
                                .editor
                                .sites_input
                                .split(',')
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty())
                                .collect();
                            action.save_item = Some(VaultSaveRequest {
                                editing_meta: state.editor.editing_meta.clone(),
                                category: state.editor.category.as_str().to_string(),
                                label: state.editor.label.trim().to_string(),
                                sites,
                                draft_fields: state.editor.build_draft_fields(),
                                revealed_loaded: state.editor.revealed_loaded,
                            });
                        }
                    }
                });
            });
        });
}

fn secret_input_row(ui: &mut egui::Ui, buf: &mut String, hint: &str, show_secrets: &mut bool) {
    ui.horizontal(|ui| {
        let w = ui.available_width() - 40.0;
        styled_text_input(ui, buf, hint, !*show_secrets, w);
        let (er, eresp) = ui.allocate_exact_size(vec2(32.0, 32.0), Sense::click());
        ui.painter().rect_filled(er, CornerRadius::same(8), if eresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
        ui.painter().rect_stroke(er, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
        if *show_secrets {
            paint_eye_off(ui.painter(), er.center(), 15.0, TEXT_SECONDARY());
        } else {
            paint_eye(ui.painter(), er.center(), 15.0, TEXT_SECONDARY());
        }
        if eresp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if eresp.clicked() {
            *show_secrets = !*show_secrets;
        }
    });
}

fn render_live_card_preview(ui: &mut egui::Ui, editor: &VaultEditorState) {
    let w = ui.available_width().min(360.0);
    let h = 152.0;
    let offset = ((ui.available_width() - w) * 0.5).max(0.0);
    ui.horizontal(|ui| {
        ui.add_space(offset);
        let (rect, _) = ui.allocate_exact_size(vec2(w, h), Sense::hover());
        let brand = if !editor.card_number.trim().is_empty() {
            detect_card_brand(&editor.card_number)
        } else {
            editor
                .editing_meta
                .as_ref()
                .and_then(|m| m.card_brand.as_deref())
                .unwrap_or("Card")
        };

        let (top, mid, bot) = match brand {
            "Visa" => (
                Color32::from_rgb(0x1E, 0x3A, 0x8A),
                Color32::from_rgb(0x1D, 0x4E, 0xD8),
                Color32::from_rgb(0x1E, 0x29, 0x3B),
            ),
            "Mastercard" => (
                Color32::from_rgb(0x7C, 0x2D, 0x12),
                Color32::from_rgb(0x9A, 0x34, 0x12),
                Color32::from_rgb(0x18, 0x18, 0x1B),
            ),
            "Amex" => (
                Color32::from_rgb(0x06, 0x5F, 0x46),
                Color32::from_rgb(0x04, 0x78, 0x57),
                Color32::from_rgb(0x11, 0x18, 0x27),
            ),
            _ => (
                Color32::from_rgb(0x27, 0x27, 0x2A),
                Color32::from_rgb(0x1F, 0x29, 0x37),
                Color32::from_rgb(0x11, 0x11, 0x14),
            ),
        };

        let rounding = CornerRadius::same(14);
        if let Some(mesh) = build_vertical_gradient_rounded_mesh(rect, rounding, top, mid, bot) {
            ui.painter().add(egui::Shape::mesh(mesh));
        } else {
            ui.painter().rect_filled(rect, rounding, mid);
        }
        ui.painter().rect_stroke(
            rect,
            rounding,
            Stroke::new(1.0, Color32::from_white_alpha(40)),
            StrokeKind::Inside,
        );

        // Metallic EMV chip
        let chip = Rect::from_min_size(pos2(rect.min.x + 22.0, rect.min.y + 42.0), vec2(34.0, 24.0));
        ui.painter().rect_filled(chip, CornerRadius::same(5), Color32::from_rgb(0xE2, 0xC2, 0x75));
        ui.painter().rect_stroke(chip, CornerRadius::same(5), Stroke::new(1.0, Color32::from_black_alpha(60)), StrokeKind::Inside);
        ui.painter().line_segment([pos2(chip.min.x + 12.0, chip.min.y), pos2(chip.min.x + 12.0, chip.max.y)], Stroke::new(1.0, Color32::from_black_alpha(55)));
        ui.painter().line_segment([pos2(chip.min.x, chip.center().y), pos2(chip.max.x, chip.center().y)], Stroke::new(1.0, Color32::from_black_alpha(55)));

        // Brand badge
        ui.painter().text(
            pos2(rect.max.x - 22.0, rect.min.y + 26.0),
            Align2::RIGHT_CENTER,
            brand.to_ascii_uppercase(),
            bold_font(12.5),
            Color32::from_white_alpha(230),
        );

        // Card number
        let display_num = format_masked_card_display(
            &editor.card_number,
            editor.show_secrets,
            editor.editing_meta.as_ref().and_then(|m| m.card_last4.as_deref()),
        );
        ui.painter().text(
            pos2(rect.min.x + 22.0, rect.min.y + 92.0),
            Align2::LEFT_CENTER,
            display_num,
            mono_font(15.0),
            Color32::WHITE,
        );

        // Cardholder & expiry
        let holder = if editor.cardholder_name.trim().is_empty() {
            "CARDHOLDER NAME".to_string()
        } else {
            editor.cardholder_name.trim().to_ascii_uppercase()
        };
        let mm = editor.exp_month.trim();
        let yy = editor.exp_year.trim();
        let yy_short = if yy.len() >= 2 { &yy[yy.len() - 2..] } else { yy };
        let exp = if mm.is_empty() && yy_short.is_empty() {
            "MM/YY".to_string()
        } else {
            format!("{}/{}", if mm.is_empty() { "MM" } else { mm }, if yy_short.is_empty() { "YY" } else { yy_short })
        };
        ui.painter().text(pos2(rect.min.x + 22.0, rect.max.y - 24.0), Align2::LEFT_CENTER, holder, medium_font(10.5), Color32::from_white_alpha(210));
        ui.painter().text(pos2(rect.max.x - 22.0, rect.max.y - 24.0), Align2::RIGHT_CENTER, exp, mono_font(11.0), Color32::from_white_alpha(230));
    });
}

fn show_vault_delete_modal(
    ctx: &egui::Context,
    state: &mut VaultViewState,
    action: &mut VaultAction,
) {
    let Some(target) = state.deleting_item.clone() else { return };
    if paint_modal_backdrop(ctx, "vault_del_backdrop") && !state.deleting_busy {
        state.deleting_item = None;
        return;
    }

    egui::Window::new("vault_del_modal")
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
            ui.label(egui::RichText::new("Delete Vault Item").font(bold_font(15.5)).color(TEXT_PRIMARY()));
            ui.add_space(8.0);
            ui.label(
                egui::RichText::new(format!(
                    "Remove \"{}\" permanently from your encrypted Personal Vault?",
                    target.label
                ))
                .font(regular_font(12.5))
                .color(TEXT_SECONDARY()),
            );
            ui.add_space(18.0);
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .add_enabled(
                        !state.deleting_busy,
                        egui::Button::new(
                            egui::RichText::new(if state.deleting_busy { "Deleting…" } else { "Delete" })
                                .font(medium_font(12.0))
                                .color(Color32::WHITE),
                        )
                        .fill(ACCENT_RED())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(88.0, 32.0)),
                    )
                    .clicked()
                {
                    state.deleting_busy = true;
                    action.delete_item = Some(target.id.clone());
                }
                if ui
                    .add_enabled(
                        !state.deleting_busy,
                        egui::Button::new(egui::RichText::new("Cancel").font(medium_font(12.0)).color(TEXT_SECONDARY()))
                            .fill(BG_ELEVATED())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(76.0, 32.0)),
                    )
                    .clicked()
                {
                    state.deleting_item = None;
                }
            });
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::PersonalVaultFieldSummary;

    #[test]
    fn detects_card_brands_and_masks_digits() {
        assert_eq!(detect_card_brand("4111 1111 1111 1111"), "Visa");
        assert_eq!(detect_card_brand("5200 1234 5678 9012"), "Mastercard");
        assert_eq!(detect_card_brand("2221 0000 0000 0000"), "Mastercard");
        assert_eq!(detect_card_brand("3782 822463 10005"), "Amex");
        assert_eq!(detect_card_brand("6011 1111 1111 1117"), "Discover");
        assert_eq!(detect_card_brand(""), "Card");

        assert_eq!(
            format_masked_card_display("4111111111114242", false, None),
            "••••  ••••  ••••  4242"
        );
        assert_eq!(
            format_masked_card_display("4111111111114242", true, None),
            "4111  1111  1111  4242"
        );
        assert_eq!(
            format_masked_card_display("", false, Some("9999")),
            "••••  ••••  ••••  9999"
        );
    }

    #[test]
    fn merge_vault_fields_preserves_long_notes_and_hidden_secrets() {
        let long_note = "A".repeat(160);
        let preview_note = long_note[..80].to_string();
        let meta = PersonalVaultItemMeta {
            id: "pv-1".into(),
            category: "login".into(),
            label: "GitHub".into(),
            fields: vec![
                PersonalVaultFieldSummary {
                    field: "username".into(),
                    label: "Username".into(),
                    secret: false,
                    preview: Some("octocat".into()),
                    has_value: true,
                },
                PersonalVaultFieldSummary {
                    field: "notes".into(),
                    label: "Notes".into(),
                    secret: false,
                    preview: Some(preview_note.clone()),
                    has_value: true,
                },
            ],
            ..Default::default()
        };
        let stored = PersonalVaultFields {
            username: Some("octocat".into()),
            password: Some("super-secret-pw".into()),
            notes: Some(long_note.clone()),
            ..Default::default()
        };
        // User edited nothing except label — draft has preview_note and password=None
        let draft = PersonalVaultFields {
            username: Some("octocat".into()),
            password: None,
            notes: Some(preview_note),
            ..Default::default()
        };
        let merged = merge_vault_fields(&meta, &draft, &stored, false);
        assert_eq!(merged.password.as_deref(), Some("super-secret-pw"));
        assert_eq!(merged.notes.as_deref(), Some(long_note.as_str()));
        assert_eq!(merged.username.as_deref(), Some("octocat"));
    }
}
