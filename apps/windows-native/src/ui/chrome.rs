use crate::models::Teammate;
use crate::theme::{
    bold_font, medium_font, paint_status_pill, parse_hex_color, regular_font, with_alpha,
    ACCENT_AMBER, ACCENT_BLUE, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_HOVER,
    ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_CHROME, BG_ELEVATED, BG_HOVER, BORDER_HAIRLINE,
    CHROME_HEIGHT, COWORK_ACTIVE, COWORK_CONTROL_BORDER, RAIL_WIDTH, RESIZE_BORDER, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::coding::RightDrawerTab;
use crate::ui::icons::{
    paint_close, paint_inspector_toggle, paint_monitor, paint_plus, paint_sidebar_toggle,
};
use crate::ui::mascots::paint_pikpam_logo;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, ResizeDirection, Sense,
    Stroke, StrokeKind, ViewportCommand,
};

#[derive(Debug, Clone, Default)]
pub enum TopBarMode {
    #[default]
    Minimal,
    Chat {
        sidebar_open: bool,
        agent_name: String,
        agent_color: Option<String>,
        conv_title: String,
        has_active_conv: bool,
        threads: Vec<(String, String)>,
        active_thread_id: String,
        busy: bool,
        inspector_open: bool,
        widgets_open: bool,
        widgets_count: usize,
        computer_open: bool,
        comp_running: bool,
        comp_handoff: bool,
    },
    Coding {
        sidebar_open: bool,
        project_name: String,
        session_title: String,
        branch: String,
        status_badge: Option<(String, Color32)>,
        drawer_open: bool,
        drawer_tab: RightDrawerTab,
        browser_live: bool,
    },
}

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
    pub toggle_sidebar: bool,
    pub new_session: bool,
    pub toggle_computer: bool,
    pub toggle_widgets: bool,
    pub toggle_inspector: bool,
    pub toggle_coding_drawer: Option<RightDrawerTab>,
    pub select_thread_id: Option<String>,
    pub open_new_thread: bool,
    pub toggle_pikfly: bool,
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

/// Single compact 34px unified top bar: workspace controls + draggable title bar + window buttons.
pub fn show_title_bar(
    ctx: &egui::Context,
    _island: &IslandState,
    mode: &TopBarMode,
    connected: bool,
    connecting: bool,
    pikfly_enabled: bool,
    _time: f64,
) -> ChromeAction {
    let mut action = ChromeAction::default();
    let is_max = ctx.input(|i| i.viewport().maximized.unwrap_or(false));

    egui::TopBottomPanel::top("pikpam_title_bar")
        .exact_height(CHROME_HEIGHT)
        .show_separator_line(false)
        .frame(egui::Frame::NONE.fill(BG_CHROME()))
        .show(ctx, |ui| {
            let full = ui.max_rect();

            // Drag region covering the bar (interactive controls sit above it).
            let drag_resp = ui.interact(full, Id::new("title_bar_drag"), Sense::click_and_drag());
            if drag_resp.drag_started() {
                ctx.send_viewport_cmd(ViewportCommand::StartDrag);
            }
            if drag_resp.double_clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
            }

            let conn_tip = if connected {
                "Connected"
            } else if connecting {
                "Connecting..."
            } else {
                "Offline"
            };

            // Right: clean native-style Minimize / Maximize / Close controls + global Pikfly On/Off pill.
            let btn_w = 38.0;
            let close_rect = Rect::from_min_max(pos2(full.max.x - btn_w, full.min.y), pos2(full.max.x, full.max.y));
            let max_rect = Rect::from_min_max(pos2(close_rect.min.x - btn_w, full.min.y), pos2(close_rect.min.x, full.max.y));
            let min_rect = Rect::from_min_max(pos2(max_rect.min.x - btn_w, full.min.y), pos2(max_rect.min.x, full.max.y));
            let pikfly_w = 72.0;
            let pikfly_rect = Rect::from_center_size(
                pos2(min_rect.min.x - pikfly_w * 0.5 - 8.0, full.center().y),
                vec2(pikfly_w, 28.0),
            );
            let right_edge_x = pikfly_rect.min.x - 6.0;

            match mode {
                TopBarMode::Minimal => {
                    let logo_rect = Rect::from_center_size(pos2(full.min.x + 24.0, full.center().y), vec2(18.0, 18.0));
                    paint_pikpam_logo(ui.ctx(), ui.painter(), logo_rect);
                    ui.interact(
                        Rect::from_min_size(pos2(full.min.x + 8.0, full.min.y), vec2(96.0, full.height())),
                        Id::new("chrome_brand_tip"),
                        Sense::hover(),
                    )
                    .on_hover_text(format!("Pikpam · {conn_tip}"));
                    ui.painter().text(
                        pos2(full.min.x + 41.0, full.center().y),
                        Align2::LEFT_CENTER,
                        "Pikpam",
                        regular_font(12.0),
                        TEXT_MUTED(),
                    );
                }
                TopBarMode::Chat {
                    sidebar_open,
                    agent_name,
                    agent_color,
                    conv_title,
                    has_active_conv,
                    threads,
                    active_thread_id,
                    busy,
                    inspector_open,
                    widgets_open,
                    widgets_count,
                    computer_open,
                    comp_running,
                    comp_handoff,
                } => {
                    // Subtle connection dot centered over the 56px left rail.
                    let dot_col = if connected {
                        ACCENT_GREEN()
                    } else if connecting {
                        ACCENT_AMBER()
                    } else {
                        TEXT_FAINT()
                    };
                    let dot_r = Rect::from_center_size(pos2(full.min.x + RAIL_WIDTH * 0.5, full.center().y), vec2(16.0, 16.0));
                    ui.painter().circle_filled(dot_r.center(), 3.2, dot_col);
                    ui.interact(dot_r, Id::new("chrome_conn_dot"), Sense::hover())
                        .on_hover_text(format!("Pikpam · {conn_tip}"));

                    // Split top bar into Left (breadcrumb + thread-only tabs outside chat) and Right (actions).
                    let content_rect = Rect::from_min_max(
                        pos2(full.min.x + RAIL_WIDTH + 6.0, full.min.y),
                        pos2(right_edge_x, full.max.y),
                    );
                    let w_label = if *widgets_count > 0 {
                        format!("Widgets ({widgets_count})")
                    } else {
                        "Widgets".to_string()
                    };
                    let w_btn_w: f32 = if *widgets_count > 0 { 88.0 } else { 66.0 };
                    let right_controls_w = (w_btn_w + 188.0).min(content_rect.width());
                    let right_rect = Rect::from_min_max(
                        pos2((content_rect.max.x - right_controls_w).max(content_rect.min.x), content_rect.min.y),
                        content_rect.max,
                    );
                    let left_rect = Rect::from_min_max(
                        content_rect.min,
                        pos2((right_rect.min.x - 8.0).max(content_rect.min.x), content_rect.max.y),
                    );

                    // Left: sidebar toggle + breadcrumb + thread-only tabs (outside the chat canvas).
                    if left_rect.width() > 24.0 {
                        let accent = parse_hex_color(agent_color.as_deref(), ACCENT_BLUE());
                        ui.allocate_new_ui(egui::UiBuilder::new().max_rect(left_rect), |ui| {
                            ui.set_clip_rect(left_rect);
                            ui.horizontal_centered(|ui| {
                                ui.spacing_mut().item_spacing.x = 5.0;
                                if !sidebar_open {
                                    let (sr, sresp) = ui.allocate_exact_size(vec2(26.0, 24.0), Sense::click());
                                    if sresp.hovered() {
                                        ui.painter().rect_filled(sr, CornerRadius::same(6), BG_CARD());
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    paint_sidebar_toggle(ui.painter(), sr.center(), 13.5, if sresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                    if sresp.on_hover_text("Open sidebar").clicked() {
                                        action.toggle_sidebar = true;
                                    }
                                }

                                ui.label(egui::RichText::new(agent_name.as_str()).font(regular_font(12.0)).color(TEXT_MUTED()));
                                ui.label(egui::RichText::new("/").font(regular_font(12.0)).color(TEXT_FAINT()));
                                let max_tc = if *has_active_conv { 20 } else { 36 };
                                let clip_t: String = if conv_title.chars().count() > max_tc {
                                    format!("{}…", conv_title.chars().take(max_tc.saturating_sub(1)).collect::<String>())
                                } else {
                                    conv_title.clone()
                                };
                                ui.label(egui::RichText::new(clip_t).font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                    .on_hover_text(conv_title.as_str());
                                if *busy {
                                    ui.add_space(2.0);
                                    paint_status_pill(ui, "Working", ACCENT_GREEN());
                                }

                                // Thread-only tabs outside the chat canvas at the top.
                                if *has_active_conv {
                                    ui.add_space(4.0);
                                    let (tdiv, _) = ui.allocate_exact_size(vec2(2.0, 14.0), Sense::hover());
                                    ui.painter().line_segment(
                                        [pos2(tdiv.center().x, tdiv.min.y), pos2(tdiv.center().x, tdiv.max.y)],
                                        Stroke::new(1.0, BORDER_HAIRLINE()),
                                    );
                                    ui.add_space(2.0);

                                    egui::ScrollArea::horizontal()
                                        .id_salt("chrome_top_thread_tabs")
                                        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
                                        .auto_shrink([false, true])
                                        .show(ui, |ui| {
                                            ui.horizontal_centered(|ui| {
                                                ui.spacing_mut().item_spacing.x = 4.0;
                                                let main_sel = active_thread_id.is_empty() || active_thread_id == "main";
                                                let (mr, mresp) = ui.allocate_exact_size(vec2(46.0, 28.0), Sense::click());
                                                if main_sel {
                                                    ui.painter().rect_filled(mr, CornerRadius::same(8), COWORK_ACTIVE());
                                                    ui.painter().rect_stroke(mr, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                                    ui.painter().rect_filled(
                                                        Rect::from_min_max(pos2(mr.min.x + 8.0, mr.max.y - 2.0), pos2(mr.max.x - 8.0, mr.max.y)),
                                                        CornerRadius::same(1),
                                                        accent,
                                                    );
                                                } else if mresp.hovered() {
                                                    ui.painter().rect_filled(mr, CornerRadius::same(8), BG_CARD());
                                                }
                                                if mresp.hovered() {
                                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                                }
                                                ui.painter().text(
                                                    mr.center(),
                                                    Align2::CENTER_CENTER,
                                                    "Main",
                                                    if main_sel { medium_font(11.0) } else { regular_font(11.0) },
                                                    if main_sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                                );
                                                if mresp.on_hover_text("Main conversation thread").clicked() && !main_sel {
                                                    action.select_thread_id = Some("main".to_string());
                                                }

                                                for (tid, raw_title) in threads {
                                                    let sel = active_thread_id == tid;
                                                    let raw = if raw_title.trim().is_empty() { "Thread" } else { raw_title.as_str() };
                                                    let lbl: String = if raw.chars().count() > 18 {
                                                        format!("{}…", raw.chars().take(17).collect::<String>())
                                                    } else {
                                                        raw.to_string()
                                                    };
                                                    let tw = (lbl.chars().count() as f32 * 6.2 + 20.0).clamp(50.0, 138.0);
                                                    let (tr, tresp) = ui.allocate_exact_size(vec2(tw, 28.0), Sense::click());
                                                    if sel {
                                                        ui.painter().rect_filled(tr, CornerRadius::same(8), COWORK_ACTIVE());
                                                        ui.painter().rect_stroke(tr, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                                        ui.painter().rect_filled(
                                                            Rect::from_min_max(pos2(tr.min.x + 8.0, tr.max.y - 2.0), pos2(tr.max.x - 8.0, tr.max.y)),
                                                            CornerRadius::same(1),
                                                            accent,
                                                        );
                                                    } else if tresp.hovered() {
                                                        ui.painter().rect_filled(tr, CornerRadius::same(8), BG_CARD());
                                                    }
                                                    if tresp.hovered() {
                                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                                    }
                                                    ui.painter().text(
                                                        tr.center(),
                                                        Align2::CENTER_CENTER,
                                                        &lbl,
                                                        if sel { medium_font(11.0) } else { regular_font(11.0) },
                                                        if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                                    );
                                                    if tresp.on_hover_text(raw).clicked() && !sel {
                                                        action.select_thread_id = Some(tid.clone());
                                                    }
                                                }

                                                let (nt_r, nt_resp) = ui.allocate_exact_size(vec2(64.0, 28.0), Sense::click());
                                                ui.painter().rect_stroke(nt_r, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                                if nt_resp.hovered() {
                                                    ui.painter().rect_filled(nt_r, CornerRadius::same(8), BG_CARD());
                                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                                }
                                                ui.painter().text(
                                                    nt_r.center(),
                                                    Align2::CENTER_CENTER,
                                                    "+ Thread",
                                                    medium_font(10.8),
                                                    if nt_resp.hovered() { TEXT_PRIMARY() } else { ACCENT_BLUE() },
                                                );
                                                if nt_resp.on_hover_text("Create a new thread").clicked() {
                                                    action.open_new_thread = true;
                                                }
                                            });
                                        });
                                }
                            });
                        });
                    }

                    // Right side controls on the same compact top bar (before window buttons).
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_rect), |ui| {
                        ui.horizontal_centered(|ui| {
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                ui.spacing_mut().item_spacing.x = 6.0;
                                // Subtle divider before window controls.
                                let (div_r, _) = ui.allocate_exact_size(vec2(2.0, 14.0), Sense::hover());
                                ui.painter().line_segment(
                                    [pos2(div_r.center().x, div_r.min.y), pos2(div_r.center().x, div_r.max.y)],
                                    Stroke::new(1.0, BORDER_HAIRLINE()),
                                );

                                let (ir, iresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                                if iresp.hovered() || *inspector_open {
                                    ui.painter().rect_filled(ir, CornerRadius::same(8), if *inspector_open { COWORK_ACTIVE() } else { BG_CARD() });
                                    ui.painter().rect_stroke(ir, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                }
                                if iresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_inspector_toggle(ui.painter(), ir.center(), 13.5, if *inspector_open || iresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if iresp.on_hover_text("Toggle agent inspector").clicked() {
                                    action.toggle_inspector = true;
                                }

                                // Widgets button (with live count badge) so created widgets are always one click away.
                                let (wr, wresp) = ui.allocate_exact_size(vec2(w_btn_w, 28.0), Sense::click());
                                let w_bg = if *widgets_open {
                                    COWORK_ACTIVE()
                                } else if wresp.hovered() {
                                    BG_HOVER()
                                } else {
                                    BG_CARD()
                                };
                                ui.painter().rect_filled(wr, CornerRadius::same(8), w_bg);
                                ui.painter().rect_stroke(wr, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                ui.painter().text(
                                    wr.center(),
                                    Align2::CENTER_CENTER,
                                    &w_label,
                                    medium_font(11.0),
                                    if *widgets_open || *widgets_count > 0 { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                if wresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if wresp.on_hover_text("View & manage created widgets").clicked() {
                                    action.toggle_widgets = true;
                                }

                                // Computer / Live Screen toggle button
                                let (cr, cresp) = ui.allocate_exact_size(vec2(98.0, 28.0), Sense::click());
                                let comp_bg = if *computer_open {
                                    COWORK_ACTIVE()
                                } else if cresp.hovered() {
                                    BG_HOVER()
                                } else {
                                    BG_CARD()
                                };
                                let comp_border = if *computer_open || cresp.hovered() {
                                    COWORK_CONTROL_BORDER()
                                } else if *comp_handoff {
                                    with_alpha(ACCENT_AMBER(), 130)
                                } else {
                                    COWORK_CONTROL_BORDER()
                                };
                                ui.painter().rect_filled(cr, CornerRadius::same(8), comp_bg);
                                ui.painter().rect_stroke(cr, CornerRadius::same(8), Stroke::new(1.0, comp_border), StrokeKind::Inside);
                                paint_monitor(ui.painter(), pos2(cr.min.x + 14.0, cr.center().y), 12.0, if *computer_open || *comp_running { TEXT_PRIMARY() } else { TEXT_SECONDARY() });
                                ui.painter().text(
                                    pos2(cr.min.x + 26.0, cr.center().y),
                                    Align2::LEFT_CENTER,
                                    "Computer",
                                    medium_font(11.0),
                                    if *computer_open { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                if *comp_handoff || *comp_running {
                                    let dot_c = if *comp_handoff { ACCENT_AMBER() } else { ACCENT_GREEN() };
                                    ui.painter().circle_filled(pos2(cr.max.x - 9.0, cr.center().y), 2.8, dot_c);
                                }
                                if cresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if cresp.on_hover_text(format!("Open {agent_name}'s live computer")).clicked() {
                                    action.toggle_computer = true;
                                }

                                let (pr, presp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                                if presp.hovered() {
                                    ui.painter().rect_filled(pr, CornerRadius::same(8), BG_CARD());
                                    ui.painter().rect_stroke(pr, CornerRadius::same(8), Stroke::new(1.0, COWORK_CONTROL_BORDER()), StrokeKind::Inside);
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_plus(ui.painter(), pr.center(), 11.5, if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if presp.on_hover_text(format!("New session with {agent_name}")).clicked() {
                                    action.new_session = true;
                                }
                            });
                        });
                    });
                }
                TopBarMode::Coding {
                    sidebar_open,
                    project_name,
                    session_title,
                    branch,
                    status_badge,
                    drawer_open,
                    drawer_tab,
                    browser_live,
                } => {
                    let dot_col = if connected {
                        ACCENT_GREEN()
                    } else if connecting {
                        ACCENT_AMBER()
                    } else {
                        TEXT_FAINT()
                    };
                    let dot_r = Rect::from_center_size(pos2(full.min.x + RAIL_WIDTH * 0.5, full.center().y), vec2(16.0, 16.0));
                    ui.painter().circle_filled(dot_r.center(), 3.2, dot_col);
                    ui.interact(dot_r, Id::new("chrome_conn_dot"), Sense::hover())
                        .on_hover_text(format!("Pikpam · {conn_tip}"));

                    let content_rect = Rect::from_min_max(
                        pos2(full.min.x + RAIL_WIDTH + 6.0, full.min.y),
                        pos2(right_edge_x, full.max.y),
                    );
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(content_rect), |ui| {
                        ui.horizontal_centered(|ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            if !sidebar_open {
                                let (sb_r, sb_resp) = ui.allocate_exact_size(vec2(26.0, 24.0), Sense::click());
                                if sb_resp.hovered() {
                                    ui.painter().rect_filled(sb_r, CornerRadius::same(6), BG_CARD());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_sidebar_toggle(ui.painter(), sb_r.center(), 13.5, if sb_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if sb_resp.on_hover_text("Open sidebar").clicked() {
                                    action.toggle_sidebar = true;
                                }
                            }

                            ui.label(egui::RichText::new(project_name.as_str()).font(regular_font(12.5)).color(TEXT_MUTED()))
                                .on_hover_text(format!("{project_name} · {branch}"));
                            ui.label(egui::RichText::new("/").font(regular_font(12.5)).color(TEXT_FAINT()));
                            let max_tc = ((content_rect.width() - 320.0) / 7.2).clamp(12.0, 44.0) as usize;
                            let clip_t: String = if session_title.chars().count() > max_tc {
                                format!("{}…", session_title.chars().take(max_tc.saturating_sub(1)).collect::<String>())
                            } else {
                                session_title.clone()
                            };
                            ui.label(egui::RichText::new(clip_t).font(medium_font(12.5)).color(TEXT_PRIMARY()))
                                .on_hover_text(session_title.as_str());

                            if let Some((txt, col)) = status_badge {
                                ui.add_space(4.0);
                                paint_status_pill(ui, txt, *col);
                            }

                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                ui.spacing_mut().item_spacing.x = 4.0;
                                let (div_r, _) = ui.allocate_exact_size(vec2(2.0, 14.0), Sense::hover());
                                ui.painter().line_segment(
                                    [pos2(div_r.center().x, div_r.min.y), pos2(div_r.center().x, div_r.max.y)],
                                    Stroke::new(1.0, BORDER_HAIRLINE()),
                                );

                                let br_sel = *drawer_open && *drawer_tab == RightDrawerTab::Browser;
                                let br_lbl = if *browser_live { "● Browser" } else { "Browser" };
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(br_lbl).font(regular_font(11.0)).color(if br_sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                            .fill(if br_sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                            .stroke(Stroke::NONE)
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(54.0, 24.0)),
                                    )
                                    .on_hover_text("Toggle live browser")
                                    .clicked()
                                {
                                    action.toggle_coding_drawer = Some(RightDrawerTab::Browser);
                                }

                                let cp_sel = *drawer_open && *drawer_tab == RightDrawerTab::Checkpoints;
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Saves").font(regular_font(11.0)).color(if cp_sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                            .fill(if cp_sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                            .stroke(Stroke::NONE)
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(44.0, 24.0)),
                                    )
                                    .on_hover_text("Checkpoints")
                                    .clicked()
                                {
                                    action.toggle_coding_drawer = Some(RightDrawerTab::Checkpoints);
                                }

                                let git_sel = *drawer_open && *drawer_tab == RightDrawerTab::Git;
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Git").font(regular_font(11.0)).color(if git_sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                            .fill(if git_sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                            .stroke(Stroke::NONE)
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(34.0, 24.0)),
                                    )
                                    .clicked()
                                {
                                    action.toggle_coding_drawer = Some(RightDrawerTab::Git);
                                }
                            });
                        });
                    });
                }
            }

            // Global Pikfly On/Off pill (available across every screen)
            let pf_resp = ui
                .interact(pikfly_rect, Id::new("chrome_pikfly_toggle"), Sense::click())
                .on_hover_text(if pikfly_enabled {
                    "Pikfly is ON — click to turn off floating voice & screen companion"
                } else {
                    "Turn ON Pikfly — floating voice & screen companion (Talk, it clicks)"
                });
            let pf_bg = if pikfly_enabled {
                with_alpha(ACCENT_GREEN(), 28)
            } else if pf_resp.hovered() {
                BG_HOVER()
            } else {
                BG_CARD()
            };
            let pf_border = if pikfly_enabled {
                with_alpha(ACCENT_GREEN(), 120)
            } else if pf_resp.hovered() {
                COWORK_CONTROL_BORDER()
            } else {
                COWORK_CONTROL_BORDER()
            };
            ui.painter().rect_filled(pikfly_rect, CornerRadius::same(8), pf_bg);
            ui.painter().rect_stroke(pikfly_rect, CornerRadius::same(8), Stroke::new(1.0, pf_border), StrokeKind::Inside);
            ui.painter().circle_filled(
                pos2(pikfly_rect.min.x + 12.0, pikfly_rect.center().y),
                3.2,
                if pikfly_enabled { ACCENT_GREEN() } else { TEXT_FAINT() },
            );
            ui.painter().text(
                pos2(pikfly_rect.min.x + 21.0, pikfly_rect.center().y),
                Align2::LEFT_CENTER,
                "Pikfly",
                medium_font(11.0),
                if pikfly_enabled { ACCENT_GREEN() } else if pf_resp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
            );
            if pf_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if pf_resp.clicked() {
                action.toggle_pikfly = true;
            }

            let min_resp = ui.interact(min_rect, Id::new("win_min"), Sense::click());
            if min_resp.hovered() {
                ui.painter().rect_filled(min_rect.shrink2(vec2(3.0, 3.0)), CornerRadius::same(6), crate::theme::BG_CARD());
            }
            let mc = min_rect.center();
            ui.painter().line_segment([pos2(mc.x - 5.0, mc.y), pos2(mc.x + 5.0, mc.y)], Stroke::new(1.2, if min_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() }));
            if min_resp.clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Minimized(true));
            }

            let max_resp = ui.interact(max_rect, Id::new("win_max"), Sense::click());
            if max_resp.hovered() {
                ui.painter().rect_filled(max_rect.shrink2(vec2(3.0, 3.0)), CornerRadius::same(6), crate::theme::BG_CARD());
            }
            let xc = max_rect.center();
            ui.painter().rect_stroke(
                Rect::from_center_size(xc, vec2(8.5, 8.5)),
                CornerRadius::same(2),
                Stroke::new(1.2, if max_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                StrokeKind::Inside,
            );
            if max_resp.clicked() {
                ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
            }

            let close_resp = ui.interact(close_rect, Id::new("win_close"), Sense::click());
            if close_resp.hovered() {
                ui.painter().rect_filled(close_rect.shrink2(vec2(3.0, 3.0)), CornerRadius::same(6), Color32::from_rgb(0xC4, 0x2B, 0x1C));
            }
            let close_fg = if close_resp.hovered() { Color32::WHITE } else { TEXT_MUTED() };
            paint_close(ui.painter(), close_rect.center(), 11.5, close_fg);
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
                with_alpha(ACCENT_RED(), 130)
            } else {
                crate::theme::BORDER_SUBTLE()
            };
            egui::Frame::NONE
                .fill(crate::theme::BG_CARD())
                .stroke(Stroke::new(1.0, stroke_color))
                .corner_radius(CornerRadius::same(16))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn top_bar_chat_mode_carries_thread_tabs_outside_chat() {
        let mode = TopBarMode::Chat {
            sidebar_open: true,
            agent_name: "P.A".into(),
            agent_color: Some("#8b5cf6".into()),
            conv_title: "Daily Plan".into(),
            has_active_conv: true,
            threads: vec![("th-1".into(), "Research".into()), ("th-2".into(), "Budget".into())],
            active_thread_id: "th-1".into(),
            busy: false,
            inspector_open: false,
            widgets_open: false,
            widgets_count: 1,
            computer_open: false,
            comp_running: false,
            comp_handoff: false,
        };
        if let TopBarMode::Chat { threads, active_thread_id, has_active_conv, .. } = mode {
            assert!(has_active_conv);
            assert_eq!(threads.len(), 2);
            assert_eq!(active_thread_id, "th-1");
        } else {
            panic!("expected TopBarMode::Chat");
        }
    }
}
