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
