use eframe::egui::{self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Margin, Stroke, TextStyle, Visuals};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
    System,
}

impl ThemeMode {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "light" => Self::Light,
            "system" => Self::System,
            _ => Self::Dark,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Dark => "dark",
            Self::Light => "light",
            Self::System => "system",
        }
    }
}

static IS_LIGHT: AtomicBool = AtomicBool::new(false);

pub fn is_light_mode() -> bool {
    IS_LIGHT.load(Ordering::Relaxed)
}

#[cfg(test)]
pub fn set_light_mode_flag(light: bool) {
    IS_LIGHT.store(light, Ordering::Relaxed);
}

#[cfg(windows)]
pub fn detect_windows_light_theme() -> bool {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\0"
        .encode_utf16()
        .collect();
    let value: Vec<u16> = "AppsUseLightTheme\0".encode_utf16().collect();
    let mut data: u32 = 0;
    let mut size: u32 = std::mem::size_of::<u32>() as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&mut data as *mut u32).cast(),
            &mut size,
        )
    };
    if status == 0 {
        data != 0
    } else {
        false
    }
}

#[cfg(not(windows))]
pub fn detect_windows_light_theme() -> bool {
    false
}

// Dynamic dark/light surface, border, and ink system (matching src/server/ui-theme.ts).
#[allow(non_snake_case)]
pub fn BG_APP() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xF7, 0xF8, 0xFA) } else { Color32::from_rgb(0x0E, 0x0E, 0x10) }
}
#[allow(non_snake_case)]
pub fn BG_RAIL() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xEE, 0xF0, 0xF4) } else { Color32::from_rgb(0x0B, 0x0B, 0x0D) }
}
#[allow(non_snake_case)]
pub fn BG_SIDEBAR() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xFF, 0xFF, 0xFF) } else { Color32::from_rgb(0x12, 0x12, 0x15) }
}
#[allow(non_snake_case)]
pub fn BG_CHROME() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xEE, 0xF0, 0xF4) } else { Color32::from_rgb(0x0E, 0x0E, 0x10) }
}
#[allow(non_snake_case)]
pub fn BG_CARD() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xFF, 0xFF, 0xFF) } else { Color32::from_rgb(0x16, 0x16, 0x19) }
}
#[allow(non_snake_case)]
pub fn BG_NODE() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xFF, 0xFF, 0xFF) } else { Color32::from_rgb(0x16, 0x16, 0x19) }
}
#[allow(non_snake_case)]
pub fn BG_NODE_HEADER() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xF3, 0xF5, 0xF8) } else { Color32::from_rgb(0x12, 0x12, 0x15) }
}
#[allow(non_snake_case)]
pub fn BG_ELEVATED() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xEE, 0xF1, 0xF6) } else { Color32::from_rgb(0x1E, 0x1E, 0x22) }
}
#[allow(non_snake_case)]
pub fn BG_HOVER() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xE4, 0xE8, 0xF0) } else { Color32::from_rgb(0x25, 0x25, 0x2B) }
}
#[allow(non_snake_case)]
pub fn BG_INPUT() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xF3, 0xF5, 0xF8) } else { Color32::from_rgb(0x11, 0x11, 0x14) }
}
#[allow(dead_code, non_snake_case)]
pub fn BG_ISLAND() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xEA, 0xED, 0xF2) } else { Color32::from_rgb(0x06, 0x06, 0x08) }
}

// Soft, almost-faded colorless bubble surface for Cowork agent replies.
#[allow(non_snake_case)]
pub fn BG_AGENT_BUBBLE() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xF4, 0xF5, 0xF8) } else { Color32::from_rgb(0x13, 0x13, 0x16) }
}
#[allow(non_snake_case)]
pub fn BORDER_AGENT_BUBBLE() -> Color32 {
    if is_light_mode() { Color32::from_rgba_unmultiplied(15, 23, 42, 20) } else { Color32::from_rgba_premultiplied(12, 12, 12, 12) }
}

// Hairline borders: subtle white in dark mode, soft slate in light mode.
#[allow(non_snake_case)]
pub fn BORDER_HAIRLINE() -> Color32 {
    if is_light_mode() { Color32::from_rgba_unmultiplied(15, 23, 42, 22) } else { Color32::from_rgba_premultiplied(16, 16, 16, 16) }
}
#[allow(non_snake_case)]
pub fn BORDER_SUBTLE() -> Color32 {
    if is_light_mode() { Color32::from_rgba_unmultiplied(15, 23, 42, 36) } else { Color32::from_rgba_premultiplied(24, 24, 24, 24) }
}
#[allow(non_snake_case)]
pub fn BORDER_STRONG() -> Color32 {
    if is_light_mode() { Color32::from_rgba_unmultiplied(15, 23, 42, 58) } else { Color32::from_rgba_premultiplied(40, 40, 40, 40) }
}
#[allow(dead_code, non_snake_case)]
pub fn BORDER_ISLAND() -> Color32 {
    if is_light_mode() { Color32::from_rgba_unmultiplied(15, 23, 42, 28) } else { Color32::from_rgba_premultiplied(20, 20, 20, 20) }
}

#[allow(non_snake_case)]
pub fn TEXT_PRIMARY() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x09, 0x09, 0x0B) } else { Color32::from_rgb(0xF3, 0xF3, 0xF5) }
}
#[allow(non_snake_case)]
pub fn TEXT_SECONDARY() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x3F, 0x3F, 0x46) } else { Color32::from_rgb(0xB4, 0xB4, 0xBC) }
}
#[allow(non_snake_case)]
pub fn TEXT_MUTED() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x52, 0x52, 0x5B) } else { Color32::from_rgb(0x7C, 0x7C, 0x86) }
}
#[allow(non_snake_case)]
pub fn TEXT_FAINT() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x71, 0x71, 0x7A) } else { Color32::from_rgb(0x52, 0x52, 0x5C) }
}

#[allow(non_snake_case)]
pub fn BRAND_LAVENDER() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x7C, 0x3A, 0xED) } else { Color32::from_rgb(0xD8, 0xB4, 0xFE) }
}
#[allow(dead_code, non_snake_case)]
pub fn BRAND_LAVENDER_LIGHT() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x6D, 0x28, 0xD9) } else { Color32::from_rgb(0xE9, 0xD5, 0xFF) }
}
#[allow(dead_code, non_snake_case)]
pub fn BRAND_LAVENDER_DEEP() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x5B, 0x21, 0xB6) } else { Color32::from_rgb(0xC0, 0x84, 0xFC) }
}

#[allow(non_snake_case)]
pub fn ACCENT_WHITE_BTN() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x11, 0x11, 0x14) } else { Color32::from_rgb(0xF4, 0xF4, 0xF6) }
}
#[allow(dead_code, non_snake_case)]
pub fn ACCENT_WHITE_BTN_HOVER() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x27, 0x27, 0x2A) } else { Color32::from_rgb(0xE4, 0xE4, 0xEA) }
}
#[allow(non_snake_case)]
pub fn ACCENT_WHITE_BTN_TEXT() -> Color32 {
    if is_light_mode() { Color32::WHITE } else { Color32::from_rgb(0x11, 0x11, 0x13) }
}

#[allow(non_snake_case)]
pub fn ACCENT_AMBER() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xB4, 0x53, 0x09) } else { Color32::from_rgb(0xF5, 0x9E, 0x0B) }
}
#[allow(non_snake_case)]
pub fn ACCENT_BLUE() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x00, 0x57, 0xD8) } else { Color32::from_rgb(0x5E, 0x8B, 0xFF) }
}
#[allow(non_snake_case)]
pub fn PORT_TEAL() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x0F, 0x76, 0x6E) } else { Color32::from_rgb(0x4D, 0x7C, 0x8A) }
}
#[allow(non_snake_case)]
pub fn ACCENT_GREEN() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x15, 0x80, 0x3D) } else { Color32::from_rgb(0x34, 0xD3, 0x99) }
}
#[allow(non_snake_case)]
pub fn ACCENT_RED() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0xB9, 0x1C, 0x1C) } else { Color32::from_rgb(0xEF, 0x44, 0x44) }
}
#[allow(non_snake_case)]
pub fn ACCENT_PURPLE() -> Color32 {
    if is_light_mode() { Color32::from_rgb(0x6D, 0x28, 0xD9) } else { Color32::from_rgb(0xA7, 0x8B, 0xFA) }
}

pub fn hover_tint() -> Color32 {
    if is_light_mode() {
        with_alpha(Color32::BLACK, 14)
    } else {
        with_alpha(Color32::WHITE, 14)
    }
}

pub fn card_highlight_bg() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xF0, 0xF4, 0xFF)
    } else {
        Color32::from_rgb(0x19, 0x19, 0x1F)
    }
}

pub fn modal_scrim() -> Color32 {
    if is_light_mode() {
        Color32::from_rgba_unmultiplied(15, 23, 42, 96)
    } else {
        Color32::from_black_alpha(155)
    }
}

pub fn popover_shadow() -> egui::epaint::Shadow {
    egui::epaint::Shadow {
        offset: [0, 10],
        blur: 28,
        spread: 0,
        color: if is_light_mode() {
            Color32::from_rgba_unmultiplied(15, 23, 42, 36)
        } else {
            Color32::from_black_alpha(185)
        },
    }
}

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
    with_alpha(ACCENT_BLUE(), if is_light_mode() { 42 } else { 64 })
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

/// Renders a restrained neutral status pill with a subtle colored dot and label.
pub fn paint_status_pill(ui: &mut egui::Ui, label: &str, dot_color: Color32) {
    egui::Frame::NONE
        .fill(BG_ELEVATED())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::symmetric(8, 2))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 5.0;
                let (dr, _) = ui.allocate_exact_size(egui::vec2(6.0, 6.0), egui::Sense::hover());
                ui.painter().circle_filled(dr.center(), 2.8, dot_color);
                ui.label(egui::RichText::new(label).font(medium_font(10.5)).color(TEXT_SECONDARY()));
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
    apply_theme_mode(ctx, ThemeMode::Dark);
}

pub fn apply_theme_mode(ctx: &egui::Context, mode: ThemeMode) -> bool {
    let light = match mode {
        ThemeMode::Light => true,
        ThemeMode::Dark => false,
        ThemeMode::System => detect_windows_light_theme(),
    };
    IS_LIGHT.store(light, Ordering::Relaxed);

    ctx.set_theme(if light { egui::Theme::Light } else { egui::Theme::Dark });
    ctx.options_mut(|o| {
        o.theme_preference = if light {
            egui::ThemePreference::Light
        } else {
            egui::ThemePreference::Dark
        };
        o.line_scroll_speed = 96.0;
    });

    let mut style = egui::Style::default();
    let mut visuals = if light { Visuals::light() } else { Visuals::dark() };
    visuals.dark_mode = !light;
    visuals.override_text_color = Some(TEXT_PRIMARY());
    visuals.panel_fill = BG_APP();
    visuals.window_fill = BG_CARD();
    visuals.faint_bg_color = BG_ELEVATED();
    visuals.extreme_bg_color = BG_INPUT();
    visuals.code_bg_color = BG_INPUT();
    visuals.hyperlink_color = ACCENT_BLUE();
    visuals.warn_fg_color = ACCENT_AMBER();
    visuals.error_fg_color = ACCENT_RED();

    visuals.window_corner_radius = CornerRadius::same(12);
    visuals.menu_corner_radius = CornerRadius::same(10);
    visuals.window_stroke = Stroke::new(1.0, BORDER_SUBTLE());
    visuals.popup_shadow = popover_shadow();
    visuals.window_shadow = popover_shadow();

    visuals.selection.bg_fill = with_alpha(ACCENT_BLUE(), if light { 54 } else { 76 });
    visuals.selection.stroke = Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 165));

    let inactive_bg = if light {
        Color32::from_rgb(0xFF, 0xFF, 0xFF)
    } else {
        Color32::from_rgb(0x1B, 0x1B, 0x1F)
    };
    let active_bg = if light {
        Color32::from_rgb(0xDC, 0xE2, 0xEC)
    } else {
        Color32::from_rgb(0x2C, 0x2C, 0x33)
    };
    let open_bg = if light {
        Color32::from_rgb(0xE8, 0xEC, 0xF3)
    } else {
        Color32::from_rgb(0x22, 0x22, 0x27)
    };

    visuals.widgets.noninteractive.bg_fill = BG_CARD();
    visuals.widgets.noninteractive.weak_bg_fill = BG_CARD();
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, BORDER_HAIRLINE());
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT_SECONDARY());
    visuals.widgets.noninteractive.corner_radius = CornerRadius::same(10);

    visuals.widgets.inactive.bg_fill = inactive_bg;
    visuals.widgets.inactive.weak_bg_fill = inactive_bg;
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, BORDER_SUBTLE());
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.inactive.corner_radius = CornerRadius::same(8);

    visuals.widgets.hovered.bg_fill = BG_HOVER();
    visuals.widgets.hovered.weak_bg_fill = BG_HOVER();
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.hovered.corner_radius = CornerRadius::same(8);

    visuals.widgets.active.bg_fill = active_bg;
    visuals.widgets.active.weak_bg_fill = active_bg;
    visuals.widgets.active.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.active.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.active.corner_radius = CornerRadius::same(8);

    visuals.widgets.open.bg_fill = open_bg;
    visuals.widgets.open.weak_bg_fill = open_bg;
    visuals.widgets.open.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.open.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.open.corner_radius = CornerRadius::same(8);

    style.visuals = visuals;
    style.interaction.selectable_labels = true;
    style.spacing.item_spacing = egui::vec2(8.0, 7.0);
    style.spacing.button_padding = egui::vec2(10.0, 6.0);
    style.spacing.window_margin = Margin::same(14);
    style.spacing.scroll = egui::style::ScrollStyle {
        floating: true,
        bar_width: 10.0,
        handle_min_length: 32.0,
        bar_inner_margin: 3.0,
        bar_outer_margin: 2.0,
        floating_width: 5.0,
        floating_allocated_width: 6.0,
        foreground_color: true,
        dormant_background_opacity: 0.0,
        active_background_opacity: 0.14,
        interact_background_opacity: 0.28,
        dormant_handle_opacity: 0.35,
        active_handle_opacity: 0.65,
        interact_handle_opacity: 0.92,
    };

    style.text_styles.insert(TextStyle::Heading, bold_font(20.0));
    style.text_styles.insert(TextStyle::Body, regular_font(14.0));
    style.text_styles.insert(TextStyle::Button, medium_font(12.5));
    style.text_styles.insert(TextStyle::Small, regular_font(11.5));
    style.text_styles.insert(TextStyle::Monospace, mono_font(12.5));

    ctx.set_style_of(egui::Theme::Dark, style.clone());
    ctx.set_style_of(egui::Theme::Light, style);
    light
}

/// Renders the 3 Web UI-style Appearance preview cards (`Light`, `Dark`, `System`).
/// Returns `Some(mode)` when the user clicks a card.
pub fn paint_appearance_picker(
    ui: &mut egui::Ui,
    current_theme: &str,
    id_salt: &str,
) -> Option<String> {
    let mut picked = None;
    let cur = ThemeMode::parse(current_theme).as_str();
    let avail = ui.available_width().max(320.0);
    let gap = 12.0;
    let card_w = ((avail - gap * 2.0) / 3.0).clamp(110.0, 220.0);
    let card_h = 104.0;

    let options = [
        ("light", "Light", "Clean bright workspace"),
        ("dark", "Dark", "Low-glare dark workspace"),
        ("system", "System", "Match Windows setting"),
    ];

    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = gap;
        for (mode, label, _sub) in options {
            let selected = cur == mode;
            let (rect, resp) = ui.allocate_exact_size(egui::vec2(card_w, card_h), egui::Sense::click());
            let resp = resp.on_hover_cursor(egui::CursorIcon::PointingHand);
            let bg = if selected {
                card_highlight_bg()
            } else if resp.hovered() {
                BG_HOVER()
            } else {
                BG_CARD()
            };
            let border = if selected {
                Stroke::new(1.5, ACCENT_BLUE())
            } else if resp.hovered() {
                Stroke::new(1.0, BORDER_STRONG())
            } else {
                Stroke::new(1.0, BORDER_SUBTLE())
            };
            ui.painter().rect_filled(rect, CornerRadius::same(12), bg);
            ui.painter().rect_stroke(rect, CornerRadius::same(12), border, egui::StrokeKind::Inside);

            // Mini preview window inside the card.
            let prev = egui::Rect::from_min_max(
                egui::pos2(rect.min.x + 10.0, rect.min.y + 10.0),
                egui::pos2(rect.max.x - 10.0, rect.max.y - 32.0),
            );
            let draw_half = |r: egui::Rect, light_side: bool| {
                let win_bg = if light_side { Color32::from_rgb(0xF7, 0xF8, 0xFA) } else { Color32::from_rgb(0x0E, 0x0E, 0x10) };
                let bar_bg = if light_side { Color32::from_rgb(0xE8, 0xEC, 0xF3) } else { Color32::from_rgb(0x16, 0x16, 0x1A) };
                let line_col = if light_side { Color32::from_rgb(0xC5, 0xCC, 0xD8) } else { Color32::from_rgb(0x36, 0x36, 0x3E) };
                let accent = if light_side { Color32::from_rgb(0x00, 0x57, 0xD8) } else { Color32::from_rgb(0x5E, 0x8B, 0xFF) };
                ui.painter().rect_filled(r, CornerRadius::same(5), win_bg);
                let side = egui::Rect::from_min_max(r.min, egui::pos2((r.min.x + r.width() * 0.30).min(r.max.x), r.max.y));
                ui.painter().rect_filled(side, CornerRadius::same(4), bar_bg);
                if r.width() > 36.0 {
                    let tx = side.max.x + 7.0;
                    let w1 = (r.max.x - tx - 8.0).max(8.0);
                    ui.painter().rect_filled(egui::Rect::from_min_size(egui::pos2(tx, r.min.y + 11.0), egui::vec2(w1 * 0.65, 5.0)), CornerRadius::same(2), line_col);
                    ui.painter().rect_filled(egui::Rect::from_min_size(egui::pos2(tx, r.min.y + 21.0), egui::vec2(w1 * 0.90, 4.0)), CornerRadius::same(2), with_alpha(line_col, 150));
                    ui.painter().rect_filled(egui::Rect::from_min_size(egui::pos2(tx, r.max.y - 16.0), egui::vec2((w1 * 0.45).max(10.0), 8.0)), CornerRadius::same(4), accent);
                }
            };
            match mode {
                "light" => draw_half(prev, true),
                "dark" => draw_half(prev, false),
                _ => {
                    let mid = prev.center().x;
                    draw_half(egui::Rect::from_min_max(prev.min, egui::pos2(mid, prev.max.y)), true);
                    draw_half(egui::Rect::from_min_max(egui::pos2(mid, prev.min.y), prev.max), false);
                }
            }
            ui.painter().rect_stroke(prev, CornerRadius::same(6), Stroke::new(1.0, BORDER_HAIRLINE()), egui::StrokeKind::Inside);

            // Label + selected check.
            let ly = rect.max.y - 16.0;
            ui.painter().text(
                egui::pos2(rect.min.x + 12.0, ly),
                egui::Align2::LEFT_CENTER,
                label,
                if selected { bold_font(12.0) } else { medium_font(12.0) },
                if selected { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
            );
            if selected {
                let cc = egui::pos2(rect.max.x - 18.0, ly);
                ui.painter().circle_filled(cc, 7.5, ACCENT_BLUE());
                crate::ui::icons::paint_check(ui.painter(), cc, 9.0, Color32::WHITE);
            }
            let _ = ui.interact(rect, egui::Id::new((id_salt, mode)), egui::Sense::hover());
            if resp.clicked() {
                picked = Some(mode.to_string());
            }
        }
    });
    picked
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
            blend(ACCENT_GREEN(), Color32::WHITE, 0.12)
        } else {
            ACCENT_GREEN()
        }
    } else if resp.hovered() {
        BG_HOVER()
    } else {
        BG_ELEVATED()
    };
    let track_stroke = if *value {
        Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 180))
    } else {
        Stroke::new(1.0, BORDER_STRONG())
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
    let fill = if interactive { BG_INPUT() } else { BG_ELEVATED() };
    egui::Frame::NONE
        .fill(fill)
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(8))
        .inner_margin(Margin::symmetric(10, 7))
        .show(ui, |ui| {
            ui.set_width((w - 22.0).max(40.0));
            let te = egui::TextEdit::singleline(buf)
                .frame(false)
                .password(password)
                .font(regular_font(12.5))
                .text_color(if interactive { TEXT_PRIMARY() } else { TEXT_MUTED() })
                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                .desired_width(f32::INFINITY)
                .interactive(interactive);
            let r = ui.add(te);
            if r.has_focus() {
                let outer = ui.max_rect().expand2(egui::vec2(10.0, 7.0));
                ui.painter().rect_stroke(
                    outer,
                    CornerRadius::same(8),
                    Stroke::new(1.2, with_alpha(ACCENT_BLUE(), 160)),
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
        .fill(BG_INPUT())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(8))
        .inner_margin(Margin::symmetric(10, 8))
        .show(ui, |ui| {
            ui.set_width((avail - 22.0).max(80.0));
            let te = egui::TextEdit::multiline(buf)
                .frame(false)
                .font(regular_font(12.5))
                .text_color(TEXT_PRIMARY())
                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                .desired_rows(rows)
                .desired_width(f32::INFINITY);
            let r = ui.add(te);
            if r.has_focus() {
                let outer = ui.max_rect().expand2(egui::vec2(10.0, 8.0));
                ui.painter().rect_stroke(
                    outer,
                    CornerRadius::same(8),
                    Stroke::new(1.2, with_alpha(ACCENT_BLUE(), 160)),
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
        ui.label(egui::RichText::new(label).font(medium_font(12.0)).color(TEXT_SECONDARY()));
        if required {
            ui.label(egui::RichText::new("*").font(bold_font(11.5)).color(ACCENT_RED()));
        } else {
            ui.label(egui::RichText::new("optional").font(regular_font(10.5)).color(TEXT_FAINT()));
        }
    });
    if let Some(h) = hint.filter(|s| !s.is_empty()) {
        ui.label(egui::RichText::new(h).font(regular_font(10.5)).color(TEXT_MUTED()));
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
            ui.painter().rect_filled(r, CornerRadius::ZERO, modal_scrim());
            if resp.clicked() {
                dismiss = true;
            }
        });
    dismiss
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn configures_smooth_scroll_speed_and_visible_scrollbar() {
        let ctx = egui::Context::default();
        configure_style_and_fonts(&ctx);
        let speed = ctx.options(|o| o.line_scroll_speed);
        assert!((speed - 96.0).abs() < f32::EPSILON);
        let style = ctx.style_of(egui::Theme::Dark);
        assert!(style.spacing.scroll.bar_width >= 10.0);
        assert!(style.spacing.scroll.dormant_handle_opacity > 0.0);
        assert!(style.spacing.scroll.handle_min_length >= 32.0);
    }

    #[test]
    fn theme_mode_switches_palette_contrast_correctly() {
        assert_eq!(ThemeMode::parse("light"), ThemeMode::Light);
        assert_eq!(ThemeMode::parse("SYSTEM"), ThemeMode::System);
        assert_eq!(ThemeMode::parse("unknown"), ThemeMode::Dark);

        set_light_mode_flag(false);
        let dark_bg = BG_APP();
        let dark_fg = TEXT_PRIMARY();
        let dark_btn = ACCENT_WHITE_BTN();
        assert!(color_luminance(dark_bg) < 0.05);
        assert!(color_luminance(dark_fg) > 0.80);
        assert!(color_luminance(dark_btn) > 0.80);

        set_light_mode_flag(true);
        let light_bg = BG_APP();
        let light_fg = TEXT_PRIMARY();
        let light_btn = ACCENT_WHITE_BTN();
        assert!(color_luminance(light_bg) > 0.85);
        assert!(color_luminance(light_fg) < 0.05);
        assert!(color_luminance(light_btn) < 0.05);

        // Restore default dark flag for parallel tests.
        set_light_mode_flag(false);
    }
}
