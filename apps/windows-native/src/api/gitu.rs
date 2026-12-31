use crate::api::pikpam::urlencoding_component;
use crate::models::{
    AgentMemoryListResponse, AgentsResponse, AuthStatus, CheckpointsResponse, ChiefDecisionsResponse,
    ChiefSettingsResponse, CodingPermissions, ConnectAppResponse, ConnectedAppsResponse,
    ConversationsResponse, CoworkLearningResponse, CreateConversationResponse, CreateThreadResponse,
    CustomConnectionProfile, CustomConnectionsResponse, CustomProviderProfile, ErrorPayload, EventPage, FileListing, GitDiffResponse, GitStatus,
    HealthStatus, HostDesktopSettingsResponse, InboxCreateRoomResponse, InboxFileReadResponse,
    InboxFilesListResponse, InboxMessagesResponse,
    InboxRoom, InboxStateResponse, InboxWorkspaceResponse, LocalLinkActionResultResponse,
    LocalLinkClientStatus, LocalLinkHub, LocalLinkPairCodeResponse, LocalLinkStatusResponse,
    LocalLinkTestResponse, MailAccountsResponse, MailFoldersResponse, MailMessageDetail,
    MailMessagesResponse, MailSendResult, McpResponse, ModelSelection, ModelsCatalogResponse,
    PendingSkillsResponse, PersonalVaultItemFull, PersonalVaultListResponse, PersonalVaultRevealResponse, Project, ProjectsResponse,
    ProviderOAuthStartResponse, RefinePromptResponse, Run, RunCheckpoint, RunFoldersResponse, SaveCustomProviderResponse,
    SaveSpecialistResponse, SaveTeammateResponse, SaveWidgetResponse, SchedulesResponse, ServerBrowserActionResponse,
    ServerBrowserFrameResponse, SkillItem, SkillsResponse, SpacesResponse, SpecialistDef, SpecialistsResponse,
    StartRunResponse, TeamConversation, TeamProfileData, TeamProfileResponse, TeamThread, TeamView, TeamWidget,
    Teammate, UploadAvatarResponse, UsageSummaryResponse, WidgetsResponse,
    WorkflowTriggerTestResponse, WorkflowTriggerUpsertResponse, WorkflowTriggersResponse,
};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, COOKIE, ORIGIN, SET_COOKIE};
use reqwest::{redirect, Client, Method};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::time::Duration;

fn same_project_folder(selected: &str, returned: &str) -> bool {
    fn key(path: &str) -> String {
        let path = path.trim().replace('\\', "/");
        let path = path.strip_prefix("//?/").unwrap_or(&path);
        path.trim_end_matches('/').to_ascii_lowercase()
    }
    if key(selected) == key(returned) && !key(selected).is_empty() {
        return true;
    }
    match (std::fs::canonicalize(selected), std::fs::canonicalize(returned)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

pub fn normalize_server_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return "http://127.0.0.1:8321".to_string();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.starts_with("127.0.0.1") || trimmed.starts_with("localhost") {
        format!("http://{trimmed}")
    } else {
        format!("https://{trimmed}")
    }
}

/// Public release page for the Agent Gitu local server.
pub const LOCAL_SERVER_RELEASES_URL: &str = "https://github.com/cmgzone/agent-gitu/releases/latest";
const LOCAL_SERVER_WINDOWS_SUFFIX: &str = "-win32-x64.tar.gz";

/// Pick the Windows local server archive URL from a GitHub release payload.
pub fn pick_local_server_download_url(release: &Value) -> Option<String> {
    let assets = release.get("assets")?.as_array()?;
    assets.iter().find_map(|asset| {
        let name = asset.get("name").and_then(Value::as_str).unwrap_or("");
        let url = asset.get("browser_download_url").and_then(Value::as_str).unwrap_or("");
        if name.starts_with("agent-gitu-")
            && name.ends_with(LOCAL_SERVER_WINDOWS_SUFFIX)
            && !url.is_empty()
        {
            Some(url.to_string())
        } else {
            None
        }
    })
}

#[derive(Clone)]
pub struct GituApiClient {
    base_url: String,
    http: Client,
    sse_http: Client,
    asset_http: Client,
    cookies: Arc<RwLock<HashMap<String, String>>>,
    access_key: Arc<RwLock<String>>,
    pikpam_token: Arc<RwLock<String>>,
}

#[allow(dead_code)]
impl GituApiClient {
    pub fn new(raw_base_url: &str) -> Self {
        let base_url = normalize_server_url(raw_base_url);
        let is_loopback = crate::local_server::is_loopback_url(&base_url);
        // Loopback connects in <1ms; disabling idle pooling prevents stale
        // HTTP/1.1 keep-alive socket races (Node.js closes idle sockets after
        // 5s by default, which causes hyper/reqwest to abort non-idempotent
        // POST requests such as /api/runs/:id/message with "error sending
        // request"). Remote servers keep pooling with an idle timeout shorter
        // than Node's 5s default.
        let mut http_builder = Client::builder()
            .connect_timeout(Duration::from_secs(12))
            .timeout(Duration::from_secs(90))
            .redirect(redirect::Policy::none());
        if is_loopback {
            http_builder = http_builder
                .pool_max_idle_per_host(0)
                .no_proxy();
        } else {
            http_builder = http_builder
                .pool_idle_timeout(Duration::from_secs(3))
                .tcp_keepalive(Some(Duration::from_secs(15)));
        }
        let http = http_builder.build().unwrap_or_else(|_| Client::new());

        let mut sse_builder = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .tcp_keepalive(Some(Duration::from_secs(15)))
            .redirect(redirect::Policy::none());
        if is_loopback {
            sse_builder = sse_builder.no_proxy();
        }
        let sse_http = sse_builder.build().unwrap_or_else(|_| Client::new());

        // Separate unauthenticated client for public HTTPS logos/favicons so
        // CDN redirects resolve cleanly without ever leaking auth headers.
        let asset_http = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(15))
            .user_agent("Pikpam/0.1")
            .redirect(redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 5 {
                    attempt.stop()
                } else if attempt.url().scheme() == "https"
                    && attempt.url().username().is_empty()
                    && attempt.url().password().is_none()
                {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            base_url,
            http,
            sse_http,
            asset_http,
            cookies: Arc::new(RwLock::new(HashMap::new())),
            access_key: Arc::new(RwLock::new(String::new())),
            pikpam_token: Arc::new(RwLock::new(String::new())),
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub fn sse_http(&self) -> &Client {
        &self.sse_http
    }

    pub fn set_access_key(&self, key: &str) {
        if let Ok(mut guard) = self.access_key.write() {
            *guard = key.trim().to_string();
        }
    }

    pub fn access_key(&self) -> Option<String> {
        self.access_key
            .read()
            .ok()
            .map(|s| s.clone())
            .filter(|s| !s.is_empty())
    }

    pub fn set_pikpam_token(&self, token: &str) {
        if let Ok(mut guard) = self.pikpam_token.write() {
            *guard = token.trim().to_string();
        }
    }

    pub fn restore_cookie_header(&self, cookie_header: Option<&str>) {
        let Some(raw) = cookie_header else { return };
        if let Ok(mut map) = self.cookies.write() {
            for part in raw.split(';') {
                let pair = part.trim();
                if let Some((k, v)) = pair.split_once('=') {
                    let k = k.trim();
                    let v = v.trim();
                    if !k.is_empty() && !v.is_empty() {
                        map.insert(k.to_string(), v.to_string());
                    }
                }
            }
        }
    }

    pub fn session_cookie_header(&self) -> Option<String> {
        let map = self.cookies.read().ok()?;
        if map.is_empty() {
            return None;
        }
        Some(
            map.iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; "),
        )
    }

    pub fn build_auth_headers(&self) -> HeaderMap {
        let mut headers = HeaderMap::new();
        if let Ok(val) = HeaderValue::from_str(&self.base_url) {
            headers.insert(ORIGIN, val);
        }
        if let Some(key) = self.access_key() {
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {key}")) {
                headers.insert(AUTHORIZATION, val);
            }
        }
        if let Some(cookie) = self.session_cookie_header() {
            if let Ok(val) = HeaderValue::from_str(&cookie) {
                headers.insert(COOKIE, val);
            }
        }
        headers
    }

    fn absorb_set_cookies(&self, headers: &HeaderMap) {
        if let Ok(mut jar) = self.cookies.write() {
            for val in headers.get_all(SET_COOKIE) {
                let Ok(s) = val.to_str() else { continue };
                let pair = s.split(';').next().unwrap_or("").trim();
                if let Some((name, value)) = pair.split_once('=') {
                    let name = name.trim();
                    let value = value.trim();
                    if value.is_empty() || s.to_ascii_lowercase().contains("max-age=0") {
                        jar.remove(name);
                    } else {
                        jar.insert(name.to_string(), value.to_string());
                    }
                }
            }
        }
    }

    async fn execute_raw(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<String, String> {
        self.execute_raw_with_timeout(method, path, body, None).await
    }

    async fn execute_raw_with_timeout(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
        timeout_override: Option<Duration>,
    ) -> Result<String, String> {
        let url = format!("{}{path}", self.base_url);
        // A busy or just-started local server can briefly refuse connections:
        // retry idempotent requests on loopback on any transport error, and
        // retry mutations ONLY on connection failures (`e.is_connect()`), where
        // TCP never connected so the server definitely did not receive the POST.
        let is_local = crate::local_server::is_loopback_url(&self.base_url);
        let idempotent_local = (method == Method::GET || method == Method::HEAD) && is_local;
        let max_attempts: u32 = if is_local { 3 } else { 1 };
        let mut attempt: u32 = 0;
        let res = loop {
            let mut req = self
                .http
                .request(method.clone(), &url)
                .headers(self.build_auth_headers());
            if let Some(t) = timeout_override {
                req = req.timeout(t);
            }
            if path.starts_with("/api/voice/") {
                if let Ok(tok) = self.pikpam_token.read() {
                    if !tok.is_empty() {
                        req = req.header("X-Pikpam-Token", tok.as_str());
                    }
                }
            }
            if let Some(b) = body {
                req = req.json(b);
            } else if matches!(method, Method::POST | Method::PUT | Method::PATCH) {
                req = req.json(&json!({}));
            }
            match req.send().await {
                Ok(res) => break res,
                Err(e) => {
                    attempt += 1;
                    let safe_to_retry = idempotent_local || (is_local && e.is_connect());
                    if safe_to_retry && attempt < max_attempts {
                        tokio::time::sleep(std::time::Duration::from_millis(
                            350 * u64::from(attempt),
                        ))
                        .await;
                        continue;
                    }
                    return Err(format_transport_error(&self.base_url, &e));
                }
            }
        };
        self.absorb_set_cookies(res.headers());
        let status = res.status();
        let text = res.text().await.unwrap_or_default();

        if !status.is_success() {
            if let Ok(err) = serde_json::from_str::<ErrorPayload>(&text) {
                if let Some(msg) = err.error.filter(|s| !s.trim().is_empty()) {
                    return Err(msg);
                }
            }
            if status.as_u16() == 401 && !path.starts_with("/api/auth/") {
                return Err("Unauthorized. Please sign in again.".to_string());
            }
            return Err(format!("Server request failed ({status})."));
        }
        Ok(text)
    }

    async fn request<T: serde::de::DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&Value>,
    ) -> Result<T, String> {
        let raw = self.execute_raw(method, path, body).await?;
        serde_json::from_str(&raw).map_err(|e| format!("Unexpected response on {path}: {e}"))
    }

    // --- Health & Auth ---

    pub async fn health(&self) -> Result<HealthStatus, String> {
        self.request(Method::GET, "/healthz", None).await
    }

    pub async fn auth_status(&self) -> Result<AuthStatus, String> {
        self.request(Method::GET, "/api/auth/status", None).await
    }

    pub async fn connect_with_pikpam_token(
        &self,
        pikpam_token: &str,
        registration_token: Option<&str>,
    ) -> Result<(), String> {
        self.set_pikpam_token(pikpam_token);
        let auth = self.auth_status().await.ok();
        if auth.as_ref().is_none_or(|a| !a.authenticated) {
            let start: Value = self
                .request(
                    Method::POST,
                    "/api/auth/pikrouter/start",
                    Some(&json!({ "redirectPath": "/callback" })),
                )
                .await?;
            let state = start
                .get("state")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Could not start Pikpam sign-in on this server.".to_string())?;
            let mut body = serde_json::Map::new();
            body.insert("token".into(), json!(pikpam_token.trim()));
            body.insert("state".into(), json!(state));
            if let Some(rt) = registration_token.map(str::trim).filter(|s| !s.is_empty()) {
                body.insert("registrationToken".into(), json!(rt));
            }
            let _: Value = self
                .execute_raw(Method::POST, "/api/auth/pikrouter", Some(&Value::Object(body)))
                .await
                .map(|_| Value::Null)?;
        }
        Ok(())
    }

    pub async fn connect_with_password(&self, email: &str, password: &str) -> Result<(), String> {
        let auth = self.auth_status().await?;
        if auth.required && !auth.configured {
            return Err("Create your workspace account on the server computer first.".to_string());
        }
        if auth.configured && !auth.authenticated {
            if password.is_empty() {
                return Err("Enter your workspace password.".to_string());
            }
            let mut body = serde_json::Map::new();
            body.insert("password".into(), json!(password));
            if !email.trim().is_empty() {
                body.insert("email".into(), json!(email.trim()));
            }
            self.execute_raw(Method::POST, "/api/auth/login", Some(&Value::Object(body)))
                .await?;
        }
        Ok(())
    }

    pub async fn connect_with_pikpam_credentials(
        &self,
        email: &str,
        password: &str,
    ) -> Result<(), String> {
        let auth = self.auth_status().await.ok();
        if auth.as_ref().is_none_or(|a| !a.authenticated) {
            let body = json!({
                "mode": "login",
                "email": email.trim(),
                "password": password,
            });
            self.execute_raw(Method::POST, "/api/auth/pikrouter", Some(&body))
                .await?;
        }
        Ok(())
    }

    pub async fn logout(&self) {
        let _ = self
            .execute_raw(Method::POST, "/api/auth/logout", Some(&json!({})))
            .await;
        if let Ok(mut jar) = self.cookies.write() {
            jar.clear();
        }
    }

    /// Completely logs this laptop out of the connected server.
    ///
    /// - Against a local loopback server (`127.0.0.1` / `localhost`), sends
    ///   `forgetDevice: true` so the local server revokes all sessions, removes
    ///   stored Pikpam/PikRouter keys & connections, disconnects Local Link,
    ///   optionally clears AI provider OAuth tokens, and unbinds the local owner
    ///   so another Pikpam account can sign in cleanly.
    /// - Against a remote Pikpam Cloud VPS, only ends this laptop's session
    ///   cookie so the user's Cloud Agent keeps running safely in the cloud.
    pub async fn logout_from_laptop(&self, clear_provider_logins: bool) {
        let is_local = crate::local_server::is_loopback_url(&self.base_url);
        let payload = if is_local {
            json!({
                "forgetDevice": true,
                "clearProviderLogins": clear_provider_logins,
            })
        } else {
            json!({})
        };
        let _ = self
            .execute_raw_with_timeout(
                Method::POST,
                "/api/auth/logout",
                Some(&payload),
                Some(Duration::from_secs(6)),
            )
            .await;
        if let Ok(mut jar) = self.cookies.write() {
            jar.clear();
        }
        if let Ok(mut key) = self.access_key.write() {
            key.clear();
        }
        if let Ok(mut tok) = self.pikpam_token.write() {
            tok.clear();
        }
    }

    // --- Cowork / Agents / Conversations ---

    pub async fn list_agents_full(&self) -> Result<AgentsResponse, String> {
        self.request(Method::GET, "/api/cowork/agents", None).await
    }

    pub async fn list_agents(&self) -> Result<Vec<Teammate>, String> {
        Ok(self.list_agents_full().await?.agents)
    }

    pub async fn list_conversations(&self) -> Result<Vec<TeamConversation>, String> {
        let res: ConversationsResponse = self
            .request(Method::GET, "/api/cowork/conversations", None)
            .await?;
        Ok(res.conversations)
    }

    pub async fn create_conversation(
        &self,
        title: &str,
        member_ids: Vec<String>,
        kind: &str,
    ) -> Result<TeamConversation, String> {
        let body = json!({
            "kind": kind,
            "title": title,
            "memberIds": member_ids,
        });
        let res: CreateConversationResponse = self
            .request(Method::POST, "/api/cowork/conversations", Some(&body))
            .await?;
        Ok(res.conversation)
    }

    pub async fn delete_conversation(&self, conv_id: &str) -> Result<(), String> {
        let cid = urlencoding_component(conv_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/conversations/{cid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn create_agent(
        &self,
        name: &str,
        tagline: &str,
        system_prompt: &str,
        shape: &str,
        color: &str,
    ) -> Result<Teammate, String> {
        let body = json!({
            "name": name.trim(),
            "tagline": tagline.trim(),
            "systemPrompt": system_prompt.trim(),
            "avatar": {
                "shape": shape,
                "color": color,
                "kind": "dot",
            }
        });
        let res: SaveTeammateResponse = self
            .request(Method::POST, "/api/cowork/agents", Some(&body))
            .await?;
        Ok(res.agent)
    }

    pub async fn update_agent(
        &self,
        agent_id: &str,
        patch: &Value,
    ) -> Result<Teammate, String> {
        let encoded = urlencoding_component(agent_id);
        let res: SaveTeammateResponse = self
            .request(
                Method::PATCH,
                &format!("/api/cowork/agents/{encoded}"),
                Some(patch),
            )
            .await?;
        Ok(res.agent)
    }

    pub async fn team_chat(&self, conv_id: &str, thread_id: &str) -> Result<TeamView, String> {
        let encoded = urlencoding_component(conv_id);
        let thread_param = if thread_id.is_empty() || thread_id == "main" {
            String::new()
        } else {
            format!("&thread={}", urlencoding_component(thread_id))
        };
        self.request(
            Method::GET,
            &format!("/api/cowork/conversations/{encoded}/messages?rosterRevision=0{thread_param}"),
            None,
        )
        .await
    }

    pub async fn send_team_message(
        &self,
        conv_id: &str,
        msg_id: &str,
        text: &str,
        thread_id: &str,
    ) -> Result<(), String> {
        let encoded = urlencoding_component(conv_id);
        let mut obj = serde_json::Map::new();
        obj.insert("id".into(), json!(msg_id));
        obj.insert("text".into(), json!(text));
        // IMPORTANT: Main conversation thread MUST omit threadId — server validates threadId against sub-threads.
        if !thread_id.is_empty() && thread_id != "main" {
            obj.insert("threadId".into(), json!(thread_id));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/conversations/{encoded}/messages"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn stop_team_chat(&self, conv_id: &str) -> Result<(), String> {
        let encoded = urlencoding_component(conv_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/conversations/{encoded}/stop"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn resolve_team_request(
        &self,
        request_id: &str,
        action: &str,
        response: Option<&str>,
    ) -> Result<(), String> {
        self.resolve_team_request_full(request_id, action, response, None, None, None, false, None, None)
            .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn resolve_team_request_full(
        &self,
        request_id: &str,
        action: &str,
        response: Option<&str>,
        connection_id: Option<&str>,
        setup_json: Option<&str>,
        reviewed_args: Option<Value>,
        remember_for_chief: bool,
        chief_pattern: Option<&str>,
        chief_scope: Option<&str>,
    ) -> Result<(), String> {
        let encoded = urlencoding_component(request_id);
        let mut obj = serde_json::Map::new();
        obj.insert("action".into(), json!(action));
        if let Some(r) = response {
            obj.insert("response".into(), json!(r));
        }
        if let Some(cid) = connection_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("connectionId".into(), json!(cid));
        }
        if let Some(setup) = setup_json.filter(|s| !s.trim().is_empty()) {
            obj.insert("setup".into(), json!(setup));
        }
        if let Some(args) = reviewed_args {
            obj.insert("reviewedArgs".into(), args);
        }
        if remember_for_chief {
            obj.insert("rememberForChief".into(), json!(true));
            if let Some(pat) = chief_pattern.filter(|s| !s.trim().is_empty()) {
                obj.insert("chiefPattern".into(), json!(pat.trim()));
            }
            if let Some(scope) = chief_scope.filter(|s| !s.trim().is_empty()) {
                obj.insert("chiefScope".into(), json!(scope));
            }
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/requests/{encoded}"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn save_credential_for_request(
        &self,
        request_id: &str,
        setup_json: &str,
        token: Option<&str>,
        values: Option<&HashMap<String, String>>,
    ) -> Result<String, String> {
        let encoded = urlencoding_component(request_id);
        let mut obj = serde_json::Map::new();
        obj.insert("setup".into(), json!(setup_json));
        if let Some(vals) = values.filter(|m| !m.is_empty()) {
            obj.insert("values".into(), json!(vals));
        } else if let Some(tok) = token {
            obj.insert("token".into(), json!(tok));
        }
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/cowork/requests/{encoded}/credential-save"),
                Some(&Value::Object(obj)),
            )
            .await?;
        Ok(res
            .get("connection")
            .and_then(|c| c.get("id"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn save_custom_connection_quick(
        &self,
        label: &str,
        provider: &str,
        base_url: &str,
        token: &str,
        validation_path: &str,
    ) -> Result<String, String> {
        let val_path = if validation_path.trim().is_empty() {
            "/"
        } else {
            validation_path.trim()
        };
        let body = json!({
            "label": label.trim(),
            "provider": if provider.trim().is_empty() { "custom" } else { provider.trim() },
            "baseUrl": base_url.trim(),
            "capabilities": ["connection.discover"],
            "operations": [{
                "id": "validate",
                "label": "Test connection",
                "capability": "connection.discover",
                "method": "GET",
                "path": val_path,
                "risk": "read",
            }],
            "token": token.trim(),
        });
        let res: Value = self.request(Method::POST, "/api/connections", Some(&body)).await?;
        Ok(res
            .get("connection")
            .and_then(|c| c.get("id"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn probe_ssh_host_key(
        &self,
        request_id: &str,
        base_url: &str,
    ) -> Result<String, String> {
        let encoded = urlencoding_component(request_id);
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/cowork/requests/{encoded}/ssh-host-key"),
                Some(&json!({ "baseUrl": base_url.trim() })),
            )
            .await?;
        res.get("fingerprint")
            .and_then(|v| v.as_str())
            .map(String::from)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Could not read SSH server fingerprint.".to_string())
    }

    pub async fn save_ssh_credential_for_request(
        &self,
        request_id: &str,
        label: &str,
        base_url: &str,
        password: &str,
        host_fingerprint: &str,
    ) -> Result<String, String> {
        let encoded = urlencoding_component(request_id);
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/cowork/requests/{encoded}/ssh-save"),
                Some(&json!({
                    "label": label.trim(),
                    "baseUrl": base_url.trim(),
                    "password": password,
                    "hostFingerprint": host_fingerprint,
                })),
            )
            .await?;
        Ok(res
            .get("connection")
            .and_then(|c| c.get("id"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn submit_browser_auth_for_request(
        &self,
        request_id: &str,
        setup_json: &str,
        values: &HashMap<String, String>,
        terms: &[String],
    ) -> Result<(), String> {
        let encoded = urlencoding_component(request_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/requests/{encoded}/browser-auth"),
            Some(&json!({
                "setup": setup_json,
                "values": values,
                "terms": terms,
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn retry_team_message(
        &self,
        conv_id: &str,
        msg_id: &str,
        attempt: i64,
    ) -> Result<(), String> {
        let cid = urlencoding_component(conv_id);
        let mid = urlencoding_component(msg_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/conversations/{cid}/messages/{mid}/retry"),
            Some(&json!({ "attempt": attempt })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_team_message(&self, conv_id: &str, msg_id: &str) -> Result<(), String> {
        let cid = urlencoding_component(conv_id);
        let mid = urlencoding_component(msg_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/conversations/{cid}/messages/{mid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn add_conversation_folder(&self, conv_id: &str, path: &str) -> Result<(), String> {
        let cid = urlencoding_component(conv_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/conversations/{cid}/folders"),
            Some(&json!({ "path": path.trim() })),
        )
        .await?;
        Ok(())
    }

    pub async fn remove_conversation_folder(
        &self,
        conv_id: &str,
        folder_id: &str,
    ) -> Result<(), String> {
        let cid = urlencoding_component(conv_id);
        let fid = urlencoding_component(folder_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/conversations/{cid}/folders/{fid}"),
            None,
        )
        .await?;
        Ok(())
    }

    // --- Models ---

    pub async fn models_catalog(&self, refresh: bool) -> Result<ModelsCatalogResponse, String> {
        let path = if refresh {
            "/api/models?refresh=1"
        } else {
            "/api/models"
        };
        self.request(Method::GET, path, None).await
    }

    pub async fn save_model_selection(
        &self,
        provider: &str,
        model: &str,
    ) -> Result<ModelSelection, String> {
        let body = json!({
            "provider": provider,
            "model": model,
        });
        self.request(Method::POST, "/api/model-selection", Some(&body))
            .await
    }

    // --- Schedules / Workflows ---

    pub async fn schedules(&self) -> Result<SchedulesResponse, String> {
        self.request(Method::GET, "/api/schedules", None).await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create_schedule_full(
        &self,
        source: &str,
        title: &str,
        goal: &str,
        recurrence: &str,
        every: Option<&str>,
        at_time: Option<&str>,
        days_of_week: Option<&[i32]>,
        run_at: Option<&str>,
        agent_id: Option<&str>,
        conversation_id: Option<&str>,
        timezone: Option<&str>,
    ) -> Result<SchedulesResponse, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("source".into(), json!(source));
        if !title.trim().is_empty() {
            obj.insert("title".into(), json!(title.trim()));
        }
        obj.insert("goal".into(), json!(goal.trim()));
        obj.insert("recurrence".into(), json!(recurrence));
        if let Some(ev) = every.filter(|s| !s.trim().is_empty()) {
            obj.insert("every".into(), json!(ev.trim()));
        }
        if let Some(t) = at_time.filter(|s| !s.trim().is_empty()) {
            obj.insert("atTime".into(), json!(t.trim()));
        }
        if let Some(days) = days_of_week.filter(|d| !d.is_empty()) {
            obj.insert("daysOfWeek".into(), json!(days));
        }
        if let Some(ra) = run_at.filter(|s| !s.trim().is_empty()) {
            obj.insert("runAt".into(), json!(ra.trim()));
            obj.insert("dueAt".into(), json!(ra.trim()));
        }
        if let Some(aid) = agent_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("agentId".into(), json!(aid));
        }
        if let Some(cid) = conversation_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("conversationId".into(), json!(cid));
        }
        if let Some(tz) = timezone.filter(|s| !s.trim().is_empty()) {
            obj.insert("timezone".into(), json!(tz));
        }
        self.request(Method::POST, "/api/schedules", Some(&Value::Object(obj)))
            .await
    }

    pub async fn create_schedule(
        &self,
        source: &str,
        title: &str,
        goal: &str,
        recurrence: &str,
        at_time: Option<&str>,
        agent_id: Option<&str>,
    ) -> Result<SchedulesResponse, String> {
        self.create_schedule_full(source, title, goal, recurrence, None, at_time, None, None, agent_id, None, None)
            .await
    }

    pub async fn update_schedule(
        &self,
        source: &str,
        source_id: &str,
        enabled: Option<bool>,
        goal: Option<&str>,
        at_time: Option<&str>,
    ) -> Result<SchedulesResponse, String> {
        self.update_schedule_full(source, source_id, None, enabled, goal, None, None, at_time, None)
            .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn update_schedule_full(
        &self,
        source: &str,
        source_id: &str,
        title: Option<&str>,
        enabled: Option<bool>,
        goal: Option<&str>,
        recurrence: Option<&str>,
        every: Option<&str>,
        at_time: Option<&str>,
        days_of_week: Option<&[i32]>,
    ) -> Result<SchedulesResponse, String> {
        let s = urlencoding_component(source);
        let sid = urlencoding_component(source_id);
        let mut obj = serde_json::Map::new();
        if let Some(t) = title.filter(|v| !v.trim().is_empty()) {
            obj.insert("title".into(), json!(t.trim()));
        }
        if let Some(en) = enabled {
            obj.insert("enabled".into(), json!(en));
        }
        if let Some(g) = goal.filter(|v| !v.trim().is_empty()) {
            obj.insert("goal".into(), json!(g.trim()));
        }
        if let Some(rec) = recurrence.filter(|v| !v.trim().is_empty()) {
            obj.insert("recurrence".into(), json!(rec.trim()));
        }
        if let Some(ev) = every.filter(|v| !v.trim().is_empty()) {
            obj.insert("every".into(), json!(ev.trim()));
        }
        if let Some(t) = at_time.filter(|v| !v.trim().is_empty()) {
            obj.insert("atTime".into(), json!(t.trim()));
        }
        if let Some(days) = days_of_week.filter(|d| !d.is_empty()) {
            obj.insert("daysOfWeek".into(), json!(days));
        }
        self.request(
            Method::PATCH,
            &format!("/api/schedules/{s}/{sid}"),
            Some(&Value::Object(obj)),
        )
        .await
    }

    pub async fn run_schedule_now(
        &self,
        source: &str,
        source_id: &str,
    ) -> Result<SchedulesResponse, String> {
        let s = urlencoding_component(source);
        let sid = urlencoding_component(source_id);
        self.request(Method::POST, &format!("/api/schedules/{s}/{sid}/run"), None)
            .await
    }

    pub async fn delete_schedule(
        &self,
        source: &str,
        source_id: &str,
    ) -> Result<SchedulesResponse, String> {
        let s = urlencoding_component(source);
        let sid = urlencoding_component(source_id);
        self.request(Method::DELETE, &format!("/api/schedules/{s}/{sid}"), None)
            .await
    }

    // --- Shared Inbox ---

    pub async fn inbox_state(&self) -> Result<InboxStateResponse, String> {
        self.request(Method::GET, "/api/inbox/state", None).await
    }

    pub async fn inbox_messages(&self, room_id: &str) -> Result<InboxMessagesResponse, String> {
        let rid = urlencoding_component(room_id);
        self.request(
            Method::GET,
            &format!("/api/inbox/rooms/{rid}/messages"),
            None,
        )
        .await
    }

    pub async fn send_inbox_message(&self, room_id: &str, text: &str) -> Result<(), String> {
        self.send_inbox_message_with_visibility(room_id, text, false)
            .await
    }

    pub async fn send_inbox_message_with_visibility(
        &self,
        room_id: &str,
        text: &str,
        owner_only: bool,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let mut obj = serde_json::Map::new();
        obj.insert("text".into(), json!(text));
        if owner_only {
            obj.insert("visibility".into(), json!("owner_only"));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/messages"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn send_inbox_typing(&self, room_id: &str, typing: bool) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/typing"),
            Some(&json!({ "typing": typing })),
        )
        .await?;
        Ok(())
    }

    pub async fn toggle_inbox_reaction(
        &self,
        room_id: &str,
        message_id: &str,
        emoji: &str,
    ) -> Result<crate::models::InboxMessage, String> {
        let rid = urlencoding_component(room_id);
        let mid = urlencoding_component(message_id);
        #[derive(serde::Deserialize)]
        struct Resp {
            message: crate::models::InboxMessage,
        }
        let res: Resp = self
            .request(
                Method::POST,
                &format!("/api/inbox/rooms/{rid}/messages/{mid}/reactions"),
                Some(&json!({ "emoji": emoji })),
            )
            .await?;
        Ok(res.message)
    }

    // --- Projects, Files, Skills, Apps, Usage, Runs ---

    pub async fn list_projects(&self) -> Result<Vec<Project>, String> {
        let res: ProjectsResponse = self.request(Method::GET, "/api/projects", None).await?;
        Ok(res.projects)
    }

    pub async fn list_files(&self, root: &str, path: &str) -> Result<FileListing, String> {
        let r = urlencoding_component(root);
        let p = urlencoding_component(path);
        self.request(
            Method::GET,
            &format!("/api/mobile/files?root={r}&path={p}"),
            None,
        )
        .await
    }

    pub async fn list_skills(&self) -> Result<Vec<SkillItem>, String> {
        let res: SkillsResponse = self.request(Method::GET, "/api/skills", None).await?;
        Ok(res.skills)
    }

    pub async fn connected_apps(
        &self,
        agent_id: &str,
        search: &str,
    ) -> Result<ConnectedAppsResponse, String> {
        self.connected_apps_page(agent_id, search, None).await
    }

    pub async fn connected_apps_page(
        &self,
        agent_id: &str,
        search: &str,
        cursor: Option<&str>,
    ) -> Result<ConnectedAppsResponse, String> {
        let mut params = Vec::new();
        if !agent_id.is_empty() {
            params.push(format!("agentId={}", urlencoding_component(agent_id)));
        }
        if !search.is_empty() {
            params.push(format!("search={}", urlencoding_component(search)));
        }
        if let Some(c) = cursor.filter(|s| !s.trim().is_empty()) {
            params.push(format!("cursor={}", urlencoding_component(c)));
        }
        let qs = if params.is_empty() {
            String::new()
        } else {
            format!("?{}", params.join("&"))
        };
        self.request(Method::GET, &format!("/api/connected-apps{qs}"), None)
            .await
    }

    pub async fn get_usage(&self, refresh: bool) -> Result<UsageSummaryResponse, String> {
        let path = if refresh { "/api/usage?refresh=true" } else { "/api/usage" };
        self.request(Method::GET, path, None).await
    }

    // --- Connected Mailboxes (IMAP/SMTP) ---

    pub async fn mail_accounts(&self) -> Result<MailAccountsResponse, String> {
        self.request(Method::GET, "/api/connected-apps/mail/accounts", None)
            .await
    }

    pub async fn mail_folders(&self, account_id: &str) -> Result<MailFoldersResponse, String> {
        let aid = urlencoding_component(account_id);
        self.request(
            Method::GET,
            &format!("/api/connected-apps/mail/folders?accountId={aid}"),
            None,
        )
        .await
    }

    pub async fn mail_messages(
        &self,
        account_id: &str,
        folder: &str,
        limit: usize,
        unread_only: bool,
        query: &str,
    ) -> Result<MailMessagesResponse, String> {
        let aid = urlencoding_component(account_id);
        let fld = urlencoding_component(folder);
        let mut qs = format!("accountId={aid}&folder={fld}&limit={limit}");
        if unread_only {
            qs.push_str("&unreadOnly=true");
        }
        if !query.trim().is_empty() {
            qs.push_str(&format!("&query={}", urlencoding_component(query.trim())));
        }
        self.request(Method::GET, &format!("/api/connected-apps/mail/messages?{qs}"), None)
            .await
    }

    pub async fn mail_read(
        &self,
        account_id: &str,
        folder: &str,
        uid: u64,
    ) -> Result<MailMessageDetail, String> {
        let aid = urlencoding_component(account_id);
        let fld = urlencoding_component(folder);
        self.request(
            Method::GET,
            &format!("/api/connected-apps/mail/message?accountId={aid}&folder={fld}&uid={uid}"),
            None,
        )
        .await
    }

    pub async fn mail_mark(
        &self,
        account_id: &str,
        folder: &str,
        uid: u64,
        read: bool,
    ) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/connected-apps/mail/mark",
            Some(&json!({
                "accountId": account_id,
                "folder": folder,
                "uid": uid,
                "read": read,
            })),
        )
        .await?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn mail_send(
        &self,
        account_id: &str,
        to: &str,
        cc: Option<&str>,
        subject: &str,
        text: &str,
        in_reply_to: Option<&str>,
        references: Option<&str>,
    ) -> Result<MailSendResult, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("accountId".into(), json!(account_id));
        obj.insert("to".into(), json!(to.trim()));
        if let Some(c) = cc.filter(|s| !s.trim().is_empty()) {
            obj.insert("cc".into(), json!(c.trim()));
        }
        obj.insert("subject".into(), json!(subject));
        obj.insert("text".into(), json!(text));
        if let Some(ir) = in_reply_to.filter(|s| !s.trim().is_empty()) {
            obj.insert("inReplyTo".into(), json!(ir));
        }
        if let Some(rf) = references.filter(|s| !s.trim().is_empty()) {
            obj.insert("references".into(), json!(rf));
        }
        self.request(Method::POST, "/api/connected-apps/mail/send", Some(&Value::Object(obj)))
            .await
    }

    pub async fn mail_detect(&self, address: &str) -> Result<Value, String> {
        let addr = urlencoding_component(address.trim());
        self.request(
            Method::GET,
            &format!("/api/connected-apps/mail/detect?address={addr}"),
            None,
        )
        .await
    }

    pub async fn mail_connect(&self, payload: &Value) -> Result<Value, String> {
        self.request(Method::POST, "/api/connected-apps/mail", Some(payload))
            .await
    }

    pub async fn mail_check(&self, account_id: &str) -> Result<Value, String> {
        self.request(
            Method::POST,
            "/api/connected-apps/mail/check",
            Some(&json!({ "accountId": account_id })),
        )
        .await
    }

    pub async fn mail_remove(&self, account_id: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/connected-apps/mail/remove",
            Some(&json!({ "accountId": account_id })),
        )
        .await?;
        Ok(())
    }

    // --- Coding Agent Server Browser ---

    pub async fn server_browser_screenshot(&self) -> Result<ServerBrowserFrameResponse, String> {
        self.request(Method::GET, "/api/server-browser", None).await
    }

    pub async fn server_browser_action(
        &self,
        payload: Value,
    ) -> Result<ServerBrowserActionResponse, String> {
        self.request(Method::POST, "/api/server-browser", Some(&payload))
            .await
    }

    pub async fn list_runs(&self) -> Result<Vec<Run>, String> {
        self.request(Method::GET, "/api/runs", None).await
    }

    pub async fn fetch_avatar_bytes(&self, image_url: &str) -> Result<Vec<u8>, String> {
        if !image_url.starts_with("/api/") {
            return Err("Only server-relative avatar paths are allowed.".to_string());
        }
        let url = format!("{}{image_url}", self.base_url);
        let res = self
            .http
            .get(&url)
            .headers(self.build_auth_headers())
            .send()
            .await
            .map_err(|e| format!("Failed to fetch avatar: {e}"))?;
        if !res.status().is_success() {
            return Err(format!("Avatar request failed ({})", res.status()));
        }
        res.bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| format!("Failed to read avatar bytes: {e}"))
    }

    // --- Full Agent CRUD, Avatar, Prompt Refine & Memory ---

    pub async fn save_teammate_full(&self, payload: &Value) -> Result<Teammate, String> {
        let res: SaveTeammateResponse = self
            .request(Method::POST, "/api/cowork/agents", Some(payload))
            .await?;
        Ok(res.agent)
    }

    pub async fn delete_teammate(&self, agent_id: &str) -> Result<(), String> {
        let encoded = urlencoding_component(agent_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/agents/{encoded}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn upload_agent_avatar(
        &self,
        agent_id: &str,
        data_url: &str,
    ) -> Result<UploadAvatarResponse, String> {
        let encoded = urlencoding_component(agent_id);
        self.request(
            Method::POST,
            &format!("/api/cowork/agents/{encoded}/avatar"),
            Some(&json!({ "dataUrl": data_url })),
        )
        .await
    }

    pub async fn delete_agent_avatar(&self, agent_id: &str) -> Result<UploadAvatarResponse, String> {
        let encoded = urlencoding_component(agent_id);
        self.request(
            Method::DELETE,
            &format!("/api/cowork/agents/{encoded}/avatar"),
            None,
        )
        .await
    }

    pub async fn pikfly_plan(&self, payload: &Value) -> Result<Vec<String>, String> {
        let res: Value = self
            .request(Method::POST, "/api/pikfly/plan", Some(payload))
            .await?;
        let lines = res
            .get("lines")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(lines)
    }

    /// Streams one Pikfly command line at a time via SSE (`POST /api/pikfly/plan/stream`),
    /// falling back to `POST /api/pikfly/plan` if talking to an older server.
    pub async fn pikfly_plan_stream<F>(
        &self,
        payload: &Value,
        mut on_line: F,
    ) -> Result<Vec<String>, String>
    where
        F: FnMut(String),
    {
        use futures_util::StreamExt;

        let url = format!("{}/api/pikfly/plan/stream", self.base_url);
        let resp = self
            .http
            .post(&url)
            .headers(self.build_auth_headers())
            .json(payload)
            .send()
            .await;

        let resp = match resp {
            Ok(r) if r.status().is_success() => r,
            Ok(r) if r.status().as_u16() == 404 => {
                let fallback = self.pikfly_plan(payload).await?;
                for l in &fallback {
                    on_line(l.clone());
                }
                return Ok(fallback);
            }
            Ok(r) => {
                let code = r.status();
                let body = r.text().await.unwrap_or_default();
                return Err(format!("Pikfly stream failed ({code}): {body}"));
            }
            Err(_) => {
                let fallback = self.pikfly_plan(payload).await?;
                for l in &fallback {
                    on_line(l.clone());
                }
                return Ok(fallback);
            }
        };

        let mut stream = resp.bytes_stream();
        let mut buf = String::new();
        let mut collected = Vec::new();
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| format!("Pikfly stream read error: {e}"))?;
            buf.push_str(&String::from_utf8_lossy(&bytes));
            while let Some(pos) = buf.find("\n\n") {
                let frame = buf[..pos].to_string();
                buf.drain(..pos + 2);
                let mut event_name = String::new();
                let mut data_str = String::new();
                for raw_l in frame.lines() {
                    if let Some(ev) = raw_l.strip_prefix("event:") {
                        event_name = ev.trim().to_string();
                    } else if let Some(d) = raw_l.strip_prefix("data:") {
                        data_str.push_str(d.trim());
                    }
                }
                if event_name == "error" {
                    let msg = serde_json::from_str::<Value>(&data_str)
                        .ok()
                        .and_then(|v| v.get("error").and_then(Value::as_str).map(String::from))
                        .unwrap_or_else(|| "Pikfly stream error".to_string());
                    return Err(msg);
                }
                if event_name == "cmd" {
                    if let Ok(v) = serde_json::from_str::<Value>(&data_str) {
                        if let Some(line) = v.get("line").and_then(Value::as_str) {
                            let clean = line.trim().to_string();
                            if !clean.is_empty() {
                                collected.push(clean.clone());
                                on_line(clean);
                            }
                        }
                    }
                }
            }
        }
        Ok(collected)
    }

    pub async fn pikfly_decide(&self, payload: &Value) -> Result<(bool, String), String> {
        let res: Value = self
            .request(Method::POST, "/api/pikfly/decide", Some(payload))
            .await?;
        let answer = res.get("answer").and_then(Value::as_bool).unwrap_or(true);
        let reason = res
            .get("reason")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        Ok((answer, reason))
    }

    pub async fn refine_prompt(&self, text: &str, kind: &str) -> Result<String, String> {
        let res: RefinePromptResponse = self
            .request(
                Method::POST,
                "/api/cowork/refine",
                Some(&json!({ "text": text, "kind": kind })),
            )
            .await?;
        Ok(res.text)
    }

    pub async fn list_agent_memory(&self, agent_id: &str, query: &str) -> Result<AgentMemoryListResponse, String> {
        let encoded = urlencoding_component(agent_id);
        let q = urlencoding_component(query);
        self.request(
            Method::GET,
            &format!("/api/cowork/agents/{encoded}/memory?q={q}"),
            None,
        )
        .await
    }

    pub async fn add_agent_memory(
        &self,
        agent_id: &str,
        claim: &str,
        kind: &str,
    ) -> Result<(), String> {
        let encoded = urlencoding_component(agent_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/agents/{encoded}/memory"),
            Some(&json!({ "claim": claim.trim(), "type": kind })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_agent_memory(&self, agent_id: &str, memory_id: &str) -> Result<(), String> {
        let aid = urlencoding_component(agent_id);
        let mid = urlencoding_component(memory_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/agents/{aid}/memory/{mid}"),
            None,
        )
        .await?;
        Ok(())
    }

    // --- Spaces, Threads & Attachments ---

    pub async fn list_spaces(&self) -> Result<SpacesResponse, String> {
        self.request(Method::GET, "/api/spaces", None).await
    }

    pub async fn create_space(&self, name: &str) -> Result<SpacesResponse, String> {
        self.request(
            Method::POST,
            "/api/spaces",
            Some(&json!({ "name": name.trim() })),
        )
        .await
    }

    pub async fn activate_space(&self, space_id: &str) -> Result<SpacesResponse, String> {
        let sid = urlencoding_component(space_id);
        self.request(
            Method::POST,
            &format!("/api/spaces/{sid}/activate"),
            Some(&json!({})),
        )
        .await
    }

    pub async fn create_thread(&self, conv_id: &str, title: &str) -> Result<TeamThread, String> {
        let cid = urlencoding_component(conv_id);
        let res: CreateThreadResponse = self
            .request(
                Method::POST,
                &format!("/api/cowork/conversations/{cid}/threads"),
                Some(&json!({ "title": title.trim() })),
            )
            .await?;
        Ok(res.thread)
    }

    pub async fn list_widgets(&self, conv_id: &str) -> Result<Vec<TeamWidget>, String> {
        let cid = urlencoding_component(conv_id);
        let res: WidgetsResponse = self
            .request(
                Method::GET,
                &format!("/api/cowork/conversations/{cid}/widgets"),
                None,
            )
            .await?;
        Ok(res.widgets)
    }

    pub async fn create_widget(
        &self,
        conv_id: &str,
        title: &str,
        kind: &str,
        data: Value,
        shared: bool,
    ) -> Result<TeamWidget, String> {
        let cid = urlencoding_component(conv_id);
        let res: SaveWidgetResponse = self
            .request(
                Method::POST,
                &format!("/api/cowork/conversations/{cid}/widgets"),
                Some(&json!({
                    "title": title.trim(),
                    "kind": kind,
                    "data": data,
                    "shared": shared,
                })),
            )
            .await?;
        Ok(res.widget)
    }

    pub async fn toggle_widget_checklist_item(
        &self,
        widget_id: &str,
        index: usize,
        done: bool,
    ) -> Result<TeamWidget, String> {
        let wid = urlencoding_component(widget_id);
        let res: SaveWidgetResponse = self
            .request(
                Method::PATCH,
                &format!("/api/cowork/widgets/{wid}"),
                Some(&json!({ "op": "toggle", "index": index, "done": done })),
            )
            .await?;
        Ok(res.widget)
    }

    pub async fn delete_widget(&self, widget_id: &str) -> Result<(), String> {
        let wid = urlencoding_component(widget_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/cowork/widgets/{wid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn update_widget_shared(&self, widget_id: &str, shared: bool) -> Result<TeamWidget, String> {
        let wid = urlencoding_component(widget_id);
        let res: SaveWidgetResponse = self
            .request(
                Method::PATCH,
                &format!("/api/cowork/widgets/{wid}"),
                Some(&json!({ "op": "layout", "shared": shared })),
            )
            .await?;
        Ok(res.widget)
    }

    pub async fn widget_runtime(&self, widget_id: &str, body: Value) -> Result<Value, String> {
        let wid = urlencoding_component(widget_id);
        self.request(
            Method::POST,
            &format!("/api/cowork/widgets/{wid}/runtime"),
            Some(&body),
        )
        .await
    }

    pub async fn remove_project(&self, path: &str, name: &str, delete_files: bool) -> Result<(), String> {
        let mut obj = serde_json::Map::new();
        if !path.trim().is_empty() {
            obj.insert("path".into(), json!(path.trim()));
        }
        if !name.trim().is_empty() {
            obj.insert("name".into(), json!(name.trim()));
        }
        if delete_files {
            obj.insert("deleteFiles".into(), json!(true));
        }
        self.execute_raw(Method::DELETE, "/api/projects", Some(&Value::Object(obj)))
            .await?;
        Ok(())
    }

    pub async fn send_team_message_with_files(
        &self,
        conv_id: &str,
        msg_id: &str,
        text: &str,
        thread_id: &str,
        files: Vec<(String, String, String)>, // (name, mime, data_url)
        referenced_ids: &[String],
    ) -> Result<(), String> {
        let encoded = urlencoding_component(conv_id);
        let mut obj = serde_json::Map::new();
        obj.insert("id".into(), json!(msg_id));
        obj.insert("text".into(), json!(text));
        if !thread_id.is_empty() && thread_id != "main" {
            obj.insert("threadId".into(), json!(thread_id));
        }
        if !referenced_ids.is_empty() {
            obj.insert("referencedMessageIds".into(), json!(referenced_ids));
        }
        if !files.is_empty() {
            let arr: Vec<Value> = files
                .into_iter()
                .map(|(name, mime, data_url)| {
                    json!({
                        "name": name,
                        "type": mime,
                        "dataUrl": data_url,
                    })
                })
                .collect();
            obj.insert("files".into(), Value::Array(arr));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/conversations/{encoded}/messages"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    // --- Projects, Writable Files & Git ---

    pub async fn add_project(&self, path: &str) -> Result<Project, String> {
        self.add_project_on_peer(path, None).await
    }

    /// Add a project folder. Without `peer_id` the server registers a folder on
    /// its own filesystem, or a folder shared by a linked Local PC (laptop).
    pub async fn add_project_on_peer(&self, path: &str, peer_id: Option<&str>) -> Result<Project, String> {
        let trimmed = path.trim();
        let has_folder_name = std::path::Path::new(trimmed)
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|s| !s.trim().is_empty());
        if !has_folder_name {
            return Err("Choose a project folder inside a drive.".to_string());
        }
        let mut obj = serde_json::Map::new();
        // Send only `path` (and optional `peerId`) so folder-aware servers register
        // the existing folder with its basename, while older name-only servers reject
        // cleanly instead of creating bogus duplicate folders on disk.
        obj.insert("path".into(), json!(trimmed));
        if let Some(pid) = peer_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("peerId".into(), json!(pid.trim()));
        }
        let project: Project = match self
            .request(Method::POST, "/api/projects", Some(&Value::Object(obj)))
            .await
        {
            Ok(project) => project,
            Err(err) if err.to_ascii_lowercase().contains("project name is required") => {
                return Err(
                    "The server did not register the selected folder. Update the Agent server to a version that supports adding existing folders."
                        .to_string(),
                );
            }
            Err(err) => return Err(err),
        };
        // A name-only server can create a different folder instead of registering
        // the selected one. Never present that response as a successful import.
        if !same_project_folder(trimmed, &project.path) {
            return Err(format!(
                "The server did not register the selected folder. Update the Agent server to a version that supports adding existing folders. Server returned: {}",
                project.path
            ));
        }
        Ok(project)
    }

    /// Create a new project in the connected server workspace (a cloud project
    /// when the server runs in the cloud).
    pub async fn create_project(&self, name: &str) -> Result<Project, String> {
        self.request(
            Method::POST,
            "/api/projects",
            Some(&json!({ "name": name.trim() })),
        )
        .await
    }

    pub async fn save_file(
        &self,
        root: &str,
        path: &str,
        revision: Option<&str>,
        content: &str,
    ) -> Result<(), String> {
        let mut obj = serde_json::Map::new();
        obj.insert("root".into(), json!(root));
        obj.insert("path".into(), json!(path));
        obj.insert("content".into(), json!(content));
        obj.insert("approved".into(), json!(true));
        if let Some(rev) = revision.filter(|s| !s.is_empty()) {
            obj.insert("revision".into(), json!(rev));
        }
        self.execute_raw(Method::PUT, "/api/mobile/files", Some(&Value::Object(obj)))
            .await?;
        Ok(())
    }

    pub async fn git_status(&self, project_path: &str) -> Result<GitStatus, String> {
        let p = urlencoding_component(project_path);
        self.request(Method::GET, &format!("/api/git?path={p}"), None)
            .await
    }

    pub async fn git_diff(&self, project_path: &str, file: Option<&str>) -> Result<String, String> {
        let mut url = format!("/api/git/diff?path={}", urlencoding_component(project_path));
        if let Some(f) = file.filter(|s| !s.is_empty()) {
            url.push_str(&format!("&file={}", urlencoding_component(f)));
        }
        let res: GitDiffResponse = self.request(Method::GET, &url, None).await?;
        Ok(res.diff)
    }

    pub async fn git_commit(&self, project_path: &str, message: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/git/commit",
            Some(&json!({ "path": project_path, "message": message.trim() })),
        )
        .await?;
        Ok(())
    }

    pub async fn git_push(&self, project_path: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/git/push",
            Some(&json!({ "path": project_path })),
        )
        .await?;
        Ok(())
    }

    // --- Coding Agent Runs & Gates ---

    pub async fn run_events(&self, run_id: &str, after: i64, frames_after: i64) -> Result<EventPage, String> {
        let rid = urlencoding_component(run_id);
        self.request(
            Method::GET,
            &format!("/api/mobile/runs/{rid}/events?after={after}&framesAfter={frames_after}"),
            None,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_run(
        &self,
        goal: &str,
        project_path: &str,
        mode: &str,
        provider: Option<&str>,
        model: Option<&str>,
        effort: Option<&str>,
        specialist: Option<&str>,
        files: &[(String, String, String)],
    ) -> Result<String, String> {
        let (server_mode, review) = match mode {
            "plan" => ("standard", true),
            "ask" | "chat" => ("chat", false),
            "fast" => ("fast", false),
            "standard" => ("standard", true),
            _ => ("agent", false),
        };
        let mut obj = serde_json::Map::new();
        obj.insert("goal".into(), json!(goal.trim()));
        obj.insert("projectPath".into(), json!(project_path));
        obj.insert("mode".into(), json!(server_mode));
        obj.insert("autoApprove".into(), json!(false));
        obj.insert("review".into(), json!(review));
        let mut has_explicit_prov = false;
        let mut has_explicit_model = false;
        if let Some(p) = provider.filter(|s| !s.is_empty()) {
            obj.insert("provider".into(), json!(p));
            has_explicit_prov = true;
        }
        if let Some(m) = model.filter(|s| !s.is_empty()) {
            obj.insert("model".into(), json!(m));
            has_explicit_model = true;
        }
        if has_explicit_prov && has_explicit_model {
            obj.insert("useSelectedModel".into(), json!(true));
        }
        if let Some(e) = effort.filter(|s| !s.is_empty()) {
            obj.insert("effort".into(), json!(e));
        }
        if let Some(sp) = specialist.filter(|s| !s.trim().is_empty()) {
            obj.insert("specialist".into(), json!(sp.trim()));
        }
        if !files.is_empty() {
            let file_vals: Vec<Value> = files
                .iter()
                .map(|(name, mime, data_url)| json!({ "name": name, "type": mime, "dataUrl": data_url }))
                .collect();
            obj.insert("files".into(), Value::Array(file_vals));
        }
        let res: StartRunResponse = self
            .request(Method::POST, "/api/runs", Some(&Value::Object(obj)))
            .await?;
        Ok(res.run_id)
    }

    pub async fn tag_run_folder(&self, run_id: &str, path: &str) -> Result<RunFoldersResponse, String> {
        let rid = urlencoding_component(run_id);
        self.request(
            Method::POST,
            &format!("/api/runs/{rid}/folders"),
            Some(&json!({ "path": path.trim() })),
        )
        .await
    }

    pub async fn untag_run_folder(&self, run_id: &str, path: &str) -> Result<RunFoldersResponse, String> {
        let rid = urlencoding_component(run_id);
        self.request(
            Method::DELETE,
            &format!("/api/runs/{rid}/folders"),
            Some(&json!({ "path": path.trim() })),
        )
        .await
    }

    pub async fn set_run_folder_writable(
        &self,
        run_id: &str,
        path: &str,
        writable: bool,
    ) -> Result<RunFoldersResponse, String> {
        let rid = urlencoding_component(run_id);
        self.request(
            Method::PATCH,
            &format!("/api/runs/{rid}/folders"),
            Some(&json!({ "path": path.trim(), "writable": writable })),
        )
        .await
    }

    pub async fn send_run_message(
        &self,
        run_id: &str,
        text: &str,
        mode: Option<&str>,
        provider: Option<&str>,
        model: Option<&str>,
        effort: Option<&str>,
        files: &[(String, String, String)],
    ) -> Result<(), String> {
        let rid = urlencoding_component(run_id);
        let (server_mode, review) = match mode.unwrap_or("agent") {
            "plan" => ("standard", true),
            "ask" | "chat" => ("chat", false),
            "fast" => ("fast", false),
            "standard" => ("standard", true),
            _ => ("agent", false),
        };
        let mut obj = serde_json::Map::new();
        obj.insert("text".into(), json!(text.trim()));
        obj.insert("review".into(), json!(review));
        if mode.is_some_and(|s| !s.is_empty()) {
            obj.insert("mode".into(), json!(server_mode));
        }
        let mut has_explicit_prov = false;
        let mut has_explicit_model = false;
        if let Some(p) = provider.filter(|s| !s.is_empty()) {
            obj.insert("provider".into(), json!(p));
            has_explicit_prov = true;
        }
        if let Some(m) = model.filter(|s| !s.is_empty()) {
            obj.insert("model".into(), json!(m));
            has_explicit_model = true;
        }
        if has_explicit_prov && has_explicit_model {
            obj.insert("useSelectedModel".into(), json!(true));
        }
        if let Some(e) = effort.filter(|s| !s.is_empty()) {
            obj.insert("effort".into(), json!(e));
        }
        if !files.is_empty() {
            let file_vals: Vec<Value> = files
                .iter()
                .map(|(name, mime, data_url)| json!({ "name": name, "type": mime, "dataUrl": data_url }))
                .collect();
            obj.insert("files".into(), Value::Array(file_vals));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/runs/{rid}/message"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn stop_run(&self, run_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(run_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/runs/{rid}/stop"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_run(&self, run_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(run_id);
        self.execute_raw(Method::DELETE, &format!("/api/runs/{rid}"), None)
            .await?;
        Ok(())
    }

    pub async fn resolve_approval(&self, approval_id: &str, approved: bool) -> Result<(), String> {
        let aid = urlencoding_component(approval_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/approvals/{aid}"),
            Some(&json!({ "approved": approved })),
        )
        .await?;
        Ok(())
    }

    pub async fn resolve_plan_review(
        &self,
        review_id: &str,
        approved: bool,
        note: Option<&str>,
    ) -> Result<(), String> {
        let rid = urlencoding_component(review_id);
        let mut obj = serde_json::Map::new();
        obj.insert("approved".into(), json!(approved));
        if let Some(n) = note.filter(|s| !s.trim().is_empty()) {
            obj.insert("note".into(), json!(n.trim()));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/plan-review/{rid}"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn submit_answer(
        &self,
        answer_id: &str,
        answers: Vec<String>,
    ) -> Result<(), String> {
        let aid = urlencoding_component(answer_id);
        let joined = answers
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        self.execute_raw(
            Method::POST,
            &format!("/api/answers/{aid}"),
            Some(&json!({ "answer": joined, "answers": answers })),
        )
        .await?;
        Ok(())
    }

    pub async fn submit_run_connection(
        &self,
        run_id: &str,
        existing_connection_id: Option<&str>,
        label: &str,
        provider: &str,
        base_url: &str,
        documentation_url: Option<&str>,
        validation_path: &str,
        capabilities: &[String],
        token: &str,
    ) -> Result<(), String> {
        let rid = urlencoding_component(run_id);
        let mut obj = serde_json::Map::new();
        if let Some(id) = existing_connection_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("id".into(), json!(id.trim()));
        }
        if !label.trim().is_empty() {
            obj.insert("label".into(), json!(label.trim()));
        }
        if !provider.trim().is_empty() {
            obj.insert("provider".into(), json!(provider.trim().to_lowercase()));
        }
        if !base_url.trim().is_empty() {
            obj.insert("baseUrl".into(), json!(base_url.trim()));
        }
        if let Some(docs) = documentation_url.filter(|s| !s.trim().is_empty()) {
            obj.insert("documentationUrl".into(), json!(docs.trim()));
        }
        if !validation_path.trim().is_empty() {
            obj.insert("validationPath".into(), json!(validation_path.trim()));
        }
        if !capabilities.is_empty() {
            obj.insert("capabilities".into(), json!(capabilities));
        }
        obj.insert("token".into(), json!(token.trim()));
        self.execute_raw(
            Method::POST,
            &format!("/api/runs/{rid}/connection"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn run_checkpoints(&self, run_id: &str) -> Result<Vec<RunCheckpoint>, String> {
        let rid = urlencoding_component(run_id);
        let res: CheckpointsResponse = self
            .request(Method::GET, &format!("/api/runs/{rid}/checkpoints"), None)
            .await?;
        Ok(res.checkpoints)
    }

    pub async fn restore_checkpoint(&self, run_id: &str, checkpoint_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(run_id);
        let cid = urlencoding_component(checkpoint_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/runs/{rid}/checkpoints/{cid}/restore"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    // --- Shared Inbox Workspace ---

    #[allow(clippy::too_many_arguments)]
    pub async fn create_inbox_room_full(
        &self,
        title: &str,
        kind: &str,
        agent_ids: Vec<String>,
        member_ids: Vec<String>,
        trigger_mode: &str,
        notes_visibility: &str,
        project_path: Option<&str>,
        project_collaboration: bool,
        memory_mode: &str,
        guest_can_run_code: bool,
        guest_can_view_files: bool,
    ) -> Result<InboxRoom, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("title".into(), json!(title.trim()));
        obj.insert("kind".into(), json!(kind));
        obj.insert("activeAgentIds".into(), json!(agent_ids));
        obj.insert("memberIds".into(), json!(member_ids));
        let mode = if trigger_mode.trim().is_empty() {
            if kind == "group" { "mention" } else { "auto" }
        } else {
            trigger_mode.trim()
        };
        obj.insert("agentTriggerMode".into(), json!(mode));
        if !notes_visibility.trim().is_empty() {
            obj.insert("notesVisibility".into(), json!(notes_visibility.trim()));
        }
        if !memory_mode.trim().is_empty() {
            obj.insert("memoryMode".into(), json!(memory_mode.trim()));
        }
        if let Some(pp) = project_path.filter(|s| !s.trim().is_empty()) {
            obj.insert("projectPath".into(), json!(pp.trim()));
        }
        if project_collaboration {
            obj.insert("projectCollaboration".into(), json!(true));
            if guest_can_run_code {
                obj.insert("guestCanRunCode".into(), json!(true));
            }
            if guest_can_view_files {
                obj.insert("guestCanViewFiles".into(), json!(true));
            }
        }
        let res: InboxCreateRoomResponse = self
            .request(Method::POST, "/api/inbox/rooms", Some(&Value::Object(obj)))
            .await?;
        Ok(res.room)
    }

    pub async fn list_inbox_files(
        &self,
        room_id: &str,
        rel_path: &str,
    ) -> Result<InboxFilesListResponse, String> {
        let rid = urlencoding_component(room_id);
        let url = if rel_path.trim().is_empty() {
            format!("/api/inbox/rooms/{rid}/files")
        } else {
            format!("/api/inbox/rooms/{rid}/files?path={}", urlencoding_component(rel_path.trim()))
        };
        self.request(Method::GET, &url, None).await
    }

    pub async fn read_inbox_file(
        &self,
        room_id: &str,
        rel_path: &str,
    ) -> Result<InboxFileReadResponse, String> {
        let rid = urlencoding_component(room_id);
        let url = format!(
            "/api/inbox/rooms/{rid}/file?path={}",
            urlencoding_component(rel_path.trim())
        );
        self.request(Method::GET, &url, None).await
    }

    pub async fn workflow_triggers(&self) -> Result<WorkflowTriggersResponse, String> {
        self.request(Method::GET, "/api/workflows/triggers", None).await
    }

    pub async fn upsert_workflow_trigger(
        &self,
        workflow_id: &str,
        body: Value,
    ) -> Result<WorkflowTriggerUpsertResponse, String> {
        let wid = urlencoding_component(workflow_id);
        self.request(Method::PUT, &format!("/api/workflows/triggers/{wid}"), Some(&body))
            .await
    }

    pub async fn delete_workflow_trigger(&self, id: &str) -> Result<(), String> {
        let enc = urlencoding_component(id);
        self.execute_raw(Method::DELETE, &format!("/api/workflows/triggers/{enc}"), None)
            .await?;
        Ok(())
    }

    pub async fn test_workflow_trigger(
        &self,
        id: &str,
        sample_input: Option<&str>,
    ) -> Result<WorkflowTriggerTestResponse, String> {
        let enc = urlencoding_component(id);
        let mut body = serde_json::Map::new();
        if let Some(sample) = sample_input.map(str::trim).filter(|s| !s.is_empty()) {
            body.insert("sampleInput".into(), json!(sample));
        }
        self.request(
            Method::POST,
            &format!("/api/workflows/triggers/{enc}/test"),
            Some(&Value::Object(body)),
        )
        .await
    }

    pub async fn update_inbox_room(&self, room_id: &str, patch: Value) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        self.execute_raw(Method::PATCH, &format!("/api/inbox/rooms/{rid}"), Some(&patch))
            .await?;
        Ok(())
    }

    pub async fn delete_inbox_room(&self, room_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        self.execute_raw(Method::DELETE, &format!("/api/inbox/rooms/{rid}"), None)
            .await?;
        Ok(())
    }

    pub async fn inbox_workspace(&self, room_id: &str) -> Result<InboxWorkspaceResponse, String> {
        let rid = urlencoding_component(room_id);
        self.request(
            Method::GET,
            &format!("/api/inbox/rooms/{rid}/workspace"),
            None,
        )
        .await
    }

    pub async fn summarize_inbox_room(&self, room_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/summarize"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn create_inbox_note(
        &self,
        room_id: &str,
        kind: &str,
        title: &str,
        content: &str,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/notes"),
            Some(&json!({
                "kind": if kind.is_empty() { "note" } else { kind },
                "title": title.trim(),
                "content": content.trim(),
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn share_inbox_note(
        &self,
        room_id: &str,
        note_id: &str,
        include_tasks: bool,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let nid = urlencoding_component(note_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/notes/{nid}/share"),
            Some(&json!({ "includeTasks": include_tasks })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_inbox_note(&self, room_id: &str, note_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let nid = urlencoding_component(note_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/inbox/rooms/{rid}/notes/{nid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn create_inbox_task(
        &self,
        room_id: &str,
        title: &str,
        description: &str,
        kind: &str,
        assignee: &str,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let mut obj = serde_json::Map::new();
        obj.insert("title".into(), json!(title.trim()));
        if !description.trim().is_empty() {
            obj.insert("description".into(), json!(description.trim()));
        }
        obj.insert("kind".into(), json!(if kind.is_empty() { "action" } else { kind }));
        if !assignee.trim().is_empty() {
            obj.insert("assignee".into(), json!(assignee.trim()));
        }
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/tasks"),
            Some(&Value::Object(obj)),
        )
        .await?;
        Ok(())
    }

    pub async fn update_inbox_task_status(
        &self,
        room_id: &str,
        task_id: &str,
        status: &str,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let tid = urlencoding_component(task_id);
        self.execute_raw(
            Method::PATCH,
            &format!("/api/inbox/rooms/{rid}/tasks/{tid}"),
            Some(&json!({ "status": status })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_inbox_task(&self, room_id: &str, task_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let tid = urlencoding_component(task_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/inbox/rooms/{rid}/tasks/{tid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn delegate_inbox_task_code(
        &self,
        room_id: &str,
        task_id: &str,
        project_path: Option<&str>,
    ) -> Result<String, String> {
        let rid = urlencoding_component(room_id);
        let tid = urlencoding_component(task_id);
        let mut obj = serde_json::Map::new();
        if let Some(p) = project_path.filter(|s| !s.trim().is_empty()) {
            obj.insert("projectPath".into(), json!(p.trim()));
        }
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/inbox/rooms/{rid}/tasks/{tid}/delegate-code"),
                Some(&Value::Object(obj)),
            )
            .await?;
        Ok(res
            .get("runId")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn delegate_inbox_task_subagent(
        &self,
        room_id: &str,
        task_id: &str,
    ) -> Result<(), String> {
        let rid = urlencoding_component(room_id);
        let tid = urlencoding_component(task_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/rooms/{rid}/tasks/{tid}/delegate-subagent"),
            Some(&json!({ "role": "research-specialist", "saveAsNote": true })),
        )
        .await?;
        Ok(())
    }

    pub async fn start_inbox_project_run(
        &self,
        room_id: &str,
        title: &str,
        goal: &str,
        project_path: Option<&str>,
        mode: &str,
    ) -> Result<String, String> {
        let rid = urlencoding_component(room_id);
        let mut obj = serde_json::Map::new();
        if !title.trim().is_empty() {
            obj.insert("title".into(), json!(title.trim()));
        }
        obj.insert("goal".into(), json!(goal.trim()));
        obj.insert("mode".into(), json!(if mode == "fast" { "fast" } else { "agent" }));
        if let Some(p) = project_path.filter(|s| !s.trim().is_empty()) {
            obj.insert("projectPath".into(), json!(p.trim()));
        }
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/inbox/rooms/{rid}/project-run"),
                Some(&Value::Object(obj)),
            )
            .await?;
        Ok(res
            .get("runId")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn create_inbox_invite(
        &self,
        label: &str,
        target_email: &str,
        scope_type: &str,
        room_id: Option<&str>,
        tool_policy: &str,
        max_uses: i32,
    ) -> Result<String, String> {
        let mut obj = serde_json::Map::new();
        if !label.trim().is_empty() {
            obj.insert("label".into(), json!(label.trim()));
        }
        if !target_email.trim().is_empty() {
            obj.insert("targetEmail".into(), json!(target_email.trim()));
        }
        obj.insert("scopeType".into(), json!(scope_type));
        if let Some(rid) = room_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("roomId".into(), json!(rid.trim()));
        }
        obj.insert("toolPolicy".into(), json!(tool_policy));
        obj.insert("maxUses".into(), json!(max_uses.max(1)));
        let res: Value = self
            .request(Method::POST, "/api/inbox/invites", Some(&Value::Object(obj)))
            .await?;
        let url = res
            .get("invite")
            .and_then(|i| i.get("pikpamInviteUrl").or_else(|| i.get("code")))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        Ok(url)
    }

    pub async fn revoke_inbox_invite(&self, invite_id: &str) -> Result<(), String> {
        let iid = urlencoding_component(invite_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/inbox/invites/{iid}/revoke"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn update_inbox_member(&self, member_id: &str, patch: Value) -> Result<(), String> {
        let mid = urlencoding_component(member_id);
        self.execute_raw(
            Method::PATCH,
            &format!("/api/inbox/members/{mid}"),
            Some(&patch),
        )
        .await?;
        Ok(())
    }

    // --- Settings Console APIs ---

    pub async fn coding_permissions(&self) -> Result<CodingPermissions, String> {
        self.request(Method::GET, "/api/coding-permissions", None)
            .await
    }

    pub async fn save_coding_permissions(&self, access: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/coding-permissions",
            Some(&json!({ "access": access })),
        )
        .await?;
        Ok(())
    }

    pub async fn chief_settings(&self) -> Result<ChiefSettingsResponse, String> {
        self.request(Method::GET, "/api/chief/settings", None).await
    }

    pub async fn save_chief_settings(
        &self,
        preset: &str,
        advisor_enabled: bool,
    ) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/chief/settings",
            Some(&json!({ "preset": preset, "advisorEnabled": advisor_enabled })),
        )
        .await?;
        Ok(())
    }

    pub async fn add_chief_answer_rule(&self, pattern: &str, answer: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/chief/rules/answers",
            Some(&json!({ "pattern": pattern.trim(), "answer": answer.trim() })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_chief_answer_rule(&self, rule_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(rule_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/chief/rules/answers/{rid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn add_chief_command_rule(&self, prefix: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/chief/rules/commands",
            Some(&json!({ "prefix": prefix.trim() })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_chief_command_rule(&self, rule_id: &str) -> Result<(), String> {
        let rid = urlencoding_component(rule_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/chief/rules/commands/{rid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn chief_decisions(&self, limit: usize) -> Result<ChiefDecisionsResponse, String> {
        self.request(
            Method::GET,
            &format!("/api/chief/decisions?limit={limit}"),
            None,
        )
        .await
    }

    pub async fn revoke_chief_decision(&self, decision_id: &str) -> Result<(), String> {
        let did = urlencoding_component(decision_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/chief/decisions/{did}/revoke"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn vault_list(&self) -> Result<PersonalVaultListResponse, String> {
        self.request(Method::GET, "/api/vault/items", None).await
    }

    pub async fn save_vault_item(&self, payload: &Value) -> Result<(), String> {
        self.execute_raw(Method::POST, "/api/vault/items", Some(payload))
            .await?;
        Ok(())
    }

    pub async fn vault_reveal(&self, id: &str) -> Result<PersonalVaultItemFull, String> {
        let eid = urlencoding_component(id);
        let res: PersonalVaultRevealResponse = self
            .request(Method::GET, &format!("/api/vault/items/{eid}?reveal=1"), None)
            .await?;
        Ok(res.item)
    }

    pub async fn update_vault_item(&self, id: &str, payload: &Value) -> Result<(), String> {
        let eid = urlencoding_component(id);
        self.execute_raw(Method::PUT, &format!("/api/vault/items/{eid}"), Some(payload))
            .await?;
        Ok(())
    }

    pub async fn delete_vault_item(&self, id: &str) -> Result<(), String> {
        let eid = urlencoding_component(id);
        self.execute_raw(Method::DELETE, &format!("/api/vault/items/{eid}"), None)
            .await?;
        Ok(())
    }

    pub async fn save_vault_policy(&self, policy: &Value) -> Result<(), String> {
        self.execute_raw(Method::POST, "/api/vault/policy", Some(policy))
            .await?;
        Ok(())
    }

    pub async fn list_custom_connections(&self) -> Result<CustomConnectionsResponse, String> {
        self.request(Method::GET, "/api/connections", None).await
    }

    pub async fn save_custom_connection(
        &self,
        payload: &Value,
    ) -> Result<CustomConnectionProfile, String> {
        let res: Value = self
            .request(Method::POST, "/api/connections", Some(payload))
            .await?;
        let conn = res
            .get("connection")
            .cloned()
            .ok_or_else(|| "Server did not return the saved connection.".to_string())?;
        serde_json::from_value(conn)
            .map_err(|e| format!("Unexpected saved connection response: {e}"))
    }

    pub async fn test_custom_connection(&self, id: &str) -> Result<String, String> {
        let eid = urlencoding_component(id);
        let res: Value = self
            .request(
                Method::POST,
                &format!("/api/connections/{eid}/test"),
                Some(&json!({})),
            )
            .await?;
        Ok(res
            .get("message")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| res.get("status").and_then(|v| v.as_str()))
            .unwrap_or("Connection validated")
            .to_string())
    }

    pub async fn delete_custom_connection(&self, id: &str) -> Result<(), String> {
        let eid = urlencoding_component(id);
        self.execute_raw(Method::DELETE, &format!("/api/connections/{eid}"), None)
            .await?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn connect_app_with_credentials(
        &self,
        service: &str,
        agent_id: &str,
        auth_config_id: &str,
        auth_scheme: &str,
        fields: &HashMap<String, String>,
        alias: Option<&str>,
        request_id: Option<&str>,
    ) -> Result<ConnectAppResponse, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("agentId".into(), json!(agent_id));
        obj.insert("service".into(), json!(service));
        if !auth_config_id.trim().is_empty() {
            obj.insert("authConfigId".into(), json!(auth_config_id));
        }
        if !auth_scheme.trim().is_empty() {
            obj.insert("authScheme".into(), json!(auth_scheme));
        }
        obj.insert("fields".into(), json!(fields));
        if let Some(a) = alias.map(str::trim).filter(|s| !s.is_empty()) {
            obj.insert("alias".into(), json!(a));
        }
        if let Some(rid) = request_id.map(str::trim).filter(|s| !s.is_empty()) {
            obj.insert("requestId".into(), json!(rid));
        }
        self.request(
            Method::POST,
            "/api/connected-apps/connect",
            Some(&Value::Object(obj)),
        )
        .await
    }

    pub async fn revoke_app_permission(&self, permission_id: &str) -> Result<(), String> {
        let pid = urlencoding_component(permission_id);
        self.execute_raw(
            Method::DELETE,
            &format!("/api/connected-apps/permissions/{pid}"),
            None,
        )
        .await?;
        Ok(())
    }

    pub async fn connect_app(
        &self,
        service: &str,
        agent_id: &str,
        request_id: Option<&str>,
    ) -> Result<ConnectAppResponse, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("agentId".into(), json!(agent_id));
        obj.insert("service".into(), json!(service));
        if let Some(rid) = request_id.filter(|s| !s.trim().is_empty()) {
            obj.insert("requestId".into(), json!(rid));
        }
        self.request(
            Method::POST,
            "/api/connected-apps/connect",
            Some(&Value::Object(obj)),
        )
        .await
    }

    pub async fn assign_app_account(&self, agent_id: &str, account_id: &str) -> Result<(), String> {
        self.assign_app_account_with_request(agent_id, account_id, None).await
    }

    pub async fn assign_app_account_with_request(
        &self,
        agent_id: &str,
        account_id: &str,
        request_id: Option<&str>,
    ) -> Result<(), String> {
        let mut body = json!({ "agentId": agent_id, "accountId": account_id });
        if let Some(rid) = request_id.filter(|s| !s.trim().is_empty()) {
            body["requestId"] = json!(rid);
        }
        self.execute_raw(Method::POST, "/api/connected-apps/assign", Some(&body))
            .await?;
        Ok(())
    }

    pub async fn disconnect_app(&self, agent_id: &str, account_id: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/connected-apps/disconnect",
            Some(&json!({ "agentId": agent_id, "accountId": account_id })),
        )
        .await?;
        Ok(())
    }

    pub async fn configure_composio(&self, api_key: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/connected-apps/configure",
            Some(&json!({ "apiKey": api_key.trim() })),
        )
        .await?;
        Ok(())
    }

    pub async fn list_mcp_servers(&self) -> Result<McpResponse, String> {
        self.request(Method::GET, "/api/mcp", None).await
    }

    pub async fn add_mcp_server(&self, name: &str, command: &str, args: Vec<String>) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/mcp",
            Some(&json!({ "name": name.trim(), "command": command.trim(), "args": args })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_mcp_server(&self, name: &str) -> Result<(), String> {
        let n = urlencoding_component(name);
        self.execute_raw(Method::DELETE, &format!("/api/mcp/{n}"), None)
            .await?;
        Ok(())
    }

    pub async fn get_team_profile(&self) -> Result<TeamProfileData, String> {
        let res: TeamProfileResponse = self.request(Method::GET, "/api/cowork/profile", None).await?;
        Ok(res.profile)
    }

    pub async fn save_team_profile(&self, profile: &TeamProfileData) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/cowork/profile",
            Some(&json!({
                "name": profile.name.trim(),
                "about": profile.about.trim(),
                "preferences": profile.preferences.trim(),
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn list_pending_skills(&self) -> Result<PendingSkillsResponse, String> {
        self.request(Method::GET, "/api/cowork/skills/pending", None)
            .await
    }

    pub async fn resolve_pending_skill(&self, id: &str, approve: bool) -> Result<(), String> {
        let eid = urlencoding_component(id);
        let action = if approve { "approve" } else { "reject" };
        self.execute_raw(
            Method::POST,
            &format!("/api/cowork/skills/pending/{eid}/{action}"),
            Some(&json!({})),
        )
        .await?;
        Ok(())
    }

    pub async fn get_cowork_learning(&self) -> Result<CoworkLearningResponse, String> {
        self.request(Method::GET, "/api/cowork/learning", None).await
    }

    pub async fn save_cowork_learning(&self, patch: &Value) -> Result<CoworkLearningResponse, String> {
        self.request(Method::POST, "/api/cowork/learning", Some(patch)).await
    }

    pub async fn get_cowork_proactivity(&self) -> Result<crate::models::CoworkProactivityResponse, String> {
        self.request(Method::GET, "/api/cowork/proactivity", None).await
    }

    pub async fn save_cowork_proactivity(
        &self,
        patch: &Value,
    ) -> Result<crate::models::CoworkProactivityResponse, String> {
        self.request(Method::POST, "/api/cowork/proactivity", Some(patch)).await
    }

    pub async fn create_mission(
        &self,
        conv_id: &str,
        goal: &str,
        agent_id: Option<&str>,
        criteria: &[String],
        max_turns: Option<u32>,
        budget_usd: Option<f64>,
    ) -> Result<Value, String> {
        let cid = urlencoding_component(conv_id);
        let mut obj = serde_json::Map::new();
        obj.insert("goal".into(), json!(goal.trim()));
        obj.insert("criteria".into(), json!(criteria));
        obj.insert("maxTurns".into(), json!(max_turns.unwrap_or(12)));
        if let Some(aid) = agent_id.filter(|s| !s.is_empty()) {
            obj.insert("agentId".into(), json!(aid));
        }
        if let Some(budget) = budget_usd.filter(|b| b.is_finite() && *b > 0.0) {
            obj.insert("budgetUsd".into(), json!(budget));
        }
        self.request(
            Method::POST,
            &format!("/api/cowork/conversations/{cid}/missions"),
            Some(&Value::Object(obj)),
        )
        .await
    }

    pub async fn pause_mission(&self, mission_id: &str) -> Result<Value, String> {
        let mid = urlencoding_component(mission_id);
        self.request(Method::POST, &format!("/api/cowork/missions/{mid}/pause"), Some(&json!({}))).await
    }

    pub async fn resume_mission(&self, mission_id: &str, guidance: Option<&str>) -> Result<Value, String> {
        let mid = urlencoding_component(mission_id);
        let body = match guidance.map(str::trim).filter(|s| !s.is_empty()) {
            Some(g) => json!({ "guidance": g }),
            None => json!({}),
        };
        self.request(Method::POST, &format!("/api/cowork/missions/{mid}/resume"), Some(&body)).await
    }

    pub async fn raise_mission_budget(&self, mission_id: &str, budget_usd: f64) -> Result<Value, String> {
        let mid = urlencoding_component(mission_id);
        self.request(
            Method::POST,
            &format!("/api/cowork/missions/{mid}/budget"),
            Some(&json!({ "budgetUsd": budget_usd })),
        )
        .await
    }

    pub async fn cancel_mission(&self, mission_id: &str) -> Result<(), String> {
        let mid = urlencoding_component(mission_id);
        self.execute_raw(Method::DELETE, &format!("/api/cowork/missions/{mid}"), None).await?;
        Ok(())
    }

    pub async fn save_skill(&self, name: &str, description: &str, instructions: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/skills",
            Some(&json!({
                "name": name.trim(),
                "description": description.trim(),
                "instructions": instructions.trim(),
                "scope": "project",
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_skill(&self, name: &str) -> Result<(), String> {
        let n = urlencoding_component(name);
        self.execute_raw(Method::DELETE, &format!("/api/skills/{n}"), None)
            .await?;
        Ok(())
    }

    pub async fn local_link_status(&self) -> Result<LocalLinkStatusResponse, String> {
        self.request(Method::GET, "/api/local-link/status", None)
            .await
    }

    pub async fn local_link_pair_code(&self) -> Result<LocalLinkPairCodeResponse, String> {
        // Send the connected server's origin so the generated bundle uses the real
        // Cloud Agent URL (e.g. https://… behind a proxy) instead of an inferred one.
        let base = self.base_url.clone();
        self.request(
            Method::POST,
            "/api/local-link/pair-code",
            Some(&json!({ "cloudUrl": base })),
        )
        .await
    }

    pub async fn local_link_connect(
        &self,
        bundle: Option<&str>,
        cloud_url: Option<&str>,
        code: Option<&str>,
        device_name: Option<&str>,
    ) -> Result<LocalLinkClientStatus, String> {
        let mut obj = serde_json::Map::new();
        if let Some(b) = bundle.filter(|s| !s.trim().is_empty()) {
            obj.insert("bundle".into(), json!(b.trim()));
        }
        if let Some(u) = cloud_url.filter(|s| !s.trim().is_empty()) {
            obj.insert("cloudUrl".into(), json!(u.trim()));
        }
        if let Some(c) = code.filter(|s| !s.trim().is_empty()) {
            obj.insert("code".into(), json!(c.trim()));
        }
        if let Some(d) = device_name.filter(|s| !s.trim().is_empty()) {
            obj.insert("deviceName".into(), json!(d.trim()));
        }
        let res: LocalLinkActionResultResponse = self
            .request(Method::POST, "/api/local-link/connect", Some(&Value::Object(obj)))
            .await?;
        res.client
            .ok_or_else(|| res.error.unwrap_or_else(|| "Could not pair this PC.".into()))
    }

    pub async fn local_link_disconnect(&self) -> Result<LocalLinkClientStatus, String> {
        let res: LocalLinkActionResultResponse = self
            .request(
                Method::POST,
                "/api/local-link/disconnect",
                Some(&json!({ "clearConfig": true })),
            )
            .await?;
        res.client
            .ok_or_else(|| res.error.unwrap_or_else(|| "Could not disconnect this PC.".into()))
    }

    pub async fn local_link_update_policy(&self, patch: Value) -> Result<LocalLinkClientStatus, String> {
        let res: LocalLinkActionResultResponse = self
            .request(Method::PATCH, "/api/local-link/policy", Some(&patch))
            .await?;
        res.client
            .ok_or_else(|| res.error.unwrap_or_else(|| "Could not update the link policy.".into()))
    }

    pub async fn local_link_test(&self, peer_id: &str) -> Result<LocalLinkTestResponse, String> {
        self.request(
            Method::POST,
            "/api/local-link/test",
            Some(&json!({ "peerId": peer_id })),
        )
        .await
    }

    pub async fn local_link_revoke_peer(&self, peer_id: &str) -> Result<LocalLinkHub, String> {
        let id = urlencoding_component(peer_id);
        let res: LocalLinkActionResultResponse = self
            .request(Method::DELETE, &format!("/api/local-link/peers/{id}"), None)
            .await?;
        res.hub
            .ok_or_else(|| res.error.unwrap_or_else(|| "Could not revoke the link.".into()))
    }

    pub async fn host_desktop_settings(&self) -> Result<HostDesktopSettingsResponse, String> {
        self.request(Method::GET, "/api/host-desktop/settings", None)
            .await
    }

    pub async fn save_host_desktop_settings(
        &self,
        enabled: bool,
        auto_open_live_bar: bool,
        mouse_yield: bool,
    ) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/host-desktop/settings",
            Some(&json!({
                "enabled": enabled,
                "autoOpenLiveBar": auto_open_live_bar,
                "mouseYield": mouse_yield,
            })),
        )
        .await?;
        Ok(())
    }

    // --- Agent Computer / Live Screen ---

    #[allow(dead_code)]
    pub async fn get_agent_computer(&self, agent_id: &str) -> Result<crate::models::AgentComputerStatus, String> {
        let aid = urlencoding_component(agent_id);
        let resp: crate::models::ComputerActionResponse = self
            .request(Method::GET, &format!("/api/cowork/agents/{aid}/computer"), None)
            .await?;
        resp.computer.ok_or_else(|| resp.error.unwrap_or_else(|| "No computer status returned".into()))
    }

    pub async fn agent_computer_action(
        &self,
        agent_id: &str,
        body: Value,
    ) -> Result<crate::models::ComputerActionResponse, String> {
        let aid = urlencoding_component(agent_id);
        self.request(Method::POST, &format!("/api/cowork/agents/{aid}/computer"), Some(&body))
            .await
    }

    pub async fn agent_computer_screenshot(
        &self,
        agent_id: &str,
    ) -> Result<crate::models::ComputerScreenshotResponse, String> {
        let aid = urlencoding_component(agent_id);
        self.request(
            Method::POST,
            &format!("/api/cowork/agents/{aid}/computer"),
            Some(&json!({ "action": "desktop", "format": "jpeg" })),
        )
        .await
    }

    pub async fn fetch_url_bytes(&self, url: &str) -> Result<Vec<u8>, String> {
        self.fetch_bytes_with_limit(url, 12 * 1024 * 1024).await
    }

    pub async fn fetch_preview_bytes(&self, url: &str) -> Result<Vec<u8>, String> {
        self.fetch_bytes_with_limit(url, 32 * 1024 * 1024).await
    }

    async fn fetch_bytes_with_limit(&self, url: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
        let same_origin = !self.base_url.is_empty() && url.starts_with(&self.base_url);
        let resp = if url.starts_with("/api/") {
            let full_url = format!("{}{url}", self.base_url);
            self.http
                .get(&full_url)
                .headers(self.build_auth_headers())
                .send()
                .await
                .map_err(|e| format!("Failed to fetch asset: {e}"))?
        } else if same_origin {
            self.http
                .get(url)
                .headers(self.build_auth_headers())
                .send()
                .await
                .map_err(|e| format!("Failed to fetch asset: {e}"))?
        } else if url.starts_with("https://") {
            self.asset_http
                .get(url)
                .header(
                    reqwest::header::ACCEPT,
                    "image/svg+xml,image/png,image/webp,image/jpeg,image/x-icon,video/*,audio/*,text/html,application/pdf,*/*;q=0.8",
                )
                .send()
                .await
                .map_err(|e| format!("Failed to fetch asset: {e}"))?
        } else if url.starts_with("http://") {
            self.http
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Failed to fetch asset: {e}"))?
        } else {
            return Err("Unsupported asset URL scheme.".to_string());
        };
        if !resp.status().is_success() {
            return Err(format!("Asset request failed ({})", resp.status()));
        }
        if let Some(len) = resp.content_length() {
            if len as usize > max_bytes {
                return Err(format!(
                    "Asset is larger than the {} MB inline preview limit.",
                    max_bytes / (1024 * 1024)
                ));
            }
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read asset bytes: {e}"))?;
        if bytes.len() > max_bytes {
            return Err(format!(
                "Asset is larger than the {} MB inline preview limit.",
                max_bytes / (1024 * 1024)
            ));
        }
        Ok(bytes.to_vec())
    }

    // --- Voice Mode ---

    pub async fn voice_config(&self) -> Result<crate::models::VoiceConfigResponse, String> {
        self.request(Method::GET, "/api/voice/config", None).await
    }

    pub async fn save_voice_config(
        &self,
        url: &str,
        api_key: &str,
        api_secret: &str,
    ) -> Result<crate::models::VoiceConfigResponse, String> {
        self.request(
            Method::PUT,
            "/api/voice/config",
            Some(&json!({
                "url": url.trim(),
                "apiKey": api_key.trim(),
                "apiSecret": api_secret.trim(),
            })),
        )
        .await
    }

    pub async fn start_voice_call(
        &self,
        kind: &str,
        conversation_id: Option<&str>,
        agent_id: Option<&str>,
        run_id: Option<&str>,
        provider: Option<&str>,
        model: Option<&str>,
    ) -> Result<crate::models::VoiceCallStartResponse, String> {
        let mut obj = serde_json::Map::new();
        obj.insert("kind".into(), json!(kind));
        if let Some(v) = conversation_id.filter(|s| !s.is_empty()) {
            obj.insert("conversationId".into(), json!(v));
        }
        if let Some(v) = agent_id.filter(|s| !s.is_empty()) {
            obj.insert("agentId".into(), json!(v));
        }
        if let Some(v) = run_id.filter(|s| !s.is_empty()) {
            obj.insert("runId".into(), json!(v));
        }
        if let Some(v) = provider.filter(|s| !s.is_empty()) {
            obj.insert("provider".into(), json!(v));
        }
        if let Some(v) = model.filter(|s| !s.is_empty()) {
            obj.insert("model".into(), json!(v));
        }
        self.request(Method::POST, "/api/voice/calls", Some(&Value::Object(obj)))
            .await
    }

    pub async fn send_voice_turn(
        &self,
        call_id: &str,
        turn_id: &str,
        text: &str,
    ) -> Result<crate::models::VoiceTurnReply, String> {
        let cid = urlencoding_component(call_id);
        self.request(
            Method::POST,
            &format!("/api/voice/calls/{cid}/reply"),
            Some(&json!({ "id": turn_id, "text": text.trim() })),
        )
        .await
    }

    pub async fn poll_voice_updates(
        &self,
        call_id: &str,
    ) -> Result<crate::models::VoiceUpdatesResponse, String> {
        let cid = urlencoding_component(call_id);
        self.request(Method::GET, &format!("/api/voice/calls/{cid}/updates"), None)
            .await
    }

    pub async fn save_voice_transcript(
        &self,
        call_id: &str,
        lines: &[crate::models::VoiceTranscriptLine],
    ) -> Result<(), String> {
        let cid = urlencoding_component(call_id);
        self.execute_raw(
            Method::POST,
            &format!("/api/voice/calls/{cid}/transcript"),
            Some(&json!({ "transcript": lines })),
        )
        .await?;
        Ok(())
    }

    pub async fn end_voice_call(&self, call_id: &str) -> Result<(), String> {
        let cid = urlencoding_component(call_id);
        self.execute_raw(Method::POST, &format!("/api/voice/calls/{cid}/end"), None)
            .await?;
        Ok(())
    }

    // --- Onboarding / Setup Wizard ---

    #[allow(dead_code)]
    pub async fn get_onboarding(&self) -> Result<crate::models::OnboardingPrefsResponse, String> {
        self.request(Method::GET, "/api/onboarding", None).await
    }

    pub async fn complete_onboarding(
        &self,
        theme: &str,
        mode: &str,
        model: &str,
        timezone: &str,
    ) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/onboarding",
            Some(&json!({
                "theme": theme,
                "mode": mode,
                "model": model,
                "timezone": timezone,
            })),
        )
        .await?;
        Ok(())
    }

    pub async fn patch_onboarding_theme(&self, theme: &str) -> Result<(), String> {
        self.execute_raw(
            Method::PATCH,
            "/api/onboarding",
            Some(&json!({ "theme": theme })),
        )
        .await?;
        Ok(())
    }

    /// Resolve the latest downloadable Windows local server archive.
    /// Falls back to the release page when the GitHub API is unavailable.
    pub async fn latest_local_server_download_url(&self) -> String {
        let request = self
            .asset_http
            .get("https://api.github.com/repos/cmgzone/agent-gitu/releases/latest")
            .header("accept", "application/vnd.github+json");
        if let Ok(resp) = request.send().await {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(url) = pick_local_server_download_url(&json) {
                        return url;
                    }
                }
            }
        }
        LOCAL_SERVER_RELEASES_URL.to_string()
    }

    pub async fn save_api_key(&self, env_var: &str, key: &str) -> Result<(), String> {
        self.execute_raw(
            Method::POST,
            "/api/keys",
            Some(&json!({ "envVar": env_var, "key": key })),
        )
        .await?;
        Ok(())
    }

    pub async fn delete_api_key(&self, env_var: &str) -> Result<(), String> {
        let var = urlencoding_component(env_var.trim());
        self.execute_raw(Method::DELETE, &format!("/api/keys/{var}"), None)
            .await?;
        Ok(())
    }

    pub async fn start_provider_oauth(
        &self,
        provider_id: &str,
    ) -> Result<ProviderOAuthStartResponse, String> {
        let path = format!("/api/providers/{provider_id}/oauth/start");
        self.request(Method::POST, &path, Some(&json!({}))).await
    }

    pub async fn submit_provider_oauth_code(
        &self,
        provider_id: &str,
        login_id: &str,
        code: &str,
    ) -> Result<bool, String> {
        let path = format!("/api/providers/{provider_id}/oauth/code");
        let v: Value = self
            .request(
                Method::POST,
                &path,
                Some(&json!({ "loginId": login_id.trim(), "code": code.trim() })),
            )
            .await?;
        Ok(v.get("loggedIn").and_then(|x| x.as_bool()).unwrap_or(true))
    }

    pub async fn disconnect_provider_auth(&self, provider_id: &str) -> Result<(), String> {
        let path = if provider_id == "pikrouter" {
            "/api/pikrouter/auth".to_string()
        } else {
            format!("/api/providers/{provider_id}/oauth")
        };
        self.execute_raw(Method::DELETE, &path, None).await?;
        Ok(())
    }

    pub async fn install_provider_cli(
        &self,
        provider_id: &str,
    ) -> Result<crate::models::CliInstallResult, String> {
        let path = format!("/api/providers/{provider_id}/install-cli");
        // CLI auto-installs run `npm install -g` on the server (240s budget),
        // which can exceed the default 90s API request timeout on slower links.
        let raw = self
            .execute_raw_with_timeout(
                Method::POST,
                &path,
                Some(&json!({})),
                Some(Duration::from_secs(250)),
            )
            .await?;
        serde_json::from_str(&raw).map_err(|e| format!("Unexpected response on {path}: {e}"))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn save_custom_provider_profile(
        &self,
        id: &str,
        label: &str,
        base_url: &str,
        default_model: &str,
        key_env_var: &str,
        models: Vec<String>,
        tool_mode: &str,
    ) -> Result<CustomProviderProfile, String> {
        let body = json!({
            "id": id.trim().to_ascii_lowercase(),
            "label": label.trim(),
            "baseUrl": base_url.trim(),
            "defaultModel": default_model.trim(),
            "keyEnvVar": key_env_var.trim().to_ascii_uppercase(),
            "models": models,
            "toolMode": if tool_mode.is_empty() { "auto" } else { tool_mode },
        });
        let res: SaveCustomProviderResponse = self
            .request(Method::POST, "/api/provider-profiles", Some(&body))
            .await?;
        Ok(res.profile)
    }

    pub async fn delete_custom_provider_profile(&self, id: &str) -> Result<(), String> {
        let pid = urlencoding_component(id.trim());
        self.execute_raw(Method::DELETE, &format!("/api/provider-profiles/{pid}"), None)
            .await?;
        Ok(())
    }

    pub async fn test_custom_provider_profile(&self, id: &str) -> Result<String, String> {
        let pid = urlencoding_component(id.trim());
        let v: Value = self
            .request(
                Method::POST,
                &format!("/api/provider-profiles/{pid}/test"),
                Some(&json!({})),
            )
            .await?;
        let model = v.get("model").and_then(|x| x.as_str()).unwrap_or("ok");
        Ok(format!("Connected ({model})"))
    }

    pub async fn list_specialists(&self) -> Result<Vec<SpecialistDef>, String> {
        let res: SpecialistsResponse = self.request(Method::GET, "/api/agents", None).await?;
        Ok(res.agents)
    }

    pub async fn save_specialist(
        &self,
        id: Option<&str>,
        name: &str,
        role: &str,
        provider: Option<&str>,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Result<SpecialistDef, String> {
        let mut obj = serde_json::Map::new();
        if let Some(sid) = id.filter(|s| !s.trim().is_empty()) {
            obj.insert("id".into(), json!(sid.trim()));
        }
        obj.insert("name".into(), json!(name.trim()));
        obj.insert("role".into(), json!(role.trim()));
        if let Some(p) = provider.filter(|s| !s.trim().is_empty()) {
            obj.insert("provider".into(), json!(p.trim()));
        }
        if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
            obj.insert("model".into(), json!(m.trim()));
        }
        if let Some(e) = effort.filter(|s| !s.trim().is_empty()) {
            obj.insert("effort".into(), json!(e.trim()));
        }
        let path = match id.filter(|s| !s.trim().is_empty()) {
            Some(sid) => format!("/api/agents/{}", urlencoding_component(sid.trim())),
            None => "/api/agents".to_string(),
        };
        let res: SaveSpecialistResponse = self
            .request(Method::POST, &path, Some(&Value::Object(obj)))
            .await?;
        Ok(res.agent)
    }

    pub async fn delete_specialist(&self, id: &str) -> Result<(), String> {
        let sid = urlencoding_component(id.trim());
        self.execute_raw(Method::DELETE, &format!("/api/agents/{sid}"), None)
            .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_windows_local_server_archive_from_release() {
        let release = json!({
            "assets": [
                { "name": "Agent-Gitu-Setup-0.4.22.exe", "browser_download_url": "https://github.com/cmgzone/agent-gitu/releases/download/v0.4.22/Agent-Gitu-Setup-0.4.22.exe" },
                { "name": "agent-gitu-0.4.22-win32-x64.tar.gz", "browser_download_url": "https://github.com/cmgzone/agent-gitu/releases/download/v0.4.22/agent-gitu-0.4.22-win32-x64.tar.gz" },
                { "name": "agent-gitu-0.4.22-linux-x64.tar.gz", "browser_download_url": "https://github.com/cmgzone/agent-gitu/releases/download/v0.4.22/agent-gitu-0.4.22-linux-x64.tar.gz" }
            ]
        });
        assert_eq!(
            pick_local_server_download_url(&release).as_deref(),
            Some("https://github.com/cmgzone/agent-gitu/releases/download/v0.4.22/agent-gitu-0.4.22-win32-x64.tar.gz")
        );
        assert!(pick_local_server_download_url(&json!({ "assets": [] })).is_none());
        assert!(pick_local_server_download_url(&json!({})).is_none());
    }

    #[test]
    fn matches_local_project_folders_across_separators_and_spaces() {
        assert!(same_project_folder(
            r"C:\Users\Admin\Documents\api router",
            r"c:\users\admin\documents\api router\"
        ));
        assert!(same_project_folder(
            r"C:\Users\Admin\Documents\api router",
            r"\\?\C:\Users\Admin\Documents\api router"
        ));
        assert!(!same_project_folder(
            r"C:\Users\Admin\Documents\api router",
            r"C:\Users\Admin\AgentGitu\Projects\api-router-6"
        ));
    }

    #[test]
    fn builds_widget_payloads_matching_server_schema() {
        let stats = build_widget_data("stats", "Active Users: 1,240\nUptime | 99.98%\n");
        assert_eq!(stats["items"].as_array().unwrap().len(), 2);
        assert_eq!(stats["items"][0]["label"], "Active Users");
        assert_eq!(stats["items"][0]["value"], "1,240");
        assert_eq!(stats["items"][1]["label"], "Uptime");
        assert_eq!(stats["items"][1]["value"], "99.98%");

        let list = build_widget_data("list", "[x] Ship release\nWrite notes\n✓ Verify build");
        assert_eq!(list["items"].as_array().unwrap().len(), 3);
        assert_eq!(list["items"][0]["done"], true);
        assert_eq!(list["items"][0]["text"], "Ship release");
        assert_eq!(list["items"][1]["done"], false);
        assert_eq!(list["items"][2]["done"], true);

        let prog = build_widget_data("progress", "Migration | 78");
        assert_eq!(prog["label"], "Migration");
        assert_eq!(prog["value"], 78);

        let links = build_widget_data("links", "Pikpam | https://pikpam.com\nhttps://github.com/cmgzone/agent-gitu\nnot-a-url");
        assert_eq!(links["items"].as_array().unwrap().len(), 2);
        assert_eq!(links["items"][0]["label"], "Pikpam");
        assert_eq!(links["items"][0]["url"], "https://pikpam.com");

        let note = build_widget_data("text", "Remember to verify local server.");
        assert_eq!(note["text"], "Remember to verify local server.");
    }
}

/// Parses free-form user input into the exact strict JSON payload expected by
/// `POST /api/cowork/conversations/:id/widgets` (`sanitizeWidgetData`).
pub fn build_widget_data(kind: &str, body: &str) -> Value {
    match kind {
        "stats" => {
            let items: Vec<Value> = body
                .lines()
                .filter_map(|line| {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        return None;
                    }
                    let (label, value) = trimmed
                        .split_once(':')
                        .or_else(|| trimmed.split_once('|'))
                        .map(|(l, v)| (l.trim(), v.trim()))
                        .unwrap_or((trimmed, ""));
                    if label.is_empty() {
                        None
                    } else {
                        Some(json!({ "label": label, "value": value }))
                    }
                })
                .collect();
            json!({ "items": items })
        }
        "list" => {
            let items: Vec<Value> = body
                .lines()
                .filter_map(|line| {
                    let t = line.trim();
                    if t.is_empty() {
                        return None;
                    }
                    let (done, rest) = if let Some(r) = t
                        .strip_prefix("[x]")
                        .or_else(|| t.strip_prefix("[X]"))
                        .or_else(|| t.strip_prefix("✓"))
                    {
                        (true, r.trim())
                    } else if let Some(r) = t.strip_prefix("[ ]").or_else(|| t.strip_prefix("- ")) {
                        (false, r.trim())
                    } else {
                        (false, t)
                    };
                    if rest.is_empty() {
                        None
                    } else {
                        Some(json!({ "text": rest, "done": done }))
                    }
                })
                .collect();
            json!({ "items": items })
        }
        "progress" => {
            let trimmed = body.trim();
            let (label, raw_val) = match trimmed.split_once('|').or_else(|| trimmed.split_once(':')) {
                Some((l, v)) => (l.trim(), v.trim()),
                None => ("Progress", trimmed),
            };
            let digits: String = raw_val.chars().filter(|c| c.is_ascii_digit()).collect();
            let pct = digits.parse::<i64>().unwrap_or(0).clamp(0, 100);
            json!({
                "label": if label.is_empty() { "Progress" } else { label },
                "value": pct,
            })
        }
        "links" => {
            let items: Vec<Value> = body
                .lines()
                .filter_map(|line| {
                    let t = line.trim();
                    if t.is_empty() {
                        return None;
                    }
                    let (label, url) = match t.split_once('|') {
                        Some((l, u)) => (l.trim(), u.trim()),
                        None => (t, t),
                    };
                    let lower = url.to_ascii_lowercase();
                    if !label.is_empty() && (lower.starts_with("http://") || lower.starts_with("https://")) {
                        Some(json!({ "label": label, "url": url }))
                    } else {
                        None
                    }
                })
                .collect();
            json!({ "items": items })
        }
        _ => json!({ "text": body.trim() }),
    }
}

fn format_transport_error(base_url: &str, err: &reqwest::Error) -> String {
    let mut detail = String::new();
    let mut current: Option<&(dyn std::error::Error + 'static)> = std::error::Error::source(err);
    while let Some(src) = current {
        let s = src.to_string();
        if !s.is_empty() {
            if !detail.is_empty() {
                detail.push_str(": ");
            }
            detail.push_str(&s);
        }
        current = src.source();
    }
    if err.is_timeout() {
        return format!("Request to server ({base_url}) timed out: {err}");
    }
    if detail.is_empty() {
        format!("Could not reach server ({base_url}): {err}")
    } else {
        format!("Could not reach server ({base_url}): {err} ({detail})")
    }
}
