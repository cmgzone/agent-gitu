pub mod gitu;
pub mod pikpam;
pub mod sse;

use crate::models::{
    AgentComputerStatus, AgentMemoryEntry, ChiefDecisionItem, ChiefSettingsResponse,
    CodingPermissions, ConnectedAppsResponse, CoworkHubSnapshot, CoworkLearningResponse,
    CoworkSpace, CustomConnectionProfile, CustomProviderProfile, EventPage, FileListing, GitStatus,
    HostDesktopSettingsResponse, InboxFileReadResponse, InboxFilesListResponse, InboxMessage,
    InboxMessagesResponse, InboxRoom, InboxStateResponse,
    InboxWorkspaceResponse, LocalLinkPairCodeResponse, LocalLinkStatusResponse,
    MailAccountsResponse, MailFoldersResponse, MailMessageDetail, MailMessagesResponse,
    MailSendResult, McpResponse,
    ModelsCatalogResponse, PendingSkillItem, PersonalVaultItemFull, PersonalVaultListResponse, PikpamAccountState,
    PikpamClaimResponse, PikpamCredits, PikpamMobileLinks, PikpamOffersResponse, PikpamUser, Project,
    ProviderOAuthStartResponse, CliInstallResult, Run, RunCheckpoint, RunFoldersResponse, SchedulesResponse,
    ServerBrowserState, SkillItem,
    SpacesResponse, SpecialistDef, TeamConversation, TeamProfileData, TeamStreamFrame, TeamThread, TeamView,
    TeamWidget, Teammate, UsageSummaryResponse, WorkflowTriggerEventRecord, WorkflowTriggerRecord,
    WorkflowTriggerTestResponse, WorkflowTriggersResponse,
};

#[allow(dead_code)]
#[derive(Debug)]
pub enum AppEvent {
    // Pikpam auth & cloud
    PikpamAuthResult(Result<(String, Option<PikpamUser>, Option<PikpamCredits>), String>),
    PikpamAccountLoaded(Result<PikpamAccountState, String>),
    PikpamFreeClaimResult(Result<String, String>),
    PikpamOrderResult(Result<(Option<String>, Option<String>), String>),
    PikpamOffersLoaded(Result<PikpamOffersResponse, String>),
    PikpamOfferClaimed {
        offer_id: String,
        result: Result<PikpamClaimResponse, String>,
    },
    PikpamMobileLinksLoaded(Result<PikpamMobileLinks, String>),
    PikpamMobileQrLoaded {
        key: String,
        result: Result<Vec<u8>, String>,
    },

    // Server connection
    ServerHealthResult {
        url: String,
        result: Result<bool, String>,
    },
    ServerConnected {
        url: String,
        mode: String,
        vps_id: Option<String>,
        cookie_header: Option<String>,
        access_key: Option<String>,
        pikpam_token: String,
    },
    ServerConnectError(String),

    // Cowork hub & chat
    HubSnapshot(CoworkHubSnapshot),
    AgentsLoaded(Result<Vec<Teammate>, String>),
    ConversationsLoaded(Result<Vec<TeamConversation>, String>),
    ConversationCreated(Result<TeamConversation, String>),
    ConversationDeleted {
        conv_id: String,
        result: Result<(), String>,
    },
    AgentSaved(Result<Teammate, String>),
    AgentDeleted(Result<String, String>),
    AgentAvatarUploaded {
        agent_id: String,
        result: Result<Option<Teammate>, String>,
    },
    RefinePromptResult(Result<String, String>),
    RefineComposerResult {
        is_coding: bool,
        result: Result<String, String>,
    },
    AgentMemoryLoaded {
        agent_id: String,
        result: Result<Vec<AgentMemoryEntry>, String>,
    },
    SpacesLoaded(Result<SpacesResponse, String>),
    SpaceSwitched(Result<CoworkSpace, String>),
    ThreadCreated {
        conv_id: String,
        result: Result<TeamThread, String>,
    },
    WidgetsLoaded {
        conv_id: String,
        result: Result<Vec<TeamWidget>, String>,
    },
    WidgetSaved {
        conv_id: String,
        result: Result<TeamWidget, String>,
    },
    WidgetDeleted {
        conv_id: String,
        widget_id: String,
        result: Result<(), String>,
    },
    WidgetIpcRequest {
        widget_id: String,
        rpc_id: String,
        method: String,
        payload: serde_json::Value,
    },
    WidgetIpcResponse {
        widget_id: String,
        rpc_id: String,
        method: String,
        result: Result<serde_json::Value, String>,
    },
    AvatarBytesLoaded {
        url: String,
        bytes: Vec<u8>,
    },
    PreviewImageLoaded {
        url: String,
        result: Result<Vec<u8>, String>,
    },
    CoworkPreviewLoaded {
        key: String,
        result: Result<String, String>,
    },
    CodingImageLoaded {
        key: String,
        result: Result<Vec<u8>, String>,
    },
    AppLogoLoaded {
        url: String,
        result: Result<Vec<u8>, String>,
    },
    TeamChatLoaded {
        conv_id: String,
        result: Result<TeamView, String>,
    },
    TeamFrame {
        conv_id: String,
        frame: TeamStreamFrame,
    },
    SendMessageResult {
        conv_id: String,
        result: Result<(), String>,
    },
    ResolveRequestResult {
        request_id: String,
        result: Result<(), String>,
    },
    AppConnectResult {
        request_id: Option<String>,
        url: Option<String>,
        status: Option<String>,
        error: Option<String>,
    },
    SshHostKeyProbed {
        request_id: String,
        result: Result<String, String>,
    },
    ComputersUpdated(Vec<AgentComputerStatus>),
    ComputerFrameLoaded {
        agent_id: String,
        status: Option<AgentComputerStatus>,
        image_bytes: Option<Vec<u8>>,
        error: Option<String>,
    },
    ComputerActionResult {
        agent_id: String,
        status: Option<AgentComputerStatus>,
        message: Option<String>,
        error: Option<String>,
    },

    // Coding Agent & Git
    RunStarted(Result<String, String>),
    RunEventPage {
        run_id: String,
        page: EventPage,
    },
    RunChatLoadFailed {
        run_id: String,
        error: String,
    },
    RunActionResult {
        message: String,
        ok: bool,
    },
    RunCheckpointsLoaded {
        run_id: String,
        result: Result<Vec<RunCheckpoint>, String>,
    },
    GitStatusLoaded(Result<GitStatus, String>),
    GitDiffLoaded(Result<String, String>),
    GitActionResult {
        message: String,
        ok: bool,
    },
    ProjectAdded(Result<Project, String>),
    ProjectRemoved {
        path: String,
        result: Result<(), String>,
    },
    RunFoldersUpdated {
        run_id: String,
        result: Result<RunFoldersResponse, String>,
    },
    FileSaved(Result<String, String>),

    // Models, Providers, Specialists, Schedules, Inbox, Files, Skills, Apps, Usage, Runs
    ModelsLoaded(Result<ModelsCatalogResponse, String>),
    ModelSelectionSaved(Result<(String, String), String>),
    ProviderKeySaved {
        env_var: String,
        result: Result<(), String>,
    },
    ProviderKeyDeleted {
        env_var: String,
        result: Result<(), String>,
    },
    ProviderOAuthStarted {
        provider_id: String,
        result: Result<ProviderOAuthStartResponse, String>,
    },
    ProviderOAuthCodeSubmitted {
        provider_id: String,
        result: Result<bool, String>,
    },
    ProviderDisconnected {
        provider_id: String,
        result: Result<(), String>,
    },
    ProviderCliInstalled {
        provider_id: String,
        result: Result<CliInstallResult, String>,
    },
    CustomProviderSaved(Result<CustomProviderProfile, String>),
    CustomProviderDeleted(Result<String, String>),
    CustomProviderTested {
        id: String,
        result: Result<String, String>,
    },
    SpecialistsLoaded(Result<Vec<SpecialistDef>, String>),
    SpecialistSaved(Result<SpecialistDef, String>),
    SpecialistDeleted(Result<String, String>),
    SchedulesLoaded(Result<SchedulesResponse, String>),
    ScheduleActionResult {
        message: String,
        ok: bool,
    },
    WorkflowScheduleSynced {
        workflow_id: String,
        source: String,
        source_id: String,
        schedules: SchedulesResponse,
        message: String,
    },
    WorkflowNodeUpdate {
        run_id: String,
        workflow_id: String,
        step: crate::models::WorkflowStepLog,
    },
    WorkflowOutputNotification {
        title: String,
        body: String,
    },
    WorkflowRunFinished {
        run_id: String,
        workflow_id: String,
        ok: bool,
        summary: String,
    },
    WorkflowTriggersLoaded(Result<WorkflowTriggersResponse, String>),
    WorkflowTriggerSynced {
        workflow_id: String,
        trigger: WorkflowTriggerRecord,
        triggers: Vec<WorkflowTriggerRecord>,
        message: String,
    },
    WorkflowTriggerTested {
        workflow_id: String,
        result: Result<WorkflowTriggerTestResponse, String>,
    },
    WorkflowTriggerFired(WorkflowTriggerEventRecord),
    InboxStateLoaded(Result<InboxStateResponse, String>),
    InboxMessagesLoaded {
        room_id: String,
        result: Result<InboxMessagesResponse, String>,
    },
    InboxMessageUpdated {
        room_id: String,
        message: InboxMessage,
    },
    InboxWorkspaceLoaded {
        room_id: String,
        result: Result<InboxWorkspaceResponse, String>,
    },
    InboxFilesLoaded {
        room_id: String,
        result: Result<InboxFilesListResponse, String>,
    },
    InboxFileLoaded {
        room_id: String,
        result: Result<InboxFileReadResponse, String>,
    },
    InboxRoomCreated(Result<InboxRoom, String>),
    InboxRoomDeleted {
        room_id: String,
        result: Result<(), String>,
    },
    InboxActionDone {
        room_id: Option<String>,
        message: String,
        ok: bool,
        invite_url: Option<String>,
    },
    InboxEvent {
        room_id: Option<String>,
    },
    ProjectsLoaded(Result<Vec<Project>, String>),
    FilesLoaded(Result<FileListing, String>),
    TagPickerFilesLoaded {
        root: String,
        path: String,
        result: Result<FileListing, String>,
    },
    SkillsLoaded(Result<Vec<SkillItem>, String>),
    PendingSkillsLoaded(Result<Vec<PendingSkillItem>, String>),
    LearningLoaded(Result<CoworkLearningResponse, String>),
    LearningSaved(Result<CoworkLearningResponse, String>),
    LocalServerWatchdog {
        restarted_url: Option<String>,
        woke_from_sleep: bool,
    },
    ProactivityLoaded(Result<crate::models::CoworkProactivityResponse, String>),
    ProactivitySaved(Result<crate::models::CoworkProactivityResponse, String>),
    MissionCreated(Result<String, String>),
    MissionActionResult {
        label: String,
        result: Result<(), String>,
    },
    ConnectedAppsLoaded(Result<ConnectedAppsResponse, String>),
    ConnectedAppsPageLoaded {
        append: bool,
        result: Result<ConnectedAppsResponse, String>,
    },
    AppConnectUrl(Result<Option<String>, String>),
    CustomConnectionsLoaded(Result<Vec<CustomConnectionProfile>, String>),
    CustomConnectionSaved {
        result: Result<CustomConnectionProfile, String>,
        run_test: bool,
    },
    CustomConnectionTested {
        id: String,
        result: Result<String, String>,
    },
    CustomConnectionDeleted {
        id: String,
        result: Result<(), String>,
    },
    McpLoaded(Result<McpResponse, String>),
    TeamProfileLoaded(Result<TeamProfileData, String>),
    CodingPermissionsLoaded(Result<CodingPermissions, String>),
    ChiefSettingsLoaded(Result<ChiefSettingsResponse, String>),
    ChiefDecisionsLoaded(Result<Vec<ChiefDecisionItem>, String>),
    VaultLoaded(Result<PersonalVaultListResponse, String>),
    VaultItemRevealed {
        id: String,
        result: Result<PersonalVaultItemFull, String>,
    },
    VaultItemSaved {
        result: Result<String, String>,
    },
    VaultItemDeleted {
        result: Result<String, String>,
    },
    LocalLinkStatusLoaded(Result<LocalLinkStatusResponse, String>),
    LocalLinkPairCode(Result<LocalLinkPairCodeResponse, String>),
    LocalLinkActionDone {
        message: String,
        ok: bool,
    },
    LocalServerReady(Result<String, String>),
    LocalServerProgress(crate::local_server::ServerDownloadProgress),
    LocalServerUpdateChecked(Result<crate::local_server::LocalServerUpdateInfo, String>),
    AppUpdateProgress(crate::app_updater::AppUpdateProgress),
    AppUpdateChecked(Result<crate::app_updater::AppUpdateCheckOutcome, String>),
    AppUpdateApplyResult(Result<(), String>),
    HostDesktopSettingsLoaded(Result<HostDesktopSettingsResponse, String>),
    UsageLoaded(Result<UsageSummaryResponse, String>),
    RunsLoaded(Result<Vec<Run>, String>),

    // Connected Mailboxes
    MailAccountsLoaded(Result<MailAccountsResponse, String>),
    MailFoldersLoaded(Result<MailFoldersResponse, String>),
    MailMessagesLoaded(Result<MailMessagesResponse, String>),
    MailDetailLoaded(Result<MailMessageDetail, String>),
    MailSendResult(Result<MailSendResult, String>),
    MailDetectResult(Result<serde_json::Value, String>),
    MailConnectResult(Result<serde_json::Value, String>),
    MailCheckResult(Result<serde_json::Value, String>),

    // Coding Agent Browser
    CodingBrowserFrameLoaded {
        image_bytes: Option<Vec<u8>>,
        state: Option<ServerBrowserState>,
        error: Option<String>,
    },
    CodingBrowserActionResult {
        state: Option<ServerBrowserState>,
        error: Option<String>,
    },

    // Voice Mode & Setup Wizard
    VoiceConfigLoaded(Result<crate::models::VoiceConfigResponse, String>),
    VoiceConfigSaved(Result<crate::models::VoiceConfigResponse, String>),
    VoiceCallStarted(Result<crate::models::VoiceCallStartResponse, String>),
    VoiceTurnReplied {
        call_id: String,
        result: Result<crate::models::VoiceTurnReply, String>,
    },
    VoiceUpdatesLoaded {
        call_id: String,
        result: Result<crate::models::VoiceUpdatesResponse, String>,
    },
    VoiceDictationResult(Result<Option<String>, String>),
    VoiceListenResult {
        call_id: String,
        result: Result<Option<String>, String>,
    },
    VoiceCallEnded {
        call_id: String,
    },
    SetupWizardCompleted {
        mode: String,
        created_count: usize,
        error: Option<String>,
    },
    ServerOnboardingLoaded(Result<crate::models::OnboardingPrefsResponse, String>),

    // Pikfly voice + screen companion
    PikflyVoiceResult {
        generation: u64,
        from_live: bool,
        result: Result<Option<String>, String>,
    },
    PikflyStreamedLine {
        generation: u64,
        geo: crate::pikfly::ScreenGeometry,
        observe_ms: u64,
        first_token_ms: u64,
        line: String,
    },
    PikflyPlanResult {
        generation: u64,
        geo: crate::pikfly::ScreenGeometry,
        observe_ms: u64,
        latency_ms: u64,
        streamed_count: usize,
        result: Result<Vec<String>, String>,
    },
    PikflyStepDone {
        generation: u64,
        cmd_label: String,
        dispatch_ms: u64,
        result: Result<crate::pikfly::PikflyStepOutcome, String>,
    },
    PikflyVerifyResult {
        generation: u64,
        done: bool,
        reason: String,
    },
    PikflyLiveFrameTick {
        changed: bool,
        active_window: String,
        geo: crate::pikfly::ScreenGeometry,
    },
    PikflyGlobalHotkeyTalk,
    PikflyGlobalHotkeyStop,

    // Open an external URL in the browser.
    OpenExternalUrl(String),

    // Tray actions
    TrayOpen,
    TrayWorkflows,
    TraySettings,
    TrayQuit,

    // Toast / notice
    Toast {
        title: String,
        message: String,
        is_error: bool,
    },
}
