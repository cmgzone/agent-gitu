use crate::models::Teammate;
use crate::theme::{
    bold_font, regular_font, with_alpha, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_HOVER, ACCENT_WHITE_BTN_TEXT, BG_CHROME, BORDER_HAIRLINE, BORDER_STRONG,
    CHROME_HEIGHT, RESIZE_BORDER, TEXT_MUTED, TEXT_PRIMARY,
};
use crate::ui::icons::paint_close;
use crate::ui::mascots::paint_pikpam_logo;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, ResizeDirection, Sense,
    Stroke, StrokeKind, ViewportCommand,
};

#[allow(dead_code)]
#[derive(Debug, Clone, Default)]
pub struct IslandState {
    pub active_agent: Option<Teammate>,
    pub active_agent_name: Option<String>,
    pub active_agent_color: Option<String>,
    pub active_agent_shape: Option<String>,
    pub active_conv_id: Option<String>,
    pub open_questions: usize,
    pub busy: bool,
    pub status_text: String,
}

#[derive(Debug, Clone)]
pub struct ToastNotice {
    pub title: String,
    pub subtitle: String,
    pub action_label: Option<String>,
    pub is_error: bool,
    pub progress: Option<f32>,
    pub progress_detail: Option<String>,
    pub created_at: f64,
}

#[derive(Debug, Default)]
pub struct ChromeAction {
    pub clicked_island_conv: Option<String>,
    pub dismissed_toast: bool,
    pub clicked_toast_action: bool,
}

/// Invisible 6px border resize handles for all 8 edges/corners on frameless Windows window.
pub fn handle_frameless_resize(ctx: &egui::Context) {
    let is_max = ctx.input(|i| i.viewport().maximized.unwrap_or(false));
    if is_max {
        return;
    }
    let screen = ctx.screen_rect();
    let b = RESIZE_BORDER;
    let dirs = [
        (ResizeDirection::NorthWest, Rect::from_min_max(screen.min, pos2(screen.min.x + b, screen.min.y + b)), CursorIcon::ResizeNwSe),
        (ResizeDirection::NorthEast, Rect::from_min_max(pos2(screen.max.x - b, screen.min.y), pos2(screen.max.x, screen.min.y + b)), CursorIcon::ResizeNeSw),
        (ResizeDirection::SouthWest, Rect::from_min_max(pos2(screen.min.x, screen.max.y - b), pos2(screen.min.x + b, screen.max.y)), CursorIcon::ResizeNeSw),
        (ResizeDirection::SouthEast, Rect::from_min_max(pos2(screen.max.x - b, screen.max.y - b), screen.max), CursorIcon::ResizeNwSe),
        (ResizeDirection::North, Rect::from_min_max(pos2(screen.min.x + b, screen.min.y), pos2(screen.max.x - b, screen.min.y + b)), CursorIcon::ResizeVertical),
        (ResizeDirection::South, Rect::from_min_max(pos2(screen.min.x + b, screen.max.y - b), pos2(screen.max.x - b, screen.max.y)), CursorIcon::ResizeVertical),
        (ResizeDirection::West, Rect::from_min_max(pos2(screen.min.x, screen.min.y + b), pos2(screen.min.x + b, screen.max.y - b)), CursorIcon::ResizeHorizontal),
        (ResizeDirection::East, Rect::from_min_max(pos2(screen.max.x - b, screen.min.y + b), pos2(screen.max.x, screen.max.y - b)), CursorIcon::ResizeHorizontal),
    ];

    egui::Area::new(Id::new("frameless_resize_handles"))
        .order(egui::Order::Foreground)
        .fixed_pos(screen.min)
        .show(ctx, |ui| {
            for (idx, (dir, rect, cursor)) in dirs.into_iter().enumerate() {
                let resp = ui.interact(rect, Id::new(("resize_edge", idx)), Sense::drag());
                if resp.hovered() {
                    ctx.set_cursor_icon(cursor);
                }
                if resp.drag_started() {
                    ctx.send_viewport_cmd(ViewportCommand::BeginResize(dir));
                }
            }
        });
}

/// Top 36px frameless title bar with branding and native window controls.
pub fn show_title_bar(
    ctx: &egui::Context,
    _island: &IslandState,
    connected: bool,
    connecting: bool,
    _time: f64,
) -> ChromeAction {
    let action = ChromeAction::default();
    let is_max = ctx.input(|i| i.viewport().maximized.unwrap_or(false));

    egui::TopBottomPanel::top("pikpam_title_bar")
        .exact_height(CHROME_HEIGHT)
        .show_separator_line(false)
        .frame(egui::Frame::NONE.fill(BG_CHROME()))
        .show(ctx, |ui| {
            let full = ui.max_rect();
            ui.painter().line_segment(
                [pos2(full.min.x, full.max.y - 0.5), pos2(full.max.x, full.max.y - 0.5)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );

            // Drag region covering the bar (controls sit above it).
            let drag_resp = ui.interact(full, Id::new("title_bar_drag"), Sense::click_and_drag());
            if drag_resp.drag_started() {
                ctx.send_viewport_cmd(ViewportCommand::StartDrag);
            }
            if drag_resp.double_clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
            }

            // Left: mini Pikpam logo + title (connection state shown cleanly in tooltip).
            let logo_rect = Rect::from_center_size(pos2(full.min.x + 20.0, full.center().y), vec2(17.0, 17.0));
            paint_pikpam_logo(ui.painter(), logo_rect);
            let conn_tip = if connected {
                "Connected"
            } else if connecting {
                "Connecting..."
            } else {
                "Offline"
            };
            ui.interact(
                Rect::from_min_size(pos2(full.min.x + 8.0, full.min.y), vec2(96.0, full.height())),
                Id::new("chrome_brand_tip"),
                Sense::hover(),
            )
            .on_hover_text(format!("Pikpam · {conn_tip}"));
            ui.painter().text(
                pos2(full.min.x + 34.0, full.center().y),
                Align2::LEFT_CENTER,
                "Pikpam",
                regular_font(12.5),
                TEXT_PRIMARY(),
            );

            // Right: clean native-style Minimize / Maximize / Close controls.
            let btn_w = 42.0;
            let close_rect = Rect::from_min_max(pos2(full.max.x - btn_w, full.min.y), pos2(full.max.x, full.max.y));
            let max_rect = Rect::from_min_max(pos2(close_rect.min.x - btn_w, full.min.y), pos2(close_rect.min.x, full.max.y));
            let min_rect = Rect::from_min_max(pos2(max_rect.min.x - btn_w, full.min.y), pos2(max_rect.min.x, full.max.y));

            let min_resp = ui.interact(min_rect, Id::new("win_min"), Sense::click());
            if min_resp.hovered() {
                ui.painter().rect_filled(min_rect, CornerRadius::ZERO, Color32::from_white_alpha(18));
            }
            let mc = min_rect.center();
            ui.painter().line_segment([pos2(mc.x - 5.0, mc.y), pos2(mc.x + 5.0, mc.y)], Stroke::new(1.2, TEXT_MUTED()));
            if min_resp.clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Minimized(true));
            }

            let max_resp = ui.interact(max_rect, Id::new("win_max"), Sense::click());
            if max_resp.hovered() {
                ui.painter().rect_filled(max_rect, CornerRadius::ZERO, Color32::from_white_alpha(18));
            }
            let xc = max_rect.center();
            ui.painter().rect_stroke(
                Rect::from_center_size(xc, vec2(9.0, 9.0)),
                CornerRadius::ZERO,
                Stroke::new(1.2, TEXT_MUTED()),
                StrokeKind::Inside,
            );
            if max_resp.clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
            }

            let close_resp = ui.interact(close_rect, Id::new("win_close"), Sense::click());
            if close_resp.hovered() {
                ui.painter().rect_filled(close_rect, CornerRadius::ZERO, Color32::from_rgb(0xC4, 0x2B, 0x1C));
            }
            let close_fg = if close_resp.hovered() { Color32::WHITE } else { TEXT_MUTED() };
            paint_close(ui.painter(), close_rect.center(), 12.0, close_fg);
            if close_resp.clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Close);
            }
        });

    action
}

/// Top-right floating dark toast/update card matching Images 1–7.
pub fn show_floating_toast(ctx: &egui::Context, toast: &ToastNotice) -> ChromeAction {
    let mut action = ChromeAction::default();
    let screen = ctx.screen_rect();
    let card_w = 296.0;
    let pos = pos2(screen.max.x - card_w - 18.0, CHROME_HEIGHT + 14.0);

    egui::Area::new(Id::new("floating_toast_card"))
        .order(egui::Order::Foreground)
        .fixed_pos(pos)
        .show(ctx, |ui| {
            let stroke_color = if toast.is_error {
                with_alpha(ACCENT_RED(), 110)
            } else {
                BORDER_STRONG()
            };
            egui::Frame::NONE
                .fill(crate::theme::BG_CARD())
                .stroke(Stroke::new(1.0, stroke_color))
                .corner_radius(CornerRadius::same(12))
                .inner_margin(egui::Margin::same(14))
                .shadow(egui::epaint::Shadow {
                    offset: [0, 10],
                    blur: 28,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                })
                .show(ui, |ui| {
                    ui.set_width(card_w - 28.0);
                    ui.horizontal(|ui| {
                        let dot_c = if toast.is_error { ACCENT_RED() } else { ACCENT_GREEN() };
                        let (dr, _) = ui.allocate_exact_size(vec2(10.0, 14.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 3.2, dot_c);
                        ui.label(egui::RichText::new(&toast.title).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let (xr, xresp) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::click());
                            paint_close(ui.painter(), xr.center(), 10.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                            if xresp.clicked() {
                                action.dismissed_toast = true;
                            }
                        });
                    });
                    if !toast.subtitle.is_empty() {
                        ui.add_space(4.0);
                        ui.label(egui::RichText::new(&toast.subtitle).font(regular_font(11.5)).color(TEXT_MUTED()));
                    }
                    if let Some(progress) = toast.progress {
                        let clamped = progress.clamp(0.0, 1.0);
                        ui.add_space(8.0);
                        let (bar_rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 6.0), Sense::hover());
                        ui.painter().rect_filled(bar_rect, CornerRadius::same(3), crate::theme::BG_ELEVATED());
                        let fill_w = (bar_rect.width() * clamped).max(if clamped > 0.0 { 6.0 } else { 0.0 });
                        if fill_w > 0.0 {
                            let fill_rect = Rect::from_min_size(bar_rect.min, vec2(fill_w, bar_rect.height()));
                            let fill_color = if clamped >= 1.0 { ACCENT_GREEN() } else { crate::theme::ACCENT_BLUE() };
                            ui.painter().rect_filled(fill_rect, CornerRadius::same(3), fill_color);
                        }
                        if let Some(detail) = &toast.progress_detail {
                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new(detail).font(regular_font(10.5)).color(TEXT_MUTED()));
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    ui.label(
                                        egui::RichText::new(format!("{}%", (clamped * 100.0).round() as u32))
                                            .font(bold_font(10.5))
                                            .color(TEXT_PRIMARY()),
                                    );
                                });
                            });
                        }
                    }
                    if let Some(label) = &toast.action_label {
                        ui.add_space(10.0);
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let btn = egui::Button::new(
                                egui::RichText::new(label)
                                    .font(bold_font(12.0))
                                    .color(ACCENT_WHITE_BTN_TEXT()),
                            )
                            .fill(ACCENT_WHITE_BTN())
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(68.0, 28.0));
                            let resp = ui.add(btn);
                            if resp.hovered() {
                                ui.painter().rect_filled(resp.rect, CornerRadius::same(8), with_alpha(ACCENT_WHITE_BTN_HOVER(), 60));
                            }
                            if resp.clicked() {
                                action.clicked_toast_action = true;
                            }
                        });
                    }
                });
        });

    action
}
