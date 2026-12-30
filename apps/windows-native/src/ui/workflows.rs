use crate::models::{
    CanvasAnnotation, CanvasAnnotationKind, CanvasTool, ConnectedAppsResponse, InboxRoom,
    MailAccountInfo, ModelsCatalogResponse, Project, TeamConversation, Teammate, WorkflowEdge,
    WorkflowGraph, WorkflowNode, WorkflowNodeKind, WorkflowNodeRunState, WorkflowStepLog,
    WorkflowTriggerRecord,
};
use crate::theme::{
    bold_font, medium_font, mono_font, paint_curved_canvas, paint_status_pill, regular_font,
    with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_HOVER, BG_INPUT, BG_NODE,
    BG_NODE_HEADER, BG_RAIL, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, PORT_TEAL,
    SHELL_GUTTER, TABBAR_HEIGHT, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{
    paint_arrow_left, paint_arrow_right, paint_bell_badge, paint_calendar_badge, paint_chevron_up,
    paint_close, paint_comment, paint_copy, paint_fit_view, paint_grid, paint_hand,
    paint_lightning, paint_minimap, paint_minus, paint_paper_plane, paint_pause, paint_pencil,
    paint_play, paint_plus, paint_pointer, paint_robot, paint_search, paint_sticky_note,
    paint_stop_square, paint_trash, paint_workflow_branch,
};
use crate::ui::mascots::paint_clay_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Pos2, Rect, Sense, Stroke,
    StrokeKind, TextEdit, Vec2,
};
use std::collections::HashMap;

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
    pub templates_menu_open: bool,
    pub all_dropdown_open: bool,
    pub search_query: String,
    pub show_search: bool,
    pub renaming_workflow: bool,
    pub confirm_delete_workflow: bool,
    pub editing_annotation_id: Option<String>,
    pub show_run_log: bool,
    pub running_workflow_id: Option<String>,
    pub active_run_id: Option<String>,
    pub node_statuses: HashMap<String, WorkflowStepLog>,
    pub run_logs: Vec<WorkflowStepLog>,
    pub last_run_summary: Option<(bool, String)>,
}

impl Default for WorkflowEditorState {
    fn default() -> Self {
        Self {
            active_index: 0,
            pan: vec2(18.0, 42.0),
            zoom: 1.0,
            tool: CanvasTool::Select,
            connecting_from: None,
            active_stroke: Vec::new(),
            show_minimap: false,
            add_menu_open: false,
            templates_menu_open: false,
            all_dropdown_open: false,
            search_query: String::new(),
            show_search: false,
            renaming_workflow: false,
            confirm_delete_workflow: false,
            editing_annotation_id: None,
            show_run_log: false,
            running_workflow_id: None,
            active_run_id: None,
            node_statuses: HashMap::new(),
            run_logs: Vec::new(),
            last_run_summary: None,
        }
    }
}

#[derive(Debug, Default)]
pub struct WorkflowAction {
    pub dirty: bool,
    pub toggle_enabled: Option<(usize, bool)>,
    pub sync_schedule_index: Option<usize>,
    pub test_trigger_index: Option<usize>,
    pub delete_schedule: Option<(String, String)>,
    pub delete_trigger_workflow_id: Option<String>,
    pub run_workflow_graph: Option<(usize, Option<String>)>,
    pub run_single_node: Option<(usize, String)>,
    pub stop_run: bool,
    pub fetch_logo_urls: Vec<String>,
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

fn node_size(node: &WorkflowNode) -> Vec2 {
    match node.kind {
        WorkflowNodeKind::Trigger => match crate::workflow_runner::canonical_trigger_type(&node.trigger_type) {
            "app_event" => vec2(314.0, 294.0),
            "webhook" => vec2(308.0, 266.0),
            "mail_received" | "inbox_message" | "coding_finished" => vec2(302.0, 256.0),
            _ => vec2(276.0, 206.0),
        },
        WorkflowNodeKind::Agent => vec2(310.0, 272.0),
        WorkflowNodeKind::Output => vec2(284.0, 236.0),
        WorkflowNodeKind::Condition => vec2(270.0, 174.0),
        WorkflowNodeKind::HttpRequest => vec2(296.0, 224.0),
        WorkflowNodeKind::Transform => vec2(276.0, 186.0),
        WorkflowNodeKind::CodingTask => vec2(308.0, 248.0),
        WorkflowNodeKind::Delay => vec2(252.0, 152.0),
    }
}

fn app_event_options_for(app_slug: &str) -> &'static [(&'static str, &'static str)] {
    match app_slug.trim().to_ascii_lowercase().as_str() {
        "gmail" => &[("new_email", "New email received"), ("custom", "Custom read tool")],
        "slack" => &[("new_message", "New channel message"), ("custom", "Custom read tool")],
        "github" => &[
            ("new_issue", "New issue opened"),
            ("new_pr", "New pull request"),
            ("custom", "Custom read tool"),
        ],
        "googlecalendar" => &[("new_event", "New / upcoming event"), ("custom", "Custom read tool")],
        "notion" => &[("page_updated", "Page or DB updated"), ("custom", "Custom read tool")],
        "linear" => &[("new_issue", "New Linear issue"), ("custom", "Custom read tool")],
        "shopify" => &[("new_order", "New store order"), ("custom", "Custom read tool")],
        "hubspot" => &[("new_contact", "New CRM contact"), ("custom", "Custom read tool")],
        "discord" => &[("new_message", "New Discord message"), ("custom", "Custom read tool")],
        "googledrive" => &[("new_file", "New / updated file"), ("custom", "Custom read tool")],
        "mail" => &[("new_email", "New mailbox email"), ("custom", "Custom read tool")],
        _ => &[("new_item", "New item / update"), ("custom", "Custom read tool")],
    }
}

fn default_app_event_for(app_slug: &str) -> &'static str {
    app_event_options_for(app_slug)[0].0
}

fn app_event_label(app_slug: &str, event_key: &str) -> &'static str {
    let opts = app_event_options_for(app_slug);
    opts.iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(event_key))
        .map(|(_, l)| *l)
        .unwrap_or(opts[0].1)
}

fn auto_layout_workflow(wf: &mut WorkflowGraph) {
    let order = crate::workflow_runner::execution_order(wf, None)
        .unwrap_or_else(|_| wf.nodes.iter().map(|n| n.id.clone()).collect());
    let mut incoming: HashMap<&str, Vec<&str>> = HashMap::new();
    for e in &wf.edges {
        incoming.entry(e.to_node.as_str()).or_default().push(e.from_node.as_str());
    }
    let mut col_of: HashMap<String, usize> = HashMap::new();
    for id in &order {
        let col = incoming
            .get(id.as_str())
            .map(|ps| ps.iter().filter_map(|p| col_of.get(*p)).max().map(|c| c + 1).unwrap_or(0))
            .unwrap_or(0);
        col_of.insert(id.clone(), col);
    }
    let mut row_counts: HashMap<usize, usize> = HashMap::new();
    for id in &order {
        let col = col_of.get(id).copied().unwrap_or(0);
        let row = *row_counts.entry(col).or_insert(0);
        *row_counts.get_mut(&col).unwrap() += 1;
        if let Some(n) = wf.nodes.iter_mut().find(|n| &n.id == id) {
            n.x = 64.0 + col as f32 * 364.0;
            n.y = 90.0 + row as f32 * 290.0;
        }
    }
}

fn build_workflow_template(
    template_id: &str,
    agents: &[Teammate],
    projects: &[Project],
    inbox_rooms: &[InboxRoom],
    default_provider: &str,
    default_model: &str,
) -> WorkflowGraph {
    let tid = || format!("n-{}", uuid::Uuid::new_v4().simple());
    let eid = || format!("e-{}", uuid::Uuid::new_v4().simple());
    let first_ag = agents.first();
    let first_proj = projects.first().map(|p| p.path.clone()).unwrap_or_default();
    let first_room = inbox_rooms.first().map(|r| r.id.clone()).unwrap_or_default();
    match template_id {
        "app_event_triage" => {
            let t = tid();
            let a = tid();
            let c = tid();
            let o = tid();
            WorkflowGraph {
                id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                name: "Connected App Event Triage".into(),
                enabled: false,
                source: None,
                source_id: None,
                nodes: vec![
                    WorkflowNode {
                        id: t.clone(),
                        kind: WorkflowNodeKind::Trigger,
                        title: "App Trigger".into(),
                        x: 64.0,
                        y: 120.0,
                        trigger_type: "App Event".into(),
                        trigger_app_slug: "gmail".into(),
                        trigger_app_name: "Gmail".into(),
                        trigger_app_event: "new_email".into(),
                        trigger_poll_minutes: 5,
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: a.clone(),
                        kind: WorkflowNodeKind::Agent,
                        title: "Agent".into(),
                        x: 430.0,
                        y: 120.0,
                        prompt: "Triage this incoming app event, extract key details and priority, and draft a concise action summary:\n\n{{input}}".into(),
                        agent_id: first_ag.map(|x| x.id.clone()).unwrap_or_default(),
                        agent_name: first_ag.map(|x| x.name.clone()).unwrap_or_else(|| "Assistant".into()),
                        agent_color: first_ag.and_then(|x| x.avatar.color.clone()).unwrap_or_else(|| "#60a5fa".into()),
                        agent_shape: first_ag.and_then(|x| x.avatar.shape.clone()).unwrap_or_else(|| "pill".into()),
                        model_provider: default_provider.to_string(),
                        model_label: default_model.to_string(),
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: c.clone(),
                        kind: WorkflowNodeKind::Condition,
                        title: "Condition".into(),
                        x: 795.0,
                        y: 165.0,
                        condition_expr: "not_empty".into(),
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: o.clone(),
                        kind: WorkflowNodeKind::Output,
                        title: "Output".into(),
                        x: 1130.0,
                        y: 135.0,
                        output_type: if first_room.is_empty() { "Notification".into() } else { "Shared Inbox".into() },
                        output_inbox_room_id: first_room,
                        output_title: "App Event Alert".into(),
                        ..Default::default()
                    },
                ],
                edges: vec![
                    WorkflowEdge { id: eid(), from_node: t, to_node: a.clone() },
                    WorkflowEdge { id: eid(), from_node: a, to_node: c.clone() },
                    WorkflowEdge { id: eid(), from_node: c, to_node: o },
                ],
                annotations: Vec::new(),
            }
        }
        "webhook_automation" => {
            let t = tid();
            let tr = tid();
            let a = tid();
            let o = tid();
            WorkflowGraph {
                id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                name: "Webhook Automation".into(),
                enabled: false,
                source: None,
                source_id: None,
                nodes: vec![
                    WorkflowNode {
                        id: t.clone(),
                        kind: WorkflowNodeKind::Trigger,
                        title: "Webhook Trigger".into(),
                        x: 64.0,
                        y: 130.0,
                        trigger_type: "Webhook".into(),
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: tr.clone(),
                        kind: WorkflowNodeKind::Transform,
                        title: "Transform".into(),
                        x: 425.0,
                        y: 165.0,
                        transform_op: "Template".into(),
                        transform_arg: "Incoming webhook payload ({{date}}):\n\n{{input}}".into(),
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: a.clone(),
                        kind: WorkflowNodeKind::Agent,
                        title: "Agent".into(),
                        x: 770.0,
                        y: 120.0,
                        prompt: "Analyze this incoming webhook event and produce a clean actionable summary:\n\n{{input}}".into(),
                        agent_id: first_ag.map(|x| x.id.clone()).unwrap_or_default(),
                        agent_name: first_ag.map(|x| x.name.clone()).unwrap_or_else(|| "Assistant".into()),
                        agent_color: first_ag.and_then(|x| x.avatar.color.clone()).unwrap_or_else(|| "#34d399".into()),
                        agent_shape: first_ag.and_then(|x| x.avatar.shape.clone()).unwrap_or_else(|| "orb".into()),
                        model_provider: default_provider.to_string(),
                        model_label: default_model.to_string(),
                        ..Default::default()
                    },
                    WorkflowNode {
                        id: o.clone(),
                        kind: WorkflowNodeKind::Output,
                        title: "Output".into(),
                        x: 1135.0,
                        y: 135.0,
                        output_type: "Notification".into(),
                        output_title: "Webhook Processed".into(),
                        ..Default::default()
                    },
                ],
                edges: vec![
                    WorkflowEdge { id: eid(), from_node: t, to_node: tr.clone() },
                    WorkflowEdge { id: eid(), from_node: tr, to_node: a.clone() },
                    WorkflowEdge { id: eid(), from_node: a, to_node: o },
                ],
                annotations: Vec::new(),
            }
        }
        "api_alert" => {
            let t = tid();
            let h = tid();
            let c = tid();
            let o = tid();
            WorkflowGraph {
                id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                name: "API Check & Alert".into(),
                enabled: false,
                source: None,
                source_id: None,
                nodes: vec![
                    WorkflowNode { id: t.clone(), kind: WorkflowNodeKind::Trigger, title: "Trigger".into(), x: 64.0, y: 150.0, recurrence: "Interval".into(), days_label: "30m".into(), ..Default::default() },
                    WorkflowNode { id: h.clone(), kind: WorkflowNodeKind::HttpRequest, title: "HTTP / API".into(), x: 420.0, y: 140.0, http_method: "GET".into(), http_url: "https://api.github.com/zen".into(), ..Default::default() },
                    WorkflowNode { id: c.clone(), kind: WorkflowNodeKind::Condition, title: "Condition".into(), x: 785.0, y: 160.0, condition_expr: "not_empty".into(), ..Default::default() },
                    WorkflowNode { id: o.clone(), kind: WorkflowNodeKind::Output, title: "Output".into(), x: 1125.0, y: 145.0, output_type: "Notification".into(), output_title: "API Status".into(), ..Default::default() },
                ],
                edges: vec![
                    WorkflowEdge { id: eid(), from_node: t, to_node: h.clone() },
                    WorkflowEdge { id: eid(), from_node: h, to_node: c.clone() },
                    WorkflowEdge { id: eid(), from_node: c, to_node: o },
                ],
                annotations: Vec::new(),
            }
        }
        "code_review_inbox" => {
            let t = tid();
            let code = tid();
            let tr = tid();
            let o = tid();
            WorkflowGraph {
                id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                name: "Code Review → Inbox".into(),
                enabled: false,
                source: None,
                source_id: None,
                nodes: vec![
                    WorkflowNode { id: t.clone(), kind: WorkflowNodeKind::Trigger, title: "Trigger".into(), x: 64.0, y: 150.0, recurrence: "Weekdays".into(), days_label: "Mon–Fri".into(), at_time: "09:00".into(), ..Default::default() },
                    WorkflowNode { id: code.clone(), kind: WorkflowNodeKind::CodingTask, title: "Coding Agent".into(), x: 420.0, y: 130.0, coding_project_path: first_proj, coding_mode: "agent".into(), prompt: "Run the test suite, inspect git status, and summarize any issues or TODOs.".into(), ..Default::default() },
                    WorkflowNode { id: tr.clone(), kind: WorkflowNodeKind::Transform, title: "Transform".into(), x: 790.0, y: 155.0, transform_op: "Template".into(), transform_arg: "Daily Code Check ({{date}}):\n\n{{input}}".into(), ..Default::default() },
                    WorkflowNode { id: o.clone(), kind: WorkflowNodeKind::Output, title: "Output".into(), x: 1140.0, y: 135.0, output_type: if first_room.is_empty() { "Notification".into() } else { "Shared Inbox".into() }, output_inbox_room_id: first_room, output_title: "Daily Code Review".into(), ..Default::default() },
                ],
                edges: vec![
                    WorkflowEdge { id: eid(), from_node: t, to_node: code.clone() },
                    WorkflowEdge { id: eid(), from_node: code, to_node: tr.clone() },
                    WorkflowEdge { id: eid(), from_node: tr, to_node: o },
                ],
                annotations: Vec::new(),
            }
        }
        "research_widget" => {
            let t = tid();
            let a = tid();
            let d = tid();
            let o = tid();
            WorkflowGraph {
                id: format!("wf-{}", uuid::Uuid::new_v4().simple()),
                name: "Research → Widget".into(),
                enabled: false,
                source: None,
                source_id: None,
                nodes: vec![
                    WorkflowNode { id: t.clone(), kind: WorkflowNodeKind::Trigger, title: "Trigger".into(), x: 64.0, y: 150.0, ..Default::default() },
                    WorkflowNode {
                        id: a.clone(),
                        kind: WorkflowNodeKind::Agent,
                        title: "Agent".into(),
                        x: 420.0,
                        y: 120.0,
                        prompt: "Research the top 5 updates in our industry today and write a concise markdown brief.".into(),
                        agent_id: first_ag.map(|x| x.id.clone()).unwrap_or_default(),
                        agent_name: first_ag.map(|x| x.name.clone()).unwrap_or_else(|| "Assistant".into()),
                        agent_color: first_ag.and_then(|x| x.avatar.color.clone()).unwrap_or_else(|| "#8b5cf6".into()),
                        agent_shape: first_ag.and_then(|x| x.avatar.shape.clone()).unwrap_or_else(|| "orb".into()),
                        model_provider: default_provider.to_string(),
                        model_label: default_model.to_string(),
                        ..Default::default()
                    },
                    WorkflowNode { id: d.clone(), kind: WorkflowNodeKind::Delay, title: "Delay".into(), x: 790.0, y: 175.0, delay_seconds: 3, ..Default::default() },
                    WorkflowNode { id: o.clone(), kind: WorkflowNodeKind::Output, title: "Output".into(), x: 1110.0, y: 140.0, output_type: "Pinned widget".into(), output_title: "Daily Research Brief".into(), ..Default::default() },
                ],
                edges: vec![
                    WorkflowEdge { id: eid(), from_node: t, to_node: a.clone() },
                    WorkflowEdge { id: eid(), from_node: a, to_node: d.clone() },
                    WorkflowEdge { id: eid(), from_node: d, to_node: o },
                ],
                annotations: Vec::new(),
            }
        }
        _ => WorkflowGraph::new_starter(1, agents, default_provider, default_model),
    }
}

fn world_to_screen(p: Pos2, origin: Pos2, pan: Vec2, zoom: f32) -> Pos2 {
    pos2(origin.x + (p.x + pan.x) * zoom, origin.y + (p.y + pan.y) * zoom)
}

fn screen_to_world(p: Pos2, origin: Pos2, pan: Vec2, zoom: f32) -> Pos2 {
    pos2((p.x - origin.x) / zoom - pan.x, (p.y - origin.y) / zoom - pan.y)
}

fn status_color(st: WorkflowNodeRunState) -> Color32 {
    match st {
        WorkflowNodeRunState::Idle => TEXT_FAINT(),
        WorkflowNodeRunState::Running => ACCENT_BLUE(),
        WorkflowNodeRunState::Done => ACCENT_GREEN(),
        WorkflowNodeRunState::Skipped => ACCENT_AMBER(),
        WorkflowNodeRunState::Failed => ACCENT_RED(),
    }
}

fn status_label(st: WorkflowNodeRunState) -> &'static str {
    match st {
        WorkflowNodeRunState::Idle => "Idle",
        WorkflowNodeRunState::Running => "Running",
        WorkflowNodeRunState::Done => "Done",
        WorkflowNodeRunState::Skipped => "Skipped",
        WorkflowNodeRunState::Failed => "Failed",
    }
}

fn format_duration(ms: u64) -> String {
    if ms < 1000 {
        format!("{ms}ms")
    } else {
        format!("{:.1}s", ms as f64 / 1000.0)
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_workflows(
    ctx: &egui::Context,
    state: &mut WorkflowEditorState,
    workflows: &mut Vec<WorkflowGraph>,
    agents: &[Teammate],
    conversations: &[TeamConversation],
    models: Option<&ModelsCatalogResponse>,
    mail_accounts: &[MailAccountInfo],
    projects: &[Project],
    inbox_rooms: &[InboxRoom],
    connected_apps: Option<&ConnectedAppsResponse>,
    workflow_triggers: &[WorkflowTriggerRecord],
    app_logos: &mut AppLogoCache,
    time: f64,
) -> WorkflowAction {
    let mut action = WorkflowAction::default();
    if workflows.is_empty() {
        let def_prov = models
            .and_then(|m| m.effective_provider())
            .unwrap_or_default();
        let def_mod = models
            .and_then(|m| m.effective_model())
            .unwrap_or_else(|| "Default model".into());
        workflows.push(WorkflowGraph::new_starter(1, agents, &def_prov, &def_mod));
    }
    if state.active_index >= workflows.len() {
        state.active_index = 0;
    }

    // Build flat connected-only model list for Agent node selectors.
    let mut connected_models: Vec<(String, String, String)> = Vec::new(); // (provider_id, model_id, display)
    if let Some(cat) = models {
        for p in cat.connected_providers() {
            for m in &p.models {
                let lbl = m
                    .label
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&m.id);
                connected_models.push((p.id.clone(), m.id.clone(), format!("{} / {}", p.label, lbl)));
            }
        }
    }
    let default_provider = models
        .and_then(|m| m.effective_provider())
        .unwrap_or_default();
    let default_model = models
        .and_then(|m| m.effective_model())
        .unwrap_or_else(|| "Default model".into());

    let wf_count = workflows.len();
    let is_running = state.running_workflow_id.is_some();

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
            let bar_rect = Rect::from_min_max(
                pos2(full.min.x + 8.0, full.min.y + 4.0),
                pos2(full.max.x - 8.0, full.min.y + TABBAR_HEIGHT + 4.0),
            );
            let log_w = if state.show_run_log { 316.0 } else { 0.0 };
            let canvas_rect = Rect::from_min_max(
                pos2(full.min.x + 2.0, bar_rect.max.y),
                pos2((full.max.x - 2.0 - log_w).max(full.min.x + 240.0), full.max.y - 2.0),
            );
            let log_rect = Rect::from_min_max(
                pos2(canvas_rect.max.x, bar_rect.max.y),
                pos2(full.max.x - 2.0, full.max.y - 2.0),
            );

            // Hairline below top workflow toolbar.
            ui.painter().line_segment(
                [pos2(full.min.x + 2.0, bar_rect.max.y), pos2(full.max.x - 2.0, bar_rect.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );

            // 1. Top Workflow Toolbar inside curved canvas.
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
                    paint_arrow_left(
                        ui.painter(),
                        al.center(),
                        11.0,
                        if can_prev {
                            if al_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() }
                        } else {
                            TEXT_FAINT()
                        },
                    );
                    if can_prev && al_resp.on_hover_text("Previous workflow").clicked() {
                        state.active_index = state.active_index.saturating_sub(1);
                        state.renaming_workflow = false;
                        state.confirm_delete_workflow = false;
                    }

                    let (ar, ar_resp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                    if can_next && ar_resp.hovered() {
                        ui.painter().rect_filled(ar, CornerRadius::same(6), BG_CARD());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_right(
                        ui.painter(),
                        ar.center(),
                        11.0,
                        if can_next {
                            if ar_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() }
                        } else {
                            TEXT_FAINT()
                        },
                    );
                    if can_next && ar_resp.on_hover_text("Next workflow").clicked() {
                        state.active_index = (state.active_index + 1).min(workflows.len().saturating_sub(1));
                        state.renaming_workflow = false;
                        state.confirm_delete_workflow = false;
                    }
                    ui.add_space(4.0);

                    // Active workflow title (click to cycle or edit inline).
                    if state.renaming_workflow {
                        let wf = &mut workflows[state.active_index];
                        let r = ui.add(
                            TextEdit::singleline(&mut wf.name)
                                .desired_width(160.0)
                                .hint_text("Workflow name…"),
                        );
                        if r.changed() {
                            action.dirty = true;
                        }
                        if (r.lost_focus() || ui.input(|i| i.key_pressed(egui::Key::Enter) || i.key_pressed(egui::Key::Escape)))
                            && !wf.name.trim().is_empty()
                        {
                            state.renaming_workflow = false;
                        }
                    } else {
                        let active_name = workflows[state.active_index].name.clone();
                        let tab_label = if workflows.len() > 1 {
                            format!("{active_name} ({}/{})", state.active_index + 1, workflows.len())
                        } else {
                            active_name
                        };
                        let tab_w = (tab_label.chars().count() as f32 * 6.8 + 40.0).clamp(132.0, 220.0);
                        let (tab_r, tab_resp) = ui.allocate_exact_size(vec2(tab_w, 28.0), Sense::click());
                        ui.painter().rect_filled(
                            tab_r,
                            CornerRadius::same(8),
                            if tab_resp.hovered() { BG_HOVER() } else { BG_ELEVATED() },
                        );
                        paint_workflow_branch(ui.painter(), pos2(tab_r.min.x + 14.0, tab_r.center().y), 12.0, TEXT_MUTED());
                        ui.painter().text(
                            pos2(tab_r.min.x + 28.0, tab_r.center().y),
                            Align2::LEFT_CENTER,
                            &tab_label,
                            bold_font(12.0),
                            TEXT_PRIMARY(),
                        );
                        if tab_resp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if tab_resp.double_clicked() {
                            state.renaming_workflow = true;
                        } else if tab_resp.on_hover_text("Click to switch · Double-click to rename").clicked() && workflows.len() > 1 {
                            state.active_index = (state.active_index + 1) % workflows.len();
                            state.confirm_delete_workflow = false;
                        }
                    }

                    // Rename pencil icon
                    let (rr, rresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                    if rresp.hovered() || state.renaming_workflow {
                        ui.painter().rect_filled(rr, CornerRadius::same(6), BG_CARD());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_pencil(
                        ui.painter(),
                        rr.center(),
                        11.5,
                        if state.renaming_workflow || rresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                    );
                    if rresp.on_hover_text("Rename workflow").clicked() {
                        state.renaming_workflow = !state.renaming_workflow;
                    }

                    // New workflow (+)
                    let (pr, presp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                    if presp.hovered() {
                        ui.painter().rect_filled(pr, CornerRadius::same(6), with_alpha(Color32::WHITE, 12));
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_plus(ui.painter(), pr.center(), 11.0, if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                    if presp.on_hover_text("New workflow").clicked() {
                        let new_wf = WorkflowGraph::new_starter(
                            workflows.len() + 1,
                            agents,
                            &default_provider,
                            &default_model,
                        );
                        workflows.push(new_wf);
                        state.active_index = workflows.len() - 1;
                        state.renaming_workflow = false;
                        state.confirm_delete_workflow = false;
                        action.dirty = true;
                    }

                    // Delete workflow (with safe inline confirm)
                    if state.confirm_delete_workflow {
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("Confirm delete").font(bold_font(11.0)).color(Color32::WHITE))
                                    .fill(ACCENT_RED())
                                    .corner_radius(CornerRadius::same(6)),
                            )
                            .clicked()
                        {
                            let removed = workflows.remove(state.active_index);
                            if workflow_triggers.iter().any(|t| t.workflow_id == removed.id) {
                                action.delete_trigger_workflow_id = Some(removed.id.clone());
                            }
                            if let (Some(src), Some(sid)) = (removed.source, removed.source_id) {
                                action.delete_schedule = Some((src, sid));
                            }
                            if workflows.is_empty() {
                                workflows.push(WorkflowGraph::new_starter(
                                    1,
                                    agents,
                                    &default_provider,
                                    &default_model,
                                ));
                            }
                            state.active_index = state.active_index.min(workflows.len().saturating_sub(1));
                            state.confirm_delete_workflow = false;
                            action.dirty = true;
                        }
                        if ui
                            .add(egui::Button::new(egui::RichText::new("Cancel").font(regular_font(11.0))).fill(BG_CARD()).corner_radius(CornerRadius::same(6)))
                            .clicked()
                        {
                            state.confirm_delete_workflow = false;
                        }
                    } else {
                        let (dr, dresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        if dresp.hovered() {
                            ui.painter().rect_filled(dr, CornerRadius::same(6), with_alpha(ACCENT_RED(), 32));
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_trash(ui.painter(), dr.center(), 11.5, if dresp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
                        if dresp.on_hover_text("Delete workflow").clicked() {
                            state.confirm_delete_workflow = true;
                        }
                    }

                    // Right controls: Run/Stop pill + Sync schedule + Active/Paused + Run Log toggle.
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.add_space(10.0);
                        ui.spacing_mut().item_spacing.x = 6.0;

                        if is_running {
                            let (stop_r, stop_resp) = ui.allocate_exact_size(vec2(88.0, 28.0), Sense::click());
                            ui.painter().rect_filled(stop_r, CornerRadius::same(14), with_alpha(ACCENT_RED(), 220));
                            paint_stop_square(ui.painter(), pos2(stop_r.min.x + 18.0, stop_r.center().y), 10.0, Color32::WHITE);
                            ui.painter().text(pos2(stop_r.min.x + 30.0, stop_r.center().y), Align2::LEFT_CENTER, "Stop", bold_font(12.0), Color32::WHITE);
                            if stop_resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if stop_resp.clicked() {
                                action.stop_run = true;
                            }
                        } else {
                            let (run_r, run_resp) = ui.allocate_exact_size(vec2(122.0, 28.0), Sense::click());
                            ui.painter().rect_filled(run_r, CornerRadius::same(14), ACCENT_WHITE_BTN());
                            paint_play(ui.painter(), pos2(run_r.min.x + 17.0, run_r.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
                            ui.painter().text(pos2(run_r.min.x + 30.0, run_r.center().y), Align2::LEFT_CENTER, "Run workflow", bold_font(12.0), ACCENT_WHITE_BTN_TEXT());
                            if run_resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if run_resp.on_hover_text("Execute every connected node step-by-step").clicked() {
                                state.show_run_log = true;
                                action.run_workflow_graph = Some((state.active_index, None));
                            }
                        }

                        // Run Log toggle button
                        let log_lbl = if state.run_logs.is_empty() {
                            "Output".to_string()
                        } else {
                            format!("Output ({})", state.run_logs.len())
                        };
                        let log_btn_w = if state.run_logs.is_empty() { 64.0 } else { 84.0 };
                        let (lr, lresp) = ui.allocate_exact_size(vec2(log_btn_w, 26.0), Sense::click());
                        ui.painter().rect_filled(
                            lr,
                            CornerRadius::same(8),
                            if state.show_run_log { BG_ELEVATED() } else if lresp.hovered() { BG_HOVER() } else { BG_CARD() },
                        );
                        ui.painter().rect_stroke(
                            lr,
                            CornerRadius::same(8),
                            Stroke::new(1.0, if state.show_run_log { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                            StrokeKind::Inside,
                        );
                        ui.painter().text(
                            lr.center(),
                            Align2::CENTER_CENTER,
                            &log_lbl,
                            medium_font(11.0),
                            if state.show_run_log { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                        );
                        if lresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if lresp.on_hover_text("Toggle live execution output drawer").clicked() {
                            state.show_run_log = !state.show_run_log;
                        }

                        // Sync / Save trigger or schedule to server button
                        let wf = &mut workflows[state.active_index];
                        let is_event_wf = crate::workflow_runner::is_event_trigger_workflow(wf);
                        let is_manual_wf = wf
                            .nodes
                            .iter()
                            .find(|n| n.kind == WorkflowNodeKind::Trigger)
                            .is_some_and(|n| crate::workflow_runner::canonical_trigger_type(&n.trigger_type) == "manual");
                        let server_trig = workflow_triggers.iter().find(|t| t.workflow_id == wf.id);
                        let is_synced = if is_event_wf {
                            server_trig.is_some()
                        } else {
                            wf.source.is_some() && wf.source_id.is_some()
                        };
                        let sync_lbl = if is_manual_wf {
                            "Manual only"
                        } else if is_event_wf {
                            if is_synced { "Update trigger" } else { "Save trigger" }
                        } else if is_synced {
                            "Update schedule"
                        } else {
                            "Save schedule"
                        };
                        let (sr, sresp) = ui.allocate_exact_size(vec2(106.0, 26.0), Sense::click());
                        ui.painter().rect_filled(sr, CornerRadius::same(8), if !is_manual_wf && sresp.hovered() { BG_HOVER() } else { BG_CARD() });
                        ui.painter().rect_stroke(
                            sr,
                            CornerRadius::same(8),
                            Stroke::new(1.0, if is_synced && !is_manual_wf { with_alpha(ACCENT_GREEN(), 95) } else { BORDER_SUBTLE() }),
                            StrokeKind::Inside,
                        );
                        ui.painter().text(
                            sr.center(),
                            Align2::CENTER_CENTER,
                            sync_lbl,
                            medium_font(11.0),
                            if is_manual_wf { TEXT_FAINT() } else if is_synced { ACCENT_GREEN() } else { TEXT_SECONDARY() },
                        );
                        if !is_manual_wf && sresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        let tip = if is_event_wf {
                            "Save & activate this event trigger on the server"
                        } else {
                            "Sync this workflow's trigger & prompt to the server scheduler"
                        };
                        if !is_manual_wf && sresp.on_hover_text(tip).clicked() {
                            action.sync_schedule_index = Some(state.active_index);
                        }

                        // Active / Paused toggle
                        let (status_r, status_resp) = ui.allocate_exact_size(vec2(72.0, 26.0), Sense::click());
                        let scol = if wf.enabled { ACCENT_GREEN() } else { TEXT_MUTED() };
                        if status_resp.hovered() {
                            ui.painter().rect_filled(status_r, CornerRadius::same(8), BG_CARD());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if wf.enabled {
                            ui.painter().circle_filled(pos2(status_r.min.x + 12.0, status_r.center().y), 3.5, scol);
                            ui.painter().text(pos2(status_r.min.x + 22.0, status_r.center().y), Align2::LEFT_CENTER, "Active", regular_font(11.5), scol);
                        } else {
                            paint_pause(ui.painter(), pos2(status_r.min.x + 12.0, status_r.center().y), 11.0, scol);
                            ui.painter().text(pos2(status_r.min.x + 22.0, status_r.center().y), Align2::LEFT_CENTER, "Paused", regular_font(11.5), scol);
                        }
                        if status_resp.on_hover_text("Enable or pause automatic scheduled runs").clicked() {
                            wf.enabled = !wf.enabled;
                            action.dirty = true;
                            action.toggle_enabled = Some((state.active_index, wf.enabled));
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
                    let id = uuid::Uuid::new_v4().to_string();
                    let kind = match state.tool {
                        CanvasTool::Note => CanvasAnnotationKind::Note { x: wp.x, y: wp.y, text: "Sticky note".into() },
                        CanvasTool::Text => CanvasAnnotationKind::Text { x: wp.x, y: wp.y, text: "Label".into() },
                        _ => CanvasAnnotationKind::Comment { x: wp.x, y: wp.y, text: "Comment".into() },
                    };
                    workflows[state.active_index].annotations.push(CanvasAnnotation {
                        id: id.clone(),
                        kind,
                    });
                    state.editing_annotation_id = Some(id);
                    state.tool = CanvasTool::Select;
                    action.dirty = true;
                }
            } else if bg_resp.clicked() {
                state.connecting_from = None;
                state.editing_annotation_id = None;
            }

            // Draw & interact with annotations (click to edit or delete).
            let mut delete_ann_id: Option<String> = None;
            {
                let wf_mut = &mut workflows[state.active_index];
                for ann in &mut wf_mut.annotations {
                    let is_editing = state.editing_annotation_id.as_deref() == Some(ann.id.as_str());
                    match &mut ann.kind {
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
                            let nr = Rect::from_min_size(p, vec2(164.0 * state.zoom, 94.0 * state.zoom));
                            painter.rect_filled(nr, CornerRadius::same(8), ACCENT_AMBER());
                            if is_editing {
                                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(nr.shrink(6.0)), |ui| {
                                    ui.horizontal(|ui| {
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            if ui.small_button("×").clicked() {
                                                delete_ann_id = Some(ann.id.clone());
                                            }
                                        });
                                    });
                                    if ui.add(TextEdit::multiline(text).desired_rows(2).desired_width(f32::INFINITY)).changed() {
                                        action.dirty = true;
                                    }
                                });
                            } else {
                                painter.text(nr.min + vec2(10.0, 12.0), Align2::LEFT_TOP, text.as_str(), regular_font(12.0 * state.zoom), Color32::from_rgb(0x18, 0x18, 0x1B));
                                let resp = ui.interact(nr, Id::new(("wf_ann", &ann.id)), Sense::click_and_drag());
                                if resp.dragged() {
                                    *x += resp.drag_delta().x / state.zoom;
                                    *y += resp.drag_delta().y / state.zoom;
                                    action.dirty = true;
                                } else if resp.clicked() {
                                    state.editing_annotation_id = Some(ann.id.clone());
                                }
                            }
                        }
                        CanvasAnnotationKind::Text { x, y, text } => {
                            let p = world_to_screen(pos2(*x, *y), origin, state.pan, state.zoom);
                            let tr = Rect::from_min_size(p, vec2(160.0 * state.zoom, 28.0 * state.zoom));
                            if is_editing {
                                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(tr), |ui| {
                                    ui.horizontal(|ui| {
                                        if ui.add(TextEdit::singleline(text).desired_width(120.0)).changed() {
                                            action.dirty = true;
                                        }
                                        if ui.small_button("×").clicked() {
                                            delete_ann_id = Some(ann.id.clone());
                                        }
                                    });
                                });
                            } else {
                                painter.text(p, Align2::LEFT_TOP, text.as_str(), bold_font(15.0 * state.zoom), TEXT_PRIMARY());
                                let resp = ui.interact(tr, Id::new(("wf_ann", &ann.id)), Sense::click_and_drag());
                                if resp.dragged() {
                                    *x += resp.drag_delta().x / state.zoom;
                                    *y += resp.drag_delta().y / state.zoom;
                                    action.dirty = true;
                                } else if resp.clicked() {
                                    state.editing_annotation_id = Some(ann.id.clone());
                                }
                            }
                        }
                        CanvasAnnotationKind::Comment { x, y, text } => {
                            let p = world_to_screen(pos2(*x, *y), origin, state.pan, state.zoom);
                            let cr = Rect::from_min_size(p, vec2(160.0 * state.zoom, 38.0 * state.zoom));
                            painter.rect_filled(cr, CornerRadius::same(10), BG_ELEVATED());
                            painter.rect_stroke(cr, CornerRadius::same(10), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                            if is_editing {
                                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(cr.shrink(4.0)), |ui| {
                                    ui.horizontal(|ui| {
                                        if ui.add(TextEdit::singleline(text).desired_width(116.0)).changed() {
                                            action.dirty = true;
                                        }
                                        if ui.small_button("×").clicked() {
                                            delete_ann_id = Some(ann.id.clone());
                                        }
                                    });
                                });
                            } else {
                                painter.text(cr.center(), Align2::CENTER_CENTER, text.as_str(), regular_font(11.5 * state.zoom), TEXT_PRIMARY());
                                let resp = ui.interact(cr, Id::new(("wf_ann", &ann.id)), Sense::click_and_drag());
                                if resp.dragged() {
                                    *x += resp.drag_delta().x / state.zoom;
                                    *y += resp.drag_delta().y / state.zoom;
                                    action.dirty = true;
                                } else if resp.clicked() {
                                    state.editing_annotation_id = Some(ann.id.clone());
                                }
                            }
                        }
                    }
                }
                if let Some(did) = delete_ann_id {
                    wf_mut.annotations.retain(|a| a.id != did);
                    state.editing_annotation_id = None;
                    action.dirty = true;
                }
            }
            if state.active_stroke.len() > 1 {
                for w in state.active_stroke.windows(2) {
                    let a = world_to_screen(pos2(w[0][0], w[0][1]), origin, state.pan, state.zoom);
                    let b = world_to_screen(pos2(w[1][0], w[1][1]), origin, state.pan, state.zoom);
                    painter.line_segment([a, b], Stroke::new(2.2 * state.zoom, Color32::from_rgb(0xD8, 0xB4, 0xFE)));
                }
            }

            // Compute node rects for edge drawing.
            let node_rects: HashMap<String, Rect> = workflows[state.active_index]
                .nodes
                .iter()
                .map(|n| {
                    let sp = world_to_screen(pos2(n.x, n.y), origin, state.pan, state.zoom);
                    (n.id.clone(), Rect::from_min_size(sp, node_size(n) * state.zoom))
                })
                .collect();

            // Draw dashed Bezier edges with hover-to-disconnect midpoint badge.
            let mut delete_edge_id: Option<String> = None;
            let edges_snapshot = workflows[state.active_index].edges.clone();
            for edge in &edges_snapshot {
                let (Some(from_r), Some(to_r)) = (node_rects.get(&edge.from_node), node_rects.get(&edge.to_node)) else {
                    continue;
                };
                let p0 = pos2(from_r.max.x + 12.0 * state.zoom, from_r.center().y);
                let p3 = pos2(to_r.min.x - 12.0 * state.zoom, to_r.center().y);
                let dx = ((p3.x - p0.x).abs() * 0.45).max(40.0 * state.zoom);
                let pts = sample_cubic_bezier(p0, pos2(p0.x + dx, p0.y), pos2(p3.x - dx, p3.y), p3, 28);
                let mid = pts[pts.len() / 2];
                let mid_r = Rect::from_center_size(mid, vec2(18.0, 18.0));
                let mid_resp = ui.interact(mid_r, Id::new(("wf_edge_del", &edge.id)), Sense::click());

                let edge_col = if mid_resp.hovered() {
                    ACCENT_RED()
                } else {
                    match state.node_statuses.get(&edge.from_node).map(|s| s.state) {
                        Some(WorkflowNodeRunState::Done) => with_alpha(ACCENT_GREEN(), 180),
                        Some(WorkflowNodeRunState::Running) => with_alpha(ACCENT_BLUE(), 200),
                        Some(WorkflowNodeRunState::Failed) => with_alpha(ACCENT_RED(), 180),
                        Some(WorkflowNodeRunState::Skipped) => with_alpha(ACCENT_AMBER(), 130),
                        _ => Color32::from_rgb(0x6E, 0x76, 0x81),
                    }
                };
                for (i, w) in pts.windows(2).enumerate() {
                    if i % 2 == 0 {
                        painter.line_segment([w[0], w[1]], Stroke::new(1.8 * state.zoom, edge_col));
                    }
                }
                if mid_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    painter.circle_filled(mid, 8.5, BG_CARD());
                    painter.circle_stroke(mid, 8.5, Stroke::new(1.0, ACCENT_RED()));
                    paint_close(ui.painter(), mid, 7.5, ACCENT_RED());
                } else {
                    painter.circle_filled(mid, 3.0, with_alpha(edge_col, 150));
                }
                if mid_resp.on_hover_text("Click to disconnect edge").clicked() {
                    delete_edge_id = Some(edge.id.clone());
                }
            }
            if let Some(eid) = delete_edge_id {
                workflows[state.active_index].edges.retain(|e| e.id != eid);
                action.dirty = true;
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

            // Draggable Interactive Node Cards.
            let active_idx = state.active_index;
            let search_lc = state.search_query.trim().to_ascii_lowercase();
            let mut delete_node_id: Option<String> = None;
            let mut duplicate_node: Option<WorkflowNode> = None;
            let mut disconnect_in_node_id: Option<String> = None;
            let mut new_edge: Option<(String, String)> = None;

            {
                let wf_mut = &mut workflows[active_idx];
                let wf_id_cur = wf_mut.id.clone();
                let server_trigger_for_wf = workflow_triggers
                    .iter()
                    .find(|t| t.workflow_id == wf_id_cur)
                    .cloned();
                // Build connected app choices (live connected accounts first, then popular presets)
                let mut app_choices: Vec<(String, String, String, Option<String>, bool)> = Vec::new();
                let mut seen_app_keys: std::collections::HashSet<String> = std::collections::HashSet::new();
                if let Some(ca) = connected_apps {
                    for acc in ca.accounts.iter().chain(ca.available_accounts.iter()).chain(ca.mail.accounts.iter()) {
                        if acc.disabled {
                            continue;
                        }
                        let slug = acc.toolkit.trim().to_ascii_lowercase();
                        if slug.is_empty() {
                            continue;
                        }
                        let key = format!("{slug}:{}", acc.id);
                        if !seen_app_keys.insert(key) {
                            continue;
                        }
                        let svc = ca.services.iter().find(|s| s.slug.eq_ignore_ascii_case(&slug));
                        let base_name = svc
                            .map(|s| s.name.clone())
                            .or_else(|| acc.label.clone())
                            .unwrap_or_else(|| slug.clone());
                        let display = match acc.label.as_deref().or(acc.address.as_deref()) {
                            Some(lbl) if !lbl.trim().is_empty() && !lbl.eq_ignore_ascii_case(&base_name) => {
                                format!("{base_name} ({lbl})")
                            }
                            _ => base_name,
                        };
                        let logo = svc.and_then(|s| s.logo.clone());
                        app_choices.push((slug, display, acc.id.clone(), logo, true));
                    }
                }
                for (pslug, pname) in [
                    ("gmail", "Gmail"),
                    ("slack", "Slack"),
                    ("github", "GitHub"),
                    ("googlecalendar", "Google Calendar"),
                    ("notion", "Notion"),
                    ("linear", "Linear"),
                    ("shopify", "Shopify"),
                    ("hubspot", "HubSpot"),
                    ("discord", "Discord"),
                    ("googledrive", "Google Drive"),
                ] {
                    if !app_choices.iter().any(|(s, _, _, _, _)| s == pslug) {
                        let logo = connected_apps.and_then(|ca| {
                            ca.services
                                .iter()
                                .find(|s| s.slug.eq_ignore_ascii_case(pslug))
                                .and_then(|s| s.logo.clone())
                        });
                        app_choices.push((pslug.to_string(), pname.to_string(), String::new(), logo, false));
                    }
                }
                for node in &mut wf_mut.nodes {
                    let sz = node_size(node) * state.zoom;
                    let sp = world_to_screen(pos2(node.x, node.y), origin, state.pan, state.zoom);
                    let nrect = Rect::from_min_size(sp, sz);

                    let step_info = state.node_statuses.get(&node.id);
                    let run_st = step_info.map(|s| s.state).unwrap_or(WorkflowNodeRunState::Idle);

                    let matched = search_lc.is_empty()
                        || node.title.to_ascii_lowercase().contains(&search_lc)
                        || node.prompt.to_ascii_lowercase().contains(&search_lc)
                        || node.output_title.to_ascii_lowercase().contains(&search_lc)
                        || node.condition_expr.to_ascii_lowercase().contains(&search_lc)
                        || node.http_url.to_ascii_lowercase().contains(&search_lc)
                        || node.transform_op.to_ascii_lowercase().contains(&search_lc);
                    let border_col = if !search_lc.is_empty() && matched {
                        ACCENT_AMBER()
                    } else if run_st != WorkflowNodeRunState::Idle {
                        with_alpha(status_color(run_st), 170)
                    } else {
                        BORDER_SUBTLE()
                    };

                    // Header bar above node card (draggable + status badge + duplicate + delete).
                    let header_r = Rect::from_min_size(
                        pos2(nrect.min.x, nrect.min.y - 24.0 * state.zoom),
                        vec2(nrect.width(), 22.0 * state.zoom),
                    );
                    let drag_r = Rect::from_min_max(header_r.min, pos2(header_r.max.x - 42.0 * state.zoom, header_r.max.y));
                    let hresp = ui.interact(drag_r, Id::new(("wf_drag", &node.id)), Sense::drag());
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
                        WorkflowNodeKind::Trigger => paint_lightning(ui.painter(), ic_c, 12.0 * state.zoom, ACCENT_AMBER()),
                        WorkflowNodeKind::Agent => paint_robot(ui.painter(), ic_c, 12.0 * state.zoom, ACCENT_BLUE()),
                        WorkflowNodeKind::Output => paint_paper_plane(ui.painter(), ic_c, 12.0 * state.zoom, ACCENT_GREEN()),
                        WorkflowNodeKind::Condition => {
                            painter.text(ic_c, Align2::CENTER_CENTER, "◇", regular_font(12.0 * state.zoom), PORT_TEAL());
                        }
                        WorkflowNodeKind::HttpRequest => {
                            painter.text(ic_c, Align2::CENTER_CENTER, "↗", bold_font(12.0 * state.zoom), ACCENT_COBALT());
                        }
                        WorkflowNodeKind::Transform => {
                            painter.text(ic_c, Align2::CENTER_CENTER, "ƒ", bold_font(12.0 * state.zoom), Color32::from_rgb(0xC0, 0x84, 0xFC));
                        }
                        WorkflowNodeKind::CodingTask => {
                            painter.text(ic_c, Align2::CENTER_CENTER, "</>", mono_font(9.5 * state.zoom), ACCENT_GREEN());
                        }
                        WorkflowNodeKind::Delay => {
                            painter.text(ic_c, Align2::CENTER_CENTER, "⏱", regular_font(11.0 * state.zoom), ACCENT_AMBER());
                        }
                    }
                    painter.text(
                        pos2(header_r.min.x + 22.0 * state.zoom, header_r.center().y),
                        Align2::LEFT_CENTER,
                        &node.title,
                        medium_font(12.0 * state.zoom),
                        TEXT_SECONDARY(),
                    );

                    // Live step status badge in node header.
                    if let Some(st) = step_info {
                        let st_col = status_color(st.state);
                        let badge_txt = match st.duration_ms {
                            Some(ms) if st.state != WorkflowNodeRunState::Running => {
                                format!("{} · {}", status_label(st.state), format_duration(ms))
                            }
                            _ => status_label(st.state).to_string(),
                        };
                        let bx = header_r.max.x - 44.0 * state.zoom;
                        painter.text(
                            pos2(bx, header_r.center().y),
                            Align2::RIGHT_CENTER,
                            &badge_txt,
                            medium_font(10.0 * state.zoom),
                            st_col,
                        );
                    }

                    // Duplicate node button
                    let dup_r = Rect::from_min_max(pos2(header_r.max.x - 38.0 * state.zoom, header_r.min.y + 2.0), pos2(header_r.max.x - 20.0 * state.zoom, header_r.max.y - 2.0));
                    let dup_resp = ui.interact(dup_r, Id::new(("wf_dup_node", &node.id)), Sense::click());
                    if dup_resp.hovered() {
                        painter.rect_filled(dup_r, CornerRadius::same(4), BG_CARD());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_copy(ui.painter(), dup_r.center(), 9.0 * state.zoom, if dup_resp.hovered() { TEXT_PRIMARY() } else { TEXT_FAINT() });
                    if dup_resp.on_hover_text("Duplicate node").clicked() {
                        let mut cloned = node.clone();
                        cloned.id = uuid::Uuid::new_v4().to_string();
                        cloned.x += 36.0;
                        cloned.y += 42.0;
                        duplicate_node = Some(cloned);
                    }

                    // Delete node button (×) at top-right of header.
                    let del_r = Rect::from_min_max(pos2(header_r.max.x - 18.0 * state.zoom, header_r.min.y + 2.0), pos2(header_r.max.x, header_r.max.y - 2.0));
                    let del_resp = ui.interact(del_r, Id::new(("wf_del_node", &node.id)), Sense::click());
                    if del_resp.hovered() {
                        painter.rect_filled(del_r, CornerRadius::same(4), with_alpha(ACCENT_RED(), 38));
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_close(ui.painter(), del_r.center(), 8.5 * state.zoom, if del_resp.hovered() { ACCENT_RED() } else { TEXT_FAINT() });
                    if del_resp.on_hover_text("Delete node").clicked() {
                        delete_node_id = Some(node.id.clone());
                    }

                    // Card body.
                    painter.rect_filled(nrect, CornerRadius::same(12), BG_NODE());
                    painter.rect_stroke(nrect, CornerRadius::same(12), Stroke::new(1.1, border_col), StrokeKind::Inside);

                    let inner = nrect.shrink(11.0 * state.zoom);
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(inner), |ui| {
                        ui.set_width(inner.width());
                        match node.kind {
                            WorkflowNodeKind::Trigger => {
                                let trig_canon = crate::workflow_runner::canonical_trigger_type(&node.trigger_type);
                                egui::Frame::NONE
                                    .fill(BG_NODE_HEADER())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::symmetric(8, 5))
                                    .show(ui, |ui| {
                                        ui.set_width((inner.width() - 16.0).max(120.0));
                                        ui.horizontal(|ui| {
                                            let (cr, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                                            if trig_canon == "app_event" && !node.trigger_app_slug.trim().is_empty() {
                                                let explicit_logo = app_choices
                                                    .iter()
                                                    .find(|(s, _, _, _, _)| s.eq_ignore_ascii_case(&node.trigger_app_slug))
                                                    .and_then(|(_, _, _, l, _)| l.as_deref());
                                                app_logos.paint_logo_tile(
                                                    ui.painter(),
                                                    cr,
                                                    if node.trigger_app_name.is_empty() {
                                                        &node.trigger_app_slug
                                                    } else {
                                                        &node.trigger_app_name
                                                    },
                                                    &node.trigger_app_slug,
                                                    explicit_logo,
                                                    None,
                                                    &mut action.fetch_logo_urls,
                                                );
                                            } else if trig_canon == "schedule" {
                                                paint_calendar_badge(ui.painter(), cr.center(), 13.0);
                                            } else {
                                                paint_lightning(ui.painter(), cr.center(), 13.0, ACCENT_AMBER());
                                            }
                                            egui::ComboBox::from_id_salt(("wf_trig_type", &node.id))
                                                .selected_text(egui::RichText::new(&node.trigger_type).font(bold_font(11.5)).color(TEXT_PRIMARY()))
                                                .width((inner.width() - 54.0).max(130.0))
                                                .show_ui(ui, |ui| {
                                                    for tt in [
                                                        "App Event",
                                                        "Email Received",
                                                        "Webhook",
                                                        "Shared Inbox",
                                                        "Coding Run",
                                                        "Schedule",
                                                        "Manual",
                                                    ] {
                                                        if ui.selectable_label(node.trigger_type.eq_ignore_ascii_case(tt), tt).clicked() {
                                                            node.trigger_type = tt.to_string();
                                                            if tt == "App Event" && node.trigger_app_slug.is_empty() {
                                                                if let Some((slug, name, aid, _, _)) = app_choices.first() {
                                                                    node.trigger_app_slug = slug.clone();
                                                                    node.trigger_app_name = name.clone();
                                                                    node.trigger_app_account_id = aid.clone();
                                                                    node.trigger_app_event = default_app_event_for(slug).to_string();
                                                                }
                                                            }
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                    });
                                ui.add_space(6.0);

                                match trig_canon {
                                    "app_event" => {
                                        let cur_app_slug = if node.trigger_app_slug.trim().is_empty() {
                                            app_choices.first().map(|c| c.0.as_str()).unwrap_or("gmail")
                                        } else {
                                            node.trigger_app_slug.as_str()
                                        };
                                        let cur_app_entry = app_choices
                                            .iter()
                                            .find(|(s, _, aid, _, _)| {
                                                s.eq_ignore_ascii_case(cur_app_slug)
                                                    && (node.trigger_app_account_id.is_empty() || aid == &node.trigger_app_account_id)
                                            })
                                            .or_else(|| app_choices.iter().find(|(s, _, _, _, _)| s.eq_ignore_ascii_case(cur_app_slug)));
                                        let cur_app_lbl = cur_app_entry
                                            .map(|(_, n, _, _, conn)| {
                                                if *conn { n.clone() } else { format!("{n} (connect app)") }
                                            })
                                            .unwrap_or_else(|| {
                                                if node.trigger_app_name.is_empty() {
                                                    cur_app_slug.to_string()
                                                } else {
                                                    node.trigger_app_name.clone()
                                                }
                                            });
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new("App").font(regular_font(10.5)).color(TEXT_MUTED()));
                                            egui::ComboBox::from_id_salt(("wf_trig_app", &node.id))
                                                .selected_text(egui::RichText::new(&cur_app_lbl).font(medium_font(10.8)))
                                                .width((inner.width() - 44.0).max(150.0))
                                                .show_ui(ui, |ui| {
                                                    for (slug, name, aid, _, conn) in &app_choices {
                                                        let lbl = if *conn {
                                                            format!("{name} · Connected")
                                                        } else {
                                                            format!("{name} (not connected)")
                                                        };
                                                        let sel = node.trigger_app_slug.eq_ignore_ascii_case(slug)
                                                            && node.trigger_app_account_id == *aid;
                                                        if ui.selectable_label(sel, lbl).clicked() {
                                                            node.trigger_app_slug = slug.clone();
                                                            node.trigger_app_name = name.clone();
                                                            node.trigger_app_account_id = aid.clone();
                                                            node.trigger_app_event = default_app_event_for(slug).to_string();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                        ui.add_space(4.0);
                                        let ev_opts = app_event_options_for(&node.trigger_app_slug);
                                        let ev_lbl = app_event_label(&node.trigger_app_slug, &node.trigger_app_event);
                                        ui.horizontal(|ui| {
                                            egui::ComboBox::from_id_salt(("wf_trig_ev", &node.id))
                                                .selected_text(egui::RichText::new(ev_lbl).font(regular_font(10.5)))
                                                .width((inner.width() - 88.0).max(120.0))
                                                .show_ui(ui, |ui| {
                                                    for (ek, el) in ev_opts {
                                                        if ui.selectable_label(node.trigger_app_event == *ek, *el).clicked() {
                                                            node.trigger_app_event = (*ek).to_string();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                            let poll_m = node.trigger_poll_minutes.max(1);
                                            let poll_txt = if poll_m >= 60 { format!("{}h", poll_m / 60) } else { format!("{poll_m}m") };
                                            egui::ComboBox::from_id_salt(("wf_trig_poll", &node.id))
                                                .selected_text(egui::RichText::new(format!("↻ {poll_txt}")).font(regular_font(10.2)).color(TEXT_MUTED()))
                                                .width(62.0)
                                                .show_ui(ui, |ui| {
                                                    for (mins, lbl) in [(1u32, "1m"), (5, "5m"), (15, "15m"), (30, "30m"), (60, "1h")] {
                                                        if ui.selectable_label(node.trigger_poll_minutes == mins, format!("Every {lbl}")).clicked() {
                                                            node.trigger_poll_minutes = mins;
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                        if node.trigger_app_event == "custom" {
                                            ui.add_space(4.0);
                                            egui::Frame::NONE
                                                .fill(BG_INPUT())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(6))
                                                .inner_margin(egui::Margin::symmetric(6, 3))
                                                .show(ui, |ui| {
                                                    if ui
                                                        .add(
                                                            TextEdit::singleline(&mut node.trigger_app_tool)
                                                                .hint_text("Read-only tool slug (e.g. GITHUB_LIST_ISSUES)")
                                                                .frame(false)
                                                                .desired_width((inner.width() - 12.0).max(120.0)),
                                                        )
                                                        .changed()
                                                    {
                                                        action.dirty = true;
                                                    }
                                                });
                                        }
                                        ui.add_space(4.0);
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.trigger_filter)
                                                            .hint_text("Filter keywords (e.g. invoice, urgent)…")
                                                            .frame(false)
                                                            .desired_width((inner.width() - 12.0).max(120.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                        if let Some(st_tr) = server_trigger_for_wf.as_ref() {
                                            ui.add_space(4.0);
                                            if let Some(err) = st_tr.last_error.as_deref().filter(|s| !s.is_empty()) {
                                                let short_err: String = err.chars().take(48).collect();
                                                ui.label(egui::RichText::new(short_err).font(regular_font(9.6)).color(ACCENT_RED()))
                                                    .on_hover_text(err);
                                            } else {
                                                let status_txt = if st_tr.enabled {
                                                    format!("Watching live · {} fired", st_tr.trigger_count)
                                                } else {
                                                    "Saved (paused on server)".to_string()
                                                };
                                                ui.label(
                                                    egui::RichText::new(status_txt)
                                                        .font(regular_font(9.8))
                                                        .color(if st_tr.enabled { ACCENT_GREEN() } else { TEXT_MUTED() }),
                                                );
                                            }
                                        } else {
                                            ui.add_space(4.0);
                                            ui.label(
                                                egui::RichText::new("Click Save trigger above to start watching.")
                                                    .font(regular_font(9.8))
                                                    .color(TEXT_FAINT()),
                                            );
                                        }
                                    }
                                    "mail_received" => {
                                        let sel_mail = if node.trigger_mail_account_id.is_empty() {
                                            "Any connected mailbox".to_string()
                                        } else {
                                            mail_accounts
                                                .iter()
                                                .find(|m| m.id == node.trigger_mail_account_id)
                                                .map(|m| if m.label.is_empty() { m.address.clone() } else { m.label.clone() })
                                                .unwrap_or_else(|| "Selected mailbox".to_string())
                                        };
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new("Mailbox").font(regular_font(10.5)).color(TEXT_MUTED()));
                                            egui::ComboBox::from_id_salt(("wf_trig_mail", &node.id))
                                                .selected_text(egui::RichText::new(sel_mail).font(regular_font(10.5)))
                                                .width((inner.width() - 62.0).max(120.0))
                                                .show_ui(ui, |ui| {
                                                    if ui.selectable_label(node.trigger_mail_account_id.is_empty(), "Any connected mailbox").clicked() {
                                                        node.trigger_mail_account_id.clear();
                                                        action.dirty = true;
                                                    }
                                                    for ma in mail_accounts {
                                                        let lbl = if ma.label.is_empty() { ma.address.clone() } else { format!("{} ({})", ma.label, ma.address) };
                                                        if ui.selectable_label(node.trigger_mail_account_id == ma.id, lbl).clicked() {
                                                            node.trigger_mail_account_id = ma.id.clone();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                        ui.add_space(4.0);
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.trigger_filter)
                                                            .hint_text("Filter sender/subject (e.g. invoice, @client)…")
                                                            .frame(false)
                                                            .desired_width((inner.width() - 12.0).max(120.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Real-time IMAP IDLE push — zero polling delay.")
                                                .font(regular_font(9.8))
                                                .color(ACCENT_GREEN()),
                                        );
                                    }
                                    "webhook" => {
                                        let hook_url = server_trigger_for_wf
                                            .as_ref()
                                            .and_then(|t| t.webhook_url.as_deref())
                                            .filter(|s| !s.is_empty())
                                            .unwrap_or(node.trigger_webhook_url.as_str());
                                        if !hook_url.is_empty() {
                                            egui::Frame::NONE
                                                .fill(BG_INPUT())
                                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 85)))
                                                .corner_radius(CornerRadius::same(6))
                                                .inner_margin(egui::Margin::symmetric(6, 4))
                                                .show(ui, |ui| {
                                                    ui.horizontal(|ui| {
                                                        let clipped: String = if hook_url.chars().count() > 28 {
                                                            format!("…{}", hook_url.chars().rev().take(26).collect::<String>().chars().rev().collect::<String>())
                                                        } else {
                                                            hook_url.to_string()
                                                        };
                                                        ui.label(egui::RichText::new(clipped).font(mono_font(9.8)).color(ACCENT_GREEN()))
                                                            .on_hover_text(hook_url);
                                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                            if ui.small_button("Copy").clicked() {
                                                                ctx.copy_text(hook_url.to_string());
                                                            }
                                                        });
                                                    });
                                                });
                                        } else {
                                            ui.label(
                                                egui::RichText::new("Click Save trigger above to generate your secret webhook URL.")
                                                    .font(regular_font(10.2))
                                                    .color(TEXT_MUTED()),
                                            );
                                        }
                                        ui.add_space(4.0);
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.trigger_filter)
                                                            .hint_text("Optional payload keyword filter…")
                                                            .frame(false)
                                                            .desired_width((inner.width() - 12.0).max(120.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                        ui.add_space(3.0);
                                        ui.label(
                                            egui::RichText::new("Accepts POST JSON/text from Stripe, GitHub, Shopify, Zapier…")
                                                .font(regular_font(9.6))
                                                .color(TEXT_FAINT()),
                                        );
                                    }
                                    "inbox_message" => {
                                        let sel_room = if node.trigger_inbox_room_id.is_empty() {
                                            "Any Shared Inbox room".to_string()
                                        } else {
                                            inbox_rooms
                                                .iter()
                                                .find(|r| r.id == node.trigger_inbox_room_id)
                                                .map(|r| r.title.clone())
                                                .unwrap_or_else(|| "Selected room".to_string())
                                        };
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new("Room").font(regular_font(10.5)).color(TEXT_MUTED()));
                                            egui::ComboBox::from_id_salt(("wf_trig_room", &node.id))
                                                .selected_text(egui::RichText::new(sel_room).font(regular_font(10.5)))
                                                .width((inner.width() - 52.0).max(120.0))
                                                .show_ui(ui, |ui| {
                                                    if ui.selectable_label(node.trigger_inbox_room_id.is_empty(), "Any Shared Inbox room").clicked() {
                                                        node.trigger_inbox_room_id.clear();
                                                        action.dirty = true;
                                                    }
                                                    for r in inbox_rooms {
                                                        if ui.selectable_label(node.trigger_inbox_room_id == r.id, &r.title).clicked() {
                                                            node.trigger_inbox_room_id = r.id.clone();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                        ui.add_space(4.0);
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.trigger_filter)
                                                            .hint_text("Filter message text (optional)…")
                                                            .frame(false)
                                                            .desired_width((inner.width() - 12.0).max(120.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Fires instantly when a human posts in Shared Inbox.")
                                                .font(regular_font(9.8))
                                                .color(TEXT_FAINT()),
                                        );
                                    }
                                    "coding_finished" => {
                                        let sel_proj = if node.trigger_project_path.is_empty() {
                                            "Any Coding project".to_string()
                                        } else {
                                            projects
                                                .iter()
                                                .find(|p| p.path == node.trigger_project_path)
                                                .map(|p| p.name.clone())
                                                .unwrap_or_else(|| node.trigger_project_path.clone())
                                        };
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new("Project").font(regular_font(10.5)).color(TEXT_MUTED()));
                                            egui::ComboBox::from_id_salt(("wf_trig_proj", &node.id))
                                                .selected_text(egui::RichText::new(sel_proj).font(regular_font(10.5)))
                                                .width((inner.width() - 60.0).max(120.0))
                                                .show_ui(ui, |ui| {
                                                    if ui.selectable_label(node.trigger_project_path.is_empty(), "Any Coding project").clicked() {
                                                        node.trigger_project_path.clear();
                                                        action.dirty = true;
                                                    }
                                                    for p in projects {
                                                        if ui.selectable_label(node.trigger_project_path == p.path, &p.name).clicked() {
                                                            node.trigger_project_path = p.path.clone();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                        ui.add_space(4.0);
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.trigger_filter)
                                                            .hint_text("Filter status (e.g. completed, failed, blocked)…")
                                                            .frame(false)
                                                            .desired_width((inner.width() - 12.0).max(120.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                        ui.add_space(4.0);
                                        ui.label(
                                            egui::RichText::new("Fires when a Coding Agent run finishes.")
                                                .font(regular_font(9.8))
                                                .color(TEXT_FAINT()),
                                        );
                                    }
                                    "schedule" => {
                                        ui.horizontal(|ui| {
                                            ui.spacing_mut().item_spacing.x = 4.0;
                                            egui::ComboBox::from_id_salt(("wf_trig_rec", &node.id))
                                                .selected_text(egui::RichText::new(&node.recurrence).font(regular_font(11.0)))
                                                .width(74.0)
                                                .show_ui(ui, |ui| {
                                                    for rec in ["Daily", "Weekdays", "Weekly", "Interval", "Once"] {
                                                        if ui.selectable_label(node.recurrence == rec, rec).clicked() {
                                                            node.recurrence = rec.to_string();
                                                            node.days_label = match rec {
                                                                "Weekdays" => "Mon–Fri".to_string(),
                                                                "Weekly" => "Mon/Wed/Fri".to_string(),
                                                                "Interval" => "1h".to_string(),
                                                                "Once" => "Today".to_string(),
                                                                _ => "Every day".to_string(),
                                                            };
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                            if node.recurrence == "Weekly" {
                                                egui::ComboBox::from_id_salt(("wf_trig_days", &node.id))
                                                    .selected_text(egui::RichText::new(&node.days_label).font(regular_font(10.8)))
                                                    .width(82.0)
                                                    .show_ui(ui, |ui| {
                                                        for d in ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon/Wed/Fri", "Weekends"] {
                                                            if ui.selectable_label(node.days_label == d, d).clicked() {
                                                                node.days_label = d.to_string();
                                                                action.dirty = true;
                                                            }
                                                        }
                                                    });
                                            } else if node.recurrence == "Interval" {
                                                ui.label(egui::RichText::new("every").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                egui::ComboBox::from_id_salt(("wf_trig_iv", &node.id))
                                                    .selected_text(egui::RichText::new(&node.days_label).font(regular_font(10.8)))
                                                    .width(64.0)
                                                    .show_ui(ui, |ui| {
                                                        for iv in ["15m", "30m", "1h", "2h", "6h", "12h"] {
                                                            if ui.selectable_label(node.days_label == iv, iv).clicked() {
                                                                node.days_label = iv.to_string();
                                                                action.dirty = true;
                                                            }
                                                        }
                                                    });
                                            } else {
                                                pill_chip(ui, &node.days_label);
                                            }
                                            if node.recurrence != "Interval" {
                                                egui::Frame::NONE
                                                    .fill(BG_INPUT())
                                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                    .corner_radius(CornerRadius::same(6))
                                                    .inner_margin(egui::Margin::symmetric(5, 2))
                                                    .show(ui, |ui| {
                                                        if ui.add(TextEdit::singleline(&mut node.at_time).frame(false).desired_width(36.0)).changed() {
                                                            action.dirty = true;
                                                        }
                                                    });
                                            }
                                        });
                                    }
                                    _ => {
                                        ui.label(egui::RichText::new("Runs on demand when you click Run.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                    }
                                }

                                ui.add_space(6.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 4))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::singleline(&mut node.test_input)
                                                    .hint_text("Test payload passed as {{input}}…")
                                                    .frame(false)
                                                    .desired_width((inner.width() - 12.0).max(100.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(8.0);
                                ui.horizontal(|ui| {
                                    if node_run_button(ui, "Run now", true, !is_running) {
                                        state.show_run_log = true;
                                        action.run_workflow_graph = Some((active_idx, Some(node.id.clone())));
                                    }
                                    if matches!(trig_canon, "app_event" | "mail_received" | "webhook" | "inbox_message" | "coding_finished") {
                                        if ui
                                            .add(
                                                egui::Button::new(
                                                    egui::RichText::new("Test trigger")
                                                        .font(medium_font(10.5))
                                                        .color(TEXT_PRIMARY()),
                                                )
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(7))
                                                .min_size(vec2(82.0, 26.0)),
                                            )
                                            .on_hover_text("Save & pull a live test event from the server")
                                            .clicked()
                                        {
                                            state.show_run_log = true;
                                            action.test_trigger_index = Some(active_idx);
                                        }
                                    }
                                });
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
                                                    .hint_text("Prompt instructions (use {{input}} for prior step)…")
                                                    .frame(false)
                                                    .desired_rows(3)
                                                    .desired_width((inner.width() - 16.0).max(120.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Min), |ui| {
                                            if ui
                                                .add(
                                                    egui::Button::new(
                                                        egui::RichText::new("+ {{input}}")
                                                            .font(mono_font(10.0))
                                                            .color(ACCENT_BLUE()),
                                                    )
                                                    .frame(false),
                                                )
                                                .on_hover_text("Insert upstream step output variable")
                                                .clicked()
                                            {
                                                if !node.prompt.is_empty() && !node.prompt.ends_with(' ') && !node.prompt.ends_with('\n') {
                                                    node.prompt.push(' ');
                                                }
                                                node.prompt.push_str("{{input}}");
                                                action.dirty = true;
                                            }
                                        });
                                    });
                                ui.add_space(7.0);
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
                                        .width(102.0)
                                        .show_ui(ui, |ui| {
                                            for ag in agents {
                                                if ui.selectable_label(node.agent_id == ag.id || (node.agent_id.is_empty() && node.agent_name == ag.name), &ag.name).clicked() {
                                                    node.agent_id = ag.id.clone();
                                                    node.agent_name = ag.name.clone();
                                                    if let Some(col) = &ag.avatar.color {
                                                        node.agent_color = col.clone();
                                                    }
                                                    if let Some(sh) = &ag.avatar.shape {
                                                        node.agent_shape = sh.clone();
                                                    }
                                                    action.dirty = true;
                                                }
                                            }
                                        });
                                    let mshort: String = if node.model_label.chars().count() > 16 {
                                        format!("{}…", node.model_label.chars().take(15).collect::<String>())
                                    } else {
                                        node.model_label.clone()
                                    };
                                    egui::ComboBox::from_id_salt(("wf_mod", &node.id))
                                        .selected_text(egui::RichText::new(mshort).font(regular_font(10.5)).color(TEXT_MUTED()))
                                        .width(114.0)
                                        .show_ui(ui, |ui| {
                                            if ui.selectable_label(node.model_provider.is_empty(), "Default model").clicked() {
                                                node.model_provider.clear();
                                                node.model_label = default_model.clone();
                                                action.dirty = true;
                                            }
                                            for (pid, mid, disp) in &connected_models {
                                                let sel = node.model_provider == *pid && node.model_label == *mid;
                                                if ui.selectable_label(sel, disp).clicked() {
                                                    node.model_provider = pid.clone();
                                                    node.model_label = mid.clone();
                                                    action.dirty = true;
                                                }
                                            }
                                        });
                                });
                                ui.add_space(7.0);
                                if node_run_button(ui, "Run step", true, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::Output => {
                                egui::Frame::NONE
                                    .fill(BG_NODE_HEADER())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::symmetric(8, 5))
                                    .show(ui, |ui| {
                                        ui.set_width((inner.width() - 16.0).max(120.0));
                                        ui.horizontal(|ui| {
                                            let (br, _) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::hover());
                                            paint_bell_badge(ui.painter(), br.center(), 13.0);
                                            egui::ComboBox::from_id_salt(("wf_out_type", &node.id))
                                                .selected_text(egui::RichText::new(&node.output_type).font(bold_font(11.5)).color(TEXT_PRIMARY()))
                                                .width(136.0)
                                                .show_ui(ui, |ui| {
                                                    for ot in ["Notification", "Chat message", "Shared Inbox", "Pinned widget", "Email"] {
                                                        if ui.selectable_label(node.output_type == ot, ot).clicked() {
                                                            node.output_type = ot.to_string();
                                                            action.dirty = true;
                                                        }
                                                    }
                                                });
                                        });
                                    });
                                ui.add_space(6.0);
                                // Contextual target selector (Chat / Shared Inbox / Widget / Email)
                                let ot_lc = node.output_type.to_ascii_lowercase();
                                if ot_lc.contains("inbox") {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("Room").font(regular_font(11.0)).color(TEXT_MUTED()));
                                        let sel_room = if node.output_inbox_room_id.is_empty() {
                                            "First Shared Inbox room".to_string()
                                        } else {
                                            inbox_rooms
                                                .iter()
                                                .find(|r| r.id == node.output_inbox_room_id)
                                                .map(|r| r.title.clone())
                                                .unwrap_or_else(|| "Selected room".to_string())
                                        };
                                        egui::ComboBox::from_id_salt(("wf_out_inbox", &node.id))
                                            .selected_text(egui::RichText::new(sel_room).font(regular_font(10.8)))
                                            .width((inner.width() - 56.0).max(110.0))
                                            .show_ui(ui, |ui| {
                                                for r in inbox_rooms {
                                                    if ui.selectable_label(node.output_inbox_room_id == r.id, &r.title).clicked() {
                                                        node.output_inbox_room_id = r.id.clone();
                                                        action.dirty = true;
                                                    }
                                                }
                                            });
                                    });
                                    ui.add_space(5.0);
                                } else if ot_lc.contains("chat") || ot_lc.contains("widget") {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("Target").font(regular_font(11.0)).color(TEXT_MUTED()));
                                        let sel_conv_name = if node.output_target_conv_id.is_empty() {
                                            "Auto (agent chat)".to_string()
                                        } else {
                                            conversations
                                                .iter()
                                                .find(|c| c.id == node.output_target_conv_id)
                                                .map(|c| c.title.clone())
                                                .filter(|s| !s.trim().is_empty())
                                                .unwrap_or_else(|| "Selected chat".to_string())
                                        };
                                        egui::ComboBox::from_id_salt(("wf_out_conv", &node.id))
                                            .selected_text(egui::RichText::new(sel_conv_name).font(regular_font(10.8)))
                                            .width((inner.width() - 56.0).max(110.0))
                                            .show_ui(ui, |ui| {
                                                if ui.selectable_label(node.output_target_conv_id.is_empty(), "Auto (agent chat)").clicked() {
                                                    node.output_target_conv_id.clear();
                                                    action.dirty = true;
                                                }
                                                for c in conversations {
                                                    let title = if c.title.trim().is_empty() { &c.id } else { &c.title };
                                                    if ui.selectable_label(node.output_target_conv_id == c.id, title).clicked() {
                                                        node.output_target_conv_id = c.id.clone();
                                                        action.dirty = true;
                                                    }
                                                }
                                            });
                                    });
                                    ui.add_space(5.0);
                                } else if ot_lc.contains("email") {
                                    ui.horizontal(|ui| {
                                        ui.label(egui::RichText::new("To").font(regular_font(11.0)).color(TEXT_MUTED()));
                                        egui::Frame::NONE
                                            .fill(BG_INPUT())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(6))
                                            .inner_margin(egui::Margin::symmetric(6, 3))
                                            .show(ui, |ui| {
                                                let hint = if mail_accounts.is_empty() {
                                                    "Connect mailbox in Mail first…"
                                                } else {
                                                    "recipient@example.com"
                                                };
                                                if ui
                                                    .add(
                                                        TextEdit::singleline(&mut node.output_email_to)
                                                            .hint_text(hint)
                                                            .frame(false)
                                                            .desired_width((inner.width() - 42.0).max(110.0)),
                                                    )
                                                    .changed()
                                                {
                                                    action.dirty = true;
                                                }
                                            });
                                    });
                                    ui.add_space(5.0);
                                }

                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Title").font(regular_font(11.0)).color(TEXT_MUTED()));
                                    egui::Frame::NONE
                                        .fill(BG_INPUT())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(6))
                                        .inner_margin(egui::Margin::symmetric(6, 3))
                                        .show(ui, |ui| {
                                            if ui
                                                .add(
                                                    TextEdit::singleline(&mut node.output_title)
                                                        .frame(false)
                                                        .desired_width((inner.width() - 56.0).max(110.0)),
                                                )
                                                .changed()
                                            {
                                                action.dirty = true;
                                            }
                                        });
                                });
                                ui.add_space(5.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 4))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::singleline(&mut node.output_body)
                                                    .hint_text("Uses {{input}} when empty")
                                                    .frame(false)
                                                    .desired_width((inner.width() - 12.0).max(110.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(8.0);
                                if node_run_button(ui, "Run step", false, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::Condition => {
                                ui.label(egui::RichText::new("Condition rule (evaluates upstream output)").font(regular_font(10.8)).color(TEXT_MUTED()));
                                ui.add_space(4.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 4))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::singleline(&mut node.condition_expr)
                                                    .hint_text("e.g. contains \"urgent\"")
                                                    .frame(false)
                                                    .desired_width((inner.width() - 12.0).max(110.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(5.0);
                                ui.horizontal_wrapped(|ui| {
                                    ui.spacing_mut().item_spacing = vec2(4.0, 3.0);
                                    for preset in ["not_empty", "contains \"urgent\"", "not_contains \"error\"", "length > 20"] {
                                        if ui
                                            .add(
                                                egui::Button::new(egui::RichText::new(preset).font(mono_font(9.5)).color(TEXT_SECONDARY()))
                                                    .fill(BG_ELEVATED())
                                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                    .corner_radius(CornerRadius::same(5)),
                                            )
                                            .clicked()
                                        {
                                            node.condition_expr = preset.to_string();
                                            action.dirty = true;
                                        }
                                    }
                                });
                                ui.add_space(7.0);
                                if node_run_button(ui, "Test rule", false, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::HttpRequest => {
                                ui.horizontal(|ui| {
                                    egui::ComboBox::from_id_salt(("wf_http_m", &node.id))
                                        .selected_text(egui::RichText::new(&node.http_method).font(bold_font(10.8)).color(ACCENT_COBALT()))
                                        .width(64.0)
                                        .show_ui(ui, |ui| {
                                            for m in ["GET", "POST", "PUT", "PATCH", "DELETE"] {
                                                if ui.selectable_label(node.http_method == m, m).clicked() {
                                                    node.http_method = m.to_string();
                                                    action.dirty = true;
                                                }
                                            }
                                        });
                                    egui::Frame::NONE
                                        .fill(BG_INPUT())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(6))
                                        .inner_margin(egui::Margin::symmetric(6, 3))
                                        .show(ui, |ui| {
                                            if ui
                                                .add(
                                                    TextEdit::singleline(&mut node.http_url)
                                                        .hint_text("https://api.example.com/...")
                                                        .frame(false)
                                                        .desired_width((inner.width() - 84.0).max(90.0)),
                                                )
                                                .changed()
                                            {
                                                action.dirty = true;
                                            }
                                        });
                                });
                                ui.add_space(5.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 3))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::singleline(&mut node.http_auth_header)
                                                    .hint_text("Auth token / Bearer header (optional)")
                                                    .frame(false)
                                                    .desired_width((inner.width() - 12.0).max(100.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(5.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 4))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::multiline(&mut node.http_body)
                                                    .hint_text("JSON body for POST/PUT (supports {{input}})")
                                                    .frame(false)
                                                    .desired_rows(2)
                                                    .desired_width((inner.width() - 12.0).max(100.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(7.0);
                                if node_run_button(ui, "Test request", false, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::Transform => {
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Op").font(regular_font(11.0)).color(TEXT_MUTED()));
                                    egui::ComboBox::from_id_salt(("wf_tr_op", &node.id))
                                        .selected_text(egui::RichText::new(&node.transform_op).font(bold_font(11.0)))
                                        .width((inner.width() - 36.0).max(120.0))
                                        .show_ui(ui, |ui| {
                                            for op in ["Template", "JSON extract", "Replace", "Uppercase", "Lowercase", "Trim", "First line", "Word count"] {
                                                if ui.selectable_label(node.transform_op == op, op).clicked() {
                                                    node.transform_op = op.to_string();
                                                    action.dirty = true;
                                                }
                                            }
                                        });
                                });
                                ui.add_space(6.0);
                                let hint = match node.transform_op.as_str() {
                                    "JSON extract" => "dot path e.g. data.items.0.title",
                                    "Replace" => "old => new",
                                    _ => "Template e.g. [{{date}}] {{input}}",
                                };
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(6, 4))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::multiline(&mut node.transform_arg)
                                                    .hint_text(hint)
                                                    .frame(false)
                                                    .desired_rows(2)
                                                    .desired_width((inner.width() - 12.0).max(100.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(8.0);
                                if node_run_button(ui, "Test transform", false, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::CodingTask => {
                                ui.horizontal(|ui| {
                                    let proj_lbl = projects
                                        .iter()
                                        .find(|p| p.path == node.coding_project_path)
                                        .map(|p| p.name.as_str())
                                        .filter(|s| !s.is_empty())
                                        .unwrap_or("Default project");
                                    egui::ComboBox::from_id_salt(("wf_code_proj", &node.id))
                                        .selected_text(egui::RichText::new(proj_lbl).font(medium_font(10.8)))
                                        .width((inner.width() - 74.0).max(110.0))
                                        .show_ui(ui, |ui| {
                                            for p in projects {
                                                if ui.selectable_label(node.coding_project_path == p.path, &p.name).clicked() {
                                                    node.coding_project_path = p.path.clone();
                                                    action.dirty = true;
                                                }
                                            }
                                        });
                                    egui::ComboBox::from_id_salt(("wf_code_mode", &node.id))
                                        .selected_text(if node.coding_mode == "fast" { "Fast" } else { "Agent" })
                                        .width(62.0)
                                        .show_ui(ui, |ui| {
                                            if ui.selectable_label(node.coding_mode != "fast", "Agent").clicked() {
                                                node.coding_mode = "agent".into();
                                                action.dirty = true;
                                            }
                                            if ui.selectable_label(node.coding_mode == "fast", "Fast").clicked() {
                                                node.coding_mode = "fast".into();
                                                action.dirty = true;
                                            }
                                        });
                                });
                                ui.add_space(6.0);
                                egui::Frame::NONE
                                    .fill(BG_INPUT())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::same(7))
                                    .show(ui, |ui| {
                                        if ui
                                            .add(
                                                TextEdit::multiline(&mut node.prompt)
                                                    .hint_text("Coding goal (e.g. run tests, fix lint, build feature)…")
                                                    .frame(false)
                                                    .desired_rows(3)
                                                    .desired_width((inner.width() - 14.0).max(110.0)),
                                            )
                                            .changed()
                                        {
                                            action.dirty = true;
                                        }
                                    });
                                ui.add_space(8.0);
                                if node_run_button(ui, "Run coding task", true, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
                                }
                            }
                            WorkflowNodeKind::Delay => {
                                ui.label(egui::RichText::new("Pause before continuing to next step").font(regular_font(10.8)).color(TEXT_MUTED()));
                                ui.add_space(6.0);
                                ui.horizontal(|ui| {
                                    for (secs, lbl) in [(5, "5s"), (15, "15s"), (30, "30s"), (60, "1m"), (300, "5m")] {
                                        let sel = node.delay_seconds == secs;
                                        if ui
                                            .add(
                                                egui::Button::new(egui::RichText::new(lbl).font(mono_font(10.2)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                                    .corner_radius(CornerRadius::same(6)),
                                            )
                                            .clicked()
                                        {
                                            node.delay_seconds = secs;
                                            action.dirty = true;
                                        }
                                    }
                                });
                                ui.add_space(8.0);
                                if node_run_button(ui, "Test delay", false, !is_running) {
                                    state.show_run_log = true;
                                    action.run_single_node = Some((active_idx, node.id.clone()));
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
                        let active_target = state.connecting_from.as_deref().is_some_and(|f| f != node.id);
                        painter.circle_filled(
                            pc,
                            10.5 * state.zoom,
                            if active_target { ACCENT_GREEN() } else { with_alpha(PORT_TEAL(), 175) },
                        );
                        painter.circle_stroke(pc, 10.5 * state.zoom, Stroke::new(1.0, Color32::from_rgb(0x6E, 0xA8, 0xB8)));
                        painter.text(pc, Align2::CENTER_CENTER, "T", bold_font(10.0 * state.zoom), TEXT_PRIMARY());
                        let presp = ui.interact(pr, Id::new(("port_in", &node.id)), Sense::click());
                        if presp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if presp.secondary_clicked() {
                            disconnect_in_node_id = Some(node.id.clone());
                        } else if presp.on_hover_text("Click to connect · Right-click to disconnect").clicked() {
                            if let Some(from_id) = state.connecting_from.take() {
                                if from_id != node.id {
                                    new_edge = Some((from_id, node.id.clone()));
                                }
                            }
                        }
                    }
                    if has_out {
                        let pc = pos2(nrect.max.x + 12.0 * state.zoom, nrect.center().y);
                        let pr = Rect::from_center_size(pc, vec2(22.0, 22.0) * state.zoom);
                        let is_src = state.connecting_from.as_deref() == Some(node.id.as_str());
                        painter.circle_filled(
                            pc,
                            10.5 * state.zoom,
                            if is_src { ACCENT_BLUE() } else { with_alpha(PORT_TEAL(), 175) },
                        );
                        painter.circle_stroke(pc, 10.5 * state.zoom, Stroke::new(1.0, Color32::from_rgb(0x6E, 0xA8, 0xB8)));
                        painter.text(pc, Align2::CENTER_CENTER, "T", bold_font(10.0 * state.zoom), TEXT_PRIMARY());
                        let presp = ui.interact(pr, Id::new(("port_out", &node.id)), Sense::click());
                        if presp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if presp.on_hover_text("Click to connect to another node's input").clicked() {
                            if is_src {
                                state.connecting_from = None;
                            } else {
                                state.connecting_from = Some(node.id.clone());
                            }
                        }
                    }
                }

                if let Some((from_id, to_id)) = new_edge {
                    let exists = wf_mut
                        .edges
                        .iter()
                        .any(|e| e.from_node == from_id && e.to_node == to_id);
                    if !exists {
                        wf_mut.edges.push(WorkflowEdge {
                            id: uuid::Uuid::new_v4().to_string(),
                            from_node: from_id,
                            to_node: to_id,
                        });
                        action.dirty = true;
                    }
                }
                if let Some(tid) = disconnect_in_node_id {
                    wf_mut.edges.retain(|e| e.to_node != tid);
                    action.dirty = true;
                }
                if let Some(cloned) = duplicate_node {
                    wf_mut.nodes.push(cloned);
                    action.dirty = true;
                }
                if let Some(nid) = delete_node_id {
                    wf_mut.nodes.retain(|n| n.id != nid);
                    wf_mut.edges.retain(|e| e.from_node != nid && e.to_node != nid);
                    state.node_statuses.remove(&nid);
                    action.dirty = true;
                }
            }

            if ui.input(|i| i.key_pressed(egui::Key::Escape)) {
                state.connecting_from = None;
                state.add_menu_open = false;
                state.templates_menu_open = false;
                state.editing_annotation_id = None;
                state.confirm_delete_workflow = false;
            }

            // 3. Top-left overlay: "All workflows [N]" + "Templates".
            let all_pos = pos2(canvas_rect.min.x + 16.0, canvas_rect.min.y + 12.0);
            egui::Area::new(Id::new("wf_all_overlay"))
                .order(egui::Order::Foreground)
                .fixed_pos(all_pos)
                .show(ctx, |ui| {
                    ui.horizontal(|ui| {
                        let (br, bresp) = ui.allocate_exact_size(vec2(142.0, 28.0), Sense::click());
                        ui.painter().rect_filled(br, CornerRadius::same(9), with_alpha(BG_CARD(), 238));
                        ui.painter().rect_stroke(br, CornerRadius::same(9), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                        paint_grid(ui.painter(), pos2(br.min.x + 15.0, br.center().y), 11.0, TEXT_MUTED());
                        ui.painter().text(pos2(br.min.x + 28.0, br.center().y), Align2::LEFT_CENTER, format!("All workflows  {wf_count}"), regular_font(11.5), TEXT_SECONDARY());
                        if bresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if bresp.clicked() {
                            state.all_dropdown_open = !state.all_dropdown_open;
                            state.templates_menu_open = false;
                        }

                        let (tr, tresp) = ui.allocate_exact_size(vec2(96.0, 28.0), Sense::click());
                        ui.painter().rect_filled(tr, CornerRadius::same(9), with_alpha(BG_CARD(), 238));
                        ui.painter().rect_stroke(tr, CornerRadius::same(9), Stroke::new(1.0, if state.templates_menu_open { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);
                        ui.painter().text(tr.center(), Align2::CENTER_CENTER, "Templates", medium_font(11.2), TEXT_SECONDARY());
                        if tresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if tresp.on_hover_text("Create a ready-to-run workflow from a template").clicked() {
                            state.templates_menu_open = !state.templates_menu_open;
                            state.all_dropdown_open = false;
                        }
                    });
                    if state.templates_menu_open {
                        ui.add_space(4.0);
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_STRONG()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::same(8))
                            .show(ui, |ui| {
                                ui.set_min_width(230.0);
                                for (tid, title, desc) in [
                                    ("app_event_triage", "Connected App Event Triage", "App Event (Gmail/Slack/GitHub…) → Agent → Condition → Inbox"),
                                    ("webhook_automation", "Webhook Automation", "Incoming Webhook → Transform → Agent → Notification"),
                                    ("api_alert", "API Check & Alert", "Trigger → HTTP / API → Condition → Notification"),
                                    ("code_review_inbox", "Code Review → Shared Inbox", "Trigger → Coding Agent → Transform → Shared Inbox"),
                                    ("research_widget", "Research → Pinned Widget", "Trigger → Agent → Delay → Pinned widget"),
                                    ("starter", "Morning Brief (Starter)", "Trigger → Agent → Output"),
                                ] {
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new(title).font(bold_font(11.5)).color(TEXT_PRIMARY())).frame(false))
                                        .on_hover_text(desc)
                                        .clicked()
                                    {
                                        let wf = build_workflow_template(
                                            tid,
                                            agents,
                                            projects,
                                            inbox_rooms,
                                            &default_provider,
                                            &default_model,
                                        );
                                        workflows.push(wf);
                                        state.active_index = workflows.len() - 1;
                                        state.templates_menu_open = false;
                                        state.zoom = 0.88;
                                        state.pan = vec2(12.0, 32.0);
                                        action.dirty = true;
                                    }
                                    ui.label(egui::RichText::new(desc).font(regular_font(9.8)).color(TEXT_FAINT()));
                                    ui.add_space(4.0);
                                }
                            });
                    }
                    if state.all_dropdown_open {
                        egui::Frame::NONE
                            .fill(BG_CARD())
                            .stroke(Stroke::new(1.0, BORDER_STRONG()))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::same(8))
                            .show(ui, |ui| {
                                ui.set_min_width(196.0);
                                for (idx, w) in workflows.iter().enumerate() {
                                    ui.horizontal(|ui| {
                                        let dot_col = if w.enabled { ACCENT_GREEN() } else { TEXT_FAINT() };
                                        let (dr, _) = ui.allocate_exact_size(vec2(8.0, 14.0), Sense::hover());
                                        ui.painter().circle_filled(dr.center(), 3.0, dot_col);
                                        if ui.selectable_label(state.active_index == idx, &w.name).clicked() {
                                            state.active_index = idx;
                                            state.all_dropdown_open = false;
                                            state.renaming_workflow = false;
                                            state.confirm_delete_workflow = false;
                                        }
                                    });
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
                                    ui.add(TextEdit::singleline(&mut state.search_query).hint_text("Search nodes…").desired_width(160.0));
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

            // 4. Bottom Floating Controls.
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
                                    state.pan = vec2(18.0, 42.0);
                                }
                                let (mmr, mmresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                                paint_minimap(ui.painter(), mmr.center(), 12.0, if state.show_minimap { TEXT_PRIMARY() } else { TEXT_MUTED() });
                                if mmresp.on_hover_text("Toggle minimap").clicked() {
                                    state.show_minimap = !state.show_minimap;
                                }
                            });
                        });
                });

            // Bottom-center tool dock with Tidy auto-layout & '+ Add node' (8 tools!).
            let has_strokes = workflows[state.active_index]
                .annotations
                .iter()
                .any(|a| matches!(a.kind, CanvasAnnotationKind::Stroke { .. }));
            let dock_w = if has_strokes { 470.0 } else { 394.0 };
            egui::Area::new(Id::new("wf_tool_dock"))
                .order(egui::Order::Foreground)
                .fixed_pos(pos2((canvas_rect.center().x - dock_w * 0.5).max(canvas_rect.min.x + 170.0), bottom_y - 3.0))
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

                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Tidy").font(medium_font(10.8)).color(TEXT_SECONDARY()))
                                            .fill(BG_ELEVATED())
                                            .corner_radius(CornerRadius::same(8)),
                                    )
                                    .on_hover_text("Auto-arrange nodes cleanly left to right")
                                    .clicked()
                                {
                                    auto_layout_workflow(&mut workflows[state.active_index]);
                                    state.pan = vec2(12.0, 32.0);
                                    action.dirty = true;
                                }

                                if has_strokes
                                    && ui
                                        .add(
                                            egui::Button::new(egui::RichText::new("Clear ink").font(regular_font(10.5)).color(TEXT_MUTED()))
                                                .fill(BG_ELEVATED())
                                                .corner_radius(CornerRadius::same(8)),
                                        )
                                        .clicked()
                                {
                                    workflows[state.active_index]
                                        .annotations
                                        .retain(|a| !matches!(a.kind, CanvasAnnotationKind::Stroke { .. }));
                                    action.dirty = true;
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
                                let first_agent = agents.first();
                                let first_proj = projects.first().map(|p| p.path.clone()).unwrap_or_default();
                                let first_room = inbox_rooms.first().map(|r| r.id.clone()).unwrap_or_default();
                                ui.horizontal_wrapped(|ui| {
                                    ui.set_max_width(420.0);
                                    for (kind, label) in [
                                        (WorkflowNodeKind::Trigger, "Trigger"),
                                        (WorkflowNodeKind::Agent, "Agent"),
                                        (WorkflowNodeKind::CodingTask, "Coding Agent"),
                                        (WorkflowNodeKind::HttpRequest, "HTTP / API"),
                                        (WorkflowNodeKind::Transform, "Transform"),
                                        (WorkflowNodeKind::Condition, "Condition"),
                                        (WorkflowNodeKind::Delay, "Delay"),
                                        (WorkflowNodeKind::Output, "Output"),
                                    ] {
                                        if ui.button(label).clicked() {
                                            let wf = &mut workflows[state.active_index];
                                            let mut node = WorkflowNode {
                                                id: uuid::Uuid::new_v4().to_string(),
                                                kind,
                                                title: label.to_string(),
                                                x: 160.0 + (wf.nodes.len() as f32 * 56.0),
                                                y: 120.0 + (wf.nodes.len() as f32 * 26.0),
                                                ..Default::default()
                                            };
                                            if kind == WorkflowNodeKind::Agent {
                                                if let Some(ag) = first_agent {
                                                    node.agent_id = ag.id.clone();
                                                    node.agent_name = ag.name.clone();
                                                    if let Some(c) = &ag.avatar.color {
                                                        node.agent_color = c.clone();
                                                    }
                                                    if let Some(s) = &ag.avatar.shape {
                                                        node.agent_shape = s.clone();
                                                    }
                                                }
                                                node.model_provider = default_provider.clone();
                                                node.model_label = default_model.clone();
                                            } else if kind == WorkflowNodeKind::CodingTask {
                                                node.coding_project_path = first_proj.clone();
                                            } else if kind == WorkflowNodeKind::Output {
                                                node.output_inbox_room_id = first_room.clone();
                                            }
                                            if kind != WorkflowNodeKind::Trigger {
                                                if let Some(prev_id) = wf
                                                    .nodes
                                                    .iter()
                                                    .filter(|n| n.kind != WorkflowNodeKind::Output)
                                                    .max_by(|a, b| a.x.total_cmp(&b.x))
                                                    .map(|n| n.id.clone())
                                                {
                                                    wf.edges.push(WorkflowEdge {
                                                        id: uuid::Uuid::new_v4().to_string(),
                                                        from_node: prev_id,
                                                        to_node: node.id.clone(),
                                                    });
                                                }
                                            }
                                            wf.nodes.push(node);
                                            state.add_menu_open = false;
                                            action.dirty = true;
                                        }
                                    }
                                });
                            });
                    }
                });

            // Bottom-right workflow switcher pill (inside canvas).
            let active_name = workflows[state.active_index].name.clone();
            if canvas_rect.width() > 620.0 {
                egui::Area::new(Id::new("wf_bottom_switcher"))
                    .order(egui::Order::Foreground)
                    .fixed_pos(pos2(canvas_rect.max.x - 166.0, bottom_y))
                    .show(ctx, |ui| {
                        let (sr, sresp) = ui.allocate_exact_size(vec2(148.0, 32.0), Sense::click());
                        ui.painter().rect_filled(sr, CornerRadius::same(16), with_alpha(BG_CARD(), 240));
                        ui.painter().rect_stroke(sr, CornerRadius::same(16), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                        ui.painter().circle_filled(pos2(sr.min.x + 16.0, sr.center().y), 3.5, ACCENT_BLUE());
                        let clip: String = if active_name.chars().count() > 15 {
                            format!("{}…", active_name.chars().take(14).collect::<String>())
                        } else {
                            active_name
                        };
                        ui.painter().text(pos2(sr.min.x + 28.0, sr.center().y), Align2::LEFT_CENTER, &clip, regular_font(12.0), TEXT_PRIMARY());
                        paint_chevron_up(ui.painter(), pos2(sr.max.x - 16.0, sr.center().y), 10.0, TEXT_MUTED());
                        if sresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if sresp.clicked() && workflows.len() > 1 {
                            state.active_index = (state.active_index + 1) % workflows.len();
                        }
                    });
            }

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
                        WorkflowNodeKind::HttpRequest => ACCENT_COBALT(),
                        WorkflowNodeKind::Transform => Color32::from_rgb(0xC0, 0x84, 0xFC),
                        WorkflowNodeKind::CodingTask => ACCENT_GREEN(),
                        WorkflowNodeKind::Delay => ACCENT_AMBER(),
                    };
                    painter.rect_filled(Rect::from_min_size(pos2(nx, ny), vec2(22.0, 12.0)), CornerRadius::same(3), with_alpha(col, 180));
                }
            }

            // 5. Right-Side Live Execution Output / Run Log Drawer.
            if state.show_run_log && log_rect.width() > 120.0 {
                ui.painter().rect_filled(log_rect, CornerRadius::ZERO, BG_CARD());
                ui.painter().line_segment(
                    [pos2(log_rect.min.x, log_rect.min.y), pos2(log_rect.min.x, log_rect.max.y)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(log_rect.shrink(12.0)), |ui| {
                    ui.set_clip_rect(log_rect.shrink(6.0));
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new("Run Output").font(bold_font(13.5)).color(TEXT_PRIMARY()));
                        if is_running {
                            paint_status_pill(ui, "Running", ACCENT_BLUE());
                        }
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let (xr, xresp) = ui.allocate_exact_size(vec2(20.0, 20.0), Sense::click());
                            if xresp.hovered() {
                                ui.painter().rect_filled(xr, CornerRadius::same(5), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_close(ui.painter(), xr.center(), 9.5, TEXT_MUTED());
                            if xresp.clicked() {
                                state.show_run_log = false;
                            }
                            if !state.run_logs.is_empty()
                                && ui
                                    .add(egui::Button::new(egui::RichText::new("Clear").font(regular_font(10.5)).color(TEXT_MUTED())).frame(false))
                                    .clicked()
                            {
                                state.run_logs.clear();
                                state.node_statuses.clear();
                                state.last_run_summary = None;
                            }
                        });
                    });
                    ui.add_space(6.0);

                    if let Some((ok, summary)) = &state.last_run_summary {
                        let c = if *ok { ACCENT_GREEN() } else { ACCENT_RED() };
                        egui::Frame::NONE
                            .fill(with_alpha(c, 22))
                            .stroke(Stroke::new(1.0, with_alpha(c, 85)))
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(egui::Margin::symmetric(8, 6))
                            .show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.label(egui::RichText::new(summary).font(regular_font(11.2)).color(TEXT_PRIMARY()));
                            });
                        ui.add_space(8.0);
                    }

                    if state.run_logs.is_empty() {
                        ui.add_space(18.0);
                        ui.label(
                            egui::RichText::new("Click Run workflow or Run step on any node to execute live and inspect outputs here.")
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                        );
                    } else {
                        egui::ScrollArea::vertical()
                            .id_salt("wf_run_log_scroll")
                            .auto_shrink([false, false])
                            .show(ui, |ui| {
                                for step in &state.run_logs {
                                    let st_col = status_color(step.state);
                                    egui::Frame::NONE
                                        .fill(BG_NODE())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(10))
                                        .inner_margin(egui::Margin::same(9))
                                        .show(ui, |ui| {
                                            ui.set_width(ui.available_width());
                                            ui.horizontal(|ui| {
                                                let (kr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                                                match step.kind {
                                                    WorkflowNodeKind::Trigger => paint_lightning(ui.painter(), kr.center(), 11.0, ACCENT_AMBER()),
                                                    WorkflowNodeKind::Agent => paint_robot(ui.painter(), kr.center(), 11.0, ACCENT_BLUE()),
                                                    WorkflowNodeKind::Output => paint_paper_plane(ui.painter(), kr.center(), 11.0, ACCENT_GREEN()),
                                                    WorkflowNodeKind::Condition => {
                                                        ui.painter().text(kr.center(), Align2::CENTER_CENTER, "◇", regular_font(11.0), PORT_TEAL());
                                                    }
                                                    WorkflowNodeKind::HttpRequest => {
                                                        ui.painter().text(kr.center(), Align2::CENTER_CENTER, "↗", bold_font(11.0), ACCENT_COBALT());
                                                    }
                                                    WorkflowNodeKind::Transform => {
                                                        ui.painter().text(kr.center(), Align2::CENTER_CENTER, "ƒ", bold_font(11.0), Color32::from_rgb(0xC0, 0x84, 0xFC));
                                                    }
                                                    WorkflowNodeKind::CodingTask => {
                                                        ui.painter().text(kr.center(), Align2::CENTER_CENTER, "<>", mono_font(9.5), ACCENT_GREEN());
                                                    }
                                                    WorkflowNodeKind::Delay => {
                                                        ui.painter().text(kr.center(), Align2::CENTER_CENTER, "⏱", regular_font(10.5), ACCENT_AMBER());
                                                    }
                                                }
                                                ui.label(egui::RichText::new(&step.node_title).font(bold_font(11.8)).color(TEXT_PRIMARY()));
                                                paint_status_pill(ui, status_label(step.state), st_col);
                                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                    let (cr, cresp) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::click());
                                                    if cresp.hovered() {
                                                        ui.painter().rect_filled(cr, CornerRadius::same(4), BG_ELEVATED());
                                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                                    }
                                                    paint_copy(ui.painter(), cr.center(), 10.0, TEXT_MUTED());
                                                    if cresp.on_hover_text("Copy output").clicked() {
                                                        ctx.copy_text(step.output.clone());
                                                    }
                                                    if let Some(ms) = step.duration_ms {
                                                        ui.label(egui::RichText::new(format_duration(ms)).font(mono_font(10.0)).color(TEXT_FAINT()));
                                                    }
                                                });
                                            });
                                            if !step.timestamp.is_empty() {
                                                ui.label(egui::RichText::new(&step.timestamp).font(mono_font(9.5)).color(TEXT_FAINT()));
                                            }
                                            if !step.output.trim().is_empty() {
                                                ui.add_space(4.0);
                                                egui::Frame::NONE
                                                    .fill(BG_INPUT())
                                                    .corner_radius(CornerRadius::same(6))
                                                    .inner_margin(egui::Margin::same(6))
                                                    .show(ui, |ui| {
                                                        ui.set_width(ui.available_width());
                                                        ui.label(
                                                            egui::RichText::new(step.output.trim())
                                                                .font(regular_font(11.0))
                                                                .color(TEXT_SECONDARY()),
                                                        );
                                                    });
                                            }
                                        });
                                    ui.add_space(6.0);
                                }
                            });
                    }
                });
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
            ui.label(egui::RichText::new(label).font(regular_font(10.8)).color(TEXT_PRIMARY()));
        });
}

fn node_run_button(ui: &mut egui::Ui, label: &str, primary: bool, enabled: bool) -> bool {
    let fill = if !enabled {
        BG_ELEVATED()
    } else if primary {
        ACCENT_WHITE_BTN()
    } else {
        BG_ELEVATED()
    };
    let fg = if !enabled {
        TEXT_FAINT()
    } else if primary {
        ACCENT_WHITE_BTN_TEXT()
    } else {
        TEXT_PRIMARY()
    };
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 28.0), if enabled { Sense::click() } else { Sense::hover() });
    ui.painter().rect_filled(r, CornerRadius::same(8), fill);
    ui.painter().text(pos2(r.center().x - 8.0, r.center().y), Align2::CENTER_CENTER, label, bold_font(11.5), fg);
    paint_play(ui.painter(), pos2(r.center().x + 32.0, r.center().y), 9.5, fg);
    if enabled && resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    enabled && resp.clicked()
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
