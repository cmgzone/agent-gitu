use crate::api::AppEvent;
use crate::models::TeamWidget;
use eframe::egui;
use serde_json::{json, Value};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use tokio::sync::mpsc;

/// Builds a self-contained HTML document for an interactive `kind="app"` widget,
/// injecting the `window.gitu` SDK bridged over native `window.ipc.postMessage`
/// so interactive HTML/CSS/JS widgets run directly inside the Pikpam desktop app
/// with full authenticated state, data source fetching, and agent action support.
pub fn build_native_widget_app_html(widget: &TeamWidget, is_light: bool) -> String {
    let html_raw = widget
        .data
        .get("html")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let css = widget.data.get("css").and_then(Value::as_str).unwrap_or("");
    let js = widget.data.get("js").and_then(Value::as_str).unwrap_or("");
    let state = widget.data.get("state").cloned().unwrap_or_else(|| json!({}));
    let sources = widget
        .data
        .get("sources")
        .cloned()
        .unwrap_or_else(|| json!([]));

    let config = json!({ "state": state, "sources": sources })
        .to_string()
        .replace('<', "\\u003c");
    let bg_hex = if is_light { "#FFFFFF" } else { "#141416" };
    let fg_hex = if is_light { "#111113" } else { "#F4F5F7" };
    let scheme = if is_light { "light" } else { "dark" };

    let sdk = format!(
        r#"<script>(function(){{
  var config={config},state=config.state||{{}},pending={{}},listeners=[],dataListeners=[],queries={{}},seq=0,loaded=false;
  function sendNative(msg){{
    if(window.ipc && typeof window.ipc.postMessage === 'function'){{
      window.ipc.postMessage(JSON.stringify(msg));
      return true;
    }}
    return false;
  }}
  function rpc(method,payload){{
    return new Promise(function(resolve,reject){{
      var id=String(++seq);
      var timer=setTimeout(function(){{delete pending[id];reject(new Error('Widget request timed out'));}},20000);
      pending[id]={{resolve:resolve,reject:reject,timer:timer}};
      if(!sendNative({{id:id,method:method,payload:payload||{{}}}})){{
        clearTimeout(timer);delete pending[id];
        if(method==='state') resolve(state);
        else reject(new Error('Native widget bridge unavailable'));
      }}
    }});
  }}
  window.__gituWidgetReply=function(id,result,error){{
    var p=pending[String(id)];
    if(!p)return;
    clearTimeout(p.timer);delete pending[String(id)];
    if(error)p.reject(new Error(String(error)));
    else p.resolve(result);
  }};
  window.__gituWidgetPushState=function(nextState){{
    if(nextState && JSON.stringify(state)!==JSON.stringify(nextState)) update(nextState);
  }};
  function snapshot(){{return JSON.parse(JSON.stringify(state||{{}}));}}
  function update(next){{state=next||{{}};listeners.forEach(function(fn){{try{{fn(snapshot());}}catch(_e){{}}}});return snapshot();}}
  var ready=rpc('state',{{}}).then(update).catch(function(){{return snapshot();}}),queue=ready;
  var api={{
    ready:ready,
    getState:snapshot,
    setState:function(patch){{
      queue=queue.catch(function(){{}}).then(function(){{return rpc('saveState',patch||{{}});}}).then(update);
      return queue;
    }},
    onState:function(fn){{
      listeners.push(fn);
      return function(){{listeners=listeners.filter(function(item){{return item!==fn;}});}};
    }},
    fetch:function(name,query){{
      if(query)queries[name]=query;
      return rpc('fetch',{{name:name,params:queries[name]||{{}}}});
    }},
    onData:function(fn){{
      dataListeners.push(fn);
      return function(){{dataListeners=dataListeners.filter(function(item){{return item!==fn;}});}};
    }},
    requestAgent:function(name,input){{
      return rpc('agent',{{name:name,input:input||{{}}}});
    }},
    resize:function(height){{
      return rpc('resize',{{height:height}});
    }}
  }};
  api.refresh=function(name){{
    return api.fetch(name).then(function(data){{
      dataListeners.forEach(function(fn){{try{{fn(name,data,null);}}catch(_e){{}}}});
      return data;
    }}).catch(function(error){{
      dataListeners.forEach(function(fn){{try{{fn(name,null,error);}}catch(_e){{}}}});
      throw error;
    }});
  }};
  Object.defineProperty(window,'gitu',{{value:api}});
  window.addEventListener('DOMContentLoaded',function(){{
    loaded=true;
    (config.sources||[]).forEach(function(source){{
      function refresh(){{if(!document.hidden)api.refresh(source.name).catch(function(){{}});}}
      refresh();
      setInterval(refresh,Math.max(5000,Number(source.refreshMs)||60000));
    }});
  }});
}})();</script>"#
    );

    let base = format!(
        r#"<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{{color-scheme:{scheme};background:{bg_hex};color:{fg_hex}}}body{{margin:0;padding:12px;font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;background:{bg_hex};color:{fg_hex}}}*{{box-sizing:border-box}}</style>{sdk}"#
    );

    let body_doc = if html_raw.is_empty() {
        format!(
            "<!doctype html><html><head>{base}</head><body><p style=\"opacity:0.7\">Empty widget app.</p></body></html>"
        )
    } else if let Some(idx) = html_raw.to_ascii_lowercase().find("<head") {
        if let Some(gt_rel) = html_raw[idx..].find('>') {
            let insert_at = idx + gt_rel + 1;
            format!("{}{base}{}", &html_raw[..insert_at], &html_raw[insert_at..])
        } else {
            format!("<!doctype html><html><head>{base}</head><body>{html_raw}</body></html>")
        }
    } else {
        format!("<!doctype html><html><head>{base}</head><body>{html_raw}</body></html>")
    };

    format!("{body_doc}<style>{css}</style><script>{js}</script>")
}

fn widget_html_signature(widget: &TeamWidget, is_light: bool) -> u64 {
    let mut h = DefaultHasher::new();
    widget.id.hash(&mut h);
    is_light.hash(&mut h);
    widget
        .data
        .get("html")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    widget
        .data
        .get("css")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    widget
        .data
        .get("js")
        .and_then(Value::as_str)
        .unwrap_or("")
        .hash(&mut h);
    h.finish()
}

#[cfg(target_os = "windows")]
pub struct EmbeddedWidgetWebView {
    widget_id: Option<String>,
    signature: u64,
    last_bounds: Option<egui::Rect>,
    visible: bool,
    webview: Option<wry::WebView>,
    pub last_error: Option<String>,
}

#[cfg(target_os = "windows")]
impl Default for EmbeddedWidgetWebView {
    fn default() -> Self {
        Self {
            widget_id: None,
            signature: 0,
            last_bounds: None,
            visible: false,
            webview: None,
            last_error: None,
        }
    }
}

#[cfg(target_os = "windows")]
impl EmbeddedWidgetWebView {
    pub fn hide(&mut self) {
        if let Some(wv) = &self.webview {
            if self.visible {
                let _ = wv.set_visible(false);
                self.visible = false;
            }
        }
    }

    pub fn close(&mut self) {
        self.hide();
        self.webview = None;
        self.widget_id = None;
        self.signature = 0;
        self.last_bounds = None;
        self.last_error = None;
    }

    pub fn is_active_for(&self, widget_id: &str) -> bool {
        self.webview.is_some() && self.widget_id.as_deref() == Some(widget_id)
    }

    pub fn sync(
        &mut self,
        frame: &eframe::Frame,
        ctx: &egui::Context,
        widget: &TeamWidget,
        rect: egui::Rect,
        is_light: bool,
        tx: mpsc::UnboundedSender<AppEvent>,
    ) {
        if rect.width() < 48.0 || rect.height() < 48.0 {
            self.hide();
            return;
        }
        let sig = widget_html_signature(widget, is_light);
        let needs_create = self.webview.is_none()
            || self.widget_id.as_deref() != Some(widget.id.as_str())
            || self.signature != sig;

        let bounds = wry::Rect {
            position: wry::dpi::LogicalPosition::new(rect.min.x as f64, rect.min.y as f64).into(),
            size: wry::dpi::LogicalSize::new(rect.width() as f64, rect.height() as f64).into(),
        };

        if needs_create {
            self.close();
            let html = build_native_widget_app_html(widget, is_light);
            let wid = widget.id.clone();
            let ctx_ipc = ctx.clone();
            let bg = if is_light {
                (255, 255, 255, 255)
            } else {
                (20, 20, 22, 255)
            };
            let builder = wry::WebViewBuilder::new()
                .with_bounds(bounds)
                .with_background_color(bg)
                .with_html(html)
                .with_ipc_handler(move |req| {
                    let body = req.body().as_str();
                    if let Ok(v) = serde_json::from_str::<Value>(body) {
                        let rpc_id = v
                            .get("id")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let method = v
                            .get("method")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string();
                        let payload = v.get("payload").cloned().unwrap_or_else(|| json!({}));
                        if !rpc_id.is_empty() && !method.is_empty() {
                            let _ = tx.send(AppEvent::WidgetIpcRequest {
                                widget_id: wid.clone(),
                                rpc_id,
                                method,
                                payload,
                            });
                            ctx_ipc.request_repaint();
                        }
                    }
                });
            match builder.build_as_child(frame) {
                Ok(wv) => {
                    let _ = wv.set_visible(true);
                    self.webview = Some(wv);
                    self.widget_id = Some(widget.id.clone());
                    self.signature = sig;
                    self.last_bounds = Some(rect);
                    self.visible = true;
                    self.last_error = None;
                }
                Err(err) => {
                    self.last_error = Some(format!("Embedded widget view unavailable: {err}"));
                }
            }
            return;
        }

        if let Some(wv) = &self.webview {
            let moved = self.last_bounds.is_none_or(|prev| {
                (prev.min.x - rect.min.x).abs() > 0.5
                    || (prev.min.y - rect.min.y).abs() > 0.5
                    || (prev.width() - rect.width()).abs() > 0.5
                    || (prev.height() - rect.height()).abs() > 0.5
            });
            if moved {
                let _ = wv.set_bounds(bounds);
                self.last_bounds = Some(rect);
            }
            if !self.visible {
                let _ = wv.set_visible(true);
                self.visible = true;
            }
        }
    }

    pub fn deliver_ipc_reply(&self, widget_id: &str, rpc_id: &str, result: &Result<Value, String>) {
        if self.widget_id.as_deref() != Some(widget_id) {
            return;
        }
        let Some(wv) = &self.webview else { return };
        let id_js = serde_json::to_string(rpc_id).unwrap_or_else(|_| "\"\"".into());
        let script = match result {
            Ok(val) => {
                let val_js = serde_json::to_string(val).unwrap_or_else(|_| "null".into());
                format!(
                    "window.__gituWidgetReply && window.__gituWidgetReply({id_js}, {val_js}, null);"
                )
            }
            Err(err) => {
                let err_js = serde_json::to_string(err).unwrap_or_else(|_| "\"error\"".into());
                format!(
                    "window.__gituWidgetReply && window.__gituWidgetReply({id_js}, null, {err_js});"
                )
            }
        };
        let _ = wv.evaluate_script(&script);
    }

    pub fn push_state(&self, widget_id: &str, state: &Value) {
        if self.widget_id.as_deref() != Some(widget_id) {
            return;
        }
        let Some(wv) = &self.webview else { return };
        let state_js = serde_json::to_string(state).unwrap_or_else(|_| "{}".into());
        let _ = wv.evaluate_script(&format!(
            "window.__gituWidgetPushState && window.__gituWidgetPushState({state_js});"
        ));
    }
}

#[cfg(not(target_os = "windows"))]
#[derive(Default)]
pub struct EmbeddedWidgetWebView {
    pub last_error: Option<String>,
}

#[cfg(not(target_os = "windows"))]
impl EmbeddedWidgetWebView {
    pub fn hide(&mut self) {}
    pub fn close(&mut self) {
        self.last_error = None;
    }
    pub fn is_active_for(&self, _widget_id: &str) -> bool {
        false
    }
    pub fn sync(
        &mut self,
        _frame: &eframe::Frame,
        _ctx: &egui::Context,
        _widget: &TeamWidget,
        _rect: egui::Rect,
        _is_light: bool,
        _tx: mpsc::UnboundedSender<AppEvent>,
    ) {
        self.last_error = Some("Interactive HTML widget rendering is available on Windows WebView2.".into());
    }
    pub fn deliver_ipc_reply(&self, _widget_id: &str, _rpc_id: &str, _result: &Result<Value, String>) {}
    pub fn push_state(&self, _widget_id: &str, _state: &Value) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_native_widget_html_with_ipc_sdk_and_user_code() {
        let widget = TeamWidget {
            id: "cw-test-1".into(),
            title: "Counter".into(),
            kind: "app".into(),
            data: json!({
                "html": "<div id=\"c\">0</div>",
                "css": "#c { font-size: 24px; }",
                "js": "gitu.ready.then(s => document.getElementById('c').textContent = s.n || 0);",
                "state": { "n": 42 },
                "sources": []
            }),
            ..Default::default()
        };
        let doc = build_native_widget_app_html(&widget, false);
        assert!(doc.contains("window.ipc.postMessage"));
        assert!(doc.contains("__gituWidgetReply"));
        assert!(doc.contains("<div id=\"c\">0</div>"));
        assert!(doc.contains("#c { font-size: 24px; }"));
        assert!(doc.contains("\"n\":42"));
    }
}
