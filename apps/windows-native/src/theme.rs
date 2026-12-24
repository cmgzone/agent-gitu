use eframe::egui::{self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Margin, Stroke, TextStyle, Visuals};
use std::sync::Arc;

// Cohesive dark surface, border, and ink system (Linear / Raycast / Vercel / Claude Desktop).
pub const BG_APP: Color32 = Color32::from_rgb(0x0E, 0x0E, 0x10);
pub const BG_RAIL: Color32 = Color32::from_rgb(0x0B, 0x0B, 0x0D);
pub const BG_SIDEBAR: Color32 = Color32::from_rgb(0x12, 0x12, 0x15);
pub const BG_CHROME: Color32 = Color32::from_rgb(0x0E, 0x0E, 0x10);
pub const BG_CARD: Color32 = Color32::from_rgb(0x16, 0x16, 0x19);
pub const BG_NODE: Color32 = Color32::from_rgb(0x16, 0x16, 0x19);
pub const BG_NODE_HEADER: Color32 = Color32::from_rgb(0x12, 0x12, 0x15);
pub const BG_ELEVATED: Color32 = Color32::from_rgb(0x1E, 0x1E, 0x22);
pub const BG_HOVER: Color32 = Color32::from_rgb(0x25, 0x25, 0x2B);
pub const BG_INPUT: Color32 = Color32::from_rgb(0x11, 0x11, 0x14);
#[allow(dead_code)]
pub const BG_ISLAND: Color32 = Color32::from_rgb(0x06, 0x06, 0x08);

// Soft, almost-faded colorless bubble surface for Cowork agent replies.
pub const BG_AGENT_BUBBLE: Color32 = Color32::from_rgb(0x13, 0x13, 0x16);
pub const BORDER_AGENT_BUBBLE: Color32 = Color32::from_rgba_premultiplied(12, 12, 12, 12);

// Premultiplied white hairlines: (a, a, a, a) === rgba(255, 255, 255, a/255).
pub const BORDER_HAIRLINE: Color32 = Color32::from_rgba_premultiplied(16, 16, 16, 16);
pub const BORDER_SUBTLE: Color32 = Color32::from_rgba_premultiplied(24, 24, 24, 24);
pub const BORDER_STRONG: Color32 = Color32::from_rgba_premultiplied(40, 40, 40, 40);
#[allow(dead_code)]
pub const BORDER_ISLAND: Color32 = Color32::from_rgba_premultiplied(20, 20, 20, 20);

pub const TEXT_PRIMARY: Color32 = Color32::from_rgb(0xF3, 0xF3, 0xF5);
pub const TEXT_SECONDARY: Color32 = Color32::from_rgb(0xB4, 0xB4, 0xBC);
pub const TEXT_MUTED: Color32 = Color32::from_rgb(0x7C, 0x7C, 0x86);
pub const TEXT_FAINT: Color32 = Color32::from_rgb(0x52, 0x52, 0x5C);

pub const BRAND_LAVENDER: Color32 = Color32::from_rgb(0xD8, 0xB4, 0xFE);
#[allow(dead_code)]
pub const BRAND_LAVENDER_LIGHT: Color32 = Color32::from_rgb(0xE9, 0xD5, 0xFF);
#[allow(dead_code)]
pub const BRAND_LAVENDER_DEEP: Color32 = Color32::from_rgb(0xC0, 0x84, 0xFC);

pub const ACCENT_WHITE_BTN: Color32 = Color32::from_rgb(0xF4, 0xF4, 0xF6);
pub const ACCENT_WHITE_BTN_HOVER: Color32 = Color32::from_rgb(0xE4, 0xE4, 0xEA);
pub const ACCENT_WHITE_BTN_TEXT: Color32 = Color32::from_rgb(0x11, 0x11, 0x13);

pub const ACCENT_AMBER: Color32 = Color32::from_rgb(0xF5, 0x9E, 0x0B);
pub const ACCENT_BLUE: Color32 = Color32::from_rgb(0x5E, 0x8B, 0xFF);
pub const PORT_TEAL: Color32 = Color32::from_rgb(0x4D, 0x7C, 0x8A);
pub const ACCENT_GREEN: Color32 = Color32::from_rgb(0x34, 0xD3, 0x99);
pub const ACCENT_RED: Color32 = Color32::from_rgb(0xEF, 0x44, 0x44);
pub const ACCENT_PURPLE: Color32 = Color32::from_rgb(0xA7, 0x8B, 0xFA);

pub const RAIL_WIDTH: f32 = 54.0;
pub const SIDEBAR_WIDTH: f32 = 256.0;
pub const CHROME_HEIGHT: f32 = 36.0;
pub const TABBAR_HEIGHT: f32 = 42.0;
#[allow(dead_code)]
pub const DOCK_WIDTH: f32 = 54.0;
pub const RESIZE_BORDER: f32 = 6.0;

pub fn medium_font(size: f32) -> FontId {
    FontId::new(size, FontFamily::Name("Medium".into()))
}

pub fn bold_font(size: f32) -> FontId {
    FontId::new(size, FontFamily::Name("Bold".into()))
}

pub fn regular_font(size: f32) -> FontId {
    FontId::new(size, FontFamily::Proportional)
}

pub fn mono_font(size: f32) -> FontId {
    FontId::new(size, FontFamily::Monospace)
}

pub fn parse_hex_color(raw: Option<&str>, fallback: Color32) -> Color32 {
    let Some(s) = raw else { return fallback };
    let hex = s.trim().trim_start_matches('#');
    if hex.len() == 6 {
        let r = u8::from_str_radix(&hex[0..2], 16).ok();
        let g = u8::from_str_radix(&hex[2..4], 16).ok();
        let b = u8::from_str_radix(&hex[4..6], 16).ok();
        if let (Some(r), Some(g), Some(b)) = (r, g, b) {
            return Color32::from_rgb(r, g, b);
        }
    } else if hex.len() == 3 {
        let r = u8::from_str_radix(&hex[0..1], 16).ok().map(|v| v * 17);
        let g = u8::from_str_radix(&hex[1..2], 16).ok().map(|v| v * 17);
        let b = u8::from_str_radix(&hex[2..3], 16).ok().map(|v| v * 17);
        if let (Some(r), Some(g), Some(b)) = (r, g, b) {
            return Color32::from_rgb(r, g, b);
        }
    }
    fallback
}

pub fn blend(a: Color32, b: Color32, t: f32) -> Color32 {
    let t = t.clamp(0.0, 1.0);
    let r = (a.r() as f32 + (b.r() as f32 - a.r() as f32) * t).round() as u8;
    let g = (a.g() as f32 + (b.g() as f32 - a.g() as f32) * t).round() as u8;
    let bl = (a.b() as f32 + (b.b() as f32 - a.b() as f32) * t).round() as u8;
    let al = (a.a() as f32 + (b.a() as f32 - a.a() as f32) * t).round() as u8;
    Color32::from_rgba_unmultiplied(r, g, bl, al)
}

pub fn with_alpha(c: Color32, alpha: u8) -> Color32 {
    Color32::from_rgba_unmultiplied(c.r(), c.g(), c.b(), alpha)
}

/// Color accent reserved exclusively for highlighted / selected text inside colorless bubbles.
pub fn highlight_text_bg() -> Color32 {
    with_alpha(ACCENT_BLUE, 64)
}

#[allow(dead_code)]
/// WCAG 2.1 relative luminance matching `cwColorLuminance` in `src/server/ui-cowork-colors.ts`.
pub fn color_luminance(c: Color32) -> f32 {
    let chan = |v: u8| -> f32 {
        let n = v as f32 / 255.0;
        if n <= 0.04045 {
            n / 12.92
        } else {
            ((n + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * chan(c.r()) + 0.7152 * chan(c.g()) + 0.0722 * chan(c.b())
}

#[allow(dead_code)]
/// Returns crisp dark or white text color with optimal WCAG contrast against `bg`.
pub fn auto_contrast_ink(bg: Color32) -> Color32 {
    if color_luminance(bg) > 0.179 {
        Color32::from_rgb(0x11, 0x11, 0x14)
    } else {
        Color32::WHITE
    }
}

/// Builds a smooth 3-stop GPU vertical gradient mesh strictly clipped to an asymmetric `CornerRadius`.
pub fn build_vertical_gradient_rounded_mesh(
    rect: egui::Rect,
    rounding: CornerRadius,
    top: Color32,
    mid: Color32,
    bottom: Color32,
) -> Option<egui::epaint::Mesh> {
    if rect.width() <= 0.5 || rect.height() <= 0.5 {
        return None;
    }
    let w = rect.width();
    let h = rect.height();
    let max_r = (w * 0.5).min(h * 0.5);
    let r_nw = (rounding.nw as f32).min(max_r);
    let r_ne = (rounding.ne as f32).min(max_r);
    let r_sw = (rounding.sw as f32).min(max_r);
    let r_se = (rounding.se as f32).min(max_r);

    let mut ys: Vec<f32> = Vec::with_capacity(40);
    ys.push(rect.min.y);
    ys.push(rect.center().y);
    ys.push(rect.max.y);

    let segs = 10;
    for i in 1..segs {
        let a = (i as f32 / segs as f32) * std::f32::consts::FRAC_PI_2;
        let dy_factor = 1.0 - a.cos();
        if r_nw > 0.0 {
            ys.push(rect.min.y + r_nw * dy_factor);
        }
        if r_ne > 0.0 {
            ys.push(rect.min.y + r_ne * dy_factor);
        }
        if r_sw > 0.0 {
            ys.push(rect.max.y - r_sw * dy_factor);
        }
        if r_se > 0.0 {
            ys.push(rect.max.y - r_se * dy_factor);
        }
    }

    ys.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    ys.dedup_by(|a, b| (*a - *b).abs() < 0.05);

    let left_x = |y: f32| -> f32 {
        if r_nw > 0.0 && y < rect.min.y + r_nw {
            let dy = (rect.min.y + r_nw) - y;
            rect.min.x + r_nw - (r_nw * r_nw - dy * dy).max(0.0).sqrt()
        } else if r_sw > 0.0 && y > rect.max.y - r_sw {
            let dy = y - (rect.max.y - r_sw);
            rect.min.x + r_sw - (r_sw * r_sw - dy * dy).max(0.0).sqrt()
        } else {
            rect.min.x
        }
    };
    let right_x = |y: f32| -> f32 {
        if r_ne > 0.0 && y < rect.min.y + r_ne {
            let dy = (rect.min.y + r_ne) - y;
            rect.max.x - r_ne + (r_ne * r_ne - dy * dy).max(0.0).sqrt()
        } else if r_se > 0.0 && y > rect.max.y - r_se {
            let dy = y - (rect.max.y - r_se);
            rect.max.x - r_se + (r_se * r_se - dy * dy).max(0.0).sqrt()
        } else {
            rect.max.x
        }
    };
    let sample_color = |y: f32| -> Color32 {
        let t = ((y - rect.min.y) / h).clamp(0.0, 1.0);
        if t <= 0.5 {
            blend(top, mid, t * 2.0)
        } else {
            blend(mid, bottom, (t - 0.5) * 2.0)
        }
    };

    let mut mesh = egui::epaint::Mesh::default();
    for (idx, &y) in ys.iter().enumerate() {
        let c = sample_color(y);
        let lx = left_x(y);
        let rx = right_x(y);
        mesh.colored_vertex(egui::pos2(lx, y), c);
        mesh.colored_vertex(egui::pos2(rx, y), c);
        if idx > 0 {
            let base = ((idx - 1) * 2) as u32;
            mesh.add_triangle(base, base + 1, base + 3);
            mesh.add_triangle(base, base + 3, base + 2);
        }
    }
    Some(mesh)
}

/// Paints a smooth 3-stop GPU vertical gradient strictly clipped to an asymmetric `CornerRadius`.
#[allow(dead_code)]
pub fn paint_vertical_gradient_rounded(
    painter: &egui::Painter,
    rect: egui::Rect,
    rounding: CornerRadius,
    top: Color32,
    mid: Color32,
    bottom: Color32,
) {
    if let Some(mesh) = build_vertical_gradient_rounded_mesh(rect, rounding, top, mid, bottom) {
        painter.add(egui::Shape::mesh(mesh));
    }
}

#[allow(dead_code)]
/// Paints a subtle horizontal gradient pill/bar strictly inside a rectangle.
pub fn paint_horizontal_gradient_bar(
    painter: &egui::Painter,
    rect: egui::Rect,
    stops: &[Color32],
) {
    if stops.len() < 2 || rect.width() <= 0.5 || rect.height() <= 0.5 {
        return;
    }
    let mut mesh = egui::epaint::Mesh::default();
    let count = stops.len();
    for (i, &c) in stops.iter().enumerate() {
        let t = i as f32 / (count - 1) as f32;
        let x = rect.min.x + rect.width() * t;
        mesh.colored_vertex(egui::pos2(x, rect.min.y), c);
        mesh.colored_vertex(egui::pos2(x, rect.max.y), c);
        if i > 0 {
            let base = ((i - 1) * 2) as u32;
            mesh.add_triangle(base, base + 1, base + 3);
            mesh.add_triangle(base, base + 3, base + 2);
        }
    }
    painter.add(egui::Shape::mesh(mesh));
}

/// Renders a restrained dark neutral status pill with a subtle colored dot and label.
pub fn paint_status_pill(ui: &mut egui::Ui, label: &str, dot_color: Color32) {
    egui::Frame::NONE
        .fill(BG_ELEVATED)
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::symmetric(8, 2))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 5.0;
                let (dr, _) = ui.allocate_exact_size(egui::vec2(6.0, 6.0), egui::Sense::hover());
                ui.painter().circle_filled(dr.center(), 2.8, dot_color);
                ui.label(egui::RichText::new(label).font(medium_font(10.5)).color(TEXT_SECONDARY));
            });
        });
}

fn try_load_system_font(paths: &[&str]) -> Option<Arc<FontData>> {
    for p in paths {
        if let Ok(bytes) = std::fs::read(p) {
            return Some(Arc::new(FontData::from_owned(bytes)));
        }
    }
    None
}

pub fn configure_style_and_fonts(ctx: &egui::Context) {
    let mut fonts = FontDefinitions::default();

    // Embed official Pikpam / Agent Gitu fonts (decompressed from assets/fonts/*.woff2).
    fonts.font_data.insert(
        "inter_regular".into(),
        Arc::new(FontData::from_static(include_bytes!(
            "../assets/fonts/Inter-Regular.ttf"
        ))),
    );
    fonts.font_data.insert(
        "inter_medium".into(),
        Arc::new(FontData::from_static(include_bytes!(
            "../assets/fonts/Inter-Medium.ttf"
        ))),
    );
    fonts.font_data.insert(
        "inter_semibold".into(),
        Arc::new(FontData::from_static(include_bytes!(
            "../assets/fonts/Inter-SemiBold.ttf"
        ))),
    );
    fonts.font_data.insert(
        "jetbrains_mono".into(),
        Arc::new(FontData::from_static(include_bytes!(
            "../assets/fonts/JetBrainsMono-Regular.ttf"
        ))),
    );

    // Optional system fallbacks for symbols, extended glyphs, and CJK.
    let has_segoe = if let Some(segoe) = try_load_system_font(&[
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\segoeuisl.ttf",
    ]) {
        fonts.font_data.insert("segoe_ui".into(), segoe);
        true
    } else {
        false
    };
    let has_segoe_bold = if let Some(segoe_bold) = try_load_system_font(&[
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
    ]) {
        fonts.font_data.insert("segoe_ui_bold".into(), segoe_bold);
        true
    } else {
        false
    };
    let has_cjk = if let Some(cjk) = try_load_system_font(&[
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\msjh.ttc",
    ]) {
        fonts.font_data.insert("ms_yahei".into(), cjk);
        true
    } else {
        false
    };

    let default_prop: Vec<String> = fonts
        .families
        .get(&FontFamily::Proportional)
        .cloned()
        .unwrap_or_default();

    // Proportional: Inter Regular primary + Segoe UI + CJK + default egui fallbacks.
    let mut prop_chain = vec!["inter_regular".to_string()];
    if has_segoe {
        prop_chain.push("segoe_ui".to_string());
    }
    if has_cjk {
        prop_chain.push("ms_yahei".to_string());
    }
    for f in &default_prop {
        if !prop_chain.contains(f) {
            prop_chain.push(f.clone());
        }
    }
    fonts.families.insert(FontFamily::Proportional, prop_chain);

    // Medium family: Inter Medium primary + fallbacks.
    let mut med_chain = vec!["inter_medium".to_string(), "inter_regular".to_string()];
    if has_segoe {
        med_chain.push("segoe_ui".to_string());
    }
    if has_cjk {
        med_chain.push("ms_yahei".to_string());
    }
    for f in &default_prop {
        if !med_chain.contains(f) {
            med_chain.push(f.clone());
        }
    }
    fonts.families.insert(FontFamily::Name("Medium".into()), med_chain);

    // Bold family: Inter SemiBold primary + Inter Medium + Segoe UI Bold + CJK + fallbacks.
    let mut bold_chain = vec!["inter_semibold".to_string(), "inter_medium".to_string()];
    if has_segoe_bold {
        bold_chain.push("segoe_ui_bold".to_string());
    }
    if has_cjk {
        bold_chain.push("ms_yahei".to_string());
    }
    for f in &default_prop {
        if !bold_chain.contains(f) {
            bold_chain.push(f.clone());
        }
    }
    fonts
        .families
        .insert(FontFamily::Name("Bold".into()), bold_chain);

    // Monospace: JetBrains Mono primary + Consolas fallback + default egui fallbacks.
    let default_mono: Vec<String> = fonts
        .families
        .get(&FontFamily::Monospace)
        .cloned()
        .unwrap_or_default();
    let mut mono_chain = vec!["jetbrains_mono".to_string()];
    if let Some(consolas) = try_load_system_font(&[
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\cour.ttf",
    ]) {
        fonts.font_data.insert("consolas".into(), consolas);
        mono_chain.push("consolas".to_string());
    }
    for f in &default_mono {
        if !mono_chain.contains(f) {
            mono_chain.push(f.clone());
        }
    }
    fonts.families.insert(FontFamily::Monospace, mono_chain);

    ctx.set_fonts(fonts);

    // Lock Dark Mode permanently so Windows Light Mode never turns inputs white
    // or swaps panel dividers to harsh bright lines.
    ctx.set_theme(egui::Theme::Dark);
    ctx.options_mut(|o| {
        o.theme_preference = egui::ThemePreference::Dark;
    });

    let mut style = egui::Style::default();
    let mut visuals = Visuals::dark();
    visuals.dark_mode = true;
    visuals.override_text_color = Some(TEXT_PRIMARY);
    visuals.panel_fill = BG_APP;
    visuals.window_fill = BG_CARD;
    visuals.faint_bg_color = BG_ELEVATED;
    visuals.extreme_bg_color = BG_INPUT;
    visuals.code_bg_color = BG_INPUT;
    visuals.hyperlink_color = ACCENT_BLUE;
    visuals.warn_fg_color = ACCENT_AMBER;
    visuals.error_fg_color = ACCENT_RED;

    visuals.window_corner_radius = CornerRadius::same(12);
    visuals.menu_corner_radius = CornerRadius::same(10);
    visuals.window_stroke = Stroke::new(1.0, BORDER_SUBTLE);
    visuals.popup_shadow = egui::epaint::Shadow {
        offset: [0, 12],
        blur: 28,
        spread: 0,
        color: Color32::from_black_alpha(180),
    };
    visuals.window_shadow = visuals.popup_shadow;

    visuals.selection.bg_fill = with_alpha(ACCENT_BLUE, 76);
    visuals.selection.stroke = Stroke::new(1.0, with_alpha(ACCENT_BLUE, 165));

    visuals.widgets.noninteractive.bg_fill = BG_CARD;
    visuals.widgets.noninteractive.weak_bg_fill = BG_CARD;
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, BORDER_HAIRLINE);
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT_SECONDARY);
    visuals.widgets.noninteractive.corner_radius = CornerRadius::same(10);

    visuals.widgets.inactive.bg_fill = Color32::from_rgb(0x1B, 0x1B, 0x1F);
    visuals.widgets.inactive.weak_bg_fill = Color32::from_rgb(0x1B, 0x1B, 0x1F);
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, BORDER_SUBTLE);
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.inactive.corner_radius = CornerRadius::same(8);

    visuals.widgets.hovered.bg_fill = BG_HOVER;
    visuals.widgets.hovered.weak_bg_fill = BG_HOVER;
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, BORDER_STRONG);
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.hovered.corner_radius = CornerRadius::same(8);

    visuals.widgets.active.bg_fill = Color32::from_rgb(0x2C, 0x2C, 0x33);
    visuals.widgets.active.weak_bg_fill = Color32::from_rgb(0x2C, 0x2C, 0x33);
    visuals.widgets.active.bg_stroke = Stroke::new(1.0, BORDER_STRONG);
    visuals.widgets.active.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.active.corner_radius = CornerRadius::same(8);

    visuals.widgets.open.bg_fill = Color32::from_rgb(0x22, 0x22, 0x27);
    visuals.widgets.open.weak_bg_fill = Color32::from_rgb(0x22, 0x22, 0x27);
    visuals.widgets.open.bg_stroke = Stroke::new(1.0, BORDER_STRONG);
    visuals.widgets.open.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.open.corner_radius = CornerRadius::same(8);

    style.visuals = visuals;
    style.interaction.selectable_labels = true;
    style.spacing.item_spacing = egui::vec2(8.0, 7.0);
    style.spacing.button_padding = egui::vec2(10.0, 6.0);
    style.spacing.window_margin = Margin::same(14);
    style.spacing.scroll.bar_width = 5.0;
    style.spacing.scroll.floating = true;
    style.spacing.scroll.foreground_color = false;

    style.text_styles.insert(TextStyle::Heading, bold_font(20.0));
    style.text_styles.insert(TextStyle::Body, regular_font(14.0));
    style.text_styles.insert(TextStyle::Button, medium_font(12.5));
    style.text_styles.insert(TextStyle::Small, regular_font(11.5));
    style.text_styles.insert(TextStyle::Monospace, mono_font(12.5));

    // Apply dark style to BOTH Theme::Dark and Theme::Light so nothing can ever flash white.
    ctx.set_style_of(egui::Theme::Dark, style.clone());
    ctx.set_style_of(egui::Theme::Light, style);
}

// ---------------------------------------------------------------------------
// Shared Designer UI Kit Helpers
// ---------------------------------------------------------------------------

/// Smooth 38x21 pill toggle switch.
pub fn paint_toggle_switch(
    ui: &mut egui::Ui,
    value: &mut bool,
    id_salt: impl std::hash::Hash,
) -> egui::Response {
    let desired = egui::vec2(38.0, 21.0);
    let (rect, _) = ui.allocate_exact_size(desired, egui::Sense::empty());
    let resp = ui.interact(rect, egui::Id::new(id_salt), egui::Sense::click());
    if resp.hovered() {
        ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
    }
    if resp.clicked() {
        *value = !*value;
    }
    let track_col = if *value {
        if resp.hovered() {
            blend(ACCENT_GREEN, Color32::WHITE, 0.12)
        } else {
            ACCENT_GREEN
        }
    } else if resp.hovered() {
        BG_HOVER
    } else {
        BG_ELEVATED
    };
    let track_stroke = if *value {
        Stroke::new(1.0, with_alpha(ACCENT_GREEN, 180))
    } else {
        Stroke::new(1.0, BORDER_STRONG)
    };
    ui.painter()
        .rect_filled(rect, CornerRadius::same(11), track_col);
    ui.painter().rect_stroke(
        rect,
        CornerRadius::same(11),
        track_stroke,
        egui::StrokeKind::Inside,
    );
    let knob_x = if *value {
        rect.max.x - 10.5
    } else {
        rect.min.x + 10.5
    };
    let knob_c = egui::pos2(knob_x, rect.center().y);
    ui.painter()
        .circle_filled(egui::pos2(knob_c.x, knob_c.y + 0.8), 7.5, Color32::from_black_alpha(70));
    ui.painter().circle_filled(knob_c, 7.5, Color32::WHITE);
    resp
}

/// Elevated rounded single-line text input with subtle focus ring.
pub fn styled_text_input(
    ui: &mut egui::Ui,
    buf: &mut String,
    hint: &str,
    password: bool,
    width: f32,
) -> egui::Response {
    styled_text_input_opts(ui, buf, hint, password, width, true)
}

pub fn styled_text_input_opts(
    ui: &mut egui::Ui,
    buf: &mut String,
    hint: &str,
    password: bool,
    width: f32,
    interactive: bool,
) -> egui::Response {
    let mut inner_resp: Option<egui::Response> = None;
    let w = if width.is_finite() {
        width
    } else {
        ui.available_width().max(80.0)
    };
    let fill = if interactive { BG_INPUT } else { Color32::from_rgb(0x13, 0x13, 0x16) };
    egui::Frame::NONE
        .fill(fill)
        .stroke(Stroke::new(1.0, BORDER_SUBTLE))
        .corner_radius(CornerRadius::same(8))
        .inner_margin(Margin::symmetric(10, 7))
        .show(ui, |ui| {
            ui.set_width((w - 22.0).max(40.0));
            let te = egui::TextEdit::singleline(buf)
                .frame(false)
                .password(password)
                .font(regular_font(12.5))
                .text_color(if interactive { TEXT_PRIMARY } else { TEXT_MUTED })
                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT))
                .desired_width(f32::INFINITY)
                .interactive(interactive);
            let r = ui.add(te);
            if r.has_focus() {
                let outer = ui.max_rect().expand2(egui::vec2(10.0, 7.0));
                ui.painter().rect_stroke(
                    outer,
                    CornerRadius::same(8),
                    Stroke::new(1.2, with_alpha(ACCENT_BLUE, 160)),
                    egui::StrokeKind::Inside,
                );
            }
            inner_resp = Some(r);
        });
    inner_resp.expect("styled_text_input always adds a TextEdit")
}

/// Elevated rounded multiline text input with subtle focus ring.
pub fn styled_multiline_input(
    ui: &mut egui::Ui,
    buf: &mut String,
    hint: &str,
    rows: usize,
) -> egui::Response {
    let mut inner_resp: Option<egui::Response> = None;
    let avail = ui.available_width().max(120.0);
    egui::Frame::NONE
        .fill(BG_INPUT)
        .stroke(Stroke::new(1.0, BORDER_SUBTLE))
        .corner_radius(CornerRadius::same(8))
        .inner_margin(Margin::symmetric(10, 8))
        .show(ui, |ui| {
            ui.set_width((avail - 22.0).max(80.0));
            let te = egui::TextEdit::multiline(buf)
                .frame(false)
                .font(regular_font(12.5))
                .text_color(TEXT_PRIMARY)
                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT))
                .desired_rows(rows)
                .desired_width(f32::INFINITY);
            let r = ui.add(te);
            if r.has_focus() {
                let outer = ui.max_rect().expand2(egui::vec2(10.0, 8.0));
                ui.painter().rect_stroke(
                    outer,
                    CornerRadius::same(8),
                    Stroke::new(1.2, with_alpha(ACCENT_BLUE, 160)),
                    egui::StrokeKind::Inside,
                );
            }
            inner_resp = Some(r);
        });
    inner_resp.expect("styled_multiline_input always adds a TextEdit")
}

/// Consistent form field label with required marker or optional tag and optional hint.
pub fn field_label(ui: &mut egui::Ui, label: &str, required: bool, hint: Option<&str>) {
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 4.0;
        ui.label(egui::RichText::new(label).font(medium_font(12.0)).color(TEXT_SECONDARY));
        if required {
            ui.label(egui::RichText::new("*").font(bold_font(11.5)).color(ACCENT_RED));
        } else {
            ui.label(egui::RichText::new("optional").font(regular_font(10.5)).color(TEXT_FAINT));
        }
    });
    if let Some(h) = hint.filter(|s| !s.is_empty()) {
        ui.label(egui::RichText::new(h).font(regular_font(10.5)).color(TEXT_MUTED));
    }
}

/// Dimmed full-screen modal backdrop that eats background clicks.
/// Returns `true` when Escape is pressed or the backdrop itself is clicked.
pub fn paint_modal_backdrop(ctx: &egui::Context, id: &str) -> bool {
    let screen = ctx.screen_rect();
    let mut dismiss = ctx.input(|i| i.key_pressed(egui::Key::Escape));
    egui::Area::new(egui::Id::new(id))
        .order(egui::Order::Middle)
        .fixed_pos(screen.min)
        .interactable(true)
        .show(ctx, |ui| {
            let (r, resp) = ui.allocate_exact_size(screen.size(), egui::Sense::click());
            ui.painter().rect_filled(r, CornerRadius::ZERO, Color32::from_black_alpha(155));
            if resp.clicked() {
                dismiss = true;
            }
        });
    dismiss
}
