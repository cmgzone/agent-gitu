use crate::models::{
    CanvasAnnotation, CanvasAnnotationKind, CanvasTool, Teammate, WorkflowEdge, WorkflowGraph,
    WorkflowNode, WorkflowNodeKind,
};
use crate::theme::{
    bold_font, mono_font, paint_curved_canvas, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_INPUT,
    BG_NODE, BG_NODE_HEADER, BG_RAIL, BORDER_STRONG, BORDER_SUBTLE, PORT_TEAL, SHELL_GUTTER,
    TABBAR_HEIGHT, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{
    paint_arrow_left, paint_arrow_right, paint_bell_badge, paint_calendar_badge, paint_chevron_up,
    paint_close, paint_comment, paint_fit_view, paint_grid, paint_hand, paint_lightning,
    paint_minimap, paint_minus, paint_paper_plane, paint_pause, paint_pencil, paint_play,
    paint_plus, paint_pointer, paint_robot, paint_search, paint_sticky_note, paint_workflow_branch,
};
use crate::ui::mascots::paint_clay_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Pos2, Rect, Sense, Stroke,
    StrokeKind, TextEdit, Vec2,
};

#[derive(Debug)]
pub struct WorkflowEditorState {
    pub active_index: usize,
    pub pan: Vec2,
    pub zoom: f32,
    pub tool: CanvasTool,
    pub connecting_from: Option<String>,
    pub active_stroke: Vec<[f32; 2]>,
    pub show_minimap: bool,
    pub add_menu_open: bool,
    pub all_dropdown_open: bool,
    pub search_query: String,
    pub show_search: bool,
}

impl Default for WorkflowEditorState {
    fn default() -> Self {
        Self {
            active_index: 0,
            pan: vec2(10.0, 36.0),
            zoom: 1.0,
            tool: CanvasTool::Select,
            connecting_from: None,
            active_stroke: Vec::new(),
            show_minimap: false,
            add_menu_open: false,
            all_dropdown_open: false,
            search_query: String::new(),
            show_search: false,
        }
    }
}

#[derive(Debug, Default)]
pub struct WorkflowAction {
    pub dirty: bool,
    pub toggle_enabled: Option<(String, String, bool)>,
    pub run_workflow: Option<(String, String)>,
    pub create_new_workflow: bool,
    pub save_node_as_schedule: Option<(String, String, String, String)>,
    pub run_local_notice: Option<String>,
}

pub fn sample_cubic_bezier(p0: Pos2, p1: Pos2, p2: Pos2, p3: Pos2, segments: usize) -> Vec<Pos2> {
    let mut pts = Vec::with_capacity(segments + 1);
    for i in 0..=segments {
        let t = i as f32 / segments as f32;
        let mt = 1.0 - t;
        let x = mt * mt * mt * p0.x
            + 3.0 * mt * mt * t * p1.x
            + 3.0 * mt * t * t * p2.x
            + t * t * t * p3.x;
        let y = mt * mt * mt * p0.y
            + 3.0 * mt * mt * t * p1.y
            + 3.0 * mt * t * t * p2.y
            + t * t * t * p3.y;
        pts.push(pos2(x, y));
    }
    pts
}

fn node_size(kind: WorkflowNodeKind) -> Vec2 {
    match kind {
        WorkflowNodeKind::Trigger => vec2(262.0, 150.0),
        WorkflowNodeKind::Agent => vec2(298.0, 246.0),
        WorkflowNodeKind::Output => vec2(262.0, 184.0),
        WorkflowNodeKind::Condition => vec2(252.0, 136.0),
    }
}

fn world_to_screen(p: Pos2, origin: Pos2, pan: Vec2, zoom: f32) -> Pos2 {
    pos2(origin.x + (p.x + pan.x) * zoom, origin.y + (p.y + pan.y) * zoom)
}

fn screen_to_world(p: Pos2, origin: Pos2, pan: Vec2, zoom: f32) -> Pos2 {
    pos2((p.x - origin.x) / zoom - pan.x, (p.y - origin.y) / zoom - pan.y)
}

pub fn show_workflows(
    ctx: &egui::Context,
    state: &mut WorkflowEditorState,
    workflows: &mut Vec<WorkflowGraph>,
    agents: &[Teammate],
    time: f64,
) -> WorkflowAction {
    let mut action = WorkflowAction::default();
    if workflows.is_empty() {
        workflows.push(WorkflowGraph::default_morning_brief());
    }
    if state.active_index >= workflows.len() {
        state.active_index = 0;
    }

    let wf_count = workflows.len();

    egui::CentralPanel::default()
        .frame(
            egui::Frame::NONE
                .fill(BG_RAIL())
                .inner_margin(egui::Margin {
                    left: 0,
                    right: SHELL_GUTTER as i8,
                    top: 0,
                    bottom: SHELL_GUTTER as i8,
                }),
        )
        .show(ctx, |ui| {
            let full = ui.max_rect();
            paint_curved_canvas(ui.painter(), full);
            let bar_rect = Rect::from_min_max(pos2(full.min.x + 8.0, full.min.y + 4.0), pos2(full.max.x - 8.0, full.min.y + TABBAR_HEIGHT + 4.0));
            let canvas_rect = Rect::from_min_max(pos2(full.min.x + 2.0, bar_rect.max.y), pos2(full.max.x - 2.0, full.max.y - 2.0));

            // 1. Minimalist Top Workflow Bar inside curved canvas.
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(bar_rect), |ui| {
                ui.horizontal_centered(|ui| {
                    ui.add_space(10.0);
                    let can_prev = state.active_index > 0;
                    let can_next = state.active_index + 1 < workflows.len();
                    let (al, al_resp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                    if can_prev && al_resp.hovered() {
                        ui.painter().rect_filled(al, CornerRadius::same(6), BG_CARD());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_left(ui.painter(), al.center(), 11.0, if can_prev { if al_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() } } else { TEXT_FAINT() });
                    if can_prev && al_resp.on_hover_text("Previous workflow").clicked() {
                        state.active_index = state.active_index.saturating_sub(1);
                    }

                    let (ar, ar_resp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                    if can_next && ar_resp.hovered() {
                        ui.painter().rect_filled(ar, CornerRadius::same(6), BG_CARD());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_right(ui.painter(), ar.center(), 11.0, if can_next { if ar_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() } } else { TEXT_FAINT() });
                    if can_next && ar_resp.on_hover_text("Next workflow").clicked() {
                        state.active_index = (state.active_index + 1).min(workflows.len().saturating_sub(1));
                    }
                    ui.add_space(4.0);

                    let active_name = workflows[state.active_index].name.clone();
                    let tab_label = if workflows.len() > 1 {
                        format!("{active_name} ({}/{})", state.active_index + 1, workflows.len())
                    } else {
                        active_name
                    };
                    let (tab_r, tab_resp) = ui.allocate_exact_size(vec2(162.0, 28.0), Sense::click());
                    ui.painter().rect_filled(tab_r, CornerRadius::same(8), if tab_resp.hovered() && workflows.len() > 1 { crate::theme::BG_HOVER() } else { BG_ELEVATED() });
                    paint_workflow_branch(ui.painter(), pos2(tab_r.min.x + 15.0, tab_r.center().y), 12.0, TEXT_MUTED());
                    ui.painter().text(pos2(tab_r.min.x + 28.0, tab_r.center().y), Align2::LEFT_CENTER, &tab_label, bold_font(12.0), TEXT_PRIMARY());
                    if workflows.len() > 1 {
                        if tab_resp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if tab_resp.on_hover_text("Switch workflow").clicked() {
                            state.active_index = (state.active_index + 1) % workflows.len();
                        }
                    }

                    let (pr, presp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                    if presp.hovered() {
                        ui.painter().rect_filled(pr, CornerRadius::same(6), with_alpha(Color32::WHITE, 12));
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_plus(ui.painter(), pr.center(), 11.0, if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if presp.on_hover_text("New workflow").clicked() {
                        action.create_new_workflow = true;
                        workflows.push(WorkflowGraph {
                            id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                            name: format!("Workflow {}", workflows.len() + 1),
                            enabled: false,
                            source: None,
                            source_id: None,
                            nodes: vec![
                                WorkflowNode {
                                    id: format!("trig-{}", uuid::Uuid::new_v4().simple()),
                                    kind: WorkflowNodeKind::Trigger,
                                    title: "Trigger".into(),
                                    x: 100.0,
                                    y: 220.0,
                                    ..Default::default()
                                },
                                WorkflowNode {
                                    id: format!("agent-{}", uuid::Uuid::new_v4().simple()),
                                    kind: WorkflowNodeKind::Agent,
                                    title: "Agent".into(),
                                    x: 450.0,
                                    y: 190.0,
                                    prompt: "Describe what this agent should do...".into(),
                                    ..Default::default()
                                },
                            ],
                            edges: Vec::new(),
                            annotations: Vec::new(),
                        });
                        state.active_index = workflows.len() - 1;
                        action.dirty = true;
                    }

                    // Right controls: Paused/Active toggle + white Run workflow pill.
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.add_space(12.0);
                        let wf = &mut workflows[state.active_index];
                        let run_r = ui.allocate_exact_size(vec2(120.0, 28.0), Sense::click());
                        ui.painter().rect_filled(run_r.0, CornerRadius::same(14), ACCENT_WHITE_BTN());
                        paint_play(ui.painter(), pos2(run_r.0.min.x + 18.0, run_r.0.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
                        ui.painter().text(pos2(run_r.0.min.x + 30.0, run_r.0.center().y), Align2::LEFT_CENTER, "Run workflow", bold_font(12.0), ACCENT_WHITE_BTN_TEXT());
                        if run_r.1.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if run_r.1.clicked() {
                            if let (Some(src), Some(sid)) = (wf.source.clone(), wf.source_id.clone()) {
                                action.run_workflow = Some((src, sid));
                            } else {
                                let goal = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Agent).map(|n| n.prompt.clone()).unwrap_or_default();
                                let trig = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Trigger);
                                let at = trig.map(|t| t.at_time.clone()).unwrap_or_else(|| "08:00".into());
                                let rec = trig.map(|t| t.recurrence.to_ascii_lowercase()).unwrap_or_else(|| "daily".into());
                                action.save_node_as_schedule = Some((wf.name.clone(), goal, rec, at));
                            }
                        }

                        let status_r = ui.allocate_exact_size(vec2(72.0, 26.0), Sense::click());
                        let scol = if wf.enabled { ACCENT_GREEN() } else { TEXT_MUTED() };
                        if wf.enabled {
                            ui.painter().circle_filled(pos2(status_r.0.min.x + 12.0, status_r.0.center().y), 3.5, scol);
                            ui.painter().text(pos2(status_r.0.min.x + 22.0, status_r.0.center().y), Align2::LEFT_CENTER, "Active", regular_font(12.0), scol);
                        } else {
                            paint_pause(ui.painter(), pos2(status_r.0.min.x + 12.0, status_r.0.center().y), 11.0, scol);
                            ui.painter().text(pos2(status_r.0.min.x + 22.0, status_r.0.center().y), Align2::LEFT_CENTER, "Paused", regular_font(12.0), scol);
                        }
                        if status_r.1.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if status_r.1.clicked() {
                            wf.enabled = !wf.enabled;
                            action.dirty = true;
                            if let (Some(src), Some(sid)) = (wf.source.clone(), wf.source_id.clone()) {
                                action.toggle_enabled = Some((src, sid, wf.enabled));
                            }
                        }
                    });
                });
            });

            // 2. Infinite Dot-Grid Canvas.
            let origin = canvas_rect.min;
            let painter = ui.painter_at(canvas_rect);

            let step = (24.0 * state.zoom).max(10.0);
            let ox = ((state.pan.x * state.zoom) % step + step) % step;
            let oy = ((state.pan.y * state.zoom) % step + step) % step;
            let dot_col = BORDER_SUBTLE();
            let mut gx = canvas_rect.min.x + ox;
            while gx < canvas_rect.max.x {
                let mut gy = canvas_rect.min.y + oy;
                while gy < canvas_rect.max.y {
                    painter.circle_filled(pos2(gx, gy), 1.0, dot_col);
                    gy += step;
                }
                gx += step;
            }

            let bg_resp = ui.interact(canvas_rect, Id::new("wf_canvas_bg"), Sense::click_and_drag());
            let scroll = ui.input(|i| i.smooth_scroll_delta.y);
            if canvas_rect.contains(ui.input(|i| i.pointer.hover_pos().unwrap_or(Pos2::ZERO))) && scroll.abs() > 0.5 {
                let old_zoom = state.zoom;
                let factor = if scroll > 0.0 { 1.08 } else { 0.92 };
                let new_zoom = (old_zoom * factor).clamp(0.45, 2.0);
                if let Some(cursor) = ui.input(|i| i.pointer.hover_pos()) {
                    let world_before = screen_to_world(cursor, origin, state.pan, old_zoom);
                    state.zoom = new_zoom;
                    let world_after = screen_to_world(cursor, origin, state.pan, new_zoom);
                    state.pan += world_after - world_before;
                } else {
                    state.zoom = new_zoom;
                }
            }

            if (state.tool == CanvasTool::Hand && bg_resp.dragged())
                || bg_resp.dragged_by(egui::PointerButton::Middle)
            {
                state.pan += bg_resp.drag_delta() / state.zoom;
                ui.ctx().set_cursor_icon(CursorIcon::Grabbing);
            } else if state.tool == CanvasTool::Pencil {
                if let Some(pos) = ui.input(|i| i.pointer.interact_pos()) {
                    if bg_resp.dragged() {
                        let wp = screen_to_world(pos, origin, state.pan, state.zoom);
                        state.active_stroke.push([wp.x, wp.y]);
                    }
                    if bg_resp.drag_stopped() && state.active_stroke.len() > 1 {
                        let pts = std::mem::take(&mut state.active_stroke);
                        workflows[state.active_index].annotations.push(CanvasAnnotation {
                            id: uuid::Uuid::new_v4().to_string(),
                            kind: CanvasAnnotationKind::Stroke {
                                points: pts,
                                color: [0xD8, 0xB4, 0xFE],
                            },
                        });
                        action.dirty = true;
                    }
                }
            } else if matches!(state.tool, CanvasTool::Note | CanvasTool::Text | CanvasTool::Comment) && bg_resp.clicked() {
                if let Some(pos) = bg_resp.interact_pointer_pos() {
                    let wp = screen_to_world(pos, origin, state.pan, state.zoom);
                    let kind = match state.tool {
                        CanvasTool::Note => CanvasAnnotationKind::Note { x: wp.x, y: wp.y, text: "Sticky note".into() },
                        CanvasTool::Text => CanvasAnnotationKind::Text { x: wp.x, y: wp.y, text: "Label".into() },
                        _ => CanvasAnnotationKind::Comment { x: wp.x, y: wp.y, text: "Comment".into() },
                    };
                    workflows[state.active_index].annotations.push(CanvasAnnotation {
                        id: uuid::Uuid::new_v4().to_string(),
                        kind,
                    });
                    state.tool = CanvasTool::Select;
                    action.dirty = true;
                }
            }

            // Draw annotations.
            let wf = &workflows[state.active_index];
            for ann in &wf.annotations {
                match &ann.kind {
                    CanvasAnnotationKind::Stroke { points, color } => {
                        let col = Color32::from_rgb(color[0], color[1], color[2]);
                        for w in points.windows(2) {
                            let a = world_to_screen(pos2(w[0][0], w[0][1]), origin, state.pan, state.zoom);
                            let b = world_to_screen(pos2(w[1][0], w[1][1]), origin, state.pan, state.zoom);
                            painter.line_segment([a, b], Stroke::new(2.2 * state.zoom, col));
                        }
                    }
                    CanvasAnnotationKind::Note { x, y, text } => {
                        let p = world_to_screen(pos2(*x, *y), origin, state.pan, state.zoom);
                        let nr = Rect::from_min_size(p, vec2(150.0 * state.zoom, 90.0 * state.zoom));
                        painter.rect_filled(nr, CornerRadius::same(8), ACCENT_AMBER());
                        painter.text(nr.min + vec2(10.0, 12.0), Align2::LEFT_TOP, text, regular_font(12.0 * state.zoom), Color32::from_rgb(0x18, 0x18, 0x1B));
                    }
                    CanvasAnnotationKind::Text { x, y, text } => {
                        let p = world_to_screen(pos2(*x, *y), origin, state.pan, state.zoom);
                        painter.text(p, Align2::LEFT_TOP, text, bold_font(15.0 * state.zoom), TEXT_PRIMARY());
                    }
                    CanvasAnnotationKind::Comment { x, y, text } => {
                        let p = world_to_screen(pos2(*x, *y), origin, state.pan, state.zoom);
                        let cr = Rect::from_min_size(p, vec2(130.0 * state.zoom, 36.0 * state.zoom));
                        painter.rect_filled(cr, CornerRadius::same(10), BG_ELEVATED());
                        painter.rect_stroke(cr, CornerRadius::same(10), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                        painter.text(cr.center(), Align2::CENTER_CENTER, text, regular_font(11.5 * state.zoom), TEXT_PRIMARY());
                    }
                }
            }
            if state.active_stroke.len() > 1 {
                for w in state.active_stroke.windows(2) {
                    let a = world_to_screen(pos2(w[0][0], w[0][1]), origin, state.pan, state.zoom);
                    let b = world_to_screen(pos2(w[1][0], w[1][1]), origin, state.pan, state.zoom);
                    painter.line_segment([a, b], Stroke::new(2.2 * state.zoom, Color32::from_rgb(0xD8, 0xB4, 0xFE)));
                }
            }

            // Draw dashed Bezier edges.
            let node_rects: std::collections::HashMap<String, Rect> = wf
                .nodes
                .iter()
                .map(|n| {
                    let sp = world_to_screen(pos2(n.x, n.y), origin, state.pan, state.zoom);
                    (n.id.clone(), Rect::from_min_size(sp, node_size(n.kind) * state.zoom))
                })
                .collect();

            for edge in &wf.edges {
                let (Some(from_r), Some(to_r)) = (node_rects.get(&edge.from_node), node_rects.get(&edge.to_node)) else {
                    continue;
                };
                let p0 = pos2(from_r.max.x + 12.0 * state.zoom, from_r.center().y);
                let p3 = pos2(to_r.min.x - 12.0 * state.zoom, to_r.center().y);
                let dx = ((p3.x - p0.x).abs() * 0.45).max(40.0 * state.zoom);
                let pts = sample_cubic_bezier(p0, pos2(p0.x + dx, p0.y), pos2(p3.x - dx, p3.y), p3, 28);
                for (i, w) in pts.windows(2).enumerate() {
                    if i % 2 == 0 {
                        painter.line_segment([w[0], w[1]], Stroke::new(1.8 * state.zoom, Color32::from_rgb(0x6E, 0x76, 0x81)));
                    }
                }
            }

            if let Some(from_id) = &state.connecting_from {
                if let (Some(from_r), Some(cursor)) = (node_rects.get(from_id), ui.input(|i| i.pointer.hover_pos())) {
                    let p0 = pos2(from_r.max.x + 12.0 * state.zoom, from_r.center().y);
                    let pts = sample_cubic_bezier(p0, pos2(p0.x + 50.0, p0.y), pos2(cursor.x - 50.0, cursor.y), cursor, 22);
                    for w in pts.windows(2) {
                        painter.line_segment([w[0], w[1]], Stroke::new(2.0, PORT_TEAL()));
                    }
                }
            }

            // Draggable Node Cards.
            let wf_mut = &mut workflows[state.active_index];
            let wf_source = wf_mut.source.clone();
            let wf_source_id = wf_mut.source_id.clone();
            let search_lc = state.search_query.trim().to_ascii_lowercase();

            for node in &mut wf_mut.nodes {
                let sz = node_size(node.kind) * state.zoom;
                let sp = world_to_screen(pos2(node.x, node.y), origin, state.pan, state.zoom);
                let nrect = Rect::from_min_size(sp, sz);

                let matched = search_lc.is_empty()
                    || node.title.to_ascii_lowercase().contains(&search_lc)
                    || node.prompt.to_ascii_lowercase().contains(&search_lc)
                    || node.output_title.to_ascii_lowercase().contains(&search_lc);
                let border_col = if !matched {
                    BORDER_SUBTLE()
                } else if !search_lc.is_empty() {
                    ACCENT_AMBER()
                } else {
                    BORDER_SUBTLE()
                };

                // Vector header label sitting above the card.
                let header_r = Rect::from_min_size(pos2(nrect.min.x, nrect.min.y - 22.0 * state.zoom), vec2(nrect.width(), 20.0 * state.zoom));
                let hresp = ui.interact(header_r, Id::new(("wf_drag", &node.id)), Sense::drag());
                if hresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::Grab);
                }
                if hresp.dragged() {
                    node.x += hresp.drag_delta().x / state.zoom;
                    node.y += hresp.drag_delta().y / state.zoom;
                    action.dirty = true;
                }
                let ic_c = pos2(header_r.min.x + 8.0 * state.zoom, header_r.center().y);
                match node.kind {
                    WorkflowNodeKind::Trigger => paint_lightning(ui.painter(), ic_c, 12.0 * state.zoom, TEXT_MUTED()),
                    WorkflowNodeKind::Agent => paint_robot(ui.painter(), ic_c, 12.0 * state.zoom, TEXT_MUTED()),
                    WorkflowNodeKind::Output => paint_paper_plane(ui.painter(), ic_c, 12.0 * state.zoom, TEXT_MUTED()),
                    WorkflowNodeKind::Condition => {
                        painter.text(ic_c, Align2::CENTER_CENTER, "◇", regular_font(12.0 * state.zoom), TEXT_MUTED());
                    }
                }
                painter.text(
                    pos2(header_r.min.x + 20.0 * state.zoom, header_r.center().y),
                    Align2::LEFT_CENTER,
                    &node.title,
                    regular_font(12.0 * state.zoom),
                    TEXT_MUTED(),
                );

                // Card body.
                painter.rect_filled(nrect, CornerRadius::same(12), BG_NODE());
                painter.rect_stroke(nrect, CornerRadius::same(12), Stroke::new(1.0, border_col), StrokeKind::Inside);

                let inner = nrect.shrink(11.0 * state.zoom);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(inner), |ui| {
                    ui.set_width(inner.width());
                    match node.kind {
                        WorkflowNodeKind::Trigger => {
                            egui::Frame::NONE
                                .fill(BG_NODE_HEADER())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::symmetric(8, 6))
                                .show(ui, |ui| {
                                    ui.set_width(inner.width() - 16.0);
                                    ui.horizontal(|ui| {
                                        let (cr, _) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::hover());
                                        paint_calendar_badge(ui.painter(), cr.center(), 13.0);
                                        ui.label(egui::RichText::new(&node.trigger_type).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                    });
                                });
                            ui.add_space(6.0);
                            ui.horizontal(|ui| {
                                pill_chip(ui, &node.recurrence);
                                ui.label(egui::RichText::new("on").font(regular_font(11.0)).color(TEXT_MUTED()));
                                pill_chip(ui, &node.days_label);
                                ui.label(egui::RichText::new("at").font(regular_font(11.0)).color(TEXT_MUTED()));
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 2))
                                    .show(ui, |ui| {
                                        if ui.add(TextEdit::singleline(&mut node.at_time).frame(false).desired_width(38.0)).changed() {
                                            action.dirty = true;
                                        }
                                    });
                            });
                            ui.add_space(10.0);
                            if node_run_button(ui, "Run now", true) {
                                if let (Some(src), Some(sid)) = (wf_source.clone(), wf_source_id.clone()) {
                                    action.run_workflow = Some((src, sid));
                                } else {
                                    action.run_local_notice = Some("Workflow triggered!".into());
                                }
                            }
                        }
                        WorkflowNodeKind::Agent => {
                            egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::same(8))
                                .show(ui, |ui| {
                                    if ui
                                        .add(
                                            TextEdit::multiline(&mut node.prompt)
                                                .hint_text("Prompt instructions...")
                                                .frame(false)
                                                .desired_rows(3)
                                                .desired_width(inner.width() - 16.0),
                                        )
                                        .changed()
                                    {
                                        action.dirty = true;
                                    }
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Min), |ui| {
                                        ui.label(egui::RichText::new("{}").font(mono_font(10.5)).color(TEXT_FAINT()));
                                    });
                                });
                            ui.add_space(8.0);
                            ui.horizontal(|ui| {
                                let (ar, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                                paint_clay_avatar(
                                    ui.ctx(),
                                    ui.painter(),
                                    ar,
                                    Some(&node.agent_shape),
                                    Some(&node.agent_color),
                                    AvatarExpression::Idle,
                                    time,
                                    0.0,
                                );
                                egui::ComboBox::from_id_salt(("wf_ag", &node.id))
                                    .selected_text(egui::RichText::new(&node.agent_name).font(regular_font(11.0)))
                                    .width(98.0)
                                    .show_ui(ui, |ui| {
                                        for ag in agents {
                                            if ui.selectable_label(node.agent_id == ag.id, &ag.name).clicked() {
                                                node.agent_id = ag.id.clone();
                                                node.agent_name = ag.name.clone();
                                                action.dirty = true;
                                            }
                                        }
                                    });
                                let mshort: String = node.model_label.chars().take(16).collect();
                                ui.label(egui::RichText::new(mshort).font(regular_font(10.5)).color(TEXT_MUTED()));
                            });
                            ui.add_space(6.0);
                            if node_run_button(ui, "Run step", true) {
                                action.run_local_notice = Some(format!("Running step: {}", node.agent_name));
                            }
                        }
                        WorkflowNodeKind::Output => {
                            egui::Frame::NONE
                                .fill(BG_NODE_HEADER())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::symmetric(8, 6))
                                .show(ui, |ui| {
                                    ui.set_width(inner.width() - 16.0);
                                    ui.horizontal(|ui| {
                                        let (br, _) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::hover());
                                        paint_bell_badge(ui.painter(), br.center(), 13.0);
                                        ui.label(egui::RichText::new(&node.output_type).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                    });
                                });
                            ui.add_space(8.0);
                            ui.horizontal(|ui| {
                                ui.label(egui::RichText::new("Title").font(regular_font(11.5)).color(TEXT_MUTED()));
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 3))
                                    .show(ui, |ui| {
                                        if ui.add(TextEdit::singleline(&mut node.output_title).frame(false).desired_width(inner.width() - 56.0)).changed() {
                                            action.dirty = true;
                                        }
                                    });
                            });
                            ui.add_space(6.0);
                            egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(6))
                                .inner_margin(egui::Margin::symmetric(6, 4))
                                .show(ui, |ui| {
                                    if ui
                                        .add(
                                            TextEdit::singleline(&mut node.output_body)
                                                .hint_text("Sends the input when empty")
                                                .frame(false)
                                                .desired_width(inner.width() - 12.0),
                                        )
                                        .changed()
                                    {
                                        action.dirty = true;
                                    }
                                });
                            ui.add_space(8.0);
                            if node_run_button(ui, "Run step", false) {
                                action.run_local_notice = Some(format!("Output ready: {}", node.output_title));
                            }
                        }
                        WorkflowNodeKind::Condition => {
                            ui.label(egui::RichText::new("Condition expression").font(regular_font(11.0)).color(TEXT_MUTED()));
                            ui.add_space(4.0);
                            egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(6))
                                .inner_margin(egui::Margin::symmetric(6, 4))
                                .show(ui, |ui| {
                                    if ui.add(TextEdit::singleline(&mut node.condition_expr).frame(false).desired_width(inner.width() - 12.0)).changed() {
                                        action.dirty = true;
                                    }
                                });
                            ui.add_space(10.0);
                            if node_run_button(ui, "Test rule", false) {
                                action.run_local_notice = Some("Condition evaluated: true".into());
                            }
                        }
                    }
                });

                // Circular teal 'T' ports.
                let has_in = node.kind != WorkflowNodeKind::Trigger;
                let has_out = node.kind != WorkflowNodeKind::Output;
                if has_in {
                    let pc = pos2(nrect.min.x - 12.0 * state.zoom, nrect.center().y);
                    let pr = Rect::from_center_size(pc, vec2(22.0, 22.0) * state.zoom);
                    painter.circle_filled(pc, 10.5 * state.zoom, with_alpha(PORT_TEAL(), 165));
                    painter.circle_stroke(pc, 10.5 * state.zoom, Stroke::new(1.0, Color32::from_rgb(0x6E, 0xA8, 0xB8)));
                    painter.text(pc, Align2::CENTER_CENTER, "T", bold_font(10.0 * state.zoom), TEXT_PRIMARY());
                    let presp = ui.interact(pr, Id::new(("port_in", &node.id)), Sense::click());
                    if presp.clicked() {
                        if let Some(from_id) = state.connecting_from.take() {
                            if from_id != node.id {
                                wf_mut.edges.push(WorkflowEdge {
                                    id: uuid::Uuid::new_v4().to_string(),
                                    from_node: from_id,
                                    to_node: node.id.clone(),
                                });
                                action.dirty = true;
                            }
                        }
                    }
                }
                if has_out {
                    let pc = pos2(nrect.max.x + 12.0 * state.zoom, nrect.center().y);
                    let pr = Rect::from_center_size(pc, vec2(22.0, 22.0) * state.zoom);
                    painter.circle_filled(pc, 10.5 * state.zoom, with_alpha(PORT_TEAL(), 165));
                    painter.circle_stroke(pc, 10.5 * state.zoom, Stroke::new(1.0, Color32::from_rgb(0x6E, 0xA8, 0xB8)));
                    painter.text(pc, Align2::CENTER_CENTER, "T", bold_font(10.0 * state.zoom), TEXT_PRIMARY());
                    let presp = ui.interact(pr, Id::new(("port_out", &node.id)), Sense::click());
                    if presp.clicked() {
                        state.connecting_from = Some(node.id.clone());
                    }
                }
            }

            if ui.input(|i| i.key_pressed(egui::Key::Escape)) {
                state.connecting_from = None;
                state.add_menu_open = false;
            }

            // 3. Top-left overlay: "All workflows [N] ▾".
            let all_pos = pos2(canvas_rect.min.x + 16.0, canvas_rect.min.y + 12.0);
            egui::Area::new(Id::new("wf_all_overlay"))
                .order(egui::Order::Foreground)
                .fixed_pos(all_pos)
                .show(ctx, |ui| {
                    let br = ui.allocate_exact_size(vec2(138.0, 28.0), Sense::click());
                    ui.painter().rect_filled(br.0, CornerRadius::same(9), with_alpha(BG_CARD(), 235));
                    ui.painter().rect_stroke(br.0, CornerRadius::same(9), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                    paint_grid(ui.painter(), pos2(br.0.min.x + 15.0, br.0.center().y), 11.0, TEXT_MUTED());
                    ui.painter().text(pos2(br.0.min.x + 28.0, br.0.center().y), Align2::LEFT_CENTER, format!("All workflows  {wf_count}"), regular_font(11.5), TEXT_SECONDARY());
                    if br.1.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if br.1.clicked() {
                        state.all_dropdown_open = !state.all_dropdown_open;
                    }
                    if state.all_dropdown_open {
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_STRONG()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::same(8))
                            .show(ui, |ui| {
                                ui.set_min_width(180.0);
                                for (idx, w) in workflows.iter().enumerate() {
                                    if ui.selectable_label(state.active_index == idx, &w.name).clicked() {
                                        state.active_index = idx;
                                        state.all_dropdown_open = false;
                                    }
                                }
                            });
                    }
                });

            if state.show_search {
                egui::Area::new(Id::new("wf_search_box"))
                    .order(egui::Order::Foreground)
                    .fixed_pos(pos2(canvas_rect.center().x - 110.0, canvas_rect.min.y + 12.0))
                    .show(ctx, |ui| {
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_STRONG()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::symmetric(10, 6))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    ui.add(TextEdit::singleline(&mut state.search_query).hint_text("Search nodes...").desired_width(160.0));
                                    let (xr, xresp) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::click());
                                    paint_close(ui.painter(), xr.center(), 9.0, TEXT_MUTED());
                                    if xresp.clicked() {
                                        state.show_search = false;
                                        state.search_query.clear();
                                    }
                                });
                            });
                    });
            }

            // 4. Bottom Floating Controls (pinned cleanly 18px above canvas bottom).
            let bottom_y = canvas_rect.max.y - 52.0;

            // Bottom-left zoom pill.
            egui::Area::new(Id::new("wf_zoom_pill"))
                .order(egui::Order::Foreground)
                .fixed_pos(pos2(canvas_rect.min.x + 16.0, bottom_y))
                .show(ctx, |ui| {
                    egui::Frame::NONE
                        .fill(with_alpha(BG_CARD(), 240))
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(18))
                        .inner_margin(egui::Margin::symmetric(8, 5))
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                let (mr, mresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                                paint_minus(ui.painter(), mr.center(), 10.0, TEXT_MUTED());
                                if mresp.clicked() {
                                    state.zoom = (state.zoom - 0.1).max(0.45);
                                }
                                ui.label(egui::RichText::new(format!("{}%", (state.zoom * 100.0).round() as u32)).font(regular_font(11.5)).color(TEXT_PRIMARY()));
                                let (pr, presp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                                paint_plus(ui.painter(), pr.center(), 10.0, TEXT_MUTED());
                                if presp.clicked() {
                                    state.zoom = (state.zoom + 0.1).min(2.0);
                                }
                                let (fr, fresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                                paint_fit_view(ui.painter(), fr.center(), 12.0, TEXT_MUTED());
                                if fresp.on_hover_text("Reset view").clicked() {
                                    state.zoom = 1.0;
                                    state.pan = vec2(10.0, 36.0);
                                }
                                let (mmr, mmresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                                paint_minimap(ui.painter(), mmr.center(), 12.0, if state.show_minimap { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if mmresp.on_hover_text("Toggle minimap").clicked() {
                                    state.show_minimap = !state.show_minimap;
                                }
                            });
                        });
                });

            // Bottom-center tool dock with crisp vector icons & white '+ Add node' pill.
            let dock_w = 344.0;
            egui::Area::new(Id::new("wf_tool_dock"))
                .order(egui::Order::Foreground)
                .fixed_pos(pos2(canvas_rect.center().x - dock_w * 0.5, bottom_y - 3.0))
                .show(ctx, |ui| {
                    egui::Frame::NONE
                        .fill(with_alpha(BG_CARD(), 244))
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(22))
                        .inner_margin(egui::Margin::symmetric(8, 5))
                        .show(ui, |ui| {
                            ui.horizontal(|ui| {
                                let tools = [
                                    (CanvasTool::Select, "Select"),
                                    (CanvasTool::Hand, "Pan canvas"),
                                    (CanvasTool::Pencil, "Draw"),
                                    (CanvasTool::Note, "Sticky note"),
                                    (CanvasTool::Comment, "Comment"),
                                    (CanvasTool::Text, "Text label"),
                                    (CanvasTool::Search, "Search nodes"),
                                ];
                                for (t, tip) in tools {
                                    let active = state.tool == t || (t == CanvasTool::Search && state.show_search);
                                    let (tr, tresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                                    if active {
                                        ui.painter().rect_filled(tr, CornerRadius::same(8), BG_ELEVATED());
                                    } else if tresp.hovered() {
                                        ui.painter().rect_filled(tr, CornerRadius::same(8), with_alpha(Color32::WHITE, 12));
                                    }
                                    let col = if active { TEXT_PRIMARY() } else { TEXT_MUTED() };
                                    match t {
                                        CanvasTool::Select => paint_pointer(ui.painter(), tr.center(), 13.0, col),
                                        CanvasTool::Hand => paint_hand(ui.painter(), tr.center(), 13.0, col),
                                        CanvasTool::Pencil => paint_pencil(ui.painter(), tr.center(), 13.0, col),
                                        CanvasTool::Note => paint_sticky_note(ui.painter(), tr.center(), 13.0, ACCENT_AMBER()),
                                        CanvasTool::Comment => paint_comment(ui.painter(), tr.center(), 13.0, Color32::from_rgb(0xE4, 0xE4, 0xEA)),
                                        CanvasTool::Text => {
                                            ui.painter().text(tr.center(), Align2::CENTER_CENTER, "T", bold_font(13.0), col);
                                        }
                                        CanvasTool::Search => paint_search(ui.painter(), tr.center(), 12.5, col),
                                    }
                                    if tresp.on_hover_text(tip).clicked() {
                                        if t == CanvasTool::Search {
                                            state.show_search = !state.show_search;
                                        } else {
                                            state.tool = t;
                                        }
                                    }
                                }

                                let (ar, aresp) = ui.allocate_exact_size(vec2(92.0, 28.0), Sense::click());
                                ui.painter().rect_filled(ar, CornerRadius::same(14), ACCENT_WHITE_BTN());
                                paint_plus(ui.painter(), pos2(ar.min.x + 15.0, ar.center().y), 10.0, ACCENT_WHITE_BTN_TEXT());
                                ui.painter().text(pos2(ar.min.x + 26.0, ar.center().y), Align2::LEFT_CENTER, "Add node", bold_font(11.5), ACCENT_WHITE_BTN_TEXT());
                                if aresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                if aresp.clicked() {
                                    state.add_menu_open = !state.add_menu_open;
                                }
                            });
                        });

                    if state.add_menu_open {
                        ui.add_space(4.0);
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_STRONG()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::same(8))
                            .show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    for (kind, label) in [
                                        (WorkflowNodeKind::Trigger, "Trigger"),
                                        (WorkflowNodeKind::Agent, "Agent"),
                                        (WorkflowNodeKind::Output, "Output"),
                                        (WorkflowNodeKind::Condition, "Condition"),
                                    ] {
                                        if ui.button(label).clicked() {
                                            let wf = &mut workflows[state.active_index];
                                            wf.nodes.push(WorkflowNode {
                                                id: uuid::Uuid::new_v4().to_string(),
                                                kind,
                                                title: label.to_string(),
                                                x: 220.0 + (wf.nodes.len() as f32 * 40.0),
                                                y: 120.0 + (wf.nodes.len() as f32 * 30.0),
                                                ..Default::default()
                                            });
                                            state.add_menu_open = false;
                                            action.dirty = true;
                                        }
                                    }
                                });
                            });
                    }
                });

            // Bottom-right workflow switcher pill.
            let active_name = workflows[state.active_index].name.clone();
            egui::Area::new(Id::new("wf_bottom_switcher"))
                .order(egui::Order::Foreground)
                .fixed_pos(pos2(canvas_rect.max.x - 166.0, bottom_y))
                .show(ctx, |ui| {
                    let (sr, sresp) = ui.allocate_exact_size(vec2(148.0, 32.0), Sense::click());
                    ui.painter().rect_filled(sr, CornerRadius::same(16), with_alpha(BG_CARD(), 240));
                    ui.painter().rect_stroke(sr, CornerRadius::same(16), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                    ui.painter().circle_filled(pos2(sr.min.x + 16.0, sr.center().y), 3.5, ACCENT_BLUE());
                    ui.painter().text(pos2(sr.min.x + 28.0, sr.center().y), Align2::LEFT_CENTER, &active_name, regular_font(12.0), TEXT_PRIMARY());
                    paint_chevron_up(ui.painter(), pos2(sr.max.x - 16.0, sr.center().y), 10.0, TEXT_MUTED());
                    if sresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if sresp.clicked() {
                        state.active_index = (state.active_index + 1) % workflows.len();
                    }
                });

            if state.show_minimap {
                let mm = Rect::from_min_size(pos2(canvas_rect.max.x - 172.0, bottom_y - 110.0), vec2(156.0, 96.0));
                painter.rect_filled(mm, CornerRadius::same(10), with_alpha(BG_CARD(), 225));
                painter.rect_stroke(mm, CornerRadius::same(10), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                for n in &workflows[state.active_index].nodes {
                    let nx = mm.min.x + 12.0 + (n.x / 1200.0).clamp(0.0, 1.0) * (mm.width() - 36.0);
                    let ny = mm.min.y + 12.0 + (n.y / 600.0).clamp(0.0, 1.0) * (mm.height() - 28.0);
                    let col = match n.kind {
                        WorkflowNodeKind::Trigger => ACCENT_AMBER(),
                        WorkflowNodeKind::Agent => ACCENT_BLUE(),
                        WorkflowNodeKind::Output => ACCENT_GREEN(),
                        WorkflowNodeKind::Condition => PORT_TEAL(),
                    };
                    painter.rect_filled(Rect::from_min_size(pos2(nx, ny), vec2(22.0, 12.0)), CornerRadius::same(3), with_alpha(col, 180));
                }
            }
        });

    action
}

fn pill_chip(ui: &mut egui::Ui, label: &str) {
    egui::Frame::NONE
        .fill(BG_INPUT())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(6))
        .inner_margin(egui::Margin::symmetric(6, 3))
        .show(ui, |ui| {
            ui.label(egui::RichText::new(label).font(regular_font(11.0)).color(TEXT_PRIMARY()));
        });
}

fn node_run_button(ui: &mut egui::Ui, label: &str, primary: bool) -> bool {
    let fill = if primary { ACCENT_WHITE_BTN() } else { BG_ELEVATED() };
    let fg = if primary { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() };
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 30.0), Sense::click());
    ui.painter().rect_filled(r, CornerRadius::same(8), fill);
    ui.painter().text(pos2(r.center().x - 8.0, r.center().y), Align2::CENTER_CENTER, label, bold_font(12.0), fg);
    paint_play(ui.painter(), pos2(r.center().x + 32.0, r.center().y), 10.0, fg);
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    resp.clicked()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cubic_bezier_samples_endpoints_accurately() {
        let p0 = pos2(0.0, 0.0);
        let p1 = pos2(50.0, 0.0);
        let p2 = pos2(50.0, 100.0);
        let p3 = pos2(100.0, 100.0);
        let pts = sample_cubic_bezier(p0, p1, p2, p3, 16);
        assert_eq!(pts.len(), 17);
        assert_eq!(pts[0], p0);
        assert_eq!(pts[16], p3);
        assert!((pts[8].x - 50.0).abs() < 0.01);
        assert!((pts[8].y - 50.0).abs() < 0.01);
    }
}
