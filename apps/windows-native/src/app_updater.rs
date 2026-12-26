//! Cross-platform automatic application updater for Pikpam Desktop (Windows & Linux).
//!
//! Workflow:
//! 1. Query GitHub Releases (`/releases/latest`) and compare `tag_name` against
//!    `CURRENT_APP_VERSION` (`CARGO_PKG_VERSION`).
//! 2. When a newer release is available, pick the matching platform package:
//!    - Windows: `Pikpam-Setup-<ver>.exe` (Inno Setup) for installed apps, or
//!      `Pikpam-<ver>-win32-x64.zip` for portable folders (with fallback).
//!    - Linux: `Pikpam-<ver>-x86_64.AppImage` when launched via AppImage,
//!      `Pikpam-<ver>-linux-x64.tar.gz` for user-writable portable installs,
//!      `Pikpam-<ver>-amd64.deb` for Debian/Ubuntu system installs, or
//!      `Pikpam-<ver>-x86_64.rpm` for Fedora/RHEL/SUSE system installs.
//! 3. Automatically download the package in the background with live percentage
//!    progress and verify its SHA-256 checksum (when `.sha256` is published).
//! 4. Return `AppUpdateCheckOutcome::Ready(ReadyAppUpdate)` so the UI asks the
//!    user to confirm "Update & Restart".
//! 5. On user confirmation, stop any managed local server processes, spawn a
//!    detached OS-native install+restart helper, and let the current app exit.

use crate::local_server::{
    compute_download_percent, format_bytes, is_newer_version, parse_sha256_text, sha256_file_hex,
    stop_managed_server_processes,
};
use crate::storage::app_data_dir;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

pub const CURRENT_APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const RELEASES_LATEST_API: &str = "https://api.github.com/repos/cmgzone/agent-gitu/releases/latest";
const RELEASES_LATEST_PAGE: &str = "https://github.com/cmgzone/agent-gitu/releases/latest";

#[cfg(windows)]
const UPDATER_USER_AGENT: &str = concat!("Pikpam-Desktop-Windows/", env!("CARGO_PKG_VERSION"));
#[cfg(not(windows))]
const UPDATER_USER_AGENT: &str = concat!("Pikpam-Desktop-Linux/", env!("CARGO_PKG_VERSION"));

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdatePackageKind {
    WindowsInstallerExe,
    WindowsPortableZip,
    LinuxAppImage,
    LinuxDeb,
    LinuxRpm,
    LinuxTarGz,
}

impl UpdatePackageKind {
    pub fn display_label(self) -> &'static str {
        match self {
            Self::WindowsInstallerExe => "Windows Installer (.exe)",
            Self::WindowsPortableZip => "Windows Portable (.zip)",
            Self::LinuxAppImage => "Linux AppImage",
            Self::LinuxDeb => "Linux Debian/Ubuntu (.deb)",
            Self::LinuxRpm => "Linux RPM (.rpm)",
            Self::LinuxTarGz => "Linux Portable (.tar.gz)",
        }
    }
}

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlatformInstallMode {
    WindowsInstalled,
    WindowsPortable,
    LinuxAppImage,
    LinuxPortable,
    LinuxDebSystem,
    LinuxRpmSystem,
}

#[derive(Debug, Clone)]
pub struct AppUpdateAsset {
    pub version: String,
    pub release_url: String,
    pub release_notes: String,
    pub asset_name: String,
    pub download_url: String,
    pub sha_url: Option<String>,
    pub total_bytes: u64,
    pub kind: UpdatePackageKind,
}

#[derive(Debug, Clone, Default)]
pub struct AppUpdateProgress {
    pub stage: String,
    pub version: Option<String>,
    pub percent: Option<u8>,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ReadyAppUpdate {
    pub version: String,
    pub release_url: String,
    pub release_notes: String,
    #[allow(dead_code)]
    pub asset_name: String,
    pub file_path: PathBuf,
    pub size_bytes: u64,
    pub kind: UpdatePackageKind,
}

#[derive(Debug, Clone)]
pub enum AppUpdateCheckOutcome {
    UpToDate {
        #[allow(dead_code)]
        current_version: String,
        latest_version: String,
    },
    Ready(ReadyAppUpdate),
}

pub fn updates_dir() -> PathBuf {
    app_data_dir().join("app-updates")
}

fn clean_tag_version(raw: &str) -> String {
    raw.trim()
        .strip_prefix('v')
        .or_else(|| raw.trim().strip_prefix('V'))
        .unwrap_or(raw.trim())
        .to_string()
}

pub fn summarize_release_notes(raw: &str, max_chars: usize) -> String {
    let mut lines = Vec::new();
    for line in raw.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with("```") {
            continue;
        }
        if t.to_ascii_lowercase().contains("verification checksum") {
            break;
        }
        let clean = t.trim_start_matches('#').trim();
        if !clean.is_empty() {
            lines.push(clean.to_string());
        }
        if lines.len() >= 6 {
            break;
        }
    }
    let joined = lines.join("\n");
    if joined.chars().count() <= max_chars {
        joined
    } else {
        let mut s: String = joined.chars().take(max_chars.saturating_sub(1)).collect();
        s.push('…');
        s
    }
}

#[cfg(not(windows))]
fn is_dir_writable(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let probe = dir.join(format!(".pikpam-write-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

pub fn detect_install_mode() -> PlatformInstallMode {
    #[cfg(windows)]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if dir.join("unins000.exe").is_file() {
                    return PlatformInstallMode::WindowsInstalled;
                }
                let lower = dir.to_string_lossy().to_ascii_lowercase();
                if lower.contains("\\program files") || lower.contains("\\appdata\\local\\programs")
                {
                    return PlatformInstallMode::WindowsInstalled;
                }
            }
        }
        PlatformInstallMode::WindowsPortable
    }

    #[cfg(not(windows))]
    {
        if std::env::var_os("APPIMAGE")
            .filter(|v| !v.is_empty())
            .is_some()
        {
            return PlatformInstallMode::LinuxAppImage;
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                if is_dir_writable(dir) {
                    return PlatformInstallMode::LinuxPortable;
                }
            }
            if Command::new("rpm")
                .args(["-qf", &exe.to_string_lossy()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            {
                return PlatformInstallMode::LinuxRpmSystem;
            }
            if Command::new("dpkg")
                .args(["-S", &exe.to_string_lossy()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
            {
                return PlatformInstallMode::LinuxDebSystem;
            }
        }
        if Command::new("dpkg")
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
        {
            PlatformInstallMode::LinuxDebSystem
        } else if Command::new("rpm")
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
        {
            PlatformInstallMode::LinuxRpmSystem
        } else {
            PlatformInstallMode::LinuxPortable
        }
    }
}

fn is_desktop_brand_asset(lower_name: &str) -> bool {
    lower_name.starts_with("pikpam-") || lower_name.starts_with("agent-gitu-")
}

fn classify_asset(name: &str) -> Option<UpdatePackageKind> {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".sha256") || !is_desktop_brand_asset(&lower) {
        return None;
    }
    if lower.ends_with(".exe") && lower.contains("setup") {
        Some(UpdatePackageKind::WindowsInstallerExe)
    } else if lower.ends_with("-win32-x64.zip") || (lower.ends_with(".zip") && lower.contains("win")) {
        Some(UpdatePackageKind::WindowsPortableZip)
    } else if lower.ends_with(".appimage") {
        Some(UpdatePackageKind::LinuxAppImage)
    } else if lower.ends_with(".deb") {
        Some(UpdatePackageKind::LinuxDeb)
    } else if lower.ends_with(".rpm") {
        Some(UpdatePackageKind::LinuxRpm)
    } else if lower.starts_with("pikpam-") && lower.ends_with("-linux-x64.tar.gz") {
        // Distinguish the Pikpam desktop Linux tarball from the standalone
        // `agent-gitu-<ver>-linux-x64.tar.gz` local-server archive.
        Some(UpdatePackageKind::LinuxTarGz)
    } else {
        None
    }
}

pub fn preferred_kinds_for_mode(mode: PlatformInstallMode) -> &'static [UpdatePackageKind] {
    match mode {
        PlatformInstallMode::WindowsInstalled => &[
            UpdatePackageKind::WindowsInstallerExe,
            UpdatePackageKind::WindowsPortableZip,
        ],
        PlatformInstallMode::WindowsPortable => &[
            UpdatePackageKind::WindowsPortableZip,
            UpdatePackageKind::WindowsInstallerExe,
        ],
        PlatformInstallMode::LinuxAppImage => &[
            UpdatePackageKind::LinuxAppImage,
            UpdatePackageKind::LinuxTarGz,
            UpdatePackageKind::LinuxDeb,
            UpdatePackageKind::LinuxRpm,
        ],
        PlatformInstallMode::LinuxPortable => &[
            UpdatePackageKind::LinuxTarGz,
            UpdatePackageKind::LinuxAppImage,
            UpdatePackageKind::LinuxDeb,
            UpdatePackageKind::LinuxRpm,
        ],
        PlatformInstallMode::LinuxDebSystem => &[
            UpdatePackageKind::LinuxDeb,
            UpdatePackageKind::LinuxAppImage,
            UpdatePackageKind::LinuxTarGz,
        ],
        PlatformInstallMode::LinuxRpmSystem => &[
            UpdatePackageKind::LinuxRpm,
            UpdatePackageKind::LinuxAppImage,
            UpdatePackageKind::LinuxTarGz,
        ],
    }
}

pub fn pick_release_asset(release: &Value, mode: PlatformInstallMode) -> Option<AppUpdateAsset> {
    let tag = release.get("tag_name").and_then(Value::as_str).unwrap_or("");
    let version = clean_tag_version(tag);
    if version.is_empty() {
        return None;
    }
    let release_url = release
        .get("html_url")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(RELEASES_LATEST_PAGE)
        .to_string();
    let release_notes = summarize_release_notes(
        release.get("body").and_then(Value::as_str).unwrap_or(""),
        420,
    );
    let assets = release.get("assets").and_then(Value::as_array)?;
    let find_sha = |asset_name: &str| -> Option<String> {
        let wanted = format!("{asset_name}.sha256");
        assets.iter().find_map(|a| {
            let n = a.get("name").and_then(Value::as_str).unwrap_or("");
            if n == wanted {
                a.get("browser_download_url")
                    .and_then(Value::as_str)
                    .filter(|u| !u.is_empty())
                    .map(String::from)
            } else {
                None
            }
        })
    };

    for &wanted_kind in preferred_kinds_for_mode(mode) {
        if let Some(asset) = assets.iter().find(|a| {
            let name = a.get("name").and_then(Value::as_str).unwrap_or("");
            let url = a
                .get("browser_download_url")
                .and_then(Value::as_str)
                .unwrap_or("");
            !url.is_empty() && classify_asset(name) == Some(wanted_kind)
        }) {
            let asset_name = asset
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let download_url = asset
                .get("browser_download_url")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let total_bytes = asset.get("size").and_then(Value::as_u64).unwrap_or(0);
            let sha_url = find_sha(&asset_name);
            return Some(AppUpdateAsset {
                version,
                release_url,
                release_notes,
                asset_name,
                download_url,
                sha_url,
                total_bytes,
                kind: wanted_kind,
            });
        }
    }
    None
}

fn build_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(UPDATER_USER_AGENT)
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Could not initialize update client: {e}"))
}

/// Checks GitHub Releases for a newer desktop app version and, if found,
/// automatically downloads and verifies it in the background while reporting
/// live progress. Returns `Ready(ReadyAppUpdate)` once ready to prompt the user.
pub async fn check_and_download_update<F: FnMut(AppUpdateProgress)>(
    mut on_progress: F,
) -> Result<AppUpdateCheckOutcome, String> {
    on_progress(AppUpdateProgress {
        stage: "checking".into(),
        version: None,
        percent: None,
        received_bytes: 0,
        total_bytes: 0,
        message: "Checking for Pikpam app updates…".into(),
    });

    let meta_client = build_client(20)?;
    let res = meta_client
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
        .map_err(|e| format!("Could not parse release metadata: {e}"))?;
    let latest_version = clean_tag_version(
        release
            .get("tag_name")
            .and_then(Value::as_str)
            .unwrap_or(""),
    );
    if latest_version.is_empty() {
        return Err("Latest release did not contain a valid version tag.".to_string());
    }
    if !is_newer_version(&latest_version, CURRENT_APP_VERSION) {
        return Ok(AppUpdateCheckOutcome::UpToDate {
            current_version: CURRENT_APP_VERSION.to_string(),
            latest_version,
        });
    }

    let mode = detect_install_mode();
    let asset = pick_release_asset(&release, mode).ok_or_else(|| {
        format!("Pikpam v{latest_version} is available, but no compatible installer asset was found for this system.")
    })?;

    let dir = updates_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not prepare updates directory: {e}"))?;
    let target_path = dir.join(&asset.asset_name);

    // Fetch optional SHA-256 checksum first so we can verify cached or fresh downloads.
    let dl_client = build_client(900)?;
    let expected_sha = if let Some(sha_url) = asset.sha_url.as_deref() {
        let sha_res = dl_client
            .get(sha_url)
            .send()
            .await
            .map_err(|e| format!("Could not fetch update checksum: {e}"))?;
        if sha_res.status().is_success() {
            let text = sha_res.text().await.unwrap_or_default();
            parse_sha256_text(&text)
        } else {
            None
        }
    } else {
        None
    };

    let cached_ok = target_path.is_file()
        && match expected_sha.as_deref() {
            Some(expected) => sha256_file_hex(&target_path)
                .map(|actual| actual == expected)
                .unwrap_or(false),
            None => {
                let sz = std::fs::metadata(&target_path).map(|m| m.len()).unwrap_or(0);
                asset.total_bytes > 0 && sz == asset.total_bytes
            }
        };

    if !cached_ok {
        let part_path = dir.join(format!("{}.part", asset.asset_name));
        let mut resp = dl_client
            .get(&asset.download_url)
            .send()
            .await
            .map_err(|e| format!("Update download failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "Update download failed (HTTP {}).",
                resp.status().as_u16()
            ));
        }
        let total_bytes = resp
            .content_length()
            .filter(|&n| n > 0)
            .unwrap_or(asset.total_bytes);
        let mut file = std::fs::File::create(&part_path)
            .map_err(|e| format!("Could not write update file: {e}"))?;
        let mut received_bytes: u64 = 0;
        let mut last_percent: Option<u8> = None;
        let mut last_emit = Instant::now() - Duration::from_secs(1);

        on_progress(AppUpdateProgress {
            stage: "downloading".into(),
            version: Some(asset.version.clone()),
            percent: compute_download_percent(0, total_bytes),
            received_bytes: 0,
            total_bytes,
            message: format!("Downloading Pikpam v{}… 0%", asset.version),
        });

        loop {
            let chunk = resp
                .chunk()
                .await
                .map_err(|e| format!("Update download interrupted: {e}"))?;
            let Some(chunk) = chunk else {
                break;
            };
            std::io::Write::write_all(&mut file, &chunk)
                .map_err(|e| format!("Could not write update file: {e}"))?;
            received_bytes = received_bytes.saturating_add(chunk.len() as u64);
            let percent = compute_download_percent(received_bytes, total_bytes);
            if percent != last_percent || last_emit.elapsed() >= Duration::from_millis(120) {
                last_percent = percent;
                last_emit = Instant::now();
                let message = match percent {
                    Some(pct) => format!(
                        "Downloading Pikpam v{}… {pct}% ({} / {})",
                        asset.version,
                        format_bytes(received_bytes),
                        format_bytes(total_bytes)
                    ),
                    None => format!(
                        "Downloading Pikpam v{}… {}",
                        asset.version,
                        format_bytes(received_bytes)
                    ),
                };
                on_progress(AppUpdateProgress {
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
            .map_err(|e| format!("Could not finalize update file: {e}"))?;
        drop(file);

        if let Some(expected) = expected_sha.as_deref() {
            on_progress(AppUpdateProgress {
                stage: "verifying".into(),
                version: Some(asset.version.clone()),
                percent: Some(100),
                received_bytes,
                total_bytes: total_bytes.max(received_bytes),
                message: format!("Verifying Pikpam v{} checksum…", asset.version),
            });
            let actual = sha256_file_hex(&part_path)?;
            if actual != expected {
                let _ = std::fs::remove_file(&part_path);
                return Err(
                    "Downloaded Pikpam update checksum mismatch. Update aborted for safety."
                        .to_string(),
                );
            }
        }

        if target_path.exists() {
            let _ = std::fs::remove_file(&target_path);
        }
        std::fs::rename(&part_path, &target_path)
            .map_err(|e| format!("Could not finalize downloaded update: {e}"))?;
    }

    let size_bytes = std::fs::metadata(&target_path)
        .map(|m| m.len())
        .unwrap_or(asset.total_bytes);

    on_progress(AppUpdateProgress {
        stage: "ready".into(),
        version: Some(asset.version.clone()),
        percent: Some(100),
        received_bytes: size_bytes,
        total_bytes: size_bytes,
        message: format!("Pikpam v{} downloaded and ready to install.", asset.version),
    });

    Ok(AppUpdateCheckOutcome::Ready(ReadyAppUpdate {
        version: asset.version,
        release_url: asset.release_url,
        release_notes: asset.release_notes,
        asset_name: asset.asset_name,
        file_path: target_path,
        size_bytes,
        kind: asset.kind,
    }))
}

#[cfg(windows)]
fn escape_ps_single(value: &str) -> String {
    value.replace('\'', "''")
}

#[cfg(windows)]
pub fn build_windows_update_script(
    old_pid: u32,
    package_path: &Path,
    kind: UpdatePackageKind,
    current_exe: &Path,
) -> String {
    let install_dir = current_exe
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".to_string());
    let pkg = escape_ps_single(&package_path.to_string_lossy());
    let dir = escape_ps_single(&install_dir);
    let exe = escape_ps_single(&current_exe.to_string_lossy());

    match kind {
        UpdatePackageKind::WindowsInstallerExe => format!(
            "$ErrorActionPreference = 'SilentlyContinue'\r\n\
             Wait-Process -Id {old_pid} -Timeout 25 -ErrorAction SilentlyContinue\r\n\
             Start-Sleep -Milliseconds 400\r\n\
             $args = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/CLOSEAPPLICATIONS', ('/DIR=' + '{dir}'))\r\n\
             $p = Start-Process -FilePath '{pkg}' -ArgumentList $args -PassThru -Wait\r\n\
             Start-Sleep -Milliseconds 500\r\n\
             if (Test-Path '{exe}') {{ Start-Process -FilePath '{exe}' }} elseif (Test-Path (Join-Path '{dir}' 'pikpam.exe')) {{ Start-Process -FilePath (Join-Path '{dir}' 'pikpam.exe') }}\r\n"
        ),
        _ => format!(
            "$ErrorActionPreference = 'SilentlyContinue'\r\n\
             Wait-Process -Id {old_pid} -Timeout 25 -ErrorAction SilentlyContinue\r\n\
             Start-Sleep -Milliseconds 400\r\n\
             $stage = Join-Path $env:TEMP ('pikpam-upd-' + [guid]::NewGuid().ToString('N'))\r\n\
             New-Item -ItemType Directory -Force -Path $stage | Out-Null\r\n\
             Expand-Archive -Path '{pkg}' -DestinationPath $stage -Force\r\n\
             $srcExe = Get-ChildItem -Path $stage -Recurse -Filter 'pikpam.exe' | Select-Object -First 1\r\n\
             if ($srcExe) {{\r\n\
               $srcDir = $srcExe.Directory.FullName\r\n\
               Copy-Item -Path (Join-Path $srcDir '*') -Destination '{dir}' -Recurse -Force\r\n\
             }}\r\n\
             Remove-Item -Path $stage -Recurse -Force -ErrorAction SilentlyContinue\r\n\
             if (Test-Path '{exe}') {{ Start-Process -FilePath '{exe}' }} elseif (Test-Path (Join-Path '{dir}' 'pikpam.exe')) {{ Start-Process -FilePath (Join-Path '{dir}' 'pikpam.exe') }}\r\n"
        ),
    }
}

#[cfg(not(windows))]
fn escape_sh_single(value: &str) -> String {
    value.replace('\'', "'\"'\"'")
}

#[cfg(not(windows))]
pub fn build_linux_update_script(
    old_pid: u32,
    package_path: &Path,
    kind: UpdatePackageKind,
    current_exe: &Path,
    appimage_path: Option<&Path>,
) -> String {
    let pkg = escape_sh_single(&package_path.to_string_lossy());
    let exe = escape_sh_single(&current_exe.to_string_lossy());
    let install_dir = escape_sh_single(
        &current_exe
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "/opt/pikpam".to_string()),
    );
    let wait_block = format!(
        "#!/bin/sh\n\
         OLD_PID={old_pid}\n\
         i=0\n\
         while kill -0 \"$OLD_PID\" 2>/dev/null && [ \"$i\" -lt 80 ]; do\n\
           sleep 0.25\n\
           i=$((i + 1))\n\
         done\n"
    );

    match kind {
        UpdatePackageKind::LinuxAppImage => {
            let target = escape_sh_single(
                &appimage_path
                    .unwrap_or(current_exe)
                    .to_string_lossy(),
            );
            format!(
                "{wait_block}\
                 chmod +x '{pkg}'\n\
                 cp -f '{pkg}' '{target}.new' && chmod +x '{target}.new' && mv -f '{target}.new' '{target}'\n\
                 nohup '{target}' >/dev/null 2>&1 &\n"
            )
        }
        UpdatePackageKind::LinuxTarGz => format!(
            "{wait_block}\
             STAGE=$(mktemp -d /tmp/pikpam-upd-XXXXXX)\n\
             tar -xzf '{pkg}' -C \"$STAGE\"\n\
             BIN=$(find \"$STAGE\" -maxdepth 3 -type f -name pikpam | head -n 1)\n\
             if [ -n \"$BIN\" ]; then\n\
               SRC=$(dirname \"$BIN\")\n\
               cp -a \"$SRC\"/. '{install_dir}'/\n\
               chmod +x '{install_dir}/pikpam'\n\
             fi\n\
             rm -rf \"$STAGE\"\n\
             nohup '{exe}' >/dev/null 2>&1 &\n"
        ),
        UpdatePackageKind::LinuxDeb => format!(
            "{wait_block}\
             if command -v pkexec >/dev/null 2>&1; then\n\
               pkexec dpkg -i '{pkg}'\n\
             else\n\
               sudo -n dpkg -i '{pkg}'\n\
             fi\n\
             if [ -x '{exe}' ]; then nohup '{exe}' >/dev/null 2>&1 & else nohup pikpam >/dev/null 2>&1 & fi\n"
        ),
        UpdatePackageKind::LinuxRpm => format!(
            "{wait_block}\
             if command -v pkexec >/dev/null 2>&1; then\n\
               pkexec rpm -Uvh --replacepkgs '{pkg}'\n\
             else\n\
               sudo -n rpm -Uvh --replacepkgs '{pkg}'\n\
             fi\n\
             if [ -x '{exe}' ]; then nohup '{exe}' >/dev/null 2>&1 & else nohup pikpam >/dev/null 2>&1 & fi\n"
        ),
        _ => format!("{wait_block}nohup '{exe}' >/dev/null 2>&1 &\n"),
    }
}

/// Stops any managed local server processes, launches the detached OS installer
/// script for the verified update, and returns `Ok(())` so the caller can exit
/// immediately for an automatic install & restart.
pub async fn apply_update_and_restart(update: &ReadyAppUpdate) -> Result<(), String> {
    if !update.file_path.is_file() {
        return Err("The downloaded update file is no longer available. Please check for updates again.".to_string());
    }
    stop_managed_server_processes().await;

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not locate the running Pikpam executable: {e}"))?;
    let dir = updates_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not prepare update runner directory: {e}"))?;

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let script = build_windows_update_script(
            std::process::id(),
            &update.file_path,
            update.kind,
            &current_exe,
        );
        let script_path = dir.join("apply-update.ps1");
        std::fs::write(&script_path, script)
            .map_err(|e| format!("Could not write Windows update script: {e}"))?;
        Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                &script_path.to_string_lossy(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .spawn()
            .map_err(|e| format!("Could not launch the update installer: {e}"))?;
        Ok(())
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::fs::PermissionsExt;
        use std::os::unix::process::CommandExt;
        let appimage_env = std::env::var_os("APPIMAGE")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from);
        let script = build_linux_update_script(
            std::process::id(),
            &update.file_path,
            update.kind,
            &current_exe,
            appimage_env.as_deref(),
        );
        let script_path = dir.join("apply-update.sh");
        std::fs::write(&script_path, script)
            .map_err(|e| format!("Could not write Linux update script: {e}"))?;
        let _ = std::fs::set_permissions(&script_path, std::fs::Permissions::from_mode(0o700));
        Command::new("/bin/sh")
            .arg(&script_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .map_err(|e| format!("Could not launch the Linux update installer: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_release() -> Value {
        json!({
            "tag_name": "v0.4.25",
            "html_url": "https://github.com/cmgzone/agent-gitu/releases/tag/v0.4.25",
            "body": "## What's Changed\n- Auto-update support\n- Faster local server\n### Verification Checksums\nabc123",
            "assets": [
                { "name": "agent-gitu-0.4.25-win32-x64.tar.gz", "browser_download_url": "https://example.com/srv-win.tar.gz", "size": 50000 },
                { "name": "agent-gitu-0.4.25-linux-x64.tar.gz", "browser_download_url": "https://example.com/srv-lin.tar.gz", "size": 50000 },
                { "name": "Pikpam-Setup-0.4.25.exe", "browser_download_url": "https://example.com/Pikpam-Setup-0.4.25.exe", "size": 80000 },
                { "name": "Pikpam-Setup-0.4.25.exe.sha256", "browser_download_url": "https://example.com/Pikpam-Setup-0.4.25.exe.sha256", "size": 90 },
                { "name": "Pikpam-0.4.25-win32-x64.zip", "browser_download_url": "https://example.com/Pikpam-0.4.25-win32-x64.zip", "size": 82000 },
                { "name": "Pikpam-0.4.25-x86_64.AppImage", "browser_download_url": "https://example.com/Pikpam-0.4.25-x86_64.AppImage", "size": 75000 },
                { "name": "Pikpam-0.4.25-amd64.deb", "browser_download_url": "https://example.com/Pikpam-0.4.25-amd64.deb", "size": 74000 },
                { "name": "Pikpam-0.4.25-x86_64.rpm", "browser_download_url": "https://example.com/Pikpam-0.4.25-x86_64.rpm", "size": 74500 },
                { "name": "Pikpam-0.4.25-linux-x64.tar.gz", "browser_download_url": "https://example.com/Pikpam-0.4.25-linux-x64.tar.gz", "size": 76000 }
            ]
        })
    }

    #[test]
    fn picks_matching_desktop_asset_per_install_mode() {
        let rel = sample_release();
        let win_setup = pick_release_asset(&rel, PlatformInstallMode::WindowsInstalled).unwrap();
        assert_eq!(win_setup.kind, UpdatePackageKind::WindowsInstallerExe);
        assert_eq!(win_setup.asset_name, "Pikpam-Setup-0.4.25.exe");
        assert!(win_setup.sha_url.is_some());

        let win_zip = pick_release_asset(&rel, PlatformInstallMode::WindowsPortable).unwrap();
        assert_eq!(win_zip.kind, UpdatePackageKind::WindowsPortableZip);

        let appimage = pick_release_asset(&rel, PlatformInstallMode::LinuxAppImage).unwrap();
        assert_eq!(appimage.kind, UpdatePackageKind::LinuxAppImage);

        let deb = pick_release_asset(&rel, PlatformInstallMode::LinuxDebSystem).unwrap();
        assert_eq!(deb.kind, UpdatePackageKind::LinuxDeb);

        let rpm = pick_release_asset(&rel, PlatformInstallMode::LinuxRpmSystem).unwrap();
        assert_eq!(rpm.kind, UpdatePackageKind::LinuxRpm);

        let tar = pick_release_asset(&rel, PlatformInstallMode::LinuxPortable).unwrap();
        assert_eq!(tar.kind, UpdatePackageKind::LinuxTarGz);
        assert_eq!(tar.asset_name, "Pikpam-0.4.25-linux-x64.tar.gz");
    }

    #[test]
    fn summarizes_release_notes_without_checksums() {
        let notes = summarize_release_notes(
            "## What's Changed\n- Auto-update\n- Linux packages\n### Verification Checksums\ndeadbeef",
            200,
        );
        assert!(notes.contains("Auto-update"));
        assert!(!notes.contains("deadbeef"));
    }

    #[cfg(windows)]
    #[test]
    fn generates_windows_installer_and_portable_scripts() {
        let s1 = build_windows_update_script(
            1234,
            Path::new("C:\\tmp\\Pikpam-Setup-0.4.25.exe"),
            UpdatePackageKind::WindowsInstallerExe,
            Path::new("C:\\Users\\Me\\AppData\\Local\\Programs\\Pikpam\\pikpam.exe"),
        );
        assert!(s1.contains("/VERYSILENT"));
        assert!(s1.contains("Wait-Process -Id 1234"));
        assert!(s1.contains("pikpam.exe"));

        let s2 = build_windows_update_script(
            5678,
            Path::new("C:\\tmp\\Pikpam-0.4.25-win32-x64.zip"),
            UpdatePackageKind::WindowsPortableZip,
            Path::new("C:\\Pikpam\\pikpam.exe"),
        );
        assert!(s2.contains("Expand-Archive"));
        assert!(s2.contains("pikpam.exe"));
    }

    #[cfg(not(windows))]
    #[test]
    fn generates_linux_scripts_for_all_package_types() {
        let exe = Path::new("/opt/pikpam/pikpam");
        let s_deb = build_linux_update_script(42, Path::new("/tmp/a.deb"), UpdatePackageKind::LinuxDeb, exe, None);
        assert!(s_deb.contains("dpkg -i"));
        let s_rpm = build_linux_update_script(42, Path::new("/tmp/a.rpm"), UpdatePackageKind::LinuxRpm, exe, None);
        assert!(s_rpm.contains("rpm -Uvh"));
        let s_app = build_linux_update_script(
            42,
            Path::new("/tmp/new.AppImage"),
            UpdatePackageKind::LinuxAppImage,
            exe,
            Some(Path::new("/home/me/Pikpam.AppImage")),
        );
        assert!(s_app.contains("Pikpam.AppImage"));
        let s_tar = build_linux_update_script(42, Path::new("/tmp/a.tar.gz"), UpdatePackageKind::LinuxTarGz, exe, None);
        assert!(s_tar.contains("tar -xzf"));
    }
}
