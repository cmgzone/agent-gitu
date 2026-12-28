use crate::models::{
    GitStatus, ModelsCatalogResponse, Project, Run, RunCheckpoint, RunEvent, RunFile, RunFrame,
    SpecialistDef,
};
use crate::system::open_url;
use crate::theme::{
    auto_contrast_ink, bold_font, highlight_text_bg, is_light_mode, medium_font, mono_font, paint_curved_canvas,
    paint_curved_surface, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_APP, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BG_RAIL, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG,
    BORDER_SUBTLE, SHELL_GUTTER, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::a2ui::{
    doc_badge_for_name, format_bytes_short, parse_coding_rich_blocks, show_rich_block,
    A2uiRuntimeState, PreviewAction, RichBlock,
};
use crate::ui::icons::{
    paint_arrow_left, paint_arrow_right, paint_check, paint_chevron_down, paint_close,
    paint_code_brackets, paint_copy, paint_file_text, paint_pencil, paint_plus, paint_refresh,
    paint_send_arrow, paint_sidebar_toggle, paint_sparkle, paint_stop_square, paint_wand,
};
use crate::ui::markdown::{measure_markdown_width, render_rich_markdown, MarkdownStyle};
use crate::ui::chat::{blend_color, collapse_long_prompt, paint_prompt_chevron};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::AvatarExpression;
use base64::Engine as _;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Pos2, Rect, Sense,
    Stroke, StrokeKind, TextEdit,
};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

// Coding Agent prose-first feed palette.
const CODING_CANVAS: Color32 = Color32::from_rgb(0x0E, 0x0F, 0x12);
const CODING_DIVIDER: Color32 = Color32::from_rgb(0x23, 0x26, 0x2E);
const CODING_PROSE: Color32 = Color32::from_rgb(0xE6, 0xE8, 0xEC);
const CODING_MUTED: Color32 = Color32::from_rgb(0x8B, 0x92, 0xA0);
const CODING_DIM: Color32 = Color32::from_rgb(0x6E, 0x74, 0x80);
const SHIMMER_BASE: Color32 = Color32::from_rgb(0x6E, 0x74, 0x80);
const SHIMMER_MID: Color32 = Color32::from_rgb(0xBF, 0xC6, 0xD2);
const SHIMMER_PEAK: Color32 = Color32::from_rgb(0xF5, 0xF8, 0xFD);
const SHIMMER_LINE_MID: Color32 = Color32::from_rgb(0x52, 0x58, 0x66);
const SHIMMER_LINE_PEAK: Color32 = Color32::from_rgb(0xAE, 0xB6, 0xC4);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum RightDrawerTab {
    #[default]
    Git,
    Checkpoints,
    Browser,
    Specialists,
}

pub struct CodingBrowserState {
    pub url_input: String,
    pub current_url: String,
    pub title: String,
    pub control: String, // "agent" | "user"
    pub can_back: bool,
    pub can_forward: bool,
    pub texture: Option<egui::TextureHandle>,
    pub frame_size: [usize; 2],
    pub in_flight: bool,
    pub last_fetch_at: f64,
    pub consecutive_errors: u32,
    pub last_error: Option<String>,
    pub viewport_focused: bool,
}

impl std::fmt::Debug for CodingBrowserState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CodingBrowserState")
            .field("url", &self.current_url)
            .field("control", &self.control)
            .field("frame_size", &self.frame_size)
            .field("in_flight", &self.in_flight)
            .finish()
    }
}

impl Default for CodingBrowserState {
    fn default() -> Self {
        Self {
            url_input: String::new(),
            current_url: String::new(),
            title: String::new(),
            control: "agent".to_string(),
            can_back: false,
            can_forward: false,
            texture: None,
            frame_size: [1280, 800],
            in_flight: false,
            last_fetch_at: -10.0,
            consecutive_errors: 0,
            last_error: None,
            viewport_focused: false,
        }
    }
}

#[derive(Debug, Clone)]
pub enum CodingBrowserCommand {
    Navigate(String),
    Back,
    Forward,
    Reload,
    Restart,
    TakeControl,
    ReturnControl,
    Click(f64, f64),
    Scroll(f64, f64, f64),
    Type(String),
    Press(String),
}

pub fn fit_browser_rect(container: Rect, frame_size: [usize; 2]) -> Rect {
    let fw = (frame_size[0].max(1)) as f32;
    let fh = (frame_size[1].max(1)) as f32;
    let cw = container.width().max(1.0);
    let ch = container.height().max(1.0);
    let scale = (cw / fw).min(ch / fh);
    let dw = fw * scale;
    let dh = fh * scale;
    Rect::from_center_size(container.center(), vec2(dw, dh))
}

pub fn map_browser_point(pos: Pos2, draw_rect: Rect, frame_size: [usize; 2]) -> Option<(f64, f64)> {
    if draw_rect.width() <= 1.0 || draw_rect.height() <= 1.0 || !draw_rect.contains(pos) {
        return None;
    }
    let nx = ((pos.x - draw_rect.min.x) / draw_rect.width()).clamp(0.0, 1.0) as f64;
    let ny = ((pos.y - draw_rect.min.y) / draw_rect.height()).clamp(0.0, 1.0) as f64;
    Some((
        (nx * frame_size[0].max(1) as f64).round(),
        (ny * frame_size[1].max(1) as f64).round(),
    ))
}

pub struct CodingState {
    pub selected_project_path: Option<String>,
    pub active_run_id: Option<String>,
    pub selected_specialist_job: Option<String>,
    pub chat_load_error: Option<String>,
    pub chat_history_loaded: bool,
    pub composer_text: String,
    pub mode: String,   // "agent" | "plan" | "ask"
    pub effort: String, // "Low" | "Medium" | "High"
    pub selected_provider: Option<String>,
    pub selected_model: Option<String>,
    pub selected_specialist: Option<String>,
    pub drawer_open: bool,
    pub sidebar_open: bool,
    pub left_width: f32,
    pub right_width: f32,
    pub drawer_tab: RightDrawerTab,
    pub commit_message: String,
    pub selected_diff_file: Option<String>,
    pub plan_note: String,
    pub active_questions_id: Option<String>,
    pub question_answers: HashMap<String, String>,
    pub connection_request_id: String,
    pub connection_token: String,
    pub connection_label: String,
    pub connection_provider: String,
    pub connection_base_url: String,
    pub connection_docs_url: String,
    pub connection_validation_path: String,
    pub connection_show_key: bool,
    pub connection_submitting: bool,
    pub model_picker_open: bool,
    pub plus_menu_open: bool,
    pub specialist_picker_open: bool,
    pub refining_prompt: bool,
    pub attachments: Vec<PathBuf>,
    pub pending_tagged_folders: Vec<String>,
    pub expanded_steps: HashSet<usize>,
    pub expanded_groups: HashSet<usize>,
    pub expanded_thinking: HashSet<usize>,
    pub expanded_user_prompts: HashSet<usize>,
    /// Turn disclosures the user opened (during streaming or after completion).
    pub expanded_turns: HashSet<usize>,
    pub pin_to_bottom: bool,
    pub jump_to_bottom_now: bool,
    pub last_max_scroll_y: f32,
    /// Identity of the pending approval/plan/question gates currently shown.
    /// When a gate appears or changes, the timeline jumps to the bottom where
    /// the decision card lives so the run never looks stuck at the top.
    pub pending_gate_sig: String,
    pub copied_hint: Option<(String, f64)>,
    pub image_textures: HashMap<String, (egui::TextureHandle, [usize; 2])>,
    pub image_loading: HashSet<String>,
    pub image_failed: HashSet<String>,
    pub lightbox: Option<(String, String)>, // (cache_key, title)
    pub browser: CodingBrowserState,
    pub a2ui: A2uiRuntimeState,
    pub new_project_open: bool,
    pub new_project_name: String,
    pub confirm_remove_project: Option<Project>,
    auto_selected_git: bool,
}

impl std::fmt::Debug for CodingState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CodingState")
            .field("selected_project_path", &self.selected_project_path)
            .field("active_run_id", &self.active_run_id)
            .field("mode", &self.mode)
            .field("effort", &self.effort)
            .field("image_textures_len", &self.image_textures.len())
            .field("image_loading_len", &self.image_loading.len())
            .field("image_failed_len", &self.image_failed.len())
            .field("lightbox", &self.lightbox)
            .finish()
    }
}

impl Default for CodingState {
    fn default() -> Self {
        Self {
            selected_project_path: None,
            active_run_id: None,
            selected_specialist_job: None,
            chat_load_error: None,
            chat_history_loaded: false,
            composer_text: String::new(),
            mode: "agent".to_string(),
            effort: "Medium".to_string(),
            selected_provider: None,
            selected_model: None,
            selected_specialist: None,
            drawer_open: true,
            sidebar_open: true,
            left_width: 248.0,
            right_width: 300.0,
            drawer_tab: RightDrawerTab::Git,
            commit_message: String::new(),
            selected_diff_file: None,
            plan_note: String::new(),
            active_questions_id: None,
            question_answers: HashMap::new(),
            connection_request_id: String::new(),
            connection_token: String::new(),
            connection_label: String::new(),
            connection_provider: String::new(),
            connection_base_url: String::new(),
            connection_docs_url: String::new(),
            connection_validation_path: String::new(),
            connection_show_key: false,
            connection_submitting: false,
            model_picker_open: false,
            plus_menu_open: false,
            specialist_picker_open: false,
            refining_prompt: false,
            attachments: Vec::new(),
            pending_tagged_folders: Vec::new(),
            expanded_steps: HashSet::new(),
            expanded_groups: HashSet::new(),
            expanded_thinking: HashSet::new(),
            expanded_user_prompts: HashSet::new(),
            expanded_turns: HashSet::new(),
            pin_to_bottom: true,
            jump_to_bottom_now: false,
            last_max_scroll_y: 0.0,
            pending_gate_sig: String::new(),
            copied_hint: None,
            image_textures: HashMap::new(),
            image_loading: HashSet::new(),
            image_failed: HashSet::new(),
            lightbox: None,
            browser: CodingBrowserState::default(),
            a2ui: A2uiRuntimeState::default(),
            new_project_open: false,
            new_project_name: String::new(),
            confirm_remove_project: None,
            auto_selected_git: false,
        }
    }
}

fn pending_gate_signature(run: Option<&Run>) -> String {
    run.map(|run| {
        format!(
            "{}|{}|{}|{}",
            run.pending_approvals
                .iter()
                .map(|a| a.id.as_str())
                .collect::<Vec<_>>()
                .join(","),
            run.pending_plan_review
                .as_ref()
                .map(|p| p.id.as_str())
                .unwrap_or(""),
            run.pending_questions
                .as_ref()
                .map(|q| q.id.as_str())
                .unwrap_or(""),
            run.pending_connection
                .as_ref()
                .map(|c| c.id.as_str())
                .unwrap_or(""),
        )
    })
    .unwrap_or_default()
}

/// Decision cards render at the tail of the timeline, next to the composer.
/// Jump there when a gate appears or changes so it cannot look stuck at the top.
fn sync_pending_gate_focus(state: &mut CodingState, run: Option<&Run>) {
    let signature = pending_gate_signature(run);
    if signature == state.pending_gate_sig {
        return;
    }
    let gate_opened = !signature.is_empty();
    state.pending_gate_sig = signature;
    if gate_opened {
        state.pin_to_bottom = true;
        state.jump_to_bottom_now = true;
    }
}

fn sync_connection_form(state: &mut CodingState, run: Option<&Run>) {
    let pending = run.and_then(|run| run.pending_connection.as_ref());
    match pending {
        Some(conn) => {
            if state.connection_request_id != conn.id {
                state.connection_request_id = conn.id.clone();
                let req = conn.requirement.as_ref();
                let setup = req.and_then(|r| r.setup.as_ref());
                state.connection_token.clear();
                state.connection_label = setup
                    .and_then(|s| s.label.clone())
                    .or_else(|| req.and_then(|r| r.provider_hint.clone()))
                    .unwrap_or_default();
                state.connection_provider = req
                    .and_then(|r| r.provider_hint.clone())
                    .unwrap_or_default();
                state.connection_base_url = setup
                    .and_then(|s| s.base_url.clone())
                    .unwrap_or_default();
                state.connection_docs_url = setup
                    .and_then(|s| s.documentation_url.clone())
                    .unwrap_or_default();
                state.connection_validation_path = setup
                    .and_then(|s| s.validation_path.clone())
                    .unwrap_or_else(|| "/".to_string());
                state.connection_show_key = false;
                state.connection_submitting = false;
            }
        }
        None => {
            if !state.connection_request_id.is_empty() || !state.connection_token.is_empty() {
                state.connection_request_id.clear();
                state.connection_token.clear();
                state.connection_submitting = false;
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct RunConnectionSubmission {
    pub run_id: String,
    pub existing_connection_id: Option<String>,
    pub label: String,
    pub provider: String,
    pub base_url: String,
    pub documentation_url: Option<String>,
    pub validation_path: String,
    pub capabilities: Vec<String>,
    pub token: String,
}

#[derive(Debug, Default)]
pub struct CodingAction {
    pub add_project_path: Option<String>,
    pub create_project: Option<String>,
    pub remove_project: Option<(String, String, bool)>, // (path, name, delete_files)
    pub select_project: Option<String>,
    pub select_run: Option<String>,
    pub new_run_mode: bool,
    pub delete_run: Option<String>,
    pub open_tag_picker: bool,
    pub untag_folder: Option<String>,
    pub set_folder_writable: Option<(String, bool)>,
    pub open_cloud_chat: bool,
    pub open_providers_settings: bool,
    pub refresh_models: bool,
    pub open_specialists_config: bool,
    pub start_run: Option<(String, String, String, Option<String>, Option<String>, String, Option<String>, Vec<(String, String, String)>)>, // goal, proj, mode, prov, model, effort, specialist, files
    pub send_run_msg: Option<(String, String, String, Option<String>, Option<String>, String, Vec<(String, String, String)>)>, // run_id, text, mode, prov, model, effort, files
    pub refine_prompt: Option<String>,
    pub stop_run: Option<String>,
    pub resolve_approval: Option<(String, bool)>,
    pub resolve_plan_review: Option<(String, bool, Option<String>)>,
    pub submit_answers: Option<(String, Vec<String>)>,
    pub submit_connection: Option<RunConnectionSubmission>,
    pub refresh_git: Option<String>,
    pub request_diff: Option<(String, Option<String>)>,
    pub git_commit: Option<(String, String)>,
    pub git_push: Option<String>,
    pub load_checkpoints: Option<String>,
    pub restore_checkpoint: Option<(String, String)>,
    pub refresh_runs: bool,
    pub browser_fetch: bool,
    pub browser_cmd: Option<CodingBrowserCommand>,
    pub fetch_images: Vec<(String, String)>, // (cache_key, src_or_url)
}

const MAX_CODING_ATTACHMENT_BYTES: u64 = 25 * 1024 * 1024;
const MAX_CODING_ATTACHMENTS: usize = 20;

fn attachment_key(path: &std::path::Path) -> String {
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    canonical
        .to_string_lossy()
        .replace('/', "\\")
        .trim_start_matches("\\\\?\\")
        .to_ascii_lowercase()
}

/// Adds usable files to a composer attachment list, deduplicating against already
/// staged files. Returns how many new attachments were staged.
pub fn stage_attachments(
    attachments: &mut Vec<PathBuf>,
    paths: impl IntoIterator<Item = PathBuf>,
) -> usize {
    let mut added = 0usize;
    for raw in paths {
        if attachments.len() >= MAX_CODING_ATTACHMENTS {
            break;
        }
        let Ok(meta) = std::fs::metadata(&raw) else { continue };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_CODING_ATTACHMENT_BYTES {
            continue;
        }
        let key = attachment_key(&raw);
        if attachments.iter().any(|existing| attachment_key(existing) == key) {
            continue;
        }
        attachments.push(raw);
        added += 1;
    }
    added
}

/// Adds usable files to the Coding composer, deduplicating against already staged attachments.
/// Returns how many new attachments were staged.
pub fn add_coding_attachments(
    state: &mut CodingState,
    paths: impl IntoIterator<Item = PathBuf>,
) -> usize {
    stage_attachments(&mut state.attachments, paths)
}

fn save_clipboard_png(png: &[u8]) -> Option<PathBuf> {
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    let dir = std::env::temp_dir().join("pikpam-clipboard");
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join(format!("pasted-image-{}.png", uuid::Uuid::new_v4().simple()));
    std::fs::write(&path, png).ok()?;
    Some(path)
}

/// Decodes an uncompressed 24/32-bit clipboard DIB (`CF_DIB`/`CF_DIBV5`) to RGBA pixels.
fn dib_to_rgba(dib: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    fn u16_at(data: &[u8], off: usize) -> Option<u16> {
        Some(u16::from_le_bytes(data.get(off..off + 2)?.try_into().ok()?))
    }
    fn u32_at(data: &[u8], off: usize) -> Option<u32> {
        Some(u32::from_le_bytes(data.get(off..off + 4)?.try_into().ok()?))
    }
    fn i32_at(data: &[u8], off: usize) -> Option<i32> {
        Some(i32::from_le_bytes(data.get(off..off + 4)?.try_into().ok()?))
    }
    if dib.len() < 40 {
        return None;
    }
    let header_size = u32_at(dib, 0)? as usize;
    if header_size < 40 || header_size > dib.len() {
        return None;
    }
    let width_i = i32_at(dib, 4)?;
    let height_i = i32_at(dib, 8)?;
    let bpp = u16_at(dib, 14)?;
    let compression = u32_at(dib, 16)?;
    if width_i <= 0 || height_i == 0 || compression != 0 || !matches!(bpp, 24 | 32) {
        return None;
    }
    let width = width_i as usize;
    let height = height_i.unsigned_abs() as usize;
    if width == 0 || height == 0 || width > 16_384 || height > 16_384 {
        return None;
    }
    let top_down = height_i < 0;
    let bytes_per_px = (bpp / 8) as usize;
    let stride = (width * bytes_per_px + 3) & !3;
    let pixel_offset = header_size;
    let needed = pixel_offset.checked_add(stride.checked_mul(height)?)?;
    if dib.len() < needed {
        return None;
    }
    let mut rgba = vec![0u8; width * height * 4];
    let mut any_alpha = false;
    for y in 0..height {
        let src_y = if top_down { y } else { height - 1 - y };
        let row = &dib[pixel_offset + src_y * stride..pixel_offset + src_y * stride + width * bytes_per_px];
        for x in 0..width {
            let px = &row[x * bytes_per_px..x * bytes_per_px + bytes_per_px];
            let dst = (y * width + x) * 4;
            rgba[dst] = px[2]; // R
            rgba[dst + 1] = px[1]; // G
            rgba[dst + 2] = px[0]; // B
            let alpha = if bpp == 32 { px[3] } else { 255 };
            if alpha != 0 {
                any_alpha = true;
            }
            rgba[dst + 3] = alpha;
        }
    }
    if bpp == 32 && !any_alpha {
        // Many CF_DIB producers leave the reserved byte at zero; treat it as opaque.
        for px in rgba.chunks_exact_mut(4) {
            px[3] = 255;
        }
    }
    Some((width as u32, height as u32, rgba))
}

fn dib_to_png(dib: &[u8]) -> Option<Vec<u8>> {
    use image::ImageEncoder as _;
    let (width, height, rgba) = dib_to_rgba(dib)?;
    let mut out = Vec::new();
    image::codecs::png::PngEncoder::new(&mut out)
        .write_image(&rgba, width, height, image::ExtendedColorType::Rgba8)
        .ok()?;
    Some(out)
}

/// True when the user just triggered a paste gesture in the focused window
/// (Ctrl+V key press or a paste event). Uses egui's buffered input events so a
/// fast key tap is not missed before the frame is drawn.
pub fn clipboard_paste_gesture(ctx: &egui::Context) -> bool {
    ctx.input(|i| {
        i.events.iter().any(|event| match event {
            egui::Event::Paste(_) => true,
            egui::Event::Key {
                key: Key::V,
                pressed: true,
                modifiers,
                ..
            } => modifiers.command || modifiers.ctrl,
            _ => false,
        })
    })
}

/// Reads files (CF_HDROP) or a copied image (PNG / DIB) from the Windows clipboard.
#[cfg(windows)]
pub fn clipboard_attachment_paths() -> Vec<PathBuf> {
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, OpenClipboard, RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows_sys::Win32::UI::Shell::{DragQueryFileW, HDROP};

    fn wide_null(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }
    unsafe fn handle_bytes(handle: HANDLE) -> Vec<u8> {
        if handle.is_null() {
            return Vec::new();
        }
        unsafe {
            let size = GlobalSize(handle);
            if size == 0 {
                return Vec::new();
            }
            let ptr = GlobalLock(handle) as *const u8;
            if ptr.is_null() {
                return Vec::new();
            }
            let bytes = std::slice::from_raw_parts(ptr, size).to_vec();
            let _ = GlobalUnlock(handle);
            bytes
        }
    }

    unsafe {
        let mut opened = false;
        for _ in 0..6 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
        if !opened {
            return Vec::new();
        }

        let mut paths: Vec<PathBuf> = Vec::new();
        // 15 = CF_HDROP (files copied in Explorer / Files).
        let hdrop = GetClipboardData(15);
        if !hdrop.is_null() {
            let hdrop = hdrop as HDROP;
            let count = DragQueryFileW(hdrop, u32::MAX, std::ptr::null_mut(), 0);
            for index in 0..count {
                let len = DragQueryFileW(hdrop, index, std::ptr::null_mut(), 0);
                if len == 0 {
                    continue;
                }
                let mut buf = vec![0u16; len as usize + 1];
                let copied = DragQueryFileW(hdrop, index, buf.as_mut_ptr(), len + 1);
                if copied == 0 {
                    continue;
                }
                buf.truncate(copied as usize);
                let path = String::from_utf16_lossy(&buf);
                if !path.trim().is_empty() {
                    paths.push(PathBuf::from(path));
                }
            }
        }

        // Copied images: registered "PNG" first, then raw CF_DIBV5 / CF_DIB.
        let mut image_png: Option<Vec<u8>> = None;
        let png_format = RegisterClipboardFormatW(wide_null("PNG").as_ptr());
        if png_format != 0 {
            let handle = GetClipboardData(png_format);
            if !handle.is_null() {
                let bytes = handle_bytes(handle);
                if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                    image_png = Some(bytes);
                }
            }
        }
        if image_png.is_none() {
            for format in [17u32, 8u32] {
                // CF_DIBV5, CF_DIB
                let handle = GetClipboardData(format);
                if handle.is_null() {
                    continue;
                }
                let bytes = handle_bytes(handle);
                if let Some(png) = dib_to_png(&bytes) {
                    image_png = Some(png);
                    break;
                }
            }
        }
        let _ = CloseClipboard();

        if let Some(png) = image_png {
            if let Some(saved) = save_clipboard_png(&png) {
                paths.push(saved);
            }
        }
        paths
    }
}

#[cfg(not(windows))]
pub fn clipboard_attachment_paths() -> Vec<PathBuf> {
    Vec::new()
}

pub fn encode_coding_attachments(paths: &[PathBuf]) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    for p in paths {
        let Ok(meta) = std::fs::metadata(p) else { continue };
        if meta.len() == 0 || meta.len() > MAX_CODING_ATTACHMENT_BYTES {
            continue;
        }
        let Ok(bytes) = std::fs::read(p) else { continue };
        let name = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment")
            .to_string();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "svg" => "image/svg+xml",
            "pdf" => "application/pdf",
            "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "doc" => "application/msword",
            "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "xls" => "application/vnd.ms-excel",
            "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "ppt" => "application/vnd.ms-powerpoint",
            "odt" => "application/vnd.oasis.opendocument.text",
            "ods" => "application/vnd.oasis.opendocument.spreadsheet",
            "odp" => "application/vnd.oasis.opendocument.presentation",
            "rtf" => "application/rtf",
            "zip" => "application/zip",
            "json" => "application/json",
            "csv" => "text/csv",
            "xml" => "application/xml",
            "html" | "htm" => "text/html",
            "md" => "text/markdown",
            "txt" | "rs" | "ts" | "tsx" | "js" | "jsx" | "py" | "toml" | "yaml" | "yml"
            | "css" | "scss" | "sql" | "sh" | "ps1" | "c" | "cpp" | "h" | "java" | "go"
            | "rb" | "php" | "log" => "text/plain",
            _ => "application/octet-stream",
        }
        .to_string();
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        out.push((name, mime.clone(), format!("data:{mime};base64,{b64}")));
    }
    out
}

// ---------------------------------------------------------------------------
// Timestamp & Duration Helpers
// ---------------------------------------------------------------------------

/// Parses ISO-8601 `YYYY-MM-DDTHH:MM:SS(.fff)Z` into seconds since epoch (or day-relative fallback).
pub fn parse_iso_secs(raw: &str) -> Option<f64> {
    let s = raw.trim();
    if s.len() < 19 {
        return None;
    }
    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b' ') || b[13] != b':' || b[16] != b':' {
        return None;
    }
    let y: i64 = s[0..4].parse().ok()?;
    let m: i64 = s[5..7].parse().ok()?;
    let d: i64 = s[8..10].parse().ok()?;
    let hh: i64 = s[11..13].parse().ok()?;
    let mm: i64 = s[14..16].parse().ok()?;
    let ss: i64 = s[17..19].parse().ok()?;
    let mut frac = 0.0_f64;
    if s.len() > 20 && b[19] == b'.' {
        let digits: String = s[20..].chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            if let Ok(v) = digits.parse::<f64>() {
                frac = v / 10_f64.powi(digits.len() as i32);
            }
        }
    }
    // Convert civil date to days since 1970-01-01 (Howard Hinnant's algorithm).
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = y_adj.div_euclid(400);
    let yoe = y_adj - era * 400;
    let mp = m + if m > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some((days * 86400 + hh * 3600 + mm * 60 + ss) as f64 + frac)
}

pub fn format_duration_short(secs: f64) -> String {
    let s = secs.max(0.0);
    if s >= 60.0 {
        let mins = (s / 60.0).floor() as i64;
        let rem = (s - mins as f64 * 60.0).round() as i64;
        format!("{mins}m {rem}s")
    } else if s >= 1.0 || s.fract() < 0.05 {
        format!("{}s", s.round().max(1.0) as i64)
    } else {
        format!("{s:.1}s")
    }
}

fn system_now_secs() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn format_clock(epoch_secs: f64) -> String {
    chrono::DateTime::from_timestamp(epoch_secs as i64, 0)
        .map(|dt| dt.with_timezone(&chrono::Local).format("%H:%M:%S").to_string())
        .unwrap_or_default()
}

fn step_end_secs(step: &ToolStepData) -> Option<f64> {
    match (step.started_at, step.duration_secs) {
        (Some(start), Some(duration)) => Some(start + duration),
        (Some(start), None) if step.status != ToolStepStatus::Running => Some(start),
        _ => None,
    }
}

fn clip_chars(raw: &str, max_chars: usize) -> String {
    let clean = raw.replace(['\r', '\n'], " ");
    let clean = clean.trim();
    if clean.chars().count() > max_chars {
        format!("{}…", clean.chars().take(max_chars.saturating_sub(1)).collect::<String>())
    } else {
        clean.to_string()
    }
}

fn short_step_target(raw: &str) -> String {
    let cleaned = raw.trim().trim_matches('"');
    let leaf = cleaned.rsplit(['/', '\\']).next().unwrap_or(cleaned);
    clip_chars(if leaf.is_empty() { cleaned } else { leaf }, 36)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CodingActivityKind {
    Thinking,
    Editing,
    Running,
    Reading,
}

fn coding_activity_for(
    steps: &[&ToolStepData],
    live_status: &str,
    stream_text: &str,
) -> (CodingActivityKind, String) {
    if let Some(step) = steps.iter().rev().find(|s| s.status == ToolStepStatus::Running) {
        return match step.kind {
            ToolStepKind::FileEdit => (
                CodingActivityKind::Editing,
                format!("Editing {}", short_step_target(&step.path_or_cmd)),
            ),
            ToolStepKind::Shell | ToolStepKind::Test => (
                CodingActivityKind::Running,
                format!("Running {}", clip_chars(&step.path_or_cmd, 52)),
            ),
            ToolStepKind::FileRead | ToolStepKind::Search => (
                CodingActivityKind::Reading,
                format!("Reading {}", short_step_target(&step.path_or_cmd)),
            ),
            ToolStepKind::Browser | ToolStepKind::Computer => (
                CodingActivityKind::Reading,
                format!("Checking {}", clip_chars(&step.path_or_cmd, 52)),
            ),
        };
    }
    let status = live_status.trim();
    let lower = status.to_ascii_lowercase();
    if !status.is_empty() && (lower.starts_with("waiting") || lower.starts_with("thinking")) {
        return (CodingActivityKind::Thinking, status.to_string());
    }
    if lower.starts_with("edit") {
        return (CodingActivityKind::Editing, status.to_string());
    }
    if lower.starts_with("run") || lower.starts_with("shell") || lower.starts_with("test") {
        return (CodingActivityKind::Running, status.to_string());
    }
    if lower.starts_with("read") || lower.starts_with("search") || lower.starts_with("list") {
        return (CodingActivityKind::Reading, status.to_string());
    }
    if !status.is_empty() && lower != "working" && lower != "working…" {
        return (CodingActivityKind::Thinking, status.to_string());
    }
    if !stream_text.trim().is_empty() {
        return (CodingActivityKind::Thinking, "Writing response".to_string());
    }
    (CodingActivityKind::Thinking, "Thinking".to_string())
}

fn shimmer_wave_color(base: Color32, mid: Color32, peak: Color32, distance: f32, band: f32) -> Color32 {
    let t = 1.0 - (distance.abs() / band.max(1.0)).clamp(0.0, 1.0);
    if t > 0.65 {
        blend_color(mid, peak, (t - 0.65) / 0.35)
    } else {
        blend_color(base, mid, t / 0.65)
    }
}

fn paint_shimmer_line(painter: &egui::Painter, start: Pos2, end: Pos2, now: f64) {
    let len = (end.x - start.x).max(1.0);
    painter.line_segment([start, end], Stroke::new(1.0, CODING_DIVIDER));
    let cycle = 2.0_f64;
    let phase = ((now % cycle) / cycle) as f32;
    let band_w = (len * 0.32).clamp(72.0, 170.0);
    let center = start.x - band_w * 0.5 + phase * (len + band_w);
    let segs = 36usize;
    let seg_w = len / segs as f32;
    for i in 0..segs {
        let x0 = start.x + i as f32 * seg_w;
        let x1 = x0 + seg_w;
        if x1 < center - band_w || x0 > center + band_w {
            continue;
        }
        let mid = (x0 + x1) * 0.5;
        let col = shimmer_wave_color(CODING_DIVIDER, SHIMMER_LINE_MID, SHIMMER_LINE_PEAK, mid - center, band_w * 0.5);
        painter.rect_filled(
            Rect::from_min_max(pos2(x0, start.y - 0.6), pos2(x1 + 0.5, start.y + 0.6)),
            CornerRadius::ZERO,
            col,
        );
    }
}

fn paint_phase_icon(painter: &egui::Painter, kind: CodingActivityKind, center: Pos2, size: f32, col: Color32) {
    match kind {
        CodingActivityKind::Thinking => {
            let st = Stroke::new(1.25, col);
            painter.circle_stroke(pos2(center.x - size * 0.17, center.y - size * 0.08), size * 0.25, st);
            painter.circle_stroke(pos2(center.x + size * 0.17, center.y - size * 0.08), size * 0.25, st);
            painter.circle_stroke(pos2(center.x, center.y + size * 0.17), size * 0.27, st);
        }
        CodingActivityKind::Editing => paint_pencil(painter, center, size * 0.58, col),
        CodingActivityKind::Running => {
            let st = Stroke::new(1.3, col);
            let rect = Rect::from_center_size(center, vec2(size * 0.8, size * 0.64));
            painter.rect_stroke(rect, CornerRadius::same(2), st, StrokeKind::Inside);
            let x0 = center.x - size * 0.14;
            painter.line_segment([pos2(x0 - 3.0, center.y - 3.0), pos2(x0, center.y)], st);
            painter.line_segment([pos2(x0, center.y), pos2(x0 - 3.0, center.y + 3.0)], st);
            painter.line_segment([pos2(x0 + 2.5, center.y + 3.5), pos2(x0 + 8.0, center.y + 3.5)], st);
        }
        CodingActivityKind::Reading => paint_file_text(painter, center, size * 0.62, col),
    }
}

fn paint_bottom_fade(painter: &egui::Painter, rect: Rect, base: Color32) {
    if rect.height() <= 0.0 || rect.width() <= 0.0 {
        return;
    }
    let bands = 18;
    for i in 0..bands {
        let t0 = i as f32 / bands as f32;
        let t1 = (i + 1) as f32 / bands as f32;
        let y0 = rect.min.y + rect.height() * t0;
        let y1 = rect.min.y + rect.height() * t1;
        let alpha = ((t1 * t1) * 205.0).round() as u8;
        painter.rect_filled(
            Rect::from_min_max(pos2(rect.min.x, y0), pos2(rect.max.x, y1)),
            CornerRadius::ZERO,
            Color32::from_rgba_unmultiplied(base.r(), base.g(), base.b(), alpha),
        );
    }
}

// ---------------------------------------------------------------------------
// Cursor / Claude Code / Codex Structured Turn-Aware Feed Model
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolStepKind {
    Shell,
    FileRead,
    FileEdit,
    Browser,
    Computer,
    Search,
    Test,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolStepStatus {
    Running,
    Done,
    Error,
    Blocked,
}

#[derive(Debug, Clone)]
pub struct ToolStepData {
    pub id: usize,
    pub kind: ToolStepKind,
    pub label: String,
    pub summary: String,
    pub path_or_cmd: String,
    pub status: ToolStepStatus,
    pub added: u32,
    pub removed: u32,
    pub exit_code: Option<i32>,
    pub diff_lines: Vec<String>,
    pub output: String,
    pub started_at: Option<f64>,
    pub duration_secs: Option<f64>,
}

#[derive(Debug, Clone)]
pub enum CodingFeedItem {
    UserMessage(String),
    ThinkingBlock {
        id: usize,
        text: String,
        duration_secs: Option<f64>,
        active: bool,
    },
    StepGroup {
        id: usize,
        steps: Vec<ToolStepData>,
        total_secs: Option<f64>,
        all_done: bool,
    },
    AssistantMessage(String),
    Note {
        label: String,
        text: String,
        tone: Color32,
    },
    Screenshot {
        key: String,
        label: String,
        src: String,
    },
    FileCard(RunFile),
}

#[derive(Debug, Default)]
pub struct CodingFeed {
    pub items: Vec<CodingFeedItem>,
    pub stream_text: String,
    pub live_status: String,
}

fn classify_tool_step(body: &str) -> (ToolStepKind, &'static str, String) {
    // Events look like `run edit index.html — The model requested ...`; the
    // reason after the em dash is not part of the filename or command.
    let trimmed = body.trim();
    let trimmed = trimmed.split(" — ").next().unwrap_or(trimmed).trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("read ") || lower.starts_with("view ") || lower.starts_with("open ") || lower.starts_with("inspect ") {
        let p = trimmed.split_once(' ').map(|(_, r)| r.trim()).unwrap_or(trimmed).to_string();
        (ToolStepKind::FileRead, "Read", p)
    } else if lower.starts_with("write ") || lower.starts_with("edit ") || lower.starts_with("update ") || lower.starts_with("patch ") || lower.starts_with("create ") || lower.starts_with("append ") {
        let p = trimmed.split_once(' ').map(|(_, r)| r.trim()).unwrap_or(trimmed).to_string();
        (ToolStepKind::FileEdit, "Edit", p)
    } else if lower.starts_with("search ") || lower.starts_with("grep ") || lower.starts_with("find ") || lower.starts_with("glob ") {
        (ToolStepKind::Search, "Search", trimmed.to_string())
    } else if lower.starts_with("browse ") || lower.starts_with("browser ") || lower.starts_with("navigate ") || lower.starts_with("fetch ") {
        (ToolStepKind::Browser, "Browser", trimmed.to_string())
    } else if lower.starts_with("click ") || lower.starts_with("desktop ") || lower.starts_with("computer ") || lower.starts_with("screenshot ") || lower.starts_with("type ") {
        (ToolStepKind::Computer, "Computer", trimmed.to_string())
    } else if lower.starts_with("test ") || lower.starts_with("verify ") || lower.contains("cargo test") || lower.contains("npm test") || lower.contains("pytest") {
        (ToolStepKind::Test, "Test", trimmed.to_string())
    } else {
        (ToolStepKind::Shell, "Shell", trimmed.to_string())
    }
}

fn parse_line_counts(text: &str) -> (u32, u32, String) {
    let body = text.strip_prefix("lines ").unwrap_or(text).trim();
    let mut added = 0u32;
    let mut removed = 0u32;
    let mut hint_parts = Vec::new();
    for tok in body.split_whitespace() {
        if let Some(rest) = tok.strip_prefix('+') {
            if let Ok(n) = rest.parse::<u32>() {
                added = n;
                continue;
            }
        }
        if let Some(rest) = tok.strip_prefix('-') {
            if let Ok(n) = rest.parse::<u32>() {
                removed = n;
                continue;
            }
        }
        if tok.eq_ignore_ascii_case("lines") {
            continue;
        }
        hint_parts.push(tok);
    }
    (added, removed, hint_parts.join(" "))
}

fn find_step_mut<'a>(items: &'a mut [CodingFeedItem], hint: &str, prefer_last: bool) -> Option<&'a mut ToolStepData> {
    let h = hint.trim().to_ascii_lowercase();
    let mut found: Option<(usize, usize)> = None;
    if !h.is_empty() {
        'outer_hint: for (gi, it) in items.iter().enumerate().rev() {
            if let CodingFeedItem::StepGroup { steps, .. } = it {
                for (si, s) in steps.iter().enumerate().rev() {
                    let s_low = s.summary.to_ascii_lowercase();
                    let p_low = s.path_or_cmd.to_ascii_lowercase();
                    if s_low.contains(&h) || p_low.contains(&h) || h.contains(&p_low) {
                        found = Some((gi, si));
                        break 'outer_hint;
                    }
                }
            }
        }
    }
    if found.is_none() && !prefer_last {
        'outer_run: for (gi, it) in items.iter().enumerate().rev() {
            if let CodingFeedItem::StepGroup { steps, .. } = it {
                for (si, s) in steps.iter().enumerate().rev() {
                    if s.status == ToolStepStatus::Running {
                        found = Some((gi, si));
                        break 'outer_run;
                    }
                }
            }
        }
    }
    if found.is_none() {
        for (gi, it) in items.iter().enumerate().rev() {
            if let CodingFeedItem::StepGroup { steps, .. } = it {
                if !steps.is_empty() {
                    found = Some((gi, steps.len() - 1));
                    break;
                }
            }
        }
    }
    let (gi, si) = found?;
    match &mut items[gi] {
        CodingFeedItem::StepGroup { steps, .. } => steps.get_mut(si),
        _ => None,
    }
}

fn push_step_to_feed(items: &mut Vec<CodingFeedItem>, group_counter: &mut usize, step: ToolStepData) {
    if let Some(CodingFeedItem::StepGroup { steps, .. }) = items.last_mut() {
        steps.push(step);
    } else {
        *group_counter += 1;
        items.push(CodingFeedItem::StepGroup {
            id: *group_counter,
            steps: vec![step],
            total_secs: None,
            all_done: false,
        });
    }
}

fn close_active_thinking(items: &mut [CodingFeedItem], ts_secs: Option<f64>, started_map: &HashMap<usize, f64>) {
    for it in items.iter_mut().rev() {
        if let CodingFeedItem::ThinkingBlock { id, active, duration_secs, .. } = it {
            if *active {
                *active = false;
                if duration_secs.is_none() {
                    if let (Some(t0), Some(t1)) = (started_map.get(id).copied(), ts_secs) {
                        if t1 >= t0 {
                            *duration_secs = Some((t1 - t0).max(0.5));
                        }
                    }
                }
            }
            break;
        }
    }
}

fn append_thinking_delta(items: &mut Vec<CodingFeedItem>, think_counter: &mut usize, started_map: &mut HashMap<usize, f64>, ts_secs: Option<f64>, chunk: &str) {
    if let Some(CodingFeedItem::ThinkingBlock { text, active, .. }) = items.last_mut() {
        if *active {
            text.push_str(chunk);
            return;
        }
    }
    *think_counter += 1;
    let tid = *think_counter;
    if let Some(t) = ts_secs {
        started_map.insert(tid, t);
    }
    items.push(CodingFeedItem::ThinkingBlock {
        id: tid,
        text: chunk.to_string(),
        duration_secs: None,
        active: true,
    });
}

fn recompute_group_metadata(items: &mut [CodingFeedItem]) {
    for it in items.iter_mut() {
        if let CodingFeedItem::StepGroup { steps, total_secs, all_done, .. } = it {
            *all_done = !steps.is_empty() && steps.iter().all(|s| s.status != ToolStepStatus::Running);
            let sum: f64 = steps.iter().filter_map(|s| s.duration_secs).sum();
            *total_secs = (sum > 0.0).then_some(sum);
        }
    }
}

pub fn format_group_summary(steps: &[ToolStepData], total_secs: Option<f64>) -> String {
    let mut edits = 0usize;
    let mut reads = 0usize;
    let mut cmds = 0usize;
    let mut others = 0usize;
    for s in steps {
        match s.kind {
            ToolStepKind::FileEdit => edits += 1,
            ToolStepKind::FileRead => reads += 1,
            ToolStepKind::Shell | ToolStepKind::Test => cmds += 1,
            ToolStepKind::Browser | ToolStepKind::Computer | ToolStepKind::Search => others += 1,
        }
    }
    let mut parts = Vec::new();
    if edits > 0 {
        parts.push(format!("Edited {edits} file{}", if edits == 1 { "" } else { "s" }));
    }
    if reads > 0 {
        parts.push(format!("Read {reads} file{}", if reads == 1 { "" } else { "s" }));
    }
    if cmds > 0 {
        parts.push(format!("Ran {cmds} command{}", if cmds == 1 { "" } else { "s" }));
    }
    if others > 0 {
        parts.push(format!("{others} action{}", if others == 1 { "" } else { "s" }));
    }
    let work_prefix = total_secs
        .map(|s| format!("Worked for {}", format_duration_short(s)))
        .unwrap_or_else(|| format!("{} step{}", steps.len(), if steps.len() == 1 { "" } else { "s" }));
    if parts.is_empty() {
        work_prefix
    } else {
        format!("{work_prefix} · {}", parts.join(" · "))
    }
}

pub fn build_coding_feed(run: &Run, events: &[RunEvent], frames: &[RunFrame]) -> CodingFeed {
    let mut feed = CodingFeed::default();
    let mut step_counter = 0usize;
    let mut group_counter = 0usize;
    let mut think_counter = 0usize;
    let mut think_started: HashMap<usize, f64> = HashMap::new();
    let mut last_output_step_id: Option<usize> = None;

    for ev in events {
        let text = ev.text.as_str();
        if text.trim().is_empty() {
            continue;
        }
        let ts = parse_iso_secs(&ev.t);

        if text == "activity reasoning-reset" {
            if let Some(CodingFeedItem::ThinkingBlock { text: t, active: true, .. }) = feed.items.last_mut() {
                t.clear();
            }
            continue;
        }
        if text == "activity reasoning" {
            append_thinking_delta(&mut feed.items, &mut think_counter, &mut think_started, ts, "");
            feed.live_status = "Thinking…".into();
            continue;
        }
        if let Some(rest) = text.strip_prefix("activity reasoning-delta ") {
            let chunk = serde_json::from_str::<String>(rest).unwrap_or_else(|_| rest.to_string());
            append_thinking_delta(&mut feed.items, &mut think_counter, &mut think_started, ts, &chunk);
            feed.live_status = "Thinking…".into();
            continue;
        }
        if text == "activity content" {
            close_active_thinking(&mut feed.items, ts, &think_started);
            feed.live_status = "Writing…".into();
            continue;
        }
        if text == "activity tool" {
            close_active_thinking(&mut feed.items, ts, &think_started);
            feed.live_status = "Preparing action…".into();
            continue;
        }

        if let Some(rest) = text.strip_prefix("live-chat ") {
            close_active_thinking(&mut feed.items, ts, &think_started);
            if let Ok(v) = serde_json::from_str::<Value>(rest) {
                if let Some(content) = v.get("content").and_then(|x| x.as_str()).filter(|s| !s.trim().is_empty()) {
                    if v.get("role").and_then(|x| x.as_str()) == Some("user") {
                        feed.items.push(CodingFeedItem::UserMessage(content.trim().to_string()));
                    } else {
                        feed.items.push(CodingFeedItem::AssistantMessage(content.trim().to_string()));
                    }
                }
            }
            continue;
        }

        if let Some(rest) = text.strip_prefix("file ") {
            if let Ok(rf) = serde_json::from_str::<RunFile>(rest) {
                feed.items.push(CodingFeedItem::FileCard(rf));
            }
            continue;
        }

        if let Some(src) = text.strip_prefix("browseshot ") {
            let trimmed = src.trim();
            if !trimmed.is_empty() {
                close_active_thinking(&mut feed.items, ts, &think_started);
                feed.items.push(CodingFeedItem::Screenshot {
                    key: format!("browseshot:{}:{}", run.run_id, ev.i),
                    label: "Browser screenshot".to_string(),
                    src: trimmed.to_string(),
                });
            }
            continue;
        }

        if let Some(src) = text.strip_prefix("screenshot ") {
            let trimmed = src.trim();
            if trimmed.starts_with("data:image/")
                || trimmed.starts_with("/api/")
                || trimmed.starts_with("http://")
                || trimmed.starts_with("https://")
            {
                close_active_thinking(&mut feed.items, ts, &think_started);
                feed.items.push(CodingFeedItem::Screenshot {
                    key: format!("screenshot:{}:{}", run.run_id, ev.i),
                    label: "Screenshot".to_string(),
                    src: trimmed.to_string(),
                });
                continue;
            }
        }

        if let Some(chunk) = text.strip_prefix("tdelta ") {
            close_active_thinking(&mut feed.items, ts, &think_started);
            if feed.stream_text.is_empty() && (chunk.trim().is_empty() || chunk.trim_start().starts_with('{')) {
                continue;
            }
            feed.stream_text.push_str(chunk);
            continue;
        }

        if let Some(chunk) = text.strip_prefix("thought ").or_else(|| text.strip_prefix("rdelta ")) {
            if !chunk.is_empty() {
                append_thinking_delta(&mut feed.items, &mut think_counter, &mut think_started, ts, chunk);
                feed.live_status = "Thinking…".into();
            }
            continue;
        }

        if let Some(prose) = text.strip_prefix("say ") {
            close_active_thinking(&mut feed.items, ts, &think_started);
            let trimmed = prose.trim();
            feed.stream_text.clear();
            feed.live_status.clear();
            if trimmed.is_empty() {
                continue;
            }
            let is_dup = matches!(
                feed.items.last(),
                Some(CodingFeedItem::AssistantMessage(prev)) if prev.trim() == trimmed
            );
            if !is_dup {
                feed.items.push(CodingFeedItem::AssistantMessage(trimmed.to_string()));
            }
            continue;
        }

        if let Some(u_msg) = text.strip_prefix("user-msg ") {
            close_active_thinking(&mut feed.items, ts, &think_started);
            let trimmed = u_msg.trim();
            if trimmed.is_empty() {
                continue;
            }
            if feed.items.is_empty() && trimmed == run.goal.trim() {
                continue;
            }
            feed.items.push(CodingFeedItem::UserMessage(trimmed.to_string()));
            continue;
        }

        if let Some(fin) = text.strip_prefix("run finished:") {
            close_active_thinking(&mut feed.items, ts, &think_started);
            if !feed.stream_text.trim().is_empty() {
                feed.items.push(CodingFeedItem::AssistantMessage(feed.stream_text.trim().to_string()));
            }
            feed.stream_text.clear();
            feed.live_status.clear();
            let status = fin.trim();
            if matches!(status, "failed" | "error") {
                feed.items.push(CodingFeedItem::Note {
                    label: "Failed".into(),
                    text: status.to_string(),
                    tone: ACCENT_RED(),
                });
            }
            continue;
        }

        if text.starts_with("lines ") {
            let (added, removed, hint) = parse_line_counts(text);
            if let Some(step) = find_step_mut(&mut feed.items, &hint, true) {
                step.added = added;
                step.removed = removed;
            }
            continue;
        }

        let (tag, body) = match text.find(' ') {
            Some(pos) => (&text[..pos], text[pos + 1..].trim()),
            None => (text.trim(), ""),
        };

        match tag {
            "think" | "activity" => {
                if !body.is_empty() {
                    feed.live_status = body.to_string();
                }
            }
            "verify" => {
                feed.live_status = if body.is_empty() { "Verifying locally…".into() } else { body.to_string() };
            }
            "run" => {
                close_active_thinking(&mut feed.items, ts, &think_started);
                step_counter += 1;
                let (kind, label, path_or_cmd) = classify_tool_step(body);
                feed.live_status = format!("{label}…");
                last_output_step_id = Some(step_counter);
                push_step_to_feed(
                    &mut feed.items,
                    &mut group_counter,
                    ToolStepData {
                        id: step_counter,
                        kind,
                        label: label.to_string(),
                        summary: path_or_cmd.clone(),
                        path_or_cmd,
                        status: ToolStepStatus::Running,
                        added: 0,
                        removed: 0,
                        exit_code: None,
                        diff_lines: Vec::new(),
                        output: String::new(),
                        started_at: ts,
                        duration_secs: None,
                    },
                );
            }
            "ok" | "error" | "denied" | "blocked" => {
                let next_status = match tag {
                    "ok" => ToolStepStatus::Done,
                    "denied" | "blocked" => ToolStepStatus::Blocked,
                    _ => ToolStepStatus::Error,
                };
                if let Some(step) = find_step_mut(&mut feed.items, body, false) {
                    step.status = next_status;
                    if step.duration_secs.is_none() {
                        if let (Some(t0), Some(t1)) = (step.started_at, ts) {
                            if t1 >= t0 {
                                step.duration_secs = Some((t1 - t0).max(0.2));
                            }
                        }
                    }
                    last_output_step_id = Some(step.id);
                    feed.live_status = "Reviewing result…".into();
                } else if tag != "ok" && !body.is_empty() {
                    let tone = if tag == "error" { ACCENT_RED() } else { ACCENT_AMBER() };
                    feed.items.push(CodingFeedItem::Note {
                        label: tag.to_ascii_uppercase(),
                        text: body.to_string(),
                        tone,
                    });
                }
            }
            "out" => {
                let target_idx = last_output_step_id.and_then(|tid| {
                    feed.items.iter().enumerate().rev().find_map(|(gi, it)| match it {
                        CodingFeedItem::StepGroup { steps, .. } => {
                            steps.iter().position(|s| s.id == tid).map(|si| (gi, si))
                        }
                        _ => None,
                    })
                });
                let step_opt = match target_idx {
                    Some((gi, si)) => match &mut feed.items[gi] {
                        CodingFeedItem::StepGroup { steps, .. } => steps.get_mut(si),
                        _ => None,
                    },
                    None => find_step_mut(&mut feed.items, "", true),
                };
                if let Some(step) = step_opt {
                    let clipped: String = if body.chars().count() > 2800 {
                        format!("{}…\n(truncated)", body.chars().take(2800).collect::<String>())
                    } else {
                        body.to_string()
                    };
                    step.output = clipped;
                }
            }
            "evidence" => {
                let passed = ev
                    .typed
                    .as_ref()
                    .and_then(|t| t.get("passed"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or_else(|| body.contains("PASS"));
                if !passed {
                    feed.items.push(CodingFeedItem::Note {
                        label: "Check failed".into(),
                        text: body.to_string(),
                        tone: ACCENT_RED(),
                    });
                }
            }
            "recover" | "replan" => {
                feed.live_status = "Adjusting approach…".into();
            }
            "plan" | "step" | "todo" | "decision" | "problem" | "resolved" | "checkpoint"
            | "queued" | "steered" | "branch" | "approval" | "plan-review" | "ask-user"
            | "stopped" => {}
            _ => {}
        }
    }

    // Apply typed native frames (exit codes, inline diffs, file_read, test status).
    for fr in frames {
        let Some(tp) = fr.typed.as_ref().and_then(|v| v.as_object()) else { continue };
        let ftype = tp.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match ftype {
            "command_finished" => {
                let cmd = tp.get("command").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(step) = find_step_mut(&mut feed.items, cmd, true) {
                    if let Some(ok) = tp.get("ok").and_then(|v| v.as_bool()) {
                        step.status = if ok { ToolStepStatus::Done } else { ToolStepStatus::Error };
                    }
                    if let Some(code) = tp.get("exitCode").and_then(|v| v.as_i64()) {
                        step.exit_code = Some(code as i32);
                    }
                }
            }
            "file_changed" | "file_edited" => {
                let path = tp.get("path").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(step) = find_step_mut(&mut feed.items, path, true) {
                    if let Some(a) = tp.get("added").and_then(|v| v.as_u64()) {
                        step.added = a as u32;
                    }
                    if let Some(r) = tp.get("removed").and_then(|v| v.as_u64()) {
                        step.removed = r as u32;
                    }
                    if let Some(diff_arr) = tp.get("diff").and_then(|v| v.as_array()) {
                        step.diff_lines = diff_arr
                            .iter()
                            .filter_map(|v| v.as_str().map(String::from))
                            .collect();
                    }
                }
            }
            "test_finished" => {
                let cmd = tp.get("command").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(step) = find_step_mut(&mut feed.items, cmd, true) {
                    let passed = tp.get("status").and_then(|v| v.as_str()) == Some("passed");
                    step.status = if passed { ToolStepStatus::Done } else { ToolStepStatus::Error };
                }
            }
            "file_read" => {
                if let Some(path) = tp.get("path").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                    let already = feed.items.iter().any(|it| match it {
                        CodingFeedItem::StepGroup { steps, .. } => steps.iter().any(|s| s.kind == ToolStepKind::FileRead && s.path_or_cmd == path),
                        _ => false,
                    });
                    if !already {
                        step_counter += 1;
                        push_step_to_feed(
                            &mut feed.items,
                            &mut group_counter,
                            ToolStepData {
                                id: step_counter,
                                kind: ToolStepKind::FileRead,
                                label: "Read".into(),
                                summary: format!("read {path}"),
                                path_or_cmd: path.to_string(),
                                status: ToolStepStatus::Done,
                                added: 0,
                                removed: 0,
                                exit_code: None,
                                diff_lines: Vec::new(),
                                output: String::new(),
                                started_at: parse_iso_secs(&fr.t),
                                duration_secs: Some(0.4),
                            },
                        );
                    }
                }
            }
            _ => {}
        }
    }

    recompute_group_metadata(&mut feed.items);

    if !run.is_running() {
        close_active_thinking(&mut feed.items, None, &think_started);
        if !feed.stream_text.trim().is_empty() {
            feed.items.push(CodingFeedItem::AssistantMessage(feed.stream_text.trim().to_string()));
            feed.stream_text.clear();
        }
        feed.live_status.clear();
        if let Some(summary) = run.report.as_ref().map(|r| r.summary.trim()).filter(|s| !s.is_empty()) {
            let has_reply = feed.items.iter().rev().take_while(|item| !matches!(item, CodingFeedItem::UserMessage(_)))
                .any(|item| matches!(item, CodingFeedItem::AssistantMessage(_)));
            if !has_reply {
                feed.items.push(CodingFeedItem::AssistantMessage(summary.to_string()));
            }
        }
    }

    feed
}

// ---------------------------------------------------------------------------
// Specialist (subagent) tracking for the coding stream
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default)]
pub struct SpecialistTraceEntry {
    pub at: String,
    pub text: String,
}

#[derive(Debug, Default)]
pub struct SpecialistJob {
    pub id: String,
    pub name: String,
    pub task: String,
    pub status: String,
    pub phase: String,
    pub current: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub context_tokens: Option<f64>,
    pub turn: Option<i64>,
    pub trace: Vec<SpecialistTraceEntry>,
    pub feed: CodingFeed,
}

impl SpecialistJob {
    pub fn is_active(&self) -> bool {
        matches!(self.status.as_str(), "queued" | "running")
            || (self.status.is_empty()
                && matches!(self.phase.as_str(), "working" | "reasoning" | "tool" | "waiting"))
    }

    pub fn phase_label(&self) -> &'static str {
        match self.phase.as_str() {
            "working" => "Working",
            "reasoning" => "Reasoning",
            "tool" => "Using a tool",
            "waiting" => "Waiting",
            "blocked" => "Blocked",
            "complete" => "Complete",
            "failed" => "Failed",
            "cancelled" => "Cancelled",
            _ => match self.status.as_str() {
                "queued" => "Waiting",
                "running" => "Working",
                "completed" => "Complete",
                "failed" => "Failed",
                "cancelled" => "Cancelled",
                _ => "Idle",
            },
        }
    }
}

fn push_specialist_trace(trace: &mut Vec<SpecialistTraceEntry>, at: &str, text: &str) {
    let text = text.trim();
    if text.is_empty() {
        return;
    }
    if trace.last().is_some_and(|last| last.text == text) {
        return;
    }
    trace.push(SpecialistTraceEntry { at: at.to_string(), text: text.to_string() });
    if trace.len() > 400 {
        let drop_n = trace.len() - 400;
        trace.drain(0..drop_n);
    }
}

/// Build the live list of delegated specialists for one run from the run's own
/// event stream, including a per-specialist feed with the same event vocabulary
/// as the coding agent (tool steps, diffs, streamed text, notes).
pub fn build_specialist_jobs(run: &Run, events: &[RunEvent]) -> Vec<SpecialistJob> {
    let mut jobs: Vec<SpecialistJob> = Vec::new();
    let mut structured_names: HashSet<String> = HashSet::new();
    let mut stream: HashMap<usize, Vec<RunEvent>> = HashMap::new();

    for ev in events {
        let text = ev.text.as_str();
        if let Some(rest) = text.strip_prefix("subagent-state ") {
            let Ok(v) = serde_json::from_str::<Value>(rest) else { continue };
            let (Some(id), Some(name)) = (
                v.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()),
                v.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()),
            ) else {
                continue;
            };
            let idx = match jobs.iter().position(|job| job.id == id) {
                Some(pos) => pos,
                None => {
                    jobs.push(SpecialistJob { id: id.to_string(), name: name.to_string(), ..Default::default() });
                    jobs.len() - 1
                }
            };
            let job = &mut jobs[idx];
            job.name = name.to_string();
            if let Some(s) = v.get("task").and_then(Value::as_str) {
                job.task = s.to_string();
            }
            if let Some(s) = v.get("status").and_then(Value::as_str) {
                job.status = s.to_string();
            }
            if let Some(s) = v.get("phase").and_then(Value::as_str) {
                job.phase = s.to_string();
            }
            if let Some(s) = v.get("current").and_then(Value::as_str) {
                job.current = s.to_string();
            }
            if let Some(s) = v.get("startedAt").and_then(Value::as_str) {
                job.started_at = Some(s.to_string());
            }
            if let Some(s) = v.get("finishedAt").and_then(Value::as_str) {
                job.finished_at = Some(s.to_string());
            }
            if let Some(n) = v.get("contextTokens").and_then(Value::as_f64) {
                job.context_tokens = Some(n);
            }
            if let Some(n) = v.get("turn").and_then(Value::as_i64) {
                job.turn = Some(n);
            }
            structured_names.insert(name.to_string());
            if let Some(activity) = v.get("activity").and_then(Value::as_str) {
                let at = v.get("at").and_then(Value::as_str).unwrap_or(ev.t.as_str());
                push_specialist_trace(&mut job.trace, at, activity);
            }
            continue;
        }
        let Some(rest) = text.strip_prefix("subagent ") else { continue };
        let name_end = rest.find(|c: char| c == ' ' || c == ':').unwrap_or(rest.len());
        let name = &rest[..name_end];
        if name.is_empty() {
            continue;
        }
        let tail = &rest[name_end..];
        if let Some(line) = tail.strip_prefix(':') {
            let line = line.trim_start();
            if line.is_empty() {
                continue;
            }
            let Some(idx) = jobs.iter().rposition(|job| job.name == name) else { continue };
            if !structured_names.contains(name) {
                push_specialist_trace(&mut jobs[idx].trace, &ev.t, line);
            }
            stream.entry(idx).or_default().push(RunEvent {
                i: ev.i,
                t: ev.t.clone(),
                text: line.to_string(),
                typed: ev.typed.clone(),
            });
            continue;
        }
        // Lifecycle fallback: `subagent <name> [status] <job-id> — detail`
        let tail = tail.trim_start();
        let (status_tag, after_tag) = if let Some(inner) = tail.strip_prefix('[') {
            match inner.split_once(']') {
                Some((status, rest)) => (Some(status.trim().to_ascii_lowercase()), rest.trim_start()),
                None => (None, tail),
            }
        } else {
            (None, tail)
        };
        let mut after = after_tag;
        let mut job_id: Option<String> = None;
        if status_tag.is_some() {
            let end = after.find(|c: char| c == ' ' || c == '—').unwrap_or(after.len());
            let tok = after[..end].trim();
            if !tok.is_empty() {
                job_id = Some(tok.to_string());
                after = after[end..].trim_start().trim_start_matches('—').trim_start();
            }
        }
        let id = job_id.unwrap_or_else(|| format!("{name}-legacy"));
        let idx = if let Some(pos) = jobs.iter().position(|job| job.id == id) {
            pos
        } else if let Some(pos) = jobs.iter().rposition(|job| job.name == name) {
            pos
        } else {
            jobs.push(SpecialistJob { id, name: name.to_string(), ..Default::default() });
            jobs.len() - 1
        };
        let job = &mut jobs[idx];
        if let Some(tag) = status_tag.as_deref() {
            let (status, phase) = match tag {
                "queued" => ("queued", "waiting"),
                "running" => ("running", "working"),
                "completed" | "complete" => ("completed", "complete"),
                "failed" => ("failed", "failed"),
                "cancelled" | "canceled" => ("cancelled", "cancelled"),
                "blocked" | "paused" => ("blocked", "blocked"),
                _ => ("", ""),
            };
            if !status.is_empty() {
                job.status = status.to_string();
                job.phase = phase.to_string();
            }
        }
        if !structured_names.contains(name) {
            push_specialist_trace(&mut job.trace, &ev.t, after);
        }
    }

    for (idx, job) in jobs.iter_mut().enumerate() {
        let job_events = stream.remove(&idx).unwrap_or_default();
        let active = job.is_active();
        let synthetic = Run {
            run_id: format!("{}-subagent-{}", run.run_id, job.id),
            goal: job.task.clone(),
            status: if active { "running".to_string() } else { "completed".to_string() },
            ..Default::default()
        };
        let mut feed = build_coding_feed(&synthetic, &job_events, &[]);
        if active && feed.live_status.is_empty() {
            feed.live_status = if !job.current.trim().is_empty() {
                job.current.clone()
            } else {
                job.phase_label().to_string()
            };
        }
        job.feed = feed;
    }
    jobs
}

fn specialist_accent(id: &str) -> Color32 {
    let seed: u32 = id.bytes().fold(0u32, |acc, b| acc.wrapping_add(b as u32));
    match seed % 4 {
        0 => ACCENT_COBALT(),
        1 => Color32::from_rgb(0x9c, 0x6d, 0xf2),
        2 => ACCENT_AMBER(),
        _ => ACCENT_GREEN(),
    }
}

fn clip_label(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        text.to_string()
    } else {
        let mut out: String = text.chars().take(max_chars.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

fn specialist_elapsed_secs(job: &SpecialistJob) -> Option<f64> {
    let start = parse_iso_secs(job.started_at.as_deref()?)?;
    let end = match job.finished_at.as_deref().and_then(parse_iso_secs) {
        Some(t) => t,
        None if job.is_active() => std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_secs_f64(),
        None => start,
    };
    Some((end - start).max(0.0))
}

fn render_specialist_list(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    jobs: &[SpecialistJob],
    time: f64,
) {
    let active_count = jobs.iter().filter(|job| job.is_active()).count();
    let mut choice: Option<Option<String>> = None;
    ui.horizontal_wrapped(|ui| {
        ui.label(egui::RichText::new("SPECIALISTS").font(bold_font(9.0)).color(TEXT_FAINT()));
        let summary = if active_count > 0 {
            format!("{active_count} active · {} total", jobs.len())
        } else {
            format!("{} finished", jobs.len())
        };
        ui.label(egui::RichText::new(summary).font(regular_font(10.0)).color(TEXT_FAINT()));
        let main_selected = state.selected_specialist_job.is_none();
        let label = if main_selected { "Main agent" } else { "Back to main" };
        let btn = egui::Button::new(
            egui::RichText::new(label)
                .font(if main_selected { regular_font(10.5) } else { medium_font(10.5) })
                .color(if main_selected { TEXT_MUTED() } else { TEXT_PRIMARY() }),
        )
        .fill(if main_selected { Color32::TRANSPARENT } else { BG_ELEVATED() })
        .corner_radius(CornerRadius::same(7));
        if ui.add(btn).on_hover_text("Show the main coding agent stream").clicked() {
            choice = Some(None);
        }
    });
    ui.add_space(8.0);
    if jobs.is_empty() {
        ui.label(
            egui::RichText::new("No delegated specialists yet. They will appear here when the coding agent starts one.")
                .font(regular_font(11.5))
                .color(TEXT_MUTED()),
        );
        return;
    }
    egui::ScrollArea::vertical()
        .id_salt("specialist_drawer_scroll")
        .auto_shrink([false, false])
        .show(ui, |ui| {
            for job in jobs {
                let selected = state.selected_specialist_job.as_deref() == Some(job.id.as_str());
                let accent = specialist_accent(&job.id);
                let active = job.is_active();
                let subtitle = if active && !job.current.trim().is_empty() {
                    job.current.trim().to_string()
                } else {
                    job.phase_label().to_string()
                };
                let card_inner_w = (ui.available_width() - 20.0).max(120.0);
                let text_w = (card_inner_w - 38.0).max(70.0);
                let frame = egui::Frame::NONE
                    .fill(if selected { BG_ELEVATED() } else { BG_CARD() })
                    .stroke(Stroke::new(
                        1.0,
                        if selected { accent } else if active { with_alpha(accent, 150) } else { BORDER_SUBTLE() },
                    ))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::same(10))
                    .show(ui, |ui| {
                        ui.set_width(card_inner_w);
                        ui.horizontal(|ui| {
                            let (ir, _) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::hover());
                            let center = ir.center();
                            ui.painter().circle_filled(center, 13.0, with_alpha(accent, 46));
                            if active {
                                paint_spinner(ui.painter(), center, 16.0, accent, time);
                                ui.ctx().request_repaint();
                            } else {
                                ui.painter().circle_stroke(center, 13.0, Stroke::new(1.0, with_alpha(accent, 150)));
                            }
                            let initial = job
                                .name
                                .chars()
                                .next()
                                .map(|c| c.to_uppercase().to_string())
                                .unwrap_or_else(|| "?".to_string());
                            ui.painter().text(center, Align2::CENTER_CENTER, initial, bold_font(11.0), accent);
                            ui.vertical(|ui| {
                                ui.set_width(text_w);
                                ui.add(
                                    egui::Label::new(
                                        egui::RichText::new(&job.name)
                                            .font(bold_font(11.8))
                                            .color(if selected || active { TEXT_PRIMARY() } else { TEXT_SECONDARY() }),
                                    )
                                    .truncate(),
                                );
                                ui.add(
                                    egui::Label::new(
                                        egui::RichText::new(clip_label(&subtitle, 38))
                                            .font(regular_font(10.2))
                                            .color(if active { TEXT_SECONDARY() } else { TEXT_MUTED() }),
                                    )
                                    .truncate(),
                                );
                                let mut meta = vec![job.phase_label().to_string()];
                                if let Some(elapsed) = specialist_elapsed_secs(job) {
                                    meta.push(format_duration_short(elapsed));
                                }
                                if !job.feed.items.is_empty() {
                                    meta.push(format!("{} feed items", job.feed.items.len()));
                                }
                                ui.add(
                                    egui::Label::new(
                                        egui::RichText::new(meta.join(" · "))
                                            .font(mono_font(9.5))
                                            .color(TEXT_FAINT()),
                                    )
                                    .truncate(),
                                );
                            });
                        });
                    });
                let resp = ui.interact(
                    frame.response.rect,
                    Id::new(("specialist_drawer_card", &job.id)),
                    Sense::click(),
                );
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if resp.clicked() {
                    choice = Some(Some(job.id.clone()));
                }
                ui.add_space(6.0);
            }
        });
    if let Some(next) = choice {
        let changed = state.selected_specialist_job != next;
        state.selected_specialist_job = next;
        if changed {
            state.pin_to_bottom = true;
            state.jump_to_bottom_now = true;
        }
    }
}

fn render_specialist_header(ui: &mut egui::Ui, job: &SpecialistJob, content_w: f32, left_pad: f32, time: f64) {
    let accent = specialist_accent(&job.id);
    ui.horizontal(|ui| {
        ui.add_space(left_pad);
        ui.vertical(|ui| {
            ui.set_width(content_w);
            ui.horizontal(|ui| {
                let (avatar_rect, _) = ui.allocate_exact_size(vec2(34.0, 34.0), Sense::hover());
                let center = avatar_rect.center();
                ui.painter().circle_filled(center, 16.0, with_alpha(accent, 46));
                if job.is_active() {
                    paint_spinner(ui.painter(), center, 19.0, accent, time);
                } else {
                    ui.painter().circle_stroke(center, 16.0, Stroke::new(1.2, with_alpha(accent, 170)));
                }
                let initial = job
                    .name
                    .chars()
                    .next()
                    .map(|c| c.to_uppercase().to_string())
                    .unwrap_or_else(|| "?".to_string());
                ui.painter().text(center, Align2::CENTER_CENTER, initial, bold_font(13.5), accent);
                ui.add_space(6.0);
                ui.vertical(|ui| {
                    ui.label(egui::RichText::new(&job.name).font(bold_font(15.0)).color(TEXT_PRIMARY()));
                    ui.label(
                        egui::RichText::new(format!("Specialist · {}", job.phase_label()))
                            .font(regular_font(10.5))
                            .color(if job.is_active() { accent } else { TEXT_MUTED() }),
                    );
                });
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if let Some(elapsed) = specialist_elapsed_secs(job) {
                        ui.label(
                            egui::RichText::new(format_duration_short(elapsed))
                                .font(mono_font(10.0))
                                .color(TEXT_FAINT()),
                        )
                        .on_hover_text("Elapsed time");
                    }
                });
            });
            ui.add_space(8.0);
            ui.label(egui::RichText::new("ASSIGNMENT").font(bold_font(9.0)).color(TEXT_FAINT()));
            ui.add_space(2.0);
            ui.add(
                egui::Label::new(egui::RichText::new(&job.task).font(regular_font(12.5)).color(TEXT_SECONDARY()))
                    .selectable(true)
                    .wrap(),
            );
            let mut parts: Vec<String> = Vec::new();
            if !job.current.trim().is_empty() {
                parts.push(format!("Current: {}", job.current.trim()));
            }
            if let Some(tokens) = job.context_tokens {
                let shown = if tokens >= 1000.0 {
                    format!("{:.1}k", tokens / 1000.0)
                } else {
                    format!("{}", tokens.round() as i64)
                };
                parts.push(format!("Context ≈{shown} tokens"));
            }
            if let Some(turn) = job.turn {
                parts.push(format!("Turn {turn}"));
            }
            if !parts.is_empty() {
                ui.add_space(4.0);
                ui.label(egui::RichText::new(parts.join(" · ")).font(regular_font(10.5)).color(TEXT_MUTED()));
            }
            if job.feed.items.is_empty() && job.feed.stream_text.trim().is_empty() && !job.trace.is_empty() {
                ui.add_space(8.0);
                ui.label(egui::RichText::new("ACTIVITY").font(bold_font(9.0)).color(TEXT_FAINT()));
                ui.add_space(2.0);
                let recent: Vec<&SpecialistTraceEntry> = job.trace.iter().rev().take(8).collect();
                for entry in recent.into_iter().rev() {
                    ui.horizontal_wrapped(|ui| {
                        let when = parse_iso_secs(&entry.at)
                            .map(|secs| {
                                let day = secs.rem_euclid(86400.0) as i64;
                                format!("{:02}:{:02}:{:02}", day / 3600, (day % 3600) / 60, day % 60)
                            })
                            .unwrap_or_default();
                        if !when.is_empty() {
                            ui.label(egui::RichText::new(when).font(mono_font(9.5)).color(TEXT_FAINT()));
                        }
                        ui.label(egui::RichText::new(&entry.text).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                    });
                }
            }
        });
    });
    ui.add_space(10.0);
}

// ---------------------------------------------------------------------------
// Custom Crisp Vector Helpers (Spinner, Active Pulse Icon, Live Code Block)
// ---------------------------------------------------------------------------

fn paint_spinner(painter: &egui::Painter, center: Pos2, radius: f32, col: Color32, time: f64) {
    let start = (time * 5.2) as f32;
    let sweep = std::f32::consts::PI * 1.3;
    let steps = 14;
    let pts: Vec<Pos2> = (0..=steps)
        .map(|i| {
            let a = start + (i as f32 / steps as f32) * sweep;
            pos2(center.x + a.cos() * radius, center.y + a.sin() * radius)
        })
        .collect();
    for w in pts.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.5, col));
    }
}

fn paint_chevron(painter: &egui::Painter, center: Pos2, size: f32, expanded: bool, col: Color32) {
    let s = Stroke::new(1.35, col);
    if expanded {
        painter.line_segment([pos2(center.x - size * 0.9, center.y - size * 0.45), pos2(center.x, center.y + size * 0.5)], s);
        painter.line_segment([pos2(center.x, center.y + size * 0.5), pos2(center.x + size * 0.9, center.y - size * 0.45)], s);
    } else {
        painter.line_segment([pos2(center.x - size * 0.45, center.y - size * 0.9), pos2(center.x + size * 0.5, center.y)], s);
        painter.line_segment([pos2(center.x + size * 0.5, center.y), pos2(center.x - size * 0.45, center.y + size * 0.9)], s);
    }
}

fn paint_down_arrow(painter: &egui::Painter, center: Pos2, size: f32, col: Color32) {
    let s = Stroke::new(1.35, col);
    painter.line_segment([pos2(center.x, center.y - size), pos2(center.x, center.y + size * 0.85)], s);
    painter.line_segment([pos2(center.x - size * 0.72, center.y + size * 0.15), pos2(center.x, center.y + size * 0.92)], s);
    painter.line_segment([pos2(center.x + size * 0.72, center.y + size * 0.15), pos2(center.x, center.y + size * 0.92)], s);
}

fn paint_active_agent_dot(ctx: &egui::Context, painter: &egui::Painter, center: Pos2, size: f32, time: f64) {
    let pulse = ((time * 3.8).sin() as f32) * 0.5 + 0.5;
    painter.circle_stroke(
        center,
        size * 0.68 + pulse * 2.5,
        Stroke::new(1.2, with_alpha(TEXT_SECONDARY(), (30.0 + pulse * 65.0) as u8)),
    );
    let r = Rect::from_center_size(center, vec2(size + 4.0, size + 4.0));
    paint_agent_avatar(ctx, painter, r, None, AvatarExpression::Thinking, time, 0.0);
    ctx.request_repaint();
}

fn render_flat_code_block(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    key: String,
    lang: &str,
    content: &str,
    width: f32,
    time: f64,
) {
    let copied = state.copied_hint.as_ref().is_some_and(|(k, t)| k == &key && time - t < 1.8);
    let w = width.max(180.0);
    egui::Frame::NONE
        .fill(BG_INPUT())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(9))
        .show(ui, |ui| {
            ui.set_width(w);
            ui.vertical(|ui| {
                ui.spacing_mut().item_spacing.y = 0.0;
                // Flat header bar (language/filename + icon-only Copy button)
                let (hdr, _) = ui.allocate_exact_size(vec2(w, 28.0), Sense::empty());
                ui.painter().rect_filled(
                    hdr,
                    CornerRadius { nw: 9, ne: 9, sw: 0, se: 0 },
                    BG_CARD(),
                );
                ui.painter().line_segment(
                    [pos2(hdr.min.x, hdr.max.y - 0.5), pos2(hdr.max.x, hdr.max.y - 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                let title = if lang.trim().is_empty() { "code" } else { lang.trim() };
                ui.painter().text(
                    pos2(hdr.min.x + 11.0, hdr.center().y),
                    Align2::LEFT_CENTER,
                    title,
                    mono_font(10.5),
                    TEXT_MUTED(),
                );
                let cp_r = Rect::from_center_size(pos2(hdr.max.x - 16.0, hdr.center().y), vec2(22.0, 22.0));
                let cp_resp = ui.interact(cp_r, Id::new(("code_cp_hdr", &key)), Sense::click());
                if cp_resp.hovered() {
                    ui.painter().rect_filled(cp_r, CornerRadius::same(5), BG_ELEVATED());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if copied {
                    paint_check(ui.painter(), cp_r.center(), 11.0, ACCENT_GREEN());
                } else {
                    paint_copy(ui.painter(), cp_r.center(), 11.0, if cp_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                }
                if cp_resp.on_hover_text(if copied { "Copied" } else { "Copy" }).clicked() {
                    ui.ctx().copy_text(content.to_string());
                    state.copied_hint = Some((key, time));
                }

                // Code body
                egui::Frame::NONE
                    .inner_margin(egui::Margin::symmetric(12, 10))
                    .show(ui, |ui| {
                        ui.set_width((w - 24.0).max(120.0));
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(content)
                                    .font(mono_font(11.8))
                                    .color(TEXT_PRIMARY()),
                            )
                            .selectable(true)
                            .wrap(),
                        );
                    });
            });
        });
}

#[allow(clippy::too_many_arguments)]
fn render_coding_prose_and_code(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    id_prefix: &str,
    raw: &str,
    md_style: &MarkdownStyle,
    content_w: f32,
    is_streaming: bool,
    time: f64,
) {
    let mut text_buf = String::new();
    let mut in_fence = false;
    let mut fence_lang = String::new();
    let mut fence_buf = String::new();
    let mut idx = 0usize;

    let flush_text = |ui: &mut egui::Ui, buf: &mut String| {
        if !buf.trim().is_empty() {
            render_rich_markdown(ui, buf, md_style, content_w);
            ui.add_space(4.0);
        }
        buf.clear();
    };

    for line in raw.lines() {
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix("```") {
            if in_fence {
                flush_text(ui, &mut text_buf);
                render_flat_code_block(
                    ui,
                    state,
                    format!("{id_prefix}_c_{idx}"),
                    &fence_lang,
                    fence_buf.trim_end(),
                    content_w,
                    time,
                );
                ui.add_space(6.0);
                idx += 1;
                fence_lang.clear();
                fence_buf.clear();
                in_fence = false;
            } else {
                flush_text(ui, &mut text_buf);
                fence_lang = rest.trim().to_string();
                in_fence = true;
            }
            continue;
        }
        if in_fence {
            fence_buf.push_str(line);
            fence_buf.push('\n');
        } else {
            text_buf.push_str(line);
            text_buf.push('\n');
        }
    }

    if in_fence {
        render_flat_code_block(
            ui,
            state,
            format!("{id_prefix}_live_c_{idx}"),
            &fence_lang,
            fence_buf.trim_end(),
            content_w,
            time,
        );
    } else if !text_buf.trim().is_empty() {
        render_rich_markdown(ui, &text_buf, md_style, content_w);
    }

    // Subtle fading caret ONLY while actively streaming.
    if is_streaming {
        let alpha = ((((time * 4.5).sin() as f32) * 0.5 + 0.5) * 210.0 + 35.0) as u8;
        let (cr, _) = ui.allocate_exact_size(vec2(2.5, 13.0), Sense::hover());
        ui.painter().rect_filled(cr, CornerRadius::same(1), with_alpha(TEXT_PRIMARY(), alpha));
        ui.ctx().request_repaint();
    }
}

fn render_step_row(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    step: &ToolStepData,
    max_w: f32,
    time: f64,
) {
    let expanded = state.expanded_steps.contains(&step.id);
    let has_diff = !step.diff_lines.is_empty();
    let has_output = !step.output.trim().is_empty();
    let expandable = has_diff || has_output || step.kind == ToolStepKind::Shell || step.kind == ToolStepKind::Test;
    let is_agent_step = matches!(step.kind, ToolStepKind::Computer | ToolStepKind::Browser | ToolStepKind::Search);

    ui.vertical(|ui| {
        ui.spacing_mut().item_spacing.y = 3.0;
        let row_w = max_w.max(200.0);
        let (row_r, row_resp) = ui.allocate_exact_size(vec2(row_w, 26.0), if expandable { Sense::click() } else { Sense::hover() });
        if expandable && row_resp.hovered() {
            ui.painter().rect_filled(row_r, CornerRadius::same(6), crate::theme::hover_tint());
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }

        // Left status icon (or pulsing agent icon for active Computer/Browser/Search step).
        let icon_c = pos2(row_r.min.x + 11.0, row_r.center().y);
        match step.status {
            ToolStepStatus::Running => {
                if is_agent_step {
                    paint_active_agent_dot(ui.ctx(), ui.painter(), icon_c, 13.0, time);
                } else {
                    paint_spinner(ui.painter(), icon_c, 5.2, TEXT_SECONDARY(), time);
                    ui.ctx().request_repaint();
                }
            }
            ToolStepStatus::Done => paint_check(ui.painter(), icon_c, 10.5, ACCENT_GREEN()),
            ToolStepStatus::Error => {
                ui.painter().circle_filled(icon_c, 3.2, ACCENT_RED());
            }
            ToolStepStatus::Blocked => {
                ui.painter().circle_filled(icon_c, 3.2, ACCENT_AMBER());
            }
        }

        // Middle: label + compact chip / monospace command
        let mut cursor_x = row_r.min.x + 26.0;
        if step.kind == ToolStepKind::FileRead || step.kind == ToolStepKind::FileEdit {
            let lbl_g = ui.painter().layout_no_wrap(step.label.clone(), regular_font(11.2), TEXT_MUTED());
            ui.painter().galley(pos2(cursor_x, row_r.center().y - lbl_g.rect.height() * 0.5), lbl_g.clone(), TEXT_MUTED());
            cursor_x += lbl_g.rect.width() + 7.0;

            let path_short: String = step.path_or_cmd.chars().take(48).collect();
            let chip_g = ui.painter().layout_no_wrap(path_short, mono_font(10.8), TEXT_PRIMARY());
            let chip_w = (chip_g.rect.width() + 12.0).min((row_r.max.x - cursor_x - 135.0).max(60.0));
            let chip_r = Rect::from_min_size(pos2(cursor_x, row_r.center().y - 10.0), vec2(chip_w, 20.0));
            ui.painter().rect_filled(chip_r, CornerRadius::same(5), BG_CARD());
            ui.painter().rect_stroke(chip_r, CornerRadius::same(5), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
            ui.painter().with_clip_rect(chip_r.shrink2(vec2(5.0, 0.0))).galley(
                pos2(chip_r.min.x + 6.0, chip_r.center().y - chip_g.rect.height() * 0.5),
                chip_g,
                TEXT_PRIMARY(),
            );
            cursor_x = chip_r.max.x + 8.0;
            if step.added > 0 {
                let ag = ui.painter().layout_no_wrap(format!("+{}", step.added), mono_font(10.5), ACCENT_GREEN());
                ui.painter().galley(pos2(cursor_x, row_r.center().y - ag.rect.height() * 0.5), ag.clone(), ACCENT_GREEN());
                cursor_x += ag.rect.width() + 5.0;
            }
            if step.removed > 0 {
                let rg = ui.painter().layout_no_wrap(format!("-{}", step.removed), mono_font(10.5), ACCENT_RED());
                ui.painter().galley(pos2(cursor_x, row_r.center().y - rg.rect.height() * 0.5), rg, ACCENT_RED());
            }
        } else if step.kind == ToolStepKind::Shell || step.kind == ToolStepKind::Test {
            let cmd_text = format!("$ {}", step.path_or_cmd);
            let cg = ui.painter().layout_no_wrap(cmd_text, mono_font(11.0), TEXT_SECONDARY());
            let max_cw = (row_r.max.x - cursor_x - 130.0).max(60.0);
            ui.painter()
                .with_clip_rect(Rect::from_min_size(pos2(cursor_x, row_r.min.y), vec2(max_cw, row_r.height())))
                .galley(pos2(cursor_x, row_r.center().y - cg.rect.height() * 0.5), cg, TEXT_SECONDARY());
        } else {
            let dg = ui.painter().layout_no_wrap(step.summary.clone(), regular_font(11.5), TEXT_SECONDARY());
            let max_dw = (row_r.max.x - cursor_x - 86.0).max(60.0);
            ui.painter()
                .with_clip_rect(Rect::from_min_size(pos2(cursor_x, row_r.min.y), vec2(max_dw, row_r.height())))
                .galley(pos2(cursor_x, row_r.center().y - dg.rect.height() * 0.5), dg, TEXT_SECONDARY());
        }

        // Right-aligned metadata: exit code badge + duration + chevron
        let mut rx = row_r.max.x - 6.0;
        if expandable {
            paint_chevron(ui.painter(), pos2(rx - 4.0, row_r.center().y), 3.4, expanded, TEXT_FAINT());
            rx -= 16.0;
        }
        if let Some(d) = step.duration_secs {
            let dg = ui.painter().layout_no_wrap(format_duration_short(d), mono_font(10.0), TEXT_FAINT());
            rx -= dg.rect.width();
            ui.painter().galley(pos2(rx, row_r.center().y - dg.rect.height() * 0.5), dg, TEXT_FAINT());
            rx -= 8.0;
        }
        if let Some(code) = step.exit_code {
            let col = if code == 0 { ACCENT_GREEN() } else { ACCENT_RED() };
            let txt = format!("exit {code}");
            let eg = ui.painter().layout_no_wrap(txt, mono_font(9.5), col);
            let bw = eg.rect.width() + 10.0;
            let br = Rect::from_min_size(pos2(rx - bw, row_r.center().y - 8.5), vec2(bw, 17.0));
            ui.painter().rect_filled(br, CornerRadius::same(5), with_alpha(col, 24));
            ui.painter().rect_stroke(br, CornerRadius::same(5), Stroke::new(1.0, with_alpha(col, 65)), StrokeKind::Inside);
            ui.painter().galley(pos2(br.min.x + 5.0, br.center().y - eg.rect.height() * 0.5), eg, col);
        }

        if expandable && row_resp.clicked() {
            if expanded {
                state.expanded_steps.remove(&step.id);
            } else {
                state.expanded_steps.insert(step.id);
            }
        }

        // Expanded details: inline syntax-tinted diff OR terminal output with copy button.
        if expanded {
            ui.horizontal(|ui| {
                ui.add_space(22.0);
                let det_w = (row_w - 22.0).max(180.0);
                if has_diff {
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(8))
                        .inner_margin(egui::Margin::symmetric(0, 6))
                        .show(ui, |ui| {
                            ui.set_width(det_w);
                            for dl in &step.diff_lines {
                                let (bg, fg) = if dl.starts_with('+') && !dl.starts_with("+++") {
                                    (with_alpha(ACCENT_GREEN(), 20), ACCENT_GREEN())
                                } else if dl.starts_with('-') && !dl.starts_with("---") {
                                    (with_alpha(ACCENT_RED(), 22), ACCENT_RED())
                                } else if dl.starts_with("@@") {
                                    (Color32::TRANSPARENT, ACCENT_BLUE())
                                } else {
                                    (Color32::TRANSPARENT, TEXT_MUTED())
                                };
                                let lr = Rect::from_min_size(ui.cursor().min, vec2(det_w, 17.0));
                                let (_, _) = ui.allocate_exact_size(vec2(det_w, 17.0), Sense::hover());
                                if bg != Color32::TRANSPARENT {
                                    ui.painter().rect_filled(lr, CornerRadius::ZERO, bg);
                                }
                                let g = ui.painter().layout_no_wrap(dl.clone(), mono_font(10.5), fg);
                                ui.painter().with_clip_rect(lr.shrink2(vec2(8.0, 0.0))).galley(
                                    pos2(lr.min.x + 10.0, lr.center().y - g.rect.height() * 0.5),
                                    g,
                                    fg,
                                );
                            }
                        });
                } else {
                    let body = if has_output {
                        format!("$ {}\n{}", step.path_or_cmd, step.output)
                    } else {
                        format!("$ {}", step.path_or_cmd)
                    };
                    render_flat_code_block(
                        ui,
                        state,
                        format!("step_out_{}", step.id),
                        if step.kind == ToolStepKind::Test { "test output" } else { "terminal" },
                        &body,
                        det_w,
                        time,
                    );
                }
            });
        }
    });
}

#[allow(clippy::too_many_arguments)]
fn paint_coding_feed_item(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    action: &mut CodingAction,
    item: &CodingFeedItem,
    item_idx: usize,
    run_id: &str,
    md_style: &MarkdownStyle,
    content_w: f32,
    left_pad: f32,
    server_url: &str,
    time: f64,
) {
    match item {
            CodingFeedItem::UserMessage(txt) => {
                let agent_accent = ACCENT_COBALT();
                let bubble_fill = if is_light_mode() {
                    blend_color(Color32::WHITE, agent_accent, 0.16)
                } else {
                    blend_color(BG_CARD(), agent_accent, 0.25)
                };
                let bubble_border = with_alpha(agent_accent, if is_light_mode() { 175 } else { 155 });
                let ink = auto_contrast_ink(bubble_fill);
                let toggle_col = blend_color(ink, agent_accent, 0.45);
                let collapsed_preview = collapse_long_prompt(txt);
                let is_collapsible = collapsed_preview.is_some();
                let is_expanded = state.expanded_user_prompts.contains(&item_idx);
                let shown_text: &str = if is_collapsible && !is_expanded {
                    collapsed_preview.as_deref().unwrap_or(txt)
                } else {
                    txt
                };
                let user_md_style = MarkdownStyle {
                    text_color: ink,
                    muted_color: with_alpha(ink, 195),
                    accent_color: ink,
                    code_bg: with_alpha(ink, if is_light_mode() { 18 } else { 38 }),
                    code_fg: ink,
                    quote_bg: with_alpha(ink, 24),
                    link_color: ink,
                    highlight_bg: with_alpha(ink, 30),
                    highlight_fg: ink,
                    ..md_style.clone()
                };
                let max_bubble_w = (content_w * 0.78).clamp(180.0, 560.0);
                let min_w = if is_collapsible { 196.0_f32.min(max_bubble_w) } else { 44.0 };
                let inner_w = measure_markdown_width(ui, shown_text, &user_md_style, max_bubble_w)
                    .clamp(min_w, max_bubble_w);
                let rounding = CornerRadius { nw: 18, ne: 18, sw: 18, se: 6 };

                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    ui.allocate_ui_with_layout(
                        vec2(content_w, 0.0),
                        egui::Layout::right_to_left(egui::Align::TOP),
                        |ui| {
                            egui::Frame::NONE
                                .fill(bubble_fill)
                                .stroke(Stroke::new(1.1, bubble_border))
                                .corner_radius(rounding)
                                .inner_margin(egui::Margin::symmetric(15, 10))
                                .show(ui, |ui| {
                                    ui.set_width(inner_w);
                                    ui.with_layout(egui::Layout::top_down(egui::Align::LEFT), |ui| {
                                        render_rich_markdown(ui, shown_text, &user_md_style, inner_w);
                                        if is_collapsible {
                                            ui.add_space(6.0);
                                            let (sep_r, _) = ui.allocate_exact_size(vec2(inner_w, 1.0), Sense::hover());
                                            ui.painter().rect_filled(sep_r, CornerRadius::ZERO, with_alpha(agent_accent, 65));
                                            ui.add_space(4.0);
                                            let line_count = txt.lines().count().max(1);
                                            let toggle_text = if is_expanded {
                                                "Collapse prompt".to_string()
                                            } else if line_count > 3 {
                                                format!("Show full prompt ({line_count} lines)")
                                            } else {
                                                format!("Show full prompt ({} chars)", txt.chars().count())
                                            };
                                            let (tr, _) = ui.allocate_exact_size(vec2(inner_w, 22.0), Sense::empty());
                                            let tresp = ui
                                                .interact(tr, Id::new(("coding_prompt_toggle", item_idx)), Sense::click())
                                                .on_hover_cursor(CursorIcon::PointingHand);
                                            if tresp.hovered() {
                                                ui.painter().rect_filled(tr, CornerRadius::same(6), with_alpha(agent_accent, 34));
                                            }
                                            paint_prompt_chevron(
                                                ui.painter(),
                                                pos2(tr.min.x + 8.0, tr.center().y),
                                                is_expanded,
                                                toggle_col,
                                            );
                                            ui.painter().text(
                                                pos2(tr.min.x + 19.0, tr.center().y),
                                                Align2::LEFT_CENTER,
                                                toggle_text,
                                                medium_font(11.0),
                                                toggle_col,
                                            );
                                            if tresp.clicked() {
                                                if is_expanded {
                                                    state.expanded_user_prompts.remove(&item_idx);
                                                } else {
                                                    state.expanded_user_prompts.insert(item_idx);
                                                }
                                            }
                                        }
                                    });
                                });
                        },
                    );
                });
                ui.add_space(10.0);
            }
            CodingFeedItem::ThinkingBlock { id, text, duration_secs, active } => {
                let expanded = state.expanded_thinking.contains(id);
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    ui.vertical(|ui| {
                        ui.set_width(content_w);
                        let (hr, hresp) = ui.allocate_exact_size(vec2(content_w, 22.0), Sense::click());
                        if hresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        if *active {
                            paint_spinner(ui.painter(), pos2(hr.min.x + 8.0, hr.center().y), 4.8, TEXT_MUTED(), time);
                            let shimmer = (130.0 + ((time * 3.0).sin() as f32 * 0.5 + 0.5) * 80.0) as u8;
                            ui.painter().text(
                                pos2(hr.min.x + 22.0, hr.center().y),
                                Align2::LEFT_CENTER,
                                "Thinking…",
                                regular_font(11.5),
                                with_alpha(TEXT_SECONDARY(), shimmer),
                            );
                            ui.ctx().request_repaint();
                        } else {
                            let col = if hresp.hovered() { TEXT_SECONDARY() } else { TEXT_MUTED() };
                            paint_chevron(ui.painter(), pos2(hr.min.x + 5.0, hr.center().y), 3.5, expanded, col);
                            let lbl = duration_secs
                                .map(|d| format!("Thought for {}", format_duration_short(d)))
                                .unwrap_or_else(|| "Thought process".to_string());
                            ui.painter().text(
                                pos2(hr.min.x + 16.0, hr.center().y),
                                Align2::LEFT_CENTER,
                                lbl,
                                regular_font(11.5),
                                col,
                            );
                        }
                        if hresp.clicked() && !text.trim().is_empty() {
                            if expanded {
                                state.expanded_thinking.remove(id);
                            } else {
                                state.expanded_thinking.insert(*id);
                            }
                        }
                        if expanded && !text.trim().is_empty() {
                            ui.horizontal(|ui| {
                                ui.add_space(12.0);
                                let t_inner = ui.vertical(|ui| {
                                    ui.set_width((content_w - 16.0).max(160.0));
                                    ui.add(egui::Label::new(egui::RichText::new(text.trim()).font(regular_font(11.2)).color(TEXT_MUTED())).selectable(true).wrap());
                                });
                                let tr = t_inner.response.rect;
                                ui.painter().rect_filled(
                                    Rect::from_min_max(pos2(tr.min.x - 8.0, tr.min.y + 1.0), pos2(tr.min.x - 6.5, tr.max.y - 1.0)),
                                    CornerRadius::same(1),
                                    BORDER_HAIRLINE(),
                                );
                            });
                        }
                    });
                });
                ui.add_space(6.0);
            }
            CodingFeedItem::StepGroup { id, steps, total_secs, all_done } => {
                let should_collapse = *all_done && steps.len() >= 2;
                let expanded = !should_collapse || state.expanded_groups.contains(id);
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    ui.vertical(|ui| {
                        ui.set_width(content_w);
                        if should_collapse {
                            let summary = format_group_summary(steps, *total_secs);
                            let (gr, gresp) = ui.allocate_exact_size(vec2(content_w, 24.0), Sense::click());
                            if gresp.hovered() {
                                ui.painter().rect_filled(gr, CornerRadius::same(6), crate::theme::hover_tint());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            let col = if gresp.hovered() { TEXT_PRIMARY() } else { TEXT_SECONDARY() };
                            paint_chevron(ui.painter(), pos2(gr.min.x + 5.0, gr.center().y), 3.5, expanded, col);
                            ui.painter().text(
                                pos2(gr.min.x + 16.0, gr.center().y),
                                Align2::LEFT_CENTER,
                                summary,
                                medium_font(11.5),
                                col,
                            );
                            if gresp.clicked() {
                                if expanded {
                                    state.expanded_groups.remove(id);
                                } else {
                                    state.expanded_groups.insert(*id);
                                }
                            }
                        }
                        if expanded {
                            if should_collapse {
                                ui.horizontal(|ui| {
                                    ui.add_space(12.0);
                                    let blk = ui.vertical(|ui| {
                                        ui.spacing_mut().item_spacing.y = 2.0;
                                        for step in steps {
                                            render_step_row(ui, state, step, (content_w - 14.0).max(180.0), time);
                                        }
                                    });
                                    let br = blk.response.rect;
                                    ui.painter().rect_filled(
                                        Rect::from_min_max(pos2(br.min.x - 8.0, br.min.y + 2.0), pos2(br.min.x - 6.5, br.max.y - 2.0)),
                                        CornerRadius::same(1),
                                        BORDER_HAIRLINE(),
                                    );
                                });
                            } else {
                                for step in steps {
                                    render_step_row(ui, state, step, content_w, time);
                                }
                            }
                        }
                    });
                });
                ui.add_space(8.0);
            }
            CodingFeedItem::AssistantMessage(txt) => {
                // Clean frameless prose + flat dark code blocks directly on BG_APP (ZERO bubble).
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    ui.vertical(|ui| {
                        ui.set_width(content_w);
                        let has_rich = txt.contains("```output")
                            || txt.contains("```image")
                            || txt.contains("```gallery")
                            || txt.contains("![");
                        if has_rich {
                            let blocks = parse_coding_rich_blocks(txt);
                            let mut p_actions = Vec::new();
                            for (bi, blk) in blocks.iter().enumerate() {
                                match blk {
                                    RichBlock::Text(t) => {
                                        render_rich_markdown(ui, t, &md_style, content_w);
                                    }
                                    RichBlock::Code { lang, content } => {
                                        render_flat_code_block(ui, state, format!("msg_{item_idx}_{bi}"), lang, content, content_w, time);
                                    }
                                    other => {
                                        show_rich_block(ui, &mut state.a2ui, other, run_id, bi, content_w, &state.image_textures, &state.image_failed, time, &mut p_actions);
                                    }
                                }
                                ui.add_space(6.0);
                            }
                            for pa in p_actions {
                                match pa {
                                    PreviewAction::OpenUrl(u) => open_url(&u),
                                    PreviewAction::OpenLightbox { url, title } => {
                                        state.lightbox = Some((url, title));
                                    }
                                    PreviewAction::RequestImage(url) => {
                                        request_coding_image(state, action, &url, &url);
                                    }
                                    _ => {}
                                }
                            }
                        } else {
                            render_coding_prose_and_code(
                                ui,
                                state,
                                &format!("msg_{item_idx}"),
                                txt,
                                &md_style,
                                content_w,
                                false,
                                time,
                            );
                        }
                    });
                });
                ui.add_space(10.0);
            }
            CodingFeedItem::Note { label, text, tone } => {
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    ui.horizontal_wrapped(|ui| {
                        ui.label(egui::RichText::new(label).font(bold_font(10.0)).color(*tone));
                        ui.add(egui::Label::new(egui::RichText::new(text).font(regular_font(11.2)).color(TEXT_MUTED())).selectable(true).wrap());
                    });
                });
                ui.add_space(5.0);
            }
            CodingFeedItem::Screenshot { key, label, src } => {
                let card_w = content_w.min(680.0);
                let inner_w = (card_w - 16.0).max(160.0);
                let is_loaded = state.image_textures.contains_key(key);
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::same(8))
                        .show(ui, |ui| {
                            ui.set_max_width(card_w);
                            ui.vertical(|ui| {
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("Visual check").font(bold_font(11.0)).color(TEXT_PRIMARY()));
                                    ui.label(egui::RichText::new(label).font(regular_font(11.0)).color(TEXT_MUTED()));
                                    if is_loaded {
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            ui.label(egui::RichText::new("Click to expand").font(regular_font(10.0)).color(TEXT_FAINT()));
                                        });
                                    }
                                });
                                ui.add_space(6.0);
                                if let Some((tex, sz)) = state.image_textures.get(key) {
                                    let iw = sz[0].max(1) as f32;
                                    let ih = sz[1].max(1) as f32;
                                    let scale = (inner_w / iw).min(420.0 / ih).min(1.0);
                                    let draw_size = vec2((iw * scale).max(60.0), (ih * scale).max(40.0));
                                    let resp = ui.add(
                                        egui::Image::new((tex.id(), draw_size))
                                            .corner_radius(CornerRadius::same(7))
                                            .sense(Sense::click()),
                                    );
                                    if resp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    if resp.on_hover_text("Click to expand").clicked() {
                                        state.lightbox = Some((key.clone(), label.clone()));
                                    }
                                } else if state.image_failed.contains(key) {
                                    ui.label(egui::RichText::new("Screenshot unavailable").font(regular_font(11.0)).color(TEXT_MUTED()));
                                } else {
                                    request_coding_image(state, action, key, src);
                                    let (sr, _) = ui.allocate_exact_size(vec2(inner_w.min(360.0), 120.0), Sense::hover());
                                    ui.painter().rect_filled(sr, CornerRadius::same(7), BG_ELEVATED());
                                    ui.painter().text(
                                        sr.center(),
                                        Align2::CENTER_CENTER,
                                        "Loading screenshot…",
                                        regular_font(11.0),
                                        TEXT_MUTED(),
                                    );
                                    ui.ctx().request_repaint();
                                }
                            });
                        });
                });
                ui.add_space(8.0);
            }
            CodingFeedItem::FileCard(rf) => {
                let (badge, bcol) = doc_badge_for_name(&rf.mime, &rf.name);
                let size_str = format_bytes_short(rf.size);
                let is_image = rf.mime.to_ascii_lowercase().starts_with("image/");
                let img_url = if is_image {
                    rf.preview_url
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&rf.download_url)
                } else {
                    ""
                };
                let card_w = if is_image && !img_url.is_empty() {
                    content_w.min(680.0)
                } else {
                    (content_w - 20.0).min(460.0)
                };
                let inner_w = (card_w - 20.0).max(160.0);
                ui.horizontal(|ui| {
                    ui.add_space(left_pad);
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(9))
                        .inner_margin(egui::Margin::symmetric(10, 7))
                        .show(ui, |ui| {
                            ui.set_width(card_w);
                            ui.vertical(|ui| {
                                ui.horizontal(|ui| {
                                    let (br, _) = ui.allocate_exact_size(vec2(30.0, 30.0), Sense::hover());
                                    ui.painter().rect_filled(br, CornerRadius::same(6), with_alpha(bcol, 24));
                                    ui.painter().text(br.center(), Align2::CENTER_CENTER, badge, bold_font(9.0), bcol);
                                    ui.vertical(|ui| {
                                        ui.label(egui::RichText::new(&rf.name).font(medium_font(11.8)).color(TEXT_PRIMARY()));
                                        if !size_str.is_empty() {
                                            ui.label(egui::RichText::new(size_str).font(regular_font(10.0)).color(TEXT_MUTED()));
                                        }
                                    });
                                    if !rf.download_url.is_empty() && !server_url.is_empty() {
                                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                            if ui.add(egui::Button::new("Open").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6))).clicked() {
                                                let base = server_url.trim_end_matches('/');
                                                let url = if rf.download_url.starts_with("http") {
                                                    rf.download_url.clone()
                                                } else {
                                                    format!("{base}{}", rf.download_url)
                                                };
                                                open_url(&url);
                                            }
                                        });
                                    }
                                });
                                if is_image && !img_url.is_empty() {
                                    ui.add_space(6.0);
                                    if let Some((tex, sz)) = state.image_textures.get(img_url) {
                                        let iw = sz[0].max(1) as f32;
                                        let ih = sz[1].max(1) as f32;
                                        let scale = (inner_w / iw).min(380.0 / ih).min(1.0);
                                        let draw_size = vec2((iw * scale).max(60.0), (ih * scale).max(40.0));
                                        let resp = ui.add(
                                            egui::Image::new((tex.id(), draw_size))
                                                .corner_radius(CornerRadius::same(7))
                                                .sense(Sense::click()),
                                        );
                                        if resp.hovered() {
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        if resp.on_hover_text("Click to expand").clicked() {
                                            state.lightbox = Some((img_url.to_string(), rf.name.clone()));
                                        }
                                    } else if state.image_failed.contains(img_url) {
                                        ui.label(egui::RichText::new("Preview unavailable").font(regular_font(10.5)).color(TEXT_MUTED()));
                                    } else {
                                        request_coding_image(state, action, img_url, img_url);
                                        let (sr, _) = ui.allocate_exact_size(vec2(inner_w.min(320.0), 100.0), Sense::hover());
                                        ui.painter().rect_filled(sr, CornerRadius::same(7), BG_ELEVATED());
                                        ui.painter().text(sr.center(), Align2::CENTER_CENTER, "Loading image…", regular_font(11.0), TEXT_MUTED());
                                        ui.ctx().request_repaint();
                                    }
                                }
                            });
                        });
                });
                ui.add_space(6.0);
            }
        }
}
enum CodingTurnBlock<'a> {
    User {
        item_idx: usize,
        item: &'a CodingFeedItem,
    },
    Assistant {
        items: Vec<(usize, &'a CodingFeedItem)>,
        steps: Vec<&'a ToolStepData>,
    },
}

fn build_coding_turn_blocks<'a>(
    feed: &'a CodingFeed,
    item_base: usize,
    is_working: bool,
) -> Vec<CodingTurnBlock<'a>> {
    let mut blocks: Vec<CodingTurnBlock<'a>> = Vec::new();
    for (idx, item) in feed.items.iter().enumerate() {
        let item_idx = item_base + idx;
        match item {
            CodingFeedItem::UserMessage(_) => {
                blocks.push(CodingTurnBlock::User { item_idx, item });
            }
            CodingFeedItem::ThinkingBlock { active: true, .. } => {}
            CodingFeedItem::StepGroup { steps, .. } => {
                if !matches!(blocks.last(), Some(CodingTurnBlock::Assistant { .. })) {
                    blocks.push(CodingTurnBlock::Assistant { items: Vec::new(), steps: Vec::new() });
                }
                if let Some(CodingTurnBlock::Assistant { steps: all, .. }) = blocks.last_mut() {
                    all.extend(steps.iter());
                }
            }
            _ => {
                if !matches!(blocks.last(), Some(CodingTurnBlock::Assistant { .. })) {
                    blocks.push(CodingTurnBlock::Assistant { items: Vec::new(), steps: Vec::new() });
                }
                if let Some(CodingTurnBlock::Assistant { items, .. }) = blocks.last_mut() {
                    items.push((item_idx, item));
                }
            }
        }
    }
    if is_working && !matches!(blocks.last(), Some(CodingTurnBlock::Assistant { .. })) {
        blocks.push(CodingTurnBlock::Assistant { items: Vec::new(), steps: Vec::new() });
    }
    blocks
}

#[allow(clippy::too_many_arguments)]
fn render_coding_work_header(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    block_key: usize,
    steps: &[&ToolStepData],
    live: bool,
    live_status: &str,
    stream_text: &str,
    turn_started_at: Option<f64>,
    turn_finished_at: Option<f64>,
    content_w: f32,
    left_pad: f32,
    time: f64,
) -> bool {
    let now = system_now_secs();
    let step_start = steps
        .iter()
        .filter_map(|s| s.started_at)
        .fold(None, |acc: Option<f64>, v| Some(acc.map_or(v, |a| a.min(v))));
    let step_end = steps
        .iter()
        .filter_map(|s| step_end_secs(s))
        .fold(None, |acc: Option<f64>, v| Some(acc.map_or(v, |a| a.max(v))));
    let elapsed = if live {
        let start = turn_started_at.or(step_start).unwrap_or(now);
        (now - start).max(0.0)
    } else {
        let start = turn_started_at.or(step_start);
        let end = turn_finished_at.or(step_end);
        match (start, end) {
            (Some(a), Some(b)) if b >= a => b - a,
            (Some(a), None) => (now - a).max(0.0),
            _ => steps.iter().filter_map(|s| s.duration_secs).sum::<f64>().max(0.2),
        }
    };
    let duration = format_duration_short(elapsed);
    let has_steps = !steps.is_empty();
    let mut expanded = state.expanded_turns.contains(&block_key);
    let chevron = if !has_steps { "" } else if expanded { " ?" } else { " ?" };
    let title = if live {
        format!("Working for {duration}{chevron}")
    } else {
        format!("Worked for {duration}{chevron}")
    };
    let stamp_epoch = if live { now } else { turn_finished_at.or(step_end).unwrap_or(now) };
    let stamp = format_clock(stamp_epoch);

    let mut toggled = false;
    ui.horizontal(|ui| {
        ui.add_space(left_pad);
        ui.vertical(|ui| {
            ui.set_width(content_w);
            let (row_rect, response) = ui.allocate_exact_size(
                vec2(content_w, 26.0),
                if has_steps { Sense::click() } else { Sense::hover() },
            );
            if response.hovered() && has_steps {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            let hovered = response.hovered() && has_steps;
            let title_col = if hovered && !live { CODING_PROSE } else { CODING_MUTED };
            let title_galley = ui.painter().layout_no_wrap(title, regular_font(13.0), title_col);
            ui.painter().galley(
                pos2(row_rect.min.x, row_rect.center().y - title_galley.rect.height() * 0.5),
                title_galley.clone(),
                title_col,
            );
            let stamp_galley = ui.painter().layout_no_wrap(stamp, mono_font(11.0), CODING_DIM);
            let stamp_x = row_rect.max.x - stamp_galley.rect.width();
            ui.painter().galley(
                pos2(stamp_x, row_rect.center().y - stamp_galley.rect.height() * 0.5),
                stamp_galley.clone(),
                CODING_DIM,
            );
            let line_start = row_rect.min.x + title_galley.rect.width() + 12.0;
            let line_end = stamp_x - 12.0;
            if line_end > line_start + 8.0 {
                if live {
                    paint_shimmer_line(
                        ui.painter(),
                        pos2(line_start, row_rect.center().y),
                        pos2(line_end, row_rect.center().y),
                        time,
                    );
                } else {
                    ui.painter().line_segment(
                        [pos2(line_start, row_rect.center().y), pos2(line_end, row_rect.center().y)],
                        Stroke::new(1.0, CODING_DIVIDER),
                    );
                }
            }
            if response.clicked() && has_steps {
                toggled = true;
            }
        });
    });
    if toggled {
        if expanded {
            state.expanded_turns.remove(&block_key);
        } else {
            state.expanded_turns.insert(block_key);
        }
        expanded = !expanded;
    }

    if live {
        let (kind, status_text) = coding_activity_for(steps, live_status, stream_text);
        ui.horizontal(|ui| {
            ui.add_space(left_pad);
            ui.vertical(|ui| {
                ui.set_width(content_w);
                let (row_rect, _) = ui.allocate_exact_size(vec2(content_w, 24.0), Sense::hover());
                let phase = ((time % 2.0) / 2.0) as f32;
                let text_pos = pos2(row_rect.min.x + 21.0, row_rect.center().y);
                let base_galley = ui
                    .painter()
                    .layout_no_wrap(status_text.clone(), regular_font(13.0), SHIMMER_BASE);
                let text_w = base_galley.rect.width();
                let band_w = (text_w * 0.5).clamp(72.0, 170.0);
                let wave_center = row_rect.min.x - band_w * 0.5 + phase * (text_w + band_w);
                let icon_center = pos2(row_rect.min.x + 7.0, row_rect.center().y);
                let icon_col = shimmer_wave_color(
                    SHIMMER_BASE,
                    SHIMMER_MID,
                    SHIMMER_PEAK,
                    icon_center.x - wave_center,
                    band_w * 0.55,
                );
                paint_phase_icon(ui.painter(), kind, icon_center, 14.0, icon_col);
                ui.painter().galley(text_pos, base_galley.clone(), SHIMMER_BASE);
                let mid_galley = ui
                    .painter()
                    .layout_no_wrap(status_text.clone(), regular_font(13.0), SHIMMER_MID);
                let peak_galley = ui
                    .painter()
                    .layout_no_wrap(status_text.clone(), regular_font(13.0), SHIMMER_PEAK);
                let mid_clip = Rect::from_min_max(
                    pos2((wave_center - band_w * 0.5).max(text_pos.x), row_rect.min.y),
                    pos2((wave_center + band_w * 0.5).min(text_pos.x + text_w), row_rect.max.y),
                );
                if mid_clip.width() > 1.0 {
                    ui.painter()
                        .with_clip_rect(mid_clip)
                        .galley(text_pos, mid_galley, SHIMMER_MID);
                }
                let peak_w = band_w * 0.32;
                let peak_clip = Rect::from_min_max(
                    pos2((wave_center - peak_w).max(text_pos.x), row_rect.min.y),
                    pos2((wave_center + peak_w).min(text_pos.x + text_w), row_rect.max.y),
                );
                if peak_clip.width() > 1.0 {
                    ui.painter()
                        .with_clip_rect(peak_clip)
                        .galley(text_pos, peak_galley, SHIMMER_PEAK);
                }
                ui.ctx().request_repaint();
            });
        });
        ui.add_space(6.0);
    } else if has_steps {
        // Keep the same second-row height after completion so the prose below
        // does not jump when the live shimmer switches to the completed state.
        let mut edits = 0usize;
        let mut cmds = 0usize;
        for step in steps {
            match step.kind {
                ToolStepKind::FileEdit => edits += 1,
                ToolStepKind::Shell | ToolStepKind::Test => cmds += 1,
                _ => {}
            }
        }
        let mut summary = format!("{} step{}", steps.len(), if steps.len() == 1 { "" } else { "s" });
        if edits > 0 {
            summary.push_str(&format!(" · Edited {edits} file{}", if edits == 1 { "" } else { "s" }));
        }
        if cmds > 0 {
            summary.push_str(&format!(" · Ran {cmds} command{}", if cmds == 1 { "" } else { "s" }));
        }
        ui.horizontal(|ui| {
            ui.add_space(left_pad);
            ui.vertical(|ui| {
                ui.set_width(content_w);
                let (row_rect, _) = ui.allocate_exact_size(vec2(content_w, 24.0), Sense::hover());
                let galley = ui
                    .painter()
                    .layout_no_wrap(summary, regular_font(11.5), CODING_DIM);
                ui.painter().galley(
                    pos2(row_rect.min.x, row_rect.center().y - galley.rect.height() * 0.5),
                    galley,
                    CODING_DIM,
                );
            });
        });
        ui.add_space(6.0);
    }
    expanded
}

#[allow(clippy::too_many_arguments)]
fn paint_coding_feed_items(
    ui: &mut egui::Ui,
    state: &mut CodingState,
    action: &mut CodingAction,
    feed: &CodingFeed,
    run_id: &str,
    md_style: &MarkdownStyle,
    content_w: f32,
    left_pad: f32,
    server_url: &str,
    time: f64,
    item_base: usize,
    is_working: bool,
    stream_text: &str,
    live_status: &str,
    turn_started_at: Option<f64>,
    turn_finished_at: Option<f64>,
) {
    let blocks = build_coding_turn_blocks(feed, item_base, is_working);
    let last_idx = blocks.len().saturating_sub(1);
    for (block_idx, block) in blocks.iter().enumerate() {
        match block {
            CodingTurnBlock::User { item_idx, item } => {
                paint_coding_feed_item(
                    ui, state, action, item, *item_idx, run_id, md_style, content_w, left_pad, server_url, time,
                );
            }
            CodingTurnBlock::Assistant { items, steps } => {
                let live = is_working && block_idx == last_idx;
                let block_key = item_base + block_idx;
                let block_start = if block_idx == last_idx { turn_started_at } else { None };
                let block_end = if block_idx == last_idx { turn_finished_at } else { None };
                let expanded = if live || !steps.is_empty() {
                    render_coding_work_header(
                        ui,
                        state,
                        block_key,
                        steps,
                        live,
                        live_status,
                        stream_text,
                        block_start,
                        block_end,
                        content_w,
                        left_pad,
                        time,
                    )
                } else {
                    false
                };
                if expanded && !steps.is_empty() {
                    for step in steps {
                        ui.horizontal(|ui| {
                            ui.add_space(left_pad);
                            ui.vertical(|ui| {
                                ui.set_width(content_w);
                                render_step_row(ui, state, step, content_w, time);
                            });
                        });
                    }
                    ui.add_space(4.0);
                }
                for (item_idx, item) in items {
                    paint_coding_feed_item(
                        ui, state, action, item, *item_idx, run_id, md_style, content_w, left_pad, server_url, time,
                    );
                }
                if live && !stream_text.trim().is_empty() {
                    ui.horizontal(|ui| {
                        ui.add_space(left_pad);
                        ui.vertical(|ui| {
                            ui.set_width(content_w);
                            render_coding_prose_and_code(
                                ui,
                                state,
                                "live_stream",
                                stream_text,
                                md_style,
                                content_w,
                                true,
                                time,
                            );
                        });
                    });
                    ui.add_space(6.0);
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_coding_view(
    ctx: &egui::Context,
    state: &mut CodingState,
    projects: &[Project],
    runs: &[Run],
    active_run: Option<&Run>,
    events: &[RunEvent],
    frames: &[RunFrame],
    git_status: Option<&GitStatus>,
    git_diff: &str,
    checkpoints: &[RunCheckpoint],
    models: Option<&ModelsCatalogResponse>,
    specialists: &[SpecialistDef],
    server_url: &str,
    server_mode: &str,
    time: f64,
) -> CodingAction {
    let mut action = CodingAction::default();

    // Attach files dropped onto the window while the Coding view is open.
    let dropped_paths: Vec<PathBuf> = ctx.input(|i| {
        i.raw
            .dropped_files
            .iter()
            .filter_map(|file| file.path.clone())
            .collect()
    });
    if !dropped_paths.is_empty() {
        add_coding_attachments(state, dropped_paths);
    }

    // Files copied in Explorer land on the clipboard as CF_HDROP (or an image as
    // PNG/DIB), which egui's text-only paste event ignores. Catch the paste
    // gesture here and stage those files in the composer instead of dropping it.
    let window_focused = ctx.input(|i| i.focused);
    if window_focused && clipboard_paste_gesture(ctx) {
        let composer_focused = ctx.memory(|m| m.has_focus(Id::new("code_composer_input")));
        let nothing_focused = ctx.memory(|m| m.focused().is_none());
        if composer_focused || nothing_focused {
            let clipboard_paths = clipboard_attachment_paths();
            if !clipboard_paths.is_empty() && add_coding_attachments(state, clipboard_paths) > 0 {
                state.plus_menu_open = false;
            }
        }
    }

    // Clear stale selected provider/model if that provider is no longer connected.
    if let (Some(cat), Some(sel_p)) = (models, state.selected_provider.as_deref()) {
        if !cat.is_provider_connected(sel_p) {
            state.selected_provider = None;
            state.selected_model = None;
        }
    }

    // Auto-select first project if none selected and trigger Git status load once.
    if state.selected_project_path.is_none() {
        if let Some(p) = projects.first() {
            state.selected_project_path = Some(p.path.clone());
            if !state.auto_selected_git {
                state.auto_selected_git = true;
                action.select_project = Some(p.path.clone());
            }
        }
    }

    // Reset stale clarification answers whenever a different question card arrives.
    if let Some(pq) = active_run.and_then(|r| r.pending_questions.as_ref()) {
        if state.active_questions_id.as_deref() != Some(pq.id.as_str()) {
            state.active_questions_id = Some(pq.id.clone());
            state.question_answers.clear();
        }
    } else if state.active_questions_id.is_some() {
        state.active_questions_id = None;
        state.question_answers.clear();
    }

    let proj_path = state.selected_project_path.clone().unwrap_or_default();
    let selected_project = projects.iter().find(|p| p.path == proj_path);
    let project_path_key = proj_path
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase();
    let run_in_selected_project = |run: &Run| -> bool {
        if let Some(run_path) = run
            .project_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let run_key = run_path
                .replace('\\', "/")
                .trim_end_matches('/')
                .to_ascii_lowercase();
            return run_key == project_path_key;
        }
        match (run.project.as_deref(), selected_project) {
            (Some(name), Some(project)) => {
                !name.trim().is_empty() && name.trim() == project.name.trim()
            }
            _ => false,
        }
    };
    // The active run is explicitly selected. Its server-side path can differ
    // from the registered folder (for example for linked PCs or worktrees).
    let active_run = active_run.filter(|run| {
        state.active_run_id.as_deref() == Some(run.run_id.as_str())
    });
    sync_pending_gate_focus(state, active_run);
    sync_connection_form(state, active_run);
    let waiting_status = active_run.and_then(|run| {
        if !run.pending_approvals.is_empty() {
            Some("Waiting for your approval")
        } else if run.pending_plan_review.is_some() {
            Some("Waiting for plan approval")
        } else if run.pending_questions.is_some() {
            Some("Waiting for your answers")
        } else if run.pending_connection.is_some() {
            Some("Waiting for connection details")
        } else {
            None
        }
    });
    let project_runs: Vec<&Run> = runs
        .iter()
        .filter(|run| run_in_selected_project(run))
        .collect();
    let is_running = active_run.is_some_and(Run::is_running);
    let specialist_jobs: Vec<SpecialistJob> = active_run
        .map(|run| build_specialist_jobs(run, events))
        .unwrap_or_default();
    if let Some(selected) = state.selected_specialist_job.as_deref() {
        if !specialist_jobs.iter().any(|job| job.id == selected) {
            state.selected_specialist_job = None;
        }
    }
    let mut model_btn_anchor = pos2(300.0, 620.0);
    let mut model_btn_rect = Rect::NOTHING;
    let mut plus_btn_anchor = pos2(260.0, 620.0);
    let mut plus_btn_rect = Rect::NOTHING;
    let mut spec_btn_anchor = pos2(420.0, 620.0);
    let mut spec_btn_rect = Rect::NOTHING;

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

            let min_center = 380.0_f32;
            let right_max_cap = if state.drawer_tab == RightDrawerTab::Browser { 780.0 } else { 560.0 };
            let right_w = if state.drawer_open {
                let max_r = (full.width() - min_center - if state.sidebar_open { 176.0 } else { 0.0 }).clamp(220.0, right_max_cap);
                state.right_width.clamp(220.0, max_r)
            } else {
                0.0_f32
            };
            let left_w = if state.sidebar_open {
                let max_l = (full.width() - min_center - right_w).clamp(176.0, 440.0);
                state.left_width.clamp(176.0, max_l)
            } else {
                0.0_f32
            };
            let left_gap = if state.sidebar_open { SHELL_GUTTER } else { 0.0 };
            let right_gap = if state.drawer_open { SHELL_GUTTER } else { 0.0 };
            let left_rect = Rect::from_min_max(full.min, pos2(full.min.x + left_w, full.max.y));
            let center_rect = Rect::from_min_max(
                pos2(left_rect.max.x + left_gap, full.min.y),
                pos2(full.max.x - right_w - right_gap, full.max.y),
            );
            let right_rect = Rect::from_min_max(pos2(full.max.x - right_w, full.min.y), full.max);

            // -----------------------------------------------------------------
            // LEFT PANE: Seamless #111113 Sidebar (Projects & Sessions)
            // -----------------------------------------------------------------
            if state.sidebar_open {
                ui.painter().rect_filled(left_rect, CornerRadius::ZERO, BG_SIDEBAR());

                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(left_rect.shrink2(vec2(10.0, 6.0))), |ui| {
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new("Coding Agent").font(bold_font(15.5)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (sb_r, _) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::empty());
                        let sb_resp = ui
                            .interact(sb_r, Id::new("code_sidebar_collapse_inner"), Sense::click())
                            .on_hover_text("Collapse sidebar");
                        if sb_resp.hovered() {
                            ui.painter().rect_filled(sb_r, CornerRadius::same(6), BG_CARD());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_sidebar_toggle(ui.painter(), sb_r.center(), 14.0, if sb_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if sb_resp.clicked() {
                            state.sidebar_open = false;
                        }
                    });
                });
                ui.add_space(10.0);

                // Primary Action: full-width "New Conversation" card button matching design spec.
                let (nr, nresp) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
                ui.painter().rect_filled(
                    nr,
                    CornerRadius::same(12),
                    if nresp.hovered() { BG_ELEVATED() } else { BG_CARD() },
                );
                ui.painter().rect_stroke(
                    nr,
                    CornerRadius::same(12),
                    Stroke::new(1.0, if nresp.hovered() { BORDER_STRONG() } else { BORDER_SUBTLE() }),
                    StrokeKind::Inside,
                );
                paint_plus(ui.painter(), pos2(nr.min.x + 18.0, nr.center().y), 12.0, TEXT_MUTED());
                ui.painter().text(
                    pos2(nr.min.x + 34.0, nr.center().y),
                    Align2::LEFT_CENTER,
                    "New Conversation",
                    medium_font(13.0),
                    TEXT_PRIMARY(),
                );
                if nresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if nresp.on_hover_text("Start a new coding session").clicked() {
                    state.active_run_id = None;
                    state.selected_specialist_job = None;
                    state.chat_load_error = None;
                    state.chat_history_loaded = false;
                    state.pin_to_bottom = true;
                    state.jump_to_bottom_now = false;
                    action.new_run_mode = true;
                    ui.memory_mut(|m| m.request_focus(Id::new("code_composer_input")));
                }
                ui.add_space(12.0);

                // Projects section.
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new("Projects").font(medium_font(11.5)).color(TEXT_MUTED()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui
                            .add(egui::Button::new(egui::RichText::new(if server_mode == "cloud" { "+ Laptop" } else { "+ Folder" }).font(regular_font(10.5)).color(TEXT_MUTED())).frame(false))
                            .on_hover_text(if server_mode == "cloud" { "Add a folder from this PC to your Cloud Agent (shared through Local Link)" } else { "Add a local project folder" })
                            .clicked()
                        {
                            if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                                action.add_project_path = Some(folder.to_string_lossy().to_string());
                            }
                        }
                        if ui
                            .add(egui::Button::new(egui::RichText::new("+ New").font(regular_font(10.5)).color(TEXT_MUTED())).frame(false))
                            .on_hover_text("Create a new project")
                            .clicked()
                        {
                            state.new_project_open = !state.new_project_open;
                        }
                    });
                });
                ui.add_space(4.0);
                if state.new_project_open {
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(12))
                        .inner_margin(egui::Margin::same(10))
                        .show(ui, |ui| {
                            ui.add(
                                TextEdit::singleline(&mut state.new_project_name)
                                    .hint_text("Project name")
                                    .desired_width(f32::INFINITY),
                            );
                            ui.add_space(6.0);
                            ui.horizontal(|ui| {
                                let can_create = !state.new_project_name.trim().is_empty();
                                if ui
                                    .add_enabled(
                                        can_create,
                                        egui::Button::new(egui::RichText::new("Create").color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(8)),
                                    )
                                    .clicked()
                                {
                                    action.create_project = Some(state.new_project_name.trim().to_string());
                                    state.new_project_name.clear();
                                    state.new_project_open = false;
                                }
                                if ui.button("Cancel").clicked() {
                                    state.new_project_open = false;
                                }
                            });
                            ui.label(
                                egui::RichText::new(if server_mode == "cloud" {
                                    "Creates a cloud project on your Cloud Agent."
                                } else {
                                    "Creates a project in the connected server workspace."
                                })
                                .font(regular_font(10.0))
                                .color(TEXT_MUTED()),
                            );
                        });
                    ui.add_space(6.0);
                }
                if projects.is_empty() {
                    ui.label(
                        egui::RichText::new(if server_mode == "cloud" {
                            "No projects yet. Create one with + New or add a laptop folder with + Laptop."
                        } else {
                            "No projects yet. Create one with + New or add a folder with + Folder."
                        })
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                    );
                } else {
                    egui::ScrollArea::vertical().id_salt("code_projects_scroll").max_height(150.0).show(ui, |ui| {
                        for p in projects {
                            let sel = state.selected_project_path.as_deref() == Some(p.path.as_str());
                            let mut label = if !p.name.is_empty() { p.name.clone() } else { p.path.clone() };
                            if p.local_pc {
                                label.push_str(if p.online.unwrap_or(true) { " · Laptop" } else { " · Laptop offline" });
                            } else if server_mode == "cloud" {
                                label.push_str(" · Cloud");
                            }
                            let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 30.0), Sense::empty());
                            let row_hovered = ui.rect_contains_pointer(r);
                            let del_r = Rect::from_center_size(pos2(r.max.x - 14.0, r.center().y), vec2(20.0, 20.0));
                            let main_r = Rect::from_min_max(r.min, pos2(del_r.min.x - 2.0, r.max.y));
                            let resp = ui.interact(main_r, Id::new(("code_proj_row", &p.path)), Sense::click());
                            let del_resp = ui
                                .interact(del_r, Id::new(("code_proj_del", &p.path)), Sense::click())
                                .on_hover_text(if p.external || p.local_pc {
                                    "Remove folder from Pikpam (keeps files on disk)"
                                } else {
                                    "Remove project"
                                });
                            if sel {
                                ui.painter().rect_filled(r, CornerRadius::same(12), BG_ELEVATED());
                            } else if row_hovered {
                                ui.painter().rect_filled(r, CornerRadius::same(12), BG_CARD());
                            }
                            if resp.hovered() || del_resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            let dot_col = if sel {
                                ACCENT_COBALT()
                            } else if p.local_pc {
                                if p.online.unwrap_or(true) { ACCENT_COBALT() } else { ACCENT_RED() }
                            } else {
                                TEXT_FAINT()
                            };
                            ui.painter().circle_filled(pos2(r.min.x + 12.0, r.center().y), 3.0, dot_col);
                            let max_chars = ((main_r.width() - 28.0) / 6.5).max(10.0) as usize;
                            let clip: String = if label.chars().count() > max_chars {
                                format!("{}…", label.chars().take(max_chars.saturating_sub(1)).collect::<String>())
                            } else {
                                label.to_string()
                            };
                            ui.painter().text(
                                pos2(r.min.x + 24.0, r.center().y),
                                Align2::LEFT_CENTER,
                                clip,
                                if sel { medium_font(12.5) } else { regular_font(12.5) },
                                if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                            );
                            if row_hovered || sel || del_resp.hovered() {
                                if del_resp.hovered() {
                                    ui.painter().rect_filled(del_r, CornerRadius::same(5), with_alpha(ACCENT_RED(), 38));
                                }
                                paint_close(
                                    ui.painter(),
                                    del_r.center(),
                                    8.0,
                                    if del_resp.hovered() { ACCENT_RED() } else { TEXT_MUTED() },
                                );
                            }
                            if del_resp.clicked() {
                                state.confirm_remove_project = Some(p.clone());
                            } else if resp.on_hover_text(&p.path).clicked() {
                                if state.selected_project_path.as_deref() != Some(p.path.as_str()) {
                                    state.active_run_id = None;
                                    action.new_run_mode = true;
                                }
                                state.selected_project_path = Some(p.path.clone());
                                action.select_project = Some(p.path.clone());
                            }
                            ui.add_space(2.0);
                        }
                    });
                }

                // Confirm Remove Project modal
                if let Some(proj) = state.confirm_remove_project.clone() {
                    let mut close_confirm = ctx.input(|i| i.key_pressed(Key::Escape));
                    let is_linked_only = proj.external || proj.local_pc;
                    egui::Window::new("confirm_remove_project_modal")
                        .title_bar(false)
                        .collapsible(false)
                        .resizable(false)
                        .order(egui::Order::Foreground)
                        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
                        .frame(
                            egui::Frame::NONE
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_STRONG()))
                                .corner_radius(CornerRadius::same(14))
                                .inner_margin(egui::Margin::same(18))
                                .shadow(egui::epaint::Shadow {
                                    offset: [0, 14],
                                    blur: 34,
                                    spread: 0,
                                    color: crate::theme::popover_shadow().color,
                                }),
                        )
                        .show(ctx, |ui| {
                            ui.set_width(370.0);
                            ui.label(
                                egui::RichText::new(format!("Remove \"{}\"?", proj.name))
                                    .font(bold_font(15.0))
                                    .color(TEXT_PRIMARY()),
                            );
                            ui.add_space(6.0);
                            ui.label(
                                egui::RichText::new(&proj.path)
                                    .font(mono_font(10.5))
                                    .color(TEXT_FAINT()),
                            );
                            ui.add_space(8.0);
                            ui.label(
                                egui::RichText::new(if is_linked_only {
                                    "Removes this folder from Pikpam and clears its coding sessions. Your files on disk will NOT be deleted."
                                } else {
                                    "Removes this managed project folder from Agent Gitu Projects and deletes its coding sessions."
                                })
                                .font(regular_font(12.0))
                                .color(TEXT_SECONDARY()),
                            );
                            ui.add_space(14.0);
                            ui.horizontal(|ui| {
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new(if is_linked_only { "Remove" } else { "Remove Project" })
                                                    .font(bold_font(12.0))
                                                    .color(Color32::WHITE),
                                            )
                                            .fill(ACCENT_RED())
                                            .corner_radius(CornerRadius::same(8))
                                            .min_size(vec2(106.0, 30.0)),
                                        )
                                        .clicked()
                                    {
                                        action.remove_project = Some((
                                            proj.path.clone(),
                                            proj.name.clone(),
                                            !is_linked_only,
                                        ));
                                        close_confirm = true;
                                    }
                                    if ui
                                        .add(
                                            egui::Button::new("Cancel")
                                                .fill(BG_ELEVATED())
                                                .corner_radius(CornerRadius::same(8))
                                                .min_size(vec2(72.0, 30.0)),
                                        )
                                        .clicked()
                                    {
                                        close_confirm = true;
                                    }
                                });
                            });
                        });
                    if close_confirm {
                        state.confirm_remove_project = None;
                    }
                }
                if server_mode == "cloud" {
                    ui.label(
                        egui::RichText::new("Cloud projects run on the server. Laptop projects are shared from this PC through Local Link for your Cloud Agent.")
                            .font(regular_font(9.5))
                            .color(TEXT_MUTED()),
                    );
                }

                ui.add_space(12.0);
                ui.horizontal(|ui| {
                    ui.add_space(4.0);
                    ui.label(egui::RichText::new("Sessions").font(medium_font(11.5)).color(TEXT_MUTED()));
                    if let Some(project) = selected_project {
                        let label: String = project.name.chars().take(16).collect();
                        ui.label(egui::RichText::new(format!("· {label}")).font(regular_font(10.5)).color(TEXT_FAINT()));
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.add(egui::Button::new(egui::RichText::new("Refresh").font(regular_font(10.5)).color(TEXT_MUTED())).frame(false)).clicked() {
                            action.refresh_runs = true;
                        }
                    });
                });
                ui.add_space(4.0);

                egui::ScrollArea::vertical().id_salt("code_runs_scroll").auto_shrink([false, false]).show(ui, |ui| {
                    if project_runs.is_empty() {
                        ui.label(egui::RichText::new("No sessions for this project yet.").font(regular_font(11.5)).color(TEXT_MUTED()));
                    } else {
                        for run in &project_runs {
                            let sel = state.active_run_id.as_deref() == Some(run.run_id.as_str());
                            let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 44.0), Sense::click());
                            if sel {
                                ui.painter().rect_filled(r, CornerRadius::same(12), BG_ELEVATED());
                            } else if resp.hovered() {
                                ui.painter().rect_filled(r, CornerRadius::same(12), BG_CARD());
                            }
                            if resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }

                            let (badge_col, badge_txt) = run_status_badge(run);
                            let live_badge = if run.status == "running" && !run.needs_input() {
                                let started = run
                                    .working_since
                                    .as_deref()
                                    .filter(|value| !value.is_empty())
                                    .and_then(parse_iso_secs)
                                    .or_else(|| parse_iso_secs(&run.started_at));
                                started.map(|start| {
                                    format!("Working {}", format_duration_short((system_now_secs() - start).max(0.0)))
                                })
                            } else {
                                None
                            };
                            let badge_txt = live_badge.as_deref().unwrap_or(badge_txt);
                            ui.painter().circle_filled(pos2(r.min.x + 12.0, r.min.y + 15.0), 3.0, badge_col);
                            let max_chars = ((r.width() - 68.0) / 6.5).max(10.0) as usize;
                            let title: String = if run.goal.chars().count() > max_chars {
                                format!("{}…", run.goal.chars().take(max_chars.saturating_sub(1)).collect::<String>())
                            } else {
                                run.goal.clone()
                            };
                            ui.painter().text(
                                pos2(r.min.x + 22.0, r.min.y + 15.0),
                                Align2::LEFT_CENTER,
                                title,
                                if sel { medium_font(12.5) } else { regular_font(12.5) },
                                if sel || resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                            );
                            ui.painter().text(
                                pos2(r.min.x + 22.0, r.min.y + 31.0),
                                Align2::LEFT_CENTER,
                                badge_txt,
                                regular_font(10.5),
                                TEXT_FAINT(),
                            );

                            // Delete session: always accessible cleanly on the right.
                            let xr = Rect::from_center_size(pos2(r.max.x - 16.0, r.center().y), vec2(20.0, 20.0));
                            let xresp = ui
                                .interact(xr, Id::new(("del_run", &run.run_id)), Sense::click())
                                .on_hover_text("Delete session");
                            if xresp.hovered() {
                                ui.painter().circle_filled(xr.center(), 9.5, BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_close(
                                ui.painter(),
                                xr.center(),
                                8.5,
                                if xresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() },
                            );
                            if xresp.clicked() {
                                action.delete_run = Some(run.run_id.clone());
                            } else if resp.clicked() {
                                state.active_run_id = Some(run.run_id.clone());
                                state.pin_to_bottom = true;
                                action.select_run = Some(run.run_id.clone());
                            }
                            ui.add_space(3.0);
                        }
                    }
                });
                });
            }

            // -----------------------------------------------------------------
            // CENTER PANE: Curved #0C0C0D Chat Frame directly under unified top bar
            // -----------------------------------------------------------------
            let chat_canvas_rect = center_rect;
            paint_curved_canvas(ui.painter(), chat_canvas_rect);
            if !is_light_mode() {
                ui.painter().rect_filled(
                    chat_canvas_rect,
                    CornerRadius::same(crate::theme::CANVAS_RADIUS),
                    CODING_CANVAS,
                );
                ui.painter().rect_stroke(
                    chat_canvas_rect,
                    CornerRadius::same(crate::theme::CANVAS_RADIUS),
                    Stroke::new(1.0, BORDER_SUBTLE()),
                    StrokeKind::Inside,
                );
            }

            let composer_col_w = (chat_canvas_rect.width() - 48.0).clamp(260.0, 768.0);
            let code_text_width = (composer_col_w - 28.0).max(160.0);
            let est_lines = crate::ui::wrapped_text_rows(ctx, &state.composer_text, code_text_width).clamp(1, 10);
            let pill_h = 62.0 + est_lines as f32 * 19.0;
            let has_staged_tags = state.active_run_id.is_none() && !state.pending_tagged_folders.is_empty();
            let attach_h = if state.attachments.is_empty() && !has_staged_tags { 0.0 } else { 30.0 };
            let composer_h = pill_h + 28.0 + attach_h;
            model_btn_anchor = pos2(chat_canvas_rect.center().x - composer_col_w * 0.5 + 42.0, chat_canvas_rect.max.y - composer_h);
            let composer_rect = Rect::from_min_max(pos2(chat_canvas_rect.min.x, chat_canvas_rect.max.y - composer_h), chat_canvas_rect.max);
            // Cloud coding runs execute directly on an online linked-PC folder
            // via Local Link now, so the amber notice only remains when that
            // linked PC is offline and nothing can reach the folder.
            let laptop_project = projects
                .iter()
                .find(|p| p.path == proj_path && p.local_pc && p.online == Some(false));
            let laptop_notice_h = if laptop_project.is_some() { 34.0 } else { 0.0 };
            let laptop_notice_rect = Rect::from_min_max(
                pos2(chat_canvas_rect.min.x + 12.0, chat_canvas_rect.min.y + 4.0),
                pos2(chat_canvas_rect.max.x - 12.0, chat_canvas_rect.min.y + 4.0 + laptop_notice_h),
            );
            let chat_notice_h = if active_run.is_some() && events.is_empty() { 36.0 } else { 0.0 };
            let chat_notice_rect = Rect::from_min_max(
                pos2(chat_canvas_rect.min.x + 12.0, laptop_notice_rect.max.y),
                pos2(chat_canvas_rect.max.x - 12.0, laptop_notice_rect.max.y + chat_notice_h),
            );
            let timeline_rect = Rect::from_min_max(
                pos2(chat_canvas_rect.min.x + 2.0, chat_notice_rect.max.y),
                pos2(chat_canvas_rect.max.x - 2.0, composer_rect.min.y),
            );

            // Offline linked-PC warning. Online laptop projects are coded directly
            // over Local Link, so no banner is shown for them.
            if let Some(lp) = laptop_project {
                ui.painter().rect_filled(laptop_notice_rect, CornerRadius::ZERO, with_alpha(ACCENT_AMBER(), 24));
                ui.painter().line_segment(
                    [pos2(laptop_notice_rect.min.x, laptop_notice_rect.max.y - 0.5), pos2(laptop_notice_rect.max.x, laptop_notice_rect.max.y - 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                let device = lp.device_name.as_deref().unwrap_or("your laptop");
                let notice = format!(
                    "Laptop project on {device} is offline. Open Pikpam on that PC to reconnect Local Link, then try again."
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(laptop_notice_rect.shrink2(vec2(14.0, 4.0))), |ui| {
                    ui.horizontal_centered(|ui| {
                        ui.add(egui::Label::new(egui::RichText::new(notice).font(regular_font(11.0)).color(TEXT_SECONDARY())).truncate());
                    });
                });
            }

            if chat_notice_h > 0.0 {
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(chat_notice_rect.shrink2(vec2(16.0, 7.0))), |ui| {
                    let message = state.chat_load_error.as_deref().unwrap_or(if state.chat_history_loaded {
                        "No messages in this session yet."
                    } else {
                        "Loading coding chat history…"
                    });
                    let color = if state.chat_load_error.is_some() { ACCENT_RED() } else { TEXT_MUTED() };
                    ui.label(egui::RichText::new(message).font(regular_font(11.5)).color(color));
                });
            }

            // Smart auto-scroll timeline (spacious centered column matching `max-w-3xl`).
            let content_w = (timeline_rect.width() - 48.0).clamp(260.0, 768.0);
            let left_pad = ((timeline_rect.width() - content_w) * 0.5).max(24.0);
            let mut scroll_max_y = 0.0_f32;
            let mut scroll_off_y = 0.0_f32;
            let user_scrolled_up = ui.rect_contains_pointer(timeline_rect)
                && ui.input(|i| i.raw_scroll_delta.y > 0.25 || i.smooth_scroll_delta.y > 0.25);
            if user_scrolled_up {
                state.pin_to_bottom = false;
            }

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(timeline_rect), |ui| {
                ui.set_clip_rect(timeline_rect);
                let scroll_area = egui::ScrollArea::vertical()
                    .id_salt(("coding_timeline_scroll", state.active_run_id.as_deref().unwrap_or("new")))
                    .max_height(timeline_rect.height())
                    .auto_shrink([false, false])
                    .stick_to_bottom(state.pin_to_bottom);
                let jump_to_bottom_now = state.jump_to_bottom_now;
                if jump_to_bottom_now {
                    state.jump_to_bottom_now = false;
                    state.pin_to_bottom = true;
                }
                let scroll_out = scroll_area.show(ui, |ui| {
                    ui.add_space(16.0);

                    if let Some(run) = active_run {
                        let md_style = MarkdownStyle {
                            body_size: 14.0,
                            text_color: CODING_PROSE,
                            muted_color: CODING_MUTED,
                            accent_color: CODING_PROSE,
                            code_bg: BG_CARD(),
                            code_fg: ACCENT_COBALT(),
                            quote_bg: BG_CARD(),
                            link_color: ACCENT_BLUE(),
                            highlight_bg: highlight_text_bg(),
                            highlight_fg: TEXT_PRIMARY(),
                            thick_body: false,
                        };

                        // Clean frameless left-bar Task header (no bubble).
                        ui.horizontal(|ui| {
                            ui.add_space(left_pad);
                            let hdr = ui.vertical(|ui| {
                                ui.set_width(content_w);
                                ui.horizontal(|ui| {
                                    ui.label(egui::RichText::new("TASK").font(bold_font(9.0)).color(TEXT_FAINT()));
                                    if let Some(u) = &run.usage {
                                        let in_t = u.input_tokens.unwrap_or(0);
                                        let out_t = u.output_tokens.unwrap_or(0);
                                        let cost = u.cost_usd.map(|c| format!(" · ${c:.4}")).unwrap_or_default();
                                        ui.label(egui::RichText::new(format!("{in_t} in · {out_t} out{cost}")).font(mono_font(9.5)).color(TEXT_FAINT()));
                                    }
                                });
                                ui.add_space(2.0);
                                ui.add(egui::Label::new(egui::RichText::new(&run.goal).font(bold_font(14.5)).color(TEXT_PRIMARY())).selectable(true).wrap());
                            });
                            let hr = hdr.response.rect;
                            ui.painter().rect_filled(
                                Rect::from_min_max(pos2(hr.min.x - 10.0, hr.min.y + 2.0), pos2(hr.min.x - 8.0, hr.max.y - 2.0)),
                                CornerRadius::same(1),
                                BORDER_STRONG(),
                            );
                        });
                        ui.add_space(12.0);

                        // Structured Cursor / Claude Code / Codex streaming feed.
                        let feed = build_coding_feed(run, events, frames);
                        let selected_specialist_id = state.selected_specialist_job.clone();
                        let selected_specialist = selected_specialist_id
                            .as_deref()
                            .and_then(|id| specialist_jobs.iter().find(|job| job.id == id));
                        if let Some(job) = selected_specialist {
                            render_specialist_header(ui, job, content_w, left_pad, time);
                            let started = job.started_at.as_deref().and_then(parse_iso_secs);
                            let finished = job.finished_at.as_deref().and_then(parse_iso_secs);
                            let live = job.is_active();
                            let status = if !job.feed.live_status.is_empty() {
                                job.feed.live_status.as_str()
                            } else if !job.current.trim().is_empty() {
                                job.current.as_str()
                            } else {
                                job.phase_label()
                            };
                            paint_coding_feed_items(
                                ui,
                                state,
                                &mut action,
                                &job.feed,
                                &run.run_id,
                                &md_style,
                                content_w,
                                left_pad,
                                server_url,
                                time,
                                100_000,
                                live,
                                &job.feed.stream_text,
                                status,
                                started,
                                finished,
                            );
                            if live {
                                ctx.request_repaint();
                            }
                        } else {
                            let started = run
                                .working_since
                                .as_deref()
                                .filter(|s| !s.is_empty())
                                .unwrap_or(run.started_at.as_str());
                            let started_at = parse_iso_secs(started);
                            let finished_at = run.finished_at.as_deref().and_then(parse_iso_secs);
                            let status = if let Some(waiting) = waiting_status {
                                waiting.to_string()
                            } else if !feed.live_status.is_empty() {
                                feed.live_status.clone()
                            } else if !feed.stream_text.trim().is_empty() {
                                "Writing response".to_string()
                            } else {
                                "Thinking".to_string()
                            };
                            paint_coding_feed_items(
                                ui,
                                state,
                                &mut action,
                                &feed,
                                &run.run_id,
                                &md_style,
                                content_w,
                                left_pad,
                                server_url,
                                time,
                                0,
                                is_running,
                                &feed.stream_text,
                                &status,
                                started_at,
                                finished_at,
                            );
                            if is_running {
                                ctx.request_repaint();
                            }
                        }

                        if let Some(err) = run.error.as_deref().filter(|s| !s.is_empty()) {
                            ui.add_space(6.0);
                            ui.horizontal(|ui| {
                                ui.add_space(left_pad);
                                ui.add(egui::Label::new(egui::RichText::new(format!("Error: {err}")).font(mono_font(11.2)).color(ACCENT_RED())).selectable(true).wrap());
                            });
                        }
                        // Pending Approvals gates.
                        for ap in &run.pending_approvals {
                            ui.horizontal(|ui| {
                                ui.add_space(left_pad);
                                egui::Frame::NONE
                                    .fill(with_alpha(ACCENT_AMBER(), 16))
                                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_AMBER(), 120)))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(12))
                                    .show(ui, |ui| {
                                        ui.set_width((content_w - 24.0).max(200.0));
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new(format!("Approval Required · {}", ap.tool)).font(bold_font(12.5)).color(ACCENT_AMBER()));
                                            ui.label(egui::RichText::new("The task is paused until you approve or deny this action.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                            if !ap.why.is_empty() {
                                                ui.label(egui::RichText::new(&ap.why).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                            }
                                            if !ap.summary.is_empty() {
                                                ui.add(egui::Label::new(egui::RichText::new(&ap.summary).font(mono_font(11.5)).color(TEXT_PRIMARY())).selectable(true).wrap());
                                            }
                                            ui.add_space(8.0);
                                            ui.horizontal(|ui| {
                                                if ui
                                                    .add(egui::Button::new(egui::RichText::new("Approve").font(medium_font(11.5)).color(Color32::from_rgb(0x0A, 0x1A, 0x10))).fill(ACCENT_GREEN()).corner_radius(CornerRadius::same(7)))
                                                    .clicked()
                                                {
                                                    action.resolve_approval = Some((ap.id.clone(), true));
                                                }
                                                if ui
                                                    .add(egui::Button::new(egui::RichText::new("Deny").font(regular_font(11.5)).color(ACCENT_RED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7)))
                                                    .clicked()
                                                {
                                                    action.resolve_approval = Some((ap.id.clone(), false));
                                                }
                                            });
                                        });
                                    });
                            });
                            ui.add_space(8.0);
                        }

                        // Pending Plan Review gate.
                        if let Some(pr) = &run.pending_plan_review {
                            ui.horizontal(|ui| {
                                ui.add_space(left_pad);
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(12))
                                    .show(ui, |ui| {
                                        ui.set_width((content_w - 24.0).max(200.0));
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("Plan Review").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                            for (idx, step) in pr.steps.iter().enumerate() {
                                                ui.label(egui::RichText::new(format!("{}. {}", idx + 1, step.description)).font(regular_font(12.0)).color(TEXT_PRIMARY()));
                                                if !step.verification.is_empty() {
                                                    ui.label(egui::RichText::new(format!("   Verify: {}", step.verification)).font(mono_font(10.5)).color(TEXT_MUTED()));
                                                }
                                            }
                                            ui.add_space(6.0);
                                            ui.add(TextEdit::singleline(&mut state.plan_note).hint_text("Optional note or revision feedback...").desired_width(f32::INFINITY));
                                            ui.add_space(6.0);
                                            ui.horizontal(|ui| {
                                                if ui
                                                    .add(egui::Button::new(egui::RichText::new("Approve Plan").color(Color32::from_rgb(0x0A, 0x1A, 0x10))).fill(ACCENT_GREEN()).corner_radius(CornerRadius::same(7)))
                                                    .clicked()
                                                {
                                                    let n = (!state.plan_note.trim().is_empty()).then(|| state.plan_note.trim().to_string());
                                                    action.resolve_plan_review = Some((pr.id.clone(), true, n));
                                                    state.plan_note.clear();
                                                }
                                                if ui
                                                    .add(egui::Button::new(egui::RichText::new("Revise / Reject").color(ACCENT_RED())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7)))
                                                    .clicked()
                                                {
                                                    let n = (!state.plan_note.trim().is_empty()).then(|| state.plan_note.trim().to_string());
                                                    action.resolve_plan_review = Some((pr.id.clone(), false, n));
                                                    state.plan_note.clear();
                                                }
                                            });
                                        });
                                    });
                            });
                            ui.add_space(8.0);
                        }

                        // Pending Clarification Questions gate.
                        if let Some(pq) = &run.pending_questions {
                            ui.horizontal(|ui| {
                                ui.add_space(left_pad);
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(12))
                                    .show(ui, |ui| {
                                        ui.set_width((content_w - 24.0).max(200.0));
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("Clarification Needed").font(bold_font(12.5)).color(TEXT_PRIMARY()));
                                            for (qi, q) in pq.questions.iter().enumerate() {
                                                let key = format!("{}:{qi}", pq.id);
                                                ui.add_space(4.0);
                                                ui.label(egui::RichText::new(&q.question).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                                                if !q.options.is_empty() {
                                                    ui.horizontal_wrapped(|ui| {
                                                        for opt in &q.options {
                                                            let sel = state.question_answers.get(&key).map(String::as_str) == Some(opt.as_str());
                                                            if ui.selectable_label(sel, opt).clicked() {
                                                                state.question_answers.insert(key.clone(), opt.clone());
                                                            }
                                                        }
                                                    });
                                                }
                                                let entry = state.question_answers.entry(key).or_default();
                                                ui.add(TextEdit::singleline(entry).hint_text("Type answer...").desired_width(f32::INFINITY));
                                            }
                                            ui.add_space(8.0);
                                            if ui
                                                .add(egui::Button::new(egui::RichText::new("Submit Answers").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(7)))
                                                .clicked()
                                            {
                                                let answers: Vec<String> = pq
                                                    .questions
                                                    .iter()
                                                    .enumerate()
                                                    .map(|(qi, q)| {
                                                        let ans = state
                                                            .question_answers
                                                            .get(&format!("{}:{qi}", pq.id))
                                                            .map(|s| s.trim())
                                                            .unwrap_or("");
                                                        if ans.is_empty() {
                                                            String::new()
                                                        } else if pq.questions.len() > 1 {
                                                            format!("{} — {ans}", q.question)
                                                        } else {
                                                            ans.to_string()
                                                        }
                                                    })
                                                    .filter(|s| !s.is_empty())
                                                    .collect();
                                                if !answers.is_empty() {
                                                    action.submit_answers = Some((pq.id.clone(), answers));
                                                }
                                            }
                                        });
                                    });
                            });
                            ui.add_space(8.0);
                        }

                        // Pending secure connection request (API key / provider credentials).
                        if let Some(conn) = &run.pending_connection {
                            let req = conn.requirement.as_ref();
                            let is_model_provider = req
                                .and_then(|r| r.credential_target.as_ref())
                                .is_some_and(|t| t.kind == "model-provider");
                            let is_reauth = req.is_some_and(|r| {
                                r.request_type == "reauth"
                                    || r.existing_connection_id
                                        .as_deref()
                                        .is_some_and(|id| !id.is_empty())
                            });
                            let label = state.connection_label.trim();
                            let label_display = if label.is_empty() { "your provider" } else { label };
                            let heading = if is_reauth {
                                format!("Update access to {label_display}")
                            } else {
                                format!("Connect {label_display} to continue")
                            };
                            let description = req
                                .map(|r| r.description.trim())
                                .filter(|d| !d.is_empty())
                                .unwrap_or("Access is needed to continue this task.");
                            ui.add_space(8.0);
                            ui.horizontal(|ui| {
                                ui.add_space(left_pad);
                                egui::Frame::NONE
                                    .fill(with_alpha(ACCENT_BLUE(), 14))
                                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 120)))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(12))
                                    .show(ui, |ui| {
                                        ui.set_width((content_w - 24.0).max(200.0));
                                        ui.vertical(|ui| {
                                            ui.label(egui::RichText::new("SECURE CONNECTION").font(bold_font(9.5)).color(ACCENT_BLUE()));
                                            ui.label(egui::RichText::new(heading).font(bold_font(13.0)).color(TEXT_PRIMARY()));
                                            ui.label(egui::RichText::new(description).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                                            if let Some(required_for) = req.map(|r| r.required_for.trim()).filter(|s| !s.is_empty()) {
                                                ui.label(egui::RichText::new(format!("Needed for: {required_for}")).font(regular_font(11.0)).color(TEXT_MUTED()));
                                            }
                                            ui.add_space(8.0);
                                            ui.label(egui::RichText::new("API key or access token").font(medium_font(11.0)).color(TEXT_SECONDARY()));
                                            ui.horizontal(|ui| {
                                                let key_w = (ui.available_width() - 72.0).max(120.0);
                                                ui.add(
                                                    TextEdit::singleline(&mut state.connection_token)
                                                        .password(!state.connection_show_key)
                                                        .hint_text("Paste your key here")
                                                        .desired_width(key_w),
                                                );
                                                if ui
                                                    .add(
                                                        egui::Button::new(if state.connection_show_key { "Hide" } else { "Show" })
                                                            .fill(BG_ELEVATED())
                                                            .corner_radius(CornerRadius::same(7)),
                                                    )
                                                    .clicked()
                                                {
                                                    state.connection_show_key = !state.connection_show_key;
                                                }
                                            });
                                            ui.label(egui::RichText::new("Saved securely on this device. Never sent to the model or task history.").font(regular_font(10.5)).color(TEXT_MUTED()));
                                            if !is_model_provider && !is_reauth {
                                                ui.add_space(8.0);
                                                ui.label(egui::RichText::new("Connection settings").font(bold_font(9.5)).color(TEXT_FAINT()));
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new("Name").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                    ui.add(TextEdit::singleline(&mut state.connection_label).desired_width(180.0));
                                                });
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new("Provider").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                    ui.add(TextEdit::singleline(&mut state.connection_provider).desired_width(180.0));
                                                });
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new("API address").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                    ui.add(TextEdit::singleline(&mut state.connection_base_url).hint_text("https://api.example.com").desired_width(240.0));
                                                });
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new("API docs").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                    ui.add(TextEdit::singleline(&mut state.connection_docs_url).desired_width(240.0));
                                                });
                                                ui.horizontal(|ui| {
                                                    ui.label(egui::RichText::new("Test path").font(regular_font(10.5)).color(TEXT_MUTED()));
                                                    ui.add(TextEdit::singleline(&mut state.connection_validation_path).desired_width(180.0));
                                                });
                                            }
                                            ui.add_space(10.0);
                                            let can_submit = !state.connection_token.trim().is_empty()
                                                && !state.connection_submitting
                                                && (is_model_provider
                                                    || is_reauth
                                                    || state.connection_base_url.trim().starts_with("http"));
                                            if ui
                                                .add_enabled(
                                                    can_submit,
                                                    egui::Button::new(
                                                        egui::RichText::new(if state.connection_submitting {
                                                            "Checking connection…"
                                                        } else if is_reauth || is_model_provider {
                                                            "Save key and continue"
                                                        } else {
                                                            "Connect and continue"
                                                        })
                                                        .font(medium_font(11.5))
                                                        .color(if can_submit { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                                                    )
                                                    .fill(if can_submit { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                                    .corner_radius(CornerRadius::same(7)),
                                                )
                                                .clicked()
                                            {
                                                state.connection_submitting = true;
                                                action.submit_connection = Some(RunConnectionSubmission {
                                                    run_id: state.active_run_id.clone().unwrap_or_default(),
                                                    existing_connection_id: req.and_then(|r| r.existing_connection_id.clone()),
                                                    label: state.connection_label.trim().to_string(),
                                                    provider: if state.connection_provider.trim().is_empty() {
                                                        req.and_then(|r| r.provider_hint.clone()).unwrap_or_else(|| "provider".to_string())
                                                    } else {
                                                        state.connection_provider.trim().to_lowercase()
                                                    },
                                                    base_url: state.connection_base_url.trim().to_string(),
                                                    documentation_url: Some(state.connection_docs_url.trim().to_string())
                                                        .filter(|s| !s.is_empty()),
                                                    validation_path: if state.connection_validation_path.trim().is_empty() {
                                                        "/".to_string()
                                                    } else {
                                                        state.connection_validation_path.trim().to_string()
                                                    },
                                                    capabilities: req.map(|r| r.capabilities.clone()).unwrap_or_default(),
                                                    token: state.connection_token.trim().to_string(),
                                                });
                                            }
                                        });
                                    });
                            });
                        }

                    } else {
                        // Empty / New Coding Run hero.
                        ui.add_space((timeline_rect.height() * 0.24).max(32.0));
                        ui.vertical_centered(|ui| {
                            let (ir, _) = ui.allocate_exact_size(vec2(48.0, 48.0), Sense::hover());
                            ui.painter().rect_filled(ir, CornerRadius::same(14), BG_ELEVATED());
                            ui.painter().rect_stroke(ir, CornerRadius::same(14), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                            paint_code_brackets(ui.painter(), ir.center(), 24.0, TEXT_PRIMARY());
                            ui.add_space(12.0);
                            ui.label(egui::RichText::new("Pikpam Coding Agent").font(bold_font(18.0)).color(TEXT_PRIMARY()));
                            ui.add_space(4.0);
                            ui.label(egui::RichText::new("Start a coding task, inspect git diffs, approve commands, and restore checkpoints.").font(regular_font(12.5)).color(TEXT_MUTED()));
                        });
                    }

                    ui.add_space(26.0);
                    if jump_to_bottom_now {
                        // Scroll the end of the timeline into view on the next frame
                        // instead of forcing an infinite offset (which showed a blank page).
                        ui.scroll_to_rect(ui.min_rect(), Some(egui::Align::BOTTOM));
                    }
                });

                scroll_off_y = scroll_out.state.offset.y;
                scroll_max_y = (scroll_out.content_size.y - scroll_out.inner_rect.height()).max(0.0);
                state.last_max_scroll_y = scroll_max_y;
                if scroll_max_y > 16.0 && scroll_off_y < scroll_max_y - 28.0 && !state.jump_to_bottom_now {
                    state.pin_to_bottom = false;
                } else if scroll_off_y >= scroll_max_y - 14.0 {
                    state.pin_to_bottom = true;
                }
            });

            // Floating "↓ Jump to bottom" button when paused above bottom.
            if !state.pin_to_bottom && scroll_max_y > 40.0 && scroll_off_y < scroll_max_y - 24.0 {
                let fade_h = 64.0_f32.min(timeline_rect.height() * 0.3);
                let fade_rect = Rect::from_min_max(
                    pos2(timeline_rect.min.x, timeline_rect.max.y - fade_h),
                    timeline_rect.max,
                );
                paint_bottom_fade(
                    ui.painter(),
                    fade_rect,
                    if is_light_mode() { BG_APP() } else { CODING_CANVAS },
                );
                let jb_rect = Rect::from_center_size(
                    pos2(timeline_rect.center().x, timeline_rect.max.y - 20.0),
                    vec2(126.0, 26.0),
                );
                let jb_resp = ui.interact(jb_rect, Id::new("code_jump_bottom_btn"), Sense::click());
                ui.painter().rect_filled(jb_rect, CornerRadius::same(13), BG_ELEVATED());
                ui.painter().rect_stroke(jb_rect, CornerRadius::same(13), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                paint_down_arrow(ui.painter(), pos2(jb_rect.min.x + 18.0, jb_rect.center().y), 3.8, TEXT_PRIMARY());
                ui.painter().text(
                    pos2(jb_rect.min.x + 29.0, jb_rect.center().y),
                    Align2::LEFT_CENTER,
                    "Jump to bottom",
                    medium_font(11.0),
                    TEXT_PRIMARY(),
                );
                if jb_resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if jb_resp.clicked() {
                    state.jump_to_bottom_now = true;
                    state.pin_to_bottom = true;
                }
            }

            // Centered Floating Composer Dock (aligned to max-w-3xl = 768px with #19191C card & #27272A border).
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(composer_rect), |ui| {
                let comp_left = composer_rect.center().x - composer_col_w * 0.5;
                let has_staged_tags = state.active_run_id.is_none() && !state.pending_tagged_folders.is_empty();
                if !state.attachments.is_empty() || has_staged_tags {
                    let chip_rect = Rect::from_min_max(
                        pos2(comp_left, composer_rect.min.y + 4.0),
                        pos2(comp_left + composer_col_w, composer_rect.min.y + 30.0),
                    );
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(chip_rect), |ui| {
                        ui.horizontal(|ui| {
                            let mut remove_idx = None;
                            for (i, path) in state.attachments.iter().enumerate() {
                                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(8))
                                    .inner_margin(egui::Margin::symmetric(8, 3))
                                    .show(ui, |ui| {
                                        ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(name).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                                            if ui.add(egui::Button::new("×").frame(false)).clicked() {
                                                remove_idx = Some(i);
                                            }
                                        });
                                    });
                            }
                            if let Some(idx) = remove_idx {
                                state.attachments.remove(idx);
                            }
                            if has_staged_tags {
                                let mut remove_tag_idx = None;
                                for (i, tagged) in state.pending_tagged_folders.iter().enumerate() {
                                    let leaf = tagged
                                        .split(|c| c == '\\' || c == '/')
                                        .filter(|s| !s.is_empty())
                                        .last()
                                        .unwrap_or(tagged.as_str());
                                    egui::Frame::NONE
                                        .fill(with_alpha(ACCENT_GREEN(), 22))
                                        .stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 80)))
                                        .corner_radius(CornerRadius::same(8))
                                        .inner_margin(egui::Margin::symmetric(8, 3))
                                        .show(ui, |ui| {
                                            ui.horizontal(|ui| {
                                                ui.label(egui::RichText::new(format!("Tag: {leaf}")).font(medium_font(11.0)).color(ACCENT_GREEN()))
                                                    .on_hover_text(tagged);
                                                if ui.add(egui::Button::new("×").frame(false)).clicked() {
                                                    remove_tag_idx = Some(i);
                                                }
                                            });
                                        });
                                }
                                if let Some(idx) = remove_tag_idx {
                                    state.pending_tagged_folders.remove(idx);
                                }
                            }
                        });
                    });
                }

                let pill_rect = Rect::from_min_max(
                    pos2(comp_left, composer_rect.max.y - 18.0 - pill_h),
                    pos2(comp_left + composer_col_w, composer_rect.max.y - 18.0),
                );
                let focused = ui.memory(|m| m.has_focus(Id::new("code_composer_input")));
                ui.painter().rect_filled(pill_rect, CornerRadius::same(16), Color32::TRANSPARENT);
                ui.painter().rect_stroke(pill_rect, CornerRadius::same(16), Stroke::new(1.0, if focused { BORDER_STRONG() } else { BORDER_SUBTLE() }), StrokeKind::Inside);

                let toolbar_y = pill_rect.max.y - 21.0;

                // Left toolbar inside composer: + action menu (Agent/Plan/Ask, Tag folder, Attach files) + Model & Effort + active mode pill.
                let plus_r = Rect::from_center_size(pos2(pill_rect.min.x + 22.0, toolbar_y), vec2(26.0, 26.0));
                plus_btn_rect = plus_r;
                plus_btn_anchor = pos2(pill_rect.min.x, pill_rect.min.y - 8.0);
                let plus_resp = ui
                    .interact(plus_r, Id::new("code_composer_plus_btn"), Sense::click())
                    .on_hover_text("Mode (Agent / Plan / Ask), tag folder, or attach files");
                if state.plus_menu_open || plus_resp.hovered() {
                    ui.painter().rect_filled(plus_r, CornerRadius::same(7), BG_ELEVATED());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(
                    ui.painter(),
                    plus_r.center(),
                    12.0,
                    if state.plus_menu_open || plus_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                );
                if plus_resp.clicked() {
                    state.plus_menu_open = !state.plus_menu_open;
                    if state.plus_menu_open {
                        state.model_picker_open = false;
                        state.specialist_picker_open = false;
                    }
                }

                let mut tx = plus_r.max.x + 6.0;
                let cur_model = state
                    .selected_model
                    .as_deref()
                    .or_else(|| active_run.and_then(|r| r.model.as_deref()))
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .or_else(|| models.and_then(ModelsCatalogResponse::effective_model))
                    .unwrap_or_else(|| "Model".into());
                let selector_txt = format!("{cur_model}  {}", state.effort);
                let sel_max_w = (pill_rect.width() - 180.0).clamp(112.0, 250.0);
                let sel_w = (selector_txt.len() as f32 * 5.9 + 42.0).clamp(112.0, sel_max_w);
                let mr = Rect::from_min_size(pos2(tx, toolbar_y - 12.0), vec2(sel_w, 24.0));
                model_btn_rect = mr;
                model_btn_anchor = pos2(mr.min.x, pill_rect.min.y - 8.0);
                let mresp = ui.interact(mr, Id::new("code_composer_model_btn"), Sense::click());
                if state.model_picker_open || mresp.hovered() {
                    ui.painter().rect_filled(mr, CornerRadius::same(8), BG_ELEVATED());
                }
                paint_sparkle(ui.painter(), pos2(mr.min.x + 11.0, mr.center().y), 11.0, ACCENT_COBALT());
                let max_mc = ((mr.width() - 36.0) / 5.9).max(8.0) as usize;
                let clip_m: String = if selector_txt.chars().count() > max_mc {
                    format!("{}…", selector_txt.chars().take(max_mc.saturating_sub(1)).collect::<String>())
                } else {
                    selector_txt
                };
                ui.painter().text(pos2(mr.min.x + 22.0, mr.center().y), Align2::LEFT_CENTER, clip_m, medium_font(11.5), TEXT_PRIMARY());
                paint_chevron_down(ui.painter(), pos2(mr.max.x - 10.0, mr.center().y), 8.0, TEXT_MUTED());
                if mresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if mresp.on_hover_text("Select model & reasoning effort").clicked() {
                    state.model_picker_open = !state.model_picker_open;
                    if state.model_picker_open {
                        state.plus_menu_open = false;
                        state.specialist_picker_open = false;
                    }
                }
                tx = mr.max.x + 8.0;

                // Specialists selector pill (Auto delegation across all specialists, or target a specific specialist).
                let spec_lbl = match state.selected_specialist.as_deref().filter(|s| !s.is_empty()) {
                    Some(name) => format!("@{name}"),
                    None if !specialists.is_empty() => format!("Specialists ({})", specialists.len()),
                    None => "Specialists".to_string(),
                };
                let spec_max_w = (pill_rect.max.x - 76.0 - tx).max(0.0);
                if spec_max_w >= 68.0 {
                    let spec_w = (spec_lbl.chars().count() as f32 * 5.8 + 26.0).clamp(68.0, spec_max_w.min(138.0));
                    let spec_r = Rect::from_min_size(pos2(tx, toolbar_y - 11.5), vec2(spec_w, 23.0));
                    spec_btn_rect = spec_r;
                    spec_btn_anchor = pos2(spec_r.min.x, pill_rect.min.y - 8.0);
                    let spec_resp = ui
                        .interact(spec_r, Id::new("code_specialists_btn"), Sense::click())
                        .on_hover_text("Delegate to coding specialists or configure specialist models & roles");
                    let spec_active = state.specialist_picker_open || state.selected_specialist.is_some();
                    ui.painter().rect_filled(
                        spec_r,
                        CornerRadius::same(7),
                        if spec_resp.hovered() || spec_active { BG_ELEVATED() } else { BG_INPUT() },
                    );
                    ui.painter().rect_stroke(
                        spec_r,
                        CornerRadius::same(7),
                        Stroke::new(
                            1.0,
                            if state.selected_specialist.is_some() {
                                with_alpha(ACCENT_COBALT(), 160)
                            } else {
                                BORDER_SUBTLE()
                            },
                        ),
                        StrokeKind::Inside,
                    );
                    let max_sc = ((spec_r.width() - 22.0) / 5.8).max(6.0) as usize;
                    let clip_s: String = if spec_lbl.chars().count() > max_sc {
                        format!("{}…", spec_lbl.chars().take(max_sc.saturating_sub(1)).collect::<String>())
                    } else {
                        spec_lbl
                    };
                    ui.painter().text(
                        pos2(spec_r.min.x + 8.0, spec_r.center().y),
                        Align2::LEFT_CENTER,
                        clip_s,
                        medium_font(10.8),
                        if state.selected_specialist.is_some() { ACCENT_COBALT() } else { TEXT_PRIMARY() },
                    );
                    paint_chevron_down(ui.painter(), pos2(spec_r.max.x - 9.0, spec_r.center().y), 7.0, TEXT_MUTED());
                    if spec_resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if spec_resp.clicked() {
                        state.specialist_picker_open = !state.specialist_picker_open;
                        if state.specialist_picker_open {
                            state.plus_menu_open = false;
                            state.model_picker_open = false;
                        }
                    }
                }

                let btn_r = Rect::from_center_size(pos2(pill_rect.max.x - 22.0, toolbar_y), vec2(32.0, 32.0));
                let bresp = ui.interact(btn_r, Id::new("code_send_stop_btn"), Sense::click());
                if bresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                if is_running {
                    ui.painter().circle_filled(btn_r.center(), 15.0, ACCENT_RED());
                    ui.painter().circle_stroke(
                        btn_r.center(),
                        15.0,
                        Stroke::new(1.0, with_alpha(Color32::WHITE, 55)),
                    );
                    paint_stop_square(ui.painter(), btn_r.center(), 10.5, Color32::WHITE);
                    if bresp.on_hover_text("Stop run").clicked() {
                        if let Some(rid) = state.active_run_id.clone() {
                            action.stop_run = Some(rid);
                        }
                    }
                } else {
                    ui.painter().circle_filled(btn_r.center(), 15.0, ACCENT_WHITE_BTN());
                    paint_send_arrow(ui.painter(), btn_r.center(), 13.0, ACCENT_WHITE_BTN_TEXT());
                    if bresp.on_hover_text("Send").clicked() {
                        let txt = state.composer_text.trim_end_matches('\n').trim().to_string();
                        let files = encode_coding_attachments(&state.attachments);
                        if !txt.is_empty() || !files.is_empty() {
                            if let Some(rid) = state.active_run_id.clone() {
                                action.send_run_msg = Some((
                                    rid,
                                    txt,
                                    state.mode.clone(),
                                    state.selected_provider.clone(),
                                    state.selected_model.clone(),
                                    state.effort.to_ascii_lowercase(),
                                    files,
                                ));
                            } else {
                                action.start_run = Some((
                                    txt,
                                    proj_path.clone(),
                                    state.mode.clone(),
                                    state.selected_provider.clone(),
                                    state.selected_model.clone(),
                                    state.effort.to_ascii_lowercase(),
                                    state.selected_specialist.clone(),
                                    files,
                                ));
                            }
                            state.composer_text.clear();
                            state.attachments.clear();
                            state.pin_to_bottom = true;
                        }
                    }
                }

                // Refine Prompt wand button in Coding composer
                let can_refine = !state.refining_prompt && !state.composer_text.trim().is_empty();
                let refine_r = Rect::from_center_size(pos2(btn_r.min.x - 20.0, toolbar_y), vec2(26.0, 26.0));
                let refine_resp = ui
                    .interact(refine_r, Id::new("code_composer_refine_btn"), Sense::click())
                    .on_hover_text(if state.refining_prompt {
                        "Refining prompt with AI…"
                    } else if can_refine {
                        "Refine prompt with AI"
                    } else {
                        "Type a prompt first to refine it with AI"
                    });
                if state.refining_prompt {
                    ui.painter().circle_filled(refine_r.center(), 12.0, with_alpha(ACCENT_COBALT(), 40));
                    paint_spinner(ui.painter(), refine_r.center(), 5.5, ACCENT_COBALT(), time);
                    ui.ctx().request_repaint();
                } else {
                    if can_refine && refine_resp.hovered() {
                        ui.painter().circle_filled(refine_r.center(), 12.0, BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    let wand_col = if !can_refine {
                        TEXT_FAINT()
                    } else if refine_resp.hovered() {
                        ACCENT_COBALT()
                    } else {
                        TEXT_MUTED()
                    };
                    paint_wand(ui.painter(), refine_r.center(), 12.5, wand_col);
                    if can_refine && refine_resp.clicked() {
                        state.refining_prompt = true;
                        action.refine_prompt = Some(state.composer_text.trim().to_string());
                    }
                }

                let edit_rect = Rect::from_min_max(
                    pos2(pill_rect.min.x + 14.0, pill_rect.min.y + 10.0),
                    pos2(pill_rect.max.x - 14.0, toolbar_y - 18.0),
                );
                let hint = if is_running {
                    "Press Enter to steer or queue a follow-up… (paste or drop files to attach)"
                } else {
                    "Ask anything, @ to mention, or paste/drop files ( + for mode & folders )"
                };
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(edit_rect), |ui| {
                    ui.visuals_mut().extreme_bg_color = Color32::TRANSPARENT;
                    let mut code_layouter = |ui: &egui::Ui, text: &str, wrap_width: f32| {
                        crate::ui::tag_picker::layout_highlighted_composer(
                            ui,
                            text,
                            wrap_width,
                            ACCENT_COBALT(),
                        )
                    };
                    egui::ScrollArea::vertical()
                        .id_salt("code_composer_scroll")
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            let resp = ui.add(
                                TextEdit::multiline(&mut state.composer_text)
                                    .id(Id::new("code_composer_input"))
                                    .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                                    .frame(false)
                                    .background_color(Color32::TRANSPARENT)
                                    .layouter(&mut code_layouter)
                                    .desired_rows(est_lines)
                                    .desired_width(edit_rect.width()),
                            );
                            if resp.has_focus() && ui.input(|i| i.key_pressed(Key::Enter) && !i.modifiers.shift) {
                                let txt = state.composer_text.trim_end_matches('\n').trim().to_string();
                                let files = encode_coding_attachments(&state.attachments);
                                if !txt.is_empty() || !files.is_empty() {
                                    if let Some(rid) = state.active_run_id.clone() {
                                        action.send_run_msg = Some((
                                            rid,
                                            txt,
                                            state.mode.clone(),
                                            state.selected_provider.clone(),
                                            state.selected_model.clone(),
                                            state.effort.to_ascii_lowercase(),
                                            files,
                                        ));
                                    } else {
                                        action.start_run = Some((
                                            txt,
                                            proj_path.clone(),
                                            state.mode.clone(),
                                            state.selected_provider.clone(),
                                            state.selected_model.clone(),
                                            state.effort.to_ascii_lowercase(),
                                            state.selected_specialist.clone(),
                                            files,
                                        ));
                                    }
                                    state.composer_text.clear();
                                    state.attachments.clear();
                                    state.pin_to_bottom = true;
                                } else {
                                    state.composer_text.clear();
                                }
                            }
                        });
                });
            });

            // Drag-and-drop affordance: highlight the composer while files hover the window.
            if ctx.input(|i| !i.raw.hovered_files.is_empty()) {
                let drop_rect = composer_rect.expand2(vec2(6.0, 6.0));
                ui.painter().rect_filled(drop_rect, CornerRadius::same(20), with_alpha(ACCENT_COBALT(), 26));
                ui.painter().rect_stroke(
                    drop_rect,
                    CornerRadius::same(20),
                    Stroke::new(1.5, ACCENT_COBALT()),
                    StrokeKind::Inside,
                );
                ui.painter().text(
                    drop_rect.center(),
                    Align2::CENTER_CENTER,
                    "Drop files to attach to your message",
                    bold_font(13.0),
                    TEXT_PRIMARY(),
                );
            }

            // -----------------------------------------------------------------
            // RIGHT DRAWER: Git & Checkpoints (curved secondary container)
            // -----------------------------------------------------------------
            if state.drawer_open {
                paint_curved_surface(ui.painter(), right_rect, 20);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_rect.shrink(14.0)), |ui| {
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing.x = 2.0;
                        ui.spacing_mut().button_padding = vec2(5.0, 3.0);
                        for (tab, label) in [
                            (RightDrawerTab::Git, "Git"),
                            (RightDrawerTab::Checkpoints, "Checkpoints"),
                            (RightDrawerTab::Browser, "Browser"),
                            (RightDrawerTab::Specialists, "Specialists"),
                        ] {
                            let sel = state.drawer_tab == tab;
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(label).font(if sel { medium_font(11.5) } else { regular_font(11.5) }).color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                        .fill(if sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                        .corner_radius(CornerRadius::same(7)),
                                )
                                .clicked()
                            {
                                state.drawer_tab = tab;
                                if tab == RightDrawerTab::Browser {
                                    if state.right_width < 460.0 {
                                        state.right_width = 480.0;
                                    }
                                    state.browser.last_fetch_at = -10.0;
                                }
                            }
                        }
                    });
                    ui.add_space(10.0);

                    match state.drawer_tab {
                        RightDrawerTab::Git => {
                            ui.horizontal(|ui| {
                                if let Some(gs) = git_status {
                                    let max_branch_chars = ((ui.available_width() - 64.0) / 6.6).max(10.0) as usize;
                                    let full_branch = format!("Branch: {}", gs.branch);
                                    let clip_branch: String = if full_branch.chars().count() > max_branch_chars {
                                        format!("{}…", full_branch.chars().take(max_branch_chars.saturating_sub(1)).collect::<String>())
                                    } else {
                                        full_branch
                                    };
                                    ui.label(egui::RichText::new(clip_branch).font(mono_font(11.0)).color(TEXT_SECONDARY()))
                                        .on_hover_text(&gs.branch);
                                } else {
                                    ui.label(egui::RichText::new("Git Status").font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                }
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("Refresh").font(regular_font(10.5)).color(TEXT_MUTED())).frame(false))
                                        .clicked()
                                        && !proj_path.is_empty()
                                    {
                                        action.refresh_git = Some(proj_path.clone());
                                    }
                                });
                            });
                            ui.add_space(6.0);
                            if let Some(gs) = git_status {
                                if !gs.is_repo {
                                    ui.label(egui::RichText::new("This folder is not a git repository.").font(regular_font(11.5)).color(TEXT_MUTED()));
                                } else if gs.changed.is_empty() {
                                    ui.label(egui::RichText::new("Working tree clean.").font(regular_font(11.5)).color(ACCENT_GREEN()));
                                } else {
                                    egui::ScrollArea::vertical().id_salt("git_files_scroll").max_height(180.0).show(ui, |ui| {
                                        for f in &gs.changed {
                                            let sel = state.selected_diff_file.as_deref() == Some(f.path.as_str());
                                            let sc = match f.status.as_str() {
                                                "A" | "??" => ACCENT_GREEN(),
                                                "D" => ACCENT_RED(),
                                                _ => ACCENT_AMBER(),
                                            };
                                            if ui
                                                .selectable_label(sel, egui::RichText::new(format!("{}  {}", f.status, f.path)).font(mono_font(11.0)).color(sc))
                                                .clicked()
                                            {
                                                state.selected_diff_file = Some(f.path.clone());
                                                action.request_diff = Some((proj_path.clone(), Some(f.path.clone())));
                                            }
                                        }
                                    });
                                    ui.add_space(8.0);
                                    ui.add(TextEdit::singleline(&mut state.commit_message).hint_text("Commit message...").desired_width(f32::INFINITY));
                                    ui.add_space(6.0);
                                    ui.horizontal(|ui| {
                                        let can_commit = !state.commit_message.trim().is_empty() && !gs.clean;
                                        if ui
                                            .add_enabled(can_commit, egui::Button::new(egui::RichText::new("Commit").color(ACCENT_WHITE_BTN_TEXT())).fill(ACCENT_WHITE_BTN()).corner_radius(CornerRadius::same(7)))
                                            .clicked()
                                        {
                                            action.git_commit = Some((proj_path.clone(), state.commit_message.trim().to_string()));
                                            state.commit_message.clear();
                                        }
                                        if ui
                                            .add(egui::Button::new("Push").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7)))
                                            .clicked()
                                        {
                                            action.git_push = Some(proj_path.clone());
                                        }
                                    });

                                    ui.add_space(10.0);
                                    ui.label(egui::RichText::new("DIFF").font(bold_font(10.0)).color(TEXT_FAINT()));
                                    egui::ScrollArea::both().id_salt("git_diff_scroll").auto_shrink([false, false]).show(ui, |ui| {
                                        if git_diff.trim().is_empty() {
                                            ui.label(egui::RichText::new("Click a changed file to inspect diff.").font(regular_font(11.0)).color(TEXT_FAINT()));
                                        } else {
                                            for line in git_diff.lines().take(300) {
                                                let lc = if line.starts_with('+') && !line.starts_with("+++") {
                                                    ACCENT_GREEN()
                                                } else if line.starts_with('-') && !line.starts_with("---") {
                                                    ACCENT_RED()
                                                } else if line.starts_with("@@") {
                                                    ACCENT_BLUE()
                                                } else {
                                                    TEXT_MUTED()
                                                };
                                                ui.add(egui::Label::new(egui::RichText::new(line).font(mono_font(10.5)).color(lc)).selectable(true));
                                            }
                                        }
                                    });
                                }
                            } else {
                                ui.label(egui::RichText::new("Select a project to inspect Git status.").font(regular_font(11.5)).color(TEXT_MUTED()));
                            }
                        }
                        RightDrawerTab::Checkpoints => {
                            if checkpoints.is_empty() {
                                ui.label(egui::RichText::new("No checkpoints recorded for this run yet.").font(regular_font(11.5)).color(TEXT_MUTED()));
                            } else {
                                egui::ScrollArea::vertical().id_salt("cp_scroll").auto_shrink([false, false]).show(ui, |ui| {
                                    for cp in checkpoints {
                                        egui::Frame::NONE
                                            .fill(BG_CARD())
                                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                            .corner_radius(CornerRadius::same(8))
                                            .inner_margin(egui::Margin::same(10))
                                            .show(ui, |ui| {
                                                ui.label(egui::RichText::new(&cp.label).font(bold_font(11.5)).color(TEXT_PRIMARY()));
                                                if !cp.created_at.is_empty() {
                                                    ui.label(egui::RichText::new(&cp.created_at).font(mono_font(10.0)).color(TEXT_FAINT()));
                                                }
                                                ui.add_space(4.0);
                                                if let Some(rid) = state.active_run_id.clone() {
                                                    if ui.add(egui::Button::new("Restore").corner_radius(CornerRadius::same(6))).clicked() {
                                                        action.restore_checkpoint = Some((rid, cp.id.clone()));
                                                    }
                                                }
                                            });
                                        ui.add_space(6.0);
                                    }
                                });
                            }
                        }
                        RightDrawerTab::Specialists => {
                            render_specialist_list(ui, state, &specialist_jobs, time);
                        }
                        RightDrawerTab::Browser => {
                            // Auto-poll live server browser frame while Browser tab is visible.
                            let interval = if state.browser.consecutive_errors > 0 { 3.5 } else { 1.1 };
                            if !state.browser.in_flight && (time - state.browser.last_fetch_at) >= interval {
                                state.browser.last_fetch_at = time;
                                state.browser.in_flight = true;
                                action.browser_fetch = true;
                            }

                            // Row 1: Navigation + URL bar
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 4.0;
                                let (br, bresp) = ui.allocate_exact_size(vec2(24.0, 26.0), Sense::click());
                                if bresp.hovered() {
                                    ui.painter().rect_filled(br, CornerRadius::same(6), BG_ELEVATED());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_arrow_left(ui.painter(), br.center(), 10.5, if state.browser.can_back { TEXT_PRIMARY() } else { TEXT_FAINT() });
                                if bresp.on_hover_text("Back").clicked() {
                                    action.browser_cmd = Some(CodingBrowserCommand::Back);
                                }

                                let (fr, fresp) = ui.allocate_exact_size(vec2(24.0, 26.0), Sense::click());
                                if fresp.hovered() {
                                    ui.painter().rect_filled(fr, CornerRadius::same(6), BG_ELEVATED());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_arrow_right(ui.painter(), fr.center(), 10.5, if state.browser.can_forward { TEXT_PRIMARY() } else { TEXT_FAINT() });
                                if fresp.on_hover_text("Forward").clicked() {
                                    action.browser_cmd = Some(CodingBrowserCommand::Forward);
                                }

                                let (rr, rresp) = ui.allocate_exact_size(vec2(24.0, 26.0), Sense::click());
                                if rresp.hovered() {
                                    ui.painter().rect_filled(rr, CornerRadius::same(6), BG_ELEVATED());
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                paint_refresh(ui.painter(), rr.center(), 11.0, TEXT_SECONDARY());
                                if rresp.on_hover_text("Reload").clicked() {
                                    action.browser_cmd = Some(CodingBrowserCommand::Reload);
                                }

                                let url_w = (ui.available_width() - 42.0).max(80.0);
                                let url_resp = ui.add(
                                    TextEdit::singleline(&mut state.browser.url_input)
                                        .id(Id::new("coding_browser_url_input"))
                                        .hint_text("https://localhost:3000")
                                        .font(mono_font(10.8))
                                        .desired_width(url_w),
                                );
                                if url_resp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) && !state.browser.url_input.trim().is_empty() {
                                    action.browser_cmd = Some(CodingBrowserCommand::Navigate(state.browser.url_input.trim().to_string()));
                                }
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new("Go").font(medium_font(10.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(32.0, 24.0)),
                                    )
                                    .clicked()
                                    && !state.browser.url_input.trim().is_empty()
                                {
                                    action.browser_cmd = Some(CodingBrowserCommand::Navigate(state.browser.url_input.trim().to_string()));
                                }
                            });

                            ui.add_space(6.0);

                            // Row 2: Control status + actions
                            let preview_url = projects
                                .iter()
                                .find(|p| p.path == proj_path)
                                .and_then(|p| p.preview_url.clone())
                                .filter(|u| !u.trim().is_empty());
                            ui.horizontal_wrapped(|ui| {
                                ui.spacing_mut().item_spacing.x = 6.0;
                                let is_user = state.browser.control == "user";
                                let dot_col = if state.browser.texture.is_some() {
                                    if is_user { ACCENT_GREEN() } else { ACCENT_BLUE() }
                                } else {
                                    TEXT_FAINT()
                                };
                                let (dr, _) = ui.allocate_exact_size(vec2(8.0, 14.0), Sense::hover());
                                ui.painter().circle_filled(dr.center(), 3.0, dot_col);
                                ui.label(egui::RichText::new(if is_user { "Control: You" } else { "Control: Agent" }).font(regular_font(10.5)).color(TEXT_SECONDARY()));

                                let ctl_lbl = if is_user { "Return to agent" } else { "Take control" };
                                if ui
                                    .add(egui::Button::new(egui::RichText::new(ctl_lbl).font(regular_font(10.0)).color(TEXT_PRIMARY())).fill(BG_ELEVATED()).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                                {
                                    action.browser_cmd = Some(if is_user {
                                        CodingBrowserCommand::ReturnControl
                                    } else {
                                        CodingBrowserCommand::TakeControl
                                    });
                                }
                                if ui
                                    .add(egui::Button::new(egui::RichText::new("Restart").font(regular_font(10.0)).color(TEXT_MUTED())).fill(BG_CARD()).stroke(Stroke::new(1.0, BORDER_HAIRLINE())).corner_radius(CornerRadius::same(6)))
                                    .clicked()
                                {
                                    action.browser_cmd = Some(CodingBrowserCommand::Restart);
                                }
                                let ext_url = if !state.browser.current_url.is_empty() {
                                    state.browser.current_url.as_str()
                                } else {
                                    state.browser.url_input.as_str()
                                };
                                if !ext_url.is_empty()
                                    && ui
                                        .add(egui::Button::new(egui::RichText::new("External").font(regular_font(10.0)).color(TEXT_MUTED())).fill(BG_CARD()).stroke(Stroke::new(1.0, BORDER_HAIRLINE())).corner_radius(CornerRadius::same(6)))
                                        .clicked()
                                {
                                    open_url(ext_url);
                                }
                                if let Some(purl) = preview_url {
                                    if purl != state.browser.current_url
                                        && ui
                                            .add(egui::Button::new(egui::RichText::new("Open Preview").font(medium_font(10.0)).color(ACCENT_GREEN())).fill(with_alpha(ACCENT_GREEN(), 24)).stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 80))).corner_radius(CornerRadius::same(6)))
                                            .clicked()
                                    {
                                        state.browser.url_input = purl.clone();
                                        action.browser_cmd = Some(CodingBrowserCommand::Navigate(purl));
                                    }
                                }
                            });

                            ui.add_space(8.0);

                            // Interactive viewport canvas
                            let avail = ui.available_rect_before_wrap();
                            let vp_rect = Rect::from_min_max(avail.min, pos2(avail.max.x, avail.max.y.max(avail.min.y + 180.0)));
                            ui.painter().rect_filled(vp_rect, CornerRadius::same(10), BG_APP());
                            ui.painter().rect_stroke(
                                vp_rect,
                                CornerRadius::same(10),
                                Stroke::new(1.0, if state.browser.viewport_focused { BORDER_STRONG() } else { BORDER_HAIRLINE() }),
                                StrokeKind::Inside,
                            );

                            if let Some(tex) = &state.browser.texture {
                                let draw_rect = fit_browser_rect(vp_rect.shrink(3.0), state.browser.frame_size);
                                let resp = ui.interact(draw_rect, Id::new("coding_browser_viewport"), Sense::click_and_drag());
                                ui.painter().image(
                                    tex.id(),
                                    draw_rect,
                                    Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)),
                                    Color32::WHITE,
                                );
                                if resp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    let scroll_y = ui.input(|i| i.raw_scroll_delta.y);
                                    if scroll_y.abs() > 0.5 {
                                        if let Some(pos) = ui.input(|i| i.pointer.hover_pos()) {
                                            if let Some((bx, by)) = map_browser_point(pos, draw_rect, state.browser.frame_size) {
                                                action.browser_cmd = Some(CodingBrowserCommand::Scroll(bx, by, (-scroll_y * 1.5) as f64));
                                            }
                                        }
                                    }
                                }
                                if resp.clicked() {
                                    state.browser.viewport_focused = true;
                                    if let Some(pos) = resp.interact_pointer_pos() {
                                        if let Some((bx, by)) = map_browser_point(pos, draw_rect, state.browser.frame_size) {
                                            action.browser_cmd = Some(CodingBrowserCommand::Click(bx, by));
                                        }
                                    }
                                } else if ui.input(|i| i.pointer.any_pressed()) && !resp.contains_pointer() {
                                    state.browser.viewport_focused = false;
                                }

                                // Forward keyboard when viewport is focused & URL bar is unfocused.
                                let url_focused = ui.memory(|m| m.has_focus(Id::new("coding_browser_url_input")));
                                if state.browser.viewport_focused && !url_focused && action.browser_cmd.is_none() {
                                    let events = ui.input(|i| i.events.clone());
                                    for ev in events {
                                        match ev {
                                            egui::Event::Text(t) if !t.is_empty() => {
                                                action.browser_cmd = Some(CodingBrowserCommand::Type(t));
                                                break;
                                            }
                                            egui::Event::Key { key, pressed: true, .. } => {
                                                let k_name = match key {
                                                    Key::Enter => Some("Enter"),
                                                    Key::Backspace => Some("Backspace"),
                                                    Key::Tab => Some("Tab"),
                                                    Key::Escape => Some("Escape"),
                                                    Key::ArrowUp => Some("ArrowUp"),
                                                    Key::ArrowDown => Some("ArrowDown"),
                                                    Key::ArrowLeft => Some("ArrowLeft"),
                                                    Key::ArrowRight => Some("ArrowRight"),
                                                    _ => None,
                                                };
                                                if let Some(kn) = k_name {
                                                    action.browser_cmd = Some(CodingBrowserCommand::Press(kn.to_string()));
                                                    break;
                                                }
                                            }
                                            _ => {}
                                        }
                                    }
                                }
                            } else {
                                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(vp_rect.shrink(16.0)), |ui| {
                                    ui.vertical_centered(|ui| {
                                        ui.add_space((vp_rect.height() * 0.30).max(24.0));
                                        if let Some(err) = state.browser.last_error.as_deref().filter(|s| !s.is_empty()) {
                                            ui.label(egui::RichText::new("Browser unavailable").font(bold_font(13.0)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(TEXT_MUTED()));
                                            ui.add_space(10.0);
                                            if ui.add(egui::Button::new("Retry").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                                                state.browser.last_fetch_at = -10.0;
                                                state.browser.consecutive_errors = 0;
                                                state.browser.in_flight = false;
                                            }
                                        } else {
                                            paint_spinner(ui.painter(), ui.cursor().min + vec2(ui.available_width() * 0.5, 8.0), 8.0, TEXT_SECONDARY(), time);
                                            ui.add_space(26.0);
                                            ui.label(egui::RichText::new("Starting Coding Agent Browser…").font(medium_font(12.5)).color(TEXT_PRIMARY()));
                                            ui.add_space(4.0);
                                            ui.label(egui::RichText::new("Enter a URL above or click Go to load a page.").font(regular_font(11.0)).color(TEXT_MUTED()));
                                            ui.ctx().request_repaint();
                                        }
                                    });
                                });
                            }
                        }
                    }
                });
            }

            // -----------------------------------------------------------------
            // Draggable Border Splitters (rendered last so panes don't block input)
            // -----------------------------------------------------------------
            if state.sidebar_open {
                let bx = left_rect.max.x + SHELL_GUTTER * 0.5;
                let splitter_r = Rect::from_min_max(pos2(bx - 4.0, full.min.y), pos2(bx + 4.0, full.max.y));
                let sresp = ui.interact(splitter_r, Id::new("code_left_splitter"), Sense::click_and_drag());
                if sresp.hovered() || sresp.dragged() {
                    ui.ctx().set_cursor_icon(CursorIcon::ResizeHorizontal);
                    let line_col = if sresp.dragged() {
                        with_alpha(TEXT_PRIMARY(), 110)
                    } else {
                        BORDER_STRONG()
                    };
                    ui.painter().line_segment(
                        [pos2(bx, full.min.y), pos2(bx, full.max.y)],
                        Stroke::new(2.0, line_col),
                    );
                    let pill_r = Rect::from_center_size(pos2(bx, full.center().y), vec2(3.0, 32.0));
                    ui.painter().rect_filled(pill_r, CornerRadius::same(2), line_col);
                }
                if sresp.dragged() {
                    state.left_width = (state.left_width + sresp.drag_delta().x).clamp(176.0, 440.0);
                }
                if sresp.double_clicked() {
                    state.left_width = 248.0;
                }
            }
            if state.drawer_open {
                let bx = right_rect.min.x - SHELL_GUTTER * 0.5;
                let splitter_r = Rect::from_min_max(pos2(bx - 4.0, full.min.y), pos2(bx + 4.0, full.max.y));
                let sresp = ui.interact(splitter_r, Id::new("code_right_splitter"), Sense::click_and_drag());
                if sresp.hovered() || sresp.dragged() {
                    ui.ctx().set_cursor_icon(CursorIcon::ResizeHorizontal);
                    let line_col = if sresp.dragged() {
                        with_alpha(TEXT_PRIMARY(), 110)
                    } else {
                        BORDER_STRONG()
                    };
                    ui.painter().line_segment(
                        [pos2(bx, full.min.y), pos2(bx, full.max.y)],
                        Stroke::new(2.0, line_col),
                    );
                    let pill_r = Rect::from_center_size(pos2(bx, full.center().y), vec2(3.0, 32.0));
                    ui.painter().rect_filled(pill_r, CornerRadius::same(2), line_col);
                }
                if sresp.dragged() {
                    let max_drag = if state.drawer_tab == RightDrawerTab::Browser { 780.0 } else { 560.0 };
                    state.right_width = (state.right_width - sresp.drag_delta().x).clamp(220.0, max_drag);
                }
                if sresp.double_clicked() {
                    state.right_width = 300.0;
                }
            }
        });

    // Sleek frameless Coding '+' Menu popover (Agent / Plan / Ask mode, Attach files/images, Tag folder).
    if state.plus_menu_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let pop_resp = egui::Window::new("coding_plus_menu_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(plus_btn_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(10))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(248.0);
                ui.label(egui::RichText::new("MODE").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                for (m_id, m_label, m_desc) in [
                    ("agent", "Agent", "Autonomous edits, shell & verification"),
                    ("plan", "Plan", "Draft a plan for your approval first"),
                    ("ask", "Ask", "Read-only answers without file edits"),
                ] {
                    let sel = state.mode == m_id;
                    let (rr, rresp) = ui.allocate_exact_size(vec2(ui.available_width(), 38.0), Sense::click());
                    if sel {
                        ui.painter().rect_filled(rr, CornerRadius::same(8), BG_ELEVATED());
                    } else if rresp.hovered() {
                        ui.painter().rect_filled(rr, CornerRadius::same(8), BG_HOVER());
                    }
                    if rresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().text(
                        pos2(rr.min.x + 10.0, rr.min.y + 13.0),
                        Align2::LEFT_CENTER,
                        m_label,
                        if sel { bold_font(12.0) } else { medium_font(12.0) },
                        TEXT_PRIMARY(),
                    );
                    ui.painter().text(
                        pos2(rr.min.x + 10.0, rr.min.y + 27.0),
                        Align2::LEFT_CENTER,
                        m_desc,
                        regular_font(10.0),
                        TEXT_MUTED(),
                    );
                    if sel {
                        paint_check(ui.painter(), pos2(rr.max.x - 14.0, rr.center().y), 11.0, ACCENT_COBALT());
                    }
                    if rresp.clicked() {
                        state.mode = m_id.to_string();
                        close_now = true;
                    }
                }

                ui.add_space(6.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(6.0);

                ui.label(egui::RichText::new("ATTACH & CONTEXT").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);

                // Attach files / images
                let (fr, fresp) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
                if fresp.hovered() {
                    ui.painter().rect_filled(fr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_plus(ui.painter(), pos2(fr.min.x + 14.0, fr.center().y), 10.5, ACCENT_COBALT());
                ui.painter().text(pos2(fr.min.x + 28.0, fr.min.y + 12.0), Align2::LEFT_CENTER, "Add files & images", medium_font(12.0), TEXT_PRIMARY());
                ui.painter().text(pos2(fr.min.x + 28.0, fr.min.y + 25.0), Align2::LEFT_CENTER, "PNG, JPG, PDF, code or docs", regular_font(10.0), TEXT_MUTED());
                if fresp.clicked() {
                    if let Some(files) = rfd::FileDialog::new()
                        .set_title("Add files & images")
                        .pick_files()
                    {
                        add_coding_attachments(state, files);
                    }
                    close_now = true;
                }

                // Tag added project folder or file
                let (tr, tresp) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
                if tresp.hovered() {
                    ui.painter().rect_filled(tr, CornerRadius::same(8), BG_HOVER());
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                paint_code_brackets(ui.painter(), pos2(tr.min.x + 14.0, tr.center().y), 11.0, ACCENT_GREEN());
                ui.painter().text(pos2(tr.min.x + 28.0, tr.min.y + 12.0), Align2::LEFT_CENTER, "Tag project or file", medium_font(12.0), TEXT_PRIMARY());
                ui.painter().text(
                    pos2(tr.min.x + 28.0, tr.min.y + 25.0),
                    Align2::LEFT_CENTER,
                    if crate::local_link::is_cloud_mode(server_mode) {
                        "Choose an added online project or file inside it"
                    } else {
                        "Choose an added project folder or file inside it"
                    },
                    regular_font(10.0),
                    TEXT_MUTED(),
                );
                if tresp.clicked() {
                    action.open_tag_picker = true;
                    close_now = true;
                }

                // Manage already-tagged folders for the active run right inside the + menu
                if let Some(run) = active_run {
                    if !run.tagged_folders.is_empty() {
                        ui.add_space(6.0);
                        ui.label(egui::RichText::new("TAGGED FOLDERS").font(bold_font(9.0)).color(TEXT_FAINT()));
                        ui.add_space(3.0);
                        for folder in &run.tagged_folders {
                            let can_write = run.writable_folders.iter().any(|f| f == folder);
                            let base = folder
                                .split(|c| c == '\\' || c == '/')
                                .filter(|s| !s.is_empty())
                                .last()
                                .unwrap_or(folder.as_str());
                            ui.horizontal(|ui| {
                                ui.spacing_mut().item_spacing.x = 4.0;
                                let clip_base: String = if base.chars().count() > 14 {
                                    format!("{}…", base.chars().take(13).collect::<String>())
                                } else {
                                    base.to_string()
                                };
                                ui.label(egui::RichText::new(clip_base).font(mono_font(10.0)).color(TEXT_PRIMARY()))
                                    .on_hover_text(folder);
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui
                                        .add(egui::Button::new(egui::RichText::new("×").font(regular_font(11.0)).color(TEXT_MUTED())).frame(false))
                                        .on_hover_text("Remove folder tag")
                                        .clicked()
                                    {
                                        action.untag_folder = Some(folder.clone());
                                    }
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new(if can_write { "Can edit" } else { "Read only" })
                                                    .font(regular_font(9.5))
                                                    .color(if can_write { ACCENT_GREEN() } else { ACCENT_BLUE() }),
                                            )
                                            .frame(false),
                                        )
                                        .on_hover_text(if can_write { "Click to revoke write access" } else { "Click to allow write access" })
                                        .clicked()
                                    {
                                        action.set_folder_writable = Some((folder.clone(), !can_write));
                                    }
                                });
                            });
                        }
                    }
                }
            });
        if let Some(inner) = pop_resp {
            let pop_rect = inner.response.rect;
            if ctx.input(|i| {
                i.pointer.primary_clicked()
                    && i.pointer.interact_pos().is_some_and(|p| !pop_rect.contains(p) && !plus_btn_rect.contains(p))
            }) {
                close_now = true;
            }
        }
        if close_now {
            state.plus_menu_open = false;
        }
    }

    // Sleek frameless Coding Model & Effort popover.
    if state.model_picker_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let pop_resp = egui::Window::new("coding_model_effort_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(model_btn_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(14))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(296.0);
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("Model & Effort").font(bold_font(13.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, _) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::empty());
                        let xresp = ui.interact(xr, Id::new("coding_model_close"), Sense::click());
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_now = true;
                        }
                    });
                });

                ui.add_space(10.0);
                ui.label(egui::RichText::new("REASONING EFFORT").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(5.0);
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::same(3))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 3.0;
                            let seg_w = (ui.available_width() - 6.0) / 3.0;
                            for eff in ["Low", "Medium", "High"] {
                                let sel = state.effort == eff;
                                let (sr, sresp) = ui.allocate_exact_size(vec2(seg_w, 26.0), Sense::click());
                                if sel {
                                    ui.painter().rect_filled(sr, CornerRadius::same(6), BG_ELEVATED());
                                    ui.painter().rect_stroke(sr, CornerRadius::same(6), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                                } else if sresp.hovered() {
                                    ui.painter().rect_filled(sr, CornerRadius::same(6), crate::theme::hover_tint());
                                }
                                if sresp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }
                                ui.painter().text(
                                    sr.center(),
                                    Align2::CENTER_CENTER,
                                    eff,
                                    if sel { medium_font(11.5) } else { regular_font(11.5) },
                                    if sel { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                );
                                if sresp.clicked() {
                                    state.effort = eff.to_string();
                                }
                            }
                        });
                    });

                ui.add_space(12.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(10.0);

                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("MODELS").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new("Refresh")
                                        .font(regular_font(10.0))
                                        .color(TEXT_MUTED()),
                                )
                                .frame(false),
                            )
                            .clicked()
                        {
                            action.refresh_models = true;
                        }
                    });
                });
                ui.add_space(4.0);
                egui::ScrollArea::vertical().id_salt("coding_models_list_scroll").max_height(260.0).show(ui, |ui| {
                    if let Some(cat) = models {
                        let connected: Vec<_> = cat.providers.iter().filter(|p| p.is_connected()).collect();
                        if connected.is_empty() {
                            ui.add_space(4.0);
                            ui.label(
                                egui::RichText::new("No model providers connected yet. Configure an API key or sign in under Settings → Providers & Models.")
                                    .font(regular_font(11.5))
                                    .color(TEXT_MUTED()),
                            );
                            ui.add_space(8.0);
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new("Configure Providers").font(bold_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                        .fill(ACCENT_WHITE_BTN())
                                        .corner_radius(CornerRadius::same(7))
                                        .min_size(vec2(ui.available_width(), 28.0)),
                                )
                                .clicked()
                            {
                                action.open_providers_settings = true;
                                close_now = true;
                            }
                        } else {
                            for (p_idx, prov) in connected.iter().enumerate() {
                                if p_idx > 0 {
                                    ui.add_space(8.0);
                                }
                                ui.label(egui::RichText::new(prov.label.to_uppercase()).font(bold_font(9.5)).color(TEXT_MUTED()));
                                ui.add_space(3.0);
                                if prov.models.is_empty() {
                                    ui.label(
                                        egui::RichText::new("No models loaded for this provider yet. Use Refresh or edit it in Settings.")
                                            .font(regular_font(10.8))
                                            .color(TEXT_MUTED()),
                                    );
                                    ui.add_space(4.0);
                                }
                                for m in &prov.models {
                                    let sel = state.selected_model.as_deref() == Some(m.id.as_str());
                                    let row_w = ui.available_width();
                                    let (rr, rresp) = ui.allocate_exact_size(vec2(row_w, 28.0), Sense::click());
                                    if sel {
                                        ui.painter().rect_filled(rr, CornerRadius::same(7), BG_ELEVATED());
                                        ui.painter().rect_stroke(rr, CornerRadius::same(7), Stroke::new(1.0, BORDER_HAIRLINE()), StrokeKind::Inside);
                                    } else if rresp.hovered() {
                                        ui.painter().rect_filled(rr, CornerRadius::same(7), crate::theme::hover_tint());
                                    }
                                    if rresp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    let clip_label: String = m.display_label().chars().take(34).collect();
                                    ui.painter().text(
                                        pos2(rr.min.x + 10.0, rr.center().y),
                                        Align2::LEFT_CENTER,
                                        clip_label,
                                        if sel { medium_font(12.0) } else { regular_font(12.0) },
                                        if sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                    );
                                    if sel {
                                        paint_check(ui.painter(), pos2(rr.max.x - 14.0, rr.center().y), 11.0, TEXT_PRIMARY());
                                    }
                                    if rresp.clicked() {
                                        state.selected_provider = Some(prov.id.clone());
                                        state.selected_model = Some(m.id.clone());
                                        close_now = true;
                                    }
                                    ui.add_space(2.0);
                                }
                            }
                        }
                    } else {
                        ui.label(egui::RichText::new("Connect to a server to load models.").font(regular_font(11.5)).color(TEXT_MUTED()));
                    }
                });
            });
        if close_now {
            state.model_picker_open = false;
        } else if let Some(inner) = pop_resp {
            if ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer() {
                let ptr = ctx.input(|i| i.pointer.press_origin());
                let on_trigger = ptr.is_some_and(|p| model_btn_rect.contains(p));
                if !on_trigger {
                    state.model_picker_open = false;
                }
            }
        }
    }

    // Sleek frameless Coding Specialists popover (Auto delegation or focus a specialist + Configure).
    if state.specialist_picker_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let pop_resp = egui::Window::new("coding_specialists_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .pivot(Align2::LEFT_BOTTOM)
            .fixed_pos(spec_btn_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                    .corner_radius(CornerRadius::same(12))
                    .inner_margin(egui::Margin::same(12))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 12],
                        blur: 32,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(304.0);
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("Coding Specialists").font(bold_font(13.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(6), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_close(ui.painter(), xr.center(), 9.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_now = true;
                        }
                    });
                });
                ui.label(
                    egui::RichText::new("Agent Gitu delegates parallel coding sub-tasks to specialists automatically, or focuses one you pick.")
                        .font(regular_font(10.5))
                        .color(TEXT_MUTED()),
                );
                ui.add_space(8.0);

                // Auto option
                let auto_sel = state.selected_specialist.is_none();
                let (ar, aresp) = ui.allocate_exact_size(vec2(ui.available_width(), 38.0), Sense::click());
                if auto_sel {
                    ui.painter().rect_filled(ar, CornerRadius::same(8), BG_ELEVATED());
                } else if aresp.hovered() {
                    ui.painter().rect_filled(ar, CornerRadius::same(8), BG_HOVER());
                }
                if aresp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                ui.painter().text(pos2(ar.min.x + 10.0, ar.min.y + 13.0), Align2::LEFT_CENTER, "Auto (All specialists)", bold_font(11.8), TEXT_PRIMARY());
                ui.painter().text(pos2(ar.min.x + 10.0, ar.min.y + 27.0), Align2::LEFT_CENTER, "Let Agent Gitu choose & delegate specialists as needed", regular_font(10.0), TEXT_MUTED());
                if auto_sel {
                    paint_check(ui.painter(), pos2(ar.max.x - 14.0, ar.center().y), 11.0, ACCENT_COBALT());
                }
                if aresp.clicked() {
                    state.selected_specialist = None;
                    close_now = true;
                }

                ui.add_space(6.0);
                egui::ScrollArea::vertical().id_salt("coding_specialists_scroll").max_height(220.0).show(ui, |ui| {
                    if specialists.is_empty() {
                        ui.label(egui::RichText::new("No specialists loaded yet.").font(regular_font(11.0)).color(TEXT_MUTED()));
                    } else {
                        for sp in specialists {
                            let sel = state.selected_specialist.as_deref() == Some(sp.name.as_str());
                            let (rr, rresp) = ui.allocate_exact_size(vec2(ui.available_width(), 42.0), Sense::click());
                            if sel {
                                ui.painter().rect_filled(rr, CornerRadius::same(8), BG_ELEVATED());
                            } else if rresp.hovered() {
                                ui.painter().rect_filled(rr, CornerRadius::same(8), BG_HOVER());
                            }
                            if rresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            ui.painter().text(
                                pos2(rr.min.x + 10.0, rr.min.y + 14.0),
                                Align2::LEFT_CENTER,
                                format!("@{}", sp.name),
                                bold_font(11.8),
                                if sel { ACCENT_COBALT() } else { TEXT_PRIMARY() },
                            );
                            let model_hint = sp
                                .model
                                .as_deref()
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Run model");
                            let clip_m: String = model_hint.chars().take(18).collect();
                            ui.painter().text(
                                pos2(rr.max.x - if sel { 28.0 } else { 10.0 }, rr.min.y + 14.0),
                                Align2::RIGHT_CENTER,
                                clip_m,
                                mono_font(9.5),
                                TEXT_FAINT(),
                            );
                            let role_clip: String = if sp.role.chars().count() > 44 {
                                format!("{}…", sp.role.chars().take(43).collect::<String>())
                            } else {
                                sp.role.clone()
                            };
                            ui.painter().text(
                                pos2(rr.min.x + 10.0, rr.min.y + 30.0),
                                Align2::LEFT_CENTER,
                                role_clip,
                                regular_font(10.0),
                                TEXT_MUTED(),
                            );
                            if sel {
                                paint_check(ui.painter(), pos2(rr.max.x - 14.0, rr.center().y), 11.0, ACCENT_COBALT());
                            }
                            if rresp.clicked() {
                                state.selected_specialist = Some(sp.name.clone());
                                close_now = true;
                            }
                            ui.add_space(2.0);
                        }
                    }
                });

                ui.add_space(8.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(8.0);
                if ui
                    .add(
                        egui::Button::new(egui::RichText::new("Configure Specialists…").font(medium_font(11.5)).color(TEXT_PRIMARY()))
                            .fill(BG_ELEVATED())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(7))
                            .min_size(vec2(ui.available_width(), 28.0)),
                    )
                    .clicked()
                {
                    action.open_specialists_config = true;
                    close_now = true;
                }
            });
        if close_now {
            state.specialist_picker_open = false;
        } else if let Some(inner) = pop_resp {
            if ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer() {
                let ptr = ctx.input(|i| i.pointer.press_origin());
                let on_trigger = ptr.is_some_and(|p| spec_btn_rect.contains(p));
                if !on_trigger {
                    state.specialist_picker_open = false;
                }
            }
        }
    }

    // Image Lightbox Overlay
    if let Some((lb_key, lb_title)) = state.lightbox.clone() {
        let mut close_lb = ctx.input(|i| i.key_pressed(Key::Escape));
        let screen = ctx.screen_rect();
        egui::Area::new(Id::new("coding_image_lightbox"))
            .order(egui::Order::Foreground)
            .fixed_pos(screen.min)
            .show(ctx, |ui| {
                let bg_resp = ui.allocate_response(screen.size(), Sense::click());
                ui.painter().rect_filled(screen, CornerRadius::ZERO, Color32::from_black_alpha(220));
                if bg_resp.clicked() {
                    close_lb = true;
                }
                let panel = screen.shrink(48.0);
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(panel), |ui| {
                    ui.vertical_centered(|ui| {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new(&lb_title).font(bold_font(14.0)).color(TEXT_PRIMARY()));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.add(egui::Button::new("Close").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8))).clicked() {
                                    close_lb = true;
                                }
                            });
                        });
                        ui.add_space(12.0);
                        if let Some((tex, sz)) = state.image_textures.get(&lb_key) {
                            let iw = sz[0].max(1) as f32;
                            let ih = sz[1].max(1) as f32;
                            let avail = ui.available_size();
                            let scale = ((avail.x - 16.0) / iw).min((avail.y - 16.0) / ih).max(0.1);
                            ui.add(egui::Image::new((tex.id(), vec2(iw * scale, ih * scale))).corner_radius(CornerRadius::same(10)));
                        }
                    });
                });
            });
        if close_lb {
            state.lightbox = None;
        }
    }

    action
}

fn request_coding_image(state: &mut CodingState, action: &mut CodingAction, key: &str, src: &str) {
    if !state.image_textures.contains_key(key)
        && !state.image_loading.contains(key)
        && !state.image_failed.contains(key)
    {
        state.image_loading.insert(key.to_string());
        action.fetch_images.push((key.to_string(), src.to_string()));
    }
}

pub(crate) fn run_status_badge(run: &Run) -> (Color32, &'static str) {
    if run.needs_input() {
        return (ACCENT_AMBER(), "Needs input");
    }
    match run.status.trim().to_ascii_lowercase().as_str() {
        "running" | "waiting_for_model" => (ACCENT_COBALT(), "Running"),
        "done" | "completed" | "succeeded" | "finished" => (ACCENT_GREEN(), "Done"),
        "stopped" | "cancelled" | "canceled" => (TEXT_MUTED(), "Stopped"),
        "failed" | "error" => (ACCENT_RED(), "Failed"),
        _ => (TEXT_MUTED(), "Idle"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{PendingApproval, PendingPlanReview};
    use serde_json::json;

    #[test]
    fn groups_tool_steps_into_one_turn_and_strips_event_reason() {
        let run = Run {
            run_id: "r-turn".into(),
            goal: "Edit page".into(),
            status: "completed".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent {
                i: 0,
                t: "2026-12-27T10:00:00Z".into(),
                text: "run edit index.html — The model requested a supervised Gitu service.".into(),
                typed: None,
            },
            RunEvent {
                i: 1,
                t: "2026-12-27T10:00:01Z".into(),
                text: "ok index.html".into(),
                typed: None,
            },
            RunEvent {
                i: 2,
                t: "2026-12-27T10:00:01Z".into(),
                text: "run node --version".into(),
                typed: None,
            },
            RunEvent {
                i: 3,
                t: "2026-12-27T10:00:02Z".into(),
                text: "ok node --version".into(),
                typed: None,
            },
            RunEvent {
                i: 4,
                t: "2026-12-27T10:00:03Z".into(),
                text: "say Updated the page.".into(),
                typed: None,
            },
        ];
        let feed = build_coding_feed(&run, &events, &[]);
        let blocks = build_coding_turn_blocks(&feed, 0, false);
        assert_eq!(blocks.len(), 1);
        match &blocks[0] {
            CodingTurnBlock::Assistant { steps, items } => {
                assert_eq!(steps.len(), 2);
                assert_eq!(steps[0].path_or_cmd, "index.html");
                assert_eq!(steps[0].summary, "index.html");
                assert!(steps.iter().all(|step| !step.summary.contains("supervised Gitu")));
                assert_eq!(items.len(), 1);
            }
            CodingTurnBlock::User { .. } => panic!("expected an assistant turn"),
        }
    }

    #[test]
    fn maps_live_activity_to_the_right_shimmer_icon() {
        let cases = [
            ("Thinking…", CodingActivityKind::Thinking, "Thinking…"),
            ("Edit…", CodingActivityKind::Editing, "Edit…"),
            ("Running npm test", CodingActivityKind::Running, "Running npm test"),
            ("Read README.md", CodingActivityKind::Reading, "Read README.md"),
        ];
        for (status, expected_kind, expected_text) in cases {
            let (kind, text) = coding_activity_for(&[], status, "");
            assert_eq!(kind, expected_kind);
            assert_eq!(text, expected_text);
        }
        let (kind, text) = coding_activity_for(&[], "", "streaming");
        assert_eq!(kind, CodingActivityKind::Thinking);
        assert_eq!(text, "Writing response");
        assert_eq!(
            shimmer_wave_color(SHIMMER_BASE, SHIMMER_MID, SHIMMER_PEAK, 0.0, 80.0),
            SHIMMER_PEAK
        );
        assert_eq!(
            shimmer_wave_color(SHIMMER_BASE, SHIMMER_MID, SHIMMER_PEAK, 200.0, 80.0),
            SHIMMER_BASE
        );
    }

    #[test]
    fn builds_specialist_jobs_from_structured_events() {
        let run = Run {
            run_id: "r-spec".into(),
            goal: "Fix bugs".into(),
            status: "running".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent {
                i: 0,
                t: "2026-12-27T10:00:00Z".into(),
                text: r#"subagent-state {"id":"sub-1","name":"reviewer","task":"Review auth","status":"running","phase":"working","current":"Reading auth.ts","startedAt":"2026-12-27T10:00:00Z","contextTokens":1200,"turn":2}"#.into(),
                typed: None,
            },
            RunEvent {
                i: 1,
                t: "2026-12-27T10:00:01Z".into(),
                text: "subagent reviewer: run read src/auth.ts".into(),
                typed: None,
            },
            RunEvent {
                i: 2,
                t: "2026-12-27T10:00:02Z".into(),
                text: "subagent reviewer: ok src/auth.ts".into(),
                typed: None,
            },
            RunEvent {
                i: 3,
                t: "2026-12-27T10:00:05Z".into(),
                text: r#"subagent-state {"id":"sub-1","name":"reviewer","task":"Review auth","status":"completed","phase":"complete","finishedAt":"2026-12-27T10:00:05Z","contextTokens":1300,"turn":3}"#.into(),
                typed: None,
            },
        ];
        let jobs = build_specialist_jobs(&run, &events);
        assert_eq!(jobs.len(), 1);
        let job = &jobs[0];
        assert_eq!(job.id, "sub-1");
        assert_eq!(job.name, "reviewer");
        assert_eq!(job.task, "Review auth");
        assert_eq!(job.status, "completed");
        assert_eq!(job.phase_label(), "Complete");
        assert!(!job.is_active());
        assert_eq!(job.context_tokens, Some(1300.0));
        assert_eq!(job.turn, Some(3));
        assert!(job.trace.is_empty());
        assert!(matches!(
            job.feed.items.first(),
            Some(CodingFeedItem::StepGroup { steps, .. }) if steps.len() == 1
        ));
    }

    #[test]
    fn builds_specialist_jobs_from_legacy_lifecycle_and_trace_lines() {
        let run = Run {
            run_id: "r-legacy".into(),
            goal: "Inspect".into(),
            status: "running".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent {
                i: 0,
                t: "2026-12-27T10:00:00Z".into(),
                text: "subagent reviewer [running] job-9 — Inspect tests".into(),
                typed: None,
            },
            RunEvent {
                i: 1,
                t: "2026-12-27T10:00:02Z".into(),
                text: "subagent reviewer: searching tests".into(),
                typed: None,
            },
        ];
        let jobs = build_specialist_jobs(&run, &events);
        assert_eq!(jobs.len(), 1);
        let job = &jobs[0];
        assert_eq!(job.id, "job-9");
        assert_eq!(job.name, "reviewer");
        assert_eq!(job.status, "running");
        assert_eq!(job.phase_label(), "Working");
        assert!(job.is_active());
        assert_eq!(
            job.trace.iter().map(|entry| entry.text.as_str()).collect::<Vec<_>>(),
            vec!["Inspect tests", "searching tests"]
        );
    }

    #[test]
    fn pending_gate_focus_jumps_to_the_bottom_when_a_gate_appears() {
        let mut state = CodingState::default();
        let mut run = Run::default();
        sync_pending_gate_focus(&mut state, Some(&run));
        assert!(!state.jump_to_bottom_now);
        run.pending_approvals.push(PendingApproval {
            id: "ap-1".into(),
            tool: "run_command".into(),
            why: "Run checks".into(),
            summary: "npm test".into(),
        });
        state.jump_to_bottom_now = false;
        sync_pending_gate_focus(&mut state, Some(&run));
        assert!(state.pin_to_bottom);
        assert!(state.jump_to_bottom_now);
        assert_eq!(state.pending_gate_sig, "ap-1|||");
        // The same pending gate must not keep yanking the user back to the bottom.
        state.jump_to_bottom_now = false;
        state.pin_to_bottom = false;
        sync_pending_gate_focus(&mut state, Some(&run));
        assert!(!state.jump_to_bottom_now);
        assert!(!state.pin_to_bottom);
        // Resolving clears the signature; a later gate jumps again.
        run.pending_approvals.clear();
        sync_pending_gate_focus(&mut state, Some(&run));
        assert_eq!(state.pending_gate_sig, "");
        run.pending_plan_review = Some(PendingPlanReview { id: "plan-1".into(), ..Default::default() });
        sync_pending_gate_focus(&mut state, Some(&run));
        assert!(state.jump_to_bottom_now);
        assert_eq!(state.pending_gate_sig, "|plan-1||");
    }

    #[test]
    fn run_status_badge_uses_green_for_done_and_red_only_for_failed() {
        let mut r = Run::default();
        r.status = "completed".into();
        assert_eq!(run_status_badge(&r), (ACCENT_GREEN(), "Done"));
        r.status = "done".into();
        assert_eq!(run_status_badge(&r), (ACCENT_GREEN(), "Done"));
        r.status = "succeeded".into();
        assert_eq!(run_status_badge(&r), (ACCENT_GREEN(), "Done"));
        r.status = "running".into();
        assert_eq!(run_status_badge(&r), (ACCENT_COBALT(), "Running"));
        r.status = "failed".into();
        assert_eq!(run_status_badge(&r), (ACCENT_RED(), "Failed"));
    }

    #[test]
    fn parses_iso_timestamps_and_formats_durations() {
        let t0 = parse_iso_secs("2026-12-23T12:00:00Z").unwrap();
        let t1 = parse_iso_secs("2026-12-23T12:00:04.500Z").unwrap();
        assert!((t1 - t0 - 4.5).abs() < 0.01);
        assert_eq!(format_duration_short(4.0), "4s");
        assert_eq!(format_duration_short(74.0), "1m 14s");
    }

    #[test]
    fn groups_completed_steps_attaches_native_frames_and_collapses_thinking() {
        let run = Run {
            run_id: "r1".into(),
            goal: "Fix login bug".into(),
            status: "running".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent { i: 0, t: "2026-12-23T12:00:00Z".into(), text: "user-msg Fix login bug".into(), typed: None },
            RunEvent { i: 1, t: "2026-12-23T12:00:00Z".into(), text: "activity reasoning".into(), typed: None },
            RunEvent { i: 2, t: "2026-12-23T12:00:01Z".into(), text: "activity reasoning-delta \"Checking auth\"".into(), typed: None },
            RunEvent { i: 3, t: "2026-12-23T12:00:04Z".into(), text: "run read src/auth.rs".into(), typed: None },
            RunEvent { i: 4, t: "2026-12-23T12:00:05Z".into(), text: "ok src/auth.rs".into(), typed: None },
            RunEvent { i: 5, t: "2026-12-23T12:00:05Z".into(), text: "run edit src/auth.rs".into(), typed: None },
            RunEvent { i: 6, t: "2026-12-23T12:00:09Z".into(), text: "ok src/auth.rs".into(), typed: None },
            RunEvent { i: 7, t: "2026-12-23T12:00:09Z".into(), text: "run cargo test --release".into(), typed: None },
            RunEvent { i: 8, t: "2026-12-23T12:00:15Z".into(), text: "ok cargo test --release".into(), typed: None },
            RunEvent { i: 9, t: "2026-12-23T12:00:15Z".into(), text: "say Updated **token** check.".into(), typed: None },
            RunEvent { i: 10, t: "2026-12-23T12:00:16Z".into(), text: "tdelta Streaming ".into(), typed: None },
            RunEvent { i: 11, t: "2026-12-23T12:00:16Z".into(), text: "tdelta final notes".into(), typed: None },
        ];
        let frames = vec![
            RunFrame {
                seq: 1,
                t: "2026-12-23T12:00:09Z".into(),
                typed: Some(json!({
                    "type": "file_changed",
                    "path": "src/auth.rs",
                    "added": 14,
                    "removed": 3,
                    "diff": ["-old", "+new"]
                })),
            },
            RunFrame {
                seq: 2,
                t: "2026-12-23T12:00:15Z".into(),
                typed: Some(json!({
                    "type": "command_finished",
                    "command": "cargo test --release",
                    "ok": true,
                    "exitCode": 0
                })),
            },
        ];
        let feed = build_coding_feed(&run, &events, &frames);
        assert_eq!(feed.items.len(), 3); // ThinkingBlock, StepGroup, AssistantMessage

        match &feed.items[0] {
            CodingFeedItem::ThinkingBlock { text, duration_secs, active, .. } => {
                assert!(!active, "thinking must auto-collapse when step/prose starts");
                assert_eq!(text, "Checking auth");
                assert_eq!(duration_secs.map(|d| d.round() as i64), Some(4));
            }
            other => panic!("expected ThinkingBlock, got {other:?}"),
        }

        match &feed.items[1] {
            CodingFeedItem::StepGroup { steps, all_done, total_secs, .. } => {
                assert!(*all_done);
                assert_eq!(steps.len(), 3);
                assert_eq!(steps[1].added, 14);
                assert_eq!(steps[1].removed, 3);
                assert_eq!(steps[1].diff_lines, vec!["-old", "+new"]);
                assert_eq!(steps[2].exit_code, Some(0));
                let summary = format_group_summary(steps, *total_secs);
                assert!(summary.contains("Edited 1 file"));
                assert!(summary.contains("Read 1 file"));
                assert!(summary.contains("Ran 1 command"));
            }
            other => panic!("expected StepGroup, got {other:?}"),
        }

        assert!(matches!(&feed.items[2], CodingFeedItem::AssistantMessage(s) if s.contains("token")));
        assert_eq!(feed.stream_text, "Streaming final notes");
    }

    #[test]
    fn selected_run_draws_task_and_chat_in_timeline() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = CodingState::default();
        state.selected_project_path = Some("C:/api".into());
        state.active_run_id = Some("r1".into());
        let project = Project { name: "api".into(), path: "C:/api".into(), ..Default::default() };
        let run = Run { run_id: "r1".into(), goal: "hello".into(), status: "running".into(),
            project_path: Some("C:/api".into()), ..Default::default() };
        let events = vec![RunEvent { text: "say Hello from agent".into(), ..Default::default() }];
        let mut visible = Vec::new();
        for _ in 0..3 {
            let input = egui::RawInput { screen_rect: Some(Rect::from_min_size(pos2(0.0, 0.0), vec2(1600.0, 850.0))), ..Default::default() };
            let output = ctx.run(input, |ctx| {
                show_coding_view(ctx, &mut state, std::slice::from_ref(&project), std::slice::from_ref(&run),
                    Some(&run), &events, &[], None, "", &[], None, &[], "", "local", 0.0);
            });
            visible.clear();
            for shape in output.shapes {
                if let egui::Shape::Text(t) = shape.shape {
                    let bounds = Rect::from_min_size(t.pos, t.galley.size());
                    if bounds.intersects(shape.clip_rect) {
                        visible.push(t.galley.job.text.clone());
                    }
                }
            }
        }
        println!("Visible text: {:?}", visible);
        assert!(visible.iter().any(|s| s.contains("hello")));
        assert!(visible.iter().any(|s| s.contains("Hello from agent")));
    }

    #[test]
    fn preserves_streamed_reply_when_run_finishes() {
        let run = Run { status: "completed".into(), ..Default::default() };
        let events = ["tdelta Hello ", "tdelta world", "run finished: completed"]
            .iter().enumerate().map(|(i, text)| RunEvent {
                i: i as i64, text: text.to_string(), ..Default::default()
            }).collect::<Vec<_>>();
        let feed = build_coding_feed(&run, &events, &[]);
        assert!(feed.stream_text.is_empty());
        assert!(matches!(&feed.items[0], CodingFeedItem::AssistantMessage(s) if s == "Hello world"));
    }

    #[test]
    fn hides_internal_system_and_checkpoint_events_from_chat_feed() {
        let run = Run {
            run_id: "r2".into(),
            goal: "Add MCP server".into(),
            status: "done".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent { i: 0, t: "2026-12-23T12:00:00Z".into(), text: "effort medium — native model reasoning".into(), typed: None },
            RunEvent { i: 1, t: "2026-12-23T12:00:01Z".into(), text: "run read package.json".into(), typed: None },
            RunEvent { i: 2, t: "2026-12-23T12:00:02Z".into(), text: "ok package.json".into(), typed: None },
            RunEvent { i: 3, t: "2026-12-23T12:00:02Z".into(), text: "knowledge 2 fact(s) learned from package.json".into(), typed: None },
            RunEvent { i: 4, t: "2026-12-23T12:00:03Z".into(), text: "application restarted — resuming this run automatically".into(), typed: None },
            RunEvent { i: 5, t: "2026-12-23T12:00:03Z".into(), text: "checkpoint saved before coding · cp_558396df".into(), typed: None },
            RunEvent { i: 6, t: "2026-12-23T12:00:03Z".into(), text: "project locked: project-management-app".into(), typed: None },
            RunEvent { i: 7, t: "2026-12-23T12:00:03Z".into(), text: "access Full Access enabled by the owner".into(), typed: None },
            RunEvent { i: 8, t: "2026-12-23T12:00:03Z".into(), text: "workspace uncommitted changes detected".into(), typed: None },
            RunEvent { i: 9, t: "2026-12-23T12:00:03Z".into(), text: "ledger resumed: hermes-task-20261223".into(), typed: None },
            RunEvent { i: 10, t: "2026-12-23T12:00:03Z".into(), text: "depth investigation depth: local".into(), typed: None },
            RunEvent { i: 11, t: "2026-12-23T12:00:03Z".into(), text: "runtime The model provider runs its own agent loop.".into(), typed: None },
            RunEvent { i: 12, t: "2026-12-23T12:00:04Z".into(), text: "queued follow-up".into(), typed: None },
            RunEvent { i: 13, t: "2026-12-23T12:00:04Z".into(), text: "steered focus on tests".into(), typed: None },
            RunEvent { i: 14, t: "2026-12-23T12:00:05Z".into(), text: "run read src/db.js".into(), typed: None },
            RunEvent { i: 15, t: "2026-12-23T12:00:06Z".into(), text: "ok src/db.js".into(), typed: None },
            RunEvent { i: 16, t: "2026-12-23T12:00:07Z".into(), text: "run finished: completed".into(), typed: None },
            RunEvent { i: 17, t: "2026-12-23T12:00:08Z".into(), text: "evidence PASS unit tests".into(), typed: None },
            RunEvent { i: 18, t: "2026-12-23T12:00:09Z".into(), text: "ok orphan-step".into(), typed: None },
        ];
        let feed = build_coding_feed(&run, &events, &[]);
        assert_eq!(feed.items.len(), 1, "expected all noisy events to be hidden and steps merged into one StepGroup, got {:?}", feed.items);
        match &feed.items[0] {
            CodingFeedItem::StepGroup { steps, all_done, .. } => {
                assert!(*all_done);
                assert_eq!(steps.len(), 2);
            }
            other => panic!("expected merged StepGroup, got {other:?}"),
        }

        // Unmatched error must still surface as a Note.
        let err_events = vec![RunEvent { i: 0, t: "2026-12-23T12:00:00Z".into(), text: "error Network connection lost".into(), typed: None }];
        let err_feed = build_coding_feed(&run, &err_events, &[]);
        assert_eq!(err_feed.items.len(), 1);
        assert!(matches!(&err_feed.items[0], CodingFeedItem::Note { label, text, .. } if label == "ERROR" && text == "Network connection lost"));
    }

    #[test]
    fn maps_coding_browser_viewport_coordinates_accurately() {
        let container = Rect::from_min_size(pos2(0.0, 0.0), vec2(640.0, 600.0));
        let fit = fit_browser_rect(container, [1280, 800]);
        assert!((fit.width() - 640.0).abs() < 0.5);
        assert!((fit.height() - 400.0).abs() < 0.5);
        assert_eq!(map_browser_point(fit.center(), fit, [1280, 800]), Some((640.0, 400.0)));
        assert_eq!(map_browser_point(pos2(fit.min.x, fit.min.y), fit, [1280, 800]), Some((0.0, 0.0)));
        assert_eq!(map_browser_point(pos2(10.0, 10.0), fit, [1280, 800]), None); // letterbox outside draw_rect
    }

    #[test]
    fn parses_browseshot_event_into_screenshot_feed_item() {
        let run = Run {
            run_id: "r-shot".into(),
            goal: "Verify landing page".into(),
            status: "running".into(),
            ..Default::default()
        };
        let events = vec![
            RunEvent { i: 0, t: "2026-12-24T01:00:00Z".into(), text: "activity reasoning".into(), typed: None },
            RunEvent { i: 1, t: "2026-12-24T01:00:01Z".into(), text: "browseshot data:image/png;base64,iVBORw0KGgo=".into(), typed: None },
        ];
        let feed = build_coding_feed(&run, &events, &[]);
        assert_eq!(feed.items.len(), 2);
        assert!(matches!(&feed.items[0], CodingFeedItem::ThinkingBlock { active: false, .. }));
        match &feed.items[1] {
            CodingFeedItem::Screenshot { key, label, src } => {
                assert_eq!(key, "browseshot:r-shot:1");
                assert_eq!(label, "Browser screenshot");
                assert_eq!(src, "data:image/png;base64,iVBORw0KGgo=");
            }
            other => panic!("expected Screenshot, got {other:?}"),
        }
    }

    #[test]
    fn parses_run_file_preview_url_for_image_cards() {
        let run = Run {
            run_id: "r1".into(),
            goal: "Inspect UI".into(),
            status: "done".into(),
            ..Default::default()
        };
        let events = vec![RunEvent {
            i: 0,
            t: "2026-12-24T01:00:02Z".into(),
            text: r#"file {"id":"f1","name":"shot.png","mime":"image/png","size":1024,"downloadUrl":"/api/runs/r1/files/f1","previewUrl":"/api/runs/r1/files/f1?inline=1"}"#.into(),
            typed: None,
        }];
        let feed = build_coding_feed(&run, &events, &[]);
        assert_eq!(feed.items.len(), 1);
        match &feed.items[0] {
            CodingFeedItem::FileCard(rf) => {
                assert_eq!(rf.id, "f1");
                assert_eq!(rf.name, "shot.png");
                assert_eq!(rf.mime, "image/png");
                assert_eq!(rf.size, 1024);
                assert_eq!(rf.download_url, "/api/runs/r1/files/f1");
                assert_eq!(rf.preview_url.as_deref(), Some("/api/runs/r1/files/f1?inline=1"));
            }
            other => panic!("expected FileCard, got {other:?}"),
        }
    }

    #[test]
    fn clicking_coding_new_conversation_clears_active_run_and_focuses_composer() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let mut state = CodingState::default();
        state.active_run_id = Some("run-1".into());
        state.chat_load_error = Some("stale error".into());
        let projects = vec![Project {
            name: "demo".into(),
            path: "C:\\demo".into(),
            ..Default::default()
        }];
        let runs = vec![Run {
            run_id: "run-1".into(),
            goal: "Old task".into(),
            project_path: Some("C:\\demo".into()),
            status: "done".into(),
            ..Default::default()
        }];

        let mut raw = egui::RawInput {
            screen_rect: Some(Rect::from_min_size(pos2(0.0, 0.0), vec2(1280.0, 800.0))),
            ..Default::default()
        };
        let _ = ctx.run(raw.clone(), |ctx| {
            show_coding_view(
                ctx, &mut state, &projects, &runs, runs.first(), &[], &[],
                None, "", &[], None, &[], "http://127.0.0.1:4150", "local", 0.0,
            );
        });

        // Click inside the "New Conversation" card button in the left pane.
        let click_pos = pos2(120.0, 62.0);
        raw.events = vec![
            egui::Event::PointerMoved(click_pos),
            egui::Event::PointerButton {
                pos: click_pos,
                button: egui::PointerButton::Primary,
                pressed: true,
                modifiers: egui::Modifiers::NONE,
            },
        ];
        let _ = ctx.run(raw.clone(), |ctx| {
            show_coding_view(
                ctx, &mut state, &projects, &runs, runs.first(), &[], &[],
                None, "", &[], None, &[], "http://127.0.0.1:4150", "local", 0.016,
            );
        });

        raw.events = vec![egui::Event::PointerButton {
            pos: click_pos,
            button: egui::PointerButton::Primary,
            pressed: false,
            modifiers: egui::Modifiers::NONE,
        }];
        let mut action = CodingAction::default();
        let _ = ctx.run(raw, |ctx| {
            action = show_coding_view(
                ctx, &mut state, &projects, &runs, runs.first(), &[], &[],
                None, "", &[], None, &[], "http://127.0.0.1:4150", "local", 0.032,
            );
        });

        assert!(action.new_run_mode);
        assert!(state.active_run_id.is_none());
        assert!(state.chat_load_error.is_none());
    }

    #[test]
    fn add_coding_attachments_dedupes_and_skips_unusable_files() {
        let dir = std::env::temp_dir().join(format!("pikpam-attach-test-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("notes.txt");
        let empty = dir.join("empty.txt");
        let missing = dir.join("missing.txt");
        std::fs::write(&good, "hello composer").unwrap();
        std::fs::write(&empty, b"").unwrap();

        let mut state = CodingState::default();
        let added = add_coding_attachments(
            &mut state,
            vec![good.clone(), empty.clone(), missing.clone(), dir.clone()],
        );
        assert_eq!(added, 1);
        assert_eq!(state.attachments, vec![good.clone()]);

        // Adding the same file again (e.g. paste then drop) must not duplicate it.
        let added_again = add_coding_attachments(&mut state, vec![good.clone()]);
        assert_eq!(added_again, 0);
        assert_eq!(state.attachments.len(), 1);

        let encoded = encode_coding_attachments(&state.attachments);
        assert_eq!(encoded.len(), 1);
        assert_eq!(encoded[0].0, "notes.txt");
        assert_eq!(encoded[0].1, "text/plain");
        assert!(encoded[0].2.starts_with("data:text/plain;base64,"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dib_to_rgba_decodes_top_down_24bit_pixels_and_encodes_png() {
        let mut dib = vec![0u8; 40 + 16];
        dib[0..4].copy_from_slice(&40u32.to_le_bytes()); // biSize
        dib[4..8].copy_from_slice(&2i32.to_le_bytes()); // biWidth
        dib[8..12].copy_from_slice(&(-2i32).to_le_bytes()); // biHeight (top-down)
        dib[12..14].copy_from_slice(&1u16.to_le_bytes()); // biPlanes
        dib[14..16].copy_from_slice(&24u16.to_le_bytes()); // biBitCount
        // Row 0: red, green (+2 bytes row padding). Row 1: blue, white (+2 padding).
        let rows: [[u8; 8]; 2] = [
            [0, 0, 255, 0, 255, 0, 0, 0],
            [255, 0, 0, 255, 255, 255, 0, 0],
        ];
        dib[40..48].copy_from_slice(&rows[0]);
        dib[48..56].copy_from_slice(&rows[1]);

        let (w, h, rgba) = dib_to_rgba(&dib).expect("valid DIB");
        assert_eq!((w, h), (2, 2));
        assert_eq!(&rgba[0..4], &[255, 0, 0, 255]);
        assert_eq!(&rgba[4..8], &[0, 255, 0, 255]);
        assert_eq!(&rgba[8..12], &[0, 0, 255, 255]);
        assert_eq!(&rgba[12..16], &[255, 255, 255, 255]);

        let png = dib_to_png(&dib).expect("PNG encode");
        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
        assert!(dib_to_rgba(&dib[..32]).is_none());
    }
}
