use crate::system::open_url;
use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_PURPLE, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_check, paint_copy, paint_external_link};
use crate::ui::lang_icons::{detect_lang_from_fence, detect_lang_from_path, paint_lang_icon};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, Sense, Stroke,
    StrokeKind, TextEdit, TextureHandle,
};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

// ---------------------------------------------------------------------------
// A2UI v0.9 / v1.0 Protocol Models & Parser
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct A2uiParsedPayload {
    pub title: Option<String>,
    pub surface_id: String,
    pub root_id: String,
    pub components: HashMap<String, Value>,
    #[allow(dead_code)]
    pub order: Vec<String>,
    pub initial_data_model: HashMap<String, Value>,
}

#[derive(Debug, Default)]
pub struct A2uiRuntimeState {
    pub data_models: HashMap<String, HashMap<String, Value>>,
    pub submitted: HashMap<String, String>,
    pub active_tabs: HashMap<String, usize>,
    pub open_modals: HashSet<String>,
    pub table_sorts: HashMap<String, (usize, bool)>, // key -> (col_idx, ascending)
    pub expanded_items: HashSet<String>,
    pub copied_hint: Option<(String, f64)>,
}

impl A2uiRuntimeState {
    fn model_mut(&mut self, surface_id: &str, init: &HashMap<String, Value>) -> &mut HashMap<String, Value> {
        self.data_models
            .entry(surface_id.to_string())
            .or_insert_with(|| init.clone())
    }
}

const ENVELOPE_KEYS: &[&str] = &["createSurface", "updateComponents", "updateDataModel", "deleteSurface"];
const VALID_VERSIONS: &[&str] = &["1.0", "v0.9", "v0.9.1", "0.9", "0.9.1"];

fn normalize_pointer(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() || t == "/" {
        "/".to_string()
    } else if t.starts_with('/') {
        t.to_string()
    } else {
        format!("/{t}")
    }
}

fn flatten_object(prefix: &str, obj: &Map<String, Value>, target: &mut HashMap<String, Value>) {
    for (k, v) in obj {
        let path = format!("{prefix}/{k}");
        target.insert(path.clone(), v.clone());
        if let Some(child) = v.as_object() {
            flatten_object(&path, child, target);
        }
    }
}

fn apply_data_update(target: &mut HashMap<String, Value>, raw_path: &str, value: &Value) {
    let path = normalize_pointer(raw_path);
    if path == "/" {
        if let Some(obj) = value.as_object() {
            flatten_object("", obj, target);
        }
    } else if let Some(obj) = value.as_object() {
        target.insert(path.clone(), value.clone());
        flatten_object(&path, obj, target);
    } else {
        target.insert(path, value.clone());
    }
}

fn extract_typed_value(obj: &Map<String, Value>) -> Option<Value> {
    obj.get("valueString")
        .or_else(|| obj.get("valueNumber"))
        .or_else(|| obj.get("valueBoolean"))
        .or_else(|| obj.get("valueArray"))
        .or_else(|| obj.get("valueMap"))
        .cloned()
}

pub fn bound_path(val: Option<&Value>) -> Option<String> {
    let obj = val?.as_object()?;
    let raw = obj
        .get("path")
        .or_else(|| obj.get("@path"))
        .and_then(|v| v.as_str())?;
    Some(normalize_pointer(raw))
}

pub fn resolve_value<'a>(val: Option<&'a Value>, data_model: &'a HashMap<String, Value>) -> Option<Value> {
    let v = val?;
    if let Some(path) = bound_path(Some(v)) {
        return data_model.get(&path).cloned();
    }
    if let Some(obj) = v.as_object() {
        if let Some(tv) = extract_typed_value(obj) {
            return Some(tv);
        }
        for key in ["literalString", "literalNumber", "literalBoolean", "literalArray"] {
            if let Some(lv) = obj.get(key) {
                return Some(lv.clone());
            }
        }
    }
    Some(v.clone())
}

pub fn resolve_string(val: Option<&Value>, data_model: &HashMap<String, Value>) -> String {
    let Some(v) = resolve_value(val, data_model) else {
        return String::new();
    };
    match v {
        Value::String(s) => s,
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Array(arr) => arr
            .iter()
            .filter_map(|x| x.as_str().map(String::from))
            .collect::<Vec<_>>()
            .join(", "),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn resolve_string_list(val: Option<&Value>, data_model: &HashMap<String, Value>) -> Vec<String> {
    let Some(v) = resolve_value(val, data_model) else {
        return Vec::new();
    };
    match v {
        Value::Array(arr) => arr
            .iter()
            .filter_map(|x| x.as_str().map(String::from))
            .collect(),
        Value::String(s) if !s.trim().is_empty() => vec![s],
        _ => Vec::new(),
    }
}

fn resolve_bool(val: Option<&Value>, data_model: &HashMap<String, Value>) -> bool {
    let Some(v) = resolve_value(val, data_model) else {
        return false;
    };
    match v {
        Value::Bool(b) => b,
        Value::String(s) => s.eq_ignore_ascii_case("true"),
        _ => false,
    }
}

fn resolve_f64(val: Option<&Value>, data_model: &HashMap<String, Value>, default: f64) -> f64 {
    let Some(v) = resolve_value(val, data_model) else {
        return default;
    };
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(default),
        Value::String(s) => s.parse::<f64>().unwrap_or(default),
        _ => default,
    }
}

pub fn format_action_message(
    surface_title: Option<&str>,
    event_name: &str,
    ctx_obj: Option<&Map<String, Value>>,
    data_model: &HashMap<String, Value>,
) -> String {
    let mut pairs = Vec::new();
    if let Some(obj) = ctx_obj {
        for (k, raw_val) in obj {
            let formatted = resolve_string(Some(raw_val), data_model);
            if !formatted.trim().is_empty() {
                pairs.push(format!("{k}: {formatted}"));
            }
        }
    }
    let header = surface_title
        .filter(|s| !s.trim().is_empty())
        .map(|t| format!("[{t}] {event_name}"))
        .unwrap_or_else(|| event_name.to_string());
    if pairs.is_empty() {
        header
    } else {
        format!("{header} — {}", pairs.join("; "))
    }
}

fn clean_relaxed_json(raw: &str) -> String {
    raw.replace(['\u{201C}', '\u{201D}'], "\"")
        .replace(['\u{2018}', '\u{2019}'], "'")
}

fn slug(raw: &str, fallback: &str) -> String {
    let s: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    let trimmed = s.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(48).collect()
    }
}

fn parse_envelopes(text: &str) -> Option<A2uiParsedPayload> {
    let mut wrapper_title: Option<String> = None;
    let messages: Vec<Map<String, Value>> = match serde_json::from_str::<Value>(text) {
        Ok(Value::Array(arr)) => arr.into_iter().filter_map(|v| v.as_object().cloned()).collect(),
        Ok(Value::Object(obj)) => {
            if let Some(Value::Array(inner)) = obj.get("messages") {
                wrapper_title = obj
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from);
                inner.iter().filter_map(|v| v.as_object().cloned()).collect()
            } else {
                vec![obj]
            }
        }
        _ => text
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .filter_map(|l| serde_json::from_str::<Value>(l).ok()?.as_object().cloned())
            .collect(),
    };

    if messages.is_empty() || messages.len() > 50 {
        return None;
    }

    let mut surface_id: Option<String> = None;
    let mut surface_title: Option<String> = None;
    let mut deleted = false;
    let mut components: HashMap<String, Value> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut data_model: HashMap<String, Value> = HashMap::new();

    for msg in &messages {
        if let Some(ver) = msg.get("version").and_then(|v| v.as_str()) {
            if !VALID_VERSIONS.contains(&ver) {
                return None;
            }
        }
        let env_keys: Vec<&str> = msg
            .keys()
            .map(String::as_str)
            .filter(|k| *k != "version")
            .collect();
        if env_keys.len() != 1 || !ENVELOPE_KEYS.contains(&env_keys[0]) {
            return None;
        }
        let key = env_keys[0];
        let env = msg.get(key)?.as_object()?;
        let sid = env
            .get("surfaceId")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())?
            .to_string();

        match key {
            "createSurface" => {
                surface_id = Some(sid);
                deleted = false;
                if surface_title.is_none() {
                    if let Some(theme) = env.get("theme").and_then(|v| v.as_object()) {
                        surface_title = theme
                            .get("agentDisplayName")
                            .or_else(|| theme.get("title"))
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(String::from);
                    }
                }
                if let Some(Value::Array(list)) = env.get("components") {
                    for item in list {
                        if let Some(id) = item.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                            if !components.contains_key(id) {
                                order.push(id.to_string());
                            }
                            components.insert(id.to_string(), item.clone());
                        }
                    }
                }
            }
            "updateComponents" => {
                if surface_id.is_none() {
                    surface_id = Some(sid.clone());
                }
                if surface_id.as_deref() == Some(sid.as_str()) {
                    if let Some(Value::Array(list)) = env.get("components") {
                        for item in list {
                            if let Some(id) = item.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                                if !components.contains_key(id) {
                                    order.push(id.to_string());
                                }
                                components.insert(id.to_string(), item.clone());
                            }
                        }
                    }
                }
            }
            "updateDataModel" => {
                if surface_id.is_none() {
                    surface_id = Some(sid.clone());
                }
                if surface_id.as_deref() == Some(sid.as_str()) {
                    let path = env.get("path").and_then(|v| v.as_str()).unwrap_or("/");
                    if let Some(val) = env.get("value") {
                        apply_data_update(&mut data_model, path, val);
                    }
                    if let Some(Value::Array(contents)) = env.get("contents") {
                        for entry in contents {
                            let Some(eo) = entry.as_object() else { continue };
                            let Some(k) = eo.get("key").and_then(|v| v.as_str()) else { continue };
                            if let Some(v) = extract_typed_value(eo) {
                                let full_p = if path == "/" {
                                    format!("/{k}")
                                } else {
                                    format!("{}/{k}", path.trim_end_matches('/'))
                                };
                                data_model.insert(normalize_pointer(&full_p), v);
                            }
                        }
                    }
                }
            }
            "deleteSurface" => {
                if surface_id.as_deref() == Some(sid.as_str()) {
                    deleted = true;
                }
            }
            _ => {}
        }
    }

    let sid = surface_id?;
    if deleted || components.is_empty() {
        return None;
    }
    let root_id = if components.contains_key("root") {
        "root".to_string()
    } else {
        order.first()?.clone()
    };

    Some(A2uiParsedPayload {
        title: wrapper_title.or(surface_title),
        surface_id: sid,
        root_id,
        components,
        order,
        initial_data_model: data_model,
    })
}

fn normalize_options(arr: &[Value]) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for raw in arr.iter().take(24) {
        let (lbl, val) = match raw {
            Value::String(s) => (s.trim().to_string(), s.trim().to_string()),
            Value::Number(n) => (n.to_string(), n.to_string()),
            Value::Object(obj) => {
                let l = obj
                    .get("label")
                    .or_else(|| obj.get("text"))
                    .or_else(|| obj.get("name"))
                    .or_else(|| obj.get("value"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let v = obj
                    .get("value")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&l)
                    .trim()
                    .to_string();
                (l, v)
            }
            _ => continue,
        };
        if lbl.is_empty() || val.is_empty() || !seen.insert(val.clone()) {
            continue;
        }
        out.push((lbl, val));
    }
    out
}

pub fn compile_shorthand(raw: &str) -> Option<A2uiParsedPayload> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw.trim())).ok()?;
    let obj = val.as_object()?;

    let mut step_specs: Vec<(String, Option<String>, Vec<Map<String, Value>>)> = Vec::new();
    let grouped = obj
        .get("steps")
        .or_else(|| obj.get("sections"))
        .or_else(|| obj.get("groups"))
        .or_else(|| obj.get("pages"))
        .and_then(|v| v.as_array());
    if let Some(groups) = grouped {
        for (i, step) in groups.iter().take(6).enumerate() {
            let Some(sobj) = step.as_object() else { continue };
            let Some(Value::Array(fields)) = sobj.get("fields") else { continue };
            let cleaned: Vec<Map<String, Value>> = fields.iter().take(12).filter_map(|v| v.as_object().cloned()).collect();
            if cleaned.is_empty() {
                continue;
            }
            let stitle = sobj
                .get("title")
                .or_else(|| sobj.get("label"))
                .or_else(|| sobj.get("name"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("Step {}", i + 1));
            let sdesc = sobj
                .get("description")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            step_specs.push((stitle, sdesc, cleaned));
        }
    }

    if step_specs.is_empty() {
        if let Some(Value::Array(fields)) = obj.get("fields") {
            let cleaned: Vec<Map<String, Value>> = fields.iter().take(20).filter_map(|v| v.as_object().cloned()).collect();
            if !cleaned.is_empty() {
                step_specs.push((String::new(), None, cleaned));
            }
        } else if let Some(Value::Array(opts)) = obj.get("options").or_else(|| obj.get("choices")) {
            if !opts.is_empty() {
                let multi = obj.get("multiple").and_then(|v| v.as_bool()).unwrap_or(false);
                let lbl = obj
                    .get("label")
                    .or_else(|| obj.get("question"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let mut f = Map::new();
                f.insert("id".into(), json!("choice"));
                f.insert("type".into(), json!(if multi { "multiselect" } else { "select" }));
                f.insert("label".into(), json!(lbl));
                f.insert("options".into(), Value::Array(opts.clone()));
                if let Some(d) = obj.get("default") {
                    f.insert("default".into(), d.clone());
                }
                step_specs.push((String::new(), None, vec![f]));
            }
        }
    }

    if step_specs.is_empty() {
        return None;
    }

    let mut flat_fields: Vec<(usize, Map<String, Value>)> = Vec::new();
    for (si, (_, _, fields)) in step_specs.iter().enumerate() {
        for f in fields {
            if flat_fields.len() >= 24 {
                break;
            }
            flat_fields.push((si, f.clone()));
        }
    }
    if flat_fields.is_empty() {
        return None;
    }

    let title = obj
        .get("title")
        .or_else(|| obj.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("Interactive options")
        .trim()
        .to_string();
    let surface_id = slug(
        obj.get("surfaceId")
            .or_else(|| obj.get("action"))
            .and_then(|v| v.as_str())
            .unwrap_or(&title),
        "form",
    );
    let action_name = slug(
        obj.get("action").and_then(|v| v.as_str()).unwrap_or(&title),
        "submit_form",
    );

    let mut components: HashMap<String, Value> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut root_children: Vec<Value> = Vec::new();
    let mut step_children: Vec<Vec<Value>> = vec![Vec::new(); step_specs.len()];
    let mut data_model: HashMap<String, Value> = HashMap::new();
    let mut used_keys: Vec<String> = Vec::new();

    if let Some(desc) = obj.get("description").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) {
        components.insert("desc".into(), json!({ "id": "desc", "component": "Text", "text": desc, "variant": "caption" }));
        order.push("desc".into());
        root_children.push(json!("desc"));
    }

    for (idx, (step_idx, field)) in flat_fields.iter().enumerate() {
        let base_key = slug(
            field
                .get("id")
                .or_else(|| field.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or(&format!("field_{idx}")),
            &format!("field_{idx}"),
        );
        let mut key = base_key.clone();
        let mut n = 2usize;
        while used_keys.contains(&key) {
            key = format!("{base_key}_{n}");
            n += 1;
        }
        let comp_id = format!("f_{idx}");
        let path = format!("/{key}");
        let raw_type = field
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or_else(|| {
                if field.contains_key("options") || field.contains_key("choices") {
                    "select"
                } else {
                    "text"
                }
            })
            .trim()
            .to_ascii_lowercase();
        if raw_type == "password" || raw_type == "obscured" {
            return None;
        }
        let label = field
            .get("label")
            .or_else(|| field.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or(&key)
            .trim()
            .to_string();

        match raw_type.as_str() {
            "select" | "radio" | "choice" | "dropdown" | "multiselect" | "multi" | "checkboxes" | "chips" => {
                let raw_opts = field
                    .get("options")
                    .or_else(|| field.get("choices"))
                    .and_then(|v| v.as_array())?;
                let opts = normalize_options(raw_opts);
                if opts.is_empty() {
                    return None;
                }
                let is_multi = field
                    .get("multiple")
                    .and_then(|v| v.as_bool())
                    .unwrap_or_else(|| matches!(raw_type.as_str(), "multiselect" | "multi" | "checkboxes" | "chips"));
                let opts_json: Vec<Value> = opts.into_iter().map(|(l, v)| json!({ "label": l, "value": v })).collect();
                components.insert(
                    comp_id.clone(),
                    json!({
                        "id": comp_id,
                        "component": "ChoicePicker",
                        "label": label,
                        "variant": if is_multi { "multipleSelection" } else { "mutuallyExclusive" },
                        "options": opts_json,
                        "value": { "path": path },
                    }),
                );
                let def = match field.get("default") {
                    Some(Value::String(s)) if !s.is_empty() => json!([s]),
                    Some(Value::Array(a)) => Value::Array(a.clone()),
                    _ => json!([]),
                };
                data_model.insert(path, def);
            }
            "checkbox" | "toggle" | "boolean" | "switch" => {
                components.insert(
                    comp_id.clone(),
                    json!({ "id": comp_id, "component": "CheckBox", "label": label, "value": { "path": path } }),
                );
                data_model.insert(path, json!(field.get("default").and_then(|v| v.as_bool()).unwrap_or(false)));
            }
            "slider" | "range" | "number" => {
                let min = field.get("min").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let max = field.get("max").and_then(|v| v.as_f64()).unwrap_or(100.0).max(min + 1.0);
                let def = field.get("default").and_then(|v| v.as_f64()).unwrap_or(min);
                components.insert(
                    comp_id.clone(),
                    json!({ "id": comp_id, "component": "Slider", "label": label, "min": min, "max": max, "value": { "path": path } }),
                );
                data_model.insert(path, json!(def));
            }
            "date" | "datetime" | "time" => {
                components.insert(
                    comp_id.clone(),
                    json!({ "id": comp_id, "component": "DateTimeInput", "label": label, "value": { "path": path } }),
                );
                data_model.insert(path, json!(field.get("default").and_then(|v| v.as_str()).unwrap_or("")));
            }
            _ => {
                let is_long = matches!(raw_type.as_str(), "textarea" | "longtext" | "multiline");
                let ph = field.get("placeholder").and_then(|v| v.as_str()).unwrap_or("");
                components.insert(
                    comp_id.clone(),
                    json!({
                        "id": comp_id,
                        "component": "TextField",
                        "label": label,
                        "placeholder": ph,
                        "variant": if is_long { "longText" } else { "shortText" },
                        "value": { "path": path },
                    }),
                );
                data_model.insert(path, json!(field.get("default").and_then(|v| v.as_str()).unwrap_or("")));
            }
        }
        order.push(comp_id.clone());
        if step_specs.len() > 1 {
            step_children[*step_idx].push(json!(comp_id));
        } else {
            root_children.push(json!(comp_id));
        }
        used_keys.push(key);
    }

    if step_specs.len() > 1 {
        let mut tab_items: Vec<Value> = Vec::new();
        for (si, (stitle, sdesc, _)) in step_specs.iter().enumerate() {
            let mut body_children: Vec<Value> = Vec::new();
            if let Some(desc) = sdesc {
                let d_id = format!("step_desc_{si}");
                components.insert(d_id.clone(), json!({ "id": d_id, "component": "Text", "text": desc, "variant": "caption" }));
                order.push(d_id.clone());
                body_children.push(json!(d_id));
            }
            body_children.extend(step_children[si].clone());
            let body_id = format!("step_body_{si}");
            components.insert(
                body_id.clone(),
                json!({ "id": body_id, "component": "Column", "children": { "explicitList": Value::Array(body_children) } }),
            );
            order.push(body_id.clone());
            tab_items.push(json!({ "title": stitle, "child": body_id }));
        }
        components.insert("steps_tabs".into(), json!({ "id": "steps_tabs", "component": "Tabs", "tabItems": Value::Array(tab_items) }));
        order.push("steps_tabs".into());
        root_children.push(json!("steps_tabs"));
    } else if let Some((stitle, sdesc, _)) = step_specs.first() {
        if !stitle.is_empty() && !stitle.eq_ignore_ascii_case(&title) {
            components.insert("sec_0_title".into(), json!({ "id": "sec_0_title", "component": "Text", "text": format!("### {stitle}") }));
            order.insert(0, "sec_0_title".into());
            root_children.insert(0, json!("sec_0_title"));
        }
        if let Some(desc) = sdesc {
            components.insert("sec_0_desc".into(), json!({ "id": "sec_0_desc", "component": "Text", "text": desc, "variant": "caption" }));
            order.insert(0, "sec_0_desc".into());
            root_children.insert(0, json!("sec_0_desc"));
        }
    }

    let submit_label = obj
        .get("submitLabel")
        .or_else(|| obj.get("submit"))
        .and_then(|v| v.as_str())
        .unwrap_or("Submit")
        .trim()
        .to_string();
    let mut ctx_map = Map::new();
    for k in &used_keys {
        ctx_map.insert(k.clone(), json!({ "path": format!("/{k}") }));
    }
    components.insert("submit_label".into(), json!({ "id": "submit_label", "component": "Text", "text": submit_label }));
    components.insert(
        "submit".into(),
        json!({
            "id": "submit",
            "component": "Button",
            "variant": "primary",
            "child": "submit_label",
            "action": { "event": { "name": action_name, "context": Value::Object(ctx_map) } },
        }),
    );
    order.push("submit".into());
    if let Some(cancel_label) = obj
        .get("cancelLabel")
        .or_else(|| obj.get("cancel"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        components.insert("cancel_label".into(), json!({ "id": "cancel_label", "component": "Text", "text": cancel_label }));
        components.insert(
            "cancel".into(),
            json!({
                "id": "cancel",
                "component": "Button",
                "variant": "secondary",
                "child": "cancel_label",
                "action": { "event": { "name": format!("{action_name}_cancel"), "context": {} } },
            }),
        );
        components.insert(
            "actions_row".into(),
            json!({ "id": "actions_row", "component": "Row", "children": { "explicitList": ["submit", "cancel"] } }),
        );
        order.push("cancel".into());
        order.push("actions_row".into());
        root_children.push(json!("actions_row"));
    } else {
        root_children.push(json!("submit"));
    }
    components.insert(
        "root".into(),
        json!({ "id": "root", "component": "Column", "children": { "explicitList": Value::Array(root_children) } }),
    );

    Some(A2uiParsedPayload {
        title: Some(title),
        surface_id,
        root_id: "root".into(),
        components,
        order,
        initial_data_model: data_model,
    })
}

pub fn parse_a2ui(raw: &str) -> Option<A2uiParsedPayload> {
    let text = raw.trim();
    if text.is_empty() || text.len() > 131_072 {
        return None;
    }
    parse_envelopes(text).or_else(|| compile_shorthand(text))
}

fn extract_component_type_and_props(node: &Value) -> (&str, Map<String, Value>) {
    if let Some(comp_val) = node.get("component") {
        if let Some(s) = comp_val.as_str() {
            return (s, node.as_object().cloned().unwrap_or_default());
        }
        if let Some(obj) = comp_val.as_object() {
            if let Some((k, v)) = obj.iter().next() {
                return (k.as_str(), v.as_object().cloned().unwrap_or_default());
            }
        }
    }
    ("", node.as_object().cloned().unwrap_or_default())
}

fn extract_child_ids(props: &Map<String, Value>) -> Vec<String> {
    match props.get("children") {
        Some(Value::Array(arr)) => arr.iter().filter_map(|v| v.as_str().map(String::from)).collect(),
        Some(Value::Object(obj)) => obj
            .get("explicitList")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        _ => Vec::new(),
    }
}

// ---------------------------------------------------------------------------
// Native egui A2UI Surface Renderer
// ---------------------------------------------------------------------------

pub fn show_a2ui_surface(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    payload: &A2uiParsedPayload,
    msg_id: &str,
    max_w: f32,
) -> Option<String> {
    let mut fired_action: Option<String> = None;
    let surface_key = format!("{msg_id}:{}", payload.surface_id);
    let submitted_label = runtime.submitted.get(&surface_key).cloned();

    // Ensure data model initialized.
    runtime.model_mut(&surface_key, &payload.initial_data_model);

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(max_w.max(200.0));
            ui.horizontal(|ui| {
                ui.label(
                    egui::RichText::new(payload.title.as_deref().unwrap_or("Interactive Surface"))
                        .font(bold_font(12.5))
                        .color(TEXT_PRIMARY()),
                );
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let is_sent = submitted_label.is_some();
                    let badge_txt = if is_sent { "Sent" } else { "A2UI" };
                    let badge_fill = if is_sent { with_alpha(ACCENT_GREEN(), 28) } else { BG_ELEVATED() };
                    let badge_stroke = if is_sent { Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 70)) } else { Stroke::new(1.0, BORDER_HAIRLINE()) };
                    let badge_col = if is_sent { ACCENT_GREEN() } else { TEXT_MUTED() };
                    egui::Frame::NONE
                        .fill(badge_fill)
                        .stroke(badge_stroke)
                        .corner_radius(CornerRadius::same(6))
                        .inner_margin(egui::Margin::symmetric(6, 2))
                        .show(ui, |ui| {
                            ui.label(egui::RichText::new(badge_txt).font(bold_font(9.5)).color(badge_col));
                        });
                });
            });
            ui.add_space(6.0);
            ui.separator();
            ui.add_space(6.0);

            let mut model = runtime.data_models.remove(&surface_key).unwrap_or_default();
            render_a2ui_node(
                ui,
                &payload.root_id,
                payload,
                &surface_key,
                &mut model,
                &mut runtime.active_tabs,
                &mut runtime.open_modals,
                0,
                &mut fired_action,
            );
            runtime.data_models.insert(surface_key.clone(), model);
        });

    if let Some(ref act) = fired_action {
        runtime.submitted.insert(surface_key, act.clone());
    }
    fired_action
}

#[allow(clippy::too_many_arguments)]
fn render_a2ui_node(
    ui: &mut egui::Ui,
    node_id: &str,
    payload: &A2uiParsedPayload,
    surface_key: &str,
    model: &mut HashMap<String, Value>,
    active_tabs: &mut HashMap<String, usize>,
    open_modals: &mut HashSet<String>,
    depth: usize,
    fired_action: &mut Option<String>,
) {
    if depth > 14 {
        return;
    }
    let Some(node) = payload.components.get(node_id) else {
        return;
    };
    let (comp_type, props) = extract_component_type_and_props(node);

    match comp_type {
        "Column" | "List" => {
            for cid in extract_child_ids(&props) {
                render_a2ui_node(ui, &cid, payload, surface_key, model, active_tabs, open_modals, depth + 1, fired_action);
                ui.add_space(6.0);
            }
        }
        "Row" => {
            ui.horizontal_wrapped(|ui| {
                for cid in extract_child_ids(&props) {
                    render_a2ui_node(ui, &cid, payload, surface_key, model, active_tabs, open_modals, depth + 1, fired_action);
                }
            });
        }
        "Card" => {
            let children = if let Some(cid) = props.get("child").and_then(|v| v.as_str()) {
                vec![cid.to_string()]
            } else {
                extract_child_ids(&props)
            };
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(10))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    for cid in children {
                        render_a2ui_node(ui, &cid, payload, surface_key, model, active_tabs, open_modals, depth + 1, fired_action);
                        ui.add_space(4.0);
                    }
                });
        }
        "Tabs" => {
            let items = props
                .get("tabItems")
                .or_else(|| props.get("tabs"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if !items.is_empty() {
                let tab_key = format!("{surface_key}:{node_id}");
                let cur = *active_tabs.get(&tab_key).unwrap_or(&0);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    for (i, tab) in items.iter().enumerate() {
                        let lbl = resolve_string(tab.get("title").or_else(|| tab.get("label")), model);
                        let lbl = if lbl.is_empty() { format!("Step {}", i + 1) } else { lbl };
                        let is_sel = i == cur;
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new(format!("{}. {}", i + 1, lbl))
                                        .font(if is_sel { bold_font(11.5) } else { medium_font(11.5) })
                                        .color(if is_sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                                )
                                .fill(if is_sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .stroke(Stroke::new(1.0, if is_sel { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                                .corner_radius(CornerRadius::same(14))
                                .min_size(vec2(0.0, 26.0)),
                            )
                            .clicked()
                        {
                            active_tabs.insert(tab_key.clone(), i);
                        }
                    }
                });
                ui.add_space(6.0);
                let active_idx = *active_tabs.get(&tab_key).unwrap_or(&0);
                if let Some(cid) = items.get(active_idx).and_then(|t| t.get("child")).and_then(|v| v.as_str()) {
                    render_a2ui_node(ui, cid, payload, surface_key, model, active_tabs, open_modals, depth + 1, fired_action);
                }
            }
        }
        "Modal" => {
            let mkey = format!("{surface_key}:{node_id}");
            let is_open = open_modals.contains(&mkey);
            if ui.button(if is_open { "Hide details" } else { "Open details" }).clicked() {
                if is_open {
                    open_modals.remove(&mkey);
                } else {
                    open_modals.insert(mkey.clone());
                }
            }
            if is_open {
                if let Some(cid) = props.get("contentChild").or_else(|| props.get("content")).and_then(|v| v.as_str()) {
                    egui::Frame::NONE
                        .fill(BG_ELEVATED())
                        .corner_radius(CornerRadius::same(8))
                        .inner_margin(egui::Margin::same(8))
                        .show(ui, |ui| {
                            render_a2ui_node(ui, cid, payload, surface_key, model, active_tabs, open_modals, depth + 1, fired_action);
                        });
                }
            }
        }
        "Divider" => {
            ui.separator();
        }
        "Text" => {
            let txt = resolve_string(props.get("text"), model);
            let variant = props
                .get("variant")
                .or_else(|| props.get("usageHint"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !txt.is_empty() {
                let rt = match variant.as_str() {
                    "h1" => egui::RichText::new(txt).font(bold_font(15.5)).color(TEXT_PRIMARY()),
                    "h2" | "h3" => egui::RichText::new(txt).font(bold_font(13.5)).color(TEXT_PRIMARY()),
                    "caption" => egui::RichText::new(txt).font(regular_font(11.0)).color(TEXT_MUTED()),
                    _ => egui::RichText::new(txt).font(regular_font(12.5)).color(TEXT_PRIMARY()),
                };
                ui.label(rt);
            }
        }
        "Badge" => {
            let txt = resolve_string(props.get("text").or_else(|| props.get("label")), model);
            if !txt.is_empty() {
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_BLUE(), 38))
                    .corner_radius(CornerRadius::same(6))
                    .inner_margin(egui::Margin::symmetric(7, 2))
                    .show(ui, |ui| {
                        ui.label(egui::RichText::new(txt).font(bold_font(10.5)).color(ACCENT_BLUE()));
                    });
            }
        }
        "Icon" => {
            let name = resolve_string(props.get("name").or_else(|| props.get("icon")), model);
            if !name.is_empty() {
                ui.label(egui::RichText::new(format!("[{name}]")).font(mono_font(10.5)).color(ACCENT_BLUE()));
            }
        }
        "Image" => {
            let url = resolve_string(props.get("url").or_else(|| props.get("src")), model);
            let alt = resolve_string(props.get("alt"), model);
            if !url.is_empty() {
                if ui.link(if alt.is_empty() { &url } else { &alt }).clicked() && (url.starts_with("http://") || url.starts_with("https://")) {
                    open_url(&url);
                }
            }
        }
        "TextField" => {
            let label = resolve_string(props.get("label"), model);
            let ph = resolve_string(props.get("placeholder"), model);
            let bp = bound_path(props.get("value").or_else(|| props.get("text")));
            let mut val = resolve_string(props.get("value").or_else(|| props.get("text")), model);
            let is_long = props.get("variant").and_then(|v| v.as_str()).is_some_and(|s| s.eq_ignore_ascii_case("longText"));
            if !label.is_empty() {
                ui.label(egui::RichText::new(label).font(regular_font(11.0)).color(TEXT_MUTED()));
            }
            let resp = if is_long {
                ui.add(TextEdit::multiline(&mut val).hint_text(ph).desired_rows(2).desired_width(f32::INFINITY))
            } else {
                ui.add(TextEdit::singleline(&mut val).hint_text(ph).desired_width(f32::INFINITY))
            };
            if resp.changed() {
                if let Some(p) = bp {
                    model.insert(p, Value::String(val));
                }
            }
        }
        "CheckBox" => {
            let label = resolve_string(props.get("label"), model);
            let bp = bound_path(props.get("value"));
            let mut checked = resolve_bool(props.get("value"), model);
            if ui.checkbox(&mut checked, label).changed() {
                if let Some(p) = bp {
                    model.insert(p, Value::Bool(checked));
                }
            }
        }
        "Slider" => {
            let label = resolve_string(props.get("label"), model);
            let min = props.get("min").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let max = props.get("max").and_then(|v| v.as_f64()).unwrap_or(100.0).max(min + 1.0);
            let bp = bound_path(props.get("value"));
            let mut cur = resolve_f64(props.get("value"), model, min);
            if !label.is_empty() {
                ui.label(egui::RichText::new(format!("{label}: {cur:.1}")).font(regular_font(11.0)).color(TEXT_MUTED()));
            }
            if ui.add(egui::Slider::new(&mut cur, min..=max)).changed() {
                if let Some(p) = bp {
                    model.insert(p, json!(cur));
                }
            }
        }
        "DateTimeInput" => {
            let label = resolve_string(props.get("label"), model);
            let bp = bound_path(props.get("value"));
            let mut val = resolve_string(props.get("value"), model);
            if !label.is_empty() {
                ui.label(egui::RichText::new(label).font(regular_font(11.0)).color(TEXT_MUTED()));
            }
            if ui.add(TextEdit::singleline(&mut val).hint_text("YYYY-MM-DD").desired_width(180.0)).changed() {
                if let Some(p) = bp {
                    model.insert(p, Value::String(val));
                }
            }
        }
        "ChoicePicker" => {
            let label = resolve_string(props.get("label"), model);
            let multi = props
                .get("variant")
                .and_then(|v| v.as_str())
                .is_some_and(|s| s.to_ascii_lowercase().contains("multi"));
            let bp = bound_path(props.get("value"));
            let mut selected = resolve_string_list(props.get("value"), model);
            if !label.is_empty() {
                ui.label(egui::RichText::new(label).font(regular_font(11.5)).color(TEXT_SECONDARY()));
            }
            let raw_opts = props.get("options").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let opts = normalize_options(&raw_opts);
            ui.horizontal_wrapped(|ui| {
                for (lbl, val) in opts {
                    let is_sel = selected.contains(&val);
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(lbl)
                                    .font(regular_font(11.5))
                                    .color(if is_sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() }),
                            )
                            .fill(if is_sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .stroke(Stroke::new(1.0, if is_sel { ACCENT_WHITE_BTN() } else { BORDER_SUBTLE() }))
                            .corner_radius(CornerRadius::same(14)),
                        )
                        .clicked()
                    {
                        if multi {
                            if is_sel {
                                selected.retain(|x| x != &val);
                            } else {
                                selected.push(val);
                            }
                        } else {
                            selected = vec![val];
                        }
                        if let Some(ref p) = bp {
                            model.insert(p.clone(), json!(selected));
                        }
                    }
                }
            });
        }
        "Button" => {
            let variant = props.get("variant").and_then(|v| v.as_str()).unwrap_or("secondary");
            let child_lbl = props.get("child").and_then(|v| v.as_str()).and_then(|cid| {
                let cn = payload.components.get(cid)?;
                let (_, cprops) = extract_component_type_and_props(cn);
                let s = resolve_string(cprops.get("text").or_else(|| cprops.get("label")), model);
                (!s.is_empty()).then_some(s)
            });
            let direct_lbl = resolve_string(props.get("label").or_else(|| props.get("text")), model);
            let label = child_lbl.or_else(|| (!direct_lbl.is_empty()).then_some(direct_lbl)).unwrap_or_else(|| "Continue".into());

            let fill = if variant == "primary" {
                ACCENT_WHITE_BTN()
            } else if variant == "borderless" {
                Color32::TRANSPARENT
            } else {
                BG_ELEVATED()
            };
            let fg = if variant == "primary" { ACCENT_WHITE_BTN_TEXT() } else { TEXT_PRIMARY() };
            if ui
                .add(
                    egui::Button::new(egui::RichText::new(&label).font(bold_font(11.5)).color(fg))
                        .fill(fill)
                        .corner_radius(CornerRadius::same(16))
                        .min_size(vec2(72.0, 28.0)),
                )
                .clicked()
            {
                let action_obj = props.get("action").and_then(|v| v.as_object());
                if let Some(ev) = action_obj.and_then(|a| a.get("event")).and_then(|v| v.as_object()) {
                    let name = ev.get("name").and_then(|v| v.as_str()).unwrap_or(&label);
                    let ctx_obj = ev.get("context").and_then(|v| v.as_object());
                    *fired_action = Some(format_action_message(payload.title.as_deref(), name, ctx_obj, model));
                } else if let Some(fc) = action_obj.and_then(|a| a.get("functionCall")).and_then(|v| v.as_object()) {
                    if fc.get("call").and_then(|v| v.as_str()) == Some("openUrl") {
                        let url = resolve_string(fc.get("args").and_then(|a| a.get("url")), model);
                        if url.starts_with("http://") || url.starts_with("https://") {
                            open_url(&url);
                        }
                    }
                } else if let Some(a_obj) = action_obj {
                    if let Some(name) = a_obj.get("name").and_then(|v| v.as_str()) {
                        *fired_action = Some(format_action_message(payload.title.as_deref(), name, a_obj.get("context").and_then(|v| v.as_object()), model));
                    } else {
                        *fired_action = Some(label);
                    }
                } else {
                    *fired_action = Some(label);
                }
            }
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// Complete Cowork & Coding Rich Preview Models, Parser, & Renderers
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub enum PreviewAction {
    SendPrompt(String),
    StagePrompt(String),
    OpenUrl(String),
    OpenHtmlPreview { title: String, html: String },
    OpenLightbox { url: String, title: String },
    OpenSnippetModal { title: String, content: String },
    RequestImage(String),
}

#[derive(Debug, Clone)]
pub struct SuggestionChip {
    pub label: String,
    pub prompt: String,
    pub detail: Option<String>,
    pub draft: bool,
    pub recommended: bool,
}

#[derive(Debug, Clone)]
pub struct ChartSeries {
    pub name: String,
    pub values: Vec<f64>,
}

#[derive(Debug, Clone)]
pub struct EmailPreviewItem {
    pub sender: String,
    pub subject: String,
    pub summary: String,
    pub date: Option<String>,
    pub unread: bool,
    pub label: Option<String>,
    pub next_step: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct TaskPreviewItem {
    pub text: String,
    pub status: String, // "done" | "in_progress" | "pending"
    pub due: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ImagePreviewItem {
    pub url: String,
    pub alt: String,
    pub caption: Option<String>,
}

#[derive(Debug, Clone)]
pub struct DocPreviewItem {
    pub name: String,
    pub url: String,
    pub mime: String,
    pub size_label: Option<String>,
}

#[derive(Debug, Clone)]
pub struct LinkPreviewItem {
    pub title: String,
    pub url: String,
    pub description: Option<String>,
    pub host: Option<String>,
}

#[derive(Debug, Clone)]
pub enum RichBlock {
    Text(String),
    Code { lang: String, content: String },
    SnippetPreview { lang: String, line_count: usize, preview_line: String, content: String },
    PreparingPreview { label: String },
    A2ui(A2uiParsedPayload),
    Suggestions { title: String, items: Vec<SuggestionChip> },
    Table { title: Option<String>, headers: Vec<String>, rows: Vec<Vec<String>> },
    Chart { title: String, chart_type: String, labels: Vec<String>, series: Vec<ChartSeries> },
    Kpis(Vec<(String, String, Option<String>)>),
    EmailDigest { title: String, summary: String, messages: Vec<EmailPreviewItem>, truncated: bool },
    Brief { title: String, summary: String, highlights: Vec<(Option<String>, String)>, next_step: Option<String> },
    Tasks { title: String, summary: String, items: Vec<TaskPreviewItem> },
    AdaptiveResult(Value),
    Image { title: Option<String>, url: String, alt: String, caption: Option<String> },
    Gallery { title: Option<String>, items: Vec<ImagePreviewItem> },
    Docs { title: Option<String>, items: Vec<DocPreviewItem> },
    Links { title: Option<String>, items: Vec<LinkPreviewItem> },
    WebPreview { title: String, url: Option<String>, html: Option<String>, summary_text: String, is_svg: bool },
    Media { kind: String, title: String, url: String, caption: Option<String> },
    Map { title: String, query: Option<String>, lat: Option<f64>, lon: Option<f64>, url: Option<String>, image_url: Option<String>, caption: Option<String> },
    StructuredData { title: Option<String>, value: Value },
    DiagramPreview { title: String, kind: String, summary_lines: Vec<String>, raw: String },
}

/// Parses Markdown + ALL rich preview blocks for Cowork mode (ZERO raw code dumped inline).
pub fn parse_cowork_rich_blocks(raw: &str, streaming: bool) -> Vec<RichBlock> {
    parse_rich_blocks_inner(raw, true, streaming)
}

/// Parses Markdown + rich preview blocks for Coding mode (keeps code fences as code blocks).
pub fn parse_coding_rich_blocks(raw: &str) -> Vec<RichBlock> {
    parse_rich_blocks_inner(raw, false, false)
}

#[allow(dead_code)]
pub fn parse_rich_blocks(raw: &str) -> Vec<RichBlock> {
    parse_rich_blocks_inner(raw, true, false)
}

fn parse_fence_opener(trimmed: &str) -> Option<(char, usize, String)> {
    let ch = trimmed.chars().next()?;
    if ch != '`' && ch != '~' {
        return None;
    }
    let count = trimmed.chars().take_while(|&c| c == ch).count();
    if count < 3 {
        return None;
    }
    let info = trimmed[count..].trim().to_ascii_lowercase();
    Some((ch, count, info))
}

fn is_fence_closer(trimmed: &str, fence_ch: char, min_len: usize) -> bool {
    let count = trimmed.chars().take_while(|&c| c == fence_ch).count();
    count >= min_len && trimmed[count..].trim().is_empty()
}

fn preparing_label_for_fence(lang: &str) -> String {
    let l = lang.trim();
    if l.contains("chart") {
        "Preparing chart…".into()
    } else if l.contains("table") || l == "csv" {
        "Formatting table…".into()
    } else if l.contains("email") || l.contains("inbox") {
        "Preparing email briefing…".into()
    } else if l.contains("brief") {
        "Summarizing brief…".into()
    } else if l.contains("task") {
        "Building checklist…".into()
    } else if l.contains("a2ui") || l.contains("form") || l.contains("picker") || l.contains("interactive") {
        "Preparing interactive card…".into()
    } else if l.contains("suggest") || l.contains("choice") || l.contains("quick") || l.contains("next") {
        "Preparing suggestions…".into()
    } else if l.contains("preview") || l.contains("app") || l.contains("html") || l.contains("svg") {
        "Building live preview…".into()
    } else if l.contains("image") || l.contains("gallery") {
        "Loading visual preview…".into()
    } else if l.contains("map") {
        "Preparing map preview…".into()
    } else if l.contains("doc") || l.contains("file") {
        "Preparing files…".into()
    } else if l.contains("link") {
        "Collecting sources…".into()
    } else if l.contains("mermaid") || l.contains("dot") {
        "Preparing diagram preview…".into()
    } else {
        "Preparing preview…".into()
    }
}

fn is_local_image_ref(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let has_img_ext = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"]
        .iter()
        .any(|ext| lower.ends_with(ext));
    if !has_img_ext {
        return false;
    }
    lower.starts_with("file:///")
        || (url.len() >= 3 && url.as_bytes()[0].is_ascii_alphabetic() && url.as_bytes()[1] == b':' && (url.as_bytes()[2] == b'\\' || url.as_bytes()[2] == b'/'))
}

fn parse_standalone_markdown_image(trimmed: &str) -> Option<(String, String)> {
    let rest = trimmed.strip_prefix("![")?;
    let close_b = rest.find("](")?;
    let alt = rest[..close_b].trim().to_string();
    let after = &rest[close_b + 2..];
    let close_p = after.rfind(')')?;
    if !after[close_p + 1..].trim().is_empty() {
        return None;
    }
    let url = after[..close_p].trim().to_string();
    if url.starts_with("http://")
        || url.starts_with("https://")
        || url.starts_with("/api/")
        || url.starts_with("data:image/")
        || is_local_image_ref(&url)
    {
        Some((alt, url))
    } else {
        None
    }
}

fn parse_standalone_video_or_embed(trimmed: &str) -> Option<(String, String, Option<String>)> {
    // 1. Raw `<iframe ... src="...">` video embed on its own line.
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("<iframe") && lower.contains("src=") {
        let src_start = lower.find("src=")? + 4;
        let rest = trimmed[src_start..].trim_start();
        let quote = rest.chars().next()?;
        if quote == '"' || quote == '\'' {
            let after_q = &rest[1..];
            let end_q = after_q.find(quote)?;
            let src = after_q[..end_q].trim();
            if let Some((provider, _)) = crate::ui::widget_webview::resolve_embedded_video_url(src) {
                return Some((format!("{provider} Video"), src.to_string(), Some("Embedded video".to_string())));
            }
            if src.starts_with("https://") || src.starts_with("http://") {
                return Some(("Embedded Video".to_string(), src.to_string(), Some(src.to_string())));
            }
        }
    }

    // 2. Markdown link `[Title](url)` or bare URL on its own line that resolves to an embedded or direct video.
    let (label, url) = if trimmed.starts_with('[') && !trimmed.starts_with("![") {
        let close_b = trimmed.find("](")?;
        let lbl = trimmed[1..close_b].trim().to_string();
        let after = &trimmed[close_b + 2..];
        let close_p = after.rfind(')')?;
        if !after[close_p + 1..].trim().is_empty() {
            return None;
        }
        (lbl, after[..close_p].trim().to_string())
    } else if !trimmed.contains(char::is_whitespace) {
        (String::new(), trimmed.trim_matches(['<', '>']).to_string())
    } else {
        return None;
    };

    if let Some((provider, _)) = crate::ui::widget_webview::resolve_embedded_video_url(&url) {
        let title = if label.is_empty() {
            format!("{provider} Video")
        } else {
            label
        };
        return Some((title, url, Some(format!("Play {provider} embed inside Pikpam"))));
    }
    if crate::ui::widget_webview::is_direct_video_url(&url)
        && (url.starts_with("http://")
            || url.starts_with("https://")
            || url.starts_with("/api/")
            || url.starts_with("file:///")
            || (url.len() >= 3 && url.as_bytes()[1] == b':'))
    {
        let title = if label.is_empty() {
            url.rsplit(['/', '\\']).next().unwrap_or("Video").to_string()
        } else {
            label
        };
        return Some((title, url, Some("Play video inside Pikpam".to_string())));
    }
    None
}

fn flush_text_with_images_and_tables(text_buf: &mut String, blocks: &mut Vec<RichBlock>) {
    if text_buf.trim().is_empty() {
        text_buf.clear();
        return;
    }
    let owned = std::mem::take(text_buf);
    let lines: Vec<&str> = owned.lines().collect();
    let mut cur = String::new();
    let mut i = 0usize;

    let flush_cur = |c: &mut String, out: &mut Vec<RichBlock>| {
        if !c.trim().is_empty() {
            out.push(RichBlock::Text(std::mem::take(c)));
        } else {
            c.clear();
        }
    };

    while i < lines.len() {
        let trimmed = lines[i].trim();
        if let Some((alt, url)) = parse_standalone_markdown_image(trimmed) {
            flush_cur(&mut cur, blocks);
            let cap = (!alt.is_empty()).then(|| alt.clone());
            blocks.push(RichBlock::Image {
                title: None,
                url,
                alt,
                caption: cap,
            });
            i += 1;
            continue;
        }
        if let Some((title, url, caption)) = parse_standalone_video_or_embed(trimmed) {
            flush_cur(&mut cur, blocks);
            blocks.push(RichBlock::Media {
                kind: "video".to_string(),
                title,
                url,
                caption,
            });
            i += 1;
            continue;
        }
        if trimmed.starts_with('|') && i + 2 < lines.len() {
            if let Some((headers, rows)) = crate::ui::markdown::parse_pipe_table_lines(&lines[i..]) {
                let mut end = i + 2;
                while end < lines.len() && lines[end].trim_start().starts_with('|') {
                    end += 1;
                }
                if let Some((h, r)) = crate::ui::markdown::parse_pipe_table_lines(&lines[i..end]) {
                    flush_cur(&mut cur, blocks);
                    blocks.push(RichBlock::Table { title: None, headers: h, rows: r });
                    i = end;
                    continue;
                }
                let _ = (headers, rows);
            }
        }
        cur.push_str(lines[i]);
        cur.push('\n');
        i += 1;
    }
    flush_cur(&mut cur, blocks);
}

fn parse_rich_blocks_inner(raw: &str, cowork_mode: bool, streaming: bool) -> Vec<RichBlock> {
    let mut blocks = Vec::new();
    let mut text_buf = String::new();
    let mut in_fence = false;
    let mut fence_ch = '`';
    let mut fence_len = 3usize;
    let mut fence_lang = String::new();
    let mut fence_buf = String::new();

    for line in raw.lines() {
        let trimmed = line.trim_start();
        if in_fence {
            if is_fence_closer(trimmed, fence_ch, fence_len) {
                flush_text_with_images_and_tables(&mut text_buf, &mut blocks);
                blocks.push(classify_fence(&fence_lang, &fence_buf, cowork_mode));
                fence_lang.clear();
                fence_buf.clear();
                in_fence = false;
                continue;
            }
            fence_buf.push_str(line);
            fence_buf.push('\n');
        } else if let Some((ch, len, info)) = parse_fence_opener(trimmed) {
            flush_text_with_images_and_tables(&mut text_buf, &mut blocks);
            fence_ch = ch;
            fence_len = len;
            fence_lang = info;
            in_fence = true;
        } else {
            text_buf.push_str(line);
            text_buf.push('\n');
        }
    }

    if in_fence {
        if cowork_mode || streaming {
            blocks.push(RichBlock::PreparingPreview {
                label: preparing_label_for_fence(&fence_lang),
            });
        } else if !fence_buf.trim().is_empty() {
            blocks.push(RichBlock::Code {
                lang: fence_lang,
                content: fence_buf.trim_end().to_string(),
            });
        }
    } else {
        flush_text_with_images_and_tables(&mut text_buf, &mut blocks);
    }

    blocks
}

fn normalize_fence_kind(lang: &str) -> String {
    let clean = lang.trim().to_ascii_lowercase();
    let stripped = clean
        .strip_prefix("output ")
        .or_else(|| clean.strip_prefix("output:"))
        .or_else(|| clean.strip_prefix("output-"))
        .or_else(|| clean.strip_prefix("output_"))
        .unwrap_or(&clean)
        .trim();
    // Strip trailing format tag like "a2ui json" or "suggestions jsonl".
    stripped.split_whitespace().next().unwrap_or(stripped).to_string()
}

fn classify_fence(lang: &str, body: &str, cowork_mode: bool) -> RichBlock {
    let clean_lang = lang.trim().to_ascii_lowercase();
    let kind = normalize_fence_kind(&clean_lang);
    let trimmed = body.trim();

    if kind == "email" || kind == "inbox" {
        if let Some(b) = parse_email_digest(trimmed) {
            return b;
        }
    }
    if kind == "brief" {
        if let Some(b) = parse_brief(trimmed) {
            return b;
        }
    }
    if kind == "tasks" || kind == "checklist" {
        if let Some(b) = parse_tasks(trimmed) {
            return b;
        }
    }
    if kind == "ui" || kind == "result" {
        if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(trimmed)) {
            if val.get("blocks").and_then(|v| v.as_array()).is_some() {
                return RichBlock::AdaptiveResult(val);
            }
        }
        if let Some(parsed) = parse_a2ui(trimmed) {
            return RichBlock::A2ui(parsed);
        }
    }
    if matches!(kind.as_str(), "a2ui" | "form" | "picker" | "interactive" | "controls" | "select") {
        if let Some(parsed) = parse_a2ui(trimmed) {
            return RichBlock::A2ui(parsed);
        }
    }
    if matches!(
        kind.as_str(),
        "suggestions" | "suggestion" | "choices" | "choice" | "quick_replies" | "quick-replies"
            | "quick_reply" | "quick-reply" | "next_steps" | "next-steps" | "followups"
            | "followup" | "follow_ups" | "follow-ups" | "actions"
    ) {
        if let Some((title, items)) = parse_suggestions(trimmed) {
            return RichBlock::Suggestions { title, items };
        }
    }
    if kind == "chart" {
        if let Some(b) = parse_chart(trimmed) {
            return b;
        }
        if let Some((headers, rows)) = parse_table(trimmed) {
            return RichBlock::Table { title: Some("Chart Data".into()), headers, rows };
        }
    }
    if matches!(kind.as_str(), "table" | "sortable") {
        if let Some((headers, rows)) = parse_table(trimmed) {
            return RichBlock::Table { title: None, headers, rows };
        }
    }
    if kind == "csv" && cowork_mode {
        if let Some((headers, rows)) = parse_csv_table(trimmed) {
            return RichBlock::Table { title: Some("Table Preview".into()), headers, rows };
        }
    }
    if matches!(kind.as_str(), "kpi" | "kpis" | "metrics") {
        if let Some(items) = parse_kpis(trimmed) {
            return RichBlock::Kpis(items);
        }
    }
    if matches!(kind.as_str(), "image" | "map-image" | "map_image") {
        if let Some(b) = parse_image_block(trimmed) {
            return b;
        }
    }
    if matches!(kind.as_str(), "gallery" | "images") {
        if let Some(b) = parse_gallery_block(trimmed) {
            return b;
        }
    }
    if matches!(kind.as_str(), "docs" | "files" | "file") {
        if let Some(b) = parse_docs_block(trimmed) {
            return b;
        }
    }
    if matches!(kind.as_str(), "links" | "link") {
        if let Some(b) = parse_links_block(trimmed) {
            return b;
        }
    }
    if matches!(kind.as_str(), "preview" | "app" | "html" | "htm") && (cowork_mode || clean_lang.starts_with("output")) {
        if let Some(b) = parse_web_preview(trimmed, false) {
            return b;
        }
    }
    if kind == "svg" && (cowork_mode || clean_lang.starts_with("output")) {
        return RichBlock::WebPreview {
            title: "SVG Graphic Preview".into(),
            url: None,
            html: Some(format!("<!doctype html><html><body style='margin:0;background:#111;display:grid;place-items:center;min-height:100vh'>{trimmed}</body></html>")),
            summary_text: "Vector graphic ready to inspect.".into(),
            is_svg: true,
        };
    }
    if matches!(kind.as_str(), "video" | "audio") {
        if let Some(b) = parse_media_block(&kind, trimmed) {
            return b;
        }
    }
    if kind == "map" {
        if let Some(b) = parse_map_block(trimmed) {
            return b;
        }
    }
    if matches!(kind.as_str(), "mermaid" | "dot" | "diagram") && cowork_mode {
        return parse_diagram_preview(&kind, trimmed);
    }

    // Auto-detect structured JSON schemas even inside ```json / ```output json / unlabeled fences.
    if kind == "json" || kind.is_empty() {
        if let Some(promoted) = try_promote_json(trimmed) {
            return promoted;
        }
        if cowork_mode {
            if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(trimmed)) {
                return RichBlock::StructuredData { title: None, value: val };
            }
        }
    }

    if cowork_mode {
        let lines: Vec<&str> = trimmed.lines().filter(|l| !l.trim().is_empty()).collect();
        let line_count = trimmed.lines().count().max(1);
        let preview_line = lines
            .first()
            .copied()
            .unwrap_or("")
            .trim()
            .chars()
            .take(56)
            .collect::<String>();
        let label = match clean_lang.as_str() {
            "" => "Snippet".to_string(),
            "js" | "javascript" => "JavaScript".to_string(),
            "ts" | "typescript" => "TypeScript".to_string(),
            "py" | "python" => "Python".to_string(),
            "rs" | "rust" => "Rust".to_string(),
            "sh" | "bash" | "shell" | "ps1" | "powershell" => "Command".to_string(),
            "sql" => "SQL".to_string(),
            "css" => "CSS".to_string(),
            "md" | "markdown" => "Markdown".to_string(),
            other => other.to_string(),
        };
        return RichBlock::SnippetPreview {
            lang: label,
            line_count,
            preview_line,
            content: trimmed.to_string(),
        };
    }

    RichBlock::Code { lang: clean_lang, content: trimmed.to_string() }
}

fn try_promote_json(trimmed: &str) -> Option<RichBlock> {
    if !trimmed.starts_with('{') && !trimmed.starts_with('[') {
        return None;
    }
    if trimmed.contains("createSurface") || trimmed.contains("updateComponents") {
        if let Some(parsed) = parse_a2ui(trimmed) {
            return Some(RichBlock::A2ui(parsed));
        }
    }
    let val: Value = serde_json::from_str(&clean_relaxed_json(trimmed)).ok()?;
    if val.get("blocks").and_then(|v| v.as_array()).is_some() {
        return Some(RichBlock::AdaptiveResult(val));
    }
    if val.get("messages").and_then(|v| v.as_array()).is_some_and(|m| m.iter().any(|x| x.get("subject").is_some())) {
        if let Some(b) = parse_email_digest(trimmed) {
            return Some(b);
        }
    }
    if val.get("highlights").is_some() && val.get("summary").is_some() {
        if let Some(b) = parse_brief(trimmed) {
            return Some(b);
        }
    }
    if val.get("labels").is_some() && val.get("series").is_some() {
        if let Some(b) = parse_chart(trimmed) {
            return Some(b);
        }
    }
    None
}

fn parse_csv_table(raw: &str) -> Option<(Vec<String>, Vec<Vec<String>>)> {
    let lines: Vec<&str> = raw.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    if lines.len() < 2 {
        return None;
    }
    let split = |l: &str| -> Vec<String> { l.split(',').map(|c| c.trim().trim_matches('"').to_string()).collect() };
    let headers = split(lines[0]);
    if headers.is_empty() {
        return None;
    }
    let rows: Vec<Vec<String>> = lines[1..]
        .iter()
        .map(|l| {
            let mut r = split(l);
            r.resize(headers.len(), String::new());
            r
        })
        .collect();
    Some((headers, rows))
}

fn parse_diagram_preview(kind: &str, raw: &str) -> RichBlock {
    let lines: Vec<String> = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("%%"))
        .take(8)
        .map(|l| l.replace("-->", " → ").replace("->", " → "))
        .collect();
    let title = if kind == "mermaid" {
        "Flow Diagram Preview".into()
    } else {
        "Diagram Preview".into()
    };
    RichBlock::DiagramPreview {
        title,
        kind: kind.to_uppercase(),
        summary_lines: lines,
        raw: raw.to_string(),
    }
}

fn json_val_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => if *b { "Yes".into() } else { "No".into() },
        Value::Null => "—".into(),
        Value::Array(a) => format!("{} item(s)", a.len()),
        Value::Object(o) => format!("{} field(s)", o.len()),
    }
}

fn parse_email_digest(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let obj = val.as_object()?;
    let arr = obj.get("messages")?.as_array()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("Email Digest").to_string();
    let summary = obj.get("summary").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let truncated = obj.get("truncated").and_then(|v| v.as_bool()).unwrap_or(false);
    let mut messages = Vec::new();
    for m in arr {
        let Some(mo) = m.as_object() else { continue };
        let subject = mo.get("subject").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if subject.is_empty() {
            continue;
        }
        messages.push(EmailPreviewItem {
            sender: mo.get("sender").or_else(|| mo.get("from")).and_then(|v| v.as_str()).unwrap_or("Unknown sender").to_string(),
            subject,
            summary: mo.get("summary").or_else(|| mo.get("preview")).or_else(|| mo.get("body")).and_then(|v| v.as_str()).unwrap_or("").to_string(),
            date: mo.get("date").and_then(|v| v.as_str()).map(String::from),
            unread: mo.get("unread").and_then(|v| v.as_bool()).unwrap_or(false),
            label: mo.get("label").and_then(|v| v.as_str()).map(String::from),
            next_step: mo.get("nextStep").and_then(|v| v.as_str()).map(String::from),
            url: mo.get("url").and_then(|v| v.as_str()).filter(|s| s.starts_with("http")).map(String::from),
        });
    }
    (!messages.is_empty() || !summary.is_empty()).then_some(RichBlock::EmailDigest { title, summary, messages, truncated })
}

fn parse_brief(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let obj = val.as_object()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("At a glance").to_string();
    let summary = obj.get("summary").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let next_step = obj.get("nextStep").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(String::from);
    let mut highlights = Vec::new();
    if let Some(arr) = obj.get("highlights").and_then(|v| v.as_array()) {
        for h in arr {
            match h {
                Value::String(s) if !s.trim().is_empty() => highlights.push((None, s.trim().to_string())),
                Value::Object(ho) => {
                    let lbl = ho.get("label").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(String::from);
                    let txt = ho.get("text").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                    if !txt.is_empty() {
                        highlights.push((lbl, txt));
                    }
                }
                _ => {}
            }
        }
    }
    (!summary.is_empty() || !highlights.is_empty() || next_step.is_some()).then_some(RichBlock::Brief { title, summary, highlights, next_step })
}

fn parse_tasks(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let obj = val.as_object()?;
    let arr = obj.get("items")?.as_array()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("Checklist").to_string();
    let summary = obj.get("summary").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let mut items = Vec::new();
    for it in arr {
        match it {
            Value::String(s) if !s.trim().is_empty() => items.push(TaskPreviewItem {
                text: s.trim().to_string(),
                status: "pending".into(),
                due: None,
                detail: None,
            }),
            Value::Object(io) => {
                let text = io.get("text").or_else(|| io.get("title")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                if text.is_empty() {
                    continue;
                }
                let status = io.get("status").and_then(|v| v.as_str()).unwrap_or("pending").to_ascii_lowercase();
                items.push(TaskPreviewItem {
                    text,
                    status,
                    due: io.get("due").and_then(|v| v.as_str()).map(String::from),
                    detail: io.get("detail").and_then(|v| v.as_str()).map(String::from),
                });
            }
            _ => {}
        }
    }
    (!items.is_empty()).then_some(RichBlock::Tasks { title, summary, items })
}

fn parse_image_block(raw: &str) -> Option<RichBlock> {
    if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(raw)) {
        if let Some(o) = val.as_object() {
            let url = o.get("url").or_else(|| o.get("src")).or_else(|| o.get("href")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if !url.is_empty() {
                return Some(RichBlock::Image {
                    title: o.get("title").and_then(|v| v.as_str()).map(String::from),
                    url,
                    alt: o.get("alt").and_then(|v| v.as_str()).unwrap_or("Image").to_string(),
                    caption: o.get("caption").and_then(|v| v.as_str()).map(String::from),
                });
            }
        }
    }
    let u = raw.lines().next()?.trim();
    if u.starts_with("http://") || u.starts_with("https://") || u.starts_with("/api/") || u.starts_with("data:image/") {
        Some(RichBlock::Image { title: None, url: u.to_string(), alt: "Image".into(), caption: None })
    } else {
        None
    }
}

fn parse_gallery_block(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let (title, arr) = match &val {
        Value::Array(a) => (None, a.clone()),
        Value::Object(o) => (
            o.get("title").and_then(|v| v.as_str()).map(String::from),
            o.get("items").or_else(|| o.get("images")).and_then(|v| v.as_array())?.clone(),
        ),
        _ => return None,
    };
    let mut items = Vec::new();
    for g in arr {
        match g {
            Value::String(s) if !s.trim().is_empty() => items.push(ImagePreviewItem {
                url: s.trim().to_string(),
                alt: "Image".into(),
                caption: None,
            }),
            Value::Object(o) => {
                let url = o.get("url").or_else(|| o.get("src")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                if !url.is_empty() {
                    items.push(ImagePreviewItem {
                        url,
                        alt: o.get("alt").or_else(|| o.get("caption")).and_then(|v| v.as_str()).unwrap_or("Image").to_string(),
                        caption: o.get("caption").and_then(|v| v.as_str()).map(String::from),
                    });
                }
            }
            _ => {}
        }
    }
    (!items.is_empty()).then_some(RichBlock::Gallery { title, items })
}

pub fn format_bytes_short(bytes: u64) -> String {
    if bytes >= 1_048_576 {
        format!("{:.1} MB", bytes as f64 / 1_048_576.0)
    } else if bytes >= 1024 {
        format!("{} KB", (bytes / 1024).max(1))
    } else if bytes > 0 {
        format!("{bytes} B")
    } else {
        String::new()
    }
}

fn parse_docs_block(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let (title, arr) = match &val {
        Value::Array(a) => (None, a.clone()),
        Value::Object(o) => (
            o.get("title").and_then(|v| v.as_str()).map(String::from),
            o.get("items").or_else(|| o.get("files")).or_else(|| o.get("docs")).and_then(|v| v.as_array())?.clone(),
        ),
        _ => return None,
    };
    let mut items = Vec::new();
    for d in arr {
        let Some(o) = d.as_object() else { continue };
        let url = o.get("url").or_else(|| o.get("path")).or_else(|| o.get("href")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        let name = o.get("name").or_else(|| o.get("filename")).or_else(|| o.get("title")).and_then(|v| v.as_str()).unwrap_or("Document").to_string();
        let mime = o.get("mime").or_else(|| o.get("type")).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let size_label = match o.get("size") {
            Some(Value::Number(n)) => n.as_u64().map(format_bytes_short).filter(|s| !s.is_empty()),
            Some(Value::String(s)) if !s.trim().is_empty() => Some(s.trim().to_string()),
            _ => None,
        };
        if !url.is_empty() || !name.is_empty() {
            items.push(DocPreviewItem { name, url, mime, size_label });
        }
    }
    (!items.is_empty()).then_some(RichBlock::Docs { title, items })
}

fn extract_host_short(url: &str) -> Option<String> {
    let without_scheme = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://"))?;
    let host = without_scheme.split('/').next()?.split('?').next()?.trim_start_matches("www.");
    (!host.is_empty()).then(|| host.to_string())
}

fn parse_links_block(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let (title, arr) = match &val {
        Value::Array(a) => (None, a.clone()),
        Value::Object(o) => (
            o.get("title").and_then(|v| v.as_str()).map(String::from),
            o.get("items").or_else(|| o.get("links")).and_then(|v| v.as_array())?.clone(),
        ),
        _ => return None,
    };
    let mut items = Vec::new();
    for l in arr {
        let Some(o) = l.as_object() else { continue };
        let url = o.get("url").or_else(|| o.get("href")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if !url.starts_with("http://") && !url.starts_with("https://") {
            continue;
        }
        let title = o.get("title").or_else(|| o.get("name")).and_then(|v| v.as_str()).unwrap_or(&url).to_string();
        let description = o.get("description").or_else(|| o.get("caption")).and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(String::from);
        let host = extract_host_short(&url);
        items.push(LinkPreviewItem { title, url, description, host });
    }
    (!items.is_empty()).then_some(RichBlock::Links { title, items })
}

fn strip_html_tags(html: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    let mut in_skip = false;
    let lower = html.to_ascii_lowercase();
    let chars: Vec<char> = html.chars().collect();
    let lchars: Vec<char> = lower.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if !in_tag && chars[i] == '<' {
            let rest: String = lchars[i..chars.len().min(i + 8)].iter().collect();
            if rest.starts_with("<script") || rest.starts_with("<style") {
                in_skip = true;
            } else if rest.starts_with("</script") || rest.starts_with("</style") {
                in_skip = false;
            }
            in_tag = true;
            i += 1;
            continue;
        }
        if in_tag {
            if chars[i] == '>' {
                in_tag = false;
                out.push(' ');
            }
            i += 1;
            continue;
        }
        if !in_skip {
            out.push(chars[i]);
        }
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_html_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let gt = lower[start..].find('>')?;
    let body_start = start + gt + 1;
    let end = lower[body_start..].find("</title>")?;
    let t = html[body_start..body_start + end].trim();
    (!t.is_empty()).then(|| t.to_string())
}

fn parse_web_preview(raw: &str, is_svg: bool) -> Option<RichBlock> {
    let mut title = None;
    let mut url = None;
    let mut html = None;

    if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(raw)) {
        if let Some(o) = val.as_object() {
            title = o.get("title").or_else(|| o.get("name")).and_then(|v| v.as_str()).map(String::from);
            url = o.get("url").or_else(|| o.get("src")).and_then(|v| v.as_str()).filter(|s| s.starts_with("http")).map(String::from);
            html = o.get("html").and_then(|v| v.as_str()).map(String::from);
        }
    } else if raw.starts_with("http://") || raw.starts_with("https://") {
        url = Some(raw.lines().next()?.trim().to_string());
    } else if raw.contains('<') {
        html = Some(raw.to_string());
    } else {
        return None;
    }

    let derived_title = title
        .or_else(|| html.as_deref().and_then(extract_html_title))
        .or_else(|| url.as_deref().and_then(extract_host_short))
        .unwrap_or_else(|| "Interactive Preview".into());
    let summary_text = if let Some(ref h) = html {
        let stripped = strip_html_tags(h);
        if stripped.chars().count() > 140 {
            format!("{}…", stripped.chars().take(138).collect::<String>())
        } else if stripped.is_empty() {
            "Interactive web preview ready to open.".into()
        } else {
            stripped
        }
    } else if let Some(ref u) = url {
        u.clone()
    } else {
        "Interactive web preview ready to open.".into()
    };
    Some(RichBlock::WebPreview { title: derived_title, url, html, summary_text, is_svg })
}

fn parse_media_block(kind: &str, raw: &str) -> Option<RichBlock> {
    if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(raw)) {
        if let Some(o) = val.as_object() {
            let url = o.get("url").or_else(|| o.get("src")).or_else(|| o.get("href")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if url.is_empty() {
                return None;
            }
            return Some(RichBlock::Media {
                kind: kind.to_string(),
                title: o.get("title").and_then(|v| v.as_str()).unwrap_or(if kind == "audio" { "Audio Clip" } else { "Video Preview" }).to_string(),
                url,
                caption: o.get("caption").and_then(|v| v.as_str()).map(String::from),
            });
        }
    }
    let u = raw.lines().next()?.trim();
    if u.starts_with("http://") || u.starts_with("https://") {
        Some(RichBlock::Media {
            kind: kind.to_string(),
            title: if kind == "audio" { "Audio Clip".into() } else { "Video Preview".into() },
            url: u.to_string(),
            caption: None,
        })
    } else {
        None
    }
}

fn parse_map_block(raw: &str) -> Option<RichBlock> {
    if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(raw)) {
        if let Some(o) = val.as_object() {
            let title = o.get("title").and_then(|v| v.as_str()).unwrap_or("Location").to_string();
            let query = o.get("q").or_else(|| o.get("query")).or_else(|| o.get("place")).and_then(|v| v.as_str()).map(String::from);
            let lat = o.get("lat").or_else(|| o.get("latitude")).and_then(|v| v.as_f64());
            let lon = o.get("lon").or_else(|| o.get("lng")).or_else(|| o.get("longitude")).and_then(|v| v.as_f64());
            let url = o.get("url").or_else(|| o.get("href")).and_then(|v| v.as_str()).map(String::from).or_else(|| {
                if let (Some(la), Some(lo)) = (lat, lon) {
                    Some(format!("https://www.openstreetmap.org/?mlat={la}&mlon={lo}#map=14/{la}/{lo}"))
                } else {
                    query.as_deref().map(|q| format!("https://www.openstreetmap.org/search?query={}", crate::api::pikpam::urlencoding_component(q)))
                }
            });
            let image_url = o.get("image").or_else(|| o.get("imageUrl")).and_then(|v| v.as_str()).map(String::from);
            let caption = o.get("caption").and_then(|v| v.as_str()).map(String::from);
            return Some(RichBlock::Map { title, query, lat, lon, url, image_url, caption });
        }
    }
    let q = raw.lines().next()?.trim();
    if q.is_empty() {
        return None;
    }
    Some(RichBlock::Map {
        title: q.to_string(),
        query: Some(q.to_string()),
        lat: None,
        lon: None,
        url: Some(format!("https://www.openstreetmap.org/search?query={}", crate::api::pikpam::urlencoding_component(q))),
        image_url: None,
        caption: None,
    })
}

fn parse_suggestions(raw: &str) -> Option<(String, Vec<SuggestionChip>)> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok().or_else(|| {
        // Fallback plain bullet list
        let lines: Vec<Value> = raw
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(|l| l.trim_start_matches(|c: char| c == '-' || c == '*' || c == '•' || c.is_ascii_digit() || c == '.' || c == ')' || c == ' '))
            .filter(|l| !l.is_empty())
            .take(6)
            .map(|l| json!(l))
            .collect();
        (!lines.is_empty()).then_some(Value::Array(lines))
    })?;
    let (title, arr, root_draft) = match &val {
        Value::Array(a) => (String::new(), a.clone(), false),
        Value::Object(o) => {
            let t = o.get("title").or_else(|| o.get("label")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let a = ["items", "suggestions", "choices", "options", "actions", "buttons", "replies", "prompts", "quickReplies", "quick_replies", "nextSteps", "next_steps"]
                .iter()
                .find_map(|k| o.get(*k).and_then(|v| v.as_array()))
                .cloned()?;
            let d = o.get("mode").and_then(|v| v.as_str()) == Some("draft") || o.get("stage").and_then(|v| v.as_bool()) == Some(true);
            (t, a, d)
        }
        _ => return None,
    };
    let mut items = Vec::new();
    for x in arr.iter().take(6) {
        match x {
            Value::String(s) if !s.trim().is_empty() => items.push(SuggestionChip {
                label: s.trim().to_string(),
                prompt: s.trim().to_string(),
                detail: None,
                draft: root_draft,
                recommended: false,
            }),
            Value::Object(o) => {
                let lbl = o.get("label").or_else(|| o.get("text")).or_else(|| o.get("title")).or_else(|| o.get("name")).and_then(|v| v.as_str()).unwrap_or("").trim();
                let prompt = o.get("prompt").or_else(|| o.get("text")).or_else(|| o.get("message")).or_else(|| o.get("label")).and_then(|v| v.as_str()).unwrap_or("").trim();
                let detail = o.get("detail").or_else(|| o.get("description")).or_else(|| o.get("subtitle")).and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(String::from);
                let draft = o.get("mode").and_then(|v| v.as_str()) == Some("draft") || o.get("stage").and_then(|v| v.as_bool()) == Some(true) || root_draft;
                let recommended = o.get("recommended").and_then(|v| v.as_bool()).unwrap_or(false);
                if !lbl.is_empty() && !prompt.is_empty() {
                    items.push(SuggestionChip {
                        label: lbl.to_string(),
                        prompt: prompt.to_string(),
                        detail,
                        draft,
                        recommended,
                    });
                }
            }
            _ => {}
        }
    }
    (!items.is_empty()).then_some((title, items))
}

fn parse_chart(raw: &str) -> Option<RichBlock> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let obj = val.as_object()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("Chart").to_string();
    let chart_type = obj.get("type").and_then(|v| v.as_str()).unwrap_or("bar").to_ascii_lowercase();

    // Format A: { type, labels: [...], series: [{ name, data: [...] }] }
    if let (Some(lbl_arr), Some(ser_arr)) = (obj.get("labels").and_then(|v| v.as_array()), obj.get("series").and_then(|v| v.as_array())) {
        let labels: Vec<String> = lbl_arr.iter().map(json_val_to_string).collect();
        let mut series = Vec::new();
        for s in ser_arr {
            if let Some(so) = s.as_object() {
                if let Some(d_arr) = so.get("data").and_then(|v| v.as_array()) {
                    let values: Vec<f64> = d_arr.iter().map(|v| v.as_f64().unwrap_or(0.0)).collect();
                    let name = so.get("name").and_then(|v| v.as_str()).unwrap_or("Series").to_string();
                    if !values.is_empty() {
                        series.push(ChartSeries { name, values });
                    }
                }
            }
        }
        if !labels.is_empty() && !series.is_empty() {
            return Some(RichBlock::Chart { title, chart_type, labels, series });
        }
    }

    // Format B: { title, data: [{ label, value }] }
    let arr = obj.get("data").or_else(|| obj.get("bars")).or_else(|| obj.get("series")).and_then(|v| v.as_array())?;
    let mut labels = Vec::new();
    let mut values = Vec::new();
    for item in arr {
        if let Some(o) = item.as_object() {
            let lbl = o.get("label").or_else(|| o.get("name")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let v = o.get("value").or_else(|| o.get("y")).and_then(|v| v.as_f64()).unwrap_or(0.0);
            if !lbl.is_empty() {
                labels.push(lbl);
                values.push(v);
            }
        }
    }
    (!labels.is_empty()).then_some(RichBlock::Chart {
        title,
        chart_type,
        labels,
        series: vec![ChartSeries { name: "Value".into(), values }],
    })
}

fn parse_table(raw: &str) -> Option<(Vec<String>, Vec<Vec<String>>)> {
    if let Ok(val) = serde_json::from_str::<Value>(&clean_relaxed_json(raw)) {
        if let Some(obj) = val.as_object() {
            let headers: Vec<String> = obj.get("headers").or_else(|| obj.get("columns")).and_then(|v| v.as_array())?
                .iter()
                .map(json_val_to_string)
                .collect();
            let rows: Vec<Vec<String>> = obj.get("rows").and_then(|v| v.as_array())?
                .iter()
                .filter_map(|r| r.as_array().map(|cells| cells.iter().map(json_val_to_string).collect()))
                .collect();
            if !headers.is_empty() {
                return Some((headers, rows));
            }
        }
    }
    let lines: Vec<&str> = raw.lines().filter(|l| !l.trim().is_empty()).collect();
    crate::ui::markdown::parse_pipe_table_lines(&lines)
}

fn parse_kpis(raw: &str) -> Option<Vec<(String, String, Option<String>)>> {
    let val: Value = serde_json::from_str(&clean_relaxed_json(raw)).ok()?;
    let arr = val.as_array().or_else(|| val.get("items").and_then(|v| v.as_array()))?;
    let mut items = Vec::new();
    for item in arr {
        if let Some(o) = item.as_object() {
            let lbl = o.get("label").or_else(|| o.get("title")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            let v = o.get("value").map(json_val_to_string).unwrap_or_default();
            let detail = o.get("detail").or_else(|| o.get("delta")).and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(String::from);
            if !lbl.is_empty() && !v.is_empty() {
                items.push((lbl, v, detail));
            }
        }
    }
    (!items.is_empty()).then_some(items)
}

// ---------------------------------------------------------------------------
// Neutral Dark Preview Renderers
// ---------------------------------------------------------------------------

pub fn show_rich_block(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    block: &RichBlock,
    msg_id: &str,
    block_idx: usize,
    max_w: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    time: f64,
    actions: &mut Vec<PreviewAction>,
) {
    let card_w = max_w.max(200.0);
    match block {
        RichBlock::Text(_) => {}
        RichBlock::Code { lang, content } => {
            let code_key = format!("code_{msg_id}_{block_idx}");
            let copied = runtime.copied_hint.as_ref().is_some_and(|(k, t)| k == &code_key && time - t < 1.8);
            egui::Frame::NONE
                .fill(BG_INPUT())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::same(12))
                .show(ui, |ui| {
                    ui.set_width((card_w - 24.0).max(160.0));
                    ui.horizontal(|ui| {
                        let lbl = if lang.is_empty() { "code" } else { lang.as_str() };
                        if let Some(lk) = detect_lang_from_fence(lang) {
                            let (ir, _) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::hover());
                            paint_lang_icon(ui.painter(), ir.center(), 13.5, lk);
                        }
                        ui.label(egui::RichText::new(lbl).font(mono_font(10.5)).color(TEXT_MUTED()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let (br, _) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::empty());
                            let resp = ui.interact(br, Id::new(("code_cp_blk", &code_key)), Sense::click());
                            if resp.hovered() {
                                ui.painter().rect_filled(br, CornerRadius::same(5), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if copied {
                                paint_check(ui.painter(), br.center(), 11.5, ACCENT_GREEN());
                            } else {
                                paint_copy(ui.painter(), br.center(), 11.5, if resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                            }
                            if resp.on_hover_text(if copied { "Copied" } else { "Copy code" }).clicked() {
                                ui.ctx().copy_text(content.clone());
                                runtime.copied_hint = Some((code_key, time));
                            }
                        });
                    });
                    ui.add_space(6.0);
                    ui.add(egui::Label::new(egui::RichText::new(content).font(mono_font(12.0)).color(TEXT_PRIMARY())).selectable(true).wrap());
                });
        }
        RichBlock::SnippetPreview { lang, line_count, preview_line, content } => {
            let key = format!("snip_{msg_id}_{block_idx}");
            let copied = runtime.copied_hint.as_ref().is_some_and(|(k, t)| k == &key && time - t < 1.8);
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    ui.set_width((card_w - 24.0).max(160.0));
                    ui.horizontal(|ui| {
                        if let Some(lk) = detect_lang_from_fence(lang) {
                            let lc = lk.brand_color();
                            let (br, _) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::hover());
                            ui.painter().rect_filled(br, CornerRadius::same(7), with_alpha(lc, 24));
                            ui.painter().rect_stroke(br, CornerRadius::same(7), Stroke::new(1.0, with_alpha(lc, 70)), StrokeKind::Inside);
                            paint_lang_icon(ui.painter(), br.center(), 16.0, lk);
                        }
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 2.0;
                            ui.label(
                                egui::RichText::new(format!("{lang} · {line_count} line{}", if *line_count == 1 { "" } else { "s" }))
                                    .font(medium_font(12.0))
                                    .color(TEXT_PRIMARY()),
                            );
                            if !preview_line.is_empty() {
                                ui.label(egui::RichText::new("Formatted snippet ready to open or copy").font(regular_font(10.5)).color(TEXT_MUTED()));
                            }
                        });
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Preview").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                actions.push(PreviewAction::OpenSnippetModal {
                                    title: format!("{lang} Snippet"),
                                    content: content.clone(),
                                });
                            }
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(if copied { "Copied" } else { "Copy" }).font(regular_font(11.0)).color(if copied { ACCENT_GREEN() } else { TEXT_SECONDARY() }))
                                        .fill(Color32::TRANSPARENT)
                                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                ui.ctx().copy_text(content.clone());
                                runtime.copied_hint = Some((key, time));
                            }
                        });
                    });
                });
        }
        RichBlock::PreparingPreview { label } => {
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 8))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        let pulse = ((time * 4.0).sin() as f32) * 0.5 + 0.5;
                        let (dr, _) = ui.allocate_exact_size(vec2(8.0, 14.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 3.0, with_alpha(TEXT_SECONDARY(), (90.0 + pulse * 140.0) as u8));
                        ui.label(egui::RichText::new(label).font(regular_font(11.5)).color(TEXT_MUTED()));
                        ui.ctx().request_repaint();
                    });
                });
        }
        RichBlock::A2ui(payload) => {
            if let Some(ev) = show_a2ui_surface(ui, runtime, payload, msg_id, card_w) {
                actions.push(PreviewAction::SendPrompt(ev));
            }
        }
        RichBlock::Suggestions { title, items } => {
            if let Some((prompt, draft)) = show_suggestion_chips_ext(ui, title, items) {
                if draft {
                    actions.push(PreviewAction::StagePrompt(prompt));
                } else {
                    actions.push(PreviewAction::SendPrompt(prompt));
                }
            }
        }
        RichBlock::Table { title, headers, rows } => {
            let tkey = format!("tbl_{msg_id}_{block_idx}");
            show_table_block_interactive(ui, runtime, &tkey, title.as_deref(), headers, rows, card_w);
        }
        RichBlock::Chart { title, chart_type, labels, series } => {
            show_chart_block_ext(ui, title, chart_type, labels, series, card_w);
        }
        RichBlock::Kpis(items) => {
            show_kpi_block_ext(ui, items);
        }
        RichBlock::EmailDigest { title, summary, messages, truncated } => {
            show_email_digest_block(ui, runtime, msg_id, block_idx, title, summary, messages, *truncated, card_w, actions);
        }
        RichBlock::Brief { title, summary, highlights, next_step } => {
            show_brief_block(ui, title, summary, highlights, next_step.as_deref(), card_w);
        }
        RichBlock::Tasks { title, summary, items } => {
            show_tasks_block(ui, runtime, msg_id, block_idx, title, summary, items, card_w);
        }
        RichBlock::AdaptiveResult(val) => {
            show_adaptive_result_block(ui, runtime, msg_id, block_idx, val, card_w, image_textures, image_failed, actions);
        }
        RichBlock::Image { title, url, alt, caption } => {
            show_image_preview_card(ui, title.as_deref(), url, alt, caption.as_deref(), card_w, 320.0, image_textures, image_failed, actions);
        }
        RichBlock::Gallery { title, items } => {
            show_gallery_block(ui, title.as_deref(), items, card_w, image_textures, image_failed, actions);
        }
        RichBlock::Docs { title, items } => {
            show_docs_block(ui, title.as_deref(), items, card_w, actions);
        }
        RichBlock::Links { title, items } => {
            show_links_block(ui, title.as_deref(), items, card_w, actions);
        }
        RichBlock::WebPreview { title, url, html, summary_text, is_svg } => {
            show_web_preview_card(ui, title, url.as_deref(), html.as_deref(), summary_text, *is_svg, card_w, actions);
        }
        RichBlock::Media { kind, title, url, caption } => {
            show_media_preview_card(ui, kind, title, url, caption.as_deref(), card_w, actions);
        }
        RichBlock::Map { title, query, lat, lon, url, image_url, caption } => {
            show_map_preview_card(ui, title, query.as_deref(), *lat, *lon, url.as_deref(), image_url.as_deref(), caption.as_deref(), card_w, image_textures, image_failed, actions);
        }
        RichBlock::StructuredData { title, value } => {
            show_structured_data_card(ui, title.as_deref(), value, card_w);
        }
        RichBlock::DiagramPreview { title, kind, summary_lines, raw } => {
            show_diagram_preview_card(ui, runtime, msg_id, block_idx, title, kind, summary_lines, raw, card_w, time, actions);
        }
    }
}

pub fn show_chart_block_ext(
    ui: &mut egui::Ui,
    title: &str,
    chart_type: &str,
    labels: &[String],
    series: &[ChartSeries],
    max_w: f32,
) {
    let palette = [ACCENT_BLUE(), ACCENT_GREEN(), ACCENT_AMBER(), ACCENT_PURPLE(), Color32::from_rgb(0x4A, 0xA3, 0xC7)];
    let inner_w = (max_w - 24.0).max(160.0);

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(title).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(egui::RichText::new(chart_type.to_uppercase()).font(bold_font(9.5)).color(TEXT_FAINT()));
                });
            });
            ui.add_space(8.0);

            if chart_type == "pie" {
                let vals = &series[0].values;
                let total: f64 = vals.iter().copied().filter(|v| *v > 0.0).sum();
                if total > 0.0 {
                    // Horizontal stacked proportion bar + clean legend.
                    let (bar_r, _) = ui.allocate_exact_size(vec2(inner_w, 16.0), Sense::hover());
                    let mut x = bar_r.min.x;
                    for (i, v) in vals.iter().enumerate() {
                        if *v <= 0.0 {
                            continue;
                        }
                        let w = ((v / total) as f32 * bar_r.width()).max(2.0);
                        ui.painter().rect_filled(
                            Rect::from_min_size(pos2(x, bar_r.min.y), vec2(w.min(bar_r.max.x - x), bar_r.height())),
                            CornerRadius::same(3),
                            palette[i % palette.len()],
                        );
                        x += w;
                    }
                    ui.add_space(8.0);
                    ui.horizontal_wrapped(|ui| {
                        for (i, (lbl, v)) in labels.iter().zip(vals.iter()).enumerate() {
                            let pct = (v / total * 100.0).round() as i32;
                            ui.horizontal(|ui| {
                                let (dr, _) = ui.allocate_exact_size(vec2(8.0, 12.0), Sense::hover());
                                ui.painter().rect_filled(Rect::from_center_size(dr.center(), vec2(7.0, 7.0)), CornerRadius::same(2), palette[i % palette.len()]);
                                ui.label(egui::RichText::new(format!("{lbl} {pct}%")).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                            });
                        }
                    });
                }
            } else if chart_type == "line" {
                let max_v = series.iter().flat_map(|s| s.values.iter().copied()).fold(1.0_f64, f64::max);
                let min_v = series.iter().flat_map(|s| s.values.iter().copied()).fold(0.0_f64, f64::min).min(0.0);
                let span = (max_v - min_v).max(1.0);
                let (plot_r, _) = ui.allocate_exact_size(vec2(inner_w, 120.0), Sense::hover());
                // Subtle horizontal gridlines
                for g in 0..=3 {
                    let y = plot_r.min.y + plot_r.height() * (g as f32 / 3.0);
                    ui.painter().line_segment([pos2(plot_r.min.x, y), pos2(plot_r.max.x, y)], Stroke::new(1.0, BORDER_HAIRLINE()));
                }
                for (si, ser) in series.iter().enumerate() {
                    let col = palette[si % palette.len()];
                    let n = ser.values.len().max(1);
                    let pts: Vec<egui::Pos2> = ser
                        .values
                        .iter()
                        .enumerate()
                        .map(|(i, v)| {
                            let t = if n > 1 { i as f32 / (n - 1) as f32 } else { 0.5 };
                            let x = plot_r.min.x + 8.0 + t * (plot_r.width() - 16.0).max(1.0);
                            let y = plot_r.max.y - 8.0 - (((v - min_v) / span) as f32) * (plot_r.height() - 16.0);
                            pos2(x, y)
                        })
                        .collect();
                    for w in pts.windows(2) {
                        ui.painter().line_segment([w[0], w[1]], Stroke::new(2.0, col));
                    }
                    for p in pts {
                        ui.painter().circle_filled(p, 3.0, col);
                    }
                }
                ui.add_space(4.0);
                ui.horizontal(|ui| {
                    let step = (labels.len() / 6).max(1);
                    for (i, lbl) in labels.iter().enumerate() {
                        if i % step == 0 || i + 1 == labels.len() {
                            ui.label(egui::RichText::new(lbl).font(mono_font(9.5)).color(TEXT_FAINT()));
                        }
                    }
                });
            } else {
                // Clean bar chart (supports multi-series).
                let max_val = series.iter().flat_map(|s| s.values.iter().copied().map(f64::abs)).fold(1.0_f64, f64::max);
                for (i, lbl) in labels.iter().enumerate() {
                    let val_summary = series
                        .iter()
                        .filter_map(|s| s.values.get(i))
                        .map(|v| if v.fract().abs() < 0.01 { format!("{v:.0}") } else { format!("{v:.1}") })
                        .collect::<Vec<_>>()
                        .join(" / ");
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(lbl).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(egui::RichText::new(val_summary).font(mono_font(10.5)).color(TEXT_MUTED()));
                        });
                    });
                    for (si, ser) in series.iter().enumerate() {
                        let v = ser.values.get(i).copied().unwrap_or(0.0);
                        let (r, _) = ui.allocate_exact_size(vec2(inner_w, if series.len() > 1 { 6.0 } else { 8.0 }), Sense::hover());
                        ui.painter().rect_filled(r, CornerRadius::same(3), BG_ELEVATED());
                        let frac = (v.abs() / max_val).clamp(0.02, 1.0) as f32;
                        let col = if series.len() > 1 { palette[si % palette.len()] } else { palette[i % palette.len()] };
                        ui.painter().rect_filled(Rect::from_min_size(r.min, vec2(r.width() * frac, r.height())), CornerRadius::same(3), col);
                    }
                    ui.add_space(4.0);
                }
            }

            if series.len() > 1 {
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    for (si, ser) in series.iter().enumerate() {
                        ui.horizontal(|ui| {
                            let (dr, _) = ui.allocate_exact_size(vec2(8.0, 12.0), Sense::hover());
                            ui.painter().rect_filled(Rect::from_center_size(dr.center(), vec2(7.0, 7.0)), CornerRadius::same(2), palette[si % palette.len()]);
                            ui.label(egui::RichText::new(&ser.name).font(regular_font(10.5)).color(TEXT_MUTED()));
                        });
                    }
                });
            }
        });
}

#[allow(dead_code)]
pub fn show_chart_block(ui: &mut egui::Ui, title: &str, bars: &[(String, f64)], max_w: f32) {
    let labels: Vec<String> = bars.iter().map(|(l, _)| l.clone()).collect();
    let values: Vec<f64> = bars.iter().map(|(_, v)| *v).collect();
    show_chart_block_ext(ui, title, "bar", &labels, &[ChartSeries { name: "Value".into(), values }], max_w);
}

/// Compute proportional, wrap-friendly column widths so comparison tables fill
/// available space cleanly and never force horizontal scrolling when columns fit.
pub(crate) fn compute_table_column_widths(headers: &[String], rows: &[Vec<String>], avail_w: f32, col_gap: f32) -> (Vec<f32>, bool) {
    let ncols = headers
        .len()
        .max(rows.iter().map(|r| r.len()).max().unwrap_or(0));
    if ncols == 0 {
        return (Vec::new(), false);
    }
    let total_gap = col_gap * ncols.saturating_sub(1) as f32;
    let usable = (avail_w - total_gap).max(120.0);

    // Measure each column's typical & peak character length.
    let mut max_chars = vec![0usize; ncols];
    let mut sum_chars = vec![0usize; ncols];
    for (ci, h) in headers.iter().enumerate() {
        let len = h.trim().chars().count();
        max_chars[ci] = max_chars[ci].max(len);
        sum_chars[ci] += len;
    }
    for row in rows {
        for (ci, c) in row.iter().enumerate() {
            if ci >= ncols {
                break;
            }
            let len = c.trim().chars().count();
            max_chars[ci] = max_chars[ci].max(len);
            sum_chars[ci] += len;
        }
    }
    let row_count = (rows.len() + 1).max(1);

    // Assign compact natural width to short label/metric columns (e.g. "Type",
    // "Pricing") and give rich prose columns generous share of remaining space.
    let mut min_widths = vec![0.0_f32; ncols];
    let mut weights = vec![0.0_f32; ncols];
    let mut is_compact = vec![false; ncols];
    for ci in 0..ncols {
        let avg = (sum_chars[ci] as f32) / (row_count as f32);
        let peak = max_chars[ci] as f32;
        if peak <= 18.0 && ncols >= 2 {
            // Short label / numeric / key column: keep tight and readable without waste.
            let natural = (peak * 7.2 + 16.0).clamp(64.0, 148.0);
            min_widths[ci] = natural;
            weights[ci] = 0.0;
            is_compact[ci] = true;
        } else {
            min_widths[ci] = if ncols <= 3 { 140.0 } else if ncols <= 5 { 110.0 } else { 96.0 };
            weights[ci] = (avg.max(peak * 0.45)).clamp(12.0, 140.0);
        }
    }

    let min_sum: f32 = min_widths.iter().sum();
    if min_sum > usable {
        // Too many wide columns for this viewport — keep readable minimums and allow horizontal scroll.
        let mut out = Vec::with_capacity(ncols);
        for ci in 0..ncols {
            let w = if is_compact[ci] {
                min_widths[ci]
            } else {
                (min_widths[ci] + weights[ci].min(90.0) * 1.1).clamp(110.0, 260.0)
            };
            out.push(w);
        }
        return (out, true);
    }

    let extra = (usable - min_sum).max(0.0);
    let weight_sum: f32 = weights.iter().sum();
    let mut out = min_widths.clone();
    if weight_sum > 0.0 {
        for ci in 0..ncols {
            if weights[ci] > 0.0 {
                out[ci] += extra * (weights[ci] / weight_sum);
            }
        }
    } else {
        // Every column is short — distribute evenly across usable width.
        let per = extra / ncols as f32;
        for w in &mut out {
            *w += per;
        }
    }
    (out, false)
}

/// Build a wrapped LayoutJob for a table cell that cleanly renders inline
/// `` `code` `` and `**bold**` spans instead of showing raw markdown markers.
fn table_cell_layout_job(text: &str, font_size: f32, base_col: Color32, is_header_or_label: bool) -> egui::text::LayoutJob {
    let mut job = egui::text::LayoutJob::default();
    let base_font = if is_header_or_label { medium_font(font_size) } else { regular_font(font_size) };
    let bold_f = bold_font(font_size);
    let code_f = mono_font((font_size - 0.8).max(9.5));
    let mut rest = text.trim();

    while !rest.is_empty() {
        let next_code = rest.find('`');
        let next_bold = rest.find("**");
        let pick_code = match (next_code, next_bold) {
            (Some(c), Some(b)) => c <= b,
            (Some(_), None) => true,
            _ => false,
        };
        if pick_code {
            let idx = next_code.unwrap();
            if idx > 0 {
                job.append(&rest[..idx], 0.0, egui::TextFormat::simple(base_font.clone(), base_col));
            }
            let after = &rest[idx + 1..];
            if let Some(end) = after.find('`') {
                let code = &after[..end];
                if !code.is_empty() {
                    let mut fmt = egui::TextFormat::simple(code_f.clone(), TEXT_PRIMARY());
                    fmt.background = BG_ELEVATED();
                    job.append(&format!(" {code} "), 0.0, fmt);
                }
                rest = &after[end + 1..];
            } else {
                job.append("`", 0.0, egui::TextFormat::simple(base_font.clone(), base_col));
                rest = after;
            }
        } else if let Some(idx) = next_bold {
            if idx > 0 {
                job.append(&rest[..idx], 0.0, egui::TextFormat::simple(base_font.clone(), base_col));
            }
            let after = &rest[idx + 2..];
            if let Some(end) = after.find("**") {
                let btxt = &after[..end];
                if !btxt.is_empty() {
                    job.append(btxt, 0.0, egui::TextFormat::simple(bold_f.clone(), TEXT_PRIMARY()));
                }
                rest = &after[end + 2..];
            } else {
                job.append("**", 0.0, egui::TextFormat::simple(base_font.clone(), base_col));
                rest = after;
            }
        } else {
            job.append(rest, 0.0, egui::TextFormat::simple(base_font.clone(), base_col));
            break;
        }
    }
    job
}

#[allow(clippy::too_many_arguments)]
fn render_wrapped_table(
    ui: &mut egui::Ui,
    headers: &[String],
    rows: &[Vec<String>],
    max_w: f32,
    sort_state: Option<(usize, bool)>,
    mut on_sort: Option<&mut dyn FnMut(usize)>,
    scroll_salt: impl std::hash::Hash,
) {
    let col_gap = 14.0_f32;
    let pad_x = 8.0_f32;
    let inner_avail = (max_w - pad_x * 2.0).max(160.0);
    let (col_widths, needs_scroll) = compute_table_column_widths(headers, rows, inner_avail, col_gap);
    if col_widths.is_empty() {
        return;
    }
    let ncols = col_widths.len();
    let total_w: f32 = col_widths.iter().sum::<f32>() + col_gap * ncols.saturating_sub(1) as f32 + pad_x * 2.0;
    let first_col_is_label = headers.first().map(|h| h.trim().is_empty()).unwrap_or(false)
        || (ncols >= 2 && col_widths[0] <= 150.0);

    let mut draw_rows = |ui: &mut egui::Ui| {
        ui.set_min_width(total_w);
        ui.spacing_mut().item_spacing.y = 0.0;

        // Header row
        let has_any_header = headers.iter().any(|h| !h.trim().is_empty());
        if has_any_header {
            egui::Frame::NONE
                .inner_margin(egui::Margin::symmetric(pad_x as i8, 7))
                .show(ui, |ui| {
                    ui.horizontal_top(|ui| {
                        ui.spacing_mut().item_spacing.x = col_gap;
                        for (ci, &cw) in col_widths.iter().enumerate() {
                            let h = headers.get(ci).map(String::as_str).unwrap_or("");
                            let arrow = match sort_state {
                                Some((sc, true)) if sc == ci => " ↑",
                                Some((sc, false)) if sc == ci => " ↓",
                                _ => "",
                            };
                            ui.allocate_ui_with_layout(
                                vec2(cw, 0.0),
                                egui::Layout::top_down(egui::Align::Min),
                                |ui| {
                                    ui.set_width(cw);
                                    if h.trim().is_empty() {
                                        ui.add_space(1.0);
                                    } else if let Some(ref mut click_sort) = on_sort {
                                        let resp = ui
                                            .add(
                                                egui::Label::new(
                                                    egui::RichText::new(format!("{h}{arrow}"))
                                                        .font(bold_font(11.5))
                                                        .color(TEXT_PRIMARY()),
                                                )
                                                .wrap()
                                                .sense(Sense::click()),
                                            )
                                            .on_hover_cursor(CursorIcon::PointingHand)
                                            .on_hover_text("Click to sort");
                                        if resp.clicked() {
                                            click_sort(ci);
                                        }
                                    } else {
                                        ui.add(
                                            egui::Label::new(
                                                egui::RichText::new(h).font(bold_font(11.5)).color(TEXT_PRIMARY()),
                                            )
                                            .wrap(),
                                        );
                                    }
                                },
                            );
                        }
                    });
                });
            let sep_r = ui.available_rect_before_wrap();
            ui.painter().line_segment(
                [pos2(sep_r.min.x, sep_r.min.y), pos2(sep_r.min.x + total_w, sep_r.min.y)],
                Stroke::new(1.0, BORDER_SUBTLE()),
            );
        }

        // Body rows with subtle alternating stripe and full text wrapping
        let stripe_bg = if crate::theme::is_light_mode() {
            Color32::from_rgba_unmultiplied(0, 0, 0, 8)
        } else {
            Color32::from_rgba_unmultiplied(255, 255, 255, 7)
        };
        for (ri, row) in rows.iter().enumerate() {
            let row_bg = if ri % 2 == 1 { stripe_bg } else { Color32::TRANSPARENT };
            egui::Frame::NONE
                .fill(row_bg)
                .corner_radius(CornerRadius::same(6))
                .inner_margin(egui::Margin::symmetric(pad_x as i8, 7))
                .show(ui, |ui| {
                    ui.horizontal_top(|ui| {
                        ui.spacing_mut().item_spacing.x = col_gap;
                        for (ci, &cw) in col_widths.iter().enumerate() {
                            let cell = row.get(ci).map(String::as_str).unwrap_or("");
                            let is_label = ci == 0 && first_col_is_label;
                            let col = if is_label { TEXT_PRIMARY() } else { TEXT_SECONDARY() };
                            ui.allocate_ui_with_layout(
                                vec2(cw, 0.0),
                                egui::Layout::top_down(egui::Align::Min),
                                |ui| {
                                    ui.set_width(cw);
                                    let job = table_cell_layout_job(cell, 11.8, col, is_label);
                                    ui.add(egui::Label::new(job).wrap().selectable(true));
                                },
                            );
                        }
                    });
                });
        }
    };

    if needs_scroll {
        egui::ScrollArea::horizontal().id_salt(scroll_salt).show(ui, draw_rows);
    } else {
        draw_rows(ui);
    }
}

pub fn show_table_block_interactive(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    table_key: &str,
    title: Option<&str>,
    headers: &[String],
    rows: &[Vec<String>],
    max_w: f32,
) {
    let sort_state = runtime.table_sorts.get(table_key).copied();
    let mut sorted_rows: Vec<Vec<String>> = rows.to_vec();
    if let Some((col, asc)) = sort_state {
        sorted_rows.sort_by(|a, b| {
            let av = a.get(col).map(String::as_str).unwrap_or("");
            let bv = b.get(col).map(String::as_str).unwrap_or("");
            let num_a = av.replace([',', '%', '$', ' '], "").parse::<f64>();
            let num_b = bv.replace([',', '%', '$', ' '], "").parse::<f64>();
            let ord = match (num_a, num_b) {
                (Ok(x), Ok(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
                _ => av.to_ascii_lowercase().cmp(&bv.to_ascii_lowercase()),
            };
            if asc { ord } else { ord.reverse() }
        });
    }

    let mut clicked_col: Option<usize> = None;
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(11))
        .inner_margin(egui::Margin::same(10))
        .show(ui, |ui| {
            let inner_w = (max_w - 20.0).max(180.0);
            ui.set_width(inner_w);
            if let Some(t) = title {
                ui.label(egui::RichText::new(t).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                ui.add_space(6.0);
            }
            let mut on_sort = |ci: usize| {
                clicked_col = Some(ci);
            };
            render_wrapped_table(
                ui,
                headers,
                &sorted_rows,
                inner_w,
                sort_state,
                Some(&mut on_sort),
                ("tbl_h", table_key),
            );
        });

    if let Some(ci) = clicked_col {
        let next = match sort_state {
            Some((sc, true)) if sc == ci => (ci, false),
            _ => (ci, true),
        };
        runtime.table_sorts.insert(table_key.to_string(), next);
    }
}

pub fn show_table_block(ui: &mut egui::Ui, headers: &[String], rows: &[Vec<String>], max_w: f32) {
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(egui::Margin::same(10))
        .show(ui, |ui| {
            let inner_w = (max_w - 20.0).max(180.0);
            ui.set_width(inner_w);
            render_wrapped_table(ui, headers, rows, inner_w, None, None, ui.next_auto_id());
        });
}

pub fn show_kpi_block_ext(ui: &mut egui::Ui, items: &[(String, String, Option<String>)]) {
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(8.0, 8.0);
        for (lbl, val, detail) in items {
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                .corner_radius(CornerRadius::same(10))
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 2.0;
                        ui.label(egui::RichText::new(lbl).font(regular_font(10.5)).color(TEXT_MUTED()));
                        ui.add(egui::Label::new(egui::RichText::new(val).font(bold_font(16.5)).color(TEXT_PRIMARY())).selectable(true));
                        if let Some(d) = detail {
                            ui.label(egui::RichText::new(d).font(regular_font(10.5)).color(TEXT_SECONDARY()));
                        }
                    });
                });
        }
    });
}

#[allow(dead_code)]
pub fn show_kpi_block(ui: &mut egui::Ui, items: &[(String, String)]) {
    let ext: Vec<(String, String, Option<String>)> = items.iter().map(|(l, v)| (l.clone(), v.clone(), None)).collect();
    show_kpi_block_ext(ui, &ext);
}

fn show_suggestion_chips_ext(ui: &mut egui::Ui, title: &str, items: &[SuggestionChip]) -> Option<(String, bool)> {
    let mut picked = None;
    if !title.is_empty() {
        ui.label(egui::RichText::new(title).font(medium_font(11.0)).color(TEXT_MUTED()));
        ui.add_space(4.0);
    }
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
        for chip in items {
            let text = if let Some(d) = &chip.detail {
                format!("{} · {d}", chip.label)
            } else {
                chip.label.clone()
            };
            let btn = egui::Button::new(egui::RichText::new(text).font(regular_font(11.5)).color(TEXT_PRIMARY()))
                .fill(if chip.recommended { BG_ELEVATED() } else { BG_CARD() })
                .stroke(Stroke::new(1.0, if chip.recommended { BORDER_STRONG() } else { BORDER_SUBTLE() }))
                .corner_radius(CornerRadius::same(14));
            if ui.add(btn).clicked() {
                picked = Some((chip.prompt.clone(), chip.draft));
            }
        }
    });
    picked
}

#[allow(clippy::too_many_arguments)]
fn show_email_digest_block(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    msg_id: &str,
    block_idx: usize,
    title: &str,
    summary: &str,
    messages: &[EmailPreviewItem],
    truncated: bool,
    max_w: f32,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(title).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(egui::RichText::new(format!("{} email{}", messages.len(), if messages.len() == 1 { "" } else { "s" })).font(regular_font(10.5)).color(TEXT_FAINT()));
                });
            });
            if !summary.is_empty() {
                ui.add_space(4.0);
                ui.add(egui::Label::new(egui::RichText::new(summary).font(regular_font(12.0)).color(TEXT_SECONDARY())).selectable(true).wrap());
            }
            ui.add_space(8.0);
            for (ei, m) in messages.iter().enumerate() {
                let ekey = format!("em_{msg_id}_{block_idx}_{ei}");
                let expanded = runtime.expanded_items.contains(&ekey);
                egui::Frame::NONE
                    .fill(if expanded { BG_ELEVATED() } else { BG_INPUT() })
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(10, 8))
                    .show(ui, |ui| {
                        ui.set_width((inner_w - 20.0).max(140.0));
                        let head = ui.horizontal(|ui| {
                            if m.unread {
                                let (dr, _) = ui.allocate_exact_size(vec2(7.0, 12.0), Sense::hover());
                                ui.painter().circle_filled(dr.center(), 2.8, ACCENT_BLUE());
                            }
                            ui.label(egui::RichText::new(&m.subject).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if let Some(d) = &m.date {
                                    ui.label(egui::RichText::new(d).font(regular_font(10.0)).color(TEXT_FAINT()));
                                }
                                ui.label(egui::RichText::new(if expanded { "−" } else { "+" }).font(medium_font(12.0)).color(TEXT_MUTED()));
                            });
                        }).response.interact(Sense::click());
                        if head.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if head.clicked() {
                            if expanded {
                                runtime.expanded_items.remove(&ekey);
                            } else {
                                runtime.expanded_items.insert(ekey);
                            }
                        }
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(&m.sender).font(regular_font(10.5)).color(TEXT_MUTED()));
                            if let Some(lbl) = m.label.as_deref().filter(|s| !s.trim().is_empty()) {
                                ui.label(egui::RichText::new(format!("· {lbl}")).font(regular_font(10.0)).color(TEXT_FAINT()));
                            }
                        });
                        if !m.summary.is_empty() && (expanded || m.summary.chars().count() < 120) {
                            ui.add_space(3.0);
                            ui.add(egui::Label::new(egui::RichText::new(&m.summary).font(regular_font(11.5)).color(TEXT_SECONDARY())).selectable(true).wrap());
                        }
                        if expanded {
                            if let Some(ns) = &m.next_step {
                                ui.add_space(4.0);
                                ui.label(egui::RichText::new(format!("Next step: {ns}")).font(medium_font(11.0)).color(TEXT_PRIMARY()));
                            }
                            if let Some(u) = &m.url {
                                if ui.add(egui::Button::new(egui::RichText::new("Open email ↗").font(medium_font(11.0)).color(ACCENT_BLUE())).frame(false)).clicked() {
                                    actions.push(PreviewAction::OpenUrl(u.clone()));
                                }
                            }
                        }
                    });
                ui.add_space(4.0);
            }
            if truncated {
                ui.label(egui::RichText::new("Showing a selection of returned emails.").font(regular_font(10.5)).color(TEXT_FAINT()));
            }
        });
}

fn show_brief_block(
    ui: &mut egui::Ui,
    title: &str,
    summary: &str,
    highlights: &[(Option<String>, String)],
    next_step: Option<&str>,
    max_w: f32,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.label(egui::RichText::new(title).font(bold_font(13.0)).color(TEXT_PRIMARY()));
            if !summary.is_empty() {
                ui.add_space(4.0);
                ui.add(egui::Label::new(egui::RichText::new(summary).font(regular_font(12.2)).color(TEXT_SECONDARY())).selectable(true).wrap());
            }
            if !highlights.is_empty() {
                ui.add_space(8.0);
                for (i, (lbl, txt)) in highlights.iter().enumerate() {
                    ui.horizontal_top(|ui| {
                        ui.label(egui::RichText::new(format!("{:02}", i + 1)).font(mono_font(10.0)).color(TEXT_FAINT()));
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 1.0;
                            if let Some(l) = lbl {
                                ui.label(egui::RichText::new(l).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                            }
                            ui.add(egui::Label::new(egui::RichText::new(txt).font(regular_font(11.8)).color(TEXT_SECONDARY())).selectable(true).wrap());
                        });
                    });
                    ui.add_space(4.0);
                }
            }
            if let Some(ns) = next_step {
                ui.add_space(6.0);
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::symmetric(10, 7))
                    .show(ui, |ui| {
                        ui.set_width((inner_w - 20.0).max(120.0));
                        ui.label(egui::RichText::new("NEXT STEP").font(bold_font(9.0)).color(TEXT_FAINT()));
                        ui.add(egui::Label::new(egui::RichText::new(ns).font(regular_font(11.8)).color(TEXT_PRIMARY())).selectable(true).wrap());
                    });
            }
        });
}

#[allow(clippy::too_many_arguments)]
fn show_tasks_block(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    msg_id: &str,
    block_idx: usize,
    title: &str,
    summary: &str,
    items: &[TaskPreviewItem],
    max_w: f32,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    let done = items.iter().filter(|t| t.status == "done").count();
    let total = items.len().max(1);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(title).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(egui::RichText::new(format!("{done}/{total}")).font(mono_font(10.5)).color(TEXT_MUTED()));
                });
            });
            if !summary.is_empty() {
                ui.add_space(3.0);
                ui.add(egui::Label::new(egui::RichText::new(summary).font(regular_font(11.8)).color(TEXT_SECONDARY())).selectable(true).wrap());
            }
            ui.add_space(6.0);
            let (pr, _) = ui.allocate_exact_size(vec2(inner_w, 4.0), Sense::hover());
            ui.painter().rect_filled(pr, CornerRadius::same(2), BG_ELEVATED());
            let frac = (done as f32 / total as f32).clamp(0.0, 1.0);
            if frac > 0.0 {
                ui.painter().rect_filled(Rect::from_min_size(pr.min, vec2(pr.width() * frac, pr.height())), CornerRadius::same(2), ACCENT_GREEN());
            }
            ui.add_space(8.0);
            for (ti, t) in items.iter().enumerate() {
                let (dot_col, marker) = match t.status.as_str() {
                    "done" => (ACCENT_GREEN(), "✓"),
                    "in_progress" => (ACCENT_BLUE(), "•"),
                    _ => (TEXT_FAINT(), "○"),
                };
                ui.horizontal_top(|ui| {
                    ui.label(egui::RichText::new(marker).font(bold_font(12.0)).color(dot_col));
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 1.0;
                        let col = if t.status == "done" { TEXT_MUTED() } else { TEXT_PRIMARY() };
                        ui.add(egui::Label::new(egui::RichText::new(&t.text).font(regular_font(12.0)).color(col)).selectable(true).wrap());
                        if let Some(due) = &t.due {
                            ui.label(egui::RichText::new(format!("Due {due}")).font(regular_font(10.0)).color(TEXT_FAINT()));
                        }
                        if let Some(det) = &t.detail {
                            let tkey = format!("tsk_{msg_id}_{block_idx}_{ti}");
                            let exp = runtime.expanded_items.contains(&tkey);
                            if ui.add(egui::Button::new(egui::RichText::new(if exp { "Hide details" } else { "Details" }).font(regular_font(10.5)).color(TEXT_MUTED())).frame(false)).clicked() {
                                if exp {
                                    runtime.expanded_items.remove(&tkey);
                                } else {
                                    runtime.expanded_items.insert(tkey);
                                }
                            }
                            if exp {
                                ui.add(egui::Label::new(egui::RichText::new(det).font(regular_font(11.0)).color(TEXT_SECONDARY())).selectable(true).wrap());
                            }
                        }
                    });
                });
                ui.add_space(3.0);
            }
        });
}

#[allow(clippy::too_many_arguments)]
fn show_adaptive_result_block(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    msg_id: &str,
    block_idx: usize,
    val: &Value,
    max_w: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("At a glance");
    let summary = val.get("summary").and_then(|v| v.as_str()).unwrap_or("");

    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.label(egui::RichText::new(title).font(bold_font(13.5)).color(TEXT_PRIMARY()));
            if !summary.is_empty() {
                ui.add_space(3.0);
                ui.add(egui::Label::new(egui::RichText::new(summary).font(regular_font(12.0)).color(TEXT_SECONDARY())).selectable(true).wrap());
            }
            ui.add_space(8.0);
            if let Some(blocks) = val.get("blocks").and_then(|v| v.as_array()) {
                for (bi, blk) in blocks.iter().enumerate() {
                    let btype = blk.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    if let Some(bt) = blk.get("title").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                        ui.label(egui::RichText::new(bt).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                        ui.add_space(3.0);
                    }
                    match btype {
                        "text" | "callout" | "quote" => {
                            if let Some(t) = blk.get("text").and_then(|v| v.as_str()) {
                                ui.add(egui::Label::new(egui::RichText::new(t).font(regular_font(12.0)).color(TEXT_SECONDARY())).selectable(true).wrap());
                            }
                        }
                        "metrics" => {
                            if let Some(arr) = blk.get("items").and_then(|v| v.as_array()) {
                                let kpis: Vec<(String, String, Option<String>)> = arr
                                    .iter()
                                    .filter_map(|m| {
                                        let l = m.get("label")?.as_str()?.to_string();
                                        let v = json_val_to_string(m.get("value")?);
                                        let d = m.get("detail").and_then(|x| x.as_str()).map(String::from);
                                        Some((l, v, d))
                                    })
                                    .collect();
                                show_kpi_block_ext(ui, &kpis);
                            }
                        }
                        "list" | "timeline" => {
                            if let Some(arr) = blk.get("items").and_then(|v| v.as_array()) {
                                for it in arr {
                                    let txt = match it {
                                        Value::String(s) => s.clone(),
                                        Value::Object(o) => o.get("text").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                        _ => String::new(),
                                    };
                                    if !txt.is_empty() {
                                        let time_prefix = it.get("time").and_then(|v| v.as_str()).map(|t| format!("{t} · ")).unwrap_or_default();
                                        ui.add(egui::Label::new(egui::RichText::new(format!("• {time_prefix}{txt}")).font(regular_font(11.8)).color(TEXT_SECONDARY())).selectable(true).wrap());
                                    }
                                }
                            }
                        }
                        "progress" => {
                            let v = blk.get("value").and_then(|x| x.as_f64()).unwrap_or(0.0);
                            let max = blk.get("max").and_then(|x| x.as_f64()).unwrap_or(100.0).max(1.0);
                            let lbl = blk.get("label").and_then(|x| x.as_str()).unwrap_or("Progress");
                            ui.label(egui::RichText::new(format!("{lbl}  {v:.0}/{max:.0}")).font(regular_font(11.0)).color(TEXT_MUTED()));
                            let (pr, _) = ui.allocate_exact_size(vec2(inner_w, 5.0), Sense::hover());
                            ui.painter().rect_filled(pr, CornerRadius::same(3), BG_ELEVATED());
                            let frac = (v / max).clamp(0.0, 1.0) as f32;
                            ui.painter().rect_filled(Rect::from_min_size(pr.min, vec2(pr.width() * frac, pr.height())), CornerRadius::same(3), ACCENT_BLUE());
                        }
                        "table" => {
                            if let Some((h, r)) = parse_table(&blk.to_string()) {
                                let tkey = format!("ad_tbl_{msg_id}_{block_idx}_{bi}");
                                show_table_block_interactive(ui, runtime, &tkey, None, &h, &r, inner_w);
                            }
                        }
                        "chart" => {
                            if let Some(RichBlock::Chart { title: ct, chart_type, labels, series }) = parse_chart(&blk.to_string()) {
                                show_chart_block_ext(ui, &ct, &chart_type, &labels, &series, inner_w);
                            }
                        }
                        "image" => {
                            if let Some(RichBlock::Image { url, alt, caption, .. }) = parse_image_block(&blk.to_string()) {
                                show_image_preview_card(ui, None, &url, &alt, caption.as_deref(), inner_w, 240.0, image_textures, image_failed, actions);
                            }
                        }
                        "section" => {
                            show_adaptive_result_block(ui, runtime, msg_id, block_idx * 10 + bi + 1, blk, inner_w, image_textures, image_failed, actions);
                        }
                        "links" => {
                            if let Some(RichBlock::Links { items, .. }) = parse_links_block(&blk.to_string()) {
                                show_links_block(ui, None, &items, inner_w, actions);
                            }
                        }
                        "files" => {
                            if let Some(RichBlock::Docs { items, .. }) = parse_docs_block(&blk.to_string()) {
                                show_docs_block(ui, None, &items, inner_w, actions);
                            }
                        }
                        _ => {}
                    }
                    ui.add_space(6.0);
                }
            }
            if let Some(acts) = val.get("actions").and_then(|v| v.as_array()) {
                ui.horizontal_wrapped(|ui| {
                    for a in acts.iter().take(6) {
                        let lbl = a.get("label").and_then(|v| v.as_str()).unwrap_or("").trim();
                        if lbl.is_empty() {
                            continue;
                        }
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new(lbl).font(medium_font(11.5)).color(TEXT_PRIMARY()))
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(14)),
                            )
                            .clicked()
                        {
                            if let Some(p) = a.get("prompt").and_then(|v| v.as_str()) {
                                actions.push(PreviewAction::StagePrompt(p.to_string()));
                            } else if let Some(u) = a.get("url").and_then(|v| v.as_str()) {
                                actions.push(PreviewAction::OpenUrl(u.to_string()));
                            }
                        }
                    }
                });
            }
        });
}

#[allow(clippy::too_many_arguments)]
pub fn show_image_preview_card(
    ui: &mut egui::Ui,
    title: Option<&str>,
    url: &str,
    alt: &str,
    caption: Option<&str>,
    max_w: f32,
    max_h: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 16.0).max(120.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(8))
        .show(ui, |ui| {
            ui.set_max_width(max_w);
            if let Some(t) = title {
                ui.label(egui::RichText::new(t).font(medium_font(11.5)).color(TEXT_PRIMARY()));
                ui.add_space(4.0);
            }
            if let Some((tex, sz)) = image_textures.get(url) {
                let iw = sz[0].max(1) as f32;
                let ih = sz[1].max(1) as f32;
                let scale = (inner_w / iw).min(max_h / ih).min(1.5);
                let draw_size = vec2((iw * scale).max(40.0), (ih * scale).max(32.0));
                let resp = ui.add(egui::Image::new((tex.id(), draw_size)).corner_radius(CornerRadius::same(8)).sense(Sense::click()));
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if resp.on_hover_text("Click to expand").clicked() {
                    actions.push(PreviewAction::OpenLightbox {
                        url: url.to_string(),
                        title: caption.or(title).unwrap_or(alt).to_string(),
                    });
                }
            } else if image_failed.contains(url) {
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new(format!("Image unavailable: {alt}")).font(regular_font(11.0)).color(TEXT_MUTED()));
                    if url.starts_with("http") && ui.link("Open").clicked() {
                        actions.push(PreviewAction::OpenUrl(url.to_string()));
                    }
                });
            } else {
                actions.push(PreviewAction::RequestImage(url.to_string()));
                let (sr, _) = ui.allocate_exact_size(vec2(inner_w.min(280.0), 80.0), Sense::hover());
                ui.painter().rect_filled(sr, CornerRadius::same(8), BG_ELEVATED());
                ui.painter().text(sr.center(), Align2::CENTER_CENTER, "Loading image…", regular_font(11.0), TEXT_MUTED());
            }
            if let Some(cap) = caption.filter(|s| !s.trim().is_empty()) {
                ui.add_space(4.0);
                ui.label(egui::RichText::new(cap).font(regular_font(11.0)).color(TEXT_MUTED()));
            }
        });
}

fn show_gallery_block(
    ui: &mut egui::Ui,
    title: Option<&str>,
    items: &[ImagePreviewItem],
    max_w: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    actions: &mut Vec<PreviewAction>,
) {
    if let Some(t) = title {
        ui.label(egui::RichText::new(t).font(bold_font(12.0)).color(TEXT_PRIMARY()));
        ui.add_space(4.0);
    }
    let tile_w = ((max_w - 16.0) / 3.0).clamp(110.0, 200.0);
    ui.horizontal_wrapped(|ui| {
        ui.spacing_mut().item_spacing = vec2(8.0, 8.0);
        for item in items {
            show_image_preview_card(ui, None, &item.url, &item.alt, item.caption.as_deref(), tile_w, 140.0, image_textures, image_failed, actions);
        }
    });
}

pub fn doc_badge_for_name(mime: &str, name: &str) -> (&'static str, Color32) {
    let m = mime.to_ascii_lowercase();
    let n = name.to_ascii_lowercase();
    if m.contains("pdf") || n.ends_with(".pdf") {
        ("PDF", ACCENT_RED())
    } else if m.contains("sheet") || n.ends_with(".xlsx") || n.ends_with(".xls") || n.ends_with(".csv") {
        ("XLS", ACCENT_GREEN())
    } else if m.contains("word") || n.ends_with(".docx") || n.ends_with(".doc") {
        ("DOC", ACCENT_BLUE())
    } else if m.contains("presentation") || n.ends_with(".pptx") || n.ends_with(".ppt") {
        ("PPT", ACCENT_AMBER())
    } else if m.contains("html") || n.ends_with(".html") || n.ends_with(".htm") {
        ("HTML", ACCENT_BLUE())
    } else if m.contains("image") || n.ends_with(".png") || n.ends_with(".jpg") || n.ends_with(".jpeg") || n.ends_with(".webp") || n.ends_with(".svg") {
        ("IMG", ACCENT_PURPLE())
    } else if m.contains("video") || n.ends_with(".mp4") || n.ends_with(".webm") || n.ends_with(".mov") || n.ends_with(".m4v") || n.ends_with(".ogv") {
        ("VID", ACCENT_PURPLE())
    } else if m.contains("audio") || n.ends_with(".mp3") || n.ends_with(".wav") || n.ends_with(".ogg") || n.ends_with(".m4a") || n.ends_with(".flac") {
        ("AUD", ACCENT_BLUE())
    } else if m.contains("zip") || n.ends_with(".zip") || n.ends_with(".tar") || n.ends_with(".gz") {
        ("ZIP", ACCENT_AMBER())
    } else if m.contains("markdown") || n.ends_with(".md") {
        ("MD", TEXT_SECONDARY())
    } else if let Some(lk) = detect_lang_from_path(name) {
        (lk.short_badge(), lk.brand_color())
    } else {
        ("FILE", TEXT_MUTED())
    }
}

fn show_docs_block(ui: &mut egui::Ui, title: Option<&str>, items: &[DocPreviewItem], max_w: f32, actions: &mut Vec<PreviewAction>) {
    if let Some(t) = title {
        ui.label(egui::RichText::new(t).font(bold_font(12.0)).color(TEXT_PRIMARY()));
        ui.add_space(4.0);
    }
    let inner_w = (max_w - 4.0).max(180.0);
    for d in items {
        let (badge, bcol) = doc_badge_for_name(&d.mime, &d.name);
        let lang_kind = detect_lang_from_path(&d.name);
        egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(10))
            .inner_margin(egui::Margin::symmetric(10, 8))
            .show(ui, |ui| {
                ui.set_width((inner_w - 20.0).max(140.0));
                ui.horizontal(|ui| {
                    let (br, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                    ui.painter().rect_filled(br, CornerRadius::same(7), with_alpha(bcol, 28));
                    ui.painter().rect_stroke(br, CornerRadius::same(7), Stroke::new(1.0, with_alpha(bcol, 70)), StrokeKind::Inside);
                    if let Some(lk) = lang_kind {
                        paint_lang_icon(ui.painter(), br.center(), 18.0, lk);
                    } else {
                        ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(9.5), bcol);
                    }
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 1.0;
                        ui.label(egui::RichText::new(&d.name).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                        let meta = d.size_label.clone().unwrap_or_else(|| d.mime.clone());
                        if !meta.is_empty() {
                            ui.label(egui::RichText::new(meta).font(regular_font(10.5)).color(TEXT_MUTED()));
                        }
                    });
                    if !d.url.is_empty() {
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let btn_label = if d.url.starts_with("/api/cowork/artifacts/")
                                || d.url.starts_with("file:///")
                                || (d.url.len() >= 3 && d.url.as_bytes()[1] == b':')
                            {
                                "Preview"
                            } else {
                                "Open"
                            };
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(btn_label).font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                        .fill(BG_ELEVATED())
                                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                actions.push(PreviewAction::OpenUrl(d.url.clone()));
                            }
                        });
                    }
                });
            });
        ui.add_space(4.0);
    }
}

fn show_links_block(ui: &mut egui::Ui, title: Option<&str>, items: &[LinkPreviewItem], max_w: f32, actions: &mut Vec<PreviewAction>) {
    if let Some(t) = title {
        ui.label(egui::RichText::new(t).font(bold_font(12.0)).color(TEXT_PRIMARY()));
        ui.add_space(4.0);
    }
    let inner_w = (max_w - 4.0).max(180.0);
    for l in items {
        let frame = egui::Frame::NONE
            .fill(BG_CARD())
            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
            .corner_radius(CornerRadius::same(10))
            .inner_margin(egui::Margin::symmetric(12, 9))
            .show(ui, |ui| {
                ui.set_width((inner_w - 24.0).max(140.0));
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 2.0;
                        ui.label(egui::RichText::new(&l.title).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                        if let Some(desc) = &l.description {
                            ui.label(egui::RichText::new(desc).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                        }
                        if let Some(host) = &l.host {
                            ui.label(egui::RichText::new(host).font(regular_font(10.0)).color(TEXT_FAINT()));
                        }
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (ir, _) = ui.allocate_exact_size(vec2(18.0, 18.0), Sense::hover());
                        paint_external_link(ui.painter(), ir.center(), 12.0, TEXT_MUTED());
                    });
                });
            });
        let resp = frame.response.interact(Sense::click());
        if resp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if resp.on_hover_text(&l.url).clicked() {
            actions.push(PreviewAction::OpenUrl(l.url.clone()));
        }
        ui.add_space(4.0);
    }
}

#[allow(clippy::too_many_arguments)]
fn show_web_preview_card(
    ui: &mut egui::Ui,
    title: &str,
    url: Option<&str>,
    html: Option<&str>,
    summary_text: &str,
    is_svg: bool,
    max_w: f32,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.spacing_mut().item_spacing.y = 2.0;
                    ui.label(egui::RichText::new(if is_svg { "SVG PREVIEW" } else { "LIVE PREVIEW" }).font(bold_font(9.0)).color(TEXT_FAINT()));
                    ui.label(egui::RichText::new(title).font(bold_font(12.8)).color(TEXT_PRIMARY()));
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Open Preview").font(medium_font(11.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        if let Some(u) = url {
                            actions.push(PreviewAction::OpenUrl(u.to_string()));
                        } else if let Some(h) = html {
                            actions.push(PreviewAction::OpenHtmlPreview {
                                title: title.to_string(),
                                html: h.to_string(),
                            });
                        }
                    }
                });
            });
            if !summary_text.is_empty() {
                ui.add_space(6.0);
                ui.add(egui::Label::new(egui::RichText::new(summary_text).font(regular_font(11.5)).color(TEXT_SECONDARY())).selectable(true).wrap());
            }
        });
}

fn show_media_preview_card(
    ui: &mut egui::Ui,
    kind: &str,
    title: &str,
    url: &str,
    caption: Option<&str>,
    max_w: f32,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    let cta = if kind == "audio" { "Play Audio" } else { "Watch in App" };
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new(kind.to_uppercase()).font(bold_font(9.0)).color(TEXT_FAINT()));
                    ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                    if let Some(c) = caption {
                        ui.label(egui::RichText::new(c).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                    }
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(cta).font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        actions.push(PreviewAction::OpenUrl(url.to_string()));
                    }
                });
            });
        });
}

#[allow(clippy::too_many_arguments)]
fn show_map_preview_card(
    ui: &mut egui::Ui,
    title: &str,
    query: Option<&str>,
    lat: Option<f64>,
    lon: Option<f64>,
    url: Option<&str>,
    image_url: Option<&str>,
    caption: Option<&str>,
    max_w: f32,
    image_textures: &HashMap<String, (TextureHandle, [usize; 2])>,
    image_failed: &HashSet<String>,
    actions: &mut Vec<PreviewAction>,
) {
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new("LOCATION").font(bold_font(9.0)).color(TEXT_FAINT()));
                    ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                    if let (Some(la), Some(lo)) = (lat, lon) {
                        ui.label(egui::RichText::new(format!("{la:.4}, {lo:.4}")).font(mono_font(10.5)).color(TEXT_MUTED()));
                    } else if let Some(q) = query {
                        ui.label(egui::RichText::new(q).font(regular_font(11.0)).color(TEXT_MUTED()));
                    }
                });
                if let Some(u) = url {
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new("Open Map").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(7)),
                            )
                            .clicked()
                        {
                            actions.push(PreviewAction::OpenUrl(u.to_string()));
                        }
                    });
                }
            });
            if let Some(img_u) = image_url {
                ui.add_space(6.0);
                show_image_preview_card(ui, None, img_u, title, caption, inner_w, 200.0, image_textures, image_failed, actions);
            } else if let Some(c) = caption {
                ui.add_space(4.0);
                ui.label(egui::RichText::new(c).font(regular_font(11.0)).color(TEXT_SECONDARY()));
            }
        });
}

fn show_structured_data_card(ui: &mut egui::Ui, title: Option<&str>, value: &Value, max_w: f32) {
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(11))
        .inner_margin(egui::Margin::same(11))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            if let Some(t) = title {
                ui.label(egui::RichText::new(t).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                ui.add_space(5.0);
            }
            match value {
                Value::Object(map) => {
                    egui::Grid::new(ui.next_auto_id()).striped(true).spacing(vec2(14.0, 5.0)).show(ui, |ui| {
                        for (k, v) in map.iter().take(24) {
                            ui.label(egui::RichText::new(k).font(medium_font(11.0)).color(TEXT_MUTED()));
                            ui.add(egui::Label::new(egui::RichText::new(json_val_to_string(v)).font(regular_font(11.5)).color(TEXT_PRIMARY())).selectable(true).wrap());
                            ui.end_row();
                        }
                    });
                }
                Value::Array(arr) => {
                    for (i, item) in arr.iter().take(20).enumerate() {
                        ui.add(egui::Label::new(egui::RichText::new(format!("{}. {}", i + 1, json_val_to_string(item))).font(regular_font(11.5)).color(TEXT_SECONDARY())).selectable(true).wrap());
                    }
                }
                other => {
                    ui.add(egui::Label::new(egui::RichText::new(json_val_to_string(other)).font(regular_font(12.0)).color(TEXT_PRIMARY())).selectable(true).wrap());
                }
            }
        });
}

#[allow(clippy::too_many_arguments)]
fn show_diagram_preview_card(
    ui: &mut egui::Ui,
    runtime: &mut A2uiRuntimeState,
    msg_id: &str,
    block_idx: usize,
    title: &str,
    kind: &str,
    summary_lines: &[String],
    raw: &str,
    max_w: f32,
    time: f64,
    actions: &mut Vec<PreviewAction>,
) {
    let key = format!("diag_{msg_id}_{block_idx}");
    let copied = runtime.copied_hint.as_ref().is_some_and(|(k, t)| k == &key && time - t < 1.8);
    let inner_w = (max_w - 24.0).max(180.0);
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(egui::Margin::same(12))
        .show(ui, |ui| {
            ui.set_width(inner_w);
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new(kind).font(bold_font(9.0)).color(TEXT_FAINT()));
                    ui.label(egui::RichText::new(title).font(medium_font(12.5)).color(TEXT_PRIMARY()));
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("View").font(medium_font(11.0)).color(TEXT_PRIMARY()))
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        actions.push(PreviewAction::OpenSnippetModal {
                            title: title.to_string(),
                            content: raw.to_string(),
                        });
                    }
                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new(if copied { "Copied" } else { "Copy" }).font(regular_font(11.0)).color(if copied { ACCENT_GREEN() } else { TEXT_SECONDARY() }))
                                .fill(Color32::TRANSPARENT)
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(7)),
                        )
                        .clicked()
                    {
                        ui.ctx().copy_text(raw.to_string());
                        runtime.copied_hint = Some((key, time));
                    }
                });
            });
            if !summary_lines.is_empty() {
                ui.add_space(6.0);
                for line in summary_lines {
                    ui.label(egui::RichText::new(line).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_v1_envelope_and_resolves_json_pointer_bindings() {
        let raw = r#"{
            "title": "Deploy Plan",
            "messages": [
                { "version": "1.0", "createSurface": { "surfaceId": "s1" } },
                { "version": "1.0", "updateDataModel": { "surfaceId": "s1", "path": "/", "value": { "env": "prod", "replicas": 3 } } },
                { "version": "1.0", "updateComponents": { "surfaceId": "s1", "components": [
                    { "id": "root", "component": "Column", "children": { "explicitList": ["t1", "b1"] } },
                    { "id": "t1", "component": "Text", "text": { "path": "/env" } },
                    { "id": "b1", "component": "Button", "variant": "primary", "label": "Deploy", "action": { "event": { "name": "deploy", "context": { "env": { "path": "/env" } } } } }
                ]}}
            ]
        }"#;
        let parsed = parse_a2ui(raw).unwrap();
        assert_eq!(parsed.title.as_deref(), Some("Deploy Plan"));
        assert_eq!(resolve_string(Some(&json!({ "path": "/env" })), &parsed.initial_data_model), "prod");
        let msg = format_action_message(parsed.title.as_deref(), "deploy", Some(json!({ "env": { "path": "/env" } }).as_object().unwrap()), &parsed.initial_data_model);
        assert_eq!(msg, "[Deploy Plan] deploy — env: prod");
    }

    #[test]
    fn compiles_shorthand_fields_and_options() {
        let raw_fields = r#"{
            "title": "Server Setup",
            "fields": [
                { "id": "region", "type": "select", "label": "Region", "options": ["EU", "US"], "default": "EU" },
                { "id": "ssl", "type": "toggle", "label": "Enable SSL", "default": true }
            ]
        }"#;
        let p = parse_a2ui(raw_fields).unwrap();
        assert_eq!(p.title.as_deref(), Some("Server Setup"));
        assert_eq!(p.components.len(), 5);
        assert_eq!(resolve_bool(Some(&json!({ "path": "/ssl" })), &p.initial_data_model), true);

        let raw_opts = r#"{ "question": "Pick stack", "options": ["Rust", "TypeScript"] }"#;
        let p2 = parse_a2ui(raw_opts).unwrap();
        assert!(p2.components.contains_key("f_0"));
    }

    #[test]
    fn cowork_mode_renders_every_preview_and_never_emits_raw_code() {
        let md = concat!(
            "Intro with ==highlight==\n",
            "```output brief\n{\"title\":\"Q4 Brief\",\"summary\":\"Strong growth\",\"highlights\":[{\"label\":\"ARR\",\"text\":\"+42%\"}],\"nextStep\":\"Hire 2 engineers\"}\n```\n",
            "```output tasks\n{\"title\":\"Launch\",\"items\":[{\"text\":\"Build\",\"status\":\"done\"},{\"text\":\"Ship\",\"status\":\"in_progress\"}]}\n```\n",
            "```output email\n{\"title\":\"Inbox\",\"messages\":[{\"sender\":\"Ana\",\"subject\":\"Budget\",\"summary\":\"Approved\"}]}\n```\n",
            "```output chart\n{\"type\":\"line\",\"title\":\"Revenue\",\"labels\":[\"Jan\",\"Feb\"],\"series\":[{\"name\":\"ARR\",\"data\":[10,18]}]}\n```\n",
            "```output links\n[{\"title\":\"Docs\",\"url\":\"https://pikpam.com/docs\"}]\n```\n",
            "```output docs\n[{\"name\":\"report.pdf\",\"url\":\"/api/cowork/artifacts/a1\",\"mime\":\"application/pdf\",\"size\":24576}]\n```\n",
            "```output preview\n<html><title>Landing Page</title><body><h1>Hello World</h1></body></html>\n```\n",
            "```output video\n{\"title\":\"Demo\",\"url\":\"https://youtu.be/dQw4w9WgXcQ\"}\n```\n",
            "```output map\n{\"title\":\"Berlin\",\"lat\":52.52,\"lon\":13.405}\n```\n",
            "```python\nprint('should not render raw')\n```\n",
            "```output chart\n{\"type\":\"bar\""
        );
        let blocks = parse_cowork_rich_blocks(md, true);
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Brief { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Tasks { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::EmailDigest { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Chart { chart_type, .. } if chart_type == "line")));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Links { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Docs { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::WebPreview { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Media { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Map { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::SnippetPreview { .. })));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::PreparingPreview { .. })));
        assert!(!blocks.iter().any(|b| matches!(b, RichBlock::Code { .. })), "Cowork mode must never emit raw RichBlock::Code");
    }

    #[test]
    fn coding_mode_keeps_code_blocks_and_extracts_a2ui() {
        let md = "Hello!\n```rust\nfn main() {}\n```\n```a2ui\n{\"options\":[\"Yes\",\"No\"]}\n```";
        let blocks = parse_coding_rich_blocks(md);
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::Code { lang, .. } if lang == "rust")));
        assert!(blocks.iter().any(|b| matches!(b, RichBlock::A2ui(_))));
    }

    #[test]
    fn output_form_with_sections_and_steps_compiles_to_interactive_a2ui_tabs() {
        let md = concat!(
            "Adjust anything below and I'll create it.\n",
            "```output form\n",
            r#"{"title":"Create Research Agent","submitLabel":"Create Scout","cancelLabel":"Discuss first","sections":[{"title":"Who","fields":[{"id":"name","type":"text","label":"Name","default":"Scout"},{"id":"focus","type":"multiselect","label":"Specialities","style":"chips","options":["Web research","Competitor analysis"],"default":["Web research"]}]},{"title":"Where & access","fields":[{"id":"routing","type":"select","label":"Workspace","style":"chips","options":["Private 1-on-1 chat","New dedicated group room"],"default":"Private 1-on-1 chat"},{"id":"perms","type":"select","label":"Permissions","style":"chips","options":["Read-only research","Can write files"],"default":"Read-only research"}]}]}"#,
            "\n```"
        );
        let blocks = parse_cowork_rich_blocks(md, false);
        assert!(
            !blocks.iter().any(|b| matches!(b, RichBlock::SnippetPreview { .. })),
            "output form with sections must render as A2UI form, not SnippetPreview"
        );
        let parsed = blocks
            .iter()
            .find_map(|b| match b {
                RichBlock::A2ui(p) => Some(p),
                _ => None,
            })
            .expect("expected A2UI form block");
        assert!(parsed.components.contains_key("steps_tabs"));
        assert!(parsed.components.contains_key("submit"));
        assert!(parsed.components.contains_key("cancel"));
        assert_eq!(parsed.initial_data_model.get("/name"), Some(&json!("Scout")));
        assert_eq!(
            parsed.initial_data_model.get("/focus"),
            Some(&json!(["Web research"]))
        );
    }

    #[test]
    fn comparison_table_wraps_without_horizontal_scroll_when_space_available() {
        let headers = vec![
            "".to_string(),
            "Agent Gitu — Pikpam".to_string(),
            "Hermes Agent — Nous Research".to_string(),
        ];
        let rows = vec![
            vec![
                "Type".to_string(),
                "Desktop AI assistant / coding teammate, plus AI employee roles on a hosted Ubuntu VPS".to_string(),
                "Free, open-source (MIT) self-improving agent harness".to_string(),
            ],
            vec![
                "Platforms".to_string(),
                "Windows, Linux (desktop); dedicated Ubuntu cloud VPS".to_string(),
                "macOS, Windows, Linux/WSL2, Docker; web, desktop, iOS/Android, CLI".to_string(),
            ],
            vec![
                "Pricing".to_string(),
                "Free account; prepaid credits/local or global payments".to_string(),
                "Free pay-as-you-go; Plus $20, Super $100, Ultra $200 /month".to_string(),
            ],
        ];
        let (widths, needs_scroll) = compute_table_column_widths(&headers, &rows, 860.0, 14.0);
        assert_eq!(widths.len(), 3);
        assert!(!needs_scroll, "3-column comparison table must fit cleanly without horizontal scroll");
        assert!(widths[0] < 150.0, "short label column should stay compact, got {}", widths[0]);
        assert!(widths[1] > 280.0 && widths[2] > 280.0, "comparison prose columns should share remaining width: {:?}", widths);
    }
}
