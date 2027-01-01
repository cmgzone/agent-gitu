use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;

// ---------------------------------------------------------------------------
// Pikpam Cloud & Auth Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamUser {
    pub id: Option<Value>,
    pub email: String,
    pub name: Option<String>,
}

impl PikpamUser {
    pub fn display_name(&self) -> String {
        if let Some(n) = self.name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            return n.to_string();
        }
        if !self.email.trim().is_empty() {
            return self.email.split('@').next().unwrap_or(&self.email).to_string();
        }
        "Account".to_string()
    }

    pub fn initial(&self) -> String {
        self.display_name()
            .chars()
            .next()
            .map(|c| c.to_uppercase().to_string())
            .unwrap_or_else(|| "P".to_string())
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamLoginResponse {
    pub token: String,
    pub user: Option<PikpamUser>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamCredits {
    pub balance: f64,
    pub available: Option<f64>,
    pub currency_formatted: Option<String>,
    pub paid_available_usd: Option<f64>,
    pub paid_available: Option<f64>,
    pub bonus_balance: Option<f64>,
}

impl PikpamCredits {
    pub fn effective_balance(&self) -> f64 {
        self.available.unwrap_or(self.balance)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamCreditsResponse {
    pub ok: bool,
    pub credits: Option<PikpamCredits>,
    pub user: Option<PikpamUser>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamProvisioningInfo {
    pub state: String,
    pub customer_message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamCloudInstance {
    pub id: String,
    pub name: String,
    pub plan: String,
    pub status: String,
    pub domain: Option<String>,
    pub custom_domain: Option<String>,
    pub agent_url: Option<String>,
    pub provisioning: Option<PikpamProvisioningInfo>,
}

impl PikpamCloudInstance {
    pub fn is_active(&self) -> bool {
        self.status.eq_ignore_ascii_case("ACTIVE")
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamInstancesResponse {
    pub instances: Vec<PikpamCloudInstance>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamInstanceAccessResponse {
    pub vps_id: Option<String>,
    pub name: Option<String>,
    pub status: String,
    pub agent_url: Option<String>,
    pub registration_token: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamFreeClaimResponse {
    pub eligible: bool,
    pub available: bool,
    pub claimed: bool,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamCloudPlan {
    pub id: String,
    pub name: String,
    pub v_cpus: f64,
    pub ram_gb: f64,
    pub storage_gb: f64,
    pub storage_type: String,
    pub price_usd: f64,
    pub included_credits: f64,
    pub is_popular: bool,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamPlansResponse {
    pub plans: Vec<PikpamCloudPlan>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamOrderResponse {
    pub ok: bool,
    pub payment_method: Option<String>,
    pub reference: Option<String>,
    pub authorization_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamAccountState {
    pub token: String,
    pub user: Option<PikpamUser>,
    pub credits: Option<PikpamCredits>,
    pub instances: Vec<PikpamCloudInstance>,
    pub free_claim: Option<PikpamFreeClaimResponse>,
    pub plans: Vec<PikpamCloudPlan>,
}

// ---------------------------------------------------------------------------
// Pikpam Offers / Claim Cards
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamOfferClaim {
    pub id: String,
    pub offer_id: String,
    pub claim_code: String,
    pub credits_awarded: f64,
    pub reward_code: Option<String>,
    pub claimed_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamOffer {
    pub id: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub description: String,
    pub badge: Option<String>,
    pub cta_label: Option<String>,
    pub cta_url: Option<String>,
    pub reward_credits: f64,
    pub terms: Option<String>,
    pub status: String,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub total_limit: Option<i64>,
    pub per_user_limit: i64,
    pub claim_count: i64,
    pub remaining: Option<i64>,
    pub claimed_by_me: bool,
    pub my_claims: i64,
    pub my_claim: Option<PikpamOfferClaim>,
    pub claim_state: String,
    pub can_claim: bool,
    pub requires_sign_in: bool,
}

impl PikpamOffer {
    #[allow(dead_code)]
    pub fn per_user_limit_or_default(&self) -> i64 {
        if self.per_user_limit > 0 { self.per_user_limit } else { 1 }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamOffersResponse {
    pub offers: Vec<PikpamOffer>,
    pub server_time: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamClaimWallet {
    pub balance: f64,
    pub paid_balance: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamClaimResponse {
    pub success: bool,
    pub claim: Option<PikpamOfferClaim>,
    pub offer: Option<PikpamOffer>,
    pub wallet: Option<PikpamClaimWallet>,
    pub remaining: Option<i64>,
}

// ---------------------------------------------------------------------------
// Pikpam Mobile App Links & QR
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamMobilePlatformLinks {
    pub id: String,
    pub label: String,
    pub page_url: String,
    pub qr_url: String,
    pub open_url: String,
    pub download_url: Option<String>,
    pub store_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PikpamMobileLinks {
    pub base_url: String,
    pub server_url: String,
    pub connect_url: String,
    pub connect_qr_url: String,
    pub page_url: String,
    pub qr_url: String,
    pub platforms: HashMap<String, PikpamMobilePlatformLinks>,
    pub android_apk_file_name: String,
}

// ---------------------------------------------------------------------------
// Agent Gitu Core & Auth Models
// ---------------------------------------------------------------------------

#[allow(dead_code)]
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HealthStatus {
    pub status: String,
    pub uptime: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AuthStatus {
    pub required: bool,
    pub configured: bool,
    pub requires_email: bool,
    pub authenticated: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ErrorPayload {
    pub error: Option<String>,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Project {
    pub name: String,
    pub path: String,
    pub external: bool,
    /// True when the folder lives on a linked Local PC (laptop) instead of the server.
    pub local_pc: bool,
    pub peer_id: Option<String>,
    pub device_name: Option<String>,
    pub online: Option<bool>,
    pub preview_url: Option<String>,
    pub stack_label: Option<String>,
    pub app_title: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectsResponse {
    pub projects: Vec<Project>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub directory: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileListing {
    pub root: String,
    pub path: String,
    pub writable: bool,
    pub entries: Option<Vec<FileEntry>>,
    pub content: Option<String>,
    pub revision: Option<String>,
}

// ---------------------------------------------------------------------------
// Cowork / AI Teams Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeammateAvatar {
    pub color: Option<String>,
    pub kind: Option<String>,
    pub shape: Option<String>,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeammateRole {
    pub id: String,
    pub name: String,
    pub title: String,
    pub instructions: String,
    pub description: String,
    pub responsibilities: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeammatePersonality {
    pub tone: String,
    pub proactivity: String,
    pub communication_style: String,
    pub habits: String,
    pub traits: Vec<String>,
}

impl Default for TeammatePersonality {
    fn default() -> Self {
        Self {
            tone: "warm".to_string(),
            proactivity: "suggest".to_string(),
            communication_style: "concise".to_string(),
            habits: String::new(),
            traits: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Teammate {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub description: String,
    pub system_prompt: String,
    pub avatar: TeammateAvatar,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub skills: Vec<String>,
    pub roles: Vec<TeammateRole>,
    pub primary_role_id: Option<String>,
    pub personality: Option<TeammatePersonality>,
    pub allow_shell: bool,
    pub allow_writes: bool,
    pub allow_config: bool,
    pub use_host_computer: bool,
    pub allow_computer_switch: bool,
    pub cloud_connection_id: Option<String>,
    pub chief_of_staff: bool,
    pub delegate_only: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkSpace {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub is_default: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpacesResponse {
    pub spaces: Vec<CoworkSpace>,
    pub active_space_id: Option<String>,
    pub space: Option<CoworkSpace>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentMemoryEntry {
    pub id: String,
    pub claim: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub status: String,
    pub evidence: Option<String>,
    pub source_type: Option<String>,
    pub source: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentMemoryListResponse {
    pub count: usize,
    pub entries: Vec<AgentMemoryEntry>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UploadAvatarResponse {
    pub ok: bool,
    pub agent: Option<Teammate>,
    pub image_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RefinePromptResponse {
    pub ok: bool,
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateThreadResponse {
    pub thread: TeamThread,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamConversation {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub member_ids: Vec<String>,
    pub chief_id: Option<String>,
    pub updated_at: String,
    pub message_count: Option<i64>,
    pub empty: Option<bool>,
    pub open_request_count: Option<usize>,
    pub open_request_title: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LearnedItem {
    pub kind: String,
    pub title: String,
    pub detail: Option<String>,
    pub scope: Option<String>,
    pub staged_id: Option<String>,
    pub agent_id: Option<String>,
    pub agent_name: Option<String>,
    pub conversation_id: Option<String>,
    pub ts: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamMessage {
    pub id: String,
    pub seq: i64,
    pub role: String,
    pub agent_id: Option<String>,
    pub agent_name: Option<String>,
    pub text: String,
    pub ts: String,
    pub revision: i64,
    pub attempt: i64,
    pub status: String,
    pub via: Option<String>,
    pub artifact_ids: Option<Vec<String>>,
    pub referenced_message_ids: Option<Vec<String>>,
    pub learned: Vec<LearnedItem>,
}

impl TeamMessage {
    pub fn is_voice_only(&self) -> bool {
        self.via.as_deref() == Some("voice")
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamAppSuggestion {
    pub service: String,
    pub name: String,
    pub logo: Option<String>,
    pub reason: String,
    pub resume_work: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamCredentialField {
    pub id: String,
    pub label: String,
    pub secret: bool,
    pub required: bool,
    pub input_type: Option<String>,
    pub header: Option<String>,
    pub prefix: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamCredentialAuth {
    pub r#type: String,
    pub header: Option<String>,
    pub prefix: Option<String>,
    pub fields: Vec<TeamCredentialField>,
    pub token_url: Option<String>,
    pub grant_type: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamCredentialRequest {
    pub provider_hint: String,
    pub label: Option<String>,
    pub base_url: Option<String>,
    pub validation_path: Option<String>,
    pub documentation_url: Option<String>,
    pub connection_id: Option<String>,
    pub auth: Option<TeamCredentialAuth>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamBrowserAuthField {
    pub id: String,
    pub label: String,
    pub r#type: String,
    pub required: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamBrowserAuthTerm {
    pub id: String,
    pub label: String,
    pub url: Option<String>,
    pub required: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamBrowserAuthCard {
    pub origin: String,
    pub mode: String,
    pub icon_url: Option<String>,
    pub challenge_id: String,
    pub computer: String,
    pub expires_at: i64,
    pub fields: Vec<TeamBrowserAuthField>,
    pub terms: Vec<TeamBrowserAuthTerm>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamAppAction {
    pub service: String,
    pub account_id: String,
    pub tool: String,
    pub args: serde_json::Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkLocalAccessMeta {
    pub scope: String,
    pub peer_id: Option<String>,
    pub device_name: Option<String>,
    pub folder_path: Option<String>,
    pub needs_pairing: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamRequest {
    pub id: String,
    pub agent_id: String,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub app_connection: Option<TeamAppSuggestion>,
    pub credential: Option<Box<serde_json::value::RawValue>>,
    pub browser_auth: Option<Box<serde_json::value::RawValue>>,
    pub app_action: Option<TeamAppAction>,
    pub reviewed_action: Option<TeamAppAction>,
    pub permission: Option<String>,
    pub local_access: Option<CoworkLocalAccessMeta>,
    pub desktop_handoff: bool,
    pub delegated_gate: Option<String>,
    pub options: Vec<String>,
    pub recommended: Option<String>,
    pub status: String,
    pub response: Option<String>,
    pub resolved_by: Option<String>,
    pub resolved_by_label: Option<String>,
    pub created_at: String,
    pub hidden_at: Option<String>,
}

impl TeamRequest {
    pub fn is_open(&self) -> bool {
        (self.status.eq_ignore_ascii_case("open") || self.status.eq_ignore_ascii_case("pending"))
            && self.hidden_at.is_none()
    }

    pub fn is_settled(&self) -> bool {
        !self.status.eq_ignore_ascii_case("open") && !self.status.eq_ignore_ascii_case("pending")
    }

    pub fn credential_spec(&self) -> Option<TeamCredentialRequest> {
        self.credential
            .as_ref()
            .and_then(|v| serde_json::from_str(v.get()).ok())
    }

    pub fn credential_setup_json(&self) -> Option<String> {
        self.credential.as_ref().map(|v| v.get().to_string())
    }

    pub fn browser_auth_spec(&self) -> Option<TeamBrowserAuthCard> {
        self.browser_auth
            .as_ref()
            .and_then(|v| serde_json::from_str(v.get()).ok())
    }

    pub fn browser_auth_setup_json(&self) -> Option<String> {
        self.browser_auth.as_ref().map(|v| v.get().to_string())
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamProgress {
    pub agent_id: Option<String>,
    pub agent_name: String,
    pub text: Option<String>,
    pub reasoning: Option<String>,
    pub phase: Option<String>,
    pub tool: Option<String>,
    pub tool_ok: Option<bool>,
    pub detail: Option<String>,
    pub web_url: Option<String>,
    pub app_service: Option<String>,
    pub mcp_server: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamWorkItem {
    pub id: String,
    pub agent_name: String,
    pub tool: String,
    pub ok: bool,
    pub public_update: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamArtifact {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamThread {
    pub id: String,
    pub title: String,
    pub topic: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamFolder {
    pub id: String,
    pub path: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamWidget {
    pub id: String,
    pub conversation_id: String,
    pub title: String,
    pub icon: Option<String>,
    pub kind: String,
    pub data: Value,
    pub shared: bool,
    pub created_by_agent_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WidgetsResponse {
    pub widgets: Vec<TeamWidget>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SaveWidgetResponse {
    pub ok: bool,
    pub widget: TeamWidget,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamMissionBudget {
    pub max_cost_usd: f64,
    pub reserve_usd: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamMission {
    pub id: String,
    pub conversation_id: String,
    pub agent_id: String,
    pub goal: String,
    pub criteria: Vec<String>,
    pub criteria_met: Vec<bool>,
    pub status: String,
    pub progress: String,
    pub result: Option<String>,
    pub blockers: Option<String>,
    pub guidance: Vec<String>,
    pub turns: i64,
    pub max_turns: i64,
    pub budget: Option<TeamMissionBudget>,
    pub budget_spent_usd: Option<f64>,
    pub stopped_for_budget: bool,
    pub created_at: String,
    pub finished_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkCodingTask {
    pub run_id: String,
    pub goal: String,
    pub project: Option<String>,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub active_detail: Option<String>,
    pub active_file: Option<String>,
    pub steps_done: Option<u32>,
    pub steps_total: Option<u32>,
    pub files_changed_count: Option<u32>,
    pub needs_attention: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamView {
    pub messages: Vec<TeamMessage>,
    pub threads: Vec<TeamThread>,
    pub thread_id: Option<String>,
    pub folders: Vec<TeamFolder>,
    pub widgets: Vec<TeamWidget>,
    pub busy: bool,
    pub working: Option<String>,
    pub queued: i64,
    pub progress: Option<TeamProgress>,
    pub progresses: Vec<TeamProgress>,
    pub work_history: Vec<TeamWorkItem>,
    pub coding_tasks: Vec<CoworkCodingTask>,
    pub missions: Vec<TeamMission>,
    pub requests: Vec<TeamRequest>,
    pub artifacts: Vec<TeamArtifact>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamStreamFrame {
    pub progress_only: bool,
    pub messages: Vec<TeamMessage>,
    pub message_updates: Vec<TeamMessage>,
    pub removed_message_ids: Vec<String>,
    pub message_change_seq: i64,
    pub threads: Vec<TeamThread>,
    pub thread_id: Option<String>,
    pub folders: Vec<TeamFolder>,
    pub widgets: Vec<TeamWidget>,
    pub busy: bool,
    pub working: Option<String>,
    pub queued: i64,
    pub progress: Option<TeamProgress>,
    pub progresses: Vec<TeamProgress>,
    pub work_history: Vec<TeamWorkItem>,
    pub coding_tasks: Vec<CoworkCodingTask>,
    pub missions: Vec<TeamMission>,
    pub requests: Vec<TeamRequest>,
    pub artifacts: Vec<TeamArtifact>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentActivity {
    pub phase: Option<String>,
    pub tool: Option<String>,
    pub text: Option<String>,
    pub detail: Option<String>,
    pub tool_ok: Option<bool>,
    pub waiting: bool,
}

impl AgentActivity {
    pub fn label(&self) -> String {
        if let Some(t) = self.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            return t.to_string();
        }
        if self.waiting {
            return "Waiting for your answer".to_string();
        }
        match self.phase.as_deref() {
            Some("working") => {
                if let Some(tool) = self.tool.as_deref().filter(|s| !s.is_empty()) {
                    format!("Running {tool}…")
                } else {
                    "Working…".to_string()
                }
            }
            Some("responding") => "Responding…".to_string(),
            Some("reasoning") | Some("thinking") => "Thinking…".to_string(),
            _ => "Working…".to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentsResponse {
    pub agents: Vec<Teammate>,
    pub busy_agent_ids: Vec<String>,
    pub waiting_agent_ids: Vec<String>,
    pub agent_activities: HashMap<String, AgentActivity>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConversationsResponse {
    pub conversations: Vec<TeamConversation>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkHubSnapshot {
    pub agents: Vec<Teammate>,
    pub conversations: Vec<TeamConversation>,
    pub busy_agent_ids: Vec<String>,
    pub waiting_agent_ids: Vec<String>,
    pub agent_activities: HashMap<String, AgentActivity>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateConversationResponse {
    pub conversation: TeamConversation,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SaveTeammateResponse {
    pub agent: Teammate,
}

// ---------------------------------------------------------------------------
// Models, Schedules, Inbox, Skills, Apps, Usage, Runs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelBrandInfo {
    pub id: String,
    pub kind: String,
    pub icon_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelOption {
    pub id: String,
    pub label: Option<String>,
    pub name: Option<String>,
    pub provider: Option<String>,
    pub vision: bool,
    pub free: bool,
    pub brand: Option<ModelBrandInfo>,
}

impl ModelOption {
    pub fn display_label(&self) -> String {
        self.label
            .as_deref()
            .or(self.name.as_deref())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&self.id)
            .to_string()
    }

    pub fn resolved_brand_id(&self, fallback_provider: &str) -> String {
        if let Some(b) = self.brand.as_ref().filter(|b| !b.id.trim().is_empty()) {
            return b.id.clone();
        }
        infer_brand_id_from_model(&self.id, fallback_provider)
    }

    pub fn resolved_icon_url(&self, fallback_provider: &str) -> String {
        if let Some(b) = self.brand.as_ref().filter(|b| !b.icon_url.trim().is_empty()) {
            return b.icon_url.clone();
        }
        let bid = self.resolved_brand_id(fallback_provider);
        format!("/api/model-icons/lab/{bid}.svg")
    }
}

pub fn normalize_provider_brand_id(provider_id: &str) -> String {
    match provider_id.trim().to_ascii_lowercase().as_str() {
        "chatgpt" | "codex-cli" | "openai" => "openai",
        "claude-code" | "claude-cli" | "anthropic" => "anthropic",
        "gemini" | "gemini-cli" | "google" | "antigravity" => "google",
        "opencode-cli" | "opencode-zen" | "opencode-go" | "opencode" => "opencode",
        "github-copilot" => "github-copilot",
        "deepseek" => "deepseek",
        "alibaba" | "alibaba-cn" | "alibaba-token-plan" | "dashscope" | "qwen" => "alibaba",
        "openrouter" => "openrouter",
        "pikrouter" | "pikpam" => "pikrouter",
        "subq" | "subquadratic" => "subq",
        "xai" | "x-ai" => "xai",
        "groq" => "groq",
        "mistral" | "mistralai" => "mistral",
        "together" => "together",
        "fireworks" => "fireworks",
        "nvidia" => "nvidia",
        "ollama" => "ollama",
        "moonshot" | "moonshotai" => "moonshotai",
        "zhipu" | "zai" | "z-ai" => "zai",
        "minimax" => "minimax",
        other => other,
    }
    .to_string()
}

pub fn infer_brand_id_from_model(model_id: &str, fallback_provider: &str) -> String {
    let lc = model_id.trim().to_ascii_lowercase();
    let base = lc
        .strip_suffix(":free")
        .or_else(|| lc.strip_suffix(":tee"))
        .unwrap_or(lc.as_str());
    let leaf = base.rsplit('/').next().unwrap_or(base);
    if leaf.starts_with("claude") {
        "anthropic".into()
    } else if leaf.starts_with("gpt")
        || leaf.starts_with("chatgpt")
        || leaf.starts_with("o1")
        || leaf.starts_with("o3")
        || leaf.starts_with("o4")
        || leaf.contains("codex")
    {
        "openai".into()
    } else if leaf.starts_with("gemini") || leaf.starts_with("gemma") {
        "google".into()
    } else if leaf.starts_with("deepseek") {
        "deepseek".into()
    } else if leaf.starts_with("qwen") || leaf.starts_with("qwq") {
        "alibaba".into()
    } else if leaf.starts_with("glm") {
        "zai".into()
    } else if leaf.starts_with("kimi") {
        "moonshotai".into()
    } else if leaf.starts_with("grok") {
        "xai".into()
    } else if leaf.starts_with("llama") {
        "meta".into()
    } else if leaf.starts_with("mistral")
        || leaf.starts_with("codestral")
        || leaf.starts_with("pixtral")
        || leaf.starts_with("devstral")
        || leaf.starts_with("ministral")
    {
        "mistral".into()
    } else if leaf.starts_with("minimax") {
        "minimax".into()
    } else if leaf.starts_with("subq") {
        "subq".into()
    } else if leaf.starts_with("nemotron") {
        "nvidia".into()
    } else if leaf.starts_with("mimo") {
        "xiaomi".into()
    } else if leaf.starts_with("step-") {
        "stepfun".into()
    } else if leaf.starts_with("amazon") || leaf.starts_with("nova") {
        "amazon-bedrock".into()
    } else {
        normalize_provider_brand_id(fallback_provider)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelProviderInfo {
    pub id: String,
    pub label: String,
    pub brand: Option<ModelBrandInfo>,
    pub default_model: String,
    pub has_key: bool,
    pub auth: String,
    pub signed_in: bool,
    pub plan_type: Option<String>,
    pub error: Option<String>,
    pub available: bool,
    pub pi_native_subscription: bool,
    pub cli_command: Option<String>,
    pub cli_installed: Option<bool>,
    pub cli_installable: bool,
    pub cli_install_label: Option<String>,
    pub usable: bool,
    pub live: bool,
    pub custom: bool,
    pub base_url: String,
    pub tool_mode: String,
    pub key_env_vars: Vec<String>,
    pub models: Vec<ModelOption>,
}

impl ModelProviderInfo {
    /// True only when this provider has a configured API key or active OAuth sign-in.
    /// Providers without credentials MUST NOT appear in model pickers.
    pub fn is_connected(&self) -> bool {
        if self.auth == "cli-harness" {
            self.usable && self.available && self.signed_in && !self.models.is_empty()
        } else {
            self.usable || self.has_key || (self.signed_in && self.available)
        }
    }

    pub fn is_subscription(&self) -> bool {
        matches!(
            self.auth.as_str(),
            "chatgpt-subscription"
                | "claude-subscription"
                | "github-copilot-subscription"
                | "antigravity-subscription"
                | "cli-harness"
        )
    }

    pub fn resolved_brand_id(&self) -> String {
        if let Some(b) = self.brand.as_ref().filter(|b| !b.id.trim().is_empty()) {
            return b.id.clone();
        }
        normalize_provider_brand_id(&self.id)
    }

    pub fn resolved_icon_url(&self) -> String {
        if let Some(b) = self.brand.as_ref().filter(|b| !b.icon_url.trim().is_empty()) {
            return b.icon_url.clone();
        }
        let bid = self.resolved_brand_id();
        format!("/api/model-icons/provider/{bid}.svg")
    }

    pub fn primary_env_var(&self) -> Option<&str> {
        self.key_env_vars
            .first()
            .map(String::as_str)
            .filter(|s| !s.trim().is_empty())
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelSelection {
    pub provider: Option<String>,
    pub model: Option<String>,
    pub project_path: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModelsCatalogResponse {
    pub provider: Option<String>,
    pub model: Option<String>,
    pub selection: Option<ModelSelection>,
    pub models: Vec<ModelOption>,
    pub providers: Vec<ModelProviderInfo>,
}

impl ModelsCatalogResponse {
    /// Only providers that are actively connected (API key set or signed in) and expose models.
    pub fn connected_providers(&self) -> Vec<&ModelProviderInfo> {
        self.providers
            .iter()
            .filter(|p| p.is_connected() && !p.models.is_empty())
            .collect()
    }

    pub fn is_provider_connected(&self, provider_id: &str) -> bool {
        self.providers
            .iter()
            .any(|p| p.id == provider_id && p.is_connected())
    }

    /// Resolve `(brand_id, icon_url)` for a model ID (optionally scoped to a provider ID).
    pub fn resolve_model_brand(&self, provider_hint: Option<&str>, model_id: &str) -> (String, String) {
        if let Some(pid) = provider_hint.filter(|s| !s.trim().is_empty()) {
            if let Some(prov) = self.providers.iter().find(|p| p.id == pid) {
                if let Some(m) = prov.models.iter().find(|m| m.id == model_id) {
                    return (m.resolved_brand_id(&prov.id), m.resolved_icon_url(&prov.id));
                }
            }
        }
        for prov in &self.providers {
            if let Some(m) = prov.models.iter().find(|m| m.id == model_id) {
                return (m.resolved_brand_id(&prov.id), m.resolved_icon_url(&prov.id));
            }
        }
        let fallback_prov = provider_hint.unwrap_or("pikrouter");
        let bid = infer_brand_id_from_model(model_id, fallback_prov);
        (bid.clone(), format!("/api/model-icons/lab/{bid}.svg"))
    }

    pub fn effective_provider(&self) -> Option<String> {
        let sel_prov = self
            .selection
            .as_ref()
            .and_then(|s| s.provider.clone())
            .filter(|s| !s.is_empty() && self.is_provider_connected(s));
        sel_prov
            .or_else(|| {
                self.provider
                    .clone()
                    .filter(|s| !s.is_empty() && self.is_provider_connected(s))
            })
            .or_else(|| {
                self.providers
                    .iter()
                    .find(|p| p.is_connected())
                    .map(|p| p.id.clone())
            })
    }

    pub fn effective_model(&self) -> Option<String> {
        let prov = self.effective_provider()?;
        let saved_matches_prov = self
            .selection
            .as_ref()
            .and_then(|s| s.provider.as_deref())
            .is_none_or(|p| p.is_empty() || p == prov);
        let from_selection = if saved_matches_prov {
            self.selection
                .as_ref()
                .and_then(|s| s.model.clone())
                .filter(|s| !s.is_empty())
        } else {
            None
        };
        from_selection
            .or_else(|| {
                if self.provider.as_deref().is_none_or(|p| p.is_empty() || p == prov) {
                    self.model.clone().filter(|s| !s.is_empty())
                } else {
                    None
                }
            })
            .or_else(|| {
                self.providers
                    .iter()
                    .find(|p| p.id == prov)
                    .and_then(|p| {
                        if !p.default_model.is_empty() {
                            Some(p.default_model.clone())
                        } else {
                            p.models.first().map(|m| m.id.clone())
                        }
                    })
            })
    }
}

/// Delegatable coding specialist agent (from `/api/agents`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpecialistDef {
    pub id: String,
    pub name: String,
    pub role: String,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub created_at: Option<String>,
    pub builtin: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpecialistsResponse {
    pub agents: Vec<SpecialistDef>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SaveSpecialistResponse {
    pub ok: bool,
    pub agent: SpecialistDef,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProviderOAuthStartResponse {
    pub already_signed_in: bool,
    pub login_id: Option<String>,
    pub auth_url: Option<String>,
    pub url: Option<String>,
    pub user_code: Option<String>,
    pub needs_code: bool,
    pub instructions: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CliInstallResult {
    pub ok: bool,
    pub installed: bool,
    pub binary_path: Option<String>,
    pub output: String,
    pub error: Option<String>,
}

impl ProviderOAuthStartResponse {
    pub fn resolved_url(&self) -> Option<&str> {
        self.auth_url
            .as_deref()
            .or(self.url.as_deref())
            .filter(|s| !s.trim().is_empty())
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomProviderProfile {
    pub id: String,
    pub label: String,
    pub base_url: String,
    pub default_model: String,
    pub key_env_var: String,
    pub models: Vec<String>,
    pub tool_mode: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SaveCustomProviderResponse {
    pub ok: bool,
    pub profile: CustomProviderProfile,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ScheduleItem {
    pub id: String,
    pub source: String,
    pub source_id: String,
    pub title: String,
    pub goal: String,
    pub every: String,
    pub recurrence: String,
    pub at_time: Option<String>,
    pub days_of_week: Vec<i32>,
    pub run_at: Option<String>,
    pub timezone: Option<String>,
    pub enabled: bool,
    pub status: String,
    pub last_run_at: Option<String>,
    pub next_run_at: Option<String>,
    pub failures: i32,
    pub error: Option<String>,
    pub agent_id: Option<String>,
    pub agent_name: Option<String>,
    pub agent_color: Option<String>,
    pub agent_shape: Option<String>,
    pub conversation_id: Option<String>,
    pub conversation_title: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SchedulesResponse {
    pub ok: bool,
    pub id: Option<String>,
    pub message: Option<String>,
    pub timezone: String,
    pub has_project: bool,
    pub items: Vec<ScheduleItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxMessageImage {
    pub url: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxMessageReaction {
    pub emoji: String,
    pub actor_type: String,
    pub actor_id: String,
    pub actor_name: String,
    pub ts: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxActiveAgentStatus {
    pub agent_id: String,
    pub agent_name: String,
    pub phase: String,
    pub detail: String,
    pub tool: Option<String>,
    pub started_at: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxTypingParticipant {
    pub actor_type: String,
    pub actor_id: String,
    pub actor_name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxCodingCard {
    pub run_id: String,
    pub project_name: String,
    pub title: String,
    pub status: String,
    pub files_changed: Vec<String>,
    pub preview_url: Option<String>,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxFileEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxFilesListResponse {
    pub project_name: String,
    pub path: String,
    pub entries: Vec<InboxFileEntry>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxFileReadResponse {
    pub project_name: String,
    pub path: String,
    pub content: String,
    pub line_count: usize,
    pub truncated: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxRoom {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub member_ids: Vec<String>,
    pub active_agent_ids: Vec<String>,
    pub agent_trigger_mode: String,
    pub tool_policy_override: Option<String>,
    pub project_path: Option<String>,
    pub project_name: Option<String>,
    pub project_collaboration: bool,
    pub memory_mode: String,
    pub guest_can_run_code: bool,
    pub guest_can_view_files: bool,
    pub has_web_preview: bool,
    pub preview_url: Option<String>,
    pub active_project_run_count: i32,
    pub open_task_count: i32,
    pub pending_approval_count: i32,
    pub note_count: i32,
    pub notes_visibility: String,
    pub active_agent_turn_ids: Vec<String>,
    pub active_agents: Vec<InboxActiveAgentStatus>,
    pub typing: Vec<InboxTypingParticipant>,
    pub watching: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxAgentBrief {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub avatar: Option<TeammateAvatar>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxMemberBrief {
    pub id: String,
    pub name: String,
    pub email: String,
    pub role: String,
    pub status: String,
    pub tool_policy: String,
    pub allowed_agent_ids: Vec<String>,
    pub joined_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxInviteItem {
    pub id: String,
    pub code: Option<String>,
    pub pikpam_invite_url: Option<String>,
    pub label: Option<String>,
    pub scope_type: String,
    pub room_id: Option<String>,
    pub target_email: Option<String>,
    pub tool_policy: String,
    pub max_uses: i32,
    pub used_count: i32,
    pub expires_at: Option<String>,
    pub revoked_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxProjectBrief {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxMessage {
    pub id: String,
    pub room_id: String,
    pub seq: i64,
    pub sender_type: String,
    pub sender_id: String,
    pub sender_name: String,
    pub text: String,
    pub visibility: Option<String>,
    pub images: Vec<InboxMessageImage>,
    pub coding_card: Option<InboxCodingCard>,
    pub reactions: Vec<InboxMessageReaction>,
    pub ts: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxStateResponse {
    pub role: String,
    pub workspace_name: String,
    pub workspace_url: Option<String>,
    pub pikpam_configured: Option<bool>,
    pub member: Option<InboxMemberBrief>,
    pub rooms: Vec<InboxRoom>,
    pub agents: Vec<InboxAgentBrief>,
    pub members: Vec<InboxMemberBrief>,
    pub invites: Vec<InboxInviteItem>,
    pub projects: Vec<InboxProjectBrief>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxMessagesResponse {
    pub messages: Vec<InboxMessage>,
    pub active_agent_turn_ids: Vec<String>,
    pub active_agents: Vec<InboxActiveAgentStatus>,
    pub typing: Vec<InboxTypingParticipant>,
    pub watching: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SkillItem {
    pub name: String,
    pub description: String,
    pub instructions: String,
    pub scope: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SkillsResponse {
    pub skills: Vec<SkillItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedAppAuthField {
    pub name: String,
    pub label: String,
    pub r#type: String,
    pub description: Option<String>,
    pub required: bool,
    pub secret: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedAppAuthConfig {
    pub id: String,
    pub scheme: String,
    pub managed: bool,
    pub fields: Vec<ConnectedAppAuthField>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedAppPermission {
    pub id: String,
    pub agent_id: String,
    pub agent_name: String,
    pub service: String,
    pub account_id: String,
    pub tool: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedServiceItem {
    pub slug: String,
    pub name: String,
    pub description: Option<String>,
    pub logo: Option<String>,
    pub status: Option<String>,
    pub account_id: Option<String>,
    pub auth_configs: Vec<ConnectedAppAuthConfig>,
    pub auth_schemes: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedAppAccount {
    pub id: String,
    pub toolkit: String,
    pub status: String,
    pub disabled: bool,
    pub connection_issue: Option<String>,
    pub alias: Option<String>,
    pub address: Option<String>,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedMailSection {
    pub accounts: Vec<ConnectedAppAccount>,
    pub available: Vec<ConnectedAppAccount>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectedAppsResponse {
    pub configured: bool,
    pub can_configure: Option<bool>,
    pub key_storage: Option<String>,
    pub agent_id: Option<String>,
    pub cursor: Option<String>,
    pub account_status_incomplete: bool,
    pub catalog_unavailable: bool,
    pub services: Vec<ConnectedServiceItem>,
    pub accounts: Vec<ConnectedAppAccount>,
    pub available_accounts: Vec<ConnectedAppAccount>,
    pub app_permissions: Vec<ConnectedAppPermission>,
    pub mail: ConnectedMailSection,
}

impl ConnectedAppsResponse {
    pub fn all_assigned_accounts(&self) -> Vec<&ConnectedAppAccount> {
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for acc in self.accounts.iter().chain(self.mail.accounts.iter()) {
            if seen.insert(acc.id.as_str()) {
                out.push(acc);
            }
        }
        out
    }

    pub fn all_available_accounts(&self) -> Vec<&ConnectedAppAccount> {
        let assigned: std::collections::HashSet<&str> = self
            .accounts
            .iter()
            .chain(self.mail.accounts.iter())
            .map(|a| a.id.as_str())
            .collect();
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for acc in self.available_accounts.iter().chain(self.mail.available.iter()) {
            if !assigned.contains(acc.id.as_str()) && seen.insert(acc.id.as_str()) {
                out.push(acc);
            }
        }
        out
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageCredits {
    pub available: Option<f64>,
    pub balance: Option<f64>,
    pub usd_value: Option<f64>,
    pub credit_rate: Option<String>,
    pub lifetime_spent_credits: Option<f64>,
    pub total_usage_calls: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageTokens {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_tokens: u64,
    pub messages: u64,
    pub sessions: i64,
    pub cowork_turns: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageSummaryResponse {
    pub credits: Option<UsageCredits>,
    pub tokens: UsageTokens,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailAccountInfo {
    pub id: String,
    pub label: String,
    pub address: String,
    pub provider: String,
    pub status: String,
    pub created_at: String,
    pub watch_inbox: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailAccountsResponse {
    pub accounts: Vec<MailAccountInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailFolderInfo {
    pub path: String,
    pub name: String,
    pub special_use: Option<String>,
    pub delimiter: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailFoldersResponse {
    pub folders: Vec<MailFolderInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailMessageSummary {
    pub uid: u64,
    pub from: String,
    pub to: String,
    pub subject: String,
    pub date: String,
    pub seen: bool,
    pub draft: bool,
    pub flagged: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailMessagesResponse {
    pub folder: String,
    pub messages: Vec<MailMessageSummary>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailAttachmentInfo {
    pub filename: String,
    pub size: u64,
    pub content_type: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailMessageDetail {
    pub uid: u64,
    pub folder: String,
    pub from: String,
    pub to: String,
    pub cc: String,
    pub message_id: Option<String>,
    pub in_reply_to: Option<String>,
    pub subject: String,
    pub date: String,
    pub seen: bool,
    pub attachments: Vec<MailAttachmentInfo>,
    pub body: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailSendResult {
    pub sent: Option<bool>,
    pub status: Option<String>,
    pub message_id: Option<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerBrowserState {
    pub available: bool,
    pub url: String,
    pub title: String,
    pub can_back: bool,
    pub can_forward: bool,
    pub loading: bool,
    pub control: String,
    pub driving: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerBrowserScreenshotPayload {
    pub png_base64: String,
    pub mime: String,
    pub state: Option<ServerBrowserState>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerBrowserFrameResponse {
    pub screenshot: Option<ServerBrowserScreenshotPayload>,
    pub control: String,
    pub live: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerBrowserActionResponse {
    pub ok: Option<bool>,
    pub state: Option<ServerBrowserState>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunUsage {
    pub cost_usd: Option<f64>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingApproval {
    pub id: String,
    pub tool: String,
    pub why: String,
    pub summary: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlanStepItem {
    pub description: String,
    pub verification: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingPlanReview {
    pub id: String,
    pub criteria: Vec<String>,
    pub steps: Vec<PlanStepItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClarificationQuestion {
    pub question: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingQuestions {
    pub id: String,
    pub questions: Vec<ClarificationQuestion>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectionSetupHint {
    pub label: Option<String>,
    pub base_url: Option<String>,
    pub documentation_url: Option<String>,
    pub validation_path: Option<String>,
    pub validation_capability: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectionCredentialTarget {
    pub kind: String,
    pub provider: String,
    pub env_var: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectionRequirement {
    pub prerequisite_id: String,
    pub description: String,
    pub required_for: String,
    pub provider_hint: Option<String>,
    pub capabilities: Vec<String>,
    pub setup: Option<ConnectionSetupHint>,
    pub request_type: String,
    pub existing_connection_id: Option<String>,
    pub required_fields: Vec<String>,
    pub credential_target: Option<ConnectionCredentialTarget>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingConnection {
    pub id: String,
    pub requirement: Option<ConnectionRequirement>,
    pub requested_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VerificationReportItem {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub passed: bool,
    pub exit_code: Option<i32>,
    pub command: Option<String>,
    pub output_excerpt: Option<String>,
    pub authority: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BrowserActivitySummary {
    pub total: u32,
    pub successful: u32,
    pub screenshots: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunReport {
    pub summary: String,
    pub verification: Vec<String>,
    pub verification_details: Vec<VerificationReportItem>,
    pub browser_activity: Option<BrowserActivitySummary>,
    pub files_changed: Vec<String>,
    pub blockers: Option<Vec<String>>,
    pub status: Option<String>,
    pub changes: Vec<String>,
    pub evidence: Vec<String>,
    pub remaining_risks: Vec<String>,
    pub follow_ups: Vec<String>,
    pub learned: Vec<LearnedItem>,
    pub execution_report_only: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime: String,
    pub kind: String,
    pub download_url: String,
    pub preview_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Run {
    pub run_id: String,
    pub goal: String,
    pub status: String,
    pub started_at: String,
    pub working_since: Option<String>,
    pub finished_at: Option<String>,
    pub task_id: Option<String>,
    pub project: Option<String>,
    pub project_path: Option<String>,
    pub worktree_path: Option<String>,
    pub branch: Option<String>,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub mode: Option<String>,
    pub error: Option<String>,
    pub tagged_folders: Vec<String>,
    pub writable_folders: Vec<String>,
    pub pending_approvals: Vec<PendingApproval>,
    pub pending_plan_review: Option<PendingPlanReview>,
    pub pending_questions: Option<PendingQuestions>,
    pub pending_connection: Option<PendingConnection>,
    pub usage: Option<RunUsage>,
    pub report: Option<RunReport>,
    pub files: Vec<RunFile>,
}

impl Run {
    pub fn is_running(&self) -> bool {
        self.status == "running" || self.status == "waiting_for_model"
    }

    pub fn needs_input(&self) -> bool {
        !self.pending_approvals.is_empty()
            || self.pending_plan_review.is_some()
            || self.pending_questions.is_some()
            || self.pending_connection.is_some()
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunEvent {
    pub i: i64,
    pub t: String,
    pub text: String,
    pub typed: Option<Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunFrame {
    pub seq: i64,
    pub t: String,
    pub typed: Option<Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EventPage {
    pub session: Run,
    pub events: Vec<RunEvent>,
    pub cursor: i64,
    pub more: bool,
    pub native_frames: Vec<RunFrame>,
    pub frame_cursor: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunFoldersResponse {
    pub folders: Vec<String>,
    pub writable_folders: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StartRunResponse {
    pub run_id: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RunCheckpoint {
    pub id: String,
    pub label: String,
    pub r#ref: String,
    pub created_at: String,
    pub step: Option<i64>,
    pub files: Option<usize>,
    pub changed_files: Option<usize>,
    pub changed_file_names: Vec<String>,
    pub sealed_at: Option<String>,
    pub restored_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CheckpointsResponse {
    pub checkpoints: Vec<RunCheckpoint>,
}

// ---------------------------------------------------------------------------
// Git Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GitChangedFile {
    pub path: String,
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GitStatus {
    pub root: String,
    pub is_repo: bool,
    pub branch: String,
    pub clean: bool,
    pub ahead: i32,
    pub behind: i32,
    pub changed: Vec<GitChangedFile>,
    pub staged: Vec<String>,
    pub modified: Vec<String>,
    pub untracked: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GitDiffResponse {
    pub diff: String,
}

// ---------------------------------------------------------------------------
// Settings Console, Chief, Vault, Connections, MCP, Local Link, Host Desktop
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CodingPermissions {
    pub access: String,
}

impl Default for CodingPermissions {
    fn default() -> Self {
        Self {
            access: "ask".to_string(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefPreset {
    pub id: String,
    pub label: String,
    pub description: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefAnswerRule {
    pub id: String,
    pub pattern: String,
    pub answer: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefCommandRule {
    pub id: String,
    pub prefix: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefSettingsData {
    pub preset: String,
    pub advisor_enabled: bool,
    pub answer_rules: Vec<ChiefAnswerRule>,
    pub command_rules: Vec<ChiefCommandRule>,
}

impl Default for ChiefSettingsData {
    fn default() -> Self {
        Self {
            preset: "balanced".to_string(),
            advisor_enabled: true,
            answer_rules: Vec::new(),
            command_rules: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefSettingsResponse {
    pub settings: ChiefSettingsData,
    pub presets: Vec<ChiefPreset>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefDecisionPayload {
    pub action: String,
    pub answer: Option<String>,
    pub reason: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefDecisionItem {
    pub id: String,
    pub at: String,
    pub surface: String,
    pub source: String,
    pub summary: String,
    pub decision: ChiefDecisionPayload,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChiefDecisionsResponse {
    pub decisions: Vec<ChiefDecisionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultPolicy {
    pub agent_access_enabled: bool,
    pub enforce_site_match: bool,
    pub block_insecure_http: bool,
}

impl Default for PersonalVaultPolicy {
    fn default() -> Self {
        Self {
            agent_access_enabled: true,
            enforce_site_match: false,
            block_insecure_http: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultFieldSummary {
    pub field: String,
    pub label: String,
    pub secret: bool,
    pub preview: Option<String>,
    pub has_value: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultItemMeta {
    pub id: String,
    pub category: String,
    pub label: String,
    pub sites: Vec<String>,
    pub summary: String,
    pub card_brand: Option<String>,
    pub card_last4: Option<String>,
    pub fields: Vec<PersonalVaultFieldSummary>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultCustomField {
    pub key: String,
    pub label: String,
    pub value: String,
    pub secret: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultFields {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cardholder_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub card_number: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exp_month: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exp_year: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cvv: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub billing_zip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub billing_address: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address_line1: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address_line2: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub city: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub postal_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub company: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_fields: Option<Vec<PersonalVaultCustomField>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultItemFull {
    pub id: String,
    pub category: String,
    pub label: String,
    pub sites: Vec<String>,
    pub fields: PersonalVaultFields,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultRevealResponse {
    pub item: PersonalVaultItemFull,
    pub meta: Option<PersonalVaultItemMeta>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonalVaultListResponse {
    pub items: Vec<PersonalVaultItemMeta>,
    pub policy: PersonalVaultPolicy,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomConnectionOperation {
    pub id: String,
    pub label: String,
    pub capability: String,
    pub method: String,
    pub path: String,
    pub risk: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomConnectionProfile {
    pub id: String,
    pub label: String,
    pub provider: String,
    pub base_url: String,
    pub documentation_url: Option<String>,
    pub auth: Option<Value>,
    pub capabilities: Vec<String>,
    pub operations: Vec<CustomConnectionOperation>,
    pub status: Option<String>,
    pub last_validated_at: Option<String>,
    pub last_validation_status: Option<String>,
    pub has_credential: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomConnectionsResponse {
    pub connections: Vec<CustomConnectionProfile>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct McpServerItem {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct McpToolItem {
    pub server: String,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct McpResponse {
    pub servers: Vec<McpServerItem>,
    pub tools: Vec<McpToolItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamProfileData {
    pub name: String,
    pub about: String,
    pub preferences: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TeamProfileResponse {
    pub profile: TeamProfileData,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingSkillItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub agent_name: String,
    pub source: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingSkillsResponse {
    pub pending: Vec<PendingSkillItem>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkLearningJob {
    pub id: String,
    pub every: String,
    pub enabled: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkLearningResponse {
    pub mode: String,
    pub consolidate: bool,
    pub review: bool,
    pub review_every: String,
    pub skill_approval: bool,
    pub jobs: Vec<CoworkLearningJob>,
    pub recent: Vec<LearnedItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkProactivitySettings {
    pub enabled: bool,
    pub auto_review: bool,
    pub quiet_start: i32,
    pub quiet_end: i32,
    pub morning_hour: i32,
    pub evening_hour: i32,
    pub daily_notifications: i32,
    pub daily_model_calls: i32,
    pub daily_cost_usd: f64,
    pub daily_jobs: i32,
    pub timezone: String,
}

impl Default for CoworkProactivitySettings {
    fn default() -> Self {
        Self {
            enabled: false,
            auto_review: false,
            quiet_start: 22,
            quiet_end: 7,
            morning_hour: 8,
            evening_hour: 18,
            daily_notifications: 6,
            daily_model_calls: 12,
            daily_cost_usd: 1.0,
            daily_jobs: 10,
            timezone: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkProactivityDaily {
    pub notifications: i64,
    pub calls: i64,
    pub jobs: i64,
    pub cost_usd: f64,
    pub unpriced_calls: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkProactivityReview {
    pub agent_id: String,
    pub agent_name: String,
    pub status: Option<String>,
    pub last_success_at: Option<String>,
    pub error: Option<String>,
    pub next_retry_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CoworkProactivityResponse {
    pub assistant_id: Option<String>,
    pub conversation_id: Option<String>,
    pub settings: CoworkProactivitySettings,
    pub daily: CoworkProactivityDaily,
    pub reviews: Vec<CoworkProactivityReview>,
    pub delivery: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkPolicy {
    pub allow_read_files: bool,
    pub allow_writes: bool,
    pub allow_commands: bool,
    pub allow_open_url: bool,
    pub allow_screen_control: bool,
    pub allow_agent_chat: bool,
    pub allowed_folders: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkPeer {
    pub id: String,
    pub device_name: String,
    pub online: bool,
    pub platform: Option<String>,
    pub hostname: Option<String>,
    pub shared_folders: Vec<String>,
    pub policy: LocalLinkPolicy,
    pub last_seen_at: Option<String>,
    pub screen_control_supported: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkHub {
    pub peers: Vec<LocalLinkPeer>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkClientStatus {
    pub configured: bool,
    pub enabled: bool,
    pub connected: bool,
    pub device_name: String,
    pub cloud_url: Option<String>,
    pub last_error: Option<String>,
    pub policy: LocalLinkPolicy,
    pub shared_folders: Vec<String>,
}

fn deserialize_opt_string_or_number<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    Ok(match val {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(s),
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(other) => Some(other.to_string()),
    })
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkPairCodeResponse {
    pub ok: bool,
    pub code: String,
    pub bundle: String,
    pub cloud_url: String,
    #[serde(deserialize_with = "deserialize_opt_string_or_number")]
    pub expires_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkStatusResponse {
    pub hub: LocalLinkHub,
    pub client: LocalLinkClientStatus,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkActionResultResponse {
    pub ok: bool,
    pub error: Option<String>,
    pub client: Option<LocalLinkClientStatus>,
    pub hub: Option<LocalLinkHub>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocalLinkTestResponse {
    pub ok: bool,
    pub latency_ms: Option<i64>,
    pub output: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HostDesktopSettingsResponse {
    pub supported: bool,
    pub platform: String,
    pub active: bool,
    pub enabled: bool,
    pub auto_open_live_bar: bool,
    pub mouse_yield: bool,
}

// ---------------------------------------------------------------------------
// Agent Computer / Live Screen Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ComputerHandoff {
    pub reason: Option<String>,
    pub request_id: Option<String>,
    pub requested_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentComputerStatus {
    pub agent_id: String,
    pub state: String,
    pub control: Option<String>,
    pub use_host_computer: bool,
    pub handoff: Option<ComputerHandoff>,
    pub label: Option<String>,
    pub detail: Option<String>,
    pub error: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ComputersStreamPayload {
    pub computers: Vec<AgentComputerStatus>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ComputerActionResponse {
    pub computer: Option<AgentComputerStatus>,
    pub ok: Option<bool>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ComputerScreenshotResponse {
    pub computer: Option<AgentComputerStatus>,
    pub image_base64: Option<String>,
    pub png_base64: Option<String>,
    pub mime_type: Option<String>,
    pub captured_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxRoomNote {
    pub id: String,
    pub room_id: String,
    pub kind: String,
    pub title: String,
    pub content: String,
    pub created_by_name: String,
    pub shared_to_chat: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxRoomTask {
    pub id: String,
    pub room_id: String,
    pub title: String,
    pub description: Option<String>,
    pub kind: String,
    pub status: String,
    pub assignee: Option<String>,
    pub project_path: Option<String>,
    pub requested_by_type: String,
    pub requested_by_name: String,
    pub code_run_id: Option<String>,
    pub code_run_status: Option<String>,
    pub delegation_summary: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxLiveProjectRun {
    pub run_id: String,
    pub task_id: Option<String>,
    pub title: String,
    pub goal: String,
    pub project_name: String,
    pub project_path: Option<String>,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub started_by_name: String,
    pub live_step: String,
    pub recent_steps: Vec<String>,
    pub files_changed: Vec<String>,
    pub summary: String,
    pub screenshots: Vec<InboxMessageImage>,
    pub preview_url: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxWorkspaceResponse {
    pub notes_visibility: String,
    pub memory_mode: String,
    pub guest_can_run_code: bool,
    pub guest_can_view_files: bool,
    pub can_view_files: bool,
    pub can_run_code: bool,
    pub project_path: Option<String>,
    pub project_name: Option<String>,
    pub project_collaboration: bool,
    pub has_web_preview: bool,
    pub preview_url: Option<String>,
    pub screenshots: Vec<InboxMessageImage>,
    pub live_runs: Vec<InboxLiveProjectRun>,
    pub notes: Vec<InboxRoomNote>,
    pub tasks: Vec<InboxRoomTask>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InboxCreateRoomResponse {
    pub room: InboxRoom,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ConnectAppResponse {
    pub url: Option<String>,
    pub redirect_url: Option<String>,
    pub account_id: Option<String>,
    pub status: Option<String>,
}

// ---------------------------------------------------------------------------
// Workflow Node-Graph Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum WorkflowNodeKind {
    Trigger,
    #[default]
    Agent,
    Output,
    Condition,
    HttpRequest,
    Transform,
    CodingTask,
    Delay,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WorkflowNode {
    pub id: String,
    pub kind: WorkflowNodeKind,
    pub title: String,
    pub x: f32,
    pub y: f32,
    // Trigger fields
    pub trigger_type: String,
    pub recurrence: String,
    pub days_label: String,
    pub at_time: String,
    pub test_input: String,
    pub trigger_app_slug: String,
    pub trigger_app_name: String,
    pub trigger_app_account_id: String,
    pub trigger_app_event: String,
    pub trigger_app_tool: String,
    pub trigger_poll_minutes: u32,
    pub trigger_filter: String,
    pub trigger_mail_account_id: String,
    pub trigger_inbox_room_id: String,
    pub trigger_project_path: String,
    pub trigger_webhook_token: String,
    pub trigger_webhook_url: String,
    // Agent fields
    pub prompt: String,
    pub agent_id: String,
    pub agent_name: String,
    pub agent_color: String,
    pub agent_shape: String,
    pub model_provider: String,
    pub model_label: String,
    // Output fields
    pub output_type: String,
    pub output_title: String,
    pub output_body: String,
    pub output_target_conv_id: String,
    pub output_email_to: String,
    pub output_inbox_room_id: String,
    // Condition fields
    pub condition_expr: String,
    // HTTP Request tool fields
    pub http_method: String,
    pub http_url: String,
    pub http_body: String,
    pub http_auth_header: String,
    // Transform tool fields
    pub transform_op: String,
    pub transform_arg: String,
    // Coding Task tool fields
    pub coding_project_path: String,
    pub coding_mode: String,
    // Delay tool fields
    pub delay_seconds: u64,
}

impl Default for WorkflowNode {
    fn default() -> Self {
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            kind: WorkflowNodeKind::Agent,
            title: "Agent".to_string(),
            x: 0.0,
            y: 0.0,
            trigger_type: "Schedule".to_string(),
            recurrence: "Daily".to_string(),
            days_label: "Every day".to_string(),
            at_time: "08:00".to_string(),
            test_input: String::new(),
            trigger_app_slug: String::new(),
            trigger_app_name: String::new(),
            trigger_app_account_id: String::new(),
            trigger_app_event: String::new(),
            trigger_app_tool: String::new(),
            trigger_poll_minutes: 5,
            trigger_filter: String::new(),
            trigger_mail_account_id: String::new(),
            trigger_inbox_room_id: String::new(),
            trigger_project_path: String::new(),
            trigger_webhook_token: String::new(),
            trigger_webhook_url: String::new(),
            prompt: String::new(),
            agent_id: String::new(),
            agent_name: "Assistant".to_string(),
            agent_color: "#ec4899".to_string(),
            agent_shape: "pill".to_string(),
            model_provider: String::new(),
            model_label: "Default model".to_string(),
            output_type: "Notification".to_string(),
            output_title: "Workflow output".to_string(),
            output_body: String::new(),
            output_target_conv_id: String::new(),
            output_email_to: String::new(),
            output_inbox_room_id: String::new(),
            condition_expr: "not_empty".to_string(),
            http_method: "GET".to_string(),
            http_url: "https://api.github.com/zen".to_string(),
            http_body: String::new(),
            http_auth_header: String::new(),
            transform_op: "Template".to_string(),
            transform_arg: "{{input}}".to_string(),
            coding_project_path: String::new(),
            coding_mode: "agent".to_string(),
            delay_seconds: 5,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum WorkflowNodeRunState {
    #[default]
    Idle,
    Running,
    Done,
    Skipped,
    Failed,
}

#[derive(Debug, Clone, Default)]
pub struct WorkflowStepLog {
    pub node_id: String,
    pub node_title: String,
    pub kind: WorkflowNodeKind,
    pub state: WorkflowNodeRunState,
    pub output: String,
    pub duration_ms: Option<u64>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkflowEdge {
    pub id: String,
    pub from_node: String,
    pub to_node: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum CanvasAnnotationKind {
    Stroke { points: Vec<[f32; 2]>, color: [u8; 3] },
    Note { x: f32, y: f32, text: String },
    Text { x: f32, y: f32, text: String },
    Comment { x: f32, y: f32, text: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanvasAnnotation {
    pub id: String,
    pub kind: CanvasAnnotationKind,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowAppEventPreset {
    pub id: String,
    pub app_slug: String,
    pub app_name: String,
    pub event_key: String,
    pub label: String,
    pub description: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowTriggerRecord {
    pub id: String,
    pub workflow_id: String,
    pub workflow_name: String,
    pub trigger_type: String,
    pub enabled: bool,
    pub app_slug: Option<String>,
    pub app_name: Option<String>,
    pub account_id: Option<String>,
    pub app_event: Option<String>,
    pub tool_slug: Option<String>,
    pub poll_interval_minutes: u32,
    pub mail_account_id: Option<String>,
    pub inbox_room_id: Option<String>,
    pub project_path: Option<String>,
    pub webhook_token: Option<String>,
    pub webhook_url: Option<String>,
    pub filter_text: Option<String>,
    pub agent_id: Option<String>,
    pub goal: Option<String>,
    pub initialized: bool,
    pub last_checked_at: Option<String>,
    pub last_triggered_at: Option<String>,
    pub last_error: Option<String>,
    pub trigger_count: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowTriggerEventRecord {
    pub id: String,
    pub trigger_id: String,
    pub workflow_id: String,
    pub workflow_name: String,
    pub trigger_type: String,
    pub source_label: String,
    pub summary: String,
    pub payload_text: String,
    pub fired_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowTriggersResponse {
    pub triggers: Vec<WorkflowTriggerRecord>,
    pub events: Vec<WorkflowTriggerEventRecord>,
    pub presets: Vec<WorkflowAppEventPreset>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowTriggerUpsertResponse {
    pub trigger: WorkflowTriggerRecord,
    pub triggers: Vec<WorkflowTriggerRecord>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkflowTriggerTestResponse {
    pub ok: bool,
    pub event: Option<WorkflowTriggerEventRecord>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum CanvasTool {
    #[default]
    Select,
    Hand,
    Pencil,
    Note,
    Comment,
    Text,
    Search,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WorkflowGraph {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub source: Option<String>,
    pub source_id: Option<String>,
    pub nodes: Vec<WorkflowNode>,
    pub edges: Vec<WorkflowEdge>,
    pub annotations: Vec<CanvasAnnotation>,
}

impl Default for WorkflowGraph {
    fn default() -> Self {
        Self::default_morning_brief()
    }
}

impl WorkflowGraph {
    pub fn default_morning_brief() -> Self {
        let trigger_id = "node-trigger-1".to_string();
        let agent_id = "node-agent-1".to_string();
        let output_id = "node-output-1".to_string();
        Self {
            id: "morning-brief".to_string(),
            name: "Morning brief".to_string(),
            enabled: false,
            source: None,
            source_id: None,
            nodes: vec![
                WorkflowNode {
                    id: trigger_id.clone(),
                    kind: WorkflowNodeKind::Trigger,
                    title: "Trigger".to_string(),
                    x: 80.0,
                    y: 230.0,
                    trigger_type: "Schedule".to_string(),
                    recurrence: "Daily".to_string(),
                    days_label: "Every day".to_string(),
                    at_time: "08:00".to_string(),
                    ..Default::default()
                },
                WorkflowNode {
                    id: agent_id.clone(),
                    kind: WorkflowNodeKind::Agent,
                    title: "Agent".to_string(),
                    x: 430.0,
                    y: 195.0,
                    prompt: "Find news from the last day about these topics: AI, startups. Write the 5 most important items, one line each, with a link.".to_string(),
                    agent_name: "Assistant".to_string(),
                    agent_color: "#ec4899".to_string(),
                    agent_shape: "pill".to_string(),
                    model_label: "Default model".to_string(),
                    ..Default::default()
                },
                WorkflowNode {
                    id: output_id.clone(),
                    kind: WorkflowNodeKind::Output,
                    title: "Output".to_string(),
                    x: 810.0,
                    y: 230.0,
                    output_type: "Notification".to_string(),
                    output_title: "Morning brief".to_string(),
                    output_body: String::new(),
                    ..Default::default()
                },
            ],
            edges: vec![
                WorkflowEdge {
                    id: "edge-1".to_string(),
                    from_node: trigger_id,
                    to_node: agent_id.clone(),
                },
                WorkflowEdge {
                    id: "edge-2".to_string(),
                    from_node: agent_id,
                    to_node: output_id,
                },
            ],
            annotations: Vec::new(),
        }
    }

    pub fn new_starter(
        index: usize,
        agents: &[Teammate],
        default_provider: &str,
        default_model: &str,
    ) -> Self {
        let trigger_id = format!("trig-{}", uuid::Uuid::new_v4().simple());
        let agent_id_node = format!("agent-{}", uuid::Uuid::new_v4().simple());
        let output_id = format!("out-{}", uuid::Uuid::new_v4().simple());
        let first_agent = agents.first();
        let name = format!("Workflow {index}");
        Self {
            id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
            name: name.clone(),
            enabled: false,
            source: None,
            source_id: None,
            nodes: vec![
                WorkflowNode {
                    id: trigger_id.clone(),
                    kind: WorkflowNodeKind::Trigger,
                    title: "Trigger".into(),
                    x: 70.0,
                    y: 200.0,
                    trigger_type: "Schedule".into(),
                    recurrence: "Daily".into(),
                    days_label: "Every day".into(),
                    at_time: "09:00".into(),
                    ..Default::default()
                },
                WorkflowNode {
                    id: agent_id_node.clone(),
                    kind: WorkflowNodeKind::Agent,
                    title: "Agent".into(),
                    x: 410.0,
                    y: 165.0,
                    prompt: "Summarize today's priorities and highlight any urgent blockers.".into(),
                    agent_id: first_agent.map(|a| a.id.clone()).unwrap_or_default(),
                    agent_name: first_agent
                        .map(|a| a.name.clone())
                        .unwrap_or_else(|| "Assistant".into()),
                    agent_color: first_agent
                        .and_then(|a| a.avatar.color.clone())
                        .unwrap_or_else(|| "#8b5cf6".into()),
                    agent_shape: first_agent
                        .and_then(|a| a.avatar.shape.clone())
                        .unwrap_or_else(|| "orb".into()),
                    model_provider: default_provider.to_string(),
                    model_label: if default_model.trim().is_empty() {
                        "Default model".into()
                    } else {
                        default_model.to_string()
                    },
                    ..Default::default()
                },
                WorkflowNode {
                    id: output_id.clone(),
                    kind: WorkflowNodeKind::Output,
                    title: "Output".into(),
                    x: 790.0,
                    y: 200.0,
                    output_type: "Notification".into(),
                    output_title: name,
                    output_body: String::new(),
                    ..Default::default()
                },
            ],
            edges: vec![
                WorkflowEdge {
                    id: format!("e1-{}", uuid::Uuid::new_v4().simple()),
                    from_node: trigger_id,
                    to_node: agent_id_node.clone(),
                },
                WorkflowEdge {
                    id: format!("e2-{}", uuid::Uuid::new_v4().simple()),
                    from_node: agent_id_node,
                    to_node: output_id,
                },
            ],
            annotations: Vec::new(),
        }
    }

    pub fn from_schedule(item: &ScheduleItem, default_model_label: &str) -> Self {
        let trigger_id = format!("trig-{}", item.id);
        let agent_id = format!("agent-{}", item.id);
        let output_id = format!("out-{}", item.id);
        let recurrence = match item.recurrence.as_str() {
            "weekdays" => "Weekdays",
            "weekly" => "Weekly",
            "once" => "Once",
            "interval" => "Interval",
            _ => "Daily",
        };
        let days_label = if item.recurrence == "weekdays" {
            "Mon–Fri".to_string()
        } else if item.recurrence == "interval" && !item.every.is_empty() {
            item.every.clone()
        } else {
            "Every day".to_string()
        };
        let at_time = item
            .at_time
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "08:00".to_string());
        let title = if !item.title.trim().is_empty() {
            item.title.clone()
        } else {
            item.goal.chars().take(28).collect()
        };
        let agent_name = item
            .agent_name
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Inbox Helper".to_string());

        Self {
            id: format!("sched-{}", item.id),
            name: if title.is_empty() { "Workflow".to_string() } else { title.clone() },
            enabled: item.enabled,
            source: Some(item.source.clone()),
            source_id: Some(item.source_id.clone()),
            nodes: vec![
                WorkflowNode {
                    id: trigger_id.clone(),
                    kind: WorkflowNodeKind::Trigger,
                    title: "Trigger".to_string(),
                    x: 80.0,
                    y: 230.0,
                    trigger_type: if item.recurrence == "interval" {
                        "Interval".to_string()
                    } else if item.recurrence == "once" {
                        "Once".to_string()
                    } else {
                        "Schedule".to_string()
                    },
                    recurrence: recurrence.to_string(),
                    days_label,
                    at_time,
                    ..Default::default()
                },
                WorkflowNode {
                    id: agent_id.clone(),
                    kind: WorkflowNodeKind::Agent,
                    title: "Agent".to_string(),
                    x: 430.0,
                    y: 195.0,
                    prompt: item.goal.clone(),
                    agent_id: item.agent_id.clone().unwrap_or_default(),
                    agent_name,
                    agent_color: item
                        .agent_color
                        .clone()
                        .unwrap_or_else(|| "#ec4899".to_string()),
                    agent_shape: item
                        .agent_shape
                        .clone()
                        .unwrap_or_else(|| "pill".to_string()),
                    model_label: default_model_label.to_string(),
                    ..Default::default()
                },
                WorkflowNode {
                    id: output_id.clone(),
                    kind: WorkflowNodeKind::Output,
                    title: "Output".to_string(),
                    x: 810.0,
                    y: 230.0,
                    output_type: "Notification".to_string(),
                    output_title: title,
                    output_body: String::new(),
                    ..Default::default()
                },
            ],
            edges: vec![
                WorkflowEdge {
                    id: format!("e1-{}", item.id),
                    from_node: trigger_id,
                    to_node: agent_id.clone(),
                },
                WorkflowEdge {
                    id: format!("e2-{}", item.id),
                    from_node: agent_id,
                    to_node: output_id,
                },
            ],
            annotations: Vec::new(),
        }
    }
}

// ---------------------------------------------------------------------------
// Persisted Session & Preferences
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct StoredSession {
    pub pikpam_token: String,
    pub pikpam_user: Option<PikpamUser>,
    pub server_url: String,
    pub server_mode: String, // "cloud" | "local"
    pub active_vps_id: Option<String>,
    pub session_cookie: Option<String>,
    pub access_key: Option<String>,
}

fn default_theme_mode() -> String {
    "dark".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppPrefs {
    pub language: String,
    #[serde(default = "default_theme_mode")]
    pub theme: String, // "dark" | "light" | "system" | "midnight" | "warm" | "forest"
    pub accent: String,   // "blue" | "violet" | "emerald" | "amber" | "rose"
    pub ui_scale: String, // "compact" | "default" | "large" | "xlarge"
    pub ai_mode: String, // "free" | "subscription"
    pub telemetry_opt_in: bool,
    pub dismissed_storage_card: bool,
    pub dismissed_mobile_card: bool,
    #[serde(default)]
    pub dismissed_offers_card: bool,
    pub sidebar_open: bool,
    pub onboarding_completed: bool,
    pub last_local_url: String,
    pub saved_workflows: Vec<WorkflowGraph>,
    pub pinned_agent_ids: Vec<String>,
    #[serde(default)]
    pub pikfly_enabled: bool,
    #[serde(default = "default_pikfly_mode")]
    pub pikfly_mode: String, // "dry-run" | "guide" | "background" | "drive"
    #[serde(default)]
    pub pikfly_speak_replies: bool,
    #[serde(default)]
    pub pikfly_allow_drive: bool,
    #[serde(default)]
    pub pikfly_live_mode: bool,
    #[serde(default = "default_pikfly_stt_provider")]
    pub pikfly_stt_provider: String, // "windows" | "whisper-local"
    #[serde(default = "default_pikfly_whisper_url")]
    pub pikfly_whisper_url: String,
    #[serde(default = "default_pikfly_stt_language")]
    pub pikfly_stt_language: String, // "auto" | ISO 639-1
    #[serde(default)]
    pub pikfly_private_app: String,
    #[serde(default)]
    pub pikfly_excluded_apps: Vec<String>,
    #[serde(default)]
    pub pikfly_app_notes: HashMap<String, Vec<String>>,
    #[serde(default = "default_true")]
    pub pikfly_verify_steps: bool,
}

fn default_true() -> bool {
    true
}

fn default_pikfly_mode() -> String {
    "dry-run".to_string()
}

fn default_pikfly_stt_provider() -> String {
    "windows".to_string()
}

fn default_pikfly_whisper_url() -> String {
    "http://127.0.0.1:8178/v1".to_string()
}

fn default_pikfly_stt_language() -> String {
    "auto".to_string()
}

impl Default for AppPrefs {
    fn default() -> Self {
        Self {
            language: "en".to_string(),
            theme: default_theme_mode(),
            accent: "blue".to_string(),
            ui_scale: "default".to_string(),
            ai_mode: "free".to_string(),
            telemetry_opt_in: false,
            dismissed_storage_card: false,
            dismissed_mobile_card: false,
            dismissed_offers_card: false,
            sidebar_open: true,
            onboarding_completed: false,
            last_local_url: "http://127.0.0.1:8321".to_string(),
            saved_workflows: vec![WorkflowGraph::default_morning_brief()],
            pinned_agent_ids: Vec::new(),
            pikfly_enabled: false,
            pikfly_mode: default_pikfly_mode(),
            pikfly_speak_replies: false,
            pikfly_allow_drive: false,
            pikfly_live_mode: false,
            pikfly_stt_provider: default_pikfly_stt_provider(),
            pikfly_whisper_url: default_pikfly_whisper_url(),
            pikfly_stt_language: default_pikfly_stt_language(),
            pikfly_private_app: String::new(),
            pikfly_excluded_apps: Vec::new(),
            pikfly_app_notes: HashMap::new(),
            pikfly_verify_steps: true,
        }
    }
}

// ---------------------------------------------------------------------------
// Voice Mode & Onboarding API Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceWorkerStatus {
    pub phase: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceConfigResponse {
    pub configured: bool,
    pub mode: String,
    pub url: String,
    pub worker: Option<VoiceWorkerStatus>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceCallStartResponse {
    #[serde(alias = "id", alias = "callId")]
    pub call_id: String,
    #[serde(alias = "name")]
    pub agent_name: String,
    pub url: String,
    pub token: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceTurnReply {
    pub text: String,
    pub run_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceAnnouncement {
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VoiceUpdatesResponse {
    pub announcements: Vec<VoiceAnnouncement>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct VoiceTranscriptLine {
    pub role: String, // "user" | "agent"
    pub text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct OnboardingPrefsResponse {
    pub completed: bool,
    pub theme: String,
    pub mode: String,
    pub model: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_voice_call_start_from_server_payload() {
        let raw = r#"{ "callId": "call-1", "url": "wss://voice.example", "token": "tok", "name": "Assistant", "mode": "byok" }"#;
        let parsed: VoiceCallStartResponse = serde_json::from_str(raw).expect("voice call start");
        assert_eq!(parsed.call_id, "call-1");
        assert_eq!(parsed.agent_name, "Assistant");
        assert_eq!(parsed.url, "wss://voice.example");
        assert_eq!(parsed.token, "tok");
    }

    #[test]
    fn deserializes_pikpam_credits_and_instances() {
        let raw_credits = r#"{
            "ok": true,
            "credits": { "balance": 12.5, "available": 10.0, "currencyFormatted": "$10.00" },
            "user": { "id": 42, "email": "dev@pikpam.com", "name": "Alice" }
        }"#;
        let parsed: PikpamCreditsResponse = serde_json::from_str(raw_credits).unwrap();
        assert!(parsed.ok);
        assert_eq!(parsed.credits.unwrap().effective_balance(), 10.0);
        assert_eq!(parsed.user.unwrap().display_name(), "Alice");

        let raw_inst = r#"{
            "instances": [{
                "id": "vps_1",
                "name": "My Cloud Agent",
                "plan": "starter",
                "status": "ACTIVE",
                "agentUrl": "https://agent.pikpam.cloud",
                "extraUnknownField": true
            }]
        }"#;
        let inst: PikpamInstancesResponse = serde_json::from_str(raw_inst).unwrap();
        assert_eq!(inst.instances.len(), 1);
        assert!(inst.instances[0].is_active());
    }

    #[test]
    fn deserializes_gitu_team_stream_frame_and_requests() {
        let raw = r#"{
            "progressOnly": false,
            "messages": [{
                "id": "m1", "seq": 1, "role": "agent", "agentId": "a1",
                "agentName": "Inbox Helper", "text": "Ready!", "ts": "2026-12-23T09:29:00Z"
            }],
            "busy": false,
            "requests": [{
                "id": "r1", "agentId": "a1", "kind": "question",
                "title": "What would you like to start with?",
                "options": ["Draft a reply", "Summarize a thread"],
                "status": "open"
            }]
        }"#;
        let frame: TeamStreamFrame = serde_json::from_str(raw).unwrap();
        assert_eq!(frame.messages.len(), 1);
        assert_eq!(frame.requests.len(), 1);
        assert!(frame.requests[0].is_open());
    }

    #[test]
    fn deserializes_schedules_and_models_catalog() {
        let raw_models = r#"{
            "provider": "opencode",
            "model": "deepseek-v4.1",
            "providers": [{
                "id": "opencode", "label": "OpenCode", "defaultModel": "deepseek-v4.1",
                "usable": true, "models": [{ "id": "deepseek-v4.1", "label": "DeepSeek V4.1 Free" }]
            }]
        }"#;
        let cat: ModelsCatalogResponse = serde_json::from_str(raw_models).unwrap();
        assert_eq!(cat.effective_provider().as_deref(), Some("opencode"));
        assert_eq!(cat.effective_model().as_deref(), Some("deepseek-v4.1"));

        let raw_sched = r#"{
            "ok": true,
            "timezone": "UTC",
            "items": [{
                "id": "s1", "source": "cron", "sourceId": "c1",
                "title": "Morning brief", "goal": "Find AI news",
                "recurrence": "daily", "atTime": "08:00", "enabled": true
            }]
        }"#;
        let sched: SchedulesResponse = serde_json::from_str(raw_sched).unwrap();
        assert_eq!(sched.items.len(), 1);
        let wf = WorkflowGraph::from_schedule(&sched.items[0], "DeepSeek V4.1");
        assert_eq!(wf.nodes.len(), 3);
        assert_eq!(wf.edges.len(), 2);
    }

    #[test]
    fn deserializes_mail_and_full_usage_payloads() {
        let raw_msgs = r#"{
            "folder": "INBOX",
            "messages": [{
                "uid": 42, "from": "Alice <alice@example.com>", "to": "me@example.com",
                "subject": "Quarterly review", "date": "2026-12-23T14:00:00.000Z",
                "seen": false, "draft": false, "flagged": true, "size": 2048
            }]
        }"#;
        let list: MailMessagesResponse = serde_json::from_str(raw_msgs).unwrap();
        assert_eq!(list.folder, "INBOX");
        assert_eq!(list.messages.len(), 1);
        assert_eq!(list.messages[0].uid, 42);
        assert!(!list.messages[0].seen);

        let raw_detail = r#"{
            "uid": 42, "folder": "INBOX",
            "from": "Alice <alice@example.com>", "to": "me@example.com", "cc": "",
            "messageId": "<m42@example.com>", "subject": "Quarterly review",
            "date": "2026-12-23T14:00:00.000Z", "seen": true,
            "attachments": [{ "filename": "deck.pdf", "size": 10240, "contentType": "application/pdf" }],
            "body": "See attached deck."
        }"#;
        let detail: MailMessageDetail = serde_json::from_str(raw_detail).unwrap();
        assert_eq!(detail.message_id.as_deref(), Some("<m42@example.com>"));
        assert_eq!(detail.attachments.len(), 1);
        assert_eq!(detail.body, "See attached deck.");

        let raw_usage = r#"{
            "credits": {
                "balance": 1200, "available": 1150, "usdValue": 11.5,
                "creditRate": "100 Credits = $1.00 USD",
                "lifetimeSpentCredits": 350, "totalUsageCalls": 84
            },
            "tokens": {
                "inputTokens": 45000, "outputTokens": 12000, "cachedTokens": 8000,
                "messages": 64, "sessions": 9, "coworkTurns": 27
            }
        }"#;
        let u: UsageSummaryResponse = serde_json::from_str(raw_usage).unwrap();
        let c = u.credits.unwrap();
        assert_eq!(c.usd_value, Some(11.5));
        assert_eq!(c.total_usage_calls, Some(84));
        assert_eq!(u.tokens.messages, 64);
    }

    #[test]
    fn deserializes_coding_run_event_page_and_git_status() {
        let raw_page = r#"{
            "session": {
                "runId": "run_1",
                "goal": "Refactor API client",
                "status": "running",
                "projectPath": "C:/repo",
                "branch": "main",
                "taggedFolders": ["C:/repo/docs"],
                "writableFolders": ["C:/repo/docs"],
                "pendingApprovals": [{ "id": "ap1", "tool": "shell", "why": "run tests", "summary": "cargo test" }],
                "pendingPlanReview": {
                    "id": "pr1",
                    "criteria": ["All tests pass"],
                    "steps": [{ "description": "Edit file", "verification": "cargo check" }]
                },
                "pendingQuestions": {
                    "id": "q1",
                    "questions": [{ "question": "Which port?", "options": ["3000", "8080"] }]
                },
                "report": { "summary": "Done", "filesChanged": ["src/main.rs"], "verification": ["passed"] }
            },
            "events": [{ "i": 1, "t": "text", "text": "Reading files..." }],
            "cursor": 1,
            "more": false,
            "nativeFrames": [{ "seq": 1, "t": "gate" }],
            "frameCursor": 1
        }"#;
        let page: EventPage = serde_json::from_str(raw_page).unwrap();
        assert!(page.session.is_running());
        assert!(page.session.needs_input());
        assert_eq!(page.session.pending_approvals.len(), 1);
        assert_eq!(page.session.pending_plan_review.unwrap().steps.len(), 1);
        assert_eq!(page.session.pending_questions.unwrap().questions[0].options.len(), 2);
        assert_eq!(page.session.tagged_folders, vec!["C:/repo/docs".to_string()]);
        assert_eq!(page.session.writable_folders, vec!["C:/repo/docs".to_string()]);
        assert_eq!(page.events.len(), 1);

        let raw_git = r#"{
            "root": "C:/repo",
            "isRepo": true,
            "branch": "feat/native",
            "clean": false,
            "ahead": 2,
            "behind": 0,
            "changed": [{ "path": "src/app.rs", "status": "M" }],
            "modified": ["src/app.rs"]
        }"#;
        let gs: GitStatus = serde_json::from_str(raw_git).unwrap();
        assert!(gs.is_repo);
        assert!(!gs.clean);
        assert_eq!(gs.ahead, 2);
        assert_eq!(gs.changed[0].path, "src/app.rs");
    }

    #[test]
    fn deserializes_chief_settings_and_vault_list() {
        let raw_chief = r#"{
            "settings": {
                "preset": "balanced",
                "advisorEnabled": true,
                "answerRules": [{ "id": "r1", "pattern": "deploy?", "answer": "yes" }],
                "commandRules": [{ "id": "c1", "prefix": "npm test" }]
            },
            "presets": [{ "id": "balanced", "label": "Balanced", "description": "Safe default" }]
        }"#;
        let chief: ChiefSettingsResponse = serde_json::from_str(raw_chief).unwrap();
        assert_eq!(chief.settings.preset, "balanced");
        assert_eq!(chief.settings.answer_rules.len(), 1);
        assert_eq!(chief.settings.command_rules.len(), 1);

        let raw_vault = r#"{
            "items": [{ "id": "v1", "category": "login", "label": "GitHub", "sites": ["github.com"], "summary": "user@pikpam.com" }],
            "policy": { "agentAccessEnabled": true, "enforceSiteMatch": true, "blockInsecureHttp": true }
        }"#;
        let vault: PersonalVaultListResponse = serde_json::from_str(raw_vault).unwrap();
        assert_eq!(vault.items.len(), 1);
        assert!(vault.policy.enforce_site_match);
    }

    #[test]
    fn deserializes_rich_cowork_request_cards() {
        let raw_app = r#"{
            "id": "rq1", "agentId": "vault", "kind": "recommendation",
            "title": "Connect GitHub",
            "detail": "Work with repository issues, pull requests, and code.",
            "status": "open",
            "appConnection": { "service": "github", "name": "GitHub", "reason": "Access issues and PRs.", "resumeWork": true }
        }"#;
        let r1: TeamRequest = serde_json::from_str(raw_app).unwrap();
        assert!(r1.is_open());
        assert_eq!(r1.app_connection.unwrap().service, "github");

        let raw_cred = r#"{
            "id": "rq2", "agentId": "atlas", "kind": "credential",
            "title": "SSH Server",
            "status": "open",
            "credential": { "providerHint": "ssh", "label": "Prod VPS", "baseUrl": "ssh://root@10.0.0.1:22" }
        }"#;
        let r2: TeamRequest = serde_json::from_str(raw_cred).unwrap();
        assert_eq!(r2.credential_spec().unwrap().provider_hint, "ssh");

        let raw_ba = r#"{
            "id": "rq3", "agentId": "scout", "kind": "browser-auth",
            "title": "Sign in",
            "status": "open",
            "browserAuth": {
                "origin": "https://example.com", "mode": "signin", "expiresAt": 9999999999999,
                "fields": [{ "id": "email", "label": "Email", "type": "email", "required": true }],
                "terms": [{ "id": "tos", "label": "Accept terms", "url": "https://example.com/tos", "required": true }]
            }
        }"#;
        let r3: TeamRequest = serde_json::from_str(raw_ba).unwrap();
        assert_eq!(r3.browser_auth_spec().unwrap().fields.len(), 1);

        let raw_act = r#"{
            "id": "rq4", "agentId": "clara", "kind": "approval",
            "title": "Send email",
            "status": "open",
            "appAction": { "service": "gmail", "accountId": "acc1", "tool": "send_email", "args": { "to": "hi@pikpam.com", "subject": "Hello" } }
        }"#;
        let r4: TeamRequest = serde_json::from_str(raw_act).unwrap();
        assert_eq!(r4.app_action.unwrap().tool, "send_email");
    }

    #[test]
    fn deserializes_computer_status_and_screenshot() {
        let raw = r#"{
            "computers": [{
                "agentId": "vault",
                "state": "running",
                "control": "shared",
                "useHostComputer": false,
                "handoff": { "reason": "Sign in to GitHub", "requestId": "req-1" },
                "label": "Private Desktop"
            }]
        }"#;
        let payload: ComputersStreamPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.computers.len(), 1);
        assert_eq!(payload.computers[0].agent_id, "vault");
        assert_eq!(payload.computers[0].state, "running");
        assert_eq!(payload.computers[0].handoff.as_ref().unwrap().reason.as_deref(), Some("Sign in to GitHub"));

        let shot_raw = r#"{
            "imageBase64": "AQID",
            "mimeType": "image/jpeg",
            "capturedAt": "2026-12-23T12:00:00Z"
        }"#;
        let shot: ComputerScreenshotResponse = serde_json::from_str(shot_raw).unwrap();
        assert_eq!(shot.image_base64.as_deref(), Some("AQID"));
        assert_eq!(shot.mime_type.as_deref(), Some("image/jpeg"));
    }

    #[test]
    fn deserializes_enriched_connections_custom_apis_and_vault_full() {
        let raw_apps = r#"{
            "configured": true,
            "canConfigure": false,
            "keyStorage": "Pikpam account",
            "cursor": "next-2",
            "services": [{
                "slug": "github",
                "name": "GitHub",
                "logo": "https://cdn.example.com/github.svg",
                "authSchemes": ["OAUTH2", "API_KEY"],
                "authConfigs": [{
                    "id": "ac_1",
                    "scheme": "API_KEY",
                    "managed": false,
                    "fields": [{ "name": "api_key", "label": "Token", "type": "password", "required": true, "secret": true }]
                }]
            }],
            "accounts": [{ "id": "acc_1", "toolkit": "github", "status": "ACTIVE", "disabled": false }],
            "appPermissions": [{ "id": "p1", "agentId": "a1", "agentName": "Atlas", "service": "github", "accountId": "acc_1", "tool": "list_issues" }]
        }"#;
        let apps: ConnectedAppsResponse = serde_json::from_str(raw_apps).unwrap();
        assert_eq!(apps.cursor.as_deref(), Some("next-2"));
        assert_eq!(apps.services[0].logo.as_deref(), Some("https://cdn.example.com/github.svg"));
        assert_eq!(apps.services[0].auth_configs[0].fields.len(), 1);
        assert_eq!(apps.app_permissions[0].tool, "list_issues");

        let raw_conn = r#"{
            "connections": [{
                "id": "conn_1",
                "label": "Prod Coolify",
                "provider": "coolify",
                "baseUrl": "https://coolify.example.com",
                "documentationUrl": "https://coolify.io/docs",
                "auth": { "type": "bearer" },
                "capabilities": ["servers.read"],
                "operations": [{ "id": "validate", "label": "Test connection", "capability": "servers.read", "method": "GET", "path": "/api/v1/servers", "risk": "read" }],
                "lastValidationStatus": "ok",
                "hasCredential": true
            }]
        }"#;
        let conns: CustomConnectionsResponse = serde_json::from_str(raw_conn).unwrap();
        assert!(conns.connections[0].has_credential);
        assert_eq!(conns.connections[0].last_validation_status.as_deref(), Some("ok"));
        assert_eq!(conns.connections[0].operations[0].path, "/api/v1/servers");

        let raw_reveal = r#"{
            "item": {
                "id": "pv-42",
                "category": "card",
                "label": "Personal Visa",
                "sites": ["stripe.com"],
                "fields": {
                    "cardholderName": "Alex Rivera",
                    "cardNumber": "4111111111114242",
                    "customFields": [{ "key": "pin", "label": "PIN", "value": "1234", "secret": true }]
                }
            }
        }"#;
        let rev: PersonalVaultRevealResponse = serde_json::from_str(raw_reveal).unwrap();
        assert_eq!(rev.item.id, "pv-42");
        assert_eq!(rev.item.fields.custom_fields.as_ref().unwrap()[0].value, "1234");
    }

    #[test]
    fn merges_connected_and_available_mailboxes_without_duplicates() {
        let raw = r#"{
            "configured": false,
            "agentId": "clara",
            "accounts": [],
            "availableAccounts": [
                { "id": "mail-1", "toolkit": "mail", "status": "ACTIVE", "disabled": false, "address": "sales@pikpam.com" }
            ],
            "mail": {
                "accounts": [
                    { "id": "mail-2", "toolkit": "mail", "status": "ACTIVE", "disabled": false, "address": "support@pikpam.com" }
                ],
                "available": [
                    { "id": "mail-1", "toolkit": "mail", "status": "ACTIVE", "disabled": false, "address": "sales@pikpam.com" },
                    { "id": "mail-3", "toolkit": "mail", "status": "ACTIVE", "disabled": false, "address": "billing@pikpam.com" }
                ]
            }
        }"#;
        let parsed: ConnectedAppsResponse = serde_json::from_str(raw).unwrap();
        let assigned: Vec<&str> = parsed.all_assigned_accounts().iter().map(|a| a.id.as_str()).collect();
        let avail: Vec<&str> = parsed.all_available_accounts().iter().map(|a| a.id.as_str()).collect();
        assert_eq!(assigned, vec!["mail-2"]);
        assert_eq!(avail, vec!["mail-1", "mail-3"]);
    }

    #[test]
    fn filters_unconnected_providers_out_of_model_pickers() {
        let raw = r#"{
            "selection": { "provider": "openai", "model": "gpt-5.4" },
            "providers": [
                {
                    "id": "openai",
                    "label": "OpenAI",
                    "defaultModel": "gpt-5.4",
                    "hasKey": false,
                    "signedIn": false,
                    "available": true,
                    "usable": false,
                    "keyEnvVars": ["OPENAI_API_KEY"],
                    "models": [{ "id": "gpt-5.4", "label": "GPT-5.4" }]
                },
                {
                    "id": "pikrouter",
                    "label": "PikRouter",
                    "defaultModel": "subq-savant-1.4",
                    "hasKey": true,
                    "signedIn": false,
                    "available": true,
                    "usable": true,
                    "keyEnvVars": ["PIKROUTER_API_KEY"],
                    "models": [{ "id": "subq-savant-1.4", "label": "subq-savant-1.4" }]
                },
                {
                    "id": "chatgpt",
                    "label": "ChatGPT",
                    "defaultModel": "gpt-6-luna",
                    "auth": "chatgpt-subscription",
                    "hasKey": false,
                    "signedIn": true,
                    "available": true,
                    "usable": true,
                    "models": [{ "id": "gpt-6-luna", "label": "GPT-6-Luna" }]
                }
            ]
        }"#;
        let cat: ModelsCatalogResponse = serde_json::from_str(raw).unwrap();
        let connected_ids: Vec<&str> = cat.connected_providers().iter().map(|p| p.id.as_str()).collect();
        assert_eq!(connected_ids, vec!["pikrouter", "chatgpt"]);
        // Saved selection points to disconnected "openai", so effective provider must fall back to a connected one.
        assert_eq!(cat.effective_provider().as_deref(), Some("pikrouter"));
        assert_eq!(cat.effective_model().as_deref(), Some("subq-savant-1.4"));
    }

    #[test]
    fn deserializes_pending_connection_request() {
        let raw = r#"{
            "runId": "r1",
            "goal": "Use GitHub",
            "status": "running",
            "startedAt": "2026-12-27T10:00:00Z",
            "pendingConnection": {
                "id": "conn-1",
                "requestedAt": "2026-12-27T10:00:01Z",
                "requirement": {
                    "prerequisiteId": "credential-1",
                    "description": "Connect GitHub to continue",
                    "requiredFor": "read repositories",
                    "providerHint": "github",
                    "capabilities": ["repositories.read"],
                    "setup": {
                        "label": "GitHub",
                        "baseUrl": "https://api.github.com",
                        "documentationUrl": "https://docs.github.com/en/rest",
                        "validationPath": "/user"
                    },
                    "requestType": "setup",
                    "requiredFields": ["token"]
                }
            }
        }"#;
        let run: Run = serde_json::from_str(raw).unwrap();
        assert!(run.needs_input());
        let pending = run.pending_connection.unwrap();
        assert_eq!(pending.id, "conn-1");
        let req = pending.requirement.unwrap();
        assert_eq!(req.provider_hint.as_deref(), Some("github"));
        assert_eq!(req.setup.unwrap().base_url.as_deref(), Some("https://api.github.com"));

        let model_raw = r#"{
            "runId": "r2",
            "goal": "Use OpenAI",
            "status": "running",
            "startedAt": "2026-12-27T10:00:00Z",
            "pendingConnection": {
                "id": "conn-2",
                "requirement": {
                    "description": "Add your OpenAI API key.",
                    "requiredFor": "Use OpenAI",
                    "providerHint": "openai",
                    "requestType": "setup",
                    "requiredFields": ["token"],
                    "credentialTarget": { "kind": "model-provider", "provider": "openai", "envVar": "OPENAI_API_KEY" }
                }
            }
        }"#;
        let model_run: Run = serde_json::from_str(model_raw).unwrap();
        let target = model_run.pending_connection.unwrap().requirement.unwrap().credential_target.unwrap();
        assert_eq!(target.kind, "model-provider");
        assert_eq!(target.env_var, "OPENAI_API_KEY");
    }

    #[test]
    fn parses_specialists_list_payload() {
        let raw = r#"{
            "agents": [
                {
                    "id": "frontend",
                    "name": "frontend",
                    "role": "UI and component engineer",
                    "provider": "pikrouter",
                    "model": "subq-savant-1.4",
                    "effort": "high",
                    "builtin": true
                }
            ]
        }"#;
        let resp: SpecialistsResponse = serde_json::from_str(raw).unwrap();
        assert_eq!(resp.agents.len(), 1);
        assert_eq!(resp.agents[0].name, "frontend");
        assert!(resp.agents[0].builtin);
        assert_eq!(resp.agents[0].effort.as_deref(), Some("high"));
    }

    #[test]
    fn parses_local_link_pair_code_with_iso_or_numeric_expires_at() {
        let iso_raw = r#"{
            "ok": true,
            "code": "AAAA-BBBB-CCCC-DDDD",
            "bundle": "gitu-link://v1?url=https%3A%2F%2Fcloud.example.com&code=AAAA-BBBB",
            "cloudUrl": "https://cloud.example.com",
            "expiresAt": "2026-12-26T14:13:44.957Z"
        }"#;
        let parsed: LocalLinkPairCodeResponse = serde_json::from_str(iso_raw).unwrap();
        assert!(parsed.ok);
        assert_eq!(parsed.code, "AAAA-BBBB-CCCC-DDDD");
        assert_eq!(parsed.expires_at.as_deref(), Some("2026-12-26T14:13:44.957Z"));

        let num_raw = r#"{
            "ok": true,
            "code": "1111-2222",
            "bundle": "gitu-link://v1?url=http%3A%2F%2F127.0.0.1%3A8321&code=1111-2222",
            "cloudUrl": "http://127.0.0.1:8321",
            "expiresAt": 1798294424957
        }"#;
        let parsed_num: LocalLinkPairCodeResponse = serde_json::from_str(num_raw).unwrap();
        assert_eq!(parsed_num.expires_at.as_deref(), Some("1798294424957"));
    }

    #[test]
    fn preserves_exact_credential_setup_json_key_order_for_server_verification() {
        let cred_json = r#"{"providerHint":"stripe","label":"Stripe","baseUrl":"https://api.stripe.com","validationPath":"/v1/balance"}"#;
        let raw = format!(
            r#"{{"id":"rq_cred","agentId":"vault","kind":"credential","title":"Connect Stripe","status":"open","credential":{cred_json}}}"#
        );
        let req: TeamRequest = serde_json::from_str(&raw).unwrap();
        assert_eq!(req.credential_setup_json().as_deref(), Some(cred_json));
        let spec = req.credential_spec().unwrap();
        assert_eq!(spec.provider_hint, "stripe");
        assert_eq!(spec.base_url.as_deref(), Some("https://api.stripe.com"));
        assert_eq!(spec.validation_path.as_deref(), Some("/v1/balance"));
    }
}
