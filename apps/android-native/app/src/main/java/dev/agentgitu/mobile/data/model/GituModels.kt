package dev.agentgitu.mobile.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement

// --- Auth & Server Status ---

@Serializable
data class HealthStatus(
    val status: String = "ok",
    val uptime: Double? = null,
)

@Serializable
data class AuthStatus(
    val required: Boolean = false,
    val configured: Boolean = false,
    val requiresEmail: Boolean = false,
    val authenticated: Boolean = false,
)

@Serializable
data class MobileStatus(
    val app: String = "",
    val mobileProtocol: Int = 0,
    val version: String? = null,
)

@Serializable
data class ErrorPayload(
    val error: String? = null,
    val code: String? = null,
)

// --- Projects, Workspace & Files ---

@Serializable
data class ProjectInfo(
    val name: String = "",
    val repoRoot: String = "",
)

@Serializable
data class HomeInfo(
    val workspace: String = "",
    val projectsPath: String = "",
    val autonomy: AutonomySettings? = null,
)

@Serializable
data class AutonomySettings(
    val persistent: Boolean = true,
    val maxCostUsd: Double? = null,
)

@Serializable
data class BrowseResponse(
    val path: String = "",
    val parent: String = "",
    val dirs: List<String> = emptyList(),
    val isProject: Boolean = false,
    val atRoot: Boolean = false,
)

@Serializable
data class Project(
    val name: String,
    val path: String,
    val external: Boolean = false,
    val previewUrl: String? = null,
    val previewKind: String? = null,
    val livePreviewUrl: String? = null,
    val stackLabel: String? = null,
    val appTitle: String? = null,
)

@Serializable
data class ProjectsResponse(
    val projects: List<Project> = emptyList(),
)

@Serializable
data class RunFoldersResponse(
    val folders: List<String> = emptyList(),
    val writableFolders: List<String> = emptyList(),
)

@Serializable
data class FileEntry(
    val name: String = "",
    val path: String = "",
    val directory: Boolean = false,
)

@Serializable
data class FileListing(
    val root: String = "",
    val path: String = "",
    val writable: Boolean = false,
    val entries: List<FileEntry>? = null,
    val content: String? = null,
    val revision: String? = null,
)

// --- Git ---

@Serializable
data class GitChangedFile(
    val path: String = "",
    val status: String = "",
)

@Serializable
data class GitStatus(
    val root: String = "",
    val isRepo: Boolean = false,
    val branch: String = "",
    val clean: Boolean = true,
    val ahead: Int = 0,
    val behind: Int = 0,
    val changed: List<GitChangedFile> = emptyList(),
    val staged: List<String> = emptyList(),
    val modified: List<String> = emptyList(),
    val untracked: List<String> = emptyList(),
)

@Serializable
data class GitDiffResponse(
    val diff: String = "",
)

// --- Agent Runs & Events ---

@Serializable
data class PendingApproval(
    val id: String = "",
    val tool: String = "",
    val why: String = "",
    val summary: String = "",
)

@Serializable
data class PlanStepItem(
    val description: String = "",
    val verification: String = "",
)

@Serializable
data class PendingPlanReview(
    val id: String = "",
    val criteria: List<String> = emptyList(),
    val steps: List<PlanStepItem> = emptyList(),
)

@Serializable
data class ClarificationQuestion(
    val question: String = "",
    val options: List<String> = emptyList(),
)

@Serializable
data class PendingQuestions(
    val id: String = "",
    val questions: List<ClarificationQuestion> = emptyList(),
)

@Serializable
data class ConnectionRequirementSetup(
    val label: String? = null,
    val baseUrl: String? = null,
    val documentationUrl: String? = null,
    val validationPath: String? = null,
)

@Serializable
data class ConnectionRequirement(
    val providerHint: String = "",
    val label: String = "",
    val reason: String = "",
    val description: String? = null,
    val requiredFor: String? = null,
    val requestType: String? = null,
    val existingConnectionId: String? = null,
    val requiredFields: List<String> = emptyList(),
    val capabilities: List<String> = emptyList(),
    val baseUrl: String? = null,
    val validationPath: String? = null,
    val documentationUrl: String? = null,
    val setup: ConnectionRequirementSetup? = null,
)

@Serializable
data class PendingConnection(
    val id: String = "",
    val requirement: ConnectionRequirement? = null,
    val requestedAt: String = "",
)

@Serializable
data class RunUsage(
    val costUsd: Double? = null,
    val inputTokens: Long? = null,
    val outputTokens: Long? = null,
)

@Serializable
data class RunReport(
    val summary: String = "",
    val verification: List<String> = emptyList(),
    val filesChanged: List<String> = emptyList(),
    val blockers: List<String>? = null,
    val status: String? = null,
    val responseKind: String? = null,
    val changes: List<String> = emptyList(),
    val remainingRisks: List<String> = emptyList(),
    val followUps: List<String> = emptyList(),
)

@Serializable
data class RunFile(
    val id: String = "",
    val name: String = "",
    val size: Long = 0,
    val mime: String = "",
    val kind: String = "",
    val previewUrl: String? = null,
    val downloadUrl: String = "",
)

@Serializable
data class Run(
    val runId: String = "",
    val goal: String = "",
    val status: String = "running",
    val startedAt: String = "",
    val taskId: String? = null,
    val project: String? = null,
    val projectPath: String? = null,
    val worktreePath: String? = null,
    val branch: String? = null,
    val provider: String? = null,
    val model: String? = null,
    val mode: String? = null,
    val error: String? = null,
    val pendingApprovals: List<PendingApproval> = emptyList(),
    val pendingPlanReview: PendingPlanReview? = null,
    val pendingQuestions: PendingQuestions? = null,
    val pendingConnection: PendingConnection? = null,
    val usage: RunUsage? = null,
    val report: RunReport? = null,
    val files: List<RunFile> = emptyList(),
    val taggedFolders: List<String> = emptyList(),
    val writableFolders: List<String> = emptyList(),
) {
    val isRunning: Boolean
        get() = status == "running" || status == "waiting_for_model"

    val needsInput: Boolean
        get() = pendingApprovals.isNotEmpty() ||
            pendingPlanReview != null ||
            pendingQuestions != null ||
            pendingConnection != null
}

@Serializable
data class RunEvent(
    val i: Int = 0,
    val t: String = "",
    val text: String = "",
    val typed: JsonObject? = null,
)

/** One typed-only runtime frame: a transition with no prose row (gate, policy, exit code). */
@Serializable
data class RunFrame(
    val seq: Int = 0,
    val t: String = "",
    val typed: JsonObject? = null,
) {
    val frameKey: String
        get() = "$seq|${typed?.get("type")?.let { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()}|$t"
}

@Serializable
data class EventPage(
    val session: Run,
    val events: List<RunEvent> = emptyList(),
    val cursor: Int = -1,
    val more: Boolean = false,
    val nativeFrames: List<RunFrame> = emptyList(),
    val frameCursor: Int = -1,
)

@Serializable
data class StartRunResponse(
    val runId: String = "",
)

@Serializable
data class RunCheckpoint(
    val id: String = "",
    val label: String = "",
    val ref: String = "",
    val createdAt: String = "",
    val step: Int? = null,
)

@Serializable
data class CheckpointsResponse(
    val checkpoints: List<RunCheckpoint> = emptyList(),
)

// --- Cowork / AI Teams ---

@Serializable
data class TeammateAvatar(
    val color: String? = null,
    val kind: String? = null,
    val shape: String? = null,
    val imageUrl: String? = null,
)

@Serializable
data class UploadAvatarResponse(
    val ok: Boolean = true,
    val agent: Teammate? = null,
    val imageUrl: String? = null,
)

@Serializable
data class TeammateRole(
    val id: String = "",
    val name: String = "",
    val title: String = "",
    val instructions: String = "",
    val description: String = "",
    val responsibilities: String = "",
)

@Serializable
data class TeammatePersonality(
    val tone: String = "warm",
    val proactivity: String = "helpful",
    val communicationStyle: String = "concise",
    val habits: String = "",
    val traits: List<String> = emptyList(),
)

@Serializable
data class Teammate(
    val id: String = "",
    val name: String = "",
    val tagline: String = "",
    val description: String = "",
    val systemPrompt: String = "",
    val avatar: TeammateAvatar = TeammateAvatar(),
    val provider: String? = null,
    val model: String? = null,
    val effort: String? = null,
    val skills: List<String> = emptyList(),
    val roles: List<TeammateRole> = emptyList(),
    val primaryRoleId: String? = null,
    val personality: TeammatePersonality? = null,
    val allowShell: Boolean = false,
    val allowWrites: Boolean = false,
    val allowConfig: Boolean = false,
    val useHostComputer: Boolean = true,
    val allowComputerSwitch: Boolean = true,
    val cloudConnectionId: String? = null,
    val chiefOfStaff: Boolean = false,
    val delegateOnly: Boolean = false,
)

@Serializable
data class TeamConversation(
    val id: String = "",
    val kind: String = "dm",
    val title: String = "",
    val memberIds: List<String> = emptyList(),
    val chiefId: String? = null,
    val updatedAt: String = "",
)

@Serializable
data class VoiceCallTranscriptLine(
    val role: String = "agent",
    val text: String = "",
)

@Serializable
data class VoiceCallCard(
    val durationSec: Int = 0,
    val transcript: List<VoiceCallTranscriptLine> = emptyList(),
)

@Serializable
data class TeamMessage(
    val id: String = "",
    val seq: Int = 0,
    val role: String = "agent",
    val agentId: String? = null,
    val agentName: String? = null,
    val text: String = "",
    val ts: String = "",
    val revision: Int = 0,
    val attempt: Int = 0,
    val status: String = "sent",
    val via: String? = null,
    val voiceCall: VoiceCallCard? = null,
    val artifactIds: List<String>? = null,
    val referencedMessageIds: List<String>? = null,
) {
    /** Voice-originated messages stay in agent context but never render in normal chat. */
    val isVoiceOnly: Boolean
        get() = via == "voice"
}

@Serializable
data class AgentComputerHandoff(
    val reason: String = "",
    val requestId: String? = null,
)

@Serializable
data class HostDesktopActionEvent(
    val agentId: String? = null,
    val agentName: String? = null,
    val action: String = "",
    val summary: String = "",
    val at: Long = 0L,
)

@Serializable
data class HostDesktopStatus(
    val supported: Boolean = false,
    val enabled: Boolean = true,
    val autoOpenLiveBar: Boolean = true,
    val platform: String = "",
    val active: Boolean = false,
    val control: String = "shared",
    val yielding: Boolean = false,
    val pausedReason: String? = null,
    val handoffRequestId: String? = null,
    val scopeMode: String = "screen",
    val monitorIndex: Int = 0,
    val mouseGuard: Boolean = true,
    val lastAction: HostDesktopActionEvent? = null,
    val error: String? = null,
)

@Serializable
data class HostDesktopStatusResponse(
    val status: HostDesktopStatus = HostDesktopStatus(),
)

@Serializable
data class HostDesktopSettingsResponse(
    val supported: Boolean = false,
    val platform: String = "",
    val active: Boolean = false,
    val enabled: Boolean = true,
    val autoOpenLiveBar: Boolean = true,
    val mouseYield: Boolean = true,
    val status: HostDesktopStatus? = null,
)

@Serializable
data class HostDesktopTalkResponse(
    val ok: Boolean = false,
    val kind: String = "",
    val reply: String = "",
    val error: String? = null,
    val status: HostDesktopStatus? = null,
)

@Serializable
data class AgentComputerStatus(
    val agentId: String = "",
    val name: String = "",
    val state: String = "stopped",
    val control: String = "shared",
    val handoff: AgentComputerHandoff? = null,
    val workspace: String = "/workspace",
    val error: String? = null,
    val reason: String? = null,
    val useHostComputer: Boolean = false,
    val hostDesktop: HostDesktopStatus? = null,
) {
    val isRunning: Boolean
        get() = !useHostComputer && state == "running"

    val isNativeLaptop: Boolean
        get() = useHostComputer && hostDesktop?.supported == true

    val isNativeLaptopActive: Boolean
        get() = isNativeLaptop && (hostDesktop?.active == true || state == "running")

    val isUserControl: Boolean
        get() = control == "user"
}

@Serializable
data class AgentComputerResponse(
    val computer: AgentComputerStatus = AgentComputerStatus(),
    val agent: Teammate? = null,
)

@Serializable
data class ComputersStreamPayload(
    val computers: List<AgentComputerStatus> = emptyList(),
)

@Serializable
data class TeamAppSuggestion(
    val service: String = "",
    val name: String = "",
    val logo: String? = null,
    val reason: String = "",
    val resumeWork: Boolean = false,
)

@Serializable
data class TeamCredentialField(
    val id: String = "",
    val label: String = "",
    val secret: Boolean = true,
    val required: Boolean = true,
    val inputType: String? = null,
    val header: String? = null,
    val prefix: String? = null,
)

@Serializable
data class TeamCredentialAuth(
    val type: String = "",
    val header: String? = null,
    val prefix: String? = null,
    val fields: List<TeamCredentialField> = emptyList(),
    val tokenUrl: String? = null,
    val grantType: String? = null,
)

@Serializable
data class TeamCredentialRequest(
    val providerHint: String = "",
    val label: String? = null,
    val baseUrl: String? = null,
    val validationPath: String? = null,
    val documentationUrl: String? = null,
    val connectionId: String? = null,
    val auth: TeamCredentialAuth? = null,
)

@Serializable
data class TeamBrowserAuthField(
    val id: String = "",
    val label: String = "",
    val type: String = "text",
    val required: Boolean = false,
)

@Serializable
data class TeamBrowserAuthTerm(
    val id: String = "",
    val label: String = "",
    val url: String? = null,
    val required: Boolean = false,
)

@Serializable
data class TeamBrowserAuthCard(
    val origin: String = "",
    val mode: String = "signin",
    val iconUrl: String? = null,
    val challengeId: String = "",
    val computer: String = "",
    val expiresAt: Long = 0L,
    val fields: List<TeamBrowserAuthField> = emptyList(),
    val terms: List<TeamBrowserAuthTerm> = emptyList(),
)

@Serializable
data class TeamAppAction(
    val service: String = "",
    val accountId: String = "",
    val tool: String = "",
    val args: JsonObject = JsonObject(emptyMap()),
)

private val lenientModelJson = kotlinx.serialization.json.Json {
    ignoreUnknownKeys = true
    isLenient = true
    coerceInputValues = true
}

@Serializable
data class CoworkLocalAccessMeta(
    val scope: String = "host_desktop",
    val peerId: String? = null,
    val deviceName: String? = null,
    val folderPath: String? = null,
    val needsPairing: Boolean = false,
)

@Serializable
data class TeamRequest(
    val id: String = "",
    val agentId: String = "",
    val kind: String = "question",
    val title: String = "",
    val detail: String = "",
    val appConnection: TeamAppSuggestion? = null,
    val credential: JsonObject? = null,
    val browserAuth: JsonObject? = null,
    val appAction: TeamAppAction? = null,
    val reviewedAction: TeamAppAction? = null,
    val permission: String? = null,
    val localAccess: CoworkLocalAccessMeta? = null,
    val desktopHandoff: Boolean = false,
    val delegatedGate: String? = null,
    val options: List<String> = emptyList(),
    val recommended: String? = null,
    val status: String = "open",
    val response: String? = null,
    val resolvedBy: String? = null,
    val resolvedByLabel: String? = null,
    val createdAt: String = "",
    val hiddenAt: String? = null,
) {
    val credentialSpec: TeamCredentialRequest?
        get() = credential?.let {
            runCatching { lenientModelJson.decodeFromJsonElement(TeamCredentialRequest.serializer(), it) }.getOrNull()
        }

    val credentialSetupJson: String?
        get() = credential?.toString()

    val browserAuthSpec: TeamBrowserAuthCard?
        get() = browserAuth?.let {
            runCatching { lenientModelJson.decodeFromJsonElement(TeamBrowserAuthCard.serializer(), it) }.getOrNull()
        }

    val browserAuthSetupJson: String?
        get() = browserAuth?.toString()
}

@Serializable
data class TeamThread(
    val id: String = "",
    val title: String = "",
    val topic: String? = null,
)

@Serializable
data class TeamProgress(
    val agentId: String? = null,
    val agentName: String = "",
    val text: String? = null,
    val reasoning: String? = null,
    val phase: String? = null,
    val tool: String? = null,
    val toolOk: Boolean? = null,
    val detail: String? = null,
    val mcpServer: String? = null,
    val appService: String? = null,
    val webUrl: String? = null,
)

@Serializable
data class TeamWorkItem(
    val id: String = "",
    val agentName: String = "",
    val tool: String = "",
    val ok: Boolean = true,
    val publicUpdate: String = "",
)

@Serializable
data class TeamMissionBudget(
    val maxCostUsd: Double = 0.0,
    val reserveUsd: Double? = null,
)

@Serializable
data class TeamMission(
    val id: String = "",
    val conversationId: String = "",
    val agentId: String = "",
    val goal: String = "",
    val criteria: List<String> = emptyList(),
    val criteriaMet: List<Boolean> = emptyList(),
    val status: String = "",
    val progress: String = "",
    val result: String? = null,
    val blockers: String? = null,
    val turns: Int = 0,
    val maxTurns: Int = 12,
    val budget: TeamMissionBudget? = null,
    val budgetSpentUsd: Double? = null,
    val stoppedForBudget: Boolean = false,
)

@Serializable
data class TeamArtifact(
    val id: String = "",
    val name: String = "",
    val mime: String = "",
    val size: Long = 0,
) {
    val isImage: Boolean
        get() = mime.startsWith("image/", ignoreCase = true) ||
            name.lowercase().let { it.endsWith(".png") || it.endsWith(".jpg") || it.endsWith(".jpeg") || it.endsWith(".gif") || it.endsWith(".webp") }

    val isVideo: Boolean
        get() = mime.startsWith("video/", ignoreCase = true) ||
            name.lowercase().let { it.endsWith(".mp4") || it.endsWith(".webm") || it.endsWith(".mov") || it.endsWith(".mkv") }
}

@Serializable
data class TeamFolder(
    val id: String = "",
    val path: String = "",
    val label: String? = null,
)

data class PendingAttachment(
    val name: String,
    val mime: String,
    val dataUrl: String,
    val sizeBytes: Long,
    val localId: String = "",
    val uploadId: String? = null,
    val progress: Float = 1f,
    val error: String? = null,
)

@Serializable
data class CoworkSpace(
    val id: String = "",
    val name: String = "",
    val slug: String = "",
    val isDefault: Boolean = false,
    val createdAt: String = "",
)

@Serializable
data class SpacesResponse(
    val spaces: List<CoworkSpace> = emptyList(),
    val activeSpaceId: String? = null,
    val space: CoworkSpace? = null,
    val copiedAgentIds: List<String> = emptyList(),
)

@Serializable
data class CoworkCodingTask(
    val runId: String = "",
    val goal: String = "",
    val project: String? = null,
    val status: String = "",
    val startedAt: String = "",
    val needsAttention: Boolean = false,
)

@Serializable
data class CoworkSubAgentSpend(
    val costUsd: Double = 0.0,
    val turns: Int = 0,
)

@Serializable
data class CoworkSubAgentNode(
    val id: String = "",
    val agentId: String? = null,
    val role: String = "",
    val objective: String = "",
    val status: String = "",
    val depth: Int = 0,
    val spentUsd: Double? = null,
    val spend: CoworkSubAgentSpend? = null,
    val children: List<CoworkSubAgentNode> = emptyList(),
)

@Serializable
data class CoworkWidget(
    val id: String = "",
    val conversationId: String = "",
    val title: String = "",
    val icon: String? = null,
    val kind: String = "text",
    val data: JsonObject = JsonObject(emptyMap()),
    val shared: Boolean = false,
    val archived: Boolean = false,
    val archivedAt: String? = null,
    val order: Int = 0,
) {
    val isArchived: Boolean
        get() = archived || !archivedAt.isNullOrBlank()
}

@Serializable
data class TeamView(
    val messages: List<TeamMessage> = emptyList(),
    val threads: List<TeamThread> = emptyList(),
    val threadId: String? = null,
    val folders: List<TeamFolder> = emptyList(),
    val widgets: List<CoworkWidget> = emptyList(),
    val busy: Boolean = false,
    val working: String? = null,
    val queued: Int = 0,
    val progresses: List<TeamProgress> = emptyList(),
    val workHistory: List<TeamWorkItem> = emptyList(),
    val codingTasks: List<CoworkCodingTask> = emptyList(),
    val subAgents: JsonElement? = null,
    val requests: List<TeamRequest> = emptyList(),
    val missions: List<TeamMission> = emptyList(),
    val artifacts: List<TeamArtifact> = emptyList(),
    val space: CoworkSpace? = null,
    val spaces: List<CoworkSpace> = emptyList(),
    val deleted: Boolean = false,
) {
    val subAgentNodes: List<CoworkSubAgentNode>
        get() {
            val raw = subAgents ?: return emptyList()
            return runCatching {
                when (raw) {
                    is JsonArray -> lenientModelJson.decodeFromJsonElement<List<CoworkSubAgentNode>>(raw)
                    is JsonObject -> {
                        val nodesEl = raw["nodes"] ?: return emptyList()
                        lenientModelJson.decodeFromJsonElement<List<CoworkSubAgentNode>>(nodesEl)
                    }
                    else -> emptyList()
                }
            }.getOrDefault(emptyList())
        }
}

@Serializable
data class TeamStreamFrame(
    val progressOnly: Boolean = false,
    val messages: List<TeamMessage> = emptyList(),
    val messageUpdates: List<TeamMessage> = emptyList(),
    val removedMessageIds: List<String> = emptyList(),
    val messageChangeSeq: Int = 0,
    val threads: List<TeamThread> = emptyList(),
    val threadId: String? = null,
    val folders: List<TeamFolder> = emptyList(),
    val widgets: List<CoworkWidget> = emptyList(),
    val busy: Boolean = false,
    val working: String? = null,
    val queued: Int = 0,
    val progresses: List<TeamProgress> = emptyList(),
    val workHistory: List<TeamWorkItem> = emptyList(),
    val codingTasks: List<CoworkCodingTask> = emptyList(),
    val subAgents: JsonElement? = null,
    val requests: List<TeamRequest> = emptyList(),
    val missions: List<TeamMission> = emptyList(),
    val artifacts: List<TeamArtifact> = emptyList(),
    val space: CoworkSpace? = null,
    val spaces: List<CoworkSpace> = emptyList(),
    val deleted: Boolean = false,
)

// --- Connected Apps & Custom Connections ---

@Serializable
data class ServiceAuthField(
    val name: String = "",
    val label: String? = null,
    val description: String? = null,
    val required: Boolean = false,
    val secret: Boolean = false,
)

@Serializable
data class ServiceAuthConfig(
    val id: String = "",
    val scheme: String = "",
    val fields: List<ServiceAuthField> = emptyList(),
)

@Serializable
data class ConnectedServiceItem(
    val slug: String = "",
    val name: String = "",
    val description: String? = null,
    val logo: String? = null,
    val status: String? = null,
    val accountId: String? = null,
    val authConfigs: List<ServiceAuthConfig> = emptyList(),
) {
    val apiKeyAuthConfig: ServiceAuthConfig?
        get() = authConfigs.firstOrNull {
            it.scheme.uppercase() in setOf("API_KEY", "BEARER_TOKEN", "BASIC")
        }

    val supportsDirectOAuth: Boolean
        get() = authConfigs.isEmpty() || authConfigs.any { cfg ->
            cfg.scheme.uppercase() in setOf("OAUTH1", "OAUTH2", "DCR_OAUTH", "CIMD_OAUTH", "S2S_OAUTH2") &&
                cfg.fields.none { it.required }
        }
}

@Serializable
data class MailHostGuess(
    val host: String = "",
    val port: Int = 993,
    val secure: Boolean = true,
)

@Serializable
data class MailDetectResponse(
    val found: Boolean = false,
    val domain: String? = null,
    val username: String? = null,
    val imap: MailHostGuess? = null,
    val smtp: MailHostGuess? = null,
)

@Serializable
data class ConnectedAppAccount(
    val id: String = "",
    val toolkit: String = "",
    val status: String = "",
    val disabled: Boolean = false,
    val alias: String? = null,
    val address: String? = null,
    val label: String? = null,
)

@Serializable
data class ConnectedAppPermission(
    val id: String = "",
    val agentId: String = "",
    val agentName: String = "",
    val service: String = "",
    val tool: String = "",
    val accountId: String = "",
)

@Serializable
data class ConnectedMailState(
    val accounts: List<ConnectedAppAccount> = emptyList(),
    val available: List<ConnectedAppAccount> = emptyList(),
)

@Serializable
data class ConnectedAppsResponse(
    val configured: Boolean = false,
    val agentId: String = "",
    val services: List<ConnectedServiceItem> = emptyList(),
    val accounts: List<ConnectedAppAccount> = emptyList(),
    val availableAccounts: List<ConnectedAppAccount> = emptyList(),
    val appPermissions: List<ConnectedAppPermission> = emptyList(),
    val mail: ConnectedMailState = ConnectedMailState(),
)

@Serializable
data class ConnectAppResponse(
    val url: String? = null,
    val redirectUrl: String? = null,
    val accountId: String? = null,
    val status: String? = null,
)

@Serializable
data class CustomConnectionOperation(
    val id: String = "",
    val label: String = "",
    val capability: String = "",
    val method: String = "GET",
    val path: String = "/",
    val risk: String = "read",
)

@Serializable
data class CustomConnectionProfile(
    val id: String = "",
    val label: String = "",
    val provider: String = "",
    val baseUrl: String = "",
    val documentationUrl: String? = null,
    val auth: TeamCredentialAuth? = null,
    val capabilities: List<String> = emptyList(),
    val operations: List<CustomConnectionOperation> = emptyList(),
    val status: String? = null,
) {
    val validationPath: String
        get() = operations.firstOrNull { it.id == "validate" }?.path
            ?: operations.firstOrNull { it.method.equals("GET", ignoreCase = true) && it.risk.equals("read", ignoreCase = true) }?.path
            ?: "/"
}

@Serializable
data class CustomConnectionsResponse(
    val connections: List<CustomConnectionProfile> = emptyList(),
)

@Serializable
data class SaveCustomConnectionResponse(
    val connection: CustomConnectionProfile = CustomConnectionProfile(),
)

@Serializable
data class ConversationFolderResponse(
    val folder: TeamFolder = TeamFolder(),
)

@Serializable
data class AgentActivity(
    val phase: String? = null,
    val tool: String? = null,
    val text: String? = null,
    val detail: String? = null,
    val webUrl: String? = null,
    val mcpServer: String? = null,
    val appService: String? = null,
    val toolOk: Boolean? = null,
    val waiting: Boolean = false,
) {
    /** Short human-readable status shown on the Cowork home presence strip. */
    val label: String
        get() {
            val raw = text?.trim().orEmpty()
            if (raw.isNotEmpty()) return raw
            if (waiting) return "Waiting for your answers…"
            return when (phase) {
                "working" -> tool?.trim()?.takeIf { it.isNotEmpty() }?.let { "Running $it…" } ?: "Working…"
                "responding" -> "Responding…"
                "reasoning", "thinking" -> "Thinking…"
                else -> "Working…"
            }
        }
}

@Serializable
data class AgentsResponse(
    val agents: List<Teammate> = emptyList(),
    val availableSkills: List<JsonElement> = emptyList(),
    val memoryCounts: Map<String, Int> = emptyMap(),
    val cloudServers: List<CloudServerItem> = emptyList(),
    val space: CoworkSpace? = null,
    val spaces: List<CoworkSpace> = emptyList(),
    val computers: List<AgentComputerStatus> = emptyList(),
    val busyAgentIds: List<String> = emptyList(),
    val waitingAgentIds: List<String> = emptyList(),
    val agentActivities: Map<String, AgentActivity> = emptyMap(),
) {
    val availableSkillNames: List<String>
        get() = availableSkills.mapNotNull { el ->
            when (el) {
                is JsonPrimitive -> el.contentOrNull?.takeIf { it.isNotBlank() }
                is JsonObject -> (el["name"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
                else -> null
            }
        }
}

@Serializable
data class SaveTeammateResponse(
    val agent: Teammate,
)

@Serializable
data class ConversationsResponse(
    val conversations: List<TeamConversation> = emptyList(),
)

@Serializable
data class CoworkHubSnapshot(
    val agents: List<Teammate> = emptyList(),
    val availableSkills: List<JsonElement> = emptyList(),
    val memoryCounts: Map<String, Int> = emptyMap(),
    val cloudServers: List<CloudServerItem> = emptyList(),
    val space: CoworkSpace? = null,
    val spaces: List<CoworkSpace> = emptyList(),
    val computers: List<AgentComputerStatus> = emptyList(),
    val busyAgentIds: List<String> = emptyList(),
    val waitingAgentIds: List<String> = emptyList(),
    val agentActivities: Map<String, AgentActivity> = emptyMap(),
    val conversations: List<TeamConversation> = emptyList(),
) {
    val availableSkillNames: List<String>
        get() = availableSkills.mapNotNull { el ->
            when (el) {
                is JsonPrimitive -> el.contentOrNull?.takeIf { it.isNotBlank() }
                is JsonObject -> (el["name"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
                else -> null
            }
        }
}

@Serializable
data class CreateConversationResponse(
    val conversation: TeamConversation,
)

@Serializable
data class CreateThreadResponse(
    val thread: TeamThread,
)

@Serializable
data class SendTeamMessageResponse(
    val message: TeamMessage? = null,
)

// --- Shared Inbox ---

@Serializable
data class InboxAgentSummary(
    val id: String = "",
    val name: String = "",
    val tagline: String? = null,
    val avatar: TeammateAvatar? = null,
)

@Serializable
data class InboxProjectSummary(
    val name: String = "",
    val path: String = "",
)

@Serializable
data class InboxMember(
    val id: String = "",
    val name: String = "",
    val email: String? = null,
    val status: String? = "active",
    val allowedAgentIds: List<String> = emptyList(),
    val toolPolicy: String? = null,
    val joinedAt: String? = null,
)

@Serializable
data class InboxInvite(
    val id: String = "",
    val code: String? = null,
    val pikpamInviteUrl: String? = null,
    val label: String? = null,
    val scopeType: String = "dm",
    val roomId: String? = null,
    val targetEmail: String? = null,
    val defaultAgentIds: List<String> = emptyList(),
    val toolPolicy: String = "read_only",
    val maxUses: Int = 1,
    val usedCount: Int = 0,
    val expiresAt: String? = null,
    val createdAt: String = "",
    val revokedAt: String? = null,
)

@Serializable
data class InboxRoom(
    val id: String = "",
    val kind: String = "dm",
    val title: String = "",
    val memberIds: List<String> = emptyList(),
    val activeAgentIds: List<String> = emptyList(),
    val agentTriggerMode: String = "mention",
    val toolPolicyOverride: String? = null,
    val notesVisibility: String = "owner_only",
    val projectPath: String? = null,
    val noteCount: Int = 0,
    val openTaskCount: Int = 0,
    val pendingApprovalCount: Int = 0,
    val activeAgentTurnIds: List<String> = emptyList(),
    val watching: Boolean = false,
    val updatedAt: String = "",
)

@Serializable
data class InboxMessage(
    val id: String = "",
    val roomId: String = "",
    val seq: Int = 0,
    val senderType: String = "owner",
    val senderId: String = "",
    val senderName: String = "",
    val text: String = "",
    val visibility: String? = null,
    val ts: String = "",
)

@Serializable
data class InboxRoomNote(
    val id: String = "",
    val roomId: String = "",
    val kind: String = "note",
    val title: String = "",
    val content: String = "",
    val createdByType: String = "owner",
    val createdById: String = "",
    val createdByName: String = "",
    val sharedToChat: Boolean = false,
    val sharedMessageId: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class InboxRoomTask(
    val id: String = "",
    val roomId: String = "",
    val title: String = "",
    val description: String? = null,
    val kind: String = "action",
    val status: String = "todo",
    val assignee: String? = null,
    val projectPath: String? = null,
    val requestedByType: String = "owner",
    val requestedByName: String = "",
    val codeRunId: String? = null,
    val codeRunStatus: String? = null,
    val delegationSummary: String? = null,
    val subAgentRole: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class InboxStateResponse(
    val role: String = "owner",
    val workspaceName: String = "",
    val workspaceUrl: String? = null,
    val pikpamBaseUrl: String? = null,
    val pikpamConfigured: Boolean = false,
    val rooms: List<InboxRoom> = emptyList(),
    val members: List<InboxMember> = emptyList(),
    val invites: List<InboxInvite> = emptyList(),
    val agents: List<InboxAgentSummary> = emptyList(),
    val projects: List<InboxProjectSummary> = emptyList(),
)

@Serializable
data class InboxMessagesResponse(
    val messages: List<InboxMessage> = emptyList(),
    val activeAgentTurnIds: List<String> = emptyList(),
    val watching: Boolean = false,
)

@Serializable
data class InboxStreamEvent(
    val event: String = "message",
    val roomId: String? = null,
    val ts: Long? = null,
)

@Serializable
data class InboxWorkspaceResponse(
    val notesVisibility: String = "owner_only",
    val projectPath: String? = null,
    val notes: List<InboxRoomNote> = emptyList(),
    val tasks: List<InboxRoomTask> = emptyList(),
)

@Serializable
data class InboxSummarizeResponse(
    val note: InboxRoomNote? = null,
    val createdTasks: List<InboxRoomTask> = emptyList(),
    val tasks: List<InboxRoomTask> = emptyList(),
)

@Serializable
data class InboxDelegateCodeResponse(
    val task: InboxRoomTask? = null,
    val runId: String = "",
    val projectPath: String? = null,
)

@Serializable
data class InboxDelegateSubAgentResponse(
    val task: InboxRoomTask? = null,
    val report: String = "",
    val note: InboxRoomNote? = null,
)

@Serializable
data class InboxCreateRoomResponse(
    val room: InboxRoom? = null,
)

@Serializable
data class InboxCreateInviteResponse(
    val invite: InboxInvite? = null,
)

// --- Settings, Models, Chief, Cron, Push, Local Link ---

@Serializable
data class CodingPermissions(
    val access: String = "ask",
)

@Serializable
data class ModelOption(
    val id: String = "",
    val label: String? = null,
    val name: String? = null,
    val provider: String? = null,
    val ownedBy: String? = null,
    val vision: Boolean = false,
)

@Serializable
data class ModelProviderInfo(
    val id: String = "",
    val label: String = "",
    val defaultModel: String = "",
    val hasKey: Boolean = false,
    val auth: String = "api-key",
    val signedIn: Boolean = false,
    val available: Boolean = true,
    val usable: Boolean = false,
    val models: List<ModelOption> = emptyList(),
)

@Serializable
data class ModelSelection(
    val provider: String? = null,
    val model: String? = null,
    val projectPath: String? = null,
)

@Serializable
data class ModelsCatalogResponse(
    val provider: String? = null,
    val model: String? = null,
    val selection: ModelSelection? = null,
    val models: List<ModelOption> = emptyList(),
    val providers: List<ModelProviderInfo> = emptyList(),
) {
    val effectiveProvider: String?
        get() = selection?.provider?.takeIf { it.isNotBlank() }
            ?: provider?.takeIf { it.isNotBlank() }
            ?: providers.firstOrNull { it.usable }?.id

    val effectiveModel: String?
        get() = selection?.model?.takeIf { it.isNotBlank() }
            ?: model?.takeIf { it.isNotBlank() }
            ?: providers.firstOrNull { it.id == effectiveProvider }?.defaultModel?.takeIf { it.isNotBlank() }
}

@Serializable
data class ChiefPreset(
    val id: String = "",
    val label: String = "",
    val description: String = "",
)

@Serializable
data class ChiefAnswerRule(
    val id: String = "",
    val pattern: String = "",
    val answer: String = "",
    val scope: String = "global",
    val createdAt: String = "",
)

@Serializable
data class ChiefCommandRule(
    val id: String = "",
    val prefix: String = "",
    val createdAt: String = "",
)

@Serializable
data class ChiefSettingsData(
    val preset: String = "balanced",
    val advisorEnabled: Boolean = true,
    val answerRules: List<ChiefAnswerRule> = emptyList(),
    val commandRules: List<ChiefCommandRule> = emptyList(),
)

@Serializable
data class ChiefSettingsResponse(
    val settings: ChiefSettingsData = ChiefSettingsData(),
    val presets: List<ChiefPreset> = emptyList(),
)

@Serializable
data class CronJob(
    val id: String = "",
    val title: String = "",
    val name: String = "",
    val goal: String = "",
    val prompt: String = "",
    val every: String = "",
    val interval: String = "",
    val recurrence: String? = null,
    val atTime: String? = null,
    val daysOfWeek: List<Int> = emptyList(),
    val runAt: String? = null,
    val enabled: Boolean = true,
    val status: String? = null,
    val failures: Int = 0,
    val error: String? = null,
    val nextRunAt: String? = null,
    val lastRunAt: String? = null,
)

@Serializable
data class CronListResponse(
    val jobs: List<CronJob> = emptyList(),
)

@Serializable
data class ScheduleItem(
    val id: String = "",
    val source: String = "cowork", // "cron" | "cowork" | "followup"
    val sourceId: String = "",
    val title: String = "",
    val goal: String = "",
    val every: String = "",
    val recurrence: String = "interval", // "interval" | "daily" | "weekdays" | "weekly" | "once"
    val atTime: String? = null,
    val daysOfWeek: List<Int> = emptyList(),
    val runAt: String? = null,
    val timezone: String? = null,
    val enabled: Boolean = true,
    val status: String = "scheduled",
    val lastRunAt: String? = null,
    val nextRunAt: String? = null,
    val lastRunId: String? = null,
    val failures: Int = 0,
    val error: String? = null,
    val agentId: String? = null,
    val agentName: String? = null,
    val agentColor: String? = null,
    val agentShape: String? = null,
    val agentAvatarUrl: String? = null,
    val conversationId: String? = null,
    val conversationTitle: String? = null,
)

@Serializable
data class ScheduleAgentSummary(
    val id: String = "",
    val name: String = "",
    val color: String? = null,
    val shape: String? = null,
    val avatarUrl: String? = null,
    val tagline: String? = null,
)

@Serializable
data class ScheduleConvSummary(
    val id: String = "",
    val kind: String = "dm",
    val title: String = "",
    val memberIds: List<String> = emptyList(),
    val hasSchedule: Boolean = false,
)

@Serializable
data class SchedulesResponse(
    val ok: Boolean = true,
    val message: String? = null,
    val timezone: String = "",
    val now: String = "",
    val hasProject: Boolean = false,
    val items: List<ScheduleItem> = emptyList(),
    val agents: List<ScheduleAgentSummary> = emptyList(),
    val conversations: List<ScheduleConvSummary> = emptyList(),
)

@Serializable
data class LocalLinkPolicy(
    val allowReadFiles: Boolean = true,
    val allowWrites: Boolean = false,
    val allowCommands: Boolean = false,
    val allowOpenUrl: Boolean = true,
    val allowScreenControl: Boolean = false,
    val allowAgentChat: Boolean = true,
    val allowedFolders: List<String> = emptyList(),
)

@Serializable
data class LocalLinkPeer(
    val id: String = "",
    val deviceName: String = "",
    val online: Boolean = false,
    val platform: String? = null,
    val hostname: String? = null,
    val sharedFolders: List<String> = emptyList(),
    val policy: LocalLinkPolicy = LocalLinkPolicy(),
    val lastSeenAt: String? = null,
)

@Serializable
data class LocalLinkHub(
    val peers: List<LocalLinkPeer> = emptyList(),
)

@Serializable
data class LocalLinkClientStatus(
    val configured: Boolean = false,
    val enabled: Boolean = false,
    val connected: Boolean = false,
    val deviceName: String = "",
    val cloudUrl: String? = null,
    val policy: LocalLinkPolicy = LocalLinkPolicy(),
    val sharedFolders: List<String> = emptyList(),
)

@Serializable
data class LocalLinkPairCodeResponse(
    val ok: Boolean = false,
    val code: String = "",
    val bundle: String = "",
    val cloudUrl: String = "",
    val expiresAt: Long = 0L,
    val error: String? = null,
)

@Serializable
data class LocalLinkTestResponse(
    val ok: Boolean = false,
    val output: String? = null,
    val error: String? = null,
)

@Serializable
data class LocalLinkStatusResponse(
    val hub: LocalLinkHub = LocalLinkHub(),
    val client: LocalLinkClientStatus = LocalLinkClientStatus(),
)

@Serializable
data class PushStatus(
    val available: Boolean = false,
    val enabled: Boolean = false,
    val workspaceId: String = "",
    val liveActivity: Boolean = false,
    val showLockScreenPreview: Boolean = true,
)

// --- Native LiveKit Voice Calling ---

@Serializable
data class VoiceWorkerStatus(
    val phase: String = "idle",
    val message: String = "",
    val agentId: String? = null,
)

@Serializable
data class VoiceWalletStatus(
    val spendableCredits: Double? = null,
    val eligible: Boolean = true,
)

@Serializable
data class VoicePricingInfo(
    val participantCreditsPerMin: Double? = null,
    val agentCreditsPerMin: Double? = null,
)

@Serializable
data class VoiceConfigStatus(
    val configured: Boolean = false,
    val mode: String = "",
    val url: String = "",
    val agentName: String = "gitu-voice",
    val pikpamConnected: Boolean = false,
    val pikpamAvailable: Boolean? = null,
    val worker: VoiceWorkerStatus? = null,
    val wallet: VoiceWalletStatus? = null,
    val pricing: VoicePricingInfo? = null,
)

@Serializable
data class VoiceCallStartResponse(
    val callId: String = "",
    val url: String = "",
    val token: String = "",
    val name: String = "",
    val mode: String = "",
)

@Serializable
data class VoiceReplyPayload(
    val text: String = "",
    val runId: String? = null,
)

// --- Offline Cache Envelopes ---

@Serializable
data class CachedRunSnapshot(
    val run: Run,
    val events: List<RunEvent> = emptyList(),
    val frames: List<RunFrame> = emptyList(),
    val savedAtMs: Long = 0L,
)

@Serializable
data class CachedTeamSnapshot(
    val conversationId: String,
    val threadId: String = "main",
    val view: TeamView,
    val savedAtMs: Long = 0L,
)

// --- Personal Vault ---

@Serializable
data class PersonalVaultPolicy(
    val agentAccessEnabled: Boolean = true,
    val enforceSiteMatch: Boolean = false,
    val blockInsecureHttp: Boolean = true,
)

@Serializable
data class PersonalVaultCustomField(
    val key: String = "",
    val label: String = "",
    val value: String = "",
    val secret: Boolean = true,
)

@Serializable
data class PersonalVaultFieldSummary(
    val field: String = "",
    val label: String = "",
    val secret: Boolean = false,
    val preview: String? = null,
    val hasValue: Boolean = false,
)

@Serializable
data class PersonalVaultItemMeta(
    val id: String = "",
    val category: String = "login",
    val label: String = "",
    val sites: List<String> = emptyList(),
    val summary: String = "",
    val cardBrand: String? = null,
    val cardLast4: String? = null,
    val fields: List<PersonalVaultFieldSummary> = emptyList(),
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class PersonalVaultFields(
    val username: String? = null,
    val email: String? = null,
    val password: String? = null,
    val cardholderName: String? = null,
    val cardNumber: String? = null,
    val expMonth: String? = null,
    val expYear: String? = null,
    val cvv: String? = null,
    val billingZip: String? = null,
    val billingAddress: String? = null,
    val fullName: String? = null,
    val phone: String? = null,
    val addressLine1: String? = null,
    val addressLine2: String? = null,
    val city: String? = null,
    val state: String? = null,
    val postalCode: String? = null,
    val country: String? = null,
    val company: String? = null,
    val notes: String? = null,
    val customFields: List<PersonalVaultCustomField>? = null,
)

@Serializable
data class PersonalVaultItemDetail(
    val id: String = "",
    val category: String = "login",
    val label: String = "",
    val sites: List<String> = emptyList(),
    val fields: PersonalVaultFields = PersonalVaultFields(),
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class PersonalVaultListResponse(
    val items: List<PersonalVaultItemMeta> = emptyList(),
    val policy: PersonalVaultPolicy = PersonalVaultPolicy(),
)

@Serializable
data class PersonalVaultItemResponse(
    val ok: Boolean = true,
    val item: PersonalVaultItemMeta = PersonalVaultItemMeta(),
)

@Serializable
data class PersonalVaultDetailResponse(
    val item: PersonalVaultItemDetail = PersonalVaultItemDetail(),
    val meta: PersonalVaultItemMeta? = null,
)

@Serializable
data class PersonalVaultPolicyResponse(
    val ok: Boolean = true,
    val policy: PersonalVaultPolicy = PersonalVaultPolicy(),
)

// --- Desktop Parity Models ---

@Serializable
data class CoworkSearchHit(
    val conversationId: String = "",
    val conversationTitle: String = "",
    val threadId: String? = null,
    val threadTitle: String? = null,
    val messageId: String = "",
    val sender: String = "",
    val text: String = "",
    val ts: String = "",
)

@Serializable
data class CoworkSearchResponse(
    val query: String = "",
    val hits: List<CoworkSearchHit> = emptyList(),
)

@Serializable
data class AgentMemoryEntry(
    val id: String = "",
    val claim: String = "",
    val type: String = "fact",
    val status: String = "active",
    val evidence: String? = null,
    val sourceType: String? = null,
    val source: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class AgentMemoryListResponse(
    val count: Int = 0,
    val entries: List<AgentMemoryEntry> = emptyList(),
)

@Serializable
data class AgentMemoryAuditEvent(
    val event: String = "",
    val at: String = "",
    val reason: String? = null,
)

@Serializable
data class AgentMemoryDetailResponse(
    val entry: AgentMemoryEntry = AgentMemoryEntry(),
    val audit: List<AgentMemoryAuditEvent> = emptyList(),
)

@Serializable
data class CloudServerItem(
    val id: String = "",
    val label: String = "",
    val host: String = "",
    val hasCredential: Boolean = false,
)

@Serializable
data class CloudServersResponse(
    val servers: List<CloudServerItem> = emptyList(),
)

@Serializable
data class RefinePromptResponse(
    val ok: Boolean = true,
    val text: String = "",
)

@Serializable
data class ChiefDecisionPayload(
    val action: String = "",
    val answer: String? = null,
    val reason: String? = null,
    val note: String? = null,
)

@Serializable
data class ChiefDecisionItem(
    val id: String = "",
    val at: String = "",
    val surface: String = "",
    val source: String = "",
    val summary: String = "",
    val decision: ChiefDecisionPayload = ChiefDecisionPayload(),
    val revokedAt: String? = null,
)

@Serializable
data class ChiefDecisionsResponse(
    val decisions: List<ChiefDecisionItem> = emptyList(),
)

@Serializable
data class UsageCredits(
    val available: Double? = null,
    val balance: Double? = null,
    val creditRate: String? = null,
    val lifetimeSpentCredits: Double? = null,
)

@Serializable
data class UsageTokens(
    val inputTokens: Long = 0L,
    val outputTokens: Long = 0L,
    val cachedTokens: Long = 0L,
    val sessions: Int = 0,
    val coworkTurns: Int = 0,
)

@Serializable
data class UsageSummaryResponse(
    val credits: UsageCredits? = null,
    val tokens: UsageTokens = UsageTokens(),
)

@Serializable
data class PikRouterTopupResponse(
    val url: String? = null,
)

@Serializable
data class CoworkLearningJob(
    val id: String = "",
    val every: String = "",
    val enabled: Boolean = false,
    val lastError: String? = null,
)

@Serializable
data class CoworkLearningResponse(
    val mode: String = "reactive",
    val jobs: List<CoworkLearningJob> = emptyList(),
)

@Serializable
data class PendingSkillItem(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val agentName: String = "",
    val source: String = "",
    val createdAt: String = "",
)

@Serializable
data class PendingSkillsResponse(
    val pending: List<PendingSkillItem> = emptyList(),
)

@Serializable
data class TeamProfileData(
    val name: String = "",
    val about: String = "",
    val preferences: String = "",
)

@Serializable
data class TeamProfileResponse(
    val profile: TeamProfileData = TeamProfileData(),
)

@Serializable
data class SkillItem(
    val name: String = "",
    val description: String = "",
    val instructions: String = "",
    val scope: String = "project",
    val createdBy: String = "user",
    val createdAt: String = "",
)

@Serializable
data class SkillsResponse(
    val skills: List<SkillItem> = emptyList(),
)

@Serializable
data class McpServerItem(
    val name: String = "",
    val command: String = "",
    val args: List<String> = emptyList(),
)

@Serializable
data class McpToolItem(
    val server: String = "",
    val name: String = "",
    val description: String? = null,
)

@Serializable
data class McpResponse(
    val servers: List<McpServerItem> = emptyList(),
    val scopes: Map<String, String> = emptyMap(),
    val tools: List<McpToolItem> = emptyList(),
)

@Serializable
data class HostDesktopWindow(
    val hwnd: Long = 0L,
    val title: String = "",
    val app: String? = null,
)

@Serializable
data class HostDesktopWindowsResponse(
    val windows: List<HostDesktopWindow> = emptyList(),
    val status: HostDesktopStatus? = null,
    val error: String? = null,
)
