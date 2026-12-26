//! Installs and runs the Agent Gitu local server on this Windows PC.
//!
//! The release archive (`agent-gitu-<version>-win32-x64.tar.gz`) contains a
//! pinned Node runtime (`runtime/node.exe`) and the built app (`app/` with
//! `dist/cli.js`). This module downloads the latest archive + checksum,
//! verifies it, extracts it under `%LOCALAPPDATA%\Pikpam\local-server`, and
//! starts `serve` on a loopback port so the native app can connect to it.

use crate::storage::app_data_dir;
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

const PORT_CANDIDATES: [u16; 4] = [8321, 8322, 8323, 8324];
const TCP_PROBE_TIMEOUT_MS: u64 = 160;
const HEALTH_POLL_INTERVAL_MS: u64 = 120;
const RELEASES_LATEST_API: &str = "https://api.github.com/repos/cmgzone/agent-gitu/releases/latest";
const RELEASES_LATEST_PAGE: &str = "https://github.com/cmgzone/agent-gitu/releases/latest";
const DOWNLOAD_USER_AGENT: &str = concat!("Pikpam-Desktop/", env!("CARGO_PKG_VERSION"));
const HEALTH_WAIT_MS: u64 = 45_000;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
const LOCAL_SERVER_ARCHIVE_SUFFIX: &str = "-win32-x64.tar.gz";
#[cfg(target_os = "linux")]
const LOCAL_SERVER_ARCHIVE_SUFFIX: &str = "-linux-x64.tar.gz";
#[cfg(not(any(windows, target_os = "linux")))]
const LOCAL_SERVER_ARCHIVE_SUFFIX: &str = "-darwin-x64.tar.gz";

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
    let bundled = app_dir.join("dist").join("bundle").join("cli.js");
    if bundled.is_file() {
        return Some(bundled);
    }
    let cli = app_dir.join("dist").join("cli.js");
    if cli.is_file() {
        Some(cli)
    } else {
        None
    }
}

fn bundled_server_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    Some(dir.join("local-server"))
}

fn manifest_from_server_dir(root_dir: &Path) -> Option<ServerManifest> {
    let app_dir = root_dir.join("app");
    server_entry(&app_dir)?;
    let node_candidate = if cfg!(windows) {
        root_dir.join("runtime").join("node.exe")
    } else {
        root_dir.join("runtime").join("bin").join("node")
    };
    let release_meta = std::fs::read_to_string(root_dir.join("release.json"))
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok());
    let version = release_meta
        .as_ref()
        .and_then(|v| v.get("version").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| {
            std::fs::read_to_string(app_dir.join("package.json"))
                .ok()
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .and_then(|v| v.get("version").and_then(Value::as_str).map(String::from))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| "0.0.0".to_string());
    let label = root_dir
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("bundled-local-server")
        .to_string();
    Some(ServerManifest {
        version,
        label,
        root_dir: root_dir.to_string_lossy().to_string(),
        app_dir: app_dir.to_string_lossy().to_string(),
        node_executable: if node_candidate.is_file() {
            Some(node_candidate.to_string_lossy().to_string())
        } else {
            None
        },
        installed_at: String::new(),
    })
}

/// Discovers a side-by-side bundled local server placed beside `pikpam.exe`
/// (either `<exe_dir>/local-server/app/dist/...` or `<exe_dir>/local-server/agent-gitu-*/app/dist/...`).
pub fn bundled_server_in_dir(base_dir: &Path) -> Option<ServerManifest> {
    if !base_dir.is_dir() {
        return None;
    }
    if let Some(direct) = manifest_from_server_dir(base_dir) {
        return Some(direct);
    }
    let mut best: Option<ServerManifest> = None;
    if let Ok(entries) = std::fs::read_dir(base_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            if let Some(candidate) = manifest_from_server_dir(&path) {
                best = pick_newer_manifest(best, Some(candidate));
            }
        }
    }
    best
}

/// Side-by-side local server bundled next to the executable, if present.
pub fn bundled_server() -> Option<ServerManifest> {
    let root = bundled_server_root()?;
    bundled_server_in_dir(&root)
}

/// Previously downloaded local server under `%LOCALAPPDATA%\Pikpam\local-server`.
fn downloaded_server() -> Option<ServerManifest> {
    let raw = std::fs::read_to_string(manifest_path()).ok()?;
    let manifest: ServerManifest = serde_json::from_str(&raw).ok()?;
    let entry = server_entry(Path::new(&manifest.app_dir))?;
    if !entry.is_file() {
        return None;
    }
    Some(manifest)
}

fn entry_mtime(manifest: &ServerManifest) -> Option<std::time::SystemTime> {
    let entry = server_entry(Path::new(&manifest.app_dir))?;
    std::fs::metadata(entry).ok()?.modified().ok()
}

pub fn pick_newer_manifest(
    downloaded: Option<ServerManifest>,
    bundled: Option<ServerManifest>,
) -> Option<ServerManifest> {
    match (downloaded, bundled) {
        (Some(dl), Some(bn)) => {
            match compare_versions(&bn.version, &dl.version) {
                std::cmp::Ordering::Greater => Some(bn),
                std::cmp::Ordering::Less => Some(dl),
                std::cmp::Ordering::Equal => {
                    match (entry_mtime(&bn), entry_mtime(&dl)) {
                        (Some(bt), Some(dt)) if bt > dt => Some(bn),
                        _ => Some(dl),
                    }
                }
            }
        }
        (Some(dl), None) => Some(dl),
        (None, Some(bn)) => Some(bn),
        (None, None) => None,
    }
}

/// The best available local server on this PC (preferring whichever of the
/// downloaded install or the side-by-side bundled server is newer).
pub fn installed_server() -> Option<ServerManifest> {
    pick_newer_manifest(downloaded_server(), bundled_server())
}

fn now_unix_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

pub(crate) fn parse_sha256_text(raw: &str) -> Option<String> {
    let first = raw.trim().split_whitespace().next()?;
    if first.len() == 64 && first.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(first.to_ascii_lowercase())
    } else {
        None
    }
}

#[cfg(windows)]
pub(crate) fn sha256_file_hex(path: &Path) -> Result<String, String> {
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
pub(crate) fn sha256_file_hex(path: &Path) -> Result<String, String> {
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
            name.starts_with("agent-gitu-") && name.ends_with(LOCAL_SERVER_ARCHIVE_SUFFIX)
        })
        .ok_or_else(|| {
            format!("The latest GitHub release does not contain a local server archive (*{LOCAL_SERVER_ARCHIVE_SUFFIX}).")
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
    let suffix_no_ext = LOCAL_SERVER_ARCHIVE_SUFFIX.strip_suffix(".tar.gz").unwrap_or("");
    let version = label
        .strip_prefix("agent-gitu-")
        .and_then(|rest| rest.strip_suffix(suffix_no_ext))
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
    let running_version = running_local_server_info().await.and_then(|(_, ver)| ver);
    let effective_version = match (installed_version.as_deref(), running_version.as_deref()) {
        (Some(inst), Some(run)) if is_newer_version(inst, run) => Some(run.to_string()),
        (Some(inst), _) => Some(inst.to_string()),
        (None, Some(run)) => Some(run.to_string()),
        (None, None) => None,
    };
    let update_available = match effective_version.as_deref() {
        Some(current) => is_newer_version(&asset.version, current),
        None => true,
    };
    Ok(LocalServerUpdateInfo {
        installed_version: effective_version,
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
    let verify_path = if already_verified {
        let size = std::fs::metadata(&archive_path).map(|m| m.len()).unwrap_or(asset.total_bytes);
        on_progress(ServerDownloadProgress {
            stage: "downloading".into(),
            version: Some(asset.version.clone()),
            percent: Some(100),
            received_bytes: size,
            total_bytes: size,
            message: format!("Using cached local server v{}… 100%", asset.version),
        });
        archive_path.clone()
    } else {
        let _ = std::fs::remove_file(&archive_path);
        let part_path = archives_dir.join(format!(
            "{}.{}.part",
            asset.archive_name,
            std::process::id()
        ));
        let _ = std::fs::remove_file(&part_path);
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
        let mut file = std::fs::File::create(&part_path)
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
            let chunk = match download.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(e) => {
                    drop(file);
                    let _ = std::fs::remove_file(&part_path);
                    return Err(format!("Server download interrupted: {e}"));
                }
            };
            if let Err(e) = std::io::Write::write_all(&mut file, &chunk) {
                drop(file);
                let _ = std::fs::remove_file(&part_path);
                return Err(format!("Could not save the server archive: {e}"));
            }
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
        if let Err(e) = std::io::Write::flush(&mut file) {
            drop(file);
            let _ = std::fs::remove_file(&part_path);
            return Err(format!("Could not save the server archive: {e}"));
        }
        part_path
    };

    on_progress(ServerDownloadProgress {
        stage: "verifying".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: asset.total_bytes,
        total_bytes: asset.total_bytes,
        message: format!("Verifying local server v{} checksum…", asset.version),
    });

    let actual_sha = match sha256_file_hex(&verify_path) {
        Ok(hash) => hash,
        Err(e) => {
            let _ = std::fs::remove_file(&verify_path);
            return Err(e);
        }
    };
    if actual_sha != expected_sha {
        let _ = std::fs::remove_file(&verify_path);
        return Err(
            "Local server checksum mismatch. Download aborted for your safety.".to_string(),
        );
    }
    if verify_path != archive_path {
        let _ = std::fs::remove_file(&archive_path);
        std::fs::rename(&verify_path, &archive_path)
            .map_err(|e| format!("Could not finalize the server archive: {e}"))?;
    }

    Ok((archive_path, expected_sha))
}

#[cfg(windows)]
pub async fn stop_managed_server_processes() {
    let root = install_root().to_string_lossy().to_ascii_lowercase();
    let bundled = bundled_server_root()
        .map(|p| p.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if root.is_empty() && bundled.is_empty() {
        return;
    }
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$roots = @($env:GITU_LOCAL_SERVER_ROOT, $env:GITU_BUNDLED_SERVER_ROOT) | Where-Object { $_ }; if (-not $roots.Count) { exit 0 }; Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $exe = if ($_.ExecutablePath) { $_.ExecutablePath.ToLowerInvariant() } else { '' }; $cl = if ($_.CommandLine) { $_.CommandLine.ToLowerInvariant() } else { '' }; $matched = $false; foreach ($r in $roots) { if ($exe.Contains($r) -or $cl.Contains($r)) { $matched = $true; break } }; $matched } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
    ])
    .env("GITU_LOCAL_SERVER_ROOT", root)
    .env("GITU_BUNDLED_SERVER_ROOT", bundled)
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
pub async fn stop_managed_server_processes() {
    let mut roots = Vec::new();
    let r1 = install_root().to_string_lossy().to_string();
    if !r1.is_empty() {
        roots.push(r1);
    }
    if let Some(b) = bundled_server_root() {
        let r2 = b.to_string_lossy().to_string();
        if !r2.is_empty() {
            roots.push(r2);
        }
    }
    if roots.is_empty() {
        return;
    }
    let my_pid = std::process::id();
    if let Ok(entries) = std::fs::read_dir("/proc") {
        for entry in entries.flatten() {
            let pid_str = entry.file_name();
            let Some(pid) = pid_str.to_str().and_then(|s| s.parse::<u32>().ok()) else {
                continue;
            };
            if pid == my_pid {
                continue;
            }
            let Ok(raw) = std::fs::read(entry.path().join("cmdline")) else {
                continue;
            };
            let cmdline = String::from_utf8_lossy(&raw).replace('\0', " ");
            if cmdline.contains("node") && roots.iter().any(|r| cmdline.contains(r.as_str())) {
                let _ = Command::new("kill")
                    .args(["-TERM", &pid.to_string()])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status();
            }
        }
    }
    let deadline = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline {
        if running_local_server_url().await.is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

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

fn loopback_health_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_millis(250))
            .timeout(Duration::from_millis(900))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

async fn fast_tcp_open(port: u16) -> bool {
    tokio::time::timeout(
        Duration::from_millis(TCP_PROBE_TIMEOUT_MS),
        tokio::net::TcpStream::connect(("127.0.0.1", port)),
    )
    .await
    .map(|res| res.is_ok())
    .unwrap_or(false)
}

/// Probes `/healthz` on a loopback port.
/// Returns `None` if no Gitu server answered `{"status":"ok"}`.
/// Returns `Some((version_opt, uptime_secs_opt))` when healthy.
async fn gitu_health_details(port: u16) -> Option<(Option<String>, Option<f64>)> {
    if !fast_tcp_open(port).await {
        return None;
    }
    match loopback_health_client()
        .get(format!("http://127.0.0.1:{port}/healthz"))
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => {
            let version = res
                .headers()
                .get("x-agent-gitu-version")
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
            let value = res.json::<Value>().await.ok()?;
            let ok = value.get("status").and_then(Value::as_str) == Some("ok");
            let uptime = value.get("uptime").and_then(Value::as_f64);
            if ok { Some((version, uptime)) } else { None }
        }
        _ => None,
    }
}

/// Probes `/healthz` on a loopback port.
/// Returns `None` if no Gitu server answered `{"status":"ok"}`.
/// Returns `Some(version_opt)` when healthy, with `version_opt` extracted from
/// the `X-Agent-Gitu-Version` header (`None` for legacy servers <= 0.4.23).
pub async fn gitu_health_version(port: u16) -> Option<Option<String>> {
    gitu_health_details(port).await.map(|(ver, _)| ver)
}

/// True when the installed `cli.js` was modified strictly after the running
/// local server started (based on `/healthz` `uptime`), meaning a same-version
/// patch or rebuild was installed and the old background Node process is stale.
pub fn running_server_older_than_entry(
    manifest: &ServerManifest,
    uptime_secs: Option<f64>,
) -> bool {
    let Some(uptime) = uptime_secs.filter(|u| u.is_finite() && *u > 15.0) else {
        return false;
    };
    let Some(mtime) = entry_mtime(manifest) else {
        return false;
    };
    let Ok(entry_age) = std::time::SystemTime::now().duration_since(mtime) else {
        return false;
    };
    // Add a 10-second safety margin to avoid clock/fs-timestamp jitter.
    uptime > entry_age.as_secs_f64() + 10.0
}

/// True when a Gitu server answers the public liveness probe on this port.
/// Uses a fast TCP gate first so closed Windows loopback ports fail in <=160ms
/// instead of waiting for Windows TCP SYN retransmissions (~2s).
pub async fn gitu_health_ok(port: u16) -> bool {
    gitu_health_version(port).await.is_some()
}

/// Returns `true` when an already-running loopback server is older than (or
/// predates version reporting for) `target_version` and should be replaced.
pub fn running_server_needs_restart(running_version: Option<&str>, target_version: &str) -> bool {
    if parse_version(target_version).is_none() {
        return false;
    }
    match running_version.map(str::trim).filter(|s| !s.is_empty()) {
        Some(running) => is_newer_version(target_version, running),
        None => true,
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

    let cache_dir = root.join(".node-compile-cache");
    let _ = std::fs::create_dir_all(&cache_dir);
    let server_cwd = dirs::home_dir()
        .map(|h| h.join("AgentGitu").join("Workspace"))
        .unwrap_or_else(app_data_dir);
    let _ = std::fs::create_dir_all(&server_cwd);
    let mut cmd = Command::new(&node);
    cmd.arg(&entry)
        .arg("serve")
        .arg("--port")
        .arg(port.to_string())
        .env("NODE_COMPILE_CACHE", &cache_dir)
        .current_dir(&server_cwd)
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

async fn running_local_server_details() -> Option<(String, Option<String>, Option<f64>)> {
    let checks = join_all(PORT_CANDIDATES.iter().map(|&port| async move {
        (port, gitu_health_details(port).await)
    }))
    .await;
    checks
        .into_iter()
        .find_map(|(port, info)| info.map(|(ver, uptime)| (format!("http://127.0.0.1:{port}"), ver, uptime)))
}

/// If a Gitu server is already answering on a loopback candidate port, return
/// its URL and optional reported version.
pub async fn running_local_server_info() -> Option<(String, Option<String>)> {
    running_local_server_details()
        .await
        .map(|(url, ver, _)| (url, ver))
}

/// If a Gitu server is already answering on a loopback candidate port, return its URL.
/// Probes all candidate ports in parallel so checking when offline takes ~160ms total.
pub async fn running_local_server_url() -> Option<String> {
    running_local_server_info().await.map(|(url, _)| url)
}

async fn start_server_with_manifest(manifest: &ServerManifest) -> Result<String, String> {
    if let Some((url, running_ver, uptime)) = running_local_server_details().await {
        if !running_server_needs_restart(running_ver.as_deref(), &manifest.version)
            && !running_server_older_than_entry(manifest, uptime)
        {
            return Ok(url);
        }
        // A stale local server (older version or started before a newly installed
        // cli.js bundle) is still holding the loopback port. Shut down managed
        // processes so we launch the newer installed/bundled manifest instead.
        stop_managed_server_processes().await;
    }

    // Check which candidate ports are already occupied in parallel so we skip them cleanly.
    let port_states = join_all(PORT_CANDIDATES.iter().map(|&port| async move {
        (port, fast_tcp_open(port).await)
    }))
    .await;
    let mut candidate_ports: Vec<u16> = port_states
        .iter()
        .filter(|(_, in_use)| !*in_use)
        .map(|(port, _)| *port)
        .collect();
    if candidate_ports.is_empty() {
        candidate_ports.extend_from_slice(&PORT_CANDIDATES);
    }

    let mut last_error = String::new();
    for port in candidate_ports {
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
            tokio::time::sleep(Duration::from_millis(HEALTH_POLL_INTERVAL_MS)).await;
        }
    }
    Err(if last_error.is_empty() {
        "Could not start the local server.".to_string()
    } else {
        last_error
    })
}

/// Start the already-installed local server if needed (never downloads).
/// Automatically replaces an older running managed local server when a newer
/// installed or bundled server is present.
pub async fn start_installed_local_server() -> Result<String, String> {
    if let Some(manifest) = installed_server() {
        return start_server_with_manifest(&manifest).await;
    }
    if let Some(url) = running_local_server_url().await {
        return Ok(url);
    }
    Err("The local server is not installed yet. Press Install & run local server to install it.".to_string())
}

/// Ensure a local Gitu server is installed (optionally updating to the latest release) and running.
pub async fn ensure_or_update_local_server<F: FnMut(ServerDownloadProgress)>(
    check_for_updates: bool,
    mut on_progress: F,
) -> Result<String, String> {
    if !check_for_updates {
        if let Some(manifest) = installed_server() {
            if let Some((url, running_ver, uptime)) = running_local_server_details().await {
                if !running_server_needs_restart(running_ver.as_deref(), &manifest.version)
                    && !running_server_older_than_entry(&manifest, uptime)
                {
                    return Ok(url);
                }
            }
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
        if let Some(url) = running_local_server_url().await {
            return Ok(url);
        }
        let manifest = install_latest_with_progress(&mut on_progress).await?;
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
    fn detects_stale_running_servers_for_restart() {
        assert!(running_server_needs_restart(None, "0.4.24"));
        assert!(running_server_needs_restart(Some(""), "0.4.24"));
        assert!(running_server_needs_restart(Some("0.4.22"), "0.4.24"));
        assert!(!running_server_needs_restart(Some("0.4.24"), "0.4.24"));
        assert!(!running_server_needs_restart(Some("0.4.25"), "0.4.24"));
        assert!(!running_server_needs_restart(None, "unknown"));
    }

    #[test]
    fn detects_loopback_urls() {
        assert!(is_loopback_url("http://127.0.0.1:8321"));
        assert!(is_loopback_url("http://localhost:8321/"));
        assert!(is_loopback_url("http://[::1]:8321"));
        assert!(!is_loopback_url("https://gitu-charles-71e9-fb8a5470.pikpam.com"));
        assert!(!is_loopback_url("not a url"));
    }

    #[test]
    fn discovers_bundled_server_and_prefers_newer_version() {
        let tmp = std::env::temp_dir().join(format!(
            "pikpam-bundled-test-{}-{}",
            std::process::id(),
            now_unix_millis()
        ));
        let bundled_dir = tmp.join("local-server");
        let bundled_entry = bundled_dir.join("app").join("dist").join("bundle");
        std::fs::create_dir_all(&bundled_entry).unwrap();
        std::fs::write(bundled_entry.join("cli.js"), "console.log('ok');").unwrap();
        std::fs::write(
            bundled_dir.join("release.json"),
            r#"{"version":"0.4.24","platform":"win32","arch":"x64"}"#,
        )
        .unwrap();

        let discovered = bundled_server_in_dir(&bundled_dir).expect("should find bundled server");
        assert_eq!(discovered.version, "0.4.24");
        assert!(discovered.app_dir.ends_with("app"));

        let older_dl = ServerManifest {
            version: "0.4.22".into(),
            label: "agent-gitu-0.4.22-win32-x64".into(),
            ..Default::default()
        };
        let newer_dl = ServerManifest {
            version: "0.4.25".into(),
            label: "agent-gitu-0.4.25-win32-x64".into(),
            ..Default::default()
        };
        assert_eq!(
            pick_newer_manifest(Some(older_dl), Some(discovered.clone()))
                .unwrap()
                .version,
            "0.4.24"
        );
        assert_eq!(
            pick_newer_manifest(Some(newer_dl), Some(discovered))
                .unwrap()
                .version,
            "0.4.25"
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn fast_tcp_probe_rejects_closed_port_quickly() {
        // Bind and immediately drop a loopback listener to obtain an unused ephemeral port.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let start = Instant::now();
        assert!(!gitu_health_ok(port).await);
        assert!(
            start.elapsed() < Duration::from_millis(600),
            "closed port probe took too long: {:?}",
            start.elapsed()
        );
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