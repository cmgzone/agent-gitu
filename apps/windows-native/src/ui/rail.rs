use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, ACCENT_AMBER, ACCENT_COBALT, ACCENT_GREEN,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_HOVER, BG_RAIL,
    BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, RAIL_WIDTH, TEXT_FAINT, TEXT_MUTED,
    TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::mascots::paint_pikpam_logo;
use crate::ui::RailTab;
use eframe::egui::{self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Pos2, Rect, Sense, Stroke, StrokeKind};

#[derive(Debug, Default)]
pub struct RailAction {
    pub selected_tab: Option<RailTab>,
    pub open_workspace_switcher: bool,
    pub open_help: bool,
    pub toggle_theme: bool,
    pub open_setup_wizard: bool,
}

pub fn format_credits_compact(raw: &str) -> String {
    if let Ok(val) = raw.trim().parse::<f64>() {
        if val >= 1000.0 {
            return format!("{:.1}k", val / 1000.0);
        }
        return format!("{}", val.round() as i64);
    }
    raw.to_string()
}

#[allow(clippy::too_many_arguments)]
pub fn show_rail(
    ctx: &egui::Context,
    active_tab: RailTab,
    usage_ratio: f32,
    usage_tooltip: &str,
    credits_display: &str,
    user_initial: &str,
    account_name: &str,
    account_email: &str,
    server_url: &str,
    connected: bool,
    more_open: &mut bool,
    account_open: &mut bool,
) -> RailAction {
    let mut action = RailAction::default();
    let mut more_anchor = pos2(RAIL_WIDTH + 6.0, 290.0);
    let mut account_anchor = pos2(RAIL_WIDTH + 6.0, 620.0);

    egui::SidePanel::left("pikpam_left_rail")
        .exact_width(RAIL_WIDTH)
        .resizable(false)
        .show_separator_line(false)
        .frame(egui::Frame::NONE.fill(BG_RAIL()))
        .show(ctx, |ui| {
            let full = ui.max_rect();
            let cx = full.center().x;

            // Top Pikpam logo badge (28x28 rounded-md on seamless #111113 rail).
            let logo_rect = Rect::from_center_size(pos2(cx, full.min.y + 22.0), vec2(28.0, 28.0));
            paint_pikpam_logo(ui.painter(), logo_rect);
            let logo_resp = ui.interact(logo_rect.expand(4.0), Id::new("rail_logo"), Sense::click()).on_hover_text("Switch workspace");
            if logo_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if logo_resp.clicked() {
                action.open_workspace_switcher = true;
            }

            // Main nav icons — 36x36 rounded-md (12px), active = #242428 fill + #27272A border + #F4F4F5 icon.
            let top_items: &[(RailTab, &str, &str)] = &[
                (RailTab::Chat, "bot", "AI Agents"),
                (RailTab::Code, "code", "Coding Agent"),
                (RailTab::Calendar, "calendar", "Schedule"),
                (RailTab::Mail, "mail", "Mail"),
                (RailTab::Agents, "grid", "Agents & Skills"),
                (RailTab::Workflows, "workflow", "Workflows"),
                (RailTab::Channels, "chat", "Shared Inbox"),
            ];

            let mut y = full.min.y + 66.0;
            for (tab, icon, tip) in top_items {
                let selected = active_tab == *tab;
                let r = Rect::from_center_size(pos2(cx, y), vec2(36.0, 36.0));
                let resp = ui.interact(r, Id::new(("rail_tab", *icon)), Sense::click()).on_hover_text(*tip);
                if selected {
                    ui.painter().rect_filled(r, CornerRadius::same(12), BG_ELEVATED());
                    ui.painter().rect_stroke(r, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                } else if resp.hovered() {
                    ui.painter().rect_filled(r, CornerRadius::same(12), BG_CARD());
                }
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }
                let col = if selected {
                    ACCENT_WHITE_BTN()
                } else if resp.hovered() {
                    TEXT_PRIMARY()
                } else {
                    TEXT_MUTED()
                };
                paint_rail_icon(ui.painter(), r.center(), icon, col);
                if resp.clicked() {
                    *more_open = false;
                    *account_open = false;
                    action.selected_tab = Some(*tab);
                }
                y += 42.0;
            }

            // Functional More (...) popover trigger (Files, Usage & Activity, Cloud & Plans, Help, Switch).
            let more_r = Rect::from_center_size(pos2(cx, y), vec2(36.0, 36.0));
            more_anchor = pos2(full.max.x + 6.0, more_r.min.y - 4.0);
            let more_active = *more_open || matches!(active_tab, RailTab::Files | RailTab::Activity | RailTab::Cloud);
            let more_resp = ui.interact(more_r, Id::new("rail_more"), Sense::click()).on_hover_text("More (Files, Usage, Cloud, Help)");
            if more_active {
                ui.painter().rect_filled(more_r, CornerRadius::same(12), BG_ELEVATED());
                ui.painter().rect_stroke(more_r, CornerRadius::same(12), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
            } else if more_resp.hovered() {
                ui.painter().rect_filled(more_r, CornerRadius::same(12), BG_CARD());
            }
            if more_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_rail_icon(ui.painter(), more_r.center(), "more", if more_active || more_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if more_resp.clicked() {
                *more_open = !*more_open;
                *account_open = false;
            }

            // Bottom stack matching Pikpam design spec: Amber circular avatar, Settings, Theme toggle, Amber-ring + Cobalt dot + mono credits.
            let mut by = full.max.y - 24.0;

            let av_r = Rect::from_center_size(pos2(cx, by), vec2(28.0, 28.0));
            account_anchor = pos2(full.max.x + 6.0, by - 165.0);
            ui.painter().circle_filled(av_r.center(), 14.0, ACCENT_AMBER());
            ui.painter().text(av_r.center(), Align2::CENTER_CENTER, user_initial, bold_font(12.0), ACCENT_WHITE_BTN_TEXT());
            let av_resp = ui.interact(av_r, Id::new("rail_account"), Sense::click()).on_hover_text("Account profile");
            if av_resp.hovered() {
                ui.painter().circle_stroke(av_r.center(), 14.5, Stroke::new(1.2, TEXT_PRIMARY()));
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if av_resp.clicked() {
                *account_open = !*account_open;
                *more_open = false;
            }
            by -= 38.0;

            // Settings gear (32x32 rounded-md).
            let set_r = Rect::from_center_size(pos2(cx, by), vec2(32.0, 32.0));
            let set_resp = ui.interact(set_r, Id::new("rail_settings"), Sense::click()).on_hover_text("Settings");
            if active_tab == RailTab::Settings {
                ui.painter().rect_filled(set_r, CornerRadius::same(10), BG_ELEVATED());
                ui.painter().rect_stroke(set_r, CornerRadius::same(10), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
            } else if set_resp.hovered() {
                ui.painter().rect_filled(set_r, CornerRadius::same(10), BG_CARD());
            }
            if set_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_rail_icon(ui.painter(), set_r.center(), "gear", if active_tab == RailTab::Settings || set_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if set_resp.clicked() {
                *more_open = false;
                *account_open = false;
                action.selected_tab = Some(RailTab::Settings);
            }
            by -= 36.0;

            // Quick Light/Dark theme toggle (32x32 rounded-md).
            let is_light = crate::theme::is_light_mode();
            let theme_r = Rect::from_center_size(pos2(cx, by), vec2(32.0, 32.0));
            let theme_tip = if is_light { "Switch to Dark Mode" } else { "Switch to Light Mode" };
            let theme_resp = ui.interact(theme_r, Id::new("rail_theme_toggle"), Sense::click()).on_hover_text(theme_tip);
            if theme_resp.hovered() {
                ui.painter().rect_filled(theme_r, CornerRadius::same(10), BG_CARD());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            let theme_col = if theme_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() };
            if is_light {
                crate::ui::icons::paint_moon(ui.painter(), theme_r.center(), 14.5, theme_col);
            } else {
                crate::ui::icons::paint_sun(ui.painter(), theme_r.center(), 14.5, theme_col);
            }
            if theme_resp.clicked() {
                action.toggle_theme = true;
            }
            by -= 36.0;

            // Compact mono credits label beneath the amber-cobalt status ring.
            let compact = format_credits_compact(credits_display);
            let cred_r = Rect::from_center_size(pos2(cx, by), vec2(44.0, 18.0));
            let cloud_sel = active_tab == RailTab::Cloud;
            if cloud_sel {
                ui.painter().rect_filled(cred_r, CornerRadius::same(6), BG_ELEVATED());
            }
            let cred_resp = ui.interact(cred_r, Id::new("rail_credits"), Sense::click()).on_hover_text(format!("Pikpam Credits: {credits_display} · Cloud & Plans"));
            if cred_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            ui.painter().text(
                cred_r.center(),
                Align2::CENTER_CENTER,
                &compact,
                mono_font(11.0),
                if cloud_sel || cred_resp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() },
            );
            if cred_resp.clicked() {
                *more_open = false;
                *account_open = false;
                action.selected_tab = Some(RailTab::Cloud);
            }
            by -= 22.0;

            // Amber-bordered ring with cobalt center dot (and live usage arc overlay when ratio > 0).
            let ring_c = pos2(cx, by);
            let ring_r = 10.5;
            ui.painter().circle_stroke(ring_c, ring_r, Stroke::new(2.0, ACCENT_AMBER()));
            let ratio = usage_ratio.clamp(0.0, 1.0);
            if ratio > 0.001 {
                paint_arc(ui.painter(), ring_c, ring_r, -std::f32::consts::FRAC_PI_2, ratio * std::f32::consts::TAU, Stroke::new(2.2, ACCENT_COBALT()));
            }
            ui.painter().circle_filled(ring_c, 3.0, ACCENT_COBALT());
            let ring_resp = ui.interact(Rect::from_center_size(ring_c, vec2(26.0, 26.0)), Id::new("rail_usage"), Sense::click()).on_hover_text(usage_tooltip);
            if ring_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if ring_resp.clicked() {
                *more_open = false;
                *account_open = false;
                action.selected_tab = Some(RailTab::Activity);
            }
        });

    // Floating More (...) menu popover
    if *more_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let resp = egui::Window::new("rail_more_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .fixed_pos(more_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(11))
                    .inner_margin(egui::Margin::same(8))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 10],
                        blur: 28,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(196.0);
                for (tab, label, sub) in [
                    (RailTab::Files, "Files & Explorer", "Browse project files"),
                    (RailTab::Activity, "Usage & Activity", "Credits, tokens & runs"),
                    (RailTab::Cloud, "Cloud & Plans", "VPS instances & top up"),
                ] {
                    if menu_row(ui, label, sub, active_tab == tab) {
                        action.selected_tab = Some(tab);
                        close_now = true;
                    }
                }
                ui.add_space(4.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(4.0);
                if menu_row(ui, "Switch Workspace", "Local or Cloud server", false) {
                    action.open_workspace_switcher = true;
                    close_now = true;
                }
                if menu_row(ui, "Help & Shortcuts", "Keyboard guide", false) {
                    action.open_help = true;
                    close_now = true;
                }
            });
        if close_now {
            *more_open = false;
        } else if let Some(inner) = resp {
            if ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer() {
                if let Some(p) = ctx.input(|i| i.pointer.press_origin()) {
                    if p.x > RAIL_WIDTH {
                        *more_open = false;
                    }
                }
            }
        }
    }

    // Floating Account popover
    if *account_open {
        let mut close_now = ctx.input(|i| i.key_pressed(Key::Escape));
        let resp = egui::Window::new("rail_account_popover")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .fixed_pos(account_anchor)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(11))
                    .inner_margin(egui::Margin::same(10))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 10],
                        blur: 28,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(220.0);
                ui.label(egui::RichText::new(account_name).font(bold_font(12.5)).color(TEXT_PRIMARY()));
                if !account_email.is_empty() {
                    ui.label(egui::RichText::new(account_email).font(regular_font(11.0)).color(TEXT_MUTED()));
                }
                ui.add_space(4.0);
                ui.horizontal(|ui| {
                    let (dr, _) = ui.allocate_exact_size(vec2(8.0, 12.0), Sense::hover());
                    ui.painter().circle_filled(dr.center(), 3.0, if connected { ACCENT_GREEN() } else { TEXT_FAINT() });
                    let short_url: String = server_url.chars().take(28).collect();
                    ui.label(egui::RichText::new(if short_url.is_empty() { "Offline" } else { &short_url }).font(regular_font(10.0)).color(TEXT_SECONDARY()));
                });
                ui.add_space(6.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(4.0);
                if menu_row(ui, "Cloud & Plans", &format!("Credits: {credits_display}"), active_tab == RailTab::Cloud) {
                    action.selected_tab = Some(RailTab::Cloud);
                    close_now = true;
                }
                if menu_row(ui, "Setup Wizard", "Choose agents, model & theme", false) {
                    action.open_setup_wizard = true;
                    close_now = true;
                }
                if menu_row(ui, "Settings", "Preferences & connections", active_tab == RailTab::Settings) {
                    action.selected_tab = Some(RailTab::Settings);
                    close_now = true;
                }
                if menu_row(ui, "Help & Shortcuts", "Keyboard reference", false) {
                    action.open_help = true;
                    close_now = true;
                }
                if menu_row(ui, "Switch Workspace", "Change server", false) {
                    action.open_workspace_switcher = true;
                    close_now = true;
                }
            });
        if close_now {
            *account_open = false;
        } else if let Some(inner) = resp {
            if ctx.input(|i| i.pointer.any_pressed()) && !inner.response.contains_pointer() {
                if let Some(p) = ctx.input(|i| i.pointer.press_origin()) {
                    if p.x > RAIL_WIDTH {
                        *account_open = false;
                    }
                }
            }
        }
    }

    action
}

fn menu_row(ui: &mut egui::Ui, title: &str, subtitle: &str, active: bool) -> bool {
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
    if active {
        ui.painter().rect_filled(r, CornerRadius::same(7), BG_ELEVATED());
    } else if resp.hovered() {
        ui.painter().rect_filled(r, CornerRadius::same(7), BG_HOVER());
    }
    if resp.hovered() {
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().text(pos2(r.min.x + 10.0, r.min.y + 12.5), Align2::LEFT_CENTER, title, if active { medium_font(12.0) } else { regular_font(12.0) }, TEXT_PRIMARY());
    ui.painter().text(pos2(r.min.x + 10.0, r.min.y + 26.0), Align2::LEFT_CENTER, subtitle, regular_font(10.0), TEXT_MUTED());
    resp.clicked()
}

fn paint_arc(painter: &egui::Painter, center: Pos2, radius: f32, start: f32, sweep: f32, stroke: Stroke) {
    let steps = 20;
    let pts: Vec<Pos2> = (0..=steps)
        .map(|i| {
            let t = start + (i as f32 / steps as f32) * sweep;
            pos2(center.x + t.cos() * radius, center.y + t.sin() * radius)
        })
        .collect();
    for w in pts.windows(2) {
        painter.line_segment([w[0], w[1]], stroke);
    }
}

fn paint_rail_icon(painter: &egui::Painter, c: Pos2, kind: &str, col: Color32) {
    let s = Stroke::new(1.45, col);
    match kind {
        "bot" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.0), vec2(15.0, 11.5));
            painter.rect_stroke(r, CornerRadius::same(4), s, StrokeKind::Inside);
            painter.circle_filled(pos2(c.x - 3.2, c.y + 1.0), 1.35, col);
            painter.circle_filled(pos2(c.x + 3.2, c.y + 1.0), 1.35, col);
            painter.line_segment([pos2(c.x, r.min.y), pos2(c.x, r.min.y - 3.0)], s);
        }
        "code" => {
            crate::ui::icons::paint_code_brackets(painter, c, 15.0, col);
        }
        "calendar" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.0), vec2(14.5, 12.5));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(r.min.x, r.min.y + 4.0), pos2(r.max.x, r.min.y + 4.0)], s);
            painter.line_segment([pos2(c.x - 3.6, r.min.y - 2.2), pos2(c.x - 3.6, r.min.y + 1.2)], s);
            painter.line_segment([pos2(c.x + 3.6, r.min.y - 2.2), pos2(c.x + 3.6, r.min.y + 1.2)], s);
            for dx in [-3.4_f32, 0.0, 3.4] {
                painter.circle_filled(pos2(c.x + dx, r.min.y + 7.6), 1.0, col);
            }
        }
        "grid" => {
            for dx in [-4.2_f32, 4.2] {
                for dy in [-4.2_f32, 4.2] {
                    let sq = Rect::from_center_size(pos2(c.x + dx, c.y + dy), vec2(5.8, 5.8));
                    painter.rect_stroke(sq, CornerRadius::same(2), s, StrokeKind::Inside);
                }
            }
        }
        "workflow" => {
            let p1 = pos2(c.x - 5.5, c.y - 3.8);
            let p2 = pos2(c.x + 5.5, c.y - 3.8);
            let p3 = pos2(c.x - 5.5, c.y + 3.8);
            let p4 = pos2(c.x + 5.5, c.y + 3.8);
            painter.line_segment([p1, p2], s);
            painter.line_segment([p3, p4], s);
            painter.line_segment([pos2(c.x - 1.0, c.y - 3.8), pos2(c.x + 1.0, c.y + 3.8)], s);
            painter.circle_filled(p1, 1.9, col);
            painter.circle_filled(p4, 1.9, col);
        }
        "chat" => {
            let r = Rect::from_center_size(pos2(c.x, c.y - 1.0), vec2(14.5, 11.5));
            painter.rect_stroke(r, CornerRadius::same(4), s, StrokeKind::Inside);
            painter.line_segment([pos2(c.x - 3.8, c.y - 2.0), pos2(c.x + 3.8, c.y - 2.0)], s);
            painter.line_segment([pos2(c.x - 3.8, c.y + 1.4), pos2(c.x + 1.5, c.y + 1.4)], s);
        }
        "pulse" => {
            let pts = [
                pos2(c.x - 7.5, c.y),
                pos2(c.x - 3.8, c.y),
                pos2(c.x - 1.6, c.y - 5.5),
                pos2(c.x + 1.6, c.y + 5.5),
                pos2(c.x + 3.8, c.y),
                pos2(c.x + 7.5, c.y),
            ];
            for w in pts.windows(2) {
                painter.line_segment([w[0], w[1]], s);
            }
        }
        "folder" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.5), vec2(15.0, 10.5));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(r.min.x + 1.0, r.min.y - 2.0), pos2(r.min.x + 6.0, r.min.y - 2.0)], s);
        }
        "mail" => {
            let r = Rect::from_center_size(c, vec2(15.5, 11.0));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([r.left_top() + vec2(1.0, 1.0), pos2(c.x, c.y + 1.5)], s);
            painter.line_segment([r.right_top() + vec2(-1.0, 1.0), pos2(c.x, c.y + 1.5)], s);
        }
        "more" => {
            for dx in [-4.5_f32, 0.0, 4.5] {
                painter.circle_filled(pos2(c.x + dx, c.y), 1.5, col);
            }
        }
        "store" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 2.0), vec2(13.5, 9.5));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(c.x - 7.5, c.y - 2.8), pos2(c.x + 7.5, c.y - 2.8)], s);
            painter.line_segment([pos2(c.x - 5.5, c.y - 6.4), pos2(c.x + 5.5, c.y - 6.4)], s);
        }
        "help" => {
            painter.circle_stroke(c, 7.5, s);
            painter.text(pos2(c.x, c.y + 0.5), Align2::CENTER_CENTER, "?", bold_font(10.5), col);
        }
        "gear" => {
            painter.circle_stroke(c, 5.8, s);
            painter.circle_stroke(c, 2.3, s);
            for i in 0..6 {
                let a = (i as f32 / 6.0) * std::f32::consts::TAU;
                painter.line_segment(
                    [pos2(c.x + a.cos() * 5.6, c.y + a.sin() * 5.6), pos2(c.x + a.cos() * 8.0, c.y + a.sin() * 8.0)],
                    Stroke::new(1.7, col),
                );
            }
        }
        _ => {}
    }
}
