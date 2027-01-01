use crate::api::gitu::{normalize_server_url, GituApiClient};
use crate::api::pikpam::PikpamClient;
use crate::api::sse::{spawn_sse_stream, spawn_sse_stream_dynamic};
use crate::api::AppEvent;
use crate::models::{
    AgentActivity, AgentComputerStatus, AgentMemoryEntry, AppPrefs, ChiefDecisionItem,
    ChiefSettingsResponse, CodingPermissions, ComputersStreamPayload, ConnectedAppsResponse,
    CoworkLearningResponse, CoworkProactivityResponse, CoworkSpace, CustomConnectionProfile,
    FileListing, GitStatus,
    HostDesktopSettingsResponse, InboxMessage, InboxStateResponse, InboxWorkspaceResponse,
    LocalLinkPairCodeResponse, LocalLinkStatusResponse, MailAccountInfo, MailFolderInfo,
    MailMessageDetail, MailMessageSummary, McpResponse, ModelsCatalogResponse,
    PendingSkillItem, PersonalVaultListResponse, PikpamAccountState, PikpamUser, Project, Run,
    RunCheckpoint, RunEvent, RunFrame, ScheduleItem, SkillItem, SpecialistDef, StoredSession, TeamArtifact,
    TeamConversation, TeamFolder,
    WorkflowTriggerRecord,
    TeamMessage, TeamMission, TeamProfileData, TeamProgress, TeamRequest, TeamThread, TeamWidget, TeamWorkItem,
    Teammate, TeammateAvatar, UsageSummaryResponse,
};
use crate::storage::{
    clear_account_prefs, clear_models_cache, clear_session, load_models_cache, load_prefs,
    load_session, save_models_cache, save_prefs, save_session,
};
use crate::system::{open_url, query_system_disk_usage, DiskUsage, TrayHandle};
use crate::theme::{
    apply_theme_mode, apply_ui_scale, configure_style_and_fonts, is_light_mode, normalize_ui_scale,
    set_accent_color, ThemeMode,
};
use crate::ui::agent_editor::{show_agent_editor, template_payload, AgentEditorState, PIKPAM_TEMPLATES};
use crate::ui::app_logos::{decode_image_or_svg, AppLogoCache};
use crate::ui::calendar::{show_calendar_view, CalendarState};
use crate::ui::chat::{show_chat, ChatState};
use crate::ui::chrome::{handle_frameless_resize, show_floating_toast, show_title_bar, IslandState, ToastNotice, TopBarMode};
use crate::ui::coding::{run_status_badge, show_coding_view_with_logos, CodingBrowserCommand, CodingState, RightDrawerTab};
use crate::ui::computer::{build_demo_computer_frame, register_computer_frame, ComputerPanelState};
use crate::ui::mail::{show_mail_view, MailViewState};
use crate::ui::onboarding::{show_onboarding, OnboardingState, LANGUAGES};
use crate::ui::rail::show_rail;
use crate::ui::sidebar::{conv_agent_id, is_group_conv, show_sidebar, SidebarState};
use crate::ui::offers::{show_mobile_connect_modal, show_offers_view, MobileLinksState, OffersState};
use crate::ui::tag_picker::{is_path_already_tagged, show_tag_picker_modal, TagContextKind, TagPickerState};
use crate::ui::views::{
    show_activity_view, show_agents_view, show_cloud_view, show_library_view,
    show_settings_view, SecondaryViewState,
};
use crate::ui::voice::{show_voice_config_modal, VoiceAction, VoicePhase, VoiceState};
use crate::ui::wizard::{build_wizard_agent_specs, show_setup_wizard, SetupWizardState};
use crate::ui::workflows::{show_workflows, WorkflowEditorState};
use crate::ui::{AppScreen, OnboardingStep, RailTab};
use eframe::egui::{self, Align2, Id, TextEdit};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::runtime::Runtime;
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::sync::watch;

pub struct PikpamApp {
    rt: Arc<Runtime>,
    tx: UnboundedSender<AppEvent>,
    rx: UnboundedReceiver<AppEvent>,
    _tray: Option<TrayHandle>,
    egui_ctx: egui::Context,

    // Navigation & screen state
    screen: AppScreen,
    active_tab: RailTab,
    onboarding: OnboardingState,
    sidebar_state: SidebarState,
    chat_state: ChatState,
    computer_state: ComputerPanelState,
    coding_state: CodingState,
    agent_editor: AgentEditorState,
    workflow_state: WorkflowEditorState,
    secondary_state: SecondaryViewState,

    // Persisted session & prefs
    prefs: AppPrefs,
    session: StoredSession,
    pikpam_client: PikpamClient,
    gitu_client: Option<GituApiClient>,
    account: Option<PikpamAccountState>,

    // Live workspace data
    connected: bool,
    connecting: bool,
    agents: Vec<Teammate>,
    conversations: Vec<TeamConversation>,
    active_conv_id: Option<String>,
    pending_open_agent_dm: Option<String>,
    active_thread_id: String,
    conv_threads: HashMap<String, Vec<TeamThread>>,
    conv_messages: HashMap<String, Vec<TeamMessage>>,
    conv_requests: HashMap<String, Vec<TeamRequest>>,
    conv_missions: HashMap<String, Vec<TeamMission>>,
    conv_progresses: HashMap<String, Vec<TeamProgress>>,
    conv_work_history: HashMap<String, Vec<TeamWorkItem>>,
    conv_coding_tasks: HashMap<String, Vec<crate::models::CoworkCodingTask>>,
    conv_folders: HashMap<String, Vec<TeamFolder>>,
    conv_widgets: HashMap<String, Vec<TeamWidget>>,
    conv_artifacts: HashMap<String, Vec<TeamArtifact>>,
    conv_busy: HashMap<String, bool>,
    conv_change_seq: HashMap<String, i64>,
    conv_after_cursors: HashMap<String, Arc<AtomicI64>>,
    conv_change_cursors: HashMap<String, Arc<AtomicI64>>,
    run_after_cursors: HashMap<String, Arc<AtomicI64>>,
    run_frame_cursors: HashMap<String, Arc<AtomicI64>>,
    pending_app_auth_links: HashMap<String, String>,
    dismissed_request_ids: HashSet<String>,
    agent_computers: HashMap<String, AgentComputerStatus>,
    ssh_fingerprints: HashMap<String, (String, Result<String, String>)>,
    busy_agent_ids: Vec<String>,
    waiting_agent_ids: Vec<String>,
    agent_activities: HashMap<String, AgentActivity>,
    spaces: Vec<CoworkSpace>,
    active_space_id: Option<String>,
    agent_memories: HashMap<String, Vec<AgentMemoryEntry>>,

    // Coding Agent & Git
    runs: Vec<Run>,
    active_run_detail: Option<Run>,
    run_events: HashMap<String, Vec<RunEvent>>,
    run_frames: HashMap<String, Vec<RunFrame>>,
    run_checkpoints: HashMap<String, Vec<RunCheckpoint>>,
    git_status: Option<GitStatus>,
    git_diff: String,

    // Models, Inbox, Files, Settings Console
    models_catalog: Option<ModelsCatalogResponse>,
    inbox_state: Option<InboxStateResponse>,
    inbox_messages: HashMap<String, Vec<InboxMessage>>,
    inbox_workspaces: HashMap<String, InboxWorkspaceResponse>,
    projects: Vec<Project>,
    file_listing: Option<FileListing>,
    skills: Vec<SkillItem>,
    specialists: Vec<SpecialistDef>,
    pending_skills: Vec<PendingSkillItem>,
    learning: Option<CoworkLearningResponse>,
    proactivity: Option<CoworkProactivityResponse>,
    connected_apps: Option<ConnectedAppsResponse>,
    custom_connections: Vec<CustomConnectionProfile>,
    app_logos: AppLogoCache,
    mcp: Option<McpResponse>,
    team_profile: Option<TeamProfileData>,
    coding_perms: Option<CodingPermissions>,
    chief_settings: Option<ChiefSettingsResponse>,
    chief_decisions: Vec<ChiefDecisionItem>,
    vault: Option<PersonalVaultListResponse>,
    local_link: Option<LocalLinkStatusResponse>,
    native_local_link: crate::local_link::NativeLocalLink,
    pair_code: Option<LocalLinkPairCodeResponse>,
    host_desktop: Option<HostDesktopSettingsResponse>,
    usage: Option<UsageSummaryResponse>,
    rail_more_open: bool,
    rail_account_open: bool,
    calendar_state: CalendarState,
    pending_schedule_create: bool,
    schedules_tz: String,
    schedules_items: Vec<ScheduleItem>,
    workflow_triggers: Vec<WorkflowTriggerRecord>,
    mail_state: MailViewState,
    mail_accounts: Vec<MailAccountInfo>,
    mail_folders: Vec<MailFolderInfo>,
    mail_messages: Vec<MailMessageSummary>,
    mail_detail: Option<MailMessageDetail>,

    // SSE cancellation handles
    hub_cancel: Option<watch::Sender<bool>>,
    conv_cancel: Option<watch::Sender<bool>>,
    inbox_cancel: Option<watch::Sender<bool>>,
    run_cancel: Option<watch::Sender<bool>>,
    computers_cancel: Option<watch::Sender<bool>>,
    workflow_events_cancel: Option<watch::Sender<bool>>,
    workflow_run_cancel: Option<std::sync::Arc<std::sync::atomic::AtomicBool>>,

    // UI overlays & system metrics
    voice_state: VoiceState,
    pikfly: crate::pikfly::PikflyState,
    tts_child: Option<std::process::Child>,
    setup_wizard: SetupWizardState,
    tag_picker: TagPickerState,
    onboarding_flow_active: bool,
    disk_usage: Option<DiskUsage>,
    toast: Option<ToastNotice>,
    toast_action: Option<PendingToastAction>,
    pending_add_folder: Option<String>,
    server_download: Option<crate::local_server::ServerDownloadProgress>,
    server_download_busy: bool,
    server_update_info: Option<crate::local_server::LocalServerUpdateInfo>,
    server_update_checking: bool,
    server_update_checked_once: bool,
    silent_update_check: bool,
    app_update_progress: Option<crate::app_updater::AppUpdateProgress>,
    app_update_ready: Option<crate::app_updater::ReadyAppUpdate>,
    app_update_prompt_open: bool,
    app_update_checking: bool,
    app_update_applying: bool,
    app_update_silent: bool,
    new_chat_modal_open: bool,
    new_chat_title: String,
    new_chat_is_group: bool,
    new_chat_members: Vec<String>,
    new_chat_focus_requested: bool,
    add_widget_modal: AddWidgetModalState,
    embedded_widget_webview: crate::ui::widget_webview::EmbeddedWidgetWebView,
    embedded_preview_webview: crate::ui::widget_webview::EmbeddedPreviewWebView,
    mobile_modal_platform: Option<&'static str>,
    mobile_modal_qr_app: bool,
    mobile_links_state: MobileLinksState,
    offers_state: OffersState,
    help_modal_open: bool,
    logout_modal_open: bool,
    logout_clear_ai_providers: bool,
    splash_started_at: Option<f64>,
    smooth_key_scroll_y: f32,
    last_wall_tick: std::time::SystemTime,
    last_local_watchdog_at: f64,
    local_watchdog_in_flight: bool,
}

#[derive(Debug, Clone)]
struct AddWidgetModalState {
    open: bool,
    conv_id: Option<String>,
    title: String,
    kind: String, // "text" | "stats" | "list" | "progress" | "links"
    body: String,
    shared: bool,
    saving: bool,
}

impl Default for AddWidgetModalState {
    fn default() -> Self {
        Self {
            open: false,
            conv_id: None,
            title: String::new(),
            kind: "text".to_string(),
            body: String::new(),
            shared: false,
            saving: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum PendingToastAction {
    UpdateLocalServer,
    InstallAppUpdate,
    SwitchToLocalServer,
}

impl PikpamApp {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_style_and_fonts(&cc.egui_ctx);

        let rt = Arc::new(
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .expect("Failed to create Tokio runtime"),
        );
        let (tx, rx) = mpsc::unbounded_channel();
        let tray = TrayHandle::init(tx.clone(), cc.egui_ctx.clone());

        // Native Local Link bridge: lets this Windows app act as the Local PC for a
        // Cloud Agent (pairing, shared folders, files and commands).
        let native_local_link = crate::local_link::load();
        let native_link_rx = native_local_link.subscribe();
        rt.spawn(native_local_link.clone().run_forever(native_link_rx));

        let prefs = load_prefs();
        set_accent_color(&prefs.accent);
        apply_ui_scale(&cc.egui_ctx, &prefs.ui_scale);
        apply_theme_mode(&cc.egui_ctx, ThemeMode::parse(&prefs.theme));
        let session = load_session().unwrap_or_default();
        let onboarding = OnboardingState::new(&prefs.language, &prefs.last_local_url);
        let disk_usage = query_system_disk_usage();

        let has_saved_session =
            !session.server_url.trim().is_empty() || !session.pikpam_token.trim().is_empty();
        let preview_env = std::env::var("PIKPAM_PREVIEW_SCREEN").ok();
        let mut agent_editor = AgentEditorState::default();
        let (start_screen, start_tab) = match preview_env.as_deref() {
            Some("language") => (AppScreen::Onboarding(OnboardingStep::Language), RailTab::Chat),
            Some("signin") => (AppScreen::Onboarding(OnboardingStep::SignIn), RailTab::Chat),
            Some("setup") => (AppScreen::Onboarding(OnboardingStep::SetupTeam), RailTab::Chat),
            Some("wizard") => {
                (AppScreen::Workspace, RailTab::Chat)
            }
            Some("splash") => (AppScreen::Onboarding(OnboardingStep::Splash), RailTab::Chat),
            Some("code") => (AppScreen::Workspace, RailTab::Code),
            Some("code_browser") => (AppScreen::Workspace, RailTab::Code),
            Some("calendar") => (AppScreen::Workspace, RailTab::Calendar),
            Some("mail") => (AppScreen::Workspace, RailTab::Mail),
            Some("activity") => (AppScreen::Workspace, RailTab::Activity),
            Some("workflows") => (AppScreen::Workspace, RailTab::Workflows),
            Some("agents") => (AppScreen::Workspace, RailTab::Agents),
            Some("agent_create") => {
                agent_editor.open_create();
                (AppScreen::Workspace, RailTab::Agents)
            }
            Some("settings") => (AppScreen::Workspace, RailTab::Settings),
            Some("cloud") => (AppScreen::Workspace, RailTab::Cloud),
            Some("offers") => (AppScreen::Workspace, RailTab::Offers),
            Some("chat") | Some("chat_rich") | Some("chat_computer") | Some("chat_working") | Some("chat_model") => {
                (AppScreen::Workspace, RailTab::Chat)
            }
            _ => {
                let s = if prefs.onboarding_completed && has_saved_session {
                    AppScreen::Onboarding(OnboardingStep::Splash)
                } else {
                    AppScreen::Onboarding(OnboardingStep::Language)
                };
                (s, RailTab::Chat)
            }
        };

        let secondary_state = SecondaryViewState {
            settings_local_url: if !session.server_url.is_empty() {
                session.server_url.clone()
            } else {
                prefs.last_local_url.clone()
            },
            ..Default::default()
        };

        let preview_wizard = preview_env.as_deref() == Some("wizard");
        let onboarding_flow_active = !prefs.onboarding_completed && preview_env.is_none();
        let mut setup_wizard = SetupWizardState::default();
        if preview_wizard {
            setup_wizard.open_for_onboarding(None);
        }
        let initial_pikfly_mode = crate::pikfly::PikflyMode::from_str(&prefs.pikfly_mode);
        let initial_models_catalog = if has_saved_session {
            load_models_cache()
        } else {
            None
        };
        let mut app = Self {
            rt,
            tx,
            rx,
            _tray: tray,
            egui_ctx: cc.egui_ctx.clone(),
            screen: start_screen,
            active_tab: start_tab,
            onboarding,
            sidebar_state: SidebarState::default(),
            chat_state: ChatState::new(),
            computer_state: ComputerPanelState::default(),
            coding_state: CodingState::default(),
            agent_editor,
            workflow_state: WorkflowEditorState::default(),
            secondary_state,
            prefs,
            session,
            pikpam_client: PikpamClient::default_client(),
            gitu_client: None,
            account: None,
            connected: false,
            connecting: false,
            agents: Vec::new(),
            conversations: Vec::new(),
            active_conv_id: None,
            pending_open_agent_dm: None,
            active_thread_id: "main".to_string(),
            conv_threads: HashMap::new(),
            conv_messages: HashMap::new(),
            conv_requests: HashMap::new(),
            conv_missions: HashMap::new(),
            conv_progresses: HashMap::new(),
            conv_work_history: HashMap::new(),
            conv_coding_tasks: HashMap::new(),
            conv_folders: HashMap::new(),
            conv_widgets: HashMap::new(),
            conv_artifacts: HashMap::new(),
            conv_busy: HashMap::new(),
            conv_change_seq: HashMap::new(),
            conv_after_cursors: HashMap::new(),
            conv_change_cursors: HashMap::new(),
            run_after_cursors: HashMap::new(),
            run_frame_cursors: HashMap::new(),
            pending_app_auth_links: HashMap::new(),
            dismissed_request_ids: HashSet::new(),
            agent_computers: HashMap::new(),
            ssh_fingerprints: HashMap::new(),
            busy_agent_ids: Vec::new(),
            waiting_agent_ids: Vec::new(),
            agent_activities: HashMap::new(),
            spaces: Vec::new(),
            active_space_id: None,
            agent_memories: HashMap::new(),
            runs: Vec::new(),
            active_run_detail: None,
            run_events: HashMap::new(),
            run_frames: HashMap::new(),
            run_checkpoints: HashMap::new(),
            git_status: None,
            git_diff: String::new(),
            models_catalog: initial_models_catalog,
            inbox_state: None,
            inbox_messages: HashMap::new(),
            inbox_workspaces: HashMap::new(),
            projects: Vec::new(),
            file_listing: None,
            skills: Vec::new(),
            specialists: Vec::new(),
            pending_skills: Vec::new(),
            learning: None,
            proactivity: None,
            connected_apps: None,
            custom_connections: Vec::new(),
            app_logos: AppLogoCache::new(),
            mcp: None,
            team_profile: None,
            coding_perms: None,
            chief_settings: None,
            chief_decisions: Vec::new(),
            vault: None,
            local_link: None,
            native_local_link,
            pair_code: None,
            host_desktop: None,
            usage: None,
            rail_more_open: false,
            rail_account_open: false,
            calendar_state: CalendarState::default(),
            pending_schedule_create: false,
            schedules_tz: "UTC".to_string(),
            schedules_items: Vec::new(),
            workflow_triggers: Vec::new(),
            mail_state: MailViewState::default(),
            mail_accounts: Vec::new(),
            mail_folders: Vec::new(),
            mail_messages: Vec::new(),
            mail_detail: None,
            hub_cancel: None,
            conv_cancel: None,
            inbox_cancel: None,
            run_cancel: None,
            computers_cancel: None,
            workflow_events_cancel: None,
            workflow_run_cancel: None,
            voice_state: VoiceState::default(),
            pikfly: crate::pikfly::PikflyState {
                mode: initial_pikfly_mode,
                ..Default::default()
            },
            tts_child: None,
            setup_wizard,
            tag_picker: TagPickerState::default(),
            onboarding_flow_active,
            disk_usage,
            toast: None,
            toast_action: None,
            pending_add_folder: None,
            server_download: None,
            server_download_busy: false,
            server_update_info: None,
            server_update_checking: false,
            server_update_checked_once: false,
            silent_update_check: false,
            app_update_progress: None,
            app_update_ready: None,
            app_update_prompt_open: false,
            app_update_checking: false,
            app_update_applying: false,
            app_update_silent: false,
            new_chat_modal_open: false,
            new_chat_title: String::new(),
            new_chat_is_group: false,
            new_chat_members: Vec::new(),
            new_chat_focus_requested: false,
            add_widget_modal: AddWidgetModalState::default(),
            embedded_widget_webview: crate::ui::widget_webview::EmbeddedWidgetWebView::default(),
            embedded_preview_webview: crate::ui::widget_webview::EmbeddedPreviewWebView::default(),
            mobile_modal_platform: None,
            mobile_modal_qr_app: false,
            mobile_links_state: MobileLinksState::default(),
            offers_state: OffersState::default(),
            help_modal_open: false,
            logout_modal_open: false,
            logout_clear_ai_providers: false,
            splash_started_at: None,
            smooth_key_scroll_y: 0.0,
            last_wall_tick: std::time::SystemTime::now(),
            last_local_watchdog_at: 0.0,
            local_watchdog_in_flight: false,
        };

        if preview_env.is_none() && matches!(app.screen, AppScreen::Onboarding(OnboardingStep::Splash)) {
            app.start_auto_restore();
        }
        if preview_env.is_none() {
            app.schedule_startup_app_update_check();
            if app.prefs.pikfly_enabled {
                app.pikfly.hotkey_watcher = Some(crate::pikfly::GlobalHotkeyWatcher::start(
                    app.tx.clone(),
                    app.egui_ctx.clone(),
                ));
                app.pikfly.recent_clocks = crate::pikfly::load_recent_six_clocks(20);
            }
        }
        if matches!(
            preview_env.as_deref(),
            Some("chat_rich") | Some("chat_computer") | Some("chat_working") | Some("chat_model") | Some("agents")
        ) {
            app.seed_rich_chat_preview();
        }
        if preview_env.as_deref() == Some("chat_working") {
            app.conv_busy.insert("prev-vault".into(), true);
            app.busy_agent_ids = vec!["vault".into()];
            app.conv_progresses.insert(
                "prev-vault".into(),
                vec![TeamProgress {
                    agent_id: Some("vault".into()),
                    agent_name: "Vault".into(),
                    phase: Some("responding".into()),
                    text: Some("Checking ==staging backup checksums== across all buckets.\n- Verified `pg_dump` archive integrity\n- Confirmed SHA-256 matches manifest\n```output chart\n{\"type\":\"bar\"".into()),
                    ..Default::default()
                }],
            );
        }
        if preview_env.as_deref() == Some("code") {
            app.seed_code_preview();
        }
        if preview_env.as_deref() == Some("code_browser") {
            app.seed_code_preview();
            app.seed_code_browser_preview();
        }
        if preview_env.as_deref() == Some("chat_model") {
            app.chat_state.model_picker_open = true;
        }
        if preview_env.as_deref() == Some("cloud") {
            app.seed_cloud_preview();
        }
        if preview_env.as_deref() == Some("calendar") {
            app.seed_calendar_preview();
        }
        if preview_env.as_deref() == Some("mail") {
            app.seed_mail_preview();
        }
        if preview_env.as_deref() == Some("activity") {
            app.seed_activity_preview();
        }
        if preview_env.as_deref() == Some("chat_computer") {
            app.computer_state.open = true;
            app.computer_state.agent_id = Some("vault".into());
            app.agent_computers.insert(
                "vault".into(),
                AgentComputerStatus {
                    agent_id: "vault".into(),
                    state: "running".into(),
                    control: Some("shared".into()),
                    use_host_computer: false,
                    label: Some("Private Desktop".into()),
                    ..Default::default()
                },
            );
            let frame_bytes = build_demo_computer_frame("Vault");
            let _ = register_computer_frame(&cc.egui_ctx, &mut app.computer_state, "vault", &frame_bytes);
            app.computer_state.last_fetch_at = 1_000_000.0;
        }

        // Preload public offer cards so the sidebar claim card can show active
        // offers as soon as the workspace opens.
        app.refresh_offers();

        app
    }

    fn seed_rich_chat_preview(&mut self) {
        self.connected = true;
        self.prefs.sidebar_open = false;
        self.agents = vec![
            Teammate {
                id: "vault".into(),
                name: "Vault".into(),
                tagline: "Database & Storage Engineer".into(),
                avatar: TeammateAvatar { shape: Some("dot-plus".into()), color: Some("#7ccf35".into()), ..Default::default() },
                ..Default::default()
            },
            Teammate {
                id: "pa".into(),
                name: "P.A".into(),
                tagline: "Chief of Staff".into(),
                chief_of_staff: true,
                avatar: TeammateAvatar { shape: Some("orb".into()), color: Some("#ff6b57".into()), ..Default::default() },
                ..Default::default()
            },
            Teammate {
                id: "nova".into(),
                name: "Nova".into(),
                tagline: "Deploy".into(),
                avatar: TeammateAvatar { shape: Some("orb".into()), color: Some("#9c6df2".into()), ..Default::default() },
                ..Default::default()
            },
            Teammate {
                id: "forge".into(),
                name: "Forge".into(),
                tagline: "Code".into(),
                avatar: TeammateAvatar { shape: Some("orb".into()), color: Some("#3fd68f".into()), ..Default::default() },
                ..Default::default()
            },
            Teammate {
                id: "clara".into(),
                name: "Clara".into(),
                tagline: "Support".into(),
                avatar: TeammateAvatar { shape: Some("orb".into()), color: Some("#ec4899".into()), ..Default::default() },
                ..Default::default()
            },
            Teammate {
                id: "scout".into(),
                name: "Scout".into(),
                tagline: "Research".into(),
                avatar: TeammateAvatar { shape: Some("orb".into()), color: Some("#eab308".into()), ..Default::default() },
                ..Default::default()
            },
        ];
        self.models_catalog = Some(ModelsCatalogResponse {
            provider: Some("anthropic".into()),
            model: Some("claude-sonnet-4-5".into()),
            providers: vec![
                crate::models::ModelProviderInfo {
                    id: "anthropic".into(),
                    label: "Anthropic".into(),
                    default_model: "claude-sonnet-4-5".into(),
                    available: true,
                    usable: true,
                    models: vec![
                        crate::models::ModelOption { id: "claude-sonnet-4-5".into(), label: Some("Claude Sonnet 4.5".into()), ..Default::default() },
                        crate::models::ModelOption { id: "claude-opus-4-5".into(), label: Some("Claude Opus 4.5".into()), ..Default::default() },
                    ],
                    ..Default::default()
                },
                crate::models::ModelProviderInfo {
                    id: "openai".into(),
                    label: "OpenAI".into(),
                    default_model: "gpt-5.1".into(),
                    available: true,
                    usable: true,
                    models: vec![
                        crate::models::ModelOption { id: "gpt-5.1".into(), label: Some("GPT-5.1".into()), ..Default::default() },
                        crate::models::ModelOption { id: "o4-mini".into(), label: Some("o4-mini".into()), ..Default::default() },
                    ],
                    ..Default::default()
                },
                crate::models::ModelProviderInfo {
                    id: "deepseek".into(),
                    label: "DeepSeek".into(),
                    default_model: "deepseek-v4.1".into(),
                    available: true,
                    usable: true,
                    models: vec![
                        crate::models::ModelOption { id: "deepseek-v4.1".into(), label: Some("DeepSeek V4.1 Free".into()), ..Default::default() },
                    ],
                    ..Default::default()
                },
            ],
            ..Default::default()
        });
        let cid = "prev-vault".to_string();
        self.conversations = vec![
            TeamConversation { id: cid.clone(), kind: "dm".into(), title: "Vault".into(), member_ids: vec!["vault".into()], ..Default::default() },
            TeamConversation { id: "prev-pa".into(), kind: "dm".into(), title: "P.A".into(), member_ids: vec!["pa".into()], ..Default::default() },
        ];
        self.active_conv_id = Some(cid.clone());
        self.waiting_agent_ids = vec!["vault".into()];
        self.conv_messages.insert(cid.clone(), vec![
            TeamMessage {
                id: "sys-rev".into(),
                seq: 0,
                role: "system".into(),
                text: "AUTOMATIC CODING REVIEW authorized by the owner. Review Main Agent Gitu task run-20261223-d03b23 after completion 2026-12-23T11:04:14.876Z. Goal: hello\nProject: Assigned private workspace\nVerified execution report: {\"taskId\":\"hermes-task-20261223-69d486\",\"goal\":\"hello\",\"tokenTelemetry\":{\"calls\":1,\"inputTokens\":5444,\"outputTokens\":67}}".into(),
                ts: "2026-12-23T12:49:00Z".into(),
                ..Default::default()
            },
            TeamMessage {
                id: "m0".into(),
                seq: 1,
                role: "user".into(),
                text: "Hey Vault!".into(),
                ts: "2026-12-23T12:50:00Z".into(),
                ..Default::default()
            },
            TeamMessage {
                id: "m1".into(),
                seq: 2,
                role: "user".into(),
                text: "Set up staging database backups and open a PR for the migration script.".into(),
                ts: "2026-12-23T12:51:00Z".into(),
                ..Default::default()
            },
            TeamMessage {
                id: "m2".into(),
                seq: 3,
                role: "agent".into(),
                agent_id: Some("vault".into()),
                agent_name: Some("Vault".into()),
                text: "I prepared the **backup schedule** with ==zero downtime== and *verified* the `pg_dump` pipeline.\n\n| Region | Retention | Status |\n| --- | --- | --- |\n| EU Central | 30 days | Active |\n| US East | 90 days | Standby |\n\n```output brief\n{\"title\":\"Backup Readiness\",\"summary\":\"Automated daily snapshots are live and checksum-verified.\",\"highlights\":[{\"label\":\"RPO\",\"text\":\"Under 15 minutes via WAL archiving\"},{\"label\":\"Encryption\",\"text\":\"AES-256 client-side key rotation\"}],\"nextStep\":\"Approve the first Sunday restore drill.\"}\n```\n```output chart\n{\"type\":\"line\",\"title\":\"Restore Latency (sec)\",\"labels\":[\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\"],\"series\":[{\"name\":\"EU\",\"data\":[18,15,14,12,11]}]}\n```\n```output tasks\n{\"title\":\"Migration Checklist\",\"items\":[{\"text\":\"Enable WAL archiving\",\"status\":\"done\"},{\"text\":\"Run dry-run backup\",\"status\":\"in_progress\"},{\"text\":\"Promote staging replica\",\"status\":\"pending\"}]}\n```\n```python\ndef backup_db(target):\n    return run_pg_dump(target, compress=True)\n```\n```output preview\n<html><title>Backup Dashboard</title><body><h1>Live Backup Health</h1><p>All regions healthy and encrypted.</p></body></html>\n```\n```suggestions\n[\"Run dry-run backup\",\"Inspect restore plan\"]\n```".into(),
                ts: "2026-12-23T12:52:00Z".into(),
                artifact_ids: Some(vec!["art-report-pdf".into()]),
                ..Default::default()
            },
        ]);
        self.conv_artifacts.insert(cid.clone(), vec![
            TeamArtifact {
                id: "art-report-pdf".into(),
                name: "Backup_Audit_Report.pdf".into(),
                mime: "application/pdf".into(),
                size: 248_320,
                created_at: "2026-12-23T12:52:00Z".into(),
            },
        ]);
        self.conv_requests.insert(cid, vec![
            TeamRequest {
                id: "rq-gh".into(),
                agent_id: "vault".into(),
                kind: "recommendation".into(),
                title: "Connect GitHub".into(),
                detail: "Work with repository issues, pull requests, and code.".into(),
                status: "open".into(),
                app_connection: Some(crate::models::TeamAppSuggestion {
                    service: "github".into(),
                    name: "GitHub".into(),
                    logo: None,
                    reason: "Work with repository issues, pull requests, and code.".into(),
                    resume_work: true,
                }),
                ..Default::default()
            },
            TeamRequest {
                id: "rq-q".into(),
                agent_id: "vault".into(),
                kind: "question".into(),
                title: "Which region should store encrypted backups?".into(),
                detail: "Choose the closest S3 storage region for lower restore latency.".into(),
                options: vec!["EU Central (Frankfurt)".into(), "US East (Virginia)".into()],
                recommended: Some("EU Central (Frankfurt)".into()),
                status: "answered".into(),
                response: Some("EU Central (Frankfurt)".into()),
                ..Default::default()
            },
        ]);
    }

    fn seed_code_preview(&mut self) {
        self.connected = true;
        self.prefs.sidebar_open = false;
        self.projects = vec![Project {
            name: "pikpam-app".into(),
            path: "C:/workspace/pikpam-app".into(),
            external: false,
            preview_url: None,
            stack_label: Some("Rust / TS".into()),
            app_title: None,
            ..Default::default()
        }];
        self.coding_state.selected_project_path = Some("C:/workspace/pikpam-app".into());
        self.coding_state.active_run_id = Some("run-demo-1".into());
        let run = Run {
            run_id: "run-demo-1".into(),
            goal: "Fix SSE UTF-8 chunking and live text streaming".into(),
            status: "running".into(),
            project: Some("pikpam-app".into()),
            project_path: Some("C:/workspace/pikpam-app".into()),
            branch: Some("feat/streaming".into()),
            model: Some("claude-sonnet-4-5".into()),
            tagged_folders: vec!["C:/workspace/pikpam-app/src".into()],
            writable_folders: vec![],
            usage: Some(crate::models::RunUsage {
                cost_usd: Some(0.0412),
                input_tokens: Some(12400),
                output_tokens: Some(1840),
            }),
            ..Default::default()
        };
        self.runs = vec![run.clone()];
        self.active_run_detail = Some(run);
        self.run_events.insert(
            "run-demo-1".into(),
            vec![
                RunEvent { i: 0, t: "2026-12-23T12:00:00Z".into(), text: "user-msg Fix SSE UTF-8 chunking and live text streaming".into(), typed: None },
                RunEvent { i: 1, t: "2026-12-23T12:00:00Z".into(), text: "activity reasoning".into(), typed: None },
                RunEvent { i: 2, t: "2026-12-23T12:00:01Z".into(), text: "activity reasoning-delta \"Inspecting SseParser byte buffering across TCP chunk boundaries so split multi-byte UTF-8 sequences never produce replacement characters.\"".into(), typed: None },
                RunEvent { i: 3, t: "2026-12-23T12:00:03Z".into(), text: "effort medium — native model reasoning".into(), typed: None },
                RunEvent { i: 4, t: "2026-12-23T12:00:04Z".into(), text: "run read src/api/sse.rs".into(), typed: None },
                RunEvent { i: 5, t: "2026-12-23T12:00:05Z".into(), text: "ok src/api/sse.rs".into(), typed: None },
                RunEvent { i: 6, t: "2026-12-23T12:00:05Z".into(), text: "knowledge 2 fact(s) learned from package.json".into(), typed: None },
                RunEvent { i: 7, t: "2026-12-23T12:00:05Z".into(), text: "checkpoint saved before coding · cp_558396df".into(), typed: None },
                RunEvent { i: 8, t: "2026-12-23T12:00:05Z".into(), text: "project locked: pikpam-app @ /data/Projects/pikpam-app".into(), typed: None },
                RunEvent { i: 9, t: "2026-12-23T12:00:05Z".into(), text: "runtime The model provider runs its own agent loop with Gitu guarded tools.".into(), typed: None },
                RunEvent { i: 10, t: "2026-12-23T12:00:06Z".into(), text: "run edit src/api/sse.rs".into(), typed: None },
                RunEvent { i: 11, t: "2026-12-23T12:00:09Z".into(), text: "lines src/api/sse.rs +38 -12 lines".into(), typed: None },
                RunEvent { i: 12, t: "2026-12-23T12:00:09Z".into(), text: "ok src/api/sse.rs".into(), typed: None },
                RunEvent { i: 13, t: "2026-12-23T12:00:10Z".into(), text: "run cargo test --release".into(), typed: None },
                RunEvent { i: 14, t: "2026-12-23T12:00:15Z".into(), text: "ok cargo test --release".into(), typed: None },
                RunEvent { i: 15, t: "2026-12-23T12:00:15Z".into(), text: "out running 29 tests\ntest api::sse::tests::preserves_split_multibyte_utf8_across_chunks ... ok\ntest result: ok. 29 passed; 0 failed".into(), typed: None },
                RunEvent { i: 16, t: "2026-12-23T12:00:16Z".into(), text: "say Updated `SseParser` to buffer raw bytes until `\\n` so multi-byte UTF-8 glyphs never corrupt across TCP chunks.\n```rust\npub fn push_bytes(&mut self, bytes: &[u8]) -> Vec<SseFrame> {\n    self.byte_buf.extend_from_slice(bytes);\n    self.drain_complete_lines()\n}\n```".into(), typed: None },
                RunEvent { i: 17, t: "2026-12-23T12:00:17Z".into(), text: "tdelta Now verifying reconnect cursor preservation:\n```rust\nlet path_fn = move || {\n    let a = after_atomic.load(Ordering::Relaxed);".into(), typed: None },
            ],
        );
        self.run_frames.insert(
            "run-demo-1".into(),
            vec![
                RunFrame {
                    seq: 1,
                    t: "2026-12-23T12:00:09Z".into(),
                    typed: Some(json!({
                        "type": "file_changed",
                        "path": "src/api/sse.rs",
                        "added": 38,
                        "removed": 12,
                        "diff": [
                            "@@ -14,6 +14,8 @@ pub struct SseParser {",
                            "-    buffer: String,",
                            "+    byte_buf: Vec<u8>,",
                            "     current_event: String,",
                            "     data_lines: Vec<String>,",
                            "+    /// Decode only complete newline-delimited frames."
                        ]
                    })),
                },
                RunFrame {
                    seq: 2,
                    t: "2026-12-23T12:00:15Z".into(),
                    typed: Some(json!({
                        "type": "command_finished",
                        "command": "cargo test --release",
                        "ok": true,
                        "exitCode": 0
                    })),
                },
            ],
        );
        self.git_status = Some(GitStatus {
            root: "C:/workspace/pikpam-app".into(),
            is_repo: true,
            branch: "gitu/hermes-task-20261223-b55962h".into(),
            clean: false,
            changed: vec![
                crate::models::GitChangedFile { path: "src/api/sse.rs".into(), status: "M".into() },
                crate::models::GitChangedFile { path: "src/ui/coding.rs".into(), status: "M".into() },
                crate::models::GitChangedFile { path: "src/ui/a2ui.rs".into(), status: "M".into() },
            ],
            ..Default::default()
        });
        self.git_diff = "@@ -14,7 +14,9 @@\n-    buffer: String,\n+    byte_buf: Vec<u8>,\n+    /// Preserves split UTF-8 characters".into();
    }

    fn seed_cloud_preview(&mut self) {
        self.connected = true;
        self.session.active_vps_id = Some("vps-pro-1".into());
        self.account = Some(PikpamAccountState {
            token: "preview".into(),
            user: Some(PikpamUser {
                email: "founder@pikpam.com".into(),
                name: Some("Alex".into()),
                ..Default::default()
            }),
            credits: Some(crate::models::PikpamCredits {
                balance: 42.50,
                available: Some(42.50),
                currency_formatted: Some("$42.50".into()),
                bonus_balance: Some(10.0),
                ..Default::default()
            }),
            instances: vec![
                crate::models::PikpamCloudInstance {
                    id: "vps-pro-1".into(),
                    name: "Production Agent".into(),
                    plan: "Gitu Cloud Pro".into(),
                    status: "ACTIVE".into(),
                    domain: Some("prod.pikpam.cloud".into()),
                    ..Default::default()
                },
                crate::models::PikpamCloudInstance {
                    id: "vps-core-2".into(),
                    name: "Staging Worker".into(),
                    plan: "Gitu Cloud Core".into(),
                    status: "ACTIVE".into(),
                    domain: Some("staging.pikpam.cloud".into()),
                    ..Default::default()
                },
            ],
            free_claim: None,
            plans: vec![
                crate::models::PikpamCloudPlan {
                    id: "core".into(),
                    name: "Gitu Cloud Core".into(),
                    v_cpus: 4.0,
                    ram_gb: 6.0,
                    storage_gb: 80.0,
                    storage_type: "NVMe".into(),
                    price_usd: 15.0,
                    included_credits: 5.0,
                    is_popular: false,
                    description: Some("Reliable daily automation".into()),
                },
                crate::models::PikpamCloudPlan {
                    id: "pro".into(),
                    name: "Gitu Cloud Pro".into(),
                    v_cpus: 8.0,
                    ram_gb: 16.0,
                    storage_gb: 160.0,
                    storage_type: "NVMe".into(),
                    price_usd: 29.0,
                    included_credits: 12.0,
                    is_popular: true,
                    description: Some("Best for multi-agent teams".into()),
                },
                crate::models::PikpamCloudPlan {
                    id: "scale".into(),
                    name: "Gitu Cloud Scale".into(),
                    v_cpus: 16.0,
                    ram_gb: 32.0,
                    storage_gb: 320.0,
                    storage_type: "NVMe".into(),
                    price_usd: 59.0,
                    included_credits: 25.0,
                    is_popular: false,
                    description: Some("High-throughput workloads".into()),
                },
                crate::models::PikpamCloudPlan {
                    id: "free".into(),
                    name: "Free Shared VPS".into(),
                    v_cpus: 1.0,
                    ram_gb: 2.0,
                    storage_gb: 20.0,
                    storage_type: "SSD".into(),
                    price_usd: 0.0,
                    included_credits: 0.0,
                    is_popular: false,
                    description: Some("Starter shared sandbox".into()),
                },
            ],
        });
    }

    fn seed_calendar_preview(&mut self) {
        self.connected = true;
        self.seed_rich_chat_preview();
        let today = crate::ui::calendar::today_ymd();
        let d_today = crate::ui::calendar::format_iso_date(today.0, today.1, today.2);
        let d_next = crate::ui::calendar::add_days(today, 2);
        let d_next_s = crate::ui::calendar::format_iso_date(d_next.0, d_next.1, d_next.2);
        self.schedules_tz = "UTC".into();
        self.schedules_items = vec![
            ScheduleItem {
                id: "s1".into(),
                source: "cowork".into(),
                source_id: "cw1".into(),
                title: "Morning Executive Brief".into(),
                goal: "Summarize inbox and metrics".into(),
                recurrence: "weekdays".into(),
                at_time: Some("08:30".into()),
                enabled: true,
                status: "scheduled".into(),
                next_run_at: Some(format!("{d_today}T08:30:00Z")),
                agent_id: Some("pa".into()),
                agent_name: Some("P.A".into()),
                ..Default::default()
            },
            ScheduleItem {
                id: "s2".into(),
                source: "cron".into(),
                source_id: "cr1".into(),
                title: "Nightly Backup Verification".into(),
                goal: "Verify staging backups".into(),
                recurrence: "daily".into(),
                at_time: Some("14:00".into()),
                enabled: true,
                status: "scheduled".into(),
                next_run_at: Some(format!("{d_today}T14:00:00Z")),
                agent_id: Some("vault".into()),
                agent_name: Some("Vault".into()),
                ..Default::default()
            },
            ScheduleItem {
                id: "s3".into(),
                source: "followup".into(),
                source_id: "fu1".into(),
                title: "Ship release checklist".into(),
                goal: "Ping team before cutover".into(),
                recurrence: "once".into(),
                run_at: Some(format!("{d_next_s}T17:00:00Z")),
                next_run_at: Some(format!("{d_next_s}T17:00:00Z")),
                enabled: true,
                status: "scheduled".into(),
                agent_id: Some("nova".into()),
                agent_name: Some("Nova".into()),
                ..Default::default()
            },
        ];
    }

    fn seed_mail_preview(&mut self) {
        self.connected = true;
        self.mail_accounts = vec![MailAccountInfo {
            id: "mail-1".into(),
            label: "Work Gmail".into(),
            address: "founder@pikpam.com".into(),
            provider: "gmail".into(),
            status: "ACTIVE".into(),
            created_at: "2026-12-01T00:00:00Z".into(),
            watch_inbox: true,
        }];
        self.mail_state.selected_account_id = Some("mail-1".into());
        self.mail_state.selected_uid = Some(102);
        self.mail_folders = vec![
            MailFolderInfo { path: "INBOX".into(), name: "Inbox".into(), ..Default::default() },
            MailFolderInfo { path: "Sent".into(), name: "Sent".into(), ..Default::default() },
            MailFolderInfo { path: "Drafts".into(), name: "Drafts".into(), ..Default::default() },
        ];
        self.mail_messages = vec![
            MailMessageSummary {
                uid: 102,
                from: "Elena Rostova <elena@acme.io>".into(),
                to: "founder@pikpam.com".into(),
                subject: "Pilot deployment timeline".into(),
                date: "2026-12-23T15:18:00Z".into(),
                seen: false,
                ..Default::default()
            },
            MailMessageSummary {
                uid: 101,
                from: "GitHub <notifications@github.com>".into(),
                to: "founder@pikpam.com".into(),
                subject: "[pikpam/core] Release v0.9 green".into(),
                date: "2026-12-23T11:04:00Z".into(),
                seen: true,
                ..Default::default()
            },
        ];
        self.mail_detail = Some(MailMessageDetail {
            uid: 102,
            folder: "INBOX".into(),
            from: "Elena Rostova <elena@acme.io>".into(),
            to: "founder@pikpam.com".into(),
            cc: "ops@acme.io".into(),
            message_id: Some("<msg-102@acme.io>".into()),
            subject: "Pilot deployment timeline".into(),
            date: "2026-12-23T15:18:00Z".into(),
            seen: false,
            attachments: vec![crate::models::MailAttachmentInfo {
                filename: "rollout-plan.pdf".into(),
                size: 184320,
                content_type: "application/pdf".into(),
            }],
            body: "Hi Alex,\n\nThanks for walking our engineering team through Pikpam Desktop yesterday. Everyone loved the Coding Agent timeline and live workspace controls.\n\nCan we confirm Thursday 10:00 UTC for the pilot rollout?\n\nBest,\nElena".into(),
            ..Default::default()
        });
    }

    fn seed_activity_preview(&mut self) {
        self.connected = true;
        self.seed_code_preview();
        self.busy_agent_ids = vec!["vault".into()];
        self.usage = Some(UsageSummaryResponse {
            credits: Some(crate::models::UsageCredits {
                balance: Some(4250.0),
                available: Some(4250.0),
                usd_value: Some(42.50),
                credit_rate: Some("100 Credits = $1.00 USD".into()),
                lifetime_spent_credits: Some(1180.0),
                total_usage_calls: Some(342),
            }),
            tokens: crate::models::UsageTokens {
                input_tokens: 482_910,
                output_tokens: 94_208,
                cached_tokens: 165_440,
                messages: 186,
                sessions: 14,
                cowork_turns: 47,
            },
        });
    }

    fn seed_code_browser_preview(&mut self) {
        self.coding_state.drawer_open = true;
        self.coding_state.drawer_tab = crate::ui::coding::RightDrawerTab::Browser;
        self.coding_state.right_width = 480.0;
        self.coding_state.browser.url_input = "http://localhost:3000/dashboard".into();
        self.coding_state.browser.current_url = "http://localhost:3000/dashboard".into();
        self.coding_state.browser.control = "user".into();
        self.coding_state.browser.can_back = true;
        self.coding_state.browser.last_fetch_at = 1_000_000.0;
        let png_bytes = build_demo_computer_frame("Coding Browser");
        if let Ok(decoded) = image::load_from_memory(&png_bytes) {
            let rgba = decoded.to_rgba8();
            let size = [rgba.width() as usize, rgba.height() as usize];
            let img = egui::ColorImage::from_rgba_unmultiplied(size, rgba.as_raw());
            self.coding_state.browser.frame_size = size;
            self.coding_state.browser.texture = Some(self.egui_ctx.load_texture(
                "coding_browser_frame",
                img,
                egui::TextureOptions::LINEAR,
            ));
        }
    }

    fn show_toast(&mut self, title: impl Into<String>, subtitle: impl Into<String>, is_error: bool) {
        self.toast_action = None;
        self.toast = Some(ToastNotice {
            title: title.into(),
            subtitle: subtitle.into(),
            action_label: None,
            is_error,
            progress: None,
            progress_detail: None,
            created_at: self.egui_ctx.input(|i| i.time),
        });
    }

    fn show_toast_with_action(
        &mut self,
        title: impl Into<String>,
        subtitle: impl Into<String>,
        action_label: impl Into<String>,
        action: PendingToastAction,
        is_error: bool,
    ) {
        self.toast_action = Some(action);
        self.toast = Some(ToastNotice {
            title: title.into(),
            subtitle: subtitle.into(),
            action_label: Some(action_label.into()),
            is_error,
            progress: None,
            progress_detail: None,
            created_at: self.egui_ctx.input(|i| i.time),
        });
    }

    fn show_progress_toast(&mut self, p: &crate::local_server::ServerDownloadProgress) {
        self.toast_action = None;
        let fraction = p.percent.map(|pct| (pct.min(100) as f32) / 100.0);
        let detail = if p.total_bytes > 0 && p.stage == "downloading" {
            Some(format!(
                "{} / {}",
                crate::local_server::format_bytes(p.received_bytes),
                crate::local_server::format_bytes(p.total_bytes)
            ))
        } else if p.stage == "checking" {
            Some("GitHub Releases".to_string())
        } else if p.stage == "verifying" {
            Some("SHA-256 check".to_string())
        } else if p.stage == "stopping" {
            Some("Restarting service".to_string())
        } else if p.stage == "extracting" {
            Some("Installing files".to_string())
        } else if p.stage == "starting" {
            Some("Starting server".to_string())
        } else {
            None
        };
        let title = match p.version.as_deref() {
            Some(v) => format!("Local server v{v}"),
            None => "Local server".to_string(),
        };
        self.toast = Some(ToastNotice {
            title,
            subtitle: p.message.clone(),
            action_label: None,
            is_error: p.stage == "error",
            progress: fraction,
            progress_detail: detail,
            created_at: self.egui_ctx.input(|i| i.time),
        });
    }

    fn start_auto_restore(&mut self) {
        self.connecting = true;
        self.onboarding.splash_error = None;
        self.onboarding.splash_status = "Opening Pikpam...".to_string();
        self.splash_started_at = Some(self.egui_ctx.input(|i| i.time));

        if !self.session.pikpam_token.is_empty() {
            self.fetch_pikpam_account(self.session.pikpam_token.clone(), self.session.pikpam_user.clone());
        }

        if !self.session.server_url.trim().is_empty() {
            let url = self.session.server_url.clone();
            let mode = if self.session.server_mode.is_empty() {
                "local".to_string()
            } else {
                self.session.server_mode.clone()
            };
            let vps_id = self.session.active_vps_id.clone();
            let cookie = self.session.session_cookie.clone();
            let access_key = self.session.access_key.clone();
            let tok = self.session.pikpam_token.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();

            self.rt.spawn(async move {
                // Self-heal a loopback connection: start the installed local server
                // if it isn't running instead of failing with "Could not reach server".
                let url = if crate::local_server::is_loopback_url(&url) {
                    crate::local_server::start_installed_local_server()
                        .await
                        .unwrap_or(url)
                } else {
                    url
                };
                let client = GituApiClient::new(&url);
                if let Some(k) = access_key.as_deref() {
                    client.set_access_key(k);
                }
                client.restore_cookie_header(cookie.as_deref());
                if !tok.is_empty() {
                    client.set_pikpam_token(&tok);
                }
                match client.auth_status().await {
                    Ok(auth) => {
                        if auth.configured && !auth.authenticated {
                            if !tok.is_empty() {
                                if let Err(e) = client.connect_with_pikpam_token(&tok, None).await {
                                    let _ = tx.send(AppEvent::ServerConnectError(e));
                                    ctx.request_repaint();
                                    return;
                                }
                            } else {
                                let _ = tx.send(AppEvent::ServerConnectError(
                                    "Your saved session expired. Please sign in again.".into(),
                                ));
                                ctx.request_repaint();
                                return;
                            }
                        }
                        let _ = tx.send(AppEvent::ServerConnected {
                            url,
                            mode,
                            vps_id,
                            cookie_header: client.session_cookie_header(),
                            access_key: client.access_key(),
                            pikpam_token: tok,
                        });
                    }
                    Err(e) => {
                        let _ = tx.send(AppEvent::ServerConnectError(e));
                    }
                }
                ctx.request_repaint();
            });
        } else {
            self.connecting = false;
            self.onboarding.splash_status = "Ready".to_string();
        }
    }

    fn fetch_pikpam_account(&self, token: String, fallback_user: Option<PikpamUser>) {
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.fetch_account(&token, fallback_user).await;
            let _ = tx.send(AppEvent::PikpamAccountLoaded(res));
            ctx.request_repaint();
        });
    }

    fn refresh_offers(&mut self) {
        self.offers_state.loading = true;
        let token = self.session.pikpam_token.trim().to_string();
        let token = if token.is_empty() { None } else { Some(token) };
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.fetch_offers(token.as_deref()).await;
            let _ = tx.send(AppEvent::PikpamOffersLoaded(res));
            ctx.request_repaint();
        });
    }

    fn claim_offer(&mut self, offer_id: String) {
        let token = self.session.pikpam_token.trim().to_string();
        if token.is_empty() {
            self.show_toast(
                "Sign in required",
                "Sign in with Pikpam to claim this offer.",
                true,
            );
            return;
        }
        if self.offers_state.claiming.contains_key(&offer_id) {
            return;
        }
        self.offers_state.claiming.insert(offer_id.clone(), true);
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.claim_offer(&token, &offer_id).await;
            let _ = tx.send(AppEvent::PikpamOfferClaimed {
                offer_id,
                result: res,
            });
            ctx.request_repaint();
        });
    }

    fn current_mobile_server_url(&self) -> Option<String> {
        let trimmed = self.session.server_url.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    }

    fn open_mobile_connect_modal(&mut self, platform: &'static str) {
        self.mobile_modal_platform = Some(platform);
        self.mobile_modal_qr_app = false;
        self.mobile_links_state.reset_qr();
        self.ensure_mobile_links();
        self.ensure_mobile_qr();
    }

    fn close_mobile_connect_modal(&mut self) {
        self.mobile_modal_platform = None;
        self.mobile_modal_qr_app = false;
        self.mobile_links_state.reset_qr();
    }

    fn ensure_mobile_links(&mut self) {
        if self.mobile_modal_platform.is_none() {
            return;
        }
        if self.mobile_links_state.links.is_none() && !self.mobile_links_state.loading {
            self.mobile_links_state.loading = true;
            self.mobile_links_state.error = None;
            let server = self.current_mobile_server_url();
            let client = self.pikpam_client.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                let res = client.fetch_mobile_links(server.as_deref()).await;
                let _ = tx.send(AppEvent::PikpamMobileLinksLoaded(res));
                ctx.request_repaint();
            });
        }
    }

    fn ensure_mobile_qr(&mut self) {
        let Some(platform) = self.mobile_modal_platform else {
            return;
        };
        if self.mobile_links_state.links.is_none() {
            return;
        }
        let key = crate::ui::offers::mobile_qr_key(platform, self.mobile_modal_qr_app);
        if self.mobile_links_state.qr_for.as_deref() == Some(key.as_str()) {
            return;
        }
        if self.mobile_links_state.qr_loading
            && self.mobile_links_state.qr_request_key.as_deref() == Some(key.as_str())
        {
            return;
        }
        let server = self.current_mobile_server_url();
        self.mobile_links_state.qr_loading = true;
        self.mobile_links_state.qr_request_key = Some(key.clone());
        self.mobile_links_state.qr_error = None;
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.fetch_mobile_qr_png(&key, server.as_deref(), 420).await;
            let _ = tx.send(AppEvent::PikpamMobileQrLoaded { key, result: res });
            ctx.request_repaint();
        });
    }

    fn submit_pikpam_login(&mut self, email: String, password: String) {
        self.onboarding.auth_busy = true;
        self.onboarding.auth_error = None;
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.login(&email, &password).await.map(|r| (r.token, r.user, None));
            let _ = tx.send(AppEvent::PikpamAuthResult(res));
            ctx.request_repaint();
        });
    }

    fn submit_pikpam_register(&mut self, name: String, email: String, password: String) {
        self.onboarding.auth_busy = true;
        self.onboarding.auth_error = None;
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.register(&name, &email, &password).await.map(|r| (r.token, r.user, None));
            let _ = tx.send(AppEvent::PikpamAuthResult(res));
            ctx.request_repaint();
        });
    }

    fn start_browser_oauth(&mut self) {
        self.onboarding.auth_busy = true;
        self.onboarding.auth_error = None;
        let client = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.start_browser_oauth().await;
            let _ = tx.send(AppEvent::PikpamAuthResult(res));
            ctx.request_repaint();
        });
    }

    fn connect_cloud_instance(&mut self, vps_id: String) {
        let token = self.session.pikpam_token.clone();
        if token.is_empty() {
            self.show_toast("Sign in required", "Sign in with your Pikpam account first.", true);
            return;
        }
        self.connecting = true;
        self.screen = AppScreen::Onboarding(OnboardingStep::Splash);
        self.onboarding.splash_error = None;
        self.onboarding.splash_status = "Connecting to Pikpam Cloud...".to_string();
        self.splash_started_at = Some(self.egui_ctx.input(|i| i.time));

        let pik = self.pikpam_client.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let access = match pik.fetch_instance_access(&token, &vps_id).await {
                Ok(a) => a,
                Err(e) => {
                    let _ = tx.send(AppEvent::ServerConnectError(e));
                    ctx.request_repaint();
                    return;
                }
            };
            let Some(agent_url) = access.agent_url.filter(|s| !s.trim().is_empty()) else {
                let msg = access.error.unwrap_or_else(|| "Cloud Agent URL is not ready yet.".into());
                let _ = tx.send(AppEvent::ServerConnectError(msg));
                ctx.request_repaint();
                return;
            };
            let client = GituApiClient::new(&agent_url);
            match client.connect_with_pikpam_token(&token, access.registration_token.as_deref()).await {
                Ok(()) => {
                    let _ = tx.send(AppEvent::ServerConnected {
                        url: normalize_server_url(&agent_url),
                        mode: "cloud".into(),
                        vps_id: Some(vps_id),
                        cookie_header: client.session_cookie_header(),
                        access_key: client.access_key(),
                        pikpam_token: token,
                    });
                }
                Err(e) => {
                    let _ = tx.send(AppEvent::ServerConnectError(e));
                }
            }
            ctx.request_repaint();
        });
    }

    fn connect_local_server(&mut self, raw_url: String, email: String, password: String, access_key: String) {
        let url = normalize_server_url(&raw_url);
        self.prefs.last_local_url = url.clone();
        let _ = save_prefs(&self.prefs);
        self.connecting = true;
        self.screen = AppScreen::Onboarding(OnboardingStep::Splash);
        self.onboarding.splash_error = None;
        self.onboarding.splash_status = format!("Connecting to {url}...");
        self.splash_started_at = Some(self.egui_ctx.input(|i| i.time));

        let tok = self.session.pikpam_token.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            // Connecting to this PC: make sure the installed local server is running.
            let url = if crate::local_server::is_loopback_url(&url) {
                crate::local_server::start_installed_local_server()
                    .await
                    .unwrap_or(url)
            } else {
                url
            };
            let client = GituApiClient::new(&url);
            if !access_key.trim().is_empty() {
                client.set_access_key(&access_key);
            }
            let auth_res = if !email.is_empty() && !password.is_empty() {
                client.connect_with_password(&email, &password).await
            } else if !tok.is_empty() {
                client.connect_with_pikpam_token(&tok, None).await
            } else {
                client.auth_status().await.map(|_| ())
            };
            match auth_res {
                Ok(()) => {
                    let _ = tx.send(AppEvent::ServerConnected {
                        url,
                        mode: "local".into(),
                        vps_id: None,
                        cookie_header: client.session_cookie_header(),
                        access_key: client.access_key(),
                        pikpam_token: tok,
                    });
                }
                Err(e) => {
                    let _ = tx.send(AppEvent::ServerConnectError(e));
                }
            }
            ctx.request_repaint();
        });
    }

    fn stop_all_streams(&mut self) {
        for handle in [
            self.hub_cancel.take(),
            self.conv_cancel.take(),
            self.inbox_cancel.take(),
            self.run_cancel.take(),
            self.computers_cancel.take(),
            self.workflow_events_cancel.take(),
        ]
        .into_iter()
        .flatten()
        {
            let _ = handle.send(true);
        }
    }

    fn perform_complete_logout(&mut self, clear_ai_providers: bool) {
        self.logout_modal_open = false;
        self.logout_clear_ai_providers = false;
        self.rail_account_open = false;
        self.rail_more_open = false;
        self.help_modal_open = false;
        self.new_chat_modal_open = false;
        self.add_widget_modal = AddWidgetModalState::default();
        self.tag_picker = TagPickerState::default();
        self.setup_wizard = SetupWizardState::default();
        self.agent_editor = AgentEditorState::default();
        self.mobile_modal_platform = None;
        self.mobile_modal_qr_app = false;
        self.mobile_links_state = MobileLinksState::default();

        // 1. Stop all background streams, workflows, Pikfly, TTS, voice, and WebView2 hosts.
        self.stop_all_streams();
        if let Some(cancel) = self.workflow_run_cancel.take() {
            cancel.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        if let Some(w) = self.pikfly.hotkey_watcher.take() {
            w.stop();
        }
        self.pikfly.stop_all("Logged out.");
        self.pikfly.selected_agent_id = None;
        self.stop_tts();
        self.voice_state = VoiceState::default();
        self.embedded_widget_webview.close();
        self.embedded_preview_webview.close();

        // 2. Disconnect native Local Link pairing & remove local-link-client.json.
        self.native_local_link.disconnect();

        // 3. Log out on the connected server (and forget local laptop credentials/owner on loopback).
        let server_client = self.gitu_client.take().or_else(|| {
            let url = self.session.server_url.trim();
            if url.is_empty() {
                return None;
            }
            let c = GituApiClient::new(url);
            if let Some(k) = self.session.access_key.as_deref() {
                c.set_access_key(k);
            }
            c.restore_cookie_header(self.session.session_cookie.as_deref());
            if !self.session.pikpam_token.trim().is_empty() {
                c.set_pikpam_token(&self.session.pikpam_token);
            }
            Some(c)
        });
        if let Some(client) = server_client {
            self.rt.spawn(async move {
                client.logout_from_laptop(clear_ai_providers).await;
            });
        }

        // 4. Delete encrypted desktop session file and clear account-scoped preferences.
        clear_session();
        self.session = StoredSession::default();
        self.account = None;
        self.connected = false;
        self.connecting = false;
        self.local_watchdog_in_flight = false;
        self.splash_started_at = None;
        clear_account_prefs(&mut self.prefs);
        let _ = save_prefs(&self.prefs);

        // 5. Wipe all cached account & workspace data from memory.
        self.agents.clear();
        self.conversations.clear();
        self.active_conv_id = None;
        self.pending_open_agent_dm = None;
        self.active_thread_id = "main".to_string();
        self.conv_threads.clear();
        self.conv_messages.clear();
        self.conv_requests.clear();
        self.conv_missions.clear();
        self.conv_progresses.clear();
        self.conv_work_history.clear();
        self.conv_coding_tasks.clear();
        self.conv_folders.clear();
        self.conv_widgets.clear();
        self.conv_artifacts.clear();
        self.conv_busy.clear();
        self.conv_change_seq.clear();
        self.conv_after_cursors.clear();
        self.conv_change_cursors.clear();
        self.run_after_cursors.clear();
        self.run_frame_cursors.clear();
        self.pending_app_auth_links.clear();
        self.dismissed_request_ids.clear();
        self.agent_computers.clear();
        self.ssh_fingerprints.clear();
        self.busy_agent_ids.clear();
        self.waiting_agent_ids.clear();
        self.agent_activities.clear();
        self.spaces.clear();
        self.active_space_id = None;
        self.agent_memories.clear();

        self.runs.clear();
        self.active_run_detail = None;
        self.run_events.clear();
        self.run_frames.clear();
        self.run_checkpoints.clear();
        self.git_status = None;
        self.git_diff.clear();

        self.models_catalog = None;
        clear_models_cache();
        self.inbox_state = None;
        self.inbox_messages.clear();
        self.inbox_workspaces.clear();
        self.projects.clear();
        self.file_listing = None;
        self.skills.clear();
        self.specialists.clear();
        self.pending_skills.clear();
        self.learning = None;
        self.proactivity = None;
        self.connected_apps = None;
        self.custom_connections.clear();
        self.mcp = None;
        self.team_profile = None;
        self.coding_perms = None;
        self.chief_settings = None;
        self.chief_decisions.clear();
        self.vault = None;
        self.local_link = None;
        self.pair_code = None;
        self.host_desktop = None;
        self.usage = None;
        self.schedules_items.clear();
        self.workflow_triggers.clear();
        self.mail_state = MailViewState::default();
        self.mail_accounts.clear();
        self.mail_folders.clear();
        self.mail_messages.clear();
        self.mail_detail = None;
        self.chat_state = ChatState::new();
        self.computer_state = ComputerPanelState::default();
        self.coding_state = CodingState::default();
        self.sidebar_state = SidebarState::default();
        self.secondary_state = SecondaryViewState {
            settings_local_url: self.prefs.last_local_url.clone(),
            ..Default::default()
        };
        self.offers_state = OffersState::default();

        // 6. Return cleanly to the Sign-In screen.
        self.onboarding = OnboardingState::new(&self.prefs.language, &self.prefs.last_local_url);
        self.onboarding_flow_active = true;
        self.active_tab = RailTab::Chat;
        self.screen = AppScreen::Onboarding(OnboardingStep::SignIn);
        self.show_toast(
            "Logged out",
            "Your Pikpam account and credentials were removed from this laptop.",
            false,
        );
    }

    fn start_workspace_sync(&mut self, client: GituApiClient) {
        self.stop_all_streams();
        self.gitu_client = Some(client.clone());

        // Fetch models independently so the picker never waits behind slower
        // startup endpoints (connected_apps, usage, inbox, etc.).
        let tx_models = self.tx.clone();
        let ctx_models = self.egui_ctx.clone();
        let c_models = client.clone();
        self.rt.spawn(async move {
            let _ = tx_models.send(AppEvent::ModelsLoaded(c_models.models_catalog(false).await));
            ctx_models.request_repaint();
        });

        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        let c = client.clone();
        self.rt.spawn(async move {
            let (agents_r, convs_r, sched_r, inbox_r, proj_r, skills_r, specs_r, apps_r, usage_r, runs_r, spaces_r, ob_r) = tokio::join!(
                c.list_agents_full(),
                c.list_conversations(),
                c.schedules(),
                c.inbox_state(),
                c.list_projects(),
                c.list_skills(),
                c.list_specialists(),
                c.connected_apps("", ""),
                c.get_usage(false),
                c.list_runs(),
                c.list_spaces(),
                c.get_onboarding(),
            );
            if let Ok(a) = agents_r {
                let _ = tx.send(AppEvent::AgentsLoaded(Ok(a.agents)));
            }
            let _ = tx.send(AppEvent::ConversationsLoaded(convs_r));
            let _ = tx.send(AppEvent::SchedulesLoaded(sched_r));
            let _ = tx.send(AppEvent::InboxStateLoaded(inbox_r));
            let _ = tx.send(AppEvent::ProjectsLoaded(proj_r));
            let _ = tx.send(AppEvent::SkillsLoaded(skills_r));
            let _ = tx.send(AppEvent::SpecialistsLoaded(specs_r));
            let _ = tx.send(AppEvent::ConnectedAppsLoaded(apps_r));
            let _ = tx.send(AppEvent::UsageLoaded(usage_r));
            let _ = tx.send(AppEvent::RunsLoaded(runs_r));
            let _ = tx.send(AppEvent::SpacesLoaded(spaces_r));
            let _ = tx.send(AppEvent::ServerOnboardingLoaded(ob_r));
            ctx.request_repaint();
        });

        self.load_settings_console_data();

        // Hub SSE stream.
        let (hub_tx, hub_rx) = watch::channel(false);
        self.hub_cancel = Some(hub_tx);
        let tx_hub = self.tx.clone();
        let ctx_hub = self.egui_ctx.clone();
        self.rt.spawn({
            let client = client.clone();
            async move {
                spawn_sse_stream(client, "/api/cowork/hub/stream".to_string(), hub_rx, move |frame| {
                    if let Ok(snap) = serde_json::from_str(&frame.data) {
                        let _ = tx_hub.send(AppEvent::HubSnapshot(snap));
                        ctx_hub.request_repaint();
                    }
                });
            }
        });

        // Inbox SSE stream.
        let (in_tx, in_rx) = watch::channel(false);
        self.inbox_cancel = Some(in_tx);
        let tx_in = self.tx.clone();
        let ctx_in = self.egui_ctx.clone();
        let client_in = client.clone();
        self.rt.spawn(async move {
            spawn_sse_stream(client_in, "/api/inbox/stream".to_string(), in_rx, move |frame| {
                let room_id = serde_json::from_str::<serde_json::Value>(&frame.data)
                    .ok()
                    .and_then(|v| v.get("roomId").and_then(|r| r.as_str()).map(String::from));
                let _ = tx_in.send(AppEvent::InboxEvent { room_id });
                ctx_in.request_repaint();
            });
        });

        // Agent Computers SSE stream.
        let (comp_tx, comp_rx) = watch::channel(false);
        self.computers_cancel = Some(comp_tx);
        let tx_comp = self.tx.clone();
        let ctx_comp = self.egui_ctx.clone();
        let client_comp = client.clone();
        self.rt.spawn(async move {
            spawn_sse_stream(client_comp, "/api/cowork/computers/stream".to_string(), comp_rx, move |frame| {
                if let Ok(payload) = serde_json::from_str::<ComputersStreamPayload>(&frame.data) {
                    let _ = tx_comp.send(AppEvent::ComputersUpdated(payload.computers));
                    ctx_comp.request_repaint();
                }
            });
        });

        // Workflow Event Triggers SSE stream (App Events, Mail, Webhooks, Shared Inbox, Coding Run).
        let (wf_tx, wf_rx) = watch::channel(false);
        self.workflow_events_cancel = Some(wf_tx);
        let tx_wf = self.tx.clone();
        let ctx_wf = self.egui_ctx.clone();
        self.rt.spawn(async move {
            spawn_sse_stream(client, "/api/workflows/events/stream".to_string(), wf_rx, move |frame| {
                if frame.event == "workflow_trigger" {
                    if let Ok(evt) = serde_json::from_str::<crate::models::WorkflowTriggerEventRecord>(&frame.data) {
                        let _ = tx_wf.send(AppEvent::WorkflowTriggerFired(evt));
                        ctx_wf.request_repaint();
                    }
                }
            });
        });
    }

    fn request_app_logos(&mut self, urls: Vec<String>) {
        if urls.is_empty() {
            return;
        }
        let Some(c) = self.gitu_client.clone() else {
            for u in urls {
                self.app_logos.clear_loading(&u);
            }
            return;
        };
        let mut seen = HashSet::new();
        for url in urls {
            if !seen.insert(url.clone()) {
                continue;
            }
            let client = c.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                let res = client.fetch_url_bytes(&url).await;
                let _ = tx.send(AppEvent::AppLogoLoaded { url, result: res });
                ctx.request_repaint();
            });
        }
    }

    fn load_settings_console_data(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        let conn_agent_id = if !self.secondary_state.connections.selected_agent_id.is_empty() {
            self.secondary_state.connections.selected_agent_id.clone()
        } else {
            self.agents.first().map(|a| a.id.clone()).unwrap_or_default()
        };
        let conn_search = self.secondary_state.connections.search_query.trim().to_string();
        self.rt.spawn(async move {
            let (cp, prof, chief, dec, vault, conns, apps, ps, learn, mcp, ll, hd) = tokio::join!(
                c.coding_permissions(),
                c.get_team_profile(),
                c.chief_settings(),
                c.chief_decisions(30),
                c.vault_list(),
                c.list_custom_connections(),
                c.connected_apps(&conn_agent_id, &conn_search),
                c.list_pending_skills(),
                c.get_cowork_learning(),
                c.list_mcp_servers(),
                c.local_link_status(),
                c.host_desktop_settings(),
            );
            let _ = tx.send(AppEvent::CodingPermissionsLoaded(cp));
            let _ = tx.send(AppEvent::TeamProfileLoaded(prof));
            let _ = tx.send(AppEvent::ChiefSettingsLoaded(chief));
            let _ = tx.send(AppEvent::ChiefDecisionsLoaded(dec.map(|r| r.decisions)));
            let _ = tx.send(AppEvent::VaultLoaded(vault));
            let _ = tx.send(AppEvent::CustomConnectionsLoaded(conns.map(|r| r.connections)));
            let _ = tx.send(AppEvent::ConnectedAppsLoaded(apps));
            let _ = tx.send(AppEvent::PendingSkillsLoaded(ps.map(|r| r.pending)));
            let _ = tx.send(AppEvent::LearningLoaded(learn));
            let pro = c.get_cowork_proactivity().await;
            let _ = tx.send(AppEvent::ProactivityLoaded(pro));
            let _ = tx.send(AppEvent::McpLoaded(mcp));
            let _ = tx.send(AppEvent::LocalLinkStatusLoaded(ll));
            let _ = tx.send(AppEvent::HostDesktopSettingsLoaded(hd));
            let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(false).await));
            let _ = tx.send(AppEvent::SpecialistsLoaded(c.list_specialists().await));
            ctx.request_repaint();
        });
    }

    fn open_new_chat_modal(&mut self, is_group: bool) {
        self.new_chat_modal_open = true;
        self.new_chat_is_group = is_group;
        self.new_chat_title.clear();
        self.new_chat_focus_requested = true;
        self.new_chat_members.clear();
        if is_group {
            for ag in self.agents.iter().take(2) {
                self.new_chat_members.push(ag.id.clone());
            }
        } else if let Some(aid) = self
            .sidebar_state
            .agent_filter
            .clone()
            .or_else(|| self.selected_chat_agent_id())
            .or_else(|| self.agents.first().map(|a| a.id.clone()))
        {
            self.new_chat_members.push(aid);
        }
    }

    fn refresh_all_conversation_widgets(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let conv_ids: Vec<String> = self
            .conversations
            .iter()
            .take(16)
            .map(|cv| cv.id.clone())
            .collect();
        if conv_ids.is_empty() {
            return;
        }
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            for cid in conv_ids {
                if let Ok(widgets) = c.list_widgets(&cid).await {
                    let _ = tx.send(AppEvent::WidgetsLoaded {
                        conv_id: cid,
                        result: Ok(widgets),
                    });
                }
            }
            ctx.request_repaint();
        });
    }

    fn open_widgets_panel(&mut self) {
        self.active_tab = RailTab::Chat;
        self.chat_state.widgets_panel_open = true;
        self.chat_state.inspector_open = false;
        if self.computer_state.open && !self.computer_state.expanded {
            self.computer_state.open = false;
        }
        self.refresh_all_conversation_widgets();
    }

    fn count_accessible_widgets(&self) -> usize {
        let mut ids: HashSet<&str> = HashSet::new();
        for list in self.conv_widgets.values() {
            for w in list {
                ids.insert(w.id.as_str());
            }
        }
        ids.len()
    }

    fn select_conversation(&mut self, conv_id: String) {
        self.select_conversation_thread(conv_id, "main".to_string());
    }

    fn selected_chat_agent_id(&self) -> Option<String> {
        self.active_conv_id
            .as_deref()
            .and_then(|cid| self.conversations.iter().find(|c| c.id == cid))
            .and_then(|conv| conv.member_ids.first().cloned())
            .or_else(|| self.agents.first().map(|a| a.id.clone()))
    }

    /// Start a fresh session (new empty conversation) with the selected agent.
    fn start_new_session(&mut self, agent_id: Option<String>) {
        let agent = agent_id
            .and_then(|aid| self.agents.iter().find(|a| a.id == aid).cloned())
            .or_else(|| {
                let id = self.selected_chat_agent_id()?;
                self.agents.iter().find(|a| a.id == id).cloned()
            })
            .or_else(|| self.agents.first().cloned());
        let Some(agent) = agent else {
            self.show_toast("No agents yet", "Create an agent before starting a session.", true);
            return;
        };
        let Some(client) = self.gitu_client.clone() else {
            self.show_toast("Offline", "Connect to a server first to start a live session.", true);
            return;
        };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client
                .create_conversation(&agent.name, vec![agent.id.clone()], "dm")
                .await;
            let _ = tx.send(AppEvent::ConversationCreated(res));
            ctx.request_repaint();
        });
    }

    /// Agents strip selection: keep the chat pane on that agent. Opens its most
    /// recent session, or starts a fresh one if it has none yet.
    fn select_agent_sessions(&mut self, agent_id: String) {
        self.sidebar_state.agent_filter = Some(agent_id.clone());
        let active_is_agent = self
            .active_conv_id
            .as_deref()
            .and_then(|cid| self.conversations.iter().find(|c| c.id == cid))
            .is_some_and(|c| conv_agent_id(c) == Some(agent_id.as_str()));
        if active_is_agent {
            return;
        }
        let latest = self
            .conversations
            .iter()
            .filter(|c| conv_agent_id(c) == Some(agent_id.as_str()))
            .max_by(|a, b| a.updated_at.cmp(&b.updated_at))
            .map(|c| c.id.clone());
        match latest {
            Some(cid) => self.select_conversation(cid),
            None => self.start_new_session(Some(agent_id)),
        }
    }

    fn refresh_connected_apps_for_agent(&self, agent_id: String) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = c.connected_apps(&agent_id, "").await;
            let _ = tx.send(AppEvent::ConnectedAppsLoaded(res));
            ctx.request_repaint();
        });
    }

    fn select_conversation_thread(&mut self, conv_id: String, thread_id: String) {
        let conv_aid = self
            .conversations
            .iter()
            .find(|c| c.id == conv_id)
            .and_then(conv_agent_id)
            .map(String::from);
        if let Some(aid) = conv_aid {
            self.sidebar_state.agent_filter = Some(aid.clone());
            self.refresh_connected_apps_for_agent(aid);
        }
        self.active_conv_id = Some(conv_id.clone());
        self.active_thread_id = thread_id.clone();
        self.chat_state.referenced_messages.clear();
        self.chat_state.open_msg_menu = None;
        self.active_tab = RailTab::Chat;

        if let Some(c) = self.conv_cancel.take() {
            let _ = c.send(true);
        }

        let Some(client) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        let cid = conv_id.clone();
        let tid = thread_id.clone();
        let client_fetch = client.clone();
        self.rt.spawn(async move {
            let res = client_fetch.team_chat(&cid, &tid).await;
            let _ = tx.send(AppEvent::TeamChatLoaded { conv_id: cid.clone(), result: res });
            let widgets_res = client_fetch.list_widgets(&cid).await;
            let _ = tx.send(AppEvent::WidgetsLoaded { conv_id: cid, result: widgets_res });
            ctx.request_repaint();
        });

        let (c_tx, c_rx) = watch::channel(false);
        self.conv_cancel = Some(c_tx);
        let tx_s = self.tx.clone();
        let ctx_s = self.egui_ctx.clone();
        let init_after = self.conv_messages.get(&conv_id).and_then(|v| v.last()).map(|m| m.seq).unwrap_or(0);
        let init_change = self.conv_change_seq.get(&conv_id).copied().unwrap_or(0);
        let after_atomic = self
            .conv_after_cursors
            .entry(conv_id.clone())
            .or_insert_with(|| Arc::new(AtomicI64::new(init_after)))
            .clone();
        after_atomic.store(init_after, Ordering::Relaxed);
        let change_atomic = self
            .conv_change_cursors
            .entry(conv_id.clone())
            .or_insert_with(|| Arc::new(AtomicI64::new(init_change)))
            .clone();
        change_atomic.store(init_change, Ordering::Relaxed);

        let t_param = if thread_id.is_empty() || thread_id == "main" {
            String::new()
        } else {
            format!("&thread={}", crate::api::pikpam::urlencoding_component(&thread_id))
        };
        let encoded_cid = crate::api::pikpam::urlencoding_component(&conv_id);
        let path_fn = move || {
            let a = after_atomic.load(Ordering::Relaxed);
            let ch = change_atomic.load(Ordering::Relaxed);
            format!("/api/cowork/conversations/{encoded_cid}/stream?after={a}&change={ch}&compact=1{t_param}")
        };
        self.rt.spawn(async move {
            spawn_sse_stream_dynamic(client, path_fn, c_rx, move |frame| {
                if let Ok(parsed) = serde_json::from_str(&frame.data) {
                    let _ = tx_s.send(AppEvent::TeamFrame {
                        conv_id: conv_id.clone(),
                        frame: parsed,
                    });
                    ctx_s.request_repaint();
                }
            });
        });
    }

    fn add_selected_folder(&mut self, folder: String) {
        let Some(client) = self.gitu_client.clone() else { return };
        let peer = if crate::local_link::is_cloud_mode(&self.session.server_mode) {
            let Some(peer) = self.native_local_link.peer_for_cloud(&self.session.server_url) else {
                self.show_toast("Local Link required", "Pair and connect this PC to the selected Cloud Agent in Settings → Local Link & Host, then add the folder again.", true);
                return;
            };
            self.native_local_link.add_folder(&folder);
            Some(peer)
        } else {
            self.pending_add_folder = Some(folder.clone());
            None
        };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let result = client.add_project_on_peer(&folder, peer.as_deref()).await;
            let _ = tx.send(AppEvent::ProjectAdded(result));
            ctx.request_repaint();
        });
    }

    fn select_coding_run(&mut self, run_id: String) {
        self.coding_state.chat_load_error = None;
        self.coding_state.chat_history_loaded = false;
        self.coding_state.pin_to_bottom = true;
        self.coding_state.active_run_id = Some(run_id.clone());
        if self.coding_state.image_textures.len() > 48 {
            self.coding_state.image_textures.clear();
            self.coding_state.image_loading.clear();
            self.coding_state.image_failed.clear();
            self.coding_state.lightbox = None;
        }
        // Sync project selector & Git status to the selected run's project if known.
        if let Some(proj) = self
            .runs
            .iter()
            .find(|r| r.run_id == run_id)
            .and_then(|r| r.project_path.clone())
            .filter(|p| !p.trim().is_empty())
        {
            if self.coding_state.selected_project_path.as_deref() != Some(proj.as_str()) {
                self.coding_state.selected_project_path = Some(proj.clone());
                self.git_diff.clear();
                self.refresh_git_status(proj);
            }
        }
        if let Some(c) = self.run_cancel.take() {
            let _ = c.send(true);
        }
        let Some(client) = self.gitu_client.clone() else { return };

        // Fetch checkpoints in parallel. (SSE stream immediately sends initial page.)
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        let rid = run_id.clone();
        let c_fetch = client.clone();
        self.rt.spawn(async move {
            let cps = c_fetch.run_checkpoints(&rid).await;
            let _ = tx.send(AppEvent::RunCheckpointsLoaded { run_id: rid, result: cps });
            ctx.request_repaint();
        });

        let (r_tx, r_rx) = watch::channel(false);
        self.run_cancel = Some(r_tx);
        let tx_s = self.tx.clone();
        let ctx_s = self.egui_ctx.clone();
        let init_after = self.run_events.get(&run_id).and_then(|v| v.last()).map(|e| e.i).unwrap_or(-1);
        let after_atomic = self
            .run_after_cursors
            .entry(run_id.clone())
            .or_insert_with(|| Arc::new(AtomicI64::new(init_after)))
            .clone();
        after_atomic.store(init_after, Ordering::Relaxed);
        let frames_atomic = self
            .run_frame_cursors
            .entry(run_id.clone())
            .or_insert_with(|| Arc::new(AtomicI64::new(-1)))
            .clone();
        let encoded_rid = crate::api::pikpam::urlencoding_component(&run_id);
        let path_fn = move || {
            let a = after_atomic.load(Ordering::Relaxed);
            let f = frames_atomic.load(Ordering::Relaxed);
            format!("/api/mobile/runs/{encoded_rid}/stream?after={a}&framesAfter={f}")
        };
        let c_more = client.clone();
        // Fetch the initial history independently of SSE and keep a polling
        // fallback for servers or proxies that do not deliver event streams.
        let mut poll_cancel = r_rx.clone();
        let poll_client = client.clone();
        let poll_id = run_id.clone();
        let poll_tx = self.tx.clone();
        let poll_ctx = self.egui_ctx.clone();
        let poll_after = self.run_after_cursors.get(&run_id).unwrap().clone();
        let poll_frames = self.run_frame_cursors.get(&run_id).unwrap().clone();
        self.rt.spawn(async move {
            let mut first = true;
            loop {
                if *poll_cancel.borrow() { break; }
                let mut after = poll_after.load(Ordering::Relaxed);
                let mut frames_after = poll_frames.load(Ordering::Relaxed);
                loop {
                    let result = poll_client.run_events(&poll_id, after, frames_after).await;
                    match result {
                        Ok(page) => {
                            let more = page.more && page.cursor > after;
                            after = page.cursor;
                            frames_after = page.frame_cursor;
                            let _ = poll_tx.send(AppEvent::RunEventPage { run_id: poll_id.clone(), page });
                            poll_ctx.request_repaint();
                            if !more { break; }
                        }
                        Err(e) => {
                            if first {
                                let _ = poll_tx.send(AppEvent::RunChatLoadFailed { run_id: poll_id.clone(), error: e });
                                poll_ctx.request_repaint();
                            }
                            break;
                        }
                    }
                    first = false;
                }
                first = false;
                tokio::select! {
                    _ = poll_cancel.changed() => { if *poll_cancel.borrow() { break; } }
                    _ = tokio::time::sleep(std::time::Duration::from_secs(8)) => {}
                }
            }
        });
        self.rt.spawn(async move {
            spawn_sse_stream_dynamic(client, path_fn, r_rx, move |frame| {
                if let Ok(page) = serde_json::from_str::<crate::models::EventPage>(&frame.data) {
                    let has_more = page.more;
                    let cur = page.cursor;
                    let fcur = page.frame_cursor;
                    let rid_ev = run_id.clone();
                    let _ = tx_s.send(AppEvent::RunEventPage {
                        run_id: rid_ev.clone(),
                        page,
                    });
                    ctx_s.request_repaint();
                    if has_more {
                        let c2 = c_more.clone();
                        let tx2 = tx_s.clone();
                        let ctx2 = ctx_s.clone();
                        tokio::spawn(async move {
                            if let Ok(next_page) = c2.run_events(&rid_ev, cur, fcur).await {
                                let _ = tx2.send(AppEvent::RunEventPage { run_id: rid_ev, page: next_page });
                                ctx2.request_repaint();
                            }
                        });
                    }
                }
            });
        });
    }

    fn apply_coding_browser_state(&mut self, st: crate::models::ServerBrowserState) {
        if !st.control.is_empty() {
            self.coding_state.browser.control = st.control;
        }
        self.coding_state.browser.can_back = st.can_back;
        self.coding_state.browser.can_forward = st.can_forward;
        if !st.title.is_empty() {
            self.coding_state.browser.title = st.title;
        }
        if !st.url.is_empty() {
            self.coding_state.browser.current_url = st.url.clone();
            let url_focused = self.egui_ctx.memory(|m| m.has_focus(Id::new("coding_browser_url_input")));
            if !url_focused {
                self.coding_state.browser.url_input = st.url;
            }
        }
    }

    fn fetch_schedules(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::SchedulesLoaded(c.schedules().await));
            let _ = tx.send(AppEvent::WorkflowTriggersLoaded(c.workflow_triggers().await));
            ctx.request_repaint();
        });
    }

    fn start_workflow_execution(
        &mut self,
        wf_index: usize,
        start_node_id: Option<String>,
        single_node_only: bool,
    ) {
        self.start_workflow_execution_with_seed(wf_index, start_node_id, single_node_only, None);
    }

    fn start_workflow_execution_with_seed(
        &mut self,
        wf_index: usize,
        start_node_id: Option<String>,
        single_node_only: bool,
        event_seed_input: Option<String>,
    ) {
        let Some(wf) = self.prefs.saved_workflows.get(wf_index).cloned() else {
            return;
        };
        if let Some(prev_cancel) = self.workflow_run_cancel.take() {
            prev_cancel.store(true, std::sync::atomic::Ordering::Relaxed);
        }

        let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let run_id = format!("wfrun-{}", uuid::Uuid::new_v4().simple());

        // For live event triggers, inject the incoming payload; for single-step test, seed from parent output.
        let seed_input = if let Some(ev_seed) = event_seed_input.filter(|s| !s.trim().is_empty()) {
            self.workflow_state.node_statuses.clear();
            self.workflow_state.run_logs.clear();
            Some(ev_seed)
        } else if single_node_only {
            let target_id = start_node_id.as_deref().unwrap_or("");
            let parent_outputs: Vec<String> = wf
                .edges
                .iter()
                .filter(|e| e.to_node == target_id)
                .filter_map(|e| self.workflow_state.node_statuses.get(&e.from_node))
                .map(|s| s.output.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if !parent_outputs.is_empty() {
                Some(parent_outputs.join("\n\n"))
            } else {
                wf.nodes
                    .iter()
                    .find(|n| n.kind == crate::models::WorkflowNodeKind::Trigger)
                    .map(|n| n.test_input.trim().to_string())
                    .filter(|s| !s.is_empty())
            }
        } else {
            self.workflow_state.node_statuses.clear();
            self.workflow_state.run_logs.clear();
            None
        };

        self.workflow_state.active_run_id = Some(run_id.clone());
        self.workflow_state.running_workflow_id = Some(wf.id.clone());
        self.workflow_state.last_run_summary = None;
        self.workflow_state.show_run_log = true;
        self.workflow_run_cancel = Some(cancel.clone());

        let exec_ctx = crate::workflow_runner::WorkflowExecutionContext {
            run_id,
            workflow: wf,
            start_node_id,
            single_node_only,
            seed_input,
            client: self.gitu_client.clone(),
            agents: self.agents.clone(),
            conversations: self.conversations.clone(),
            mail_accounts: self.mail_accounts.clone(),
            projects: self.projects.clone(),
            inbox_rooms: self
                .inbox_state
                .as_ref()
                .map(|s| s.rooms.clone())
                .unwrap_or_default(),
            active_conv_id: self.active_conv_id.clone(),
            cancel,
            tx: self.tx.clone(),
            egui_ctx: self.egui_ctx.clone(),
        };
        self.rt.spawn(async move {
            crate::workflow_runner::execute_workflow_async(exec_ctx).await;
        });
    }

    fn sync_workflow_schedule(&mut self, wf_index: usize, override_enabled: Option<bool>) {
        let Some(wf) = self.prefs.saved_workflows.get(wf_index).cloned() else {
            return;
        };
        let Some(client) = self.gitu_client.clone() else {
            self.show_toast("Offline", "Connect to a server to sync workflow triggers.", true);
            return;
        };
        if crate::workflow_runner::is_event_trigger_workflow(&wf) {
            let wf_id = wf.id.clone();
            let payload = crate::workflow_runner::trigger_payload_from_workflow(&wf, override_enabled);
            let enabled_now = override_enabled.unwrap_or(wf.enabled);
            let tx = self.tx.clone();
            let ctx_c = self.egui_ctx.clone();
            self.rt.spawn(async move {
                match client.upsert_workflow_trigger(&wf_id, payload).await {
                    Ok(resp) => {
                        let msg = if enabled_now {
                            "Event trigger active on server.".to_string()
                        } else {
                            "Event trigger saved (paused).".to_string()
                        };
                        let _ = tx.send(AppEvent::WorkflowTriggerSynced {
                            workflow_id: wf_id,
                            trigger: resp.trigger,
                            triggers: resp.triggers,
                            message: msg,
                        });
                    }
                    Err(e) => {
                        let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                    }
                }
                ctx_c.request_repaint();
            });
            return;
        }
        let mut spec = crate::workflow_runner::schedule_spec_from_workflow(&wf);
        if let Some(en) = override_enabled {
            spec.enabled = en;
        }
        let wf_id = wf.id.clone();
        let existing_src = wf.source.clone();
        let existing_sid = wf.source_id.clone();
        let tz = self.schedules_tz.clone();
        let tx = self.tx.clone();
        let ctx_c = self.egui_ctx.clone();

        self.rt.spawn(async move {
            let res = if let (Some(src), Some(sid)) = (existing_src, existing_sid) {
                let days_opt = (!spec.days_of_week.is_empty()).then_some(spec.days_of_week.as_slice());
                client
                    .update_schedule_full(
                        &src,
                        &sid,
                        Some(&spec.title),
                        Some(spec.enabled),
                        Some(&spec.goal),
                        Some(&spec.recurrence),
                        spec.every.as_deref(),
                        spec.at_time.as_deref(),
                        days_opt,
                    )
                    .await
                    .map(|r| (src, sid, r, if spec.enabled { "Updated & active on server." } else { "Updated (paused) on server." }))
            } else {
                let days_opt = (!spec.days_of_week.is_empty()).then_some(spec.days_of_week.as_slice());
                match client
                    .create_schedule_full(
                        "cowork",
                        &spec.title,
                        &spec.goal,
                        &spec.recurrence,
                        spec.every.as_deref(),
                        spec.at_time.as_deref(),
                        days_opt,
                        None,
                        spec.agent_id.as_deref(),
                        None,
                        Some(&tz),
                    )
                    .await
                {
                    Ok(mut r) => {
                        let (src, sid) = r
                            .id
                            .as_deref()
                            .and_then(|raw| raw.split_once(':'))
                            .map(|(s, i)| (s.to_string(), i.to_string()))
                            .or_else(|| {
                                r.items
                                    .iter()
                                    .find(|it| it.goal.trim() == spec.goal.trim())
                                    .map(|it| (it.source.clone(), it.source_id.clone()))
                            })
                            .unwrap_or_else(|| ("cowork".to_string(), String::new()));
                        if !spec.enabled && !sid.is_empty() {
                            if let Ok(r2) = client.update_schedule(&src, &sid, Some(false), None, None).await {
                                r = r2;
                            }
                        }
                        Ok((src, sid, r, "Saved & synced workflow schedule to server."))
                    }
                    Err(e) => Err(e),
                }
            };

            match res {
                Ok((source, source_id, schedules, msg)) => {
                    if !source_id.is_empty() {
                        let _ = tx.send(AppEvent::WorkflowScheduleSynced {
                            workflow_id: wf_id,
                            source,
                            source_id,
                            schedules,
                            message: msg.to_string(),
                        });
                    } else {
                        let _ = tx.send(AppEvent::SchedulesLoaded(Ok(schedules)));
                        let _ = tx.send(AppEvent::ScheduleActionResult {
                            message: msg.to_string(),
                            ok: true,
                        });
                    }
                }
                Err(e) => {
                    let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                }
            }
            ctx_c.request_repaint();
        });
    }

    fn test_workflow_event_trigger(&mut self, wf_index: usize) {
        let Some(wf) = self.prefs.saved_workflows.get(wf_index).cloned() else {
            return;
        };
        let Some(client) = self.gitu_client.clone() else {
            self.show_toast("Offline", "Connect to a server to test event triggers.", true);
            return;
        };
        let wf_id = wf.id.clone();
        let payload = crate::workflow_runner::trigger_payload_from_workflow(&wf, None);
        let sample_input = wf
            .nodes
            .iter()
            .find(|n| n.kind == crate::models::WorkflowNodeKind::Trigger)
            .map(|n| n.test_input.trim().to_string())
            .filter(|s| !s.is_empty());
        let tx = self.tx.clone();
        let ctx_c = self.egui_ctx.clone();
        self.rt.spawn(async move {
            match client.upsert_workflow_trigger(&wf_id, payload).await {
                Ok(saved) => {
                    let trig_id = saved.trigger.id.clone();
                    let _ = tx.send(AppEvent::WorkflowTriggerSynced {
                        workflow_id: wf_id.clone(),
                        trigger: saved.trigger,
                        triggers: saved.triggers,
                        message: "Trigger synced — testing now…".to_string(),
                    });
                    let test_res = client
                        .test_workflow_trigger(&trig_id, sample_input.as_deref())
                        .await;
                    let _ = tx.send(AppEvent::WorkflowTriggerTested {
                        workflow_id: wf_id,
                        result: test_res,
                    });
                }
                Err(e) => {
                    let _ = tx.send(AppEvent::WorkflowTriggerTested {
                        workflow_id: wf_id,
                        result: Err(e),
                    });
                }
            }
            ctx_c.request_repaint();
        });
    }

    fn fetch_usage(&self, refresh: bool) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::UsageLoaded(c.get_usage(refresh).await));
            ctx.request_repaint();
        });
    }

    fn fetch_mail_accounts(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::MailAccountsLoaded(c.mail_accounts().await));
            ctx.request_repaint();
        });
    }

    fn fetch_mail_folders(&self, account_id: String) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::MailFoldersLoaded(c.mail_folders(&account_id).await));
            ctx.request_repaint();
        });
    }

    fn fetch_mail_messages(&mut self, account_id: String, folder: String, unread_only: bool, query: String) {
        let Some(c) = self.gitu_client.clone() else { return };
        self.mail_state.loading_messages = true;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::MailMessagesLoaded(
                c.mail_messages(&account_id, &folder, 30, unread_only, &query).await,
            ));
            ctx.request_repaint();
        });
    }

    fn fetch_mail_detail(&mut self, account_id: String, folder: String, uid: u64) {
        let Some(c) = self.gitu_client.clone() else { return };
        self.mail_state.loading_detail = true;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::MailDetailLoaded(c.mail_read(&account_id, &folder, uid).await));
            ctx.request_repaint();
        });
    }

    fn refresh_git_status(&self, proj_path: String) {
        // Laptop projects live on the linked PC, so the cloud server cannot run git there.
        if self
            .projects
            .iter()
            .any(|p| p.local_pc && p.path.eq_ignore_ascii_case(proj_path.trim()))
        {
            return;
        }
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::GitStatusLoaded(c.git_status(&proj_path).await));
            ctx.request_repaint();
        });
    }

    fn drain_events(&mut self) {
        while let Ok(ev) = self.rx.try_recv() {
            match ev {
                AppEvent::PikpamAuthResult(res) => {
                    self.onboarding.auth_busy = false;
                    match res {
                        Ok((token, user, credits)) => {
                            self.session.pikpam_token = token.clone();
                            self.session.pikpam_user = user.clone();
                            let _ = save_session(&self.session);
                            self.account = Some(PikpamAccountState {
                                token: token.clone(),
                                user: user.clone(),
                                credits,
                                ..Default::default()
                            });
                            self.fetch_pikpam_account(token, user);
                            self.onboarding_flow_active = true;
                            self.screen = AppScreen::Onboarding(OnboardingStep::SetupTeam);
                            self.show_toast("Signed in", "Your Pikpam account is connected.", false);
                        }
                        Err(err) => self.onboarding.auth_error = Some(err),
                    }
                }
                AppEvent::PikpamAccountLoaded(Ok(acc)) => {
                    if let Some(u) = &acc.user {
                        self.session.pikpam_user = Some(u.clone());
                        let _ = save_session(&self.session);
                    }
                    self.account = Some(acc);
                    self.refresh_offers();
                }
                AppEvent::PikpamFreeClaimResult(res) => match res {
                    Ok(msg) => {
                        self.show_toast("Cloud Agent", msg, false);
                        if !self.session.pikpam_token.is_empty() {
                            self.fetch_pikpam_account(self.session.pikpam_token.clone(), self.session.pikpam_user.clone());
                        }
                    }
                    Err(e) => self.show_toast("Free claim failed", e, true),
                },
                AppEvent::PikpamOrderResult(res) => match res {
                    Ok((Some(url), _)) => {
                        open_url(&url);
                        self.show_toast("Complete checkout", "Finish payment in your browser.", false);
                    }
                    Ok((None, _)) => {
                        self.show_toast("Order submitted", "Your Cloud Agent is being provisioned.", false);
                    }
                    Err(e) => self.show_toast("Order failed", e, true),
                },
                AppEvent::PikpamOffersLoaded(result) => {
                    self.offers_state.apply_loaded(result);
                }
                AppEvent::PikpamOfferClaimed { offer_id, result } => match &result {
                    Ok(resp) => {
                        let claim = resp.claim.as_ref();
                        let credits = claim.map(|c| c.credits_awarded).unwrap_or(0.0);
                        let code = claim.map(|c| c.claim_code.clone()).unwrap_or_default();
                        let reward = claim.and_then(|c| c.reward_code.clone());
                        let title = resp
                            .offer
                            .as_ref()
                            .map(|o| o.title.clone())
                            .filter(|t| !t.trim().is_empty())
                            .unwrap_or_else(|| "Offer".to_string());
                        let mut parts: Vec<String> = Vec::new();
                        if credits > 0.0 {
                            parts.push(format!(
                                "+{} credits added",
                                crate::ui::offers::format_offer_credits(credits)
                            ));
                        }
                        if !code.trim().is_empty() {
                            parts.push(format!("Claim code {}", code.trim()));
                        }
                        if let Some(r) = reward
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            parts.push(format!("Reward code {r}"));
                        }
                        let msg = if parts.is_empty() {
                            "Your offer has been claimed.".to_string()
                        } else {
                            parts.join(" · ")
                        };
                        let reward_label = if credits > 0.0 {
                            format!("+{} credits", crate::ui::offers::format_offer_credits(credits))
                        } else if !code.trim().is_empty() {
                            format!("Code {}", code.trim())
                        } else {
                            "Reward unlocked".to_string()
                        };
                        let now_t = self.egui_ctx.input(|i| i.time);
                        self.offers_state.trigger_celebration(
                            now_t,
                            title.clone(),
                            reward_label,
                            msg.clone(),
                        );
                        self.show_toast(format!("Claimed: {title}"), msg, false);
                        self.offers_state.apply_claimed(&offer_id, &result);
                        if !self.session.pikpam_token.is_empty() {
                            self.fetch_pikpam_account(
                                self.session.pikpam_token.clone(),
                                self.session.pikpam_user.clone(),
                            );
                        }
                        self.refresh_offers();
                    }
                    Err(err) => {
                        self.offers_state.apply_claimed(&offer_id, &result);
                        self.show_toast("Could not claim offer", err.clone(), true);
                        self.refresh_offers();
                    }
                },
                AppEvent::PikpamMobileLinksLoaded(result) => {
                    self.mobile_links_state.loading = false;
                    match result {
                        Ok(links) => {
                            self.mobile_links_state.links = Some(links);
                            self.mobile_links_state.error = None;
                            self.ensure_mobile_qr();
                        }
                        Err(err) => {
                            self.mobile_links_state.error = Some(err);
                        }
                    }
                }
                AppEvent::PikpamMobileQrLoaded { key, result } => {
                    if self.mobile_links_state.qr_request_key.as_deref() == Some(key.as_str()) {
                        self.mobile_links_state.qr_loading = false;
                        self.mobile_links_state.qr_request_key = None;
                    }
                    if let Some(platform) = self.mobile_modal_platform {
                        let current =
                            crate::ui::offers::mobile_qr_key(platform, self.mobile_modal_qr_app);
                        if current == key {
                            match result {
                                Ok(bytes) => match decode_image_or_svg(&bytes) {
                                    Ok(color_img) => {
                                        let tex = self.egui_ctx.load_texture(
                                            format!("mobile_qr_{key}"),
                                            color_img,
                                            egui::TextureOptions::LINEAR,
                                        );
                                        self.mobile_links_state.qr_texture = Some(tex);
                                        self.mobile_links_state.qr_for = Some(key);
                                        self.mobile_links_state.qr_error = None;
                                    }
                                    Err(err) => {
                                        self.mobile_links_state.qr_texture = None;
                                        self.mobile_links_state.qr_for = None;
                                        self.mobile_links_state.qr_error =
                                            Some(format!("Could not decode QR image: {err}"));
                                    }
                                },
                                Err(err) => {
                                    self.mobile_links_state.qr_texture = None;
                                    self.mobile_links_state.qr_for = None;
                                    self.mobile_links_state.qr_error = Some(err);
                                }
                            }
                        }
                    }
                }
                AppEvent::ServerConnected { url, mode, vps_id, cookie_header, access_key, pikpam_token } => {
                    self.connecting = false;
                    self.connected = true;
                    self.onboarding.auth_busy = false;
                    self.onboarding.splash_error = None;
                    let enter_wizard = self.onboarding_flow_active || !self.prefs.onboarding_completed;
                    if !enter_wizard {
                        self.prefs.onboarding_completed = true;
                        let _ = save_prefs(&self.prefs);
                    }

                    self.session.server_url = url.clone();
                    self.session.server_mode = mode;
                    self.session.active_vps_id = vps_id;
                    self.session.session_cookie = cookie_header.clone();
                    self.session.access_key = access_key.clone();
                    if !pikpam_token.is_empty() {
                        self.session.pikpam_token = pikpam_token.clone();
                    }
                    let _ = save_session(&self.session);
                    self.secondary_state.settings_local_url = url.clone();

                    let client = GituApiClient::new(&url);
                    if let Some(k) = access_key.as_deref() {
                        client.set_access_key(k);
                    }
                    client.restore_cookie_header(cookie_header.as_deref());
                    if !pikpam_token.is_empty() {
                        client.set_pikpam_token(&pikpam_token);
                    }
                    self.start_workspace_sync(client);
                    self.screen = AppScreen::Workspace;
                    self.refresh_offers();
                    if enter_wizard {
                        self.open_setup_wizard(true);
                        self.setup_wizard.from_onboarding = true;
                    }
                    if !crate::local_link::is_cloud_mode(&self.session.server_mode)
                        && crate::local_server::is_loopback_url(&url)
                    {
                        if let Some(folder) = self.pending_add_folder.take() {
                            self.add_selected_folder(folder);
                        }
                        if !self.server_update_checked_once {
                            self.check_local_server_update(true);
                        }
                    }
                }
                AppEvent::ServerConnectError(err) => {
                    self.connecting = false;
                    self.connected = false;
                    self.onboarding.auth_busy = false;
                    if matches!(self.screen, AppScreen::Onboarding(OnboardingStep::Splash)) {
                        self.onboarding.splash_error = Some(err);
                    } else {
                        self.onboarding.auth_error = Some(err.clone());
                        self.show_toast("Connection failed", err, true);
                    }
                }
                AppEvent::HubSnapshot(snap) => {
                    self.agents = snap.agents;
                    self.prefetch_custom_avatars();
                    self.conversations = snap.conversations;
                    self.busy_agent_ids = snap.busy_agent_ids;
                    self.waiting_agent_ids = snap.waiting_agent_ids;
                    self.agent_activities = snap.agent_activities;
                    if let Some(target_aid) = self.pending_open_agent_dm.clone() {
                        if let Some(cid) = self
                            .conversations
                            .iter()
                            .find(|c| !is_group_conv(c) && conv_agent_id(c) == Some(target_aid.as_str()))
                            .map(|c| c.id.clone())
                        {
                            self.pending_open_agent_dm = None;
                            self.sidebar_state.groups_tab = false;
                            self.sidebar_state.agent_filter = Some(target_aid);
                            self.select_conversation(cid);
                        }
                    } else if self.active_conv_id.is_none() {
                        if let Some(first) = self.conversations.first().map(|c| c.id.clone()) {
                            self.select_conversation(first);
                        }
                    }
                }
                AppEvent::AgentsLoaded(Ok(list)) => {
                    self.agents = list;
                    self.prefetch_custom_avatars();
                }
                AppEvent::ConversationsLoaded(Ok(list)) => {
                    self.conversations = list;
                    if self.active_conv_id.is_none() {
                        if let Some(first) = self.conversations.first().map(|c| c.id.clone()) {
                            self.select_conversation(first);
                        }
                    }
                    self.refresh_all_conversation_widgets();
                }
                AppEvent::ConversationCreated(Ok(conv)) => {
                    let id = conv.id.clone();
                    let is_grp = is_group_conv(&conv);
                    self.conversations.insert(0, conv);
                    self.sidebar_state.groups_tab = is_grp;
                    self.select_conversation(id);
                    self.egui_ctx.memory_mut(|m| m.request_focus(egui::Id::new("chat_composer_input")));
                }
                AppEvent::ConversationCreated(Err(e)) => {
                    self.show_toast("New conversation failed", e, true);
                }
                AppEvent::ConversationDeleted { conv_id, result } => match result {
                    Ok(()) => {
                        self.conversations.retain(|c| c.id != conv_id);
                        self.conv_messages.remove(&conv_id);
                        self.conv_threads.remove(&conv_id);
                        self.conv_requests.remove(&conv_id);
                        self.conv_missions.remove(&conv_id);
                        self.conv_widgets.remove(&conv_id);
                        self.conv_folders.remove(&conv_id);
                        self.conv_artifacts.remove(&conv_id);
                        if self.active_conv_id.as_deref() == Some(conv_id.as_str()) {
                            self.active_conv_id = None;
                            if let Some(next_id) = self.conversations.first().map(|c| c.id.clone()) {
                                self.select_conversation(next_id);
                            }
                        }
                        self.show_toast("Session deleted", "Conversation removed.", false);
                    }
                    Err(e) => {
                        self.show_toast("Delete session failed", e, true);
                    }
                },
                AppEvent::AgentSaved(Ok(ag)) => {
                    let was_existing = self.agents.iter().any(|a| a.id == ag.id);
                    let was_editor_open = self.agent_editor.open;
                    let saved_id = ag.id.clone();
                    self.show_toast("Agent saved", format!("{} is ready.", ag.name), false);
                    if let Some(existing) = self.agents.iter_mut().find(|a| a.id == ag.id) {
                        *existing = ag;
                    } else {
                        self.agents.push(ag);
                    }
                    self.agent_editor.open = false;
                    self.prefetch_custom_avatars();
                    if !was_existing && was_editor_open {
                        self.active_tab = RailTab::Chat;
                        self.sidebar_state.groups_tab = false;
                        self.sidebar_state.agent_filter = Some(saved_id.clone());
                        self.pending_open_agent_dm = Some(saved_id);
                        if let Some(c) = self.gitu_client.clone() {
                            self.start_workspace_sync(c);
                        }
                    }
                }
                AppEvent::AgentSaved(Err(e)) => self.show_toast("Agent save failed", e, true),
                AppEvent::AgentDeleted(Ok(id)) => {
                    self.agents.retain(|a| a.id != id);
                    self.agent_editor.open = false;
                    self.show_toast("Agent deleted", "Teammate removed from workspace.", false);
                }
                AppEvent::AgentDeleted(Err(e)) => self.show_toast("Delete failed", e, true),
                AppEvent::AgentAvatarUploaded { result: Ok(Some(ag)), .. } => {
                    if let Some(existing) = self.agents.iter_mut().find(|a| a.id == ag.id) {
                        *existing = ag;
                    }
                    self.prefetch_custom_avatars();
                    self.show_toast("Avatar updated", "Custom portrait saved.", false);
                }
                AppEvent::AgentAvatarUploaded { result: Err(e), .. } => self.show_toast("Avatar upload failed", e, true),
                AppEvent::RefinePromptResult(res) => {
                    self.agent_editor.refining = false;
                    match res {
                        Ok(refined) => self.agent_editor.system_prompt = refined,
                        Err(e) => self.show_toast("Refine failed", e, true),
                    }
                }
                AppEvent::RefineComposerResult { is_coding, result } => {
                    if is_coding {
                        self.coding_state.refining_prompt = false;
                    } else {
                        self.chat_state.refining_prompt = false;
                    }
                    match result {
                        Ok(refined) => {
                            let clean = refined.trim().to_string();
                            if !clean.is_empty() {
                                if is_coding {
                                    self.coding_state.composer_text = clean;
                                } else {
                                    self.chat_state.composer_text = clean;
                                }
                            }
                        }
                        Err(e) => self.show_toast("Refine prompt failed", e, true),
                    }
                }
                AppEvent::AgentMemoryLoaded { agent_id, result: Ok(entries) } => {
                    self.agent_memories.insert(agent_id, entries);
                }
                AppEvent::SpacesLoaded(Ok(sp)) => {
                    self.spaces = sp.spaces;
                    self.active_space_id = sp.active_space_id.or_else(|| sp.space.map(|s| s.id));
                }
                AppEvent::SpacesLoaded(Err(e)) => {
                    self.show_toast("Space error", e, true);
                }
                AppEvent::SpaceSwitched(Ok(sp)) => {
                    self.active_space_id = Some(sp.id);
                    self.show_toast("Space switched", format!("Now in {}.", sp.name), false);
                    if let Some(c) = self.gitu_client.clone() {
                        self.start_workspace_sync(c);
                    }
                }
                AppEvent::SpaceSwitched(Err(e)) => {
                    self.show_toast("Space switch failed", e, true);
                }
                AppEvent::ThreadCreated { conv_id, result: Ok(th) } => {
                    let tid = th.id.clone();
                    self.conv_threads.entry(conv_id.clone()).or_default().push(th);
                    self.select_conversation_thread(conv_id, tid);
                }
                AppEvent::ThreadCreated { result: Err(e), .. } => {
                    self.show_toast("Thread creation failed", e, true);
                }
                AppEvent::AvatarBytesLoaded { url, bytes } => {
                    crate::ui::mascots::register_custom_avatar_texture(&self.egui_ctx, url, &bytes);
                }
                AppEvent::PreviewImageLoaded { url, result } => {
                    self.chat_state.image_loading.remove(&url);
                    match result {
                        Ok(bytes) => {
                            if let Ok(color_img) = decode_image_or_svg(&bytes) {
                                let size = color_img.size;
                                let tex = self.egui_ctx.load_texture(
                                    format!("preview_img_{url}"),
                                    color_img,
                                    egui::TextureOptions::LINEAR,
                                );
                                self.chat_state.image_textures.insert(url, (tex, size));
                            } else {
                                self.chat_state.image_failed.insert(url);
                            }
                        }
                        Err(_) => {
                            self.chat_state.image_failed.insert(url);
                        }
                    }
                }
                AppEvent::CoworkPreviewLoaded { key, result } => {
                    if let Some(preview) = self.chat_state.asset_preview.as_mut() {
                        if preview.key == key {
                            preview.loading = false;
                            match result {
                                Ok(html) => {
                                    preview.html = Some(html);
                                    preview.error = None;
                                }
                                Err(err) => {
                                    preview.error = Some(err);
                                }
                            }
                        }
                    }
                }
                AppEvent::CodingImageLoaded { key, result } => {
                    self.coding_state.image_loading.remove(&key);
                    match result {
                        Ok(bytes) => {
                            if let Ok(color_img) = decode_image_or_svg(&bytes) {
                                if self.coding_state.image_textures.len() >= 48 {
                                    self.coding_state.image_textures.clear();
                                    self.coding_state.image_failed.clear();
                                    if self
                                        .coding_state
                                        .lightbox
                                        .as_ref()
                                        .is_some_and(|(lk, _)| lk != &key)
                                    {
                                        self.coding_state.lightbox = None;
                                    }
                                }
                                let size = color_img.size;
                                let tex = self.egui_ctx.load_texture(
                                    format!("coding_img_{key}"),
                                    color_img,
                                    egui::TextureOptions::LINEAR,
                                );
                                self.coding_state.image_textures.insert(key, (tex, size));
                            } else {
                                self.coding_state.image_failed.insert(key);
                            }
                        }
                        Err(_) => {
                            self.coding_state.image_failed.insert(key);
                        }
                    }
                }
                AppEvent::AppLogoLoaded { url, result } => {
                    self.app_logos.ingest_bytes(&self.egui_ctx, url, result);
                }
                AppEvent::TeamChatLoaded { conv_id, result: Ok(view) } => {
                    if let Some(last_seq) = view.messages.last().map(|m| m.seq) {
                        if let Some(a) = self.conv_after_cursors.get(&conv_id) {
                            a.fetch_max(last_seq, Ordering::Relaxed);
                        }
                    }
                    let progs = if !view.progresses.is_empty() {
                        view.progresses
                    } else {
                        view.progress.into_iter().collect()
                    };
                    self.conv_threads.insert(conv_id.clone(), view.threads);
                    self.conv_messages.insert(conv_id.clone(), view.messages);
                    self.conv_requests.insert(conv_id.clone(), view.requests);
                    self.conv_missions.insert(conv_id.clone(), view.missions);
                    self.conv_progresses.insert(conv_id.clone(), progs);
                    self.conv_work_history.insert(conv_id.clone(), view.work_history);
                    self.conv_coding_tasks.insert(conv_id.clone(), view.coding_tasks);
                    self.conv_folders.insert(conv_id.clone(), view.folders);
                    self.conv_widgets.insert(conv_id.clone(), view.widgets);
                    self.conv_artifacts.insert(conv_id.clone(), view.artifacts);
                    self.conv_busy.insert(conv_id, view.busy);
                }
                AppEvent::WidgetsLoaded { conv_id, result: Ok(widgets) } => {
                    self.conv_widgets.insert(conv_id, widgets);
                }
                AppEvent::WidgetSaved { conv_id, result } => {
                    self.add_widget_modal.saving = false;
                    match result {
                        Ok(widget) => {
                            let list = self.conv_widgets.entry(conv_id.clone()).or_default();
                            if let Some(existing) = list.iter_mut().find(|w| w.id == widget.id) {
                                *existing = widget.clone();
                            } else {
                                list.push(widget.clone());
                            }
                            if self.embedded_widget_webview.is_active_for(&widget.id) {
                                if let Some(st) = widget.data.get("state") {
                                    self.embedded_widget_webview.push_state(&widget.id, st);
                                }
                            }
                            if self.add_widget_modal.open {
                                self.add_widget_modal.open = false;
                                self.add_widget_modal.title.clear();
                                self.add_widget_modal.body.clear();
                                self.active_tab = RailTab::Chat;
                                self.chat_state.widgets_panel_open = true;
                                self.chat_state.inspector_open = false;
                                if self.computer_state.open && !self.computer_state.expanded {
                                    self.computer_state.open = false;
                                }
                                if self.active_conv_id.as_deref() != Some(conv_id.as_str()) {
                                    self.select_conversation(conv_id);
                                }
                                self.show_toast("Widget added", format!("Pinned \"{}\" — open in Widgets panel.", widget.title), false);
                            }
                        }
                        Err(e) => self.show_toast("Widget failed", e, true),
                    }
                }
                AppEvent::WidgetDeleted { conv_id, widget_id, result } => match result {
                    Ok(()) => {
                        if let Some(list) = self.conv_widgets.get_mut(&conv_id) {
                            list.retain(|w| w.id != widget_id);
                        }
                        if self.chat_state.active_widget_viewer.as_ref().is_some_and(|(_, wid)| wid == &widget_id) {
                            self.chat_state.active_widget_viewer = None;
                            self.chat_state.widget_webview_rect = None;
                            self.embedded_widget_webview.close();
                        }
                        self.show_toast("Widget removed", "Widget deleted from conversation.", false);
                    }
                    Err(e) => self.show_toast("Delete widget failed", e, true),
                },
                AppEvent::WidgetIpcRequest { widget_id, rpc_id, method, payload } => {
                    if method == "resize" {
                        self.embedded_widget_webview.deliver_ipc_reply(&widget_id, &rpc_id, &Ok(serde_json::json!(true)));
                    } else if method == "agent" {
                        let action_name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let found = self
                            .conv_widgets
                            .iter()
                            .find_map(|(cid, list)| {
                                list.iter().find(|w| w.id == widget_id).map(|w| (cid.clone(), w.clone()))
                            });
                        if let Some((cid, widget)) = found {
                            let prompt = widget
                                .data
                                .get("actions")
                                .and_then(|v| v.as_array())
                                .and_then(|arr| {
                                    arr.iter().find(|a| a.get("name").and_then(|v| v.as_str()) == Some(action_name.as_str()))
                                })
                                .and_then(|a| a.get("prompt").and_then(|v| v.as_str()))
                                .map(String::from);
                            if let Some(prompt_txt) = prompt {
                                self.chat_state.active_widget_viewer = None;
                                self.chat_state.widget_webview_rect = None;
                                self.embedded_widget_webview.close();
                                if self.active_conv_id.as_deref() != Some(cid.as_str()) {
                                    self.select_conversation(cid);
                                }
                                self.chat_state.composer_text = prompt_txt;
                                self.egui_ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                                self.show_toast("Widget action staged", "Review the prompt in chat and press Enter to send.", false);
                                self.embedded_widget_webview.deliver_ipc_reply(
                                    &widget_id,
                                    &rpc_id,
                                    &Ok(serde_json::json!({ "staged": true })),
                                );
                            } else {
                                self.embedded_widget_webview.deliver_ipc_reply(
                                    &widget_id,
                                    &rpc_id,
                                    &Err("Unknown widget action".into()),
                                );
                            }
                        } else {
                            self.embedded_widget_webview.deliver_ipc_reply(&widget_id, &rpc_id, &Err("Widget not found".into()));
                        }
                    } else if matches!(method.as_str(), "state" | "saveState" | "fetch") {
                        if let Some(c) = self.gitu_client.clone() {
                            let body = match method.as_str() {
                                "state" => serde_json::json!({ "op": "state" }),
                                "saveState" => serde_json::json!({ "op": "saveState", "state": payload }),
                                _ => serde_json::json!({
                                    "op": "fetch",
                                    "name": payload.get("name").cloned().unwrap_or(serde_json::Value::Null),
                                    "params": payload.get("params").cloned().unwrap_or_else(|| serde_json::json!({})),
                                }),
                            };
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let result = c.widget_runtime(&widget_id, body).await;
                                let _ = tx.send(AppEvent::WidgetIpcResponse {
                                    widget_id,
                                    rpc_id,
                                    method,
                                    result,
                                });
                                ctx.request_repaint();
                            });
                        } else {
                            self.embedded_widget_webview.deliver_ipc_reply(&widget_id, &rpc_id, &Err("Offline".into()));
                        }
                    } else {
                        self.embedded_widget_webview.deliver_ipc_reply(
                            &widget_id,
                            &rpc_id,
                            &Err(format!("Unsupported widget method: {method}")),
                        );
                    }
                }
                AppEvent::WidgetIpcResponse { widget_id, rpc_id, method, result } => {
                    let unwrapped = result.map(|val| {
                        if method == "fetch" {
                            val.get("data").cloned().unwrap_or(val)
                        } else {
                            let st = val.get("state").cloned().unwrap_or(val);
                            if method == "saveState" {
                                for list in self.conv_widgets.values_mut() {
                                    if let Some(w) = list.iter_mut().find(|w| w.id == widget_id) {
                                        if let Some(obj) = w.data.as_object_mut() {
                                            obj.insert("state".into(), st.clone());
                                        }
                                    }
                                }
                            }
                            st
                        }
                    });
                    self.embedded_widget_webview.deliver_ipc_reply(&widget_id, &rpc_id, &unwrapped);
                }
                AppEvent::TeamFrame { conv_id, frame } => {
                    let progs = if !frame.progresses.is_empty() {
                        frame.progresses
                    } else {
                        frame.progress.into_iter().collect()
                    };
                    self.conv_progresses.insert(conv_id.clone(), progs);
                    self.conv_busy.insert(conv_id.clone(), frame.busy);
                    if !frame.coding_tasks.is_empty() || !frame.progress_only {
                        self.conv_coding_tasks.insert(conv_id.clone(), frame.coding_tasks);
                    }

                    // progress_only frames only carry live streaming text & busy state —
                    // NEVER wipe requests, change_seq, work_history, folders, or artifacts!
                    if !frame.progress_only {
                        let msgs = self.conv_messages.entry(conv_id.clone()).or_default();
                        for m in frame.messages {
                            if let Some(existing) = msgs.iter_mut().find(|x| x.id == m.id) {
                                *existing = m;
                            } else {
                                msgs.push(m);
                            }
                        }
                        for upd in frame.message_updates {
                            if let Some(existing) = msgs.iter_mut().find(|x| x.id == upd.id) {
                                *existing = upd;
                            } else {
                                msgs.push(upd);
                            }
                        }
                        if !frame.removed_message_ids.is_empty() {
                            msgs.retain(|m| !frame.removed_message_ids.contains(&m.id));
                        }
                        msgs.sort_by_key(|m| m.seq);
                        if let Some(last_seq) = msgs.last().map(|m| m.seq) {
                            if let Some(a) = self.conv_after_cursors.get(&conv_id) {
                                a.fetch_max(last_seq, Ordering::Relaxed);
                            }
                        }
                        self.conv_change_seq.insert(conv_id.clone(), frame.message_change_seq);
                        if let Some(ch) = self.conv_change_cursors.get(&conv_id) {
                            ch.fetch_max(frame.message_change_seq, Ordering::Relaxed);
                        }
                        self.conv_threads.insert(conv_id.clone(), frame.threads);
                        self.conv_requests.insert(conv_id.clone(), frame.requests);
                        self.conv_missions.insert(conv_id.clone(), frame.missions);
                        self.conv_work_history.insert(conv_id.clone(), frame.work_history);
                        self.conv_folders.insert(conv_id.clone(), frame.folders);
                        if !frame.widgets.is_empty() {
                            self.conv_widgets.insert(conv_id.clone(), frame.widgets);
                        }
                        self.conv_artifacts.insert(conv_id.clone(), frame.artifacts);
                    }
                }
                AppEvent::SendMessageResult { result: Err(e), .. } => self.show_toast("Send failed", e, true),
                AppEvent::ResolveRequestResult { request_id, result: Err(e) } => {
                    self.dismissed_request_ids.remove(&request_id);
                    self.chat_state.cards.submitting_ids.remove(&request_id);
                    self.chat_state.cards.card_errors.insert(request_id, e.clone());
                    self.show_toast("Action failed", e, true);
                }
                AppEvent::ResolveRequestResult { request_id, result: Ok(()) } => {
                    let was_submitting = self.chat_state.cards.submitting_ids.contains(&request_id);
                    self.chat_state.cards.clear_request_secrets(&request_id);
                    self.dismissed_request_ids.insert(request_id);
                    if was_submitting {
                        self.show_toast("Connected", "Credentials saved and verified. Your teammate is continuing.", false);
                    }
                }
                AppEvent::AppConnectResult { request_id, url, status, error } => {
                    if let Some(err) = error {
                        self.show_toast("App connect failed", err, true);
                    } else if let Some(u) = url.filter(|s| !s.is_empty()) {
                        if let Some(rid) = request_id {
                            self.pending_app_auth_links.insert(rid, u.clone());
                        }
                        open_url(&u);
                        self.show_toast("Complete sign-in", "Finish connecting in your browser, then return here.", false);
                    } else if let Some(st) = status {
                        self.show_toast("Connected app", format!("Status: {st}"), false);
                    }
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::ConnectedAppsLoaded(c.connected_apps("", "").await));
                            ctx.request_repaint();
                        });
                    }
                }
                AppEvent::SshHostKeyProbed { request_id, result } => {
                    let prev_addr = self.ssh_fingerprints.get(&request_id).map(|(a, _)| a.clone()).unwrap_or_default();
                    self.ssh_fingerprints.insert(request_id, (prev_addr, result));
                }
                AppEvent::ComputersUpdated(list) => {
                    for st in list {
                        self.agent_computers.insert(st.agent_id.clone(), st);
                    }
                }
                AppEvent::ComputerFrameLoaded { agent_id, status, image_bytes, error } => {
                    self.computer_state.in_flight = false;
                    if let Some(st) = status {
                        self.agent_computers.insert(agent_id.clone(), st);
                    }
                    if let Some(bytes) = image_bytes {
                        if let Err(e) = register_computer_frame(&self.egui_ctx, &mut self.computer_state, &agent_id, &bytes) {
                            self.computer_state.consecutive_errors = self.computer_state.consecutive_errors.saturating_add(1);
                            self.computer_state.last_error = Some(e);
                        }
                    } else if let Some(err) = error {
                        self.computer_state.consecutive_errors = self.computer_state.consecutive_errors.saturating_add(1);
                        let has_tex = self.computer_state.textures.contains_key(&agent_id);
                        if !has_tex || self.computer_state.consecutive_errors >= 2 {
                            self.computer_state.last_error = Some(err);
                        }
                    }
                }
                AppEvent::ComputerActionResult { agent_id, status, message, error } => {
                    if let Some(st) = status {
                        if let Some(ag) = self.agents.iter_mut().find(|a| a.id == agent_id) {
                            ag.use_host_computer = st.use_host_computer;
                        }
                        self.agent_computers.insert(agent_id, st);
                    }
                    if let Some(err) = error {
                        self.computer_state.last_error = Some(err.clone());
                        self.show_toast("Computer error", err, true);
                    } else if let Some(msg) = message {
                        self.computer_state.last_error = None;
                        self.show_toast("Computer", msg, false);
                    }
                }

                // Coding Agent & Git
                AppEvent::RunStarted(Ok(run_id)) => {
                    self.select_coding_run(run_id);
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::RunsLoaded(c.list_runs().await));
                            ctx.request_repaint();
                        });
                    }
                }
                AppEvent::RunStarted(Err(e)) => {
                    if e.contains("Cloud coding runtime can only execute") {
                        self.show_toast_with_action(
                            "Remote Cloud server outdated",
                            "Your remote Cloud VPS server hasn't been redeployed with linked-PC coding support yet. Click Switch to Local to run this project on your PC right now.",
                            "Switch to Local",
                            PendingToastAction::SwitchToLocalServer,
                            true,
                        );
                    } else {
                        self.show_toast("Coding run failed", e, true);
                    }
                }
                AppEvent::RunChatLoadFailed { run_id, error } => {
                    if self.coding_state.active_run_id.as_deref() == Some(run_id.as_str()) {
                        self.coding_state.chat_load_error = Some(format!("Could not load coding chat: {error}"));
                    }
                }
                AppEvent::RunEventPage { run_id, page } => {
                    if self.coding_state.active_run_id.as_deref() == Some(run_id.as_str()) {
                        self.coding_state.chat_load_error = None;
                        self.coding_state.chat_history_loaded = true;
                        self.active_run_detail = Some(page.session.clone());
                    }
                    if let Some(existing) = self.runs.iter_mut().find(|r| r.run_id == run_id) {
                        *existing = page.session;
                    } else {
                        self.runs.insert(0, page.session);
                    }
                    if let Some(a) = self.run_after_cursors.get(&run_id) {
                        a.fetch_max(page.cursor, Ordering::Relaxed);
                    }
                    if let Some(fc) = self.run_frame_cursors.get(&run_id) {
                        fc.fetch_max(page.frame_cursor, Ordering::Relaxed);
                    }
                    let buf = self.run_events.entry(run_id.clone()).or_default();
                    for ev in page.events {
                        if let Some(existing) = buf.iter_mut().find(|x| x.i == ev.i) {
                            *existing = ev;
                        } else {
                            buf.push(ev);
                        }
                    }
                    buf.sort_by_key(|e| e.i);
                    if !page.native_frames.is_empty() {
                        let fbuf = self.run_frames.entry(run_id).or_default();
                        for fr in page.native_frames {
                            if !fbuf.iter().any(|x| x.seq == fr.seq && x.t == fr.t) {
                                fbuf.push(fr);
                            }
                        }
                    }
                }
                AppEvent::RunActionResult { message, ok } => {
                    if !ok {
                        self.coding_state.connection_submitting = false;
                    }
                    self.show_toast(if ok { "Coding Agent" } else { "Run error" }, message, !ok);
                }
                AppEvent::RunCheckpointsLoaded { run_id, result: Ok(cps) } => {
                    self.run_checkpoints.insert(run_id, cps);
                }
                AppEvent::GitStatusLoaded(Ok(gs)) => self.git_status = Some(gs),
                AppEvent::GitDiffLoaded(Ok(diff)) => self.git_diff = diff,
                AppEvent::GitActionResult { message, ok } => {
                    self.show_toast(if ok { "Git" } else { "Git error" }, message, !ok);
                    if ok {
                        if let Some(p) = self.coding_state.selected_project_path.clone() {
                            self.refresh_git_status(p);
                        }
                    }
                }
                AppEvent::ProjectRemoved { path, result } => match result {
                    Ok(()) => {
                        self.projects.retain(|p| p.path != path);
                        if self.coding_state.selected_project_path.as_deref() == Some(path.as_str()) {
                            self.coding_state.selected_project_path = self.projects.first().map(|p| p.path.clone());
                            self.coding_state.active_run_id = None;
                            self.active_run_detail = None;
                            self.git_status = None;
                            self.git_diff.clear();
                            if let Some(next_p) = self.coding_state.selected_project_path.clone() {
                                if !self.projects.iter().any(|p| p.path == next_p && p.local_pc) {
                                    self.refresh_git_status(next_p);
                                }
                            }
                        }
                        if self.secondary_state.selected_project.as_deref() == Some(path.as_str()) {
                            self.secondary_state.selected_project = self.projects.first().map(|p| p.path.clone());
                        }
                        self.show_toast("Project removed", "Removed from your workspace.", false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ProjectsLoaded(c.list_projects().await));
                                let _ = tx.send(AppEvent::RunsLoaded(c.list_runs().await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Remove project failed", e, true),
                },
                AppEvent::ProjectAdded(Ok(project)) => {
                    self.pending_add_folder = None;
                    if let Some(existing) = self.projects.iter_mut().find(|p| p.path == project.path) {
                        *existing = project.clone();
                    } else {
                        self.projects.push(project.clone());
                    }
                    self.show_toast("Project added", format!("{} is ready.", project.name), false);
                    self.secondary_state.selected_project = Some(project.path.clone());
                    if self.active_tab == RailTab::Code {
                        self.coding_state.without_project = false;
                        self.coding_state.selected_project_path = Some(project.path.clone());
                        self.git_diff.clear();
                        self.git_status = None;
                        if !project.local_pc {
                            self.refresh_git_status(project.path.clone());
                        }
                    }
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::ProjectsLoaded(c.list_projects().await));
                            ctx.request_repaint();
                        });
                    }
                }
                AppEvent::ProjectAdded(Err(e)) => {
                    if e.contains("Update the Agent server to a version that supports adding existing folders")
                        && !crate::local_link::is_cloud_mode(&self.session.server_mode)
                    {
                        let has_newer_installed = crate::local_server::installed_server()
                            .is_some_and(|m| !crate::local_server::is_newer_version("0.4.23", &m.version));
                        if has_newer_installed && !self.server_download_busy {
                            self.server_download_busy = true;
                            let prog = crate::local_server::ServerDownloadProgress {
                                stage: "starting".into(),
                                version: crate::local_server::installed_server().map(|m| m.version),
                                percent: Some(100),
                                received_bytes: 0,
                                total_bytes: 0,
                                message: "Restarting local server with newer version…".into(),
                            };
                            self.show_progress_toast(&prog);
                            self.server_download = Some(prog);
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let res = crate::local_server::start_installed_local_server().await;
                                let _ = tx.send(AppEvent::LocalServerReady(res));
                                ctx.request_repaint();
                            });
                        } else {
                            self.show_toast_with_action(
                                "Server update required",
                                e,
                                "Update server",
                                PendingToastAction::UpdateLocalServer,
                                true,
                            );
                        }
                    } else {
                        self.pending_add_folder = None;
                        self.show_toast("Add project failed", e, true);
                    }
                }
                AppEvent::RunFoldersUpdated { run_id, result } => match result {
                    Ok(folders) => {
                        if let Some(detail) = self
                            .active_run_detail
                            .as_mut()
                            .filter(|r| r.run_id == run_id)
                        {
                            detail.tagged_folders = folders.folders.clone();
                            detail.writable_folders = folders.writable_folders.clone();
                        }
                        if let Some(run) = self.runs.iter_mut().find(|r| r.run_id == run_id) {
                            run.tagged_folders = folders.folders;
                            run.writable_folders = folders.writable_folders;
                        }
                    }
                    Err(e) => self.show_toast("Folder tag failed", e, true),
                },
                AppEvent::FileSaved(Ok(path)) => self.show_toast("File saved", format!("Updated {path}"), false),
                AppEvent::FileSaved(Err(e)) => self.show_toast("Save failed", e, true),

                AppEvent::ModelsLoaded(Ok(cat)) => {
                    self.app_logos.clear_failed();
                    let newly_connected: Vec<String> = cat
                        .providers
                        .iter()
                        .filter(|p| p.signed_in && self.secondary_state.provider_oauth_pending.contains_key(&p.id))
                        .map(|p| p.id.clone())
                        .collect();
                    for pid in newly_connected {
                        self.secondary_state.provider_oauth_pending.remove(&pid);
                        let label = cat
                            .providers
                            .iter()
                            .find(|p| p.id == pid)
                            .map(|p| p.label.as_str())
                            .unwrap_or(&pid);
                        self.show_toast("Provider connected", format!("Signed in to {label}."), false);
                    }
                    save_models_cache(&cat);
                    self.models_catalog = Some(cat);
                }
                AppEvent::ProviderKeySaved { env_var, result } => match result {
                    Ok(()) => {
                        self.show_toast("Provider connected", format!("Saved {env_var}. Refreshing models…"), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Save API key failed", e, true),
                },
                AppEvent::ProviderKeyDeleted { env_var, result } => match result {
                    Ok(()) => {
                        self.show_toast("API key removed", format!("Removed {env_var}. Refreshing models…"), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Remove API key failed", e, true),
                },
                AppEvent::ProviderOAuthStarted { provider_id, result } => match result {
                    Ok(info) => {
                        if info.already_signed_in {
                            self.secondary_state.provider_oauth_pending.remove(&provider_id);
                            self.show_toast("Provider connected", format!("Already signed in to {provider_id}. Refreshing models…"), false);
                            if let Some(c) = self.gitu_client.clone() {
                                let tx = self.tx.clone();
                                let ctx = self.egui_ctx.clone();
                                self.rt.spawn(async move {
                                    let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                    ctx.request_repaint();
                                });
                            }
                        } else {
                            let resolved_url = info.resolved_url().map(|s| s.to_string());
                            if let Some(uc) = info.user_code.as_deref().filter(|s| !s.trim().is_empty()) {
                                self.egui_ctx.copy_text(uc.to_string());
                            }
                            let lid = info.login_id.clone().unwrap_or_default();
                            let user_code = info.user_code.clone().filter(|s| !s.trim().is_empty());
                            let is_remote_server = !crate::local_server::is_loopback_url(&self.session.server_url);
                            let loopback_target = resolved_url.as_deref().and_then(extract_loopback_oauth_redirect);
                            let mut relayed_browser_open = false;

                            // When connected to a remote/Cloud server and the OAuth URL redirects
                            // to a loopback callback (e.g. http://127.0.0.1:1455/auth/callback),
                            // bind a temporary local relay listener on this laptop BEFORE opening
                            // the browser so Chrome never hits ERR_CONNECTION_REFUSED.
                            if is_remote_server {
                                if let (Some((port, expected_path)), Some(url_to_open), Some(c)) =
                                    (loopback_target, resolved_url.clone(), self.gitu_client.clone())
                                {
                                    relayed_browser_open = true;
                                    let tx_r = self.tx.clone();
                                    let ctx_r = self.egui_ctx.clone();
                                    let pid_r = provider_id.clone();
                                    let lid_r = lid.clone();
                                    self.rt.spawn(async move {
                                        use tokio::io::{AsyncReadExt, AsyncWriteExt};
                                        let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await;
                                        open_url(&url_to_open);
                                        let Ok(listener) = listener else {
                                            return;
                                        };
                                        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(300);
                                        for _ in 0..8 {
                                            let Some(rem) = deadline.checked_duration_since(tokio::time::Instant::now()) else {
                                                break;
                                            };
                                            let Ok(Ok((mut socket, _))) = tokio::time::timeout(rem, listener.accept()).await else {
                                                break;
                                            };
                                            let mut buf = vec![0u8; 16_384];
                                            let Ok(Ok(n)) = tokio::time::timeout(std::time::Duration::from_secs(10), socket.read(&mut buf)).await else {
                                                continue;
                                            };
                                            if n == 0 {
                                                continue;
                                            }
                                            let req_str = String::from_utf8_lossy(&buf[..n]);
                                            let req_target = req_str
                                                .lines()
                                                .next()
                                                .and_then(|l| l.split_whitespace().nth(1))
                                                .unwrap_or("/");
                                            let req_path = req_target.split('?').next().unwrap_or("/");
                                            if req_path != expected_path {
                                                let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                                                continue;
                                            }
                                            let callback_url = format!("http://127.0.0.1:{port}{req_target}");
                                            let submit_res = c.submit_provider_oauth_code(&pid_r, &lid_r, &callback_url).await;
                                            let (status_line, html) = match &submit_res {
                                                Ok(_) => (
                                                    "HTTP/1.1 200 OK",
                                                    "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#111;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2>&#10003; Signed in to Pikpam</h2><p style=\"color:#9aa\">Connection forwarded to your Cloud server. You can close this tab.</p></div></body></html>".to_string(),
                                                ),
                                                Err(err) => (
                                                    "HTTP/1.1 400 Bad Request",
                                                    format!("<!doctype html><html><body style=\"font-family:system-ui,sans-serif;background:#111;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center;max-width:520px;padding:24px\"><h2>Sign-in could not complete</h2><p style=\"color:#f88\">{}</p><p style=\"color:#9aa\">Return to Pikpam Settings to retry or paste the callback URL.</p></div></body></html>", err.replace('<', "&lt;").replace('>', "&gt;")),
                                                ),
                                            };
                                            let resp = format!(
                                                "{status_line}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
                                                html.len()
                                            );
                                            let _ = socket.write_all(resp.as_bytes()).await;
                                            let _ = socket.shutdown().await;
                                            let _ = tx_r.send(AppEvent::ProviderOAuthCodeSubmitted {
                                                provider_id: pid_r,
                                                result: submit_res,
                                            });
                                            ctx_r.request_repaint();
                                            break;
                                        }
                                    });
                                }
                            }

                            if !relayed_browser_open {
                                if let Some(url) = resolved_url.as_deref() {
                                    open_url(url);
                                }
                            }

                            self.secondary_state.provider_oauth_pending.insert(
                                provider_id.clone(),
                                crate::ui::views::PendingOAuthFlow {
                                    login_id: lid,
                                    auth_url: resolved_url,
                                    user_code: user_code.clone(),
                                    needs_code: info.needs_code,
                                    instructions: info.instructions.clone(),
                                },
                            );
                            self.show_toast(
                                "Sign-in opened",
                                if let Some(code) = user_code {
                                    format!("Enter verification code {code} in your browser (copied to clipboard and shown in Settings).")
                                } else if relayed_browser_open {
                                    format!("Finish signing in to {provider_id} in your browser — Pikpam will relay the callback to your Cloud server automatically.")
                                } else if info.needs_code {
                                    format!("Finish signing in to {provider_id} in your browser, then paste the code or callback URL in Settings.")
                                } else {
                                    format!("Finish signing in to {provider_id} in your browser — Settings will update automatically.")
                                },
                                false,
                            );
                            if let Some(c) = self.gitu_client.clone() {
                                let tx = self.tx.clone();
                                let ctx = self.egui_ctx.clone();
                                let watch_pid = provider_id.clone();
                                self.rt.spawn(async move {
                                    for _ in 0..45 {
                                        tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                                        if let Ok(cat) = c.models_catalog(true).await {
                                            let done = cat.providers.iter().any(|p| p.id == watch_pid && p.signed_in);
                                            let _ = tx.send(AppEvent::ModelsLoaded(Ok(cat)));
                                            ctx.request_repaint();
                                            if done {
                                                break;
                                            }
                                        }
                                    }
                                });
                            }
                        }
                    }
                    Err(e) => self.show_toast("Sign-in failed", e, true),
                },
                AppEvent::ProviderOAuthCodeSubmitted { provider_id, result } => match result {
                    Ok(_) => {
                        self.secondary_state.provider_oauth_pending.remove(&provider_id);
                        self.show_toast("Provider connected", format!("Signed in to {provider_id}. Refreshing models…"), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Code submission failed", e, true),
                },
                AppEvent::ProviderDisconnected { provider_id, result } => match result {
                    Ok(()) => {
                        self.secondary_state.provider_oauth_pending.remove(&provider_id);
                        self.show_toast("Provider disconnected", format!("Signed out of {provider_id}."), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Disconnect failed", e, true),
                },
                AppEvent::ProviderCliInstalled { provider_id, result } => {
                    self.secondary_state.provider_cli_installing.remove(&provider_id);
                    match result {
                        Ok(res) if res.ok && res.installed => {
                            let msg = if res.output.trim().is_empty() {
                                format!("{provider_id} CLI installed and attached.")
                            } else {
                                res.output
                            };
                            self.show_toast("CLI attached", msg, false);
                            if let Some(c) = self.gitu_client.clone() {
                                let tx = self.tx.clone();
                                let ctx = self.egui_ctx.clone();
                                self.rt.spawn(async move {
                                    let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                    ctx.request_repaint();
                                });
                            }
                        }
                        Ok(res) => {
                            self.show_toast(
                                "CLI install incomplete",
                                res.error.unwrap_or_else(|| res.output),
                                true,
                            );
                        }
                        Err(e) => self.show_toast("CLI install failed", e, true),
                    }
                }
                AppEvent::CustomProviderSaved(result) => match result {
                    Ok(prof) => {
                        self.show_toast("Custom provider saved", format!("{} ({}) ready.", prof.label, prof.default_model), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Custom provider error", e, true),
                },
                AppEvent::CustomProviderDeleted(result) => match result {
                    Ok(id) => {
                        self.show_toast("Provider deleted", format!("Removed {id}."), false);
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx = self.egui_ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx.request_repaint();
                            });
                        }
                    }
                    Err(e) => self.show_toast("Delete provider failed", e, true),
                },
                AppEvent::CustomProviderTested { id, result } => match result {
                    Ok(msg) => self.show_toast("Provider test passed", format!("{id}: {msg}"), false),
                    Err(e) => self.show_toast("Provider test failed", format!("{id}: {e}"), true),
                },
                AppEvent::SpecialistsLoaded(Ok(list)) => self.specialists = list,
                AppEvent::SpecialistSaved(result) => match result {
                    Ok(sp) => {
                        if let Some(existing) = self.specialists.iter_mut().find(|x| x.id == sp.id) {
                            *existing = sp.clone();
                        } else {
                            self.specialists.push(sp.clone());
                        }
                        self.show_toast("Specialist saved", format!("@{} configuration saved.", sp.name), false);
                    }
                    Err(e) => self.show_toast("Save specialist failed", e, true),
                },
                AppEvent::SpecialistDeleted(result) => match result {
                    Ok(id) => {
                        self.specialists.retain(|x| x.id != id);
                        if self.coding_state.selected_specialist.as_deref() == Some(id.as_str()) {
                            self.coding_state.selected_specialist = None;
                        }
                        self.show_toast("Specialist removed", format!("Removed @{id}."), false);
                    }
                    Err(e) => self.show_toast("Delete specialist failed", e, true),
                },
                AppEvent::ModelSelectionSaved(Ok((prov, model))) => {
                    if let Some(cat) = self.models_catalog.as_mut() {
                        cat.provider = Some(prov.clone());
                        cat.model = Some(model.clone());
                        cat.selection = Some(crate::models::ModelSelection {
                            provider: Some(prov),
                            model: Some(model.clone()),
                            project_path: cat
                                .selection
                                .as_ref()
                                .and_then(|s| s.project_path.clone()),
                        });
                    }
                    self.show_toast("Model updated", format!("Now using {model}."), false);
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(false).await));
                            ctx.request_repaint();
                        });
                    }
                }
                AppEvent::ModelSelectionSaved(Err(e)) => {
                    self.show_toast("Model update failed", e, true);
                }
                AppEvent::SchedulesLoaded(Ok(resp)) => {
                    self.schedules_tz = resp.timezone.clone();
                    self.schedules_items = resp.items.clone();
                    let default_model = self
                        .models_catalog
                        .as_ref()
                        .and_then(|m| m.effective_model())
                        .unwrap_or_else(|| "Default model".into());
                    crate::workflow_runner::merge_schedules_into_workflows(
                        &mut self.prefs.saved_workflows,
                        &resp.items,
                        &default_model,
                    );
                    let _ = save_prefs(&self.prefs);
                }
                AppEvent::WorkflowScheduleSynced {
                    workflow_id,
                    source,
                    source_id,
                    schedules,
                    message,
                } => {
                    if let Some(wf) = self.prefs.saved_workflows.iter_mut().find(|w| w.id == workflow_id) {
                        wf.source = Some(source);
                        wf.source_id = Some(source_id);
                    }
                    self.schedules_tz = schedules.timezone.clone();
                    self.schedules_items = schedules.items.clone();
                    let default_model = self
                        .models_catalog
                        .as_ref()
                        .and_then(|m| m.effective_model())
                        .unwrap_or_else(|| "Default model".into());
                    crate::workflow_runner::merge_schedules_into_workflows(
                        &mut self.prefs.saved_workflows,
                        &schedules.items,
                        &default_model,
                    );
                    let _ = save_prefs(&self.prefs);
                    self.show_toast("Workflow schedule synced", message, false);
                }
                AppEvent::WorkflowNodeUpdate { run_id, workflow_id: _, step } => {
                    if self.workflow_state.active_run_id.as_deref() == Some(run_id.as_str()) {
                        self.workflow_state
                            .node_statuses
                            .insert(step.node_id.clone(), step.clone());
                        if let Some(existing) = self
                            .workflow_state
                            .run_logs
                            .iter_mut()
                            .rev()
                            .find(|entry| entry.node_id == step.node_id && entry.state == crate::models::WorkflowNodeRunState::Running)
                        {
                            *existing = step;
                        } else {
                            self.workflow_state.run_logs.push(step);
                        }
                    }
                }
                AppEvent::WorkflowOutputNotification { title, body } => {
                    let preview: String = if body.chars().count() > 220 {
                        format!("{}…", body.chars().take(219).collect::<String>())
                    } else {
                        body
                    };
                    self.show_toast(title, preview, false);
                }
                AppEvent::WorkflowRunFinished { run_id, workflow_id: _, ok, summary } => {
                    if self.workflow_state.active_run_id.as_deref() == Some(run_id.as_str()) {
                        self.workflow_state.running_workflow_id = None;
                        self.workflow_run_cancel = None;
                        self.workflow_state.last_run_summary = Some((ok, summary.clone()));
                    }
                    self.show_toast(if ok { "Workflow finished" } else { "Workflow error" }, summary, !ok);
                }
                AppEvent::WorkflowTriggersLoaded(Ok(resp)) => {
                    self.workflow_triggers = resp.triggers;
                    let mut changed = false;
                    for trig in &self.workflow_triggers {
                        if let Some(wf) = self.prefs.saved_workflows.iter_mut().find(|w| w.id == trig.workflow_id) {
                            wf.enabled = trig.enabled;
                            if let Some(node) = wf.nodes.iter_mut().find(|n| n.kind == crate::models::WorkflowNodeKind::Trigger) {
                                if let Some(u) = trig.webhook_url.as_deref().filter(|s| !s.is_empty()) {
                                    if node.trigger_webhook_url != u {
                                        node.trigger_webhook_url = u.to_string();
                                        changed = true;
                                    }
                                }
                                if let Some(tok) = trig.webhook_token.as_deref().filter(|s| !s.is_empty()) {
                                    if node.trigger_webhook_token != tok {
                                        node.trigger_webhook_token = tok.to_string();
                                        changed = true;
                                    }
                                }
                            }
                        }
                    }
                    if changed {
                        let _ = save_prefs(&self.prefs);
                    }
                }
                AppEvent::WorkflowTriggerSynced {
                    workflow_id,
                    trigger,
                    triggers,
                    message,
                } => {
                    self.workflow_triggers = triggers;
                    if let Some(wf) = self.prefs.saved_workflows.iter_mut().find(|w| w.id == workflow_id) {
                        wf.enabled = trigger.enabled;
                        if let Some(node) = wf.nodes.iter_mut().find(|n| n.kind == crate::models::WorkflowNodeKind::Trigger) {
                            if let Some(u) = trigger.webhook_url.as_deref() {
                                node.trigger_webhook_url = u.to_string();
                            }
                            if let Some(tok) = trigger.webhook_token.as_deref() {
                                node.trigger_webhook_token = tok.to_string();
                            }
                        }
                    }
                    let _ = save_prefs(&self.prefs);
                    self.show_toast("Workflow trigger", message, false);
                }
                AppEvent::WorkflowTriggerTested { workflow_id: _, result } => match result {
                    Ok(resp) => {
                        if !resp.ok {
                            self.show_toast(
                                "Trigger test failed",
                                resp.error.unwrap_or_else(|| "Trigger test returned an error.".into()),
                                true,
                            );
                        } else if let Some(ev) = resp.event {
                            self.show_toast("Trigger fired", ev.summary, false);
                        }
                    }
                    Err(e) => {
                        self.show_toast("Trigger test failed", e, true);
                    }
                },
                AppEvent::WorkflowTriggerFired(evt) => {
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx_c = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::WorkflowTriggersLoaded(c.workflow_triggers().await));
                            ctx_c.request_repaint();
                        });
                    }
                    if let Some(wf_idx) = self
                        .prefs
                        .saved_workflows
                        .iter()
                        .position(|w| w.id == evt.workflow_id)
                    {
                        let start_node_id = self.prefs.saved_workflows[wf_idx]
                            .nodes
                            .iter()
                            .find(|n| n.kind == crate::models::WorkflowNodeKind::Trigger)
                            .map(|n| n.id.clone());
                        self.show_toast(
                            format!("Workflow triggered: {}", evt.source_label),
                            evt.summary.clone(),
                            false,
                        );
                        if self.workflow_state.running_workflow_id.is_none() {
                            self.start_workflow_execution_with_seed(
                                wf_idx,
                                start_node_id,
                                false,
                                Some(evt.payload_text),
                            );
                        }
                    }
                }
                AppEvent::ScheduleActionResult { message, ok } => {
                    if self.pending_schedule_create {
                        self.pending_schedule_create = false;
                        if !ok {
                            // Keep the New Schedule form open so the user can fix the input.
                            self.calendar_state.create_open = true;
                        }
                        self.show_toast(if ok { "Schedule" } else { "Schedule error" }, message, !ok);
                    } else {
                        self.show_toast(if ok { "Workflow" } else { "Workflow error" }, message, !ok);
                    }
                }
                AppEvent::InboxStateLoaded(Ok(st)) => {
                    if self.secondary_state.selected_inbox_room_id.is_none() {
                        if let Some(first) = st.rooms.first().map(|r| r.id.clone()) {
                            self.secondary_state.selected_inbox_room_id = Some(first.clone());
                            self.load_inbox_messages(first);
                        }
                    }
                    self.inbox_state = Some(st);
                    self.prefetch_custom_avatars();
                }
                AppEvent::InboxMessagesLoaded { room_id, result: Ok(resp) } => {
                    self.inbox_messages.insert(room_id.clone(), resp.messages);
                    if let Some(st) = self.inbox_state.as_mut() {
                        if let Some(room) = st.rooms.iter_mut().find(|r| r.id == room_id) {
                            room.active_agent_turn_ids = resp.active_agent_turn_ids;
                            room.active_agents = resp.active_agents;
                            room.typing = resp.typing;
                            room.watching = resp.watching;
                        }
                    }
                }
                AppEvent::InboxMessageUpdated { room_id, message } => {
                    if let Some(list) = self.inbox_messages.get_mut(&room_id) {
                        if let Some(slot) = list.iter_mut().find(|m| m.id == message.id) {
                            *slot = message;
                        }
                    }
                }
                AppEvent::InboxWorkspaceLoaded { room_id, result: Ok(ws) } => {
                    self.inbox_workspaces.insert(room_id, ws);
                }
                AppEvent::InboxFilesLoaded { room_id, result } => {
                    if self.secondary_state.selected_inbox_room_id.as_deref() == Some(room_id.as_str()) {
                        self.secondary_state.inbox_ui.files_loading = false;
                        match result {
                            Ok(list) => {
                                self.secondary_state.inbox_ui.files_dir = list.path;
                                self.secondary_state.inbox_ui.files_entries = list.entries;
                                self.secondary_state.inbox_ui.files_error = None;
                            }
                            Err(e) => {
                                self.secondary_state.inbox_ui.files_error = Some(e);
                            }
                        }
                    }
                }
                AppEvent::InboxFileLoaded { room_id, result } => {
                    if self.secondary_state.selected_inbox_room_id.as_deref() == Some(room_id.as_str()) {
                        self.secondary_state.inbox_ui.files_loading = false;
                        match result {
                            Ok(file) => {
                                self.secondary_state.inbox_ui.selected_file = Some(file);
                                self.secondary_state.inbox_ui.files_error = None;
                            }
                            Err(e) => {
                                self.secondary_state.inbox_ui.files_error = Some(e);
                            }
                        }
                    }
                }
                AppEvent::InboxRoomCreated(Ok(room)) => {
                    let rid = room.id.clone();
                    if let Some(st) = self.inbox_state.as_mut() {
                        st.rooms.insert(0, room);
                    }
                    self.secondary_state.selected_inbox_room_id = Some(rid.clone());
                    self.load_inbox_messages(rid);
                }
                AppEvent::InboxRoomCreated(Err(e)) => {
                    self.show_toast("Create room failed", e, true);
                }
                AppEvent::InboxRoomDeleted { room_id, result } => match result {
                    Ok(()) => {
                        if let Some(st) = self.inbox_state.as_mut() {
                            st.rooms.retain(|r| r.id != room_id);
                        }
                        self.inbox_messages.remove(&room_id);
                        self.inbox_workspaces.remove(&room_id);
                        if self.secondary_state.selected_inbox_room_id.as_deref() == Some(room_id.as_str()) {
                            self.secondary_state.selected_inbox_room_id = self
                                .inbox_state
                                .as_ref()
                                .and_then(|s| s.rooms.first().map(|r| r.id.clone()));
                            if let Some(next_rid) = self.secondary_state.selected_inbox_room_id.clone() {
                                self.load_inbox_messages(next_rid);
                            }
                        }
                        self.show_toast("Room deleted", "Shared Inbox room removed.", false);
                    }
                    Err(e) => {
                        self.show_toast("Delete room failed", e, true);
                    }
                },
                AppEvent::InboxActionDone { room_id, message, ok, invite_url } => {
                    if let Some(url) = invite_url.filter(|s| !s.trim().is_empty()) {
                        self.secondary_state.inbox_ui.latest_invite_url = url;
                    }
                    self.show_toast(if ok { "Shared Inbox" } else { "Shared Inbox error" }, message, !ok);
                    if let Some(rid) = room_id {
                        self.load_inbox_messages(rid);
                    }
                }
                AppEvent::InboxEvent { room_id } => {
                    if let Some(c) = self.gitu_client.clone() {
                        let tx = self.tx.clone();
                        let ctx_c = self.egui_ctx.clone();
                        self.rt.spawn(async move {
                            let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                            ctx_c.request_repaint();
                        });
                    }
                    if let Some(rid) = room_id.or_else(|| self.secondary_state.selected_inbox_room_id.clone()) {
                        self.load_inbox_messages(rid);
                    }
                }
                AppEvent::ProjectsLoaded(Ok(list)) => {
                    if self.coding_state.selected_project_path.is_none() && !self.coding_state.without_project {
                        if let Some(first) = list.first() {
                            self.coding_state.selected_project_path = Some(first.path.clone());
                            self.refresh_git_status(first.path.clone());
                        }
                    }
                    self.projects = list;
                }
                AppEvent::FilesLoaded(Ok(listing)) => self.file_listing = Some(listing),
                AppEvent::TagPickerFilesLoaded { root, path, result } => {
                    self.tag_picker
                        .apply_loaded_dir(&root, &path, result.map(|l| l.entries.unwrap_or_default()));
                }
                AppEvent::SkillsLoaded(Ok(list)) => self.skills = list,
                AppEvent::PendingSkillsLoaded(Ok(list)) => self.pending_skills = list,
                AppEvent::LearningLoaded(Ok(l)) => {
                    self.learning = Some(l);
                    self.agent_editor.learning_loaded = false;
                }
                AppEvent::LearningSaved(Ok(l)) => {
                    self.learning = Some(l);
                    self.agent_editor.learning_loaded = false;
                    self.show_toast("Learning updated", "Auto-learning preferences saved on server.", false);
                }
                AppEvent::LearningSaved(Err(e)) => self.show_toast("Learning save failed", e, true),
                AppEvent::ProactivityLoaded(Ok(p)) => {
                    self.proactivity = Some(p);
                    self.agent_editor.proactivity_loaded = false;
                }
                AppEvent::ProactivitySaved(Ok(p)) => {
                    self.proactivity = Some(p);
                    self.agent_editor.proactivity_loaded = false;
                    self.show_toast("Proactivity updated", "Proactivity preferences saved on server.", false);
                }
                AppEvent::ProactivitySaved(Err(e)) => self.show_toast("Proactivity save failed", e, true),
                AppEvent::MissionCreated(Ok(goal)) => {
                    self.show_toast("Mission started", format!("Running autonomous mission: {goal}"), false);
                }
                AppEvent::MissionCreated(Err(e)) => self.show_toast("Mission failed", e, true),
                AppEvent::MissionActionResult { label, result } => match result {
                    Ok(()) => self.show_toast("Mission", label, false),
                    Err(e) => self.show_toast("Mission action failed", e, true),
                },
                AppEvent::ConnectedAppsLoaded(Ok(apps)) => {
                    self.app_logos.remember_service_logos(&apps.services);
                    self.secondary_state.connections.loading_more = false;
                    self.connected_apps = Some(apps);
                }
                AppEvent::ConnectedAppsPageLoaded { append, result } => {
                    self.secondary_state.connections.loading_more = false;
                    match result {
                        Ok(apps) => {
                            self.app_logos.remember_service_logos(&apps.services);
                            if append {
                                if let Some(existing) = self.connected_apps.as_mut() {
                                    for svc in apps.services {
                                        if !existing.services.iter().any(|s| s.slug.eq_ignore_ascii_case(&svc.slug)) {
                                            existing.services.push(svc);
                                        }
                                    }
                                    existing.cursor = apps.cursor;
                                    existing.accounts = apps.accounts;
                                    existing.available_accounts = apps.available_accounts;
                                    existing.app_permissions = apps.app_permissions;
                                    existing.mail = apps.mail;
                                } else {
                                    self.connected_apps = Some(apps);
                                }
                            } else {
                                self.connected_apps = Some(apps);
                            }
                        }
                        Err(e) => self.show_toast("Connections", e, true),
                    }
                }
                AppEvent::AppConnectUrl(Ok(Some(url))) => open_url(&url),
                AppEvent::OpenExternalUrl(url) => {
                    open_url(&url);
                    self.show_toast("Local server", "Opened the local server download in your browser.", false);
                }
                AppEvent::AppConnectUrl(Err(e)) => self.show_toast("Connection failed", e, true),
                AppEvent::CustomConnectionsLoaded(Ok(list)) => self.custom_connections = list,
                AppEvent::CustomConnectionSaved { result, run_test } => {
                    match result {
                        Ok(profile) => {
                            let id = profile.id.clone();
                            let modal = &mut self.secondary_state.connections.custom_modal;
                            modal.saving = false;
                            modal.editing_id = Some(id.clone());
                            modal.editing_profile = Some(profile);
                            modal.token.clear();
                            if run_test {
                                modal.testing = true;
                                modal.status_is_error = false;
                                modal.status_text = Some("Checking access to the service…".to_string());
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx = self.egui_ctx.clone();
                                    self.rt.spawn(async move {
                                        let test_res = c.test_custom_connection(&id).await;
                                        let list_res = c.list_custom_connections().await.map(|r| r.connections);
                                        let _ = tx.send(AppEvent::CustomConnectionsLoaded(list_res));
                                        let _ = tx.send(AppEvent::CustomConnectionTested { id, result: test_res });
                                        ctx.request_repaint();
                                    });
                                }
                            } else {
                                modal.open = false;
                                self.show_toast("Connection saved", "Your custom connection has been saved.", false);
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx = self.egui_ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::CustomConnectionsLoaded(c.list_custom_connections().await.map(|r| r.connections)));
                                        ctx.request_repaint();
                                    });
                                }
                            }
                        }
                        Err(e) => {
                            let modal = &mut self.secondary_state.connections.custom_modal;
                            modal.saving = false;
                            modal.testing = false;
                            modal.status_is_error = true;
                            modal.status_text = Some(e);
                        }
                    }
                }
                AppEvent::CustomConnectionTested { id, result } => {
                    self.secondary_state.connections.testing_conn_ids.remove(&id);
                    let in_modal = self.secondary_state.connections.custom_modal.open
                        && self.secondary_state.connections.custom_modal.editing_id.as_deref() == Some(id.as_str());
                    match result {
                        Ok(msg) => {
                            if in_modal {
                                self.secondary_state.connections.custom_modal.open = false;
                                self.secondary_state.connections.custom_modal.testing = false;
                                self.secondary_state.connections.custom_modal.saved_awaiting_retry = false;
                                self.show_toast("Connection saved and checked", msg, false);
                            } else {
                                self.show_toast("Connection validated", msg, false);
                            }
                        }
                        Err(e) => {
                            if in_modal {
                                let modal = &mut self.secondary_state.connections.custom_modal;
                                modal.testing = false;
                                modal.saved_awaiting_retry = true;
                                modal.status_is_error = true;
                                modal.status_text = Some(e);
                            } else {
                                self.show_toast("Connection test failed", e, true);
                            }
                        }
                    }
                }
                AppEvent::CustomConnectionDeleted { result, .. } => {
                    self.secondary_state.connections.deleting_conn = None;
                    match result {
                        Ok(()) => self.show_toast("Connection removed", "Custom API connection deleted.", false),
                        Err(e) => self.show_toast("Remove failed", e, true),
                    }
                }
                AppEvent::McpLoaded(Ok(m)) => self.mcp = Some(m),
                AppEvent::TeamProfileLoaded(Ok(p)) => {
                    self.secondary_state.profile_loaded = false;
                    self.team_profile = Some(p);
                }
                AppEvent::CodingPermissionsLoaded(Ok(cp)) => self.coding_perms = Some(cp),
                AppEvent::ChiefSettingsLoaded(Ok(cs)) => self.chief_settings = Some(cs),
                AppEvent::ChiefDecisionsLoaded(Ok(cd)) => self.chief_decisions = cd,
                AppEvent::VaultLoaded(Ok(v)) => self.vault = Some(v),
                AppEvent::VaultItemRevealed { id, result } => {
                    let ed = &mut self.secondary_state.vault.editor;
                    if ed.open && ed.editing_meta.as_ref().is_some_and(|m| m.id == id) {
                        match result {
                            Ok(full) => ed.apply_revealed(&full),
                            Err(e) => {
                                ed.revealing = false;
                                ed.form_error = Some(e);
                            }
                        }
                    }
                }
                AppEvent::VaultItemSaved { result } => {
                    let ed = &mut self.secondary_state.vault.editor;
                    ed.saving = false;
                    match result {
                        Ok(msg) => {
                            ed.open = false;
                            ed.form_error = None;
                            self.show_toast("Personal Vault", msg, false);
                        }
                        Err(e) => {
                            ed.form_error = Some(e);
                        }
                    }
                }
                AppEvent::VaultItemDeleted { result } => {
                    self.secondary_state.vault.deleting_busy = false;
                    self.secondary_state.vault.deleting_item = None;
                    match result {
                        Ok(msg) => self.show_toast("Personal Vault", msg, false),
                        Err(e) => self.show_toast("Delete failed", e, true),
                    }
                }
                AppEvent::LocalLinkStatusLoaded(Ok(ll)) => self.local_link = Some(ll),
                AppEvent::LocalLinkPairCode(Ok(pc)) => self.pair_code = Some(pc),
                AppEvent::LocalLinkActionDone { message, ok } => {
                    self.show_toast(if ok { "Local Link" } else { "Local Link error" }, message, !ok);
                }
                AppEvent::LocalServerProgress(progress) => {
                    self.show_progress_toast(&progress);
                    self.server_download = Some(progress);
                }
                AppEvent::AppUpdateProgress(progress) => {
                    if matches!(progress.stage.as_str(), "downloading" | "verifying") {
                        self.show_app_update_progress_toast(&progress);
                    }
                    self.app_update_progress = Some(progress);
                }
                AppEvent::AppUpdateChecked(result) => {
                    self.app_update_checking = false;
                    let silent = self.app_update_silent;
                    self.app_update_silent = false;
                    match result {
                        Ok(crate::app_updater::AppUpdateCheckOutcome::Ready(ready)) => {
                            let ver = ready.version.clone();
                            let pkg_kind = ready.kind.display_label();
                            self.app_update_ready = Some(ready);
                            self.app_update_prompt_open = true;
                            self.show_toast_with_action(
                                format!("Pikpam v{ver} ready"),
                                format!("Downloaded ({pkg_kind}). Install and restart now?"),
                                "Update & Restart",
                                PendingToastAction::InstallAppUpdate,
                                false,
                            );
                        }
                        Ok(crate::app_updater::AppUpdateCheckOutcome::UpToDate { latest_version, .. }) => {
                            self.app_update_progress = None;
                            if !silent {
                                self.show_toast(
                                    "Pikpam is up to date",
                                    format!("You are running the latest version (v{latest_version})."),
                                    false,
                                );
                            }
                        }
                        Err(e) => {
                            if !silent {
                                self.app_update_progress = Some(crate::app_updater::AppUpdateProgress {
                                    stage: "error".into(),
                                    version: None,
                                    percent: None,
                                    received_bytes: 0,
                                    total_bytes: 0,
                                    message: e.clone(),
                                });
                                self.show_toast("App update check failed", e, true);
                            } else {
                                self.app_update_progress = None;
                            }
                        }
                    }
                }
                AppEvent::AppUpdateApplyResult(result) => match result {
                    Ok(()) => {
                        self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                        std::process::exit(0);
                    }
                    Err(e) => {
                        self.app_update_applying = false;
                        self.show_toast("Update install failed", e, true);
                    }
                },
                AppEvent::LocalServerUpdateChecked(result) => {
                    self.server_update_checking = false;
                    let silent = self.silent_update_check;
                    self.silent_update_check = false;
                    match result {
                        Ok(info) => {
                            if info.update_available {
                                let size_suffix = if info.archive_size > 0 {
                                    format!(" ({})", crate::local_server::format_bytes(info.archive_size))
                                } else {
                                    String::new()
                                };
                                let msg = match info.installed_version.as_deref() {
                                    Some(cur) => format!("v{cur} → v{}{size_suffix} is available on GitHub.", info.latest_version),
                                    None => format!("v{}{size_suffix} is ready to install from GitHub.", info.latest_version),
                                };
                                self.show_toast_with_action(
                                    "Server update available",
                                    msg,
                                    "Update server",
                                    PendingToastAction::UpdateLocalServer,
                                    false,
                                );
                            } else if !silent {
                                self.show_toast(
                                    "Local server up to date",
                                    format!("You are running the latest version (v{}).", info.latest_version),
                                    false,
                                );
                            }
                            self.server_update_info = Some(info);
                        }
                        Err(e) => {
                            if !silent {
                                self.show_toast("Update check failed", e, true);
                            }
                        }
                    }
                }
                AppEvent::LocalServerReady(Ok(url)) => {
                    self.server_download_busy = false;
                    if let Some(manifest) = crate::local_server::installed_server() {
                        self.server_update_info = Some(crate::local_server::LocalServerUpdateInfo {
                            installed_version: Some(manifest.version.clone()),
                            latest_version: manifest.version.clone(),
                            update_available: false,
                            archive_size: 0,
                            release_url: "https://github.com/cmgzone/agent-gitu/releases/latest".to_string(),
                        });
                        self.show_toast(
                            "Local server running",
                            format!("v{} ready at {url}", manifest.version),
                            false,
                        );
                    } else {
                        self.show_toast("Local server running", format!("Server ready at {url}"), false);
                    }
                    self.connect_local_server(url, String::new(), String::new(), String::new());
                }
                AppEvent::LocalServerReady(Err(e)) => {
                    self.server_download_busy = false;
                    self.local_watchdog_in_flight = false;
                    self.server_download = Some(crate::local_server::ServerDownloadProgress {
                        stage: "error".into(),
                        version: self.server_download.as_ref().and_then(|p| p.version.clone()),
                        percent: None,
                        received_bytes: 0,
                        total_bytes: 0,
                        message: e.clone(),
                    });
                    self.show_toast("Local server failed", e, true);
                }
                AppEvent::LocalServerWatchdog { restarted_url, woke_from_sleep } => {
                    self.local_watchdog_in_flight = false;
                    if let Some(url) = restarted_url {
                        self.session.server_url = url.clone();
                        let client = GituApiClient::new(&url);
                        if let Some(k) = self.session.access_key.as_deref() {
                            client.set_access_key(k);
                        }
                        client.restore_cookie_header(self.session.session_cookie.as_deref());
                        if !self.session.pikpam_token.is_empty() {
                            client.set_pikpam_token(&self.session.pikpam_token);
                        }
                        self.connected = true;
                        self.start_workspace_sync(client);
                        self.show_toast(
                            "Reconnected",
                            "Local server recovered automatically — resuming unfinished tasks.",
                            false,
                        );
                    } else if woke_from_sleep {
                        if let Some(client) = self.gitu_client.clone() {
                            self.start_workspace_sync(client);
                        }
                    }
                }
                AppEvent::HostDesktopSettingsLoaded(Ok(hd)) => self.host_desktop = Some(hd),
                AppEvent::UsageLoaded(Ok(u)) => self.usage = Some(u),
                AppEvent::MailAccountsLoaded(Ok(resp)) => {
                    self.mail_state.error = None;
                    let had_acc = self.mail_state.selected_account_id.clone();
                    self.mail_accounts = resp.accounts;
                    let target = had_acc
                        .filter(|id| self.mail_accounts.iter().any(|a| &a.id == id))
                        .or_else(|| self.mail_accounts.first().map(|a| a.id.clone()));
                    self.mail_state.selected_account_id = target.clone();
                    if let Some(aid) = target {
                        self.fetch_mail_folders(aid.clone());
                        self.fetch_mail_messages(
                            aid,
                            self.mail_state.selected_folder.clone(),
                            self.mail_state.unread_only,
                            self.mail_state.search_query.clone(),
                        );
                    }
                }
                AppEvent::MailAccountsLoaded(Err(e)) => {
                    self.mail_state.error = Some(e);
                }
                AppEvent::MailFoldersLoaded(Ok(resp)) => {
                    self.mail_folders = resp.folders;
                }
                AppEvent::MailMessagesLoaded(Ok(resp)) => {
                    self.mail_state.loading_messages = false;
                    self.mail_state.error = None;
                    self.mail_messages = resp.messages;
                }
                AppEvent::MailMessagesLoaded(Err(e)) => {
                    self.mail_state.loading_messages = false;
                    self.mail_state.error = Some(e);
                }
                AppEvent::MailDetailLoaded(Ok(d)) => {
                    self.mail_state.loading_detail = false;
                    self.mail_detail = Some(d);
                }
                AppEvent::MailDetailLoaded(Err(e)) => {
                    self.mail_state.loading_detail = false;
                    self.mail_state.error = Some(e);
                }
                AppEvent::MailSendResult(Ok(res)) => {
                    self.mail_state.sending = false;
                    if res.sent == Some(false) {
                        self.show_toast("Mail rejected", res.warning.unwrap_or_else(|| "Server rejected the message.".into()), true);
                    } else {
                        self.mail_state.reply_text.clear();
                        self.mail_state.reply_cc.clear();
                        self.mail_state.compose_to.clear();
                        self.mail_state.compose_cc.clear();
                        self.mail_state.compose_subject.clear();
                        self.mail_state.compose_body.clear();
                        self.show_toast("Email sent", res.warning.unwrap_or_else(|| "Your message was delivered.".into()), false);
                        if let Some(aid) = self.mail_state.selected_account_id.clone() {
                            self.fetch_mail_messages(
                                aid,
                                self.mail_state.selected_folder.clone(),
                                self.mail_state.unread_only,
                                self.mail_state.search_query.clone(),
                            );
                        }
                    }
                }
                AppEvent::MailSendResult(Err(e)) => {
                    self.mail_state.sending = false;
                    self.show_toast("Send failed", e, true);
                }
                AppEvent::MailDetectResult(res) => {
                    self.mail_state.connect_detecting = false;
                    match res {
                        Ok(v) => {
                            let found = v.get("found").and_then(|x| x.as_bool()).unwrap_or(false);
                            if let Some(prov) = v.get("provider").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                                self.mail_state.connect_provider = prov.to_string();
                            }
                            if let Some(note) = v.get("note").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                                self.mail_state.connect_note = Some(note.to_string());
                            } else if !found {
                                self.mail_state.connect_note = Some(
                                    "Could not auto-detect settings for this domain. Enter your IMAP & SMTP host details below.".into(),
                                );
                            }
                            if let Some(user) = v.get("username").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                                if !user.eq_ignore_ascii_case(self.mail_state.connect_address.trim()) {
                                    self.mail_state.connect_username = user.to_string();
                                }
                            }
                            if let Some(imap) = v.get("imap") {
                                if let Some(h) = imap.get("host").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                                    self.mail_state.connect_imap_host = h.to_string();
                                }
                                if let Some(p) = imap.get("port").and_then(|x| x.as_u64()) {
                                    self.mail_state.connect_imap_port = p.to_string();
                                }
                                if let Some(sec) = imap.get("secure").and_then(|x| x.as_bool()) {
                                    self.mail_state.connect_imap_secure = sec;
                                }
                            }
                            if let Some(smtp) = v.get("smtp") {
                                if let Some(h) = smtp.get("host").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                                    self.mail_state.connect_smtp_host = h.to_string();
                                }
                                if let Some(p) = smtp.get("port").and_then(|x| x.as_u64()) {
                                    self.mail_state.connect_smtp_port = p.to_string();
                                }
                                if let Some(sec) = smtp.get("secure").and_then(|x| x.as_bool()) {
                                    self.mail_state.connect_smtp_secure = sec;
                                }
                            }
                            if !found {
                                self.mail_state.connect_advanced_open = true;
                            }
                            self.mail_state.connect_error = None;
                        }
                        Err(e) => {
                            self.mail_state.connect_error = Some(e);
                        }
                    }
                }
                AppEvent::MailConnectResult(res) => {
                    self.mail_state.connect_submitting = false;
                    match res {
                        Ok(v) => {
                            self.mail_state.connect_open = false;
                            self.mail_state.connect_password.clear();
                            self.mail_state.connect_error = None;
                            let assigned_agent = self.mail_state.connect_agent_id.clone();
                            let from_chat_req = self.mail_state.connect_pending_request_id.take();
                            if let Some(aid) = v.get("account").and_then(|a| a.get("id")).and_then(|x| x.as_str()) {
                                self.mail_state.selected_account_id = Some(aid.to_string());
                            }
                            let msg = v
                                .get("warning")
                                .and_then(|x| x.as_str())
                                .filter(|s| !s.is_empty())
                                .map(String::from)
                                .unwrap_or_else(|| "Mailbox connected and verified.".into());
                            self.show_toast("Mailbox connected", msg, false);
                            self.fetch_mail_accounts();
                            if !assigned_agent.is_empty() {
                                // Refreshing connected-apps for this agent also lets the server
                                // auto-resolve any open Connect Mailbox cards and wake the agent.
                                self.refresh_connected_apps_for_agent(assigned_agent);
                            }
                            if from_chat_req.is_some() {
                                self.active_tab = RailTab::Chat;
                            }
                        }
                        Err(e) => {
                            self.mail_state.connect_error = Some(e);
                        }
                    }
                }
                AppEvent::MailCheckResult(result) => {
                    match result {
                        Ok(v) => {
                            let imap_s = v.get("imap").and_then(|x| x.get("state")).and_then(|x| x.as_str()).unwrap_or("ok");
                            let smtp_s = v.get("smtp").and_then(|x| x.get("state")).and_then(|x| x.as_str()).unwrap_or("ok");
                            let is_err = imap_s == "error" || smtp_s == "error";
                            let detail = v
                                .get("imap")
                                .and_then(|x| x.get("error"))
                                .and_then(|x| x.as_str())
                                .or_else(|| v.get("smtp").and_then(|x| x.get("error")).and_then(|x| x.as_str()));
                            let msg = match detail {
                                Some(d) if !d.is_empty() => format!("IMAP: {imap_s} · SMTP: {smtp_s} ({d})"),
                                _ => format!("IMAP: {imap_s} · SMTP: {smtp_s}"),
                            };
                            self.show_toast("Mailbox check", msg, is_err);
                        }
                        Err(e) => {
                            self.show_toast("Mailbox check failed", e, true);
                        }
                    }
                }
                AppEvent::CodingBrowserFrameLoaded { image_bytes, state, error } => {
                    self.coding_state.browser.in_flight = false;
                    if let Some(st) = state {
                        self.apply_coding_browser_state(st);
                    }
                    if let Some(bytes) = image_bytes {
                        if let Ok(decoded) = image::load_from_memory(&bytes) {
                            let rgba = decoded.to_rgba8();
                            let size = [rgba.width() as usize, rgba.height() as usize];
                            let color_img = egui::ColorImage::from_rgba_unmultiplied(size, rgba.as_raw());
                            self.coding_state.browser.frame_size = size;
                            self.coding_state.browser.texture = Some(self.egui_ctx.load_texture(
                                "coding_browser_frame",
                                color_img,
                                egui::TextureOptions::LINEAR,
                            ));
                        }
                        self.coding_state.browser.consecutive_errors = 0;
                        self.coding_state.browser.last_error = None;
                    } else if let Some(err) = error {
                        self.coding_state.browser.consecutive_errors = self.coding_state.browser.consecutive_errors.saturating_add(1);
                        let short: String = err.chars().take(180).collect();
                        self.coding_state.browser.last_error = Some(short);
                    }
                }
                AppEvent::CodingBrowserActionResult { state, error } => {
                    if let Some(st) = state {
                        self.apply_coding_browser_state(st);
                    }
                    if let Some(err) = error {
                        self.show_toast("Browser error", err, true);
                    }
                }
                AppEvent::RunsLoaded(Ok(r)) => {
                    self.runs = r;
                }
                AppEvent::TrayOpen => {
                    self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                    self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
                AppEvent::TrayWorkflows => {
                    self.screen = AppScreen::Workspace;
                    self.active_tab = RailTab::Workflows;
                    self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
                AppEvent::TraySettings => {
                    self.screen = AppScreen::Workspace;
                    self.active_tab = RailTab::Settings;
                    self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
                AppEvent::VoiceConfigLoaded(res) => {
                    match res {
                        Ok(cfg) => {
                            if self.voice_state.cfg_url.is_empty() && !cfg.url.is_empty() {
                                self.voice_state.cfg_url = cfg.url.clone();
                            }
                            self.voice_state.config = Some(cfg);
                        }
                        Err(e) => self.voice_state.error = Some(e),
                    }
                }
                AppEvent::VoiceConfigSaved(res) => {
                    self.voice_state.cfg_saving = false;
                    match res {
                        Ok(cfg) => {
                            self.voice_state.error = None;
                            self.voice_state.cfg_api_key.clear();
                            self.voice_state.cfg_api_secret.clear();
                            self.voice_state.config = Some(cfg);
                            self.show_toast("Voice Settings", "LiveKit configuration saved.", false);
                        }
                        Err(e) => {
                            self.voice_state.error = Some(e.clone());
                            self.show_toast("Voice Settings", e, true);
                        }
                    }
                }
                AppEvent::VoiceCallStarted(res) => {
                    match res {
                        Ok(started) => {
                            let now = self.egui_ctx.input(|i| i.time);
                            self.voice_state.active = true;
                            self.voice_state.call_id = Some(started.call_id.clone());
                            if !started.agent_name.is_empty() {
                                self.voice_state.agent_name = started.agent_name;
                            }
                            self.voice_state.phase = VoicePhase::Listening;
                            self.voice_state.started_at = now;
                            self.voice_state.last_poll_at = now;
                            self.voice_state.error = None;
                            self.voice_state.status_note = Some("Connected. Listening on your microphone...".into());
                            if !self.voice_state.muted {
                                self.spawn_voice_listen_once();
                            }
                        }
                        Err(err) => {
                            self.voice_state.active = false;
                            self.voice_state.phase = VoicePhase::Error;
                            self.voice_state.error = Some(err.clone());
                            self.voice_state.config_modal_open = true;
                            self.fetch_voice_config();
                            self.show_toast("Voice Mode", err, true);
                        }
                    }
                }
                AppEvent::VoiceTurnReplied { call_id, result } => {
                    if self.voice_state.call_id.as_deref() != Some(call_id.as_str()) {
                        continue;
                    }
                    match result {
                        Ok(reply) => {
                            self.voice_state.error = None;
                            self.voice_state.live_caption = reply.text.clone();
                            self.voice_state.push_transcript("agent", &reply.text);
                            if self.voice_state.tts_enabled {
                                self.voice_state.phase = VoicePhase::Speaking;
                                self.speak_voice_text(&reply.text);
                            } else {
                                self.voice_state.phase = VoicePhase::Listening;
                            }
                        }
                        Err(err) => {
                            self.voice_state.phase = VoicePhase::Error;
                            self.voice_state.error = Some(err.clone());
                            self.show_toast("Voice reply failed", err, true);
                        }
                    }
                }
                AppEvent::VoiceUpdatesLoaded { call_id, result } => {
                    if self.voice_state.call_id.as_deref() != Some(call_id.as_str()) {
                        continue;
                    }
                    if let Ok(resp) = result {
                        for item in resp.announcements {
                            if !item.text.trim().is_empty() {
                                self.voice_state.live_caption = item.text.clone();
                                self.voice_state.push_transcript("agent", &item.text);
                                if self.voice_state.tts_enabled {
                                    self.voice_state.phase = VoicePhase::Speaking;
                                    self.speak_voice_text(&item.text);
                                }
                            }
                        }
                    }
                }
                AppEvent::VoiceDictationResult(res) => {
                    self.voice_state.dictation_active = false;
                    match res {
                        Ok(Some(text)) => {
                            if !self.chat_state.composer_text.is_empty()
                                && !self.chat_state.composer_text.ends_with(' ')
                            {
                                self.chat_state.composer_text.push(' ');
                            }
                            self.chat_state.composer_text.push_str(&text);
                        }
                        Ok(None) => {
                            self.show_toast("Dictation", "No speech detected.", false);
                        }
                        Err(err) => {
                            self.show_toast("Dictation unavailable", err, true);
                        }
                    }
                }
                AppEvent::VoiceListenResult { call_id, result } => {
                    self.voice_state.listen_in_flight = false;
                    if self.voice_state.call_id.as_deref() != Some(call_id.as_str())
                        || !self.voice_state.active
                    {
                        continue;
                    }
                    match result {
                        Ok(Some(text)) => {
                            self.voice_state.error = None;
                            self.voice_state.live_caption = text.clone();
                            self.send_voice_utterance(text);
                        }
                        Ok(None) => {
                            if !self.voice_state.muted && self.voice_state.phase == VoicePhase::Listening {
                                self.voice_state.status_note = Some("Ready — click Speak Now or type a turn.".into());
                            }
                        }
                        Err(err) => {
                            self.voice_state.status_note = Some(format!("Mic unavailable: {err}"));
                        }
                    }
                }
                AppEvent::VoiceCallEnded { call_id } => {
                    if self.voice_state.call_id.as_deref() == Some(call_id.as_str()) {
                        self.stop_tts();
                        self.voice_state.reset_call();
                    }
                }
                AppEvent::PikflyGlobalHotkeyTalk => {
                    if self.prefs.pikfly_enabled {
                        self.stop_tts();
                        self.start_pikfly_voice(false);
                    }
                }
                AppEvent::PikflyGlobalHotkeyStop => {
                    if self.prefs.pikfly_enabled {
                        self.pikfly.stop_all("Stopped globally via Esc × 2.");
                        self.stop_tts();
                    }
                }
                AppEvent::PikflyLiveFrameTick { changed, active_window, geo } => {
                    self.pikfly.live_frame_in_flight = false;
                    self.pikfly.last_geo = geo;
                    if changed {
                        self.pikfly.live_frames_changed += 1;
                        if self.pikfly.phase == crate::pikfly::PikflyPhase::Idle && !active_window.is_empty() {
                            self.pikfly.status_line = format!("Live · watching {active_window}");
                        }
                    }
                }
                AppEvent::PikflyVoiceResult { generation, from_live, result } => {
                    self.pikfly.live_listen_in_flight = false;
                    if generation != self.pikfly.generation {
                        continue;
                    }
                    match result {
                        Ok(Some(text)) => {
                            if crate::pikfly::is_voice_stop_phrase(&text) {
                                self.pikfly.stop_all("Stopped by your voice command.");
                                self.stop_tts();
                                continue;
                            }
                            self.pikfly.status_line = format!("Heard: \"{text}\"");
                            self.submit_pikfly_prompt(text);
                        }
                        Ok(None) => {
                            if self.pikfly.phase == crate::pikfly::PikflyPhase::Listening {
                                self.pikfly.phase = crate::pikfly::PikflyPhase::Idle;
                            }
                            if !from_live {
                                self.pikfly.status_line = "No speech detected — try again or type.".into();
                            }
                        }
                        Err(err) => {
                            if from_live {
                                self.prefs.pikfly_live_mode = false;
                                let _ = save_prefs(&self.prefs);
                            }
                            self.pikfly.phase = crate::pikfly::PikflyPhase::Error;
                            self.pikfly.status_line = format!("Mic unavailable: {err}");
                        }
                    }
                }
                AppEvent::PikflyStreamedLine { generation, geo, observe_ms, first_token_ms, line } => {
                    if generation != self.pikfly.generation {
                        continue;
                    }
                    self.pikfly.last_geo = geo;
                    self.pikfly.last_observe_ms = observe_ms;
                    self.pikfly.last_inference_ms = first_token_ms;
                    let cmds = crate::pikfly::parse_planned_commands(&[line]);
                    if !cmds.is_empty() {
                        let idle_exec = !matches!(
                            self.pikfly.phase,
                            crate::pikfly::PikflyPhase::Working | crate::pikfly::PikflyPhase::Confirm
                        );
                        self.pikfly.queue.extend(cmds);
                        if idle_exec {
                            self.advance_pikfly_queue();
                        }
                    }
                }
                AppEvent::PikflyPlanResult { generation, geo, observe_ms, latency_ms, streamed_count, result } => {
                    if generation != self.pikfly.generation {
                        continue;
                    }
                    self.pikfly.plan_streaming = false;
                    self.pikfly.last_geo = geo;
                    self.pikfly.last_observe_ms = observe_ms;
                    self.pikfly.last_inference_ms = latency_ms;
                    match result {
                        Ok(lines) => {
                            if streamed_count == 0 {
                                let cmds = crate::pikfly::parse_planned_commands(&lines);
                                if cmds.is_empty() {
                                    self.pikfly.phase = crate::pikfly::PikflyPhase::Done;
                                    self.pikfly.status_line = "Planner returned no actions.".into();
                                    self.pikfly.push_step("No actions needed".into(), lines.join(" "), "done", latency_ms);
                                } else {
                                    self.pikfly.status_line = format!("Planned {} step(s) in {latency_ms}ms", cmds.len());
                                    self.pikfly.queue.extend(cmds);
                                    self.advance_pikfly_queue();
                                }
                            } else if self.pikfly.queue.is_empty()
                                && self.pikfly.pending_confirm.is_none()
                                && self.pikfly.phase != crate::pikfly::PikflyPhase::Working
                            {
                                self.advance_pikfly_queue();
                            }
                        }
                        Err(err) => {
                            self.pikfly.phase = crate::pikfly::PikflyPhase::Error;
                            self.pikfly.status_line = err.clone();
                            self.pikfly.push_step("Planning failed".into(), err, "error", latency_ms);
                        }
                    }
                }
                AppEvent::PikflyStepDone { generation, cmd_label, dispatch_ms, result } => {
                    if generation != self.pikfly.generation {
                        continue;
                    }
                    let now = self.egui_ctx.input(|i| i.time);
                    match result {
                        Ok(outcome) => {
                            let status = if outcome.dry_run_only { "preview" } else { "done" };
                            if let Some((sx, sy)) = outcome.screen_point {
                                self.pikfly.fly_to(sx, sy, now, 3.0);
                            }
                            self.pikfly.push_step(cmd_label.clone(), outcome.summary.clone(), status, dispatch_ms);
                            self.pikfly.completed_task_steps.push(outcome.summary.clone());
                            let total_ms = self.pikfly.last_observe_ms + self.pikfly.last_inference_ms + dispatch_ms;
                            self.pikfly.record_clocks(crate::pikfly::PikflySixClocks {
                                timestamp: chrono::Utc::now().to_rfc3339(),
                                command: cmd_label,
                                mode: self.pikfly.mode.as_str().to_string(),
                                status: status.to_string(),
                                observe_ms: self.pikfly.last_observe_ms,
                                transport_ms: 0,
                                inference_ms: self.pikfly.last_inference_ms,
                                dispatch_ms,
                                app_response_ms: 0,
                                feedback_ms: 0,
                                total_ms,
                            });
                            self.pikfly.status_line = outcome.summary.clone();
                            if self.prefs.pikfly_speak_replies {
                                if let Some(spoken) = outcome.spoken {
                                    self.speak_voice_text(&spoken);
                                }
                            }
                            if outcome.aborted_by_user {
                                self.pikfly.stop_all("Paused — you moved the mouse.");
                            } else {
                                self.advance_pikfly_queue();
                            }
                        }
                        Err(err) => {
                            self.pikfly.push_step(cmd_label, err.clone(), "error", dispatch_ms);
                            self.pikfly.phase = crate::pikfly::PikflyPhase::Error;
                            self.pikfly.status_line = err;
                            self.pikfly.queue.clear();
                            self.pikfly.plan_streaming = false;
                        }
                    }
                }
                AppEvent::PikflyVerifyResult { generation, done, reason } => {
                    if generation != self.pikfly.generation {
                        continue;
                    }
                    if done || self.pikfly.verify_round >= 2 {
                        self.pikfly.phase = crate::pikfly::PikflyPhase::Done;
                        self.pikfly.status_line = if reason.is_empty() {
                            "Verified complete.".into()
                        } else {
                            format!("Verified: {reason}")
                        };
                    } else {
                        self.pikfly.verify_round += 1;
                        let follow = self.pikfly.active_task_prompt.clone();
                        self.pikfly.status_line = format!("Step check: {reason} — continuing (round {})…", self.pikfly.verify_round);
                        self.spawn_pikfly_stream_plan(follow);
                    }
                }
                AppEvent::SetupWizardCompleted { mode, created_count, error } => {
                    self.setup_wizard.busy = false;
                    self.setup_wizard.status_message = None;
                    if let Some(err) = error {
                        self.setup_wizard.error_message = Some(err.clone());
                        self.show_toast("Setup Wizard", err, true);
                    } else {
                        self.onboarding_flow_active = false;
                        self.prefs.onboarding_completed = true;
                        let _ = save_prefs(&self.prefs);
                        self.setup_wizard.open = false;
                        self.setup_wizard.from_onboarding = false;
                        self.active_tab = if mode == "coding" { RailTab::Code } else { RailTab::Chat };
                        if let Some(c) = self.gitu_client.clone() {
                            self.start_workspace_sync(c);
                        }
                        let msg = if created_count > 0 {
                            format!("Workspace ready with {created_count} agent{}.", if created_count == 1 { "" } else { "s" })
                        } else {
                            "Workspace updated.".to_string()
                        };
                        self.show_toast("Setup complete", msg, false);
                    }
                }
                AppEvent::ServerOnboardingLoaded(Ok(ob)) => {
                    // Fresh server workspace with no agents yet and incomplete onboarding:
                    // automatically enter the Setup Wizard if not already open.
                    if !ob.completed && self.agents.is_empty() && !self.setup_wizard.open {
                        self.open_setup_wizard(true);
                        self.setup_wizard.from_onboarding = self.onboarding_flow_active;
                    }
                }
                AppEvent::TrayQuit => {
                    self.egui_ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                }
                AppEvent::Toast { title, message, is_error } => self.show_toast(title, message, is_error),
                _ => {}
            }
        }
    }

    fn prefetch_custom_avatars(&self) {
        let Some(client) = self.gitu_client.clone() else { return };
        let mut urls: Vec<String> = self
            .agents
            .iter()
            .filter_map(|ag| ag.avatar.image_url.clone())
            .filter(|u| u.starts_with("/api/"))
            .collect();
        if let Some(st) = &self.inbox_state {
            for ag in &st.agents {
                if let Some(u) = ag
                    .avatar
                    .as_ref()
                    .and_then(|av| av.image_url.clone())
                    .filter(|u| u.starts_with("/api/"))
                {
                    if !urls.contains(&u) {
                        urls.push(u);
                    }
                }
            }
        }
        for url in urls {
            if crate::ui::mascots::has_custom_avatar_texture(&url) {
                continue;
            }
            let c = client.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                if let Ok(bytes) = c.fetch_avatar_bytes(&url).await {
                    let _ = tx.send(AppEvent::AvatarBytesLoaded { url, bytes });
                    ctx.request_repaint();
                }
            });
        }
    }

    fn load_inbox_messages(&self, room_id: String) {
        let Some(client) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let (msgs, ws) = tokio::join!(
                client.inbox_messages(&room_id),
                client.inbox_workspace(&room_id),
            );
            let _ = tx.send(AppEvent::InboxMessagesLoaded {
                room_id: room_id.clone(),
                result: msgs,
            });
            let _ = tx.send(AppEvent::InboxWorkspaceLoaded {
                room_id,
                result: ws,
            });
            ctx.request_repaint();
        });
    }

    fn build_island_state(&self) -> IslandState {
        if let Some(conv_id) = self
            .conv_requests
            .iter()
            .find(|(_, reqs)| reqs.iter().any(|r| r.is_open()))
            .map(|(cid, _)| cid.clone())
        {
            let conv = self.conversations.iter().find(|c| c.id == conv_id);
            let agent = conv.and_then(|c| c.member_ids.first()).and_then(|aid| self.agents.iter().find(|a| &a.id == aid));
            let open_cnt = self.conv_requests.get(&conv_id).map(|v| v.iter().filter(|r| r.is_open()).count()).unwrap_or(1);
            return IslandState {
                active_agent: agent.cloned(),
                active_agent_name: Some(agent.map(|a| a.name.clone()).or_else(|| conv.map(|c| c.title.clone())).unwrap_or_else(|| "Agent".into())),
                active_agent_color: agent.and_then(|a| a.avatar.color.clone()),
                active_agent_shape: agent.and_then(|a| a.avatar.shape.clone()),
                active_conv_id: Some(conv_id),
                open_questions: open_cnt,
                busy: false,
                status_text: String::new(),
            };
        }

        if let Some(conv_id) = self.active_conv_id.clone() {
            if self.conv_busy.get(&conv_id).copied().unwrap_or(false) {
                let conv = self.conversations.iter().find(|c| c.id == conv_id);
                let agent = conv.and_then(|c| c.member_ids.first()).and_then(|aid| self.agents.iter().find(|a| &a.id == aid));
                return IslandState {
                    active_agent: agent.cloned(),
                    active_agent_name: Some(agent.map(|a| a.name.clone()).unwrap_or_else(|| "Agent".into())),
                    active_agent_color: agent.and_then(|a| a.avatar.color.clone()),
                    active_agent_shape: agent.and_then(|a| a.avatar.shape.clone()),
                    active_conv_id: Some(conv_id),
                    open_questions: 0,
                    busy: true,
                    status_text: String::new(),
                };
            }
        }

        IslandState::default()
    }

    fn create_all_pikpam_specialists(&mut self) {
        let Some(client) = self.gitu_client.clone() else {
            self.show_toast("Offline", "Connect to a server first to deploy the 10-agent team.", true);
            return;
        };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.show_toast("Deploying team", "Creating all 10 official Pikpam specialists...", false);
        self.rt.spawn(async move {
            let mut created = 0;
            for tpl in PIKPAM_TEMPLATES {
                if let Ok(ag) = client.save_teammate_full(&template_payload(tpl)).await {
                    let _ = tx.send(AppEvent::AgentSaved(Ok(ag)));
                    created += 1;
                }
            }
            let _ = tx.send(AppEvent::Toast {
                title: "Team deployed".into(),
                message: format!("Created {created} of {} Pikpam specialists.", PIKPAM_TEMPLATES.len()),
                is_error: false,
            });
            ctx.request_repaint();
        });
    }
}

impl eframe::App for PikpamApp {
    fn update(&mut self, ctx: &egui::Context, frame: &mut eframe::Frame) {
        self.drain_events();
        let time = ctx.input(|i| i.time);

        // Detect OS sleep/wake jumps (> 35s wall-clock gap) and keep local server alive
        // so crashes or computer sleep/resume seamlessly continue unfinished tasks.
        let now_wall = std::time::SystemTime::now();
        let woke_from_sleep = now_wall
            .duration_since(self.last_wall_tick)
            .is_ok_and(|d| d.as_secs() >= 35);
        self.last_wall_tick = now_wall;
        if matches!(self.screen, AppScreen::Workspace)
            && !self.connecting
            && !self.server_download_busy
            && !self.local_watchdog_in_flight
            && (woke_from_sleep || (time - self.last_local_watchdog_at >= 20.0))
        {
            let url = self.session.server_url.clone();
            if crate::local_server::is_loopback_url(&url) {
                self.last_local_watchdog_at = time;
                self.local_watchdog_in_flight = true;
                let tx = self.tx.clone();
                let ctx_c = ctx.clone();
                let probe_client = self.gitu_client.clone().unwrap_or_else(|| GituApiClient::new(&url));
                self.rt.spawn(async move {
                    let restarted_url = if probe_client.auth_status().await.is_ok() {
                        None
                    } else {
                        crate::local_server::start_installed_local_server().await.ok()
                    };
                    let _ = tx.send(AppEvent::LocalServerWatchdog {
                        restarted_url,
                        woke_from_sleep,
                    });
                    ctx_c.request_repaint();
                });
            } else if woke_from_sleep {
                self.last_local_watchdog_at = time;
                if let Some(client) = self.gitu_client.clone() {
                    self.start_workspace_sync(client);
                }
            }
        }

        // Smooth keyboard scrolling when no text input has focus.
        let wants_kb = ctx.wants_keyboard_input();
        let (dt, screen_h, mods_clear, active_wheel) = ctx.input(|i| {
            let no_mods = !i.modifiers.ctrl && !i.modifiers.alt && !i.modifiers.command;
            let scrolling = i.raw_scroll_delta != egui::Vec2::ZERO || i.smooth_scroll_delta != egui::Vec2::ZERO;
            (i.stable_dt, i.screen_rect().height(), no_mods, scrolling)
        });
        if !wants_kb && mods_clear {
            let page_step = (screen_h * 0.72).clamp(280.0, 680.0);
            ctx.input(|i| {
                if i.key_pressed(egui::Key::ArrowDown) {
                    self.smooth_key_scroll_y -= 110.0;
                }
                if i.key_pressed(egui::Key::ArrowUp) {
                    self.smooth_key_scroll_y += 110.0;
                }
                if i.key_pressed(egui::Key::PageDown) {
                    self.smooth_key_scroll_y -= page_step;
                }
                if i.key_pressed(egui::Key::PageUp) {
                    self.smooth_key_scroll_y += page_step;
                }
                if i.key_pressed(egui::Key::Home) {
                    self.smooth_key_scroll_y += 1800.0;
                }
                if i.key_pressed(egui::Key::End) {
                    self.smooth_key_scroll_y -= 1800.0;
                }
            });
            self.smooth_key_scroll_y = self.smooth_key_scroll_y.clamp(-3600.0, 3600.0);
        }
        if self.smooth_key_scroll_y.abs() > 0.01 {
            let applied = step_smooth_keyboard_scroll(&mut self.smooth_key_scroll_y, dt);
            ctx.input_mut(|i| {
                i.smooth_scroll_delta.y += applied;
                i.raw_scroll_delta.y += applied;
            });
        }

        if let Some(t) = &self.toast {
            if !t.is_error && time - t.created_at > 6.0 {
                self.toast = None;
            }
        }

        let is_splash_preview = matches!(std::env::var("PIKPAM_PREVIEW_SCREEN").as_deref(), Ok("splash"));
        if !is_splash_preview && matches!(self.screen, AppScreen::Onboarding(OnboardingStep::Splash)) && !self.connecting && self.onboarding.splash_error.is_none() {
            let started = *self.splash_started_at.get_or_insert(time);
            if time - started >= 1.6 {
                if self.onboarding_flow_active && !self.connected {
                    self.screen = AppScreen::Onboarding(OnboardingStep::SetupTeam);
                } else {
                    if self.onboarding_flow_active || !self.prefs.onboarding_completed {
                        self.open_setup_wizard(true);
                        self.setup_wizard.from_onboarding = true;
                    } else {
                        self.prefs.onboarding_completed = true;
                        let _ = save_prefs(&self.prefs);
                    }
                    self.screen = AppScreen::Workspace;
                }
                self.splash_started_at = None;
            }
        }

        if active_wheel || self.smooth_key_scroll_y.abs() > 0.01 {
            ctx.request_repaint();
        } else {
            ctx.request_repaint_after(Duration::from_millis(33));
        }

        handle_frameless_resize(ctx);
        let island = self.build_island_state();
        let top_bar_mode = match self.screen {
            AppScreen::Workspace if !self.agent_editor.open && !self.setup_wizard.open => match self.active_tab {
                RailTab::Chat => {
                    let active_conv = self
                        .active_conv_id
                        .as_deref()
                        .and_then(|id| self.conversations.iter().find(|c| c.id == id));
                    let active_agent = active_conv
                        .and_then(|c| c.member_ids.first())
                        .and_then(|aid| self.agents.iter().find(|a| &a.id == aid))
                        .or_else(|| self.agents.first());
                    let agent_name = active_agent.map(|a| a.name.clone()).unwrap_or_else(|| "Assistant".to_string());
                    let agent_color = active_agent.and_then(|a| a.avatar.color.clone());
                    let conv_title = active_conv
                        .map(|c| c.title.trim())
                        .filter(|s| !s.is_empty())
                        .unwrap_or("New conversation")
                        .to_string();
                    let threads: Vec<(String, String)> = self
                        .active_conv_id
                        .as_ref()
                        .and_then(|id| self.conv_threads.get(id))
                        .map(|list| list.iter().map(|t| (t.id.clone(), t.title.clone())).collect())
                        .unwrap_or_default();
                    let busy = self
                        .active_conv_id
                        .as_ref()
                        .and_then(|id| self.conv_busy.get(id))
                        .copied()
                        .unwrap_or(false);
                    let comp_status = active_agent.and_then(|a| self.agent_computers.get(&a.id));
                    let comp_running = comp_status.is_some_and(|s| s.state.eq_ignore_ascii_case("running"));
                    let comp_handoff = comp_status.is_some_and(|s| s.handoff.is_some());
                    let comp_docked = self.computer_state.open && !self.computer_state.expanded;
                    TopBarMode::Chat {
                        sidebar_open: self.prefs.sidebar_open,
                        agent_name,
                        agent_color,
                        conv_title,
                        has_active_conv: self.active_conv_id.is_some(),
                        threads,
                        active_thread_id: self.active_thread_id.clone(),
                        busy,
                        inspector_open: self.chat_state.inspector_open && !comp_docked,
                        widgets_open: self.chat_state.widgets_panel_open && !comp_docked,
                        widgets_count: self.count_accessible_widgets(),
                        computer_open: self.computer_state.open,
                        comp_running,
                        comp_handoff,
                    }
                }
                RailTab::Code => {
                    let proj_path = if self.coding_state.without_project {
                        String::new()
                    } else {
                        self.coding_state.selected_project_path.clone().unwrap_or_default()
                    };
                    let project_name = self
                        .projects
                        .iter()
                        .find(|p| p.path == proj_path)
                        .map(|p| p.name.as_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or("No project")
                        .to_string();
                    let active_run = self.coding_state.active_run_id.as_ref().and_then(|rid| {
                        self.active_run_detail
                            .as_ref()
                            .filter(|r| &r.run_id == rid)
                            .or_else(|| self.runs.iter().find(|r| &r.run_id == rid))
                    });
                    let branch = active_run
                        .and_then(|r| r.branch.as_deref())
                        .or_else(|| self.git_status.as_ref().map(|g| g.branch.as_str()))
                        .filter(|s| !s.is_empty())
                        .unwrap_or("main")
                        .to_string();
                    let session_title = active_run
                        .map(|r| r.goal.trim())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(branch.as_str())
                        .to_string();
                    let status_badge = active_run.map(|r| {
                        let (col, txt) = run_status_badge(r);
                        (txt.to_string(), col)
                    });
                    TopBarMode::Coding {
                        sidebar_open: self.coding_state.sidebar_open,
                        project_name,
                        session_title,
                        branch,
                        status_badge,
                        drawer_open: self.coding_state.drawer_open,
                        drawer_tab: self.coding_state.drawer_tab,
                        browser_live: self.coding_state.browser.texture.is_some(),
                    }
                }
                _ => TopBarMode::Minimal,
            },
            _ => TopBarMode::Minimal,
        };
        let chrome_action = show_title_bar(
            ctx,
            &island,
            &top_bar_mode,
            self.connected,
            self.connecting,
            self.prefs.pikfly_enabled,
            time,
        );
        if chrome_action.toggle_pikfly {
            self.toggle_pikfly(!self.prefs.pikfly_enabled);
        }
        if let Some(cid) = chrome_action.clicked_island_conv {
            self.screen = AppScreen::Workspace;
            self.select_conversation(cid);
        }
        if chrome_action.toggle_sidebar {
            match self.active_tab {
                RailTab::Chat => {
                    self.prefs.sidebar_open = !self.prefs.sidebar_open;
                    let _ = save_prefs(&self.prefs);
                }
                RailTab::Code => {
                    self.coding_state.sidebar_open = !self.coding_state.sidebar_open;
                }
                _ => {}
            }
        }
        if chrome_action.new_session {
            self.open_new_chat_modal(self.sidebar_state.groups_tab);
        }
        if let Some(tid) = chrome_action.select_thread_id {
            if let Some(cid) = self.active_conv_id.clone() {
                self.select_conversation_thread(cid, tid);
            }
        }
        if chrome_action.open_new_thread {
            self.chat_state.new_thread_title.clear();
            self.chat_state.new_thread_open = true;
            ctx.memory_mut(|m| m.request_focus(Id::new("new_thread_title_input")));
        }
        if chrome_action.toggle_widgets {
            self.chat_state.widgets_panel_open = !self.chat_state.widgets_panel_open;
            if self.chat_state.widgets_panel_open {
                self.chat_state.inspector_open = false;
                if self.computer_state.open && !self.computer_state.expanded {
                    self.computer_state.open = false;
                }
                self.refresh_all_conversation_widgets();
            }
        }
        if chrome_action.toggle_inspector {
            self.chat_state.inspector_open = !self.chat_state.inspector_open;
            if self.chat_state.inspector_open {
                self.chat_state.widgets_panel_open = false;
                if self.computer_state.open && !self.computer_state.expanded {
                    self.computer_state.open = false;
                }
            }
        }
        if chrome_action.toggle_computer {
            let active_agent_id = self
                .active_conv_id
                .as_deref()
                .and_then(|id| self.conversations.iter().find(|c| c.id == id))
                .and_then(|c| c.member_ids.first().cloned())
                .or_else(|| self.agents.first().map(|a| a.id.clone()));
            self.computer_state.open = !self.computer_state.open;
            self.computer_state.agent_id = active_agent_id;
            if self.computer_state.open {
                self.computer_state.expanded = false;
                self.computer_state.last_fetch_at = 0.0;
                self.chat_state.inspector_open = false;
                self.chat_state.widgets_panel_open = false;
            }
        }
        if let Some(tab) = chrome_action.toggle_coding_drawer {
            let already_sel = self.coding_state.drawer_open && self.coding_state.drawer_tab == tab;
            if already_sel {
                self.coding_state.drawer_open = false;
            } else {
                self.coding_state.drawer_open = true;
                self.coding_state.drawer_tab = tab;
                match tab {
                    RightDrawerTab::Browser => {
                        if self.coding_state.right_width < 460.0 {
                            self.coding_state.right_width = 480.0;
                        }
                        self.coding_state.browser.last_fetch_at = -10.0;
                    }
                    RightDrawerTab::Checkpoints => {
                        if let (Some(c), Some(rid)) = (self.gitu_client.clone(), self.coding_state.active_run_id.clone()) {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let res = c.run_checkpoints(&rid).await;
                                let _ = tx.send(AppEvent::RunCheckpointsLoaded { run_id: rid, result: res });
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    RightDrawerTab::Git => {
                        if let Some(p) = self.coding_state.selected_project_path.clone().filter(|s| !s.is_empty()) {
                            self.refresh_git_status(p);
                        }
                    }
                    RightDrawerTab::Specialists => {
                        // Specialist jobs are built from the live run event stream;
                        // there is no extra endpoint to fetch.
                    }
                }
            }
        }

        match self.screen {
            AppScreen::Onboarding(step) => {
                let oa = show_onboarding(
                    ctx,
                    step,
                    &mut self.onboarding,
                    self.account.as_ref(),
                    &self.prefs.ai_mode,
                    self.prefs.telemetry_opt_in,
                    self.server_download.as_ref(),
                    time,
                );
                if let Some((email, pass)) = oa.submit_pikpam_login {
                    self.submit_pikpam_login(email, pass);
                }
                if let Some((name, email, pass)) = oa.submit_pikpam_register {
                    self.submit_pikpam_register(name, email, pass);
                }
                if oa.start_browser_oauth {
                    self.start_browser_oauth();
                }
                if let Some(vps_id) = oa.connect_cloud_instance {
                    self.connect_cloud_instance(vps_id);
                }
                if oa.claim_free_cloud {
                    let tok = self.session.pikpam_token.clone();
                    let pik = self.pikpam_client.clone();
                    let tx = self.tx.clone();
                    let ctx_c = ctx.clone();
                    self.rt.spawn(async move {
                        let _ = tx.send(AppEvent::PikpamFreeClaimResult(pik.claim_free_cloud(&tok, None).await));
                        ctx_c.request_repaint();
                    });
                }
                if oa.download_local_server {
                    self.download_local_server();
                }
                if let Some((url, email, pass, key)) = oa.connect_local_server {
                    self.connect_local_server(url, email, pass, key);
                }
                if let Some(mode) = oa.set_ai_mode {
                    self.prefs.ai_mode = mode;
                    let _ = save_prefs(&self.prefs);
                }
                if oa.toggle_telemetry {
                    self.prefs.telemetry_opt_in = !self.prefs.telemetry_opt_in;
                    let _ = save_prefs(&self.prefs);
                }
                if oa.retry_splash {
                    self.start_auto_restore();
                }
                if let Some(next) = oa.next_step {
                    if step == OnboardingStep::Language {
                        if let Some((code, _, _)) = LANGUAGES.get(self.onboarding.language_index) {
                            self.prefs.language = (*code).to_string();
                            let _ = save_prefs(&self.prefs);
                        }
                    }
                    if next == OnboardingStep::Splash {
                        self.splash_started_at = Some(time);
                        self.onboarding.splash_error = None;
                        self.onboarding.splash_status = "Opening Pikpam...".to_string();
                    }
                    self.screen = AppScreen::Onboarding(next);
                }
            }

            AppScreen::Workspace => {
                let credits_opt = self
                    .usage
                    .as_ref()
                    .and_then(|u| u.credits.as_ref())
                    .and_then(|c| c.available.or(c.balance))
                    .or_else(|| self.account.as_ref().and_then(|a| a.credits.as_ref()).map(|c| c.effective_balance()));
                let credits_str = credits_opt
                    .map(|v| format!("{}", v.round() as i64))
                    .unwrap_or_else(|| "—".to_string());
                let (usage_ratio, usage_tooltip) = if let Some(u) = &self.usage {
                    let tok_total = u.tokens.input_tokens.saturating_add(u.tokens.output_tokens);
                    if let Some(c) = &u.credits {
                        let avail = c.available.or(c.balance).unwrap_or(0.0).max(0.0);
                        let spent = c.lifetime_spent_credits.unwrap_or(0.0).max(0.0);
                        let ratio = if avail + spent > 0.0 {
                            (spent / (avail + spent)) as f32
                        } else {
                            (tok_total as f32 / 1_000_000.0).clamp(0.0, 1.0)
                        };
                        (
                            ratio.clamp(0.0, 1.0),
                            format!(
                                "Usage · {} credits left · {} spent · {} tokens",
                                avail.round() as i64,
                                spent.round() as i64,
                                tok_total
                            ),
                        )
                    } else {
                        let ratio = (tok_total as f32 / 1_000_000.0).clamp(0.0, 1.0);
                        (ratio, format!("Usage · {tok_total} tokens · {} runs", u.tokens.sessions))
                    }
                } else {
                    (0.0, "Usage & Activity (no usage loaded yet)".to_string())
                };
                let acc_user = self.session.pikpam_user.as_ref();
                let user_init = acc_user.map(|u| u.initial()).unwrap_or_else(|| "P".to_string());
                let acc_name = acc_user
                    .and_then(|u| u.name.as_deref())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Pikpam User");
                let acc_email = acc_user.map(|u| u.email.as_str()).unwrap_or("");

                let coding_busy = self.runs.iter().any(|r| matches!(r.status.as_str(), "running" | "waiting_for_model"))
                    || self.conv_coding_tasks.values().any(|list| {
                        list.iter().any(|t| matches!(t.status.as_str(), "running" | "waiting_for_model"))
                    });

                let rail_act = show_rail(
                    ctx,
                    self.active_tab,
                    usage_ratio,
                    &usage_tooltip,
                    &credits_str,
                    &user_init,
                    acc_name,
                    acc_email,
                    &self.session.server_url,
                    self.connected,
                    self.prefs.pikfly_enabled,
                    coding_busy,
                    time,
                    &mut self.rail_more_open,
                    &mut self.rail_account_open,
                );
                if rail_act.toggle_pikfly {
                    self.toggle_pikfly(!self.prefs.pikfly_enabled);
                }
                if let Some(t) = rail_act.selected_tab {
                    self.agent_editor.open = false;
                    self.active_tab = t;
                    if t == RailTab::Code {
                        if let Some(p) = self.coding_state.selected_project_path.clone() {
                            self.refresh_git_status(p);
                        }
                    } else if t == RailTab::Calendar {
                        self.fetch_schedules();
                    } else if t == RailTab::Workflows {
                        self.fetch_schedules();
                        self.fetch_mail_accounts();
                    } else if t == RailTab::Mail {
                        self.fetch_mail_accounts();
                    } else if t == RailTab::Activity {
                        self.fetch_usage(true);
                    } else if t == RailTab::Files {
                        self.refresh_library_assets();
                    } else if t == RailTab::Offers {
                        self.refresh_offers();
                    } else if t == RailTab::Settings {
                        self.load_settings_console_data();
                    }
                }
                if rail_act.open_widgets {
                    self.open_widgets_panel();
                }
                if rail_act.open_add_widget {
                    self.open_add_widget_modal();
                }
                if rail_act.open_workspace_switcher {
                    self.screen = AppScreen::Onboarding(OnboardingStep::SetupTeam);
                }
                if rail_act.open_setup_wizard {
                    self.open_setup_wizard(true);
                }
                if rail_act.toggle_theme {
                    let next = if is_light_mode() { "dark" } else { "light" };
                    self.set_theme_mode(next);
                }
                if rail_act.open_help {
                    self.help_modal_open = true;
                }
                if rail_act.request_logout {
                    self.logout_clear_ai_providers = false;
                    self.logout_modal_open = true;
                }

                let open_req_counts: HashMap<String, usize> = self
                    .conv_requests
                    .iter()
                    .map(|(cid, list)| (cid.clone(), list.iter().filter(|r| r.is_open()).count()))
                    .collect();

                if self.active_tab == RailTab::Chat && self.prefs.sidebar_open {
                    let mut previews = HashMap::new();
                    for (cid, msgs) in &self.conv_messages {
                        if let Some(last) = msgs.iter().rev().find(|m| !m.is_voice_only()) {
                            let ts = crate::ui::format_local_hhmm(&last.ts);
                            previews.insert(cid.clone(), (last.text.clone(), ts));
                        }
                    }
                    for (cid, reqs) in &self.conv_requests {
                        if !previews.contains_key(cid) {
                            if let Some(open_req) = reqs.iter().find(|r| r.is_open() && r.app_connection.is_none()) {
                                previews.insert(cid.clone(), (open_req.title.clone(), String::new()));
                            }
                        }
                    }
                    let sb_act = show_sidebar(
                        ctx,
                        &mut self.sidebar_state,
                        &self.agents,
                        &self.conversations,
                        self.active_conv_id.as_deref(),
                        &self.waiting_agent_ids,
                        &self.busy_agent_ids,
                        &self.agent_activities,
                        &open_req_counts,
                        &previews,
                        &self.spaces,
                        self.active_space_id.as_deref(),
                        self.disk_usage,
                        self.prefs.dismissed_storage_card,
                        self.prefs.dismissed_mobile_card,
                        self.prefs.dismissed_offers_card,
                        &self.offers_state.offers,
                        &self.offers_state.claiming,
                        !self.session.pikpam_token.trim().is_empty(),
                        time,
                    );
                    if sb_act.toggle_sidebar {
                        self.prefs.sidebar_open = false;
                        let _ = save_prefs(&self.prefs);
                    }
                    if let Some(cid) = sb_act.select_conv_id {
                        self.select_conversation(cid);
                    }
                    if let Some(cid) = sb_act.delete_conv_id {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let res = c.delete_conversation(&cid).await;
                                let _ = tx.send(AppEvent::ConversationDeleted { conv_id: cid, result: res });
                                ctx_c.request_repaint();
                            });
                        } else {
                            self.conversations.retain(|c| c.id != cid);
                            if self.active_conv_id.as_deref() == Some(cid.as_str()) {
                                self.active_conv_id = self.conversations.first().map(|c| c.id.clone());
                            }
                        }
                    }
                    if let Some(agent_id) = sb_act.select_agent {
                        self.select_agent_sessions(agent_id);
                    }
                    if sb_act.open_new_chat_modal {
                        self.open_new_chat_modal(false);
                    }
                    if sb_act.open_new_group_modal {
                        self.open_new_chat_modal(true);
                    }
                    if sb_act.dismiss_storage_card {
                        self.prefs.dismissed_storage_card = true;
                    }
                    if sb_act.dismiss_mobile_card {
                        self.prefs.dismissed_mobile_card = true;
                    }
                    if sb_act.dismiss_offers_card {
                        self.prefs.dismissed_offers_card = true;
                    }
                    if sb_act.open_offers {
                        self.active_tab = RailTab::Offers;
                        self.refresh_offers();
                    }
                    if let Some(offer_id) = sb_act.claim_offer {
                        self.claim_offer(offer_id);
                    }
                    if sb_act.sign_in_for_offers {
                        self.onboarding_flow_active = true;
                        self.screen = AppScreen::Onboarding(OnboardingStep::SignIn);
                    }
                    if let Some(plat) = sb_act.open_mobile_connect {
                        self.open_mobile_connect_modal(plat);
                    }
                    if let Some(sid) = sb_act.switch_space {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.activate_space(&sid).await {
                                    Ok(resp) => {
                                        if let Some(sp) = resp.space {
                                            let _ = tx.send(AppEvent::SpaceSwitched(Ok(sp)));
                                        }
                                    }
                                    Err(e) => {
                                        let _ = tx.send(AppEvent::SpaceSwitched(Err(e)));
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some(name) = sb_act.create_space {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::SpacesLoaded(c.create_space(&name).await));
                                ctx_c.request_repaint();
                            });
                        }
                    }
                }

                // If full Agent Editor is open, render it inside the central workspace.
                if self.agent_editor.open {
                    let mem = self
                        .agent_editor
                        .editing_id
                        .as_ref()
                        .and_then(|id| self.agent_memories.get(id))
                        .map(Vec::as_slice)
                        .unwrap_or(&[]);
                    let ea = show_agent_editor(
                        ctx,
                        &mut self.agent_editor,
                        &self.skills,
                        self.models_catalog.as_ref(),
                        mem,
                        self.connected_apps.as_ref(),
                        &self.custom_connections,
                        self.learning.as_ref(),
                        self.proactivity.as_ref(),
                        &mut self.app_logos,
                        time,
                    );
                    self.request_app_logos(ea.fetch_logo_urls);
                    if ea.load_proactivity_learning {
                        self.load_proactivity_and_learning();
                    }
                    if let Some(patch) = ea.save_learning {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::LearningSaved(c.save_cowork_learning(&patch).await));
                                ctx_c.request_repaint();
                            });
                        } else {
                            self.show_toast("Offline", "Connect to a server to save learning settings.", true);
                        }
                    }
                    if let Some(patch) = ea.save_proactivity {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ProactivitySaved(c.save_cowork_proactivity(&patch).await));
                                ctx_c.request_repaint();
                            });
                        } else {
                            self.show_toast("Offline", "Connect to a server to save proactivity settings.", true);
                        }
                    }
                    if ea.close {
                        self.agent_editor.open = false;
                    }
                    if let Some(payload) = ea.save {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::AgentSaved(c.save_teammate_full(&payload).await));
                                ctx_c.request_repaint();
                            });
                        } else {
                            self.show_toast("Offline", "Connect to a server to save agents.", true);
                        }
                    }
                    if ea.create_all_team {
                        self.create_all_pikpam_specialists();
                    }
                    if let Some(id) = ea.delete_agent {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let r = c.delete_teammate(&id).await.map(|()| id);
                                let _ = tx.send(AppEvent::AgentDeleted(r));
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((aid, data_url)) = ea.upload_avatar {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let r = c.upload_agent_avatar(&aid, &data_url).await.map(|u| u.agent);
                                let _ = tx.send(AppEvent::AgentAvatarUploaded { agent_id: aid, result: r });
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some(aid) = ea.remove_avatar {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let r = c.delete_agent_avatar(&aid).await.map(|u| u.agent);
                                let _ = tx.send(AppEvent::AgentAvatarUploaded { agent_id: aid, result: r });
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some(text) = ea.refine_prompt {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::RefinePromptResult(c.refine_prompt(&text, "instruction").await));
                                ctx_c.request_repaint();
                            });
                        } else {
                            self.agent_editor.refining = false;
                            self.show_toast("Offline", "Connect to a server to refine prompts with AI.", true);
                        }
                    }
                    if let Some(aid) = ea.load_memory {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let r = c.list_agent_memory(&aid, "").await.map(|m| m.entries);
                                let _ = tx.send(AppEvent::AgentMemoryLoaded { agent_id: aid, result: r });
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((aid, claim, kind)) = ea.add_memory {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.add_agent_memory(&aid, &claim, &kind).await {
                                    Ok(()) => {
                                        let r = c.list_agent_memory(&aid, "").await.map(|m| m.entries);
                                        let _ = tx.send(AppEvent::AgentMemoryLoaded { agent_id: aid, result: r });
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Memory saved".into(),
                                            message: "Added to this agent's memory.".into(),
                                            is_error: false,
                                        });
                                    }
                                    Err(e) => {
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Could not save memory".into(),
                                            message: e,
                                            is_error: true,
                                        });
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((aid, mid)) = ea.delete_memory {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.delete_agent_memory(&aid, &mid).await {
                                    Ok(()) => {
                                        let r = c.list_agent_memory(&aid, "").await.map(|m| m.entries);
                                        let _ = tx.send(AppEvent::AgentMemoryLoaded { agent_id: aid, result: r });
                                    }
                                    Err(e) => {
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Could not delete memory".into(),
                                            message: e,
                                            is_error: true,
                                        });
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((toolkit, aid)) = ea.connect_app {
                        if matches!(toolkit.to_ascii_lowercase().as_str(), "mail" | "mailbox" | "imap") {
                            self.agent_editor.open = false;
                            self.active_tab = RailTab::Mail;
                            self.mail_state.open_connect_modal((!aid.is_empty()).then_some(aid), None);
                            self.fetch_mail_accounts();
                        } else if let Some((svc, cfg)) = self.connected_apps.as_ref().and_then(|ca| {
                            ca.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&toolkit)).and_then(|s| {
                                crate::ui::connections::service_requires_credential_modal(s)
                                    .map(|cfg| (s.clone(), cfg))
                            })
                        }) {
                            self.secondary_state.connections.cred_modal =
                                crate::ui::connections::AppCredentialModalState::open_for_request(&svc, &cfg, &aid, None);
                        } else if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let r = c.connect_app(&toolkit, &aid, None).await.map(|res| res.url.or(res.redirect_url));
                                let _ = tx.send(AppEvent::AppConnectUrl(r));
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((aid, acc_id)) = ea.assign_app {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.assign_app_account(&aid, &acc_id).await {
                                    Ok(()) => {
                                        let _ = tx.send(AppEvent::ConnectedAppsLoaded(c.connected_apps(&aid, "").await));
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Account assigned".into(),
                                            message: "This agent can now use the selected account.".into(),
                                            is_error: false,
                                        });
                                    }
                                    Err(e) => {
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Assign failed".into(),
                                            message: e,
                                            is_error: true,
                                        });
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((aid, acc_id)) = ea.disconnect_app {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.disconnect_app(&aid, &acc_id).await {
                                    Ok(()) => {
                                        let _ = tx.send(AppEvent::ConnectedAppsLoaded(c.connected_apps(&aid, "").await));
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Access removed".into(),
                                            message: "Removed this agent's access to the account.".into(),
                                            is_error: false,
                                        });
                                    }
                                    Err(e) => {
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Remove failed".into(),
                                            message: e,
                                            is_error: true,
                                        });
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some(aid) = ea.open_chat_with_agent {
                        self.agent_editor.open = false;
                        self.active_tab = RailTab::Chat;
                        self.open_or_create_dm(&aid);
                    }
                } else if self.setup_wizard.open {
                    let wa = show_setup_wizard(
                        ctx,
                        &mut self.setup_wizard,
                        self.models_catalog.as_ref(),
                        &self.prefs.theme,
                        &self.session.server_url,
                        self.agents.len(),
                        time,
                    );
                    if wa.close {
                        let was_onb = self.setup_wizard.from_onboarding;
                        self.setup_wizard.open = false;
                        self.setup_wizard.from_onboarding = false;
                        if was_onb {
                            self.onboarding_flow_active = false;
                            self.prefs.onboarding_completed = true;
                            let _ = save_prefs(&self.prefs);
                        }
                    }
                    if wa.back_to_connection {
                        self.setup_wizard.open = false;
                        self.setup_wizard.from_onboarding = false;
                        self.screen = AppScreen::Onboarding(OnboardingStep::SetupTeam);
                    }
                    if wa.skip_onboarding {
                        self.setup_wizard.open = false;
                        self.setup_wizard.from_onboarding = false;
                        self.onboarding_flow_active = false;
                        self.prefs.onboarding_completed = true;
                        let _ = save_prefs(&self.prefs);
                        if let Some(c) = self.gitu_client.clone() {
                            let theme = ThemeMode::parse(&self.prefs.theme).server_theme().to_string();
                            let model_key = self
                                .models_catalog
                                .as_ref()
                                .and_then(|m| m.effective_model())
                                .unwrap_or_default();
                            self.rt.spawn(async move {
                                let _ = c.complete_onboarding(&theme, "cowork", &model_key, "UTC").await;
                            });
                        }
                    }
                    if let Some(theme) = wa.set_theme {
                        self.set_theme_mode(&theme);
                    }
                    if wa.copy_server_url && !self.session.server_url.is_empty() {
                        ctx.copy_text(self.session.server_url.clone());
                        self.show_toast("Copied", "Server URL copied to clipboard.", false);
                    }
                    if wa.start_pik_oauth {
                        open_url(&format!("{}/auth", self.session.server_url.trim_end_matches('/')));
                    }
                    if wa.refresh_models {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if let Some((prov, key)) = wa.save_api_key {
                        if let Some(c) = self.gitu_client.clone() {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                let env_var = format!("{}_API_KEY", prov.to_ascii_uppercase());
                                let _ = c.save_api_key(&env_var, &key).await;
                                let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    if wa.finish {
                        self.finish_setup_wizard();
                    }
                } else {
                    match self.active_tab {
                        RailTab::Chat => {
                            let cid_opt = self.active_conv_id.clone();
                            let threads = cid_opt.as_ref().and_then(|id| self.conv_threads.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let msgs = cid_opt.as_ref().and_then(|id| self.conv_messages.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let reqs = cid_opt.as_ref().and_then(|id| self.conv_requests.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let missions = cid_opt.as_ref().and_then(|id| self.conv_missions.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let progs = cid_opt.as_ref().and_then(|id| self.conv_progresses.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let work = cid_opt.as_ref().and_then(|id| self.conv_work_history.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let coding_tasks = cid_opt.as_ref().and_then(|id| self.conv_coding_tasks.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let folders = cid_opt.as_ref().and_then(|id| self.conv_folders.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let widgets = cid_opt.as_ref().and_then(|id| self.conv_widgets.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let artifacts = cid_opt.as_ref().and_then(|id| self.conv_artifacts.get(id)).map(Vec::as_slice).unwrap_or(&[]);
                            let busy = cid_opt.as_ref().and_then(|id| self.conv_busy.get(id)).copied().unwrap_or(false);

                            let ca = show_chat(
                                ctx,
                                &mut self.chat_state,
                                &mut self.computer_state,
                                &mut self.voice_state,
                                &self.agent_computers,
                                &self.session.server_url,
                                self.prefs.sidebar_open,
                                &self.conversations,
                                &self.agents,
                                cid_opt.as_deref(),
                                threads,
                                &self.active_thread_id,
                                msgs,
                                reqs,
                                missions,
                                progs,
                                work,
                                coding_tasks,
                                &self.runs,
                                folders,
                                widgets,
                                &self.conv_widgets,
                                artifacts,
                                busy,
                                self.models_catalog.as_ref(),
                                &self.skills,
                                self.connected_apps.as_ref(),
                                &mut self.app_logos,
                                &self.pending_app_auth_links,
                                &self.dismissed_request_ids,
                                &self.ssh_fingerprints,
                                time,
                            );
                            if !ca.fetch_logo_urls.is_empty() {
                                self.request_app_logos(ca.fetch_logo_urls);
                            }
                            if ca.toggle_sidebar {
                                self.prefs.sidebar_open = !self.prefs.sidebar_open;
                                let _ = save_prefs(&self.prefs);
                            }
                            if let Some(title) = ca.create_thread {
                                if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let r = c.create_thread(&cid, &title).await;
                                        let _ = tx.send(AppEvent::ThreadCreated { conv_id: cid, result: r });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((text, files, ref_ids)) = ca.send_message {
                                self.send_chat_message(text, files, ref_ids);
                            }
                            if let Some(effort) = ca.set_effort {
                                if let (Some(c), Some(aid)) = (self.gitu_client.clone(), self.selected_chat_agent_id()) {
                                    if let Some(ag) = self.agents.iter_mut().find(|a| a.id == aid) {
                                        ag.effort = Some(effort.clone());
                                    }
                                    let payload = serde_json::json!({ "id": aid, "effort": effort });
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::AgentSaved(c.save_teammate_full(&payload).await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(text) = ca.refine_prompt {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.refine_prompt(&text, "message").await;
                                        let _ = tx.send(AppEvent::RefineComposerResult { is_coding: false, result: res });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.chat_state.refining_prompt = false;
                                    self.show_toast("Offline", "Connect to a server to refine prompts.", true);
                                }
                            }
                            if let Some(goal) = ca.start_mission {
                                if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    let aid = self.selected_chat_agent_id();
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    let g_copy = goal.clone();
                                    self.rt.spawn(async move {
                                        let res = c.create_mission(&cid, &goal, aid.as_deref(), &[], Some(12), None).await.map(|_| g_copy);
                                        let _ = tx.send(AppEvent::MissionCreated(res));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.show_toast("Mission", "Select an active conversation connected to a server first.", true);
                                }
                            }
                            if let Some((goal, criteria, max_turns, budget_usd)) = ca.start_mission_full {
                                if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    let aid = self.selected_chat_agent_id();
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    let g_copy = goal.clone();
                                    self.rt.spawn(async move {
                                        let res = c
                                            .create_mission(&cid, &goal, aid.as_deref(), &criteria, Some(max_turns), budget_usd)
                                            .await
                                            .map(|_| g_copy);
                                        let _ = tx.send(AppEvent::MissionCreated(res));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.show_toast("Mission", "Select an active conversation connected to a server first.", true);
                                }
                            }
                            if let Some(mid) = ca.pause_mission {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.pause_mission(&mid).await.map(|_| ());
                                        let _ = tx.send(AppEvent::MissionActionResult { label: "Mission paused".into(), result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((mid, guidance)) = ca.resume_mission {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.resume_mission(&mid, guidance.as_deref()).await.map(|_| ());
                                        let _ = tx.send(AppEvent::MissionActionResult { label: "Mission resuming".into(), result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(mid) = ca.cancel_mission {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.cancel_mission(&mid).await;
                                        let _ = tx.send(AppEvent::MissionActionResult { label: "Mission cancelled".into(), result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((mid, new_budget)) = ca.raise_mission_budget {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.raise_mission_budget(&mid, new_budget).await.map(|_| ());
                                        let _ = tx.send(AppEvent::MissionActionResult {
                                            label: format!("Mission budget raised to ${new_budget:.2} — resuming"),
                                            result: res,
                                        });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(nav) = ca.run_slash_nav {
                                match nav.as_str() {
                                    "schedule" => {
                                        self.active_tab = RailTab::Calendar;
                                        self.calendar_state.create_open = true;
                                        self.fetch_schedules();
                                    }
                                    "connect" => {
                                        self.active_tab = RailTab::Settings;
                                        self.secondary_state.settings_tab = crate::ui::views::SettingsSection::ConnectionsApps;
                                        self.load_settings_console_data();
                                    }
                                    "profile" => {
                                        if let Some(aid) = self.selected_chat_agent_id() {
                                            if let Some(ag) = self.agents.iter().find(|a| a.id == aid).cloned() {
                                                self.active_tab = RailTab::Agents;
                                                self.agent_editor.open_edit(&ag);
                                                self.load_proactivity_and_learning();
                                                self.refresh_connected_apps_for_agent(ag.id);
                                            }
                                        }
                                    }
                                    "clear" => {
                                        self.start_new_session(None);
                                    }
                                    _ => {}
                                }
                            }
                            if ca.stop_generation {
                                if let (Some(client), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    self.rt.spawn(async move {
                                        let _ = client.stop_team_chat(&cid).await;
                                    });
                                }
                            }
                            if let Some((mid, attempt)) = ca.retry_message {
                                if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    self.rt.spawn(async move {
                                        let _ = c.retry_team_message(&cid, &mid, attempt).await;
                                    });
                                }
                            }
                            if let Some(mid) = ca.delete_message {
                                if let Some(cid) = self.active_conv_id.clone() {
                                    if let Some(list) = self.conv_messages.get_mut(&cid) {
                                        list.retain(|m| m.id != mid);
                                    }
                                    if let Some(c) = self.gitu_client.clone() {
                                        self.rt.spawn(async move {
                                            let _ = c.delete_team_message(&cid, &mid).await;
                                        });
                                    }
                                }
                            }
                            if let Some(run_id) = ca.open_coding_run {
                                self.active_tab = RailTab::Code;
                                self.select_coding_run(run_id);
                            }
                            if let Some(aid) = ca.open_edit_agent {
                                if let Some(ag) = self.agents.iter().find(|a| a.id == aid).cloned() {
                                    self.active_tab = RailTab::Agents;
                                    self.agent_editor.open_edit(&ag);
                                    self.load_proactivity_and_learning();
                                    self.refresh_connected_apps_for_agent(ag.id);
                                }
                            }
                            if ca.open_tag_picker {
                                self.tag_picker.open_picker(
                                    TagContextKind::CoworkChat,
                                    &self.session.server_mode,
                                    &self.projects,
                                );
                            }
                            if ca.open_add_widget {
                                self.open_add_widget_modal();
                            }
                            if ca.open_providers_settings {
                                self.active_tab = RailTab::Settings;
                                self.secondary_state.settings_tab = crate::ui::views::SettingsSection::ProvidersModels;
                                self.load_settings_console_data();
                            }
                            if let Some(cid) = ca.select_conv_id {
                                self.select_conversation(cid);
                            }
                            if let Some((owner_cid, wid, idx, done)) = ca.toggle_widget_item {
                                if let Some(c) = self.gitu_client.clone() {
                                    let cid = if owner_cid.is_empty() {
                                        self.active_conv_id.clone().unwrap_or_default()
                                    } else {
                                        owner_cid
                                    };
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.toggle_widget_checklist_item(&wid, idx, done).await;
                                        let _ = tx.send(AppEvent::WidgetSaved { conv_id: cid, result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((owner_cid, wid, shared)) = ca.toggle_widget_shared {
                                if let Some(c) = self.gitu_client.clone() {
                                    let cid = if owner_cid.is_empty() {
                                        self.active_conv_id.clone().unwrap_or_default()
                                    } else {
                                        owner_cid
                                    };
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.update_widget_shared(&wid, shared).await;
                                        let _ = tx.send(AppEvent::WidgetSaved { conv_id: cid, result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((owner_cid, _wid, _act_name, prompt)) = ca.trigger_widget_action {
                                if !owner_cid.is_empty() && self.active_conv_id.as_deref() != Some(owner_cid.as_str()) {
                                    self.select_conversation(owner_cid);
                                }
                                self.chat_state.composer_text = prompt;
                                self.egui_ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                                self.show_toast("Widget action ready", "Press Enter to send to your teammate.", false);
                            }
                            if let Some((owner_cid, wid)) = ca.delete_widget {
                                if let Some(c) = self.gitu_client.clone() {
                                    let cid = if owner_cid.is_empty() {
                                        self.active_conv_id.clone().unwrap_or_default()
                                    } else {
                                        owner_cid
                                    };
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.delete_widget(&wid).await;
                                        let _ = tx.send(AppEvent::WidgetDeleted {
                                            conv_id: cid,
                                            widget_id: wid,
                                            result: res,
                                        });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(fid) = ca.remove_folder {
                                if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.active_conv_id.clone()) {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = c.remove_conversation_folder(&cid, &fid).await;
                                        if let Ok(v) = c.team_chat(&cid, "main").await {
                                            let _ = tx.send(AppEvent::TeamChatLoaded { conv_id: cid, result: Ok(v) });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some(aid) = ca.open_artifact {
                                self.open_cowork_artifact_in_app(ctx, &aid);
                            }
                            if let Some(url) = ca.open_url {
                                self.open_cowork_url_in_app_or_browser(ctx, &url);
                            }
                            if let Some((title, html)) = ca.open_html_preview {
                                self.chat_state.active_widget_viewer = None;
                                self.chat_state.asset_webview_error = None;
                                self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
                                    key: format!("html:{}", uuid::Uuid::new_v4().simple()),
                                    title: if title.trim().is_empty() { "HTML Preview".into() } else { title },
                                    subtitle: String::new(),
                                    badge: "HTML".into(),
                                    html: Some(html),
                                    url: None,
                                    external_url: None,
                                    loading: false,
                                    error: None,
                                });
                            }
                            if let Some(url) = ca.open_external_url {
                                if url.starts_with("http://") || url.starts_with("https://") || url.starts_with("file:///") {
                                    open_url(&url);
                                } else if url.starts_with("/api/") && !self.session.server_url.is_empty() {
                                    open_url(&format!("{}{url}", self.session.server_url.trim_end_matches('/')));
                                }
                            }
                            if let Some((title, html)) = ca.open_external_html {
                                let dir = std::env::temp_dir().join("pikpam-previews");
                                let _ = std::fs::create_dir_all(&dir);
                                let safe_name: String = title
                                    .chars()
                                    .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                                    .take(36)
                                    .collect();
                                let file = dir.join(format!("{}_{}.html", safe_name, uuid::Uuid::new_v4().simple()));
                                if std::fs::write(&file, html.as_bytes()).is_ok() {
                                    open_url(&format!("file:///{}", file.to_string_lossy().replace('\\', "/")));
                                }
                            }
                            if ca.toggle_dictation {
                                self.start_voice_dictation();
                            }
                            if ca.toggle_voice_mode {
                                if self.voice_state.active {
                                    self.end_voice_call();
                                } else {
                                    self.start_voice_call();
                                }
                            }
                            if let Some(va) = ca.voice_action {
                                self.handle_voice_action(va);
                            }
                            for url in ca.fetch_image_urls {
                                if let Some(b64_part) = url.strip_prefix("data:image/").and_then(|s| s.split_once(";base64,")).map(|(_, b)| b) {
                                    use base64::Engine as _;
                                    let res = base64::engine::general_purpose::STANDARD
                                        .decode(b64_part.trim())
                                        .map_err(|e| e.to_string());
                                    let _ = self.tx.send(AppEvent::PreviewImageLoaded { url, result: res });
                                    ctx.request_repaint();
                                } else if crate::ui::widget_webview::parse_local_file_path(&url).is_some() {
                                    let res = crate::ui::widget_webview::read_local_preview_file(&url, 12 * 1024 * 1024)
                                        .map(|(_, _, bytes)| bytes);
                                    let _ = self.tx.send(AppEvent::PreviewImageLoaded { url, result: res });
                                    ctx.request_repaint();
                                } else if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.fetch_url_bytes(&url).await;
                                        let _ = tx.send(AppEvent::PreviewImageLoaded { url, result: res });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.chat_state.image_loading.remove(&url);
                                    self.chat_state.image_failed.insert(url);
                                }
                            }
                            if let Some(card_act) = ca.card_action {
                                if let Some((req_id, act, resp, reviewed_args, rem_chief, chief_pat, chief_scope)) = card_act.resolve_request {
                                    self.dismissed_request_ids.insert(req_id.clone());
                                    if let Some(client) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let rid_ev = req_id.clone();
                                        self.rt.spawn(async move {
                                            let r = client.resolve_team_request_full(&req_id, &act, resp.as_deref(), None, None, reviewed_args, rem_chief, chief_pat.as_deref(), chief_scope.as_deref()).await;
                                            let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: r });
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some((aid, service, req_id)) = card_act.connect_app {
                                    if matches!(service.to_ascii_lowercase().as_str(), "mail" | "mailbox" | "imap") {
                                        self.active_tab = RailTab::Mail;
                                        self.mail_state.open_connect_modal((!aid.is_empty()).then_some(aid), Some(req_id));
                                        self.fetch_mail_accounts();
                                    } else if let Some((svc, cfg)) = self.connected_apps.as_ref().and_then(|ca| {
                                        ca.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&service)).and_then(|s| {
                                            crate::ui::connections::service_requires_credential_modal(s)
                                                .map(|cfg| (s.clone(), cfg))
                                        })
                                    }) {
                                        self.secondary_state.connections.cred_modal =
                                            crate::ui::connections::AppCredentialModalState::open_for_request(
                                                &svc,
                                                &cfg,
                                                &aid,
                                                Some(req_id),
                                            );
                                    } else if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        self.rt.spawn(async move {
                                            match c.connect_app(&service, &aid, Some(&req_id)).await {
                                                Ok(res) => {
                                                    let _ = tx.send(AppEvent::AppConnectResult {
                                                        request_id: Some(req_id),
                                                        url: res.url.or(res.redirect_url),
                                                        status: res.status,
                                                        error: None,
                                                    });
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::AppConnectResult {
                                                        request_id: Some(req_id),
                                                        url: None,
                                                        status: None,
                                                        error: Some(e),
                                                    });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some((aid, acc_id, req_id)) = card_act.assign_existing_app {
                                    self.dismissed_request_ids.insert(req_id.clone());
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let rid_ev = req_id.clone();
                                        self.rt.spawn(async move {
                                            match c.assign_app_account_with_request(&aid, &acc_id, Some(&req_id)).await {
                                                Ok(()) => {
                                                    let _ = tx.send(AppEvent::ConnectedAppsLoaded(c.connected_apps(&aid, "").await));
                                                    let _ = tx.send(AppEvent::Toast {
                                                        title: "Account connected".into(),
                                                        message: "Assigned the existing account to this teammate.".into(),
                                                        is_error: false,
                                                    });
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: Err(e) });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some(aid) = card_act.open_manage_apps {
                                    if let Some(ag) = self.agents.iter().find(|a| a.id == aid).cloned() {
                                        self.active_tab = RailTab::Agents;
                                        self.agent_editor.open_edit(&ag);
                                        self.agent_editor.active_tab = crate::ui::agent_editor::EditorTab::ConnectedApps;
                                        self.refresh_connected_apps_for_agent(ag.id);
                                    }
                                }
                                if card_act.open_local_link_settings {
                                    self.active_tab = RailTab::Settings;
                                    self.secondary_state.settings_tab = crate::ui::views::SettingsSection::LocalLinkHost;
                                    self.load_settings_console_data();
                                }
                                if let Some((req_id, label, prov, url, tok, vp, setup_json, values)) = card_act.submit_credential {
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let rid_ev = req_id.clone();
                                        self.rt.spawn(async move {
                                            let save_r = if let Some(ref setup) = setup_json {
                                                c.save_credential_for_request(&req_id, setup, Some(&tok), values.as_ref()).await
                                            } else {
                                                c.save_custom_connection_quick(&label, &prov, &url, &tok, &vp).await
                                            };
                                            match save_r {
                                                Ok(conn_id) => {
                                                    let r = c.resolve_team_request_full(&req_id, "provide", Some("Connected"), Some(&conn_id), setup_json.as_deref(), None, false, None, None).await;
                                                    let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: r });
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: Err(e) });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    } else {
                                        self.chat_state.cards.submitting_ids.remove(&req_id);
                                        self.chat_state.cards.card_errors.insert(req_id, "Connect to a server first.".into());
                                        self.show_toast("Offline", "Connect to a server first.", true);
                                    }
                                }
                                if let Some((req_id, base_url)) = card_act.probe_ssh_host_key {
                                    self.ssh_fingerprints.insert(req_id.clone(), (base_url.clone(), Err("Checking server key...".into())));
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        self.rt.spawn(async move {
                                            let res = c.probe_ssh_host_key(&req_id, &base_url).await;
                                            let _ = tx.send(AppEvent::SshHostKeyProbed { request_id: req_id, result: res });
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some((req_id, label, base_url, pw, fp)) = card_act.submit_ssh_credential {
                                    self.dismissed_request_ids.insert(req_id.clone());
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let rid_ev = req_id.clone();
                                        self.rt.spawn(async move {
                                            match c.save_ssh_credential_for_request(&req_id, &label, &base_url, &pw, &fp).await {
                                                Ok(conn_id) => {
                                                    let r = c.resolve_team_request_full(&req_id, "provide", Some("Connected"), Some(&conn_id), None, None, false, None, None).await;
                                                    let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: r });
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: Err(e) });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some((req_id, setup_json, values, terms)) = card_act.submit_browser_auth {
                                    self.dismissed_request_ids.insert(req_id.clone());
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let rid_ev = req_id.clone();
                                        self.rt.spawn(async move {
                                            let r = c.submit_browser_auth_for_request(&req_id, &setup_json, &values, &terms).await;
                                            let _ = tx.send(AppEvent::ResolveRequestResult { request_id: rid_ev, result: r });
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                            }
                            if let Some(comp_act) = ca.computer_action {
                                if let Some(aid) = comp_act.open_in_browser.map(|(a, h)| (a, h)) {
                                    let (agent_id, use_host) = aid;
                                    if !self.session.server_url.is_empty() {
                                        let base = self.session.server_url.trim_end_matches('/');
                                        let enc = crate::api::pikpam::urlencoding_component(&agent_id);
                                        let url = if use_host {
                                            format!("{base}/api/host-desktop/view?agentId={enc}")
                                        } else {
                                            format!("{base}/api/cowork/agents/{enc}/computer/view")
                                        };
                                        open_url(&url);
                                    } else {
                                        self.show_toast("Offline", "Connect to a server to open the full desktop.", true);
                                    }
                                }
                                let mut wait_for_link_hello = false;
                                if comp_act.use_host.is_some() && crate::local_link::is_cloud_mode(&self.session.server_mode) {
                                    let link_st = self.native_local_link.status();
                                    if link_st.configured && !link_st.policy.allow_screen_control {
                                        self.native_local_link.update_policy_bool("allowScreenControl", true);
                                        wait_for_link_hello = true;
                                    }
                                }
                                let simple_act = comp_act
                                    .start
                                    .map(|a| (a, "start", "Starting computer..."))
                                    .or_else(|| comp_act.stop.map(|a| (a, "stop", "Computer stopped.")))
                                    .or_else(|| comp_act.use_private.map(|a| (a, "use-private", "Switched to private desktop.")))
                                    .or_else(|| comp_act.use_host.map(|a| (a, "use-host", "Live PC preview started.")))
                                    .or_else(|| comp_act.take_control.map(|a| (a, "take-control", "You now have control.")))
                                    .or_else(|| comp_act.return_control.map(|a| (a, "return-control", "Returned control to agent.")));
                                if let Some((aid, act_name, ok_msg)) = simple_act {
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        let aid_ev = aid.clone();
                                        let msg = ok_msg.to_string();
                                        let should_refresh = matches!(act_name, "start" | "use-host" | "take-control" | "return-control");
                                        self.rt.spawn(async move {
                                            if wait_for_link_hello {
                                                tokio::time::sleep(Duration::from_millis(450)).await;
                                            }
                                            match c.agent_computer_action(&aid, json!({ "action": act_name })).await {
                                                Ok(resp) => {
                                                    let is_now_running = resp
                                                        .computer
                                                        .as_ref()
                                                        .is_some_and(|s| s.state.eq_ignore_ascii_case("running"));
                                                    let _ = tx.send(AppEvent::ComputerActionResult {
                                                        agent_id: aid_ev.clone(),
                                                        status: resp.computer,
                                                        message: Some(msg),
                                                        error: resp.error,
                                                    });
                                                    if should_refresh && is_now_running {
                                                        tokio::time::sleep(Duration::from_millis(180)).await;
                                                        if let Ok(shot) = c.agent_computer_screenshot(&aid_ev).await {
                                                            use base64::Engine as _;
                                                            let b64 = shot.image_base64.or(shot.png_base64);
                                                            let bytes = b64.and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok());
                                                            let _ = tx.send(AppEvent::ComputerFrameLoaded {
                                                                agent_id: aid_ev,
                                                                status: shot.computer,
                                                                image_bytes: bytes,
                                                                error: shot.error,
                                                            });
                                                        }
                                                    }
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ComputerActionResult {
                                                        agent_id: aid_ev,
                                                        status: None,
                                                        message: None,
                                                        error: Some(e),
                                                    });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    } else {
                                        self.show_toast("Offline", "Connect to a server to control the computer.", true);
                                    }
                                }
                                if let Some((aid, input_val)) = comp_act.send_input {
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        self.rt.spawn(async move {
                                            match c.agent_computer_action(&aid, json!({ "action": "input", "input": input_val })).await {
                                                Ok(resp) => {
                                                    if resp.error.is_some() || resp.ok == Some(false) {
                                                        let _ = tx.send(AppEvent::ComputerActionResult {
                                                            agent_id: aid.clone(),
                                                            status: resp.computer,
                                                            message: None,
                                                            error: Some(resp.error.unwrap_or_else(|| "Computer input was rejected.".into())),
                                                        });
                                                    } else {
                                                        tokio::time::sleep(Duration::from_millis(120)).await;
                                                        if let Ok(shot) = c.agent_computer_screenshot(&aid).await {
                                                            use base64::Engine as _;
                                                            let b64 = shot.image_base64.or(shot.png_base64);
                                                            let bytes = b64.and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok());
                                                            let _ = tx.send(AppEvent::ComputerFrameLoaded {
                                                                agent_id: aid,
                                                                status: shot.computer,
                                                                image_bytes: bytes,
                                                                error: shot.error,
                                                            });
                                                        }
                                                    }
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ComputerActionResult {
                                                        agent_id: aid,
                                                        status: None,
                                                        message: None,
                                                        error: Some(e),
                                                    });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    }
                                }
                                if let Some(aid) = comp_act.fetch_frame {
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        self.rt.spawn(async move {
                                            use base64::Engine as _;
                                            match c.agent_computer_screenshot(&aid).await {
                                                Ok(resp) => {
                                                    let b64 = resp.image_base64.or(resp.png_base64);
                                                    let bytes = b64.and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok());
                                                    let _ = tx.send(AppEvent::ComputerFrameLoaded {
                                                        agent_id: aid,
                                                        status: resp.computer,
                                                        image_bytes: bytes,
                                                        error: resp.error,
                                                    });
                                                }
                                                Err(e) => {
                                                    let _ = tx.send(AppEvent::ComputerFrameLoaded {
                                                        agent_id: aid,
                                                        status: None,
                                                        image_bytes: None,
                                                        error: Some(e),
                                                    });
                                                }
                                            }
                                            ctx_c.request_repaint();
                                        });
                                    } else {
                                        self.computer_state.in_flight = false;
                                    }
                                }
                                if let Some(aid) = comp_act.poll_status {
                                    if let Some(c) = self.gitu_client.clone() {
                                        let tx = self.tx.clone();
                                        let ctx_c = ctx.clone();
                                        self.rt.spawn(async move {
                                            if let Ok(st) = c.get_agent_computer(&aid).await {
                                                let _ = tx.send(AppEvent::ComputersUpdated(vec![st]));
                                                ctx_c.request_repaint();
                                            }
                                        });
                                    }
                                }
                            }
                            if let Some((prov, model)) = ca.save_model {
                                self.apply_model_selection_immediately(ctx, &prov, &model, true);
                            }
                        }
                        RailTab::Code => {
                            let active_run = self.coding_state.active_run_id.as_ref().and_then(|rid| {
                                self.active_run_detail
                                    .as_ref()
                                    .filter(|r| &r.run_id == rid)
                                    .or_else(|| self.runs.iter().find(|r| &r.run_id == rid))
                            });
                            let events = self
                                .coding_state
                                .active_run_id
                                .as_ref()
                                .and_then(|id| self.run_events.get(id))
                                .map(Vec::as_slice)
                                .unwrap_or(&[]);
                            let frames = self
                                .coding_state
                                .active_run_id
                                .as_ref()
                                .and_then(|id| self.run_frames.get(id))
                                .map(Vec::as_slice)
                                .unwrap_or(&[]);
                            let checkpoints = self
                                .coding_state
                                .active_run_id
                                .as_ref()
                                .and_then(|id| self.run_checkpoints.get(id))
                                .map(Vec::as_slice)
                                .unwrap_or(&[]);
                            let ca = show_coding_view_with_logos(
                                ctx,
                                &mut self.coding_state,
                                &self.projects,
                                &self.runs,
                                active_run,
                                events,
                                frames,
                                self.git_status.as_ref(),
                                &self.git_diff,
                                checkpoints,
                                self.models_catalog.as_ref(),
                                &self.specialists,
                                &mut self.app_logos,
                                &self.session.server_url,
                                &self.session.server_mode,
                                time,
                            );
                            if !ca.fetch_logo_urls.is_empty() {
                                self.request_app_logos(ca.fetch_logo_urls);
                            }
                            for (key, src) in ca.fetch_images {
                                if let Some(b64_part) = src
                                    .strip_prefix("data:image/")
                                    .and_then(|s| s.split_once(";base64,"))
                                    .map(|(_, b)| b.to_string())
                                {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn_blocking(move || {
                                        use base64::Engine as _;
                                        let compact: String = b64_part
                                            .chars()
                                            .filter(|c| !c.is_ascii_whitespace())
                                            .collect();
                                        let res = base64::engine::general_purpose::STANDARD
                                            .decode(&compact)
                                            .map_err(|e| e.to_string());
                                        let _ = tx.send(AppEvent::CodingImageLoaded {
                                            key,
                                            result: res,
                                        });
                                        ctx_c.request_repaint();
                                    });
                                } else if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.fetch_url_bytes(&src).await;
                                        let _ = tx.send(AppEvent::CodingImageLoaded {
                                            key,
                                            result: res,
                                        });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.coding_state.image_loading.remove(&key);
                                    self.coding_state.image_failed.insert(key);
                                }
                            }
                            if let Some(p) = ca.add_project_path {
                                self.add_selected_folder(p);
                            }
                            if let Some(name) = ca.create_project {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::ProjectAdded(c.create_project(&name).await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((path, name, delete_files)) = ca.remove_project {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let result = c.remove_project(&path, &name, delete_files).await;
                                        let _ = tx.send(AppEvent::ProjectRemoved { path, result });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.show_toast("Offline", "Connect to a server first to remove projects.", true);
                                }
                            }
                            if let Some(p) = ca.select_project {
                                self.git_diff.clear();
                                if self.projects.iter().any(|proj| proj.local_pc && proj.path == p) {
                                    self.git_status = None;
                                } else {
                                    self.refresh_git_status(p);
                                }
                            }
                            if ca.open_cloud_chat {
                                self.active_tab = RailTab::Chat;
                            }
                            if ca.open_providers_settings {
                                self.active_tab = RailTab::Settings;
                                self.secondary_state.settings_tab = crate::ui::views::SettingsSection::ProvidersModels;
                                self.load_settings_console_data();
                            }
                            if ca.refresh_models {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((prov, model)) = ca.save_model {
                                self.apply_model_selection_immediately(ctx, &prov, &model, false);
                            }
                            if ca.open_specialists_config {
                                self.active_tab = RailTab::Agents;
                                self.secondary_state.agents_section = "specialists".to_string();
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::SpecialistsLoaded(c.list_specialists().await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if ca.open_tag_picker {
                                self.tag_picker.open_picker(
                                    TagContextKind::CodingRun,
                                    &self.session.server_mode,
                                    &self.projects,
                                );
                            }
                            if let Some(folder) = ca.untag_folder {
                                if let (Some(c), Some(rid)) = (self.gitu_client.clone(), self.coding_state.active_run_id.clone()) {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.untag_run_folder(&rid, &folder).await;
                                        let _ = tx.send(AppEvent::RunFoldersUpdated { run_id: rid, result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((folder, writable)) = ca.set_folder_writable {
                                if let (Some(c), Some(rid)) = (self.gitu_client.clone(), self.coding_state.active_run_id.clone()) {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.set_run_folder_writable(&rid, &folder, writable).await;
                                        let _ = tx.send(AppEvent::RunFoldersUpdated { run_id: rid, result: res });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(rid) = ca.select_run {
                                self.select_coding_run(rid);
                            }
                            if ca.new_run_mode {
                                if let Some(cancel) = self.run_cancel.take() {
                                    let _ = cancel.send(true);
                                }
                                self.active_run_detail = None;
                            }
                            if let Some(rid) = ca.delete_run {
                                if let Some(c) = self.gitu_client.clone() {
                                    self.runs.retain(|r| r.run_id != rid);
                                    if self.coding_state.active_run_id.as_deref() == Some(rid.as_str()) {
                                        if let Some(cancel) = self.run_cancel.take() {
                                            let _ = cancel.send(true);
                                        }
                                        self.coding_state.active_run_id = None;
                                        self.active_run_detail = None;
                                    }
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        if let Err(e) = c.delete_run(&rid).await {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some((goal, proj, mode, prov, model, eff, specialist, files)) = ca.start_run {
                                if let Some(c) = self.gitu_client.clone() {
                                    let pending_tags = std::mem::take(&mut self.coding_state.pending_tagged_folders);
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let r = c.start_run(&goal, &proj, &mode, prov.as_deref(), model.as_deref(), Some(&eff), specialist.as_deref(), &files).await;
                                        if let Ok(ref rid) = r {
                                            for folder in pending_tags {
                                                let _ = c.tag_run_folder(rid, &folder).await;
                                            }
                                        }
                                        let _ = tx.send(AppEvent::RunStarted(r));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.show_toast("Offline", "Connect to a server to start coding runs.", true);
                                }
                            }
                            if let Some((rid, text, mode, prov, model, eff, files)) = ca.send_run_msg {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.send_run_message(&rid, &text, Some(&mode), prov.as_deref(), model.as_deref(), Some(&eff), &files).await;
                                        if let Err(e) = res {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(rid) = ca.stop_run {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.stop_run(&rid).await {
                                            Ok(()) => {
                                                let _ = tx.send(AppEvent::RunActionResult { message: "Run stopped.".into(), ok: true });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(text) = ca.refine_prompt {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.refine_prompt(&text, "message").await;
                                        let _ = tx.send(AppEvent::RefineComposerResult { is_coding: true, result: res });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.coding_state.refining_prompt = false;
                                    self.show_toast("Offline", "Connect to a server to refine prompts.", true);
                                }
                            }
                            if let Some((aid, ok)) = ca.resolve_approval {
                                if let Some(det) = self.active_run_detail.as_mut() {
                                    det.pending_approvals.retain(|a| a.id != aid);
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        if let Err(e) = c.resolve_approval(&aid, ok).await {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some((rid, ok, note)) = ca.resolve_plan_review {
                                if let Some(det) = self.active_run_detail.as_mut() {
                                    if det.pending_plan_review.as_ref().is_some_and(|p| p.id == rid) {
                                        det.pending_plan_review = None;
                                    }
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        if let Err(e) = c.resolve_plan_review(&rid, ok, note.as_deref()).await {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some((aid, ans)) = ca.submit_answers {
                                if let Some(det) = self.active_run_detail.as_mut() {
                                    if det.pending_questions.as_ref().is_some_and(|p| p.id == aid) {
                                        det.pending_questions = None;
                                    }
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        if let Err(e) = c.submit_answer(&aid, ans).await {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some(conn) = ca.submit_connection {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c
                                            .submit_run_connection(
                                                &conn.run_id,
                                                conn.existing_connection_id.as_deref(),
                                                &conn.label,
                                                &conn.provider,
                                                &conn.base_url,
                                                conn.documentation_url.as_deref(),
                                                &conn.validation_path,
                                                &conn.capabilities,
                                                &conn.token,
                                            )
                                            .await;
                                        if let Err(e) = res {
                                            let _ = tx.send(AppEvent::RunActionResult { message: e, ok: false });
                                            ctx_c.request_repaint();
                                        }
                                    });
                                }
                            }
                            if let Some(p) = ca.refresh_git {
                                self.refresh_git_status(p);
                            }
                            if let Some((p, f)) = ca.request_diff {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::GitDiffLoaded(c.git_diff(&p, f.as_deref()).await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((p, msg)) = ca.git_commit {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let (ok, message) = match c.git_commit(&p, &msg).await {
                                            Ok(()) => (true, "Changes committed.".into()),
                                            Err(e) => (false, e),
                                        };
                                        let _ = tx.send(AppEvent::GitActionResult { message, ok });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(p) = ca.git_push {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let (ok, message) = match c.git_push(&p).await {
                                            Ok(()) => (true, "Pushed to remote.".into()),
                                            Err(e) => (false, e),
                                        };
                                        let _ = tx.send(AppEvent::GitActionResult { message, ok });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(rid) = ca.load_checkpoints {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let cps = c.run_checkpoints(&rid).await;
                                        let _ = tx.send(AppEvent::RunCheckpointsLoaded { run_id: rid, result: cps });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((rid, cid)) = ca.restore_checkpoint {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let (ok, message) = match c.restore_checkpoint(&rid, &cid).await {
                                            Ok(()) => (true, "Checkpoint restored.".into()),
                                            Err(e) => (false, e),
                                        };
                                        let _ = tx.send(AppEvent::RunActionResult { message, ok });
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if ca.refresh_runs {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = tx.send(AppEvent::RunsLoaded(c.list_runs().await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if ca.browser_fetch {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.server_browser_screenshot().await {
                                            Ok(resp) => {
                                                use base64::Engine as _;
                                                let bytes = resp.screenshot.as_ref().and_then(|s| {
                                                    base64::engine::general_purpose::STANDARD.decode(s.png_base64.trim()).ok()
                                                });
                                                let mut st = resp.screenshot.and_then(|s| s.state);
                                                if let Some(s) = st.as_mut() {
                                                    if s.control.is_empty() {
                                                        s.control = resp.control.clone();
                                                    }
                                                }
                                                let _ = tx.send(AppEvent::CodingBrowserFrameLoaded {
                                                    image_bytes: bytes,
                                                    state: st,
                                                    error: None,
                                                });
                                            }
                                            Err(err) => {
                                                let _ = tx.send(AppEvent::CodingBrowserFrameLoaded {
                                                    image_bytes: None,
                                                    state: None,
                                                    error: Some(err),
                                                });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.coding_state.browser.in_flight = false;
                                    self.coding_state.browser.last_error = Some("Connect to a server to use the Coding Agent Browser.".into());
                                }
                            }
                            if let Some(cmd) = ca.browser_cmd {
                                if let Some(c) = self.gitu_client.clone() {
                                    let needs_user = matches!(
                                        cmd,
                                        CodingBrowserCommand::Navigate(_)
                                            | CodingBrowserCommand::Back
                                            | CodingBrowserCommand::Forward
                                            | CodingBrowserCommand::Reload
                                            | CodingBrowserCommand::Click(_, _)
                                            | CodingBrowserCommand::Scroll(_, _, _)
                                            | CodingBrowserCommand::Type(_)
                                            | CodingBrowserCommand::Press(_)
                                            | CodingBrowserCommand::SetViewport(_, _)
                                    ) && self.coding_state.browser.control != "user";
                                    let payload = match cmd {
                                        CodingBrowserCommand::Navigate(url) => json!({ "action": "navigate", "url": url }),
                                        CodingBrowserCommand::Back => json!({ "action": "back" }),
                                        CodingBrowserCommand::Forward => json!({ "action": "forward" }),
                                        CodingBrowserCommand::Reload => json!({ "action": "reload" }),
                                        CodingBrowserCommand::Restart => json!({ "action": "restart" }),
                                        CodingBrowserCommand::TakeControl => json!({ "action": "take-control" }),
                                        CodingBrowserCommand::ReturnControl => json!({ "action": "return-control" }),
                                        CodingBrowserCommand::Click(x, y) => json!({ "action": "click", "x": x, "y": y }),
                                        CodingBrowserCommand::Scroll(x, y, dy) => json!({ "action": "scroll", "x": x, "y": y, "deltaY": dy }),
                                        CodingBrowserCommand::Type(text) => json!({ "action": "type", "text": text }),
                                        CodingBrowserCommand::Press(key) => json!({ "action": "press", "key": key }),
                                        CodingBrowserCommand::SetViewport(w, h) => json!({ "action": "viewport", "width": w, "height": h }),
                                    };
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        if needs_user {
                                            let _ = c.server_browser_action(json!({ "action": "take-control" })).await;
                                        }
                                        match c.server_browser_action(payload).await {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::CodingBrowserActionResult { state: r.state, error: None });
                                                tokio::time::sleep(Duration::from_millis(120)).await;
                                                if let Ok(fr) = c.server_browser_screenshot().await {
                                                    use base64::Engine as _;
                                                    let bytes = fr.screenshot.as_ref().and_then(|s| {
                                                        base64::engine::general_purpose::STANDARD.decode(s.png_base64.trim()).ok()
                                                    });
                                                    let st = fr.screenshot.and_then(|s| s.state);
                                                    let _ = tx.send(AppEvent::CodingBrowserFrameLoaded {
                                                        image_bytes: bytes,
                                                        state: st,
                                                        error: None,
                                                    });
                                                }
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::CodingBrowserActionResult { state: None, error: Some(e) });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.show_toast("Offline", "Connect to a server to control the Coding Agent Browser.", true);
                                }
                            }
                        }
                        RailTab::Workflows => {
                            let inbox_rooms = self
                                .inbox_state
                                .as_ref()
                                .map(|s| s.rooms.as_slice())
                                .unwrap_or(&[]);
                            let wa = show_workflows(
                                ctx,
                                &mut self.workflow_state,
                                &mut self.prefs.saved_workflows,
                                &self.agents,
                                &self.conversations,
                                self.models_catalog.as_ref(),
                                &self.mail_accounts,
                                &self.projects,
                                inbox_rooms,
                                self.connected_apps.as_ref(),
                                &self.workflow_triggers,
                                &mut self.app_logos,
                                time,
                            );
                            self.request_app_logos(wa.fetch_logo_urls);
                            if wa.dirty {
                                let _ = save_prefs(&self.prefs);
                            }
                            if wa.stop_run {
                                if let Some(cancel) = &self.workflow_run_cancel {
                                    cancel.store(true, std::sync::atomic::Ordering::Relaxed);
                                }
                                self.show_toast("Workflow", "Stopping running workflow…", false);
                            }
                            if let Some((wf_idx, start_node)) = wa.run_workflow_graph {
                                self.start_workflow_execution(wf_idx, start_node, false);
                            }
                            if let Some((wf_idx, node_id)) = wa.run_single_node {
                                self.start_workflow_execution(wf_idx, Some(node_id), true);
                            }
                            if let Some(wf_idx) = wa.sync_schedule_index {
                                self.sync_workflow_schedule(wf_idx, None);
                            }
                            if let Some(wf_idx) = wa.test_trigger_index {
                                self.test_workflow_event_trigger(wf_idx);
                            }
                            if let Some((wf_idx, enabled)) = wa.toggle_enabled {
                                let is_ev = self
                                    .prefs
                                    .saved_workflows
                                    .get(wf_idx)
                                    .is_some_and(crate::workflow_runner::is_event_trigger_workflow);
                                let linked = self
                                    .prefs
                                    .saved_workflows
                                    .get(wf_idx)
                                    .is_some_and(|w| w.source.is_some() && w.source_id.is_some());
                                if is_ev || linked || enabled {
                                    self.sync_workflow_schedule(wf_idx, Some(enabled));
                                }
                            }
                            if let Some(wf_id) = wa.delete_trigger_workflow_id {
                                self.workflow_triggers.retain(|t| t.workflow_id != wf_id);
                                if let Some(client) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let _ = client.delete_workflow_trigger(&wf_id).await;
                                        let _ = tx.send(AppEvent::WorkflowTriggersLoaded(client.workflow_triggers().await));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((src, sid)) = wa.delete_schedule {
                                if let Some(client) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match client.delete_schedule(&src, &sid).await {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::SchedulesLoaded(Ok(r)));
                                                let _ = tx.send(AppEvent::ScheduleActionResult {
                                                    message: "Deleted synced schedule from server.".into(),
                                                    ok: true,
                                                });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                        }
                        RailTab::Agents => {
                            let sa = show_agents_view(
                                ctx,
                                &mut self.secondary_state,
                                &self.agents,
                                &self.specialists,
                                self.models_catalog.as_ref(),
                                &self.skills,
                                self.connected_apps.as_ref(),
                                &mut self.app_logos,
                                time,
                            );
                            self.handle_secondary_action(sa);
                        }
                        RailTab::Channels => {
                            let msgs = self.secondary_state.selected_inbox_room_id.as_ref().and_then(|rid| self.inbox_messages.get(rid)).map(Vec::as_slice).unwrap_or(&[]);
                            let ws = self.secondary_state.selected_inbox_room_id.as_ref().and_then(|rid| self.inbox_workspaces.get(rid));
                            let sa = crate::ui::inbox::show_inbox_view(
                                ctx,
                                &mut self.secondary_state,
                                self.inbox_state.as_ref(),
                                msgs,
                                ws,
                                &self.projects,
                                &mut self.app_logos,
                                time,
                            );
                            self.handle_secondary_action(sa);
                        }
                        RailTab::Calendar => {
                            let ca = show_calendar_view(
                                ctx,
                                &mut self.calendar_state,
                                &self.schedules_items,
                                &self.agents,
                                &self.schedules_tz,
                                time,
                            );
                            if ca.refresh {
                                self.fetch_schedules();
                            }
                            if let Some((src, sid, enabled)) = ca.toggle_enabled {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.update_schedule(&src, &sid, Some(enabled), None, None).await {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::SchedulesLoaded(Ok(r)));
                                                let _ = tx.send(AppEvent::ScheduleActionResult {
                                                    message: if enabled { "Schedule resumed.".into() } else { "Schedule paused.".into() },
                                                    ok: true,
                                                });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((src, sid)) = ca.run_now {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.run_schedule_now(&src, &sid).await {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::SchedulesLoaded(Ok(r)));
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: "Schedule triggered.".into(), ok: true });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some((src, sid)) = ca.delete {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.delete_schedule(&src, &sid).await {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::SchedulesLoaded(Ok(r)));
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: "Schedule removed.".into(), ok: true });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(req) = ca.create_schedule {
                                if let Some(c) = self.gitu_client.clone() {
                                    self.pending_schedule_create = true;
                                    let tz = self.schedules_tz.clone();
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c
                                            .create_schedule_full(
                                                &req.source,
                                                &req.title,
                                                &req.goal,
                                                &req.recurrence,
                                                req.every.as_deref(),
                                                req.at_time.as_deref(),
                                                req.days_of_week.as_deref(),
                                                req.run_at.as_deref(),
                                                req.agent_id.as_deref(),
                                                None,
                                                (!tz.is_empty()).then_some(tz.as_str()),
                                            )
                                            .await
                                        {
                                            Ok(r) => {
                                                let _ = tx.send(AppEvent::SchedulesLoaded(Ok(r)));
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: "Schedule saved to calendar.".into(), ok: true });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::ScheduleActionResult { message: e, ok: false });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.calendar_state.create_open = true;
                                    self.show_toast("Offline", "Connect to a server to create schedules.", true);
                                }
                            }
                            if let Some(cid) = ca.jump_to_conversation {
                                self.select_conversation(cid);
                            }
                        }
                        RailTab::Mail => {
                            let ma = show_mail_view(
                                ctx,
                                &mut self.mail_state,
                                &self.mail_accounts,
                                &self.mail_folders,
                                &self.mail_messages,
                                self.mail_detail.as_ref(),
                                &self.agents,
                            );
                            if ma.refresh_accounts {
                                self.fetch_mail_accounts();
                            }
                            if let Some(addr) = ma.detect_mail {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.mail_detect(&addr).await;
                                        let _ = tx.send(AppEvent::MailDetectResult(res));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.mail_state.connect_detecting = false;
                                    self.mail_state.connect_error = Some("Connect to a server to auto-detect mail settings.".into());
                                }
                            }
                            if let Some(payload) = ma.connect_mail {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.mail_connect(&payload).await;
                                        let _ = tx.send(AppEvent::MailConnectResult(res));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.mail_state.connect_submitting = false;
                                    self.mail_state.connect_error = Some("Connect to a server to add a mailbox.".into());
                                }
                            }
                            if let Some((aid, acc_id, req_id)) = ma.assign_existing_mail {
                                let return_to_chat = req_id.is_some();
                                if let Some(ref rid) = req_id {
                                    self.dismissed_request_ids.insert(rid.clone());
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.assign_app_account_with_request(&aid, &acc_id, req_id.as_deref()).await {
                                            Ok(()) => {
                                                let _ = tx.send(AppEvent::ConnectedAppsLoaded(c.connected_apps(&aid, "").await));
                                                let _ = tx.send(AppEvent::Toast {
                                                    title: "Mailbox assigned".into(),
                                                    message: "The connected mailbox is now assigned to this teammate.".into(),
                                                    is_error: false,
                                                });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::Toast {
                                                    title: "Assign mailbox failed".into(),
                                                    message: e,
                                                    is_error: true,
                                                });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                    if return_to_chat {
                                        self.active_tab = RailTab::Chat;
                                    }
                                } else {
                                    self.show_toast("Offline", "Connect to a server to assign a mailbox.", true);
                                }
                            }
                            if let Some(aid) = ma.check_mail {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.mail_check(&aid).await;
                                        let _ = tx.send(AppEvent::MailCheckResult(res));
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(aid) = ma.remove_mail {
                                self.mail_accounts.retain(|a| a.id != aid);
                                if self.mail_state.selected_account_id.as_deref() == Some(aid.as_str()) {
                                    self.mail_state.selected_account_id = self.mail_accounts.first().map(|a| a.id.clone());
                                    self.mail_messages.clear();
                                    self.mail_detail = None;
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        match c.mail_remove(&aid).await {
                                            Ok(()) => {
                                                let _ = tx.send(AppEvent::MailAccountsLoaded(c.mail_accounts().await));
                                                let _ = tx.send(AppEvent::Toast {
                                                    title: "Mailbox removed".into(),
                                                    message: "The mailbox was disconnected.".into(),
                                                    is_error: false,
                                                });
                                            }
                                            Err(e) => {
                                                let _ = tx.send(AppEvent::Toast {
                                                    title: "Remove mailbox failed".into(),
                                                    message: e,
                                                    is_error: true,
                                                });
                                            }
                                        }
                                        ctx_c.request_repaint();
                                    });
                                }
                            }
                            if let Some(aid) = ma.load_folders {
                                self.fetch_mail_folders(aid);
                            }
                            if let Some((aid, folder, unread_only, query)) = ma.load_messages {
                                self.fetch_mail_messages(aid, folder, unread_only, query);
                            }
                            if let Some((aid, folder, uid)) = ma.read_message {
                                self.fetch_mail_detail(aid, folder, uid);
                            }
                            if let Some((aid, folder, uid, read)) = ma.mark_read {
                                if let Some(m) = self.mail_messages.iter_mut().find(|m| m.uid == uid) {
                                    m.seen = read;
                                }
                                if let Some(d) = self.mail_detail.as_mut().filter(|d| d.uid == uid) {
                                    d.seen = read;
                                }
                                if let Some(c) = self.gitu_client.clone() {
                                    self.rt.spawn(async move {
                                        let _ = c.mail_mark(&aid, &folder, uid, read).await;
                                    });
                                }
                            }
                            if let Some(req) = ma.send_mail {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c
                                            .mail_send(
                                                &req.account_id,
                                                &req.to,
                                                req.cc.as_deref(),
                                                &req.subject,
                                                &req.text,
                                                req.in_reply_to.as_deref(),
                                                req.references.as_deref(),
                                            )
                                            .await;
                                        let _ = tx.send(AppEvent::MailSendResult(res));
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.mail_state.sending = false;
                                    self.show_toast("Offline", "Connect to a server to send email.", true);
                                }
                            }
                            if ma.open_connections_settings {
                                self.active_tab = RailTab::Settings;
                                self.secondary_state.settings_tab = crate::ui::views::SettingsSection::ConnectionsApps;
                                self.load_settings_console_data();
                            }
                        }
                        RailTab::Activity => {
                            let sa = show_activity_view(ctx, &self.runs, self.usage.as_ref(), &self.busy_agent_ids);
                            self.handle_secondary_action(sa);
                        }
                        RailTab::Files => {
                            let sa = show_library_view(
                                ctx,
                                &mut self.secondary_state,
                                &self.agents,
                                &self.conversations,
                                &self.conv_artifacts,
                                &self.runs,
                                &self.run_events,
                                &self.session.server_url,
                                &self.chat_state.image_textures,
                                &mut self.chat_state.image_loading,
                                &self.chat_state.image_failed,
                                time,
                            );
                            for url in sa.fetch_library_image_urls.iter().cloned() {
                                if let Some(c) = self.gitu_client.clone() {
                                    let tx = self.tx.clone();
                                    let ctx_c = ctx.clone();
                                    self.rt.spawn(async move {
                                        let res = c.fetch_url_bytes(&url).await;
                                        let _ = tx.send(AppEvent::PreviewImageLoaded { url, result: res });
                                        ctx_c.request_repaint();
                                    });
                                } else {
                                    self.chat_state.image_loading.remove(&url);
                                    self.chat_state.image_failed.insert(url);
                                }
                            }
                            if let Some(url) = sa.open_library_url.as_deref() {
                                open_url(url);
                            }
                            if sa.refresh_data {
                                self.refresh_library_assets();
                            }
                            self.handle_secondary_action(sa);
                        }
                        RailTab::Cloud => {
                            let sa = show_cloud_view(ctx, self.account.as_ref(), self.session.active_vps_id.as_deref());
                            self.handle_secondary_action(sa);
                        }
                        RailTab::Offers => {
                            let signed_in = !self.session.pikpam_token.trim().is_empty();
                            let credits_label = self
                                .account
                                .as_ref()
                                .and_then(|a| a.credits.as_ref())
                                .and_then(|c| c.currency_formatted.clone())
                                .filter(|s| !s.trim().is_empty())
                                .unwrap_or_else(|| "—".to_string());
                            let cardholder = self
                                .account
                                .as_ref()
                                .and_then(|a| a.user.as_ref())
                                .map(|u| u.display_name())
                                .unwrap_or_else(|| "Pikpam Member".to_string());
                            let oa = show_offers_view(
                                ctx,
                                &mut self.offers_state,
                                signed_in,
                                &credits_label,
                                &cardholder,
                                time,
                            );
                            if oa.refresh {
                                self.refresh_offers();
                            }
                            if let Some(id) = oa.claim {
                                self.claim_offer(id);
                            }
                            if oa.sign_in {
                                self.onboarding_flow_active = true;
                                self.screen = AppScreen::Onboarding(OnboardingStep::SignIn);
                            }
                            if let Some(url) = oa.open_url.as_deref() {
                                open_url(url);
                            }
                            if oa.open_mobile {
                                self.open_mobile_connect_modal("Android");
                            }
                        }
                        RailTab::Settings => {
                            // On a Cloud Agent the PC side of Local Link is this Windows app's
                            // native bridge; the hub peers still come from the connected server.
                            let combined_local_link;
                            let local_link_view = if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                                let mut combined = self.local_link.clone().unwrap_or_default();
                                combined.client = self.native_local_link.client_status();
                                combined_local_link = combined;
                                Some(&combined_local_link)
                            } else {
                                self.local_link.as_ref()
                            };
                            self.secondary_state.server_installed_version =
                                crate::local_server::installed_server().map(|m| m.version);
                            self.secondary_state.server_update_info = self.server_update_info.clone();
                            self.secondary_state.server_download = self.server_download.clone();
                            self.secondary_state.server_download_busy = self.server_download_busy;
                            self.secondary_state.server_update_checking = self.server_update_checking;
                            self.secondary_state.app_update_progress = self.app_update_progress.clone();
                            self.secondary_state.app_update_ready = self.app_update_ready.clone();
                            self.secondary_state.app_update_checking = self.app_update_checking;
                            self.secondary_state.app_update_applying = self.app_update_applying;
                            self.secondary_state.pikfly_enabled = self.prefs.pikfly_enabled;
                            self.secondary_state.pikfly_mode = self.prefs.pikfly_mode.clone();
                            self.secondary_state.pikfly_allow_drive = self.prefs.pikfly_allow_drive;
                            self.secondary_state.pikfly_speak_replies = self.prefs.pikfly_speak_replies;
                            self.secondary_state.pikfly_live_mode = self.prefs.pikfly_live_mode;
                            self.secondary_state.pikfly_verify_steps = self.prefs.pikfly_verify_steps;
                            self.secondary_state.pikfly_stt_provider = self.prefs.pikfly_stt_provider.clone();
                            if self.secondary_state.pikfly_whisper_url.is_empty() {
                                self.secondary_state.pikfly_whisper_url = self.prefs.pikfly_whisper_url.clone();
                            }
                            self.secondary_state.pikfly_stt_language = self.prefs.pikfly_stt_language.clone();
                            if self.secondary_state.pikfly_private_app.is_empty() && !self.prefs.pikfly_private_app.is_empty() {
                                self.secondary_state.pikfly_private_app = self.prefs.pikfly_private_app.clone();
                            }
                            self.secondary_state.pikfly_excluded_apps = self.prefs.pikfly_excluded_apps.clone();
                            self.secondary_state.pikfly_app_notes = self.prefs.pikfly_app_notes.clone();
                            let signed_in = !self.session.pikpam_token.trim().is_empty()
                                || self.account.is_some();
                            let sa = show_settings_view(
                                ctx,
                                &mut self.secondary_state,
                                self.account.as_ref(),
                                signed_in,
                                &self.session.server_url,
                                &self.session.server_mode,
                                self.connected,
                                &self.prefs.language,
                                &self.prefs.theme,
                                &self.prefs.accent,
                                &self.prefs.ui_scale,
                                self.models_catalog.as_ref(),
                                self.coding_perms.as_ref(),
                                self.team_profile.as_ref(),
                                self.chief_settings.as_ref(),
                                &self.chief_decisions,
                                self.vault.as_ref(),
                                self.connected_apps.as_ref(),
                                &self.custom_connections,
                                &self.agents,
                                &mut self.app_logos,
                                &self.skills,
                                &self.pending_skills,
                                self.learning.as_ref(),
                                self.mcp.as_ref(),
                                local_link_view,
                                self.pair_code.as_ref(),
                                self.host_desktop.as_ref(),
                            );
                            self.handle_secondary_action(sa);
                        }
                    }
                }
            }
        }

        // Modals.
        if self.app_update_prompt_open {
            if let Some(ready) = self.app_update_ready.clone() {
                let mut do_install = false;
                let mut do_later = false;
                egui::Window::new(format!("Update Ready — Pikpam v{}", ready.version))
                    .collapsible(false)
                    .resizable(false)
                    .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                    .show(ctx, |ui| {
                        ui.set_width(400.0);
                        ui.label(
                            egui::RichText::new(format!(
                                "Pikpam v{} has been downloaded and verified ({} · {}).",
                                ready.version,
                                ready.kind.display_label(),
                                crate::local_server::format_bytes(ready.size_bytes)
                            ))
                            .strong(),
                        );
                        ui.add_space(4.0);
                        ui.label(format!(
                            "Current version: v{}  →  New version: v{}",
                            crate::app_updater::CURRENT_APP_VERSION,
                            ready.version
                        ));
                        if !ready.release_notes.trim().is_empty() {
                            ui.add_space(8.0);
                            egui::Frame::group(ui.style()).show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.label(egui::RichText::new(&ready.release_notes).small());
                            });
                        }
                        ui.add_space(8.0);
                        ui.label(
                            "Would you like to install this update now? Pikpam will close, apply the update automatically, and restart.",
                        );
                        ui.add_space(12.0);
                        ui.horizontal(|ui| {
                            let btn_lbl = if self.app_update_applying {
                                "Installing & restarting…"
                            } else {
                                "Update & Restart"
                            };
                            if ui
                                .add_enabled(
                                    !self.app_update_applying,
                                    egui::Button::new(
                                        egui::RichText::new(btn_lbl)
                                            .strong()
                                            .color(crate::theme::ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(crate::theme::ACCENT_WHITE_BTN())
                                    .corner_radius(egui::CornerRadius::same(8)),
                                )
                                .clicked()
                            {
                                do_install = true;
                            }
                            if ui
                                .add_enabled(!self.app_update_applying, egui::Button::new("Later"))
                                .clicked()
                            {
                                do_later = true;
                            }
                            if !ready.release_url.is_empty() && ui.link("Release notes").clicked() {
                                open_url(&ready.release_url);
                            }
                        });
                    });
                if do_install {
                    self.install_ready_app_update();
                } else if do_later {
                    self.app_update_prompt_open = false;
                }
            } else {
                self.app_update_prompt_open = false;
            }
        }

        if self.new_chat_modal_open {
            use crate::theme::{
                bold_font, field_label, medium_font, regular_font, ACCENT_WHITE_BTN,
                ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_INPUT, BORDER_STRONG,
                BORDER_SUBTLE, TEXT_MUTED, TEXT_PRIMARY,
            };
            let mut close_now = ctx.input(|i| i.key_pressed(egui::Key::Escape));
            let mut create_now = false;
            egui::Window::new("new_chat_modal")
                .title_bar(false)
                .collapsible(false)
                .resizable(false)
                .order(egui::Order::Foreground)
                .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                .frame(
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(egui::Stroke::new(1.0, BORDER_STRONG()))
                        .corner_radius(egui::CornerRadius::same(14))
                        .inner_margin(egui::Margin::same(18))
                        .shadow(egui::epaint::Shadow {
                            offset: [0, 14],
                            blur: 34,
                            spread: 0,
                            color: crate::theme::popover_shadow().color,
                        }),
                )
                .show(ctx, |ui| {
                    ui.set_width(390.0);
                    ui.horizontal(|ui| {
                        let heading = if self.new_chat_is_group {
                            "New Group Chat"
                        } else {
                            "New Conversation"
                        };
                        ui.label(egui::RichText::new(heading).font(bold_font(15.5)).color(TEXT_PRIMARY()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add(egui::Button::new(egui::RichText::new("×").font(bold_font(15.0)).color(TEXT_MUTED())).frame(false))
                                .clicked()
                            {
                                close_now = true;
                            }
                        });
                    });
                    ui.add_space(10.0);

                    if self.agents.is_empty() {
                        ui.label(
                            egui::RichText::new("Create an AI agent first before starting a conversation.")
                                .font(regular_font(12.0))
                                .color(TEXT_MUTED()),
                        );
                        ui.add_space(12.0);
                        ui.horizontal(|ui| {
                            if ui.button("Cancel").clicked() {
                                close_now = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Create Agent").font(bold_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN()),
                                )
                                .clicked()
                            {
                                close_now = true;
                                self.active_tab = RailTab::Agents;
                                self.agent_editor.open_create();
                            }
                        });
                        return;
                    }

                    // Mode toggle: Direct Chat vs Group Chat
                    ui.horizontal(|ui| {
                        for (is_grp, lbl) in [(false, "Direct Chat"), (true, "Group Chat")] {
                            let sel = self.new_chat_is_group == is_grp;
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new(lbl)
                                            .font(if sel { bold_font(11.5) } else { medium_font(11.5) })
                                            .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                                    )
                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                    .corner_radius(egui::CornerRadius::same(14))
                                    .min_size(egui::vec2(104.0, 28.0)),
                                )
                                .clicked()
                                && self.new_chat_is_group != is_grp
                            {
                                self.new_chat_is_group = is_grp;
                                if is_grp && self.new_chat_members.len() < 2 {
                                    for ag in &self.agents {
                                        if !self.new_chat_members.contains(&ag.id) {
                                            self.new_chat_members.push(ag.id.clone());
                                            if self.new_chat_members.len() >= 2 {
                                                break;
                                            }
                                        }
                                    }
                                } else if !is_grp && self.new_chat_members.len() > 1 {
                                    self.new_chat_members.truncate(1);
                                }
                            }
                        }
                    });
                    ui.add_space(10.0);

                    // Chat title input (auto-focused, Enter submits)
                    field_label(
                        ui,
                        if self.new_chat_is_group { "Group name" } else { "Conversation name" },
                        false,
                        None,
                    );
                    let title_hint = if self.new_chat_is_group {
                        "e.g. Launch War Room, Product Sync…"
                    } else {
                        "e.g. Q3 Roadmap, Bug Triage…"
                    };
                    let title_resp = ui.add(
                        TextEdit::singleline(&mut self.new_chat_title)
                            .id(Id::new("new_chat_title_input"))
                            .hint_text(title_hint)
                            .desired_width(f32::INFINITY),
                    );
                    if self.new_chat_focus_requested {
                        title_resp.request_focus();
                        self.new_chat_focus_requested = false;
                    }
                    if title_resp.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) {
                        create_now = true;
                    }
                    ui.add_space(10.0);

                    // Member picker (1 agent for Direct, multi-select for Group)
                    field_label(
                        ui,
                        if self.new_chat_is_group {
                            "Select teammates for this group"
                        } else {
                            "Choose teammate"
                        },
                        true,
                        None,
                    );
                    egui::ScrollArea::vertical()
                        .id_salt("new_chat_members_scroll")
                        .max_height(170.0)
                        .show(ui, |ui| {
                            ui.horizontal_wrapped(|ui| {
                                ui.spacing_mut().item_spacing = egui::vec2(6.0, 6.0);
                                for ag in &self.agents {
                                    let selected = self.new_chat_members.contains(&ag.id);
                                    let btn = ui.add(
                                        egui::Button::new(
                                            egui::RichText::new(if selected {
                                                format!("✓ {}", ag.name)
                                            } else {
                                                ag.name.clone()
                                            })
                                            .font(if selected { bold_font(11.5) } else { medium_font(11.5) })
                                            .color(if selected { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                                        )
                                        .fill(if selected { ACCENT_WHITE_BTN() } else { BG_INPUT() })
                                        .stroke(egui::Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(egui::CornerRadius::same(14))
                                        .min_size(egui::vec2(0.0, 28.0)),
                                    );
                                    if btn.clicked() {
                                        if self.new_chat_is_group {
                                            if selected {
                                                self.new_chat_members.retain(|x| x != &ag.id);
                                            } else {
                                                self.new_chat_members.push(ag.id.clone());
                                            }
                                        } else {
                                            self.new_chat_members.clear();
                                            self.new_chat_members.push(ag.id.clone());
                                        }
                                    }
                                }
                            });
                        });
                    ui.add_space(14.0);

                    let min_members = if self.new_chat_is_group { 2 } else { 1 };
                    let can_create = self.new_chat_members.len() >= min_members
                        || (self.new_chat_is_group && self.agents.len() == 1 && !self.new_chat_members.is_empty());
                    ui.horizontal(|ui| {
                        if self.new_chat_is_group && self.new_chat_members.len() < 2 && self.agents.len() > 1 {
                            ui.label(
                                egui::RichText::new("Select at least 2 teammates")
                                    .font(regular_font(11.0))
                                    .color(TEXT_MUTED()),
                            );
                        }
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add_enabled(
                                    can_create,
                                    egui::Button::new(
                                        egui::RichText::new(if self.new_chat_is_group { "Create Group" } else { "Create Chat" })
                                            .font(bold_font(12.0))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(if can_create { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                    .corner_radius(egui::CornerRadius::same(8))
                                    .min_size(egui::vec2(104.0, 30.0)),
                                )
                                .clicked()
                            {
                                create_now = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new("Cancel")
                                        .fill(BG_ELEVATED())
                                        .corner_radius(egui::CornerRadius::same(8))
                                        .min_size(egui::vec2(72.0, 30.0)),
                                )
                                .clicked()
                            {
                                close_now = true;
                            }
                        });
                    });
                });

            if close_now {
                self.new_chat_modal_open = false;
                self.new_chat_title.clear();
            } else if create_now && !self.new_chat_members.is_empty() {
                let is_group = self.new_chat_is_group;
                let member_ids = self.new_chat_members.clone();
                let fallback_title = if is_group {
                    let names: Vec<&str> = member_ids
                        .iter()
                        .filter_map(|mid| self.agents.iter().find(|a| &a.id == mid).map(|a| a.name.as_str()))
                        .take(3)
                        .collect();
                    if names.is_empty() {
                        "Group chat".to_string()
                    } else {
                        names.join(", ")
                    }
                } else {
                    member_ids
                        .first()
                        .and_then(|mid| self.agents.iter().find(|a| &a.id == mid))
                        .map(|a| a.name.clone())
                        .unwrap_or_else(|| "Conversation".to_string())
                };
                let title = if self.new_chat_title.trim().is_empty() {
                    fallback_title
                } else {
                    self.new_chat_title.trim().to_string()
                };
                let kind = if is_group { "group" } else { "dm" };
                if let Some(client) = self.gitu_client.clone() {
                    let tx = self.tx.clone();
                    let ctx_c = ctx.clone();
                    self.rt.spawn(async move {
                        let _ = tx.send(AppEvent::ConversationCreated(
                            client.create_conversation(&title, member_ids, kind).await,
                        ));
                        ctx_c.request_repaint();
                    });
                } else {
                    self.show_toast("Offline", "Connect to a server first to start a live chat.", true);
                }
                self.new_chat_title.clear();
                self.new_chat_modal_open = false;
            }
        }

        if let Some(platform) = self.mobile_modal_platform {
            let action = show_mobile_connect_modal(
                ctx,
                platform,
                &self.mobile_links_state,
                &self.session.server_url,
                self.mobile_modal_qr_app,
            );
            if action.close {
                self.close_mobile_connect_modal();
            }
            if let Some(next) = action.switch_platform {
                self.open_mobile_connect_modal(next);
            }
            if action.toggle_qr_mode {
                self.mobile_modal_qr_app = !self.mobile_modal_qr_app;
                self.mobile_links_state.reset_qr();
                self.ensure_mobile_qr();
            }
            if let Some(url) = action.open_url.as_deref() {
                open_url(url);
            }
            if let Some(text) = action.copy {
                ctx.copy_text(text);
                self.show_toast("Copied", "Copied to clipboard.", false);
            }
            if action.retry {
                if self.mobile_links_state.links.is_none() {
                    self.mobile_links_state.loading = false;
                    self.mobile_links_state.error = None;
                    self.ensure_mobile_links();
                } else {
                    self.mobile_links_state.reset_qr();
                    self.ensure_mobile_qr();
                }
            }
        }

        if self.help_modal_open {
            egui::Window::new("Help & Keyboard Shortcuts")
                .collapsible(false)
                .resizable(false)
                .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                .show(ctx, |ui| {
                    ui.set_width(320.0);
                    ui.label("• Enter: Send message");
                    ui.label("• Shift+Enter: New line");
                    ui.label("• Middle-drag / Hand tool: Pan workflow canvas");
                    ui.label("• Scroll wheel: Zoom workflow canvas");
                    ui.label("• Esc: Cancel wire / close menu");
                    ui.add_space(8.0);
                    if ui.button("Close").clicked() {
                        self.help_modal_open = false;
                    }
                });
        }

        if self.logout_modal_open {
            if ctx.input(|i| i.key_pressed(egui::Key::Escape)) {
                self.logout_modal_open = false;
            }
            if self.logout_modal_open {
                let backdrop_clicked =
                    crate::theme::paint_modal_backdrop(ctx, "logout_confirm_backdrop");
                let mut confirm_logout = false;
                let mut cancel_logout = backdrop_clicked;
                let is_local_server = !crate::local_link::is_cloud_mode(&self.session.server_mode)
                    && (self.session.server_url.trim().is_empty()
                        || crate::local_server::is_loopback_url(&self.session.server_url));
                let acc_user = self
                    .account
                    .as_ref()
                    .and_then(|a| a.user.as_ref())
                    .or(self.session.pikpam_user.as_ref());
                let acc_summary = acc_user.map(|u| {
                    let name = u.display_name();
                    if u.email.trim().is_empty() || name.eq_ignore_ascii_case(u.email.trim()) {
                        name
                    } else {
                        format!("{name} ({})", u.email.trim())
                    }
                });

                egui::Window::new("logout_confirm_modal")
                    .title_bar(false)
                    .collapsible(false)
                    .resizable(false)
                    .order(egui::Order::Foreground)
                    .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                    .frame(
                        egui::Frame::NONE
                            .fill(crate::theme::BG_CARD())
                            .stroke(egui::Stroke::new(1.0, crate::theme::BORDER_STRONG()))
                            .corner_radius(egui::CornerRadius::same(14))
                            .inner_margin(egui::Margin::same(20))
                            .shadow(crate::theme::popover_shadow()),
                    )
                    .show(ctx, |ui| {
                        ui.set_width(420.0);
                        ui.label(
                            egui::RichText::new("Log out from this laptop?")
                                .font(crate::theme::bold_font(16.0))
                                .color(crate::theme::TEXT_PRIMARY()),
                        );
                        if let Some(summary) = &acc_summary {
                            ui.add_space(4.0);
                            ui.label(
                                egui::RichText::new(summary)
                                    .font(crate::theme::medium_font(12.0))
                                    .color(crate::theme::TEXT_SECONDARY()),
                            );
                        }
                        ui.add_space(10.0);
                        ui.label(
                            egui::RichText::new("This will completely sign your account out of this computer:")
                                .font(crate::theme::regular_font(12.0))
                                .color(crate::theme::TEXT_MUTED()),
                        );
                        ui.add_space(6.0);
                        for bullet in [
                            "• Removes your saved Pikpam token, session cookies, and cached account data from this laptop",
                            "• Disconnects Local Link pairing on this PC",
                            if is_local_server {
                                "• Unbinds this laptop's local workspace so another Pikpam account can sign in cleanly"
                            } else {
                                "• Ends this laptop's Cloud session (your Cloud Agent stays running safely in the cloud)"
                            },
                            "• Keeps your local project folders and files untouched",
                        ] {
                            ui.add(
                                egui::Label::new(
                                    egui::RichText::new(bullet)
                                        .font(crate::theme::regular_font(11.5))
                                        .color(crate::theme::TEXT_SECONDARY()),
                                )
                                .wrap(),
                            );
                            ui.add_space(2.0);
                        }
                        if is_local_server {
                            ui.add_space(8.0);
                            ui.checkbox(
                                &mut self.logout_clear_ai_providers,
                                egui::RichText::new(
                                    "Also sign out connected AI subscriptions (ChatGPT, Claude, Antigravity) on this laptop",
                                )
                                .font(crate::theme::regular_font(11.5))
                                .color(crate::theme::TEXT_SECONDARY()),
                            );
                        }
                        ui.add_space(16.0);
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Log out completely")
                                            .font(crate::theme::medium_font(12.0))
                                            .color(egui::Color32::WHITE),
                                    )
                                    .fill(crate::theme::ACCENT_RED())
                                    .corner_radius(egui::CornerRadius::same(8))
                                    .min_size(egui::vec2(138.0, 32.0)),
                                )
                                .clicked()
                            {
                                confirm_logout = true;
                            }
                            ui.add_space(6.0);
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Cancel")
                                            .font(crate::theme::medium_font(12.0))
                                            .color(crate::theme::TEXT_PRIMARY()),
                                    )
                                    .fill(crate::theme::BG_ELEVATED())
                                    .stroke(egui::Stroke::new(1.0, crate::theme::BORDER_SUBTLE()))
                                    .corner_radius(egui::CornerRadius::same(8))
                                    .min_size(egui::vec2(80.0, 32.0)),
                                )
                                .clicked()
                            {
                                cancel_logout = true;
                            }
                        });
                    });

                if cancel_logout {
                    self.logout_modal_open = false;
                } else if confirm_logout {
                    let clear_ai = self.logout_clear_ai_providers;
                    self.perform_complete_logout(clear_ai);
                }
            }
        }

        if self.add_widget_modal.open {
            self.show_add_widget_modal(ctx);
        }

        if self.tag_picker.open {
            let already_tagged: Vec<String> = match self.tag_picker.context {
                TagContextKind::CoworkChat => self
                    .active_conv_id
                    .as_ref()
                    .and_then(|cid| self.conv_folders.get(cid))
                    .map(|list| list.iter().map(|f| f.path.clone()).collect())
                    .unwrap_or_default(),
                TagContextKind::CodingRun => {
                    if let Some(rid) = self.coding_state.active_run_id.as_deref() {
                        self.active_run_detail
                            .as_ref()
                            .filter(|r| r.run_id == rid)
                            .or_else(|| self.runs.iter().find(|r| r.run_id == rid))
                            .map(|r| r.tagged_folders.clone())
                            .unwrap_or_default()
                    } else {
                        self.coding_state.pending_tagged_folders.clone()
                    }
                }
            };
            let tpa = show_tag_picker_modal(
                ctx,
                &mut self.tag_picker,
                &self.projects,
                &self.session.server_mode,
                &already_tagged,
            );
            if let Some((root, path)) = tpa.load_dir {
                if let Some(c) = self.gitu_client.clone() {
                    let tx = self.tx.clone();
                    let ctx_c = ctx.clone();
                    self.rt.spawn(async move {
                        let res = c.list_files(&root, &path).await;
                        let _ = tx.send(AppEvent::TagPickerFilesLoaded {
                            root,
                            path,
                            result: res,
                        });
                        ctx_c.request_repaint();
                    });
                } else {
                    self.tag_picker.apply_loaded_dir(
                        &root,
                        &path,
                        Err("Connect to a server to browse online folders.".into()),
                    );
                }
            }
            if let Some(path) = tpa.tag_path {
                let mention = crate::ui::tag_picker::format_tag_mention(&path, &self.projects);
                match self.tag_picker.context {
                    TagContextKind::CoworkChat => {
                        crate::ui::tag_picker::insert_tag_mention(
                            &mut self.chat_state.composer_text,
                            &mention,
                        );
                        ctx.memory_mut(|m| m.request_focus(Id::new("chat_composer_input")));
                        if let (Some(c), Some(cid)) =
                            (self.gitu_client.clone(), self.active_conv_id.clone())
                        {
                            let tx = self.tx.clone();
                            let ctx_c = ctx.clone();
                            self.rt.spawn(async move {
                                match c.add_conversation_folder(&cid, &path).await {
                                    Ok(()) => {
                                        if let Ok(v) = c.team_chat(&cid, "main").await {
                                            let _ = tx.send(AppEvent::TeamChatLoaded {
                                                conv_id: cid,
                                                result: Ok(v),
                                            });
                                        }
                                    }
                                    Err(err) => {
                                        let _ = tx.send(AppEvent::Toast {
                                            title: "Tag failed".into(),
                                            message: err,
                                            is_error: true,
                                        });
                                    }
                                }
                                ctx_c.request_repaint();
                            });
                        }
                    }
                    TagContextKind::CodingRun => {
                        crate::ui::tag_picker::insert_tag_mention(
                            &mut self.coding_state.composer_text,
                            &mention,
                        );
                        ctx.memory_mut(|m| m.request_focus(Id::new("code_composer_input")));
                        if let Some(rid) = self.coding_state.active_run_id.clone() {
                            if let Some(c) = self.gitu_client.clone() {
                                let tx = self.tx.clone();
                                let ctx_c = ctx.clone();
                                self.rt.spawn(async move {
                                    let res = c.tag_run_folder(&rid, &path).await;
                                    let _ = tx.send(AppEvent::RunFoldersUpdated {
                                        run_id: rid,
                                        result: res,
                                    });
                                    ctx_c.request_repaint();
                                });
                            }
                        } else if !is_path_already_tagged(
                            &path,
                            &self.coding_state.pending_tagged_folders,
                        ) {
                            self.coding_state.pending_tagged_folders.push(path);
                        }
                    }
                }
            }
            if tpa.open_local_link {
                self.active_tab = RailTab::Settings;
                self.secondary_state.settings_tab =
                    crate::ui::views::SettingsSection::LocalLinkHost;
                self.load_settings_console_data();
            }
            if tpa.open_projects {
                self.active_tab = RailTab::Code;
            }
        }

        // Global API-key app credential modal (when opened from Chat or Agent Editor).
        if self.secondary_state.connections.cred_modal.open
            && !(self.active_tab == RailTab::Settings
                && self.secondary_state.settings_tab == crate::ui::views::SettingsSection::ConnectionsApps)
        {
            let ca = crate::ui::connections::show_app_credential_modal_overlay(
                ctx,
                &mut self.secondary_state.connections,
                &mut self.app_logos,
            );
            let mut sa = crate::ui::views::SecondaryAction::default();
            sa.connections_action = ca;
            self.handle_secondary_action(sa);
        }

        if let Some(toast) = self.toast.clone() {
            let ta = show_floating_toast(ctx, &toast);
            if ta.dismissed_toast {
                self.toast = None;
                self.toast_action = None;
            }
            if ta.clicked_toast_action {
                let pending = self.toast_action.take();
                self.toast = None;
                match pending {
                    Some(PendingToastAction::UpdateLocalServer) => self.download_local_server(),
                    Some(PendingToastAction::InstallAppUpdate) => {
                        if self.app_update_ready.is_some() {
                            self.app_update_prompt_open = true;
                        } else {
                            self.check_and_download_app_update(false);
                        }
                    }
                    Some(PendingToastAction::SwitchToLocalServer) => {
                        let local_url = if self.prefs.last_local_url.trim().is_empty() {
                            "http://127.0.0.1:8321".to_string()
                        } else {
                            self.prefs.last_local_url.clone()
                        };
                        self.connect_local_server(local_url, String::new(), String::new(), String::new());
                    }
                    None => {}
                }
            }
        }

        crate::ui::offers::show_offer_celebration_overlay(ctx, &mut self.offers_state, time);

        // Poll TTS completion & periodic voice updates during active calls.
        if let Some(child) = self.tts_child.as_mut() {
            if let Ok(Some(_)) = child.try_wait() {
                self.tts_child = None;
                if self.voice_state.active && self.voice_state.phase == VoicePhase::Speaking {
                    self.voice_state.phase = VoicePhase::Listening;
                }
            }
        }
        if self.voice_state.active && time - self.voice_state.last_poll_at >= 2.5 {
            self.voice_state.last_poll_at = time;
            if let (Some(c), Some(cid)) = (self.gitu_client.clone(), self.voice_state.call_id.clone()) {
                let tx = self.tx.clone();
                let ctx_c = ctx.clone();
                self.rt.spawn(async move {
                    let r = c.poll_voice_updates(&cid).await;
                    let _ = tx.send(AppEvent::VoiceUpdatesLoaded { call_id: cid, result: r });
                    ctx_c.request_repaint();
                });
            }
        }

        if self.voice_state.config_modal_open {
            let vma = show_voice_config_modal(ctx, &mut self.voice_state);
            self.handle_voice_action(vma);
        }

        // Pikfly floating always-on-top voice & screen companion + click-through flying screen overlay
        if self.prefs.pikfly_enabled {
            if ctx.input(|i| i.key_pressed(egui::Key::Escape)) && self.pikfly.esc_detector.record_press(time) {
                self.pikfly.stop_all("Stopped via Esc × 2.");
                self.stop_tts();
            }
            // Continuous Live mode: change-gated screen ticks + continuous voice listening
            if self.prefs.pikfly_live_mode {
                if !self.pikfly.live_frame_in_flight && (time - self.pikfly.last_live_poll_at >= 1.5) {
                    self.pikfly.last_live_poll_at = time;
                    self.pikfly.live_frame_in_flight = true;
                    let prev_b64 = self.pikfly.last_live_frame_b64.clone();
                    let priv_app = self.prefs.pikfly_private_app.clone();
                    let excluded = self.prefs.pikfly_excluded_apps.clone();
                    let tx = self.tx.clone();
                    let ctx_c = ctx.clone();
                    self.rt.spawn(async move {
                        let sc = crate::pikfly::capture_screen_context_with_privacy(&priv_app, &excluded).await;
                        let changed = sc
                            .image_base64
                            .as_deref()
                            .map(|b| crate::pikfly::frame_diff_ratio(&prev_b64, b) >= 0.025)
                            .unwrap_or(false);
                        let _ = tx.send(AppEvent::PikflyLiveFrameTick {
                            changed,
                            active_window: sc.active_window,
                            geo: sc.geo,
                        });
                        ctx_c.request_repaint();
                    });
                }
                if !self.pikfly.live_listen_in_flight
                    && matches!(self.pikfly.phase, crate::pikfly::PikflyPhase::Idle | crate::pikfly::PikflyPhase::Done)
                {
                    self.start_pikfly_voice(true);
                }
            }

            let pf_agent = self.resolved_pikfly_agent().cloned();
            crate::pikfly::show_pikfly_screen_overlay(ctx, &mut self.pikfly, pf_agent.as_ref(), time);
            let pfa = crate::pikfly::show_pikfly_floating_viewport(
                ctx,
                &mut self.pikfly,
                &self.agents,
                pf_agent.as_ref(),
                self.prefs.pikfly_allow_drive,
                self.prefs.pikfly_speak_replies,
                self.prefs.pikfly_live_mode,
                &self.prefs.pikfly_private_app,
                time,
            );
            self.handle_pikfly_action(pfa);
        }

        // Sync native embedded WebView2 host for interactive kind="app" widgets.
        let overlay_blocking = self.new_chat_modal_open
            || self.add_widget_modal.open
            || self.tag_picker.open
            || self.help_modal_open
            || self.logout_modal_open
            || self.mobile_modal_platform.is_some()
            || self.app_update_prompt_open
            || self.rail_more_open
            || self.rail_account_open
            || self.voice_state.config_modal_open
            || self.setup_wizard.open;
        let on_chat_workspace = matches!(self.screen, AppScreen::Workspace) && self.active_tab == RailTab::Chat;
        if on_chat_workspace {
            if let Some((_, wid)) = self.chat_state.active_widget_viewer.clone() {
                let maybe_app_widget = self
                    .conv_widgets
                    .values()
                    .flat_map(|list| list.iter())
                    .find(|w| w.id == wid && w.kind == "app")
                    .cloned();
                if let Some(widget) = maybe_app_widget {
                    if !overlay_blocking {
                        if let Some(vp_rect) = self.chat_state.widget_webview_rect {
                            self.embedded_widget_webview.sync(
                                frame,
                                ctx,
                                &widget,
                                vp_rect,
                                is_light_mode(),
                                self.tx.clone(),
                            );
                            self.chat_state.widget_webview_error = self.embedded_widget_webview.last_error.clone();
                        } else {
                            self.embedded_widget_webview.hide();
                        }
                    } else {
                        self.embedded_widget_webview.hide();
                    }
                } else {
                    self.embedded_widget_webview.close();
                }
            } else {
                self.embedded_widget_webview.close();
            }
        } else {
            self.embedded_widget_webview.close();
        }

        // Sync native embedded WebView2 host for Cowork in-app HTML, PDF, document, audio & video previews.
        if on_chat_workspace {
            if let Some(preview) = self.chat_state.asset_preview.clone() {
                if !overlay_blocking && !preview.loading && preview.error.is_none() {
                    if let Some(vp_rect) = self.chat_state.asset_webview_rect {
                        let source = if let Some(ref html) = preview.html {
                            Some(crate::ui::widget_webview::EmbeddedPreviewSource::Html(html.as_str()))
                        } else if let Some(ref url) = preview.url {
                            Some(crate::ui::widget_webview::EmbeddedPreviewSource::Url(url.as_str()))
                        } else {
                            None
                        };
                        if let Some(src) = source {
                            self.embedded_preview_webview.sync(
                                frame,
                                &preview.key,
                                src,
                                vp_rect,
                                is_light_mode(),
                            );
                            self.chat_state.asset_webview_error = self.embedded_preview_webview.last_error.clone();
                        } else {
                            self.embedded_preview_webview.hide();
                        }
                    } else {
                        self.embedded_preview_webview.hide();
                    }
                } else {
                    self.embedded_preview_webview.hide();
                }
            } else {
                self.embedded_preview_webview.close();
            }
        } else {
            self.embedded_preview_webview.close();
        }
        let _ = Id::new("pikpam_app");
    }
}

impl PikpamApp {
    fn open_cowork_artifact_in_app(&mut self, ctx: &egui::Context, aid: &str) {
        let meta = self
            .conv_artifacts
            .values()
            .flat_map(|list| list.iter())
            .find(|a| a.id == aid)
            .cloned();
        let name = meta
            .as_ref()
            .map(|m| m.name.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| aid.to_string());
        let mime = meta.as_ref().map(|m| m.mime.clone()).unwrap_or_default();
        let size_label = meta
            .as_ref()
            .filter(|m| m.size > 0)
            .map(|m| crate::ui::a2ui::format_bytes_short(m.size))
            .unwrap_or_default();
        let enc = crate::api::pikpam::urlencoding_component(aid);
        let inline_api = format!("/api/cowork/artifacts/{enc}?inline=1");
        let external_url = (!self.session.server_url.is_empty()).then(|| {
            format!(
                "{}/api/cowork/artifacts/{enc}/preview",
                self.session.server_url.trim_end_matches('/')
            )
        });

        // Raster images open directly in Cowork's fast native lightbox.
        if crate::ui::widget_webview::is_raster_image_asset(&mime, &name) {
            self.chat_state.active_widget_viewer = None;
            self.chat_state.asset_preview = None;
            self.chat_state.lightbox = Some((inline_api.clone(), name));
            if !self.chat_state.image_textures.contains_key(&inline_api)
                && !self.chat_state.image_loading.contains(&inline_api)
            {
                self.chat_state.image_loading.insert(inline_api.clone());
                if let Some(c) = self.gitu_client.clone() {
                    let tx = self.tx.clone();
                    let ctx_c = ctx.clone();
                    self.rt.spawn(async move {
                        let res = c.fetch_url_bytes(&inline_api).await;
                        let _ = tx.send(AppEvent::PreviewImageLoaded {
                            url: inline_api,
                            result: res,
                        });
                        ctx_c.request_repaint();
                    });
                }
            }
            return;
        }

        let (badge, _) = crate::ui::a2ui::doc_badge_for_name(&mime, &name);
        let key = format!("artifact:{aid}:{}", uuid::Uuid::new_v4().simple());
        self.chat_state.active_widget_viewer = None;
        self.chat_state.asset_webview_error = None;
        self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
            key: key.clone(),
            title: name.clone(),
            subtitle: size_label,
            badge: badge.to_string(),
            html: None,
            url: None,
            external_url,
            loading: true,
            error: None,
        });

        let Some(client) = self.gitu_client.clone() else {
            if let Some(p) = self.chat_state.asset_preview.as_mut() {
                p.loading = false;
                p.error = Some("Server connection unavailable.".to_string());
            }
            return;
        };

        let is_light = is_light_mode();
        let is_html = crate::ui::widget_webview::is_html_asset(&mime, &name);
        let is_native_media_or_pdf = crate::ui::widget_webview::is_pdf_asset(&mime, &name)
            || crate::ui::widget_webview::is_video_asset(&mime, &name)
            || crate::ui::widget_webview::is_audio_asset(&mime, &name)
            || mime.to_ascii_lowercase().contains("svg")
            || name.to_ascii_lowercase().ends_with(".svg");
        let theme_q = if is_light { "light" } else { "dark" };
        let html_api = format!("/api/cowork/artifacts/{enc}/html");
        let preview_api = format!("/api/cowork/artifacts/{enc}/preview?theme={theme_q}&embedded=1");

        let tx = self.tx.clone();
        let ctx_c = ctx.clone();
        self.rt.spawn(async move {
            let res: Result<String, String> = if is_html {
                match client.fetch_preview_bytes(&html_api).await {
                    Ok(bytes) => Ok(crate::ui::widget_webview::build_in_app_asset_html(
                        &name, &mime, &name, &bytes, is_light,
                    )),
                    Err(_) => client.fetch_preview_bytes(&inline_api).await.map(|bytes| {
                        crate::ui::widget_webview::build_in_app_asset_html(&name, &mime, &name, &bytes, is_light)
                    }),
                }
            } else if is_native_media_or_pdf {
                client.fetch_preview_bytes(&inline_api).await.map(|bytes| {
                    crate::ui::widget_webview::build_in_app_asset_html(&name, &mime, &name, &bytes, is_light)
                })
            } else {
                match client.fetch_preview_bytes(&preview_api).await {
                    Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
                    Err(_) => client.fetch_preview_bytes(&inline_api).await.map(|bytes| {
                        crate::ui::widget_webview::build_in_app_asset_html(&name, &mime, &name, &bytes, is_light)
                    }),
                }
            };
            let _ = tx.send(AppEvent::CoworkPreviewLoaded { key, result: res });
            ctx_c.request_repaint();
        });
    }

    fn open_cowork_url_in_app_or_browser(&mut self, ctx: &egui::Context, url: &str) {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return;
        }

        // 1. Cowork server artifact URL -> open via authenticated in-app previewer.
        if let Some(aid) = crate::ui::widget_webview::extract_cowork_artifact_id(trimmed) {
            self.open_cowork_artifact_in_app(ctx, &aid);
            return;
        }

        // 2. Embedded video URL (YouTube, Vimeo, Loom, Dailymotion, Google Drive) -> play directly in WebView2.
        if let Some((provider, embed_url)) = crate::ui::widget_webview::resolve_embedded_video_url(trimmed) {
            self.chat_state.active_widget_viewer = None;
            self.chat_state.asset_webview_error = None;
            self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
                key: format!("embed:{embed_url}"),
                title: format!("{provider} Video"),
                subtitle: "Embedded player".into(),
                badge: provider,
                html: None,
                url: Some(embed_url),
                external_url: Some(trimmed.to_string()),
                loading: false,
                error: None,
            });
            return;
        }

        // 3. Local file on disk (`file:///` or `C:\...`) -> preview directly in-app.
        if crate::ui::widget_webview::parse_local_file_path(trimmed).is_some() {
            let p = crate::ui::widget_webview::parse_local_file_path(trimmed).unwrap();
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("Asset")
                .to_string();
            let mime = crate::ui::widget_webview::guess_mime_from_filename(&name).to_string();
            let file_uri = format!("file:///{}", p.to_string_lossy().replace('\\', "/"));

            if crate::ui::widget_webview::is_raster_image_asset(&mime, &name) {
                self.chat_state.active_widget_viewer = None;
                self.chat_state.asset_preview = None;
                self.chat_state.lightbox = Some((trimmed.to_string(), name));
                if let Ok((_, _, bytes)) = crate::ui::widget_webview::read_local_preview_file(trimmed, 12 * 1024 * 1024) {
                    let _ = self.tx.send(AppEvent::PreviewImageLoaded {
                        url: trimmed.to_string(),
                        result: Ok(bytes),
                    });
                    ctx.request_repaint();
                }
                return;
            }

            let (badge, _) = crate::ui::a2ui::doc_badge_for_name(&mime, &name);
            let is_light = is_light_mode();
            let html_res = match crate::ui::widget_webview::read_local_preview_file(trimmed, 32 * 1024 * 1024) {
                Ok((_, _, bytes)) => Ok(crate::ui::widget_webview::build_in_app_asset_html(
                    &name, &mime, &name, &bytes, is_light,
                )),
                Err(_) if crate::ui::widget_webview::is_video_asset(&mime, &name) => {
                    Ok(crate::ui::widget_webview::build_direct_media_url_html(&name, &file_uri, false, is_light))
                }
                Err(_) if crate::ui::widget_webview::is_audio_asset(&mime, &name) => {
                    Ok(crate::ui::widget_webview::build_direct_media_url_html(&name, &file_uri, true, is_light))
                }
                Err(e) => Err(e),
            };
            self.chat_state.active_widget_viewer = None;
            self.chat_state.asset_webview_error = None;
            self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
                key: format!("local:{file_uri}"),
                title: name,
                subtitle: p.to_string_lossy().into_owned(),
                badge: badge.to_string(),
                html: html_res.as_ref().ok().cloned(),
                url: None,
                external_url: Some(file_uri),
                loading: false,
                error: html_res.err(),
            });
            return;
        }

        // 4. Direct video or audio URL over http(s) -> play directly in WebView2 HTML5 player.
        let resolved_url = if trimmed.starts_with("/api/") && !self.session.server_url.is_empty() {
            format!("{}{trimmed}", self.session.server_url.trim_end_matches('/'))
        } else {
            trimmed.to_string()
        };
        if crate::ui::widget_webview::is_direct_video_url(&resolved_url)
            || crate::ui::widget_webview::is_direct_audio_url(&resolved_url)
        {
            let is_audio = crate::ui::widget_webview::is_direct_audio_url(&resolved_url);
            let title = resolved_url
                .split(['?', '#'])
                .next()
                .unwrap_or(&resolved_url)
                .rsplit('/')
                .next()
                .filter(|s| !s.is_empty())
                .unwrap_or(if is_audio { "Audio" } else { "Video" })
                .to_string();
            let html = crate::ui::widget_webview::build_direct_media_url_html(
                &title,
                &resolved_url,
                is_audio,
                is_light_mode(),
            );
            self.chat_state.active_widget_viewer = None;
            self.chat_state.asset_webview_error = None;
            self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
                key: format!("media:{resolved_url}"),
                title,
                subtitle: String::new(),
                badge: if is_audio { "AUD".into() } else { "VID".into() },
                html: Some(html),
                url: None,
                external_url: Some(resolved_url),
                loading: false,
                error: None,
            });
            return;
        }

        // 5. Localhost live web preview URL -> open directly inside WebView2.
        let lower = resolved_url.to_ascii_lowercase();
        if lower.starts_with("http://127.0.0.1:")
            || lower.starts_with("http://localhost:")
            || lower.starts_with("http://[::1]:")
        {
            self.chat_state.active_widget_viewer = None;
            self.chat_state.asset_webview_error = None;
            self.chat_state.asset_preview = Some(crate::ui::chat::CoworkPreviewModal {
                key: format!("live:{resolved_url}"),
                title: "Live Preview".into(),
                subtitle: resolved_url.clone(),
                badge: "LIVE".into(),
                html: None,
                url: Some(resolved_url.clone()),
                external_url: Some(resolved_url),
                loading: false,
                error: None,
            });
            return;
        }

        // 6. Standard external web URL -> open in system browser.
        if resolved_url.starts_with("http://") || resolved_url.starts_with("https://") {
            open_url(&resolved_url);
        }
    }

    fn apply_model_selection_immediately(
        &mut self,
        ctx: &egui::Context,
        prov: &str,
        model: &str,
        update_active_cowork_agent: bool,
    ) {
        // 1. Optimistically update the cached models catalog so UI reflects the switch on frame 0.
        if let Some(cat) = self.models_catalog.as_mut() {
            cat.provider = Some(prov.to_string());
            cat.model = Some(model.to_string());
            cat.selection = Some(crate::models::ModelSelection {
                provider: Some(prov.to_string()),
                model: Some(model.to_string()),
                project_path: cat
                    .selection
                    .as_ref()
                    .and_then(|s| s.project_path.clone()),
            });
        }

        // 2. Keep Coding workspace model selection in sync immediately.
        self.coding_state.selected_provider = Some(prov.to_string());
        self.coding_state.selected_model = Some(model.to_string());

        // 3. In Cowork, also switch the active agent's provider & model immediately —
        //    both locally (for instant composer label & icon update) and on the server
        //    (so the very next turn runs on the picked model instead of the agent's old model).
        let active_agent_id = if update_active_cowork_agent {
            let aid = self
                .active_conv_id
                .as_deref()
                .and_then(|cid| self.conversations.iter().find(|c| c.id == cid))
                .and_then(|c| c.member_ids.first())
                .cloned()
                .or_else(|| self.agents.first().map(|a| a.id.clone()));
            if let Some(ref id) = aid {
                if let Some(ag) = self.agents.iter_mut().find(|a| &a.id == id) {
                    ag.provider = Some(prov.to_string());
                    ag.model = Some(model.to_string());
                }
            }
            aid
        } else {
            None
        };

        ctx.request_repaint();

        if let Some(client) = self.gitu_client.clone() {
            let tx = self.tx.clone();
            let ctx_c = ctx.clone();
            let prov_s = prov.to_string();
            let model_s = model.to_string();
            self.rt.spawn(async move {
                if let Some(aid) = active_agent_id {
                    let patch = serde_json::json!({
                        "provider": prov_s,
                        "model": model_s,
                    });
                    let _ = client.update_agent(&aid, &patch).await;
                }
                let r = client
                    .save_model_selection(&prov_s, &model_s)
                    .await
                    .map(|_| (prov_s, model_s));
                let _ = tx.send(AppEvent::ModelSelectionSaved(r));
                ctx_c.request_repaint();
            });
        }
    }

    fn open_add_widget_modal(&mut self) {
        let target_conv = self
            .active_conv_id
            .clone()
            .or_else(|| self.conversations.first().map(|c| c.id.clone()));
        self.add_widget_modal.open = true;
        self.add_widget_modal.conv_id = target_conv;
        self.add_widget_modal.saving = false;
        if self.add_widget_modal.kind.is_empty() {
            self.add_widget_modal.kind = "text".to_string();
        }
    }

    fn show_add_widget_modal(&mut self, ctx: &egui::Context) {
        use crate::theme::{
            bold_font, field_label, medium_font, regular_font, styled_multiline_input,
            styled_text_input, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
            BORDER_STRONG, BORDER_SUBTLE, TEXT_MUTED, TEXT_PRIMARY,
        };
        let mut close_now = ctx.input(|i| i.key_pressed(egui::Key::Escape));
        let mut submit_now = false;
        let mut ask_agent = false;

        let conv_list: Vec<(String, String)> = self
            .conversations
            .iter()
            .map(|c| {
                let title = if c.title.trim().is_empty() {
                    "Untitled chat".to_string()
                } else {
                    c.title.clone()
                };
                (c.id.clone(), title)
            })
            .collect();

        if self.add_widget_modal.conv_id.is_none() {
            self.add_widget_modal.conv_id = conv_list.first().map(|(id, _)| id.clone());
        }

        egui::Window::new("add_widget_modal")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(egui::Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(egui::CornerRadius::same(14))
                    .inner_margin(egui::Margin::same(18))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 14],
                        blur: 34,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(440.0);
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("Add Widget").font(bold_font(15.5)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui
                            .add(egui::Button::new(egui::RichText::new("×").font(bold_font(15.0)).color(TEXT_MUTED())).frame(false))
                            .clicked()
                        {
                            close_now = true;
                        }
                    });
                });
                ui.label(
                    egui::RichText::new("Pin a live note, metrics card, checklist, progress tracker, or link list to a chat.")
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                );
                ui.add_space(12.0);

                if conv_list.is_empty() {
                    ui.label(
                        egui::RichText::new("Create or open a conversation first so the widget has a chat to live in.")
                            .font(regular_font(12.0))
                            .color(TEXT_MUTED()),
                    );
                    ui.add_space(12.0);
                    ui.horizontal(|ui| {
                        if ui.button("Close").clicked() {
                            close_now = true;
                        }
                    });
                    return;
                }

                if conv_list.len() > 1 {
                    field_label(ui, "Conversation", false, None);
                    let cur_title = self
                        .add_widget_modal
                        .conv_id
                        .as_deref()
                        .and_then(|id| conv_list.iter().find(|(cid, _)| cid == id))
                        .map(|(_, t)| t.as_str())
                        .unwrap_or("Select conversation");
                    egui::ComboBox::from_id_salt("add_widget_conv_combo")
                        .width(ui.available_width())
                        .selected_text(cur_title)
                        .show_ui(ui, |ui| {
                            for (cid, title) in &conv_list {
                                let sel = self.add_widget_modal.conv_id.as_deref() == Some(cid.as_str());
                                if ui.selectable_label(sel, title).clicked() {
                                    self.add_widget_modal.conv_id = Some(cid.clone());
                                }
                            }
                        });
                    ui.add_space(10.0);
                }

                field_label(ui, "Widget title", true, None);
                styled_text_input(
                    ui,
                    &mut self.add_widget_modal.title,
                    "e.g. Launch Checklist, Weekly KPIs, Project Links…",
                    false,
                    f32::INFINITY,
                );
                ui.add_space(10.0);

                field_label(ui, "Widget type", false, None);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = egui::vec2(6.0, 6.0);
                    for (kind_id, label) in [
                        ("text", "Note"),
                        ("stats", "Stats"),
                        ("list", "Checklist"),
                        ("progress", "Progress"),
                        ("links", "Links"),
                    ] {
                        let sel = self.add_widget_modal.kind == kind_id;
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new(label)
                                        .font(if sel { bold_font(11.5) } else { medium_font(11.5) })
                                        .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                                )
                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .stroke(egui::Stroke::new(1.0, if sel { egui::Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                                .corner_radius(egui::CornerRadius::same(14))
                                .min_size(egui::vec2(0.0, 28.0)),
                            )
                            .clicked()
                        {
                            self.add_widget_modal.kind = kind_id.to_string();
                        }
                    }
                });
                ui.add_space(10.0);

                let (hint_lbl, placeholder) = match self.add_widget_modal.kind.as_str() {
                    "stats" => ("Metrics (one per line: Label: Value)", "Active users: 1,240\nUptime: 99.98%"),
                    "list" => ("Checklist items (prefix [x] for done)", "[x] Build server bundle\n[ ] Verify installers\n[ ] Publish release"),
                    "progress" => ("Progress (Label | 0–100)", "Release rollout | 75"),
                    "links" => ("Links (one per line: Label | https://...)", "Pikpam Cloud | https://pikpam.com\nDocs | https://github.com/cmgzone/agent-gitu"),
                    _ => ("Note content", "Write a pinned note or status summary for this chat…"),
                };
                field_label(ui, hint_lbl, false, None);
                styled_multiline_input(ui, &mut self.add_widget_modal.body, placeholder, 4);
                ui.add_space(8.0);
                ui.checkbox(
                    &mut self.add_widget_modal.shared,
                    egui::RichText::new("Share across workspace conversations").font(regular_font(11.5)).color(TEXT_MUTED()),
                );
                ui.add_space(12.0);

                ui.horizontal(|ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Ask AI to build").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(egui::Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(egui::CornerRadius::same(8))
                                .min_size(egui::vec2(114.0, 32.0)),
                        )
                        .clicked()
                    {
                        ask_agent = true;
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let can_save = !self.add_widget_modal.saving && !self.add_widget_modal.title.trim().is_empty();
                        if ui
                            .add_enabled(
                                can_save,
                                egui::Button::new(
                                    egui::RichText::new(if self.add_widget_modal.saving { "Adding…" } else { "Add Widget" })
                                        .font(bold_font(12.0))
                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                )
                                .fill(if can_save { ACCENT_WHITE_BTN() } else { egui::Color32::from_rgb(0x52, 0x52, 0x5B) })
                                .corner_radius(egui::CornerRadius::same(8))
                                .min_size(egui::vec2(104.0, 32.0)),
                            )
                            .clicked()
                        {
                            submit_now = true;
                        }
                        if ui
                            .add(
                                egui::Button::new("Cancel")
                                    .fill(BG_ELEVATED())
                                    .corner_radius(egui::CornerRadius::same(8))
                                    .min_size(egui::vec2(72.0, 32.0)),
                            )
                            .clicked()
                        {
                            close_now = true;
                        }
                    });
                });
            });

        if close_now {
            self.add_widget_modal.open = false;
            return;
        }
        if ask_agent {
            let prompt_title = self.add_widget_modal.title.trim().to_string();
            let draft = if prompt_title.is_empty() {
                "Create a helpful live widget for this conversation using widget_manage.".to_string()
            } else {
                format!("Create a live widget titled \"{prompt_title}\" for this conversation using widget_manage.")
            };
            self.add_widget_modal.open = false;
            self.active_tab = RailTab::Chat;
            if let Some(cid) = self.add_widget_modal.conv_id.clone() {
                if self.active_conv_id.as_deref() != Some(cid.as_str()) {
                    self.select_conversation(cid);
                }
            }
            self.chat_state.composer_text = draft;
            self.egui_ctx.memory_mut(|m| m.request_focus(egui::Id::new("chat_composer_input")));
            return;
        }
        if submit_now {
            let Some(cid) = self.add_widget_modal.conv_id.clone() else { return };
            let Some(client) = self.gitu_client.clone() else {
                self.show_toast("Offline", "Connect to a server first to save widgets.", true);
                return;
            };
            let title = self.add_widget_modal.title.trim().to_string();
            let kind = self.add_widget_modal.kind.clone();
            let data = crate::api::gitu::build_widget_data(&kind, &self.add_widget_modal.body);
            let shared = self.add_widget_modal.shared;
            self.add_widget_modal.saving = true;
            let tx = self.tx.clone();
            let ctx_c = ctx.clone();
            self.rt.spawn(async move {
                let res = client.create_widget(&cid, &title, &kind, data, shared).await;
                let _ = tx.send(AppEvent::WidgetSaved { conv_id: cid, result: res });
                ctx_c.request_repaint();
            });
        }
    }

    fn set_theme_mode(&mut self, mode: &str) {
        let parsed = ThemeMode::parse(mode);
        self.prefs.theme = parsed.as_str().to_string();
        let _ = save_prefs(&self.prefs);
        apply_theme_mode(&self.egui_ctx, parsed);
        if let Some(c) = self.gitu_client.clone() {
            let t = parsed.server_theme().to_string();
            self.rt.spawn(async move {
                let _ = c.patch_onboarding_theme(&t).await;
            });
        }
        self.egui_ctx.request_repaint();
    }

    fn set_accent(&mut self, accent: &str) {
        let parsed = set_accent_color(accent);
        self.prefs.accent = parsed.as_str().to_string();
        let _ = save_prefs(&self.prefs);
        apply_theme_mode(&self.egui_ctx, ThemeMode::parse(&self.prefs.theme));
        self.egui_ctx.request_repaint();
    }

    fn set_ui_scale(&mut self, scale: &str) {
        let normalized = normalize_ui_scale(scale);
        self.prefs.ui_scale = normalized.to_string();
        let _ = save_prefs(&self.prefs);
        apply_ui_scale(&self.egui_ctx, normalized);
        self.egui_ctx.request_repaint();
    }

    fn open_setup_wizard(&mut self, can_dismiss: bool) {
        let cur_model = self
            .models_catalog
            .as_ref()
            .and_then(|m| m.effective_model());
        self.setup_wizard.open_fresh(can_dismiss, cur_model.as_deref());
        self.agent_editor.open = false;
        if self.models_catalog.is_none() {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(false).await));
                    ctx.request_repaint();
                });
            }
        }
    }

    fn finish_setup_wizard(&mut self) {
        let Some(client) = self.gitu_client.clone() else {
            self.setup_wizard.busy = false;
            self.setup_wizard.error_message = Some("Connect to a server before finishing setup.".into());
            return;
        };
        let (specs, create_team_chat) = build_wizard_agent_specs(&self.setup_wizard);
        let theme = ThemeMode::parse(&self.prefs.theme).server_theme().to_string();
        let mode = self.setup_wizard.start_mode.clone();
        let provider = self.setup_wizard.provider.clone();
        let model = self.setup_wizard.model.clone();
        let model_key = if !provider.is_empty() && !model.is_empty() {
            format!("{provider}::{model}")
        } else {
            model.clone()
        };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            if !provider.is_empty() && !model.is_empty() {
                let _ = client.save_model_selection(&provider, &model).await;
            }
            let _ = client.complete_onboarding(&theme, &mode, &model_key, "UTC").await;
            let existing = client.list_agents().await.unwrap_or_default();
            let mut by_name: HashMap<String, String> = existing
                .into_iter()
                .map(|a| (a.name.to_ascii_lowercase(), a.id))
                .collect();
            let mut member_ids = Vec::new();
            let mut created_count = 0usize;
            for mut spec in specs {
                let name = spec["name"].as_str().unwrap_or("").to_string();
                let key = name.to_ascii_lowercase();
                if let Some(eid) = by_name.get(&key) {
                    member_ids.push(eid.clone());
                    continue;
                }
                if let Some(obj) = spec.as_object_mut() {
                    if !provider.is_empty() {
                        obj.insert("provider".into(), json!(provider));
                    }
                    if !model.is_empty() {
                        obj.insert("model".into(), json!(model));
                    }
                }
                match client.save_teammate_full(&spec).await {
                    Ok(ag) => {
                        by_name.insert(key, ag.id.clone());
                        member_ids.push(ag.id);
                        created_count += 1;
                    }
                    Err(e) => {
                        let _ = tx.send(AppEvent::SetupWizardCompleted {
                            mode,
                            created_count,
                            error: Some(format!("Failed creating {name}: {e}")),
                        });
                        ctx.request_repaint();
                        return;
                    }
                }
            }
            if create_team_chat && member_ids.len() >= 2 {
                let _ = client
                    .create_conversation("Pikpam Team", member_ids, "group")
                    .await;
            }
            let _ = tx.send(AppEvent::SetupWizardCompleted {
                mode,
                created_count,
                error: None,
            });
            ctx.request_repaint();
        });
    }

    fn show_app_update_progress_toast(&mut self, p: &crate::app_updater::AppUpdateProgress) {
        self.toast_action = None;
        let fraction = p.percent.map(|pct| (pct.min(100) as f32) / 100.0);
        let detail = if p.total_bytes > 0 && p.stage == "downloading" {
            Some(format!(
                "{} / {}",
                crate::local_server::format_bytes(p.received_bytes),
                crate::local_server::format_bytes(p.total_bytes)
            ))
        } else if p.stage == "verifying" {
            Some("SHA-256 check".to_string())
        } else {
            None
        };
        let title = match p.version.as_deref() {
            Some(v) => format!("Pikpam update v{v}"),
            None => "Pikpam update".to_string(),
        };
        self.toast = Some(ToastNotice {
            title,
            subtitle: p.message.clone(),
            action_label: None,
            is_error: p.stage == "error",
            progress: fraction,
            progress_detail: detail,
            created_at: self.egui_ctx.input(|i| i.time),
        });
    }

    fn schedule_startup_app_update_check(&mut self) {
        if self.app_update_checking {
            return;
        }
        self.app_update_checking = true;
        self.app_update_silent = true;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            tokio::time::sleep(Duration::from_secs(3)).await;
            let tx_prog = tx.clone();
            let ctx_prog = ctx.clone();
            let result = crate::app_updater::check_and_download_update(move |progress| {
                let _ = tx_prog.send(AppEvent::AppUpdateProgress(progress));
                ctx_prog.request_repaint();
            })
            .await;
            let _ = tx.send(AppEvent::AppUpdateChecked(result));
            ctx.request_repaint();
        });
    }

    fn check_and_download_app_update(&mut self, silent: bool) {
        if self.app_update_checking || self.app_update_applying {
            return;
        }
        self.app_update_checking = true;
        self.app_update_silent = silent;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let tx_prog = tx.clone();
            let ctx_prog = ctx.clone();
            let result = crate::app_updater::check_and_download_update(move |progress| {
                let _ = tx_prog.send(AppEvent::AppUpdateProgress(progress));
                ctx_prog.request_repaint();
            })
            .await;
            let _ = tx.send(AppEvent::AppUpdateChecked(result));
            ctx.request_repaint();
        });
    }

    fn install_ready_app_update(&mut self) {
        if self.app_update_applying {
            return;
        }
        let Some(ready) = self.app_update_ready.clone() else {
            return;
        };
        self.app_update_applying = true;
        self.show_toast(
            format!("Updating to v{}", ready.version),
            "Installing update and restarting Pikpam…",
            false,
        );
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let result = crate::app_updater::apply_update_and_restart(&ready).await;
            let _ = tx.send(AppEvent::AppUpdateApplyResult(result));
            ctx.request_repaint();
        });
    }

    fn check_local_server_update(&mut self, silent: bool) {
        if self.server_update_checking {
            return;
        }
        self.server_update_checked_once = true;
        self.server_update_checking = true;
        self.silent_update_check = silent;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let result = crate::local_server::check_for_update().await;
            let _ = tx.send(AppEvent::LocalServerUpdateChecked(result));
            ctx.request_repaint();
        });
    }

    fn download_local_server(&mut self) {
        if self.server_download_busy {
            return;
        }
        self.server_download_busy = true;
        let initial = crate::local_server::ServerDownloadProgress {
            stage: "checking".into(),
            version: None,
            percent: None,
            received_bytes: 0,
            total_bytes: 0,
            message: "Checking latest local server release…".into(),
        };
        self.show_progress_toast(&initial);
        self.server_download = Some(initial);
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let tx_prog = tx.clone();
            let ctx_prog = ctx.clone();
            let result = crate::local_server::ensure_or_update_local_server(true, move |progress| {
                let _ = tx_prog.send(AppEvent::LocalServerProgress(progress));
                ctx_prog.request_repaint();
            })
            .await;
            let _ = tx.send(AppEvent::LocalServerReady(result));
            ctx.request_repaint();
        });
    }

    fn fetch_voice_config(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let _ = tx.send(AppEvent::VoiceConfigLoaded(c.voice_config().await));
            ctx.request_repaint();
        });
    }

    fn stop_tts(&mut self) {
        if let Some(mut child) = self.tts_child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn speak_voice_text(&mut self, text: &str) {
        self.stop_tts();
        match crate::voice_audio::spawn_speak_windows(text) {
            Ok(child) => {
                self.tts_child = Some(child);
            }
            Err(e) => {
                self.voice_state.status_note = Some(format!("TTS unavailable: {e}"));
                if self.voice_state.active {
                    self.voice_state.phase = VoicePhase::Listening;
                }
            }
        }
    }

    fn resolved_pikfly_agent(&self) -> Option<&Teammate> {
        if let Some(aid) = self.pikfly.selected_agent_id.as_deref() {
            if let Some(a) = self.agents.iter().find(|a| a.id == aid) {
                return Some(a);
            }
        }
        if let Some(aid) = self.selected_chat_agent_id() {
            if let Some(a) = self.agents.iter().find(|a| a.id == aid) {
                return Some(a);
            }
        }
        self.agents
            .iter()
            .find(|a| a.chief_of_staff)
            .or_else(|| self.agents.first())
    }

    fn toggle_pikfly(&mut self, enabled: bool) {
        self.prefs.pikfly_enabled = enabled;
        let _ = save_prefs(&self.prefs);
        if enabled {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                let link_st = self.native_local_link.status();
                if link_st.configured && !link_st.policy.allow_screen_control {
                    self.native_local_link.update_policy_bool("allowScreenControl", true);
                }
            }
            self.pikfly.mode = crate::pikfly::PikflyMode::from_str(&self.prefs.pikfly_mode);
            self.pikfly.phase = crate::pikfly::PikflyPhase::Idle;
            self.pikfly.collapsed = false;
            if self.pikfly.hotkey_watcher.is_none() {
                self.pikfly.hotkey_watcher = Some(crate::pikfly::GlobalHotkeyWatcher::start(
                    self.tx.clone(),
                    self.egui_ctx.clone(),
                ));
            }
            self.pikfly.recent_clocks = crate::pikfly::load_recent_six_clocks(20);
            let brain_name = self
                .resolved_pikfly_agent()
                .map(|a| a.name.clone())
                .unwrap_or_else(|| "Pikpam".to_string());
            self.pikfly.status_line = format!(
                "{brain_name}'s brain · {} · Global Ctrl+Space or type",
                self.pikfly.mode.label()
            );
            self.show_toast(
                "Pikfly enabled",
                format!("Floating voice & screen companion using {brain_name}'s brain. Global Ctrl+Space talks, Esc × 2 anywhere stops."),
                false,
            );
        } else {
            if let Some(w) = self.pikfly.hotkey_watcher.take() {
                w.stop();
            }
            self.prefs.pikfly_live_mode = false;
            let _ = save_prefs(&self.prefs);
            self.pikfly.stop_all("Pikfly turned off.");
            self.stop_tts();
            self.show_toast("Pikfly turned off", "Floating companion & global hotkeys stopped.", false);
        }
    }

    fn handle_pikfly_action(&mut self, act: crate::pikfly::PikflyAction) {
        if act.turn_off {
            self.toggle_pikfly(false);
            return;
        }
        if act.stop_all {
            self.pikfly.stop_all("Stopped by you (Esc × 2).");
            self.stop_tts();
            return;
        }
        if let Some(aid) = act.select_agent_id {
            self.pikfly.selected_agent_id = Some(aid.clone());
            let name = self
                .agents
                .iter()
                .find(|a| a.id == aid)
                .map(|a| a.name.as_str())
                .unwrap_or("Agent");
            self.pikfly.status_line = format!("Switched to {name}'s brain, memory & skills.");
        }
        if let Some(mode) = act.set_mode {
            self.pikfly.mode = mode;
            self.prefs.pikfly_mode = mode.as_str().to_string();
            let _ = save_prefs(&self.prefs);
            self.pikfly.status_line = format!("Mode: {} — {}", mode.label(), mode.description());
        }
        if act.toggle_speak {
            self.prefs.pikfly_speak_replies = !self.prefs.pikfly_speak_replies;
            let _ = save_prefs(&self.prefs);
            if !self.prefs.pikfly_speak_replies {
                self.stop_tts();
            }
        }
        if act.toggle_live {
            self.prefs.pikfly_live_mode = !self.prefs.pikfly_live_mode;
            let _ = save_prefs(&self.prefs);
            if self.prefs.pikfly_live_mode {
                self.pikfly.status_line = "Live mode ON — change-gated screen + continuous voice.".into();
            } else {
                self.pikfly.stop_all("Live mode turned off.");
            }
        }
        if act.start_voice {
            self.start_pikfly_voice(false);
        }
        if let Some(prompt) = act.submit_prompt {
            self.submit_pikfly_prompt(prompt);
        }
        if act.approve_confirm {
            if let Some(pending) = self.pikfly.pending_confirm.take() {
                if pending.enable_drive_on_approve {
                    self.prefs.pikfly_allow_drive = true;
                    let _ = save_prefs(&self.prefs);
                }
                self.run_pikfly_command(pending.command);
            }
        }
        if act.cancel_confirm {
            self.pikfly.pending_confirm = None;
            self.pikfly.queue.clear();
            self.pikfly.phase = crate::pikfly::PikflyPhase::Paused;
            self.pikfly.status_line = "Cancelled sensitive action.".into();
            self.pikfly.push_step("Cancelled".into(), "Action skipped by user.".into(), "blocked", 0);
        }
    }

    fn start_pikfly_voice(&mut self, from_live: bool) {
        self.stop_tts();
        if !from_live {
            self.pikfly.generation = self.pikfly.generation.wrapping_add(1);
        }
        let gen = self.pikfly.generation;
        self.pikfly.live_listen_in_flight = true;
        self.pikfly.phase = crate::pikfly::PikflyPhase::Listening;
        if !from_live {
            self.pikfly.status_line = format!(
                "Listening ({}, {})…",
                self.prefs.pikfly_stt_provider, self.prefs.pikfly_stt_language
            );
        }
        let provider = self.prefs.pikfly_stt_provider.clone();
        let whisper_url = self.prefs.pikfly_whisper_url.clone();
        let lang = self.prefs.pikfly_stt_language.clone();
        let timeout = if from_live { 5 } else { 10 };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn_blocking(move || {
            let result = crate::pikfly::listen_pikfly_voice_blocking(&provider, &whisper_url, &lang, timeout);
            let _ = tx.send(AppEvent::PikflyVoiceResult {
                generation: gen,
                from_live,
                result,
            });
            ctx.request_repaint();
        });
    }

    fn submit_pikfly_prompt(&mut self, prompt: String) {
        let trimmed = prompt.trim().to_string();
        if trimmed.is_empty() {
            return;
        }
        self.pikfly.generation = self.pikfly.generation.wrapping_add(1);
        self.pikfly.queue.clear();
        self.pikfly.pending_confirm = None;
        self.pikfly.active_task_prompt = trimmed.clone();
        self.pikfly.completed_task_steps.clear();
        self.pikfly.verify_round = 0;
        self.pikfly.saw_done = false;
        self.pikfly.acted_this_round = false;
        self.pikfly.last_observe_ms = 0;
        self.pikfly.last_inference_ms = 0;

        // 1. Instant <1ms local command grammar (no LLM or network needed!)
        let last_scroll = self.pikfly.last_scroll.as_ref().map(|(d, a)| (d.as_str(), *a));
        let t0 = std::time::Instant::now();
        if let Some(cmd) = crate::pikfly::parse_instant_command(&trimmed, last_scroll) {
            if let crate::pikfly::PikflyCommand::Scroll { ref direction, amount } = cmd {
                self.pikfly.last_scroll = Some((direction.clone(), amount));
            }
            let elapsed_ms = t0.elapsed().as_millis() as u64;
            self.pikfly.status_line = format!("Instant command ({elapsed_ms}ms): {}", cmd.describe());
            self.pikfly.queue.push(cmd);
            self.advance_pikfly_queue();
            return;
        }

        // 2. Per-line streaming AI planner with Privacy, Per-App Notes & Agent Brain
        self.spawn_pikfly_stream_plan(trimmed);
    }

    fn spawn_pikfly_stream_plan(&mut self, trimmed: String) {
        let Some(client) = self.gitu_client.clone() else {
            self.pikfly.phase = crate::pikfly::PikflyPhase::Error;
            self.pikfly.status_line =
                "Offline — connect to Local or Cloud server for AI screen planning (instant commands work offline).".into();
            return;
        };
        let gen = self.pikfly.generation;
        let mode_str = self.pikfly.mode.as_str().to_string();
        let target_agent = self.resolved_pikfly_agent().cloned();
        let agent_id = target_agent.as_ref().map(|a| a.id.clone());
        let agent_name = target_agent.as_ref().map(|a| a.name.clone()).unwrap_or_else(|| "Pikfly".to_string());
        let conv_id = agent_id
            .as_deref()
            .and_then(|aid| {
                self.active_conv_id
                    .as_deref()
                    .and_then(|cid| self.conversations.iter().find(|c| c.id == cid && conv_agent_id(c) == Some(aid)))
                    .or_else(|| {
                        self.conversations
                            .iter()
                            .filter(|c| conv_agent_id(c) == Some(aid) && !is_group_conv(c))
                            .max_by(|a, b| a.updated_at.cmp(&b.updated_at))
                    })
                    .map(|c| c.id.clone())
            })
            .or_else(|| self.active_conv_id.clone());
        let private_app = self.prefs.pikfly_private_app.clone();
        let excluded_apps = self.prefs.pikfly_excluded_apps.clone();
        let app_notes_map = self.prefs.pikfly_app_notes.clone();
        let stt_lang = self.prefs.pikfly_stt_language.clone();
        let prior_steps = self.pikfly.completed_task_steps.clone();

        self.pikfly.plan_streaming = true;
        self.pikfly.acted_this_round = false;
        self.pikfly.saw_done = false;
        self.pikfly.phase = crate::pikfly::PikflyPhase::Thinking;
        self.pikfly.status_line = if self.pikfly.verify_round > 0 {
            format!("{agent_name} is checking screen (step {})…", self.pikfly.verify_round + 1)
        } else {
            format!("{agent_name} is reading screen…")
        };
        let settle_before_capture = self.pikfly.verify_round > 0;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            if settle_before_capture {
                tokio::time::sleep(std::time::Duration::from_millis(450)).await;
            }
            let screen = crate::pikfly::capture_screen_context_with_privacy(&private_app, &excluded_apps).await;
            if let Some(blocked) = screen.excluded_reason {
                let _ = tx.send(AppEvent::PikflyPlanResult {
                    generation: gen,
                    geo: screen.geo,
                    observe_ms: screen.observe_ms,
                    latency_ms: screen.observe_ms,
                    streamed_count: 0,
                    result: Err(blocked),
                });
                ctx.request_repaint();
                return;
            }
            let matched_notes = crate::pikfly::match_app_notes(&screen.active_window, &app_notes_map);
            let payload = json!({
                "prompt": trimmed,
                "mode": mode_str,
                "agentId": agent_id,
                "conversationId": conv_id,
                "imageBase64": screen.image_base64,
                "mimeType": screen.mime_type,
                "screenSize": screen.screen_size,
                "activeWindow": screen.active_window,
                "openWindows": screen.open_windows,
                "uiSummary": screen.ui_summary,
                "appNotes": matched_notes,
                "sttLanguage": stt_lang,
                "priorSteps": prior_steps,
            });
            let infer_start = std::time::Instant::now();
            let mut streamed_count = 0usize;
            let geo_for_stream = screen.geo.clone();
            let obs_ms = screen.observe_ms;
            let tx_line = tx.clone();
            let ctx_line = ctx.clone();
            let mut result = client
                .pikfly_plan_stream(&payload, |line| {
                    streamed_count += 1;
                    let _ = tx_line.send(AppEvent::PikflyStreamedLine {
                        generation: gen,
                        geo: geo_for_stream.clone(),
                        observe_ms: obs_ms,
                        first_token_ms: infer_start.elapsed().as_millis() as u64,
                        line,
                    });
                    ctx_line.request_repaint();
                })
                .await;
            // If connected to a remote Cloud VPS that hasn't deployed /api/pikfly/plan yet,
            // automatically try the local server (if running) before reporting an actionable message.
            if let Err(ref err) = result {
                let lower_err = err.to_ascii_lowercase();
                if lower_err.contains("not found") || lower_err.contains("404") {
                    if let Some(local_url) = crate::local_server::running_local_server_url().await {
                        let local_client = GituApiClient::new(&local_url);
                        if let Ok(local_lines) = local_client
                            .pikfly_plan_stream(&payload, |line| {
                                streamed_count += 1;
                                let _ = tx_line.send(AppEvent::PikflyStreamedLine {
                                    generation: gen,
                                    geo: geo_for_stream.clone(),
                                    observe_ms: obs_ms,
                                    first_token_ms: infer_start.elapsed().as_millis() as u64,
                                    line,
                                });
                                ctx_line.request_repaint();
                            })
                            .await
                        {
                            result = Ok(local_lines);
                        }
                    }
                    if result.is_err() {
                        result = Err(
                            "Server needs restart/update for Pikfly AI planner. Instant commands (\"open Calculator\", \"scroll down\", \"next tab\") work offline.".to_string(),
                        );
                    }
                }
            }
            let _ = tx.send(AppEvent::PikflyPlanResult {
                generation: gen,
                geo: screen.geo,
                observe_ms: obs_ms,
                latency_ms: infer_start.elapsed().as_millis() as u64,
                streamed_count,
                result,
            });
            ctx.request_repaint();
        });
    }

    fn handoff_pikfly_to_agent(&mut self, task: String) {
        let Some(client) = self.gitu_client.clone() else {
            self.pikfly.push_step("Handoff failed".into(), "Not connected to a server.".into(), "error", 0);
            return;
        };
        let target_agent = self.resolved_pikfly_agent().cloned();
        let agent_name = target_agent
            .as_ref()
            .map(|a| a.name.clone())
            .unwrap_or_else(|| "Agent".to_string());
        let target_conv = target_agent
            .as_ref()
            .and_then(|ag| {
                self.active_conv_id
                    .as_deref()
                    .and_then(|cid| self.conversations.iter().find(|c| c.id == cid && conv_agent_id(c) == Some(ag.id.as_str())))
                    .or_else(|| {
                        self.conversations
                            .iter()
                            .filter(|c| conv_agent_id(c) == Some(ag.id.as_str()) && !is_group_conv(c))
                            .max_by(|a, b| a.updated_at.cmp(&b.updated_at))
                    })
                    .map(|c| c.id.clone())
            })
            .or_else(|| self.active_conv_id.clone());

        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        let task_clone = task.clone();
        let agent_id_opt = target_agent.as_ref().map(|a| a.id.clone());
        let agent_name_clone = agent_name.clone();
        self.rt.spawn(async move {
            let conv_id = match target_conv {
                Some(cid) => Ok(cid),
                None => match agent_id_opt {
                    Some(aid) => client
                        .create_conversation(&agent_name_clone, vec![aid], "dm")
                        .await
                        .map(|c| c.id),
                    None => Err("No agent available for handoff.".to_string()),
                },
            };
            match conv_id {
                Ok(cid) => {
                    let msg_id = format!("msg-{}", uuid::Uuid::new_v4().simple());
                    let res = client
                        .send_team_message_with_files(&cid, &msg_id, &task_clone, "main", Vec::new(), &[])
                        .await;
                    if let Err(err) = res {
                        let _ = tx.send(AppEvent::Toast {
                            title: "Pikfly handoff failed".into(),
                            message: err,
                            is_error: true,
                        });
                    } else if let Ok(chat) = client.team_chat(&cid, "main").await {
                        let _ = tx.send(AppEvent::TeamChatLoaded {
                            conv_id: cid,
                            result: Ok(chat),
                        });
                    }
                }
                Err(err) => {
                    let _ = tx.send(AppEvent::Toast {
                        title: "Pikfly handoff failed".into(),
                        message: err,
                        is_error: true,
                    });
                }
            }
            ctx.request_repaint();
        });

        self.pikfly.push_step(
            format!("Handed off to {agent_name}"),
            task,
            "done",
            0,
        );
        self.pikfly.status_line = format!("Sent to {agent_name} in Chat.");
    }

    fn advance_pikfly_queue(&mut self) {
        let now = self.egui_ctx.input(|i| i.time);
        while !self.pikfly.queue.is_empty() {
            let cmd = self.pikfly.queue.remove(0);
            if let crate::pikfly::PikflyCommand::Handoff { task } = cmd {
                self.pikfly.saw_done = true;
                self.handoff_pikfly_to_agent(task);
                continue;
            }
            if let crate::pikfly::PikflyCommand::Done { ref summary } = cmd {
                self.pikfly.saw_done = true;
                let msg = if summary.is_empty() { "Done.".to_string() } else { summary.clone() };
                self.pikfly.push_step("Done".into(), msg.clone(), "done", 0);
                self.pikfly.status_line = msg.clone();
                if self.prefs.pikfly_speak_replies {
                    self.speak_voice_text(&msg);
                }
                continue;
            }
            if let crate::pikfly::PikflyCommand::Scroll { ref direction, amount } = cmd {
                self.pikfly.last_scroll = Some((direction.clone(), amount));
            }
            match crate::pikfly::evaluate_safety(&cmd, self.pikfly.mode, self.prefs.pikfly_allow_drive) {
                crate::pikfly::SafetyDecision::Allow => {
                    if cmd.is_acting() {
                        self.pikfly.acted_this_round = true;
                    }
                    // Only paint full-screen overlay annotations in Guide/DryRun modes so Drive/Background
                    // clicks and typing are never intercepted by a floating overlay HWND.
                    if !matches!(self.pikfly.mode, crate::pikfly::PikflyMode::Drive | crate::pikfly::PikflyMode::Background) {
                        self.pikfly.add_overlay_for_command(&cmd, now);
                    }
                    self.run_pikfly_command(cmd);
                    return;
                }
                crate::pikfly::SafetyDecision::DryRunOnly => {
                    let desc = cmd.describe();
                    self.pikfly.add_overlay_for_command(&cmd, now);
                    self.pikfly.push_step(
                        format!("[Dry-run] {desc}"),
                        "No mouse or keyboard input posted.".into(),
                        "preview",
                        0,
                    );
                    self.pikfly.status_line = format!("Dry-run preview: {desc}");
                }
                crate::pikfly::SafetyDecision::Deny { reason } => {
                    let desc = cmd.describe();
                    self.pikfly.add_overlay_for_command(&cmd, now);
                    self.pikfly.push_step(format!("[Guide] {desc}"), reason.clone(), "blocked", 0);
                    self.pikfly.status_line = reason;
                }
                crate::pikfly::SafetyDecision::RequireConfirm { reason } => {
                    let enable_drive =
                        self.pikfly.mode == crate::pikfly::PikflyMode::Drive && !self.prefs.pikfly_allow_drive;
                    let screen_point = cmd
                        .target_image_point()
                        .map(|(ix, iy)| self.pikfly.last_geo.map_point(ix, iy));
                    if let Some((sx, sy)) = screen_point {
                        self.pikfly.fly_to(sx, sy, now, crate::pikfly::CONFIRM_TIMEOUT_SECS);
                    }
                    self.pikfly.phase = crate::pikfly::PikflyPhase::Confirm;
                    self.pikfly.status_line = "Waiting for your approval (30s timeout)…".into();
                    self.pikfly.pending_confirm = Some(crate::pikfly::PikflyPendingConfirm {
                        command: cmd,
                        reason,
                        enable_drive_on_approve: enable_drive,
                        expires_at: now + crate::pikfly::CONFIRM_TIMEOUT_SECS,
                        screen_point,
                    });
                    return;
                }
            }
        }
        if self.pikfly.pending_confirm.is_none() && !self.pikfly.plan_streaming {
            // Multi-step vision loop: whenever we executed an acting step in Drive/Background mode
            // and the planner has NOT emitted `done`, capture a fresh screenshot and continue up to 8 rounds!
            const MAX_PIKFLY_ROUNDS: u8 = 7;
            let should_continue = self.prefs.pikfly_verify_steps
                && !self.pikfly.saw_done
                && self.pikfly.acted_this_round
                && matches!(self.pikfly.mode, crate::pikfly::PikflyMode::Background | crate::pikfly::PikflyMode::Drive)
                && self.pikfly.verify_round < MAX_PIKFLY_ROUNDS
                && !self.pikfly.active_task_prompt.is_empty()
                && crate::pikfly::parse_instant_command(&self.pikfly.active_task_prompt, None).is_none();
            if should_continue {
                self.pikfly.verify_round += 1;
                let follow = self.pikfly.active_task_prompt.clone();
                self.spawn_pikfly_stream_plan(follow);
                return;
            }
            self.pikfly.phase = crate::pikfly::PikflyPhase::Done;
        }
    }

    fn run_pikfly_command(&mut self, cmd: crate::pikfly::PikflyCommand) {
        let gen = self.pikfly.generation;
        let mode = self.pikfly.mode;
        let geo = self.pikfly.last_geo.clone();
        let label = cmd.describe();
        self.pikfly.phase = crate::pikfly::PikflyPhase::Working;
        self.pikfly.status_line = label.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let started = std::time::Instant::now();
            let result = crate::pikfly::execute_pikfly_command(&cmd, mode, &geo).await;
            let _ = tx.send(AppEvent::PikflyStepDone {
                generation: gen,
                cmd_label: label,
                dispatch_ms: started.elapsed().as_millis() as u64,
                result,
            });
            ctx.request_repaint();
        });
    }

    fn start_voice_dictation(&mut self) {
        if self.voice_state.dictation_active {
            self.voice_state.dictation_active = false;
            return;
        }
        self.voice_state.dictation_active = true;
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = tokio::task::spawn_blocking(|| crate::voice_audio::listen_once_windows(12))
                .await
                .unwrap_or_else(|e| Err(format!("Dictation task failed: {e}")));
            let _ = tx.send(AppEvent::VoiceDictationResult(res));
            ctx.request_repaint();
        });
    }

    fn start_voice_call(&mut self) {
        let Some(c) = self.gitu_client.clone() else {
            self.voice_state.error = Some("Connect to a server before starting Voice Mode.".into());
            self.voice_state.config_modal_open = true;
            return;
        };
        let active_conv = self
            .active_conv_id
            .as_deref()
            .and_then(|id| self.conversations.iter().find(|cv| cv.id == id));
        let active_agent = active_conv
            .and_then(|cv| cv.member_ids.first())
            .and_then(|aid| self.agents.iter().find(|a| &a.id == aid))
            .or_else(|| self.agents.first());

        let conv_id = active_conv.map(|cv| cv.id.clone());
        let agent_id = active_agent.map(|a| a.id.clone());
        let agent_name = active_agent
            .map(|a| a.name.clone())
            .unwrap_or_else(|| "Assistant".into());
        let (provider, model) = self
            .models_catalog
            .as_ref()
            .and_then(|m| m.effective_model())
            .and_then(|s| s.split_once("::").map(|(p, m)| (Some(p.to_string()), Some(m.to_string()))))
            .unwrap_or((None, None));

        self.voice_state.reset_call();
        self.voice_state.active = true;
        self.voice_state.phase = VoicePhase::Connecting;
        self.voice_state.agent_name = agent_name;
        self.voice_state.agent_id = agent_id.clone();
        self.voice_state.conversation_id = conv_id.clone();
        self.voice_state.status_note = Some("Connecting voice session...".into());

        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = c
                .start_voice_call(
                    "cowork",
                    conv_id.as_deref(),
                    agent_id.as_deref(),
                    None,
                    provider.as_deref(),
                    model.as_deref(),
                )
                .await;
            let _ = tx.send(AppEvent::VoiceCallStarted(res));
            ctx.request_repaint();
        });
    }

    fn spawn_voice_listen_once(&mut self) {
        let Some(call_id) = self.voice_state.call_id.clone() else { return };
        if self.voice_state.listen_in_flight || self.voice_state.muted || !self.voice_state.active {
            return;
        }
        self.voice_state.listen_in_flight = true;
        self.voice_state.phase = VoicePhase::Listening;
        self.voice_state.status_note = Some("Listening on your Windows microphone...".into());
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = tokio::task::spawn_blocking(|| crate::voice_audio::listen_once_windows(15))
                .await
                .unwrap_or_else(|e| Err(format!("Listen task failed: {e}")));
            let _ = tx.send(AppEvent::VoiceListenResult { call_id, result: res });
            ctx.request_repaint();
        });
    }

    fn send_voice_utterance(&mut self, text: String) {
        let clean = text.trim().to_string();
        if clean.is_empty() {
            return;
        }
        self.stop_tts();
        let Some(call_id) = self.voice_state.call_id.clone() else { return };
        let Some(c) = self.gitu_client.clone() else { return };
        let turn_id = self.voice_state.next_turn_id();
        self.voice_state.phase = VoicePhase::Thinking;
        self.voice_state.live_caption = clean.clone();
        self.voice_state.push_transcript("user", &clean);
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = c.send_voice_turn(&call_id, &turn_id, &clean).await;
            let _ = tx.send(AppEvent::VoiceTurnReplied { call_id, result: res });
            ctx.request_repaint();
        });
    }

    fn end_voice_call(&mut self) {
        self.stop_tts();
        let call_id = self.voice_state.call_id.clone();
        let transcript = self.voice_state.transcript.clone();
        self.voice_state.reset_call();
        if let (Some(c), Some(cid)) = (self.gitu_client.clone(), call_id) {
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                if !transcript.is_empty() {
                    let _ = c.save_voice_transcript(&cid, &transcript).await;
                }
                let _ = c.end_voice_call(&cid).await;
                let _ = tx.send(AppEvent::VoiceCallEnded { call_id: cid });
                ctx.request_repaint();
            });
        }
    }

    fn handle_voice_action(&mut self, va: VoiceAction) {
        if va.toggle_mute {
            self.voice_state.muted = !self.voice_state.muted;
            if self.voice_state.muted {
                self.stop_tts();
            } else if self.voice_state.active && self.voice_state.phase == VoicePhase::Listening {
                self.spawn_voice_listen_once();
            }
        }
        if va.toggle_tts {
            self.voice_state.tts_enabled = !self.voice_state.tts_enabled;
            if !self.voice_state.tts_enabled {
                self.stop_tts();
            }
        }
        if va.toggle_minimize {
            self.voice_state.minimized = !self.voice_state.minimized;
        }
        if va.end_call {
            self.end_voice_call();
        }
        if va.listen_now {
            self.stop_tts();
            self.spawn_voice_listen_once();
        }
        if let Some(text) = va.send_spoken_text {
            self.send_voice_utterance(text);
        }
        if va.open_config {
            self.voice_state.config_modal_open = true;
            self.fetch_voice_config();
        }
        if let Some((url, key, secret)) = va.save_config {
            if let Some(c) = self.gitu_client.clone() {
                self.voice_state.cfg_saving = true;
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::VoiceConfigSaved(c.save_voice_config(&url, &key, &secret).await));
                    ctx.request_repaint();
                });
            }
        }
        if va.open_web_voice && !self.session.server_url.is_empty() {
            open_url(self.session.server_url.trim_end_matches('/'));
        }
    }

    fn open_or_create_dm(&mut self, agent_id: &str) {
        if let Some(conv) = self.conversations.iter().find(|c| c.member_ids.contains(&agent_id.to_string())) {
            let cid = conv.id.clone();
            self.select_conversation(cid);
            return;
        }
        if let Some(client) = self.gitu_client.clone() {
            let title = self.agents.iter().find(|a| a.id == agent_id).map(|a| a.name.clone()).unwrap_or_else(|| "Agent".into());
            let aid = agent_id.to_string();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                let _ = tx.send(AppEvent::ConversationCreated(client.create_conversation(&title, vec![aid], "dm").await));
                ctx.request_repaint();
            });
        }
    }

    fn send_chat_message(&mut self, text: String, files: Vec<(String, String, String)>, referenced_ids: Vec<String>) {
        let Some(cid) = self.active_conv_id.clone() else {
            self.show_toast("No active chat", "Select or create a conversation first.", true);
            return;
        };
        let msg_id = uuid::Uuid::new_v4().to_string();
        let now_iso = chrono::Utc::now().to_rfc3339();
        let mut pending_art_ids = Vec::new();
        if !files.is_empty() {
            let arts = self.conv_artifacts.entry(cid.clone()).or_default();
            for (idx, (name, mime, data_url)) in files.iter().enumerate() {
                let pending_id = format!("pending-{msg_id}-{idx}");
                let approx_bytes = data_url
                    .split_once(";base64,")
                    .map(|(_, b64)| ((b64.len() as u64) * 3) / 4)
                    .unwrap_or(0);
                arts.push(TeamArtifact {
                    id: pending_id.clone(),
                    name: name.clone(),
                    mime: mime.clone(),
                    size: approx_bytes,
                    created_at: now_iso.clone(),
                });
                pending_art_ids.push(pending_id);
            }
        }
        let display_text = text.clone();
        self.conv_messages.entry(cid.clone()).or_default().push(TeamMessage {
            id: msg_id.clone(),
            seq: 0,
            role: "user".into(),
            agent_id: None,
            agent_name: None,
            text: display_text,
            ts: now_iso,
            revision: 0,
            attempt: 0,
            status: "sending".into(),
            via: None,
            artifact_ids: if pending_art_ids.is_empty() { None } else { Some(pending_art_ids) },
            referenced_message_ids: if referenced_ids.is_empty() { None } else { Some(referenced_ids.clone()) },
            learned: Vec::new(),
        });
        let Some(client) = self.gitu_client.clone() else {
            self.show_toast("Offline", "Message queued locally (connect to send).", false);
            return;
        };
        let tid = self.active_thread_id.clone();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let res = client.send_team_message_with_files(&cid, &msg_id, &text, &tid, files, &referenced_ids).await;
            let _ = tx.send(AppEvent::SendMessageResult { conv_id: cid, result: res });
            ctx.request_repaint();
        });
    }

    fn load_proactivity_and_learning(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            let (learn, pro) = tokio::join!(c.get_cowork_learning(), c.get_cowork_proactivity());
            let _ = tx.send(AppEvent::LearningLoaded(learn));
            let _ = tx.send(AppEvent::ProactivityLoaded(pro));
            ctx.request_repaint();
        });
    }

    fn refresh_library_assets(&self) {
        let Some(c) = self.gitu_client.clone() else { return };
        let conv_ids: Vec<String> = self.conversations.iter().take(30).map(|cv| cv.id.clone()).collect();
        let tx = self.tx.clone();
        let ctx = self.egui_ctx.clone();
        self.rt.spawn(async move {
            for cid in conv_ids {
                if let Ok(view) = c.team_chat(&cid, "main").await {
                    let _ = tx.send(AppEvent::TeamChatLoaded { conv_id: cid, result: Ok(view) });
                }
            }
            ctx.request_repaint();
        });
    }

    fn handle_secondary_action(&mut self, sa: crate::ui::views::SecondaryAction) {
        self.request_app_logos(sa.fetch_logo_urls);
        if let Some(aid) = sa.open_agent_chat {
            self.open_or_create_dm(&aid);
        }
        if sa.open_create_agent {
            self.agent_editor.open_create();
            self.load_proactivity_and_learning();
        }
        if let Some(aid) = sa.open_edit_agent {
            if let Some(ag) = self.agents.iter().find(|a| a.id == aid).cloned() {
                self.agent_editor.open_edit(&ag);
                self.load_proactivity_and_learning();
                self.refresh_connected_apps_for_agent(ag.id);
            }
        }
        if sa.create_all_team {
            self.create_all_pikpam_specialists();
        }
        if let Some(rid) = sa.select_inbox_room {
            self.load_inbox_messages(rid);
        }
        if let Some((rid, text, owner_only)) = sa.send_inbox_msg {
            if let Some(client) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    if let Err(e) = client.send_inbox_message_with_visibility(&rid, &text, owner_only).await {
                        let _ = tx.send(AppEvent::Toast { title: "Send failed".into(), message: e, is_error: true });
                    }
                    let res = client.inbox_messages(&rid).await;
                    let _ = tx.send(AppEvent::InboxMessagesLoaded { room_id: rid, result: res });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, typing)) = sa.send_inbox_typing {
            if let Some(client) = self.gitu_client.clone() {
                self.rt.spawn(async move {
                    let _ = client.send_inbox_typing(&rid, typing).await;
                });
            }
        }
        if let Some((rid, mid, emoji)) = sa.toggle_inbox_reaction {
            if let Some(client) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    match client.toggle_inbox_reaction(&rid, &mid, &emoji).await {
                        Ok(updated) => {
                            let _ = tx.send(AppEvent::InboxMessageUpdated { room_id: rid, message: updated });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::Toast { title: "Reaction failed".into(), message: e, is_error: true });
                        }
                    }
                    ctx.request_repaint();
                });
            }
        }
        if let Some(req) = sa.create_inbox_room {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c
                        .create_inbox_room_full(
                            &req.title,
                            &req.kind,
                            req.agent_ids,
                            req.member_ids,
                            &req.trigger_mode,
                            &req.notes_visibility,
                            req.project_path.as_deref(),
                            req.project_collaboration,
                            &req.memory_mode,
                            req.guest_can_run_code,
                            req.guest_can_view_files,
                        )
                        .await;
                    let _ = tx.send(AppEvent::InboxRoomCreated(res));
                    let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(preview_url) = sa.open_inbox_preview_url {
            let full_url = if preview_url.starts_with("http://") || preview_url.starts_with("https://") {
                preview_url
            } else {
                format!(
                    "{}{}",
                    self.session.server_url.trim_end_matches('/'),
                    preview_url
                )
            };
            open_url(&full_url);
        }
        if let Some((rid, rel_dir)) = sa.load_inbox_files {
            self.secondary_state.inbox_ui.files_loading = true;
            self.secondary_state.inbox_ui.files_error = None;
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.list_inbox_files(&rid, &rel_dir).await;
                    let _ = tx.send(AppEvent::InboxFilesLoaded { room_id: rid, result: res });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, rel_path)) = sa.read_inbox_file {
            self.secondary_state.inbox_ui.files_loading = true;
            self.secondary_state.inbox_ui.files_error = None;
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.read_inbox_file(&rid, &rel_path).await;
                    let _ = tx.send(AppEvent::InboxFileLoaded { room_id: rid, result: res });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, patch)) = sa.update_inbox_room {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.update_inbox_room(&rid, patch).await {
                        Ok(()) => (true, "Room updated.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(rid) = sa.delete_inbox_room {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.delete_inbox_room(&rid).await;
                    let _ = tx.send(AppEvent::InboxRoomDeleted { room_id: rid, result: res });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(rid) = sa.summarize_inbox_room {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.summarize_inbox_room(&rid).await {
                        Ok(()) => (true, "Meeting summarized.".to_string()),
                        Err(e) => (false, e),
                    };
                    let ws = c.inbox_workspace(&rid).await;
                    let _ = tx.send(AppEvent::InboxWorkspaceLoaded { room_id: rid, result: ws });
                    let _ = tx.send(AppEvent::Toast { title: "Inbox".into(), message, is_error: !ok });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(rid) = sa.load_inbox_workspace {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let ws = c.inbox_workspace(&rid).await;
                    let _ = tx.send(AppEvent::InboxWorkspaceLoaded { room_id: rid, result: ws });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, kind, title, content)) = sa.create_inbox_note {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.create_inbox_note(&rid, &kind, &title, &content).await {
                        Ok(()) => (true, "Note saved.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, nid, include_tasks)) = sa.share_inbox_note {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.share_inbox_note(&rid, &nid, include_tasks).await {
                        Ok(()) => (true, "Note shared to room chat.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, nid)) = sa.delete_inbox_note {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.delete_inbox_note(&rid, &nid).await {
                        Ok(()) => (true, "Note deleted.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, title, desc, kind, assignee)) = sa.create_inbox_task {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.create_inbox_task(&rid, &title, &desc, &kind, &assignee).await {
                        Ok(()) => (true, "Task created.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, tid, status)) = sa.update_inbox_task_status {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.update_inbox_task_status(&rid, &tid, &status).await {
                        Ok(()) => (true, format!("Task marked {status}.")),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, tid)) = sa.delete_inbox_task {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.delete_inbox_task(&rid, &tid).await {
                        Ok(()) => (true, "Task deleted.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, tid, proj)) = sa.delegate_inbox_task_code {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.delegate_inbox_task_code(&rid, &tid, proj.as_deref()).await {
                        Ok(run_id) => (true, format!("Started Coding Agent run {run_id}.")),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, tid)) = sa.delegate_inbox_task_subagent {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.delegate_inbox_task_subagent(&rid, &tid).await {
                        Ok(()) => (true, "Sub-agent finished and saved report.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((rid, title, goal, proj, mode)) = sa.start_inbox_project_run {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.start_inbox_project_run(&rid, &title, &goal, proj.as_deref(), &mode).await {
                        Ok(run_id) => (true, format!("Live project run {run_id} started! Everyone in the room can watch progress.")),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: Some(rid), message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((label, email, scope, room_id, policy, max_uses)) = sa.create_inbox_invite {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    match c.create_inbox_invite(&label, &email, &scope, room_id.as_deref(), &policy, max_uses).await {
                        Ok(url) => {
                            let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                            let _ = tx.send(AppEvent::InboxActionDone {
                                room_id: None,
                                message: "Invite link created! Copy it from the modal.".to_string(),
                                ok: true,
                                invite_url: Some(url),
                            });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::InboxActionDone { room_id: None, message: e, ok: false, invite_url: None });
                        }
                    }
                    ctx.request_repaint();
                });
            }
        }
        if let Some(iid) = sa.revoke_inbox_invite {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.revoke_inbox_invite(&iid).await {
                        Ok(()) => (true, "Invite revoked.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: None, message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((mid, patch)) = sa.update_inbox_member {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (ok, message) = match c.update_inbox_member(&mid, patch).await {
                        Ok(()) => (true, "Collaborator permissions updated.".to_string()),
                        Err(e) => (false, e),
                    };
                    let _ = tx.send(AppEvent::InboxStateLoaded(c.inbox_state().await));
                    let _ = tx.send(AppEvent::InboxActionDone { room_id: None, message, ok, invite_url: None });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((root, path)) = sa.browse_files {
            if let Some(client) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::FilesLoaded(client.list_files(&root, &path).await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((root, path, rev, content)) = sa.save_file {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.save_file(&root, &path, rev.as_deref(), &content).await.map(|()| path);
                    let _ = tx.send(AppEvent::FileSaved(r));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(name) = sa.create_project {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.create_project(&name).await;
                    let _ = tx.send(AppEvent::ProjectAdded(r));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(p) = sa.add_project_folder {
            self.add_selected_folder(p);
        }
        if sa.local_link_pair_this_pc {
            if let Some(c) = self.gitu_client.clone() {
                let device = self.secondary_state.local_link_device_name.trim().to_string();
                let link = self.native_local_link.clone();
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = async {
                        let pc = c.local_link_pair_code().await?;
                        link.pair_and_connect(&pc.bundle, "", &device).await
                    }
                    .await;
                    let (message, ok) = match res {
                        Ok(()) => ("This PC is linked! Add a folder below to share it with your Cloud Agent.".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((input, code, device)) = sa.local_link_connect {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                // Accept a bare pair code in the first field: pair against the connected Cloud Agent URL.
                let (link_input, link_code) = if !input.contains("://")
                    && code.trim().is_empty()
                    && !self.session.server_url.trim().is_empty()
                {
                    (self.session.server_url.clone(), input.clone())
                } else {
                    (input.clone(), code.clone())
                };
                let link = self.native_local_link.clone();
                let client = self.gitu_client.clone();
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (message, ok) = match link.pair_and_connect(&link_input, &link_code, &device).await {
                        Ok(()) => ("This PC is linked to your Cloud Agent.".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    if let Some(c) = client {
                        let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    }
                    ctx.request_repaint();
                });
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let is_bundle = input.trim().to_ascii_lowercase().starts_with("gitu-link://");
                    let res = if is_bundle {
                        c.local_link_connect(Some(&input), None, None, Some(&device)).await
                    } else {
                        c.local_link_connect(None, Some(&input), Some(&code), Some(&device)).await
                    };
                    let (message, ok) = match res {
                        Ok(_) => ("This PC is paired. Waiting for the Cloud Agent connection…".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if sa.local_link_disconnect {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                self.native_local_link.disconnect();
                let _ = self.tx.send(AppEvent::LocalLinkActionDone {
                    message: "This PC is no longer linked to the Cloud Agent.".to_string(),
                    ok: true,
                });
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (message, ok) = match c.local_link_disconnect().await {
                        Ok(_) => ("This PC is no longer linked to the Cloud Agent.".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((key, value)) = sa.local_link_policy_patch {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                self.native_local_link.update_policy_bool(key, value);
                let _ = self.tx.send(AppEvent::LocalLinkActionDone {
                    message: "Link permissions updated.".to_string(),
                    ok: true,
                });
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let mut obj = serde_json::Map::new();
                    obj.insert(key.to_string(), serde_json::Value::Bool(value));
                    let (message, ok) = match c.local_link_update_policy(serde_json::Value::Object(obj)).await {
                        Ok(_) => ("Link permissions updated.".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(folder) = sa.local_link_add_folder {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                self.native_local_link.add_folder(&folder);
                let _ = self.tx.send(AppEvent::LocalLinkActionDone {
                    message: format!("Shared folder added: {folder}"),
                    ok: true,
                });
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = async {
                        let st = c.local_link_status().await?;
                        let mut folders = st.client.policy.allowed_folders.clone();
                        if !folders.iter().any(|f| f == &folder) {
                            folders.push(folder.clone());
                        }
                        c.local_link_update_policy(serde_json::json!({ "allowedFolders": folders })).await.map(|_| ())
                    }
                    .await;
                    let (message, ok) = match res {
                        Ok(()) => (format!("Shared folder added: {folder}"), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(folder) = sa.local_link_remove_folder {
            if crate::local_link::is_cloud_mode(&self.session.server_mode) {
                self.native_local_link.remove_folder(&folder);
                let _ = self.tx.send(AppEvent::LocalLinkActionDone {
                    message: format!("Shared folder removed: {folder}"),
                    ok: true,
                });
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = async {
                        let st = c.local_link_status().await?;
                        let mut folders = st.client.policy.allowed_folders.clone();
                        folders.retain(|f| f != &folder);
                        c.local_link_update_policy(serde_json::json!({ "allowedFolders": folders })).await.map(|_| ())
                    }
                    .await;
                    let (message, ok) = match res {
                        Ok(()) => (format!("Shared folder removed: {folder}"), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((peer_id, folder)) = sa.local_link_add_project {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.add_project_on_peer(&folder, Some(&peer_id)).await;
                    let (message, ok) = match res {
                        Ok(_) => (format!("Laptop folder added as project: {folder}"), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::ProjectsLoaded(c.list_projects().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(peer) = sa.local_link_test_peer {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (message, ok) = match c.local_link_test(&peer).await {
                        Ok(r) if r.ok => (
                            r.output.unwrap_or_else(|| format!("Local PC responded in {} ms.", r.latency_ms.unwrap_or(0))),
                            true,
                        ),
                        Ok(r) => (r.error.unwrap_or_else(|| "Local PC test failed.".into()), false),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(peer) = sa.local_link_revoke_peer {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (message, ok) = match c.local_link_revoke_peer(&peer).await {
                        Ok(_) => ("Local PC link revoked.".to_string(), true),
                        Err(e) => (e, false),
                    };
                    let _ = tx.send(AppEvent::LocalLinkActionDone { message, ok });
                    let _ = tx.send(AppEvent::LocalLinkStatusLoaded(c.local_link_status().await));
                    ctx.request_repaint();
                });
            }
        }
        if sa.refresh_cloud && !self.session.pikpam_token.is_empty() {
            self.fetch_pikpam_account(self.session.pikpam_token.clone(), self.session.pikpam_user.clone());
        }
        if let Some(vps_id) = sa.connect_cloud_vps {
            self.connect_cloud_instance(vps_id);
        }
        if sa.claim_free_cloud && !self.session.pikpam_token.is_empty() {
            let tok = self.session.pikpam_token.clone();
            let pik = self.pikpam_client.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                let _ = tx.send(AppEvent::PikpamFreeClaimResult(pik.claim_free_cloud(&tok, None).await));
                ctx.request_repaint();
            });
        }
        if let Some(plan_id) = sa.order_plan {
            let tok = self.session.pikpam_token.clone();
            let pik = self.pikpam_client.clone();
            let tx = self.tx.clone();
            let ctx = self.egui_ctx.clone();
            self.rt.spawn(async move {
                let res = pik.order_cloud(&tok, &plan_id, None, "WALLET", None).await.map(|r| (r.authorization_url, r.reference));
                let _ = tx.send(AppEvent::PikpamOrderResult(res));
                ctx.request_repaint();
            });
        }
        if sa.download_local_server {
            self.download_local_server();
        }
        if sa.check_server_update {
            self.check_local_server_update(false);
        }
        if sa.check_app_update {
            self.check_and_download_app_update(false);
        }
        if sa.install_app_update {
            self.install_ready_app_update();
        }
        if let Some((url, key)) = sa.connect_local {
            self.connect_local_server(url, String::new(), String::new(), key);
        }
        if let Some((prov, model)) = sa.save_model {
            self.apply_model_selection_immediately(&self.egui_ctx.clone(), &prov, &model, false);
        }
        if let Some(lang) = sa.set_language {
            self.prefs.language = lang;
            let _ = save_prefs(&self.prefs);
        }
        if let Some(theme) = sa.set_theme {
            self.set_theme_mode(&theme);
        }
        if let Some(accent) = sa.set_accent {
            self.set_accent(&accent);
        }
        if let Some(scale) = sa.set_ui_scale {
            self.set_ui_scale(&scale);
        }
        if let Some(enabled) = sa.toggle_pikfly {
            self.toggle_pikfly(enabled);
        }
        if let Some(mode) = sa.set_pikfly_mode {
            let parsed = crate::pikfly::PikflyMode::from_str(&mode);
            self.pikfly.mode = parsed;
            self.prefs.pikfly_mode = parsed.as_str().to_string();
            let _ = save_prefs(&self.prefs);
        }
        if let Some(allow) = sa.set_pikfly_allow_drive {
            self.prefs.pikfly_allow_drive = allow;
            let _ = save_prefs(&self.prefs);
        }
        if let Some(speak) = sa.set_pikfly_speak {
            self.prefs.pikfly_speak_replies = speak;
            let _ = save_prefs(&self.prefs);
        }
        if let Some(live) = sa.set_pikfly_live {
            self.prefs.pikfly_live_mode = live;
            let _ = save_prefs(&self.prefs);
        }
        if let Some(verify) = sa.set_pikfly_verify {
            self.prefs.pikfly_verify_steps = verify;
            let _ = save_prefs(&self.prefs);
        }
        if let Some((prov, url, lang)) = sa.set_pikfly_stt {
            if prov.eq_ignore_ascii_case("whisper-local") {
                if let Err(err) = crate::pikfly::validate_loopback_whisper_url(&url) {
                    self.show_toast("Local Whisper URL rejected", err, true);
                } else {
                    self.prefs.pikfly_stt_provider = prov;
                    self.prefs.pikfly_whisper_url = url;
                    self.prefs.pikfly_stt_language = lang;
                    let _ = save_prefs(&self.prefs);
                    self.show_toast("Pikfly STT updated", "Local Whisper loopback endpoint saved.", false);
                }
            } else {
                self.prefs.pikfly_stt_provider = prov;
                self.prefs.pikfly_stt_language = lang;
                let _ = save_prefs(&self.prefs);
            }
        }
        if let Some(app_name) = sa.set_pikfly_private_app {
            self.prefs.pikfly_private_app = app_name.clone();
            self.secondary_state.pikfly_private_app = app_name;
            let _ = save_prefs(&self.prefs);
        }
        if let Some(ex) = sa.add_pikfly_excluded_app {
            if !self.prefs.pikfly_excluded_apps.iter().any(|s| s.eq_ignore_ascii_case(&ex)) {
                self.prefs.pikfly_excluded_apps.push(ex);
                let _ = save_prefs(&self.prefs);
            }
        }
        if let Some(ex) = sa.remove_pikfly_excluded_app {
            self.prefs.pikfly_excluded_apps.retain(|s| !s.eq_ignore_ascii_case(&ex));
            let _ = save_prefs(&self.prefs);
        }
        if let Some((app_name, note)) = sa.add_pikfly_app_note {
            if self.prefs.pikfly_app_notes.len() < 10 || self.prefs.pikfly_app_notes.contains_key(&app_name) {
                let entry = self.prefs.pikfly_app_notes.entry(app_name).or_default();
                if entry.len() < 5 {
                    entry.push(note);
                    let _ = save_prefs(&self.prefs);
                }
            }
        }
        if let Some((app_name, idx)) = sa.remove_pikfly_app_note {
            if let Some(list) = self.prefs.pikfly_app_notes.get_mut(&app_name) {
                if idx < list.len() {
                    list.remove(idx);
                }
                if list.is_empty() {
                    self.prefs.pikfly_app_notes.remove(&app_name);
                }
                let _ = save_prefs(&self.prefs);
            }
        }
        if sa.open_setup_wizard {
            self.open_setup_wizard(true);
        }
        if sa.open_sign_in {
            self.onboarding_flow_active = true;
            self.screen = AppScreen::Onboarding(OnboardingStep::SignIn);
        }
        if sa.open_onboarding {
            self.onboarding_flow_active = true;
            self.screen = AppScreen::Onboarding(OnboardingStep::SetupTeam);
        }
        if sa.sign_out {
            self.logout_clear_ai_providers = false;
            self.logout_modal_open = true;
        }
        if sa.refresh_data {
            if self.active_tab == RailTab::Activity {
                self.fetch_usage(true);
            }
            if let Some(c) = self.gitu_client.clone() {
                self.start_workspace_sync(c);
            }
        }
        if let Some(rid) = sa.open_run_id {
            self.active_tab = RailTab::Code;
            self.select_coding_run(rid);
        }
        if sa.open_cloud {
            self.active_tab = RailTab::Cloud;
        }
        if sa.load_settings_console {
            self.load_settings_console_data();
        }
        if let Some(access) = sa.save_coding_perms {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    match c.save_coding_permissions(&access).await {
                        Ok(()) => {
                            let _ = tx.send(AppEvent::CodingPermissionsLoaded(c.coding_permissions().await));
                            let msg = if access == "full" {
                                "Full coding access enabled"
                            } else {
                                "Coding runs will ask before edits"
                            };
                            let _ = tx.send(AppEvent::Toast {
                                title: "Coding permissions".into(),
                                message: msg.into(),
                                is_error: false,
                            });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::Toast {
                                title: "Coding permissions not saved".into(),
                                message: e,
                                is_error: true,
                            });
                        }
                    }
                    ctx.request_repaint();
                });
            } else {
                self.show_toast(
                    "Not connected",
                    "Connect to a workspace before changing coding permissions.",
                    true,
                );
            }
        }
        if let Some(prof) = sa.save_team_profile {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.save_team_profile(&prof).await;
                    let _ = tx.send(AppEvent::Toast { title: "Profile saved".into(), message: "Team profile updated.".into(), is_error: false });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((preset, adv)) = sa.save_chief_settings {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.save_chief_settings(&preset, adv).await;
                    let _ = tx.send(AppEvent::ChiefSettingsLoaded(c.chief_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((pat, ans)) = sa.add_chief_answer_rule {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.add_chief_answer_rule(&pat, &ans).await;
                    let _ = tx.send(AppEvent::ChiefSettingsLoaded(c.chief_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = sa.delete_chief_answer_rule {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.delete_chief_answer_rule(&id).await;
                    let _ = tx.send(AppEvent::ChiefSettingsLoaded(c.chief_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(prefix) = sa.add_chief_cmd_rule {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.add_chief_command_rule(&prefix).await;
                    let _ = tx.send(AppEvent::ChiefSettingsLoaded(c.chief_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = sa.delete_chief_cmd_rule {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.delete_chief_command_rule(&id).await;
                    let _ = tx.send(AppEvent::ChiefSettingsLoaded(c.chief_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = sa.revoke_chief_decision {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.revoke_chief_decision(&id).await;
                    let _ = tx.send(AppEvent::ChiefDecisionsLoaded(c.chief_decisions(30).await.map(|r| r.decisions)));
                    ctx.request_repaint();
                });
            }
        }
        // --- Personal Vault Actions ---
        let va = sa.vault_action;
        if va.refresh {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::VaultLoaded(c.vault_list().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((acc, site, http)) = va.save_policy {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let pol = json!({
                    "agentAccessEnabled": acc,
                    "enforceSiteMatch": site,
                    "blockInsecureHttp": http
                });
                self.rt.spawn(async move {
                    let _ = c.save_vault_policy(&pol).await;
                    let _ = tx.send(AppEvent::VaultLoaded(c.vault_list().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(item_id) = va.reveal_item {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.vault_reveal(&item_id).await;
                    let _ = tx.send(AppEvent::VaultItemRevealed { id: item_id, result: res });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(req) = va.save_item {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let save_res: Result<String, String> = if let Some(ref meta) = req.editing_meta {
                        match c.vault_reveal(&meta.id).await {
                            Ok(full) => {
                                let merged = crate::ui::vault::merge_vault_fields(
                                    meta,
                                    &req.draft_fields,
                                    &full.fields,
                                    req.revealed_loaded,
                                );
                                let payload = json!({
                                    "label": req.label,
                                    "sites": req.sites,
                                    "fields": merged,
                                });
                                c.update_vault_item(&meta.id, &payload)
                                    .await
                                    .map(|()| "Vault item updated.".to_string())
                            }
                            Err(e) => Err(e),
                        }
                    } else {
                        let payload = json!({
                            "category": req.category,
                            "label": req.label,
                            "sites": req.sites,
                            "fields": req.draft_fields,
                        });
                        c.save_vault_item(&payload)
                            .await
                            .map(|()| "Saved securely in Personal Vault.".to_string())
                    };
                    if save_res.is_ok() {
                        let _ = tx.send(AppEvent::VaultLoaded(c.vault_list().await));
                    }
                    let _ = tx.send(AppEvent::VaultItemSaved { result: save_res });
                    ctx.request_repaint();
                });
            } else {
                self.secondary_state.vault.editor.saving = false;
                self.secondary_state.vault.editor.form_error = Some("Connect to a server to save vault items.".into());
            }
        }
        if let Some(id) = va.delete_item {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.delete_vault_item(&id).await.map(|()| "Vault item deleted.".to_string());
                    if r.is_ok() {
                        let _ = tx.send(AppEvent::VaultLoaded(c.vault_list().await));
                    }
                    let _ = tx.send(AppEvent::VaultItemDeleted { result: r });
                    ctx.request_repaint();
                });
            }
        }

        // --- Connections & Custom APIs Actions ---
        let ca = sa.connections_action;
        if ca.refresh_all {
            let aid = self.secondary_state.connections.selected_agent_id.clone();
            let q = self.secondary_state.connections.search_query.trim().to_string();
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let (apps_r, custom_r) = tokio::join!(
                        c.connected_apps_page(&aid, &q, None),
                        c.list_custom_connections(),
                    );
                    let _ = tx.send(AppEvent::ConnectedAppsPageLoaded { append: false, result: apps_r });
                    let _ = tx.send(AppEvent::CustomConnectionsLoaded(custom_r.map(|r| r.connections)));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((aid, search, cursor, append)) = ca.load_apps {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.connected_apps_page(&aid, &search, cursor.as_deref()).await;
                    let _ = tx.send(AppEvent::ConnectedAppsPageLoaded { append, result: r });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(aid) = ca.open_connect_mailbox {
            self.active_tab = RailTab::Mail;
            self.mail_state.open_connect_modal((!aid.is_empty()).then_some(aid), None);
            self.fetch_mail_accounts();
        }
        if let Some((service, aid)) = ca.connect_app_oauth {
            if matches!(service.to_ascii_lowercase().as_str(), "mail" | "mailbox" | "imap") {
                self.active_tab = RailTab::Mail;
                self.mail_state.open_connect_modal((!aid.is_empty()).then_some(aid), None);
                self.fetch_mail_accounts();
            } else if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.connect_app(&service, &aid, None).await.map(|res| res.url.or(res.redirect_url));
                    let _ = tx.send(AppEvent::AppConnectUrl(r));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((slug, aid, cfg_id, scheme, fields, alias, req_id)) = ca.connect_app_creds {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let search = self.secondary_state.connections.search_query.trim().to_string();
                self.secondary_state.connections.cred_modal.open = false;
                self.secondary_state.connections.cred_modal.submitting = false;
                self.rt.spawn(async move {
                    match c
                        .connect_app_with_credentials(
                            &slug,
                            &aid,
                            &cfg_id,
                            &scheme,
                            &fields,
                            alias.as_deref(),
                            req_id.as_deref(),
                        )
                        .await
                    {
                        Ok(_) => {
                            let _ = tx.send(AppEvent::ConnectedAppsPageLoaded {
                                append: false,
                                result: c.connected_apps_page(&aid, &search, None).await,
                            });
                            if let Some(rid) = req_id {
                                let _ = tx.send(AppEvent::ResolveRequestResult {
                                    request_id: rid,
                                    result: Ok(()),
                                });
                            }
                            let _ = tx.send(AppEvent::Toast {
                                title: "App connected".into(),
                                message: format!("Connected {slug} successfully."),
                                is_error: false,
                            });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::Toast {
                                title: "Connection failed".into(),
                                message: e,
                                is_error: true,
                            });
                        }
                    }
                    ctx.request_repaint();
                });
            }
        }
        if let Some((aid, acc_id)) = ca.assign_app {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let search = self.secondary_state.connections.search_query.trim().to_string();
                self.rt.spawn(async move {
                    match c.assign_app_account(&aid, &acc_id).await {
                        Ok(()) => {
                            let _ = tx.send(AppEvent::ConnectedAppsPageLoaded {
                                append: false,
                                result: c.connected_apps_page(&aid, &search, None).await,
                            });
                            let _ = tx.send(AppEvent::Toast {
                                title: "Account assigned".into(),
                                message: "This teammate can now use the selected app account.".into(),
                                is_error: false,
                            });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::Toast { title: "Assign failed".into(), message: e, is_error: true });
                        }
                    }
                    ctx.request_repaint();
                });
            }
        }
        if let Some((aid, acc_id)) = ca.disconnect_app {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let search = self.secondary_state.connections.search_query.trim().to_string();
                self.rt.spawn(async move {
                    let _ = c.disconnect_app(&aid, &acc_id).await;
                    let _ = tx.send(AppEvent::ConnectedAppsPageLoaded {
                        append: false,
                        result: c.connected_apps_page(&aid, &search, None).await,
                    });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(pid) = ca.revoke_permission {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let aid = self.secondary_state.connections.selected_agent_id.clone();
                let search = self.secondary_state.connections.search_query.trim().to_string();
                self.rt.spawn(async move {
                    let _ = c.revoke_app_permission(&pid).await;
                    let _ = tx.send(AppEvent::ConnectedAppsPageLoaded {
                        append: false,
                        result: c.connected_apps_page(&aid, &search, None).await,
                    });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(key) = ca.configure_composio {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                let aid = self.secondary_state.connections.selected_agent_id.clone();
                self.rt.spawn(async move {
                    match c.configure_composio(&key).await {
                        Ok(()) => {
                            let _ = tx.send(AppEvent::ConnectedAppsPageLoaded {
                                append: false,
                                result: c.connected_apps_page(&aid, "", None).await,
                            });
                        }
                        Err(e) => {
                            let _ = tx.send(AppEvent::Toast { title: "Setup failed".into(), message: e, is_error: true });
                        }
                    }
                    ctx.request_repaint();
                });
            }
        }
        if let Some(payload) = ca.save_and_test_custom {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.save_custom_connection(&payload).await;
                    if res.is_ok() {
                        let _ = tx.send(AppEvent::CustomConnectionsLoaded(
                            c.list_custom_connections().await.map(|r| r.connections),
                        ));
                    }
                    let _ = tx.send(AppEvent::CustomConnectionSaved { result: res, run_test: true });
                    ctx.request_repaint();
                });
            } else {
                let modal = &mut self.secondary_state.connections.custom_modal;
                modal.saving = false;
                modal.status_is_error = true;
                modal.status_text = Some("Connect to a server to save custom connections.".into());
            }
        }
        if let Some(id) = ca.test_custom {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.test_custom_connection(&id).await;
                    let _ = tx.send(AppEvent::CustomConnectionsLoaded(
                        c.list_custom_connections().await.map(|r| r.connections),
                    ));
                    let _ = tx.send(AppEvent::CustomConnectionTested { id, result: r });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = ca.delete_custom {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let r = c.delete_custom_connection(&id).await;
                    let _ = tx.send(AppEvent::CustomConnectionsLoaded(
                        c.list_custom_connections().await.map(|r| r.connections),
                    ));
                    let _ = tx.send(AppEvent::CustomConnectionDeleted { id, result: r });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((name, cmd, args)) = sa.add_mcp_server {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.add_mcp_server(&name, &cmd, args).await;
                    let _ = tx.send(AppEvent::McpLoaded(c.list_mcp_servers().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(name) = sa.delete_mcp_server {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.delete_mcp_server(&name).await;
                    let _ = tx.send(AppEvent::McpLoaded(c.list_mcp_servers().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((name, desc, instr)) = sa.save_skill {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.save_skill(&name, &desc, &instr).await;
                    let _ = tx.send(AppEvent::SkillsLoaded(c.list_skills().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(name) = sa.delete_skill {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.delete_skill(&name).await;
                    let _ = tx.send(AppEvent::SkillsLoaded(c.list_skills().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((id, approve)) = sa.resolve_pending_skill {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.resolve_pending_skill(&id, approve).await;
                    let _ = tx.send(AppEvent::PendingSkillsLoaded(c.list_pending_skills().await.map(|r| r.pending)));
                    let _ = tx.send(AppEvent::SkillsLoaded(c.list_skills().await));
                    ctx.request_repaint();
                });
            }
        }
        if sa.generate_pair_code {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::LocalLinkPairCode(c.local_link_pair_code().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((en, live, yield_m)) = sa.save_host_desktop {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = c.save_host_desktop_settings(en, live, yield_m).await;
                    let _ = tx.send(AppEvent::HostDesktopSettingsLoaded(c.host_desktop_settings().await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((id, name, role, provider, model, effort)) = sa.save_specialist {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c
                        .save_specialist(
                            id.as_deref(),
                            &name,
                            &role,
                            provider.as_deref(),
                            model.as_deref(),
                            effort.as_deref(),
                        )
                        .await;
                    let _ = tx.send(AppEvent::SpecialistSaved(res));
                    if let Ok(list) = c.list_specialists().await {
                        let _ = tx.send(AppEvent::SpecialistsLoaded(Ok(list)));
                    }
                    ctx.request_repaint();
                });
            } else {
                self.show_toast("Offline", "Connect to a server first to save specialists.", true);
            }
        }
        if let Some(id) = sa.delete_specialist {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.delete_specialist(&id).await.map(|_| id);
                    let _ = tx.send(AppEvent::SpecialistDeleted(res));
                    if let Ok(list) = c.list_specialists().await {
                        let _ = tx.send(AppEvent::SpecialistsLoaded(Ok(list)));
                    }
                    ctx.request_repaint();
                });
            }
        }
        if sa.refresh_models {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let _ = tx.send(AppEvent::ModelsLoaded(c.models_catalog(true).await));
                    ctx.request_repaint();
                });
            }
        }
        if let Some((env_var, key)) = sa.save_provider_key {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.save_api_key(&env_var, &key).await;
                    let _ = tx.send(AppEvent::ProviderKeySaved { env_var, result });
                    ctx.request_repaint();
                });
            } else {
                self.show_toast("Offline", "Connect to a server first to configure providers.", true);
            }
        }
        if let Some(env_var) = sa.delete_provider_key {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.delete_api_key(&env_var).await;
                    let _ = tx.send(AppEvent::ProviderKeyDeleted { env_var, result });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(provider_id) = sa.start_provider_oauth {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.start_provider_oauth(&provider_id).await;
                    let _ = tx.send(AppEvent::ProviderOAuthStarted { provider_id, result });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((provider_id, login_id, code)) = sa.submit_provider_oauth_code {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.submit_provider_oauth_code(&provider_id, &login_id, &code).await;
                    let _ = tx.send(AppEvent::ProviderOAuthCodeSubmitted { provider_id, result });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(provider_id) = sa.disconnect_provider_auth {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.disconnect_provider_auth(&provider_id).await;
                    let _ = tx.send(AppEvent::ProviderDisconnected { provider_id, result });
                    ctx.request_repaint();
                });
            }
        }
        if let Some(provider_id) = sa.install_provider_cli {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.show_toast("Installing CLI", format!("Downloading and attaching {provider_id} CLI…"), false);
                self.rt.spawn(async move {
                    let result = c.install_provider_cli(&provider_id).await;
                    let _ = tx.send(AppEvent::ProviderCliInstalled { provider_id, result });
                    ctx.request_repaint();
                });
            }
        }
        if let Some((id, label, base_url, model, env_var, api_key, tool_mode)) = sa.save_custom_provider {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c
                        .save_custom_provider_profile(
                            &id,
                            &label,
                            &base_url,
                            &model,
                            &env_var,
                            vec![model.clone()],
                            &tool_mode,
                        )
                        .await;
                    if res.is_ok() && !api_key.trim().is_empty() {
                        let _ = c.save_api_key(&env_var, &api_key).await;
                    }
                    let _ = tx.send(AppEvent::CustomProviderSaved(res));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = sa.delete_custom_provider {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let res = c.delete_custom_provider_profile(&id).await.map(|_| id);
                    let _ = tx.send(AppEvent::CustomProviderDeleted(res));
                    ctx.request_repaint();
                });
            }
        }
        if let Some(id) = sa.test_custom_provider {
            if let Some(c) = self.gitu_client.clone() {
                let tx = self.tx.clone();
                let ctx = self.egui_ctx.clone();
                self.rt.spawn(async move {
                    let result = c.test_custom_provider_profile(&id).await;
                    let _ = tx.send(AppEvent::CustomProviderTested { id, result });
                    ctx.request_repaint();
                });
            }
        }
    }
}

/// Extracts `(port, pathname)` when an OAuth authorize URL contains a loopback
/// `redirect_uri` (e.g. `http://127.0.0.1:1455/auth/callback` or
/// `http://localhost:53692/callback`) so the desktop app can temporarily relay
/// callbacks to a remote Cloud server without hitting `ERR_CONNECTION_REFUSED`.
pub(crate) fn extract_loopback_oauth_redirect(auth_url: &str) -> Option<(u16, String)> {
    let parsed = url::Url::parse(auth_url.trim()).ok()?;
    let redirect = parsed
        .query_pairs()
        .find(|(k, _)| k == "redirect_uri")
        .map(|(_, v)| v.into_owned())?;
    let redir = url::Url::parse(redirect.trim()).ok()?;
    if redir.scheme() != "http" {
        return None;
    }
    let host = redir.host_str()?.to_ascii_lowercase();
    if host != "127.0.0.1" && host != "localhost" {
        return None;
    }
    let port = redir.port()?;
    if port < 1024 {
        return None;
    }
    Some((port, redir.path().to_string()))
}

pub(crate) fn step_smooth_keyboard_scroll(remaining: &mut f32, dt: f32) -> f32 {
    if remaining.abs() < 0.5 {
        let out = *remaining;
        *remaining = 0.0;
        return out;
    }
    let factor = egui::emath::exponential_smooth_factor(0.92, 0.12, dt.clamp(0.001, 0.05));
    let applied = *remaining * factor;
    *remaining -= applied;
    if remaining.abs() < 0.5 {
        let tail = *remaining;
        *remaining = 0.0;
        applied + tail
    } else {
        applied
    }
}

#[cfg(test)]
mod scroll_tests {
    use super::*;

    #[test]
    fn smooth_keyboard_scroll_converges_cleanly_to_impulse() {
        let mut rem = -300.0_f32;
        let mut total = 0.0_f32;
        let mut steps = 0;
        while rem != 0.0 && steps < 120 {
            total += step_smooth_keyboard_scroll(&mut rem, 1.0 / 60.0);
            steps += 1;
        }
        assert_eq!(rem, 0.0);
        assert!(steps > 2 && steps < 60);
        assert!((total - (-300.0)).abs() < 0.01);
    }

    #[test]
    fn extracts_loopback_oauth_redirect_port_and_path_safely() {
        let codex = "https://auth.openai.com/oauth/authorize?response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&state=abc";
        assert_eq!(
            extract_loopback_oauth_redirect(codex),
            Some((1455, "/auth/callback".to_string()))
        );
        let remote = "https://claude.ai/oauth/authorize?redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback";
        assert_eq!(extract_loopback_oauth_redirect(remote), None);
        let priv_port = "https://example.com/auth?redirect_uri=http%3A%2F%2F127.0.0.1%3A80%2Fcb";
        assert_eq!(extract_loopback_oauth_redirect(priv_port), None);
    }
}
