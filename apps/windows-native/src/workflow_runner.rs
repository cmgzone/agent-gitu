use crate::api::gitu::GituApiClient;
use crate::api::AppEvent;
use crate::models::{
    InboxRoom, MailAccountInfo, Project, ScheduleItem, TeamConversation, Teammate, WorkflowGraph,
    WorkflowNode, WorkflowNodeKind, WorkflowNodeRunState, WorkflowStepLog,
};
use eframe::egui;
use serde_json::json;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc::UnboundedSender;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkflowScheduleSpec {
    pub title: String,
    pub goal: String,
    pub recurrence: String,
    pub every: Option<String>,
    pub at_time: Option<String>,
    pub days_of_week: Vec<i32>,
    pub agent_id: Option<String>,
    pub enabled: bool,
}

/// Extract server schedule fields from a visual workflow graph.
pub fn schedule_spec_from_workflow(wf: &WorkflowGraph) -> WorkflowScheduleSpec {
    let trig = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Trigger);
    let agent = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Agent);
    let goal = agent
        .map(|a| a.prompt.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wf.name.trim().to_string());
    let agent_id = agent
        .map(|a| a.agent_id.trim().to_string())
        .filter(|s| !s.is_empty());

    let raw_rec = trig
        .map(|t| t.recurrence.trim().to_ascii_lowercase())
        .unwrap_or_else(|| "daily".to_string());
    let recurrence = match raw_rec.as_str() {
        "weekdays" => "weekdays",
        "weekly" => "weekly",
        "interval" | "hourly" | "every 15m" | "every 30m" => "interval",
        "once" => "once",
        _ => "daily",
    }
    .to_string();

    let days_label = trig
        .map(|t| t.days_label.trim())
        .unwrap_or("Every day");
    let every = if recurrence == "interval" {
        let cleaned = days_label.trim().to_ascii_lowercase();
        let ev = match cleaned.as_str() {
            "15m" | "every 15m" => "15m",
            "30m" | "every 30m" => "30m",
            "1h" | "hourly" => "1h",
            "2h" => "2h",
            "6h" => "6h",
            "12h" => "12h",
            s if s.ends_with('m') || s.ends_with('h') || s.ends_with('d') => s,
            _ => "1h",
        };
        Some(ev.to_string())
    } else {
        None
    };

    let days_of_week = if recurrence == "weekly" {
        parse_days_of_week(days_label)
    } else if recurrence == "weekdays" {
        vec![1, 2, 3, 4, 5]
    } else {
        Vec::new()
    };

    let at_time = if recurrence == "interval" {
        None
    } else {
        let raw = trig
            .map(|t| t.at_time.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "08:00".to_string());
        Some(raw)
    };

    WorkflowScheduleSpec {
        title: if wf.name.trim().is_empty() {
            "Workflow".to_string()
        } else {
            wf.name.trim().to_string()
        },
        goal: if goal.is_empty() {
            "Run scheduled workflow".to_string()
        } else {
            goal
        },
        recurrence,
        every,
        at_time,
        days_of_week,
        agent_id,
        enabled: wf.enabled,
    }
}

/// Normalize a Trigger node's UI label into the server's canonical `triggerType`.
pub fn canonical_trigger_type(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "app event" | "app_event" | "connected app" | "app" => "app_event",
        "email received" | "mail_received" | "email" | "mail" => "mail_received",
        "webhook" | "incoming webhook" => "webhook",
        "shared inbox" | "inbox_message" | "inbox" => "inbox_message",
        "coding run" | "coding_finished" | "coding" => "coding_finished",
        "manual" => "manual",
        _ => "schedule",
    }
}

/// Returns true when the workflow's trigger node uses a server event trigger
/// (Connected App, Email Received, Webhook, Shared Inbox, or Coding Run).
pub fn is_event_trigger_workflow(wf: &WorkflowGraph) -> bool {
    let raw = wf
        .nodes
        .iter()
        .find(|n| n.kind == WorkflowNodeKind::Trigger)
        .map(|n| n.trigger_type.as_str())
        .unwrap_or("Schedule");
    matches!(
        canonical_trigger_type(raw),
        "app_event" | "mail_received" | "webhook" | "inbox_message" | "coding_finished"
    )
}

/// Build the JSON body for `PUT /api/workflows/triggers/:workflowId`.
pub fn trigger_payload_from_workflow(
    wf: &WorkflowGraph,
    override_enabled: Option<bool>,
) -> serde_json::Value {
    let trig = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Trigger);
    let agent = wf.nodes.iter().find(|n| n.kind == WorkflowNodeKind::Agent);
    let trigger_type = trig
        .map(|t| canonical_trigger_type(&t.trigger_type))
        .unwrap_or("schedule");
    let enabled = override_enabled.unwrap_or(wf.enabled);
    let goal = agent
        .map(|a| a.prompt.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wf.name.trim().to_string());
    let agent_id = agent
        .map(|a| a.agent_id.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut map = serde_json::Map::new();
    map.insert(
        "workflowName".into(),
        json!(if wf.name.trim().is_empty() { "Workflow" } else { wf.name.trim() }),
    );
    map.insert("triggerType".into(), json!(trigger_type));
    map.insert("enabled".into(), json!(enabled));
    if !goal.is_empty() {
        map.insert("goal".into(), json!(goal));
    }
    if let Some(aid) = agent_id {
        map.insert("agentId".into(), json!(aid));
    }
    if let Some(t) = trig {
        if !t.trigger_app_slug.trim().is_empty() {
            map.insert("appSlug".into(), json!(t.trigger_app_slug.trim().to_ascii_lowercase()));
        }
        if !t.trigger_app_name.trim().is_empty() {
            map.insert("appName".into(), json!(t.trigger_app_name.trim()));
        }
        if !t.trigger_app_account_id.trim().is_empty() {
            map.insert("accountId".into(), json!(t.trigger_app_account_id.trim()));
        }
        if !t.trigger_app_event.trim().is_empty() {
            map.insert("appEvent".into(), json!(t.trigger_app_event.trim()));
        }
        if !t.trigger_app_tool.trim().is_empty() {
            map.insert("toolSlug".into(), json!(t.trigger_app_tool.trim()));
        }
        map.insert("pollIntervalMinutes".into(), json!(t.trigger_poll_minutes.clamp(1, 1440)));
        if !t.trigger_mail_account_id.trim().is_empty() {
            map.insert("mailAccountId".into(), json!(t.trigger_mail_account_id.trim()));
        }
        if !t.trigger_inbox_room_id.trim().is_empty() {
            map.insert("inboxRoomId".into(), json!(t.trigger_inbox_room_id.trim()));
        }
        if !t.trigger_project_path.trim().is_empty() {
            map.insert("projectPath".into(), json!(t.trigger_project_path.trim()));
        }
        if !t.trigger_filter.trim().is_empty() {
            map.insert("filterText".into(), json!(t.trigger_filter.trim()));
        }
    }
    serde_json::Value::Object(map)
}

pub fn parse_days_of_week(label: &str) -> Vec<i32> {
    let lc = label.to_ascii_lowercase();
    if lc.contains("weekend") {
        return vec![0, 6];
    }
    if lc.contains("weekday") || lc.contains("mon–fri") || lc.contains("mon-fri") {
        return vec![1, 2, 3, 4, 5];
    }
    let mut days = Vec::new();
    for (token, day) in [
        ("sun", 0),
        ("mon", 1),
        ("tue", 2),
        ("wed", 3),
        ("thu", 4),
        ("fri", 5),
        ("sat", 6),
    ] {
        if lc.contains(token) {
            days.push(day);
        }
    }
    if days.is_empty() {
        vec![1]
    } else {
        days
    }
}

/// Merge server schedules into saved visual workflows WITHOUT destroying custom workflows,
/// node positions, condition branches, extra nodes/edges, or canvas annotations.
pub fn merge_schedules_into_workflows(
    existing: &mut Vec<WorkflowGraph>,
    items: &[ScheduleItem],
    default_model: &str,
) {
    let server_keys: HashSet<(String, String)> = items
        .iter()
        .map(|s| (s.source.clone(), s.source_id.clone()))
        .collect();

    // If a previously synced schedule was deleted externally, detach it so local edits aren't lost.
    for wf in existing.iter_mut() {
        if let (Some(src), Some(sid)) = (&wf.source, &wf.source_id) {
            if !server_keys.contains(&(src.clone(), sid.clone())) {
                wf.source = None;
                wf.source_id = None;
                wf.enabled = false;
            }
        }
    }

    // Update matched schedule-backed workflows in place, and append any newly discovered schedules.
    for item in items {
        if let Some(wf) = existing.iter_mut().find(|w| {
            w.source.as_deref() == Some(item.source.as_str())
                && w.source_id.as_deref() == Some(item.source_id.as_str())
        }) {
            wf.enabled = item.enabled;
            if wf.name.trim().is_empty() && !item.title.trim().is_empty() {
                wf.name = item.title.clone();
            }
            if let Some(trig) = wf.nodes.iter_mut().find(|n| n.kind == WorkflowNodeKind::Trigger) {
                if trig.at_time.trim().is_empty() {
                    if let Some(at) = &item.at_time {
                        trig.at_time = at.clone();
                    }
                }
            }
        } else {
            existing.push(WorkflowGraph::from_schedule(item, default_model));
        }
    }

    if existing.is_empty() {
        existing.push(WorkflowGraph::default_morning_brief());
    }
}

/// Compute topological execution order for the workflow graph.
/// When `start_node_id` is `Some(id)`, restricts execution to nodes reachable from `id`.
pub fn execution_order(wf: &WorkflowGraph, start_node_id: Option<&str>) -> Result<Vec<String>, String> {
    let node_map: HashMap<&str, &WorkflowNode> =
        wf.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    if node_map.is_empty() {
        return Err("Workflow has no nodes to run.".to_string());
    }

    let mut outgoing: HashMap<&str, Vec<&str>> = HashMap::new();
    for e in &wf.edges {
        if node_map.contains_key(e.from_node.as_str()) && node_map.contains_key(e.to_node.as_str()) {
            outgoing
                .entry(e.from_node.as_str())
                .or_default()
                .push(e.to_node.as_str());
        }
    }

    // Determine active subset of node IDs.
    let active_set: HashSet<&str> = if let Some(start_id) = start_node_id {
        if !node_map.contains_key(start_id) {
            return Err(format!("Start node '{start_id}' was not found."));
        }
        let mut visited = HashSet::new();
        let mut q = VecDeque::new();
        visited.insert(start_id);
        q.push_back(start_id);
        while let Some(curr) = q.pop_front() {
            if let Some(nexts) = outgoing.get(curr) {
                for &nxt in nexts {
                    if visited.insert(nxt) {
                        q.push_back(nxt);
                    }
                }
            }
        }
        visited
    } else {
        node_map.keys().copied().collect()
    };

    let mut in_degree: HashMap<&str, usize> = active_set.iter().map(|&id| (id, 0usize)).collect();
    let mut adj: HashMap<&str, Vec<&str>> = HashMap::new();
    for e in &wf.edges {
        let from = e.from_node.as_str();
        let to = e.to_node.as_str();
        if active_set.contains(from) && active_set.contains(to) && from != to {
            adj.entry(from).or_default().push(to);
            *in_degree.entry(to).or_insert(0) += 1;
        }
    }

    let mut ready: Vec<&str> = in_degree
        .iter()
        .filter_map(|(&id, &deg)| (deg == 0).then_some(id))
        .collect();
    sort_nodes_left_to_right(&mut ready, &node_map);

    let mut order = Vec::with_capacity(active_set.len());
    while !ready.is_empty() {
        let curr = ready.remove(0);
        order.push(curr.to_string());
        if let Some(nexts) = adj.get(curr) {
            for &nxt in nexts {
                if let Some(d) = in_degree.get_mut(nxt) {
                    *d = d.saturating_sub(1);
                    if *d == 0 {
                        ready.push(nxt);
                    }
                }
            }
            sort_nodes_left_to_right(&mut ready, &node_map);
        }
    }

    if order.len() != active_set.len() {
        return Err(
            "Workflow contains a cycle (looping edge). Disconnect the loop before running."
                .to_string(),
        );
    }

    Ok(order)
}

fn sort_nodes_left_to_right(ids: &mut [&str], node_map: &HashMap<&str, &WorkflowNode>) {
    ids.sort_by(|a, b| {
        let na = node_map.get(a);
        let nb = node_map.get(b);
        let ax = na.map(|n| n.x).unwrap_or(0.0);
        let bx = nb.map(|n| n.x).unwrap_or(0.0);
        let ay = na.map(|n| n.y).unwrap_or(0.0);
        let by = nb.map(|n| n.y).unwrap_or(0.0);
        ax.total_cmp(&bx).then_with(|| ay.total_cmp(&by)).then_with(|| a.cmp(b))
    });
}

/// Interpolate workflow template variables (`{{input}}`, `{{prev}}`, `{{output}}`, `{{workflow}}`, `{{date}}`).
pub fn render_template(template: &str, input: &str, workflow_name: &str, date_str: &str) -> String {
    template
        .replace("{{input}}", input)
        .replace("{{prev}}", input)
        .replace("{{output}}", input)
        .replace("{{workflow}}", workflow_name)
        .replace("{{date}}", date_str)
}

/// Evaluate a Condition node rule against the upstream input string.
/// Supports `AND`/`&&`, `OR`/`||`, `not_empty`, `empty`, `contains "..."`,
/// `not_contains "..."`, `equals "..."`, `not_equals "..."`, `starts_with "..."`,
/// `ends_with "..."`, `length > N` (`>=`, `<`, `<=`, `==`, `!=`), `true`/`false`,
/// and bare substring fallback.
pub fn evaluate_condition(expr: &str, input: &str) -> Result<(bool, String), String> {
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        let ok = !input.trim().is_empty();
        return Ok((
            ok,
            if ok {
                "Input is non-empty (default check)".to_string()
            } else {
                "Input is empty (default check)".to_string()
            },
        ));
    }

    // Split on OR / || outside quotes.
    let or_parts = split_logical_outside_quotes(trimmed, &["||", " OR ", " or "]);
    if or_parts.len() > 1 {
        let mut reasons = Vec::new();
        for part in or_parts {
            let (ok, reason) = evaluate_condition(&part, input)?;
            if ok {
                return Ok((true, format!("Matched OR branch: {reason}")));
            }
            reasons.push(reason);
        }
        return Ok((false, format!("No OR branch matched ({})", reasons.join("; "))));
    }

    // Split on AND / && outside quotes.
    let and_parts = split_logical_outside_quotes(trimmed, &["&&", " AND ", " and "]);
    if and_parts.len() > 1 {
        let mut reasons = Vec::new();
        for part in and_parts {
            let (ok, reason) = evaluate_condition(&part, input)?;
            if !ok {
                return Ok((false, format!("Failed AND clause: {reason}")));
            }
            reasons.push(reason);
        }
        return Ok((true, format!("All AND clauses matched ({})", reasons.join("; "))));
    }

    eval_single_clause(trimmed, input)
}

fn split_logical_outside_quotes(s: &str, delims: &[&str]) -> Vec<String> {
    let bytes = s.as_bytes();
    let mut parts = Vec::new();
    let mut start = 0usize;
    let mut i = 0usize;
    let mut in_quote: Option<u8> = None;

    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = in_quote {
            if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            in_quote = Some(b);
            i += 1;
            continue;
        }
        let rest = &s[i..];
        let mut matched_len = None;
        for d in delims {
            if rest.starts_with(d) {
                matched_len = Some(d.len());
                break;
            }
        }
        if let Some(dlen) = matched_len {
            let seg = s[start..i].trim();
            if !seg.is_empty() {
                parts.push(seg.to_string());
            }
            i += dlen;
            start = i;
        } else {
            i += 1;
        }
    }
    let tail = s[start..].trim();
    if !tail.is_empty() {
        parts.push(tail.to_string());
    }
    parts
}

fn unquote_arg(raw: &str) -> String {
    let mut t = raw.trim();
    if t.starts_with('(') && t.ends_with(')') && t.len() >= 2 {
        t = t[1..t.len() - 1].trim();
    }
    if ((t.starts_with('"') && t.ends_with('"')) || (t.starts_with('\'') && t.ends_with('\'')))
        && t.len() >= 2
    {
        t = &t[1..t.len() - 1];
    }
    t.to_string()
}

fn eval_single_clause(clause: &str, input: &str) -> Result<(bool, String), String> {
    let c = clause.trim();
    let lc = c.to_ascii_lowercase();
    let input_trimmed = input.trim();
    let input_lc = input.to_ascii_lowercase();

    match lc.as_str() {
        "true" | "always" => return Ok((true, "Always true".to_string())),
        "false" | "never" => return Ok((false, "Always false".to_string())),
        "not_empty" | "non_empty" | "not empty" | "has_output" | "truthy" => {
            let ok = !input_trimmed.is_empty();
            return Ok((
                ok,
                if ok {
                    format!("Input is non-empty ({} chars)", input_trimmed.chars().count())
                } else {
                    "Input is empty".to_string()
                },
            ));
        }
        "empty" | "is_empty" | "falsy" => {
            let ok = input_trimmed.is_empty();
            return Ok((
                ok,
                if ok {
                    "Input is empty".to_string()
                } else {
                    format!("Input is not empty ({} chars)", input_trimmed.chars().count())
                },
            ));
        }
        _ => {}
    }

    // Length comparisons: length > N, length >= N, length < N, length <= N, length == N, length != N
    if let Some(rest) = lc.strip_prefix("length") {
        let r = rest.trim();
        let len = input_trimmed.chars().count();
        let ops: [(&str, fn(usize, usize) -> bool); 6] = [
            (">=", |a, b| a >= b),
            ("<=", |a, b| a <= b),
            ("==", |a, b| a == b),
            ("!=", |a, b| a != b),
            (">", |a, b| a > b),
            ("<", |a, b| a < b),
        ];
        for (op, cmp) in ops {
            if let Some(rhs) = r.strip_prefix(op) {
                let target = rhs
                    .trim()
                    .parse::<usize>()
                    .map_err(|_| format!("Invalid length number in '{c}'"))?;
                let ok = cmp(len, target);
                return Ok((ok, format!("Length {len} {op} {target} => {ok}")));
            }
        }
        return Err(format!("Unsupported length comparison: '{c}'"));
    }

    // Negated contains: not_contains / not contains / !contains
    for prefix in ["not_contains", "not contains", "!contains"] {
        if lc.starts_with(prefix) {
            let arg = unquote_arg(&c[prefix.len()..]);
            let found = !arg.is_empty() && input_lc.contains(&arg.to_ascii_lowercase());
            let ok = !found;
            return Ok((
                ok,
                if ok {
                    format!("Input does not contain \"{arg}\"")
                } else {
                    format!("Input contains forbidden text \"{arg}\"")
                },
            ));
        }
    }

    // Positive contains
    if lc.starts_with("contains") {
        let arg = unquote_arg(&c["contains".len()..]);
        let ok = !arg.is_empty() && input_lc.contains(&arg.to_ascii_lowercase());
        return Ok((
            ok,
            if ok {
                format!("Input contains \"{arg}\"")
            } else {
                format!("Input does not contain \"{arg}\"")
            },
        ));
    }

    // starts_with / ends_with
    if lc.starts_with("starts_with") {
        let arg = unquote_arg(&c["starts_with".len()..]);
        let ok = input_trimmed
            .to_ascii_lowercase()
            .starts_with(&arg.to_ascii_lowercase());
        return Ok((ok, format!("starts_with \"{arg}\" => {ok}")));
    }
    if lc.starts_with("ends_with") {
        let arg = unquote_arg(&c["ends_with".len()..]);
        let ok = input_trimmed
            .to_ascii_lowercase()
            .ends_with(&arg.to_ascii_lowercase());
        return Ok((ok, format!("ends_with \"{arg}\" => {ok}")));
    }

    // equals / not_equals / == / !=
    for prefix in ["not_equals", "!="] {
        if lc.starts_with(prefix) {
            let arg = unquote_arg(&c[prefix.len()..]);
            let ok = !input_trimmed.eq_ignore_ascii_case(arg.trim());
            return Ok((ok, format!("!= \"{arg}\" => {ok}")));
        }
    }
    for prefix in ["equals", "=="] {
        if lc.starts_with(prefix) {
            let arg = unquote_arg(&c[prefix.len()..]);
            let ok = input_trimmed.eq_ignore_ascii_case(arg.trim());
            return Ok((ok, format!("== \"{arg}\" => {ok}")));
        }
    }

    // Bare text fallback: case-insensitive substring match
    let needle = unquote_arg(c);
    let ok = !needle.is_empty() && input_lc.contains(&needle.to_ascii_lowercase());
    Ok((
        ok,
        if ok {
            format!("Matched \"{needle}\"")
        } else {
            format!("Did not match \"{needle}\"")
        },
    ))
}

#[derive(Clone)]
pub struct WorkflowExecutionContext {
    pub run_id: String,
    pub workflow: WorkflowGraph,
    pub start_node_id: Option<String>,
    pub single_node_only: bool,
    pub seed_input: Option<String>,
    pub client: Option<GituApiClient>,
    pub agents: Vec<Teammate>,
    pub conversations: Vec<TeamConversation>,
    pub mail_accounts: Vec<MailAccountInfo>,
    pub projects: Vec<Project>,
    pub inbox_rooms: Vec<InboxRoom>,
    pub active_conv_id: Option<String>,
    pub cancel: Arc<AtomicBool>,
    pub tx: UnboundedSender<AppEvent>,
    pub egui_ctx: egui::Context,
}

fn now_hms_string() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let h = (secs / 3600) % 24;
    let m = (secs / 60) % 60;
    let s = secs % 60;
    format!("{h:02}:{m:02}:{s:02} UTC")
}

fn today_date_string() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| (d.as_secs() / 86_400) as i64)
        .unwrap_or(0);
    // Civil date from Unix days (Howard Hinnant's algorithm)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let yr = if m <= 2 { y + 1 } else { y };
    format!("{yr:04}-{m:02}-{d:02}")
}

fn emit_step(ctx: &WorkflowExecutionContext, step: WorkflowStepLog) {
    let _ = ctx.tx.send(AppEvent::WorkflowNodeUpdate {
        run_id: ctx.run_id.clone(),
        workflow_id: ctx.workflow.id.clone(),
        step,
    });
    ctx.egui_ctx.request_repaint();
}

/// Execute either a full workflow graph or a single node live against the server & native app.
pub async fn execute_workflow_async(ctx: WorkflowExecutionContext) {
    let wf = ctx.workflow.clone();
    let order = if ctx.single_node_only {
        match ctx.start_node_id.clone() {
            Some(nid) => Ok(vec![nid]),
            None => Err("No node selected to run.".to_string()),
        }
    } else {
        execution_order(&wf, ctx.start_node_id.as_deref())
    };

    let order = match order {
        Ok(o) => o,
        Err(err) => {
            let _ = ctx.tx.send(AppEvent::WorkflowRunFinished {
                run_id: ctx.run_id.clone(),
                workflow_id: wf.id.clone(),
                ok: false,
                summary: err,
            });
            ctx.egui_ctx.request_repaint();
            return;
        }
    };

    let node_map: HashMap<String, WorkflowNode> = wf
        .nodes
        .iter()
        .cloned()
        .map(|n| (n.id.clone(), n))
        .collect();
    let mut incoming: HashMap<String, Vec<String>> = HashMap::new();
    for e in &wf.edges {
        incoming
            .entry(e.to_node.clone())
            .or_default()
            .push(e.from_node.clone());
    }

    let mut outputs: HashMap<String, String> = HashMap::new();
    let mut passed: HashMap<String, bool> = HashMap::new();
    let mut last_agent_conv_id: Option<String> = ctx.active_conv_id.clone();
    let mut any_failed = false;
    let mut executed_count = 0usize;
    let mut skipped_count = 0usize;
    let date_str = today_date_string();

    for node_id in &order {
        let Some(node) = node_map.get(node_id) else {
            continue;
        };

        if ctx.cancel.load(Ordering::Relaxed) {
            emit_step(
                &ctx,
                WorkflowStepLog {
                    node_id: node.id.clone(),
                    node_title: node.title.clone(),
                    kind: node.kind,
                    state: WorkflowNodeRunState::Skipped,
                    output: "Cancelled by user.".to_string(),
                    duration_ms: Some(0),
                    timestamp: now_hms_string(),
                },
            );
            let _ = ctx.tx.send(AppEvent::WorkflowRunFinished {
                run_id: ctx.run_id.clone(),
                workflow_id: wf.id.clone(),
                ok: false,
                summary: "Workflow stopped by user.".to_string(),
            });
            ctx.egui_ctx.request_repaint();
            return;
        }

        // Gather upstream input from parent nodes (or seed input for single-step test).
        let parents = incoming.get(node_id).cloned().unwrap_or_default();
        let active_parents: Vec<&String> = parents
            .iter()
            .filter(|pid| passed.contains_key(*pid))
            .collect();

        if !ctx.single_node_only && !active_parents.is_empty() {
            let any_parent_passed = active_parents
                .iter()
                .any(|pid| passed.get(*pid).copied().unwrap_or(false));
            if !any_parent_passed {
                passed.insert(node.id.clone(), false);
                skipped_count += 1;
                emit_step(
                    &ctx,
                    WorkflowStepLog {
                        node_id: node.id.clone(),
                        node_title: node.title.clone(),
                        kind: node.kind,
                        state: WorkflowNodeRunState::Skipped,
                        output: "Skipped — upstream condition evaluated to false or failed."
                            .to_string(),
                        duration_ms: Some(0),
                        timestamp: now_hms_string(),
                    },
                );
                continue;
            }
        }

        let input_text = if ctx.single_node_only {
            ctx.seed_input.clone().unwrap_or_default()
        } else {
            let chunks: Vec<String> = active_parents
                .iter()
                .filter(|pid| passed.get(**pid).copied().unwrap_or(false))
                .filter_map(|pid| outputs.get(*pid))
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .collect();
            if chunks.is_empty() {
                ctx.seed_input.clone().unwrap_or_default()
            } else {
                chunks.join("\n\n")
            }
        };

        let started = Instant::now();
        emit_step(
            &ctx,
            WorkflowStepLog {
                node_id: node.id.clone(),
                node_title: node.title.clone(),
                kind: node.kind,
                state: WorkflowNodeRunState::Running,
                output: match node.kind {
                    WorkflowNodeKind::Agent => format!("Running {}…", node.agent_name),
                    WorkflowNodeKind::Output => format!("Delivering {}…", node.output_type),
                    WorkflowNodeKind::Condition => "Evaluating condition…".to_string(),
                    WorkflowNodeKind::Trigger => "Starting workflow…".to_string(),
                    WorkflowNodeKind::HttpRequest => format!("{} {}…", node.http_method, node.http_url),
                    WorkflowNodeKind::Transform => format!("Transforming ({})…", node.transform_op),
                    WorkflowNodeKind::CodingTask => "Running Coding Agent task…".to_string(),
                    WorkflowNodeKind::Delay => format!("Waiting {}s…", node.delay_seconds.max(1)),
                },
                duration_ms: None,
                timestamp: now_hms_string(),
            },
        );

        let step_result: Result<(bool, String), String> = match node.kind {
            WorkflowNodeKind::Trigger => {
                let initial = if !input_text.trim().is_empty() {
                    input_text.clone()
                } else if !node.test_input.trim().is_empty() {
                    node.test_input.trim().to_string()
                } else if is_event_trigger_workflow(&wf) {
                    format!("Triggered '{}' ({})", wf.name, node.trigger_type)
                } else {
                    format!("Triggered '{}' ({} {})", wf.name, node.recurrence, node.at_time)
                };
                Ok((true, initial))
            }
            WorkflowNodeKind::Condition => {
                let expr = render_template(&node.condition_expr, &input_text, &wf.name, &date_str);
                match evaluate_condition(&expr, &input_text) {
                    Ok((matched, reason)) => {
                        if matched {
                            // Pass upstream input forward on true branch while reporting why it matched!
                            outputs.insert(node.id.clone(), input_text.clone());
                            Ok((true, format!("TRUE · {reason}")))
                        } else {
                            Ok((false, format!("FALSE · {reason}")))
                        }
                    }
                    Err(e) => Err(e),
                }
            }
            WorkflowNodeKind::Agent => {
                run_agent_node(&ctx, node, &wf.name, &input_text, &date_str, &mut last_agent_conv_id)
                    .await
                    .map(|reply| (true, reply))
            }
            WorkflowNodeKind::Output => {
                run_output_node(
                    &ctx,
                    node,
                    &wf.name,
                    &input_text,
                    &date_str,
                    last_agent_conv_id.as_deref(),
                )
                .await
                .map(|msg| (true, msg))
            }
            WorkflowNodeKind::HttpRequest => {
                run_http_node(node, &wf.name, &input_text, &date_str)
                    .await
                    .map(|body| (true, body))
            }
            WorkflowNodeKind::Transform => {
                apply_transform(&node.transform_op, &node.transform_arg, &input_text, &wf.name, &date_str)
                    .map(|out| (true, out))
            }
            WorkflowNodeKind::CodingTask => {
                run_coding_task_node(&ctx, node, &wf.name, &input_text, &date_str)
                    .await
                    .map(|summary| (true, summary))
            }
            WorkflowNodeKind::Delay => {
                let total_ms = node.delay_seconds.clamp(1, 3600) * 1000;
                let mut waited = 0u64;
                while waited < total_ms {
                    if ctx.cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    let slice = (total_ms - waited).min(200);
                    tokio::time::sleep(Duration::from_millis(slice)).await;
                    waited += slice;
                }
                if ctx.cancel.load(Ordering::Relaxed) {
                    Err("Delay cancelled by user.".to_string())
                } else {
                    Ok((true, if input_text.is_empty() { format!("Waited {}s", node.delay_seconds.clamp(1, 3600)) } else { input_text.clone() }))
                }
            }
        };

        let elapsed_ms = started.elapsed().as_millis() as u64;
        match step_result {
            Ok((branch_ok, out_text)) => {
                executed_count += 1;
                passed.insert(node.id.clone(), branch_ok);
                if node.kind != WorkflowNodeKind::Condition {
                    outputs.insert(node.id.clone(), out_text.clone());
                }
                emit_step(
                    &ctx,
                    WorkflowStepLog {
                        node_id: node.id.clone(),
                        node_title: node.title.clone(),
                        kind: node.kind,
                        state: if branch_ok {
                            WorkflowNodeRunState::Done
                        } else {
                            WorkflowNodeRunState::Skipped
                        },
                        output: out_text,
                        duration_ms: Some(elapsed_ms),
                        timestamp: now_hms_string(),
                    },
                );
            }
            Err(err) => {
                any_failed = true;
                passed.insert(node.id.clone(), false);
                emit_step(
                    &ctx,
                    WorkflowStepLog {
                        node_id: node.id.clone(),
                        node_title: node.title.clone(),
                        kind: node.kind,
                        state: WorkflowNodeRunState::Failed,
                        output: err.clone(),
                        duration_ms: Some(elapsed_ms),
                        timestamp: now_hms_string(),
                    },
                );
            }
        }
    }

    let summary = if any_failed {
        format!("Workflow '{}' finished with errors.", wf.name)
    } else if skipped_count > 0 {
        format!(
            "Workflow '{}' finished ({executed_count} ran, {skipped_count} skipped).",
            wf.name
        )
    } else {
        format!(
            "Workflow '{}' completed ({executed_count} step{}).",
            wf.name,
            if executed_count == 1 { "" } else { "s" }
        )
    };
    let _ = ctx.tx.send(AppEvent::WorkflowRunFinished {
        run_id: ctx.run_id.clone(),
        workflow_id: wf.id.clone(),
        ok: !any_failed,
        summary,
    });
    ctx.egui_ctx.request_repaint();
}

async fn run_agent_node(
    ctx: &WorkflowExecutionContext,
    node: &WorkflowNode,
    wf_name: &str,
    input_text: &str,
    date_str: &str,
    last_agent_conv_id: &mut Option<String>,
) -> Result<String, String> {
    let Some(client) = &ctx.client else {
        return Err("Connect to an Agent Gitu server to execute Agent nodes.".to_string());
    };
    let raw_prompt = node.prompt.trim();
    if raw_prompt.is_empty() {
        return Err("Agent node prompt is empty. Add instructions first.".to_string());
    }
    let rendered_prompt = if raw_prompt.contains("{{input}}")
        || raw_prompt.contains("{{prev}}")
        || raw_prompt.contains("{{output}}")
    {
        render_template(raw_prompt, input_text, wf_name, date_str)
    } else if !input_text.trim().is_empty() && !input_text.starts_with("Triggered '") {
        format!(
            "{}\n\nPrevious step output:\n{}",
            render_template(raw_prompt, input_text, wf_name, date_str),
            input_text.trim()
        )
    } else {
        render_template(raw_prompt, input_text, wf_name, date_str)
    };

    // Resolve teammate by id, then by name, then fallback to first teammate.
    let agent = ctx
        .agents
        .iter()
        .find(|a| !node.agent_id.is_empty() && a.id == node.agent_id)
        .or_else(|| {
            ctx.agents
                .iter()
                .find(|a| !node.agent_name.is_empty() && a.name.eq_ignore_ascii_case(&node.agent_name))
        })
        .or_else(|| ctx.agents.first())
        .ok_or_else(|| "No AI teammate available. Create an agent first.".to_string())?;

    // Find an existing DM conversation with this teammate, or create one.
    let conv_id = if let Some(conv) = ctx.conversations.iter().find(|c| {
        c.kind.eq_ignore_ascii_case("dm")
            && c.member_ids.len() == 1
            && c.member_ids[0] == agent.id
    }) {
        conv.id.clone()
    } else if let Some(conv) = ctx
        .conversations
        .iter()
        .find(|c| c.member_ids.len() == 1 && c.member_ids[0] == agent.id)
    {
        conv.id.clone()
    } else {
        let created = client
            .create_conversation(&agent.name, vec![agent.id.clone()], "dm")
            .await?;
        let cid = created.id.clone();
        let _ = ctx.tx.send(AppEvent::ConversationCreated(Ok(created)));
        ctx.egui_ctx.request_repaint();
        cid
    };
    *last_agent_conv_id = Some(conv_id.clone());

    let before = client.team_chat(&conv_id, "main").await?;
    let baseline_seq = before.messages.iter().map(|m| m.seq).max().unwrap_or(0);
    let baseline_ids: HashSet<String> = before.messages.iter().map(|m| m.id.clone()).collect();
    let baseline_req_ids: HashSet<String> = before
        .requests
        .iter()
        .filter(|r| r.is_open())
        .map(|r| r.id.clone())
        .collect();

    let msg_id = format!("wf-{}", uuid::Uuid::new_v4().simple());
    client
        .send_team_message(&conv_id, &msg_id, &rendered_prompt, "main")
        .await?;

    let deadline = Instant::now() + Duration::from_secs(120);
    let mut idle_polls_after_send = 0u32;

    while Instant::now() < deadline {
        if ctx.cancel.load(Ordering::Relaxed) {
            let _ = client.stop_team_chat(&conv_id).await;
            return Err("Stopped by user.".to_string());
        }
        tokio::time::sleep(Duration::from_millis(850)).await;

        let view = match client.team_chat(&conv_id, "main").await {
            Ok(v) => v,
            Err(_) => continue,
        };

        let new_replies: Vec<String> = view
            .messages
            .iter()
            .filter(|m| {
                (m.seq > baseline_seq || !baseline_ids.contains(&m.id))
                    && m.id != msg_id
                    && !m.role.eq_ignore_ascii_case("user")
                    && !m.text.trim().is_empty()
            })
            .map(|m| m.text.trim().to_string())
            .collect();

        let new_open_req = view
            .requests
            .iter()
            .find(|r| r.is_open() && !baseline_req_ids.contains(&r.id));

        if !view.busy {
            if !new_replies.is_empty() {
                return Ok(new_replies.join("\n\n"));
            }
            if let Some(req) = new_open_req {
                return Err(format!(
                    "{} is waiting for your approval/answer in Chat: {}",
                    agent.name, req.title
                ));
            }
            idle_polls_after_send += 1;
            if idle_polls_after_send >= 10 {
                return Err(format!(
                    "{} finished without returning a text response. Check the chat for details.",
                    agent.name
                ));
            }
        } else {
            idle_polls_after_send = 0;
        }
    }

    Err(format!(
        "Timed out waiting for {} to finish (120s). The agent may still be working in Chat.",
        agent.name
    ))
}

async fn run_output_node(
    ctx: &WorkflowExecutionContext,
    node: &WorkflowNode,
    wf_name: &str,
    input_text: &str,
    date_str: &str,
    fallback_conv_id: Option<&str>,
) -> Result<String, String> {
    let title = render_template(
        if node.output_title.trim().is_empty() {
            wf_name
        } else {
            node.output_title.trim()
        },
        input_text,
        wf_name,
        date_str,
    );
    let body = if node.output_body.trim().is_empty() {
        if input_text.trim().is_empty() {
            format!("Workflow '{wf_name}' completed at {date_str}.")
        } else {
            input_text.trim().to_string()
        }
    } else {
        render_template(node.output_body.trim(), input_text, wf_name, date_str)
    };

    let out_kind = node.output_type.trim().to_ascii_lowercase();
    if out_kind.contains("notification") || out_kind.is_empty() {
        let _ = ctx.tx.send(AppEvent::WorkflowOutputNotification {
            title: title.clone(),
            body: body.clone(),
        });
        ctx.egui_ctx.request_repaint();
        return Ok(format!("Notification shown: {title}\n\n{body}"));
    }

    let Some(client) = &ctx.client else {
        return Err(format!(
            "Connect to a server to deliver '{}' outputs.",
            node.output_type
        ));
    };

    if out_kind.contains("widget") {
        let conv_id = resolve_target_conv(node, fallback_conv_id, &ctx.conversations)
            .ok_or_else(|| "Select a target chat (or run an Agent step first) to pin a widget.".to_string())?;
        let widget = client
            .create_widget(
                &conv_id,
                &title,
                "markdown",
                json!({ "content": body }),
                true,
            )
            .await?;
        let wid = widget.id.clone();
        let _ = ctx.tx.send(AppEvent::WidgetSaved {
            conv_id: conv_id.clone(),
            result: Ok(widget),
        });
        ctx.egui_ctx.request_repaint();
        return Ok(format!("Pinned widget '{title}' (id: {wid}) in Widgets drawer."));
    }

    if out_kind.contains("inbox") {
        let room_id = if !node.output_inbox_room_id.trim().is_empty() {
            node.output_inbox_room_id.trim().to_string()
        } else if let Some(first) = ctx.inbox_rooms.first() {
            first.id.clone()
        } else {
            return Err("No Shared Inbox room found. Create a room in Shared Inbox first.".to_string());
        };
        let msg_text = format!("**{title}**\n\n{body}");
        client.send_inbox_message(&room_id, &msg_text).await?;
        let room_name = ctx
            .inbox_rooms
            .iter()
            .find(|r| r.id == room_id)
            .map(|r| r.title.as_str())
            .unwrap_or(&room_id);
        return Ok(format!("Posted to Shared Inbox #{room_name}: {title}"));
    }

    if out_kind.contains("chat") {
        let conv_id = resolve_target_conv(node, fallback_conv_id, &ctx.conversations)
            .ok_or_else(|| "Select a target conversation for Chat message output.".to_string())?;
        let msg_text = format!("**{title}**\n\n{body}");
        let msg_id = format!("wfout-{}", uuid::Uuid::new_v4().simple());
        client
            .send_team_message(&conv_id, &msg_id, &msg_text, "main")
            .await?;
        return Ok(format!("Delivered to chat ({conv_id}): {title}"));
    }

    if out_kind.contains("email") || out_kind.contains("mail") {
        let to = node.output_email_to.trim();
        if to.is_empty() {
            return Err("Enter a recipient email address on the Output node first.".to_string());
        }
        let account = ctx
            .mail_accounts
            .first()
            .ok_or_else(|| "No connected mailbox found. Connect a mailbox in Mail first.".to_string())?;
        client
            .mail_send(&account.id, to, None, &title, &body, None, None)
            .await?;
        return Ok(format!("Email sent to {to} via {}", account.address));
    }

    // Fallback: desktop notification
    let _ = ctx.tx.send(AppEvent::WorkflowOutputNotification {
        title: title.clone(),
        body: body.clone(),
    });
    ctx.egui_ctx.request_repaint();
    Ok(format!("Delivered '{title}':\n\n{body}"))
}

fn resolve_target_conv(
    node: &WorkflowNode,
    fallback_conv_id: Option<&str>,
    conversations: &[TeamConversation],
) -> Option<String> {
    if !node.output_target_conv_id.trim().is_empty() {
        return Some(node.output_target_conv_id.trim().to_string());
    }
    if let Some(cid) = fallback_conv_id.filter(|s| !s.trim().is_empty()) {
        return Some(cid.to_string());
    }
    conversations.first().map(|c| c.id.clone())
}

/// Deterministic data transformation tool (Template, JSON extract, Uppercase, Lowercase, Trim, Replace, First line, Word count).
pub fn apply_transform(
    op: &str,
    arg: &str,
    input: &str,
    workflow_name: &str,
    date_str: &str,
) -> Result<String, String> {
    match op.trim().to_ascii_lowercase().as_str() {
        "uppercase" => Ok(input.to_uppercase()),
        "lowercase" => Ok(input.to_lowercase()),
        "trim" => Ok(input.trim().to_string()),
        "first line" | "first_line" => Ok(input.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim().to_string()),
        "word count" | "word_count" => {
            let words = input.split_whitespace().count();
            let chars = input.chars().count();
            Ok(format!("{words} words ({chars} chars)"))
        }
        "replace" => {
            let (from, to) = arg
                .split_once("=>")
                .or_else(|| arg.split_once("->"))
                .ok_or_else(|| "Replace syntax: old => new".to_string())?;
            Ok(input.replace(from.trim(), to.trim()))
        }
        "json extract" | "json_extract" => {
            let parsed: serde_json::Value = serde_json::from_str(input.trim())
                .map_err(|e| format!("Input is not valid JSON: {e}"))?;
            let path = arg.trim();
            if path.is_empty() {
                return serde_json::to_string_pretty(&parsed).map_err(|e| e.to_string());
            }
            let mut cur = &parsed;
            for seg in path.split('.') {
                let s = seg.trim();
                if s.is_empty() {
                    continue;
                }
                if let Ok(idx) = s.parse::<usize>() {
                    cur = cur
                        .get(idx)
                        .ok_or_else(|| format!("JSON index [{idx}] not found in path '{path}'"))?;
                } else {
                    cur = cur
                        .get(s)
                        .ok_or_else(|| format!("JSON key '{s}' not found in path '{path}'"))?;
                }
            }
            Ok(match cur {
                serde_json::Value::String(s) => s.clone(),
                other => serde_json::to_string_pretty(other).unwrap_or_else(|_| other.to_string()),
            })
        }
        _ => {
            let tmpl = if arg.trim().is_empty() { "{{input}}" } else { arg };
            Ok(render_template(tmpl, input, workflow_name, date_str))
        }
    }
}

async fn run_http_node(
    node: &WorkflowNode,
    wf_name: &str,
    input_text: &str,
    date_str: &str,
) -> Result<String, String> {
    let url = render_template(node.http_url.trim(), input_text, wf_name, date_str);
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("HTTP URL must start with http:// or https://".to_string());
    }
    let method = reqwest::Method::from_bytes(node.http_method.trim().to_ascii_uppercase().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("Pikpam-Workflow/1.0")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let mut req = client.request(method.clone(), &url);
    let auth = render_template(node.http_auth_header.trim(), input_text, wf_name, date_str);
    if !auth.is_empty() {
        let header_val = if auth.contains(' ') { auth } else { format!("Bearer {auth}") };
        req = req.header(reqwest::header::AUTHORIZATION, header_val);
    }
    if matches!(method, reqwest::Method::POST | reqwest::Method::PUT | reqwest::Method::PATCH) {
        let body = render_template(node.http_body.trim(), input_text, wf_name, date_str);
        if !body.is_empty() {
            req = req
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(body);
        }
    }
    let resp = req.send().await.map_err(|e| format!("HTTP request failed: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| format!("Failed reading HTTP response: {e}"))?;
    let clipped: String = text.chars().take(16_000).collect();
    if !status.is_success() {
        return Err(format!("HTTP {}:\n{}", status.as_u16(), clipped));
    }
    Ok(clipped)
}

async fn run_coding_task_node(
    ctx: &WorkflowExecutionContext,
    node: &WorkflowNode,
    wf_name: &str,
    input_text: &str,
    date_str: &str,
) -> Result<String, String> {
    let Some(client) = &ctx.client else {
        return Err("Connect to an Agent Gitu server to run Coding Agent nodes.".to_string());
    };
    let goal = render_template(node.prompt.trim(), input_text, wf_name, date_str);
    if goal.is_empty() {
        return Err("Coding Agent node prompt is empty.".to_string());
    }
    let proj_path = if !node.coding_project_path.trim().is_empty() {
        node.coding_project_path.trim().to_string()
    } else if let Some(p) = ctx.projects.first() {
        p.path.clone()
    } else {
        return Err("Select a project on the Coding Agent node (or add a project first).".to_string());
    };
    let mode = if node.coding_mode.trim().eq_ignore_ascii_case("fast") { "fast" } else { "agent" };
    let run_id = client
        .start_run(&goal, &proj_path, mode, None, None, None, None, &[])
        .await?;

    let deadline = Instant::now() + Duration::from_secs(300);
    while Instant::now() < deadline {
        if ctx.cancel.load(Ordering::Relaxed) {
            let _ = client.stop_run(&run_id).await;
            return Err("Coding task stopped by user.".to_string());
        }
        tokio::time::sleep(Duration::from_millis(1200)).await;
        let Ok(page) = client.run_events(&run_id, 0, 0).await else {
            continue;
        };
        let sess = page.session;
        if !sess.is_running() {
            if sess.status == "failed" || sess.status == "error" {
                return Err(sess.error.unwrap_or_else(|| format!("Coding run {run_id} failed.")));
            }
            let summary = sess
                .report
                .as_ref()
                .map(|r| r.summary.trim().to_string())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    page.events
                        .iter()
                        .rev()
                        .find(|e| e.text.starts_with("say "))
                        .map(|e| e.text[4..].trim().to_string())
                })
                .unwrap_or_else(|| format!("Coding run {run_id} finished ({}).", sess.status));
            let files = sess
                .report
                .as_ref()
                .map(|r| r.files_changed.clone())
                .unwrap_or_default();
            if files.is_empty() {
                return Ok(summary);
            }
            return Ok(format!("{summary}\n\nFiles changed: {}", files.join(", ")));
        }
    }
    Err(format!("Timed out waiting for Coding Agent run {run_id}."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{WorkflowEdge, WorkflowNode};

    #[test]
    fn evaluates_rich_condition_expressions_accurately() {
        assert!(evaluate_condition("not_empty", "Hello world").unwrap().0);
        assert!(!evaluate_condition("not_empty", "   ").unwrap().0);
        assert!(evaluate_condition("empty", "   ").unwrap().0);
        assert!(evaluate_condition("contains \"urgent\"", "This is URGENT today").unwrap().0);
        assert!(!evaluate_condition("contains \"urgent\"", "All calm").unwrap().0);
        assert!(evaluate_condition("not_contains \"error\"", "All green").unwrap().0);
        assert!(!evaluate_condition("not_contains \"error\"", "Build ERROR found").unwrap().0);
        assert!(evaluate_condition("length > 5", "123456").unwrap().0);
        assert!(!evaluate_condition("length > 10", "short").unwrap().0);
        assert!(evaluate_condition("contains \"ai\" AND length > 5", "Latest AI news").unwrap().0);
        assert!(!evaluate_condition("contains \"ai\" AND contains \"urgent\"", "Latest AI news").unwrap().0);
        assert!(evaluate_condition("contains \"urgent\" OR contains \"ai\"", "Latest AI news").unwrap().0);
        assert!(evaluate_condition("starts_with \"ok\"", "OK: ready").unwrap().0);
        assert!(evaluate_condition("equals \"yes\"", "  YES ").unwrap().0);
        assert!(evaluate_condition("urgent", "Urgent alert").unwrap().0);
    }

    #[test]
    fn computes_topological_order_and_detects_cycles() {
        let wf = WorkflowGraph::default_morning_brief();
        let order = execution_order(&wf, None).unwrap();
        assert_eq!(order, vec!["node-trigger-1", "node-agent-1", "node-output-1"]);

        // Subgraph from agent skips trigger
        let sub = execution_order(&wf, Some("node-agent-1")).unwrap();
        assert_eq!(sub, vec!["node-agent-1", "node-output-1"]);

        // Adding a cycle back to trigger returns an error
        let mut cyclic = wf.clone();
        cyclic.edges.push(WorkflowEdge {
            id: "cycle".into(),
            from_node: "node-output-1".into(),
            to_node: "node-trigger-1".into(),
        });
        assert!(execution_order(&cyclic, None).is_err());
    }

    #[test]
    fn renders_workflow_template_variables() {
        let out = render_template(
            "Report ({{workflow}} · {{date}}): {{input}}",
            "3 tasks done",
            "Morning brief",
            "2026-12-26",
        );
        assert_eq!(out, "Report (Morning brief · 2026-12-26): 3 tasks done");
    }

    #[test]
    fn merges_server_schedules_without_wiping_custom_workflows() {
        let mut existing = vec![WorkflowGraph::default_morning_brief()];
        existing[0].name = "My Custom Flow".to_string();
        existing[0].nodes.push(WorkflowNode {
            id: "cond-1".into(),
            kind: WorkflowNodeKind::Condition,
            title: "Filter".into(),
            condition_expr: "contains \"ai\"".into(),
            ..Default::default()
        });

        let sched = ScheduleItem {
            id: "cowork:conv1".into(),
            source: "cowork".into(),
            source_id: "conv1".into(),
            title: "Daily Digest".into(),
            goal: "Summarize updates".into(),
            every: "24h".into(),
            recurrence: "daily".into(),
            at_time: Some("08:30".into()),
            enabled: true,
            ..Default::default()
        };

        merge_schedules_into_workflows(&mut existing, &[sched.clone()], "subq-savant-1.4");
        assert_eq!(existing.len(), 2);
        assert_eq!(existing[0].name, "My Custom Flow");
        assert_eq!(existing[0].nodes.len(), 4);
        assert_eq!(existing[1].name, "Daily Digest");
        assert!(existing[1].enabled);

        // Customize the synced workflow and re-merge — custom edits must survive!
        existing[1].nodes.push(WorkflowNode {
            id: "extra-cond".into(),
            kind: WorkflowNodeKind::Condition,
            ..Default::default()
        });
        let mut paused = sched;
        paused.enabled = false;
        merge_schedules_into_workflows(&mut existing, &[paused], "subq-savant-1.4");
        assert_eq!(existing.len(), 2);
        assert_eq!(existing[1].nodes.len(), 4);
        assert!(!existing[1].enabled);
    }

    #[test]
    fn extracts_schedule_spec_from_workflow_nodes() {
        let mut wf = WorkflowGraph::default_morning_brief();
        wf.enabled = true;
        wf.nodes[0].recurrence = "Weekly".into();
        wf.nodes[0].days_label = "Mon/Wed/Fri".into();
        wf.nodes[0].at_time = "09:30".into();
        wf.nodes[1].agent_id = "agent-pa".into();
        let spec = schedule_spec_from_workflow(&wf);
        assert_eq!(spec.recurrence, "weekly");
        assert_eq!(spec.days_of_week, vec![1, 3, 5]);
        assert_eq!(spec.at_time.as_deref(), Some("09:30"));
        assert_eq!(spec.agent_id.as_deref(), Some("agent-pa"));
        assert!(spec.enabled);
    }

    #[test]
    fn transform_tool_handles_json_extract_replace_and_template() {
        let json_in = r#"{"status":"ok","items":[{"title":"Launch v1"}]}"#;
        assert_eq!(
            apply_transform("JSON extract", "items.0.title", json_in, "WF", "2026-12-26").unwrap(),
            "Launch v1"
        );
        assert_eq!(
            apply_transform("Replace", "world => Pikpam", "hello world", "WF", "2026-12-26").unwrap(),
            "hello Pikpam"
        );
        assert_eq!(
            apply_transform("Word count", "", "one two three", "WF", "2026-12-26").unwrap(),
            "3 words (13 chars)"
        );
        assert_eq!(
            apply_transform("Template", "[{{date}}] {{input}}", "Ready", "WF", "2026-12-26").unwrap(),
            "[2026-12-26] Ready"
        );
    }
}
