use crate::models::{AgentComputerStatus, Teammate};
use crate::theme::{
    bold_font, medium_font, paint_status_pill, regular_font, with_alpha, ACCENT_AMBER,
    ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE,
    TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_close, paint_external_link, paint_monitor, paint_refresh};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, ColorImage, CornerRadius, CursorIcon, Event, Key,
    PointerButton, Pos2, Rect, Sense, Stroke, StrokeKind, TextEdit, TextureHandle, TextureOptions,
};
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Default)]
pub struct ComputerPanelState {
    pub open: bool,
    pub expanded: bool,
    pub agent_id: Option<String>,
    pub textures: HashMap<String, (TextureHandle, [usize; 2])>,
    pub last_fetch_at: f64,
    pub in_flight: bool,
    pub last_error: Option<String>,
    pub type_input: String,
    pub control_mode: bool,
    pub drag_start_pos: Option<Pos2>,
    pub screen_focused: bool,
    pub last_click_feedback: Option<(f32, f32, f64, bool)>, // (nx, ny, time, is_right)
    pub last_scroll_at: f64,
    pub last_input_label: Option<(String, f64)>,
    pub consecutive_errors: u32,
    pub last_status_poll_at: f64,
    pub last_remote_cursor: Option<(i32, i32)>,
}

#[derive(Debug, Default)]
pub struct ComputerPanelAction {
    pub start: Option<String>,
    pub stop: Option<String>,
    pub use_private: Option<String>,
    pub use_host: Option<String>,
    pub take_control: Option<String>,
    pub return_control: Option<String>,
    pub fetch_frame: Option<String>,
    pub poll_status: Option<String>,
    pub send_input: Option<(String, Value)>,
    pub open_in_browser: Option<(String, bool)>, // (agent_id, use_host_computer)
    pub close: bool,
}

impl ComputerPanelAction {
    pub fn is_empty(&self) -> bool {
        self.start.is_none()
            && self.stop.is_none()
            && self.use_private.is_none()
            && self.use_host.is_none()
            && self.take_control.is_none()
            && self.return_control.is_none()
            && self.fetch_frame.is_none()
            && self.poll_status.is_none()
            && self.send_input.is_none()
            && self.open_in_browser.is_none()
            && !self.close
    }
}

/// Computes the exact aspect-ratio preserving centered draw rect inside `vp_rect`.
pub fn compute_screen_draw_rect(vp_rect: Rect, img_size: [usize; 2]) -> Rect {
    let inner = vp_rect.shrink(2.0);
    let iw = img_size[0].max(1) as f32;
    let ih = img_size[1].max(1) as f32;
    let scale = (inner.width().max(1.0) / iw).min(inner.height().max(1.0) / ih);
    let draw_size = vec2(iw * scale, ih * scale);
    Rect::from_center_size(inner.center(), draw_size)
}

/// Maps a client pointer position inside `draw_rect` to remote desktop coordinates.
/// Returns `(x, y, view_w, view_h)` strictly clamped inside `[0..view_w-1, 0..view_h-1]`.
pub fn map_viewport_point_to_remote(
    pos: Pos2,
    draw_rect: Rect,
    img_size: [usize; 2],
    use_host: bool,
) -> (i32, i32, i32, i32) {
    let w = draw_rect.width().max(1.0);
    let h = draw_rect.height().max(1.0);
    let nx = ((pos.x - draw_rect.min.x) / w).clamp(0.0, 1.0);
    let ny = ((pos.y - draw_rect.min.y) / h).clamp(0.0, 1.0);

    let (view_w, view_h) = if use_host {
        (img_size[0].max(1) as i32, img_size[1].max(1) as i32)
    } else {
        // Private Linux container display is fixed at 1280x800 in assets/cowork-computer/server.cjs.
        (1280, 800)
    };

    let x = ((nx * view_w as f32).floor() as i32).clamp(0, view_w - 1);
    let y = ((ny * view_h as f32).floor() as i32).clamp(0, view_h - 1);
    (x, y, view_w, view_h)
}

fn resolve_remote_pointer_coords(
    state: &mut ComputerPanelState,
    x: i32,
    y: i32,
    vw: i32,
    vh: i32,
    use_host: bool,
) -> (i32, i32) {
    let mut rx = x.clamp(0, (vw - 1).max(0));
    let ry = y.clamp(0, (vh - 1).max(0));
    if !use_host && state.last_remote_cursor == Some((rx, ry)) && vw > 1 {
        rx = if rx + 1 < vw { rx + 1 } else { rx - 1 };
    }
    state.last_remote_cursor = Some((rx, ry));
    (rx, ry)
}

/// Builds a backend-compatible mouse input payload for both Private Desktop (`server.cjs`)
/// and Host Desktop (`host-desktop.ts`).
#[allow(clippy::too_many_arguments)]
pub fn build_mouse_input_payload(
    kind: &str,
    x: i32,
    y: i32,
    end: Option<(i32, i32)>,
    button: Option<i32>,
    delta: Option<i32>,
    view_size: (i32, i32),
    use_host: bool,
) -> Value {
    let mut obj = serde_json::Map::new();
    match kind {
        "right_click" => {
            if use_host {
                obj.insert("action".into(), json!("right_click"));
            } else {
                // server.cjs handles right click as action="click" with button=3.
                obj.insert("action".into(), json!("click"));
            }
            obj.insert("button".into(), json!(3));
            obj.insert("x".into(), json!(x));
            obj.insert("y".into(), json!(y));
        }
        "double_click" => {
            obj.insert("action".into(), json!("double_click"));
            obj.insert("button".into(), json!(1));
            obj.insert("x".into(), json!(x));
            obj.insert("y".into(), json!(y));
        }
        "drag" => {
            let (ex, ey) = end.unwrap_or((x, y));
            obj.insert("action".into(), json!("drag"));
            obj.insert("x".into(), json!(x));
            obj.insert("y".into(), json!(y));
            obj.insert("endX".into(), json!(ex));
            obj.insert("endY".into(), json!(ey));
        }
        "scroll" => {
            let d = delta.unwrap_or(1).clamp(-5, 5);
            let safe_d = if d == 0 { 1 } else { d };
            obj.insert("action".into(), json!("scroll"));
            obj.insert("x".into(), json!(x));
            obj.insert("y".into(), json!(y));
            obj.insert("delta".into(), json!(safe_d));
        }
        _ => {
            obj.insert("action".into(), json!("click"));
            obj.insert("button".into(), json!(button.unwrap_or(1)));
            obj.insert("x".into(), json!(x));
            obj.insert("y".into(), json!(y));
        }
    }
    if use_host {
        obj.insert("viewWidth".into(), json!(view_size.0));
        obj.insert("viewHeight".into(), json!(view_size.1));
    }
    Value::Object(obj)
}

/// Decodes raw JPEG/PNG screenshot bytes into a GPU texture stored in `ComputerPanelState`.
pub fn register_computer_frame(
    ctx: &egui::Context,
    state: &mut ComputerPanelState,
    agent_id: &str,
    bytes: &[u8],
) -> Result<(), String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("Decode frame failed: {e}"))?;
    let rgba = img.to_rgba8();
    let size = [rgba.width() as usize, rgba.height() as usize];
    let color_img = ColorImage::from_rgba_unmultiplied(size, rgba.as_raw());
    let tex = ctx.load_texture(format!("computer_frame_{agent_id}"), color_img, TextureOptions::LINEAR);
    state.textures.insert(agent_id.to_string(), (tex, size));
    state.consecutive_errors = 0;
    state.last_error = None;
    Ok(())
}

/// Generates a clean dark synthetic desktop preview PNG for UI verification.
pub fn build_demo_computer_frame(agent_name: &str) -> Vec<u8> {
    let w = 640u32;
    let h = 400u32;
    let mut img = image::RgbaImage::new(w, h);
    for (x, y, px) in img.enumerate_pixels_mut() {
        let top_glow = (1.0 - (y as f32 / (h as f32 * 0.65))).max(0.0);
        let cx = (x as f32 / w as f32 - 0.5).abs();
        let rad = (1.0 - cx * 1.4).max(0.0) * top_glow;
        let r = (12.0 + rad * 10.0) as u8;
        let g = (14.0 + rad * 16.0) as u8;
        let b = (20.0 + rad * 28.0) as u8;
        *px = image::Rgba([r, g, b, 255]);
    }
    let fill_rect = |im: &mut image::RgbaImage, x0: u32, y0: u32, x1: u32, y1: u32, col: [u8; 4]| {
        for yy in y0..y1.min(im.height()) {
            for xx in x0..x1.min(im.width()) {
                im.put_pixel(xx, yy, image::Rgba(col));
            }
        }
    };
    // Top bar
    fill_rect(&mut img, 0, 0, w, 24, [18, 18, 22, 255]);
    // Terminal window
    fill_rect(&mut img, 34, 48, 410, 290, [14, 15, 19, 255]);
    fill_rect(&mut img, 34, 48, 410, 70, [26, 27, 32, 255]);
    fill_rect(&mut img, 48, 55, 56, 63, [239, 68, 68, 255]);
    fill_rect(&mut img, 64, 55, 72, 63, [245, 158, 11, 255]);
    fill_rect(&mut img, 80, 55, 88, 63, [52, 211, 153, 255]);
    for (i, len) in [180u32, 260, 140, 290, 210, 110, 240].iter().enumerate() {
        let yy = 90 + (i as u32) * 24;
        let col = if i % 3 == 0 {
            [52, 211, 153, 255]
        } else if i % 2 == 0 {
            [94, 139, 255, 255]
        } else {
            [180, 182, 192, 255]
        };
        fill_rect(&mut img, 52, yy, 52 + len, yy + 6, col);
    }
    // Browser side panel
    fill_rect(&mut img, 434, 48, 606, 290, [20, 21, 26, 255]);
    fill_rect(&mut img, 434, 48, 606, 70, [30, 31, 38, 255]);
    fill_rect(&mut img, 452, 92, 588, 150, [48, 62, 96, 255]);
    fill_rect(&mut img, 452, 168, 564, 176, [156, 160, 176, 255]);
    fill_rect(&mut img, 452, 188, 580, 196, [110, 114, 128, 255]);
    fill_rect(&mut img, 452, 216, 540, 238, [52, 211, 153, 255]);
    // Bottom dock bar
    fill_rect(&mut img, 170, 354, 470, 386, [20, 21, 26, 255]);
    for i in 0..5u32 {
        let bx = 194 + i * 54;
        let col = match i {
            0 => [235, 110, 92, 255],
            1 => [94, 139, 255, 255],
            2 => [52, 211, 153, 255],
            3 => [167, 139, 250, 255],
            _ => [180, 182, 192, 255],
        };
        fill_rect(&mut img, bx, 362, bx + 20, 378, col);
    }
    let _ = agent_name;
    let mut bytes = Vec::new();
    let _ = image::DynamicImage::ImageRgba8(img).write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Png);
    bytes
}

fn map_egui_key_to_remote(key: Key, ctrl: bool) -> Option<String> {
    let base = match key {
        Key::Enter => "Return",
        Key::Backspace => "BackSpace",
        Key::Tab => "Tab",
        Key::Escape => "Escape",
        Key::Delete => "Delete",
        Key::Home => "Home",
        Key::End => "End",
        Key::PageUp => "Page_Up",
        Key::PageDown => "Page_Down",
        Key::ArrowLeft => "Left",
        Key::ArrowRight => "Right",
        Key::ArrowUp => "Up",
        Key::ArrowDown => "Down",
        Key::C if ctrl => "ctrl+c",
        Key::V if ctrl => "ctrl+v",
        Key::A if ctrl => "ctrl+a",
        Key::Z if ctrl => "ctrl+z",
        Key::X if ctrl => "ctrl+x",
        _ => return None,
    };
    Some(base.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn show_computer_panel(
    ui: &mut egui::Ui,
    ctx: &egui::Context,
    state: &mut ComputerPanelState,
    agent: Option<&Teammate>,
    status: Option<&AgentComputerStatus>,
    _server_url: &str,
    time: f64,
) -> ComputerPanelAction {
    let mut action = ComputerPanelAction::default();
    let agent_id = agent.map(|a| a.id.clone()).or_else(|| state.agent_id.clone()).unwrap_or_default();
    let agent_name = agent.map(|a| a.name.as_str()).unwrap_or("Agent");
    let use_host = status.map(|s| s.use_host_computer).or_else(|| agent.map(|a| a.use_host_computer)).unwrap_or(false);
    let raw_state = status.map(|s| s.state.as_str()).unwrap_or("stopped");
    let is_running = raw_state.eq_ignore_ascii_case("running");
    let is_starting = raw_state.eq_ignore_ascii_case("starting");
    let handoff = status.and_then(|s| s.handoff.as_ref());
    let control = status.and_then(|s| s.control.as_deref()).unwrap_or("shared");
    let user_has_control = control.eq_ignore_ascii_case("user") || handoff.is_some() || state.control_mode;

    // Auto-refresh frame when panel is open & running (back off on consecutive errors).
    let frame_interval = if state.consecutive_errors > 0 {
        4.0
    } else if use_host {
        0.85
    } else {
        1.2
    };
    if state.open && is_running && !agent_id.is_empty() && !state.in_flight && (time - state.last_fetch_at > frame_interval) {
        state.last_fetch_at = time;
        state.in_flight = true;
        action.fetch_frame = Some(agent_id.clone());
    } else if state.open && is_starting && !agent_id.is_empty() && (time - state.last_status_poll_at > 1.8) {
        state.last_status_poll_at = time;
        action.poll_status = Some(agent_id.clone());
    }

    let full = ui.max_rect();
    ui.painter().rect_filled(full, CornerRadius::ZERO, BG_SIDEBAR());
    ui.painter().line_segment(
        [pos2(full.min.x + 0.5, full.min.y), pos2(full.min.x + 0.5, full.max.y)],
        Stroke::new(1.0, BORDER_HAIRLINE()),
    );

    let content_rect = Rect::from_min_max(pos2(full.min.x + 14.0, full.min.y + 12.0), pos2(full.max.x - 14.0, full.max.y - 12.0));
    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(content_rect), |ui| {
        ui.vertical(|ui| {
            // Header row
            ui.horizontal(|ui| {
                let (dot_col, state_label) = if handoff.is_some() {
                    (ACCENT_AMBER(), "Your turn")
                } else if is_running {
                    (ACCENT_GREEN(), "Live")
                } else if is_starting {
                    (ACCENT_BLUE(), "Starting")
                } else {
                    (TEXT_MUTED(), "Standby")
                };

                let (ir, _) = ui.allocate_exact_size(vec2(20.0, 20.0), Sense::hover());
                paint_monitor(ui.painter(), ir.center(), 14.0, TEXT_SECONDARY());
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 2.0;
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(format!("{agent_name} · Computer")).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                        paint_status_pill(ui, state_label, dot_col);
                    });
                    let mode_txt = if use_host { "My PC · Live Preview" } else { "Private Desktop" };
                    ui.label(egui::RichText::new(mode_txt).font(regular_font(10.5)).color(TEXT_FAINT()));
                });

                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let (xr, _) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::empty());
                    let xresp = ui.interact(xr, egui::Id::new("comp_close_btn"), Sense::click());
                    if xresp.hovered() {
                        ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), xr.center(), 9.5, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if xresp.on_hover_text("Close computer panel").clicked() {
                        action.close = true;
                    }

                    let exp_lbl = if state.expanded { "Dock" } else { "Expand" };
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(exp_lbl).font(medium_font(10.5)).color(TEXT_SECONDARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        state.expanded = !state.expanded;
                    }
                });
            });

            ui.add_space(10.0);

            // Optional amber handoff banner
            if let Some(ho) = handoff {
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_AMBER(), 20))
                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 85)))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::symmetric(10, 8))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.label(egui::RichText::new("Control requested").font(bold_font(11.5)).color(ACCENT_AMBER()));
                                let reason = ho.reason.as_deref().filter(|s| !s.is_empty()).unwrap_or("The agent paused for your input on the computer.");
                                ui.label(egui::RichText::new(reason).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                            });
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Resume").font(bold_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(ACCENT_AMBER())
                                            .corner_radius(CornerRadius::same(8)),
                                    )
                                    .clicked()
                                {
                                    state.control_mode = false;
                                    action.return_control = Some(agent_id.clone());
                                }
                            });
                        });
                    });
                ui.add_space(8.0);
            }

            // Live Screen Viewport (16:10 preserving aspect ratio, zero competing hitbox)
            let avail_w = ui.available_width().max(220.0);
            let viewport_h = if state.expanded {
                (ui.available_height() - 128.0).clamp(240.0, 620.0)
            } else {
                (avail_w * 0.625).clamp(180.0, 340.0)
            };
            // Allocate viewport with Sense::empty() so it NEVER competes with or swallows clicks on draw_rect.
            let (vp_rect, _) = ui.allocate_exact_size(vec2(avail_w, viewport_h), Sense::empty());
            ui.painter().rect_filled(vp_rect, CornerRadius::same(10), Color32::from_rgb(0x09, 0x0A, 0x0E));
            let vp_border = if state.screen_focused {
                BORDER_STRONG()
            } else if user_has_control {
                with_alpha(ACCENT_AMBER(), 100)
            } else {
                BORDER_SUBTLE()
            };
            ui.painter().rect_stroke(vp_rect, CornerRadius::same(10), Stroke::new(1.0, vp_border), StrokeKind::Inside);

            let mut coord_readout: Option<String> = None;

            if let Some((tex, img_size)) = state.textures.get(&agent_id) {
                let img_sz = *img_size;
                let draw_rect = compute_screen_draw_rect(vp_rect, img_sz);
                ui.painter().image(
                    tex.id(),
                    draw_rect,
                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                    Color32::WHITE,
                );

                let click_resp = ui.interact(
                    draw_rect,
                    egui::Id::new(("comp_screen", &agent_id, state.expanded)),
                    if is_running { Sense::click_and_drag() } else { Sense::hover() },
                );
                if is_running && click_resp.hovered() {
                    ctx.set_cursor_icon(CursorIcon::Crosshair);
                    if let Some(hp) = ui.input(|i| i.pointer.hover_pos()) {
                        if draw_rect.contains(hp) {
                            let (hx, hy, _, _) = map_viewport_point_to_remote(hp, draw_rect, img_sz, use_host);
                            coord_readout = Some(format!("{hx}, {hy}"));
                        }
                    }
                }

                // Clear focus when clicking outside the screen rect.
                if ui.input(|i| i.pointer.any_pressed()) && !click_resp.hovered() {
                    state.screen_focused = false;
                }

                let resolve_pos = |resp: &egui::Response| -> Option<Pos2> {
                    resp.interact_pointer_pos()
                        .or_else(|| ui.input(|i| i.pointer.interact_pos()))
                        .or_else(|| ui.input(|i| i.pointer.latest_pos()))
                };

                let mut emitted_pointer = false;

                // 1. Double click (highest priority so it never double-fires with single click)
                if is_running && click_resp.double_clicked() {
                    if let Some(p) = resolve_pos(&click_resp) {
                        let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(p, draw_rect, img_sz, use_host);
                        let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                        let nx = ((p.x - draw_rect.min.x) / draw_rect.width().max(1.0)).clamp(0.0, 1.0);
                        let ny = ((p.y - draw_rect.min.y) / draw_rect.height().max(1.0)).clamp(0.0, 1.0);
                        state.screen_focused = true;
                        state.last_click_feedback = Some((nx, ny, time, false));
                        state.last_input_label = Some((format!("Double-click ({px}, {py})"), time));
                        action.send_input = Some((
                            agent_id.clone(),
                            build_mouse_input_payload("double_click", px, py, None, Some(1), None, (vw, vh), use_host),
                        ));
                        emitted_pointer = true;
                    }
                }
                // 2. Right click
                else if is_running && click_resp.secondary_clicked() {
                    if let Some(p) = resolve_pos(&click_resp) {
                        let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(p, draw_rect, img_sz, use_host);
                        let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                        let nx = ((p.x - draw_rect.min.x) / draw_rect.width().max(1.0)).clamp(0.0, 1.0);
                        let ny = ((p.y - draw_rect.min.y) / draw_rect.height().max(1.0)).clamp(0.0, 1.0);
                        state.screen_focused = true;
                        state.last_click_feedback = Some((nx, ny, time, true));
                        state.last_input_label = Some((format!("Right-click ({px}, {py})"), time));
                        action.send_input = Some((
                            agent_id.clone(),
                            build_mouse_input_payload("right_click", px, py, None, Some(3), None, (vw, vh), use_host),
                        ));
                        emitted_pointer = true;
                    }
                }
                // 3. Middle click
                else if is_running && click_resp.middle_clicked() {
                    if let Some(p) = resolve_pos(&click_resp) {
                        let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(p, draw_rect, img_sz, use_host);
                        let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                        let nx = ((p.x - draw_rect.min.x) / draw_rect.width().max(1.0)).clamp(0.0, 1.0);
                        let ny = ((p.y - draw_rect.min.y) / draw_rect.height().max(1.0)).clamp(0.0, 1.0);
                        state.screen_focused = true;
                        state.last_click_feedback = Some((nx, ny, time, false));
                        state.last_input_label = Some((format!("Middle-click ({px}, {py})"), time));
                        action.send_input = Some((
                            agent_id.clone(),
                            build_mouse_input_payload("click", px, py, None, Some(2), None, (vw, vh), use_host),
                        ));
                        emitted_pointer = true;
                    }
                }
                // 4. Primary single click
                else if is_running && click_resp.clicked() {
                    if let Some(p) = resolve_pos(&click_resp) {
                        let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(p, draw_rect, img_sz, use_host);
                        let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                        let nx = ((p.x - draw_rect.min.x) / draw_rect.width().max(1.0)).clamp(0.0, 1.0);
                        let ny = ((p.y - draw_rect.min.y) / draw_rect.height().max(1.0)).clamp(0.0, 1.0);
                        state.screen_focused = true;
                        state.last_click_feedback = Some((nx, ny, time, false));
                        state.last_input_label = Some((format!("Click ({px}, {py})"), time));
                        action.send_input = Some((
                            agent_id.clone(),
                            build_mouse_input_payload("click", px, py, None, Some(1), None, (vw, vh), use_host),
                        ));
                        emitted_pointer = true;
                    }
                }

                // 5. Drag (and trackpad jitter fallback when drag distance < 6px)
                if is_running && click_resp.drag_started_by(PointerButton::Primary) {
                    state.drag_start_pos = resolve_pos(&click_resp);
                    state.screen_focused = true;
                }
                if is_running && click_resp.drag_stopped_by(PointerButton::Primary) {
                    if let Some(start) = state.drag_start_pos.take() {
                        if !emitted_pointer {
                            if let Some(end) = resolve_pos(&click_resp) {
                                let dist = (end - start).length();
                                if dist < 6.0 {
                                    let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(end, draw_rect, img_sz, use_host);
                                    let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                                    let nx = ((end.x - draw_rect.min.x) / draw_rect.width().max(1.0)).clamp(0.0, 1.0);
                                    let ny = ((end.y - draw_rect.min.y) / draw_rect.height().max(1.0)).clamp(0.0, 1.0);
                                    state.last_click_feedback = Some((nx, ny, time, false));
                                    state.last_input_label = Some((format!("Click ({px}, {py})"), time));
                                    action.send_input = Some((
                                        agent_id.clone(),
                                        build_mouse_input_payload("click", px, py, None, Some(1), None, (vw, vh), use_host),
                                    ));
                                } else {
                                    let (raw_sx, raw_sy, vw, vh) = map_viewport_point_to_remote(start, draw_rect, img_sz, use_host);
                                    let (sx, sy) = resolve_remote_pointer_coords(state, raw_sx, raw_sy, vw, vh, use_host);
                                    let (raw_ex, raw_ey, _, _) = map_viewport_point_to_remote(end, draw_rect, img_sz, use_host);
                                    let (ex, ey) = resolve_remote_pointer_coords(state, raw_ex, raw_ey, vw, vh, use_host);
                                    state.last_input_label = Some((format!("Drag ({sx},{sy}) → ({ex},{ey})"), time));
                                    action.send_input = Some((
                                        agent_id.clone(),
                                        build_mouse_input_payload("drag", sx, sy, Some((ex, ey)), Some(1), None, (vw, vh), use_host),
                                    ));
                                }
                            }
                        }
                    }
                }

                // 6. Scroll wheel (throttled every 80ms)
                if is_running && click_resp.hovered() && action.send_input.is_none() && (time - state.last_scroll_at > 0.08) {
                    let scroll_y = ui.input(|i| i.raw_scroll_delta.y);
                    if scroll_y.abs() > 2.0 {
                        if let Some(p) = ui.input(|i| i.pointer.hover_pos()) {
                            let (raw_px, raw_py, vw, vh) = map_viewport_point_to_remote(p, draw_rect, img_sz, use_host);
                            let (px, py) = resolve_remote_pointer_coords(state, raw_px, raw_py, vw, vh, use_host);
                            // egui raw_scroll_delta.y > 0 means scroll UP; remote xdotool delta > 0 means scroll DOWN.
                            let raw_steps = (-scroll_y / 40.0).round() as i32;
                            let delta = if raw_steps == 0 {
                                if scroll_y > 0.0 { -1 } else { 1 }
                            } else {
                                raw_steps.clamp(-5, 5)
                            };
                            state.last_scroll_at = time;
                            action.send_input = Some((
                                agent_id.clone(),
                                build_mouse_input_payload("scroll", px, py, None, None, Some(delta), (vw, vh), use_host),
                            ));
                        }
                    }
                }

                // 7. Visual expanding click ripple feedback (0.35s)
                if let Some((nx, ny, t0, is_right)) = state.last_click_feedback {
                    let elapsed = (time - t0) as f32;
                    if (0.0..0.35).contains(&elapsed) {
                        let p = pos2(draw_rect.min.x + nx * draw_rect.width(), draw_rect.min.y + ny * draw_rect.height());
                        let prog = elapsed / 0.35;
                        let r = 4.0 + prog * 18.0;
                        let alpha = ((1.0 - prog) * 190.0) as u8;
                        let col = if is_right { ACCENT_AMBER() } else { ACCENT_BLUE() };
                        ui.painter().circle_stroke(p, r, Stroke::new(1.8, with_alpha(col, alpha)));
                        ui.painter().circle_filled(p, 2.5, with_alpha(col, alpha));
                        ctx.request_repaint();
                    }
                }
            } else {
                // Standby card inside viewport
                let av_r = Rect::from_center_size(pos2(vp_rect.center().x, vp_rect.center().y - 30.0), vec2(40.0, 40.0));
                paint_agent_avatar(
                    ctx,
                    ui.painter(),
                    av_r,
                    agent,
                    if is_starting { AvatarExpression::Thinking } else { AvatarExpression::Idle },
                    time,
                    0.0,
                );
                let headline = if is_running {
                    "Loading live screen..."
                } else if is_starting {
                    "Starting desktop environment..."
                } else {
                    "Computer is on standby"
                };
                ui.painter().text(pos2(vp_rect.center().x, vp_rect.center().y + 10.0), Align2::CENTER_CENTER, headline, bold_font(13.0), TEXT_PRIMARY());
                let sub = status
                    .and_then(|s| s.error.as_deref())
                    .filter(|s| !s.trim().is_empty())
                    .or(state.last_error.as_deref())
                    .unwrap_or("Start the desktop or capture a live frame.");
                let sub_short: String = if sub.chars().count() > 72 {
                    format!("{}…", sub.chars().take(70).collect::<String>())
                } else {
                    sub.to_string()
                };
                ui.painter().text(pos2(vp_rect.center().x, vp_rect.center().y + 30.0), Align2::CENTER_CENTER, sub_short, regular_font(11.0), TEXT_MUTED());
            }

            // Direct keyboard forwarding while the computer screen is focused and no TextEdit is active.
            if state.screen_focused && is_running && !ctx.wants_keyboard_input() && action.send_input.is_none() {
                let events = ctx.input(|i| i.events.clone());
                for ev in events {
                    match ev {
                        Event::Text(txt) if !txt.is_empty() && !txt.chars().any(|c| c.is_control()) => {
                            action.send_input = Some((agent_id.clone(), json!({ "action": "type", "text": txt })));
                            break;
                        }
                        Event::Key { key, pressed: true, modifiers, .. } => {
                            if let Some(k) = map_egui_key_to_remote(key, modifiers.command || modifiers.ctrl) {
                                action.send_input = Some((agent_id.clone(), json!({ "action": "key", "key": k })));
                                break;
                            }
                        }
                        _ => {}
                    }
                }
            }

            // Clean unobstructed status/coordinate bar BELOW viewport (never covers remote Start menu).
            ui.add_space(5.0);
            ui.horizontal(|ui| {
                let recent_click = state
                    .last_input_label
                    .as_ref()
                    .filter(|(_, t)| time - t < 2.2)
                    .map(|(s, _)| s.as_str());
                let left_msg = if let Some(lbl) = recent_click {
                    lbl.to_string()
                } else if state.screen_focused {
                    "Screen focused · Click, drag, scroll, or type".to_string()
                } else {
                    "Click, double-click, right-click, or scroll".to_string()
                };
                ui.label(egui::RichText::new(left_msg).font(regular_font(10.5)).color(TEXT_MUTED()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if let Some(c) = coord_readout {
                        ui.label(egui::RichText::new(c).font(crate::theme::mono_font(10.0)).color(TEXT_FAINT()));
                    }
                });
            });

            if is_running {
                if let Some(err) = &state.last_error {
                    let short_err: String = if err.chars().count() > 96 {
                        format!("{}…", err.chars().take(94).collect::<String>())
                    } else {
                        err.clone()
                    };
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new(short_err).font(regular_font(10.5)).color(ACCENT_AMBER()));
                }
            }

            ui.add_space(8.0);

            // Action Toolbar Row 1
            ui.horizontal_wrapped(|ui| {
                ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
                if is_running {
                    if user_has_control {
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("Resume Agent").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(98.0, 28.0)),
                            )
                            .clicked()
                        {
                            state.control_mode = false;
                            action.return_control = Some(agent_id.clone());
                        }
                    } else if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Take Control").font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(94.0, 28.0)),
                        )
                        .clicked()
                    {
                        state.control_mode = true;
                        action.take_control = Some(agent_id.clone());
                    }

                    // Refresh button
                    let (rr, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::empty());
                    let rresp = ui.interact(rr, egui::Id::new("comp_refresh_btn"), Sense::click()).on_hover_text("Refresh screen");
                    ui.painter().rect_filled(rr, CornerRadius::same(8), if rresp.hovered() { BG_HOVER() } else { BG_ELEVATED() });
                    ui.painter().rect_stroke(rr, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                    paint_refresh(ui.painter(), rr.center(), 13.0, if rresp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                    if rresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if rresp.clicked() {
                        state.last_fetch_at = time;
                        state.last_error = None;
                        state.consecutive_errors = 0;
                        state.in_flight = true;
                        action.fetch_frame = Some(agent_id.clone());
                    }

                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Stop").font(medium_font(11.5)).color(ACCENT_RED()))
                                .fill(with_alpha(ACCENT_RED(), 18))
                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 55)))
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(52.0, 28.0)),
                        )
                        .clicked()
                    {
                        state.last_error = None;
                        state.consecutive_errors = 0;
                        action.stop = Some(agent_id.clone());
                    }
                } else {
                    let start_lbl = if use_host { "Start My PC Live" } else { "Start Computer" };
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(start_lbl).font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(108.0, 28.0)),
                        )
                        .clicked()
                    {
                        state.last_error = None;
                        state.consecutive_errors = 0;
                        state.last_status_poll_at = time;
                        action.start = Some(agent_id.clone());
                    }
                }

                // Switch between Private Desktop and Local PC Live Preview
                if use_host {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Use Private").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(84.0, 28.0)),
                        )
                        .on_hover_text("Switch this agent back to its private virtual desktop")
                        .clicked()
                    {
                        state.last_error = None;
                        state.consecutive_errors = 0;
                        action.use_private = Some(agent_id.clone());
                    }
                } else if ui
                    .add(
                        egui::Button::new(egui::RichText::new("My PC Live").font(medium_font(11.5)).color(ACCENT_BLUE()))
                            .fill(with_alpha(ACCENT_BLUE(), 20))
                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 70)))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(86.0, 28.0)),
                    )
                    .on_hover_text("Stream a live preview of your local PC screen in this panel")
                    .clicked()
                {
                    state.last_error = None;
                    state.consecutive_errors = 0;
                    state.last_status_poll_at = time;
                    action.use_host = Some(agent_id.clone());
                }

                // Open full desktop button
                let (or, _) = ui.allocate_exact_size(vec2(118.0, 28.0), Sense::empty());
                let oresp = ui.interact(or, egui::Id::new("comp_open_full"), Sense::click());
                ui.painter().rect_filled(or, CornerRadius::same(8), if oresp.hovered() { BG_HOVER() } else { BG_CARD() });
                ui.painter().rect_stroke(or, CornerRadius::same(8), Stroke::new(1.0, if oresp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                paint_external_link(ui.painter(), pos2(or.min.x + 14.0, or.center().y), 11.5, TEXT_MUTED());
                ui.painter().text(pos2(or.min.x + 26.0, or.center().y), Align2::LEFT_CENTER, "Full Desktop", medium_font(11.0), TEXT_SECONDARY());
                if oresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if oresp.clicked() {
                    action.open_in_browser = Some((agent_id.clone(), use_host));
                }
            });

            // Action Toolbar Row 2: Direct keyboard input when running
            if is_running {
                ui.add_space(8.0);
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(9))
                    .inner_margin(egui::Margin::symmetric(8, 6))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let ed_w = (ui.available_width() - 148.0).max(70.0);
                            let resp = ui.add(
                                TextEdit::singleline(&mut state.type_input)
                                    .hint_text(egui::RichText::new("Type text to computer...").color(TEXT_FAINT()))
                                    .frame(false)
                                    .desired_width(ed_w),
                            );
                            let send_now = resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter));
                            if (ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Type").font(medium_font(10.5)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                        .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                                || send_now)
                                && !state.type_input.is_empty()
                            {
                                let txt = std::mem::take(&mut state.type_input);
                                action.send_input = Some((agent_id.clone(), json!({ "action": "type", "text": txt })));
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Enter").font(medium_font(10.0)).color(TEXT_SECONDARY()))
                                        .fill(BG_CARD())
                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                        .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                            {
                                action.send_input = Some((agent_id.clone(), json!({ "action": "key", "key": "Return" })));
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Esc").font(medium_font(10.0)).color(TEXT_SECONDARY()))
                                        .fill(BG_CARD())
                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                        .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                            {
                                action.send_input = Some((agent_id.clone(), json!({ "action": "key", "key": "Escape" })));
                            }
                        });
                    });
            }
        });
    });

    action
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compute_screen_draw_rect_preserves_aspect_ratio() {
        let vp = Rect::from_min_size(pos2(0.0, 0.0), vec2(400.0, 400.0));
        let draw = compute_screen_draw_rect(vp, [1280, 800]);
        let aspect = draw.width() / draw.height();
        assert!((aspect - 1.6).abs() < 0.01);
        assert!((draw.center().x - vp.center().x).abs() < 0.5);
        assert!((draw.center().y - vp.center().y).abs() < 0.5);

        let wide_vp = Rect::from_min_size(pos2(10.0, 20.0), vec2(800.0, 200.0));
        let wide_draw = compute_screen_draw_rect(wide_vp, [1280, 800]);
        assert!((wide_draw.width() / wide_draw.height() - 1.6).abs() < 0.01);
        assert!((wide_draw.height() - 196.0).abs() < 0.5);
    }

    #[test]
    fn map_viewport_point_clamps_within_private_and_host_bounds() {
        let draw = Rect::from_min_size(pos2(100.0, 50.0), vec2(640.0, 400.0));

        // Private desktop always maps to 1280x800, strictly 0..=1279, 0..=799
        assert_eq!(map_viewport_point_to_remote(pos2(100.0, 50.0), draw, [640, 400], false), (0, 0, 1280, 800));
        assert_eq!(map_viewport_point_to_remote(pos2(420.0, 250.0), draw, [640, 400], false), (640, 400, 1280, 800));
        assert_eq!(map_viewport_point_to_remote(pos2(740.0, 450.0), draw, [640, 400], false), (1279, 799, 1280, 800));
        assert_eq!(map_viewport_point_to_remote(pos2(999.0, 999.0), draw, [640, 400], false), (1279, 799, 1280, 800));

        // Host desktop maps to actual captured image size
        assert_eq!(map_viewport_point_to_remote(pos2(420.0, 250.0), draw, [1920, 1080], true), (960, 540, 1920, 1080));
        assert_eq!(map_viewport_point_to_remote(pos2(740.0, 450.0), draw, [1920, 1080], true), (1919, 1079, 1920, 1080));
    }

    #[test]
    fn builds_correct_payloads_for_private_and_host_desktop() {
        let priv_rc = build_mouse_input_payload("right_click", 100, 200, None, Some(3), None, (1280, 800), false);
        assert_eq!(priv_rc["action"], "click");
        assert_eq!(priv_rc["button"], 3);
        assert!(priv_rc.get("viewWidth").is_none());

        let host_rc = build_mouse_input_payload("right_click", 100, 200, None, Some(3), None, (1920, 1080), true);
        assert_eq!(host_rc["action"], "right_click");
        assert_eq!(host_rc["viewWidth"], 1920);
        assert_eq!(host_rc["viewHeight"], 1080);

        let dbl = build_mouse_input_payload("double_click", 320, 240, None, Some(1), None, (1280, 800), false);
        assert_eq!(dbl["action"], "double_click");
        assert_eq!(dbl["button"], 1);

        let drag = build_mouse_input_payload("drag", 10, 20, Some((200, 300)), Some(1), None, (1280, 800), false);
        assert_eq!(drag["action"], "drag");
        assert_eq!(drag["endX"], 200);
        assert_eq!(drag["endY"], 300);

        let scroll = build_mouse_input_payload("scroll", 50, 60, None, None, Some(3), (1280, 800), false);
        assert_eq!(scroll["action"], "scroll");
        assert_eq!(scroll["delta"], 3);
    }

    #[test]
    fn headless_egui_clicks_double_clicks_and_right_clicks_register() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = ComputerPanelState {
            open: true,
            agent_id: Some("vault".into()),
            last_fetch_at: 1000.0,
            ..Default::default()
        };
        let bytes = build_demo_computer_frame("Vault");
        register_computer_frame(&ctx, &mut state, "vault", &bytes).unwrap();
        let status = AgentComputerStatus {
            agent_id: "vault".into(),
            state: "running".into(),
            use_host_computer: false,
            ..Default::default()
        };

        let run_panel = |state: &mut ComputerPanelState, raw: egui::RawInput| -> ComputerPanelAction {
            let mut captured = ComputerPanelAction::default();
            let _ = ctx.run(raw, |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    captured = show_computer_panel(ui, ctx, state, None, Some(&status), "http://127.0.0.1:8321", 1000.5);
                });
            });
            captured
        };

        // First render to lay out widgets at 380x620 docked panel size.
        let base_rect = Rect::from_min_size(pos2(0.0, 0.0), vec2(380.0, 620.0));
        let _ = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(base_rect),
                time: Some(1000.5),
                ..Default::default()
            },
        );

        // Click near center of viewport (y around 180).
        let click_pos = pos2(190.0, 175.0);
        let _ = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(base_rect),
                time: Some(1000.6),
                events: vec![
                    Event::PointerMoved(click_pos),
                    Event::PointerButton {
                        pos: click_pos,
                        button: PointerButton::Primary,
                        pressed: true,
                        modifiers: egui::Modifiers::NONE,
                    },
                ],
                ..Default::default()
            },
        );
        let single = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(base_rect),
                time: Some(1000.65),
                events: vec![Event::PointerButton {
                    pos: click_pos,
                    button: PointerButton::Primary,
                    pressed: false,
                    modifiers: egui::Modifiers::NONE,
                }],
                ..Default::default()
            },
        );
        let (aid, payload) = single.send_input.expect("single click must emit send_input");
        assert_eq!(aid, "vault");
        assert_eq!(payload["action"], "click");
        assert_eq!(payload["button"], 1);
        let x = payload["x"].as_i64().unwrap();
        let y = payload["y"].as_i64().unwrap();
        assert!((0..1280).contains(&x) && (0..800).contains(&y));

        // Right-click at same spot.
        let _ = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(base_rect),
                time: Some(1001.1),
                events: vec![Event::PointerButton {
                    pos: click_pos,
                    button: PointerButton::Secondary,
                    pressed: true,
                    modifiers: egui::Modifiers::NONE,
                }],
                ..Default::default()
            },
        );
        let right = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(base_rect),
                time: Some(1001.15),
                events: vec![Event::PointerButton {
                    pos: click_pos,
                    button: PointerButton::Secondary,
                    pressed: false,
                    modifiers: egui::Modifiers::NONE,
                }],
                ..Default::default()
            },
        );
        let (_, rpayload) = right.send_input.expect("right click must emit send_input");
        assert_eq!(rpayload["action"], "click");
        assert_eq!(rpayload["button"], 3);

        // Resize viewport to larger expanded size and verify click still registers.
        state.expanded = true;
        let big_rect = Rect::from_min_size(pos2(0.0, 0.0), vec2(960.0, 620.0));
        let _ = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(big_rect),
                time: Some(1002.0),
                ..Default::default()
            },
        );
        let big_click = pos2(480.0, 300.0);
        let _ = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(big_rect),
                time: Some(1002.1),
                events: vec![
                    Event::PointerMoved(big_click),
                    Event::PointerButton {
                        pos: big_click,
                        button: PointerButton::Primary,
                        pressed: true,
                        modifiers: egui::Modifiers::NONE,
                    },
                ],
                ..Default::default()
            },
        );
        let big_res = run_panel(
            &mut state,
            egui::RawInput {
                screen_rect: Some(big_rect),
                time: Some(1002.15),
                events: vec![Event::PointerButton {
                    pos: big_click,
                    button: PointerButton::Primary,
                    pressed: false,
                    modifiers: egui::Modifiers::NONE,
                }],
                ..Default::default()
            },
        );
        assert!(big_res.send_input.is_some(), "click after resize must emit send_input");
    }

    #[test]
    fn stopped_host_desktop_is_not_running_and_emits_no_frame_or_input() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = ComputerPanelState {
            open: true,
            agent_id: Some("vault".into()),
            last_fetch_at: 0.0,
            ..Default::default()
        };
        let bytes = build_demo_computer_frame("Vault");
        register_computer_frame(&ctx, &mut state, "vault", &bytes).unwrap();
        let status = AgentComputerStatus {
            agent_id: "vault".into(),
            state: "stopped".into(),
            use_host_computer: true,
            error: Some("Turned off in Settings".into()),
            ..Default::default()
        };
        let rect = Rect::from_min_size(pos2(0.0, 0.0), vec2(380.0, 620.0));
        let mut act = ComputerPanelAction::default();
        let _ = ctx.run(
            egui::RawInput {
                screen_rect: Some(rect),
                time: Some(10.0),
                ..Default::default()
            },
            |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    act = show_computer_panel(ui, ctx, &mut state, None, Some(&status), "http://127.0.0.1:8321", 10.0);
                });
            },
        );
        assert!(act.fetch_frame.is_none(), "stopped host desktop must not fetch frames");
        assert!(act.send_input.is_none(), "stopped host desktop must not emit input");
    }

    #[test]
    fn private_desktop_avoids_identical_consecutive_coordinates_on_double_click() {
        let mut state = ComputerPanelState::default();
        let (x1, y1) = resolve_remote_pointer_coords(&mut state, 77, 525, 1280, 800, false);
        let (x2, y2) = resolve_remote_pointer_coords(&mut state, 77, 525, 1280, 800, false);
        assert_eq!((x1, y1), (77, 525));
        assert_ne!((x1, y1), (x2, y2));
        assert!((x2 - x1).abs() <= 1 && y2 == y1);
        assert!((0..1280).contains(&x2) && (0..800).contains(&y2));

        // Right-edge coordinate must step inward rather than overflow.
        let mut edge = ComputerPanelState::default();
        let (ex1, ey1) = resolve_remote_pointer_coords(&mut edge, 1279, 799, 1280, 800, false);
        let (ex2, ey2) = resolve_remote_pointer_coords(&mut edge, 1279, 799, 1280, 800, false);
        assert_eq!((ex1, ey1), (1279, 799));
        assert_eq!((ex2, ey2), (1278, 799));

        // Host desktop preserves exact coordinates.
        let mut host = ComputerPanelState::default();
        assert_eq!(resolve_remote_pointer_coords(&mut host, 77, 525, 1920, 1080, true), (77, 525));
        assert_eq!(resolve_remote_pointer_coords(&mut host, 77, 525, 1920, 1080, true), (77, 525));
    }
}
