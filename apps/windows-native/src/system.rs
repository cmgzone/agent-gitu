use crate::api::AppEvent;
use eframe::egui;
use tokio::sync::mpsc::UnboundedSender;
#[cfg(windows)]
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
#[cfg(windows)]
use tray_icon::{Icon, TrayIcon, TrayIconBuilder, TrayIconEvent};

#[derive(Debug, Clone, Copy)]
pub struct DiskUsage {
    pub used_gb: f64,
    pub total_gb: f64,
    pub percent: f32,
}

#[cfg(windows)]
pub fn query_system_disk_usage() -> Option<DiskUsage> {
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let path: Vec<u16> = "C:\\\0".encode_utf16().collect();
    let mut free_avail: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut total_free: u64 = 0;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            path.as_ptr(),
            &mut free_avail,
            &mut total_bytes,
            &mut total_free,
        )
    };
    if ok == 0 || total_bytes == 0 {
        return None;
    }
    let used = total_bytes.saturating_sub(total_free);
    let gb = 1_073_741_824.0_f64;
    let total_gb = total_bytes as f64 / gb;
    let used_gb = used as f64 / gb;
    let percent = ((used as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0) as f32;
    Some(DiskUsage {
        used_gb,
        total_gb,
        percent,
    })
}

#[cfg(not(windows))]
pub fn query_system_disk_usage() -> Option<DiskUsage> {
    None
}

pub fn open_url(url: &str) {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return;
    }
    let _ = open::that(trimmed);
}

pub fn open_windows_storage_settings() {
    let _ = open::that("ms-settings:storagesense");
}

pub const APP_ICON_PNG: &[u8] = include_bytes!("../../../assets/agent-gitu-icon.png");

pub fn load_window_icon() -> Option<egui::IconData> {
    let img = image::load_from_memory(APP_ICON_PNG).ok()?.to_rgba8();
    let (width, height) = img.dimensions();
    Some(egui::IconData {
        rgba: img.into_raw(),
        width,
        height,
    })
}

#[cfg(windows)]
pub struct TrayHandle {
    _tray: TrayIcon,
}

#[cfg(not(windows))]
pub struct TrayHandle;

#[cfg(not(windows))]
impl TrayHandle {
    pub fn init(_tx: UnboundedSender<AppEvent>, _ctx: egui::Context) -> Option<Self> {
        None
    }
}

#[cfg(windows)]
impl TrayHandle {
    pub fn init(tx: UnboundedSender<AppEvent>, ctx: egui::Context) -> Option<Self> {
        let menu = Menu::new();
        let open_item = MenuItem::with_id("open", "Open Pikpam", true, None);
        let workflows_item = MenuItem::with_id("workflows", "Workflows", true, None);
        let settings_item = MenuItem::with_id("settings", "Settings", true, None);
        let sep = PredefinedMenuItem::separator();
        let quit_item = MenuItem::with_id("quit", "Quit", true, None);

        let _ = menu.append(&open_item);
        let _ = menu.append(&workflows_item);
        let _ = menu.append(&settings_item);
        let _ = menu.append(&sep);
        let _ = menu.append(&quit_item);

        let icon = load_tray_icon()?;
        let tray = TrayIconBuilder::new()
            .with_menu(Box::new(menu))
            .with_tooltip("Pikpam")
            .with_icon(icon)
            .build()
            .ok()?;

        let tx_menu = tx.clone();
        let ctx_menu = ctx.clone();
        std::thread::Builder::new()
            .name("pikpam-tray-events".into())
            .spawn(move || {
                let menu_rx = MenuEvent::receiver();
                let tray_rx = TrayIconEvent::receiver();
                loop {
                    let mut handled = false;
                    while let Ok(ev) = menu_rx.try_recv() {
                        handled = true;
                        let action = match ev.id.0.as_str() {
                            "open" => Some(AppEvent::TrayOpen),
                            "workflows" => Some(AppEvent::TrayWorkflows),
                            "settings" => Some(AppEvent::TraySettings),
                            "quit" => Some(AppEvent::TrayQuit),
                            _ => None,
                        };
                        if let Some(a) = action {
                            let _ = tx_menu.send(a);
                            ctx_menu.request_repaint();
                        }
                    }
                    while let Ok(ev) = tray_rx.try_recv() {
                        handled = true;
                        if matches!(
                            ev,
                            TrayIconEvent::Click { .. } | TrayIconEvent::DoubleClick { .. }
                        ) {
                            let _ = tx_menu.send(AppEvent::TrayOpen);
                            ctx_menu.request_repaint();
                        }
                    }
                    if !handled {
                        std::thread::sleep(std::time::Duration::from_millis(80));
                    }
                }
            })
            .ok()?;

        Some(Self { _tray: tray })
    }
}

#[cfg(windows)]
fn load_tray_icon() -> Option<Icon> {
    let img = image::load_from_memory(APP_ICON_PNG).ok()?;
    let resized = img
        .resize_exact(32, 32, image::imageops::FilterType::Lanczos3)
        .to_rgba8();
    let (w, h) = resized.dimensions();
    Icon::from_rgba(resized.into_raw(), w, h).ok()
}
