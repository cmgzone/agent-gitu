package dev.agentgitu.mobile.ui.viewmodel

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.messaging.FirebaseMessaging
import dev.agentgitu.mobile.data.local.SavedServerConfig
import dev.agentgitu.mobile.data.local.SecureSession
import dev.agentgitu.mobile.data.local.SecureSessionStore
import dev.agentgitu.mobile.data.local.SessionStore
import dev.agentgitu.mobile.data.local.ThemePreference
import dev.agentgitu.mobile.data.model.*
import dev.agentgitu.mobile.data.network.ConnectionMode
import dev.agentgitu.mobile.data.network.GituApiClient
import dev.agentgitu.mobile.data.network.GituApiException
import dev.agentgitu.mobile.data.network.PikpamClient
import dev.agentgitu.mobile.data.network.PikpamAdminAgentDeployment
import dev.agentgitu.mobile.data.network.PikpamCloudInstance
import dev.agentgitu.mobile.data.network.PikpamCloudPlan
import dev.agentgitu.mobile.data.network.PikpamOffer
import dev.agentgitu.mobile.data.network.ServerUrlValidator
import dev.agentgitu.mobile.push.GituLiveActivityNotifier
import dev.agentgitu.mobile.push.GituMessagingService
import dev.agentgitu.mobile.push.LiveActivityUpdate
import dev.agentgitu.mobile.push.PushNavigationTarget
import dev.agentgitu.mobile.voice.LiveKitVoiceManager
import dev.agentgitu.mobile.voice.VoiceCallTarget
import dev.agentgitu.mobile.voice.VoiceCallUiState
import dev.agentgitu.mobile.widget.AgentWidgetUpdater
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.util.Locale
import java.util.UUID

enum class MainTab {
    COWORK,
    CODING,
    DESKTOP,
    SETTINGS,
}

data class LiveSurfaceRequest(
    val title: String,
    val url: String,
    val subtitle: String = "",
    val computerAgentId: String? = null,
    val isServerBrowser: Boolean = false,
)

data class OfferCelebrationEvent(
    val id: Long,
    val title: String,
    val rewardLabel: String,
    val subtitle: String,
)

data class AppUiState(
    val initialized: Boolean = false,
    val connected: Boolean = false,
    val connecting: Boolean = false,
    val isRefreshing: Boolean = false,
    val serverUrl: String = "http://10.0.2.2:8321",
    val connectionMode: ConnectionMode = ConnectionMode.LOCAL,
    val savedEmail: String = "",
    val serverVersion: String = "",
    val connectedAgentName: String = "",

    // Pikpam Direct Sign-in & Discovered Cloud Agents
    val pikpamSignedIn: Boolean = false,
    val pikpamBusy: Boolean = false,
    val pikpamUserName: String = "",
    val pikpamEmail: String = "",
    val pikpamCreditsLabel: String = "",
    val pikpamInstances: List<PikpamCloudInstance> = emptyList(),
    val pikpamFreeClaimEligible: Boolean = false,
    val pikpamPlans: List<PikpamCloudPlan> = emptyList(),
    val pikpamPaidWalletUsd: Double = 0.0,
    val pikpamBuyBusy: Boolean = false,
    val pikpamPendingReference: String? = null,
    val pikpamCheckoutUrl: String? = null,
    val connectingInstanceId: String? = null,
    // Admin agent instances (discovered automatically when signed in as a Pikpam ADMIN)
    val adminAgents: List<PikpamAdminAgentDeployment> = emptyList(),
    val adminAgentsLoaded: Boolean = false,
    val adminAgentsLoading: Boolean = false,
    val adminAgentsError: String? = null,
    val adminAgentActionBusy: Boolean = false,
    val showAdminAgentsScreen: Boolean = false,
    // Offers & Claim Cards posted by admins through Pikpam
    val offers: List<PikpamOffer> = emptyList(),
    val offersLoaded: Boolean = false,
    val offersLoading: Boolean = false,
    val offersError: String? = null,
    val claimingOfferIds: Set<String> = emptySet(),
    val showOffersScreen: Boolean = false,
    val offerCelebration: OfferCelebrationEvent? = null,
    val themePreference: ThemePreference = ThemePreference.DARK,
    val deviceId: String = "",
    val activeTab: MainTab = MainTab.COWORK,
    val showFilesExplorer: Boolean = false,
    val serverHealthOk: Boolean? = null,
    val bannerMessage: String? = null,
    val errorMessage: String? = null,
    /** Text a widget action wants to place in the chat composer. */
    val composerPrefill: String? = null,
    /** Widget panel to open once its conversation is on screen (home-screen widget tap). */
    val pendingWidgetPanelId: String? = null,
    val offlineMode: Boolean = false,

    // Agent Runs & Projects
    val projects: List<Project> = emptyList(),
    val selectedProjectPath: String = "",
    val runs: List<Run> = emptyList(),
    val selectedRunId: String? = null,
    val activeRun: Run? = null,
    val startingRun: Boolean = false,
    val activeRunEvents: List<RunEvent> = emptyList(),
    val activeRunFrames: List<RunFrame> = emptyList(),
    val activeRunCursor: Int = -1,
    val activeRunFrameCursor: Int = -1,
    val activeCheckpoints: List<RunCheckpoint> = emptyList(),
    val settledCodingGateIds: Set<String> = emptySet(),
    val gitStatus: GitStatus? = null,
    val gitDiff: String = "",
    val modelsCatalog: ModelsCatalogResponse = ModelsCatalogResponse(),

    // Files
    val fileListing: FileListing? = null,
    val loadingFiles: Boolean = false,

    // Cowork
    val teammates: List<Teammate> = emptyList(),
    val conversations: List<TeamConversation> = emptyList(),
    val busyAgentIds: Set<String> = emptySet(),
    val waitingAgentIds: Set<String> = emptySet(),
    val agentActivities: Map<String, AgentActivity> = emptyMap(),
    val selectedConversationId: String? = null,
    val selectedThreadId: String = "main",
    val activeTeamView: TeamView? = null,
    val selectedProfileAgentId: String? = null,
    val pendingAttachments: List<PendingAttachment> = emptyList(),
    val referencedMessageIds: List<String> = emptyList(),
    val settledRequestIds: Set<String> = emptySet(),

    // Interactive Computer & Handoff
    val agentComputers: Map<String, AgentComputerStatus> = emptyMap(),
    val computerActionBusy: Set<String> = emptySet(),
    val inlineComputerAgentId: String? = null,
    val inlineComputerDismissedKey: String? = null,

    // Native Connections Page
    val showConnectionsScreen: Boolean = false,
    val connectionsAgentId: String = "",
    val connectedApps: ConnectedAppsResponse = ConnectedAppsResponse(),
    val customConnections: List<CustomConnectionProfile> = emptyList(),
    val connectionsLoading: Boolean = false,
    val pendingOAuthUrl: String? = null,
    val appAuthLinksByRequest: Map<String, String> = emptyMap(),

    // Native Calendar Schedules Page
    val showSchedulesScreen: Boolean = false,
    val schedules: List<ScheduleItem> = emptyList(),
    val schedulesTimezone: String = "",
    val schedulesHasProject: Boolean = false,
    val schedulesLoading: Boolean = false,
    val busyScheduleIds: Set<String> = emptySet(),

    // Native Personal Vault Page
    val showVaultScreen: Boolean = false,
    val vaultItems: List<PersonalVaultItemMeta> = emptyList(),
    val vaultPolicy: PersonalVaultPolicy = PersonalVaultPolicy(),
    val vaultLoading: Boolean = false,
    val vaultRevealedItem: PersonalVaultItemDetail? = null,

    // Inbox
    val inboxState: InboxStateResponse? = null,
    val selectedInboxRoomId: String? = null,
    val inboxMessages: List<InboxMessage> = emptyList(),
    val inboxActiveAgentTurnIds: List<String> = emptyList(),
    val inboxWatching: Boolean = false,
    val inboxWorkspace: InboxWorkspaceResponse? = null,
    val inboxWorkspaceLoading: Boolean = false,
    val inboxSummarizing: Boolean = false,
    val inboxDelegatingTaskId: String? = null,
    val latestInboxInviteUrl: String = "",

    // Settings
    val homeInfo: HomeInfo? = null,
    val codingPermissions: CodingPermissions = CodingPermissions(),
    val chiefSettings: ChiefSettingsResponse = ChiefSettingsResponse(),
    val hostDesktopSettings: HostDesktopSettingsResponse = HostDesktopSettingsResponse(),
    val hostDesktopStatus: HostDesktopStatus? = null,
    val hostDesktopBusy: Boolean = false,
    val cronJobs: List<CronJob> = emptyList(),
    val localLinkStatus: LocalLinkStatusResponse? = null,
    val pushStatus: PushStatus = PushStatus(),
    val pushStatusError: String? = null,
    val pushBusy: Boolean = false,
    val liveActivityEnabled: Boolean = false,
    val liveActivityShowPreview: Boolean = true,
    val settingsFocusSection: String? = null,

    // Live Web Surface overlay (Desktop noVNC, Voice Call, Browser, Artifact Preview)
    val liveSurface: LiveSurfaceRequest? = null,

    // Desktop Parity State
    val browseState: BrowseResponse? = null,
    val browseLoading: Boolean = false,
    val fileDiffTitle: String? = null,
    val fileDiffText: String = "",
    val spaces: List<CoworkSpace> = emptyList(),
    val activeSpace: CoworkSpace? = null,
    val availableCoworkSkills: List<String> = emptyList(),
    val cloudServers: List<CloudServerItem> = emptyList(),
    val agentMemoryCounts: Map<String, Int> = emptyMap(),
    val selectedAgentMemories: List<AgentMemoryEntry> = emptyList(),
    val agentMemoryLoading: Boolean = false,
    val selectedMemoryDetail: AgentMemoryDetailResponse? = null,
    val coworkSearchHits: List<CoworkSearchHit> = emptyList(),
    val coworkSearching: Boolean = false,
    val refiningPrompt: Boolean = false,
    val localLinkPairCode: LocalLinkPairCodeResponse? = null,
    val localLinkBusy: Boolean = false,
    val hostDesktopWindows: List<HostDesktopWindow> = emptyList(),
    val teachingAgentId: String? = null,
    val usageSummary: UsageSummaryResponse? = null,
    val chiefDecisions: List<ChiefDecisionItem> = emptyList(),
    val coworkLearning: CoworkLearningResponse = CoworkLearningResponse(),
    val pendingSkills: List<PendingSkillItem> = emptyList(),
    val teamProfile: TeamProfileData = TeamProfileData(),
    val skills: List<SkillItem> = emptyList(),
    val mcpServers: McpResponse = McpResponse(),
)

class GituAppViewModel(application: Application) : AndroidViewModel(application) {

    private val store = SessionStore(application.applicationContext)
    private val secureStore = SecureSessionStore(application.applicationContext)
    private val pikpam = PikpamClient()
    private var pikpamToken: String = ""
    private var api: GituApiClient? = null
    private var runPollJob: Job? = null
    private var teamPollJob: Job? = null
    private var hubPollJob: Job? = null
    private var inboxPollJob: Job? = null
    private var computerPollJob: Job? = null
    private var pendingPushTarget: PushNavigationTarget? = null
    private val attachmentUploads = mutableMapOf<String, Job>()

    private val _uiState = MutableStateFlow(AppUiState())
    val uiState: StateFlow<AppUiState> = _uiState.asStateFlow()

    private val voiceManager = LiveKitVoiceManager(
        appContext = application.applicationContext,
        scope = viewModelScope,
        pikpamClient = pikpam,
        onReplyAccepted = { target, replyRunId ->
            if (target.kind == "main") {
                if (!replyRunId.isNullOrBlank()) {
                    openRun(replyRunId)
                }
                refreshAgentWorkspace()
            } else if (target.kind == "cowork") {
                val convId = target.conversationId
                if (!convId.isNullOrBlank() && _uiState.value.selectedConversationId == convId) {
                    refreshActiveConversationOnce()
                }
                refreshCowork()
            }
        },
        onNotice = { message, isError ->
            _uiState.update {
                if (isError) it.copy(errorMessage = message) else it.copy(bannerMessage = message)
            }
        },
        onCallFinished = { target ->
            if (target.kind == "cowork") {
                refreshActiveConversationOnce()
                refreshCowork()
            }
        },
    )

    val voiceState: StateFlow<VoiceCallUiState> = voiceManager.state

    private val _pendingMicPermissionTarget = MutableStateFlow<VoiceCallTarget?>(null)
    val pendingMicPermissionTarget: StateFlow<VoiceCallTarget?> = _pendingMicPermissionTarget.asStateFlow()

    init {
        viewModelScope.launch {
            val saved: SavedServerConfig = store.loadConfig()
            val cachedRun = store.loadCachedRun()
            val cachedTeam = store.loadCachedTeam()
            val secure = secureStore.load()
            var restoredStatus: MobileStatus? = null
            var sessionExpired = false
            if (secure != null &&
                secure.serverUrl == saved.serverUrl &&
                (!secure.cookie.isNullOrBlank() || !secure.accessKey.isNullOrBlank())
            ) {
                val client = GituApiClient(saved.serverUrl, secure.accessKey.orEmpty())
                client.restoreSession(secure.cookie, secure.accessKey, secure.pikpamToken)
                if (!secure.pikpamToken.isNullOrBlank()) pikpamToken = secure.pikpamToken
                val attempt = withTimeoutOrNull(10_000) {
                    runCatching { client.verifyRestoredSession(8) }
                }
                restoredStatus = attempt?.getOrNull()
                if (restoredStatus != null) {
                    api = client
                } else if ((attempt?.exceptionOrNull() as? GituApiException)?.statusCode == 401) {
                    secureStore.clear()
                    sessionExpired = true
                }
            } else if (secure != null) {
                secureStore.clear()
            }
            val restored = restoredStatus != null
            _uiState.update {
                it.copy(
                    initialized = true,
                    serverUrl = saved.serverUrl,
                    connectionMode = saved.mode,
                    savedEmail = saved.lastEmail,
                    themePreference = saved.theme,
                    deviceId = saved.deviceId,
                    liveActivityEnabled = saved.liveActivityEnabled,
                    liveActivityShowPreview = saved.liveActivityShowPreview,
                    activeRun = cachedRun?.run,
                    activeRunEvents = cachedRun?.events.orEmpty(),
                    activeRunFrames = cachedRun?.frames.orEmpty(),
                    activeTeamView = cachedTeam?.view?.let { boundTeamView(it) },
                    connected = restored,
                    connectedAgentName = "",
                    offlineMode = false,
                    serverVersion = restoredStatus?.version.orEmpty(),
                    bannerMessage = when {
                        restored -> "Reconnected to Agent Gitu"
                        sessionExpired -> "Your session expired. Sign in again."
                        secure != null -> "Could not restore your session. Check the server and try again."
                        else -> it.bannerMessage
                    },
                    errorMessage = null,
                )
            }
            if (restored) {
                refreshAll()
                consumePendingPushTarget()
            }
        }
        viewModelScope.launch {
            GituMessagingService.tokenUpdates.collect { newToken ->
                val client = api ?: return@collect
                val st = _uiState.value
                val deviceId = st.deviceId
                if (st.pushStatus.enabled && deviceId.isNotBlank()) {
                    runCatching {
                        client.registerPush(
                            deviceId = deviceId,
                            token = newToken,
                            liveActivity = st.liveActivityEnabled,
                            showLockScreenPreview = st.liveActivityShowPreview,
                        )
                    }.onSuccess { status -> _uiState.update { it.copy(pushStatus = status, pushStatusError = null) } }
                }
            }
        }
    }

    fun applyConnectLink(rawLink: String?) {
        val parsed = ServerUrlValidator.parseConnectLink(rawLink) ?: return
        if (_uiState.value.connected) return
        _uiState.update {
            it.copy(
                serverUrl = parsed.server,
                connectionMode = parsed.mode,
                bannerMessage = "Server address filled from QR link. Confirm and sign in.",
                errorMessage = null,
            )
        }
    }

    fun handlePushDeepLink(target: PushNavigationTarget) {
        pendingPushTarget = target
        if (_uiState.value.connected) {
            consumePendingPushTarget()
        }
    }

    private fun consumePendingPushTarget() {
        val target = pendingPushTarget ?: return
        pendingPushTarget = null
        // Push and home-screen widget taps must land on their destination, so
        // dismiss any full-screen surface or open detail view first.
        _uiState.update {
            it.copy(
                showConnectionsScreen = false,
                showSchedulesScreen = false,
                showVaultScreen = false,
                showAdminAgentsScreen = false,
                showOffersScreen = false,
                selectedProfileAgentId = null,
                selectedInboxRoomId = null,
                liveSurface = null,
                showFilesExplorer = false,
            )
        }
        when (target.target) {
            "run" -> {
                teamPollJob?.cancel()
                computerPollJob?.cancel()
                _uiState.update {
                    it.copy(
                        activeTab = MainTab.CODING,
                        selectedConversationId = null,
                        referencedMessageIds = emptyList(),
                        inlineComputerAgentId = null,
                        inlineComputerDismissedKey = null,
                    )
                }
                openRun(target.targetId)
            }
            "cowork" -> {
                if (target.targetId.isBlank()) {
                    returnToCoworkHome()
                } else {
                    _uiState.update { it.copy(activeTab = MainTab.COWORK) }
                    openConversation(target.targetId, target.threadId ?: "main")
                    if (!target.widgetId.isNullOrBlank()) {
                        _uiState.update { it.copy(pendingWidgetPanelId = target.widgetId) }
                    }
                }
            }
            else -> returnToCoworkHome()
        }
    }

    fun consumeWidgetPanelTarget() {
        _uiState.update { it.copy(pendingWidgetPanelId = null) }
    }

    /** Land on the Cowork roster (widget header / "more" / signed-in home target). */
    private fun returnToCoworkHome() {
        teamPollJob?.cancel()
        computerPollJob?.cancel()
        _uiState.update {
            it.copy(
                activeTab = MainTab.COWORK,
                selectedConversationId = null,
                selectedThreadId = "main",
                activeTeamView = null,
                referencedMessageIds = emptyList(),
                inlineComputerAgentId = null,
                inlineComputerDismissedKey = null,
            )
        }
        refreshCowork()
    }

    fun clearNotices() {
        _uiState.update { it.copy(errorMessage = null, bannerMessage = null) }
    }

    fun setThemePreference(theme: ThemePreference) {
        _uiState.update { it.copy(themePreference = theme) }
        viewModelScope.launch { store.saveTheme(theme) }
    }

    fun selectTab(tab: MainTab) {
        _uiState.update { it.copy(activeTab = tab, showFilesExplorer = false) }
        if (!_uiState.value.connected) return
        when (tab) {
            MainTab.COWORK -> {
                refreshCowork()
                refreshInbox()
                refreshAgentWorkspace()
            }
            MainTab.CODING -> refreshAgentWorkspace()
            MainTab.DESKTOP -> {
                refreshCowork()
                refreshAllAgentComputers()
            }
            MainTab.SETTINGS -> refreshSettings()
        }
    }

    fun openFilesExplorer() {
        _uiState.update { it.copy(activeTab = MainTab.CODING, showFilesExplorer = true) }
        val path = _uiState.value.selectedProjectPath
        if (path.isNotBlank()) {
            loadFiles(path, "")
            refreshGit(path)
        }
    }

    fun closeFilesExplorer() {
        _uiState.update { it.copy(showFilesExplorer = false) }
    }

    fun pingServer(rawUrl: String) {
        viewModelScope.launch {
            runCatching {
                val client = GituApiClient(rawUrl)
                client.health()
            }.onSuccess { health ->
                _uiState.update {
                    it.copy(
                        serverHealthOk = true,
                        bannerMessage = "/healthz OK (${health.status}). Ready to sign in.",
                        errorMessage = null,
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        serverHealthOk = false,
                        errorMessage = err.message ?: "Server did not respond to /healthz.",
                    )
                }
            }
        }
    }

    fun signInWithPikpam(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Enter your Pikpam email and password.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(pikpamBusy = true, errorMessage = null, bannerMessage = null) }
            try {
                val login = pikpam.login(email.trim(), password)
                pikpamToken = login.token
                store.saveConnection(_uiState.value.serverUrl, ConnectionMode.REMOTE, email.trim())
                loadPikpamAccountInternal(fallbackEmail = login.user?.email ?: email.trim(), fallbackName = login.user?.name)
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        pikpamBusy = false,
                        errorMessage = err.message ?: "Pikpam sign-in failed.",
                    )
                }
            }
        }
    }

    fun refreshPikpamAgents() {
        if (pikpamToken.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(pikpamBusy = true, errorMessage = null) }
            try {
                loadPikpamAccountInternal(
                    fallbackEmail = _uiState.value.pikpamEmail,
                    fallbackName = _uiState.value.pikpamUserName,
                )
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        pikpamBusy = false,
                        errorMessage = err.message ?: "Could not refresh Pikpam agents.",
                    )
                }
            }
        }
    }

    private suspend fun loadPikpamAccountInternal(
        fallbackEmail: String,
        fallbackName: String?,
        reloadAdmin: Boolean = true,
        announceSignedIn: Boolean = true,
    ) {
        val account = pikpam.fetchAccount(pikpamToken)
        val userEmail = account.user?.email?.ifBlank { fallbackEmail } ?: fallbackEmail
        val userName = account.user?.name?.ifBlank { fallbackName ?: userEmail.substringBefore('@') }
            ?: (fallbackName?.ifBlank { userEmail.substringBefore('@') } ?: userEmail.substringBefore('@'))
        val creditsLabel = account.credits?.let { c ->
            val avail = c.available ?: c.balance
            val formatted = c.currencyFormatted?.takeIf { it.isNotBlank() }
            if (formatted != null) "${"%.0f".format(avail)} credits ($formatted)" else "${"%.0f".format(avail)} credits"
        }.orEmpty()
        val eligible = account.freeClaim?.let { it.eligible && it.available && !it.claimed } == true
        val paidWalletUsd = account.credits?.paidAvailableUsd ?: 0.0
        val discoveredCount = account.instances.size
        _uiState.update {
            it.copy(
                pikpamSignedIn = true,
                pikpamBusy = false,
                pikpamEmail = userEmail,
                savedEmail = userEmail,
                pikpamUserName = userName,
                pikpamCreditsLabel = creditsLabel,
                pikpamInstances = account.instances,
                pikpamFreeClaimEligible = eligible,
                pikpamPlans = account.plans.ifEmpty { it.pikpamPlans },
                pikpamPaidWalletUsd = paidWalletUsd,
                bannerMessage = if (!announceSignedIn) {
                    it.bannerMessage
                } else if (discoveredCount > 0) {
                    "Found $discoveredCount Agent ${if (discoveredCount == 1) "instance" else "instances"} on your Pikpam account. Tap one to connect."
                } else {
                    "Signed in to Pikpam. No Cloud Agents found yet."
                },
            )
        }
        if (reloadAdmin) loadAdminAgentsInternal(showErrors = false)
        if (_uiState.value.showOffersScreen || _uiState.value.offersLoaded) {
            loadOffersInternal(showErrors = false)
        }
    }

    private suspend fun loadAdminAgentsInternal(showErrors: Boolean) {
        if (pikpamToken.isBlank()) return
        if (showErrors) _uiState.update { it.copy(adminAgentsLoading = true, adminAgentsError = null) }
        try {
            val deployments = pikpam.fetchAdminAgentDeployments(pikpamToken)
            _uiState.update {
                it.copy(
                    adminAgents = deployments,
                    adminAgentsLoaded = true,
                    adminAgentsLoading = false,
                    adminAgentsError = null,
                )
            }
        } catch (err: Exception) {
            val statusCode = (err as? GituApiException)?.statusCode ?: 0
            val forbidden = statusCode == 401 || statusCode == 403
            _uiState.update {
                it.copy(
                    adminAgents = if (forbidden) emptyList() else it.adminAgents,
                    adminAgentsLoaded = if (forbidden) false else it.adminAgentsLoaded,
                    adminAgentsLoading = false,
                    adminAgentsError = if (showErrors) err.message ?: "Could not load admin agents." else it.adminAgentsError,
                )
            }
        }
    }

    fun signOutPikpam() {
        pikpamToken = ""
        api?.setPikpamToken("")
        _uiState.update {
            it.copy(
                pikpamSignedIn = false,
                pikpamInstances = emptyList(),
                pikpamCreditsLabel = "",
                pikpamFreeClaimEligible = false,
                pikpamPlans = emptyList(),
                pikpamPaidWalletUsd = 0.0,
                pikpamBuyBusy = false,
                pikpamPendingReference = null,
                pikpamCheckoutUrl = null,
                connectingInstanceId = null,
                adminAgents = emptyList(),
                adminAgentsLoaded = false,
                adminAgentsLoading = false,
                adminAgentsError = null,
                adminAgentActionBusy = false,
                showAdminAgentsScreen = false,
                offers = emptyList(),
                offersLoaded = false,
                offersLoading = false,
                offersError = null,
                claimingOfferIds = emptySet(),
                showOffersScreen = false,
                bannerMessage = "Signed out of Pikpam.",
                errorMessage = null,
            )
        }
    }

    fun claimFreePikpamCloud(instanceName: String) {
        if (pikpamToken.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(pikpamBusy = true, errorMessage = null) }
            try {
                pikpam.claimFreeCloud(pikpamToken, instanceName.ifBlank { null })
                loadPikpamAccountInternal(_uiState.value.pikpamEmail, _uiState.value.pikpamUserName)
                _uiState.update { it.copy(bannerMessage = "Free Cloud Agent claimed! It will appear active once provisioning finishes.") }
            } catch (err: Exception) {
                _uiState.update { it.copy(pikpamBusy = false, errorMessage = err.message ?: "Could not claim free Cloud Agent.") }
            }
        }
    }

    fun buyPikpamCloud(
        planId: String,
        instanceName: String,
        paymentMethod: String,
        countryCode: String,
    ) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        if (planId.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Select a Cloud Agent plan.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(pikpamBuyBusy = true, errorMessage = null, bannerMessage = null) }
            try {
                val order = pikpam.orderCloud(
                    token = pikpamToken,
                    planId = planId,
                    instanceName = instanceName.ifBlank { null },
                    paymentMethod = paymentMethod,
                    countryCode = countryCode,
                )
                if (paymentMethod.equals("PAYSTACK", ignoreCase = true)) {
                    val checkoutUrl = order.authorizationUrl?.trim().orEmpty()
                    if (!checkoutUrl.startsWith("https://")) {
                        throw GituApiException("Pikpam did not return a valid checkout link.")
                    }
                    _uiState.update {
                        it.copy(
                            pikpamBuyBusy = false,
                            pikpamPendingReference = order.reference?.takeIf { ref -> ref.isNotBlank() },
                            pikpamCheckoutUrl = checkoutUrl,
                            bannerMessage = "Finish payment in your browser, then tap Verify payment.",
                        )
                    }
                    return@launch
                }
                loadPikpamAccountInternal(_uiState.value.pikpamEmail, _uiState.value.pikpamUserName)
                _uiState.update {
                    it.copy(
                        pikpamBuyBusy = false,
                        pikpamPendingReference = null,
                        bannerMessage = "Cloud Agent purchased! It will appear active once provisioning finishes.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        pikpamBuyBusy = false,
                        errorMessage = err.message ?: "Cloud Agent order could not be placed.",
                    )
                }
            }
        }
    }

    fun verifyPikpamCloudOrder(reference: String) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        val cleanReference = reference.trim()
        if (cleanReference.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Payment reference is missing.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(pikpamBuyBusy = true, errorMessage = null) }
            try {
                pikpam.verifyCloudOrder(pikpamToken, cleanReference)
                loadPikpamAccountInternal(_uiState.value.pikpamEmail, _uiState.value.pikpamUserName)
                _uiState.update {
                    it.copy(
                        pikpamBuyBusy = false,
                        pikpamPendingReference = null,
                        bannerMessage = "Payment confirmed. Cloud Agent provisioning started.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        pikpamBuyBusy = false,
                        errorMessage = err.message ?: "Payment verification failed.",
                    )
                }
            }
        }
    }

    fun clearPikpamCheckoutUrl() {
        _uiState.update { it.copy(pikpamCheckoutUrl = null) }
    }

    fun connectToPikpamAgent(instance: PikpamCloudInstance) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    connecting = true,
                    connectingInstanceId = instance.id,
                    errorMessage = null,
                    bannerMessage = null,
                )
            }
            try {
                val access = pikpam.fetchInstanceAccess(pikpamToken, instance.id)
                if (!access.status.equals("ACTIVE", ignoreCase = true)) {
                    throw GituApiException(
                        access.error ?: "Agent \"${instance.name}\" is currently ${access.status}. Wait until it is ACTIVE.",
                    )
                }
                val rawUrl = access.agentUrl?.takeIf { it.isNotBlank() }
                    ?: instance.agentUrl?.takeIf { it.isNotBlank() }
                    ?: throw GituApiException("This Cloud Agent does not have an HTTPS endpoint yet.")

                val normalized = ServerUrlValidator.normalizeServerUrl(rawUrl)
                val client = GituApiClient(normalized)
                client.setPikpamToken(pikpamToken)
                val status = client.connectWithPikpamToken(pikpamToken, access.registrationToken)
                api = client
                store.saveConnection(normalized, ConnectionMode.REMOTE, _uiState.value.pikpamEmail)
                persistSession(client, normalized, ConnectionMode.REMOTE)
                _uiState.update {
                    it.copy(
                        connected = true,
                        connecting = false,
                        connectingInstanceId = null,
                        offlineMode = false,
                        serverUrl = normalized,
                        connectionMode = ConnectionMode.REMOTE,
                        connectedAgentName = access.name?.ifBlank { instance.name } ?: instance.name,
                        serverVersion = status.version.orEmpty(),
                        bannerMessage = "Connected to ${instance.name}",
                        showAdminAgentsScreen = false,
                        showOffersScreen = false,
                    )
                }
                refreshAll()
                consumePendingPushTarget()
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        connecting = false,
                        connectingInstanceId = null,
                        errorMessage = err.message ?: "Could not connect to ${instance.name}.",
                    )
                }
            }
        }
    }

    fun openAdminAgents() {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        _uiState.update {
            it.copy(
                showAdminAgentsScreen = true,
                adminAgentsError = null,
                errorMessage = null,
                bannerMessage = null,
            )
        }
        viewModelScope.launch { loadAdminAgentsInternal(showErrors = true) }
    }

    fun closeAdminAgents() {
        _uiState.update { it.copy(showAdminAgentsScreen = false) }
    }

    fun refreshAdminAgents() {
        if (pikpamToken.isBlank()) return
        viewModelScope.launch { loadAdminAgentsInternal(showErrors = true) }
    }

    fun deployAdminAgent(
        name: String,
        ramLimitMb: Int,
        cpuLimit: Double,
        storageLimitGb: Int,
        maxApps: Int,
    ) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(adminAgentActionBusy = true, adminAgentsError = null) }
            try {
                val created = pikpam.deployAdminAgent(
                    token = pikpamToken,
                    name = name,
                    ramLimitMb = ramLimitMb,
                    cpuLimit = cpuLimit,
                    storageLimitGb = storageLimitGb,
                    maxApps = maxApps,
                )
                runCatching {
                    loadPikpamAccountInternal(_uiState.value.pikpamEmail, _uiState.value.pikpamUserName, reloadAdmin = false)
                }
                loadAdminAgentsInternal(showErrors = false)
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        bannerMessage = "Admin agent \"${created.name}\" queued for provisioning.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        adminAgentsError = err.message ?: "Could not deploy the admin agent.",
                    )
                }
            }
        }
    }

    fun updateAdminAgent(
        id: String,
        ramLimitMb: Int,
        cpuLimit: Double,
        storageLimitGb: Int,
        maxApps: Int,
    ) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(adminAgentActionBusy = true, adminAgentsError = null) }
            try {
                val updated = pikpam.updateAdminAgent(
                    token = pikpamToken,
                    id = id,
                    ramLimitMb = ramLimitMb,
                    cpuLimit = cpuLimit,
                    storageLimitGb = storageLimitGb,
                    maxApps = maxApps,
                )
                loadAdminAgentsInternal(showErrors = false)
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        bannerMessage = "Admin agent \"${updated.name}\" updated.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        adminAgentsError = err.message ?: "Could not update the admin agent.",
                    )
                }
            }
        }
    }

    fun deleteAdminAgent(id: String) {
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(adminAgentActionBusy = true, adminAgentsError = null) }
            try {
                pikpam.deleteAdminAgent(pikpamToken, id)
                runCatching {
                    loadPikpamAccountInternal(_uiState.value.pikpamEmail, _uiState.value.pikpamUserName, reloadAdmin = false)
                }
                loadAdminAgentsInternal(showErrors = false)
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        bannerMessage = "Admin agent removed.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        adminAgentActionBusy = false,
                        adminAgentsError = err.message ?: "Could not remove the admin agent.",
                    )
                }
            }
        }
    }

    fun connectToAdminAgent(deployment: PikpamAdminAgentDeployment) {
        connectToPikpamAgent(
            PikpamCloudInstance(
                id = deployment.id,
                name = deployment.name,
                plan = deployment.plan,
                status = deployment.status,
                domain = deployment.domain,
                agentUrl = deployment.agentUrl,
            ),
        )
    }

    // --- Offers & Claim Cards ---

    fun openOffers() {
        _uiState.update {
            it.copy(
                showOffersScreen = true,
                showConnectionsScreen = false,
                showSchedulesScreen = false,
                showVaultScreen = false,
                showAdminAgentsScreen = false,
                offersError = null,
                errorMessage = null,
                bannerMessage = null,
            )
        }
        viewModelScope.launch { loadOffersInternal(showErrors = true) }
    }

    fun closeOffers() {
        _uiState.update { it.copy(showOffersScreen = false) }
    }

    fun refreshOffers() {
        viewModelScope.launch { loadOffersInternal(showErrors = true) }
    }

    private suspend fun loadOffersInternal(showErrors: Boolean) {
        if (showErrors) _uiState.update { it.copy(offersLoading = true, offersError = null) }
        try {
            val token = pikpamToken.takeIf { it.isNotBlank() }
            val response = pikpam.fetchOffers(token)
            _uiState.update {
                it.copy(
                    offers = response.offers,
                    offersLoaded = true,
                    offersLoading = false,
                    offersError = null,
                )
            }
        } catch (err: Exception) {
            _uiState.update {
                it.copy(
                    offersLoading = false,
                    offersLoaded = true,
                    offersError = if (showErrors) err.message ?: "Could not load offers." else it.offersError,
                )
            }
        }
    }

    fun claimOffer(offerId: String) {
        val id = offerId.trim()
        if (id.isBlank()) return
        if (pikpamToken.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Sign in with Pikpam to claim this offer.") }
            return
        }
        if (id in _uiState.value.claimingOfferIds) return
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    claimingOfferIds = it.claimingOfferIds + id,
                    errorMessage = null,
                    bannerMessage = null,
                )
            }
            try {
                val response = pikpam.claimOffer(pikpamToken, id)
                val claim = response.claim
                val updated = response.offer
                val title = updated?.title?.takeIf { it.isNotBlank() }
                    ?: _uiState.value.offers.firstOrNull { it.id == id }?.title?.takeIf { it.isNotBlank() }
                    ?: "Offer"
                val details = buildList {
                    if (claim != null && claim.creditsAwarded > 0.0) {
                        add("+${formatOfferCredits(claim.creditsAwarded)} credits added")
                    }
                    claim?.claimCode?.trim()?.takeIf { it.isNotBlank() }?.let { add("Claim code $it") }
                    claim?.rewardCode?.trim()?.takeIf { it.isNotBlank() }?.let { add("Reward code $it") }
                }
                val message = if (details.isEmpty()) {
                    "Claimed: $title"
                } else {
                    "Claimed $title · ${details.joinToString(" · ")}"
                }
                val rewardLabel = when {
                    claim != null && claim.creditsAwarded > 0.0 -> "+${formatOfferCredits(claim.creditsAwarded)} credits"
                    !claim?.claimCode.isNullOrBlank() -> "Code ${claim?.claimCode?.trim()}"
                    !claim?.rewardCode.isNullOrBlank() -> "Code ${claim?.rewardCode?.trim()}"
                    else -> "Reward unlocked"
                }
                val celebration = OfferCelebrationEvent(
                    id = System.currentTimeMillis(),
                    title = title,
                    rewardLabel = rewardLabel,
                    subtitle = details.joinToString(" · "),
                )
                _uiState.update { state ->
                    val nextOffers = if (updated != null) {
                        if (state.offers.any { it.id == updated.id }) {
                            state.offers.map { if (it.id == updated.id) updated else it }
                        } else {
                            state.offers + updated
                        }
                    } else {
                        state.offers
                    }
                    state.copy(
                        claimingOfferIds = state.claimingOfferIds - id,
                        offers = nextOffers,
                        bannerMessage = message,
                        offerCelebration = celebration,
                    )
                }
                runCatching {
                    loadPikpamAccountInternal(
                        fallbackEmail = _uiState.value.pikpamEmail,
                        fallbackName = _uiState.value.pikpamUserName,
                        reloadAdmin = false,
                        announceSignedIn = false,
                    )
                }.onFailure {
                    loadOffersInternal(showErrors = false)
                }
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        claimingOfferIds = it.claimingOfferIds - id,
                        errorMessage = err.message ?: "Could not claim this offer.",
                    )
                }
            }
        }
    }

    fun clearOfferCelebration() {
        _uiState.update { it.copy(offerCelebration = null) }
    }

    private fun formatOfferCredits(value: Double): String {
        if (value <= 0.0) return "0"
        val rounded = Math.round(value * 100.0) / 100.0
        return if (rounded == Math.floor(rounded)) {
            String.format(Locale.US, "%,d", rounded.toLong())
        } else {
            String.format(Locale.US, "%.2f", rounded).trimEnd('0').trimEnd('.')
        }
    }

    private fun persistSession(client: GituApiClient, serverUrl: String, mode: ConnectionMode) {
        secureStore.save(
            SecureSession(
                serverUrl = serverUrl,
                mode = mode.name,
                cookie = client.currentSessionCookie,
                accessKey = client.currentAccessKey.takeIf { it.isNotBlank() },
                pikpamToken = client.currentPikpamToken.ifBlank { pikpamToken }.takeIf { it.isNotBlank() },
            ),
        )
    }

    fun connect(
        rawUrl: String,
        mode: ConnectionMode,
        accessKey: String,
        email: String,
        password: String,
        usePikpamAuth: Boolean = false,
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(connecting = true, errorMessage = null, bannerMessage = null) }
            try {
                val normalized = ServerUrlValidator.normalizeServerUrl(rawUrl)
                val client = GituApiClient(normalized, accessKey.trim())
                if (pikpamToken.isNotBlank()) client.setPikpamToken(pikpamToken)
                val status = when {
                    usePikpamAuth && pikpamToken.isNotBlank() ->
                        client.connectWithPikpamToken(pikpamToken)
                    usePikpamAuth ->
                        client.connectWithPikpamCredentials(email.trim(), password)
                    else ->
                        client.connect(email.trim(), password)
                }
                api = client
                store.saveConnection(normalized, mode, email.trim())
                persistSession(client, normalized, mode)
                _uiState.update {
                    it.copy(
                        connected = true,
                        connecting = false,
                        offlineMode = false,
                        serverUrl = normalized,
                        connectionMode = mode,
                        connectedAgentName = "",
                        savedEmail = email.trim(),
                        serverVersion = status.version.orEmpty(),
                        bannerMessage = "Connected to Agent Gitu",
                    )
                }
                refreshAll()
                consumePendingPushTarget()
            } catch (err: Exception) {
                _uiState.update {
                    it.copy(
                        connecting = false,
                        errorMessage = err.message ?: "Could not connect to Agent Gitu.",
                    )
                }
            }
        }
    }

    fun disconnect() {
        secureStore.clear()
        voiceManager.endCall()
        stopAllPolling()
        GituLiveActivityNotifier.dismiss(getApplication())
        AgentWidgetUpdater.clear(getApplication())
        val client = api
        api = null
        viewModelScope.launch {
            runCatching { client?.disconnect() }
            _uiState.update {
                it.copy(
                    connected = false,
                    selectedRunId = null,
                    selectedConversationId = null,
                    selectedInboxRoomId = null,
                    showVaultScreen = false,
                    showOffersScreen = false,
                    vaultRevealedItem = null,
                    liveSurface = null,
                    pushStatus = PushStatus(),
                    pushStatusError = null,
                    bannerMessage = "Signed out. Server tasks keep running in the background.",
                    errorMessage = null,
                )
            }
        }
    }

    fun refreshAll() {
        refreshAgentWorkspace()
        refreshCowork()
        refreshInbox()
        refreshSettings()
        // Keep the home-screen agents widget in sync after connect / resume.
        AgentWidgetUpdater.refreshAsync(getApplication())
    }

    // --- Agent Runs, Git, Checkpoints ---

    fun refreshAgentWorkspace() {
        val client = api ?: return
        viewModelScope.launch {
            try {
                val projects = client.listProjects()
                val runs = client.listRuns()
                val models = runCatching { client.modelsCatalog() }.getOrElse { ModelsCatalogResponse() }
                _uiState.update { state ->
                    val projPath = state.selectedProjectPath.ifBlank { projects.firstOrNull()?.path.orEmpty() }
                    state.copy(
                        projects = projects,
                        selectedProjectPath = projPath,
                        runs = runs,
                        modelsCatalog = models,
                        offlineMode = false,
                    )
                }
                val activePath = _uiState.value.selectedProjectPath
                if (activePath.isNotBlank()) {
                    refreshGit(activePath)
                }
            } catch (err: Exception) {
                handleApiError(err)
            }
        }
    }

    fun selectProject(path: String) {
        val currentRun = _uiState.value.activeRun
        val sameProject = currentRun != null && isRunForProject(currentRun, path)
        if (!sameProject) {
            runPollJob?.cancel()
        }
        _uiState.update {
            it.copy(
                selectedProjectPath = path,
                fileListing = null,
                selectedRunId = if (sameProject) it.selectedRunId else null,
                activeRun = if (sameProject) it.activeRun else null,
                activeRunEvents = if (sameProject) it.activeRunEvents else emptyList(),
                activeRunFrames = if (sameProject) it.activeRunFrames else emptyList(),
                activeRunCursor = if (sameProject) it.activeRunCursor else -1,
                activeRunFrameCursor = if (sameProject) it.activeRunFrameCursor else -1,
                activeCheckpoints = if (sameProject) it.activeCheckpoints else emptyList(),
            )
        }
        refreshGit(path)
        if (_uiState.value.showFilesExplorer) {
            loadFiles(path, "")
        }
    }

    fun isRunForProject(run: Run, projectPath: String): Boolean {
        if (projectPath.isBlank()) return true
        val normTarget = projectPath.trimEnd('/', '\\')
        val normRun = (run.projectPath ?: "").trimEnd('/', '\\')
        if (normRun.isNotBlank() && normRun.equals(normTarget, ignoreCase = true)) return true
        val projName = normTarget.substringAfterLast('/').substringAfterLast('\\')
        return !run.project.isNullOrBlank() && projName.isNotBlank() && run.project.equals(projName, ignoreCase = true)
    }

    fun startRun(goal: String, mode: String, provider: String?, model: String?, effort: String?) {
        val client = api ?: return
        if (_uiState.value.startingRun) return
        val projectPath = _uiState.value.selectedProjectPath
        val trimmedGoal = goal.trim()
        if (trimmedGoal.isBlank()) return
        _uiState.update { it.copy(startingRun = true, errorMessage = null) }
        viewModelScope.launch {
            try {
                val started = client.startRun(
                    goal = trimmedGoal,
                    projectPath = projectPath,
                    mode = mode,
                    provider = provider,
                    model = model,
                    effort = effort,
                )
                if (started.runId.isNotBlank()) {
                    val placeholder = Run(
                        runId = started.runId,
                        goal = trimmedGoal,
                        status = "running",
                        projectPath = projectPath.ifBlank { null },
                        provider = provider,
                        model = model,
                        mode = mode,
                    )
                    _uiState.update { state ->
                        state.copy(
                            startingRun = false,
                            selectedRunId = started.runId,
                            activeRun = placeholder,
                            activeRunEvents = emptyList(),
                            activeRunFrames = emptyList(),
                            activeRunCursor = -1,
                            activeRunFrameCursor = -1,
                            runs = listOf(placeholder) + state.runs.filterNot { it.runId == started.runId },
                        )
                    }
                    openRun(started.runId)
                } else {
                    _uiState.update { it.copy(startingRun = false) }
                }
                refreshAgentWorkspace()
            } catch (err: Exception) {
                _uiState.update { it.copy(startingRun = false) }
                handleApiError(err)
            }
        }
    }

    fun openRun(runId: String, preserveCursor: Boolean = false) {
        runPollJob?.cancel()
        val currentState = _uiState.value
        val sameRun = currentState.activeRun?.runId == runId
        val initialCursor = if (preserveCursor && sameRun) currentState.activeRunCursor else -1
        val initialFrameCursor = if (preserveCursor && sameRun) currentState.activeRunFrameCursor else -1
        val existing = currentState.runs.firstOrNull { it.runId == runId }
        _uiState.update {
            it.copy(
                selectedRunId = runId,
                activeRun = existing ?: it.activeRun?.takeIf { r -> r.runId == runId },
                activeRunEvents = if (it.activeRun?.runId == runId) it.activeRunEvents else emptyList(),
                activeRunFrames = if (it.activeRun?.runId == runId) it.activeRunFrames else emptyList(),
                activeRunCursor = initialCursor,
                activeRunFrameCursor = initialFrameCursor,
                activeCheckpoints = if (preserveCursor && sameRun) it.activeCheckpoints else emptyList(),
            )
        }
        val client = api ?: return
        runPollJob = viewModelScope.launch {
            var cursor = initialCursor
            var frameCursor = initialFrameCursor
            var failures = 0
            var usePolling = false
            var lastCacheAtMs = 0L
            var lastLiveActivityAtMs = 0L
            var lastUiEmitAtMs = 0L
            var pendingEvents = ArrayList<RunEvent>()
            var pendingFrames = ArrayList<RunFrame>()
            var pendingSession: Run? = null
            var flushJob: Job? = null

            suspend fun flushPending(forceSideEffects: Boolean = false) {
                val session = pendingSession ?: return
                val incomingEvents = if (pendingEvents.isEmpty()) emptyList() else pendingEvents.toList()
                val incomingFrames = if (pendingFrames.isEmpty()) emptyList() else pendingFrames.toList()
                pendingEvents.clear()
                pendingFrames.clear()
                pendingSession = null

                val current = _uiState.value
                val prevSession = current.activeRun
                val statusChanged = prevSession == null ||
                    prevSession.status != session.status ||
                    prevSession.needsInput != session.needsInput ||
                    prevSession.report != session.report
                val hasIncoming = incomingEvents.isNotEmpty() || incomingFrames.isNotEmpty()
                if (!hasIncoming && session == prevSession && !current.offlineMode) return

                val merged = mergeRunEvents(current.activeRunEvents, incomingEvents)
                val mergedFrames = mergeRunFrames(current.activeRunFrames, incomingFrames)
                lastUiEmitAtMs = System.currentTimeMillis()
                _uiState.update { state ->
                    state.copy(
                        activeRun = session,
                        activeRunEvents = merged,
                        activeRunFrames = mergedFrames,
                        activeRunCursor = cursor,
                        activeRunFrameCursor = frameCursor,
                        runs = if (state.runs.any { it.runId == session.runId }) {
                            state.runs.map { if (it.runId == session.runId) session else it }
                        } else {
                            listOf(session) + state.runs
                        },
                        offlineMode = false,
                    )
                }

                val now = System.currentTimeMillis()
                if (forceSideEffects || statusChanged || !session.isRunning || now - lastCacheAtMs >= 3_000L) {
                    lastCacheAtMs = now
                    store.cacheRunSnapshot(session, merged, mergedFrames)
                }
                if (forceSideEffects || statusChanged || !session.isRunning || now - lastLiveActivityAtMs >= 1_500L) {
                    lastLiveActivityAtMs = now
                    syncLiveActivityFromRun(session, merged)
                }
            }

            suspend fun applyPage(page: EventPage) {
                cursor = maxOf(cursor, page.cursor)
                frameCursor = page.frameCursor
                if (page.events.isNotEmpty()) pendingEvents.addAll(page.events)
                if (page.nativeFrames.isNotEmpty()) pendingFrames.addAll(page.nativeFrames)
                val prev = pendingSession ?: _uiState.value.activeRun
                pendingSession = page.session
                val urgent = prev == null ||
                    prev.status != page.session.status ||
                    prev.needsInput != page.session.needsInput ||
                    !page.session.isRunning
                val elapsed = System.currentTimeMillis() - lastUiEmitAtMs
                if (urgent || elapsed >= 65L) {
                    flushJob?.cancel()
                    flushJob = null
                    flushPending(forceSideEffects = urgent)
                } else if (flushJob == null) {
                    val waitMs = (65L - elapsed).coerceAtLeast(16L)
                    flushJob = launch {
                        delay(waitMs)
                        flushJob = null
                        flushPending()
                    }
                }
            }
            while (isActive) {
                // Compatibility path for older servers without the live stream.
                // Polling has its own error handling: a 404 here means the run is
                // gone, not that the live endpoint is missing.
                if (usePolling) {
                    try {
                        var more = true
                        while (more && isActive) {
                            val page = client.runEvents(runId, cursor, frameCursor)
                            applyPage(page)
                            more = page.more
                        }
                        failures = 0
                        val running = _uiState.value.activeRun?.isRunning == true
                        delay(if (running) 1_000L else 3_000L)
                    } catch (err: CancellationException) {
                        throw err
                    } catch (err: Exception) {
                        if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401)) {
                            handleApiError(err)
                            break
                        }
                        if (err is GituApiException && err.statusCode == 404) {
                            // The run no longer exists. Stop instead of spinning.
                            handleApiError(GituApiException(err.message ?: "This run no longer exists.", statusCode = 404, code = err.code))
                            break
                        }
                        failures += 1
                        if (failures >= 2) {
                            _uiState.update { it.copy(offlineMode = true) }
                        }
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                    continue
                }
                try {
                    var receivedPage = false
                    client.streamRunEvents(runId, cursor, frameCursor).collect { page ->
                        receivedPage = true
                        failures = 0
                        applyPage(page)
                    }
                    flushJob?.cancel()
                    flushJob = null
                    flushPending(forceSideEffects = true)
                    // Clean close: reconnect with the last cursors, without a gap.
                    // If the server closed without sending a page, back off so a
                    // broken proxy cannot make this a tight loop.
                    if (receivedPage) {
                        failures = 0
                        val running = _uiState.value.activeRun?.isRunning == true
                        delay(if (running) 500L else 3_000L)
                    } else {
                        failures += 1
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                } catch (err: CancellationException) {
                    throw err
                } catch (err: Exception) {
                    if (err is GituApiException && err.code == "APP_LOCKED") {
                        handleApiError(err)
                        break
                    }
                    if (err is GituApiException && err.statusCode == 404) {
                        // Live stream endpoint missing (older server): poll instead.
                        usePolling = true
                        continue
                    }
                    if (err is GituApiException && (err.statusCode == 401 || err.statusCode == 403 || err.statusCode == 410)) {
                        // Session expired or run removed: retrying will not help.
                        handleApiError(err)
                        break
                    }
                    failures += 1
                    if (err is GituApiException && _uiState.value.activeRun == null) {
                        handleApiError(err)
                    } else if (failures >= 2) {
                        _uiState.update { it.copy(offlineMode = true) }
                    }
                    delay(minOf(5_000L, 1_000L * failures))
                }
            }
        }
        loadCheckpoints(runId)
    }

    fun closeRun() {
        runPollJob?.cancel()
        _uiState.update {
            it.copy(
                selectedRunId = null,
                activeRun = null,
                activeRunEvents = emptyList(),
                activeRunFrames = emptyList(),
                activeRunCursor = -1,
                activeRunFrameCursor = -1,
                activeCheckpoints = emptyList(),
            )
        }
        refreshAgentWorkspace()
    }

    fun refreshModels(forceRefresh: Boolean = false) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.modelsCatalog(forceRefresh = forceRefresh) }
                .onSuccess { catalog ->
                    _uiState.update { it.copy(modelsCatalog = catalog) }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun selectWorkspaceModel(provider: String?, model: String?) {
        val client = api ?: return
        if (provider.isNullOrBlank() || model.isNullOrBlank()) return
        viewModelScope.launch {
            runCatching { client.saveModelSelection(provider, model) }
                .onSuccess { sel ->
                    _uiState.update {
                        it.copy(
                            modelsCatalog = it.modelsCatalog.copy(
                                provider = sel.provider ?: provider,
                                model = sel.model ?: model,
                                selection = sel,
                            ),
                            bannerMessage = "Switched model to ${model.substringAfterLast('/')}",
                        )
                    }
                    refreshModels(forceRefresh = false)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateTeammateModel(teammate: Teammate, provider: String?, model: String?) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                client.saveTeammate(
                    id = teammate.id,
                    name = teammate.name,
                    tagline = teammate.tagline,
                    systemPrompt = teammate.systemPrompt,
                    color = teammate.avatar.color ?: "#3F3F46",
                    shape = teammate.avatar.shape,
                    allowShell = teammate.allowShell,
                    allowWrites = teammate.allowWrites,
                    chiefOfStaff = teammate.chiefOfStaff,
                    provider = provider,
                    model = model,
                    effort = teammate.effort,
                    updateModel = true,
                )
            }.onSuccess {
                _uiState.update {
                    it.copy(
                        bannerMessage = if (model.isNullOrBlank()) {
                            "${teammate.name} now uses workspace default model."
                        } else {
                            "${teammate.name} switched to ${model.substringAfterLast('/')}"
                        },
                    )
                }
                refreshCowork()
            }.onFailure { handleApiError(it) }
        }
    }

    fun sendRunMessage(
        runId: String,
        text: String,
        mode: String? = null,
        provider: String? = null,
        model: String? = null,
        effort: String? = null,
    ) {
        val client = api ?: return
        val cleanText = text.trim()
        if (cleanText.isBlank()) return
        val currentRun = _uiState.value.activeRun?.takeIf { it.runId == runId }
            ?: _uiState.value.runs.firstOrNull { it.runId == runId }
        val wasRunning = currentRun?.isRunning == true
        val modelChanged = !provider.isNullOrBlank() && !model.isNullOrBlank() && (
            currentRun?.provider.isNullOrBlank() ||
                currentRun?.model.isNullOrBlank() ||
                currentRun?.provider != provider ||
                currentRun?.model != model
            )
        viewModelScope.launch {
            runCatching {
                client.sendRunMessage(
                    runId = runId,
                    text = cleanText,
                    mode = if (!wasRunning) mode else null,
                    provider = if (!wasRunning && modelChanged) provider else null,
                    model = if (!wasRunning && modelChanged) model else null,
                    useSelectedModel = !wasRunning && modelChanged,
                    effort = effort,
                )
            }.onSuccess { res ->
                val obj = res as? JsonObject
                val redirectedRunId = obj?.get("runId")?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                val directToCoding = obj?.get("directToCoding")?.jsonPrimitive?.booleanOrNull == true
                if (directToCoding && redirectedRunId != null && redirectedRunId != runId) {
                    openRun(redirectedRunId)
                    refreshAgentWorkspace()
                    return@onSuccess
                }
                if (!wasRunning) {
                    _uiState.update { state ->
                        val updatedActive = state.activeRun?.takeIf { it.runId == runId }?.copy(
                            status = "running",
                            report = null,
                        )
                        state.copy(
                            selectedRunId = runId,
                            activeRun = updatedActive ?: state.activeRun,
                            runs = state.runs.map { r ->
                                if (r.runId == runId) r.copy(status = "running", report = null) else r
                            },
                        )
                    }
                    // Immediately reconnect the live stream from the current cursor
                    // instead of waiting out the idle terminal reconnect delay.
                    openRun(runId, preserveCursor = true)
                }
            }.onFailure { handleApiError(it) }
        }
    }

    fun stopRun(runId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.stopRun(runId) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Stop requested.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteRun(runId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteRun(runId) }
                .onSuccess {
                    if (_uiState.value.selectedRunId == runId) closeRun()
                    refreshAgentWorkspace()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun resolveApproval(approvalId: String, approved: Boolean) {
        val client = api ?: return
        _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds + approvalId) }
        viewModelScope.launch {
            runCatching { client.resolveApproval(approvalId, approved) }
                .onSuccess {
                    _uiState.update {
                        it.copy(bannerMessage = if (approved) "Action approved." else "Action denied.")
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds - approvalId) }
                    handleApiError(err)
                }
        }
    }

    fun resolvePlanReview(reviewId: String, approved: Boolean, note: String) {
        val client = api ?: return
        _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds + reviewId) }
        viewModelScope.launch {
            runCatching { client.resolvePlanReview(reviewId, approved, note.trim()) }
                .onSuccess {
                    _uiState.update {
                        it.copy(bannerMessage = if (approved) "Plan approved." else "Plan revision requested.")
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds - reviewId) }
                    handleApiError(err)
                }
        }
    }

    fun submitAnswer(answerId: String, answer: String) {
        val client = api ?: return
        if (answer.isBlank()) return
        _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds + answerId) }
        viewModelScope.launch {
            runCatching { client.submitAnswer(answerId, answer.trim()) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Answer sent.") } }
                .onFailure { err ->
                    _uiState.update { it.copy(settledCodingGateIds = it.settledCodingGateIds - answerId) }
                    handleApiError(err)
                }
        }
    }

    fun submitRunConnection(
        runId: String,
        label: String? = null,
        provider: String? = null,
        baseUrl: String? = null,
        documentationUrl: String? = null,
        validationPath: String? = null,
        capabilities: List<String> = emptyList(),
        token: String,
        existingConnectionId: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                client.submitRunConnection(
                    runId = runId,
                    label = label,
                    provider = provider,
                    baseUrl = baseUrl,
                    documentationUrl = documentationUrl,
                    validationPath = validationPath,
                    capabilities = capabilities,
                    token = token,
                    existingConnectionId = existingConnectionId,
                )
            }.onSuccess {
                _uiState.update { it.copy(bannerMessage = "Connection ready — continuing your task.") }
                refreshConnections()
            }.onFailure { handleApiError(it) }
        }
    }

    fun loadCheckpoints(runId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.runCheckpoints(runId).checkpoints }
                .onSuccess { cps -> _uiState.update { it.copy(activeCheckpoints = cps) } }
        }
    }

    fun restoreCheckpoint(runId: String, checkpointId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.restoreCheckpoint(runId, checkpointId) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Checkpoint restored.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun refreshGit(projectPath: String = _uiState.value.selectedProjectPath) {
        val client = api ?: return
        if (projectPath.isBlank()) return
        viewModelScope.launch {
            runCatching {
                val status = client.gitStatus(projectPath)
                val diff = if (status.isRepo) runCatching { client.gitDiff(projectPath).diff }.getOrDefault("") else ""
                status to diff
            }.onSuccess { (status, diff) ->
                _uiState.update { it.copy(gitStatus = status, gitDiff = diff) }
            }
        }
    }

    fun gitCommit(message: String) {
        val client = api ?: return
        val path = _uiState.value.selectedProjectPath
        if (path.isBlank() || message.isBlank()) return
        viewModelScope.launch {
            runCatching { client.gitCommit(path, message.trim()) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Changes committed.") }
                    refreshGit(path)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun gitPush() {
        val client = api ?: return
        val path = _uiState.value.selectedProjectPath
        if (path.isBlank()) return
        viewModelScope.launch {
            runCatching { client.gitPush(path) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Pushed to remote.") }
                    refreshGit(path)
                }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Files ---

    fun loadFiles(root: String, path: String = "") {
        val client = api ?: return
        if (root.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(loadingFiles = true) }
            runCatching { client.listFiles(root, path) }
                .onSuccess { listing ->
                    _uiState.update { it.copy(fileListing = listing, loadingFiles = false) }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(loadingFiles = false) }
                    handleApiError(err)
                }
        }
    }

    fun saveFile(listing: FileListing, content: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.saveFile(listing.root, listing.path, listing.revision, content) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Saved ${listing.path}") }
                    loadFiles(listing.root, listing.path)
                }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Cowork / AI Teams ---

    fun refreshCowork() {
        viewModelScope.launch { refreshCoworkNow() }
    }

    private suspend fun refreshCoworkNow() {
        val client = api ?: return
        try {
            val resp = client.listAgentsResponse()
            val convs = client.listConversations()
            _uiState.update {
                it.copy(
                    teammates = resp.agents,
                    availableCoworkSkills = resp.availableSkillNames,
                    agentMemoryCounts = resp.memoryCounts,
                    cloudServers = resp.cloudServers,
                    activeSpace = resp.space ?: it.activeSpace,
                    spaces = resp.spaces.ifEmpty { it.spaces },
                    conversations = dedupeDirectConversations(convs),
                    busyAgentIds = resp.busyAgentIds.toSet(),
                    waitingAgentIds = resp.waitingAgentIds.toSet(),
                    agentActivities = resp.agentActivities,
                    offlineMode = false,
                )
            }
        } catch (err: CancellationException) {
            throw err
        } catch (err: Exception) {
            handleApiError(err)
        }
    }

    /** Keeps the Cowork home working-agents strip and conversations live over SSE (falling back to polling on older servers). */
    fun startCoworkHubPolling() {
        if (hubPollJob?.isActive == true) return
        hubPollJob = viewModelScope.launch {
            var usePolling = false
            var failures = 0
            while (isActive) {
                val client = api
                if (client == null || !_uiState.value.connected) {
                    delay(1_500L)
                    continue
                }
                if (usePolling) {
                    refreshCoworkNow()
                    val anyActive = _uiState.value.busyAgentIds.isNotEmpty() ||
                        _uiState.value.waitingAgentIds.isNotEmpty()
                    delay(if (anyActive) 2_500L else 6_000L)
                    continue
                }
                try {
                    var received = false
                    client.streamCoworkHub().collect { snap ->
                        received = true
                        failures = 0
                        _uiState.update { state ->
                            val updatedComputers = if (snap.computers.isNotEmpty()) {
                                state.agentComputers + snap.computers
                                    .filter { it.agentId.isNotBlank() }
                                    .associateBy { it.agentId }
                            } else {
                                state.agentComputers
                            }
                            state.copy(
                                teammates = snap.agents,
                                availableCoworkSkills = snap.availableSkillNames,
                                agentMemoryCounts = snap.memoryCounts,
                                cloudServers = snap.cloudServers,
                                activeSpace = snap.space ?: state.activeSpace,
                                spaces = snap.spaces.ifEmpty { state.spaces },
                                conversations = dedupeDirectConversations(snap.conversations),
                                busyAgentIds = snap.busyAgentIds.toSet(),
                                waitingAgentIds = snap.waitingAgentIds.toSet(),
                                agentActivities = snap.agentActivities,
                                agentComputers = updatedComputers,
                                offlineMode = false,
                            )
                        }
                    }
                    if (received) {
                        failures = 0
                        delay(1_000L)
                    } else {
                        failures += 1
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                } catch (err: CancellationException) {
                    throw err
                } catch (err: Exception) {
                    if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401 || err.statusCode == 403)) {
                        handleApiError(err)
                        break
                    }
                    if (err is GituApiException && err.statusCode == 404) {
                        usePolling = true
                        continue
                    }
                    failures += 1
                    if (failures >= 2) {
                        _uiState.update { it.copy(offlineMode = true) }
                    }
                    delay(minOf(5_000L, 1_000L * failures))
                }
            }
        }
    }

    fun stopCoworkHubPolling() {
        hubPollJob?.cancel()
        hubPollJob = null
    }

    fun saveTeammate(
        id: String?,
        name: String,
        tagline: String,
        systemPrompt: String,
        color: String,
        shape: String? = null,
        allowShell: Boolean,
        allowWrites: Boolean,
        chiefOfStaff: Boolean,
        pendingAvatarDataUrl: String? = null,
        removeAvatar: Boolean = false,
        description: String? = null,
        allowConfig: Boolean? = null,
        useHostComputer: Boolean? = null,
        allowComputerSwitch: Boolean? = null,
        delegateOnly: Boolean? = null,
        cloudConnectionId: String? = null,
        effort: String? = null,
        skills: List<String>? = null,
        personality: TeammatePersonality? = null,
        roles: List<TeammateRole>? = null,
        primaryRoleId: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                val saved = client.saveTeammate(
                    id = id,
                    name = name.trim(),
                    tagline = tagline.trim(),
                    systemPrompt = systemPrompt.trim(),
                    color = color,
                    shape = shape,
                    allowShell = allowShell,
                    allowWrites = allowWrites,
                    chiefOfStaff = chiefOfStaff,
                    effort = effort,
                    description = description,
                    allowConfig = allowConfig,
                    useHostComputer = useHostComputer,
                    allowComputerSwitch = allowComputerSwitch,
                    delegateOnly = delegateOnly,
                    cloudConnectionId = cloudConnectionId,
                    skills = skills,
                    personality = personality,
                    roles = roles,
                    primaryRoleId = primaryRoleId,
                )
                when {
                    !pendingAvatarDataUrl.isNullOrBlank() && saved.id.isNotBlank() -> {
                        client.uploadAgentAvatar(saved.id, pendingAvatarDataUrl)
                    }
                    removeAvatar && !id.isNullOrBlank() && saved.id.isNotBlank() -> {
                        client.deleteAgentAvatar(saved.id)
                    }
                }
                saved
            }.onSuccess {
                _uiState.update { it.copy(bannerMessage = "Teammate saved.") }
                refreshCowork()
            }.onFailure { handleApiError(it) }
        }
    }

    fun uploadAgentAvatar(agentId: String, dataUrl: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.uploadAgentAvatar(agentId, dataUrl) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Avatar photo updated.") }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteAgentAvatar(agentId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteAgentAvatar(agentId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Switched back to plush avatar.") }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun createConversation(memberIds: List<String>, title: String?, chiefId: String?) {
        val client = api ?: return
        if (memberIds.isEmpty()) return
        viewModelScope.launch {
            runCatching { client.createConversation(memberIds, title?.trim(), chiefId) }
                .onSuccess { conv ->
                    _uiState.update { st ->
                        st.copy(
                            conversations = dedupeDirectConversations(
                                listOf(conv) + st.conversations.filterNot { it.id == conv.id },
                            ),
                        )
                    }
                    openConversation(conv.id)
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun openConversation(conversationId: String, threadId: String = "main") {
        teamPollJob?.cancel()
        val currentState = _uiState.value
        val sameConversation = currentState.selectedConversationId == conversationId
        val sameThread = sameConversation && currentState.selectedThreadId == threadId
        val conv = currentState.conversations.firstOrNull { it.id == conversationId }
        val primaryAgentId = conv?.memberIds?.firstOrNull().orEmpty()
        _uiState.update {
            val nextTeamView = when {
                !sameConversation -> null
                !sameThread -> it.activeTeamView?.copy(
                    messages = emptyList(),
                    threadId = if (threadId == "main") null else threadId,
                    busy = false,
                    working = null,
                    progresses = emptyList(),
                    workHistory = emptyList(),
                )
                else -> it.activeTeamView
            }
            it.copy(
                selectedConversationId = conversationId,
                selectedThreadId = threadId,
                activeTeamView = nextTeamView,
                referencedMessageIds = emptyList(),
                inlineComputerAgentId = null,
                inlineComputerDismissedKey = null,
            )
        }
        if (primaryAgentId.isNotBlank()) {
            refreshConnections(primaryAgentId)
            startComputerPolling(primaryAgentId)
        }
        val client = api ?: return
        teamPollJob = viewModelScope.launch {
            var afterSeq = 0
            var changeSeq = 0
            var failures = 0
            var usePolling = false
            var pollTick = 0
            while (isActive) {
                val activeThread = _uiState.value.selectedThreadId
                if (usePolling) {
                    try {
                        val view = boundTeamView(client.teamChat(conversationId, activeThread))
                        _uiState.update { it.copy(activeTeamView = view, offlineMode = false) }
                        store.cacheTeamSnapshot(conversationId, activeThread, view)
                        syncLiveActivityFromTeamView(conversationId, activeThread, view)
                        val targetCompAgent = _uiState.value.inlineComputerAgentId
                            ?: view.requests.firstOrNull { it.desktopHandoff && (it.status == "open" || it.status == "pending") }?.agentId
                            ?: primaryAgentId
                        if (targetCompAgent.isNotBlank() && (pollTick % 2 == 0 || _uiState.value.inlineComputerAgentId != null || view.busy)) {
                            runCatching { client.getAgentComputer(targetCompAgent) }
                                .onSuccess { res ->
                                    val cid = res.computer.agentId.ifBlank { targetCompAgent }
                                    _uiState.update { st ->
                                        st.copy(agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)))
                                    }
                                }
                        }
                        pollTick++
                        failures = 0
                        delay(if (view.busy) 1_500L else 4_500L)
                    } catch (err: CancellationException) {
                        throw err
                    } catch (err: Exception) {
                        if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401 || err.statusCode == 404)) {
                            handleApiError(err)
                            break
                        }
                        if (err is GituApiException && _uiState.value.activeTeamView == null) {
                            handleApiError(err)
                        } else {
                            _uiState.update { it.copy(offlineMode = true) }
                        }
                        delay(4_000L)
                    }
                    continue
                }
                try {
                    var received = false
                    var deleted = false
                    client.streamTeamChat(conversationId, activeThread, afterSeq, changeSeq).collect { frame ->
                        received = true
                        failures = 0
                        val merged = mergeTeamStreamFrame(_uiState.value.activeTeamView, frame)
                        if (!frame.progressOnly) {
                            afterSeq = maxOf(afterSeq, merged.messages.maxOfOrNull { it.seq } ?: 0)
                            changeSeq = maxOf(changeSeq, frame.messageChangeSeq)
                        }
                        _uiState.update { it.copy(activeTeamView = merged, offlineMode = false) }
                        if (!frame.progressOnly) {
                            store.cacheTeamSnapshot(conversationId, activeThread, merged)
                        }
                        syncLiveActivityFromTeamView(conversationId, activeThread, merged)
                        if (frame.deleted) deleted = true
                    }
                    if (deleted) break
                    if (received) {
                        failures = 0
                        delay(if (_uiState.value.activeTeamView?.busy == true) 500L else 1_500L)
                    } else {
                        failures += 1
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                } catch (err: CancellationException) {
                    throw err
                } catch (err: Exception) {
                    if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401 || err.statusCode == 403)) {
                        handleApiError(err)
                        break
                    }
                    if (err is GituApiException && err.statusCode == 404) {
                        usePolling = true
                        continue
                    }
                    failures += 1
                    if (err is GituApiException && _uiState.value.activeTeamView == null) {
                        handleApiError(err)
                    } else if (failures >= 2) {
                        _uiState.update { it.copy(offlineMode = true) }
                    }
                    delay(minOf(5_000L, 1_000L * failures))
                }
            }
        }
    }

    fun closeConversation() {
        teamPollJob?.cancel()
        computerPollJob?.cancel()
        _uiState.update {
            it.copy(
                selectedConversationId = null,
                referencedMessageIds = emptyList(),
                inlineComputerAgentId = null,
                inlineComputerDismissedKey = null,
            )
        }
        refreshCowork()
    }

    fun switchThread(threadId: String) {
        val convId = _uiState.value.selectedConversationId ?: return
        openConversation(convId, threadId)
    }

    fun createThread(title: String, topic: String? = null) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        val cleanTitle = title.trim()
        if (cleanTitle.isBlank()) return
        val cleanTopic = topic?.trim()?.takeIf { it.isNotBlank() }
        viewModelScope.launch {
            runCatching { client.createTeamThread(convId, cleanTitle, cleanTopic) }
                .onSuccess { thread ->
                    _uiState.update { st ->
                        val curView = st.activeTeamView
                        if (curView != null && curView.threads.none { it.id == thread.id }) {
                            st.copy(activeTeamView = curView.copy(threads = curView.threads + thread))
                        } else {
                            st
                        }
                    }
                    openConversation(convId, thread.id)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun sendTeamMessage(text: String, delivery: String? = null) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        val threadId = _uiState.value.selectedThreadId
        val attachments = _uiState.value.pendingAttachments
        val refs = _uiState.value.referencedMessageIds
        if (text.isBlank() && attachments.isEmpty()) return
        val notReady = attachments.firstOrNull { it.uploadId.isNullOrBlank() || it.progress < 1f || it.error != null }
        if (notReady != null) {
            _uiState.update {
                it.copy(
                    errorMessage = if (!notReady.error.isNullOrBlank()) {
                        "Remove the failed attachment before sending."
                    } else {
                        "Wait for attachments to finish uploading."
                    },
                )
            }
            return
        }
        val cleanText = text.trim().ifBlank { "Attached ${attachments.joinToString(", ") { it.name }}" }
        if (attachments.isEmpty() && cleanText.startsWith("/mission", ignoreCase = true)) {
            val rest = cleanText.substring("/mission".length).trim()
            if (rest.isNotBlank()) {
                val conv = _uiState.value.conversations.firstOrNull { it.id == convId }
                val defaultAgent = conv?.chiefId?.takeIf { it.isNotBlank() } ?: conv?.memberIds?.firstOrNull()
                createMission(convId, rest, defaultAgent)
                return
            }
        }
        _uiState.update { it.copy(pendingAttachments = emptyList(), referencedMessageIds = emptyList()) }
        viewModelScope.launch {
            val msgId = "msg_${UUID.randomUUID().toString().replace("-", "").take(16)}"
            runCatching { client.sendTeamMessage(convId, msgId, cleanText, threadId, attachments, refs, delivery) }
                .onSuccess { refreshActiveConversationOnce() }
                .onFailure {
                    _uiState.update { st -> st.copy(pendingAttachments = attachments, referencedMessageIds = refs) }
                    handleApiError(it)
                }
        }
    }

    fun editTeamMessage(messageId: String, newText: String, revision: Int) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        val clean = newText.trim()
        if (clean.isBlank()) return
        viewModelScope.launch {
            runCatching { client.editTeamMessage(convId, messageId, clean, revision) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Message updated.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun retryTeamMessage(messageId: String, attempt: Int) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        viewModelScope.launch {
            runCatching { client.retryTeamMessage(convId, messageId, attempt) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Retrying message…") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteTeamMessage(messageId: String) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        viewModelScope.launch {
            runCatching { client.deleteTeamMessage(convId, messageId) }
                .onSuccess {
                    _uiState.update { st ->
                        st.copy(
                            activeTeamView = st.activeTeamView?.copy(
                                messages = st.activeTeamView.messages.filterNot { it.id == messageId },
                            ),
                            referencedMessageIds = st.referencedMessageIds.filterNot { it == messageId },
                            bannerMessage = "Message deleted.",
                        )
                    }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun toggleReferencedMessage(messageId: String) {
        _uiState.update { st ->
            val current = st.referencedMessageIds
            val next = if (messageId in current) {
                current.filterNot { it == messageId }
            } else {
                (current + messageId).takeLast(5)
            }
            st.copy(referencedMessageIds = next)
        }
    }

    fun removeReferencedMessage(messageId: String) {
        _uiState.update { st ->
            st.copy(referencedMessageIds = st.referencedMessageIds.filterNot { it == messageId })
        }
    }

    fun clearReferencedMessages() {
        _uiState.update { it.copy(referencedMessageIds = emptyList()) }
    }

    fun addPendingAttachmentFromUri(uri: Uri, name: String, mime: String, sizeBytes: Long) {
        val resolver = getApplication<Application>().contentResolver
        enqueueAttachmentUpload(name, mime, sizeBytes) {
            resolver.openInputStream(uri) ?: throw IllegalStateException("Could not open the selected file.")
        }
    }

    fun addPendingAttachmentFromFile(file: File, name: String, mime: String, sizeBytes: Long) {
        enqueueAttachmentUpload(
            name = name,
            mime = mime,
            sizeBytes = sizeBytes,
            cleanup = { runCatching { file.delete() } },
        ) { FileInputStream(file) }
    }

    fun reportAttachmentError(message: String) {
        _uiState.update { it.copy(errorMessage = message) }
    }

    private fun enqueueAttachmentUpload(
        name: String,
        mime: String,
        sizeBytes: Long,
        cleanup: () -> Unit = {},
        openStream: () -> InputStream,
    ) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        if (sizeBytes <= 0) {
            reportAttachmentError("The selected file is empty.")
            return
        }
        if (_uiState.value.pendingAttachments.size >= 6) {
            reportAttachmentError("You can attach up to 6 files per message.")
            return
        }
        val localId = "att-${UUID.randomUUID().toString().replace("-", "").take(12)}"
        _uiState.update {
            it.copy(
                pendingAttachments = it.pendingAttachments + PendingAttachment(
                    name = name,
                    mime = mime,
                    dataUrl = "",
                    sizeBytes = sizeBytes,
                    localId = localId,
                    progress = 0f,
                ),
                errorMessage = null,
            )
        }
        val job = viewModelScope.launch {
            try {
                val uploadId = client.uploadCoworkAttachment(
                    conversationId = convId,
                    name = name,
                    mime = mime,
                    sizeBytes = sizeBytes,
                    openStream = openStream,
                    onProgress = { value -> updatePendingAttachment(localId) { it.copy(progress = value) } },
                    onUploadCreated = { id -> updatePendingAttachment(localId) { it.copy(uploadId = id) } },
                )
                updatePendingAttachment(localId) { it.copy(uploadId = uploadId, progress = 1f, error = null) }
            } catch (_: CancellationException) {
                // Removed by the user.
            } catch (error: Throwable) {
                updatePendingAttachment(localId) {
                    it.copy(progress = 0f, error = error.message ?: "Attachment upload failed.")
                }
                reportAttachmentError(error.message ?: "Attachment upload failed.")
            } finally {
                attachmentUploads.remove(localId)
                runCatching { cleanup() }
            }
        }
        attachmentUploads[localId] = job
    }

    private fun updatePendingAttachment(localId: String, transform: (PendingAttachment) -> PendingAttachment) {
        _uiState.update { state ->
            state.copy(
                pendingAttachments = state.pendingAttachments.map { attachment ->
                    if (attachment.localId == localId) transform(attachment) else attachment
                },
            )
        }
    }

    fun removePendingAttachment(index: Int) {
        val current = _uiState.value
        val attachment = current.pendingAttachments.getOrNull(index) ?: return
        attachmentUploads.remove(attachment.localId)?.cancel()
        _uiState.update { state ->
            state.copy(pendingAttachments = state.pendingAttachments.filterIndexed { i, _ -> i != index })
        }
        val uploadId = attachment.uploadId
        val convId = current.selectedConversationId
        if (!uploadId.isNullOrBlank() && convId != null) {
            viewModelScope.launch { api?.cancelUpload(uploadId, convId) }
        }
    }

    fun openAgentProfile(agentId: String) {
        _uiState.update { it.copy(selectedProfileAgentId = agentId) }
        refreshConnections(agentId)
    }

    fun closeAgentProfile() {
        _uiState.update { it.copy(selectedProfileAgentId = null) }
    }

    fun deleteTeammate(agentId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteTeammate(agentId) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            selectedProfileAgentId = null,
                            bannerMessage = "Teammate removed.",
                        )
                    }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun createProject(name: String) {
        val client = api ?: return
        if (name.isBlank()) return
        viewModelScope.launch {
            runCatching { client.createProject(name.trim()) }
                .onSuccess { created ->
                    runPollJob?.cancel()
                    _uiState.update {
                        it.copy(
                            selectedProjectPath = created.path.ifBlank { it.selectedProjectPath },
                            selectedRunId = null,
                            activeRun = null,
                            activeRunEvents = emptyList(),
                            activeRunFrames = emptyList(),
                            activeRunCursor = -1,
                            activeRunFrameCursor = -1,
                            activeCheckpoints = emptyList(),
                            fileListing = null,
                            bannerMessage = "Project \"${created.name}\" created.",
                        )
                    }
                    refreshAgentWorkspace()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun tagConversationFolder(path: String, label: String? = null) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        if (path.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addConversationFolder(convId, path.trim(), label?.trim()?.takeIf { it.isNotBlank() }) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Tagged folder in chat.") }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun removeConversationFolder(folderId: String) {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        viewModelScope.launch {
            runCatching { client.removeConversationFolder(convId, folderId) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Folder tag removed.") } }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Native Connections Page ---

    fun openConnections(agentId: String = "") {
        val effectiveAgent = agentId.ifBlank { _uiState.value.teammates.firstOrNull()?.id.orEmpty() }
        _uiState.update {
            it.copy(
                showConnectionsScreen = true,
                connectionsAgentId = effectiveAgent,
                pendingOAuthUrl = null,
            )
        }
        refreshConnections(effectiveAgent)
    }

    fun closeConnections() {
        _uiState.update { it.copy(showConnectionsScreen = false, pendingOAuthUrl = null) }
    }

    fun refreshConnections(agentId: String = _uiState.value.connectionsAgentId, search: String = "") {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(connectionsLoading = true, connectionsAgentId = agentId) }
            try {
                val apps = client.connectedApps(agentId = agentId, search = search)
                val custom = client.listCustomConnections()
                _uiState.update {
                    it.copy(
                        connectedApps = apps,
                        customConnections = custom,
                        connectionsLoading = false,
                    )
                }
            } catch (err: Exception) {
                _uiState.update { it.copy(connectionsLoading = false) }
                handleApiError(err)
            }
        }
    }

    fun connectAppService(
        agentId: String,
        service: String,
        requestId: String? = null,
        fields: Map<String, String> = emptyMap(),
        authConfigId: String? = null,
        authScheme: String? = null,
        alias: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.connectApp(agentId, service, requestId, fields, authConfigId, authScheme, alias) }
                .onSuccess { res ->
                    val oauthUrl = res.url?.takeIf { it.isNotBlank() } ?: res.redirectUrl?.takeIf { it.isNotBlank() }
                    if (oauthUrl != null) {
                        _uiState.update {
                            it.copy(
                                pendingOAuthUrl = oauthUrl,
                                appAuthLinksByRequest = if (!requestId.isNullOrBlank()) {
                                    it.appAuthLinksByRequest + (requestId to oauthUrl)
                                } else it.appAuthLinksByRequest,
                                bannerMessage = "Finish sign-in in your browser — status updates automatically.",
                            )
                        }
                        // Background check a few times while user completes browser OAuth
                        viewModelScope.launch {
                            repeat(6) {
                                delay(4_000L)
                                refreshConnections(agentId)
                            }
                        }
                    } else {
                        _uiState.update { it.copy(bannerMessage = "Connected $service.") }
                        refreshConnections(agentId)
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun detectMailbox(address: String, onResult: (MailDetectResponse?) -> Unit) {
        val client = api ?: return
        if (!address.contains("@")) return
        viewModelScope.launch {
            val res = runCatching { client.detectMailbox(address) }.getOrNull()
            onResult(res)
        }
    }

    fun submitInlineCredential(
        requestId: String,
        label: String,
        provider: String,
        baseUrl: String,
        token: String,
        validationPath: String = "/",
        setupJson: String? = null,
        values: Map<String, String>? = null,
        documentationUrl: String? = null,
        authType: String = "auto",
        authHeader: String? = null,
        authPrefix: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                val created = if (!setupJson.isNullOrBlank()) {
                    client.saveCredentialForRequest(
                        requestId = requestId,
                        setupJson = setupJson,
                        token = if (values.isNullOrEmpty()) token else null,
                        values = values?.takeIf { it.isNotEmpty() },
                    )
                } else {
                    client.saveCustomConnection(
                        label = label,
                        provider = provider,
                        baseUrl = baseUrl,
                        token = token,
                        validationPath = validationPath,
                        documentationUrl = documentationUrl,
                        authType = authType,
                        authHeader = authHeader,
                        authPrefix = authPrefix,
                    )
                }
                client.resolveTeamRequest(
                    requestId = requestId,
                    action = "provide",
                    connectionId = created.id.takeIf { it.isNotBlank() },
                    setupJson = setupJson,
                )
                created
            }.onSuccess { saved ->
                _uiState.update {
                    it.copy(
                        settledRequestIds = it.settledRequestIds + requestId,
                        bannerMessage = "Credential saved securely for ${saved.label.ifBlank { provider }}.",
                    )
                }
                refreshConnections()
                refreshActiveConversationOnce()
            }.onFailure { handleApiError(it) }
        }
    }

    fun probeSshHostKey(requestId: String, baseUrl: String, onResult: (Result<String>) -> Unit) {
        val client = api ?: return
        viewModelScope.launch {
            val res = runCatching { client.probeSshHostKey(requestId, baseUrl) }
            onResult(res)
        }
    }

    fun submitSshCredential(
        requestId: String,
        label: String,
        baseUrl: String,
        password: String,
        hostFingerprint: String,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                val connId = client.saveSshCredentialForRequest(requestId, label, baseUrl, password, hostFingerprint)
                client.resolveTeamRequest(requestId = requestId, action = "provide", connectionId = connId)
            }.onSuccess {
                _uiState.update {
                    it.copy(
                        settledRequestIds = it.settledRequestIds + requestId,
                        bannerMessage = "SSH connection verified and saved.",
                    )
                }
                refreshConnections()
                refreshActiveConversationOnce()
            }.onFailure { handleApiError(it) }
        }
    }

    fun submitBrowserAuth(
        requestId: String,
        setupJson: String,
        values: Map<String, String>,
        terms: List<String>,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.submitBrowserAuthForRequest(requestId, setupJson, values, terms) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            settledRequestIds = it.settledRequestIds + requestId,
                            bannerMessage = "Website form submitted securely.",
                        )
                    }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun clearPendingOAuthUrl() {
        _uiState.update { it.copy(pendingOAuthUrl = null) }
    }

    fun assignAppAccount(agentId: String, accountId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.assignAppAccount(agentId, accountId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Account assigned to teammate.") }
                    refreshConnections(agentId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun disconnectAppAccount(agentId: String, accountId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.disconnectAppAccount(agentId, accountId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Account disconnected.") }
                    refreshConnections(agentId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun revokeAppPermission(permissionId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.revokeAppPermission(permissionId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Permission revoked.") }
                    refreshConnections()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun configureComposio(apiKey: String) {
        val client = api ?: return
        if (apiKey.isBlank()) return
        viewModelScope.launch {
            runCatching { client.configureComposio(apiKey) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Composio integration key saved.") }
                    refreshConnections()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun connectMailbox(
        agentId: String,
        address: String,
        password: String,
        imapHost: String,
        imapPort: Int,
        smtpHost: String,
        smtpPort: Int,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.connectMailbox(agentId, address, password, imapHost, imapPort, smtpHost, smtpPort) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Mailbox connected.") }
                    refreshConnections(agentId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun saveCustomConnection(
        label: String,
        provider: String,
        baseUrl: String,
        token: String,
        validationPath: String = "/",
        id: String? = null,
        documentationUrl: String? = null,
        capabilities: List<String> = listOf("connection.discover"),
        authType: String = "auto",
        authHeader: String? = null,
        authPrefix: String? = null,
        existingOperations: List<CustomConnectionOperation> = emptyList(),
        structuredAuthJson: kotlinx.serialization.json.JsonElement? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                val created = client.saveCustomConnection(
                    label = label,
                    provider = provider,
                    baseUrl = baseUrl,
                    token = token,
                    validationPath = validationPath,
                    id = id,
                    documentationUrl = documentationUrl,
                    capabilities = capabilities,
                    authType = authType,
                    authHeader = authHeader,
                    authPrefix = authPrefix,
                    existingOperations = existingOperations,
                    structuredAuthJson = structuredAuthJson,
                )
                if (created.id.isNotBlank()) {
                    client.testCustomConnection(created.id)
                }
                created
            }.onSuccess { saved ->
                _uiState.update { it.copy(bannerMessage = "Connection \"${saved.label}\" saved and checked.") }
                refreshConnections()
            }.onFailure { err ->
                refreshConnections()
                handleApiError(err)
            }
        }
    }

    fun deleteCustomConnection(id: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteCustomConnection(id) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Connection deleted.") }
                    refreshConnections()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun artifactInlineUrl(artifactId: String): String = api?.artifactInlineUrl(artifactId).orEmpty()
    fun mediaOkHttpClient(): okhttp3.OkHttpClient? = api?.buildMediaOkHttpClient()
    fun mediaAuthHeaders(): Map<String, String> = api?.buildAuthHeaders().orEmpty()
    fun serverBaseUrl(): String = api?.baseUrl.orEmpty()

    fun stopTeamChat() {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        viewModelScope.launch {
            runCatching { client.stopTeamChat(convId) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Stopped teammate turn.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun resolveTeamRequest(
        requestId: String,
        action: String,
        response: String? = null,
        reviewedArgs: kotlinx.serialization.json.JsonObject? = null,
        rememberForChief: Boolean = false,
        chiefPattern: String? = null,
        chiefScope: String? = null,
    ) {
        val client = api ?: return
        _uiState.update { it.copy(settledRequestIds = it.settledRequestIds + requestId) }
        viewModelScope.launch {
            runCatching {
                client.resolveTeamRequest(
                    requestId = requestId,
                    action = action,
                    response = response,
                    reviewedArgs = reviewedArgs,
                    rememberForChief = rememberForChief,
                    chiefPattern = chiefPattern,
                    chiefScope = chiefScope,
                )
            }.onSuccess {
                _uiState.update {
                    it.copy(
                        bannerMessage = when {
                            rememberForChief -> "Answered and saved for Chief of Staff."
                            action == "dismiss" || action == "deny" -> "Card dismissed."
                            else -> "Request updated."
                        },
                    )
                }
                refreshActiveConversationOnce()
            }.onFailure { err ->
                _uiState.update { it.copy(settledRequestIds = it.settledRequestIds - requestId) }
                handleApiError(err)
            }
        }
    }

    fun deleteTeamRequest(requestId: String) {
        val client = api ?: return
        _uiState.update { it.copy(settledRequestIds = it.settledRequestIds + requestId) }
        viewModelScope.launch {
            runCatching { client.deleteTeamRequest(requestId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Card removed.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { err ->
                    // Fallback to dismiss if an older server doesn't expose DELETE /api/cowork/requests/:id
                    runCatching { client.resolveTeamRequest(requestId = requestId, action = "dismiss") }
                        .onSuccess {
                            _uiState.update { it.copy(bannerMessage = "Card dismissed.") }
                            refreshActiveConversationOnce()
                        }
                        .onFailure {
                            _uiState.update { st -> st.copy(settledRequestIds = st.settledRequestIds - requestId) }
                            handleApiError(err)
                        }
                }
        }
    }

    // --- Inbox ---

    fun refreshInbox() {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.inboxState() }
                .onSuccess { state -> _uiState.update { it.copy(inboxState = state) } }
        }
    }

    fun refreshInboxWorkspace(roomId: String? = _uiState.value.selectedInboxRoomId) {
        val client = api ?: return
        val targetRoomId = roomId ?: return
        viewModelScope.launch {
            runCatching { client.inboxWorkspace(targetRoomId) }
                .onSuccess { ws ->
                    if (_uiState.value.selectedInboxRoomId == targetRoomId) {
                        _uiState.update { it.copy(inboxWorkspace = ws, inboxWorkspaceLoading = false) }
                    }
                }
        }
    }

    fun openInboxRoom(roomId: String) {
        inboxPollJob?.cancel()
        _uiState.update {
            it.copy(
                selectedInboxRoomId = roomId,
                inboxMessages = emptyList(),
                inboxActiveAgentTurnIds = emptyList(),
                inboxWatching = false,
                inboxWorkspace = null,
                inboxWorkspaceLoading = true,
            )
        }
        val client = api ?: return
        inboxPollJob = viewModelScope.launch {
            suspend fun refreshRoom() {
                runCatching { client.inboxMessagesResponse(roomId) }
                    .onSuccess { res ->
                        _uiState.update {
                            it.copy(
                                inboxMessages = res.messages,
                                inboxActiveAgentTurnIds = res.activeAgentTurnIds,
                                inboxWatching = res.watching,
                                offlineMode = false,
                            )
                        }
                    }
                runCatching { client.inboxWorkspace(roomId) }
                    .onSuccess { ws ->
                        _uiState.update { it.copy(inboxWorkspace = ws, inboxWorkspaceLoading = false) }
                    }
                    .onFailure {
                        _uiState.update { it.copy(inboxWorkspaceLoading = false) }
                    }
                runCatching { client.inboxState() }
                    .onSuccess { state -> _uiState.update { it.copy(inboxState = state) } }
            }

            refreshRoom()
            var usePolling = false
            var failures = 0
            while (isActive) {
                if (usePolling) {
                    delay(2_500L)
                    refreshRoom()
                    continue
                }
                try {
                    var received = false
                    client.streamInbox().collect { ev ->
                        received = true
                        failures = 0
                        if (ev.event == "inbox") {
                            if (ev.roomId.isNullOrBlank() || ev.roomId == roomId) {
                                refreshRoom()
                            } else {
                                runCatching { client.inboxState() }
                                    .onSuccess { state -> _uiState.update { it.copy(inboxState = state) } }
                            }
                        }
                    }
                    if (received) {
                        failures = 0
                        delay(1_000L)
                        refreshRoom()
                    } else {
                        failures += 1
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                } catch (err: CancellationException) {
                    throw err
                } catch (err: Exception) {
                    if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401 || err.statusCode == 403)) {
                        handleApiError(err)
                        break
                    }
                    if (err is GituApiException && err.statusCode == 404) {
                        usePolling = true
                        continue
                    }
                    failures += 1
                    delay(minOf(5_000L, 1_000L * failures))
                }
            }
        }
    }

    fun closeInboxRoom() {
        inboxPollJob?.cancel()
        _uiState.update {
            it.copy(
                selectedInboxRoomId = null,
                inboxActiveAgentTurnIds = emptyList(),
                inboxWatching = false,
                inboxWorkspace = null,
                inboxWorkspaceLoading = false,
            )
        }
        refreshInbox()
    }

    fun sendInboxMessage(text: String, privateWhisper: Boolean = false) {
        val client = api ?: return
        val roomId = _uiState.value.selectedInboxRoomId ?: return
        if (text.isBlank()) return
        val visibility = if (privateWhisper) "owner_only" else "public"
        viewModelScope.launch {
            runCatching { client.sendInboxMessage(roomId, text.trim(), visibility = visibility) }
                .onSuccess {
                    runCatching { client.inboxMessagesResponse(roomId) }
                        .onSuccess { res ->
                            _uiState.update {
                                it.copy(
                                    inboxMessages = res.messages,
                                    inboxActiveAgentTurnIds = res.activeAgentTurnIds,
                                    inboxWatching = res.watching,
                                )
                            }
                        }
                    refreshInboxWorkspace(roomId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun createInboxRoom(
        title: String,
        agentIds: List<String>,
        kind: String = "group",
        memberIds: List<String> = emptyList(),
        agentTriggerMode: String = if (kind == "group") "mention" else "auto",
        notesVisibility: String = "owner_only",
        projectPath: String? = null,
        openImmediately: Boolean = true,
    ) {
        val client = api ?: return
        if (title.isBlank()) return
        viewModelScope.launch {
            runCatching {
                client.createInboxRoom(
                    title = title.trim(),
                    kind = kind,
                    agentIds = agentIds,
                    memberIds = memberIds,
                    agentTriggerMode = agentTriggerMode,
                    notesVisibility = notesVisibility,
                    projectPath = projectPath,
                )
            }
                .onSuccess { res ->
                    _uiState.update { it.copy(bannerMessage = "Inbox room created.") }
                    refreshInbox()
                    val createdId = res.room?.id
                    if (openImmediately && !createdId.isNullOrBlank()) {
                        openInboxRoom(createdId)
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateInboxRoom(
        roomId: String,
        title: String? = null,
        memberIds: List<String>? = null,
        activeAgentIds: List<String>? = null,
        agentTriggerMode: String? = null,
        toolPolicyOverride: String? = null,
        clearToolPolicyOverride: Boolean = false,
        notesVisibility: String? = null,
        projectPath: String? = null,
        clearProjectPath: Boolean = false,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                client.updateInboxRoom(
                    roomId = roomId,
                    title = title,
                    memberIds = memberIds,
                    activeAgentIds = activeAgentIds,
                    agentTriggerMode = agentTriggerMode,
                    toolPolicyOverride = toolPolicyOverride,
                    clearToolPolicyOverride = clearToolPolicyOverride,
                    notesVisibility = notesVisibility,
                    projectPath = projectPath,
                    clearProjectPath = clearProjectPath,
                )
            }
                .onSuccess {
                    refreshInbox()
                    refreshInboxWorkspace(roomId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteInboxRoom(roomId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteInboxRoom(roomId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Inbox room deleted.") }
                    if (_uiState.value.selectedInboxRoomId == roomId) {
                        closeInboxRoom()
                    } else {
                        refreshInbox()
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun summarizeInboxMeeting(roomId: String, focus: String? = null, onComplete: (() -> Unit)? = null) {
        val client = api ?: return
        if (_uiState.value.inboxSummarizing) return
        _uiState.update { it.copy(inboxSummarizing = true) }
        viewModelScope.launch {
            runCatching { client.summarizeInboxMeeting(roomId, focus) }
                .onSuccess { res ->
                    val count = res.createdTasks.size
                    val msg = if (count > 0) {
                        "Meeting summarized & $count task${if (count == 1) "" else "s"} saved (owner-private until shared)."
                    } else {
                        "Meeting summarized (owner-private until shared)."
                    }
                    _uiState.update { it.copy(inboxSummarizing = false, bannerMessage = msg) }
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                    onComplete?.invoke()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(inboxSummarizing = false) }
                    handleApiError(err)
                }
        }
    }

    fun addInboxNote(roomId: String, kind: String, title: String, content: String) {
        val client = api ?: return
        if (content.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addInboxNote(roomId, kind, title.trim(), content.trim()) }
                .onSuccess {
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteInboxNote(roomId: String, noteId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteInboxNote(roomId, noteId) }
                .onSuccess {
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun shareInboxNote(roomId: String, noteId: String, text: String, includeTasks: Boolean = false) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.shareInboxNote(roomId, noteId, text = text, includeTasks = includeTasks) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Summary shared to room chat.") }
                    runCatching { client.inboxMessagesResponse(roomId) }
                        .onSuccess { res ->
                            _uiState.update {
                                it.copy(
                                    inboxMessages = res.messages,
                                    inboxActiveAgentTurnIds = res.activeAgentTurnIds,
                                    inboxWatching = res.watching,
                                )
                            }
                        }
                    refreshInboxWorkspace(roomId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun addInboxTask(roomId: String, title: String, description: String?, kind: String, assignee: String?) {
        val client = api ?: return
        if (title.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addInboxTask(roomId, title.trim(), description, kind, assignee) }
                .onSuccess {
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateInboxTaskStatus(roomId: String, taskId: String, status: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateInboxTask(roomId, taskId, status = status) }
                .onSuccess {
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteInboxTask(roomId: String, taskId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteInboxTask(roomId, taskId) }
                .onSuccess {
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun delegateInboxTaskCode(roomId: String, taskId: String) {
        val client = api ?: return
        if (_uiState.value.inboxDelegatingTaskId != null) return
        _uiState.update { it.copy(inboxDelegatingTaskId = taskId) }
        viewModelScope.launch {
            runCatching { client.delegateInboxTaskCode(roomId, taskId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            inboxDelegatingTaskId = null,
                            bannerMessage = "Delegated privately to Code (${res.runId}). Tap Open in Code to track.",
                        )
                    }
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                    refreshAgentWorkspace()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(inboxDelegatingTaskId = null) }
                    handleApiError(err)
                }
        }
    }

    fun delegateInboxTaskSubAgent(roomId: String, taskId: String) {
        val client = api ?: return
        if (_uiState.value.inboxDelegatingTaskId != null) return
        _uiState.update { it.copy(inboxDelegatingTaskId = taskId) }
        viewModelScope.launch {
            runCatching { client.delegateInboxTaskSubAgent(roomId, taskId) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            inboxDelegatingTaskId = null,
                            bannerMessage = "Sub-agent finished and saved findings to Notes.",
                        )
                    }
                    refreshInboxWorkspace(roomId)
                    refreshInbox()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(inboxDelegatingTaskId = null) }
                    handleApiError(err)
                }
        }
    }

    fun openInboxCodeRun(runId: String) {
        closeInboxRoom()
        selectTab(MainTab.CODING)
        openRun(runId)
    }

    fun createInboxInvite(
        label: String,
        toolPolicy: String,
        roomId: String? = null,
        targetEmail: String? = null,
        defaultAgentIds: List<String> = emptyList(),
        maxUses: Int = 1,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                client.createInboxInvite(
                    label = label.trim(),
                    scopeType = if (!roomId.isNullOrBlank()) "group" else "workspace",
                    toolPolicy = toolPolicy,
                    roomId = roomId,
                    targetEmail = targetEmail,
                    defaultAgentIds = defaultAgentIds,
                    maxUses = maxUses,
                )
            }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            latestInboxInviteUrl = res.invite?.pikpamInviteUrl.orEmpty(),
                            bannerMessage = "Pikpam invite link created.",
                        )
                    }
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun clearLatestInboxInviteUrl() {
        _uiState.update { it.copy(latestInboxInviteUrl = "") }
    }

    fun revokeInboxInvite(inviteId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.revokeInboxInvite(inviteId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Invite revoked.") }
                    refreshInbox()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateInboxMember(
        memberId: String,
        status: String? = null,
        toolPolicy: String? = null,
        allowedAgentIds: List<String>? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateInboxMember(memberId, status, toolPolicy, allowedAgentIds) }
                .onSuccess { refreshInbox() }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Settings & Push ---

    fun refreshSettings() {
        val client = api ?: return
        val deviceId = _uiState.value.deviceId
        viewModelScope.launch {
            val home = runCatching { client.homeInfo() }.getOrNull()
            val perms = runCatching { client.codingPermissions() }.getOrNull()
            val chief = runCatching { client.chiefSettings() }.getOrNull()
            val hdSettings = runCatching { client.getHostDesktopSettings() }.getOrNull()
            val hdStatus = runCatching { client.getHostDesktopStatus().status }.getOrNull()
            val cron = runCatching { client.cronJobs() }.getOrElse { emptyList() }
            val sched = runCatching { client.schedules() }.getOrNull()
            val vault = runCatching { client.listVaultItems() }.getOrNull()
            val link = runCatching { client.localLinkStatus() }.getOrNull()
            val usage = runCatching { client.getUsage() }.getOrNull()
            val decisions = runCatching { client.listChiefDecisions() }.getOrNull()
            val learning = runCatching { client.getCoworkLearning() }.getOrNull()
            val pending = runCatching { client.listPendingSkills() }.getOrNull()
            val profile = runCatching { client.getTeamProfile() }.getOrNull()
            val skills = runCatching { client.listSkills() }.getOrNull()
            val mcp = runCatching { client.listMcpServers() }.getOrNull()
            val hdWindows = runCatching { client.listHostDesktopWindows().windows }.getOrNull()
            var push: PushStatus? = null
            var pushErr: String? = null
            if (deviceId.isNotBlank()) {
                val res = runCatching { client.pushStatus(deviceId) }
                push = res.getOrNull()
                if (res.isFailure) {
                    pushErr = res.exceptionOrNull()?.message?.take(120) ?: "Could not check FCM status on server."
                }
            }
            _uiState.update {
                it.copy(
                    homeInfo = home ?: it.homeInfo,
                    codingPermissions = perms ?: it.codingPermissions,
                    chiefSettings = chief ?: it.chiefSettings,
                    hostDesktopSettings = hdSettings ?: it.hostDesktopSettings,
                    hostDesktopStatus = hdStatus ?: hdSettings?.status ?: it.hostDesktopStatus,
                    hostDesktopWindows = hdWindows ?: it.hostDesktopWindows,
                    cronJobs = cron,
                    schedules = sched?.items ?: it.schedules,
                    schedulesTimezone = sched?.timezone ?: it.schedulesTimezone,
                    schedulesHasProject = sched?.hasProject ?: it.schedulesHasProject,
                    vaultItems = vault?.items ?: it.vaultItems,
                    vaultPolicy = vault?.policy ?: it.vaultPolicy,
                    localLinkStatus = link ?: it.localLinkStatus,
                    usageSummary = usage ?: it.usageSummary,
                    chiefDecisions = decisions ?: it.chiefDecisions,
                    coworkLearning = learning ?: it.coworkLearning,
                    pendingSkills = pending ?: it.pendingSkills,
                    teamProfile = profile ?: it.teamProfile,
                    skills = skills ?: it.skills,
                    mcpServers = mcp ?: it.mcpServers,
                    pushStatus = push ?: it.pushStatus,
                    pushStatusError = if (push != null) null else pushErr,
                )
            }
        }
    }

    // --- Native Calendar Schedules Page ---

    fun openSchedules() {
        _uiState.update { it.copy(showSchedulesScreen = true) }
        refreshSchedules()
    }

    fun closeSchedules() {
        _uiState.update { it.copy(showSchedulesScreen = false) }
    }

    fun refreshSchedules() {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(schedulesLoading = true) }
            runCatching { client.schedules() }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            schedules = res.items,
                            schedulesTimezone = res.timezone,
                            schedulesHasProject = res.hasProject,
                            schedulesLoading = false,
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(schedulesLoading = false) }
                    handleApiError(err)
                }
        }
    }

    fun createSchedule(
        source: String,
        goal: String,
        title: String? = null,
        agentId: String? = null,
        conversationId: String? = null,
        recurrence: String = "weekdays",
        every: String? = null,
        atTime: String? = null,
        daysOfWeek: List<Int>? = null,
        runAt: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(schedulesLoading = true) }
            runCatching {
                client.createSchedule(
                    source = source,
                    goal = goal,
                    title = title,
                    agentId = agentId,
                    conversationId = conversationId,
                    recurrence = recurrence,
                    every = every,
                    atTime = atTime,
                    daysOfWeek = daysOfWeek,
                    runAt = runAt,
                    timezone = _uiState.value.schedulesTimezone.ifBlank { null },
                )
            }.onSuccess { res ->
                _uiState.update {
                    it.copy(
                        schedules = res.items,
                        schedulesTimezone = res.timezone.ifBlank { it.schedulesTimezone },
                        schedulesHasProject = res.hasProject,
                        schedulesLoading = false,
                        bannerMessage = "Schedule saved to calendar.",
                    )
                }
            }.onFailure { err ->
                _uiState.update { it.copy(schedulesLoading = false) }
                handleApiError(err)
            }
        }
    }

    fun toggleSchedule(item: ScheduleItem, enabled: Boolean) {
        val client = api ?: return
        if (item.source == "followup") return
        viewModelScope.launch {
            _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds + item.id) }
            runCatching { client.updateSchedule(item.source, item.sourceId, enabled = enabled) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            schedules = res.items,
                            busyScheduleIds = it.busyScheduleIds - item.id,
                            bannerMessage = if (enabled) "Resumed ${item.title}" else "Paused ${item.title}",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds - item.id) }
                    handleApiError(err)
                }
        }
    }

    fun runScheduleNow(item: ScheduleItem) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds + item.id) }
            runCatching { client.runScheduleNow(item.source, item.sourceId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            schedules = res.items,
                            busyScheduleIds = it.busyScheduleIds - item.id,
                            bannerMessage = res.message ?: "Triggered ${item.title}",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds - item.id) }
                    handleApiError(err)
                }
        }
    }

    fun deleteSchedule(item: ScheduleItem) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds + item.id) }
            runCatching { client.deleteSchedule(item.source, item.sourceId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            schedules = res.items,
                            busyScheduleIds = it.busyScheduleIds - item.id,
                            bannerMessage = "Removed ${item.title}",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(busyScheduleIds = it.busyScheduleIds - item.id) }
                    handleApiError(err)
                }
        }
    }

    fun openConversationFromSchedules(conversationId: String) {
        _uiState.update {
            it.copy(
                showSchedulesScreen = false,
                activeTab = MainTab.COWORK,
            )
        }
        openConversation(conversationId)
    }

    // --- Native Personal Vault Page ---

    fun openVault() {
        _uiState.update { it.copy(showVaultScreen = true, vaultRevealedItem = null) }
        refreshVault()
    }

    fun closeVault() {
        _uiState.update { it.copy(showVaultScreen = false, vaultRevealedItem = null) }
    }

    fun refreshVault() {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(vaultLoading = true) }
            runCatching { client.listVaultItems() }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            vaultItems = res.items,
                            vaultPolicy = res.policy,
                            vaultLoading = false,
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(vaultLoading = false) }
                    handleApiError(err)
                }
        }
    }

    fun revealVaultItem(id: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.getVaultItem(id, reveal = true) }
                .onSuccess { res ->
                    _uiState.update { it.copy(vaultRevealedItem = res.item) }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun clearRevealedVaultItem() {
        _uiState.update { it.copy(vaultRevealedItem = null) }
    }

    fun saveVaultItem(
        id: String?,
        category: String,
        label: String,
        sites: List<String>,
        fields: PersonalVaultFields,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                if (id.isNullOrBlank()) {
                    client.createVaultItem(category, label, sites, fields)
                } else {
                    client.updateVaultItem(id, label, sites, fields)
                }
            }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            vaultRevealedItem = null,
                            bannerMessage = if (id.isNullOrBlank()) "Saved in Personal Vault." else "Vault item updated.",
                        )
                    }
                    refreshVault()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteVaultItem(id: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteVaultItem(id) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Removed from Personal Vault.") }
                    refreshVault()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateVaultPolicy(
        agentAccessEnabled: Boolean? = null,
        enforceSiteMatch: Boolean? = null,
        blockInsecureHttp: Boolean? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching {
                client.updateVaultPolicy(
                    agentAccessEnabled = agentAccessEnabled,
                    enforceSiteMatch = enforceSiteMatch,
                    blockInsecureHttp = blockInsecureHttp,
                )
            }
                .onSuccess { policy ->
                    _uiState.update {
                        it.copy(
                            vaultPolicy = policy,
                            bannerMessage = "Vault autofill settings saved.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateAutonomy(persistent: Boolean, maxCostUsd: Double?) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateAutonomy(persistent, maxCostUsd) }
                .onSuccess { saved ->
                    _uiState.update {
                        it.copy(
                            homeInfo = (it.homeInfo ?: HomeInfo()).copy(autonomy = saved),
                            bannerMessage = "Autonomy updated.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateCodingPermissions(access: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateCodingPermissions(access) }
                .onSuccess { saved ->
                    _uiState.update {
                        it.copy(codingPermissions = saved, bannerMessage = "Coding access set to ${saved.access}.")
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun updateChiefPreset(preset: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateChiefPreset(preset) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Chief of staff policy set to $preset.") }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun reportNotificationPermissionDenied() {
        _uiState.update {
            it.copy(
                pushBusy = false,
                errorMessage = "Notifications are blocked in Android settings. Tap Allow to enable notifications for Agent Gitu.",
            )
        }
    }

    fun enablePushNotifications() {
        val client = api ?: return
        val deviceId = _uiState.value.deviceId
        if (deviceId.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Device ID not initialized yet. Try again in a moment.") }
            return
        }
        _uiState.update { it.copy(pushBusy = true, errorMessage = null, pushStatusError = null) }
        viewModelScope.launch {
            // Re-check live server push availability first so stale state never blocks turning FCM on.
            val freshStatus = runCatching { client.pushStatus(deviceId) }
            val serverStatus = freshStatus.getOrNull()
            if (serverStatus == null) {
                val errMsg = freshStatus.exceptionOrNull()?.message ?: "Could not reach /api/mobile/push on the server."
                _uiState.update {
                    it.copy(
                        pushBusy = false,
                        pushStatusError = errMsg,
                        errorMessage = errMsg,
                    )
                }
                return@launch
            }
            _uiState.update { it.copy(pushStatus = serverStatus, pushStatusError = null) }
            if (!serverStatus.available) {
                val host = _uiState.value.serverUrl
                _uiState.update {
                    it.copy(
                        pushBusy = false,
                        errorMessage = "FCM is not configured on $host yet. Set AGENT_GITU_FCM_PROJECT_ID and service-account credentials on that server, then retry.",
                    )
                }
                return@launch
            }

            try {
                FirebaseMessaging.getInstance().token
                    .addOnSuccessListener { token ->
                        if (token.isNullOrBlank()) {
                            _uiState.update {
                                it.copy(
                                    pushBusy = false,
                                    errorMessage = "Google Play Services returned an empty FCM token. Check network and retry.",
                                )
                            }
                            return@addOnSuccessListener
                        }
                        viewModelScope.launch {
                            val st = _uiState.value
                            runCatching {
                                client.registerPush(
                                    deviceId = deviceId,
                                    token = token,
                                    liveActivity = st.liveActivityEnabled,
                                    showLockScreenPreview = st.liveActivityShowPreview,
                                )
                            }
                                .onSuccess { status ->
                                    _uiState.update {
                                        it.copy(
                                            pushStatus = status,
                                            pushStatusError = null,
                                            pushBusy = false,
                                            bannerMessage = "Android push notifications enabled.",
                                        )
                                    }
                                }
                                .onFailure { err ->
                                    _uiState.update { it.copy(pushBusy = false, pushStatusError = err.message) }
                                    handleApiError(err)
                                }
                        }
                    }
                    .addOnFailureListener { err ->
                        _uiState.update {
                            it.copy(
                                pushBusy = false,
                                errorMessage = "Could not obtain FCM token. Confirm google-services.json and Play Services: ${err.message}",
                            )
                        }
                    }
                    .addOnCanceledListener {
                        _uiState.update {
                            it.copy(
                                pushBusy = false,
                                errorMessage = "FCM token request was canceled. Try again.",
                            )
                        }
                    }
            } catch (err: Throwable) {
                _uiState.update {
                    it.copy(
                        pushBusy = false,
                        errorMessage = "Firebase is not initialized in this APK build (${err.message}).",
                    )
                }
            }
        }
    }

    fun disablePushNotifications() {
        val client = api ?: return
        val deviceId = _uiState.value.deviceId
        if (deviceId.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(pushBusy = true) }
            runCatching { client.unregisterPush(deviceId) }
                .onSuccess { status ->
                    _uiState.update {
                        it.copy(
                            pushStatus = status,
                            pushStatusError = null,
                            pushBusy = false,
                            bannerMessage = "Android push notifications disabled.",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(pushBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun setLiveActivityEnabled(enabled: Boolean) {
        val showPreview = _uiState.value.liveActivityShowPreview
        _uiState.update {
            it.copy(
                liveActivityEnabled = enabled,
                bannerMessage = if (enabled) {
                    "Lock screen Live Activity enabled. You'll see agent progress and replies while locked."
                } else {
                    "Lock screen Live Activity turned off."
                },
            )
        }
        viewModelScope.launch {
            store.saveLiveActivityPrefs(enabled, showPreview)
            if (!enabled) {
                GituLiveActivityNotifier.dismiss(getApplication())
            } else {
                // Immediately surface current active agent state if anything is running right now
                _uiState.value.activeRun?.takeIf { it.isRunning }?.let { run ->
                    syncLiveActivityFromRun(run, _uiState.value.activeRunEvents)
                } ?: _uiState.value.activeTeamView?.takeIf { it.busy }?.let { view ->
                    _uiState.value.selectedConversationId?.let { cid ->
                        syncLiveActivityFromTeamView(cid, _uiState.value.selectedThreadId, view)
                    }
                }
            }
            syncLiveActivityPrefsToServer(enabled, showPreview)
        }
    }

    fun setLiveActivityShowPreview(showPreview: Boolean) {
        val enabled = _uiState.value.liveActivityEnabled
        _uiState.update { it.copy(liveActivityShowPreview = showPreview) }
        viewModelScope.launch {
            store.saveLiveActivityPrefs(enabled, showPreview)
            syncLiveActivityPrefsToServer(enabled, showPreview)
        }
    }

    fun sendTestLiveActivity() {
        val ctx = getApplication<Application>()
        GituLiveActivityNotifier.showOrUpdate(
            context = ctx,
            update = LiveActivityUpdate(
                kind = "working",
                title = "Agent Gitu · Live Activity",
                body = "Lock your phone to preview live agent working progress & replies right on the lock screen.",
                agentName = "Orb",
                phase = "Working",
                progress = 68,
                isWorking = true,
                target = PushNavigationTarget(target = "home", targetId = ""),
            ),
            forceShowPreview = _uiState.value.liveActivityShowPreview,
        )
        _uiState.update { it.copy(bannerMessage = "Live Activity preview posted — lock your phone to view it.") }
    }

    private suspend fun syncLiveActivityPrefsToServer(enabled: Boolean, showPreview: Boolean) {
        val client = api ?: return
        val deviceId = _uiState.value.deviceId
        if (deviceId.isBlank() || !_uiState.value.pushStatus.enabled) return
        runCatching { client.updatePushPreferences(deviceId, enabled, showPreview) }
            .onSuccess { status -> _uiState.update { it.copy(pushStatus = status) } }
    }

    private fun syncLiveActivityFromRun(session: Run, events: List<RunEvent>) {
        if (!_uiState.value.liveActivityEnabled) return
        val title = session.project?.takeIf { it.isNotBlank() }?.let { "Coding · $it" } ?: "Coding Agent"
        val target = PushNavigationTarget(target = "run", targetId = session.runId)
        val update = when {
            session.needsInput -> LiveActivityUpdate(
                kind = "attention",
                title = "$title needs input",
                body = session.pendingApprovals.firstOrNull()?.summary?.ifBlank { "Approval needed to continue." }
                    ?: session.pendingQuestions?.questions?.firstOrNull()?.question
                    ?: "Review or approve the pending coding step.",
                agentName = "Coding Agent",
                phase = "Needs input",
                isWorking = false,
                target = target,
            )
            session.isRunning -> {
                val lastText = events.lastOrNull { ev ->
                    val t = ev.text.trim()
                    t.isNotBlank() && !t.startsWith("tdelta ") && !t.startsWith("rdelta ")
                }?.text?.removePrefix("say ")?.trim().orEmpty()
                LiveActivityUpdate(
                    kind = "working",
                    title = title,
                    body = lastText.ifBlank { session.goal.ifBlank { "Working in workspace…" } }.take(160),
                    agentName = "Coding Agent",
                    phase = "Working",
                    isWorking = true,
                    target = target,
                )
            }
            session.status == "completed" -> {
                val lastSay = events.lastOrNull { it.text.startsWith("say ") }?.text?.removePrefix("say ")?.trim()
                LiveActivityUpdate(
                    kind = "completed",
                    title = title,
                    body = (lastSay?.ifBlank { null } ?: "Coding task completed.").take(180),
                    agentName = "Coding Agent",
                    phase = "Done",
                    isWorking = false,
                    target = target,
                )
            }
            session.status in setOf("failed", "blocked", "stalled") -> LiveActivityUpdate(
                kind = "failed",
                title = title,
                body = session.error?.ifBlank { null } ?: "Task needs your attention.",
                agentName = "Coding Agent",
                phase = session.status,
                isWorking = false,
                target = target,
            )
            else -> return
        }
        GituLiveActivityNotifier.showOrUpdate(getApplication(), update)
    }

    private fun syncLiveActivityFromTeamView(conversationId: String, threadId: String, view: TeamView) {
        if (!_uiState.value.liveActivityEnabled) return
        val target = PushNavigationTarget(
            target = "cowork",
            targetId = conversationId,
            threadId = threadId.takeIf { it.isNotBlank() && it != "main" },
        )
        val openReq = view.requests.firstOrNull { it.status == "open" || it.status == "pending" }
        val update = when {
            openReq != null -> {
                val reqAgentName = _uiState.value.teammates
                    .firstOrNull { it.id == openReq.agentId }
                    ?.name?.ifBlank { null }
                    ?: "Teammate"
                LiveActivityUpdate(
                    kind = "attention",
                    title = "$reqAgentName needs input",
                    body = (openReq.detail.ifBlank { openReq.title }).ifBlank { "Waiting for your review." }.take(180),
                    agentName = reqAgentName,
                    phase = "Needs input",
                    isWorking = false,
                    target = target,
                )
            }
            view.busy -> {
                val prog = view.progresses.firstOrNull()
                val workingTeammate = view.working?.let { wid ->
                    _uiState.value.teammates.firstOrNull { it.id == wid }?.name
                }
                val name = prog?.agentName?.ifBlank { null } ?: workingTeammate?.ifBlank { null } ?: "Teammate"
                val detail = prog?.detail?.ifBlank { null } ?: prog?.text?.ifBlank { null } ?: "$name is working…"
                LiveActivityUpdate(
                    kind = "working",
                    title = name,
                    body = detail.take(160),
                    agentName = name,
                    phase = prog?.tool?.ifBlank { null } ?: prog?.phase?.ifBlank { null } ?: "Working",
                    isWorking = true,
                    target = target,
                )
            }
            else -> {
                val lastAgentMsg = view.messages.lastOrNull { it.role == "agent" && it.text.isNotBlank() } ?: return
                val name = lastAgentMsg.agentName?.ifBlank { null } ?: "Teammate"
                LiveActivityUpdate(
                    kind = "reply",
                    title = name,
                    body = lastAgentMsg.text.trim().take(200),
                    agentName = name,
                    phase = "Replied",
                    isWorking = false,
                    target = target,
                )
            }
        }
        GituLiveActivityNotifier.showOrUpdate(getApplication(), update)
    }

    fun sendTestPush() {
        val client = api ?: return
        val deviceId = _uiState.value.deviceId
        if (deviceId.isBlank()) return
        viewModelScope.launch {
            runCatching { client.sendTestPush(deviceId) }
                .onSuccess { _uiState.update { it.copy(bannerMessage = "Test notification sent.") } }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Pull-to-Refresh Actions ---

    fun pullRefreshCoworkHub() {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true) }
            try {
                val agents = runCatching { client.listTeammates() }.getOrNull()
                val convs = runCatching { client.listConversations() }.getOrNull()
                val inbox = runCatching { client.inboxState() }.getOrNull()
                val runs = runCatching { client.listRuns() }.getOrNull()
                _uiState.update { st ->
                    st.copy(
                        teammates = agents ?: st.teammates,
                        conversations = convs?.let { dedupeDirectConversations(it) } ?: st.conversations,
                        inboxState = inbox ?: st.inboxState,
                        runs = runs ?: st.runs,
                        offlineMode = false,
                        isRefreshing = false,
                    )
                }
            } catch (err: Exception) {
                _uiState.update { it.copy(isRefreshing = false) }
                handleApiError(err)
            }
        }
    }

    fun pullRefreshActiveConversation() {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        val threadId = _uiState.value.selectedThreadId
        val conv = _uiState.value.conversations.firstOrNull { it.id == convId }
        val primaryAgentId = conv?.memberIds?.firstOrNull().orEmpty()
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true) }
            try {
                val view = boundTeamView(client.teamChat(convId, threadId))
                _uiState.update { it.copy(activeTeamView = view, offlineMode = false) }
                store.cacheTeamSnapshot(convId, threadId, view)
                if (primaryAgentId.isNotBlank()) {
                    runCatching { client.connectedApps(agentId = primaryAgentId) }
                        .onSuccess { apps -> _uiState.update { it.copy(connectedApps = apps) } }
                    runCatching { client.getAgentComputer(primaryAgentId) }
                        .onSuccess { res ->
                            val cid = res.computer.agentId.ifBlank { primaryAgentId }
                            _uiState.update { st ->
                                st.copy(agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)))
                            }
                        }
                }
            } catch (err: Exception) {
                handleApiError(err)
            } finally {
                _uiState.update { it.copy(isRefreshing = false) }
            }
        }
    }

    fun pullRefreshCoding() {
        val client = api ?: return
        val projectPath = _uiState.value.selectedProjectPath
        val activeRunId = _uiState.value.selectedRunId
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true) }
            try {
                val runs = runCatching { client.listRuns() }.getOrNull()
                val projects = runCatching { client.listProjects() }.getOrNull()
                if (runs != null || projects != null) {
                    _uiState.update { st ->
                        st.copy(
                            runs = runs ?: st.runs,
                            projects = projects ?: st.projects,
                            offlineMode = false,
                        )
                    }
                }
                if (!activeRunId.isNullOrBlank()) {
                    val page = runCatching { client.runEvents(activeRunId, -1, -1) }.getOrNull()
                    if (page != null) {
                        _uiState.update { st ->
                            st.copy(
                                activeRun = page.session,
                                activeRunEvents = page.events,
                                activeRunFrames = mergeRunFrames(st.activeRunFrames, page.nativeFrames),
                                activeRunCursor = page.cursor,
                                activeRunFrameCursor = page.frameCursor,
                                runs = st.runs.map { if (it.runId == page.session.runId) page.session else it },
                                offlineMode = false,
                            )
                        }
                    }
                }
                if (projectPath.isNotBlank()) {
                    runCatching { client.gitStatus(projectPath) }
                        .onSuccess { status -> _uiState.update { it.copy(gitStatus = status) } }
                }
            } catch (err: Exception) {
                handleApiError(err)
            } finally {
                _uiState.update { it.copy(isRefreshing = false) }
            }
        }
    }

    fun pullRefreshInboxRoom() {
        val client = api ?: return
        val roomId = _uiState.value.selectedInboxRoomId ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true) }
            try {
                runCatching { client.inboxMessagesResponse(roomId) }
                    .onSuccess { res ->
                        _uiState.update {
                            it.copy(
                                inboxMessages = res.messages,
                                inboxActiveAgentTurnIds = res.activeAgentTurnIds,
                                inboxWatching = res.watching,
                            )
                        }
                    }
                runCatching { client.inboxWorkspace(roomId) }
                    .onSuccess { ws -> _uiState.update { it.copy(inboxWorkspace = ws, inboxWorkspaceLoading = false) } }
                runCatching { client.inboxState() }
                    .onSuccess { st -> _uiState.update { it.copy(inboxState = st) } }
            } finally {
                _uiState.update { it.copy(isRefreshing = false) }
            }
        }
    }

    fun pullRefreshConnections(agentId: String = _uiState.value.connectionsAgentId, search: String = "") {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true, connectionsLoading = true, connectionsAgentId = agentId) }
            try {
                val apps = client.connectedApps(agentId = agentId, search = search)
                val custom = client.listCustomConnections()
                _uiState.update {
                    it.copy(
                        connectedApps = apps,
                        customConnections = custom,
                        connectionsLoading = false,
                        isRefreshing = false,
                    )
                }
            } catch (err: Exception) {
                _uiState.update { it.copy(connectionsLoading = false, isRefreshing = false) }
                handleApiError(err)
            }
        }
    }

    fun pullRefreshDesktop() {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true) }
            try {
                val agents = runCatching { client.listTeammates() }.getOrElse { _uiState.value.teammates }
                _uiState.update { it.copy(teammates = agents) }
                val updated = LinkedHashMap(_uiState.value.agentComputers)
                for (ag in agents) {
                    runCatching { client.getAgentComputer(ag.id) }
                        .onSuccess { res ->
                            val cid = res.computer.agentId.ifBlank { ag.id }
                            updated[cid] = res.computer.copy(agentId = cid)
                        }
                }
                _uiState.update { it.copy(agentComputers = updated, offlineMode = false) }
            } finally {
                _uiState.update { it.copy(isRefreshing = false) }
            }
        }
    }

    // --- Interactive Computer & Handoff (In-Chat & Desktop Console) ---

    fun syncCookiesForWebView(webView: android.webkit.WebView) {
        api?.syncCookiesToWebView(webView)
    }

    fun agentComputerViewUrl(agentId: String, preview: Boolean = false): String =
        api?.agentComputerViewUrl(agentId, preview).orEmpty()

    fun serverBrowserViewUrl(agentId: String): String =
        api?.serverBrowserViewUrl(agentId).orEmpty()

    fun hostDesktopViewUrl(agentId: String = "", preview: Boolean = false): String =
        api?.hostDesktopViewUrl(agentId, preview).orEmpty()

    fun updateHostDesktopSettings(
        enabled: Boolean? = null,
        autoOpenLiveBar: Boolean? = null,
        mouseYield: Boolean? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(hostDesktopBusy = true) }
            runCatching { client.updateHostDesktopSettings(enabled = enabled, autoOpenLiveBar = autoOpenLiveBar, mouseYield = mouseYield) }
                .onSuccess { saved ->
                    _uiState.update {
                        it.copy(
                            hostDesktopSettings = saved,
                            hostDesktopStatus = saved.status ?: it.hostDesktopStatus,
                            hostDesktopBusy = false,
                            bannerMessage = when (enabled) {
                                true -> "Computer control enabled."
                                false -> "Computer control turned off."
                                null -> "Computer control updated."
                            },
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(hostDesktopBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun performHostDesktopAction(
        action: String,
        reason: String? = null,
        enabled: Boolean? = null,
        agentId: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(hostDesktopBusy = true) }
            runCatching { client.controlHostDesktop(action = action, reason = reason, enabled = enabled) }
                .onSuccess { res ->
                    _uiState.update { st ->
                        st.copy(
                            hostDesktopStatus = res.status,
                            hostDesktopSettings = st.hostDesktopSettings.copy(
                                active = res.status.active,
                                enabled = res.status.enabled,
                                autoOpenLiveBar = res.status.autoOpenLiveBar,
                                mouseYield = res.status.mouseGuard,
                            ),
                            hostDesktopBusy = false,
                            bannerMessage = when (action) {
                                "pause", "take-control" -> "Laptop agent paused."
                                "resume", "return-control" -> "Resumed laptop agent."
                                "stop" -> "Stopped laptop screen control."
                                "start" -> "Connected to live laptop screen."
                                else -> null
                            },
                        )
                    }
                    if (!agentId.isNullOrBlank()) refreshAgentComputer(agentId)
                    if (action == "resume" || action == "return-control") refreshActiveConversationOnce()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(hostDesktopBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun refreshAgentComputer(agentId: String) {
        val client = api ?: return
        if (agentId.isBlank()) return
        viewModelScope.launch {
            runCatching { client.getAgentComputer(agentId) }
                .onSuccess { res ->
                    val cid = res.computer.agentId.ifBlank { agentId }
                    _uiState.update { st ->
                        st.copy(
                            agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)),
                            hostDesktopStatus = res.computer.hostDesktop ?: st.hostDesktopStatus,
                        )
                    }
                }
        }
    }

    fun refreshAllAgentComputers() {
        val client = api ?: return
        val agents = _uiState.value.teammates
        if (agents.isEmpty()) return
        viewModelScope.launch {
            val updated = LinkedHashMap(_uiState.value.agentComputers)
            var latestHd = _uiState.value.hostDesktopStatus
            for (ag in agents) {
                runCatching { client.getAgentComputer(ag.id) }
                    .onSuccess { res ->
                        val cid = res.computer.agentId.ifBlank { ag.id }
                        updated[cid] = res.computer.copy(agentId = cid)
                        if (res.computer.hostDesktop != null) latestHd = res.computer.hostDesktop
                    }
            }
            _uiState.update { it.copy(agentComputers = updated, hostDesktopStatus = latestHd) }
        }
    }

    fun openInlineComputer(agentId: String) {
        val client = api ?: return
        if (agentId.isBlank()) return
        client.syncCookiesToWebView()
        _uiState.update {
            it.copy(
                inlineComputerAgentId = agentId,
                inlineComputerDismissedKey = null,
            )
        }
        startComputerPolling(agentId)
    }

    fun closeInlineComputer(dismissKey: String? = null) {
        computerPollJob?.cancel()
        _uiState.update {
            it.copy(
                inlineComputerAgentId = null,
                inlineComputerDismissedKey = dismissKey ?: it.inlineComputerDismissedKey,
            )
        }
    }

    private fun startComputerPolling(agentId: String) {
        val client = api ?: return
        computerPollJob?.cancel()
        computerPollJob = viewModelScope.launch {
            var usePolling = false
            var failures = 0
            while (isActive) {
                if (usePolling) {
                    runCatching { client.getAgentComputer(agentId) }
                        .onSuccess { res ->
                            val cid = res.computer.agentId.ifBlank { agentId }
                            _uiState.update { st ->
                                st.copy(
                                    agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)),
                                    hostDesktopStatus = res.computer.hostDesktop ?: st.hostDesktopStatus,
                                )
                            }
                        }
                    val st = _uiState.value.agentComputers[agentId]?.state
                    delay(if (st == "starting") 2_000L else 3_500L)
                    continue
                }
                try {
                    var received = false
                    client.streamAgentComputers().collect { payload ->
                        received = true
                        failures = 0
                        if (payload.computers.isNotEmpty()) {
                            _uiState.update { st ->
                                val mapUpdate = payload.computers
                                    .filter { it.agentId.isNotBlank() }
                                    .associateBy { it.agentId }
                                val hostStatus = payload.computers.firstOrNull { it.hostDesktop != null }?.hostDesktop
                                st.copy(
                                    agentComputers = st.agentComputers + mapUpdate,
                                    hostDesktopStatus = hostStatus ?: st.hostDesktopStatus,
                                )
                            }
                        }
                    }
                    if (received) {
                        failures = 0
                        delay(1_000L)
                    } else {
                        failures += 1
                        delay(minOf(5_000L, 1_000L * failures))
                    }
                } catch (err: CancellationException) {
                    throw err
                } catch (err: Exception) {
                    if (err is GituApiException && (err.code == "APP_LOCKED" || err.statusCode == 401 || err.statusCode == 403)) {
                        handleApiError(err)
                        break
                    }
                    if (err is GituApiException && err.statusCode == 404) {
                        usePolling = true
                        continue
                    }
                    failures += 1
                    delay(minOf(5_000L, 1_000L * failures))
                }
            }
        }
    }

    fun performComputerAction(agentId: String, action: String) {
        val client = api ?: return
        if (agentId.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(computerActionBusy = it.computerActionBusy + agentId) }
            try {
                val res = client.agentComputerAction(agentId, action)
                val cid = res.computer.agentId.ifBlank { agentId }
                client.syncCookiesToWebView()
                _uiState.update { st ->
                    val nextTeammates = res.agent?.let { updatedAgent ->
                        st.teammates.map { if (it.id == updatedAgent.id) updatedAgent else it }
                    } ?: st.teammates
                    val clearedHandoffIds = if (action == "return-control") {
                        val openHandoffIds = st.activeTeamView?.requests.orEmpty()
                            .filter { it.agentId == agentId && it.desktopHandoff && (it.status == "open" || it.status == "pending") }
                            .map { it.id }
                        st.settledRequestIds + openHandoffIds
                    } else {
                        st.settledRequestIds
                    }
                    st.copy(
                        teammates = nextTeammates,
                        agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)),
                        settledRequestIds = clearedHandoffIds,
                        computerActionBusy = st.computerActionBusy - agentId,
                        bannerMessage = when (action) {
                            "take-control" -> "You now have control of the computer."
                            "return-control" -> "Returned control to the teammate."
                            "start" -> "Starting private desktop…"
                            "use-private" -> "Switched to private desktop — starting…"
                            "sleep" -> "Desktop paused and preserved."
                            "stop" -> "Desktop stopped."
                            else -> null
                        },
                    )
                }
                if (action == "start" || action == "use-private") {
                    startComputerPolling(agentId)
                }
                if (action == "return-control") {
                    refreshActiveConversationOnce()
                }
            } catch (err: Exception) {
                _uiState.update { it.copy(computerActionBusy = it.computerActionBusy - agentId) }
                handleApiError(err)
            }
        }
    }

    fun launchComputerApp(agentId: String, app: String) {
        val client = api ?: return
        if (agentId.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(computerActionBusy = it.computerActionBusy + agentId) }
            try {
                val current = _uiState.value.agentComputers[agentId]
                if (app == "browser" && current?.isUserControl != true) {
                    val res = client.agentComputerAction(agentId, "take-control")
                    val cid = res.computer.agentId.ifBlank { agentId }
                    _uiState.update { st ->
                        st.copy(agentComputers = st.agentComputers + (cid to res.computer.copy(agentId = cid)))
                    }
                }
                client.agentComputerInput(
                    agentId,
                    kotlinx.serialization.json.buildJsonObject {
                        put("action", kotlinx.serialization.json.JsonPrimitive("launch"))
                        put("app", kotlinx.serialization.json.JsonPrimitive(app))
                    },
                )
                _uiState.update {
                    it.copy(
                        computerActionBusy = it.computerActionBusy - agentId,
                        bannerMessage = "Opened ${app.replace('_', ' ')} on desktop.",
                    )
                }
            } catch (err: Exception) {
                _uiState.update { it.copy(computerActionBusy = it.computerActionBusy - agentId) }
                handleApiError(err)
            }
        }
    }

    fun performServerBrowserControl(agentId: String, action: String) {
        val client = api ?: return
        if (agentId.isBlank()) return
        viewModelScope.launch {
            runCatching { client.serverBrowserAction(agentId, action) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            bannerMessage = if (action == "take-control") "You have browser control." else "Returned browser control to agent.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    // --- Live Embedded Interactive Surfaces ---

    fun openLiveDesktop(agentId: String, agentName: String) {
        val client = api ?: return
        client.syncCookiesToWebView()
        val teammate = _uiState.value.teammates.firstOrNull { it.id == agentId }
        val comp = _uiState.value.agentComputers[agentId]
        val isHost = comp?.useHostComputer ?: teammate?.useHostComputer ?: false
        val isNativeLaptop = comp?.isNativeLaptop == true ||
            (isHost && (_uiState.value.hostDesktopStatus?.supported == true || _uiState.value.hostDesktopSettings.supported))
        startComputerPolling(agentId)
        _uiState.update {
            it.copy(
                liveSurface = LiveSurfaceRequest(
                    title = when {
                        isNativeLaptop -> "$agentName · My Laptop"
                        isHost -> "$agentName · Live Browser"
                        else -> "$agentName · Live Computer"
                    },
                    subtitle = when {
                        isNativeLaptop -> "Live laptop screen · Touch, pause, or resume"
                        isHost -> "Browse, sign in, or take control"
                        else -> "Touch, drag, type, or handoff control"
                    },
                    url = when {
                        isNativeLaptop -> client.hostDesktopViewUrl(agentId, preview = false)
                        isHost -> client.serverBrowserViewUrl(agentId)
                        else -> client.agentComputerViewUrl(agentId, preview = false)
                    },
                    computerAgentId = agentId,
                    isServerBrowser = isHost && !isNativeLaptop,
                ),
            )
        }
    }

    fun openArtifactPreview(artifactId: String, artifactName: String) {
        val client = api ?: return
        client.syncCookiesToWebView()
        _uiState.update {
            it.copy(
                liveSurface = LiveSurfaceRequest(
                    title = artifactName.ifBlank { "Artifact preview" },
                    subtitle = "Safe document preview",
                    url = "${client.baseUrl}/api/cowork/artifacts/${GituApiClient.encodeQuery(artifactId)}/preview",
                ),
            )
        }
    }

    fun openServerBrowser() {
        val client = api ?: return
        client.syncCookiesToWebView()
        _uiState.update {
            it.copy(
                liveSurface = LiveSurfaceRequest(
                    title = "Agent Browser",
                    subtitle = "Live Chromium session",
                    url = client.serverBrowserViewUrl("workspace"),
                    isServerBrowser = true,
                ),
            )
        }
    }

    fun openFullWebWorkspace(subtitle: String = "Voice calls, widgets, and full workspace") {
        val client = api ?: return
        client.syncCookiesToWebView()
        _uiState.update {
            it.copy(
                liveSurface = LiveSurfaceRequest(
                    title = "Agent Gitu Workspace",
                    subtitle = subtitle,
                    url = client.baseUrl,
                ),
            )
        }
    }

    fun closeLiveSurface() {
        if (_uiState.value.inlineComputerAgentId == null) {
            computerPollJob?.cancel()
        }
        _uiState.update { it.copy(liveSurface = null) }
    }

    // --- Native LiveKit Voice Calling ---

    fun startCoworkVoiceCall(
        conversationId: String? = null,
        threadId: String? = null,
        agentId: String? = null,
    ) {
        val client = api ?: return
        val state = _uiState.value
        val targetAgent = when {
            !agentId.isNullOrBlank() -> state.teammates.firstOrNull { it.id == agentId }
            !conversationId.isNullOrBlank() -> {
                val conv = state.conversations.firstOrNull { it.id == conversationId }
                conv?.memberIds?.firstNotNullOfOrNull { mid -> state.teammates.firstOrNull { it.id == mid } }
                    ?: state.teammates.firstOrNull { it.chiefOfStaff }
                    ?: state.teammates.firstOrNull()
            }
            else -> state.teammates.firstOrNull { it.chiefOfStaff } ?: state.teammates.firstOrNull()
        }

        val resolvedConversationId = conversationId
            ?: state.selectedConversationId?.takeIf { agentId == null }
            ?: targetAgent?.let { ag ->
                state.conversations.firstOrNull { it.kind == "dm" && it.memberIds.contains(ag.id) }?.id
            }
            ?: state.conversations.firstOrNull()?.id

        if (resolvedConversationId.isNullOrBlank()) {
            // Create a DM with Chief/teammate first, then dial immediately
            val agent = targetAgent
            if (agent == null) {
                _uiState.update { it.copy(errorMessage = "Create a teammate first to start a voice call.") }
                return
            }
            viewModelScope.launch {
                runCatching { client.createConversation(listOf(agent.id), agent.name, null) }
                    .onSuccess { conv ->
                        refreshCowork()
                        requestStartVoiceCall(
                            VoiceCallTarget(
                                kind = "cowork",
                                conversationId = conv.id,
                                threadId = null,
                                agentId = agent.id,
                                displayName = agent.name.ifBlank { "Chief" },
                                avatarShape = agent.avatar.shape,
                                avatarColor = agent.avatar.color,
                            ),
                        )
                    }
                    .onFailure { handleApiError(it) }
            }
            return
        }

        val convTitle = state.conversations.firstOrNull { it.id == resolvedConversationId }?.title
        requestStartVoiceCall(
            VoiceCallTarget(
                kind = "cowork",
                conversationId = resolvedConversationId,
                threadId = threadId?.takeIf { it.isNotBlank() && it != "main" },
                agentId = targetAgent?.id ?: agentId,
                displayName = targetAgent?.name?.ifBlank { convTitle } ?: convTitle ?: "Chief",
                avatarShape = targetAgent?.avatar?.shape,
                avatarColor = targetAgent?.avatar?.color,
            ),
        )
    }

    fun startCodingVoiceCall() {
        val state = _uiState.value
        val coder = state.teammates.firstOrNull { it.name.contains("coder", ignoreCase = true) }
            ?: state.teammates.firstOrNull { it.chiefOfStaff }
            ?: state.teammates.firstOrNull()
        val projectName = state.projects.firstOrNull { it.path == state.selectedProjectPath }?.name
        requestStartVoiceCall(
            VoiceCallTarget(
                kind = "main",
                runId = state.selectedRunId,
                provider = state.modelsCatalog.effectiveProvider,
                model = state.modelsCatalog.effectiveModel,
                projectPath = state.selectedProjectPath.takeIf { it.isNotBlank() },
                displayName = projectName?.let { "${coder?.name ?: "Coder"} · $it" } ?: coder?.name ?: "Coding Agent",
                avatarShape = coder?.avatar?.shape ?: "box",
                avatarColor = coder?.avatar?.color ?: "#2563EB",
            ),
        )
    }

    private fun requestStartVoiceCall(target: VoiceCallTarget) {
        val client = api ?: return
        val hasMic = ContextCompat.checkSelfPermission(
            getApplication(),
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (hasMic) {
            voiceManager.startCall(client, target)
        } else {
            _pendingMicPermissionTarget.value = target
        }
    }

    fun onMicPermissionResult(granted: Boolean) {
        val target = _pendingMicPermissionTarget.value
        _pendingMicPermissionTarget.value = null
        if (!granted) {
            _uiState.update { it.copy(errorMessage = "Allow microphone access to start a LiveKit voice call.") }
            return
        }
        val client = api ?: return
        if (target != null) {
            voiceManager.startCall(client, target)
        }
    }

    fun toggleVoiceMute() = voiceManager.toggleMute()
    fun toggleVoiceSpeaker() = voiceManager.toggleSpeaker()
    fun setVoiceMinimized(minimized: Boolean) = voiceManager.setMinimized(minimized)
    fun endVoiceCall() = voiceManager.endCall()
    fun retryVoiceCall() = voiceManager.retryLastCall()
    fun dismissLiveKitSetup() = voiceManager.dismissSetup()
    fun openLiveKitByokSetup() = voiceManager.openByokSetup()

    fun saveLiveKitConfig(url: String, apiKey: String, apiSecret: String) {
        val client = api ?: return
        voiceManager.saveLiveKitConfig(client, url, apiKey, apiSecret)
    }

    // --- Desktop Parity Actions: Projects, Run Folders, Git Diff ---

    fun loadBrowseDirectory(path: String = "") {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(browseLoading = true) }
            runCatching { client.browseDirectory(path) }
                .onSuccess { res -> _uiState.update { it.copy(browseState = res, browseLoading = false) } }
                .onFailure { err ->
                    _uiState.update { it.copy(browseLoading = false) }
                    handleApiError(err)
                }
        }
    }

    fun registerLocalProjectFolder(path: String, name: String? = null) {
        val client = api ?: return
        if (path.isBlank()) return
        viewModelScope.launch {
            runCatching { client.registerProjectFolder(path.trim(), name?.trim()?.takeIf { it.isNotBlank() }) }
                .onSuccess { created ->
                    runPollJob?.cancel()
                    _uiState.update {
                        it.copy(
                            selectedProjectPath = created.path.ifBlank { it.selectedProjectPath },
                            selectedRunId = null,
                            activeRun = null,
                            activeRunEvents = emptyList(),
                            activeRunFrames = emptyList(),
                            activeRunCursor = -1,
                            activeRunFrameCursor = -1,
                            activeCheckpoints = emptyList(),
                            fileListing = null,
                            bannerMessage = "Added local folder \"${created.name}\".",
                        )
                    }
                    refreshAgentWorkspace()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteProject(project: Project, deleteFiles: Boolean = false) {
        val client = api ?: return
        val effectiveDeleteFiles = !project.external && deleteFiles
        viewModelScope.launch {
            runCatching { client.deleteProject(project.path, project.name, effectiveDeleteFiles) }
                .onSuccess {
                    _uiState.update { state ->
                        val remaining = state.projects.filterNot { it.path.equals(project.path, ignoreCase = true) }
                        val nextPath = if (state.selectedProjectPath.equals(project.path, ignoreCase = true)) {
                            remaining.firstOrNull()?.path.orEmpty()
                        } else state.selectedProjectPath
                        state.copy(
                            projects = remaining,
                            selectedProjectPath = nextPath,
                            selectedRunId = if (nextPath != state.selectedProjectPath) null else state.selectedRunId,
                            activeRun = if (nextPath != state.selectedProjectPath) null else state.activeRun,
                            bannerMessage = if (project.external || !effectiveDeleteFiles) {
                                "Removed \"${project.name}\" from projects (files on disk kept)."
                            } else {
                                "Deleted \"${project.name}\" and its files."
                            },
                        )
                    }
                    refreshAgentWorkspace()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun addRunFolder(runId: String, path: String) {
        val client = api ?: return
        if (path.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addRunFolder(runId, path.trim()) }
                .onSuccess { res ->
                    _uiState.update { state ->
                        val updatedRun = state.activeRun?.takeIf { it.runId == runId }?.copy(
                            taggedFolders = res.folders,
                            writableFolders = res.writableFolders,
                        ) ?: state.activeRun
                        state.copy(activeRun = updatedRun, bannerMessage = "Folder attached to run.")
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun setRunFolderWritable(runId: String, path: String, writable: Boolean) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.setRunFolderWritable(runId, path, writable) }
                .onSuccess { res ->
                    _uiState.update { state ->
                        val updatedRun = state.activeRun?.takeIf { it.runId == runId }?.copy(
                            taggedFolders = res.folders,
                            writableFolders = res.writableFolders,
                        ) ?: state.activeRun
                        state.copy(
                            activeRun = updatedRun,
                            bannerMessage = if (writable) "Folder set to writable." else "Folder set to read-only.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun removeRunFolder(runId: String, path: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.removeRunFolder(runId, path) }
                .onSuccess { res ->
                    _uiState.update { state ->
                        val updatedRun = state.activeRun?.takeIf { it.runId == runId }?.copy(
                            taggedFolders = res.folders,
                            writableFolders = res.writableFolders,
                        ) ?: state.activeRun
                        state.copy(activeRun = updatedRun, bannerMessage = "Removed folder from run.")
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun openGitFileDiff(projectPath: String, filePath: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.gitDiff(projectPath, filePath) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            fileDiffTitle = filePath,
                            fileDiffText = res.diff.ifBlank { "(No diff available for $filePath)" },
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun closeGitFileDiff() {
        _uiState.update { it.copy(fileDiffTitle = null, fileDiffText = "") }
    }

    // --- Desktop Parity Actions: Spaces, Cowork Tools, Memory ---

    fun switchSpace(spaceId: String) {
        val client = api ?: return
        viewModelScope.launch {
            teamPollJob?.cancel()
            runCatching { client.activateSpace(spaceId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            activeSpace = res.space ?: it.activeSpace,
                            spaces = res.spaces.ifEmpty { it.spaces },
                            selectedConversationId = null,
                            activeTeamView = null,
                            selectedProfileAgentId = null,
                            bannerMessage = "Switched space to ${res.space?.name ?: "selected space"}.",
                        )
                    }
                    refreshCowork()
                    refreshAgentWorkspace()
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun createSpace(name: String, copyAgentIds: List<String> = emptyList()) {
        val client = api ?: return
        if (name.isBlank()) return
        viewModelScope.launch {
            teamPollJob?.cancel()
            runCatching { client.createSpace(name.trim(), copyAgentIds) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            activeSpace = res.space ?: it.activeSpace,
                            spaces = res.spaces.ifEmpty { it.spaces },
                            selectedConversationId = null,
                            activeTeamView = null,
                            selectedProfileAgentId = null,
                            bannerMessage = "Created space \"${res.space?.name ?: name.trim()}\".",
                        )
                    }
                    refreshCowork()
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun renameSpace(id: String, name: String) {
        val client = api ?: return
        if (name.isBlank()) return
        viewModelScope.launch {
            runCatching { client.renameSpace(id, name.trim()) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            activeSpace = res.space?.takeIf { s -> s.id == it.activeSpace?.id } ?: it.activeSpace,
                            spaces = res.spaces.ifEmpty { it.spaces },
                            bannerMessage = "Space renamed.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteSpace(id: String) {
        val client = api ?: return
        viewModelScope.launch {
            teamPollJob?.cancel()
            runCatching { client.deleteSpace(id) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            spaces = res.spaces,
                            activeSpace = res.spaces.firstOrNull { s -> s.id == res.activeSpaceId } ?: it.activeSpace,
                            selectedConversationId = null,
                            activeTeamView = null,
                            bannerMessage = "Space deleted.",
                        )
                    }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteAllTeammates() {
        val client = api ?: return
        viewModelScope.launch {
            teamPollJob?.cancel()
            runCatching { client.deleteAllTeammates() }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            teammates = emptyList(),
                            conversations = emptyList(),
                            selectedConversationId = null,
                            activeTeamView = null,
                            selectedProfileAgentId = null,
                            bannerMessage = "All teammates deleted.",
                        )
                    }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun refinePrompt(text: String, kind: String = "chat", onResult: (String) -> Unit) {
        val client = api ?: return
        if (text.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(refiningPrompt = true) }
            runCatching { client.refinePrompt(text, kind) }
                .onSuccess { refined ->
                    _uiState.update { it.copy(refiningPrompt = false) }
                    if (refined.isNotBlank()) onResult(refined)
                }
                .onFailure { err ->
                    _uiState.update { it.copy(refiningPrompt = false) }
                    handleApiError(err)
                }
        }
    }

    fun loadAgentMemory(agentId: String, query: String = "") {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(agentMemoryLoading = true) }
            runCatching { client.listAgentMemory(agentId, query) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            selectedAgentMemories = res.entries,
                            agentMemoryCounts = it.agentMemoryCounts + (agentId to res.count),
                            agentMemoryLoading = false,
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(agentMemoryLoading = false) }
                    handleApiError(err)
                }
        }
    }

    fun loadAgentMemoryDetail(agentId: String, memoryId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.getAgentMemoryDetail(agentId, memoryId) }
                .onSuccess { detail -> _uiState.update { it.copy(selectedMemoryDetail = detail) } }
                .onFailure { handleApiError(it) }
        }
    }

    fun clearSelectedMemoryDetail() {
        _uiState.update { it.copy(selectedMemoryDetail = null) }
    }

    fun updateAgentMemory(agentId: String, memoryId: String, claim: String, expectedUpdatedAt: String?) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.updateAgentMemory(agentId, memoryId, claim, expectedUpdatedAt) }
                .onSuccess {
                    _uiState.update { it.copy(selectedMemoryDetail = null, bannerMessage = "Memory updated.") }
                    loadAgentMemory(agentId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun archiveAgentMemory(agentId: String, memoryId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteAgentMemory(agentId, memoryId) }
                .onSuccess {
                    _uiState.update { it.copy(selectedMemoryDetail = null, bannerMessage = "Memory archived.") }
                    loadAgentMemory(agentId)
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun clearAgentMemory(agentId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.clearAgentMemory(agentId) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            selectedAgentMemories = emptyList(),
                            selectedMemoryDetail = null,
                            agentMemoryCounts = it.agentMemoryCounts + (agentId to 0),
                            bannerMessage = "All private memories cleared.",
                        )
                    }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteConversation(conversationId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteConversation(conversationId) }
                .onSuccess {
                    if (_uiState.value.selectedConversationId == conversationId) teamPollJob?.cancel()
                    _uiState.update { st ->
                        val wasSelected = st.selectedConversationId == conversationId
                        st.copy(
                            conversations = st.conversations.filterNot { it.id == conversationId },
                            selectedConversationId = if (wasSelected) null else st.selectedConversationId,
                            activeTeamView = if (wasSelected) null else st.activeTeamView,
                            bannerMessage = "Conversation deleted.",
                        )
                    }
                    refreshCowork()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteTeamThread(conversationId: String, threadId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteTeamThread(conversationId, threadId) }
                .onSuccess {
                    if (_uiState.value.selectedThreadId == threadId) {
                        openConversation(conversationId, "main")
                    } else {
                        refreshActiveConversationOnce()
                    }
                    _uiState.update { it.copy(bannerMessage = "Topic deleted.") }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun searchCowork(query: String) {
        val client = api ?: return
        if (query.isBlank()) {
            _uiState.update { it.copy(coworkSearchHits = emptyList(), coworkSearching = false) }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(coworkSearching = true) }
            runCatching { client.searchCowork(query.trim()) }
                .onSuccess { res -> _uiState.update { it.copy(coworkSearchHits = res.hits, coworkSearching = false) } }
                .onFailure { err ->
                    _uiState.update { it.copy(coworkSearching = false) }
                    handleApiError(err)
                }
        }
    }

    fun createMission(
        conversationId: String,
        goal: String,
        agentId: String? = null,
        criteria: List<String> = emptyList(),
        maxTurns: Int = 12,
        budgetUsd: Double? = null,
    ) {
        val client = api ?: return
        if (goal.isBlank()) return
        viewModelScope.launch {
            runCatching { client.createMission(conversationId, goal, agentId, criteria, maxTurns, budgetUsd) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Autonomous mission started.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun pauseMission(missionId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.pauseMission(missionId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Mission paused.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun resumeMission(missionId: String, guidance: String? = null) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.resumeMission(missionId, guidance) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Mission resuming.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun raiseMissionBudget(missionId: String, newBudgetUsd: Double) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.raiseMissionBudget(missionId, newBudgetUsd) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Mission budget raised.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun cancelMission(missionId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.cancelMission(missionId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Mission cancelled.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun toggleWidgetChecklist(widgetId: String, index: Int, done: Boolean) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.toggleWidgetChecklistItem(widgetId, index, done) }
                .onSuccess { refreshActiveConversationOnce() }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteWidget(widgetId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteWidget(widgetId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Widget removed.") }
                    refreshActiveConversationOnce()
                }
                .onFailure { handleApiError(it) }
        }
    }

    suspend fun widgetAppHtml(widgetId: String): String? =
        api?.let { client -> runCatching { client.widgetAppHtml(widgetId) }.getOrNull() }

    suspend fun widgetRuntime(
        widgetId: String,
        op: String,
        state: JsonElement? = null,
        name: String? = null,
        params: JsonObject? = null,
    ): JsonObject? = api?.let { client ->
        runCatching { client.widgetRuntime(widgetId, op, state, name, params) }.getOrNull()
    }

    /** Stage a widget action prompt in the composer instead of sending it silently. */
    fun stageWidgetAction(prompt: String) {
        if (prompt.isBlank()) return
        _uiState.update { it.copy(composerPrefill = prompt) }
    }

    fun clearComposerPrefill() {
        _uiState.update { it.copy(composerPrefill = null) }
    }

    fun openCodingRunFromCowork(runId: String) {
        _uiState.update { it.copy(activeTab = MainTab.CODING, showFilesExplorer = false) }
        refreshAgentWorkspace()
        openRun(runId)
    }

    // --- Desktop Parity Actions: Local PC Link, Host Desktop, Settings ---

    fun openLocalLinkSettings() {
        _uiState.update {
            it.copy(
                activeTab = MainTab.SETTINGS,
                showFilesExplorer = false,
                showConnectionsScreen = false,
                showSchedulesScreen = false,
                showVaultScreen = false,
                showOffersScreen = false,
                settingsFocusSection = "local_link",
            )
        }
        refreshSettings()
    }

    fun clearSettingsFocusSection() {
        _uiState.update { it.copy(settingsFocusSection = null) }
    }

    fun generateLocalLinkPairCode() {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(localLinkBusy = true) }
            runCatching { client.createLocalLinkPairCode() }
                .onSuccess { code ->
                    _uiState.update {
                        it.copy(
                            localLinkPairCode = code,
                            localLinkBusy = false,
                            bannerMessage = if (code.ok) "Pair code generated." else (code.error ?: "Could not generate pair code."),
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(localLinkBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun testLocalLinkPeer(peerId: String?) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(localLinkBusy = true) }
            runCatching { client.testLocalLinkPeer(peerId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            localLinkBusy = false,
                            bannerMessage = if (res.ok) (res.output ?: "Local PC link healthy.") else (res.error ?: "Local PC ping failed."),
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(localLinkBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun revokeLocalLinkPeer(peerId: String) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(localLinkBusy = true) }
            runCatching { client.revokeLocalLinkPeer(peerId) }
                .onSuccess {
                    _uiState.update { it.copy(localLinkBusy = false, bannerMessage = "Local PC access revoked.") }
                    refreshSettings()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(localLinkBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun updateLocalLinkPeerPolicy(
        peerId: String,
        allowReadFiles: Boolean? = null,
        allowWrites: Boolean? = null,
        allowCommands: Boolean? = null,
        allowOpenUrl: Boolean? = null,
        allowScreenControl: Boolean? = null,
        allowAgentChat: Boolean? = null,
        addFolder: String? = null,
    ) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(localLinkBusy = true) }
            runCatching {
                client.updateLocalLinkPeerPolicy(
                    peerId = peerId,
                    allowReadFiles = allowReadFiles,
                    allowWrites = allowWrites,
                    allowCommands = allowCommands,
                    allowOpenUrl = allowOpenUrl,
                    allowScreenControl = allowScreenControl,
                    allowAgentChat = allowAgentChat,
                    addFolder = addFolder,
                )
            }
                .onSuccess {
                    _uiState.update { it.copy(localLinkBusy = false, bannerMessage = "Local PC permissions updated.") }
                    refreshSettings()
                }
                .onFailure { err ->
                    _uiState.update { it.copy(localLinkBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun refreshHostDesktopWindows() {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.listHostDesktopWindows() }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            hostDesktopWindows = res.windows,
                            hostDesktopStatus = res.status ?: it.hostDesktopStatus,
                        )
                    }
                }
        }
    }

    fun setHostDesktopScope(scopeMode: String, hwnd: Long? = null) {
        val client = api ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(hostDesktopBusy = true) }
            runCatching { client.setHostDesktopScope(scopeMode, hwnd) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            hostDesktopStatus = res.status,
                            hostDesktopBusy = false,
                            bannerMessage = if (scopeMode == "window") "Scoped desktop control to selected window." else "Scoped desktop control to full screen.",
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(hostDesktopBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun toggleTeacherMode(agentId: String, cancel: Boolean = false) {
        val client = api ?: return
        val currentlyRecording = _uiState.value.teachingAgentId == agentId
        val action = when {
            currentlyRecording && cancel -> "teach-cancel"
            currentlyRecording -> "teach-stop"
            else -> "teach-start"
        }
        viewModelScope.launch {
            runCatching { client.agentComputerAction(agentId, action) }
                .onSuccess { res ->
                    val nextId = if (action == "teach-start") agentId else null
                    _uiState.update { state ->
                        val cid = res.computer.agentId.ifBlank { agentId }
                        state.copy(
                            teachingAgentId = nextId,
                            agentComputers = state.agentComputers + (cid to res.computer.copy(agentId = cid)),
                            bannerMessage = when (action) {
                                "teach-start" -> "Teacher Mode recording started. Demonstrate on the screen, then stop to learn a skill."
                                "teach-cancel" -> "Teacher Mode cancelled."
                                else -> "Teacher Mode saved demonstration."
                            },
                        )
                    }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun talkHostDesktop(text: String, agentId: String? = null, conversationId: String? = null) {
        val client = api ?: return
        if (text.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(hostDesktopBusy = true) }
            runCatching { client.talkHostDesktop(text.trim(), agentId, conversationId) }
                .onSuccess { res ->
                    _uiState.update {
                        it.copy(
                            hostDesktopStatus = res.status ?: it.hostDesktopStatus,
                            hostDesktopBusy = false,
                            bannerMessage = res.reply.ifBlank { res.error ?: "Sent to laptop agent." }.take(180),
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update { it.copy(hostDesktopBusy = false) }
                    handleApiError(err)
                }
        }
    }

    fun openPikRouterTopup(onUrl: (String) -> Unit) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.getPikRouterTopupUrl(_uiState.value.serverUrl) }
                .onSuccess { res ->
                    val url = res.url?.takeIf { it.isNotBlank() }
                    if (url != null) onUrl(url) else _uiState.update { it.copy(errorMessage = "Top-up URL unavailable. Sign in to PikRouter first.") }
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun addChiefAnswerRule(pattern: String, answer: String) {
        val client = api ?: return
        if (pattern.isBlank() || answer.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addChiefAnswerRule(pattern, answer) }
                .onSuccess { res -> _uiState.update { it.copy(chiefSettings = res, bannerMessage = "Standing answer rule saved.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteChiefAnswerRule(ruleId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteChiefAnswerRule(ruleId) }
                .onSuccess { res -> _uiState.update { it.copy(chiefSettings = res, bannerMessage = "Answer rule removed.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun addChiefCommandRule(prefix: String) {
        val client = api ?: return
        if (prefix.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addChiefCommandRule(prefix) }
                .onSuccess { res -> _uiState.update { it.copy(chiefSettings = res, bannerMessage = "Command rule saved.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteChiefCommandRule(ruleId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteChiefCommandRule(ruleId) }
                .onSuccess { res -> _uiState.update { it.copy(chiefSettings = res, bannerMessage = "Command rule removed.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun revokeChiefDecision(decisionId: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.revokeChiefDecision(decisionId) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Chief decision revoked.") }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun setCoworkLearningMode(mode: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.setCoworkLearningMode(mode) }
                .onSuccess { res -> _uiState.update { it.copy(coworkLearning = res, bannerMessage = "Cowork learning set to ${res.mode}.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun resolvePendingSkill(id: String, approve: Boolean) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.resolvePendingSkill(id, approve) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            pendingSkills = it.pendingSkills.filterNot { item -> item.id == id },
                            bannerMessage = if (approve) "Skill approved and installed." else "Pending skill rejected.",
                        )
                    }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun saveTeamProfile(name: String, about: String, preferences: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.saveTeamProfile(name, about, preferences) }
                .onSuccess { saved -> _uiState.update { it.copy(teamProfile = saved, bannerMessage = "Team profile saved.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun saveSkill(name: String, description: String, instructions: String, global: Boolean = false, editingName: String? = null) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.saveSkill(name, description, instructions, global, editingName) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Skill saved.") }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteSkill(name: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteSkill(name) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "Skill deleted.") }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    fun addMcpServer(name: String, command: String, args: List<String>, global: Boolean = true) {
        val client = api ?: return
        if (name.isBlank() || command.isBlank()) return
        viewModelScope.launch {
            runCatching { client.addMcpServer(name, command, args, global) }
                .onSuccess { res -> _uiState.update { it.copy(mcpServers = res, bannerMessage = "MCP server added.") } }
                .onFailure { handleApiError(it) }
        }
    }

    fun deleteMcpServer(name: String) {
        val client = api ?: return
        viewModelScope.launch {
            runCatching { client.deleteMcpServer(name) }
                .onSuccess {
                    _uiState.update { it.copy(bannerMessage = "MCP server removed.") }
                    refreshSettings()
                }
                .onFailure { handleApiError(it) }
        }
    }

    private fun refreshActiveConversationOnce() {
        val client = api ?: return
        val convId = _uiState.value.selectedConversationId ?: return
        val threadId = _uiState.value.selectedThreadId
        viewModelScope.launch {
            runCatching { client.teamChat(convId, threadId) }
                .onSuccess { view ->
                    val bounded = boundTeamView(view)
                    if (_uiState.value.selectedConversationId == convId) {
                        _uiState.update { it.copy(activeTeamView = bounded) }
                    }
                }
        }
    }

    private fun handleApiError(err: Throwable) {
        if (err is GituApiException && err.code == "APP_LOCKED") {
            disconnect()
        }
        _uiState.update {
            it.copy(errorMessage = err.message ?: "Request failed.")
        }
    }

    private fun stopAllPolling() {
        runPollJob?.cancel()
        teamPollJob?.cancel()
        hubPollJob?.cancel()
        hubPollJob = null
        inboxPollJob?.cancel()
        computerPollJob?.cancel()
    }

    override fun onCleared() {
        voiceManager.endCall()
        stopAllPolling()
        super.onCleared()
    }

    companion object {
        const val MAX_TEAM_VIEW_MESSAGES = 300
        const val MAX_TEAM_VIEW_REQUESTS = 100
        const val MAX_TEAM_VIEW_ARTIFACTS = 300

        /**
         * Keeps a long chat light on memory and safe for list keys:
         * one row per message id (newest revision wins) and only the newest rows.
         */
        fun boundTeamView(
            view: TeamView,
            maxMessages: Int = MAX_TEAM_VIEW_MESSAGES,
            maxRequests: Int = MAX_TEAM_VIEW_REQUESTS,
            maxArtifacts: Int = MAX_TEAM_VIEW_ARTIFACTS,
        ): TeamView {
            fun <T> dedupe(items: List<T>, key: (T) -> String): List<T> {
                val out = LinkedHashMap<String, T>()
                items.forEachIndexed { index, item ->
                    val k = key(item).ifBlank { "index_$index" }
                    val old = out[k] as? TeamMessage
                    if (old == null || item !is TeamMessage || item.revision >= old.revision) {
                        out[k] = item
                    }
                }
                return out.values.toList()
            }
            // Voice turns live only in the phone-call transcript card; agent work
            // results and the finished call card remain visible in chat.
            val messages = dedupe(view.messages.filterNot { it.isVoiceOnly }) { m ->
                m.id.ifBlank { "seq_${m.seq}_ts_${m.ts}_rev_${m.revision}" }
            }.takeLast(maxMessages.coerceAtLeast(1))
            val requests = dedupe(view.requests) { it.id }.takeLast(maxRequests.coerceAtLeast(1))
            val artifacts = dedupe(view.artifacts) { it.id }.takeLast(maxArtifacts.coerceAtLeast(1))
            val threads = dedupe(view.threads) { it.id }
            return view.copy(
                messages = messages,
                requests = requests,
                artifacts = artifacts,
                threads = threads,
            )
        }

        /**
         * Merges an incremental Cowork conversation SSE frame into the current
         * [TeamView], handling both compact `progressOnly` updates and full
         * incremental message appends/edits/deletions.
         */
        fun mergeTeamStreamFrame(previous: TeamView?, frame: TeamStreamFrame): TeamView {
            if (frame.progressOnly && previous != null) {
                return previous.copy(
                    busy = frame.busy,
                    working = frame.working,
                    queued = frame.queued,
                    progresses = frame.progresses,
                )
            }
            val removed = frame.removedMessageIds.toHashSet()
            val byId = LinkedHashMap<String, TeamMessage>()
            fun putMessage(m: TeamMessage) {
                val key = m.id.ifBlank { "seq_${m.seq}_ts_${m.ts}_rev_${m.revision}" }
                if (m.id.isNotBlank() && m.id in removed) return
                val existing = byId[key]
                if (existing == null || m.revision >= existing.revision) {
                    byId[key] = m
                }
            }
            previous?.messages.orEmpty().forEach(::putMessage)
            frame.messageUpdates.forEach(::putMessage)
            frame.messages.forEach(::putMessage)
            val mergedMessages = byId.values.sortedWith(compareBy<TeamMessage> { it.seq }.thenBy { it.ts })
            return boundTeamView(
                TeamView(
                    messages = mergedMessages,
                    threads = frame.threads,
                    threadId = frame.threadId,
                    folders = frame.folders,
                    widgets = frame.widgets,
                    busy = frame.busy,
                    working = frame.working,
                    queued = frame.queued,
                    progresses = frame.progresses,
                    workHistory = frame.workHistory,
                    codingTasks = frame.codingTasks,
                    subAgents = frame.subAgents,
                    requests = frame.requests,
                    missions = frame.missions,
                    artifacts = frame.artifacts,
                    space = frame.space ?: previous?.space,
                    spaces = frame.spaces.ifEmpty { previous?.spaces.orEmpty() },
                    deleted = frame.deleted,
                ),
            )
        }

        fun mergeRunEvents(previous: List<RunEvent>, incoming: List<RunEvent>): List<RunEvent> {
            if (incoming.isEmpty()) return previous
            val map = LinkedHashMap<Int, RunEvent>(previous.size + incoming.size)
            for (ev in previous) map[ev.i] = ev
            for (ev in incoming) map[ev.i] = ev
            return map.values.sortedBy { it.i }.takeLast(2000)
        }

        /**
         * Typed frames have no row cursor, so they merge on their content key:
         * a stale cursor can resend frames, but a frame never duplicates.
         */
        fun mergeRunFrames(previous: List<RunFrame>, incoming: List<RunFrame>): List<RunFrame> {
            if (incoming.isEmpty()) return previous
            val seen = HashSet<String>(previous.size + incoming.size)
            val out = ArrayList<RunFrame>(previous.size + incoming.size)
            for (frame in previous) if (seen.add(frame.frameKey)) out.add(frame)
            for (frame in incoming) if (seen.add(frame.frameKey)) out.add(frame)
            return out.takeLast(1000)
        }

        /**
         * Legacy workspaces can hold more than one single-member DM for the same
         * teammate with the same default title. Keep one entry per distinct
         * (memberIds, title) pair, preserving explicitly named sessions.
         */
        fun dedupeDirectConversations(conversations: List<TeamConversation>): List<TeamConversation> =
            conversations.filter { conversation ->
                if (conversation.kind != "dm" || conversation.memberIds.size != 1) {
                    true
                } else {
                    val normalizedTitle = conversation.title.trim()
                    conversations.none { other ->
                        other.id != conversation.id &&
                            other.kind == "dm" &&
                            other.memberIds == conversation.memberIds &&
                            other.title.trim().equals(normalizedTitle, ignoreCase = true) &&
                            (
                                other.updatedAt > conversation.updatedAt ||
                                    (other.updatedAt == conversation.updatedAt && other.id > conversation.id)
                                )
                    }
                }
            }

        /**
         * Builds the thread pill list starting with `#main` followed by unique server
         * threads deduplicated by trimmed `id` (preserving real threads even if titled "main").
         */
        fun uniqueConversationThreads(threads: List<TeamThread>): List<TeamThread> {
            val out = mutableListOf(TeamThread(id = "main", title = "main"))
            val seenIds = mutableSetOf("main")
            for (t in threads) {
                val cleanId = t.id.trim()
                if (cleanId.isNotBlank() && seenIds.add(cleanId)) {
                    val cleanTitle = t.title.trim().ifBlank { cleanId }
                    out.add(t.copy(id = cleanId, title = cleanTitle))
                }
            }
            return out
        }

        /**
         * Resolves the title when creating a new Cowork session. Explicit titles are kept;
         * if creating a subsequent untitled single-member DM for a teammate who already has
         * one, assigns a distinct `"<Agent> · Session N"` title so it stays distinguishable.
         */
        fun resolveNewSessionTitle(
            memberIds: List<String>,
            rawTitle: String?,
            teammates: List<Teammate>,
            existingConversations: List<TeamConversation>,
        ): String? {
            val trimmed = rawTitle?.trim()
            if (!trimmed.isNullOrBlank()) return trimmed
            if (memberIds.size != 1) return null
            val targetId = memberIds.first()
            val existingDms = existingConversations.filter {
                it.kind == "dm" && it.memberIds == listOf(targetId)
            }
            if (existingDms.isEmpty()) return null
            val agentName = teammates.firstOrNull { it.id == targetId }?.name?.trim()?.ifBlank { "Session" } ?: "Session"
            var index = existingDms.size + 1
            while (true) {
                val candidate = "$agentName · Session $index"
                if (existingDms.none { it.title.trim().equals(candidate, ignoreCase = true) }) {
                    return candidate
                }
                index++
            }
        }

        fun extractReasoningText(events: List<RunEvent>): String {
            val parts = mutableListOf<String>()
            for (ev in events) {
                val type = ev.typed?.get("type")?.jsonPrimitive?.contentOrNull
                if (type == "reasoning" || type == "thought_summary") {
                    val raw = ev.typed["text"]?.jsonPrimitive?.contentOrNull ?: ev.text
                    val cleaned = dev.agentgitu.mobile.ui.screens.sanitizeVisibleReasoning(raw)
                    if (cleaned.isNotEmpty()) {
                        val prev = parts.lastOrNull()
                        if (prev != null && (cleaned == prev || cleaned.startsWith(prev))) {
                            parts[parts.lastIndex] = cleaned
                        } else {
                            parts.add(cleaned)
                        }
                    }
                }
            }
            return parts.joinToString("\n").takeLast(24_000)
        }
    }
}
