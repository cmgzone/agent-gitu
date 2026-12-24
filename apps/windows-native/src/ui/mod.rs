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
pub mod mail;
pub mod markdown;
pub mod mascots;
pub mod onboarding;
pub mod rail;
pub mod sidebar;
pub mod vault;
pub mod views;
pub mod voice;
pub mod wizard;
pub mod workflows;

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
