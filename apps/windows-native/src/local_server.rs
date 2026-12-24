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
const DOWNLOAD_USER_AGENT: &str = "Pikpam-Windows/0.1";
const HEALTH_WAIT_MS: u64 = 45_000;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
    let archive_name = assets
        .iter()
        .filter_map(|asset| asset.get("name").and_then(Value::as_str))
        .find(|name| name.starts_with("agent-gitu-") && name.ends_with("-win32-x64.tar.gz"))
        .map(String::from)
        .ok_or_else(|| {
            "The latest GitHub release does not contain a Windows local server archive."
                .to_string()
        })?;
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
    })
}

/// Download, verify and install the latest Windows local server archive.
pub async fn install_latest() -> Result<ServerManifest, String> {
    let client = reqwest::Client::builder()
        .user_agent(DOWNLOAD_USER_AGENT)
        .timeout(Duration::from_secs(900))
        .build()
        .map_err(|e| format!("Could not prepare the download: {e}"))?;
    let asset = resolve_latest_release(&client).await?;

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
    if !already_verified {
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
        let mut file = std::fs::File::create(&archive_path)
            .map_err(|e| format!("Could not save the server archive: {e}"))?;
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
        }
        std::io::Write::flush(&mut file)
            .map_err(|e| format!("Could not save the server archive: {e}"))?;
    }

    let actual_sha = sha256_file_hex(&archive_path)?;
    if actual_sha != expected_sha {
        let _ = std::fs::remove_file(&archive_path);
        return Err(
            "Local server checksum mismatch. Download aborted for your safety.".to_string(),
        );
    }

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
    let _ = std::fs::remove_file(&archive_path);

    Ok(manifest)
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

/// Ensure a local Gitu server is installed and running; returns its base URL.
pub async fn ensure_local_server() -> Result<String, String> {
    // Reuse a server that is already running on a loopback candidate port.
    if let Some(url) = running_local_server_url().await {
        return Ok(url);
    }

    let manifest = match installed_server() {
        Some(manifest) => manifest,
        None => install_latest().await?,
    };
    start_server_with_manifest(&manifest).await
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