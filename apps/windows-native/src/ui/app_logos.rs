use crate::models::ConnectedServiceItem;
use crate::theme::{bold_font, with_alpha, BORDER_HAIRLINE, TEXT_PRIMARY};
use eframe::egui::{self, pos2, Align2, Color32, CornerRadius, Rect, SizeHint, Stroke, StrokeKind, TextureHandle, TextureOptions};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

const FAILED_LOGO_RETRY_TTL: Duration = Duration::from_secs(15);
const MODELS_DEV_SPARKLE_PLACEHOLDER: &str = "M9.8132 15.9038L9 18.75";

fn brand_tint_for_icon_url(url: &str) -> &'static str {
    let slug = url
        .rsplit('/')
        .next()
        .and_then(|file| file.strip_suffix(".svg"))
        .unwrap_or("")
        .to_ascii_lowercase();
    match slug.as_str() {
        "anthropic" | "claude" => "#D97757",
        "deepseek" => "#4D6BFE",
        "alibaba" | "qwen" => "#FF6A00",
        "google" | "gemini" => "#4285F4",
        "nvidia" => "#76B900",
        "meta" => "#0668E1",
        "mistral" => "#FA520F",
        "zai" => "#3B5BFF",
        "minimax" => "#E11D48",
        "cohere" => "#39594D",
        _ => "#111318",
    }
}

fn ensure_svg_dimensions(svg: &str) -> String {
    let Some(start) = svg.find("<svg") else {
        return svg.to_string();
    };
    let Some(rel_end) = svg[start..].find('>') else {
        return svg.to_string();
    };
    let tag_end = start + rel_end;
    let open_tag = &svg[start..tag_end];
    let has_w = open_tag.contains("width=");
    let has_h = open_tag.contains("height=");
    if has_w && has_h {
        return svg.to_string();
    }
    let mut injected = String::new();
    if !has_w {
        injected.push_str(" width=\"24\"");
    }
    if !has_h {
        injected.push_str(" height=\"24\"");
    }
    format!("{}<svg{}{}", &svg[..start], injected, &svg[start + 4..])
}

/// Decodes SVG, PNG, JPEG, WebP, GIF, or ICO bytes into an egui `ColorImage`.
pub fn decode_image_or_svg(bytes: &[u8]) -> Result<egui::ColorImage, String> {
    decode_image_or_svg_with_tint(bytes, "#111318")
}

/// Decodes SVG or raster bytes, normalizing `currentColor` in monochrome SVGs to `tint_hex`.
pub fn decode_image_or_svg_with_tint(bytes: &[u8], tint_hex: &str) -> Result<egui::ColorImage, String> {
    if bytes.is_empty() {
        return Err("Empty image payload.".to_string());
    }
    let head_len = bytes.len().min(512);
    let head = String::from_utf8_lossy(&bytes[..head_len]).to_ascii_lowercase();
    let trimmed = head.trim_start_matches('\u{feff}').trim_start();
    let looks_svg = trimmed.starts_with("<svg")
        || (trimmed.starts_with("<?xml") && head.contains("<svg"))
        || head.contains("<svg");

    if looks_svg {
        let svg_owned: Vec<u8>;
        let svg_bytes: &[u8] = if let Ok(raw_str) = std::str::from_utf8(bytes) {
            // Reject models.dev's generic 3-sparkle fallback placeholder so real vector fallbacks stay visible.
            if raw_str.contains(MODELS_DEV_SPARKLE_PLACEHOLDER) {
                return Err("Generic placeholder SVG rejected.".to_string());
            }
            let tinted = if raw_str.contains("currentColor") {
                raw_str.replace("currentColor", tint_hex)
            } else {
                raw_str.to_string()
            };
            let sized = ensure_svg_dimensions(&tinted);
            svg_owned = sized.into_bytes();
            &svg_owned
        } else {
            bytes
        };
        if let Ok(img) = egui_extras::image::load_svg_bytes_with_size(
            svg_bytes,
            Some(SizeHint::Size(96, 96)),
        ) {
            return Ok(img);
        }
    }

    match image::load_from_memory(bytes) {
        Ok(decoded) => {
            let rgba = decoded.to_rgba8();
            let size = [rgba.width() as usize, rgba.height() as usize];
            if size[0] == 0 || size[1] == 0 {
                return Err("Decoded image has zero dimensions.".to_string());
            }
            Ok(egui::ColorImage::from_rgba_unmultiplied(size, rgba.as_raw()))
        }
        Err(raster_err) => {
            if !looks_svg {
                if let Ok(img) = egui_extras::image::load_svg_bytes_with_size(
                    bytes,
                    Some(SizeHint::Size(96, 96)),
                ) {
                    return Ok(img);
                }
            }
            Err(format!("Unsupported or invalid image: {raster_err}"))
        }
    }
}

/// Brand domains for well-known services & integrations, ported from `src/server/ui-cowork.ts`.
pub fn resolve_service_domain(raw: &str) -> Option<&'static str> {
    let key = raw.trim().to_ascii_lowercase();
    if key.is_empty() {
        return None;
    }
    let no_mcp = key
        .strip_suffix("-mcp")
        .or_else(|| key.strip_suffix("mcp"))
        .unwrap_or(&key);
    let stripped = no_mcp.strip_suffix("-server").unwrap_or(no_mcp);
    let compact: String = key
        .chars()
        .filter(|c| !matches!(c, ' ' | '_' | '-'))
        .collect();
    let compact_stripped: String = stripped
        .chars()
        .filter(|c| !matches!(c, ' ' | '_' | '-'))
        .collect();

    for candidate in [key.as_str(), stripped, compact.as_str(), compact_stripped.as_str()] {
        if let Some(dom) = lookup_domain(candidate) {
            return Some(dom);
        }
    }
    None
}

fn lookup_domain(key: &str) -> Option<&'static str> {
    let d = match key {
        "github" => "github.com",
        "gitlab" => "gitlab.com",
        "bitbucket" => "bitbucket.org",
        "slack" => "slack.com",
        "discord" => "discord.com",
        "notion" => "notion.so",
        "linear" => "linear.app",
        "figma" => "figma.com",
        "atlassian" | "jira" | "confluence" => "atlassian.com",
        "trello" => "trello.com",
        "asana" => "asana.com",
        "clickup" => "clickup.com",
        "monday" => "monday.com",
        "airtable" => "airtable.com",
        "hubspot" => "hubspot.com",
        "salesforce" => "salesforce.com",
        "pipedrive" => "pipedrive.com",
        "shopify" => "shopify.com",
        "stripe" => "stripe.com",
        "paypal" => "paypal.com",
        "twilio" => "twilio.com",
        "supabase" => "supabase.com",
        "firebase" => "firebase.google.com",
        "postgres" | "postgresql" => "postgresql.org",
        "mysql" => "mysql.com",
        "sqlite" => "sqlite.org",
        "mongodb" => "mongodb.com",
        "redis" => "redis.io",
        "docker" => "docker.com",
        "kubernetes" => "kubernetes.io",
        "cloudflare" => "cloudflare.com",
        "sentry" => "sentry.io",
        "vercel" => "vercel.com",
        "netlify" => "netlify.com",
        "coolify" => "coolify.io",
        "railway" => "railway.app",
        "render" => "render.com",
        "digitalocean" => "digitalocean.com",
        "aws" => "aws.amazon.com",
        "azure" => "azure.microsoft.com",
        "google" => "google.com",
        "gdrive" | "googledrive" | "drive" => "drive.google.com",
        "gmail" | "googlemail" => "mail.google.com",
        "gcalendar" | "googlecalendar" | "calendar" => "calendar.google.com",
        "googlesheets" | "sheets" => "sheets.google.com",
        "googledocs" | "docs" => "docs.google.com",
        "googleslides" => "slides.google.com",
        "googlemeet" => "meet.google.com",
        "gmaps" => "maps.google.com",
        "googleanalytics" => "analytics.google.com",
        "microsoftteams" | "teams" => "teams.microsoft.com",
        "outlook" | "outlookemail" => "outlook.com",
        "onedrive" => "onedrive.live.com",
        "sharepoint" => "sharepoint.com",
        "dropbox" => "dropbox.com",
        "box" => "box.com",
        "zoom" => "zoom.us",
        "calendly" => "calendly.com",
        "whatsapp" => "whatsapp.com",
        "telegram" => "telegram.org",
        "x" | "twitter" => "x.com",
        "linkedin" => "linkedin.com",
        "facebook" | "meta" => "facebook.com",
        "instagram" => "instagram.com",
        "tiktok" => "tiktok.com",
        "reddit" => "reddit.com",
        "youtube" => "youtube.com",
        "spotify" => "spotify.com",
        "brave" | "bravesearch" => "brave.com",
        "tavily" => "tavily.com",
        "exa" => "exa.ai",
        "firecrawl" => "firecrawl.dev",
        "context7" => "context7.com",
        "playwright" => "playwright.dev",
        "puppeteer" => "pptr.dev",
        "browserbase" => "browserbase.com",
        "zapier" => "zapier.com",
        "n8n" => "n8n.io",
        "make" => "make.com",
        "grafana" => "grafana.com",
        "datadog" => "datadoghq.com",
        "snowflake" => "snowflake.com",
        "wordpress" => "wordpress.org",
        "webflow" => "webflow.com",
        "resend" => "resend.com",
        "sendgrid" => "sendgrid.com",
        "postmark" => "postmarkapp.com",
        "mailchimp" => "mailchimp.com",
        "intercom" => "intercom.com",
        "zendesk" => "zendesk.com",
        "freshdesk" => "freshdesk.com",
        "openai" => "openai.com",
        "anthropic" => "anthropic.com",
        "pikpam" => "pikpam.com",
        "rust" | "cargo" => "rust-lang.org",
        "python" | "pypi" => "python.org",
        "typescript" => "typescriptlang.org",
        "nodejs" | "node" | "npm" => "nodejs.org",
        "kotlin" => "kotlinlang.org",
        "golang" => "go.dev",
        "flutter" => "flutter.dev",
        _ => return None,
    };
    Some(d)
}

/// Extracts a clean public hostname (stripping `www.`, port, and path) for favicon lookups.
/// Returns `None` for localhost, raw IP addresses, or invalid hosts.
pub fn extract_host_domain(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return None;
    }
    let host = if trimmed.contains("://") {
        url::Url::parse(&trimmed).ok()?.host_str()?.to_ascii_lowercase()
    } else {
        let no_path = trimmed.split('/').next()?;
        if no_path.starts_with('[') {
            return None; // IPv6 literal
        }
        no_path.split(':').next()?.to_string()
    };
    let clean = host.trim_start_matches("www.").trim_end_matches('.');
    if clean.is_empty()
        || clean == "localhost"
        || !clean.contains('.')
        || clean.parse::<std::net::IpAddr>().is_ok()
    {
        return None;
    }
    if clean
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        Some(clean.to_string())
    } else {
        None
    }
}

fn validate_https_logo(raw: &str) -> Option<String> {
    let parsed = url::Url::parse(raw.trim()).ok()?;
    if parsed.scheme() == "https" && parsed.username().is_empty() && parsed.password().is_none() {
        Some(parsed.to_string())
    } else {
        None
    }
}

fn monogram_accent(seed: &str) -> Color32 {
    const PALETTE: &[Color32] = &[
        Color32::from_rgb(0x4C, 0x7D, 0xF0),
        Color32::from_rgb(0x9C, 0x6D, 0xF2),
        Color32::from_rgb(0x29, 0xB7, 0xAD),
        Color32::from_rgb(0xF3, 0x9B, 0x52),
        Color32::from_rgb(0xEC, 0x48, 0x99),
        Color32::from_rgb(0x3F, 0xD6, 0x8F),
        Color32::from_rgb(0xFF, 0x6B, 0x57),
        Color32::from_rgb(0xEA, 0xB3, 0x08),
    ];
    let mut h: usize = 5381;
    for b in seed.bytes() {
        h = h.wrapping_mul(33).wrapping_add(b as usize);
    }
    PALETTE[h % PALETTE.len()]
}

#[derive(Default)]
pub struct AppLogoCache {
    textures: HashMap<String, (TextureHandle, [usize; 2])>,
    loading: HashSet<String>,
    failed: HashMap<String, Instant>,
    slug_urls: HashMap<String, String>,
}

impl AppLogoCache {
    pub fn new() -> Self {
        Self::default()
    }

    fn is_recently_failed(&self, url: &str) -> bool {
        self.failed
            .get(url)
            .is_some_and(|at| at.elapsed() < FAILED_LOGO_RETRY_TTL)
    }

    /// Clears transient failure backoff (e.g. after reconnecting or refreshing models).
    pub fn clear_failed(&mut self) {
        self.failed.clear();
    }

    /// Drops an in-flight marker without penalizing retries (used when offline).
    pub fn clear_loading(&mut self, url: &str) {
        self.loading.remove(url);
    }

    /// Caches real HTTPS logo URLs returned by the connected-apps catalog.
    pub fn remember_service_logos(&mut self, services: &[ConnectedServiceItem]) {
        for svc in services {
            if let Some(raw) = svc.logo.as_deref() {
                if let Some(valid) = validate_https_logo(raw) {
                    let key = svc.slug.trim().to_ascii_lowercase();
                    if !key.is_empty() {
                        let compact: String = key
                            .chars()
                            .filter(|c| !matches!(c, ' ' | '_' | '-'))
                            .collect();
                        self.slug_urls.insert(key, valid.clone());
                        self.slug_urls.insert(compact, valid);
                    }
                }
            }
        }
    }

    /// Resolves the best HTTPS logo URL using priority:
    /// 1. Explicit HTTPS logo from server payload
    /// 2. Cached catalog logo for slug
    /// 3. DuckDuckGo favicon for known service domain or fallback host/domain
    pub fn resolve_logo_url(
        &self,
        slug: &str,
        explicit_logo: Option<&str>,
        fallback_domain: Option<&str>,
    ) -> Option<String> {
        if let Some(raw) = explicit_logo {
            if let Some(valid) = validate_https_logo(raw) {
                return Some(valid);
            }
        }
        let key = slug.trim().to_ascii_lowercase();
        if !key.is_empty() {
            if let Some(cached) = self.slug_urls.get(&key) {
                return Some(cached.clone());
            }
            let compact: String = key
                .chars()
                .filter(|c| !matches!(c, ' ' | '_' | '-'))
                .collect();
            if let Some(cached) = self.slug_urls.get(&compact) {
                return Some(cached.clone());
            }
        }
        if let Some(dom) = resolve_service_domain(slug) {
            return Some(format!("https://icons.duckduckgo.com/ip3/{dom}.ico"));
        }
        if let Some(dom) = fallback_domain.and_then(extract_host_domain) {
            return Some(format!("https://icons.duckduckgo.com/ip3/{dom}.ico"));
        }
        None
    }

    /// Registers fetched logo bytes (or records transient failure with TTL backoff).
    pub fn ingest_bytes(
        &mut self,
        ctx: &egui::Context,
        url: String,
        result: Result<Vec<u8>, String>,
    ) {
        self.loading.remove(&url);
        let tint = brand_tint_for_icon_url(&url);
        match result {
            Ok(bytes) => match decode_image_or_svg_with_tint(&bytes, tint) {
                Ok(color_img) => {
                    let size = color_img.size;
                    let tex = ctx.load_texture(
                        format!("app_logo_{url}"),
                        color_img,
                        TextureOptions::LINEAR,
                    );
                    self.failed.remove(&url);
                    self.textures.insert(url, (tex, size));
                }
                Err(_) => {
                    self.failed.insert(url, Instant::now());
                }
            },
            Err(_) => {
                self.failed.insert(url, Instant::now());
            }
        }
    }

    /// Marks a URL as temporarily failed with TTL backoff.
    #[allow(dead_code)]
    pub fn mark_failed(&mut self, url: &str) {
        self.loading.remove(url);
        self.failed.insert(url.to_string(), Instant::now());
    }

    /// Paints a rounded app logo tile inside `rect`, queuing an async fetch if needed.
    #[allow(clippy::too_many_arguments)]
    pub fn paint_logo_tile(
        &mut self,
        painter: &egui::Painter,
        rect: Rect,
        label: &str,
        slug: &str,
        explicit_logo: Option<&str>,
        fallback_domain: Option<&str>,
        fetch_queue: &mut Vec<String>,
    ) {
        let rounding = CornerRadius::same(((rect.width() * 0.25).round() as u8).clamp(6, 12));
        if let Some(url) = self.resolve_logo_url(slug, explicit_logo, fallback_domain) {
            if let Some((tex, size)) = self.textures.get(&url) {
                // Crisp white badge matching web UI `.cw-service-symbol.has-logo`.
                painter.rect_filled(rect, rounding, Color32::WHITE);
                painter.rect_stroke(
                    rect,
                    rounding,
                    Stroke::new(1.0, Color32::from_black_alpha(32)),
                    StrokeKind::Inside,
                );
                let pad = (rect.width() * 0.16).max(3.0);
                let inner = rect.shrink(pad);
                let iw = (size[0].max(1)) as f32;
                let ih = (size[1].max(1)) as f32;
                let scale = (inner.width() / iw).min(inner.height() / ih);
                let draw_rect = Rect::from_center_size(inner.center(), egui::vec2(iw * scale, ih * scale));
                painter.image(
                    tex.id(),
                    draw_rect,
                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                    Color32::WHITE,
                );
                return;
            }
            if !self.loading.contains(&url) && !self.is_recently_failed(&url) {
                self.loading.insert(url.clone());
                fetch_queue.push(url);
            }
        }

        // Refined tinted monogram fallback while loading or when unavailable.
        let accent = monogram_accent(if slug.is_empty() { label } else { slug });
        painter.rect_filled(rect, rounding, with_alpha(accent, 34));
        painter.rect_stroke(
            rect,
            rounding,
            Stroke::new(1.0, with_alpha(accent, 78)),
            StrokeKind::Inside,
        );
        let initial = label
            .trim()
            .chars()
            .next()
            .or_else(|| slug.trim().chars().next())
            .map(|c| c.to_uppercase().to_string())
            .unwrap_or_else(|| "A".to_string());
        let font_sz = (rect.height() * 0.44).clamp(11.0, 20.0);
        painter.text(
            rect.center(),
            Align2::CENTER_CENTER,
            initial,
            bold_font(font_sz),
            TEXT_PRIMARY(),
        );
        let _ = BORDER_HAIRLINE();
    }

    /// Paints a compact silver-rimmed badge with a real decoded website favicon
    /// or connected app / MCP logo inside `rect`, queuing an async fetch if needed.
    /// Returns `true` when the real icon texture was drawn, or `false` so the
    /// caller can paint a crisp silver-shimmering vector tool icon while loading.
    #[allow(clippy::too_many_arguments)]
    pub fn paint_shimmer_brand_icon(
        &mut self,
        painter: &egui::Painter,
        rect: Rect,
        slug: &str,
        explicit_logo: Option<&str>,
        fallback_domain: Option<&str>,
        shimmer_strength: f32,
        rim_color: Color32,
        fetch_queue: &mut Vec<String>,
    ) -> bool {
        let Some(url) = self.resolve_logo_url(slug, explicit_logo, fallback_domain) else {
            return false;
        };
        if let Some((tex, size)) = self.textures.get(&url) {
            let rounding = CornerRadius::same(((rect.width() * 0.26).round() as u8).clamp(4, 7));
            let s = shimmer_strength.clamp(0.0, 1.0);
            // Frosted silver-white pill backdrop keeps dark brand marks (GitHub, Notion, X) sharp.
            let backdrop_alpha = (228.0 + s * 27.0).round() as u8;
            painter.rect_filled(
                rect,
                rounding,
                Color32::from_rgba_unmultiplied(244, 247, 252, backdrop_alpha),
            );
            let pad = (rect.width() * 0.14).max(2.0);
            let inner = rect.shrink(pad);
            let iw = (size[0].max(1)) as f32;
            let ih = (size[1].max(1)) as f32;
            let scale = (inner.width() / iw).min(inner.height() / ih);
            let draw_rect = Rect::from_center_size(inner.center(), egui::vec2(iw * scale, ih * scale));
            painter.image(
                tex.id(),
                draw_rect,
                Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                Color32::WHITE,
            );
            // Subtle passing silver shimmer sheen across the icon badge.
            if s > 0.05 {
                let sheen_w = (rect.width() * 0.42).max(4.0);
                let sheen_x = rect.min.x + (rect.width() - sheen_w) * s;
                let sheen_rect = Rect::from_min_max(
                    pos2(sheen_x, rect.min.y),
                    pos2((sheen_x + sheen_w).min(rect.max.x), rect.max.y),
                );
                painter.with_clip_rect(rect).rect_filled(
                    sheen_rect,
                    CornerRadius::same(2),
                    Color32::from_rgba_unmultiplied(255, 255, 255, (s * 92.0) as u8),
                );
            }
            painter.rect_stroke(
                rect,
                rounding,
                Stroke::new(1.15, rim_color),
                StrokeKind::Inside,
            );
            return true;
        }
        if !self.loading.contains(&url) && !self.is_recently_failed(&url) {
            self.loading.insert(url.clone());
            fetch_queue.push(url);
        }
        false
    }

    /// Returns true if a real decoded logo texture is ready for this service.
    #[allow(dead_code)]
    pub fn has_texture(&self, slug: &str, explicit_logo: Option<&str>, fallback_domain: Option<&str>) -> bool {
        self.resolve_logo_url(slug, explicit_logo, fallback_domain)
            .is_some_and(|u| self.textures.contains_key(&u))
    }

    /// Returns a loaded image texture (`TextureId`, `[width, height]`) for a server-relative
    /// `/api/...` or `https://` image URL, queueing an authenticated background fetch if needed.
    pub fn get_or_fetch_image(
        &mut self,
        url: &str,
        fetch_queue: &mut Vec<String>,
    ) -> Option<(egui::TextureId, [usize; 2])> {
        let key = url.trim();
        if key.is_empty() {
            return None;
        }
        if let Some((tex, size)) = self.textures.get(key) {
            return Some((tex.id(), *size));
        }
        if (key.starts_with("/api/") || key.starts_with("https://"))
            && !self.loading.contains(key)
            && !self.is_recently_failed(key)
        {
            self.loading.insert(key.to_string());
            fetch_queue.push(key.to_string());
        }
        None
    }

    /// Paints a CueDesign-inspired AI model or provider brand icon badge inside `rect`
    /// using the real SVG from `/api/model-icons/...` inside a crisp frosted squircle well,
    /// with instant vector brand marks while loading or offline.
    pub fn paint_model_brand_icon(
        &mut self,
        painter: &egui::Painter,
        rect: Rect,
        brand_id: &str,
        icon_url: &str,
        fetch_queue: &mut Vec<String>,
    ) {
        let rounding = CornerRadius::same(((rect.width() * 0.28).round() as u8).clamp(4, 10));
        let key = icon_url.trim();
        let brand_lc = brand_id.trim().to_ascii_lowercase();

        if !key.is_empty() {
            if let Some((tex, size)) = self.textures.get(key) {
                let is_full_bleed = key.ends_with("/pikrouter.svg")
                    && (brand_lc == "pikrouter" || brand_lc == "pikpam");
                if !is_full_bleed {
                    painter.rect_filled(rect, rounding, Color32::from_rgb(248, 249, 252));
                    painter.rect_stroke(
                        rect,
                        rounding,
                        Stroke::new(1.0, Color32::from_black_alpha(28)),
                        StrokeKind::Inside,
                    );
                }
                let pad = if is_full_bleed { 0.0 } else { (rect.width() * 0.17).max(2.0) };
                let inner = rect.shrink(pad);
                let iw = (size[0].max(1)) as f32;
                let ih = (size[1].max(1)) as f32;
                let scale = (inner.width() / iw).min(inner.height() / ih);
                let draw_rect = Rect::from_center_size(inner.center(), egui::vec2(iw * scale, ih * scale));
                painter.image(
                    tex.id(),
                    draw_rect,
                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                    Color32::WHITE,
                );
                return;
            }
            if (key.starts_with("/api/") || key.starts_with("https://"))
                && !self.loading.contains(key)
                && !self.is_recently_failed(key)
            {
                self.loading.insert(key.to_string());
                fetch_queue.push(key.to_string());
            }
        }

        paint_model_brand_fallback(painter, rect, rounding, &brand_lc);
    }
}

fn paint_model_brand_fallback(
    painter: &egui::Painter,
    rect: Rect,
    rounding: CornerRadius,
    brand_lc: &str,
) {
    let c = rect.center();
    let r = (rect.width().min(rect.height()) * 0.34).max(3.5);
    match brand_lc {
        "anthropic" | "claude" | "claude-code" | "claude-cli" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(252, 245, 241));
            painter.rect_stroke(
                rect,
                rounding,
                Stroke::new(1.0, Color32::from_rgba_unmultiplied(217, 119, 87, 90)),
                StrokeKind::Inside,
            );
            let rust_col = Color32::from_rgb(0xD9, 0x77, 0x57);
            let sw = (rect.width() * 0.095).clamp(1.2, 2.2);
            for i in 0..8 {
                let ang = (i as f32) * std::f32::consts::FRAC_PI_4;
                let dx = ang.cos() * r;
                let dy = ang.sin() * r;
                painter.line_segment(
                    [pos2(c.x - dx * 0.2, c.y - dy * 0.2), pos2(c.x + dx, c.y + dy)],
                    Stroke::new(sw, rust_col),
                );
            }
        }
        "google" | "gemini" | "gemini-cli" | "antigravity" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(245, 248, 255));
            painter.rect_stroke(
                rect,
                rounding,
                Stroke::new(1.0, Color32::from_rgba_unmultiplied(66, 133, 244, 80)),
                StrokeKind::Inside,
            );
            let star_pts = vec![
                pos2(c.x, c.y - r),
                pos2(c.x + r * 0.28, c.y - r * 0.28),
                pos2(c.x + r, c.y),
                pos2(c.x + r * 0.28, c.y + r * 0.28),
                pos2(c.x, c.y + r),
                pos2(c.x - r * 0.28, c.y + r * 0.28),
                pos2(c.x - r, c.y),
                pos2(c.x - r * 0.28, c.y - r * 0.28),
            ];
            painter.add(egui::Shape::convex_polygon(
                star_pts,
                Color32::from_rgb(0x42, 0x85, 0xF4),
                Stroke::NONE,
            ));
        }
        "openai" | "chatgpt" | "codex-cli" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(248, 249, 252));
            painter.rect_stroke(
                rect,
                rounding,
                Stroke::new(1.0, Color32::from_black_alpha(30)),
                StrokeKind::Inside,
            );
            let ink = Color32::from_rgb(0x11, 0x13, 0x18);
            let sw = (rect.width() * 0.085).clamp(1.1, 1.8);
            painter.circle_stroke(c, r * 0.82, Stroke::new(sw, ink));
            for i in 0..3 {
                let ang = (i as f32) * std::f32::consts::FRAC_PI_3;
                let dx = ang.cos() * r * 0.82;
                let dy = ang.sin() * r * 0.82;
                painter.line_segment([pos2(c.x - dx, c.y - dy), pos2(c.x + dx, c.y + dy)], Stroke::new(sw * 0.85, ink));
            }
        }
        "deepseek" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(0x4D, 0x6B, 0xFE));
            painter.text(c, Align2::CENTER_CENTER, "D", bold_font((rect.height() * 0.56).clamp(9.0, 17.0)), Color32::WHITE);
        }
        "pikrouter" | "pikpam" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(0x3B, 0x82, 0xF6));
            painter.text(c, Align2::CENTER_CENTER, "P", bold_font((rect.height() * 0.56).clamp(9.0, 17.0)), Color32::WHITE);
        }
        "opencode" | "opencode-cli" | "opencode-zen" | "opencode-go" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(0x16, 0x18, 0x1D));
            painter.rect_stroke(rect, rounding, Stroke::new(1.0, Color32::from_white_alpha(38)), StrokeKind::Inside);
            let inner = Rect::from_center_size(c, egui::vec2(r * 1.15, r * 1.15));
            painter.rect_stroke(inner, CornerRadius::same(2), Stroke::new(1.6, Color32::WHITE), StrokeKind::Inside);
        }
        "github-copilot" => {
            painter.rect_filled(rect, rounding, Color32::from_rgb(0x18, 0x1B, 0x22));
            painter.rect_stroke(rect, rounding, Stroke::new(1.0, Color32::from_white_alpha(36)), StrokeKind::Inside);
            painter.text(c, Align2::CENTER_CENTER, "C", bold_font((rect.height() * 0.54).clamp(9.0, 16.0)), Color32::WHITE);
        }
        _ => {
            let accent = monogram_accent(brand_lc);
            painter.rect_filled(rect, rounding, with_alpha(accent, 34));
            painter.rect_stroke(rect, rounding, Stroke::new(1.0, with_alpha(accent, 85)), StrokeKind::Inside);
            let initial = brand_lc
                .chars()
                .next()
                .map(|ch| ch.to_uppercase().to_string())
                .unwrap_or_else(|| "M".to_string());
            painter.text(c, Align2::CENTER_CENTER, initial, bold_font((rect.height() * 0.52).clamp(9.0, 16.0)), TEXT_PRIMARY());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_inline_svg_to_color_image() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#ff0000"/></svg>"##;
        let img = decode_image_or_svg(svg).expect("SVG should decode cleanly");
        assert!(img.size[0] > 0 && img.size[1] > 0);
        // Center pixel should be opaque red.
        let cx = img.size[0] / 2;
        let cy = img.size[1] / 2;
        let p = img[(cx, cy)];
        assert!(p.r() > 200 && p.a() > 200);
    }

    #[test]
    fn decodes_viewbox_only_currentcolor_svgs_and_rejects_generic_sparkle() {
        let subq = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="currentColor"><rect width="16" height="16"/><rect x="16" y="16" width="16" height="16"/></svg>"##;
        let img = decode_image_or_svg_with_tint(subq, "#4D6BFE").expect("viewBox-only SVG should decode");
        assert!(img.pixels.iter().any(|px| px.a() > 100 && px.b() > 180));

        let opencode = br##"<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M15.6 6.6H8.4V17.4H15.6V6.6ZM19.2 21H4.8V3H19.2V21Z" fill="currentColor"/></svg>"##;
        let oc_img = decode_image_or_svg_with_tint(opencode, "#111318").expect("opencode SVG should decode");
        assert!(oc_img.pixels.iter().any(|px| px.a() > 100));

        let sparkle = br##"<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9.8132 15.9038L9 18.75" stroke="currentColor"/></svg>"##;
        assert!(decode_image_or_svg(sparkle).is_err());
    }

    #[test]
    fn resolves_known_service_domains_and_hosts() {
        assert_eq!(resolve_service_domain("github"), Some("github.com"));
        assert_eq!(resolve_service_domain("google_calendar"), Some("calendar.google.com"));
        assert_eq!(resolve_service_domain("tavily"), Some("tavily.com"));
        assert_eq!(resolve_service_domain("coolify"), Some("coolify.io"));
        assert_eq!(resolve_service_domain("slack-mcp"), Some("slack.com"));
        assert_eq!(resolve_service_domain("unknown_custom_thing"), None);

        assert_eq!(
            extract_host_domain("https://www.api.example.com:8443/v1"),
            Some("api.example.com".to_string())
        );
        assert_eq!(extract_host_domain("http://127.0.0.1:8321"), None);
        assert_eq!(extract_host_domain("localhost:3000"), None);
        assert_eq!(extract_host_domain("github.com"), Some("github.com".to_string()));
    }

    #[test]
    fn logo_url_priority_enforces_https_only() {
        let mut cache = AppLogoCache::new();
        cache.remember_service_logos(&[
            ConnectedServiceItem {
                slug: "notion".into(),
                name: "Notion".into(),
                logo: Some("https://cdn.example.com/notion.svg".into()),
                ..Default::default()
            },
            ConnectedServiceItem {
                slug: "insecure".into(),
                name: "Insecure".into(),
                logo: Some("http://evil.example.com/a.png".into()),
                ..Default::default()
            },
        ]);

        // Explicit HTTPS wins over cached & domain fallback.
        assert_eq!(
            cache.resolve_logo_url("notion", Some("https://override.example.com/n.png"), Some("other.com")),
            Some("https://override.example.com/n.png".to_string())
        );
        // Cached HTTPS logo beats DuckDuckGo fallback.
        assert_eq!(
            cache.resolve_logo_url("notion", None, None),
            Some("https://cdn.example.com/notion.svg".to_string())
        );
        // Non-HTTPS explicit logo is rejected and falls back to domain.
        assert_eq!(
            cache.resolve_logo_url("github", Some("http://insecure.example.com/gh.png"), None),
            Some("https://icons.duckduckgo.com/ip3/github.com.ico".to_string())
        );
        // Insecure cached logo is ignored.
        assert_eq!(cache.resolve_logo_url("insecure", None, None), None);
        // Unknown slug uses fallback domain.
        assert_eq!(
            cache.resolve_logo_url("custom-api", None, Some("https://api.stripe.com/v1")),
            Some("https://icons.duckduckgo.com/ip3/api.stripe.com.ico".to_string())
        );
    }
}
