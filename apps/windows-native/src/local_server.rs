//! Installs and runs the Agent Gitu local server on this Windows PC.
//!
//! The release archive (`agent-gitu-<version>-win32-x64.tar.gz`) contains a
//! pinned Node runtime (`runtime/node.exe`) and the built app (`app/` with
//! `dist/cli.js`). This module downloads the latest archive + checksum,
//! verifies it, extracts it under `%LOCALAPPDATA%\Pikpam\local-server`, and
//! starts `serve` on a loopback port so the native app can connect to it.

use crate::storage::app_data_dir;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const PORT_CANDIDATES: [u16; 4] = [8321, 8322, 8323, 8324];
const RELEASES_LATEST_API: &str = "https://api.github.com/repos/cmgzone/agent-gitu/releases/latest";
const RELEASES_LATEST_PAGE: &str = "https://github.com/cmgzone/agent-gitu/releases/latest";
const DOWNLOAD_USER_AGENT: &str = "Pikpam-Windows/0.1";
const HEALTH_WAIT_MS: u64 = 45_000;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Progress snapshot emitted while downloading, verifying, installing, or starting the local server.
#[derive(Debug, Clone, Default)]
pub struct ServerDownloadProgress {
    pub stage: String,
    pub version: Option<String>,
    pub percent: Option<u8>,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub message: String,
}

impl ServerDownloadProgress {
    pub fn is_active(&self) -> bool {
        !matches!(self.stage.as_str(), "ready" | "error")
    }
}

/// Comparison between the currently installed local server and the latest GitHub release.
#[derive(Debug, Clone)]
pub struct LocalServerUpdateInfo {
    pub installed_version: Option<String>,
    pub latest_version: String,
    pub update_available: bool,
    pub archive_size: u64,
    pub release_url: String,
}

pub fn format_bytes(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    let b = bytes as f64;
    if b >= GB {
        format!("{:.2} GB", b / GB)
    } else if b >= 100.0 * MB {
        format!("{:.0} MB", b / MB)
    } else if b >= MB {
        format!("{:.1} MB", b / MB)
    } else if b >= KB {
        format!("{:.0} KB", b / KB)
    } else {
        format!("{bytes} B")
    }
}

pub fn compute_download_percent(received_bytes: u64, total_bytes: u64) -> Option<u8> {
    if total_bytes == 0 {
        return None;
    }
    if received_bytes >= total_bytes {
        Some(100)
    } else {
        Some(((received_bytes.saturating_mul(100)) / total_bytes).min(99) as u8)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedVersion {
    core: Vec<u64>,
    prerelease: Vec<String>,
}

fn parse_version(raw: &str) -> Option<ParsedVersion> {
    let trimmed = raw.trim();
    let without_v = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let without_build = without_v.split('+').next().unwrap_or("");
    let (core_str, pre_str) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (without_build, None),
    };
    if core_str.is_empty() {
        return None;
    }
    let mut core = Vec::new();
    for part in core_str.split('.') {
        if part.is_empty() || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        core.push(part.parse::<u64>().ok()?);
    }
    let prerelease = match pre_str {
        Some(p) if !p.is_empty() => p.split('.').map(String::from).collect(),
        _ => Vec::new(),
    };
    Some(ParsedVersion { core, prerelease })
}

pub fn compare_versions(left: &str, right: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let (Some(a), Some(b)) = (parse_version(left), parse_version(right)) else {
        return Ordering::Equal;
    };
    let core_len = a.core.len().max(b.core.len());
    for i in 0..core_len {
        let av = *a.core.get(i).unwrap_or(&0);
        let bv = *b.core.get(i).unwrap_or(&0);
        match av.cmp(&bv) {
            Ordering::Equal => continue,
            ord => return ord,
        }
    }
    match (a.prerelease.is_empty(), b.prerelease.is_empty()) {
        (true, true) => Ordering::Equal,
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        (false, false) => {
            let pre_len = a.prerelease.len().max(b.prerelease.len());
            for i in 0..pre_len {
                match (a.prerelease.get(i), b.prerelease.get(i)) {
                    (None, Some(_)) => return Ordering::Less,
                    (Some(_), None) => return Ordering::Greater,
                    (Some(ap), Some(bp)) if ap != bp => {
                        let an = ap.parse::<u64>().ok();
                        let bn = bp.parse::<u64>().ok();
                        return match (an, bn) {
                            (Some(x), Some(y)) => x.cmp(&y),
                            (Some(_), None) => Ordering::Less,
                            (None, Some(_)) => Ordering::Greater,
                            (None, None) => ap.cmp(bp),
                        };
                    }
                    _ => continue,
                }
            }
            Ordering::Equal
        }
    }
}

pub fn is_newer_version(candidate: &str, current: &str) -> bool {
    compare_versions(candidate, current) == std::cmp::Ordering::Greater
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServerManifest {
    pub version: String,
    pub label: String,
    pub root_dir: String,
    pub app_dir: String,
    pub node_executable: Option<String>,
    pub installed_at: String,
}

pub fn install_root() -> PathBuf {
    app_data_dir().join("local-server")
}

fn manifest_path() -> PathBuf {
    install_root().join("current.json")
}

fn server_entry(app_dir: &Path) -> Option<PathBuf> {
    let cli = app_dir.join("dist").join("cli.js");
    if cli.is_file() {
        Some(cli)
    } else {
        None
    }
}

/// The server installed by this app, if complete.
pub fn installed_server() -> Option<ServerManifest> {
    let raw = std::fs::read_to_string(manifest_path()).ok()?;
    let manifest: ServerManifest = serde_json::from_str(&raw).ok()?;
    let entry = server_entry(Path::new(&manifest.app_dir))?;
    if !entry.is_file() {
        return None;
    }
    Some(manifest)
}

fn now_unix_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn parse_sha256_text(raw: &str) -> Option<String> {
    let first = raw.trim().split_whitespace().next()?;
    if first.len() == 64 && first.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(first.to_ascii_lowercase())
    } else {
        None
    }
}

#[cfg(windows)]
fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let mut cmd = Command::new("certutil");
    cmd.args([
        "-hashfile",
        &path.to_string_lossy(),
        "SHA256",
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("Could not verify download: {e}"))?;
    if !out.status.success() {
        return Err("Could not verify download checksum.".to_string());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let candidate = line.trim().replace(' ', "");
        if candidate.len() == 64 && candidate.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(candidate.to_ascii_lowercase());
        }
    }
    Err("Could not read the downloaded file checksum.".to_string())
}

#[cfg(not(windows))]
fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let out = Command::new("sha256sum")
        .arg(path)
        .output()
        .map_err(|e| format!("Could not verify download: {e}"))?;
    if !out.status.success() {
        return Err("Could not verify download checksum.".to_string());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    parse_sha256_text(&text).ok_or_else(|| "Could not read the downloaded file checksum.".to_string())
}

#[derive(Debug, Clone)]
struct ReleaseAsset {
    label: String,
    version: String,
    archive_name: String,
    archive_url: String,
    sha_url: String,
    total_bytes: u64,
    release_url: String,
}

async fn resolve_latest_release(client: &reqwest::Client) -> Result<ReleaseAsset, String> {
    let res = client
        .get(RELEASES_LATEST_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;
    if !res.status().is_success() {
        return Err(format!(
            "GitHub Releases responded with HTTP {}.",
            res.status().as_u16()
        ));
    }
    let release: Value = res
        .json()
        .await
        .map_err(|e| format!("Could not read the GitHub release: {e}"))?;
    let release_url = release
        .get("html_url")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(RELEASES_LATEST_PAGE)
        .to_string();
    let assets = release
        .get("assets")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let find_asset =
        |name: &str| -> Option<String> {
            assets.iter().find_map(|asset| {
                let asset_name = asset.get("name").and_then(Value::as_str).unwrap_or("");
                if asset_name == name {
                    asset
                        .get("browser_download_url")
                        .and_then(Value::as_str)
                        .map(String::from)
                } else {
                    None
                }
            })
        };
    let archive_obj = assets
        .iter()
        .find(|asset| {
            let name = asset.get("name").and_then(Value::as_str).unwrap_or("");
            name.starts_with("agent-gitu-") && name.ends_with("-win32-x64.tar.gz")
        })
        .ok_or_else(|| {
            "The latest GitHub release does not contain a Windows local server archive."
                .to_string()
        })?;
    let archive_name = archive_obj
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let total_bytes = archive_obj.get("size").and_then(Value::as_u64).unwrap_or(0);
    let archive_url = find_asset(&archive_name)
        .ok_or_else(|| "The latest GitHub release is missing its download URL.".to_string())?;
    let sha_url = find_asset(&format!("{archive_name}.sha256"))
        .unwrap_or_else(|| format!("{archive_url}.sha256"));
    let label = archive_name
        .strip_suffix(".tar.gz")
        .unwrap_or(&archive_name)
        .to_string();
    let version = label
        .strip_prefix("agent-gitu-")
        .and_then(|rest| rest.strip_suffix("-win32-x64"))
        .unwrap_or("latest")
        .to_string();
    Ok(ReleaseAsset {
        label,
        version,
        archive_name,
        archive_url,
        sha_url,
        total_bytes,
        release_url,
    })
}

fn build_download_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(DOWNLOAD_USER_AGENT)
        .timeout(Duration::from_secs(900))
        .build()
        .map_err(|e| format!("Could not prepare the download: {e}"))
}

/// Check GitHub Releases to see if a newer Windows local server archive is available.
pub async fn check_for_update() -> Result<LocalServerUpdateInfo, String> {
    let client = reqwest::Client::builder()
        .user_agent(DOWNLOAD_USER_AGENT)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Could not check for updates: {e}"))?;
    let asset = resolve_latest_release(&client).await?;
    let installed_version = installed_server().map(|m| m.version);
    let update_available = match installed_version.as_deref() {
        Some(current) => is_newer_version(&asset.version, current),
        None => true,
    };
    Ok(LocalServerUpdateInfo {
        installed_version,
        latest_version: asset.version,
        update_available,
        archive_size: asset.total_bytes,
        release_url: asset.release_url,
    })
}

async fn download_and_verify_release<F: FnMut(ServerDownloadProgress)>(
    client: &reqwest::Client,
    asset: &ReleaseAsset,
    on_progress: &mut F,
) -> Result<(PathBuf, String), String> {
    on_progress(ServerDownloadProgress {
        stage: "checksum".into(),
        version: Some(asset.version.clone()),
        percent: Some(0),
        received_bytes: 0,
        total_bytes: asset.total_bytes,
        message: format!("Fetching checksum for v{}…", asset.version),
    });

    let sha_res = client
        .get(&asset.sha_url)
        .send()
        .await
        .map_err(|e| format!("Could not fetch the server checksum: {e}"))?;
    if !sha_res.status().is_success() {
        return Err(format!(
            "Could not fetch the server checksum (HTTP {}).",
            sha_res.status().as_u16()
        ));
    }
    let sha_text = sha_res.text().await.unwrap_or_default();
    let expected_sha = parse_sha256_text(&sha_text)
        .ok_or_else(|| "Invalid server checksum file received from release.".to_string())?;

    let root = install_root();
    let archives_dir = root.join("archives");
    std::fs::create_dir_all(&archives_dir)
        .map_err(|e| format!("Could not prepare the install folder: {e}"))?;
    let archive_path = archives_dir.join(&asset.archive_name);

    // Reuse a previously downloaded archive when it already matches the release.
    let already_verified = archive_path.is_file()
        && sha256_file_hex(&archive_path)
            .map(|hash| hash == expected_sha)
            .unwrap_or(false);
    if already_verified {
        let size = std::fs::metadata(&archive_path).map(|m| m.len()).unwrap_or(asset.total_bytes);
        on_progress(ServerDownloadProgress {
            stage: "downloading".into(),
            version: Some(asset.version.clone()),
            percent: Some(100),
            received_bytes: size,
            total_bytes: size,
            message: format!("Using cached local server v{}… 100%", asset.version),
        });
    } else {
        let mut download = client
            .get(&asset.archive_url)
            .send()
            .await
            .map_err(|e| format!("Server download failed: {e}"))?;
        if !download.status().is_success() {
            return Err(format!(
                "Server download failed (HTTP {}).",
                download.status().as_u16()
            ));
        }
        let total_bytes = download
            .content_length()
            .filter(|&n| n > 0)
            .unwrap_or(asset.total_bytes);
        let mut file = std::fs::File::create(&archive_path)
            .map_err(|e| format!("Could not save the server archive: {e}"))?;
        let mut received_bytes: u64 = 0;
        let mut last_percent: Option<u8> = None;
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        on_progress(ServerDownloadProgress {
            stage: "downloading".into(),
            version: Some(asset.version.clone()),
            percent: compute_download_percent(0, total_bytes),
            received_bytes: 0,
            total_bytes,
            message: if total_bytes > 0 {
                format!("Downloading local server v{}… 0%", asset.version)
            } else {
                format!("Downloading local server v{}…", asset.version)
            },
        });

        loop {
            let chunk = download
                .chunk()
                .await
                .map_err(|e| format!("Server download interrupted: {e}"))?;
            let Some(chunk) = chunk else {
                break;
            };
            std::io::Write::write_all(&mut file, &chunk)
                .map_err(|e| format!("Could not save the server archive: {e}"))?;
            received_bytes = received_bytes.saturating_add(chunk.len() as u64);
            let percent = compute_download_percent(received_bytes, total_bytes);
            if percent != last_percent || last_emit.elapsed() >= Duration::from_millis(120) {
                last_percent = percent;
                last_emit = Instant::now();
                let message = match percent {
                    Some(pct) => format!(
                        "Downloading local server v{}… {pct}% ({} / {})",
                        asset.version,
                        format_bytes(received_bytes),
                        format_bytes(total_bytes)
                    ),
                    None => format!(
                        "Downloading local server v{}… {}",
                        asset.version,
                        format_bytes(received_bytes)
                    ),
                };
                on_progress(ServerDownloadProgress {
                    stage: "downloading".into(),
                    version: Some(asset.version.clone()),
                    percent,
                    received_bytes,
                    total_bytes,
                    message,
                });
            }
        }
        std::io::Write::flush(&mut file)
            .map_err(|e| format!("Could not save the server archive: {e}"))?;
    }

    on_progress(ServerDownloadProgress {
        stage: "verifying".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Verifying local server v{} checksum…", asset.version),
    });

    let actual_sha = sha256_file_hex(&archive_path)?;
    if actual_sha != expected_sha {
        let _ = std::fs::remove_file(&archive_path);
        return Err(
            "Local server checksum mismatch. Download aborted for your safety.".to_string(),
        );
    }

    Ok((archive_path, expected_sha))
}

#[cfg(windows)]
async fn stop_managed_server_processes() {
    let root = install_root().to_string_lossy().to_ascii_lowercase();
    if root.is_empty() {
        return;
    }
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$root = $env:GITU_LOCAL_SERVER_ROOT; if (-not $root) { exit 0 }; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { ($_.ExecutablePath -and $_.ExecutablePath.ToLowerInvariant().Contains($root)) -or ($_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($root)) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    ])
    .env("GITU_LOCAL_SERVER_ROOT", root)
    .stdout(Stdio::null())
    .stderr(Stdio::null());
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd.status();
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if running_local_server_url().await.is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

#[cfg(not(windows))]
async fn stop_managed_server_processes() {}

fn extract_and_write_manifest(asset: &ReleaseAsset, archive_path: &Path) -> Result<ServerManifest, String> {
    let root = install_root();
    let staging = root.join(format!(
        ".staging-{}-{}",
        std::process::id(),
        now_unix_millis()
    ));
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging)
        .map_err(|e| format!("Could not prepare the install folder: {e}"))?;

    let mut tar = Command::new("tar");
    tar.args([
        "-xzf",
        &archive_path.to_string_lossy(),
        "-C",
        &staging.to_string_lossy(),
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        tar.creation_flags(CREATE_NO_WINDOW);
    }
    let tar_out = tar
        .output()
        .map_err(|e| format!("Could not extract local server archive: {e}"))?;
    if !tar_out.status.success() {
        let _ = std::fs::remove_dir_all(&staging);
        let detail = String::from_utf8_lossy(&tar_out.stderr).trim().to_string();
        return Err(format!(
            "Could not extract local server archive: {}",
            if detail.is_empty() {
                "tar failed".to_string()
            } else {
                detail
            }
        ));
    }

    let extracted_root = staging.join(&asset.label);
    let extracted_app = extracted_root.join("app");
    if server_entry(&extracted_app).is_none() {
        let _ = std::fs::remove_dir_all(&staging);
        return Err("Downloaded local server archive is missing dist/cli.js.".to_string());
    }

    let final_root = root.join(&asset.label);
    if final_root.exists() {
        let _ = std::fs::remove_dir_all(&final_root);
    }
    std::fs::rename(&extracted_root, &final_root)
        .map_err(|e| format!("Could not install the local server: {e}"))?;
    let _ = std::fs::remove_dir_all(&staging);

    let final_app = final_root.join("app");
    let node_candidate = if cfg!(windows) {
        final_root.join("runtime").join("node.exe")
    } else {
        final_root.join("runtime").join("bin").join("node")
    };
    let manifest = ServerManifest {
        version: asset.version.clone(),
        label: asset.label.clone(),
        root_dir: final_root.to_string_lossy().to_string(),
        app_dir: final_app.to_string_lossy().to_string(),
        node_executable: if node_candidate.is_file() {
            Some(node_candidate.to_string_lossy().to_string())
        } else {
            None
        },
        installed_at: chrono::Utc::now().to_rfc3339(),
    };
    let data = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    let tmp = manifest_path().with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, &data).map_err(|e| format!("Could not save the server manifest: {e}"))?;
    std::fs::rename(&tmp, manifest_path())
        .map_err(|e| format!("Could not save the server manifest: {e}"))?;
    let _ = std::fs::remove_file(archive_path);

    Ok(manifest)
}

/// Download, verify and install the latest Windows local server archive while reporting progress.
pub async fn install_latest_with_progress<F: FnMut(ServerDownloadProgress)>(
    mut on_progress: F,
) -> Result<ServerManifest, String> {
    let client = build_download_client()?;
    on_progress(ServerDownloadProgress {
        stage: "checking".into(),
        version: None,
        percent: None,
        received_bytes: 0,
        total_bytes: 0,
        message: "Checking latest local server release…".into(),
    });
    let asset = resolve_latest_release(&client).await?;
    let (archive_path, _) = download_and_verify_release(&client, &asset, &mut on_progress).await?;
    on_progress(ServerDownloadProgress {
        stage: "extracting".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Installing local server v{}…", asset.version),
    });
    extract_and_write_manifest(&asset, &archive_path)
}

/// Download, verify and install the latest Windows local server archive.
#[allow(dead_code)]
pub async fn install_latest() -> Result<ServerManifest, String> {
    install_latest_with_progress(|_| {}).await
}

/// True when a Gitu server answers the public liveness probe on this port.
pub async fn gitu_health_ok(port: u16) -> bool {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(1_500))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    match client
        .get(format!("http://127.0.0.1:{port}/healthz"))
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => res
            .json::<Value>()
            .await
            .map(|value| value.get("status").and_then(Value::as_str) == Some("ok"))
            .unwrap_or(false),
        _ => false,
    }
}

fn spawn_server(manifest: &ServerManifest, port: u16) -> Result<std::process::Child, String> {
    let app_dir = PathBuf::from(&manifest.app_dir);
    let entry = server_entry(&app_dir)
        .ok_or_else(|| "The installed local server is incomplete. Press Install to reinstall.".to_string())?;
    let node = manifest
        .node_executable
        .as_ref()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from("node"));
    let root = install_root();
    let _ = std::fs::create_dir_all(&root);
    let log_path = root.join("local-server.log");
    let log = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .ok();
    let stdout = log
        .as_ref()
        .and_then(|f| f.try_clone().ok())
        .map(Stdio::from)
        .unwrap_or_else(Stdio::null);
    let stderr = log
        .as_ref()
        .and_then(|f| f.try_clone().ok())
        .map(Stdio::from)
        .unwrap_or_else(Stdio::null);

    let mut cmd = Command::new(&node);
    cmd.arg(&entry)
        .arg("serve")
        .arg("--port")
        .arg(port.to_string())
        .current_dir(dirs::home_dir().unwrap_or_else(app_data_dir))
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map_err(|e| format!("Could not start the local server: {e}"))
}

fn read_log_tail() -> String {
    let path = install_root().join("local-server.log");
    let raw = std::fs::read_to_string(path).unwrap_or_default();
    let tail: String = raw.chars().rev().take(600).collect::<String>().chars().rev().collect();
    tail.trim().to_string()
}

/// True for URLs that point at this computer's loopback interface.
pub fn is_loopback_url(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw.trim()) else {
        return false;
    };
    matches!(
        parsed.host_str().map(|h| h.to_ascii_lowercase()).as_deref(),
        Some("127.0.0.1") | Some("localhost") | Some("::1") | Some("[::1]")
    )
}

/// If a Gitu server is already answering on a loopback candidate port, return its URL.
pub async fn running_local_server_url() -> Option<String> {
    for port in PORT_CANDIDATES {
        if gitu_health_ok(port).await {
            return Some(format!("http://127.0.0.1:{port}"));
        }
    }
    None
}

async fn start_server_with_manifest(manifest: &ServerManifest) -> Result<String, String> {
    let mut last_error = String::new();
    for port in PORT_CANDIDATES {
        if gitu_health_ok(port).await {
            return Ok(format!("http://127.0.0.1:{port}"));
        }
        let mut child = match spawn_server(manifest, port) {
            Ok(child) => child,
            Err(err) => {
                last_error = err;
                continue;
            }
        };
        let started = Instant::now();
        loop {
            if gitu_health_ok(port).await {
                return Ok(format!("http://127.0.0.1:{port}"));
            }
            if let Ok(Some(status)) = child.try_wait() {
                last_error = format!(
                    "Local server exited before it could start ({status}). {}",
                    read_log_tail()
                );
                break;
            }
            if started.elapsed() > Duration::from_millis(HEALTH_WAIT_MS) {
                let _ = child.kill();
                last_error = format!("Local server did not respond on port {port} in time.");
                break;
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }
    Err(if last_error.is_empty() {
        "Could not start the local server.".to_string()
    } else {
        last_error
    })
}

/// Start the already-installed local server if needed (never downloads).
pub async fn start_installed_local_server() -> Result<String, String> {
    if let Some(url) = running_local_server_url().await {
        return Ok(url);
    }
    let manifest = installed_server().ok_or_else(|| {
        "The local server is not installed yet. Press Install & run local server to install it."
            .to_string()
    })?;
    start_server_with_manifest(&manifest).await
}

/// Ensure a local Gitu server is installed (optionally updating to the latest release) and running.
pub async fn ensure_or_update_local_server<F: FnMut(ServerDownloadProgress)>(
    check_for_updates: bool,
    mut on_progress: F,
) -> Result<String, String> {
    if !check_for_updates {
        if let Some(url) = running_local_server_url().await {
            return Ok(url);
        }
        let manifest = match installed_server() {
            Some(manifest) => manifest,
            None => install_latest_with_progress(&mut on_progress).await?,
        };
        on_progress(ServerDownloadProgress {
            stage: "starting".into(),
            version: Some(manifest.version.clone()),
            percent: Some(100),
            received_bytes: 0,
            total_bytes: 0,
            message: format!("Starting local server v{}…", manifest.version),
        });
        let url = start_server_with_manifest(&manifest).await?;
        on_progress(ServerDownloadProgress {
            stage: "ready".into(),
            version: Some(manifest.version.clone()),
            percent: Some(100),
            received_bytes: 0,
            total_bytes: 0,
            message: format!("Local server v{} is ready.", manifest.version),
        });
        return Ok(url);
    }

    on_progress(ServerDownloadProgress {
        stage: "checking".into(),
        version: None,
        percent: None,
        received_bytes: 0,
        total_bytes: 0,
        message: "Checking latest local server release…".into(),
    });
    let client = build_download_client()?;
    let asset = resolve_latest_release(&client).await?;

    if let Some(current) = installed_server() {
        if !is_newer_version(&asset.version, &current.version) {
            on_progress(ServerDownloadProgress {
                stage: "starting".into(),
                version: Some(current.version.clone()),
                percent: Some(100),
                received_bytes: 0,
                total_bytes: 0,
                message: format!("Local server v{} is up to date. Starting…", current.version),
            });
            let url = start_server_with_manifest(&current).await?;
            on_progress(ServerDownloadProgress {
                stage: "ready".into(),
                version: Some(current.version.clone()),
                percent: Some(100),
                received_bytes: 0,
                total_bytes: 0,
                message: format!("Local server v{} is ready.", current.version),
            });
            return Ok(url);
        }
    }

    let (archive_path, _) = download_and_verify_release(&client, &asset, &mut on_progress).await?;
    on_progress(ServerDownloadProgress {
        stage: "stopping".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: "Stopping previous local server…".into(),
    });
    stop_managed_server_processes().await;

    on_progress(ServerDownloadProgress {
        stage: "extracting".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Installing local server v{}…", asset.version),
    });
    let manifest = extract_and_write_manifest(&asset, &archive_path)?;

    on_progress(ServerDownloadProgress {
        stage: "starting".into(),
        version: Some(manifest.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Starting local server v{}…", manifest.version),
    });
    let url = start_server_with_manifest(&manifest).await?;
    on_progress(ServerDownloadProgress {
        stage: "ready".into(),
        version: Some(manifest.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Local server v{} is ready.", manifest.version),
    });
    Ok(url)
}

/// Ensure a local Gitu server is installed and running; returns its base URL.
#[allow(dead_code)]
pub async fn ensure_local_server() -> Result<String, String> {
    ensure_or_update_local_server(false, |_| {}).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_checksum_and_release_labels() {
        assert_eq!(
            parse_sha256_text("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789  agent-gitu-0.4.22-win32-x64.tar.gz\n"),
            Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789".to_string())
        );
        assert_eq!(parse_sha256_text("not-a-checksum"), None);
    }

    #[test]
    fn compares_versions_and_download_percent() {
        assert!(is_newer_version("0.4.23", "0.4.22"));
        assert!(is_newer_version("v0.5.0", "0.4.99"));
        assert!(!is_newer_version("0.4.22", "0.4.22"));
        assert!(!is_newer_version("0.4.21", "0.4.22"));
        assert!(is_newer_version("1.0.0", "1.0.0-beta.2"));
        assert_eq!(compute_download_percent(0, 0), None);
        assert_eq!(compute_download_percent(0, 200), Some(0));
        assert_eq!(compute_download_percent(50, 200), Some(25));
        assert_eq!(compute_download_percent(199, 200), Some(99));
        assert_eq!(compute_download_percent(200, 200), Some(100));
        assert_eq!(format_bytes(512), "512 B");
        assert_eq!(format_bytes(2048), "2 KB");
        assert_eq!(format_bytes(12 * 1024 * 1024 + 512 * 1024), "12.5 MB");
        assert_eq!(format_bytes(212 * 1024 * 1024), "212 MB");
    }

    #[test]
    fn detects_loopback_urls() {
        assert!(is_loopback_url("http://127.0.0.1:8321"));
        assert!(is_loopback_url("http://localhost:8321/"));
        assert!(is_loopback_url("http://[::1]:8321"));
        assert!(!is_loopback_url("https://gitu-charles-71e9-fb8a5470.pikpam.com"));
        assert!(!is_loopback_url("not a url"));
    }

    #[tokio::test]
    #[ignore = "downloads the release archive from GitHub, installs it and starts the local server"]
    async fn installs_and_starts_local_server_e2e() {
        let url = ensure_local_server().await.expect("local server should install and start");
        assert!(url.starts_with("http://127.0.0.1:"), "unexpected url {url}");
        let res = reqwest::get(format!("{url}/healthz"))
            .await
            .expect("health request should succeed");
        assert!(res.status().is_success());
        let body: Value = res.json().await.expect("health JSON");
        assert_eq!(body["status"], "ok");
    }
}