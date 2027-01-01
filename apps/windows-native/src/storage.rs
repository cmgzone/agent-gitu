use crate::models::{AppPrefs, StoredSession};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Deserialize)]
struct SessionEnvelope {
    version: u32,
    encrypted: bool,
    blob: String,
}

pub fn app_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Pikpam")
}

fn session_path() -> PathBuf {
    app_data_dir().join("session.dpapi")
}

fn prefs_path() -> PathBuf {
    app_data_dir().join("prefs.json")
}

fn atomic_write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension(format!("{}.{}.tmp", std::process::id(), uuid::Uuid::new_v4().simple()));
    fs::write(&tmp, bytes)?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(())
}

#[cfg(windows)]
pub fn dpapi_encrypt(plain: &[u8]) -> Result<Vec<u8>, String> {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };

    let ok = unsafe {
        CryptProtectData(
            &input,
            ptr::null(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err("Windows DPAPI CryptProtectData failed".to_string());
    }
    let encrypted = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(encrypted)
}

#[cfg(windows)]
pub fn dpapi_decrypt(cipher: &[u8]) -> Result<Vec<u8>, String> {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: cipher.len() as u32,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };

    let ok = unsafe {
        CryptUnprotectData(
            &input,
            ptr::null_mut(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err("Windows DPAPI CryptUnprotectData failed".to_string());
    }
    let plain = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as _);
    }
    Ok(plain)
}

#[cfg(not(windows))]
pub fn dpapi_encrypt(plain: &[u8]) -> Result<Vec<u8>, String> {
    Ok(plain.to_vec())
}

#[cfg(not(windows))]
pub fn dpapi_decrypt(cipher: &[u8]) -> Result<Vec<u8>, String> {
    Ok(cipher.to_vec())
}

pub fn save_session(session: &StoredSession) -> Result<(), String> {
    let json = serde_json::to_vec(session).map_err(|e| e.to_string())?;
    let cipher = dpapi_encrypt(&json)?;
    let env = SessionEnvelope {
        version: 1,
        encrypted: cfg!(windows),
        blob: BASE64.encode(&cipher),
    };
    let data = serde_json::to_vec_pretty(&env).map_err(|e| e.to_string())?;
    atomic_write(&session_path(), &data).map_err(|e| e.to_string())
}

pub fn load_session() -> Option<StoredSession> {
    let path = session_path();
    let bytes = fs::read(path).ok()?;
    let env: SessionEnvelope = serde_json::from_slice(&bytes).ok()?;
    if env.version != 1 {
        return None;
    }
    let raw = BASE64.decode(&env.blob).ok()?;
    let plain = if env.encrypted {
        dpapi_decrypt(&raw).ok()?
    } else {
        raw
    };
    serde_json::from_slice(&plain).ok()
}

pub fn clear_session() {
    let _ = fs::remove_file(session_path());
    clear_models_cache();
}

fn models_cache_path() -> PathBuf {
    app_data_dir().join("models_cache.json")
}

pub fn save_models_cache_at(path: &Path, cat: &crate::models::ModelsCatalogResponse) {
    if cat.providers.is_empty() {
        return;
    }
    if let Ok(data) = serde_json::to_vec(cat) {
        let _ = atomic_write(path, &data);
    }
}

pub fn load_models_cache_at(path: &Path) -> Option<crate::models::ModelsCatalogResponse> {
    let bytes = fs::read(path).ok()?;
    let cat: crate::models::ModelsCatalogResponse = serde_json::from_slice(&bytes).ok()?;
    if cat.providers.is_empty() {
        return None;
    }
    Some(cat)
}

/// Persists the most recent real `/api/models` discovery response locally so
/// the model picker populates immediately on launch (stale-while-revalidate;
/// zero hardcoded models) and refreshes silently as soon as the server responds.
pub fn save_models_cache(cat: &crate::models::ModelsCatalogResponse) {
    save_models_cache_at(&models_cache_path(), cat);
}

pub fn load_models_cache() -> Option<crate::models::ModelsCatalogResponse> {
    load_models_cache_at(&models_cache_path())
}

pub fn clear_models_cache() {
    let _ = fs::remove_file(models_cache_path());
}

/// Clears account- and workspace-scoped preferences when logging out completely
/// from this laptop, while keeping neutral display settings (language, theme,
/// accent, and UI scale) intact.
pub fn clear_account_prefs(prefs: &mut AppPrefs) {
    prefs.onboarding_completed = false;
    prefs.pinned_agent_ids.clear();
    prefs.pikfly_enabled = false;
    prefs.pikfly_live_mode = false;
    prefs.pikfly_private_app.clear();
    prefs.pikfly_excluded_apps.clear();
    prefs.pikfly_app_notes.clear();
    prefs.last_local_url = "http://127.0.0.1:8321".to_string();
    prefs.saved_workflows = vec![crate::models::WorkflowGraph::default_morning_brief()];
}

pub fn save_prefs(prefs: &AppPrefs) -> Result<(), String> {
    let data = serde_json::to_vec_pretty(prefs).map_err(|e| e.to_string())?;
    atomic_write(&prefs_path(), &data).map_err(|e| e.to_string())
}

pub fn load_prefs() -> AppPrefs {
    let path = prefs_path();
    if let Ok(bytes) = fs::read(path) {
        if let Ok(mut prefs) = serde_json::from_slice::<AppPrefs>(&bytes) {
            // Sidebar cards are dismissed for the current run only; show them
            // again after the app restarts while the condition still holds.
            prefs.dismissed_storage_card = false;
            prefs.dismissed_mobile_card = false;
            prefs.dismissed_offers_card = false;
            return prefs;
        }
    }
    AppPrefs::default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_round_trip() {
        let secret = b"pikpam_test_jwt_token_1234567890";
        let encrypted = dpapi_encrypt(secret).expect("encrypt should succeed");
        #[cfg(windows)]
        assert_ne!(encrypted.as_slice(), secret);
        let decrypted = dpapi_decrypt(&encrypted).expect("decrypt should succeed");
        assert_eq!(decrypted.as_slice(), secret);
    }

    #[test]
    fn clear_account_prefs_resets_account_state_and_keeps_display_prefs() {
        let mut prefs = AppPrefs::default();
        prefs.language = "fr".to_string();
        prefs.theme = "light".to_string();
        prefs.accent = "violet".to_string();
        prefs.ui_scale = "large".to_string();
        prefs.onboarding_completed = true;
        prefs.pinned_agent_ids = vec!["vault".to_string(), "forge".to_string()];
        prefs.pikfly_enabled = true;
        prefs.pikfly_live_mode = true;
        prefs.pikfly_private_app = "Signal".to_string();
        prefs.last_local_url = "http://127.0.0.1:9999".to_string();

        clear_account_prefs(&mut prefs);

        assert!(!prefs.onboarding_completed);
        assert!(prefs.pinned_agent_ids.is_empty());
        assert!(!prefs.pikfly_enabled);
        assert!(!prefs.pikfly_live_mode);
        assert!(prefs.pikfly_private_app.is_empty());
        assert_eq!(prefs.last_local_url, "http://127.0.0.1:8321");
        assert_eq!(prefs.language, "fr");
        assert_eq!(prefs.theme, "light");
        assert_eq!(prefs.accent, "violet");
        assert_eq!(prefs.ui_scale, "large");
    }

    #[test]
    fn models_cache_round_trip_and_empty_guard() {
        let dir = std::env::temp_dir().join(format!(
            "pikpam_models_cache_test_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let cache_file = dir.join("models_cache.json");

        // Empty catalogs must never overwrite or create a cache file.
        let empty = crate::models::ModelsCatalogResponse::default();
        save_models_cache_at(&cache_file, &empty);
        assert!(load_models_cache_at(&cache_file).is_none());

        let mut cat = crate::models::ModelsCatalogResponse::default();
        cat.provider = Some("pikrouter".into());
        cat.model = Some("discovered-model-1".into());
        cat.providers.push(crate::models::ModelProviderInfo {
            id: "pikrouter".into(),
            label: "Pikrouter".into(),
            usable: true,
            has_key: true,
            models: vec![crate::models::ModelOption {
                id: "discovered-model-1".into(),
                label: Some("Discovered Model 1".into()),
                ..Default::default()
            }],
            ..Default::default()
        });
        save_models_cache_at(&cache_file, &cat);

        let loaded = load_models_cache_at(&cache_file).expect("cached catalog should load");
        assert_eq!(loaded.provider.as_deref(), Some("pikrouter"));
        assert_eq!(loaded.model.as_deref(), Some("discovered-model-1"));
        assert_eq!(loaded.providers.len(), 1);
        assert_eq!(loaded.providers[0].models.len(), 1);
        assert_eq!(loaded.providers[0].models[0].id, "discovered-model-1");

        let _ = fs::remove_dir_all(&dir);
    }
}
