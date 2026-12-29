use crate::local_link::is_cloud_mode;
use crate::models::{FileEntry, Project};
use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, with_alpha, ACCENT_BLUE, ACCENT_COBALT,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
    BG_HOVER, BG_INPUT, BORDER_HAIRLINE, BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY,
    TEXT_SECONDARY,
};
use crate::ui::a2ui::doc_badge_for_name;
use crate::ui::icons::{paint_arrow_left, paint_check, paint_close, paint_code_brackets};
use crate::ui::lang_icons::{detect_lang_from_path, paint_lang_icon};
use eframe::egui::{
    self, pos2, vec2, Align, Align2, Color32, CornerRadius, CursorIcon, Sense, Stroke, TextEdit,
};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TagSourceKind {
    #[default]
    Online,
    LocalPc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum TagContextKind {
    #[default]
    CoworkChat,
    CodingRun,
}

#[derive(Debug, Clone, Default)]
pub struct TagPickerState {
    pub open: bool,
    pub context: TagContextKind,
    pub source: TagSourceKind,
    pub selected_project: Option<Project>,
    pub current_rel_path: String,
    pub entries: Vec<FileEntry>,
    pub loading: bool,
    pub error: Option<String>,
    pub search: String,
}

impl TagPickerState {
    pub fn open_picker(
        &mut self,
        context: TagContextKind,
        server_mode: &str,
        projects: &[Project],
    ) {
        self.open = true;
        self.context = context;
        self.selected_project = None;
        self.current_rel_path.clear();
        self.entries.clear();
        self.loading = false;
        self.error = None;
        self.search.clear();

        if is_cloud_mode(server_mode) {
            let has_online = projects.iter().any(|p| !p.local_pc);
            let has_local = projects.iter().any(|p| p.local_pc);
            self.source = if context == TagContextKind::CoworkChat && !has_online && has_local {
                TagSourceKind::LocalPc
            } else {
                TagSourceKind::Online
            };
        } else {
            self.source = TagSourceKind::Online;
        }
    }

    pub fn close(&mut self) {
        self.open = false;
        self.loading = false;
        self.error = None;
    }

    pub fn apply_loaded_dir(
        &mut self,
        root: &str,
        rel_path: &str,
        result: Result<Vec<FileEntry>, String>,
    ) {
        let Some(proj) = self.selected_project.as_ref() else {
            return;
        };
        if path_key(&proj.path) != path_key(root)
            || normalize_rel_path(rel_path) != normalize_rel_path(&self.current_rel_path)
        {
            return;
        }
        self.loading = false;
        match result {
            Ok(mut list) => {
                list.sort_by(|a, b| {
                    b.directory
                        .cmp(&a.directory)
                        .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
                });
                self.entries = list;
                self.error = None;
            }
            Err(err) => {
                self.entries.clear();
                self.error = Some(err);
            }
        }
    }
}

#[derive(Debug, Default)]
pub struct TagPickerAction {
    pub tag_path: Option<String>,
    pub load_dir: Option<(String, String)>, // (project_root, rel_path)
    pub open_local_link: bool,
    pub open_projects: bool,
}

/// Joins a project root and relative child path while preserving the root's path style
/// (Windows backslash for `C:\...` or `\\server\...`, POSIX slash for `/root/...`).
pub fn join_project_child_path(root: &str, rel: &str) -> String {
    let trimmed_root = root.trim();
    let trimmed_rel = rel.trim().trim_matches(['/', '\\']);
    if trimmed_rel.is_empty() {
        return trimmed_root.to_string();
    }
    let is_windows = trimmed_root.contains('\\')
        || (trimmed_root.len() >= 2 && trimmed_root.as_bytes()[1] == b':');
    if is_windows {
        let base = trimmed_root.trim_end_matches(['\\', '/']);
        let child = trimmed_rel.replace('/', "\\");
        format!("{base}\\{child}")
    } else {
        let base = if trimmed_root == "/" {
            ""
        } else {
            trimmed_root.trim_end_matches('/')
        };
        let child = trimmed_rel.replace('\\', "/");
        format!("{base}/{child}")
    }
}

pub fn normalize_rel_path(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_matches('/')
        .to_string()
}

pub fn parent_rel_path(rel: &str) -> String {
    let norm = normalize_rel_path(rel);
    match norm.rsplit_once('/') {
        Some((parent, _)) => parent.to_string(),
        None => String::new(),
    }
}

pub fn path_key(raw: &str) -> String {
    raw.trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

pub fn is_path_already_tagged(candidate: &str, already_tagged: &[String]) -> bool {
    let k = path_key(candidate);
    !k.is_empty() && already_tagged.iter().any(|t| path_key(t) == k)
}

pub fn filter_projects_for_tag<'a>(
    projects: &'a [Project],
    server_mode: &str,
    source: TagSourceKind,
    query: &str,
) -> Vec<&'a Project> {
    let is_cloud = is_cloud_mode(server_mode);
    let q = query.trim().to_ascii_lowercase();
    projects
        .iter()
        .filter(|p| {
            if is_cloud {
                match source {
                    TagSourceKind::Online => !p.local_pc,
                    TagSourceKind::LocalPc => p.local_pc,
                }
            } else {
                true
            }
        })
        .filter(|p| {
            q.is_empty()
                || p.name.to_ascii_lowercase().contains(&q)
                || p.path.to_ascii_lowercase().contains(&q)
                || p.device_name
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(&q)
        })
        .collect()
}

/// Reads subdirectories and files directly inside an added local project directory
/// when that folder exists on this Windows machine.
pub fn list_local_project_dir(root: &str, rel_path: &str) -> Result<Vec<FileEntry>, String> {
    let rel = normalize_rel_path(rel_path);
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err(format!("Folder not available on this PC: {root}"));
    }
    let mut target = root_path.to_path_buf();
    if !rel.is_empty() {
        for seg in rel.split('/') {
            if seg.is_empty() || seg == "." || seg == ".." {
                return Err("Invalid relative path.".to_string());
            }
            target.push(seg);
        }
    }
    let canon_root = std::fs::canonicalize(root_path).unwrap_or_else(|_| root_path.to_path_buf());
    let canon_target = std::fs::canonicalize(&target).map_err(|e| e.to_string())?;
    if !canon_target.starts_with(&canon_root) {
        return Err("Path resolves outside the added project.".to_string());
    }
    if !canon_target.is_dir() {
        return Err("Selected path is not a folder.".to_string());
    }
    let rd = std::fs::read_dir(&canon_target).map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    for item in rd.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || matches!(
                name.as_str(),
                "node_modules" | "target" | ".git" | ".hermes" | "__pycache__" | ".next"
            )
        {
            continue;
        }
        let Ok(ft) = item.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let is_dir = ft.is_dir();
        if !is_dir && !ft.is_file() {
            continue;
        }
        let entry_rel = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        entries.push(FileEntry {
            name,
            path: entry_rel,
            directory: is_dir,
        });
    }
    entries.sort_by(|a, b| {
        b.directory
            .cmp(&a.directory)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });
    Ok(entries)
}

fn enter_project_dir(
    state: &mut TagPickerState,
    project: Project,
    rel_path: String,
    server_mode: &str,
    action: &mut TagPickerAction,
) {
    let clean_rel = normalize_rel_path(&rel_path);
    state.current_rel_path = clean_rel.clone();
    state.search.clear();
    let can_read_local = (project.local_pc || !is_cloud_mode(server_mode))
        && Path::new(&project.path).is_dir();
    if can_read_local {
        state.loading = false;
        match list_local_project_dir(&project.path, &clean_rel) {
            Ok(list) => {
                state.entries = list;
                state.error = None;
            }
            Err(err) => {
                state.entries.clear();
                state.error = Some(err);
            }
        }
        state.selected_project = Some(project);
    } else {
        let root = project.path.clone();
        state.selected_project = Some(project);
        state.entries.clear();
        state.loading = true;
        state.error = None;
        action.load_dir = Some((root, clean_rel));
    }
}

pub fn show_tag_picker_modal(
    ctx: &egui::Context,
    state: &mut TagPickerState,
    projects: &[Project],
    server_mode: &str,
    already_tagged: &[String],
) -> TagPickerAction {
    let mut action = TagPickerAction::default();
    if !state.open {
        return action;
    }

    let is_cloud = is_cloud_mode(server_mode);
    let screen = ctx.screen_rect();
    if crate::theme::paint_modal_backdrop(ctx, "tag_picker_backdrop") {
        state.close();
        return action;
    }

    let modal_w = (screen.width() - 48.0).clamp(440.0, 620.0);
    let mut close_now = false;

    egui::Window::new("tag_picker_modal")
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
        .fixed_size(vec2(modal_w, 500.0))
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(16))
                .inner_margin(egui::Margin::same(18))
                .shadow(crate::theme::popover_shadow()),
        )
        .show(ctx, |ui| {
            ui.set_width(modal_w - 36.0);

            // Header
            ui.horizontal(|ui| {
                ui.vertical(|ui| {
                    ui.label(
                        egui::RichText::new("Tag project or file")
                            .font(bold_font(15.0))
                            .color(TEXT_PRIMARY()),
                    );
                    ui.label(
                        egui::RichText::new(if is_cloud {
                            "Choose an added online folder, an added Local PC folder, or a file inside it."
                        } else {
                            "Choose an added project folder or a file inside it."
                        })
                        .font(regular_font(11.5))
                        .color(TEXT_MUTED()),
                    );
                });
                ui.with_layout(egui::Layout::right_to_left(Align::Center), |ui| {
                    let (cr, cresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                    let cresp = cresp.on_hover_cursor(CursorIcon::PointingHand);
                    if cresp.hovered() {
                        ui.painter().rect_filled(cr, CornerRadius::same(8), BG_HOVER());
                    }
                    paint_close(ui.painter(), cr.center(), 11.0, TEXT_MUTED());
                    if cresp.clicked() {
                        close_now = true;
                    }
                });
            });

            ui.add_space(10.0);

            // Online / Local PC segmented tabs when online (Cloud)
            if is_cloud {
                let online_count = projects.iter().filter(|p| !p.local_pc).count();
                let local_count = projects.iter().filter(|p| p.local_pc).count();
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    for (kind, label) in [
                        (TagSourceKind::Online, format!("Online folders ({online_count})")),
                        (TagSourceKind::LocalPc, format!("Local PC folders ({local_count})")),
                    ] {
                        let active = state.source == kind;
                        let resp = ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new(label)
                                        .font(if active { bold_font(12.0) } else { medium_font(12.0) })
                                        .color(if active {
                                            ACCENT_WHITE_BTN_TEXT()
                                        } else {
                                            TEXT_SECONDARY()
                                        }),
                                )
                                .fill(if active { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(10))
                                .min_size(vec2(0.0, 30.0)),
                            )
                            .on_hover_cursor(CursorIcon::PointingHand);
                        if resp.clicked() && state.source != kind {
                            state.source = kind;
                            state.selected_project = None;
                            state.current_rel_path.clear();
                            state.entries.clear();
                            state.loading = false;
                            state.error = None;
                            state.search.clear();
                        }
                    }
                });
                ui.add_space(8.0);
            }

            let blocked_cloud_coding_local = false;
            if blocked_cloud_coding_local {
                egui::Frame::NONE
                    .fill(with_alpha(ACCENT_BLUE(), 22))
                    .stroke(Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 80)))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::symmetric(12, 8))
                    .show(ui, |ui| {
                        ui.label(
                            egui::RichText::new(
                                "Cloud Coding runs execute on the online server and can only tag Online folders. Switch to Online folders here, or tag Local PC folders inside Cowork Chat.",
                            )
                            .font(regular_font(11.0))
                            .color(TEXT_PRIMARY()),
                        );
                    });
                ui.add_space(8.0);
            }

            // Navigation breadcrumb + search input
            if let Some(proj) = state.selected_project.clone() {
                let current_full = join_project_child_path(&proj.path, &state.current_rel_path);
                let current_tagged = is_path_already_tagged(&current_full, already_tagged);

                egui::Frame::NONE
                    .fill(BG_ELEVATED())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(10))
                    .inner_margin(egui::Margin::symmetric(10, 8))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let (br, bresp) = ui.allocate_exact_size(vec2(66.0, 26.0), Sense::click());
                            let bresp = bresp.on_hover_cursor(CursorIcon::PointingHand);
                            ui.painter().rect_filled(
                                br,
                                CornerRadius::same(7),
                                if bresp.hovered() { BG_HOVER() } else { BG_CARD() },
                            );
                            paint_arrow_left(ui.painter(), pos2(br.min.x + 12.0, br.center().y), 7.5, TEXT_PRIMARY());
                            ui.painter().text(
                                pos2(br.min.x + 24.0, br.center().y),
                                Align2::LEFT_CENTER,
                                if state.current_rel_path.is_empty() { "Projects" } else { "Up" },
                                medium_font(11.5),
                                TEXT_PRIMARY(),
                            );
                            if bresp.clicked() {
                                if state.current_rel_path.is_empty() {
                                    state.selected_project = None;
                                    state.entries.clear();
                                    state.loading = false;
                                    state.error = None;
                                    state.search.clear();
                                } else {
                                    let up = parent_rel_path(&state.current_rel_path);
                                    enter_project_dir(state, proj.clone(), up, server_mode, &mut action);
                                }
                            }

                            ui.add_space(4.0);
                            let crumb = if state.current_rel_path.is_empty() {
                                proj.name.clone()
                            } else {
                                format!("{} / {}", proj.name, state.current_rel_path)
                            };
                            let crumb_clip: String = if crumb.chars().count() > 40 {
                                format!("…{}", crumb.chars().skip(crumb.chars().count() - 39).collect::<String>())
                            } else {
                                crumb
                            };
                            ui.label(
                                egui::RichText::new(crumb_clip)
                                    .font(mono_font(11.0))
                                    .color(TEXT_SECONDARY()),
                            )
                            .on_hover_text(&current_full);

                            ui.with_layout(egui::Layout::right_to_left(Align::Center), |ui| {
                                if current_tagged {
                                    ui.horizontal(|ui| {
                                        let (cr, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                                        paint_check(ui.painter(), cr.center(), 10.0, ACCENT_GREEN());
                                        ui.label(egui::RichText::new("Tagged").font(bold_font(11.0)).color(ACCENT_GREEN()));
                                    });
                                } else if !blocked_cloud_coding_local {
                                    let btn = ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("Tag this folder")
                                                    .font(bold_font(11.0))
                                                    .color(ACCENT_WHITE_BTN_TEXT()),
                                            )
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(8))
                                            .min_size(vec2(0.0, 26.0)),
                                        )
                                        .on_hover_cursor(CursorIcon::PointingHand);
                                    if btn.clicked() {
                                        action.tag_path = Some(current_full);
                                        close_now = true;
                                    }
                                }
                            });
                        });
                    });

                ui.add_space(8.0);
                ui.add(
                    TextEdit::singleline(&mut state.search)
                        .hint_text(format!("Filter folders and files in {}...", proj.name))
                        .desired_width(f32::INFINITY),
                );
                ui.add_space(8.0);

                // Directory entries inside the chosen added project
                egui::ScrollArea::vertical()
                    .id_salt("tag_picker_entries_scroll")
                    .max_height(300.0)
                    .show(ui, |ui| {
                        if state.loading {
                            ui.add_space(24.0);
                            ui.vertical_centered(|ui| {
                                ui.spinner();
                                ui.add_space(6.0);
                                ui.label(
                                    egui::RichText::new("Loading folders & files...")
                                        .font(regular_font(12.0))
                                        .color(TEXT_MUTED()),
                                );
                            });
                            return;
                        }
                        if let Some(err) = &state.error {
                            egui::Frame::NONE
                                .fill(with_alpha(ACCENT_RED(), 22))
                                .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 80)))
                                .corner_radius(CornerRadius::same(10))
                                .inner_margin(egui::Margin::same(10))
                                .show(ui, |ui| {
                                    ui.label(egui::RichText::new(err).font(regular_font(11.5)).color(TEXT_PRIMARY()));
                                    ui.add_space(6.0);
                                    ui.label(
                                        egui::RichText::new("You can still tag the project root using \"Tag this folder\" above.")
                                            .font(regular_font(11.0))
                                            .color(TEXT_MUTED()),
                                    );
                                });
                            return;
                        }

                        let q = state.search.trim().to_ascii_lowercase();
                        let filtered: Vec<&FileEntry> = state
                            .entries
                            .iter()
                            .filter(|e| q.is_empty() || e.name.to_ascii_lowercase().contains(&q))
                            .collect();

                        if filtered.is_empty() {
                            ui.add_space(20.0);
                            ui.vertical_centered(|ui| {
                                ui.label(
                                    egui::RichText::new(if state.entries.is_empty() {
                                        "This folder is empty."
                                    } else {
                                        "No folders or files match your filter."
                                    })
                                    .font(regular_font(12.0))
                                    .color(TEXT_MUTED()),
                                );
                            });
                            return;
                        }

                        let mut drill_into: Option<String> = None;
                        for entry in filtered {
                            let full = join_project_child_path(&proj.path, &entry.path);
                            let tagged = is_path_already_tagged(&full, already_tagged);
                            let row_resp = egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(10))
                                .inner_margin(egui::Margin::symmetric(10, 7))
                                .show(ui, |ui| {
                                    ui.set_width(ui.available_width());
                                    ui.horizontal(|ui| {
                                        if entry.directory {
                                            let (ir, _) = ui.allocate_exact_size(vec2(24.0, 22.0), Sense::hover());
                                            ui.painter().rect_filled(ir, CornerRadius::same(6), with_alpha(ACCENT_COBALT(), 28));
                                            paint_code_brackets(ui.painter(), ir.center(), 10.5, ACCENT_COBALT());
                                            if ui
                                                .add(
                                                    egui::Button::new(
                                                        egui::RichText::new(&entry.name)
                                                            .font(medium_font(12.5))
                                                            .color(TEXT_PRIMARY()),
                                                    )
                                                    .frame(false),
                                                )
                                                .on_hover_cursor(CursorIcon::PointingHand)
                                                .on_hover_text("Open folder")
                                                .clicked()
                                            {
                                                drill_into = Some(entry.path.clone());
                                            }
                                        } else {
                                            let (badge, bcol) = doc_badge_for_name("", &entry.name);
                                            let (ir, _) = ui.allocate_exact_size(vec2(26.0, 20.0), Sense::hover());
                                            ui.painter().rect_filled(ir, CornerRadius::same(5), with_alpha(bcol, 28));
                                            if let Some(lk) = detect_lang_from_path(&entry.name) {
                                                paint_lang_icon(ui.painter(), ir.center(), 13.5, lk);
                                            } else {
                                                ui.painter().text(ir.center(), Align2::CENTER_CENTER, badge, bold_font(8.5), bcol);
                                            }
                                            ui.label(
                                                egui::RichText::new(&entry.name)
                                                    .font(regular_font(12.5))
                                                    .color(TEXT_PRIMARY()),
                                            )
                                            .on_hover_text(&full);
                                        }

                                        ui.with_layout(egui::Layout::right_to_left(Align::Center), |ui| {
                                            ui.spacing_mut().item_spacing.x = 6.0;
                                            if tagged {
                                                ui.label(
                                                    egui::RichText::new("Tagged")
                                                        .font(bold_font(11.0))
                                                        .color(ACCENT_GREEN()),
                                                );
                                            } else if !blocked_cloud_coding_local {
                                                let lbl = if entry.directory { "Tag folder" } else { "Tag file" };
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new(lbl)
                                                                .font(medium_font(11.0))
                                                                .color(ACCENT_WHITE_BTN_TEXT()),
                                                        )
                                                        .fill(ACCENT_WHITE_BTN())
                                                        .corner_radius(CornerRadius::same(7))
                                                        .min_size(vec2(68.0, 24.0)),
                                                    )
                                                    .on_hover_cursor(CursorIcon::PointingHand)
                                                    .clicked()
                                                {
                                                    action.tag_path = Some(full);
                                                    close_now = true;
                                                }
                                            }
                                            if entry.directory {
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new("Open")
                                                                .font(regular_font(11.0))
                                                                .color(TEXT_SECONDARY()),
                                                        )
                                                        .fill(BG_ELEVATED())
                                                        .corner_radius(CornerRadius::same(7))
                                                        .min_size(vec2(48.0, 24.0)),
                                                    )
                                                    .on_hover_cursor(CursorIcon::PointingHand)
                                                    .clicked()
                                                {
                                                    drill_into = Some(entry.path.clone());
                                                }
                                            }
                                        });
                                    });
                                });
                            let _ = row_resp;
                            ui.add_space(4.0);
                        }
                        if let Some(sub) = drill_into {
                            enter_project_dir(state, proj.clone(), sub, server_mode, &mut action);
                        }
                    });
            } else {
                // Top-level Added Projects list
                ui.add(
                    TextEdit::singleline(&mut state.search)
                        .hint_text("Search added projects...")
                        .desired_width(f32::INFINITY),
                );
                ui.add_space(8.0);

                let matching = filter_projects_for_tag(projects, server_mode, state.source, &state.search);

                egui::ScrollArea::vertical()
                    .id_salt("tag_picker_projects_scroll")
                    .max_height(330.0)
                    .show(ui, |ui| {
                        if matching.is_empty() {
                            ui.add_space(18.0);
                            egui::Frame::NONE
                                .fill(BG_ELEVATED())
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(12))
                                .inner_margin(egui::Margin::same(14))
                                .show(ui, |ui| {
                                    ui.set_width(ui.available_width());
                                    let msg = if projects.is_empty() {
                                        "No projects added yet. Only added projects (or folders and files inside them) can be tagged."
                                    } else if is_cloud && state.source == TagSourceKind::LocalPc {
                                        "No Local PC projects added yet. Add a folder from your PC in Coding -> Projects (+ Laptop) or Settings -> Local Link first."
                                    } else if is_cloud && state.source == TagSourceKind::Online {
                                        "No online cloud projects match. Create or add an online project in Coding -> Projects (+ New), or switch to Local PC folders."
                                    } else {
                                        "No added projects match your search."
                                    };
                                    ui.label(egui::RichText::new(msg).font(regular_font(12.0)).color(TEXT_MUTED()));
                                    ui.add_space(10.0);
                                    ui.horizontal(|ui| {
                                        if is_cloud && state.source == TagSourceKind::LocalPc {
                                            if ui
                                                .add(
                                                    egui::Button::new(
                                                        egui::RichText::new("Open Local Link Settings")
                                                            .font(bold_font(11.5))
                                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                                    )
                                                    .fill(ACCENT_WHITE_BTN())
                                                    .corner_radius(CornerRadius::same(8)),
                                                )
                                                .clicked()
                                            {
                                                action.open_local_link = true;
                                                close_now = true;
                                            }
                                        }
                                        if ui
                                            .add(
                                                egui::Button::new(
                                                    egui::RichText::new("Go to Projects")
                                                        .font(medium_font(11.5))
                                                        .color(TEXT_PRIMARY()),
                                                )
                                                .fill(BG_CARD())
                                                .corner_radius(CornerRadius::same(8)),
                                            )
                                            .clicked()
                                        {
                                            action.open_projects = true;
                                            close_now = true;
                                        }
                                    });
                                });
                            return;
                        }

                        let mut open_proj: Option<Project> = None;
                        for proj in matching {
                            let tagged = is_path_already_tagged(&proj.path, already_tagged);
                            egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(10))
                                .inner_margin(egui::Margin::symmetric(12, 9))
                                .show(ui, |ui| {
                                    ui.set_width(ui.available_width());
                                    ui.horizontal(|ui| {
                                        ui.vertical(|ui| {
                                            ui.horizontal(|ui| {
                                                ui.label(
                                                    egui::RichText::new(&proj.name)
                                                        .font(bold_font(12.5))
                                                        .color(TEXT_PRIMARY()),
                                                );
                                                if proj.local_pc {
                                                    let dev = proj.device_name.as_deref().unwrap_or("Local PC");
                                                    let col = if proj.online == Some(false) {
                                                        TEXT_FAINT()
                                                    } else {
                                                        ACCENT_GREEN()
                                                    };
                                                    ui.label(
                                                        egui::RichText::new(format!("PC · {dev}"))
                                                            .font(bold_font(9.5))
                                                            .color(col),
                                                    );
                                                } else if is_cloud {
                                                    ui.label(
                                                        egui::RichText::new("Online")
                                                            .font(bold_font(9.5))
                                                            .color(ACCENT_COBALT()),
                                                    );
                                                }
                                            });
                                            let clip_path: String = if proj.path.chars().count() > 54 {
                                                format!("…{}", proj.path.chars().skip(proj.path.chars().count() - 53).collect::<String>())
                                            } else {
                                                proj.path.clone()
                                            };
                                            ui.label(
                                                egui::RichText::new(clip_path)
                                                    .font(mono_font(10.0))
                                                    .color(TEXT_FAINT()),
                                            )
                                            .on_hover_text(&proj.path);
                                        });

                                        ui.with_layout(egui::Layout::right_to_left(Align::Center), |ui| {
                                            ui.spacing_mut().item_spacing.x = 6.0;
                                            if tagged {
                                                ui.label(
                                                    egui::RichText::new("Tagged")
                                                        .font(bold_font(11.0))
                                                        .color(ACCENT_GREEN()),
                                                );
                                            } else if !blocked_cloud_coding_local {
                                                if ui
                                                    .add(
                                                        egui::Button::new(
                                                            egui::RichText::new("Tag")
                                                                .font(bold_font(11.0))
                                                                .color(ACCENT_WHITE_BTN_TEXT()),
                                                        )
                                                        .fill(ACCENT_WHITE_BTN())
                                                        .corner_radius(CornerRadius::same(8))
                                                        .min_size(vec2(54.0, 26.0)),
                                                    )
                                                    .on_hover_cursor(CursorIcon::PointingHand)
                                                    .clicked()
                                                {
                                                    action.tag_path = Some(proj.path.clone());
                                                    close_now = true;
                                                }
                                            }

                                            if ui
                                                .add(
                                                    egui::Button::new(
                                                        egui::RichText::new("Files")
                                                            .font(medium_font(11.0))
                                                            .color(TEXT_PRIMARY()),
                                                    )
                                                    .fill(BG_ELEVATED())
                                                    .corner_radius(CornerRadius::same(8))
                                                    .min_size(vec2(54.0, 26.0)),
                                                )
                                                .on_hover_text("Browse subfolders & files inside this project")
                                                .on_hover_cursor(CursorIcon::PointingHand)
                                                .clicked()
                                            {
                                                open_proj = Some(proj.clone());
                                            }
                                        });
                                    });
                                });
                            ui.add_space(5.0);
                        }
                        if let Some(proj) = open_proj {
                            enter_project_dir(state, proj, String::new(), server_mode, &mut action);
                        }
                    });
            }
        });

    if close_now {
        state.close();
    }
    action
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComposerTokenKind {
    Normal,
    TagMention,
    SlashCommand,
}

/// Formats a tagged project, folder, or file path into a concise `@mention` token for the composer.
pub fn format_tag_mention(path: &str, projects: &[Project]) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let pk = path_key(trimmed);
    let mut label = String::new();
    for proj in projects {
        let root_key = path_key(&proj.path);
        if root_key.is_empty() {
            continue;
        }
        if pk == root_key {
            label = if proj.name.trim().is_empty() {
                basename_of(trimmed)
            } else {
                proj.name.trim().to_string()
            };
            break;
        }
        let prefix = format!("{root_key}/");
        if let Some(rel_raw) = pk.strip_prefix(&prefix) {
            let proj_label = if proj.name.trim().is_empty() {
                basename_of(&proj.path)
            } else {
                proj.name.trim().to_string()
            };
            // Recover original-case relative path from `trimmed` using matching suffix length.
            let norm_trimmed = trimmed.replace('\\', "/");
            let rel = norm_trimmed
                .get(norm_trimmed.len().saturating_sub(rel_raw.len())..)
                .unwrap_or(rel_raw)
                .trim_start_matches('/');
            let combined = format!("{proj_label}/{rel}");
            label = if combined.chars().count() <= 38 {
                combined
            } else {
                basename_of(trimmed)
            };
            break;
        }
    }
    if label.is_empty() {
        label = basename_of(trimmed);
    }
    let clean = label.trim().trim_start_matches('@');
    if clean.is_empty() {
        return String::new();
    }
    if clean.chars().any(char::is_whitespace) {
        format!("@\"{clean}\"")
    } else {
        format!("@{clean}")
    }
}

fn basename_of(path: &str) -> String {
    path.trim()
        .trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(path.trim())
        .to_string()
}

/// Inserts a `@mention` token into `composer_text` if not already present.
pub fn insert_tag_mention(composer_text: &mut String, mention: &str) {
    let token = mention.trim();
    if token.is_empty() {
        return;
    }
    let hay = composer_text.to_ascii_lowercase();
    let needle = token.to_ascii_lowercase();
    if hay.contains(&needle) {
        return;
    }
    if !composer_text.is_empty() && !composer_text.ends_with(char::is_whitespace) {
        composer_text.push(' ');
    }
    composer_text.push_str(token);
    composer_text.push(' ');
}

/// Splits composer text into highlighted spans (`@tag`, `@"tag with spaces"`, and leading `/cmd`).
pub fn highlight_composer_spans(text: &str) -> Vec<(usize, usize, ComposerTokenKind)> {
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut spans = Vec::new();
    let mut i = 0usize;
    let mut plain_start = 0usize;

    let is_boundary = |idx: usize| -> bool {
        if idx == 0 {
            return true;
        }
        let prev = bytes[idx - 1];
        prev.is_ascii_whitespace() || matches!(prev, b'(' | b'[' | b'{' | b',' | b':' | b';')
    };

    while i < len {
        let b = bytes[i];
        // 1. @mention (quoted `@"..."` or unquoted `@path/file.ext`), avoiding emails like `a@b.com`.
        if b == b'@' && is_boundary(i) && i + 1 < len {
            let end = if bytes[i + 1] == b'"' {
                let mut j = i + 2;
                while j < len && bytes[j] != b'"' && bytes[j] != b'\n' {
                    j += 1;
                }
                if j < len && bytes[j] == b'"' && j > i + 2 {
                    Some(j + 1)
                } else {
                    None
                }
            } else if !bytes[i + 1].is_ascii_whitespace() {
                let mut j = i + 1;
                while j < len && !bytes[j].is_ascii_whitespace() && !matches!(bytes[j], b',' | b';' | b')' | b']' | b'}') {
                    j += 1;
                }
                if j > i + 1 { Some(j) } else { None }
            } else {
                None
            };
            if let Some(end_idx) = end {
                if plain_start < i {
                    spans.push((plain_start, i, ComposerTokenKind::Normal));
                }
                spans.push((i, end_idx, ComposerTokenKind::TagMention));
                i = end_idx;
                plain_start = i;
                continue;
            }
        }
        // 2. Leading `/command` at start of text or line.
        if b == b'/' && (i == 0 || bytes[i - 1] == b'\n') && i + 1 < len && bytes[i + 1].is_ascii_alphabetic() {
            let mut j = i + 1;
            while j < len && (bytes[j].is_ascii_alphanumeric() || matches!(bytes[j], b'_' | b'-')) {
                j += 1;
            }
            if plain_start < i {
                spans.push((plain_start, i, ComposerTokenKind::Normal));
            }
            spans.push((i, j, ComposerTokenKind::SlashCommand));
            i = j;
            plain_start = i;
            continue;
        }
        // Advance to next UTF-8 char boundary.
        let ch_len = text[i..].chars().next().map(char::len_utf8).unwrap_or(1);
        i += ch_len;
    }
    if plain_start < len {
        spans.push((plain_start, len, ComposerTokenKind::Normal));
    }
    spans
}

/// Custom egui `TextEdit` layouter that highlights tagged files, folders, projects (`@tag`)
/// and slash commands (`/mission`, `/plan`, etc.) right inside the composer.
pub fn layout_highlighted_composer(
    ui: &egui::Ui,
    text: &str,
    wrap_width: f32,
    tag_accent: Color32,
) -> std::sync::Arc<egui::Galley> {
    let mut job = egui::text::LayoutJob::default();
    job.wrap.max_width = wrap_width.max(40.0);

    let normal_fmt = egui::TextFormat {
        font_id: regular_font(13.5),
        color: TEXT_PRIMARY(),
        ..Default::default()
    };
    let tag_fmt = egui::TextFormat {
        font_id: medium_font(13.5),
        color: tag_accent,
        background: with_alpha(tag_accent, 42),
        ..Default::default()
    };
    let cmd_fmt = egui::TextFormat {
        font_id: medium_font(13.5),
        color: ACCENT_COBALT(),
        background: with_alpha(ACCENT_COBALT(), 34),
        ..Default::default()
    };

    if text.is_empty() {
        job.append("", 0.0, normal_fmt);
    } else {
        for (start, end, kind) in highlight_composer_spans(text) {
            let slice = &text[start..end];
            let fmt = match kind {
                ComposerTokenKind::Normal => normal_fmt.clone(),
                ComposerTokenKind::TagMention => tag_fmt.clone(),
                ComposerTokenKind::SlashCommand => cmd_fmt.clone(),
            };
            job.append(slice, 0.0, fmt);
        }
    }
    ui.fonts(|f| f.layout_job(job))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_project(name: &str, path: &str, local_pc: bool) -> Project {
        Project {
            name: name.to_string(),
            path: path.to_string(),
            external: local_pc,
            local_pc,
            peer_id: local_pc.then(|| "peer-1".to_string()),
            device_name: local_pc.then(|| "My PC".to_string()),
            online: local_pc.then_some(true),
            ..Default::default()
        }
    }

    #[test]
    fn join_project_child_path_preserves_windows_and_posix_separators() {
        assert_eq!(
            join_project_child_path(r"C:\Users\Admin\Repo", "src/main.rs"),
            r"C:\Users\Admin\Repo\src\main.rs"
        );
        assert_eq!(
            join_project_child_path("/root/projects/api", "src/index.ts"),
            "/root/projects/api/src/index.ts"
        );
        assert_eq!(
            join_project_child_path("/root/projects/api/", ""),
            "/root/projects/api/"
        );
    }

    #[test]
    fn filter_projects_splits_online_and_local_pc_in_cloud_mode() {
        let projects = vec![
            mk_project("CloudApi", "/srv/projects/cloud-api", false),
            mk_project("DesktopApp", r"C:\Work\DesktopApp", true),
        ];

        let cloud_online = filter_projects_for_tag(&projects, "cloud", TagSourceKind::Online, "");
        assert_eq!(cloud_online.len(), 1);
        assert_eq!(cloud_online[0].name, "CloudApi");

        let cloud_local = filter_projects_for_tag(&projects, "cloud", TagSourceKind::LocalPc, "");
        assert_eq!(cloud_local.len(), 1);
        assert_eq!(cloud_local[0].name, "DesktopApp");

        let local_all = filter_projects_for_tag(&projects, "local", TagSourceKind::Online, "");
        assert_eq!(local_all.len(), 2);
    }

    #[test]
    fn list_local_project_dir_lists_only_inside_added_project() {
        let tmp = std::env::temp_dir().join(format!("pikpam-tag-picker-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(tmp.join("src")).unwrap();
        std::fs::write(tmp.join("README.md"), b"hi").unwrap();
        std::fs::write(tmp.join("src").join("lib.rs"), b"pub fn x() {}").unwrap();

        let root_str = tmp.to_string_lossy().to_string();
        let top = list_local_project_dir(&root_str, "").unwrap();
        assert_eq!(top.len(), 2);
        assert!(top[0].directory);
        assert_eq!(top[0].name, "src");
        assert!(!top[1].directory);
        assert_eq!(top[1].name, "README.md");

        let sub = list_local_project_dir(&root_str, "src").unwrap();
        assert_eq!(sub.len(), 1);
        assert_eq!(sub[0].path, "src/lib.rs");

        assert!(list_local_project_dir(&root_str, "../etc").is_err());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn formats_inserts_and_highlights_tagged_mentions_in_composer() {
        let projects = vec![
            mk_project("api router", r"C:\Users\Admin\Documents\api router", true),
            mk_project("CloudApi", "/srv/projects/cloud-api", false),
        ];

        assert_eq!(
            format_tag_mention(r"C:\Users\Admin\Documents\api router", &projects),
            "@\"api router\""
        );
        assert_eq!(
            format_tag_mention(r"C:\Users\Admin\Documents\api router\src\index.ts", &projects),
            "@\"api router/src/index.ts\""
        );
        assert_eq!(
            format_tag_mention("/srv/projects/cloud-api/app.ts", &projects),
            "@CloudApi/app.ts"
        );
        assert_eq!(
            format_tag_mention(r"C:\Users\Admin\report.pdf", &projects),
            "@report.pdf"
        );

        let mut buf = "Please review".to_string();
        insert_tag_mention(&mut buf, "@CloudApi/app.ts");
        insert_tag_mention(&mut buf, "@CloudApi/app.ts"); // deduped
        assert_eq!(buf, "Please review @CloudApi/app.ts ");

        let sample = "/plan Check @\"api router\" and @CloudApi/app.ts (not user@example.com)";
        let spans = highlight_composer_spans(sample);
        let tagged: Vec<&str> = spans
            .iter()
            .filter(|(_, _, k)| *k == ComposerTokenKind::TagMention)
            .map(|(s, e, _)| &sample[*s..*e])
            .collect();
        let cmds: Vec<&str> = spans
            .iter()
            .filter(|(_, _, k)| *k == ComposerTokenKind::SlashCommand)
            .map(|(s, e, _)| &sample[*s..*e])
            .collect();
        assert_eq!(tagged, vec!["@\"api router\"", "@CloudApi/app.ts"]);
        assert_eq!(cmds, vec!["/plan"]);
    }
}
