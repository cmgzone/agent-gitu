//! Native Local Link client for the Pikpam Windows app.
//!
//! The Windows app can pair this PC directly with a Cloud Agent (the same
//! `LocalLinkClient` protocol the desktop app and local server use) and serve
//! file, folder-browser and command requests over an encrypted WebSocket.
//! That makes the app itself the bridge between the user's laptop and a Cloud
//! Agent running on the server.

use crate::models::{LocalLinkClientStatus, LocalLinkPolicy};
use crate::storage::app_data_dir;
use base64::Engine as _;
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

const LOCAL_LINK_PROTOCOL: u32 = 1;
const MAX_LOCAL_LINK_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_COMMAND_OUTPUT_CHARS: usize = 32_768;
const RECONNECT_DELAYS_MS: [u64; 5] = [1_000, 2_000, 5_000, 10_000, 30_000];
const KEEP_AWAKE_INTERVAL_SECS: u64 = 25;
const KEEP_AWAKE_TAIL_SECS: u64 = 120;

/// Reset the OS system-sleep and display-off idle timers without setting
/// `ES_CONTINUOUS`, so it is safe to call from any Tokio worker thread and
/// automatically yields back to Windows power settings once activity stops.
#[cfg(target_os = "windows")]
fn pulse_keep_awake(include_display: bool) {
    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
    const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
    extern "system" {
        fn SetThreadExecutionState(es_flags: u32) -> u32;
    }
    let flags = if include_display {
        ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
    } else {
        ES_SYSTEM_REQUIRED
    };
    unsafe {
        let _ = SetThreadExecutionState(flags);
    }
}

#[cfg(not(target_os = "windows"))]
fn pulse_keep_awake(_include_display: bool) {}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct StoredLocalLinkConfig {
    version: u32,
    enabled: bool,
    cloud_url: String,
    peer_id: String,
    token: String,
    device_name: String,
    policy: LocalLinkPolicy,
}

impl Default for StoredLocalLinkConfig {
    fn default() -> Self {
        Self {
            version: 1,
            enabled: true,
            cloud_url: String::new(),
            peer_id: String::new(),
            token: String::new(),
            device_name: hostname(),
            policy: default_policy(),
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct NativeLocalLinkStatus {
    pub configured: bool,
    pub enabled: bool,
    pub connected: bool,
    pub cloud_url: Option<String>,
    pub device_name: String,
    pub last_error: Option<String>,
    pub policy: LocalLinkPolicy,
    pub shared_folders: Vec<String>,
}

impl NativeLocalLinkStatus {
    pub fn to_client_status(&self) -> LocalLinkClientStatus {
        LocalLinkClientStatus {
            configured: self.configured,
            enabled: self.enabled,
            connected: self.connected,
            device_name: self.device_name.clone(),
            cloud_url: self.cloud_url.clone(),
            last_error: self.last_error.clone(),
            policy: self.policy.clone(),
            shared_folders: self.shared_folders.clone(),
        }
    }
}

struct Shared {
    config: Option<StoredLocalLinkConfig>,
    connected: bool,
    last_error: Option<String>,
}

#[derive(Clone)]
pub struct NativeLocalLink {
    shared: Arc<Mutex<Shared>>,
    signal: watch::Sender<u64>,
    config_path: Arc<PathBuf>,
}

struct ConnEnd {
    revoked: bool,
    was_connected: bool,
}

/// True when this app is connected to a Cloud Agent (as opposed to a local server).
pub fn is_cloud_mode(mode: &str) -> bool {
    mode.eq_ignore_ascii_case("cloud")
}

pub fn default_policy() -> LocalLinkPolicy {
    LocalLinkPolicy {
        allow_read_files: true,
        allow_writes: false,
        allow_commands: false,
        allow_open_url: true,
        allow_screen_control: false,
        allow_agent_chat: true,
        allowed_folders: Vec::new(),
    }
}

pub fn hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "This PC".to_string())
        .chars()
        .take(64)
        .collect()
}

fn platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}

fn config_path() -> PathBuf {
    app_data_dir().join("local-link-client.json")
}

fn save_config(path: &Path, cfg: &StoredLocalLinkConfig) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(data) = serde_json::to_vec_pretty(cfg) {
        let tmp = path.with_extension(format!("json.{}.tmp", std::process::id()));
        if std::fs::write(&tmp, &data).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

fn normalize_config(mut cfg: StoredLocalLinkConfig) -> Option<StoredLocalLinkConfig> {
    if cfg.version != 1 || cfg.peer_id.trim().is_empty() || cfg.token.len() < 32 {
        return None;
    }
    let origin = validate_cloud_url(&cfg.cloud_url)?;
    cfg.cloud_url = origin;
    if cfg.device_name.trim().is_empty() {
        cfg.device_name = hostname();
    }
    cfg.peer_id = cfg.peer_id.trim().to_string();
    Some(cfg)
}

/// Load the persisted Local Link client config (if any) and build the handle.
pub fn load() -> NativeLocalLink {
    load_from(config_path())
}

fn load_from(path: PathBuf) -> NativeLocalLink {
    let config = std::fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<StoredLocalLinkConfig>(&raw).ok())
        .and_then(normalize_config);
    let shared = Shared {
        config,
        connected: false,
        last_error: None,
    };
    let (signal, _) = watch::channel(0u64);
    NativeLocalLink {
        shared: Arc::new(Mutex::new(shared)),
        signal,
        config_path: Arc::new(path),
    }
}

impl NativeLocalLink {
    pub fn subscribe(&self) -> watch::Receiver<u64> {
        self.signal.subscribe()
    }

    fn bump(&self) {
        let next = *self.signal.borrow() + 1;
        let _ = self.signal.send(next);
    }

    pub fn status(&self) -> NativeLocalLinkStatus {
        let guard = self.shared.lock().unwrap();
        match &guard.config {
            Some(cfg) => NativeLocalLinkStatus {
                configured: true,
                enabled: cfg.enabled,
                connected: guard.connected,
                cloud_url: Some(cfg.cloud_url.clone()),
                device_name: cfg.device_name.clone(),
                last_error: guard.last_error.clone(),
                policy: cfg.policy.clone(),
                shared_folders: compute_shared_folders(&cfg.policy),
            },
            None => {
                let policy = default_policy();
                NativeLocalLinkStatus {
                    configured: false,
                    enabled: false,
                    connected: false,
                    cloud_url: None,
                    device_name: hostname(),
                    last_error: guard.last_error.clone(),
                    shared_folders: compute_shared_folders(&policy),
                    policy,
                }
            }
        }
    }

    pub fn client_status(&self) -> LocalLinkClientStatus {
        self.status().to_client_status()
    }

    /// Return this PC's peer ID only for the currently connected Cloud Agent.
    pub fn peer_for_cloud(&self, cloud_url: &str) -> Option<String> {
        let guard = self.shared.lock().unwrap();
        let cfg = guard.config.as_ref()?;
        if !guard.connected || !cfg.enabled
            || validate_cloud_url(&cfg.cloud_url)? != validate_cloud_url(cloud_url)?
        {
            return None;
        }
        Some(cfg.peer_id.clone())
    }

    /// Pair this PC with a Cloud Agent using a `gitu-link://` bundle or a Cloud URL + pair code.
    pub async fn pair_and_connect(
        &self,
        input: &str,
        code: &str,
        device_name: &str,
    ) -> Result<(), String> {
        let (origin, pair_code) = parse_pair_input(input, code)?;
        let host = hostname();
        let chosen_name: String = {
            let clean: String = device_name
                .chars()
                .filter(|c| !matches!(c, '\r' | '\n' | '\t' | '\0'))
                .collect::<String>()
                .trim()
                .chars()
                .take(64)
                .collect();
            if clean.is_empty() {
                host.clone()
            } else {
                clean
            }
        };

        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let res = http
            .post(format!("{origin}/api/local-link/pair"))
            .json(&json!({
                "code": pair_code,
                "deviceName": chosen_name,
                "platform": platform_name(),
                "hostname": host,
            }))
            .send()
            .await
            .map_err(|e| format!("Could not reach Cloud Agent at {origin}: {e}"))?;
        let status = res.status();
        let payload: Value = res.json().await.unwrap_or_else(|_| json!({}));
        let token = payload
            .get("token")
            .and_then(Value::as_str)
            .map(String::from);
        let peer_id = payload
            .get("peerId")
            .and_then(Value::as_str)
            .map(String::from);
        let ok = payload.get("ok").and_then(Value::as_bool).unwrap_or(true);
        if !status.is_success() || !ok || token.is_none() || peer_id.is_none() {
            let msg = payload
                .get("error")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("Pairing failed (HTTP {}).", status.as_u16()));
            let mut guard = self.shared.lock().unwrap();
            guard.last_error = Some(msg.clone());
            return Err(msg);
        }

        let saved_name = payload
            .get("deviceName")
            .and_then(Value::as_str)
            .map(String::from)
            .unwrap_or(chosen_name);
        let previous_policy = {
            let guard = self.shared.lock().unwrap();
            guard
                .config
                .as_ref()
                .map(|c| c.policy.clone())
                .unwrap_or_else(default_policy)
        };
        let cfg = StoredLocalLinkConfig {
            version: 1,
            enabled: true,
            cloud_url: origin,
            peer_id: peer_id.unwrap_or_default(),
            token: token.unwrap_or_default(),
            device_name: saved_name,
            policy: previous_policy,
        };
        save_config(&self.config_path, &cfg);
        {
            let mut guard = self.shared.lock().unwrap();
            guard.config = Some(cfg);
            guard.last_error = None;
            guard.connected = false;
        }
        self.bump();

        // Give the background task a moment to open the link so the UI can show Connected.
        for _ in 0..30 {
            {
                let guard = self.shared.lock().unwrap();
                if guard.connected {
                    return Ok(());
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        Ok(())
    }

    pub fn disconnect(&self) {
        let _ = std::fs::remove_file(self.config_path.as_path());
        let mut guard = self.shared.lock().unwrap();
        guard.config = None;
        guard.connected = false;
        guard.last_error = None;
        drop(guard);
        self.bump();
    }

    pub fn update_policy_bool(&self, key: &str, value: bool) {
        let mut guard = self.shared.lock().unwrap();
        let Some(cfg) = guard.config.as_mut() else {
            return;
        };
        match key {
            "allowReadFiles" => cfg.policy.allow_read_files = value,
            "allowWrites" => cfg.policy.allow_writes = value,
            "allowCommands" => cfg.policy.allow_commands = value,
            "allowOpenUrl" => cfg.policy.allow_open_url = value,
            "allowAgentChat" => cfg.policy.allow_agent_chat = value,
            "allowScreenControl" => cfg.policy.allow_screen_control = value,
            _ => return,
        }
        let snapshot = cfg.clone();
        drop(guard);
        save_config(&self.config_path, &snapshot);
        self.bump();
    }

    pub fn add_folder(&self, folder: &str) {
        let cleaned = folder.trim();
        if cleaned.is_empty() || cleaned.contains('\0') {
            return;
        }
        let mut guard = self.shared.lock().unwrap();
        let Some(cfg) = guard.config.as_mut() else {
            return;
        };
        let key = norm_key(cleaned);
        if !cfg.policy.allowed_folders.iter().any(|f| norm_key(f) == key) {
            cfg.policy.allowed_folders.push(cleaned.to_string());
        }
        let snapshot = cfg.clone();
        drop(guard);
        save_config(&self.config_path, &snapshot);
        self.bump();
    }

    pub fn remove_folder(&self, folder: &str) {
        let key = norm_key(folder.trim());
        let mut guard = self.shared.lock().unwrap();
        let Some(cfg) = guard.config.as_mut() else {
            return;
        };
        cfg.policy.allowed_folders
            .retain(|f| norm_key(f.trim()) != key);
        let snapshot = cfg.clone();
        drop(guard);
        save_config(&self.config_path, &snapshot);
        self.bump();
    }

    fn apply_policy_update(&self, frame: &Value) {
        let patch = frame.get("patch").and_then(Value::as_object);
        let add_folder = frame
            .get("addFolder")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.contains('\0'))
            .map(String::from);
        let mut guard = self.shared.lock().unwrap();
        let Some(cfg) = guard.config.as_mut() else {
            return;
        };
        if let Some(patch) = patch {
            let read_bool = |key: &str| patch.get(key).and_then(Value::as_bool);
            if let Some(v) = read_bool("allowReadFiles") {
                cfg.policy.allow_read_files = v;
            }
            if let Some(v) = read_bool("allowWrites") {
                cfg.policy.allow_writes = v;
            }
            if let Some(v) = read_bool("allowCommands") {
                cfg.policy.allow_commands = v;
            }
            if let Some(v) = read_bool("allowOpenUrl") {
                cfg.policy.allow_open_url = v;
            }
            if let Some(v) = read_bool("allowAgentChat") {
                cfg.policy.allow_agent_chat = v;
            }
            if let Some(v) = read_bool("allowScreenControl") {
                cfg.policy.allow_screen_control = v;
            }
            if let Some(list) = patch.get("allowedFolders").and_then(Value::as_array) {
                cfg.policy.allowed_folders = list
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && !s.contains('\0'))
                    .map(String::from)
                    .take(32)
                    .collect();
            }
        }
        if let Some(folder) = add_folder {
            let key = norm_key(&folder);
            if !cfg.policy.allowed_folders.iter().any(|f| norm_key(f) == key) {
                if cfg.policy.allowed_folders.len() >= 32 {
                    cfg.policy.allowed_folders.remove(0);
                }
                cfg.policy.allowed_folders.push(folder);
            }
        }
        let snapshot = cfg.clone();
        drop(guard);
        save_config(&self.config_path, &snapshot);
    }

    fn build_hello_frame(&self) -> Value {
        let (policy, device_name) = {
            let guard = self.shared.lock().unwrap();
            match &guard.config {
                Some(cfg) => (cfg.policy.clone(), cfg.device_name.clone()),
                None => (default_policy(), hostname()),
            }
        };
        let shared_folders = compute_shared_folders(&policy);
        json!({
            "type": "hello",
            "protocol": LOCAL_LINK_PROTOCOL,
            "deviceName": device_name,
            "platform": platform_name(),
            "hostname": hostname(),
            "policy": policy,
            "sharedFolders": shared_folders,
            "agents": [],
            "screenControlSupported": cfg!(target_os = "windows"),
        })
    }

    fn screen_control_enabled(&self) -> bool {
        let guard = self.shared.lock().unwrap();
        guard
            .config
            .as_ref()
            .is_some_and(|cfg| cfg.enabled && cfg.policy.allow_screen_control)
    }

    async fn handle_request(&self, id: &str, action: &str, params: &Value) -> Value {
        let (policy, device_name) = {
            let guard = self.shared.lock().unwrap();
            match &guard.config {
                Some(cfg) => (cfg.policy.clone(), cfg.device_name.clone()),
                None => (default_policy(), hostname()),
            }
        };
        match execute_action(action, params, &policy, &device_name).await {
            Ok((output, data)) => {
                let mut frame = json!({
                    "type": "result",
                    "id": id,
                    "ok": true,
                    "output": output,
                });
                if let Some(data) = data {
                    frame["data"] = data;
                }
                frame
            }
            Err(err) => json!({
                "type": "result",
                "id": id,
                "ok": false,
                "output": err,
                "error": err,
            }),
        }
    }

    async fn run_connection(
        &self,
        cfg: StoredLocalLinkConfig,
        rx: &mut watch::Receiver<u64>,
    ) -> ConnEnd {
        let ws_url = match to_ws_url(&cfg.cloud_url) {
            Ok(url) => url,
            Err(err) => {
                self.shared.lock().unwrap().last_error = Some(err);
                return ConnEnd {
                    revoked: false,
                    was_connected: false,
                };
            }
        };
        let mut request = match ws_url.into_client_request() {
            Ok(req) => req,
            Err(err) => {
                self.shared.lock().unwrap().last_error = Some(format!("Invalid Cloud Agent URL: {err}"));
                return ConnEnd {
                    revoked: false,
                    was_connected: false,
                };
            }
        };
        match HeaderValue::from_str(&format!("Bearer {}", cfg.token)) {
            Ok(value) => {
                request.headers_mut().insert("Authorization", value);
            }
            Err(_) => {
                self.shared.lock().unwrap().last_error = Some("Invalid Local Link token. Pair this PC again.".into());
                return ConnEnd {
                    revoked: false,
                    was_connected: false,
                };
            }
        }

        let (stream, _) = match tokio_tungstenite::connect_async(request).await {
            Ok(pair) => pair,
            Err(err) => {
                let mut guard = self.shared.lock().unwrap();
                guard.connected = false;
                guard.last_error = Some(format!(
                    "Could not reach Cloud Agent at {}: {err}",
                    cfg.cloud_url
                ));
                return ConnEnd {
                    revoked: false,
                    was_connected: false,
                };
            }
        };
        let (mut write, mut read) = stream.split();
        let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Message>();
        let writer_task = tokio::spawn(async move {
            while let Some(msg) = out_rx.recv().await {
                if write.send(msg).await.is_err() {
                    break;
                }
            }
            let _ = write.close().await;
        });

        {
            let mut guard = self.shared.lock().unwrap();
            guard.connected = true;
            guard.last_error = None;
        }
        let _ = send_json_tx(&out_tx, &self.build_hello_frame());
        if self.screen_control_enabled() {
            pulse_keep_awake(true);
        }

        let in_flight = Arc::new(AtomicUsize::new(0));
        let last_activity = Arc::new(Mutex::new(None::<Instant>));
        let mut keep_awake_tick = tokio::time::interval(Duration::from_secs(KEEP_AWAKE_INTERVAL_SECS));
        keep_awake_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        let mut revoked = false;
        loop {
            tokio::select! {
                _ = keep_awake_tick.tick() => {
                    let active_reqs = in_flight.load(Ordering::Relaxed) > 0;
                    let recent_activity = last_activity
                        .lock()
                        .unwrap()
                        .is_some_and(|t| t.elapsed() < Duration::from_secs(KEEP_AWAKE_TAIL_SECS));
                    if active_reqs || recent_activity || self.screen_control_enabled() {
                        pulse_keep_awake(true);
                    }
                }
                changed = rx.changed() => {
                    if changed.is_err() {
                        break;
                    }
                    let identity_changed = {
                        let guard = self.shared.lock().unwrap();
                        match &guard.config {
                            Some(current) => {
                                !current.enabled
                                    || current.cloud_url != cfg.cloud_url
                                    || current.token != cfg.token
                                    || current.peer_id != cfg.peer_id
                            }
                            None => true,
                        }
                    };
                    if identity_changed {
                        break;
                    }
                    if send_json_tx(&out_tx, &self.build_hello_frame()).is_err() {
                        break;
                    }
                }
                incoming = read.next() => {
                    match incoming {
                        Some(Ok(Message::Ping(payload))) => {
                            if out_tx.send(Message::Pong(payload)).is_err() {
                                break;
                            }
                        }
                        Some(Ok(Message::Text(text))) => {
                            let raw: String = text.to_string();
                            let Ok(frame) = serde_json::from_str::<Value>(&raw) else { continue };
                            let ftype = frame.get("type").and_then(Value::as_str).unwrap_or("");
                            match ftype {
                                "welcome" => {}
                                "ping" => {
                                    let ts = frame.get("ts").cloned().unwrap_or(Value::Null);
                                    if send_json_tx(&out_tx, &json!({ "type": "pong", "ts": ts })).is_err() {
                                        break;
                                    }
                                    if send_json_tx(&out_tx, &self.build_hello_frame()).is_err() {
                                        break;
                                    }
                                }
                                "policy_update" => {
                                    self.apply_policy_update(&frame);
                                    if send_json_tx(&out_tx, &self.build_hello_frame()).is_err() {
                                        break;
                                    }
                                }
                                "request" => {
                                    let id = frame.get("id").and_then(Value::as_str).unwrap_or("").to_string();
                                    let action = frame.get("action").and_then(Value::as_str).unwrap_or("").to_string();
                                    let params = frame.get("params").cloned().unwrap_or_else(|| json!({}));
                                    // Spawn concurrently so long commands/screenshots never block
                                    // WebSocket pings, heartbeats, or concurrent desktop frames.
                                    let link = self.clone();
                                    let tx = out_tx.clone();
                                    let in_flight_c = in_flight.clone();
                                    let last_activity_c = last_activity.clone();
                                    in_flight_c.fetch_add(1, Ordering::Relaxed);
                                    *last_activity_c.lock().unwrap() = Some(Instant::now());
                                    pulse_keep_awake(true);
                                    tokio::spawn(async move {
                                        let result = link.handle_request(&id, &action, &params).await;
                                        *last_activity_c.lock().unwrap() = Some(Instant::now());
                                        in_flight_c.fetch_sub(1, Ordering::Relaxed);
                                        let _ = send_json_tx(&tx, &result);
                                    });
                                }
                                _ => {}
                            }
                        }
                        Some(Ok(Message::Close(close))) => {
                            if let Some(frame) = close {
                                if u16::from(frame.code) == 4001 {
                                    revoked = true;
                                }
                            }
                            break;
                        }
                        Some(Err(err)) => {
                            let mut guard = self.shared.lock().unwrap();
                            guard.last_error = Some(err.to_string());
                            break;
                        }
                        None => break,
                        _ => {}
                    }
                }
            }
        }
        drop(out_tx);
        writer_task.abort();
        {
            let mut guard = self.shared.lock().unwrap();
            guard.connected = false;
        }
        ConnEnd {
            revoked,
            was_connected: true,
        }
    }

    /// Long-running background loop maintaining the Cloud Agent link.
    pub async fn run_forever(self, mut rx: watch::Receiver<u64>) {
        let mut attempt = 0usize;
        loop {
            let cfg = {
                let guard = self.shared.lock().unwrap();
                guard
                    .config
                    .clone()
                    .filter(|c| c.enabled && !c.token.is_empty())
            };
            let Some(cfg) = cfg else {
                self.shared.lock().unwrap().connected = false;
                if rx.changed().await.is_err() {
                    break;
                }
                attempt = 0;
                continue;
            };

            let end = self.run_connection(cfg, &mut rx).await;
            if end.revoked {
                {
                    let mut guard = self.shared.lock().unwrap();
                    guard.connected = false;
                    guard.last_error = Some(
                        "Link was revoked on the Cloud Agent. Pair again to reconnect.".to_string(),
                    );
                    if let Some(c) = guard.config.as_mut() {
                        c.enabled = false;
                    }
                    if let Some(c) = guard.config.clone() {
                        save_config(&self.config_path, &c);
                    }
                }
                attempt = 0;
                if rx.changed().await.is_err() {
                    break;
                }
                continue;
            }
            if end.was_connected {
                attempt = 0;
            }
            attempt += 1;
            let delay = Duration::from_millis(
                RECONNECT_DELAYS_MS[(attempt - 1).min(RECONNECT_DELAYS_MS.len() - 1)],
            );
            tokio::select! {
                _ = tokio::time::sleep(delay) => {}
                res = rx.changed() => {
                    if res.is_err() { break; }
                    attempt = 0;
                }
            }
        }
    }
}

fn send_json_tx(tx: &mpsc::UnboundedSender<Message>, frame: &Value) -> Result<(), String> {
    tx.send(Message::Text(frame.to_string().into()))
        .map_err(|e| e.to_string())
}

fn parse_pair_input(input: &str, code: &str) -> Result<(String, String), String> {
    let raw_input = input.trim();
    let raw_code = code.trim();
    if raw_input.to_ascii_lowercase().starts_with("gitu-link://") {
        let parsed = url::Url::parse(raw_input)
            .map_err(|_| "Invalid gitu-link:// bundle format.".to_string())?;
        let mut cloud = String::new();
        let mut pair_code = String::new();
        for (k, v) in parsed.query_pairs() {
            match k.as_ref() {
                "url" => cloud = v.to_string(),
                "code" => pair_code = v.to_string(),
                _ => {}
            }
        }
        let origin = validate_cloud_url(&cloud)
            .ok_or_else(|| "Link bundle contains an invalid Cloud Agent URL.".to_string())?;
        if pair_code.trim().is_empty() {
            return Err("Link bundle is missing its pairing code.".to_string());
        }
        return Ok((origin, pair_code.trim().to_string()));
    }
    let origin = validate_cloud_url(raw_input).ok_or_else(|| {
        "Enter a valid Cloud Agent HTTPS URL (or paste a gitu-link:// bundle).".to_string()
    })?;
    if raw_code.is_empty() {
        return Err("Enter the pairing code generated on your Cloud Agent.".to_string());
    }
    Ok((origin, raw_code.to_string()))
}

pub fn validate_cloud_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 2048
        || trimmed.chars().any(|c| c.is_whitespace() || c == '\0')
    {
        return None;
    }
    let parsed = url::Url::parse(trimmed).ok()?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let host = parsed.host_str()?.to_ascii_lowercase();
    let is_local_http = parsed.scheme() == "http" && matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1" | "[::1]");
    if parsed.scheme() != "https" && !is_local_http {
        return None;
    }
    Some(parsed.origin().ascii_serialization())
}

fn to_ws_url(origin: &str) -> Result<String, String> {
    let mut parsed = url::Url::parse(origin).map_err(|_| "Invalid Cloud Agent URL.".to_string())?;
    let scheme = if parsed.scheme() == "https" { "wss" } else { "ws" };
    parsed
        .set_scheme(scheme)
        .map_err(|_| "Invalid Cloud Agent URL.".to_string())?;
    parsed.set_path("/api/local-link/ws");
    parsed.set_query(None);
    parsed.set_fragment(None);
    Ok(parsed.to_string())
}

// ---------------------------------------------------------------------------
// Executor
// ---------------------------------------------------------------------------

fn norm_key(raw: &str) -> String {
    let mut value = raw.trim().replace('\\', "/");
    while value.len() > 1 && value.ends_with('/') {
        value.pop();
    }
    if cfg!(windows) {
        value.to_lowercase()
    } else {
        value
    }
}

fn is_within(root: &str, candidate: &str) -> bool {
    let r = norm_key(root);
    let c = norm_key(candidate);
    !r.is_empty() && (c == r || c.starts_with(&format!("{r}/")))
}

fn clean_path_string(p: &Path) -> String {
    let raw = p.to_string_lossy().to_string();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        raw
    }
}

fn canonical_prospective(target: &Path) -> PathBuf {
    let mut probe = target.to_path_buf();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if probe.exists() {
            let base = std::fs::canonicalize(&probe).unwrap_or(probe);
            let mut out = base;
            for part in tail.iter().rev() {
                out.push(part);
            }
            return out;
        }
        let Some(name) = probe.file_name().map(|n| n.to_os_string()) else {
            return target.to_path_buf();
        };
        tail.push(name);
        let Some(parent) = probe.parent() else {
            return target.to_path_buf();
        };
        probe = parent.to_path_buf();
    }
}

fn compute_shared_folders(policy: &LocalLinkPolicy) -> Vec<String> {
    let mut seen = Vec::new();
    let mut out = Vec::new();
    for raw in &policy.allowed_folders {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.contains('\0') {
            continue;
        }
        let candidate = Path::new(trimmed);
        if !candidate.is_dir() {
            continue;
        }
        let Ok(real) = std::fs::canonicalize(candidate) else {
            continue;
        };
        let display = clean_path_string(&real);
        let key = norm_key(&display);
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        out.push(display);
    }
    out
}

fn forbidden_roots() -> Vec<String> {
    vec![app_data_dir()]
        .iter()
        .filter_map(|p| std::fs::canonicalize(p).ok())
        .map(|p| clean_path_string(&p))
        .collect()
}

fn resolve_safe_path(raw: &str, shared: &[String]) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("A valid non-empty file or folder path is required.".to_string());
    }
    let candidate = Path::new(trimmed);
    let absolute = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        let base = shared.first().ok_or_else(|| {
            "No shared local folders are configured on this PC. Add a folder in Settings → Local Link & Host Desktop."
                .to_string()
        })?;
        Path::new(base).join(candidate)
    };
    let resolved = if absolute.exists() {
        std::fs::canonicalize(&absolute)
            .map_err(|e| format!("Could not access {trimmed}: {e}"))?
    } else {
        canonical_prospective(&absolute)
    };
    let display = clean_path_string(&resolved);
    if forbidden_roots().iter().any(|root| is_within(root, &display)) {
        return Err(format!(
            "Access denied: \"{raw}\" points to protected Pikpam state."
        ));
    }
    if !shared.iter().any(|root| is_within(root, &display)) {
        return Err(format!(
            "Access denied: \"{raw}\" is outside your shared local folders. Add the folder in Settings → Local Link & Host Desktop if you want to share it."
        ));
    }
    Ok(resolved)
}

fn cap_output(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        let clipped: String = text.chars().take(max).collect();
        format!("{clipped}\n[... output truncated at {max} chars]")
    }
}

fn content_revision(content: &str) -> String {
    // Stable content fingerprint used for optimistic-concurrency checks in the file editor.
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in content.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

fn param_str(params: &Value, key: &str) -> String {
    params
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn relative_display(root: &Path, target: &Path) -> String {
    target
        .strip_prefix(root)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

fn mime_for_name(name: &str) -> &'static str {
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "txt" | "log" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "json" => "application/json",
        "ts" | "tsx" => "text/typescript",
        "js" | "jsx" | "mjs" | "cjs" => "text/javascript",
        "py" => "text/x-python",
        "html" => "text/html",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "xml" => "application/xml",
        "yaml" | "yml" => "text/yaml",
        "rs" => "text/x-rust",
        _ => "application/octet-stream",
    }
}

fn is_text_like(name: &str) -> bool {
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "txt" | "md" | "json" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "csv"
            | "html" | "css" | "svg" | "yaml" | "yml" | "xml" | "sql" | "sh" | "ps1" | "go"
            | "rs" | "toml" | "log"
    )
}

fn collect_entries(root: &Path, dir: &Path, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = read.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    for entry in entries {
        if out.len() >= limit {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" || name == "target" || name == "__pycache__" {
            continue;
        }
        let full = entry.path();
        let rel = relative_display(root, &full);
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir {
            out.push(format!("{rel}/"));
            collect_entries(root, &full, out, limit);
        } else {
            out.push(rel);
        }
    }
}

fn search_in_file(file: &Path, display: &str, needle_lower: &str, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(meta) = std::fs::metadata(file) else {
        return;
    };
    if meta.len() > 1_000_000 {
        return;
    }
    let Ok(bytes) = std::fs::read(file) else {
        return;
    };
    if bytes.contains(&0) {
        return;
    }
    let text = String::from_utf8_lossy(&bytes);
    for (idx, line) in text.lines().enumerate() {
        if out.len() >= limit {
            break;
        }
        if line.to_lowercase().contains(needle_lower) {
            let trimmed: String = line.trim().chars().take(240).collect();
            out.push(format!("{display}:{}: {trimmed}", idx + 1));
        }
    }
}

fn search_dir(root: &Path, dir: &Path, needle_lower: &str, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = read.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    for entry in entries {
        if out.len() >= limit {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" || name == "target" || name == "__pycache__" {
            continue;
        }
        let full = entry.path();
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        if is_dir {
            search_dir(root, &full, needle_lower, out, limit);
        } else {
            let display = relative_display(root, &full);
            search_in_file(&full, &display, needle_lower, out, limit);
        }
    }
}

async fn execute_action(
    action: &str,
    params: &Value,
    policy: &LocalLinkPolicy,
    device_name: &str,
) -> Result<(String, Option<Value>), String> {
    let shared = compute_shared_folders(policy);
    match action {
        "status" => {
            let folders_text = if shared.is_empty() {
                "(no shared folders)".to_string()
            } else {
                shared.join(", ")
            };
            Ok((
                format!(
                    "Online: {device_name} ({}/{}). Shared folders: {folders_text}.",
                    platform_name(),
                    hostname()
                ),
                Some(json!({
                    "deviceName": device_name,
                    "platform": platform_name(),
                    "hostname": hostname(),
                    "policy": policy,
                    "sharedFolders": shared,
                    "agents": [],
                })),
            ))
        }

        "list_files" => {
            if !policy.allow_read_files {
                return Err("Reading local files is disabled on this PC (allowReadFiles = false).".to_string());
            }
            let raw = param_str(params, "path");
            if raw.is_empty() {
                let lines: Vec<String> = shared
                    .iter()
                    .map(|folder| format!("- [shared-folder] {folder}"))
                    .collect();
                return Ok((
                    if lines.is_empty() {
                        "(no shared local folders)".to_string()
                    } else {
                        lines.join("\n")
                    },
                    Some(json!({ "sharedFolders": shared })),
                ));
            }
            let target = resolve_safe_path(&raw, &shared)?;
            if !target.is_dir() {
                return Err(format!("Not a folder: {raw}"));
            }
            let mut out = Vec::new();
            collect_entries(&target, &target, &mut out, 2_000);
            Ok((
                if out.is_empty() {
                    "(empty directory)".to_string()
                } else {
                    out.join("\n")
                },
                Some(json!({ "path": clean_path_string(&target), "entries": out.len() })),
            ))
        }

        "read_file" => {
            if !policy.allow_read_files {
                return Err("Reading local files is disabled on this PC (allowReadFiles = false).".to_string());
            }
            let raw = param_str(params, "path");
            if raw.is_empty() {
                return Err("read_file requires a \"path\".".to_string());
            }
            let target = resolve_safe_path(&raw, &shared)?;
            let meta = std::fs::metadata(&target).map_err(|e| format!("File not found: {raw} ({e})"))?;
            if meta.is_dir() {
                return Err(format!("read_file: {raw} is a directory"));
            }
            if meta.len() > MAX_LOCAL_LINK_FILE_BYTES {
                return Err(format!(
                    "read_file: {raw} is {} bytes (limit {MAX_LOCAL_LINK_FILE_BYTES})",
                    meta.len()
                ));
            }
            let content = std::fs::read_to_string(&target)
                .map_err(|e| format!("Could not read {raw}: {e}"))?;
            let offset = params
                .get("offset")
                .and_then(Value::as_u64)
                .map(|v| v.max(1) as usize)
                .unwrap_or(1);
            let limit = params
                .get("limit")
                .and_then(Value::as_u64)
                .map(|v| v.max(1) as usize)
                .unwrap_or(2_000);
            let lines: Vec<&str> = content.split('\n').collect();
            let start = offset.saturating_sub(1).min(lines.len());
            let end = (start + limit).min(lines.len());
            let numbered: Vec<String> = lines[start..end]
                .iter()
                .enumerate()
                .map(|(i, line)| format!("{}: {}", start + i + 1, line))
                .collect();
            let remaining = lines.len().saturating_sub(end);
            let note = if remaining > 0 {
                format!("\n[... {remaining} more lines]")
            } else {
                String::new()
            };
            Ok((
                format!("{}{note}", numbered.join("\n")),
                Some(json!({ "path": clean_path_string(&target), "totalLines": lines.len() })),
            ))
        }

        "search_files" => {
            if !policy.allow_read_files {
                return Err("Reading local files is disabled on this PC (allowReadFiles = false).".to_string());
            }
            let pattern = param_str(params, "pattern");
            if pattern.is_empty() {
                return Err("search_files requires a non-empty \"pattern\".".to_string());
            }
            let raw = param_str(params, "path");
            let target = if raw.is_empty() {
                shared
                    .first()
                    .map(PathBuf::from)
                    .ok_or_else(|| "No shared local folders are configured on this PC.".to_string())?
            } else {
                resolve_safe_path(&raw, &shared)?
            };
            let needle = pattern.to_lowercase();
            let mut out = Vec::new();
            if target.is_dir() {
                search_dir(&target, &target, &needle, &mut out, 60);
            } else {
                let name = target
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                search_in_file(&target, &name, &needle, &mut out, 60);
            }
            Ok((
                if out.is_empty() {
                    "No matches found.".to_string()
                } else {
                    out.join("\n")
                },
                Some(json!({ "matches": out.len() })),
            ))
        }

        "pull_file" => {
            if !policy.allow_read_files {
                return Err("Pulling local files is disabled on this PC (allowReadFiles = false).".to_string());
            }
            let raw = param_str(params, "path");
            let target = resolve_safe_path(&raw, &shared)?;
            if !target.exists() {
                return Err(format!("File not found: {raw}"));
            }
            let meta = std::fs::metadata(&target).map_err(|e| e.to_string())?;
            if !meta.is_file() {
                return Err(format!("Not a file: {raw}"));
            }
            if meta.len() > MAX_LOCAL_LINK_FILE_BYTES {
                return Err(format!(
                    "File exceeds the {MAX_LOCAL_LINK_FILE_BYTES} byte direct-link limit."
                ));
            }
            let bytes = std::fs::read(&target).map_err(|e| e.to_string())?;
            let name = target
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "local-file".to_string());
            let mime = mime_for_name(&name);
            let text_preview = if is_text_like(&name) && !bytes.contains(&0) {
                let end = bytes.len().min(16_384);
                Some(String::from_utf8_lossy(&bytes[..end]).to_string())
            } else {
                None
            };
            let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            let mut data = json!({
                "name": name,
                "mime": mime,
                "size": meta.len(),
                "dataBase64": b64,
            });
            if let Some(preview) = text_preview {
                data["textPreview"] = Value::String(preview);
            }
            Ok((format!("Fetched {name} ({} bytes)", meta.len()), Some(data)))
        }

        "write_file" => {
            if !policy.allow_writes {
                return Err("Writing local files is disabled on this PC (allowWrites = false).".to_string());
            }
            let raw = param_str(params, "path");
            let content = params.get("content").and_then(Value::as_str).unwrap_or("");
            let target = resolve_safe_path(&raw, &shared)?;
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&target, content.as_bytes()).map_err(|e| e.to_string())?;
            Ok((
                format!("Wrote {} ({} bytes)", clean_path_string(&target), content.len()),
                Some(json!({ "path": clean_path_string(&target), "size": content.len() })),
            ))
        }

        "drop_file" => {
            if !policy.allow_writes {
                return Err("Writing local files is disabled on this PC (allowWrites = false).".to_string());
            }
            let raw = param_str(params, "path");
            let target = resolve_safe_path(&raw, &shared)?;
            let bytes: Vec<u8> = if let Some(b64) = params.get("dataBase64").and_then(Value::as_str) {
                base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .map_err(|e| format!("Invalid dataBase64: {e}"))?
            } else if let Some(content) = params.get("content").and_then(Value::as_str) {
                content.as_bytes().to_vec()
            } else {
                return Err("drop_file requires either \"dataBase64\" or \"content\".".to_string());
            };
            if bytes.len() as u64 > MAX_LOCAL_LINK_FILE_BYTES {
                return Err(format!(
                    "Payload exceeds the {MAX_LOCAL_LINK_FILE_BYTES} byte direct-link limit ({} bytes).",
                    bytes.len()
                ));
            }
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&target, &bytes).map_err(|e| e.to_string())?;
            Ok((
                format!("Saved {} ({} bytes)", clean_path_string(&target), bytes.len()),
                Some(json!({ "path": clean_path_string(&target), "size": bytes.len() })),
            ))
        }

        "browse_files" => {
            // Mirrors /api/mobile/files for laptop projects: list a folder, read a text
            // file with its revision, or save one.
            let mode = if params.get("mode").and_then(Value::as_str) == Some("write") {
                "write"
            } else {
                "read"
            };
            let raw_root = param_str(params, "root");
            let raw_path = param_str(params, "path");
            let root = resolve_safe_path(
                if raw_root.is_empty() { &raw_path } else { &raw_root },
                &shared,
            )?;
            let target = if raw_path.is_empty() {
                root.clone()
            } else {
                resolve_safe_path(&raw_path, &shared)?
            };
            let rel = relative_display(&root, &target);
            let root_display = clean_path_string(&root);
            if !target.starts_with(&root) {
                return Err("File is outside the selected laptop project folder.".to_string());
            }
            if mode == "write" {
                if !policy.allow_writes {
                    return Err(
                        "Writing local files is disabled on this PC (allowWrites = false).".to_string(),
                    );
                }
                let content = params.get("content").and_then(Value::as_str).unwrap_or("");
                if content.len() > 1_000_000 {
                    return Err("Text files must be smaller than 1 MB.".to_string());
                }
                if let Some(revision) = params
                    .get("revision")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                {
                    if target.exists() {
                        let old = std::fs::read_to_string(&target).unwrap_or_default();
                        if content_revision(&old) != revision {
                            return Err(
                                "This file changed. Reload it before saving your edits.".to_string()
                            );
                        }
                    }
                }
                if let Some(parent) = target.parent() {
                    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                std::fs::write(&target, content.as_bytes()).map_err(|e| e.to_string())?;
                let revision = content_revision(content);
                return Ok((
                    format!("Saved {}", if rel.is_empty() { root_display.clone() } else { rel.clone() }),
                    Some(json!({
                        "ok": true,
                        "root": root_display,
                        "path": rel,
                        "revision": revision,
                    })),
                ));
            }
            if !policy.allow_read_files {
                return Err("Reading local files is disabled on this PC (allowReadFiles = false).".to_string());
            }
            if !target.exists() {
                return Err(format!(
                    "Path not found on this PC: {}",
                    if raw_path.is_empty() { &root_display } else { &raw_path }
                ));
            }
            let meta = std::fs::metadata(&target).map_err(|e| e.to_string())?;
            let writable = policy.allow_writes;
            if meta.is_dir() {
                let mut entries: Vec<(String, String, bool)> = std::fs::read_dir(&target)
                    .map_err(|e| e.to_string())?
                    .filter_map(Result::ok)
                    .filter_map(|entry| {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name.starts_with('.') {
                            return None;
                        }
                        let full = entry.path();
                        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
                        let rel = relative_display(&root, &full);
                        Some((name, rel, is_dir))
                    })
                    .collect();
                entries.sort_by(|a, b| {
                    b.2.cmp(&a.2)
                        .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
                });
                let payload_entries: Vec<Value> = entries
                    .iter()
                    .map(|(name, rel, is_dir)| {
                        json!({ "name": name, "path": rel, "directory": is_dir })
                    })
                    .collect();
                return Ok((
                    format!("{} entries in {}", payload_entries.len(), if rel.is_empty() { root_display.clone() } else { rel.clone() }),
                    Some(json!({
                        "root": root_display,
                        "path": rel,
                        "writable": writable,
                        "entries": payload_entries,
                    })),
                ));
            }
            if meta.len() > 1_000_000 {
                return Err("Preview supports text files smaller than 1 MB.".to_string());
            }
            let bytes = std::fs::read(&target).map_err(|e| e.to_string())?;
            if bytes.contains(&0) {
                return Err("This file is not a text document.".to_string());
            }
            let content = String::from_utf8_lossy(&bytes).to_string();
            let revision = content_revision(&content);
            Ok((
                format!("Read {}", if rel.is_empty() { root_display.clone() } else { rel.clone() }),
                Some(json!({
                    "root": root_display,
                    "path": rel,
                    "writable": writable,
                    "content": content,
                    "revision": revision,
                })),
            ))
        }

        "run_command" => {
            if !policy.allow_commands {
                return Err(
                    "Running local commands is disabled on this PC (allowCommands = false).".to_string(),
                );
            }
            let command = param_str(params, "command");
            if command.is_empty() || command.len() > 4000 {
                return Err(
                    "run_command requires a non-empty \"command\" (max 4000 chars).".to_string(),
                );
            }
            let cwd = {
                let raw_cwd = param_str(params, "cwd");
                if raw_cwd.is_empty() {
                    shared
                        .first()
                        .map(PathBuf::from)
                        .ok_or_else(|| "No shared local folders are configured on this PC.".to_string())?
                } else {
                    let resolved = resolve_safe_path(&raw_cwd, &shared)?;
                    if !resolved.is_dir() {
                        return Err(format!("Invalid cwd: \"{raw_cwd}\" is not an existing directory."));
                    }
                    resolved
                }
            };
            let timeout_ms = params
                .get("timeoutMs")
                .and_then(Value::as_u64)
                .map(|v| v.clamp(1_000, 110_000))
                .unwrap_or(15_000);
            let mut cmd = if cfg!(windows) {
                let mut c = tokio::process::Command::new("cmd");
                c.args(["/C", &command]);
                c
            } else {
                let mut c = tokio::process::Command::new("sh");
                c.args(["-c", &command]);
                c
            };
            cmd.current_dir(&cwd)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .kill_on_drop(true);
            #[cfg(windows)]
            {
                cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
            }
            let output = match tokio::time::timeout(
                Duration::from_millis(timeout_ms),
                cmd.output(),
            )
            .await
            {
                Err(_) => return Err(format!("Command timed out after {timeout_ms} ms.")),
                Ok(Err(e)) => return Err(format!("Could not run command: {e}")),
                Ok(Ok(out)) => out,
            };
            let stdout = String::from_utf8_lossy(&output.stdout).trim_end().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim_end().to_string();
            let stdout = stdout.strip_prefix('\u{feff}').unwrap_or(&stdout).to_string();
            let stderr = stderr.strip_prefix('\u{feff}').unwrap_or(&stderr).to_string();
            let combined = [stdout, stderr]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            let capped = cap_output(&combined, MAX_COMMAND_OUTPUT_CHARS);
            let exit_code = output.status.code().unwrap_or(1);
            let cwd_display = clean_path_string(&cwd);
            if output.status.success() {
                Ok((
                    if capped.is_empty() {
                        "(command exited with code 0)".to_string()
                    } else {
                        capped
                    },
                    Some(json!({ "exitCode": exit_code, "cwd": cwd_display })),
                ))
            } else {
                Err(if capped.is_empty() {
                    format!("Command exited with code {exit_code}")
                } else {
                    capped
                })
            }
        }

        "open_url" => {
            if !policy.allow_open_url {
                return Err("Opening URLs is disabled on this PC (allowOpenUrl = false).".to_string());
            }
            let raw = param_str(params, "url");
            if raw.is_empty() || raw.len() > 2048 || raw.chars().any(|c| c.is_whitespace() || c.is_control()) {
                return Err("Invalid URL for open_url.".to_string());
            }
            let parsed = url::Url::parse(&raw).map_err(|_| "Invalid URL for open_url.".to_string())?;
            if parsed.scheme() != "https" && parsed.scheme() != "http" {
                return Err("open_url only allows http:// and https:// URLs.".to_string());
            }
            crate::system::open_url(parsed.as_str());
            Ok((
                format!("Opened {} on {}.", parsed, device_name),
                Some(json!({ "url": parsed.as_str() })),
            ))
        }

        "ask_local_agent" => {
            if !policy.allow_agent_chat {
                return Err(
                    "Chat handoff to the local agent is disabled on this PC (allowAgentChat = false)."
                        .to_string(),
                );
            }
            Err("Asking a local agent is not available in the Pikpam Windows app. Use the Agent Gitu desktop app or local server for ask_local_agent.".to_string())
        }

        "pikfly" => {
            if !policy.allow_screen_control {
                Err("Pikfly screen control is disabled on this PC (allowScreenControl = false). Turn on Pikfly or enable Screen Control in Settings → Local Link.".to_string())
            } else {
                execute_remote_pikfly_action(params, device_name).await
            }
        }

        action if action.starts_with("desktop_") => {
            if !policy.allow_screen_control {
                Err("Screen control is disabled on this PC (allowScreenControl = false).".to_string())
            } else {
                execute_desktop_action(action, params, device_name).await
            }
        }

        other => Err(format!("Unsupported local-link action: {other}")),
    }
}

#[cfg(target_os = "windows")]
mod win_desktop_worker {
    use super::*;
    use std::sync::OnceLock;
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::process::{Child, ChildStdin, ChildStdout};

    const EMBEDDED_WIN_WORKER_PS1: &str = include_str!("../../../assets/host-desktop/win-worker.ps1");

    struct WorkerProc {
        child: Child,
        stdin: ChildStdin,
        stdout: BufReader<ChildStdout>,
        seq: u64,
    }

    static WORKER: OnceLock<tokio::sync::Mutex<Option<WorkerProc>>> = OnceLock::new();

    fn ensure_worker_script() -> Result<PathBuf, String> {
        let dir = app_data_dir().join("host-desktop");
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Could not create host-desktop dir: {e}"))?;
        let script_path = dir.join("win-worker.ps1");
        let needs_write = std::fs::read_to_string(&script_path)
            .map(|existing| existing != EMBEDDED_WIN_WORKER_PS1)
            .unwrap_or(true);
        if needs_write {
            std::fs::write(&script_path, EMBEDDED_WIN_WORKER_PS1)
                .map_err(|e| format!("Could not write win-worker.ps1: {e}"))?;
        }
        Ok(script_path)
    }

    fn spawn_worker() -> Result<WorkerProc, String> {
        let script_path = ensure_worker_script()?;
        let mut cmd = tokio::process::Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&script_path)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start Windows desktop worker: {e}"))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Windows desktop worker stdin unavailable.".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Windows desktop worker stdout unavailable.".to_string())?;
        Ok(WorkerProc {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            seq: 0,
        })
    }

    pub async fn call(cmd_name: &str, params: &Value, timeout_secs: u64) -> Result<Value, String> {
        let lock = WORKER.get_or_init(|| tokio::sync::Mutex::new(None));
        let mut slot = lock.lock().await;

        let needs_spawn = match slot.as_mut() {
            Some(proc_ref) => proc_ref.child.try_wait().ok().flatten().is_some(),
            None => true,
        };
        if needs_spawn {
            *slot = Some(spawn_worker()?);
        }

        let proc_ref = slot
            .as_mut()
            .ok_or_else(|| "Windows desktop worker unavailable.".to_string())?;
        proc_ref.seq = proc_ref.seq.wrapping_add(1);
        let req_id = proc_ref.seq.to_string();
        let line = format!(
            "{}\n",
            json!({ "id": req_id, "cmd": cmd_name, "params": params })
        );

        let write_res = tokio::time::timeout(
            Duration::from_secs(5),
            async {
                proc_ref.stdin.write_all(line.as_bytes()).await?;
                proc_ref.stdin.flush().await
            },
        )
        .await;
        if write_res.is_err() || write_res.as_ref().is_ok_and(|r| r.is_err()) {
            *slot = None;
            return Err("Failed to send command to Windows desktop worker.".to_string());
        }

        let read_res = tokio::time::timeout(Duration::from_secs(timeout_secs), async {
            let mut buf = String::new();
            loop {
                buf.clear();
                let n = proc_ref
                    .stdout
                    .read_line(&mut buf)
                    .await
                    .map_err(|e| format!("Windows desktop worker read error: {e}"))?;
                if n == 0 {
                    return Err("Windows desktop worker closed unexpectedly.".to_string());
                }
                let trimmed = buf.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let parsed: Value = match serde_json::from_str(trimmed) {
                    Ok(v) => v,
                    Err(_) => continue,
                };
                if parsed.get("id").and_then(Value::as_str) != Some(req_id.as_str()) {
                    continue;
                }
                if parsed.get("ok").and_then(Value::as_bool) == Some(true) {
                    return Ok(parsed.get("data").cloned().unwrap_or_else(|| json!({})));
                }
                let msg = parsed
                    .get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("Windows desktop operation failed.");
                return Err(msg.to_string());
            }
        })
        .await;

        match read_res {
            Ok(Ok(data)) => Ok(data),
            Ok(Err(e)) => {
                if e.contains("closed unexpectedly") || e.contains("read error") {
                    *slot = None;
                }
                Err(e)
            }
            Err(_) => {
                *slot = None;
                Err(format!("Windows desktop {cmd_name} timed out."))
            }
        }
    }
}

/// Public bridge so local features (like Pikfly) can reuse the persistent Windows
/// desktop automation worker (`win-worker.ps1`) without spawning duplicate processes.
pub async fn call_local_desktop_worker(
    cmd_name: &str,
    params: &Value,
    timeout_secs: u64,
) -> Result<Value, String> {
    #[cfg(target_os = "windows")]
    {
        win_desktop_worker::call(cmd_name, params, timeout_secs).await
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (cmd_name, params, timeout_secs);
        Err("Pikfly desktop control currently requires Windows.".to_string())
    }
}

async fn execute_remote_pikfly_action(
    params: &Value,
    device_name: &str,
) -> Result<(String, Option<Value>), String> {
    let prefs = crate::storage::load_prefs();
    if !prefs.pikfly_enabled {
        return Err(format!(
            "Pikfly is currently turned OFF on {device_name}. Turn on Pikfly in the Pikpam top bar or Settings so your Cloud Agent can use it."
        ));
    }

    let mode = params
        .get("mode")
        .and_then(Value::as_str)
        .map(crate::pikfly::PikflyMode::from_str)
        .unwrap_or_else(|| crate::pikfly::PikflyMode::from_str(&prefs.pikfly_mode));

    let mut commands = Vec::new();
    if let Some(arr) = params.get("commands").and_then(Value::as_array) {
        let lines: Vec<String> = arr
            .iter()
            .filter_map(Value::as_str)
            .map(String::from)
            .collect();
        commands.extend(crate::pikfly::parse_planned_commands(&lines));
    }
    if commands.is_empty() {
        let raw_cmd = params
            .get("command")
            .or_else(|| params.get("prompt"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if raw_cmd.is_empty() {
            return Err("pikfly requires a \"command\" string or \"commands\" array.".to_string());
        }
        if let Some(instant) = crate::pikfly::parse_instant_command(raw_cmd, None) {
            commands.push(instant);
        } else {
            let lines: Vec<String> = raw_cmd.lines().map(String::from).collect();
            commands.extend(crate::pikfly::parse_planned_commands(&lines));
        }
    }
    if commands.is_empty() {
        return Err("No valid Pikfly commands found. Use instant commands like \"open Calculator\", \"scroll down\", or command lines like \"click_element \\\"Search\\\"\".".to_string());
    }

    let needs_geo = commands.iter().any(|c| {
        matches!(
            c,
            crate::pikfly::PikflyCommand::Click { x: Some(_), y: Some(_), .. }
                | crate::pikfly::PikflyCommand::Drag { .. }
        )
    });
    let geo = if needs_geo && matches!(mode, crate::pikfly::PikflyMode::Background | crate::pikfly::PikflyMode::Drive) {
        crate::pikfly::capture_screen_context().await.geo
    } else {
        crate::pikfly::ScreenGeometry::default()
    };

    let mut summaries = Vec::new();
    let mut step_items = Vec::new();
    for cmd in commands {
        match crate::pikfly::evaluate_safety(&cmd, mode, prefs.pikfly_allow_drive) {
            crate::pikfly::SafetyDecision::Deny { reason } => {
                let msg = format!("[Guide] {} — {reason}", cmd.describe());
                summaries.push(msg.clone());
                step_items.push(json!({ "command": cmd.describe(), "status": "blocked", "detail": reason }));
            }
            crate::pikfly::SafetyDecision::DryRunOnly => {
                let msg = format!("[Dry-run] Would run: {}", cmd.describe());
                summaries.push(msg.clone());
                step_items.push(json!({ "command": cmd.describe(), "status": "preview", "detail": msg }));
            }
            crate::pikfly::SafetyDecision::RequireConfirm { reason } => {
                let msg = format!("[Confirm required] {} — {reason}", cmd.describe());
                summaries.push(msg.clone());
                step_items.push(json!({ "command": cmd.describe(), "status": "confirm_required", "detail": reason }));
                break;
            }
            crate::pikfly::SafetyDecision::Allow => {
                let outcome = crate::pikfly::execute_pikfly_command(&cmd, mode, &geo).await?;
                summaries.push(outcome.summary.clone());
                step_items.push(json!({
                    "command": cmd.describe(),
                    "status": if outcome.dry_run_only { "preview" } else { "done" },
                    "detail": outcome.summary,
                    "abortedByUser": outcome.aborted_by_user,
                }));
                if outcome.aborted_by_user {
                    summaries.push("Paused — user moved the mouse.".to_string());
                    break;
                }
            }
        }
    }

    let summary_text = format!(
        "Pikfly ({}) on {device_name}:\n{}",
        mode.label(),
        summaries.join("\n")
    );
    Ok((
        summary_text,
        Some(json!({
            "mode": mode.as_str(),
            "device": device_name,
            "steps": step_items,
        })),
    ))
}

async fn execute_desktop_action(
    action: &str,
    params: &Value,
    device_name: &str,
) -> Result<(String, Option<Value>), String> {
    #[cfg(target_os = "windows")]
    {
        let (cmd_name, timeout_secs) = match action {
            "desktop_ping" => ("ping", 25),
            "desktop_capture" => ("capture", 15),
            "desktop_cursor" => ("cursor", 6),
            "desktop_list_windows" => ("windows", 10),
            "desktop_focus_window" => ("focus_window", 10),
            "desktop_ui_tree" => ("ui_tree", 12),
            "desktop_click_element" => ("click_element", 12),
            "desktop_input" => ("input", 12),
            other => return Err(format!("Unsupported desktop action: {other}")),
        };
        let data = win_desktop_worker::call(cmd_name, params, timeout_secs).await?;
        Ok((format!("{action} completed on {device_name}."), Some(data)))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (action, params, device_name);
        Err("Live desktop preview and control over Local Link is currently supported on Windows PCs.".to_string())
    }
}

/// Run a Local Link pairing request against `base_url` and report the resolved Cloud origin.
/// Exposed for tests and diagnostics; the UI uses `NativeLocalLink::pair_and_connect`.
#[allow(dead_code)]
pub fn resolve_pair_target(base_url: &str) -> Result<String, String> {
    validate_cloud_url(base_url).ok_or_else(|| "Invalid Cloud Agent URL.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "{prefix}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn test_policy(folder: &Path) -> LocalLinkPolicy {
        let mut policy = default_policy();
        policy.allowed_folders = vec![folder.to_string_lossy().to_string()];
        policy
    }

    #[test]
    fn validates_cloud_urls_and_parses_pair_bundles() {
        assert_eq!(
            validate_cloud_url("https://cloud.example.com/app?x=1"),
            Some("https://cloud.example.com".to_string())
        );
        assert_eq!(
            validate_cloud_url("http://127.0.0.1:8321"),
            Some("http://127.0.0.1:8321".to_string())
        );
        assert!(validate_cloud_url("http://cloud.example.com").is_none());
        assert!(validate_cloud_url("file:///etc/passwd").is_none());

        let bundle = "gitu-link://v1?url=https%3A%2F%2Fcloud.example.com&code=AAAA-BBBB";
        let (origin, code) = parse_pair_input(bundle, "").expect("bundle should parse");
        assert_eq!(origin, "https://cloud.example.com");
        assert_eq!(code, "AAAA-BBBB");

        let (origin, code) = parse_pair_input("https://cloud.example.com/", "CCCC-DDDD").expect("url+code should parse");
        assert_eq!(origin, "https://cloud.example.com");
        assert_eq!(code, "CCCC-DDDD");
        assert!(parse_pair_input("https://cloud.example.com", "").is_err());

        assert_eq!(
            to_ws_url("https://cloud.example.com").unwrap(),
            "wss://cloud.example.com/api/local-link/ws"
        );
    }

    #[tokio::test]
    async fn browse_files_lists_reads_and_writes_within_shared_folders() {
        let root = temp_dir("pikpam-link-test");
        let project = root.join("LaptopApp");
        fs::create_dir_all(project.join("src")).unwrap();
        fs::write(project.join("src").join("index.ts"), "export const answer = 41;\n").unwrap();
        let policy = test_policy(&root);
        let device = "Test Laptop";

        let listing = execute_action(
            "browse_files",
            &json!({ "root": project.to_string_lossy(), "path": project.to_string_lossy(), "mode": "read" }),
            &policy,
            device,
        )
        .await
        .expect("listing should succeed");
        let data = listing.1.unwrap();
        let entries = data["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0]["name"], "src");
        assert_eq!(entries[0]["directory"], true);
        assert_eq!(data["writable"], false);

        let read = execute_action(
            "browse_files",
            &json!({ "root": project.to_string_lossy(), "path": project.join("src").join("index.ts").to_string_lossy(), "mode": "read" }),
            &policy,
            device,
        )
        .await
        .expect("read should succeed");
        let read_data = read.1.unwrap();
        assert_eq!(read_data["content"], "export const answer = 41;\n");
        let revision = read_data["revision"].as_str().unwrap().to_string();
        assert_eq!(read_data["path"], "src/index.ts");

        // Writes are blocked until allowed.
        let blocked = execute_action(
            "browse_files",
            &json!({ "root": project.to_string_lossy(), "path": project.join("src").join("index.ts").to_string_lossy(), "mode": "write", "content": "nope", "revision": revision }),
            &policy,
            device,
        )
        .await;
        assert!(blocked.is_err());
        assert!(blocked.unwrap_err().contains("allowWrites"));

        let mut writable = policy.clone();
        writable.allow_writes = true;
        let saved = execute_action(
            "browse_files",
            &json!({ "root": project.to_string_lossy(), "path": project.join("src").join("index.ts").to_string_lossy(), "mode": "write", "content": "export const answer = 42;\n", "revision": revision }),
            &writable,
            device,
        )
        .await
        .expect("write should succeed");
        assert_eq!(saved.1.unwrap()["ok"], true);
        assert_eq!(
            fs::read_to_string(project.join("src").join("index.ts")).unwrap(),
            "export const answer = 42;\n"
        );

        // Stale revision is rejected.
        let stale = execute_action(
            "browse_files",
            &json!({ "root": project.to_string_lossy(), "path": project.join("src").join("index.ts").to_string_lossy(), "mode": "write", "content": "stale", "revision": revision }),
            &writable,
            device,
        )
        .await;
        assert!(stale.is_err());
        assert!(stale.unwrap_err().contains("changed"));

        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn file_and_command_actions_enforce_policy_and_path_boundaries() {
        let root = temp_dir("pikpam-link-actions");
        let project = root.join("Project");
        let outside = root.join("Outside");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(project.join("notes.txt"), "Buy milk\nShip direct link\n").unwrap();
        fs::write(outside.join("secret.txt"), "top secret").unwrap();
        let policy = test_policy(&project);

        // Reading inside the shared folder works.
        let read = execute_action(
            "read_file",
            &json!({ "path": project.join("notes.txt").to_string_lossy() }),
            &policy,
            "Test Laptop",
        )
        .await
        .expect("read_file should succeed");
        assert!(read.0.contains("Ship direct link"));

        // Reading outside the shared folder is denied.
        let escaped = execute_action(
            "read_file",
            &json!({ "path": outside.join("secret.txt").to_string_lossy() }),
            &policy,
            "Test Laptop",
        )
        .await;
        assert!(escaped.is_err());
        assert!(escaped.unwrap_err().contains("outside your shared local folders"));

        // Writing is gated by allowWrites.
        let blocked = execute_action(
            "write_file",
            &json!({ "path": project.join("out.txt").to_string_lossy(), "content": "x" }),
            &policy,
            "Test Laptop",
        )
        .await;
        assert!(blocked.is_err());

        let mut writable = policy.clone();
        writable.allow_writes = true;
        let wrote = execute_action(
            "write_file",
            &json!({ "path": project.join("out.txt").to_string_lossy(), "content": "hello" }),
            &writable,
            "Test Laptop",
        )
        .await
        .expect("write_file should succeed");
        assert!(wrote.0.contains("Wrote"));
        assert_eq!(fs::read_to_string(project.join("out.txt")).unwrap(), "hello");

        // Commands are gated by allowCommands.
        let blocked_cmd = execute_action(
            "run_command",
            &json!({ "command": "echo hi" }),
            &writable,
            "Test Laptop",
        )
        .await;
        assert!(blocked_cmd.is_err());
        assert!(blocked_cmd.unwrap_err().contains("allowCommands"));

        let mut full = writable.clone();
        full.allow_commands = true;
        let cmd = execute_action(
            "run_command",
            &json!({ "command": "echo hello-from-laptop" }),
            &full,
            "Test Laptop",
        )
        .await
        .expect("run_command should succeed");
        assert!(cmd.0.contains("hello-from-laptop"));

        // Unsupported actions fail cleanly.
        let ask = execute_action("ask_local_agent", &json!({ "prompt": "hi" }), &full, "Test Laptop").await;
        assert!(ask.is_err());
        let desktop = execute_action("desktop_capture", &json!({}), &full, "Test Laptop").await;
        assert!(desktop.is_err());
        let pikfly_denied = execute_action("pikfly", &json!({ "command": "scroll down" }), &full, "Test Laptop").await;
        assert!(pikfly_denied.is_err());
        assert!(pikfly_denied.unwrap_err().contains("allowScreenControl"));

        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn policy_updates_and_folder_grants_are_applied_to_config() {
        let root = temp_dir("pikpam-link-policy");
        let folder = root.join("SharedByPolicy");
        fs::create_dir_all(&folder).unwrap();
        let link = load_from(root.join("local-link-client.json"));
        let cfg = StoredLocalLinkConfig {
            version: 1,
            enabled: true,
            cloud_url: "https://cloud.example.com".to_string(),
            peer_id: "pc-test".to_string(),
            token: "a".repeat(64),
            device_name: "Test Laptop".to_string(),
            policy: default_policy(),
        };
        link.shared.lock().unwrap().config = Some(cfg);

        link.apply_policy_update(&json!({
            "type": "policy_update",
            "patch": { "allowWrites": true, "allowCommands": true },
            "addFolder": folder.to_string_lossy(),
        }));
        let status = link.status();
        assert!(status.policy.allow_writes);
        assert!(status.policy.allow_commands);
        assert_eq!(status.shared_folders.len(), 1);
        assert!(status.shared_folders[0].ends_with("SharedByPolicy"));

        link.remove_folder(&folder.to_string_lossy());
        assert!(link.status().shared_folders.is_empty());
        link.shared.lock().unwrap().config = None;
        let _ = fs::remove_dir_all(&root);
    }

    async fn read_json(
        read: &mut futures_util::stream::SplitStream<
            tokio_tungstenite::WebSocketStream<tokio::net::TcpStream>,
        >,
    ) -> Value {
        loop {
            match read.next().await {
                Some(Ok(Message::Text(text))) => {
                    return serde_json::from_str::<Value>(&text.to_string()).expect("valid json frame");
                }
                Some(Ok(_)) => continue,
                other => panic!("expected text frame, got {other:?}"),
            }
        }
    }

    #[tokio::test]
    async fn native_client_completes_handshake_and_serves_hub_requests() {
        let root = temp_dir("pikpam-link-ws");
        let project = root.join("LaptopApp");
        fs::create_dir_all(project.join("src")).unwrap();
        fs::write(project.join("src").join("index.ts"), "export const answer = 41;\n").unwrap();
        let extra = root.join("ExtraDocs");
        fs::create_dir_all(&extra).unwrap();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let expected_project = project.to_string_lossy().to_string();
        let hub_project = project.clone();

        let hub = tokio::spawn(async move {
            let project = hub_project;
            let (stream, _) = listener.accept().await.unwrap();
            let ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            let (mut write, mut read) = ws.split();

            // 1. hello on connect
            let hello = read_json(&mut read).await;
            assert_eq!(hello["type"], "hello");
            assert_eq!(hello["protocol"], 1);
            assert_eq!(hello["screenControlSupported"], cfg!(target_os = "windows"));
            let shared = hello["sharedFolders"].as_array().cloned().unwrap_or_default();
            assert!(shared.iter().any(|f| f.as_str() == Some(expected_project.as_str())));
            assert_eq!(hello["policy"]["allowReadFiles"], true);

            write
                .send(Message::Text(
                    json!({ "type": "welcome", "protocol": 1, "peerId": "pc-test", "deviceName": "Test Laptop" }).to_string().into(),
                ))
                .await
                .unwrap();

            // 2. ping -> pong followed by hello
            write
                .send(Message::Text(json!({ "type": "ping", "ts": 123 }).to_string().into()))
                .await
                .unwrap();
            let pong = read_json(&mut read).await;
            assert_eq!(pong["type"], "pong");
            assert_eq!(pong["ts"], 123);
            let hello_after_ping = read_json(&mut read).await;
            assert_eq!(hello_after_ping["type"], "hello");

            // 3. policy_update with a new shared folder -> new hello includes it
            write
                .send(Message::Text(
                    json!({ "type": "policy_update", "patch": {}, "addFolder": extra.to_string_lossy() }).to_string().into(),
                ))
                .await
                .unwrap();
            let hello_after_policy = read_json(&mut read).await;
            assert_eq!(hello_after_policy["type"], "hello");
            let shared_after = hello_after_policy["sharedFolders"].as_array().cloned().unwrap_or_default();
            assert!(shared_after.iter().any(|f| f.as_str().map(|s| s.ends_with("ExtraDocs")).unwrap_or(false)));

            // 4. browse_files request returns the real file content
            let file_path = project.join("src").join("index.ts").to_string_lossy().to_string();
            write
                .send(Message::Text(
                    json!({
                        "type": "request",
                        "id": "req-1",
                        "action": "browse_files",
                        "params": { "root": expected_project, "path": file_path, "mode": "read" },
                    })
                    .to_string()
                    .into(),
                ))
                .await
                .unwrap();
            let result = read_json(&mut read).await;
            assert_eq!(result["type"], "result");
            assert_eq!(result["id"], "req-1");
            assert_eq!(result["ok"], true);
            assert_eq!(result["data"]["content"], "export const answer = 41;\n");
            assert_eq!(result["data"]["path"], "src/index.ts");

            // 5. list_files request is answered
            write
                .send(Message::Text(
                    json!({ "type": "request", "id": "req-2", "action": "list_files", "params": { "path": expected_project } })
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            let listed = read_json(&mut read).await;
            assert_eq!(listed["id"], "req-2");
            assert_eq!(listed["ok"], true);
            assert!(listed["output"].as_str().unwrap_or("").contains("src/index.ts"));

            // 6. unknown action reports a clean error instead of crashing the link
            write
                .send(Message::Text(
                    json!({ "type": "request", "id": "req-3", "action": "does_not_exist", "params": {} }).to_string().into(),
                ))
                .await
                .unwrap();
            let failed = read_json(&mut read).await;
            assert_eq!(failed["id"], "req-3");
            assert_eq!(failed["ok"], false);
            assert!(failed["error"].as_str().unwrap_or("").contains("Unsupported local-link action"));

            // 7. WebSocket Ping receives Pong and slow requests do not block concurrent pings
            write
                .send(Message::Text(
                    json!({ "type": "policy_update", "patch": { "allowCommands": true } }).to_string().into(),
                ))
                .await
                .unwrap();
            let _ = read_json(&mut read).await; // hello after policy_update

            let slow_cmd = if cfg!(windows) { "ping -n 3 127.0.0.1 >nul" } else { "sleep 1" };
            write
                .send(Message::Text(
                    json!({
                        "type": "request",
                        "id": "req-slow",
                        "action": "run_command",
                        "params": { "command": slow_cmd, "cwd": expected_project, "timeoutMs": 10_000 },
                    })
                    .to_string()
                    .into(),
                ))
                .await
                .unwrap();
            write.send(Message::Ping(vec![1, 2, 3].into())).await.unwrap();
            write
                .send(Message::Text(json!({ "type": "ping", "ts": 999 }).to_string().into()))
                .await
                .unwrap();

            let mut saw_ws_pong = false;
            let mut saw_json_pong = false;
            let mut saw_slow_result = false;
            while !(saw_ws_pong && saw_json_pong && saw_slow_result) {
                let msg = tokio::time::timeout(Duration::from_secs(10), read.next())
                    .await
                    .expect("timed out waiting for concurrent pong/result")
                    .unwrap()
                    .unwrap();
                match msg {
                    Message::Pong(p) => {
                        assert_eq!(p.as_ref(), &[1, 2, 3]);
                        saw_ws_pong = true;
                    }
                    Message::Text(txt) => {
                        let v: Value = serde_json::from_str(txt.as_ref()).unwrap();
                        if v["type"] == "pong" && v["ts"] == 999 {
                            // Must arrive before or independently of the slow command
                            assert!(!saw_slow_result, "pong was blocked behind slow command");
                            saw_json_pong = true;
                        } else if v["type"] == "result" && v["id"] == "req-slow" {
                            assert_eq!(v["ok"], true);
                            saw_slow_result = true;
                        }
                    }
                    _ => {}
                }
            }
        });

        let link = load_from(root.join("local-link-client.json"));
        let policy = test_policy(&project);
        link.shared.lock().unwrap().config = Some(StoredLocalLinkConfig {
            version: 1,
            enabled: true,
            cloud_url: format!("http://{addr}"),
            peer_id: "pc-test".to_string(),
            token: "b".repeat(64),
            device_name: "Test Laptop".to_string(),
            policy,
        });
        let rx = link.subscribe();
        let client = tokio::spawn(link.clone().run_forever(rx));

        tokio::time::timeout(Duration::from_secs(15), hub)
            .await
            .expect("hub test should finish in time")
            .expect("hub task should not panic");

        client.abort();
        link.shared.lock().unwrap().config = None;
        let _ = fs::remove_dir_all(&root);
    }

    /// End-to-end check of the native client against a live Node `GituServer` hub.
    /// Run by a harness that sets PIKPAM_E2E_CLOUD_URL, PIKPAM_E2E_CODE and
    /// PIKPAM_E2E_PROJECT (see tests/local-pc-projects.test.ts).
    #[tokio::test]
    #[ignore = "requires a live Gitu server; set PIKPAM_E2E_CLOUD_URL, PIKPAM_E2E_CODE and PIKPAM_E2E_PROJECT"]
    async fn native_pair_e2e() {
        let Ok(cloud) = std::env::var("PIKPAM_E2E_CLOUD_URL") else {
            return;
        };
        let code = std::env::var("PIKPAM_E2E_CODE").expect("PIKPAM_E2E_CODE");
        let project = std::env::var("PIKPAM_E2E_PROJECT").expect("PIKPAM_E2E_PROJECT");
        let root = temp_dir("pikpam-link-e2e");
        let link = load_from(root.join("local-link-client.json"));
        let rx = link.subscribe();
        let client = tokio::spawn(link.clone().run_forever(rx));

        link.pair_and_connect(&cloud, &code, "Rust Laptop")
            .await
            .expect("pairing should succeed");
        let http = reqwest::Client::new();

        let mut peer_id = String::new();
        for _ in 0..60 {
            let status: Value = http
                .get(format!("{cloud}/api/local-link/status"))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            if let Some(peer) = status["hub"]["peers"].as_array().and_then(|arr| {
                arr.iter()
                    .find(|p| p["deviceName"] == "Rust Laptop" && p["online"] == true)
            }) {
                peer_id = peer["id"].as_str().unwrap_or("").to_string();
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert!(!peer_id.is_empty(), "cloud hub should show the native laptop peer online");

        let ping: Value = http
            .post(format!("{cloud}/api/local-link/test"))
            .json(&json!({ "peerId": peer_id }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(ping["ok"], true, "ping: {ping}");
        assert!(ping["output"].as_str().unwrap_or("").contains("Rust Laptop"));

        // Register the laptop folder as a project on the cloud server.
        let added: Value = http
            .post(format!("{cloud}/api/projects"))
            .json(&json!({ "path": project, "peerId": peer_id }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(added["localPc"], true, "added: {added}");
        assert_eq!(added["name"], "LaptopApp");
        assert_eq!(added["deviceName"], "Rust Laptop");

        // Browse the laptop folder through the cloud file browser proxy.
        let listing: Value = http
            .get(format!("{cloud}/api/mobile/files"))
            .query(&[("root", project.as_str()), ("path", "")])
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let entries = listing["entries"].as_array().cloned().unwrap_or_default();
        assert!(
            entries.iter().any(|e| e["name"] == "src" && e["directory"] == true),
            "listing: {listing}"
        );

        let file: Value = http
            .get(format!("{cloud}/api/mobile/files"))
            .query(&[("root", project.as_str()), ("path", "src/index.ts")])
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(file["content"], "export const answer = 41;\n", "file: {file}");
        let revision = file["revision"].as_str().unwrap_or("").to_string();

        // Writes are refused until the cloud pushes allowWrites through policy_update.
        let blocked: Value = http
            .put(format!("{cloud}/api/mobile/files"))
            .json(&json!({ "root": project, "path": "src/index.ts", "content": "nope", "revision": revision, "approved": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(
            blocked["error"].as_str().unwrap_or("").contains("allowWrites"),
            "blocked: {blocked}"
        );

        let patch: Value = http
            .patch(format!("{cloud}/api/local-link/peers/{peer_id}/policy"))
            .json(&json!({ "allowWrites": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(patch["ok"], true, "patch: {patch}");
        tokio::time::sleep(Duration::from_millis(250)).await;

        let saved: Value = http
            .put(format!("{cloud}/api/mobile/files"))
            .json(&json!({ "root": project, "path": "src/index.ts", "content": "export const answer = 42;\n", "revision": revision, "approved": true }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(saved["ok"], true, "saved: {saved}");
        let on_disk = std::fs::read_to_string(format!("{project}/src/index.ts"))
            .unwrap_or_else(|e| panic!("reading saved file: {e}"));
        assert_eq!(on_disk, "export const answer = 42;\n");

        client.abort();
        link.disconnect();
        let _ = std::fs::remove_dir_all(&root);
    }
}
