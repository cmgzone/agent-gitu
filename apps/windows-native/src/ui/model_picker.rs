use crate::models::{ModelOption, ModelProviderInfo, ModelsCatalogResponse};
use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, with_alpha, ACCENT_COBALT, ACCENT_WHITE_BTN,
    ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_INPUT, BORDER_HAIRLINE, BORDER_STRONG,
    BORDER_SUBTLE, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::app_logos::AppLogoCache;
use crate::ui::icons::{
    paint_check, paint_chevron_up, paint_close, paint_refresh, paint_search, paint_shield_check,
    paint_star,
};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Pos2, Rect, Sense,
    Stroke, StrokeKind, TextEdit,
};
use std::collections::HashSet;

/// Persistent UI state for the 3-pane Model Picker popover (shared between Coding & Cowork).
#[derive(Debug, Clone, Default)]
pub struct ModelPickerState {
    /// `None` = ★ All / Favorites view; `Some(provider_id)` = filtered to a single provider rail tab.
    pub provider_tab: Option<String>,
    /// Starred model keys formatted as `"{provider_id}::{model_id}"`.
    pub favorites: HashSet<String>,
    /// True on the frame the picker opens so the search input grabs focus once.
    pub focus_search: bool,
}

impl ModelPickerState {
    pub fn favorite_key(provider_id: &str, model_id: &str) -> String {
        format!("{provider_id}::{model_id}")
    }

    pub fn toggle_favorite(&mut self, provider_id: &str, model_id: &str) {
        let key = Self::favorite_key(provider_id, model_id);
        if !self.favorites.remove(&key) {
            self.favorites.insert(key);
        }
    }
}

/// Optional mode switcher configuration shown in the right inspector column & footer.
pub struct ModelPickerModeConfig<'a> {
    pub section_title: &'a str,
    pub current_id: &'a str,
    /// `(id, label, footer_label)`
    pub options: &'a [(&'a str, &'a str, &'a str)],
}

/// Output actions returned by `show_model_picker_popover`.
#[derive(Debug, Default)]
pub struct ModelPickerAction {
    pub select_model: Option<(String, String)>,
    pub select_effort: Option<String>,
    pub select_mode: Option<String>,
    pub refresh_models: bool,
    pub open_providers_settings: bool,
    pub close: bool,
}

struct ModelRowItem<'a> {
    provider: &'a ModelProviderInfo,
    model: &'a ModelOption,
    is_fav: bool,
}

fn collect_visible_models<'a>(
    connected: &'a [&'a ModelProviderInfo],
    provider_tab: Option<&str>,
    query: &str,
    favorites: &HashSet<String>,
) -> Vec<ModelRowItem<'a>> {
    // Search applies ONLY when a specific provider is selected in the left rail.
    let q = if provider_tab.is_some() {
        query.trim().to_ascii_lowercase()
    } else {
        String::new()
    };
    let mut rows = Vec::new();
    for prov in connected {
        if let Some(tab_id) = provider_tab {
            if prov.id != tab_id {
                continue;
            }
        }
        for m in &prov.models {
            let matches = q.is_empty()
                || m.id.to_ascii_lowercase().contains(&q)
                || m.display_label().to_ascii_lowercase().contains(&q)
                || m.resolved_brand_id(&prov.id).contains(&q);
            if matches {
                let is_fav = favorites.contains(&ModelPickerState::favorite_key(&prov.id, &m.id));
                rows.push(ModelRowItem {
                    provider: prov,
                    model: m,
                    is_fav,
                });
            }
        }
    }
    // In ★ All / Favorites view (no single provider locked), float starred favorites to the top
    // while preserving natural order within each group.
    if provider_tab.is_none() && !favorites.is_empty() {
        rows.sort_by_key(|item| !item.is_fav);
    }
    rows
}

fn ctrl_digit_pressed(ctx: &egui::Context) -> Option<usize> {
    ctx.input(|i| {
        if !(i.modifiers.ctrl || i.modifiers.command) || i.modifiers.alt {
            return None;
        }
        const KEYS: [Key; 9] = [
            Key::Num1,
            Key::Num2,
            Key::Num3,
            Key::Num4,
            Key::Num5,
            Key::Num6,
            Key::Num7,
            Key::Num8,
            Key::Num9,
        ];
        for (idx, k) in KEYS.iter().enumerate() {
            if i.key_pressed(*k) {
                return Some(idx);
            }
        }
        None
    })
}

fn clip_chars(s: &str, max_chars: usize) -> String {
    if max_chars == 0 {
        return String::new();
    }
    if s.chars().count() > max_chars {
        format!(
            "{}…",
            s.chars()
                .take(max_chars.saturating_sub(1))
                .collect::<String>()
        )
    } else {
        s.to_string()
    }
}

/// Computes a clamped top-left position for the 3-pane model picker so it stays
/// completely inside the viewport whether anchored above or below the composer.
pub fn clamp_picker_position(
    screen: Rect,
    trigger_rect: Rect,
    anchor: Pos2,
    pivot: Align2,
    picker_size: egui::Vec2,
) -> Pos2 {
    let margin = 12.0;
    let raw_x = if trigger_rect != Rect::NOTHING {
        trigger_rect.center().x - picker_size.x * 0.45
    } else {
        anchor.x
    };
    let raw_y = if pivot == Align2::LEFT_TOP {
        anchor.y
    } else {
        anchor.y - picker_size.y
    };
    let max_x = (screen.max.x - picker_size.x - margin).max(screen.min.x + margin);
    let max_y = (screen.max.y - picker_size.y - margin).max(screen.min.y + margin);
    pos2(
        raw_x.clamp(screen.min.x + margin, max_x),
        raw_y.clamp(screen.min.y + margin, max_y),
    )
}

#[allow(clippy::too_many_arguments)]
pub fn show_model_picker_popover(
    ctx: &egui::Context,
    id_salt: &str,
    trigger_rect: Rect,
    anchor: Pos2,
    pivot: Align2,
    models: Option<&ModelsCatalogResponse>,
    current_provider: Option<&str>,
    current_model: Option<&str>,
    current_effort: &str,
    mode_config: Option<&ModelPickerModeConfig<'_>>,
    search_text: &mut String,
    picker_state: &mut ModelPickerState,
    app_logos: &mut AppLogoCache,
    fetch_logo_urls: &mut Vec<String>,
    show_refresh: bool,
) -> ModelPickerAction {
    let mut act = ModelPickerAction::default();
    if ctx.input(|i| i.key_pressed(Key::Escape)) {
        act.close = true;
        return act;
    }

    let screen = ctx.screen_rect();
    let total_w = (screen.width() - 32.0).clamp(420.0, 524.0);
    let rail_w = 44.0_f32;
    let right_w = 166.0_f32;
    let mid_w = (total_w - rail_w - right_w).max(200.0);
    let body_h = 316.0_f32;
    let footer_h = 34.0_f32;
    let total_h = body_h + footer_h;

    let fixed_pos = clamp_picker_position(
        screen,
        trigger_rect,
        anchor,
        pivot,
        vec2(total_w, total_h),
    );

    let connected: Vec<&ModelProviderInfo> = models
        .map(|cat| cat.providers.iter().filter(|p| p.is_connected()).collect())
        .unwrap_or_default();

    // Clear stale provider tab if that provider disconnected.
    if let Some(tab) = picker_state.provider_tab.as_deref() {
        if !connected.iter().any(|p| p.id == tab) {
            picker_state.provider_tab = None;
        }
    }

    // When the picker opens with no provider locked yet, default to the currently
    // active provider (or first connected provider) so typing immediately searches
    // inside that selected provider.
    if picker_state.focus_search && picker_state.provider_tab.is_none() && !connected.is_empty() {
        let initial = current_provider
            .filter(|cp| connected.iter().any(|p| p.id == *cp))
            .map(String::from)
            .or_else(|| connected.first().map(|p| p.id.clone()));
        picker_state.provider_tab = initial;
    }

    let selected_provider: Option<&ModelProviderInfo> = picker_state
        .provider_tab
        .as_deref()
        .and_then(|tab| connected.iter().find(|p| p.id == tab).copied());

    let visible_rows = collect_visible_models(
        &connected,
        picker_state.provider_tab.as_deref(),
        search_text,
        &picker_state.favorites,
    );

    // Handle Ctrl+1 .. Ctrl+9 instant model selection.
    if let Some(slot) = ctrl_digit_pressed(ctx) {
        if let Some(row) = visible_rows.get(slot) {
            act.select_model = Some((row.provider.id.clone(), row.model.id.clone()));
            act.close = true;
            return act;
        }
    }

    let active_model_label = current_model
        .filter(|s| !s.trim().is_empty())
        .map(String::from)
        .or_else(|| models.and_then(ModelsCatalogResponse::effective_model))
        .unwrap_or_else(|| "Model".into());

    let pop_resp = egui::Window::new(id_salt)
        .title_bar(false)
        .collapsible(false)
        .resizable(false)
        .order(egui::Order::Foreground)
        .fixed_pos(fixed_pos)
        .fixed_size(vec2(total_w, total_h))
        .frame(
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(12))
                .inner_margin(egui::Margin::ZERO)
                .shadow(egui::epaint::Shadow {
                    offset: [0, 14],
                    blur: 36,
                    spread: 0,
                    color: crate::theme::popover_shadow().color,
                }),
        )
        .show(ctx, |ui| {
            let full = ui.max_rect();
            let body_rect = Rect::from_min_size(full.min, vec2(total_w, body_h));
            let footer_rect =
                Rect::from_min_size(pos2(full.min.x, body_rect.max.y), vec2(total_w, footer_h));

            let rail_rect = Rect::from_min_size(body_rect.min, vec2(rail_w, body_h));
            let mid_rect =
                Rect::from_min_size(pos2(rail_rect.max.x, body_rect.min.y), vec2(mid_w, body_h));
            let right_rect =
                Rect::from_min_size(pos2(mid_rect.max.x, body_rect.min.y), vec2(right_w, body_h));

            // Crisp internal column & footer hairlines (matches the 3-pane screenshot structure).
            let divider_stroke = Stroke::new(1.0, BORDER_HAIRLINE());
            ui.painter().line_segment(
                [pos2(rail_rect.max.x, body_rect.min.y), pos2(rail_rect.max.x, body_rect.max.y)],
                divider_stroke,
            );
            ui.painter().line_segment(
                [pos2(mid_rect.max.x, body_rect.min.y), pos2(mid_rect.max.x, body_rect.max.y)],
                divider_stroke,
            );
            ui.painter().line_segment(
                [pos2(full.min.x, footer_rect.min.y), pos2(full.max.x, footer_rect.min.y)],
                divider_stroke,
            );

            // =================================================================
            // COLUMN 1: Left Provider Icon Rail (★ All/Favorites + Providers)
            // =================================================================
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(rail_rect), |ui| {
                ui.set_clip_rect(rail_rect);
                ui.vertical_centered(|ui| {
                    ui.add_space(6.0);
                    let star_active = picker_state.provider_tab.is_none();
                    let (sr, sresp) = ui.allocate_exact_size(vec2(34.0, 32.0), Sense::click());
                    if star_active {
                        ui.painter().rect_filled(sr, CornerRadius::same(7), BG_ELEVATED());
                        ui.painter().rect_filled(
                            Rect::from_min_max(
                                pos2(rail_rect.max.x - 2.5, sr.min.y + 6.0),
                                pos2(rail_rect.max.x - 0.5, sr.max.y - 6.0),
                            ),
                            CornerRadius::same(1),
                            ACCENT_COBALT(),
                        );
                    } else if sresp.hovered() {
                        ui.painter().rect_filled(sr, CornerRadius::same(7), crate::theme::hover_tint());
                    }
                    if sresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_star(
                        ui.painter(),
                        sr.center(),
                        14.0,
                        if star_active { TEXT_PRIMARY() } else { TEXT_MUTED() },
                        star_active,
                    );
                    if sresp.on_hover_text("Favorites & all connected models").clicked() {
                        picker_state.provider_tab = None;
                        search_text.clear();
                    }

                    ui.add_space(4.0);
                    let (hr, _) = ui.allocate_exact_size(vec2(24.0, 1.0), Sense::hover());
                    ui.painter().rect_filled(hr, CornerRadius::ZERO, BORDER_HAIRLINE());
                    ui.add_space(4.0);

                    egui::ScrollArea::vertical()
                        .id_salt((id_salt, "provider_rail"))
                        .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysHidden)
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            ui.vertical_centered(|ui| {
                                for prov in &connected {
                                    let active = picker_state.provider_tab.as_deref() == Some(prov.id.as_str());
                                    let (pr, presp) = ui.allocate_exact_size(vec2(34.0, 32.0), Sense::click());
                                    if active {
                                        ui.painter().rect_filled(pr, CornerRadius::same(7), BG_ELEVATED());
                                        ui.painter().rect_filled(
                                            Rect::from_min_max(
                                                pos2(rail_rect.max.x - 2.5, pr.min.y + 6.0),
                                                pos2(rail_rect.max.x - 0.5, pr.max.y - 6.0),
                                            ),
                                            CornerRadius::same(1),
                                            ACCENT_COBALT(),
                                        );
                                    } else if presp.hovered() {
                                        ui.painter().rect_filled(pr, CornerRadius::same(7), crate::theme::hover_tint());
                                    }
                                    if presp.hovered() {
                                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                    }
                                    let icon_r = Rect::from_center_size(pr.center(), vec2(18.0, 18.0));
                                    let p_brand = prov.resolved_brand_id();
                                    let p_icon = prov.resolved_icon_url();
                                    app_logos.paint_model_brand_icon(
                                        ui.painter(),
                                        icon_r,
                                        &p_brand,
                                        &p_icon,
                                        fetch_logo_urls,
                                    );
                                    let tip = format!("{} ({} models)", prov.label, prov.models.len());
                                    if presp.on_hover_text(tip).clicked() {
                                        picker_state.provider_tab = Some(prov.id.clone());
                                    }
                                    ui.add_space(2.0);
                                }
                            });
                        });
                });
            });

            // =================================================================
            // COLUMN 2: Middle Search Bar + Scrollable Model List + Ctrl+1..9
            // =================================================================
            let header_h = 38.0_f32;
            let mid_header_rect = Rect::from_min_size(mid_rect.min, vec2(mid_w, header_h));
            let mid_list_rect = Rect::from_min_max(
                pos2(mid_rect.min.x, mid_header_rect.max.y),
                mid_rect.max,
            );
            ui.painter().line_segment(
                [
                    pos2(mid_rect.min.x, mid_header_rect.max.y),
                    pos2(mid_rect.max.x, mid_header_rect.max.y),
                ],
                divider_stroke,
            );

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(mid_header_rect.shrink2(vec2(10.0, 6.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    let (icon_r, _) = ui.allocate_exact_size(vec2(14.0, 14.0), Sense::hover());
                    paint_search(ui.painter(), icon_r.center(), 11.0, TEXT_FAINT());
                    let search_id = Id::new((id_salt, "model_search_input"));
                    if let Some(prov) = selected_provider {
                        let hint = format!("Search {}…", clip_chars(&prov.label, 18));
                        let resp = ui.add(
                            TextEdit::singleline(search_text)
                                .id(search_id)
                                .hint_text(egui::RichText::new(hint).color(TEXT_FAINT()))
                                .frame(false)
                                .desired_width((ui.available_width() - 18.0).max(80.0)),
                        );
                        if picker_state.focus_search {
                            resp.request_focus();
                            picker_state.focus_search = false;
                        }
                        if !search_text.is_empty() {
                            let (clr, clresp) = ui.allocate_exact_size(vec2(16.0, 16.0), Sense::click());
                            if clresp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            paint_close(ui.painter(), clr.center(), 8.0, TEXT_MUTED());
                            if clresp.clicked() {
                                search_text.clear();
                            }
                        }
                    } else {
                        picker_state.focus_search = false;
                        ui.label(
                            egui::RichText::new("Select a provider to search…")
                                .font(regular_font(12.0))
                                .color(TEXT_FAINT()),
                        );
                    }
                });
            });

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(mid_list_rect.shrink2(vec2(6.0, 6.0))), |ui| {
                ui.set_clip_rect(mid_list_rect);
                egui::ScrollArea::vertical()
                    .id_salt((id_salt, "models_scroll"))
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        if models.is_none() {
                            ui.add_space(14.0);
                            ui.label(
                                egui::RichText::new("Connect to a server to load models.")
                                    .font(regular_font(11.5))
                                    .color(TEXT_MUTED()),
                            );
                        } else if connected.is_empty() {
                            ui.add_space(8.0);
                            ui.label(
                                egui::RichText::new(
                                    "No model providers connected yet. Configure an API key or sign in under Settings → Providers.",
                                )
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                            );
                            ui.add_space(10.0);
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Configure Providers")
                                            .font(bold_font(11.5))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(7))
                                    .min_size(vec2(ui.available_width(), 28.0)),
                                )
                                .clicked()
                            {
                                act.open_providers_settings = true;
                                act.close = true;
                            }
                        } else if visible_rows.is_empty() {
                            ui.add_space(14.0);
                            ui.label(
                                egui::RichText::new(if search_text.trim().is_empty() {
                                    "No models loaded for this provider yet."
                                } else {
                                    "No models match your search."
                                })
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                            );
                        } else {
                            let cap = if search_text.trim().is_empty() { 80 } else { 120 };
                            let mut toggle_fav: Option<(String, String)> = None;
                            for (idx, item) in visible_rows.iter().take(cap).enumerate() {
                                let is_cur = current_model == Some(item.model.id.as_str())
                                    && current_provider
                                        .map(|cp| cp.is_empty() || cp == item.provider.id)
                                        .unwrap_or(true);
                                let row_w = ui.available_width().max(120.0);
                                let (rr, _) = ui.allocate_exact_size(vec2(row_w, 30.0), Sense::empty());
                                let row_hovered = ui.rect_contains_pointer(rr);

                                // Right-side shortcut pill (`Ctrl+1`..`Ctrl+9`) + star toggle hitbox.
                                let has_shortcut = idx < 9;
                                let pill_w = if has_shortcut { 38.0 } else { 0.0 };
                                let star_r = Rect::from_center_size(
                                    pos2(rr.max.x - pill_w - if has_shortcut { 14.0 } else { 12.0 }, rr.center().y),
                                    vec2(18.0, 20.0),
                                );
                                let click_r = Rect::from_min_max(rr.min, pos2(star_r.min.x - 2.0, rr.max.y));
                                let rresp = ui.interact(
                                    click_r,
                                    Id::new((id_salt, "m_row", &item.provider.id, &item.model.id)),
                                    Sense::click(),
                                );
                                let fav_resp = ui.interact(
                                    star_r,
                                    Id::new((id_salt, "m_fav", &item.provider.id, &item.model.id)),
                                    Sense::click(),
                                );

                                if is_cur {
                                    ui.painter().rect_filled(rr, CornerRadius::same(7), BG_ELEVATED());
                                    ui.painter().rect_stroke(
                                        rr,
                                        CornerRadius::same(7),
                                        Stroke::new(1.0, BORDER_HAIRLINE()),
                                        StrokeKind::Inside,
                                    );
                                } else if row_hovered {
                                    ui.painter().rect_filled(rr, CornerRadius::same(7), crate::theme::hover_tint());
                                }
                                if rresp.hovered() || fav_resp.hovered() {
                                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                }

                                // Brand icon
                                let m_icon_r = Rect::from_center_size(pos2(rr.min.x + 14.0, rr.center().y), vec2(15.0, 15.0));
                                let m_brand = item.model.resolved_brand_id(&item.provider.id);
                                let m_icon = item.model.resolved_icon_url(&item.provider.id);
                                app_logos.paint_model_brand_icon(
                                    ui.painter(),
                                    m_icon_r,
                                    &m_brand,
                                    &m_icon,
                                    fetch_logo_urls,
                                );

                                // Model display name + subtle provider name right beside it (like T3 Code).
                                let text_start_x = rr.min.x + 28.0;
                                let text_avail_w = (star_r.min.x - text_start_x - 4.0).max(40.0);
                                let disp = item.model.display_label();
                                let show_prov = picker_state.provider_tab.is_none();
                                let prov_short = clip_chars(&item.provider.label, 12);
                                let max_name_chars = if show_prov {
                                    ((text_avail_w * 0.64) / 6.3).max(8.0) as usize
                                } else {
                                    (text_avail_w / 6.3).max(10.0) as usize
                                };
                                let clipped_name = clip_chars(&disp, max_name_chars);
                                let name_font = if is_cur { medium_font(11.8) } else { regular_font(11.8) };
                                let name_galley = ui.painter().layout_no_wrap(
                                    clipped_name,
                                    name_font,
                                    if is_cur || row_hovered { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                                );
                                let name_w = name_galley.size().x;
                                ui.painter().galley(
                                    pos2(text_start_x, rr.center().y - name_galley.size().y * 0.5),
                                    name_galley,
                                    TEXT_PRIMARY(),
                                );

                                if show_prov {
                                    let prov_x = text_start_x + name_w + 6.0;
                                    let rem_w = star_r.min.x - prov_x - 4.0;
                                    if rem_w >= 26.0 {
                                        let max_pc = (rem_w / 5.7).max(4.0) as usize;
                                        let p_clip = clip_chars(&prov_short, max_pc);
                                        ui.painter().text(
                                            pos2(prov_x, rr.center().y),
                                            Align2::LEFT_CENTER,
                                            p_clip,
                                            regular_font(10.4),
                                            TEXT_FAINT(),
                                        );
                                    }
                                }

                                // Favorite star (shown when starred or hovered)
                                if item.is_fav || row_hovered {
                                    paint_star(
                                        ui.painter(),
                                        star_r.center(),
                                        11.0,
                                        if item.is_fav {
                                            ACCENT_COBALT()
                                        } else if fav_resp.hovered() {
                                            TEXT_PRIMARY()
                                        } else {
                                            TEXT_FAINT()
                                        },
                                        item.is_fav,
                                    );
                                } else if is_cur && !has_shortcut {
                                    paint_check(ui.painter(), star_r.center(), 10.0, ACCENT_COBALT());
                                }

                                // Keyboard shortcut badge (`Ctrl+1` .. `Ctrl+9`)
                                if has_shortcut {
                                    let badge_r = Rect::from_min_size(
                                        pos2(rr.max.x - pill_w - 4.0, rr.center().y - 9.0),
                                        vec2(pill_w, 18.0),
                                    );
                                    ui.painter().rect_filled(badge_r, CornerRadius::same(4), BG_INPUT());
                                    ui.painter().rect_stroke(
                                        badge_r,
                                        CornerRadius::same(4),
                                        Stroke::new(1.0, BORDER_HAIRLINE()),
                                        StrokeKind::Inside,
                                    );
                                    ui.painter().text(
                                        badge_r.center(),
                                        Align2::CENTER_CENTER,
                                        format!("Ctrl+{}", idx + 1),
                                        mono_font(9.2),
                                        if is_cur { TEXT_PRIMARY() } else { TEXT_MUTED() },
                                    );
                                }

                                if fav_resp
                                    .on_hover_text(if item.is_fav { "Remove from favorites" } else { "Pin to favorites" })
                                    .clicked()
                                {
                                    toggle_fav = Some((item.provider.id.clone(), item.model.id.clone()));
                                } else if rresp
                                    .on_hover_text(format!("{} ({})", item.model.id, item.provider.label))
                                    .clicked()
                                {
                                    act.select_model = Some((item.provider.id.clone(), item.model.id.clone()));
                                    act.close = true;
                                }
                                ui.add_space(1.5);
                            }
                            if let Some((pid, mid)) = toggle_fav {
                                picker_state.toggle_favorite(&pid, &mid);
                            }
                            if visible_rows.len() > cap {
                                ui.add_space(4.0);
                                ui.label(
                                    egui::RichText::new(format!(
                                        "+{} more — type above to search",
                                        visible_rows.len() - cap
                                    ))
                                    .font(regular_font(10.0))
                                    .color(TEXT_FAINT()),
                                );
                            }
                        }
                    });
            });

            // =================================================================
            // COLUMN 3: Right Reasoning & Agent Mode Inspector Pane
            // =================================================================
            let right_header_rect = Rect::from_min_size(right_rect.min, vec2(right_w, header_h));
            let right_body_rect = Rect::from_min_max(
                pos2(right_rect.min.x, right_header_rect.max.y),
                right_rect.max,
            );
            ui.painter().line_segment(
                [
                    pos2(right_rect.min.x, right_header_rect.max.y),
                    pos2(right_rect.max.x, right_header_rect.max.y),
                ],
                divider_stroke,
            );

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_header_rect.shrink2(vec2(10.0, 6.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    ui.label(egui::RichText::new("Reasoning").font(medium_font(11.5)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let short_model = clip_chars(&active_model_label, 12);
                        ui.label(
                            egui::RichText::new(short_model)
                                .font(regular_font(10.5))
                                .color(TEXT_FAINT()),
                        )
                        .on_hover_text(&active_model_label);
                    });
                });
            });

            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(right_body_rect.shrink2(vec2(10.0, 10.0))), |ui| {
                ui.set_clip_rect(right_body_rect);
                ui.label(egui::RichText::new("Reasoning").font(regular_font(10.5)).color(TEXT_MUTED()));
                ui.add_space(4.0);
                for eff in ["Low", "Medium", "High", "Max"] {
                    let sel = current_effort.eq_ignore_ascii_case(eff);
                    let (er, eresp) = ui.allocate_exact_size(vec2(ui.available_width(), 24.0), Sense::click());
                    if sel {
                        ui.painter().rect_filled(er, CornerRadius::same(6), BG_ELEVATED());
                        ui.painter().rect_stroke(
                            er,
                            CornerRadius::same(6),
                            Stroke::new(1.0, BORDER_HAIRLINE()),
                            StrokeKind::Inside,
                        );
                    } else if eresp.hovered() {
                        ui.painter().rect_filled(er, CornerRadius::same(6), crate::theme::hover_tint());
                    }
                    if eresp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().text(
                        pos2(er.min.x + 8.0, er.center().y),
                        Align2::LEFT_CENTER,
                        eff.to_ascii_lowercase(),
                        if sel { medium_font(11.5) } else { regular_font(11.5) },
                        if sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                    );
                    if sel {
                        paint_check(ui.painter(), pos2(er.max.x - 12.0, er.center().y), 9.5, ACCENT_COBALT());
                    }
                    if eresp.clicked() {
                        act.select_effort = Some(eff.to_string());
                    }
                    ui.add_space(2.0);
                }

                if let Some(mc) = mode_config {
                    ui.add_space(12.0);
                    ui.label(egui::RichText::new(mc.section_title).font(regular_font(10.5)).color(TEXT_MUTED()));
                    ui.add_space(4.0);
                    for &(opt_id, opt_label, _) in mc.options {
                        let sel = mc.current_id.eq_ignore_ascii_case(opt_id);
                        let (mr, mresp) = ui.allocate_exact_size(vec2(ui.available_width(), 24.0), Sense::click());
                        if sel {
                            ui.painter().rect_filled(mr, CornerRadius::same(6), BG_ELEVATED());
                            ui.painter().rect_stroke(
                                mr,
                                CornerRadius::same(6),
                                Stroke::new(1.0, BORDER_HAIRLINE()),
                                StrokeKind::Inside,
                            );
                        } else if mresp.hovered() {
                            ui.painter().rect_filled(mr, CornerRadius::same(6), crate::theme::hover_tint());
                        }
                        if mresp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        ui.painter().text(
                            pos2(mr.min.x + 8.0, mr.center().y),
                            Align2::LEFT_CENTER,
                            opt_label,
                            if sel { medium_font(11.5) } else { regular_font(11.5) },
                            if sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                        );
                        if sel {
                            paint_check(ui.painter(), pos2(mr.max.x - 12.0, mr.center().y), 9.5, ACCENT_COBALT());
                        }
                        if mresp.clicked() {
                            act.select_mode = Some(opt_id.to_string());
                        }
                        ui.add_space(2.0);
                    }
                }
            });

            // =================================================================
            // FOOTER BAR: Refresh / Providers on left, Mode / Effort on right
            // =================================================================
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(footer_rect.shrink2(vec2(10.0, 4.0))), |ui| {
                ui.horizontal_centered(|ui| {
                    if show_refresh {
                        let (rr, rresp) = ui.allocate_exact_size(vec2(64.0, 22.0), Sense::click());
                        if rresp.hovered() {
                            ui.painter().rect_filled(rr, CornerRadius::same(6), BG_ELEVATED());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        let rc = if rresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
                        paint_refresh(ui.painter(), pos2(rr.min.x + 10.0, rr.center().y), 10.0, rc);
                        ui.painter().text(
                            pos2(rr.min.x + 21.0, rr.center().y),
                            Align2::LEFT_CENTER,
                            "Refresh",
                            regular_font(10.8),
                            rc,
                        );
                        if rresp.on_hover_text("Reload models from server").clicked() {
                            act.refresh_models = true;
                        }
                    }

                    let (pr, presp) = ui.allocate_exact_size(vec2(72.0, 22.0), Sense::click());
                    if presp.hovered() {
                        ui.painter().rect_filled(pr, CornerRadius::same(6), BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().text(
                        pr.center(),
                        Align2::CENTER_CENTER,
                        "Providers…",
                        regular_font(10.8),
                        if presp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
                    );
                    if presp.on_hover_text("Open Providers & Models settings").clicked() {
                        act.open_providers_settings = true;
                        act.close = true;
                    }

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if let Some(mc) = mode_config {
                            let cur_footer = mc
                                .options
                                .iter()
                                .find(|(id, _, _)| id.eq_ignore_ascii_case(mc.current_id))
                                .map(|(_, _, fl)| *fl)
                                .unwrap_or("Agent mode");
                            let mw = (cur_footer.chars().count() as f32 * 6.0 + 38.0).clamp(84.0, 148.0);
                            let (mr, mresp) = ui.allocate_exact_size(vec2(mw, 22.0), Sense::click());
                            if mresp.hovered() {
                                ui.painter().rect_filled(mr, CornerRadius::same(6), BG_ELEVATED());
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            let col = if mresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
                            paint_shield_check(ui.painter(), pos2(mr.min.x + 11.0, mr.center().y), 11.0, col);
                            ui.painter().text(
                                pos2(mr.min.x + 22.0, mr.center().y),
                                Align2::LEFT_CENTER,
                                cur_footer,
                                regular_font(10.8),
                                col,
                            );
                            paint_chevron_up(ui.painter(), pos2(mr.max.x - 9.0, mr.center().y), 7.0, col);
                            if mresp.on_hover_text("Click to cycle mode").clicked() && !mc.options.is_empty() {
                                let cur_idx = mc
                                    .options
                                    .iter()
                                    .position(|(id, _, _)| id.eq_ignore_ascii_case(mc.current_id))
                                    .unwrap_or(0);
                                let next = mc.options[(cur_idx + 1) % mc.options.len()].0;
                                act.select_mode = Some(next.to_string());
                            }
                        } else {
                            let count = visible_rows.len();
                            ui.label(
                                egui::RichText::new(format!("{count} model{}", if count == 1 { "" } else { "s" }))
                                    .font(regular_font(10.5))
                                    .color(TEXT_FAINT()),
                            );
                        }
                    });
                });
            });
        });

    if !act.close {
        if let Some(inner) = pop_resp {
            if ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer() {
                let ptr = ctx.input(|i| i.pointer.press_origin());
                let on_trigger = ptr.is_some_and(|p| trigger_rect.contains(p));
                if !on_trigger {
                    act.close = true;
                }
            }
        }
    }

    // Subtle visual highlight on focused search field using BORDER_STRONG (keep import used).
    let _ = (with_alpha(Color32::WHITE, 0), BORDER_STRONG());

    act
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_provider(id: &str, label: &str, model_ids: &[&str]) -> ModelProviderInfo {
        ModelProviderInfo {
            id: id.into(),
            label: label.into(),
            has_key: true,
            available: true,
            models: model_ids
                .iter()
                .map(|m| ModelOption {
                    id: (*m).into(),
                    label: Some((*m).into()),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        }
    }

    #[test]
    fn filters_by_provider_tab_search_and_floats_favorites_first() {
        let p1 = sample_provider("openai", "OpenAI", &["gpt-5.2", "gpt-5.3-codex"]);
        let p2 = sample_provider("openrouter", "OpenRouter", &["aion-3.5", "auto-router"]);
        let connected = vec![&p1, &p2];
        let mut state = ModelPickerState::default();
        state.toggle_favorite("openrouter", "auto-router");

        // All view floats favorite to slot 0 (Ctrl+1)
        let all = collect_visible_models(&connected, None, "", &state.favorites);
        assert_eq!(all.len(), 4);
        assert_eq!(all[0].model.id, "auto-router");
        assert!(all[0].is_fav);

        // Provider tab filters cleanly to OpenAI only
        let oai = collect_visible_models(&connected, Some("openai"), "", &state.favorites);
        assert_eq!(oai.len(), 2);
        assert!(oai.iter().all(|r| r.provider.id == "openai"));

        // Search applies ONLY when a specific provider tab is selected
        let search_or = collect_visible_models(&connected, Some("openrouter"), "aion", &state.favorites);
        assert_eq!(search_or.len(), 1);
        assert_eq!(search_or[0].model.id, "aion-3.5");

        let search_wrong_prov = collect_visible_models(&connected, Some("openai"), "aion", &state.favorites);
        assert!(search_wrong_prov.is_empty());

        // With no provider selected (★ tab), search does not cross-search providers
        let search_all_ignored = collect_visible_models(&connected, None, "aion", &state.favorites);
        assert_eq!(search_all_ignored.len(), 4);
    }

    #[test]
    fn clamps_picker_inside_small_viewport() {
        let screen = Rect::from_min_max(pos2(0.0, 0.0), pos2(800.0, 600.0));
        let trigger = Rect::from_min_size(pos2(720.0, 560.0), vec2(120.0, 24.0));
        let pos = clamp_picker_position(screen, trigger, pos2(720.0, 552.0), Align2::LEFT_BOTTOM, vec2(524.0, 350.0));
        assert!(pos.x >= 12.0 && pos.x + 524.0 <= 788.0, "x out of bounds: {}", pos.x);
        assert!(pos.y >= 12.0 && pos.y + 350.0 <= 588.0, "y out of bounds: {}", pos.y);
    }
}
