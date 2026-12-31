use crate::theme::{
    bold_font, is_light_mode, medium_font, mono_font, regular_font, with_alpha, ACCENT_AMBER,
    ACCENT_COBALT, ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_RAIL, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, COWORK_ACTIVE,
    COWORK_SIDEBAR, RAIL_WIDTH, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::RailTab;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Key, Pos2, Rect, Sense,
    Stroke, StrokeKind,
};

const TAP_ANIM_DURATION_SECS: f64 = 0.28;

#[derive(Debug, Default)]
pub struct RailAction {
    pub selected_tab: Option<RailTab>,
    pub open_widgets: bool,
    pub open_add_widget: bool,
    pub open_workspace_switcher: bool,
    pub open_help: bool,
    pub toggle_theme: bool,
    pub open_setup_wizard: bool,
    pub toggle_pikfly: bool,
    pub request_logout: bool,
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

/// Damped spring scale curve for a tactile icon tap (quick dip -> crisp pop -> settle at 1.0).
pub fn tap_bounce_scale(elapsed_secs: f64) -> f32 {
    if elapsed_secs < 0.0 || elapsed_secs >= TAP_ANIM_DURATION_SECS {
        return 1.0;
    }
    let t = (elapsed_secs / TAP_ANIM_DURATION_SECS) as f32;
    let damp = (-5.5 * t).exp();
    // Negative first lobe (press squish) followed by gentle positive pop.
    let wave = (t * std::f32::consts::TAU * 1.15 - 0.55).sin();
    (1.0 + 0.14 * damp * wave).clamp(0.86, 1.14)
}

/// Linear interpolation between two sRGB colors for silky hover/active transitions.
pub fn lerp_color(a: Color32, b: Color32, t: f32) -> Color32 {
    let t = t.clamp(0.0, 1.0);
    let mix = |x: u8, y: u8| -> u8 { (x as f32 + (y as f32 - x as f32) * t).round().clamp(0.0, 255.0) as u8 };
    Color32::from_rgba_unmultiplied(
        mix(a.r(), b.r()),
        mix(a.g(), b.g()),
        mix(a.b(), b.b()),
        mix(a.a(), b.a()),
    )
}

fn read_tap_bounce(ctx: &egui::Context, id: Id, clicked: bool) -> (f32, f32) {
    let now = ctx.input(|i| i.time);
    let stamp_id = id.with("tap_ts");
    if clicked {
        ctx.data_mut(|d| d.insert_temp(stamp_id, now));
    }
    let last_click: Option<f64> = ctx.data(|d| d.get_temp(stamp_id));
    if let Some(ts) = last_click {
        let elapsed = now - ts;
        if (0.0..TAP_ANIM_DURATION_SECS).contains(&elapsed) {
            ctx.request_repaint();
            let progress = (elapsed / TAP_ANIM_DURATION_SECS) as f32;
            return (tap_bounce_scale(elapsed), 1.0 - progress);
        }
    }
    (1.0, 0.0)
}

fn animate_rail_icon_state(
    ctx: &egui::Context,
    id: Id,
    selected: bool,
    hovered: bool,
    pressed: bool,
    clicked: bool,
) -> (f32, f32, f32, f32, f32) {
    let hover_t = ctx.animate_value_with_time(id.with("hov"), if hovered { 1.0 } else { 0.0 }, 0.14);
    let active_t = ctx.animate_value_with_time(id.with("act"), if selected { 1.0 } else { 0.0 }, 0.18);
    let press_t = ctx.animate_value_with_time(id.with("prs"), if pressed { 1.0 } else { 0.0 }, 0.08);
    let (tap_scale, tap_pulse) = read_tap_bounce(ctx, id, clicked);
    let scale = (1.0 + 0.08 * hover_t + 0.05 * active_t - 0.11 * press_t) * tap_scale;
    let dy = -1.25 * hover_t - 0.45 * active_t + 0.85 * press_t;
    (hover_t, active_t, scale, dy, tap_pulse)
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
    pikfly_enabled: bool,
    coding_busy: bool,
    time: f64,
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
        .frame(egui::Frame::NONE.fill(if is_light_mode() { BG_RAIL() } else { COWORK_SIDEBAR() }))
        .show(ctx, |ui| {
            let full = ui.max_rect();
            let cx = full.center().x;

            // Main nav icons — 36x36 rounded-md (12px), with smooth gliding active pill + micro-animations.
            let top_items: &[(RailTab, &str, &str)] = &[
                (RailTab::Chat, "bot", "AI Agents"),
                (RailTab::Code, "code", "Coding Agent"),
                (RailTab::Calendar, "calendar", "Schedule"),
                (RailTab::Mail, "mail", "Mail"),
                (RailTab::Agents, "grid", "Agents & Skills"),
                (RailTab::Workflows, "workflow", "Workflows"),
                (RailTab::Channels, "chat", "Shared Inbox"),
            ];

            let top_start_y = full.min.y + 24.0;
            let row_step = 42.0;

            // Gliding active-tab background pill & left accent indicator.
            let active_top_idx = top_items.iter().position(|(t, _, _)| *t == active_tab);
            let target_pill_y = active_top_idx
                .map(|idx| top_start_y + idx as f32 * row_step)
                .unwrap_or(top_start_y);
            let pill_y = ctx.animate_value_with_time(Id::new("rail_active_pill_y"), target_pill_y, 0.18);
            let pill_alpha = ctx.animate_value_with_time(
                Id::new("rail_active_pill_alpha"),
                if active_top_idx.is_some() { 1.0 } else { 0.0 },
                0.15,
            );
            if pill_alpha > 0.02 {
                let pill_r = Rect::from_center_size(pos2(cx, pill_y), vec2(36.0, 36.0));
                let a = (pill_alpha * 255.0).round() as u8;
                ui.painter().rect_filled(pill_r, CornerRadius::same(12), with_alpha(COWORK_ACTIVE(), a));
                ui.painter().rect_stroke(
                    pill_r,
                    CornerRadius::same(12),
                    Stroke::new(1.0, with_alpha(BORDER_SUBTLE(), a)),
                    StrokeKind::Inside,
                );
                let ind_h = 16.0 * pill_alpha;
                let ind_r = Rect::from_center_size(pos2(full.min.x + 2.0, pill_y), vec2(3.0, ind_h));
                ui.painter().rect_filled(ind_r, CornerRadius::same(2), with_alpha(ACCENT_WHITE_BTN(), a));
            }

            let mut y = top_start_y;
            for (tab, icon, tip) in top_items {
                let selected = active_tab == *tab;
                let r = Rect::from_center_size(pos2(cx, y), vec2(36.0, 36.0));
                let id = Id::new(("rail_tab", *icon));
                let resp = ui.interact(r, id, Sense::click()).on_hover_text(*tip);
                let clicked = resp.clicked();
                let (hover_t, active_t, scale, dy, tap_pulse) = animate_rail_icon_state(
                    ctx,
                    id,
                    selected,
                    resp.hovered(),
                    resp.is_pointer_button_down_on(),
                    clicked,
                );

                // Smooth hover plate when not covered by the gliding active pill.
                let hover_plate_a = ((hover_t * (1.0 - active_t)) * 255.0).round() as u8;
                if hover_plate_a > 2 {
                    let hr = Rect::from_center_size(r.center(), vec2(36.0, 36.0) * (0.94 + 0.06 * hover_t));
                    ui.painter().rect_filled(hr, CornerRadius::same(12), with_alpha(BG_CARD(), hover_plate_a));
                }
                if tap_pulse > 0.04 {
                    let ring_r = 14.0 + (1.0 - tap_pulse) * 6.0;
                    let ring_a = (tap_pulse * 95.0).round() as u8;
                    ui.painter().circle_stroke(
                        r.center(),
                        ring_r,
                        Stroke::new(1.2, with_alpha(ACCENT_WHITE_BTN(), ring_a)),
                    );
                }
                if resp.hovered() {
                    ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                }

                let base_col = lerp_color(TEXT_MUTED(), TEXT_PRIMARY(), hover_t);
                let mut col = lerp_color(base_col, ACCENT_WHITE_BTN(), active_t);

                // When Coding Agent is actively building in the background (e.g. spawned by Cowork),
                // animate a brushed-silver shimmer halo & live silver pulse dot on the `< >` rail icon.
                if *tab == RailTab::Code && coding_busy {
                    let wave = ((time * 2.6).sin() as f32) * 0.5 + 0.5;
                    let silver_base = if is_light_mode() {
                        Color32::from_rgb(0x64, 0x74, 0x8B)
                    } else {
                        Color32::from_rgb(0xC2, 0xCB, 0xD8)
                    };
                    let silver_peak = if is_light_mode() {
                        Color32::from_rgb(0x0F, 0x17, 0x2A)
                    } else {
                        Color32::from_rgb(0xFA, 0xFC, 0xFF)
                    };
                    let shimmer_col = lerp_color(silver_base, silver_peak, wave);
                    ui.painter().rect_stroke(
                        r,
                        CornerRadius::same(12),
                        Stroke::new(1.3, with_alpha(shimmer_col, (75.0 + wave * 135.0) as u8)),
                        StrokeKind::Inside,
                    );
                    let dot_c = pos2(r.max.x - 5.5, r.min.y + 5.5);
                    ui.painter().circle_filled(dot_c, 4.5, with_alpha(shimmer_col, (40.0 + wave * 70.0) as u8));
                    ui.painter().circle_filled(dot_c, 2.5, shimmer_col);
                    col = lerp_color(col, shimmer_col, 0.72);
                    ui.ctx().request_repaint();
                }

                paint_rail_icon(ui.painter(), pos2(r.center().x, r.center().y + dy), icon, col, scale, 0.0);

                if clicked {
                    *more_open = false;
                    *account_open = false;
                    action.selected_tab = Some(*tab);
                }
                y += row_step;
            }

            // Functional More (...) popover trigger (Add Widget, Library, Usage, Cloud & Plans, Help, Switch).
            let more_r = Rect::from_center_size(pos2(cx, y), vec2(36.0, 36.0));
            more_anchor = pos2(full.max.x + 6.0, more_r.min.y - 4.0);
            let more_active = *more_open
                || matches!(
                    active_tab,
                    RailTab::Files | RailTab::Activity | RailTab::Cloud | RailTab::Offers
                );
            let more_id = Id::new("rail_more");
            let more_resp = ui
                .interact(more_r, more_id, Sense::click())
                .on_hover_text("More (Add Widget, Library, Usage, Cloud, Help)");
            let more_clicked = more_resp.clicked();
            let (m_hov, m_act, m_scale, m_dy, _) = animate_rail_icon_state(
                ctx,
                more_id,
                more_active,
                more_resp.hovered(),
                more_resp.is_pointer_button_down_on(),
                more_clicked,
            );
            if m_act > 0.02 {
                let a = (m_act * 255.0).round() as u8;
                ui.painter().rect_filled(more_r, CornerRadius::same(12), with_alpha(BG_ELEVATED(), a));
                ui.painter().rect_stroke(more_r, CornerRadius::same(12), Stroke::new(1.0, with_alpha(BORDER_SUBTLE(), a)), StrokeKind::Inside);
            }
            let m_hov_a = ((m_hov * (1.0 - m_act)) * 255.0).round() as u8;
            if m_hov_a > 2 {
                ui.painter().rect_filled(more_r, CornerRadius::same(12), with_alpha(BG_CARD(), m_hov_a));
            }
            if more_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            let more_col = lerp_color(TEXT_MUTED(), TEXT_PRIMARY(), m_hov.max(m_act));
            // Subtle dot spread animation when hovered or open.
            paint_rail_icon(
                ui.painter(),
                pos2(more_r.center().x, more_r.center().y + m_dy),
                "more",
                more_col,
                m_scale,
                (m_hov * 0.5 + m_act).min(1.0),
            );
            if more_clicked {
                *more_open = !*more_open;
                *account_open = false;
            }

            // Bottom stack matching Pikpam design spec: Amber circular avatar, Settings, Theme toggle, Amber-ring + Cobalt dot + mono credits.
            let mut by = full.max.y - 24.0;

            let av_r = Rect::from_center_size(pos2(cx, by), vec2(28.0, 28.0));
            account_anchor = pos2(full.max.x + 6.0, by - 165.0);
            let av_id = Id::new("rail_account");
            let av_resp = ui.interact(av_r, av_id, Sense::click()).on_hover_text("Account profile");
            let av_clicked = av_resp.clicked();
            let (av_hov, av_act, av_scale, av_dy, _) = animate_rail_icon_state(
                ctx,
                av_id,
                *account_open,
                av_resp.hovered(),
                av_resp.is_pointer_button_down_on(),
                av_clicked,
            );
            let av_center = pos2(av_r.center().x, av_r.center().y + av_dy * 0.6);
            ui.painter().circle_filled(av_center, 13.5 * av_scale.clamp(0.9, 1.1), ACCENT_AMBER());
            ui.painter().text(av_center, Align2::CENTER_CENTER, user_initial, bold_font(12.0), ACCENT_WHITE_BTN_TEXT());
            let ring_a = (av_hov.max(av_act) * 230.0).round() as u8;
            if ring_a > 4 {
                ui.painter().circle_stroke(av_center, 15.0, Stroke::new(1.3, with_alpha(TEXT_PRIMARY(), ring_a)));
            }
            if av_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if av_clicked {
                *account_open = !*account_open;
                *more_open = false;
            }
            by -= 38.0;

            // Settings gear (32x32 rounded-md) with smooth rotation on hover/selection/click.
            let set_r = Rect::from_center_size(pos2(cx, by), vec2(32.0, 32.0));
            let set_id = Id::new("rail_settings");
            let set_sel = active_tab == RailTab::Settings;
            let set_resp = ui.interact(set_r, set_id, Sense::click()).on_hover_text("Settings");
            let set_clicked = set_resp.clicked();
            let (s_hov, s_act, s_scale, s_dy, s_tap) = animate_rail_icon_state(
                ctx,
                set_id,
                set_sel,
                set_resp.hovered(),
                set_resp.is_pointer_button_down_on(),
                set_clicked,
            );
            if s_act > 0.02 {
                let a = (s_act * 255.0).round() as u8;
                ui.painter().rect_filled(set_r, CornerRadius::same(10), with_alpha(BG_ELEVATED(), a));
                ui.painter().rect_stroke(set_r, CornerRadius::same(10), Stroke::new(1.0, with_alpha(BORDER_SUBTLE(), a)), StrokeKind::Inside);
            }
            let s_hov_a = ((s_hov * (1.0 - s_act)) * 255.0).round() as u8;
            if s_hov_a > 2 {
                ui.painter().rect_filled(set_r, CornerRadius::same(10), with_alpha(BG_CARD(), s_hov_a));
            }
            if set_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            let gear_angle = s_hov * 0.55 + s_act * 0.65 + (1.0 - s_tap) * if s_tap > 0.0 { 1.05 } else { 0.0 };
            let set_col = lerp_color(TEXT_MUTED(), TEXT_PRIMARY(), s_hov.max(s_act));
            paint_rail_icon(
                ui.painter(),
                pos2(set_r.center().x, set_r.center().y + s_dy),
                "gear",
                set_col,
                s_scale,
                gear_angle,
            );
            if set_clicked {
                *more_open = false;
                *account_open = false;
                action.selected_tab = Some(RailTab::Settings);
            }
            by -= 36.0;

            // Quick Light/Dark theme toggle (32x32 rounded-md) with tap bounce + lift.
            let is_light = crate::theme::is_light_mode();
            let theme_r = Rect::from_center_size(pos2(cx, by), vec2(32.0, 32.0));
            let theme_tip = if is_light { "Switch to Dark Mode" } else { "Switch to Light Mode" };
            let theme_id = Id::new("rail_theme_toggle");
            let theme_resp = ui.interact(theme_r, theme_id, Sense::click()).on_hover_text(theme_tip);
            let theme_clicked = theme_resp.clicked();
            let (t_hov, _, t_scale, t_dy, _) = animate_rail_icon_state(
                ctx,
                theme_id,
                false,
                theme_resp.hovered(),
                theme_resp.is_pointer_button_down_on(),
                theme_clicked,
            );
            let t_hov_a = (t_hov * 255.0).round() as u8;
            if t_hov_a > 2 {
                ui.painter().rect_filled(theme_r, CornerRadius::same(10), with_alpha(BG_CARD(), t_hov_a));
            }
            if theme_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            let theme_col = lerp_color(TEXT_MUTED(), TEXT_PRIMARY(), t_hov);
            let theme_center = pos2(theme_r.center().x, theme_r.center().y + t_dy);
            if is_light {
                crate::ui::icons::paint_moon(ui.painter(), theme_center, 14.5 * t_scale, theme_col);
            } else {
                crate::ui::icons::paint_sun(ui.painter(), theme_center, 14.5 * t_scale, theme_col);
            }
            if theme_clicked {
                action.toggle_theme = true;
            }
            by -= 36.0;

            // Compact mono credits label beneath the amber-cobalt status ring.
            let compact = format_credits_compact(credits_display);
            let cred_r = Rect::from_center_size(pos2(cx, by), vec2(44.0, 18.0));
            let cloud_sel = active_tab == RailTab::Cloud;
            let cred_id = Id::new("rail_credits");
            let cred_resp = ui
                .interact(cred_r, cred_id, Sense::click())
                .on_hover_text(format!("Pikpam Credits: {credits_display} · Cloud & Plans"));
            let cred_clicked = cred_resp.clicked();
            let (c_hov, c_act, _, _, _) = animate_rail_icon_state(
                ctx,
                cred_id,
                cloud_sel,
                cred_resp.hovered(),
                cred_resp.is_pointer_button_down_on(),
                cred_clicked,
            );
            if c_act > 0.02 {
                ui.painter().rect_filled(cred_r, CornerRadius::same(6), with_alpha(BG_ELEVATED(), (c_act * 255.0).round() as u8));
            }
            if cred_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            ui.painter().text(
                cred_r.center(),
                Align2::CENTER_CENTER,
                &compact,
                mono_font(11.0),
                lerp_color(TEXT_MUTED(), TEXT_PRIMARY(), c_hov.max(c_act)),
            );
            if cred_clicked {
                *more_open = false;
                *account_open = false;
                action.selected_tab = Some(RailTab::Cloud);
            }
            by -= 22.0;

            // Amber-bordered ring with cobalt center dot (and live usage arc overlay when ratio > 0).
            let ring_c = pos2(cx, by);
            let ring_id = Id::new("rail_usage");
            let ring_resp = ui
                .interact(Rect::from_center_size(ring_c, vec2(26.0, 26.0)), ring_id, Sense::click())
                .on_hover_text(usage_tooltip);
            let ring_clicked = ring_resp.clicked();
            let (_, _, r_scale, r_dy, _) = animate_rail_icon_state(
                ctx,
                ring_id,
                active_tab == RailTab::Activity,
                ring_resp.hovered(),
                ring_resp.is_pointer_button_down_on(),
                ring_clicked,
            );
            let anim_ring_c = pos2(ring_c.x, ring_c.y + r_dy * 0.6);
            let ring_r = 10.5 * r_scale;
            ui.painter().circle_stroke(anim_ring_c, ring_r, Stroke::new(2.0, ACCENT_AMBER()));
            let ratio = usage_ratio.clamp(0.0, 1.0);
            if ratio > 0.001 {
                paint_arc(
                    ui.painter(),
                    anim_ring_c,
                    ring_r,
                    -std::f32::consts::FRAC_PI_2,
                    ratio * std::f32::consts::TAU,
                    Stroke::new(2.2, ACCENT_COBALT()),
                );
            }
            ui.painter().circle_filled(anim_ring_c, 3.0 * r_scale, ACCENT_COBALT());
            if ring_resp.hovered() {
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            if ring_clicked {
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
                ui.set_width(214.0);
                if menu_row(
                    ui,
                    if pikfly_enabled { "Pikfly · ON" } else { "Pikfly · OFF" },
                    if pikfly_enabled {
                        "Voice & screen companion active"
                    } else {
                        "Turn on floating voice & screen agent"
                    },
                    pikfly_enabled,
                ) {
                    action.toggle_pikfly = true;
                    close_now = true;
                }
                if menu_row(ui, "Widgets", "Open & interact with created widgets", false) {
                    action.open_widgets = true;
                    close_now = true;
                }
                if menu_row(ui, "Add Widget", "Pin a new live card to a chat", false) {
                    action.open_add_widget = true;
                    close_now = true;
                }
                for (tab, label, sub) in [
                    (RailTab::Files, "Library", "Media, files & assets by agent"),
                    (RailTab::Activity, "Usage", "Credits & token spend"),
                    (RailTab::Cloud, "Cloud & Plans", "VPS instances & top up"),
                    (RailTab::Offers, "Offers & Rewards", "Claim cards, credits & bonus codes"),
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
                ui.add_space(4.0);
                let (dr, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                ui.painter().rect_filled(dr, CornerRadius::ZERO, BORDER_HAIRLINE());
                ui.add_space(4.0);
                if menu_row_danger(ui, "Log out", "Sign out from this laptop") {
                    action.request_logout = true;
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

fn menu_row_danger(ui: &mut egui::Ui, title: &str, subtitle: &str) -> bool {
    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
    if resp.hovered() {
        ui.painter().rect_filled(r, CornerRadius::same(7), with_alpha(ACCENT_RED(), 26));
        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
    }
    ui.painter().text(pos2(r.min.x + 10.0, r.min.y + 12.5), Align2::LEFT_CENTER, title, medium_font(12.0), ACCENT_RED());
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

fn paint_rail_icon(painter: &egui::Painter, c: Pos2, kind: &str, col: Color32, scale: f32, phase: f32) {
    let k = scale.clamp(0.84, 1.18);
    let s = Stroke::new((1.45 * k.sqrt()).clamp(1.25, 1.7), col);
    match kind {
        "bot" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.0 * k), vec2(15.0 * k, 11.5 * k));
            painter.rect_stroke(r, CornerRadius::same((4.0 * k).round() as u8), s, StrokeKind::Inside);
            painter.circle_filled(pos2(c.x - 3.2 * k, c.y + 1.0 * k), 1.35 * k, col);
            painter.circle_filled(pos2(c.x + 3.2 * k, c.y + 1.0 * k), 1.35 * k, col);
            painter.line_segment([pos2(c.x, r.min.y), pos2(c.x, r.min.y - 3.0 * k)], s);
        }
        "code" => {
            crate::ui::icons::paint_code_brackets(painter, c, 15.0 * k, col);
        }
        "calendar" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.0 * k), vec2(14.5 * k, 12.5 * k));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(r.min.x, r.min.y + 4.0 * k), pos2(r.max.x, r.min.y + 4.0 * k)], s);
            painter.line_segment([pos2(c.x - 3.6 * k, r.min.y - 2.2 * k), pos2(c.x - 3.6 * k, r.min.y + 1.2 * k)], s);
            painter.line_segment([pos2(c.x + 3.6 * k, r.min.y - 2.2 * k), pos2(c.x + 3.6 * k, r.min.y + 1.2 * k)], s);
            for dx in [-3.4_f32, 0.0, 3.4] {
                painter.circle_filled(pos2(c.x + dx * k, r.min.y + 7.6 * k), 1.0 * k, col);
            }
        }
        "grid" => {
            for dx in [-4.2_f32, 4.2] {
                for dy in [-4.2_f32, 4.2] {
                    let sq = Rect::from_center_size(pos2(c.x + dx * k, c.y + dy * k), vec2(5.8 * k, 5.8 * k));
                    painter.rect_stroke(sq, CornerRadius::same(2), s, StrokeKind::Inside);
                }
            }
        }
        "workflow" => {
            let p1 = pos2(c.x - 5.5 * k, c.y - 3.8 * k);
            let p2 = pos2(c.x + 5.5 * k, c.y - 3.8 * k);
            let p3 = pos2(c.x - 5.5 * k, c.y + 3.8 * k);
            let p4 = pos2(c.x + 5.5 * k, c.y + 3.8 * k);
            painter.line_segment([p1, p2], s);
            painter.line_segment([p3, p4], s);
            painter.line_segment([pos2(c.x - 1.0 * k, c.y - 3.8 * k), pos2(c.x + 1.0 * k, c.y + 3.8 * k)], s);
            painter.circle_filled(p1, 1.9 * k, col);
            painter.circle_filled(p4, 1.9 * k, col);
        }
        "chat" => {
            let r = Rect::from_center_size(pos2(c.x, c.y - 1.0 * k), vec2(14.5 * k, 11.5 * k));
            painter.rect_stroke(r, CornerRadius::same(4), s, StrokeKind::Inside);
            painter.line_segment([pos2(c.x - 3.8 * k, c.y - 2.0 * k), pos2(c.x + 3.8 * k, c.y - 2.0 * k)], s);
            painter.line_segment([pos2(c.x - 3.8 * k, c.y + 1.4 * k), pos2(c.x + 1.5 * k, c.y + 1.4 * k)], s);
        }
        "pulse" => {
            let pts = [
                pos2(c.x - 7.5 * k, c.y),
                pos2(c.x - 3.8 * k, c.y),
                pos2(c.x - 1.6 * k, c.y - 5.5 * k),
                pos2(c.x + 1.6 * k, c.y + 5.5 * k),
                pos2(c.x + 3.8 * k, c.y),
                pos2(c.x + 7.5 * k, c.y),
            ];
            for w in pts.windows(2) {
                painter.line_segment([w[0], w[1]], s);
            }
        }
        "folder" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 1.5 * k), vec2(15.0 * k, 10.5 * k));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(r.min.x + 1.0 * k, r.min.y - 2.0 * k), pos2(r.min.x + 6.0 * k, r.min.y - 2.0 * k)], s);
        }
        "mail" => {
            let r = Rect::from_center_size(c, vec2(15.5 * k, 11.0 * k));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([r.left_top() + vec2(1.0 * k, 1.0 * k), pos2(c.x, c.y + 1.5 * k)], s);
            painter.line_segment([r.right_top() + vec2(-1.0 * k, 1.0 * k), pos2(c.x, c.y + 1.5 * k)], s);
        }
        "more" => {
            let spread = 4.5 * k + phase * 1.1;
            for (idx, dx) in [-spread, 0.0, spread].into_iter().enumerate() {
                let lift = if idx == 1 { -phase * 1.0 } else { 0.0 };
                painter.circle_filled(pos2(c.x + dx, c.y + lift), (1.5 + phase * 0.25) * k, col);
            }
        }
        "store" => {
            let r = Rect::from_center_size(pos2(c.x, c.y + 2.0 * k), vec2(13.5 * k, 9.5 * k));
            painter.rect_stroke(r, CornerRadius::same(2), s, StrokeKind::Inside);
            painter.line_segment([pos2(c.x - 7.5 * k, c.y - 2.8 * k), pos2(c.x + 7.5 * k, c.y - 2.8 * k)], s);
            painter.line_segment([pos2(c.x - 5.5 * k, c.y - 6.4 * k), pos2(c.x + 5.5 * k, c.y - 6.4 * k)], s);
        }
        "help" => {
            painter.circle_stroke(c, 7.5 * k, s);
            painter.text(pos2(c.x, c.y + 0.5), Align2::CENTER_CENTER, "?", bold_font(10.5 * k), col);
        }
        "gear" => {
            painter.circle_stroke(c, 5.8 * k, s);
            painter.circle_stroke(c, 2.3 * k, s);
            for i in 0..6 {
                let a = (i as f32 / 6.0) * std::f32::consts::TAU + phase;
                painter.line_segment(
                    [
                        pos2(c.x + a.cos() * 5.6 * k, c.y + a.sin() * 5.6 * k),
                        pos2(c.x + a.cos() * 8.0 * k, c.y + a.sin() * 8.0 * k),
                    ],
                    Stroke::new(1.7 * k.sqrt(), col),
                );
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rail_tap_bounce_animates_and_settles_cleanly() {
        assert_eq!(tap_bounce_scale(-0.1), 1.0);
        let early = tap_bounce_scale(0.01);
        let peak = tap_bounce_scale(0.09);
        assert!(early < 1.0, "expected initial press squish < 1.0, got {early}");
        assert!(peak > 1.0, "expected rebound pop > 1.0, got {peak}");
        assert!((0.86..=1.14).contains(&early));
        assert!((0.86..=1.14).contains(&peak));
        assert_eq!(tap_bounce_scale(TAP_ANIM_DURATION_SECS + 0.01), 1.0);
    }

    #[test]
    fn rail_color_lerp_interpolates_bounds() {
        let a = Color32::from_rgb(10, 20, 30);
        let b = Color32::from_rgb(110, 120, 130);
        assert_eq!(lerp_color(a, b, 0.0), a);
        assert_eq!(lerp_color(a, b, 1.0), b);
        assert_eq!(lerp_color(a, b, 0.5), Color32::from_rgb(60, 70, 80));
    }
}
