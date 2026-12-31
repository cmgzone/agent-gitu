pub mod a2ui;
pub mod agent_editor;
pub mod app_logos;
pub mod calendar;
pub mod chat;
pub mod chrome;
pub mod coding;
pub mod computer;
pub mod connections;
pub mod cowork_cards;
pub mod icons;
pub mod inbox;
pub mod lang_icons;
pub mod mail;
pub mod markdown;
pub mod mascots;
pub mod model_picker;
pub mod offers;
pub mod onboarding;
pub mod rail;
pub mod sidebar;
pub mod tag_picker;
pub mod vault;
pub mod views;
pub mod voice;
pub mod widget_webview;
pub mod wizard;
pub mod workflows;

use eframe::egui;

/// Parse an RFC 3339 / ISO-8601 timestamp string and convert it to the local timezone.
pub fn parse_local_datetime(iso: &str) -> Option<chrono::DateTime<chrono::Local>> {
    chrono::DateTime::parse_from_rfc3339(iso.trim())
        .ok()
        .map(|dt| dt.with_timezone(&chrono::Local))
}

/// Format an RFC 3339 / ISO-8601 timestamp as local `HH:MM`, falling back to
/// raw `HH:MM` extraction only for strings without timezone information.
pub fn format_local_hhmm(iso: &str) -> String {
    let s = iso.trim();
    if let Some(local) = parse_local_datetime(s) {
        return local.format("%H:%M").to_string();
    }
    if s.len() >= 16 {
        if let Some(i) = s.find('T').or_else(|| s.find(' ')) {
            let rest = &s[i + 1..];
            if rest.len() >= 5 && rest.as_bytes()[2] == b':' {
                return rest[..5].to_string();
            }
        }
    }
    String::new()
}

/// Count how many wrapped rows `text` occupies at the default body font (14px)
/// for a given width. Used to grow chat and coding composers as the user types.
pub fn wrapped_text_rows(ctx: &egui::Context, text: &str, width: f32) -> usize {
    if text.is_empty() {
        return 1;
    }
    let font_id = egui::FontId::proportional(14.0);
    let wrap_width = width.max(32.0);
    let mut rows = 0usize;
    for line in text.split('\n') {
        let galley = ctx.fonts(|fonts| {
            fonts.layout(line.to_string(), font_id.clone(), egui::Color32::WHITE, wrap_width)
        });
        rows += galley.rows.len().max(1);
    }
    rows.max(1)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RailTab {
    Chat,
    Code,
    Calendar,
    Agents,
    Workflows,
    Channels,
    Activity,
    Files,
    Mail,
    Cloud,
    Offers,
    Settings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnboardingStep {
    Language,
    SignIn,
    SetupTeam,
    Splash,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppScreen {
    Onboarding(OnboardingStep),
    Workspace,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AvatarExpression {
    Idle,
    Thinking,
    Speaking,
    Surprised,
    Happy,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_rfc3339_utc_timestamps_in_local_timezone() {
        let iso = "2026-12-30T09:59:03.229Z";
        let expected = chrono::DateTime::parse_from_rfc3339(iso)
            .unwrap()
            .with_timezone(&chrono::Local)
            .format("%H:%M")
            .to_string();
        assert_eq!(format_local_hhmm(iso), expected);
        // Non-RFC3339 fallback still extracts HH:MM safely.
        assert_eq!(format_local_hhmm("2026-12-30 14:25:00"), "14:25");
        assert_eq!(format_local_hhmm(""), "");
    }
}
