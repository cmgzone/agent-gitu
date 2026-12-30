use eframe::egui::{self, Color32, CornerRadius, FontData, FontDefinitions, FontFamily, FontId, Margin, Stroke, TextStyle, Visuals};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, RwLock};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
    System,
    Midnight,
    Warm,
    Forest,
}

impl ThemeMode {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "light" => Self::Light,
            "system" => Self::System,
            "midnight" | "midnight-blue" | "navy" => Self::Midnight,
            "warm" | "sepia" | "paper" => Self::Warm,
            "forest" | "pine" | "evergreen" => Self::Forest,
            _ => Self::Dark,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Dark => "dark",
            Self::Light => "light",
            Self::System => "system",
            Self::Midnight => "midnight",
            Self::Warm => "warm",
            Self::Forest => "forest",
        }
    }

    /// Base light/dark mode understood by the Web UI / server preferences.
    pub fn server_theme(&self) -> &'static str {
        match self {
            Self::Light | Self::Warm => "light",
            Self::Dark | Self::Midnight | Self::Forest => "dark",
            Self::System => "system",
        }
    }
}

static IS_LIGHT: AtomicBool = AtomicBool::new(false);

pub fn is_light_mode() -> bool {
    IS_LIGHT.load(Ordering::Relaxed)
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

#[cfg(test)]
pub fn set_light_mode_flag(light: bool) {
    set_active_palette(Palette::base(light));
}

// ---------------------------------------------------------------------------
// Color Palettes (Curated Appearance Themes)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
pub(crate) struct Palette {
    light: bool,
    bg_app: Color32,
    bg_rail: Color32,
    bg_sidebar: Color32,
    bg_chrome: Color32,
    bg_card: Color32,
    bg_node: Color32,
    bg_node_header: Color32,
    bg_elevated: Color32,
    bg_hover: Color32,
    bg_input: Color32,
    bg_island: Color32,
    bg_agent_bubble: Color32,
    border_agent_bubble: Color32,
    border_hairline: Color32,
    border_subtle: Color32,
    border_strong: Color32,
    border_island: Color32,
    text_primary: Color32,
    text_secondary: Color32,
    text_muted: Color32,
    text_faint: Color32,
    brand_lavender: Color32,
    brand_lavender_light: Color32,
    brand_lavender_deep: Color32,
    accent_white_btn: Color32,
    accent_white_btn_hover: Color32,
    accent_white_btn_text: Color32,
    accent_amber: Color32,
    port_teal: Color32,
    accent_green: Color32,
    accent_red: Color32,
    accent_purple: Color32,
    hover_tint: Color32,
    card_highlight_bg: Color32,
    modal_scrim: Color32,
    shadow_color: Color32,
}

impl Palette {
    fn base(light: bool) -> Self {
        if light {
            Self {
                light: true,
                bg_app: Color32::from_rgb(0xFF, 0xFF, 0xFF),
                bg_rail: Color32::from_rgb(0xF4, 0xF4, 0xF6),
                bg_sidebar: Color32::from_rgb(0xF4, 0xF4, 0xF6),
                bg_chrome: Color32::from_rgb(0xF4, 0xF4, 0xF6),
                bg_card: Color32::from_rgb(0xF8, 0xF8, 0xFA),
                bg_node: Color32::from_rgb(0xFF, 0xFF, 0xFF),
                bg_node_header: Color32::from_rgb(0xF4, 0xF4, 0xF6),
                bg_elevated: Color32::from_rgb(0xEB, 0xEB, 0xEF),
                bg_hover: Color32::from_rgb(0xE4, 0xE4, 0xEA),
                bg_input: Color32::from_rgb(0xF4, 0xF4, 0xF6),
                bg_island: Color32::from_rgb(0xEA, 0xEA, 0xEE),
                bg_agent_bubble: Color32::from_rgb(0xF6, 0xF6, 0xF8),
                border_agent_bubble: Color32::from_rgb(0xE4, 0xE4, 0xE7),
                border_hairline: Color32::from_rgb(0xE4, 0xE4, 0xE7),
                border_subtle: Color32::from_rgb(0xE4, 0xE4, 0xE7),
                border_strong: Color32::from_rgb(0xA1, 0xA1, 0xAA),
                border_island: Color32::from_rgb(0xD4, 0xD4, 0xD8),
                text_primary: Color32::from_rgb(0x09, 0x09, 0x0B),
                text_secondary: Color32::from_rgb(0x3F, 0x3F, 0x46),
                text_muted: Color32::from_rgb(0x52, 0x52, 0x5B),
                text_faint: Color32::from_rgb(0x71, 0x71, 0x7A),
                brand_lavender: Color32::from_rgb(0xA8, 0x55, 0xF7),
                brand_lavender_light: Color32::from_rgb(0xD8, 0xB4, 0xFE),
                brand_lavender_deep: Color32::from_rgb(0x7E, 0x22, 0xCE),
                accent_white_btn: Color32::from_rgb(0x11, 0x11, 0x13),
                accent_white_btn_hover: Color32::from_rgb(0x27, 0x27, 0x2A),
                accent_white_btn_text: Color32::WHITE,
                accent_amber: Color32::from_rgb(0xCA, 0x8A, 0x04),
                port_teal: Color32::from_rgb(0x0F, 0x76, 0x6E),
                accent_green: Color32::from_rgb(0x05, 0x96, 0x69),
                accent_red: Color32::from_rgb(0xDC, 0x26, 0x26),
                accent_purple: Color32::from_rgb(0x93, 0x33, 0xEA),
                hover_tint: Color32::from_rgba_unmultiplied(0, 0, 0, 12),
                card_highlight_bg: Color32::from_rgb(0xEF, 0xF6, 0xFF),
                modal_scrim: Color32::from_rgba_unmultiplied(15, 23, 42, 96),
                shadow_color: Color32::from_rgba_unmultiplied(15, 23, 42, 32),
            }
        } else {
            // Exact Pikpam obsidian neutral-first palette from design spec:
            // neutral-canvas #0C0C0D, neutral-rail #111113, neutral-panel #141416,
            // neutral-card #19191C, neutral-elevated #242428, neutral-border #27272A,
            // neutral-active #F4F4F5, on-surface #F4F5F7, on-surface-variant #A1A8B8,
            // outline #6B7280, emerald #34D399, cobalt #60A5FA, violet #C084FC,
            // amber-avatar #EAB308, error #F87171.
            Self {
                light: false,
                bg_app: Color32::from_rgb(0x0C, 0x0C, 0x0D),
                bg_rail: Color32::from_rgb(0x11, 0x11, 0x13),
                bg_sidebar: Color32::from_rgb(0x11, 0x11, 0x13),
                bg_chrome: Color32::from_rgb(0x11, 0x11, 0x13),
                bg_card: Color32::from_rgb(0x19, 0x19, 0x1C),
                bg_node: Color32::from_rgb(0x19, 0x19, 0x1C),
                bg_node_header: Color32::from_rgb(0x14, 0x14, 0x16),
                bg_elevated: Color32::from_rgb(0x24, 0x24, 0x28),
                bg_hover: Color32::from_rgb(0x1F, 0x1F, 0x24),
                bg_input: Color32::from_rgb(0x14, 0x14, 0x16),
                bg_island: Color32::from_rgb(0x0A, 0x0C, 0x10),
                bg_agent_bubble: Color32::from_rgb(0x14, 0x14, 0x16),
                border_agent_bubble: Color32::from_rgb(0x27, 0x27, 0x2A),
                border_hairline: Color32::from_rgb(0x27, 0x27, 0x2A),
                border_subtle: Color32::from_rgb(0x27, 0x27, 0x2A),
                border_strong: Color32::from_rgb(0x6B, 0x72, 0x80),
                border_island: Color32::from_rgb(0x27, 0x27, 0x2A),
                text_primary: Color32::from_rgb(0xF4, 0xF5, 0xF7),
                text_secondary: Color32::from_rgb(0xD4, 0xD7, 0xE0),
                text_muted: Color32::from_rgb(0xA1, 0xA8, 0xB8),
                text_faint: Color32::from_rgb(0x6B, 0x72, 0x80),
                brand_lavender: Color32::from_rgb(0xD8, 0xB4, 0xFE),
                brand_lavender_light: Color32::from_rgb(0xE9, 0xD5, 0xFF),
                brand_lavender_deep: Color32::from_rgb(0xC0, 0x84, 0xFC),
                accent_white_btn: Color32::from_rgb(0xF4, 0xF4, 0xF5),
                accent_white_btn_hover: Color32::from_rgb(0xE4, 0xE4, 0xE7),
                accent_white_btn_text: Color32::from_rgb(0x11, 0x11, 0x13),
                accent_amber: Color32::from_rgb(0xEA, 0xB3, 0x08),
                port_teal: Color32::from_rgb(0x4D, 0x7C, 0x8A),
                accent_green: Color32::from_rgb(0x34, 0xD3, 0x99),
                accent_red: Color32::from_rgb(0xF8, 0x71, 0x71),
                accent_purple: Color32::from_rgb(0xC0, 0x84, 0xFC),
                hover_tint: Color32::from_rgba_unmultiplied(255, 255, 255, 12),
                card_highlight_bg: Color32::from_rgb(0x1A, 0x1E, 0x29),
                modal_scrim: Color32::from_rgba_unmultiplied(0, 0, 0, 160),
                shadow_color: Color32::from_rgba_unmultiplied(0, 0, 0, 195),
            }
        }
    }

    fn midnight() -> Self {
        Self {
            light: false,
            bg_app: Color32::from_rgb(0x07, 0x0B, 0x16),
            bg_rail: Color32::from_rgb(0x05, 0x08, 0x11),
            bg_sidebar: Color32::from_rgb(0x0B, 0x12, 0x24),
            bg_chrome: Color32::from_rgb(0x07, 0x0B, 0x16),
            bg_card: Color32::from_rgb(0x0F, 0x17, 0x2A),
            bg_node: Color32::from_rgb(0x0F, 0x17, 0x2A),
            bg_node_header: Color32::from_rgb(0x0B, 0x12, 0x24),
            bg_elevated: Color32::from_rgb(0x16, 0x20, 0x36),
            bg_hover: Color32::from_rgb(0x1E, 0x2C, 0x48),
            bg_input: Color32::from_rgb(0x0A, 0x10, 0x20),
            bg_island: Color32::from_rgb(0x04, 0x07, 0x0F),
            bg_agent_bubble: Color32::from_rgb(0x0C, 0x14, 0x28),
            border_agent_bubble: Color32::from_rgba_premultiplied(12, 16, 26, 12),
            border_hairline: Color32::from_rgba_premultiplied(18, 24, 38, 18),
            border_subtle: Color32::from_rgba_premultiplied(26, 34, 54, 26),
            border_strong: Color32::from_rgba_premultiplied(44, 56, 86, 48),
            border_island: Color32::from_rgba_premultiplied(14, 20, 34, 14),
            text_primary: Color32::from_rgb(0xEE, 0xF3, 0xFF),
            text_secondary: Color32::from_rgb(0xBC, 0xC9, 0xE2),
            text_muted: Color32::from_rgb(0x86, 0x97, 0xB6),
            text_faint: Color32::from_rgb(0x5E, 0x6F, 0x8E),
            brand_lavender: Color32::from_rgb(0xBC, 0xD2, 0xFF),
            brand_lavender_light: Color32::from_rgb(0xD9, 0xE6, 0xFF),
            brand_lavender_deep: Color32::from_rgb(0x8F, 0xB2, 0xFF),
            accent_white_btn: Color32::from_rgb(0xEA, 0xF1, 0xFF),
            accent_white_btn_hover: Color32::from_rgb(0xD2, 0xE0, 0xFF),
            accent_white_btn_text: Color32::from_rgb(0x08, 0x10, 0x20),
            accent_amber: Color32::from_rgb(0xF5, 0xB7, 0x4A),
            port_teal: Color32::from_rgb(0x4D, 0xC6, 0xD9),
            accent_green: Color32::from_rgb(0x45, 0xD6, 0xA3),
            accent_red: Color32::from_rgb(0xFF, 0x6B, 0x7A),
            accent_purple: Color32::from_rgb(0xB3, 0x9C, 0xFF),
            hover_tint: Color32::from_rgba_unmultiplied(170, 200, 255, 22),
            card_highlight_bg: Color32::from_rgb(0x14, 0x22, 0x42),
            modal_scrim: Color32::from_rgba_unmultiplied(2, 5, 12, 170),
            shadow_color: Color32::from_rgba_unmultiplied(0, 0, 0, 200),
        }
    }

    fn warm() -> Self {
        let border = |a: u8| Color32::from_rgba_unmultiplied(66, 46, 24, a);
        Self {
            light: true,
            bg_app: Color32::from_rgb(0xF7, 0xF2, 0xE8),
            bg_rail: Color32::from_rgb(0xEE, 0xE3, 0xD1),
            bg_sidebar: Color32::from_rgb(0xFF, 0xFB, 0xF2),
            bg_chrome: Color32::from_rgb(0xEE, 0xE3, 0xD1),
            bg_card: Color32::from_rgb(0xFF, 0xFD, 0xF8),
            bg_node: Color32::from_rgb(0xFF, 0xFD, 0xF8),
            bg_node_header: Color32::from_rgb(0xF4, 0xEB, 0xDB),
            bg_elevated: Color32::from_rgb(0xF0, 0xE5, 0xD2),
            bg_hover: Color32::from_rgb(0xE6, 0xD7, 0xBE),
            bg_input: Color32::from_rgb(0xF5, 0xED, 0xDF),
            bg_island: Color32::from_rgb(0xE8, 0xDC, 0xC6),
            bg_agent_bubble: Color32::from_rgb(0xF5, 0xEE, 0xE1),
            border_agent_bubble: border(20),
            border_hairline: border(22),
            border_subtle: border(36),
            border_strong: border(58),
            border_island: border(28),
            text_primary: Color32::from_rgb(0x2A, 0x21, 0x18),
            text_secondary: Color32::from_rgb(0x4E, 0x41, 0x33),
            text_muted: Color32::from_rgb(0x6E, 0x5E, 0x4A),
            text_faint: Color32::from_rgb(0x8A, 0x79, 0x62),
            brand_lavender: Color32::from_rgb(0xA2, 0x4E, 0x1E),
            brand_lavender_light: Color32::from_rgb(0xB9, 0x5C, 0x27),
            brand_lavender_deep: Color32::from_rgb(0x80, 0x3B, 0x12),
            accent_white_btn: Color32::from_rgb(0x2A, 0x21, 0x18),
            accent_white_btn_hover: Color32::from_rgb(0x42, 0x35, 0x28),
            accent_white_btn_text: Color32::from_rgb(0xFF, 0xFA, 0xF1),
            accent_amber: Color32::from_rgb(0xA1, 0x48, 0x0A),
            port_teal: Color32::from_rgb(0x0F, 0x76, 0x6E),
            accent_green: Color32::from_rgb(0x2F, 0x7D, 0x46),
            accent_red: Color32::from_rgb(0xB3, 0x26, 0x1E),
            accent_purple: Color32::from_rgb(0x7A, 0x3E, 0x9D),
            hover_tint: Color32::from_rgba_unmultiplied(60, 42, 20, 14),
            card_highlight_bg: Color32::from_rgb(0xFA, 0xEB, 0xD0),
            modal_scrim: Color32::from_rgba_unmultiplied(30, 20, 10, 96),
            shadow_color: Color32::from_rgba_unmultiplied(60, 42, 20, 40),
        }
    }

    fn forest() -> Self {
        let border = |r: u8, g: u8, b: u8, a: u8| Color32::from_rgba_premultiplied(r, g, b, a);
        Self {
            light: false,
            bg_app: Color32::from_rgb(0x07, 0x11, 0x0C),
            bg_rail: Color32::from_rgb(0x05, 0x0C, 0x08),
            bg_sidebar: Color32::from_rgb(0x0B, 0x18, 0x12),
            bg_chrome: Color32::from_rgb(0x07, 0x11, 0x0C),
            bg_card: Color32::from_rgb(0x0F, 0x1F, 0x18),
            bg_node: Color32::from_rgb(0x0F, 0x1F, 0x18),
            bg_node_header: Color32::from_rgb(0x0B, 0x18, 0x12),
            bg_elevated: Color32::from_rgb(0x15, 0x2B, 0x20),
            bg_hover: Color32::from_rgb(0x1D, 0x3B, 0x2C),
            bg_input: Color32::from_rgb(0x09, 0x15, 0x0F),
            bg_island: Color32::from_rgb(0x03, 0x09, 0x06),
            bg_agent_bubble: Color32::from_rgb(0x0C, 0x1B, 0x14),
            border_agent_bubble: border(14, 24, 18, 14),
            border_hairline: border(20, 32, 25, 20),
            border_subtle: border(28, 42, 33, 28),
            border_strong: border(46, 66, 52, 50),
            border_island: border(16, 28, 20, 16),
            text_primary: Color32::from_rgb(0xEA, 0xF5, 0xEE),
            text_secondary: Color32::from_rgb(0xB8, 0xCE, 0xC1),
            text_muted: Color32::from_rgb(0x88, 0x9F, 0x92),
            text_faint: Color32::from_rgb(0x60, 0x78, 0x6B),
            brand_lavender: Color32::from_rgb(0xB4, 0xEA, 0xC7),
            brand_lavender_light: Color32::from_rgb(0xD4, 0xF5, 0xDF),
            brand_lavender_deep: Color32::from_rgb(0x7F, 0xD6, 0x9F),
            accent_white_btn: Color32::from_rgb(0xEE, 0xF8, 0xF1),
            accent_white_btn_hover: Color32::from_rgb(0xD6, 0xEB, 0xDC),
            accent_white_btn_text: Color32::from_rgb(0x07, 0x11, 0x0C),
            accent_amber: Color32::from_rgb(0xF2, 0xB8, 0x4B),
            port_teal: Color32::from_rgb(0x4F, 0xD1, 0xC5),
            accent_green: Color32::from_rgb(0x4A, 0xDE, 0x80),
            accent_red: Color32::from_rgb(0xF8, 0x71, 0x71),
            accent_purple: Color32::from_rgb(0xA7, 0x8B, 0xFA),
            hover_tint: Color32::from_rgba_unmultiplied(190, 255, 215, 20),
            card_highlight_bg: Color32::from_rgb(0x13, 0x2A, 0x20),
            modal_scrim: Color32::from_rgba_unmultiplied(0, 6, 3, 165),
            shadow_color: Color32::from_rgba_unmultiplied(0, 0, 0, 195),
        }
    }
}

impl ThemeMode {
    pub fn palette(&self) -> Palette {
        match self {
            Self::Light => Palette::base(true),
            Self::Dark => Palette::base(false),
            Self::System => Palette::base(detect_windows_light_theme()),
            Self::Midnight => Palette::midnight(),
            Self::Warm => Palette::warm(),
            Self::Forest => Palette::forest(),
        }
    }
}

static ACTIVE_PALETTE: RwLock<Option<Palette>> = RwLock::new(None);

fn set_active_palette(p: Palette) {
    IS_LIGHT.store(p.light, Ordering::Relaxed);
    if let Ok(mut guard) = ACTIVE_PALETTE.write() {
        *guard = Some(p);
    }
}

fn palette() -> Palette {
    if let Ok(guard) = ACTIVE_PALETTE.read() {
        if let Some(p) = *guard {
            return p;
        }
    }
    Palette::base(IS_LIGHT.load(Ordering::Relaxed))
}

// ---------------------------------------------------------------------------
// Accent Color
// ---------------------------------------------------------------------------

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum AccentColor {
    #[default]
    Blue,
    Violet,
    Emerald,
    Amber,
    Rose,
}

impl AccentColor {
    pub const ALL: [AccentColor; 5] = [
        AccentColor::Blue,
        AccentColor::Violet,
        AccentColor::Emerald,
        AccentColor::Amber,
        AccentColor::Rose,
    ];

    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "violet" | "purple" => Self::Violet,
            "emerald" | "green" => Self::Emerald,
            "amber" | "orange" => Self::Amber,
            "rose" | "pink" => Self::Rose,
            _ => Self::Blue,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Blue => "blue",
            Self::Violet => "violet",
            Self::Emerald => "emerald",
            Self::Amber => "amber",
            Self::Rose => "rose",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Blue => "Blue",
            Self::Violet => "Violet",
            Self::Emerald => "Emerald",
            Self::Amber => "Amber",
            Self::Rose => "Rose",
        }
    }

    pub fn color(&self, light: bool) -> Color32 {
        match (self, light) {
            (Self::Blue, true) => Color32::from_rgb(0x25, 0x63, 0xEB),
            (Self::Blue, false) => Color32::from_rgb(0x60, 0xA5, 0xFA),
            (Self::Violet, true) => Color32::from_rgb(0x7E, 0x22, 0xCE),
            (Self::Violet, false) => Color32::from_rgb(0xC0, 0x84, 0xFC),
            (Self::Emerald, true) => Color32::from_rgb(0x05, 0x96, 0x69),
            (Self::Emerald, false) => Color32::from_rgb(0x34, 0xD3, 0x99),
            (Self::Amber, true) => Color32::from_rgb(0xEA, 0x58, 0x0C),
            (Self::Amber, false) => Color32::from_rgb(0xFF, 0x6B, 0x2C),
            (Self::Rose, true) => Color32::from_rgb(0xBE, 0x18, 0x5D),
            (Self::Rose, false) => Color32::from_rgb(0xFB, 0x71, 0x85),
        }
    }
}

static ACCENT_CHOICE: AtomicU8 = AtomicU8::new(0);

pub fn set_accent_color(raw: &str) -> AccentColor {
    let accent = AccentColor::parse(raw);
    ACCENT_CHOICE.store(accent as u8, Ordering::Relaxed);
    accent
}

pub fn current_accent_color() -> AccentColor {
    match ACCENT_CHOICE.load(Ordering::Relaxed) {
        1 => AccentColor::Violet,
        2 => AccentColor::Emerald,
        3 => AccentColor::Amber,
        4 => AccentColor::Rose,
        _ => AccentColor::Blue,
    }
}

// ---------------------------------------------------------------------------
// Interface Scale
// ---------------------------------------------------------------------------

pub const UI_SCALES: &[(&str, &str, &str)] = &[
    ("compact", "Compact", "90%"),
    ("default", "Default", "100%"),
    ("large", "Large", "110%"),
    ("xlarge", "Extra large", "120%"),
];

pub fn normalize_ui_scale(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "compact" | "small" | "90" | "90%" => "compact",
        "large" | "110" | "110%" => "large",
        "xlarge" | "xl" | "extra-large" | "120" | "120%" => "xlarge",
        _ => "default",
    }
}

pub fn ui_scale_factor(scale: &str) -> f32 {
    match normalize_ui_scale(scale) {
        "compact" => 0.9,
        "large" => 1.1,
        "xlarge" => 1.2,
        _ => 1.0,
    }
}

pub fn apply_ui_scale(ctx: &egui::Context, scale: &str) {
    ctx.set_zoom_factor(ui_scale_factor(scale));
}

// Dynamic appearance palette, border, and ink system.
#[allow(non_snake_case)]
pub fn BG_APP() -> Color32 {
    palette().bg_app
}
#[allow(non_snake_case)]
pub fn BG_RAIL() -> Color32 {
    palette().bg_rail
}
#[allow(non_snake_case)]
pub fn BG_SIDEBAR() -> Color32 {
    palette().bg_sidebar
}
#[allow(non_snake_case)]
pub fn BG_CHROME() -> Color32 {
    palette().bg_chrome
}
#[allow(non_snake_case)]
pub fn BG_CARD() -> Color32 {
    palette().bg_card
}
#[allow(non_snake_case)]
pub fn BG_NODE() -> Color32 {
    palette().bg_node
}
#[allow(non_snake_case)]
pub fn BG_NODE_HEADER() -> Color32 {
    palette().bg_node_header
}
#[allow(non_snake_case)]
pub fn BG_ELEVATED() -> Color32 {
    palette().bg_elevated
}
#[allow(non_snake_case)]
pub fn BG_HOVER() -> Color32 {
    palette().bg_hover
}
#[allow(non_snake_case)]
pub fn BG_INPUT() -> Color32 {
    palette().bg_input
}
#[allow(dead_code, non_snake_case)]
pub fn BG_ISLAND() -> Color32 {
    palette().bg_island
}

// Soft, almost-faded colorless bubble surface for Cowork agent replies.
#[allow(non_snake_case)]
pub fn BG_AGENT_BUBBLE() -> Color32 {
    palette().bg_agent_bubble
}
#[allow(non_snake_case)]
pub fn BORDER_AGENT_BUBBLE() -> Color32 {
    palette().border_agent_bubble
}

// Hairline borders: subtle white in dark mode, soft slate in light mode.
#[allow(non_snake_case)]
pub fn BORDER_HAIRLINE() -> Color32 {
    palette().border_hairline
}
#[allow(non_snake_case)]
pub fn BORDER_SUBTLE() -> Color32 {
    palette().border_subtle
}
#[allow(non_snake_case)]
pub fn BORDER_STRONG() -> Color32 {
    palette().border_strong
}
#[allow(dead_code, non_snake_case)]
pub fn BORDER_ISLAND() -> Color32 {
    palette().border_island
}

#[allow(non_snake_case)]
pub fn TEXT_PRIMARY() -> Color32 {
    palette().text_primary
}
#[allow(non_snake_case)]
pub fn TEXT_SECONDARY() -> Color32 {
    palette().text_secondary
}
#[allow(non_snake_case)]
pub fn TEXT_MUTED() -> Color32 {
    palette().text_muted
}
#[allow(non_snake_case)]
pub fn TEXT_FAINT() -> Color32 {
    palette().text_faint
}

// Cowork workspace polish tokens. Light mode keeps the existing palette.
#[allow(non_snake_case)]
pub fn COWORK_CANVAS() -> Color32 {
    if is_light_mode() { BG_APP() } else { Color32::from_rgb(0x11, 0x12, 0x14) }
}
#[allow(non_snake_case)]
pub fn COWORK_SIDEBAR() -> Color32 {
    if is_light_mode() { BG_SIDEBAR() } else { Color32::from_rgb(0x14, 0x15, 0x19) }
}
#[allow(non_snake_case)]
pub fn COWORK_BUBBLE() -> Color32 {
    if is_light_mode() { BG_AGENT_BUBBLE() } else { Color32::from_rgb(0x1F, 0x20, 0x24) }
}
#[allow(non_snake_case)]
pub fn COWORK_BUBBLE_EDGE() -> Color32 {
    if is_light_mode() { BORDER_AGENT_BUBBLE() } else { Color32::from_rgba_unmultiplied(255, 255, 255, 13) }
}
#[allow(non_snake_case)]
pub fn COWORK_DIVIDER() -> Color32 {
    if is_light_mode() { BORDER_HAIRLINE() } else { Color32::from_rgb(0x22, 0x25, 0x2D) }
}
#[allow(non_snake_case)]
pub fn COWORK_CONTROL_BORDER() -> Color32 {
    if is_light_mode() { BORDER_SUBTLE() } else { Color32::from_rgb(0x26, 0x29, 0x32) }
}
#[allow(non_snake_case)]
pub fn COWORK_COMPOSER_BORDER() -> Color32 {
    if is_light_mode() { BORDER_SUBTLE() } else { Color32::from_rgb(0x2A, 0x2D, 0x36) }
}
#[allow(non_snake_case)]
pub fn COWORK_ACTIVE() -> Color32 {
    if is_light_mode() { BG_ELEVATED() } else { Color32::from_rgb(0x1E, 0x20, 0x28) }
}
#[allow(non_snake_case)]
pub fn COWORK_TEXT() -> Color32 {
    if is_light_mode() { TEXT_PRIMARY() } else { Color32::from_rgb(0xF0, 0xF0, 0xF4) }
}
#[allow(non_snake_case)]
pub fn COWORK_STRONG() -> Color32 {
    if is_light_mode() { TEXT_PRIMARY() } else { Color32::WHITE }
}
#[allow(non_snake_case)]
pub fn COWORK_MUTED() -> Color32 {
    if is_light_mode() { TEXT_MUTED() } else { Color32::from_rgb(0x85, 0x85, 0x8E) }
}
#[allow(non_snake_case)]
pub fn COWORK_SOFT() -> Color32 {
    if is_light_mode() { TEXT_SECONDARY() } else { Color32::from_rgb(0xB8, 0xBD, 0xC7) }
}
#[allow(non_snake_case)]
pub fn COWORK_LINK() -> Color32 {
    if is_light_mode() { ACCENT_BLUE() } else { Color32::from_rgb(0x7A, 0xA2, 0xF7) }
}

#[allow(non_snake_case)]
pub fn BRAND_LAVENDER() -> Color32 {
    palette().brand_lavender
}
#[allow(dead_code, non_snake_case)]
pub fn BRAND_LAVENDER_LIGHT() -> Color32 {
    palette().brand_lavender_light
}
#[allow(dead_code, non_snake_case)]
pub fn BRAND_LAVENDER_DEEP() -> Color32 {
    palette().brand_lavender_deep
}

#[allow(non_snake_case)]
pub fn ACCENT_WHITE_BTN() -> Color32 {
    palette().accent_white_btn
}
#[allow(dead_code, non_snake_case)]
pub fn ACCENT_WHITE_BTN_HOVER() -> Color32 {
    palette().accent_white_btn_hover
}
#[allow(non_snake_case)]
pub fn ACCENT_WHITE_BTN_TEXT() -> Color32 {
    palette().accent_white_btn_text
}

#[allow(non_snake_case)]
pub fn ACCENT_AMBER() -> Color32 {
    palette().accent_amber
}
#[allow(non_snake_case)]
pub fn ACCENT_BLUE() -> Color32 {
    current_accent_color().color(palette().light)
}
#[allow(non_snake_case)]
pub fn PORT_TEAL() -> Color32 {
    palette().port_teal
}
#[allow(non_snake_case)]
pub fn ACCENT_GREEN() -> Color32 {
    palette().accent_green
}
#[allow(non_snake_case)]
pub fn ACCENT_RED() -> Color32 {
    palette().accent_red
}
#[allow(non_snake_case)]
pub fn ACCENT_PURPLE() -> Color32 {
    palette().accent_purple
}

// Semantic container & accent tokens matching the Pikpam curved-canvas design system.
#[allow(dead_code, non_snake_case)]
pub fn ACCENT_PRIMARY() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xEA, 0x58, 0x0C)
    } else {
        Color32::from_rgb(0xFF, 0x6B, 0x2C)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn ACCENT_COBALT() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0x25, 0x63, 0xEB)
    } else {
        Color32::from_rgb(0x60, 0xA5, 0xFA)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn EMERALD_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xEC, 0xFD, 0xF5)
    } else {
        Color32::from_rgb(0x11, 0x32, 0x27)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn ON_EMERALD_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0x04, 0x78, 0x57)
    } else {
        Color32::from_rgb(0x6E, 0xE7, 0xB7)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn COBALT_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xEF, 0xF6, 0xFF)
    } else {
        Color32::from_rgb(0x16, 0x26, 0x42)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn ON_COBALT_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0x1D, 0x4E, 0xD8)
    } else {
        Color32::from_rgb(0x93, 0xC5, 0xFD)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn VIOLET_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xF5, 0xF3, 0xFF)
    } else {
        Color32::from_rgb(0x29, 0x19, 0x3D)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn ON_VIOLET_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0x6D, 0x28, 0xD9)
    } else {
        Color32::from_rgb(0xD8, 0xB4, 0xFE)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn PRIMARY_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xFF, 0xF7, 0xED)
    } else {
        Color32::from_rgb(0x3B, 0x1B, 0x0E)
    }
}
#[allow(dead_code, non_snake_case)]
pub fn ON_PRIMARY_CONTAINER() -> Color32 {
    if is_light_mode() {
        Color32::from_rgb(0xC2, 0x41, 0x0C)
    } else {
        Color32::from_rgb(0xFF, 0xB5, 0x9A)
    }
}

pub fn hover_tint() -> Color32 {
    palette().hover_tint
}

pub fn card_highlight_bg() -> Color32 {
    palette().card_highlight_bg
}

pub fn modal_scrim() -> Color32 {
    palette().modal_scrim
}

pub fn popover_shadow() -> egui::epaint::Shadow {
    egui::epaint::Shadow {
        offset: [0, 10],
        blur: 28,
        spread: 0,
        color: palette().shadow_color,
    }
}

pub const RAIL_WIDTH: f32 = 56.0;
pub const SIDEBAR_WIDTH: f32 = 248.0;
pub const CHROME_HEIGHT: f32 = 32.0;
pub const TABBAR_HEIGHT: f32 = 44.0;
pub const CANVAS_RADIUS: u8 = 24;
pub const SHELL_GUTTER: f32 = 8.0;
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

/// Paints the signature Pikpam curved canvas surface (`#0C0C0D`, 24px radius, 1px `#27272A` border).
pub fn paint_curved_canvas(painter: &egui::Painter, rect: egui::Rect) {
    paint_curved_surface(painter, rect, CANVAS_RADIUS);
}

/// Paints a curved canvas surface with a chosen corner radius (e.g., 24px main canvas or 18px side drawer).
pub fn paint_curved_surface(painter: &egui::Painter, rect: egui::Rect, radius: u8) {
    let r = CornerRadius::same(radius);
    painter.rect_filled(rect, r, BG_APP());
    painter.rect_stroke(rect, r, Stroke::new(1.0, BORDER_SUBTLE()), egui::StrokeKind::Inside);
}

/// Renders a workspace screen inside the unified `#111113` rail shell with an inset
/// curved `#0C0C0D` (`24px` radius, `1px #27272A` border) main canvas frame.
pub fn show_curved_workspace_panel<R>(
    ctx: &egui::Context,
    inner_margin: Margin,
    add_contents: impl FnOnce(&mut egui::Ui) -> R,
) -> R {
    egui::CentralPanel::default()
        .frame(
            egui::Frame::NONE
                .fill(BG_RAIL())
                .inner_margin(Margin {
                    left: 0,
                    right: SHELL_GUTTER as i8,
                    top: 0,
                    bottom: SHELL_GUTTER as i8,
                }),
        )
        .show(ctx, |ui| {
            let canvas_rect = ui.max_rect();
            paint_curved_canvas(ui.painter(), canvas_rect);
            let content_rect = egui::Rect::from_min_max(
                egui::pos2(
                    canvas_rect.min.x + inner_margin.left as f32,
                    canvas_rect.min.y + inner_margin.top as f32,
                ),
                egui::pos2(
                    canvas_rect.max.x - inner_margin.right as f32,
                    canvas_rect.max.y - inner_margin.bottom as f32,
                ),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(content_rect), |ui| {
                ui.set_clip_rect(canvas_rect.shrink(1.0));
                add_contents(ui)
            })
            .inner
        })
        .inner
}

/// Renders a pill-shaped semantic status badge (`badge-status-emerald` style) with colored container & dot.
pub fn paint_status_pill(ui: &mut egui::Ui, label: &str, dot_color: Color32) {
    let (fill, text_color) = if dot_color == ACCENT_GREEN() {
        (EMERALD_CONTAINER(), ON_EMERALD_CONTAINER())
    } else if dot_color == ACCENT_BLUE() || dot_color == ACCENT_COBALT() {
        (COBALT_CONTAINER(), ON_COBALT_CONTAINER())
    } else if dot_color == ACCENT_PURPLE() || dot_color == BRAND_LAVENDER() {
        (VIOLET_CONTAINER(), ON_VIOLET_CONTAINER())
    } else if dot_color == ACCENT_AMBER() || dot_color == ACCENT_PRIMARY() {
        (PRIMARY_CONTAINER(), ON_PRIMARY_CONTAINER())
    } else if dot_color == ACCENT_RED() {
        let red_bg = if is_light_mode() {
            Color32::from_rgb(0xFE, 0xF2, 0xF2)
        } else {
            Color32::from_rgb(0x3B, 0x15, 0x19)
        };
        let red_fg = if is_light_mode() {
            Color32::from_rgb(0xB9, 0x1C, 0x1C)
        } else {
            Color32::from_rgb(0xFC, 0xA5, 0xA5)
        };
        (red_bg, red_fg)
    } else {
        (BG_ELEVATED(), TEXT_MUTED())
    };
    egui::Frame::NONE
        .fill(fill)
        .corner_radius(CornerRadius::same(99))
        .inner_margin(Margin::symmetric(9, 3))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 5.0;
                let (dr, _) = ui.allocate_exact_size(egui::vec2(6.0, 6.0), egui::Sense::hover());
                ui.painter().circle_filled(dr.center(), 3.0, dot_color);
                ui.label(egui::RichText::new(label).font(medium_font(11.0)).color(text_color));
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

    // Monospace: JetBrains Mono primary + Cascadia Code/Mono + Consolas fallback.
    let default_mono: Vec<String> = fonts
        .families
        .get(&FontFamily::Monospace)
        .cloned()
        .unwrap_or_default();
    let mut mono_chain = vec!["jetbrains_mono".to_string()];
    if let Some(cascadia) = try_load_system_font(&[
        r"C:\Windows\Fonts\CascadiaMono.ttf",
        r"C:\Windows\Fonts\CascadiaCode.ttf",
    ]) {
        fonts.font_data.insert("cascadia_mono".into(), cascadia);
        mono_chain.push("cascadia_mono".to_string());
    }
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
    let palette = mode.palette();
    let light = palette.light;
    set_active_palette(palette);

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

    visuals.window_corner_radius = CornerRadius::same(16);
    visuals.menu_corner_radius = CornerRadius::same(12);
    visuals.window_stroke = Stroke::new(1.0, BORDER_SUBTLE());
    visuals.popup_shadow = popover_shadow();
    visuals.window_shadow = popover_shadow();

    visuals.selection.bg_fill = with_alpha(ACCENT_BLUE(), if light { 54 } else { 76 });
    visuals.selection.stroke = Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 165));

    let inactive_bg = BG_CARD();
    let active_bg = BG_ELEVATED();
    let open_bg = BG_ELEVATED();

    visuals.widgets.noninteractive.bg_fill = BG_CARD();
    visuals.widgets.noninteractive.weak_bg_fill = BG_CARD();
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, BORDER_HAIRLINE());
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT_SECONDARY());
    visuals.widgets.noninteractive.corner_radius = CornerRadius::same(12);

    visuals.widgets.inactive.bg_fill = inactive_bg;
    visuals.widgets.inactive.weak_bg_fill = inactive_bg;
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, BORDER_SUBTLE());
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.inactive.corner_radius = CornerRadius::same(10);

    visuals.widgets.hovered.bg_fill = BG_ELEVATED();
    visuals.widgets.hovered.weak_bg_fill = BG_ELEVATED();
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.hovered.corner_radius = CornerRadius::same(10);

    visuals.widgets.active.bg_fill = active_bg;
    visuals.widgets.active.weak_bg_fill = active_bg;
    visuals.widgets.active.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.active.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.active.corner_radius = CornerRadius::same(10);

    visuals.widgets.open.bg_fill = open_bg;
    visuals.widgets.open.weak_bg_fill = open_bg;
    visuals.widgets.open.bg_stroke = Stroke::new(1.0, BORDER_STRONG());
    visuals.widgets.open.fg_stroke = Stroke::new(1.0, TEXT_PRIMARY());
    visuals.widgets.open.corner_radius = CornerRadius::same(10);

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

fn paint_theme_preview(painter: &egui::Painter, r: egui::Rect, mode: ThemeMode) {
    let p = mode.palette();
    let accent = current_accent_color().color(p.light);
    painter.rect_filled(r, CornerRadius::same(5), p.bg_app);
    let top_h = (r.height() * 0.16).clamp(5.0, 9.0);
    let top = egui::Rect::from_min_size(r.min, egui::vec2(r.width(), top_h));
    painter.rect_filled(
        top,
        CornerRadius { nw: 5, ne: 5, sw: 0, se: 0 },
        p.bg_chrome,
    );
    let side = egui::Rect::from_min_max(
        egui::pos2(r.min.x, r.min.y + top_h),
        egui::pos2((r.min.x + r.width() * 0.30).min(r.max.x), r.max.y),
    );
    painter.rect_filled(
        side,
        CornerRadius { nw: 0, ne: 0, sw: 5, se: 0 },
        p.bg_sidebar,
    );
    if r.width() > 46.0 {
        let tx = side.max.x + 6.0;
        let w1 = (r.max.x - tx - 7.0).max(8.0);
        let content_top = r.min.y + top_h + 5.0;
        let card = egui::Rect::from_min_size(
            egui::pos2(tx, content_top),
            egui::vec2(w1, (r.max.y - content_top - 5.0).max(8.0)),
        );
        painter.rect_filled(card, CornerRadius::same(4), p.bg_card);
        painter.rect_stroke(
            card,
            CornerRadius::same(4),
            Stroke::new(0.7, p.border_hairline),
            egui::StrokeKind::Inside,
        );
        if card.width() > 16.0 {
            let inner_w = (w1 - 10.0).max(6.0);
            painter.rect_filled(
                egui::Rect::from_min_size(
                    egui::pos2(card.min.x + 5.0, card.min.y + 5.0),
                    egui::vec2(inner_w * 0.58, 4.5),
                ),
                CornerRadius::same(2),
                p.text_primary,
            );
            painter.rect_filled(
                egui::Rect::from_min_size(
                    egui::pos2(card.min.x + 5.0, card.min.y + 13.0),
                    egui::vec2(inner_w * 0.82, 3.0),
                ),
                CornerRadius::same(2),
                with_alpha(p.text_secondary, 160),
            );
            painter.rect_filled(
                egui::Rect::from_min_size(
                    egui::pos2(card.min.x + 5.0, card.max.y - 12.0),
                    egui::vec2((inner_w * 0.45).clamp(10.0, 32.0), 7.0),
                ),
                CornerRadius::same(4),
                accent,
            );
        }
    }
}

/// Renders appearance preview cards (Light, Dark, System + curated palettes).
/// Returns `Some(mode)` when the user clicks a card.
pub fn paint_appearance_picker(
    ui: &mut egui::Ui,
    current_theme: &str,
    id_salt: &str,
) -> Option<String> {
    let mut picked = None;
    let cur = ThemeMode::parse(current_theme).as_str();
    let avail = ui.available_width().max(300.0);
    let gap = 12.0;
    let cols = if avail >= 540.0 {
        3.0
    } else if avail >= 360.0 {
        2.0
    } else {
        1.0
    };
    let card_w = ((avail - gap * (cols - 1.0)) / cols).clamp(110.0, 200.0);
    let card_h = 98.0;

    let options = [
        ("light", "Light", "Clean bright workspace"),
        ("dark", "Dark", "Low-glare charcoal workspace"),
        ("system", "System", "Match your Windows setting"),
        ("midnight", "Midnight", "Deep navy focus palette"),
        ("warm", "Warm", "Soft paper with terracotta ink"),
        ("forest", "Forest", "Calm pine-green workspace"),
    ];

    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = egui::vec2(gap, gap);
        for (mode, label, subtitle) in options {
            let selected = cur == mode;
            let (rect, _) = ui.allocate_exact_size(egui::vec2(card_w, card_h), egui::Sense::empty());
            let resp = ui
                .interact(rect, egui::Id::new((id_salt, mode)), egui::Sense::click())
                .on_hover_cursor(egui::CursorIcon::PointingHand)
                .on_hover_text(subtitle);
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
                egui::pos2(rect.min.x + 9.0, rect.min.y + 9.0),
                egui::pos2(rect.max.x - 9.0, rect.max.y - 30.0),
            );
            if mode == "system" {
                let mid = prev.center().x;
                let left = egui::Rect::from_min_max(prev.min, egui::pos2(mid, prev.max.y));
                let right = egui::Rect::from_min_max(egui::pos2(mid, prev.min.y), prev.max);
                let left_painter = ui.painter().with_clip_rect(left);
                paint_theme_preview(&left_painter, prev, ThemeMode::Light);
                let right_painter = ui.painter().with_clip_rect(right);
                paint_theme_preview(&right_painter, prev, ThemeMode::Dark);
            } else {
                paint_theme_preview(ui.painter(), prev, ThemeMode::parse(mode));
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
            if resp.clicked() {
                picked = Some(mode.to_string());
            }
        }
    });
    picked
}

/// Renders the Accent Color swatch selector. Returns `Some(accent)` when picked.
pub fn paint_accent_picker(
    ui: &mut egui::Ui,
    current_accent: &str,
    id_salt: &str,
) -> Option<String> {
    let mut picked = None;
    let cur = AccentColor::parse(current_accent);
    let light = is_light_mode();
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = egui::vec2(8.0, 8.0);
        for accent in AccentColor::ALL {
            let selected = accent == cur;
            let swatch = accent.color(light);
            let (rect, _) = ui.allocate_exact_size(egui::vec2(112.0, 34.0), egui::Sense::empty());
            let resp = ui
                .interact(rect, egui::Id::new((id_salt, accent.as_str())), egui::Sense::click())
                .on_hover_cursor(egui::CursorIcon::PointingHand);
            let bg = if selected {
                card_highlight_bg()
            } else if resp.hovered() {
                BG_HOVER()
            } else {
                BG_CARD()
            };
            let stroke = if selected {
                Stroke::new(1.5, swatch)
            } else if resp.hovered() {
                Stroke::new(1.0, BORDER_STRONG())
            } else {
                Stroke::new(1.0, BORDER_SUBTLE())
            };
            ui.painter().rect_filled(rect, CornerRadius::same(10), bg);
            ui.painter().rect_stroke(rect, CornerRadius::same(10), stroke, egui::StrokeKind::Inside);
            let dot_c = egui::pos2(rect.min.x + 17.0, rect.center().y);
            ui.painter().circle_filled(dot_c, 6.5, swatch);
            if selected {
                ui.painter().circle_stroke(dot_c, 9.0, Stroke::new(1.5, with_alpha(swatch, 160)));
            }
            ui.painter().text(
                egui::pos2(rect.min.x + 32.0, rect.center().y),
                egui::Align2::LEFT_CENTER,
                accent.label(),
                if selected { bold_font(11.5) } else { medium_font(11.5) },
                if selected { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
            );
            if resp.clicked() {
                picked = Some(accent.as_str().to_string());
            }
        }
    });
    picked
}

/// Renders interface scale options (90% / 100% / 110% / 120%).
pub fn paint_scale_picker(
    ui: &mut egui::Ui,
    current_scale: &str,
    id_salt: &str,
) -> Option<String> {
    let mut picked = None;
    let cur = normalize_ui_scale(current_scale);
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = egui::vec2(8.0, 8.0);
        for (id, label, pct) in UI_SCALES {
            let selected = cur == *id;
            let (rect, _) = ui.allocate_exact_size(egui::vec2(124.0, 34.0), egui::Sense::empty());
            let resp = ui
                .interact(rect, egui::Id::new((id_salt, *id)), egui::Sense::click())
                .on_hover_cursor(egui::CursorIcon::PointingHand);
            let bg = if selected {
                card_highlight_bg()
            } else if resp.hovered() {
                BG_HOVER()
            } else {
                BG_CARD()
            };
            let stroke = if selected {
                Stroke::new(1.5, ACCENT_BLUE())
            } else if resp.hovered() {
                Stroke::new(1.0, BORDER_STRONG())
            } else {
                Stroke::new(1.0, BORDER_SUBTLE())
            };
            ui.painter().rect_filled(rect, CornerRadius::same(10), bg);
            ui.painter().rect_stroke(rect, CornerRadius::same(10), stroke, egui::StrokeKind::Inside);
            ui.painter().text(
                egui::pos2(rect.min.x + 12.0, rect.center().y),
                egui::Align2::LEFT_CENTER,
                *label,
                if selected { bold_font(11.5) } else { medium_font(11.5) },
                if selected { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
            );
            ui.painter().text(
                egui::pos2(rect.max.x - 10.0, rect.center().y),
                egui::Align2::RIGHT_CENTER,
                *pct,
                if selected { medium_font(10.5) } else { regular_font(10.5) },
                if selected { TEXT_PRIMARY() } else { TEXT_MUTED() },
            );
            if selected {
                // Small accent underline marks the active scale.
                let ur = egui::Rect::from_min_size(
                    egui::pos2(rect.min.x + 12.0, rect.max.y - 5.0),
                    egui::vec2(rect.width() - 24.0, 2.0),
                );
                ui.painter().rect_filled(ur, CornerRadius::same(1), ACCENT_BLUE());
            }
            if resp.clicked() {
                picked = Some((*id).to_string());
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
        assert_eq!(ThemeMode::parse("midnight"), ThemeMode::Midnight);
        assert_eq!(ThemeMode::parse("WARM"), ThemeMode::Warm);
        assert_eq!(ThemeMode::parse("forest"), ThemeMode::Forest);
        assert_eq!(ThemeMode::parse("unknown"), ThemeMode::Dark);
        assert_eq!(ThemeMode::Midnight.server_theme(), "dark");
        assert_eq!(ThemeMode::Warm.server_theme(), "light");
        assert_eq!(ThemeMode::Forest.server_theme(), "dark");
        assert_eq!(ThemeMode::System.server_theme(), "system");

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

    #[test]
    fn curated_palettes_keep_readable_contrast_and_accents_parse() {
        let midnight = ThemeMode::Midnight.palette();
        assert!(!midnight.light);
        assert!(color_luminance(midnight.bg_app) < 0.03);
        assert!(color_luminance(midnight.text_primary) > 0.80);
        assert!(color_luminance(midnight.accent_white_btn) > 0.80);

        let warm = ThemeMode::Warm.palette();
        assert!(warm.light);
        assert!(color_luminance(warm.bg_app) > 0.80);
        assert!(color_luminance(warm.text_primary) < 0.05);
        assert!(color_luminance(warm.accent_white_btn) < 0.05);

        let forest = ThemeMode::Forest.palette();
        assert!(!forest.light);
        assert!(color_luminance(forest.bg_app) < 0.03);
        assert!(color_luminance(forest.text_primary) > 0.80);

        assert_eq!(AccentColor::parse("rose"), AccentColor::Rose);
        assert_eq!(AccentColor::parse("EMERALD"), AccentColor::Emerald);
        assert_eq!(AccentColor::parse("unknown"), AccentColor::Blue);
        assert!(color_luminance(AccentColor::Emerald.color(true)) < color_luminance(AccentColor::Emerald.color(false)));

        assert_eq!(normalize_ui_scale("Compact"), "compact");
        assert_eq!(normalize_ui_scale("xl"), "xlarge");
        assert_eq!(normalize_ui_scale("bogus"), "default");
        assert!((ui_scale_factor("large") - 1.1).abs() < f32::EPSILON);
        assert!((ui_scale_factor("unknown") - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn default_dark_palette_matches_obsidian_curved_canvas_tokens() {
        set_light_mode_flag(false);
        assert_eq!(BG_APP(), Color32::from_rgb(0x0C, 0x0C, 0x0D));
        assert_eq!(BG_RAIL(), Color32::from_rgb(0x11, 0x11, 0x13));
        assert_eq!(BG_SIDEBAR(), Color32::from_rgb(0x11, 0x11, 0x13));
        assert_eq!(BG_CARD(), Color32::from_rgb(0x19, 0x19, 0x1C));
        assert_eq!(BG_ELEVATED(), Color32::from_rgb(0x24, 0x24, 0x28));
        assert_eq!(BORDER_SUBTLE(), Color32::from_rgb(0x27, 0x27, 0x2A));
        assert_eq!(TEXT_PRIMARY(), Color32::from_rgb(0xF4, 0xF5, 0xF7));
        assert_eq!(TEXT_MUTED(), Color32::from_rgb(0xA1, 0xA8, 0xB8));
        assert_eq!(ACCENT_WHITE_BTN(), Color32::from_rgb(0xF4, 0xF4, 0xF5));
        assert_eq!(ACCENT_WHITE_BTN_TEXT(), Color32::from_rgb(0x11, 0x11, 0x13));
        assert_eq!(CANVAS_RADIUS, 24);
    }
}
