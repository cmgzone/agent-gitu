use crate::models::ConnectedServiceItem;
use crate::theme::{bold_font, with_alpha, BORDER_HAIRLINE, TEXT_PRIMARY};
use eframe::egui::{self, pos2, Align2, Color32, CornerRadius, Rect, SizeHint, Stroke, StrokeKind, TextureHandle, TextureOptions};
use std::collections::{HashMap, HashSet};

/// Decodes SVG, PNG, JPEG, WebP, GIF, or ICO bytes into an egui `ColorImage`.
pub fn decode_image_or_svg(bytes: &[u8]) -> Result<egui::ColorImage, String> {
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
        if let Ok(img) = egui_extras::image::load_svg_bytes_with_size(
            bytes,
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
    failed: HashSet<String>,
    slug_urls: HashMap<String, String>,
}

impl AppLogoCache {
    pub fn new() -> Self {
        Self::default()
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

    /// Registers fetched logo bytes (or records failure so it is not retried endlessly).
    pub fn ingest_bytes(
        &mut self,
        ctx: &egui::Context,
        url: String,
        result: Result<Vec<u8>, String>,
    ) {
        self.loading.remove(&url);
        match result {
            Ok(bytes) => match decode_image_or_svg(&bytes) {
                Ok(color_img) => {
                    let size = color_img.size;
                    let tex = ctx.load_texture(
                        format!("app_logo_{url}"),
                        color_img,
                        TextureOptions::LINEAR,
                    );
                    self.textures.insert(url, (tex, size));
                }
                Err(_) => {
                    self.failed.insert(url);
                }
            },
            Err(_) => {
                self.failed.insert(url);
            }
        }
    }

    /// Marks a URL as failed without retrying (used when offline).
    pub fn mark_failed(&mut self, url: &str) {
        self.loading.remove(url);
        self.failed.insert(url.to_string());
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
            if !self.loading.contains(&url) && !self.failed.contains(&url) {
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
        if !self.loading.contains(&url) && !self.failed.contains(&url) {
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
