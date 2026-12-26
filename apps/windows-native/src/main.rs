#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod api;
mod app;
mod app_updater;
mod local_link;
mod local_server;
mod models;
mod pikfly;
mod storage;
mod system;
mod theme;
mod ui;
mod voice_audio;
mod workflow_runner;

use app::PikpamApp;
use eframe::egui;
use system::load_window_icon;

fn main() -> eframe::Result<()> {
    let _ = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::INFO)
        .try_init();

    let mut viewport = egui::ViewportBuilder::default()
        .with_title("Pikpam")
        .with_inner_size([1280.0, 760.0])
        .with_min_inner_size([960.0, 620.0])
        .with_decorations(false)
        .with_transparent(false)
        .with_resizable(true);

    if let Some(icon) = load_window_icon() {
        viewport = viewport.with_icon(icon);
    }

    let options = eframe::NativeOptions {
        viewport,
        renderer: eframe::Renderer::Wgpu,
        centered: true,
        persist_window: false,
        ..Default::default()
    };

    eframe::run_native(
        "Pikpam",
        options,
        Box::new(|cc| Ok(Box::new(PikpamApp::new(cc)))),
    )
}
