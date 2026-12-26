use crate::models::{Teammate, TeammateAvatar};
use crate::system::APP_ICON_PNG;
use crate::theme::{parse_hex_color, with_alpha};
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Color32, ColorImage, CornerRadius, Painter, Pos2, Rect, Shape, Stroke,
    StrokeKind, TextureHandle, TextureOptions,
};
use image::imageops::FilterType;
use std::cell::RefCell;
use std::collections::HashMap;
use std::f32::consts::PI;

/// Official 10 Agent Gitu character presets mapped to the 6 exact `<agent-avatar>` clay silhouettes.
pub const CHARACTER_KEYS: &[(&str, &str)] = &[
    ("orb", "Orb"),
    ("block", "Block"),
    ("dia", "Dia"),
    ("hexa", "Hexa"),
    ("luna", "Luna"),
    ("nova", "Nova"),
    ("penta", "Penta"),
    ("pill", "Pill"),
    ("plus", "Plus"),
    ("tip", "Tip"),
];

/// Resolves any saved character name (`dot-*`, legacy alias, or silhouette name)
/// to its canonical 10-preset key.
pub fn resolve_character_key(shape: Option<&str>) -> &'static str {
    let raw = shape.unwrap_or("orb").trim().to_ascii_lowercase();
    match raw.as_str() {
        "orb" | "dot-orb" | "blob" | "home-blob" | "dot-orange" => "orb",
        "block" | "dot-block" | "squircle" | "cube" | "dot-blue" => "block",
        "dia" | "dot-dia" => "dia",
        "hexa" | "dot-hexa" | "cloud" | "dot-mint" => "hexa",
        "luna" | "dot-luna" => "luna",
        "nova" | "dot-nova" | "triangle" | "dot-purple" => "nova",
        "penta" | "dot-penta" => "penta",
        "pill" | "dot-pill" => "pill",
        "plus" | "dot-plus" => "plus",
        "tip" | "dot-tip" | "drop" => "tip",
        _ => "orb",
    }
}

/// Exact `CLAY_SILHOUETTE_BY_CHARACTER` mapping from `PlushPortrait.tsx`,
/// `ui-characters.ts`, and `ClayAgentAvatar.kt`.
pub fn clay_silhouette_for(shape: Option<&str>) -> &'static str {
    match shape.unwrap_or("orb").trim().to_ascii_lowercase().as_str() {
        "blob" | "orb" | "home-blob" | "dot-orb" | "dot-penta" | "penta" | "dot-orange" => "blob",
        "squircle" | "block" | "cube" | "dot-block" | "dot-blue" | "dot-plus" | "plus" => "squircle",
        "drop" | "tip" | "dot-tip" => "drop",
        "cloud" | "hexa" | "dot-hexa" | "dot-mint" | "luna" | "dot-luna" => "cloud",
        "triangle" | "nova" | "dot-nova" | "dot-purple" => "triangle",
        "pill" | "dia" | "dot-dia" | "dot-pill" => "pill",
        _ => "blob",
    }
}

/// Official default accent hex colors matching `CW_TEMPLATES` in `ui-cowork.ts`.
pub fn default_accent_hex_for(key: &str) -> &'static str {
    match resolve_character_key(Some(key)) {
        "orb" => "#ff6b57",
        "block" => "#4c7df0",
        "dia" => "#29b7ad",
        "hexa" => "#3fd68f",
        "luna" => "#4f6396",
        "nova" => "#9c6df2",
        "penta" => "#f39b52",
        "pill" => "#ec4899",
        "plus" => "#7ccf35",
        "tip" => "#eab308",
        _ => "#ff6b57",
    }
}

pub fn default_accent_for(key: &str) -> Color32 {
    parse_hex_color(Some(default_accent_hex_for(key)), Color32::from_rgb(0xFF, 0x6B, 0x57))
}

/// Canonical Web/Android shape key (`dot-orb`, `dot-plus`, ...).
pub fn canonical_dot_shape(key: &str) -> String {
    format!("dot-{}", resolve_character_key(Some(key)))
}

fn is_valid_hex6(raw: Option<&str>) -> Option<String> {
    let s = raw?.trim().to_ascii_lowercase();
    let hex = s.strip_prefix('#')?;
    if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(format!("#{hex}"))
    } else {
        None
    }
}

/// Matches `CW_SHAPES` + `CW_LEGACY_SHAPE_MAP` in `src/server/ui-cowork.ts` EXACTLY.
/// Bare legacy defaults (`"orb"`, `"cube"`, `"home-blob"`, `"diamond"`, `"pyramid"`)
/// are NOT explicit choices and must fall through to color/name resolution.
fn is_explicit_web_shape(raw: Option<&str>) -> bool {
    let Some(s) = raw.map(|v| v.trim().to_ascii_lowercase()).filter(|v| !v.is_empty()) else {
        return false;
    };
    matches!(
        s.as_str(),
        "dot-orb" | "dot-block" | "dot-tip" | "dot-hexa" | "dot-nova"
            | "dot-dia" | "dot-penta" | "dot-luna" | "dot-plus" | "dot-pill"
            | "dot-blue" | "dot-mint" | "dot-orange" | "dot-purple"
    )
}

/// Picks the character preset whose default accent color is closest in RGB space
/// (exact port of `cwAvatarShape` in `src/server/ui-cowork.ts`).
pub fn nearest_character_key_for_hex(hex: &str) -> &'static str {
    let Some(norm) = is_valid_hex6(Some(hex)) else {
        return "nova";
    };
    let target = parse_hex_color(Some(&norm), Color32::from_rgb(0x9C, 0x6D, 0xF2));
    let mut best = "nova";
    let mut best_dist = i64::MAX;
    for &(key, _) in CHARACTER_KEYS {
        let cand = default_accent_for(key);
        let dr = target.r() as i64 - cand.r() as i64;
        let dg = target.g() as i64 - cand.g() as i64;
        let db = target.b() as i64 - cand.b() as i64;
        let dist = dr * dr + dg * dg + db * db;
        if dist < best_dist {
            best_dist = dist;
            best = key;
        }
    }
    best
}

/// Exact port of `CW_MASCOT_BY_NAME` in `src/server/ui-cowork.ts`.
pub fn mascot_by_agent_name(name: &str) -> Option<(&'static str, &'static str)> {
    match name.trim().to_ascii_lowercase().as_str() {
        "p.a" | "pa" => Some(("orb", "#ff6b57")),
        "atlas" => Some(("block", "#4c7df0")),
        "nova" => Some(("nova", "#9c6df2")),
        "forge" => Some(("hexa", "#3fd68f")),
        "vault" => Some(("plus", "#7ccf35")),
        "aegis" => Some(("penta", "#f39b52")),
        "pulse" => Some(("dia", "#29b7ad")),
        "clara" => Some(("pill", "#ec4899")),
        "scout" => Some(("tip", "#eab308")),
        "lyra" => Some(("luna", "#4f6396")),
        _ => None,
    }
}

#[derive(Debug, Clone)]
pub struct EffectiveAvatar {
    pub key: &'static str,
    pub color_hex: String,
    pub color: Color32,
    pub image_url: Option<String>,
}

/// Deterministic avatar resolution matching `cwEffectiveAvatar` in `src/server/ui-cowork.ts`.
pub fn effective_avatar_for_agent(agent: &Teammate) -> EffectiveAvatar {
    let image_url = agent
        .avatar
        .image_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    let (key, color_hex) = if is_explicit_web_shape(agent.avatar.shape.as_deref()) {
        let k = resolve_character_key(agent.avatar.shape.as_deref());
        let hex = is_valid_hex6(agent.avatar.color.as_deref())
            .unwrap_or_else(|| default_accent_hex_for(k).to_string());
        (k, hex)
    } else if let Some(hex) = is_valid_hex6(agent.avatar.color.as_deref()) {
        (nearest_character_key_for_hex(&hex), hex)
    } else if let Some((k, hex)) = mascot_by_agent_name(&agent.name) {
        (k, hex.to_string())
    } else {
        let seed = if !agent.id.trim().is_empty() {
            agent.id.trim()
        } else if !agent.name.trim().is_empty() {
            agent.name.trim()
        } else {
            "agent"
        };
        let mut h: u32 = 0;
        for ch in seed.chars() {
            h = h.wrapping_mul(31).wrapping_add(ch as u32);
        }
        let k = CHARACTER_KEYS[(h as usize) % CHARACTER_KEYS.len()].0;
        (k, default_accent_hex_for(k).to_string())
    };

    let color = parse_hex_color(Some(&color_hex), default_accent_for(key));
    EffectiveAvatar {
        key,
        color_hex,
        color,
        image_url,
    }
}

// ---------------------------------------------------------------------------
// Exact `<agent-avatar>` 240x240 cubic-Bezier silhouettes & 2x2 AA rasterizer
// ---------------------------------------------------------------------------

enum PathCmd {
    Move(f32, f32),
    Line(f32, f32),
    Cubic(f32, f32, f32, f32, f32, f32),
    Close,
}

fn silhouette_commands(silhouette: &str) -> &'static [PathCmd] {
    use PathCmd::*;
    match silhouette {
        // M 120 42 C 174 42 198 66 198 120 C 198 174 174 198 120 198 C 66 198 42 174 42 120 C 42 66 66 42 120 42 Z
        "squircle" => &[
            Move(120.0, 42.0),
            Cubic(174.0, 42.0, 198.0, 66.0, 198.0, 120.0),
            Cubic(198.0, 174.0, 174.0, 198.0, 120.0, 198.0),
            Cubic(66.0, 198.0, 42.0, 174.0, 42.0, 120.0),
            Cubic(42.0, 66.0, 66.0, 42.0, 120.0, 42.0),
            Close,
        ],
        // M 94 52 C 110 38 134 38 150 52 C 174 48 196 68 194 94 C 208 112 204 144 182 158 C 180 184 156 198 132 192 C 116 204 92 200 80 184 C 54 186 38 164 46 140 C 32 120 38 90 60 80 C 60 58 78 48 94 52 Z
        "cloud" => &[
            Move(94.0, 52.0),
            Cubic(110.0, 38.0, 134.0, 38.0, 150.0, 52.0),
            Cubic(174.0, 48.0, 196.0, 68.0, 194.0, 94.0),
            Cubic(208.0, 112.0, 204.0, 144.0, 182.0, 158.0),
            Cubic(180.0, 184.0, 156.0, 198.0, 132.0, 192.0),
            Cubic(116.0, 204.0, 92.0, 200.0, 80.0, 184.0),
            Cubic(54.0, 186.0, 38.0, 164.0, 46.0, 140.0),
            Cubic(32.0, 120.0, 38.0, 90.0, 60.0, 80.0),
            Cubic(60.0, 58.0, 78.0, 48.0, 94.0, 52.0),
            Close,
        ],
        // M 86 58 L 154 58 C 186 58 206 84 206 120 C 206 156 186 182 154 182 L 86 182 C 54 182 34 156 34 120 C 34 84 54 58 86 58 Z
        "pill" => &[
            Move(86.0, 58.0),
            Line(154.0, 58.0),
            Cubic(186.0, 58.0, 206.0, 84.0, 206.0, 120.0),
            Cubic(206.0, 156.0, 186.0, 182.0, 154.0, 182.0),
            Line(86.0, 182.0),
            Cubic(54.0, 182.0, 34.0, 156.0, 34.0, 120.0),
            Cubic(34.0, 84.0, 54.0, 58.0, 86.0, 58.0),
            Close,
        ],
        // M 120 38 C 148 68 194 106 194 142 C 194 178 162 198 120 198 C 78 198 46 178 46 142 C 46 106 92 68 120 38 Z
        "drop" => &[
            Move(120.0, 38.0),
            Cubic(148.0, 68.0, 194.0, 106.0, 194.0, 142.0),
            Cubic(194.0, 178.0, 162.0, 198.0, 120.0, 198.0),
            Cubic(78.0, 198.0, 46.0, 178.0, 46.0, 142.0),
            Cubic(46.0, 106.0, 92.0, 68.0, 120.0, 38.0),
            Close,
        ],
        // M 120 44 C 138 44 196 144 196 168 C 196 190 174 196 120 196 C 66 196 44 190 44 168 C 44 144 102 44 120 44 Z
        "triangle" => &[
            Move(120.0, 44.0),
            Cubic(138.0, 44.0, 196.0, 144.0, 196.0, 168.0),
            Cubic(196.0, 190.0, 174.0, 196.0, 120.0, 196.0),
            Cubic(66.0, 196.0, 44.0, 190.0, 44.0, 168.0),
            Cubic(44.0, 144.0, 102.0, 44.0, 120.0, 44.0),
            Close,
        ],
        // M 124 42 C 166 40 194 68 197 108 C 200 152 174 194 126 197 C 76 200 43 168 42 122 C 41 74 78 44 124 42 Z
        _ => &[
            Move(124.0, 42.0),
            Cubic(166.0, 40.0, 194.0, 68.0, 197.0, 108.0),
            Cubic(200.0, 152.0, 174.0, 194.0, 126.0, 197.0),
            Cubic(76.0, 200.0, 43.0, 168.0, 42.0, 122.0),
            Cubic(41.0, 74.0, 78.0, 44.0, 124.0, 42.0),
            Close,
        ],
    }
}

fn flatten_silhouette(silhouette: &str) -> Vec<(f32, f32)> {
    let mut pts = Vec::new();
    let mut cur = (0.0_f32, 0.0_f32);
    let mut start = (0.0_f32, 0.0_f32);
    let steps = 28usize;

    for cmd in silhouette_commands(silhouette) {
        match *cmd {
            PathCmd::Move(x, y) => {
                cur = (x, y);
                start = (x, y);
                pts.push(cur);
            }
            PathCmd::Line(x, y) => {
                cur = (x, y);
                pts.push(cur);
            }
            PathCmd::Cubic(x1, y1, x2, y2, x3, y3) => {
                let (x0, y0) = cur;
                for i in 1..=steps {
                    let t = i as f32 / steps as f32;
                    let mt = 1.0 - t;
                    let px = mt * mt * mt * x0
                        + 3.0 * mt * mt * t * x1
                        + 3.0 * mt * t * t * x2
                        + t * t * t * x3;
                    let py = mt * mt * mt * y0
                        + 3.0 * mt * mt * t * y1
                        + 3.0 * mt * t * t * y2
                        + t * t * t * y3;
                    pts.push((px, py));
                }
                cur = (x3, y3);
            }
            PathCmd::Close => {
                if pts.last().copied() != Some(start) {
                    pts.push(start);
                }
            }
        }
    }
    pts
}

fn point_in_polygon(poly: &[(f32, f32)], x: f32, y: f32) -> bool {
    let mut inside = false;
    let n = poly.len();
    if n < 3 {
        return false;
    }
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = poly[i];
        let (xj, yj) = poly[j];
        if ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Applies the exact `<agent-avatar>` claySheen radial gradient:
/// center `(81.6, 67.2)` (34%, 28% of 240), radius `163.2` (68% of 240),
/// stops: 0% -> white 0.24, 65% -> white 0.02, 100% -> black 0.18.
fn apply_clay_sheen(base: Color32, vx: f32, vy: f32) -> (u8, u8, u8) {
    let dx = vx - 81.6;
    let dy = vy - 67.2;
    let dist = (dx * dx + dy * dy).sqrt();
    let t = (dist / 163.2).clamp(0.0, 1.0);

    let (or, og, ob, oa) = if t <= 0.65 {
        let u = t / 0.65;
        (255.0_f32, 255.0_f32, 255.0_f32, 0.24 + (0.02 - 0.24) * u)
    } else {
        let u = (t - 0.65) / 0.35;
        let v = 255.0 * (1.0 - u);
        (v, v, v, 0.02 + (0.18 - 0.02) * u)
    };

    let r = (base.r() as f32 * (1.0 - oa) + or * oa).clamp(0.0, 255.0) as u8;
    let g = (base.g() as f32 * (1.0 - oa) + og * oa).clamp(0.0, 255.0) as u8;
    let b = (base.b() as f32 * (1.0 - oa) + ob * oa).clamp(0.0, 255.0) as u8;
    (r, g, b)
}

/// Rasterizes a glossy clay body silhouette into a 256x256 RGBA image with 2x2 supersampled anti-aliasing.
fn rasterize_clay_body(silhouette: &str, accent: Color32) -> ColorImage {
    let size = 256usize;
    let scale = 240.0 / size as f32;
    let poly = flatten_silhouette(silhouette);
    let mut rgba = vec![0u8; size * size * 4];

    for py in 0..size {
        for px in 0..size {
            let mut hits = 0u32;
            let mut r_sum = 0u32;
            let mut g_sum = 0u32;
            let mut b_sum = 0u32;
            for sy in 0..2 {
                for sx in 0..2 {
                    let vx = (px as f32 + 0.25 + sx as f32 * 0.5) * scale;
                    let vy = (py as f32 + 0.25 + sy as f32 * 0.5) * scale;
                    if point_in_polygon(&poly, vx, vy) {
                        hits += 1;
                        let (r, g, b) = apply_clay_sheen(accent, vx, vy);
                        r_sum += r as u32;
                        g_sum += g as u32;
                        b_sum += b as u32;
                    }
                }
            }
            if hits > 0 {
                let idx = (py * size + px) * 4;
                rgba[idx] = (r_sum / hits) as u8;
                rgba[idx + 1] = (g_sum / hits) as u8;
                rgba[idx + 2] = (b_sum / hits) as u8;
                rgba[idx + 3] = (hits * 255 / 4) as u8;
            }
        }
    }

    ColorImage::from_rgba_unmultiplied([size, size], &rgba)
}

// ---------------------------------------------------------------------------
// Texture Cache (clay bodies + custom uploaded portraits)
// ---------------------------------------------------------------------------

struct CharacterTextureCache {
    clay_bodies: HashMap<(String, [u8; 3]), TextureHandle>,
    custom: HashMap<String, TextureHandle>,
    pikpam_logo_large: Option<TextureHandle>,
    pikpam_logo_small: Option<TextureHandle>,
}

thread_local! {
    static TEXTURE_CACHE: RefCell<CharacterTextureCache> = RefCell::new(CharacterTextureCache {
        clay_bodies: HashMap::new(),
        custom: HashMap::new(),
        pikpam_logo_large: None,
        pikpam_logo_small: None,
    });
}

fn get_or_rasterize_clay_texture(
    ctx: &egui::Context,
    silhouette: &str,
    accent: Color32,
) -> TextureHandle {
    let key = (silhouette.to_string(), [accent.r(), accent.g(), accent.b()]);
    TEXTURE_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        if let Some(tex) = cache.clay_bodies.get(&key) {
            return tex.clone();
        }
        let img = rasterize_clay_body(silhouette, accent);
        let tex = ctx.load_texture(
            format!("gitu_clay_{}_{:02x}{:02x}{:02x}", silhouette, accent.r(), accent.g(), accent.b()),
            img,
            TextureOptions::LINEAR,
        );
        cache.clay_bodies.insert(key, tex.clone());
        tex
    })
}

fn decode_to_color_image(bytes: &[u8]) -> Option<ColorImage> {
    let img = image::load_from_memory(bytes).ok()?.to_rgba8();
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    Some(ColorImage::from_rgba_unmultiplied([w as usize, h as usize], img.as_raw()))
}

pub fn has_custom_avatar_texture(url: &str) -> bool {
    TEXTURE_CACHE.with(|cell| cell.borrow().custom.contains_key(url))
}

pub fn register_custom_avatar_texture(ctx: &egui::Context, url: String, bytes: &[u8]) -> bool {
    let Some(image) = decode_to_color_image(bytes) else {
        return false;
    };
    let tex = ctx.load_texture(
        format!("gitu_custom_av_{url}"),
        image,
        TextureOptions::LINEAR,
    );
    TEXTURE_CACHE.with(|cell| {
        cell.borrow_mut().custom.insert(url, tex);
    });
    true
}

fn get_custom_texture(url: &str) -> Option<TextureHandle> {
    TEXTURE_CACHE.with(|cell| cell.borrow().custom.get(url).cloned())
}

fn draw_texture_contain(painter: &Painter, tex: &TextureHandle, center: Pos2, box_size: f32) {
    let sz = tex.size_vec2();
    if sz.x <= 0.0 || sz.y <= 0.0 {
        return;
    }
    let scale = (box_size / sz.x).min(box_size / sz.y);
    let rect = Rect::from_center_size(center, sz * scale);
    let uv = Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0));
    painter.image(tex.id(), rect, uv, Color32::WHITE);
}

// ---------------------------------------------------------------------------
// Real `<agent-avatar>` clay character renderer (exact 240x240 coords)
// ---------------------------------------------------------------------------

/// Renders a real Agent Gitu `<agent-avatar>` clay character centered at `center`
/// with viewBox size `size` (transparent background, soft ground shadow, glossy body,
/// blinking/expressive white eyes, thinking dots, speaking waves, surprised mark).
#[allow(clippy::too_many_arguments)]
fn draw_clay_character_at(
    ctx: &egui::Context,
    painter: &Painter,
    center: Pos2,
    size: f32,
    shape: Option<&str>,
    color_hex: Option<&str>,
    expression: AvatarExpression,
    time: f64,
    phase: f64,
) {
    let char_key = resolve_character_key(shape);
    let silhouette = clay_silhouette_for(shape);
    let fallback = default_accent_for(char_key);
    let accent = parse_hex_color(color_hex, fallback);

    let unit = size / 240.0;
    if unit <= 0.0 {
        return;
    }

    // Subtle breathing bob matching `.cw-char` (`cw-char-breathe` / `cw-char-attentive`).
    let (bob_y, scale_mul) = match expression {
        AvatarExpression::Thinking => (((time * 3.8 + phase).sin() as f32) * 3.2 * unit, 1.01),
        AvatarExpression::Speaking => (((time * 7.2 + phase).sin() as f32) * 4.5 * unit, 1.025),
        AvatarExpression::Surprised => (-3.5 * unit, 1.04),
        AvatarExpression::Happy => (((time * 3.2 + phase).sin() as f32) * 3.0 * unit, 1.02),
        AvatarExpression::Idle => (((time * 1.9 + phase).sin() as f32) * 2.2 * unit, 1.004),
    };

    let origin = pos2(center.x - 120.0 * unit, center.y - 120.0 * unit);
    let pt = |vx: f32, vy: f32| pos2(origin.x + vx * unit, origin.y + vy * unit + bob_y);

    // 1. Soft ground shadow ellipse: cx=120, cy=212, rx=52, ry=9, black 35%.
    let sh_center = pos2(origin.x + 120.0 * unit, origin.y + 212.0 * unit);
    let sh_scale = (1.0 + bob_y * 0.012 / unit).clamp(0.84, 1.06);
    paint_filled_ellipse(
        painter,
        sh_center,
        52.0 * unit * sh_scale,
        9.0 * unit * sh_scale,
        Color32::from_black_alpha(90),
    );

    // 2. Cached glossy clay silhouette body.
    let tex = get_or_rasterize_clay_texture(ctx, silhouette, accent);
    let body_rect = Rect::from_center_size(pos2(center.x, center.y + bob_y), vec2(size * scale_mul, size * scale_mul));
    let uv = Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0));
    painter.image(tex.id(), body_rect, uv, Color32::WHITE);

    // 3. Natural blinking (3.6s period, 120ms close; skipped for Happy & Surprised).
    let blink_cycle = (time + phase * 1.7) % 3.6;
    let is_blinking = blink_cycle > 3.48
        && expression != AvatarExpression::Happy
        && expression != AvatarExpression::Surprised;

    // 4. Subtle pointer gaze tracking when cursor is nearby (skip when Thinking).
    let (mut gaze_dx, mut gaze_dy) = (0.0_f32, 0.0_f32);
    if expression == AvatarExpression::Thinking {
        gaze_dx = 6.3;
        gaze_dy = -4.0;
    } else if let Some(ptr) = ctx.input(|i| i.pointer.hover_pos()) {
        let d = ptr - center;
        let denom = (size * 1.8).max(220.0);
        gaze_dx = (d.x / denom).clamp(-1.0, 1.0) * 9.0;
        gaze_dy = (d.y / denom).clamp(-1.0, 1.0) * 6.5;
    }

    // 5. Eyes & expressions in exact 240x240 viewBox coordinates.
    match expression {
        AvatarExpression::Happy => {
            let stroke = Stroke::new((11.0 * unit).max(1.4), Color32::WHITE);
            paint_quad_arc(
                painter,
                pt(85.0 + gaze_dx, 119.0 + gaze_dy),
                pt(99.0 + gaze_dx, 101.0 + gaze_dy),
                pt(113.0 + gaze_dx, 119.0 + gaze_dy),
                stroke,
            );
            paint_quad_arc(
                painter,
                pt(127.0 + gaze_dx, 119.0 + gaze_dy),
                pt(141.0 + gaze_dx, 101.0 + gaze_dy),
                pt(155.0 + gaze_dx, 119.0 + gaze_dy),
                stroke,
            );
        }
        _ => {
            let (lx, ly, lw, lh, lrx, rx, ry, rw, rh, rrx) = match expression {
                AvatarExpression::Surprised => (86.0, 89.0, 24.0, 52.0, 12.0, 130.0, 89.0, 24.0, 52.0, 12.0),
                AvatarExpression::Thinking => (90.0, 98.0, 19.0, 36.0, 9.5, 132.0, 94.0, 19.0, 40.0, 9.5),
                _ => (89.0, 95.0, 20.0, 44.0, 10.0, 131.0, 95.0, 20.0, 44.0, 10.0),
            };
            if is_blinking {
                paint_eye(painter, &pt, lx + gaze_dx, 114.0 + gaze_dy, lw, 6.0, lrx, unit);
                paint_eye(painter, &pt, rx + gaze_dx, 114.0 + gaze_dy, rw, 6.0, rrx, unit);
            } else {
                let speak_scale = if expression == AvatarExpression::Speaking {
                    0.84 + 0.16 * (time * 17.4).sin() as f32
                } else {
                    1.0
                };
                let lh_s = lh * speak_scale;
                let rh_s = rh * speak_scale;
                let ly_s = if expression == AvatarExpression::Speaking { 117.0 - lh_s * 0.5 } else { ly };
                let ry_s = if expression == AvatarExpression::Speaking { 117.0 - rh_s * 0.5 } else { ry };
                paint_eye(painter, &pt, lx + gaze_dx, ly_s + gaze_dy, lw, lh_s, lrx, unit);
                paint_eye(painter, &pt, rx + gaze_dx, ry_s + gaze_dy, rw, rh_s, rrx, unit);
            }
        }
    }

    // 6. Expression accessories (thought bubble, sound waves, surprised mark).
    match expression {
        AvatarExpression::Thinking => {
            let b_rect = Rect::from_min_max(pt(156.0, 40.0), pt(210.0, 68.0));
            let br = (14.0 * unit).clamp(2.0, 24.0) as u8;
            painter.rect_filled(b_rect, CornerRadius::same(br), Color32::from_rgb(0x18, 0x18, 0x1B));
            painter.rect_stroke(
                b_rect,
                CornerRadius::same(br),
                Stroke::new((2.0 * unit).max(0.8), Color32::from_rgb(0x3F, 0x3F, 0x46)),
                StrokeKind::Inside,
            );
            let cycle = (time / 1.3) % 1.0;
            for (i, cx) in [171.0_f32, 183.0_f32, 195.0_f32].into_iter().enumerate() {
                let t = ((cycle - i as f64 * (0.2 / 1.3)) % 1.0 + 1.0) % 1.0;
                let (alpha_f, dot_scale) = if t <= 0.4 {
                    let u = t / 0.4;
                    (0.25 + 0.75 * u, 0.8 + 0.35 * u)
                } else if t <= 0.8 {
                    let u = (t - 0.4) / 0.4;
                    (1.0 - 0.75 * u, 1.15 - 0.35 * u)
                } else {
                    (0.25, 0.8)
                };
                painter.circle_filled(
                    pt(cx, 54.0),
                    (3.5 * dot_scale as f32 * unit).max(0.8),
                    with_alpha(Color32::WHITE, (alpha_f * 255.0) as u8),
                );
            }
        }
        AvatarExpression::Speaking => {
            let st1 = Stroke::new((5.5 * unit).max(1.0), with_alpha(Color32::WHITE, 224));
            let st2 = Stroke::new((5.5 * unit).max(1.0), with_alpha(Color32::WHITE, 158));
            paint_quad_arc(painter, pt(203.0, 102.0), pt(214.0, 118.0), pt(203.0, 134.0), st1);
            paint_quad_arc(painter, pt(215.0, 92.0), pt(230.0, 118.0), pt(215.0, 144.0), st2);
        }
        AvatarExpression::Surprised => {
            let st = Stroke::new((5.5 * unit).max(1.1), Color32::from_rgb(0xFB, 0xBF, 0x24));
            painter.line_segment([pt(186.0, 44.0), pt(189.0, 60.0)], st);
            painter.circle_filled(pt(186.0, 69.5), (3.0 * unit).max(1.0), Color32::from_rgb(0xFB, 0xBF, 0x24));
        }
        _ => {}
    }
}

fn paint_eye(
    painter: &Painter,
    pt: &impl Fn(f32, f32) -> Pos2,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    rx: f32,
    unit: f32,
) {
    let r = Rect::from_min_max(pt(x, y), pt(x + w, y + h));
    let cr = (rx * unit).clamp(1.0, 255.0) as u8;
    painter.rect_filled(r, CornerRadius::same(cr), Color32::WHITE);
}

fn paint_filled_ellipse(painter: &Painter, center: Pos2, rx: f32, ry: f32, color: Color32) {
    let steps = 24;
    let pts: Vec<Pos2> = (0..steps)
        .map(|i| {
            let a = (i as f32 / steps as f32) * 2.0 * PI;
            pos2(center.x + a.cos() * rx, center.y + a.sin() * ry)
        })
        .collect();
    painter.add(Shape::convex_polygon(pts, color, Stroke::NONE));
}

fn paint_quad_arc(painter: &Painter, p0: Pos2, p1: Pos2, p2: Pos2, stroke: Stroke) {
    let steps = 12;
    let pts: Vec<Pos2> = (0..=steps)
        .map(|i| {
            let t = i as f32 / steps as f32;
            let mt = 1.0 - t;
            pos2(
                mt * mt * p0.x + 2.0 * mt * t * p1.x + t * t * p2.x,
                mt * mt * p0.y + 2.0 * mt * t * p1.y + t * t * p2.y,
            )
        })
        .collect();
    for w in pts.windows(2) {
        painter.line_segment([w[0], w[1]], stroke);
    }
    painter.circle_filled(p0, stroke.width * 0.45, stroke.color);
    painter.circle_filled(p2, stroke.width * 0.45, stroke.color);
}

// ---------------------------------------------------------------------------
// Public painting helpers used across the native app
// ---------------------------------------------------------------------------

/// Paints one of the 10 real Agent Gitu `<agent-avatar>` clay characters directly (no box behind it),
/// optionally tinted with an explicit hex color instead of the character's default accent.
pub fn paint_character_with_color(
    ctx: &egui::Context,
    painter: &Painter,
    key: &str,
    color_hex: Option<&str>,
    center: Pos2,
    size: f32,
) {
    let effective_hex = color_hex
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_accent_hex_for(key));
    draw_clay_character_at(
        ctx,
        painter,
        center,
        size,
        Some(key),
        Some(effective_hex),
        AvatarExpression::Idle,
        0.0,
        0.0,
    );
}

/// Paints one of the 10 real Agent Gitu `<agent-avatar>` clay characters directly (no box behind it).
#[allow(dead_code)]
pub fn paint_character_png(
    ctx: &egui::Context,
    painter: &Painter,
    key: &str,
    center: Pos2,
    size: f32,
) {
    paint_character_with_color(ctx, painter, key, None, center, size);
}

fn get_or_load_pikpam_logo(ctx: &egui::Context, small: bool) -> Option<TextureHandle> {
    TEXTURE_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        let slot = if small {
            &mut cache.pikpam_logo_small
        } else {
            &mut cache.pikpam_logo_large
        };
        if let Some(tex) = slot.as_ref() {
            return Some(tex.clone());
        }
        let img = image::load_from_memory(APP_ICON_PNG).ok()?;
        let target_px = if small { 64 } else { 256 };
        let rgba = img
            .resize_exact(target_px, target_px, FilterType::Lanczos3)
            .to_rgba8();
        let (w, h) = rgba.dimensions();
        let color_img = ColorImage::from_rgba_unmultiplied([w as usize, h as usize], rgba.as_raw());
        let tex = ctx.load_texture(
            if small { "pikpam_real_icon_64" } else { "pikpam_real_icon_256" },
            color_img,
            TextureOptions::LINEAR,
        );
        *slot = Some(tex.clone());
        Some(tex)
    })
}

/// Renders the official Pikpam app icon (`assets/agent-gitu-icon.png`, identical to
/// `https://pikpam.com/images/agent-icon.png`) crisp at any UI size.
pub fn paint_pikpam_logo(ctx: &egui::Context, painter: &Painter, rect: Rect) {
    let small = rect.width().max(rect.height()) <= 36.0;
    if let Some(tex) = get_or_load_pikpam_logo(ctx, small) {
        painter.image(
            tex.id(),
            rect,
            Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
            Color32::WHITE,
        );
        return;
    }
    let r = (rect.width() * 0.24).clamp(2.0, 24.0) as u8;
    painter.rect_filled(rect, CornerRadius::same(r), Color32::from_rgb(0x14, 0x2B, 0x62));
}

/// Paints the 7-character hero lineup using the real Agent Gitu `<agent-avatar>` clay characters
/// (`Build your AI team.` & `Opening Pikpam...` splash).
pub fn paint_team_lineup(ctx: &egui::Context, painter: &Painter, center: Pos2, scale: f32, time: f64) {
    struct Slot {
        key: &'static str,
        hex: &'static str,
        dx: f32,
        dy: f32,
        size: f32,
        phase: f64,
        expr: AvatarExpression,
    }
    let slots = [
        Slot { key: "plus",  hex: "#7ccf35", dx: -188.0, dy: 14.0, size: 54.0,  phase: 0.2, expr: AvatarExpression::Idle },
        Slot { key: "block", hex: "#4c7df0", dx: -134.0, dy: -6.0, size: 52.0,  phase: 1.1, expr: AvatarExpression::Idle },
        Slot { key: "hexa",  hex: "#3fd68f", dx: -74.0,  dy: 4.0,  size: 76.0,  phase: 1.9, expr: AvatarExpression::Happy },
        Slot { key: "orb",   hex: "#f97316", dx: 0.0,    dy: -8.0, size: 126.0, phase: 0.0, expr: AvatarExpression::Idle },
        Slot { key: "nova",  hex: "#9c6df2", dx: 78.0,   dy: 4.0,  size: 78.0,  phase: 2.5, expr: AvatarExpression::Idle },
        Slot { key: "dia",   hex: "#29b7ad", dx: 138.0,  dy: -6.0, size: 54.0,  phase: 3.3, expr: AvatarExpression::Idle },
        Slot { key: "pill",  hex: "#ec4899", dx: 188.0,  dy: 14.0, size: 52.0,  phase: 4.0, expr: AvatarExpression::Happy },
    ];

    for s in slots {
        let bob = ((time * 2.0 + s.phase).sin() as f32) * 3.0 * scale;
        let pos = pos2(center.x + s.dx * scale, center.y + s.dy * scale + bob);
        draw_clay_character_at(
            ctx,
            painter,
            pos,
            s.size * scale,
            Some(s.key),
            Some(s.hex),
            s.expr,
            time,
            s.phase,
        );
    }
}

/// Animated zigzag/squiggly wave loader matching Image 4 ("Opening Pikpam...").
pub fn paint_squiggly_loader(painter: &Painter, rect: Rect, time: f64) {
    let peaks = 15;
    let cy = rect.center().y;
    let amp = rect.height() * 0.42;
    let mut pts = Vec::with_capacity(peaks + 1);
    for i in 0..=peaks {
        let t = i as f32 / peaks as f32;
        let x = rect.min.x + t * rect.width();
        let y = cy + if i % 2 == 0 { -amp } else { amp };
        pts.push(pos2(x, y));
    }
    for w in pts.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(2.0, Color32::from_rgb(0x3F, 0x3F, 0x46)));
    }
    let head = ((time * 0.85) % 1.0) as f32;
    for i in 0..peaks {
        let seg_t = (i as f32 + 0.5) / peaks as f32;
        let dist = ((seg_t - head).abs()).min(1.0 - (seg_t - head).abs());
        if dist < 0.24 {
            let alpha = ((1.0 - dist / 0.24) * 230.0) as u8;
            painter.line_segment(
                [pts[i], pts[i + 1]],
                Stroke::new(2.2, with_alpha(Color32::from_rgb(0xD8, 0xB4, 0xFE), alpha)),
            );
        }
    }
}

/// Renders a real Agent Gitu `<agent-avatar>` clay character directly at full transparency
/// (matching Web `<agent-avatar>` and Android `ClayAgentAvatar.kt` — zero dark rounded box).
#[allow(clippy::too_many_arguments)]
pub fn paint_clay_avatar(
    ctx: &egui::Context,
    painter: &Painter,
    rect: Rect,
    shape: Option<&str>,
    color_hex: Option<&str>,
    expression: AvatarExpression,
    time: f64,
    phase: f64,
) {
    let size = rect.width().min(rect.height()) * 1.18;
    draw_clay_character_at(ctx, painter, rect.center(), size, shape, color_hex, expression, time, phase);
}

/// Renders a teammate's custom uploaded `image_url` texture if loaded, otherwise renders
/// the exact Agent Gitu `<agent-avatar>` clay character.
#[allow(dead_code)]
pub fn paint_teammate_avatar(
    ctx: &egui::Context,
    painter: &Painter,
    rect: Rect,
    avatar: Option<&TeammateAvatar>,
    expression: AvatarExpression,
    time: f64,
    phase: f64,
) {
    if let Some(url) = avatar.and_then(|a| a.image_url.as_deref()).filter(|s| !s.is_empty()) {
        if let Some(tex) = get_custom_texture(url) {
            let r = (rect.width() * 0.28).clamp(4.0, 14.0) as u8;
            let accent = parse_hex_color(avatar.and_then(|a| a.color.as_deref()), Color32::from_rgb(0xEC, 0x48, 0x99));
            painter.rect_filled(rect, CornerRadius::same(r), Color32::from_rgb(0x18, 0x18, 0x1C));
            painter.rect_stroke(rect.shrink(0.5), CornerRadius::same(r), Stroke::new(1.0, with_alpha(accent, 110)), StrokeKind::Inside);
            draw_texture_contain(painter, &tex, rect.center(), rect.width() * 0.90);
            return;
        }
    }
    paint_clay_avatar(
        ctx,
        painter,
        rect,
        avatar.and_then(|a| a.shape.as_deref()),
        avatar.and_then(|a| a.color.as_deref()),
        expression,
        time,
        phase,
    );
}

/// Consistent agent avatar renderer used across ALL surfaces (Dynamic Island, tabs,
/// sidebar, dock, bubbles, cards, computer panel, agent list) matching `cwEffectiveAvatar`.
pub fn paint_agent_avatar(
    ctx: &egui::Context,
    painter: &Painter,
    rect: Rect,
    agent: Option<&Teammate>,
    expression: AvatarExpression,
    time: f64,
    phase: f64,
) {
    let Some(ag) = agent else {
        paint_clay_avatar(ctx, painter, rect, Some("orb"), Some("#ff6b57"), expression, time, phase);
        return;
    };
    let eff = effective_avatar_for_agent(ag);
    if let Some(url) = eff.image_url.as_deref() {
        if let Some(tex) = get_custom_texture(url) {
            let r = (rect.width() * 0.28).clamp(4.0, 14.0) as u8;
            painter.rect_filled(rect, CornerRadius::same(r), Color32::from_rgb(0x18, 0x18, 0x1C));
            painter.rect_stroke(rect.shrink(0.5), CornerRadius::same(r), Stroke::new(1.0, with_alpha(eff.color, 110)), StrokeKind::Inside);
            draw_texture_contain(painter, &tex, rect.center(), rect.width() * 0.90);
            return;
        }
    }
    paint_clay_avatar(ctx, painter, rect, Some(eff.key), Some(&eff.color_hex), expression, time, phase);
}

/// Five huddled real Agent Gitu `<agent-avatar>` clay characters for the lavender mobile promo card.
pub fn paint_mobile_promo_mascots(ctx: &egui::Context, painter: &Painter, rect: Rect, time: f64) {
    let cx = rect.center().x;
    let cy = rect.center().y + 4.0;
    let s = (rect.width() / 200.0).min(1.08);
    let items = [
        ("block", "#4c7df0", -60.0, 8.0, 48.0, 0.5),
        ("penta", "#f39b52", -31.0, 10.0, 44.0, 1.2),
        ("orb",   "#ec4899", 0.0,   -2.0, 68.0, 0.0),
        ("hexa",  "#3fd68f", 34.0,  6.0, 48.0, 2.1),
        ("nova",  "#9c6df2", 62.0,  10.0, 46.0, 3.0),
    ];
    for (key, hex, dx, dy, size, phase) in items {
        let bob = ((time * 1.9 + phase).sin() as f32) * 1.8;
        draw_clay_character_at(
            ctx,
            painter,
            pos2(cx + dx * s, cy + dy * s + bob),
            size * s,
            Some(key),
            Some(hex),
            AvatarExpression::Idle,
            time,
            phase,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_agent_gitu_clay_silhouettes_rasterize_cleanly() {
        for sil in ["squircle", "blob", "cloud", "pill", "drop", "triangle"] {
            let img = rasterize_clay_body(sil, Color32::from_rgb(0x4C, 0x7D, 0xF0));
            assert_eq!(img.size, [256, 256]);
            let opaque = img.pixels.iter().filter(|p| p.a() == 255).count();
            assert!(opaque > 12_000, "silhouette {sil} rasterized too few opaque pixels: {opaque}");
        }

        // Verify center pixel inside silhouette has the exact lighter clay sheen applied.
        let base = Color32::from_rgb(0x4C, 0x7D, 0xF0);
        let (r, g, b) = apply_clay_sheen(base, 81.6, 67.2);
        assert!(r > base.r() && g > base.g() && b > base.b());

        // Verify all 10 character presets map to exact Web/Android clay silhouettes.
        assert_eq!(clay_silhouette_for(Some("orb")), "blob");
        assert_eq!(clay_silhouette_for(Some("dot-orb")), "blob");
        assert_eq!(clay_silhouette_for(Some("penta")), "blob");
        assert_eq!(clay_silhouette_for(Some("block")), "squircle");
        assert_eq!(clay_silhouette_for(Some("plus")), "squircle");
        assert_eq!(clay_silhouette_for(Some("tip")), "drop");
        assert_eq!(clay_silhouette_for(Some("hexa")), "cloud");
        assert_eq!(clay_silhouette_for(Some("luna")), "cloud");
        assert_eq!(clay_silhouette_for(Some("nova")), "triangle");
        assert_eq!(clay_silhouette_for(Some("dia")), "pill");
        assert_eq!(clay_silhouette_for(Some("pill")), "pill");
    }

    #[test]
    fn effective_avatar_matches_web_ui_deterministically() {
        // 1. Named specialist without explicit shape/color resolves to official preset.
        let vault = Teammate {
            id: "v-1".into(),
            name: "Vault".into(),
            ..Default::default()
        };
        let eff_v = effective_avatar_for_agent(&vault);
        assert_eq!(eff_v.key, "plus");
        assert_eq!(eff_v.color_hex, "#7ccf35");
        assert_eq!(canonical_dot_shape(eff_v.key), "dot-plus");

        // 2. Color-only agent picks the closest preset shape.
        let colored = Teammate {
            id: "c-1".into(),
            name: "Helper".into(),
            avatar: TeammateAvatar { color: Some("#4b7cf0".into()), ..Default::default() },
            ..Default::default()
        };
        let eff_c = effective_avatar_for_agent(&colored);
        assert_eq!(eff_c.key, "block");
        assert_eq!(eff_c.color_hex, "#4b7cf0");

        // 3. Unknown agent without shape/color hashes deterministically (same result every time).
        let custom = Teammate {
            id: "agent-xyz-99".into(),
            name: "MyBot".into(),
            ..Default::default()
        };
        let e1 = effective_avatar_for_agent(&custom);
        let e2 = effective_avatar_for_agent(&custom);
        assert_eq!(e1.key, e2.key);
        assert_eq!(e1.color_hex, e2.color_hex);
    }

    #[test]
    fn legacy_orb_shape_resolves_distinct_silhouettes_by_color() {
        let cases = [
            ("Forge", "#3fd68f", "hexa", "cloud"),
            ("Vault", "#7ccf35", "plus", "squircle"),
            ("Clara", "#ec4899", "pill", "pill"),
            ("Scout", "#eab308", "tip", "drop"),
            ("Nova", "#9c6df2", "nova", "triangle"),
            ("Lyra", "#4f6396", "luna", "cloud"),
        ];
        for (name, hex, want_key, want_sil) in cases {
            let ag = Teammate {
                id: name.to_ascii_lowercase(),
                name: name.into(),
                avatar: TeammateAvatar {
                    shape: Some("orb".into()),
                    color: Some(hex.into()),
                    ..Default::default()
                },
                ..Default::default()
            };
            let eff = effective_avatar_for_agent(&ag);
            assert_eq!(eff.key, want_key, "agent {name} expected key {want_key}");
            assert_eq!(clay_silhouette_for(Some(eff.key)), want_sil, "agent {name} expected silhouette {want_sil}");
        }
    }

    #[test]
    fn real_pikpam_icon_decodes_cleanly() {
        let img = decode_to_color_image(APP_ICON_PNG).expect("real Pikpam icon PNG should decode");
        assert_eq!(img.size, [512, 512]);
        let center = img[(256, 256)];
        assert!(center.a() > 0);
    }
}
