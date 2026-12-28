use crate::models::{
    PikpamAccountState, PikpamClaimResponse, PikpamCloudPlan, PikpamCredits, PikpamCreditsResponse,
    PikpamFreeClaimResponse, PikpamInstanceAccessResponse, PikpamInstancesResponse,
    PikpamLoginResponse, PikpamMobileLinks, PikpamOffersResponse, PikpamOrderResponse,
    PikpamPlansResponse, PikpamUser,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use reqwest::Client;
use serde_json::{json, Value};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

pub const DEFAULT_PIKPAM_BASE_URL: &str = "https://pikpam.com";

pub fn resolve_pikpam_base_url() -> String {
    if let Ok(raw) = std::env::var("PIKPAM_API_BASE_URL") {
        let trimmed = raw.trim();
        if let Ok(parsed) = Url::parse(trimmed) {
            let is_local_http = parsed.scheme() == "http"
                && matches!(parsed.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
            if (parsed.scheme() == "https" || is_local_http)
                && parsed.username().is_empty()
                && parsed.password().is_none()
            {
                return parsed.origin().ascii_serialization();
            }
        }
    }
    DEFAULT_PIKPAM_BASE_URL.to_string()
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ba = a.as_bytes();
    let bb = b.as_bytes();
    if ba.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in ba.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn extract_error(status: reqwest::StatusCode, raw: &str) -> String {
    if let Ok(v) = serde_json::from_str::<Value>(raw) {
        if let Some(msg) = v
            .get("error")
            .or_else(|| v.get("message"))
            .and_then(|x| x.as_str())
            .filter(|s| !s.trim().is_empty())
        {
            return msg.to_string();
        }
    }
    format!("Pikpam request failed ({status}).")
}

#[derive(Clone)]
pub struct PikpamClient {
    base_url: String,
    http: Client,
}

#[allow(dead_code)]
impl PikpamClient {
    pub fn new(raw_base: &str) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self {
            base_url: raw_base.trim_end_matches('/').to_string(),
            http,
        }
    }

    pub fn default_client() -> Self {
        Self::new(&resolve_pikpam_base_url())
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    async fn get_json<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        token: Option<&str>,
    ) -> Result<T, String> {
        let mut req = self.http.get(format!("{}{path}", self.base_url));
        if let Some(t) = token.filter(|s| !s.trim().is_empty()) {
            req = req.bearer_auth(t.trim());
        }
        let res = req
            .send()
            .await
            .map_err(|e| format!("Could not reach Pikpam: {e}"))?;
        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(extract_error(status, &text));
        }
        serde_json::from_str(&text).map_err(|e| format!("Unexpected Pikpam response: {e}"))
    }

    async fn post_json<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        token: Option<&str>,
        body: &Value,
    ) -> Result<T, String> {
        let mut req = self
            .http
            .post(format!("{}{path}", self.base_url))
            .json(body);
        if let Some(t) = token.filter(|s| !s.trim().is_empty()) {
            req = req.bearer_auth(t.trim());
        }
        let res = req
            .send()
            .await
            .map_err(|e| format!("Could not reach Pikpam: {e}"))?;
        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(extract_error(status, &text));
        }
        serde_json::from_str(&text).map_err(|e| format!("Unexpected Pikpam response: {e}"))
    }

    pub async fn login(&self, email: &str, password: &str) -> Result<PikpamLoginResponse, String> {
        let body = json!({
            "email": email.trim(),
            "password": password,
        });
        let parsed: PikpamLoginResponse = self.post_json("/api/auth/login", None, &body).await?;
        if parsed.token.trim().is_empty() {
            return Err("Pikpam login succeeded but no token was returned.".to_string());
        }
        Ok(parsed)
    }

    pub async fn register(
        &self,
        name: &str,
        email: &str,
        password: &str,
    ) -> Result<PikpamLoginResponse, String> {
        let body = json!({
            "name": name.trim(),
            "email": email.trim(),
            "password": password,
        });
        let parsed: PikpamLoginResponse = self.post_json("/api/auth/register", None, &body).await?;
        if parsed.token.trim().is_empty() {
            return Err("Pikpam registration succeeded but no token was returned.".to_string());
        }
        Ok(parsed)
    }

    pub async fn verify_credits(&self, token: &str) -> Result<PikpamCreditsResponse, String> {
        self.get_json("/api/user/credits", Some(token)).await
    }

    pub async fn fetch_account(
        &self,
        token: &str,
        fallback_user: Option<PikpamUser>,
    ) -> Result<PikpamAccountState, String> {
        let (credits_res, instances_res, free_claim_res, plans_res) = tokio::join!(
            self.get_json::<PikpamCreditsResponse>("/api/user/credits", Some(token)),
            self.get_json::<PikpamInstancesResponse>("/api/cloud/vps/my-instances", Some(token)),
            self.get_json::<PikpamFreeClaimResponse>("/api/cloud/vps/free-claim", Some(token)),
            self.get_json::<PikpamPlansResponse>("/api/cloud/plans", Some(token)),
        );

        let credits_ok = credits_res.ok();
        let instances = instances_res.map(|r| r.instances).unwrap_or_default();
        let free_claim = free_claim_res.ok();
        let plans: Vec<PikpamCloudPlan> = plans_res.map(|r| r.plans).unwrap_or_default();

        Ok(PikpamAccountState {
            token: token.to_string(),
            user: credits_ok.as_ref().and_then(|c| c.user.clone()).or(fallback_user),
            credits: credits_ok.and_then(|c| c.credits),
            instances,
            free_claim,
            plans,
        })
    }

    pub async fn fetch_instance_access(
        &self,
        token: &str,
        vps_id: &str,
    ) -> Result<PikpamInstanceAccessResponse, String> {
        let encoded = urlencoding_component(vps_id.trim());
        self.get_json(
            &format!("/api/cloud/vps/instances/{encoded}/access"),
            Some(token),
        )
        .await
    }

    /// Loads active claim cards. Signed-out callers still receive public offers
    /// (with `can_claim = false` / `requires_sign_in = true`); pass the token to
    /// include per-user claim state.
    pub async fn fetch_offers(&self, token: Option<&str>) -> Result<PikpamOffersResponse, String> {
        self.get_json("/api/offers", token).await
    }

    /// Claims an active offer for the signed-in user.
    pub async fn claim_offer(
        &self,
        token: &str,
        offer_id: &str,
    ) -> Result<PikpamClaimResponse, String> {
        let encoded = urlencoding_component(offer_id.trim());
        self.post_json(&format!("/api/offers/{encoded}/claim"), Some(token), &json!({}))
            .await
    }

    /// Links are not token scoped; `server_url` is embedded in QR targets.
    pub async fn fetch_mobile_links(
        &self,
        server_url: Option<&str>,
    ) -> Result<PikpamMobileLinks, String> {
        let path = match server_url.map(str::trim).filter(|s| !s.is_empty()) {
            Some(url) => format!("/api/mobile/links?server={}", urlencoding_component(url)),
            None => "/api/mobile/links".to_string(),
        };
        self.get_json(&path, None).await
    }

    /// Fetches a PNG QR code for the given mobile platform ("android", "ios",
    /// "auto", or "app" for the `agentgitu://connect` deep link).
    pub async fn fetch_mobile_qr_png(
        &self,
        platform: &str,
        server_url: Option<&str>,
        size: u32,
    ) -> Result<Vec<u8>, String> {
        let mut path = format!(
            "/api/mobile/qr?platform={}&format=png&size={}",
            urlencoding_component(platform.trim()),
            size.clamp(96, 1024)
        );
        if let Some(url) = server_url.map(str::trim).filter(|s| !s.is_empty()) {
            path.push_str(&format!("&server={}", urlencoding_component(url)));
        }
        let res = self
            .http
            .get(format!("{}{}", self.base_url, path))
            .send()
            .await
            .map_err(|e| format!("Could not reach Pikpam: {e}"))?;
        let status = res.status();
        if !status.is_success() {
            let text = res.text().await.unwrap_or_default();
            return Err(extract_error(status, &text));
        }
        let bytes = res
            .bytes()
            .await
            .map_err(|e| format!("Could not read QR image: {e}"))?;
        Ok(bytes.to_vec())
    }

    pub async fn claim_free_cloud(
        &self,
        token: &str,
        instance_name: Option<&str>,
    ) -> Result<String, String> {
        let mut body = json!({});
        if let Some(name) = instance_name.map(str::trim).filter(|s| !s.is_empty()) {
            let truncated: String = name.chars().take(64).collect();
            body = json!({ "instanceName": truncated });
        }
        let _: Value = self
            .post_json("/api/cloud/vps/free-claim", Some(token), &body)
            .await?;
        Ok("Free cloud agent claimed! Provisioning may take a moment.".to_string())
    }

    pub async fn order_cloud(
        &self,
        token: &str,
        plan_id: &str,
        instance_name: Option<&str>,
        payment_method: &str,
        country_code: Option<&str>,
    ) -> Result<PikpamOrderResponse, String> {
        let method = payment_method.trim().to_uppercase();
        let mut obj = serde_json::Map::new();
        obj.insert("planId".into(), json!(plan_id.trim()));
        if let Some(n) = instance_name.map(str::trim).filter(|s| !s.is_empty()) {
            obj.insert("instanceName".into(), json!(n.chars().take(64).collect::<String>()));
        }
        obj.insert("paymentMethod".into(), json!(method));
        if method == "PAYSTACK" {
            obj.insert(
                "countryCode".into(),
                json!(country_code.filter(|s| !s.trim().is_empty()).unwrap_or("US")),
            );
        } else {
            obj.insert("idempotencyKey".into(), json!(uuid::Uuid::new_v4().to_string()));
        }
        self.post_json("/api/cloud/vps/order", Some(token), &Value::Object(obj))
            .await
    }

    pub async fn verify_cloud_order(&self, token: &str, reference: &str) -> Result<(), String> {
        let body = json!({ "reference": reference.trim() });
        let _: Value = self
            .post_json("/api/cloud/vps/verify-order", Some(token), &body)
            .await?;
        Ok(())
    }

    /// Starts a local loopback OAuth callback server, opens the system browser to Pikpam OAuth,
    /// verifies state + token against `/api/user/credits`, and returns `(token, user, credits)`.
    pub async fn start_browser_oauth(
        &self,
    ) -> Result<(String, Option<PikpamUser>, Option<PikpamCredits>), String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Could not start local sign-in listener: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .port();

        let mut raw_state = [0u8; 24];
        rand::thread_rng().fill_bytes(&mut raw_state);
        let state = URL_SAFE_NO_PAD.encode(raw_state);

        let redirect_uri = format!("http://127.0.0.1:{port}/callback");
        let auth_url = format!(
            "{}/oauth/authorize?client_id=client_gitu_agent&redirect_uri={}&state={}",
            self.base_url,
            urlencoding_component(&redirect_uri),
            urlencoding_component(&state)
        );
        let _ = open::that(&auth_url);

        let deadline = tokio::time::sleep(Duration::from_secs(600));
        tokio::pin!(deadline);

        loop {
            let (mut stream, _) = tokio::select! {
                _ = &mut deadline => {
                    return Err("Browser sign-in timed out. Please try again.".to_string());
                }
                res = listener.accept() => {
                    res.map_err(|e| format!("Sign-in listener error: {e}"))?
                }
            };

            let mut buf = vec![0u8; 8192];
            let n = match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await {
                Ok(Ok(n)) if n > 0 => n,
                _ => continue,
            };
            let req_text = String::from_utf8_lossy(&buf[..n]);
            let first_line = req_text.lines().next().unwrap_or("");
            let path_and_query = first_line.split_whitespace().nth(1).unwrap_or("/");
            let Ok(parsed) = Url::parse(&format!("http://127.0.0.1:{port}{path_and_query}")) else {
                continue;
            };
            if parsed.path() != "/callback" {
                let resp = "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nNot found";
                let _ = stream.write_all(resp.as_bytes()).await;
                continue;
            }

            let params: std::collections::HashMap<String, String> =
                parsed.query_pairs().into_owned().collect();
            let returned_state = params.get("state").map(String::as_str).unwrap_or("");
            let returned_err = params
                .get("error")
                .or_else(|| params.get("error_description"))
                .cloned()
                .unwrap_or_default();
            let token = params
                .get("token")
                .map(|s| s.trim().to_string())
                .unwrap_or_default();

            if !constant_time_eq(returned_state, &state) {
                let html = callback_html(false, "Sign-in could not be verified", "State mismatch. Return to Pikpam and try again.");
                write_html(&mut stream, 403, &html).await;
                return Err("OAuth state mismatch. Please start sign-in again.".to_string());
            }

            if !returned_err.is_empty() || token.is_empty() {
                let msg = if returned_err.is_empty() {
                    "No account token was returned."
                } else {
                    &returned_err
                };
                let html = callback_html(false, "Sign-in cancelled", msg);
                write_html(&mut stream, 400, &html).await;
                return Err(msg.to_string());
            }

            match self.verify_credits(&token).await {
                Ok(data) => {
                    let html = callback_html(
                        true,
                        "Signed in to Pikpam",
                        "You can close this browser tab and return to Pikpam.",
                    );
                    write_html(&mut stream, 200, &html).await;
                    let user = data.user.or_else(|| {
                        let email = params.get("email").cloned().unwrap_or_default();
                        if email.is_empty() {
                            None
                        } else {
                            Some(PikpamUser {
                                id: params.get("user_id").map(|s| json!(s)),
                                email,
                                name: None,
                            })
                        }
                    });
                    return Ok((token, user, data.credits));
                }
                Err(err) => {
                    let html = callback_html(false, "Verification failed", &err);
                    write_html(&mut stream, 401, &html).await;
                    return Err(err);
                }
            }
        }
    }
}

pub fn urlencoding_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

async fn write_html(stream: &mut tokio::net::TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        _ => "Error",
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn callback_html(ok: bool, title: &str, message: &str) -> String {
    let accent = if ok { "#4ADE80" } else { "#F87171" };
    format!(
        r#"<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{t} — Pikpam</title>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#121212;color:#F4F4F6;font-family:'Segoe UI',system-ui,sans-serif}}
main{{max-width:420px;padding:32px;border-radius:16px;border:1px solid #2D2D32;background:#1E1E21;text-align:center}}
.dot{{width:12px;height:12px;border-radius:99px;background:{accent};margin:0 auto 16px}}
h1{{margin:0 0 8px;font-size:20px}}p{{margin:0;color:#8E8E93;font-size:14px;line-height:1.5}}</style>
</head><body><main><div class="dot"></div><h1>{t}</h1><p>{m}</p></main></body></html>"#,
        t = escape_html(title),
        m = escape_html(message),
    )
}
