use crate::models::{ScheduleItem, Teammate};
use crate::theme::{
    bold_font, medium_font, mono_font, regular_font, with_alpha, ACCENT_AMBER, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_APP, BG_CARD,
    BG_ELEVATED, BG_HOVER, BG_INPUT, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE,
    TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_arrow_left, paint_arrow_right, paint_close, paint_plus, paint_trash};
use crate::ui::mascots::paint_agent_avatar;
use crate::ui::AvatarExpression;
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Key, Pos2, Rect, Sense,
    Stroke, StrokeKind, TextEdit,
};
use chrono::{Datelike, TimeZone};
use std::time::{SystemTime, UNIX_EPOCH};

const WEEKDAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS: [&str; 12] = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September",
    "October", "November", "December",
];
const INTERVAL_PRESETS: [&str; 5] = ["15m", "30m", "1h", "4h", "1d"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum CalendarViewMode {
    #[default]
    Month,
    Week,
    List,
}

#[derive(Debug, Clone)]
pub struct CreateScheduleRequest {
    pub source: String,
    pub title: String,
    pub goal: String,
    pub recurrence: String,
    pub every: Option<String>,
    pub at_time: Option<String>,
    pub days_of_week: Option<Vec<i32>>,
    pub run_at: Option<String>,
    pub agent_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CalendarState {
    pub selected_date: (i32, u32, u32),
    pub visible_year: i32,
    pub visible_month: u32,
    pub view_mode: CalendarViewMode,
    pub source_filter: String, // "all" | "cowork" | "cron" | "followup"
    pub agent_filter: String,  // "all" or agent id
    pub create_open: bool,
    pub new_source: String,
    pub new_title: String,
    pub new_goal: String,
    pub new_agent_id: String,
    pub new_recurrence: String,
    pub new_date: String,
    pub new_time: String,
    pub new_days: Vec<i32>,
    pub new_every: String,
    pub form_error: Option<String>,
}

impl Default for CalendarState {
    fn default() -> Self {
        let today = today_ymd();
        Self {
            selected_date: today,
            visible_year: today.0,
            visible_month: today.1,
            view_mode: CalendarViewMode::Month,
            source_filter: "all".to_string(),
            agent_filter: "all".to_string(),
            create_open: false,
            new_source: "cowork".to_string(),
            new_title: String::new(),
            new_goal: String::new(),
            new_agent_id: String::new(),
            new_recurrence: "weekdays".to_string(),
            new_date: format_iso_date(today.0, today.1, today.2),
            new_time: "09:00".to_string(),
            new_days: vec![1, 3, 5],
            new_every: "1h".to_string(),
            form_error: None,
        }
    }
}

#[derive(Debug, Default)]
pub struct CalendarAction {
    pub refresh: bool,
    pub toggle_enabled: Option<(String, String, bool)>,
    pub run_now: Option<(String, String)>,
    pub delete: Option<(String, String)>,
    pub create_schedule: Option<CreateScheduleRequest>,
    pub jump_to_conversation: Option<String>,
}

// ---------------------------------------------------------------------------
// Pure-Rust Civil Date Math (Howard Hinnant algorithm)
// ---------------------------------------------------------------------------

pub fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = y as i64 - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let d = d as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe as i64 - 719468
}

pub fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = (y + if m <= 2 { 1 } else { 0 }) as i32;
    (y, m, d)
}

/// 0 = Sunday, 1 = Monday, ..., 6 = Saturday.
pub fn weekday_from_ymd(y: i32, m: u32, d: u32) -> i32 {
    let z = days_from_civil(y, m, d);
    ((z + 4).rem_euclid(7)) as i32
}

pub fn is_leap_year(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

pub fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(y) {
                29
            } else {
                28
            }
        }
        _ => 30,
    }
}

pub fn add_days(ymd: (i32, u32, u32), delta: i64) -> (i32, u32, u32) {
    civil_from_days(days_from_civil(ymd.0, ymd.1, ymd.2) + delta)
}

pub fn today_ymd() -> (i32, u32, u32) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    civil_from_days(secs.div_euclid(86_400))
}

pub fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn format_iso_date(y: i32, m: u32, d: u32) -> String {
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn parse_iso_date(raw: &str) -> Option<(i32, u32, u32)> {
    let s = raw.trim();
    if s.len() < 10 {
        return None;
    }
    let y: i32 = s[0..4].parse().ok()?;
    let m: u32 = s[5..7].parse().ok()?;
    let d: u32 = s[8..10].parse().ok()?;
    if !(1..=12).contains(&m) || d == 0 || d > days_in_month(y, m) {
        return None;
    }
    Some((y, m, d))
}

fn parse_iso_epoch_secs(raw: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(raw.trim())
        .ok()
        .map(|dt| dt.timestamp())
}

/// Parse a wall-clock time like "9:05" or "09:05" into (hour, minute).
pub fn parse_hhmm(raw: &str) -> Option<(u32, u32)> {
    let s = raw.trim();
    let (h, m) = s.split_once(':')?;
    if h.is_empty() || h.len() > 2 || m.len() != 2 {
        return None;
    }
    let hh: u32 = h.parse().ok()?;
    let mm: u32 = m.parse().ok()?;
    if hh > 23 || mm > 59 {
        return None;
    }
    Some((hh, mm))
}

pub fn format_at_time(hh: u32, mm: u32) -> String {
    format!("{hh:02}:{mm:02}")
}

/// Convert a local calendar date and wall-clock time into a UTC ISO-8601 timestamp.
/// The server stores one-time schedules as UTC instants, so local time must be shifted.
pub fn local_datetime_to_utc_iso(date: &str, time: &str) -> Option<String> {
    let (y, m, d) = parse_iso_date(date)?;
    let (hh, mm) = parse_hhmm(time)?;
    let naive = chrono::NaiveDate::from_ymd_opt(y, m, d)?.and_hms_opt(hh, mm, 0)?;
    let local = chrono::Local.from_local_datetime(&naive).earliest()?;
    Some(local.with_timezone(&chrono::Utc).to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
}

/// Parse a UTC ISO timestamp from the server into local wall-clock time.
fn parse_iso_local(raw: &str) -> Option<chrono::NaiveDateTime> {
    chrono::DateTime::parse_from_rfc3339(raw.trim())
        .ok()
        .map(|dt| dt.with_timezone(&chrono::Local).naive_local())
}

fn local_date_matches(dt: &chrono::NaiveDateTime, ymd: (i32, u32, u32)) -> bool {
    let date = dt.date();
    (date.year() as i32, date.month(), date.day()) == ymd
}

pub fn format_relative_countdown(iso: Option<&str>, now_secs: i64) -> String {
    let Some(raw) = iso else {
        return "Paused".to_string();
    };
    let Some(target) = parse_iso_epoch_secs(raw) else {
        return "Scheduled".to_string();
    };
    let diff = target - now_secs;
    if diff <= 60 {
        return "Due soon".to_string();
    }
    let mins = (diff + 30) / 60;
    if mins < 60 {
        return format!("in {mins}m");
    }
    let hours = (mins + 30) / 60;
    if hours < 24 {
        return format!("in {hours}h");
    }
    let days = (hours + 12) / 24;
    format!("in {days}d")
}

pub fn format_cadence_summary(item: &ScheduleItem) -> String {
    if item.source == "followup" || item.recurrence == "once" {
        if let Some(dt) = item.run_at.as_deref().or(item.next_run_at.as_deref()).and_then(parse_iso_local) {
            return format!("Once · {} {}", dt.format("%m-%d"), dt.format("%H:%M"));
        }
        return "One-time".to_string();
    }
    match item.recurrence.as_str() {
        "daily" => match item.at_time.as_deref() {
            Some(t) if !t.is_empty() => format!("Daily · {t}"),
            _ => "Daily".to_string(),
        },
        "weekdays" => match item.at_time.as_deref() {
            Some(t) if !t.is_empty() => format!("Weekdays · {t}"),
            _ => "Weekdays".to_string(),
        },
        "weekly" => {
            let names: Vec<&str> = if item.days_of_week.is_empty() {
                vec!["Mon"]
            } else {
                item.days_of_week
                    .iter()
                    .filter_map(|d| WEEKDAYS.get(*d as usize).copied())
                    .collect()
            };
            let label = if names.is_empty() { "Weekly".to_string() } else { names.join(", ") };
            match item.at_time.as_deref() {
                Some(t) if !t.is_empty() => format!("{label} · {t}"),
                _ => label,
            }
        }
        _ => {
            if item.every.trim().is_empty() {
                "Recurring".to_string()
            } else {
                format!("Every {}", item.every)
            }
        }
    }
}

fn item_time_label(item: &ScheduleItem) -> String {
    if let Some(t) = item.at_time.as_deref().filter(|s| !s.is_empty()) {
        return t.to_string();
    }
    if let Some(dt) = item.run_at.as_deref().or(item.next_run_at.as_deref()).and_then(parse_iso_local) {
        return dt.format("%H:%M").to_string();
    }
    if !item.every.is_empty() {
        item.every.clone()
    } else {
        "09:00".to_string()
    }
}

fn item_hour(item: &ScheduleItem) -> u32 {
    let lbl = item_time_label(item);
    lbl.split(':')
        .next()
        .and_then(|h| h.parse::<u32>().ok())
        .unwrap_or(9)
        .min(23)
}

pub fn matches_calendar_date(item: &ScheduleItem, ymd: (i32, u32, u32), today: (i32, u32, u32)) -> bool {
    let dow = weekday_from_ymd(ymd.0, ymd.1, ymd.2);
    if item.source == "followup" || item.recurrence == "once" {
        let Some(dt) = item.run_at.as_deref().or(item.next_run_at.as_deref()).and_then(parse_iso_local) else {
            return false;
        };
        return local_date_matches(&dt, ymd);
    }
    match item.recurrence.as_str() {
        "daily" => true,
        "weekdays" => (1..=5).contains(&dow),
        "weekly" => {
            if item.days_of_week.is_empty() {
                dow == 1
            } else {
                item.days_of_week.contains(&dow)
            }
        }
        _ => {
            let lower = item.every.trim().to_ascii_lowercase();
            let is_subday_or_daily = lower.ends_with('s')
                || lower.ends_with('m')
                || lower.ends_with('h')
                || lower == "1d"
                || lower == "1 day"
                || lower.chars().all(|c| c.is_ascii_digit());
            if is_subday_or_daily && !lower.is_empty() {
                return days_from_civil(ymd.0, ymd.1, ymd.2) >= days_from_civil(today.0, today.1, today.2);
            }
            if let Some(dt) = item.next_run_at.as_deref().and_then(parse_iso_local) {
                return local_date_matches(&dt, ymd);
            }
            false
        }
    }
}

fn source_label(source: &str) -> &'static str {
    match source {
        "cron" => "Coding",
        "followup" => "Reminder",
        _ => "Routine",
    }
}

fn status_color(item: &ScheduleItem) -> Color32 {
    if !item.enabled || item.status == "paused" {
        return TEXT_FAINT();
    }
    match item.status.as_str() {
        "failed" => ACCENT_RED(),
        "running" => ACCENT_AMBER(),
        _ => match item.source.as_str() {
            "cron" => ACCENT_BLUE(),
            "followup" => ACCENT_AMBER(),
            _ => ACCENT_GREEN(),
        },
    }
}

fn paint_play_triangle(p: &egui::Painter, c: Pos2, s: f32, col: Color32) {
    let pts = vec![
        pos2(c.x - s * 0.34, c.y - s * 0.42),
        pos2(c.x + s * 0.42, c.y),
        pos2(c.x - s * 0.34, c.y + s * 0.42),
    ];
    p.add(egui::Shape::convex_polygon(pts, col, Stroke::NONE));
}

#[allow(clippy::too_many_arguments)]
pub fn show_calendar_view(
    ctx: &egui::Context,
    state: &mut CalendarState,
    items: &[ScheduleItem],
    agents: &[Teammate],
    timezone: &str,
    time: f64,
) -> CalendarAction {
    let mut action = CalendarAction::default();
    let today = today_ymd();
    let now_secs = now_unix_secs();

    if state.new_agent_id.is_empty() {
        if let Some(a) = agents.first() {
            state.new_agent_id = a.id.clone();
        }
    }

    let filtered: Vec<&ScheduleItem> = items
        .iter()
        .filter(|it| {
            if state.source_filter != "all" && it.source != state.source_filter {
                return false;
            }
            if state.agent_filter != "all" && it.agent_id.as_deref() != Some(state.agent_filter.as_str()) {
                return false;
            }
            true
        })
        .collect();

    let active_count = items.iter().filter(|i| i.enabled).count();
    let next_upcoming = items.iter().find(|i| i.enabled && i.next_run_at.is_some());

    egui::CentralPanel::default()
        .frame(egui::Frame::NONE.fill(BG_APP()).inner_margin(egui::Margin::same(18)))
        .show(ctx, |ui| {
            // 1. Next Up Hero Strip
            egui::Frame::NONE
                .fill(BG_CARD())
                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                .corner_radius(CornerRadius::same(12))
                .inner_margin(egui::Margin::symmetric(16, 12))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        let dot_col = if next_upcoming.is_some() { ACCENT_GREEN() } else { TEXT_FAINT() };
                        let (dr, _) = ui.allocate_exact_size(vec2(12.0, 12.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 4.0, dot_col);
                        if next_upcoming.is_some() {
                            let pulse = ((time * 3.0).sin() as f32 * 0.5 + 0.5) * 3.0;
                            ui.painter().circle_stroke(dr.center(), 5.0 + pulse, Stroke::new(1.1, with_alpha(ACCENT_GREEN(), 95)));
                        }
                        ui.vertical(|ui| {
                            ui.spacing_mut().item_spacing.y = 2.0;
                            let title = match next_upcoming {
                                Some(it) => format!(
                                    "Next up {} · {}",
                                    format_relative_countdown(it.next_run_at.as_deref(), now_secs),
                                    it.agent_name.as_deref().unwrap_or_else(|| source_label(&it.source))
                                ),
                                None => "Calendar & Schedules".to_string(),
                            };
                            ui.label(egui::RichText::new(title).font(bold_font(15.0)).color(TEXT_PRIMARY()));
                            let sub = match next_upcoming {
                                Some(it) => format!("{}  ·  {}", it.title, format_cadence_summary(it)),
                                None => format!(
                                    "Schedule routines, coding tasks, and reminders{}",
                                    if timezone.is_empty() { String::new() } else { format!(" ({timezone})") }
                                ),
                            };
                            ui.label(egui::RichText::new(sub).font(regular_font(11.5)).color(TEXT_MUTED()));
                        });

                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.spacing_mut().item_spacing.x = 8.0;
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("+ New Schedule")
                                            .font(medium_font(11.8))
                                            .color(ACCENT_WHITE_BTN_TEXT()),
                                    )
                                    .fill(ACCENT_WHITE_BTN())
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(114.0, 30.0)),
                                )
                                .clicked()
                            {
                                state.new_date = format_iso_date(
                                    state.selected_date.0,
                                    state.selected_date.1,
                                    state.selected_date.2,
                                );
                                state.new_title.clear();
                                state.new_goal.clear();
                                state.create_open = true;
                            }
                            if ui
                                .add(
                                    egui::Button::new(
                                        egui::RichText::new("Refresh")
                                            .font(regular_font(11.5))
                                            .color(TEXT_SECONDARY()),
                                    )
                                    .fill(BG_ELEVATED())
                                    .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                    .corner_radius(CornerRadius::same(8))
                                    .min_size(vec2(68.0, 30.0)),
                                )
                                .clicked()
                            {
                                action.refresh = true;
                            }
                            egui::Frame::NONE
                                .fill(BG_INPUT())
                                .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                .corner_radius(CornerRadius::same(8))
                                .inner_margin(egui::Margin::symmetric(8, 4))
                                .show(ui, |ui| {
                                    ui.label(
                                        egui::RichText::new(format!("{active_count} active"))
                                            .font(mono_font(10.5))
                                            .color(TEXT_SECONDARY()),
                                    );
                                });
                        });
                    });
                });

            ui.add_space(12.0);

            // 2. Toolbar: View Mode + Source Filter + Agent Filter + Month Nav
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 8.0;
                // Month | Week | List segmented control
                egui::Frame::NONE
                    .fill(BG_INPUT())
                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                    .corner_radius(CornerRadius::same(8))
                    .inner_margin(egui::Margin::same(3))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 2.0;
                            for (mode, lbl) in [
                                (CalendarViewMode::Month, "Month"),
                                (CalendarViewMode::Week, "Week"),
                                (CalendarViewMode::List, "List"),
                            ] {
                                let sel = state.view_mode == mode;
                                if ui
                                    .add(
                                        egui::Button::new(
                                            egui::RichText::new(lbl)
                                                .font(if sel { medium_font(11.2) } else { regular_font(11.2) })
                                                .color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                                        )
                                        .fill(if sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                        .corner_radius(CornerRadius::same(6))
                                        .min_size(vec2(54.0, 24.0)),
                                    )
                                    .clicked()
                                {
                                    state.view_mode = mode;
                                }
                            }
                        });
                    });

                // Source filter pills
                for (id, lbl) in [
                    ("all", "All"),
                    ("cowork", "Routine"),
                    ("cron", "Coding"),
                    ("followup", "Reminder"),
                ] {
                    let sel = state.source_filter == id;
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(lbl)
                                    .font(if sel { medium_font(11.0) } else { regular_font(11.0) })
                                    .color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }),
                            )
                            .fill(if sel { BG_ELEVATED() } else { BG_CARD() })
                            .stroke(Stroke::new(1.0, if sel { BORDER_STRONG() } else { BORDER_HAIRLINE() }))
                            .corner_radius(CornerRadius::same(7))
                            .min_size(vec2(52.0, 26.0)),
                        )
                        .clicked()
                    {
                        state.source_filter = id.to_string();
                    }
                }

                if !agents.is_empty() {
                    let active_ag_label = if state.agent_filter == "all" {
                        "All teammates"
                    } else {
                        agents
                            .iter()
                            .find(|a| a.id == state.agent_filter)
                            .map(|a| a.name.as_str())
                            .unwrap_or("Teammate")
                    };
                    egui::ComboBox::from_id_salt("cal_agent_filter")
                        .width(126.0)
                        .selected_text(egui::RichText::new(active_ag_label).font(regular_font(11.0)).color(TEXT_SECONDARY()))
                        .show_ui(ui, |ui| {
                            if ui.selectable_label(state.agent_filter == "all", "All teammates").clicked() {
                                state.agent_filter = "all".to_string();
                            }
                            for a in agents {
                                let sel = state.agent_filter == a.id;
                                if ui.selectable_label(sel, &a.name).clicked() {
                                    state.agent_filter = a.id.clone();
                                }
                            }
                        });
                }

                // Month / Week navigation on the right
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.spacing_mut().item_spacing.x = 6.0;
                    let (nr, nresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                    if nresp.hovered() {
                        ui.painter().rect_filled(nr, CornerRadius::same(6), BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_right(ui.painter(), nr.center(), 11.0, TEXT_SECONDARY());
                    if nresp.clicked() {
                        if state.view_mode == CalendarViewMode::Week {
                            state.selected_date = add_days(state.selected_date, 7);
                            state.visible_year = state.selected_date.0;
                            state.visible_month = state.selected_date.1;
                        } else if state.visible_month == 12 {
                            state.visible_month = 1;
                            state.visible_year += 1;
                        } else {
                            state.visible_month += 1;
                        }
                    }

                    if ui
                        .add(
                            egui::Button::new(egui::RichText::new("Today").font(regular_font(11.0)).color(TEXT_SECONDARY()))
                                .fill(BG_CARD())
                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                .corner_radius(CornerRadius::same(6))
                                .min_size(vec2(52.0, 26.0)),
                        )
                        .clicked()
                    {
                        state.selected_date = today;
                        state.visible_year = today.0;
                        state.visible_month = today.1;
                    }

                    let (pr, presp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                    if presp.hovered() {
                        ui.painter().rect_filled(pr, CornerRadius::same(6), BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    paint_arrow_left(ui.painter(), pr.center(), 11.0, TEXT_SECONDARY());
                    if presp.clicked() {
                        if state.view_mode == CalendarViewMode::Week {
                            state.selected_date = add_days(state.selected_date, -7);
                            state.visible_year = state.selected_date.0;
                            state.visible_month = state.selected_date.1;
                        } else if state.visible_month == 1 {
                            state.visible_month = 12;
                            state.visible_year -= 1;
                        } else {
                            state.visible_month -= 1;
                        }
                    }

                    let m_name = MONTHS.get((state.visible_month.saturating_sub(1)) as usize).copied().unwrap_or("");
                    ui.label(
                        egui::RichText::new(format!("{m_name} {}", state.visible_year))
                            .font(bold_font(14.0))
                            .color(TEXT_PRIMARY()),
                    );
                });
            });

            ui.add_space(12.0);

            // 3. Body View
            match state.view_mode {
                CalendarViewMode::Month => {
                    let avail = ui.available_rect_before_wrap();
                    let agenda_w = 316.0_f32.min((avail.width() * 0.34).max(250.0));
                    let gap = 14.0;
                    let grid_rect = Rect::from_min_max(avail.min, pos2(avail.max.x - agenda_w - gap, avail.max.y));
                    let agenda_rect = Rect::from_min_max(pos2(grid_rect.max.x + gap, avail.min.y), avail.max);

                    // Month 7-column Grid
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(grid_rect), |ui| {
                        egui::Frame::NONE
                            .fill(BG_SIDEBAR())
                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::same(10))
                            .show(ui, |ui| {
                                let inner = ui.max_rect();
                                let col_w = (inner.width() / 7.0).max(40.0);
                                // Day-of-week header
                                ui.horizontal(|ui| {
                                    ui.spacing_mut().item_spacing.x = 0.0;
                                    for wd in WEEKDAYS {
                                        let (hr, _) = ui.allocate_exact_size(vec2(col_w, 22.0), Sense::hover());
                                        ui.painter().text(hr.center(), Align2::CENTER_CENTER, wd, bold_font(10.0), TEXT_FAINT());
                                    }
                                });
                                ui.add_space(4.0);

                                let first_dow = weekday_from_ymd(state.visible_year, state.visible_month, 1) as i64;
                                let dim = days_in_month(state.visible_year, state.visible_month) as i64;
                                let num_rows = (((first_dow + dim + 6) / 7) as usize).clamp(4, 6);
                                let start_day = add_days((state.visible_year, state.visible_month, 1), -first_dow);
                                let grid_h = (ui.available_height() - 4.0).max(260.0);
                                let row_h = (grid_h / num_rows as f32).max(58.0);

                                for row in 0..num_rows {
                                    ui.horizontal(|ui| {
                                        ui.spacing_mut().item_spacing.x = 0.0;
                                        for col in 0..7 {
                                            let ymd = add_days(start_day, (row * 7 + col) as i64);
                                            let in_month = ymd.0 == state.visible_year && ymd.1 == state.visible_month;
                                            let is_today = ymd == today;
                                            let is_sel = ymd == state.selected_date;
                                            let (cr, cresp) = ui.allocate_exact_size(vec2(col_w, row_h), Sense::click());
                                            let cell = cr.shrink(2.0);
                                            let bg = if is_sel {
                                                BG_ELEVATED()
                                            } else if cresp.hovered() {
                                                BG_HOVER()
                                            } else if in_month {
                                                BG_CARD()
                                            } else {
                                                Color32::TRANSPARENT
                                            };
                                            let border = if is_sel {
                                                Stroke::new(1.2, BORDER_STRONG())
                                            } else if is_today {
                                                Stroke::new(1.0, with_alpha(ACCENT_BLUE(), 150))
                                            } else {
                                                Stroke::new(1.0, BORDER_HAIRLINE())
                                            };
                                            ui.painter().rect_filled(cell, CornerRadius::same(7), bg);
                                            ui.painter().rect_stroke(cell, CornerRadius::same(7), border, StrokeKind::Inside);
                                            if cresp.hovered() {
                                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                            }

                                            // Day number
                                            let num_pos = pos2(cell.min.x + 12.0, cell.min.y + 12.0);
                                            if is_today {
                                                ui.painter().circle_filled(num_pos, 9.0, ACCENT_BLUE());
                                                ui.painter().text(num_pos, Align2::CENTER_CENTER, format!("{}", ymd.2), bold_font(10.0), Color32::WHITE);
                                            } else {
                                                ui.painter().text(
                                                    num_pos,
                                                    Align2::CENTER_CENTER,
                                                    format!("{}", ymd.2),
                                                    if is_sel { bold_font(10.5) } else { regular_font(10.5) },
                                                    if in_month { TEXT_PRIMARY() } else { TEXT_FAINT() },
                                                );
                                            }

                                            // Up to 3 event chips
                                            let matches: Vec<&ScheduleItem> = filtered
                                                .iter()
                                                .copied()
                                                .filter(|it| matches_calendar_date(it, ymd, today))
                                                .collect();
                                            let mut cy = cell.min.y + 24.0;
                                            let max_chips = ((cell.height() - 28.0) / 17.0).floor().max(0.0) as usize;
                                            let show_n = max_chips.min(3).min(matches.len());
                                            for it in matches.iter().take(show_n) {
                                                let chip = Rect::from_min_max(pos2(cell.min.x + 4.0, cy), pos2(cell.max.x - 4.0, cy + 15.0));
                                                let sc = status_color(it);
                                                ui.painter().rect_filled(chip, CornerRadius::same(4), with_alpha(sc, 32));
                                                ui.painter().circle_filled(pos2(chip.min.x + 6.0, chip.center().y), 2.3, sc);
                                                let max_c = ((chip.width() - 16.0) / 5.4).max(3.0) as usize;
                                                let lbl: String = if it.title.chars().count() > max_c {
                                                    format!("{}…", it.title.chars().take(max_c.saturating_sub(1)).collect::<String>())
                                                } else {
                                                    it.title.clone()
                                                };
                                                ui.painter()
                                                    .with_clip_rect(chip)
                                                    .text(pos2(chip.min.x + 12.0, chip.center().y), Align2::LEFT_CENTER, lbl, regular_font(9.6), TEXT_PRIMARY());
                                                cy += 17.0;
                                            }
                                            if matches.len() > show_n && cy + 12.0 <= cell.max.y {
                                                ui.painter().text(
                                                    pos2(cell.min.x + 6.0, cy + 5.0),
                                                    Align2::LEFT_CENTER,
                                                    format!("+{} more", matches.len() - show_n),
                                                    regular_font(9.2),
                                                    TEXT_MUTED(),
                                                );
                                            }

                                            if cresp.clicked() {
                                                state.selected_date = ymd;
                                            }
                                            if cresp.double_clicked() {
                                                state.selected_date = ymd;
                                                state.new_date = format_iso_date(ymd.0, ymd.1, ymd.2);
                                                state.create_open = true;
                                            }
                                        }
                                    });
                                }
                            });
                    });

                    // Right Day Agenda Panel
                    ui.allocate_new_ui(egui::UiBuilder::new().max_rect(agenda_rect), |ui| {
                        egui::Frame::NONE
                            .fill(BG_SIDEBAR())
                            .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                            .corner_radius(CornerRadius::same(12))
                            .inner_margin(egui::Margin::same(14))
                            .show(ui, |ui| {
                                let dow = WEEKDAYS[weekday_from_ymd(state.selected_date.0, state.selected_date.1, state.selected_date.2) as usize];
                                let mon = MONTHS[(state.selected_date.1.saturating_sub(1)) as usize];
                                ui.horizontal(|ui| {
                                    ui.vertical(|ui| {
                                        ui.label(
                                            egui::RichText::new(format!("{dow}, {} {}", &mon[..3], state.selected_date.2))
                                                .font(bold_font(14.0))
                                                .color(TEXT_PRIMARY()),
                                        );
                                        let day_count = filtered.iter().filter(|it| matches_calendar_date(it, state.selected_date, today)).count();
                                        ui.label(
                                            egui::RichText::new(format!("{day_count} scheduled item{}", if day_count == 1 { "" } else { "s" }))
                                                .font(regular_font(11.0))
                                                .color(TEXT_MUTED()),
                                        );
                                    });
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        let (pr, presp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                                        if presp.hovered() {
                                            ui.painter().rect_filled(pr, CornerRadius::same(6), BG_ELEVATED());
                                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                                        }
                                        paint_plus(ui.painter(), pr.center(), 11.0, TEXT_PRIMARY());
                                        if presp.on_hover_text("Add on this day").clicked() {
                                            state.new_date = format_iso_date(state.selected_date.0, state.selected_date.1, state.selected_date.2);
                                            state.create_open = true;
                                        }
                                    });
                                });
                                ui.add_space(10.0);

                                let mut day_items: Vec<&ScheduleItem> = filtered
                                    .iter()
                                    .copied()
                                    .filter(|it| matches_calendar_date(it, state.selected_date, today))
                                    .collect();
                                day_items.sort_by_key(|a| item_time_label(a));

                                egui::ScrollArea::vertical().id_salt("cal_agenda_scroll").auto_shrink([false, false]).show(ui, |ui| {
                                    if day_items.is_empty() {
                                        ui.add_space(18.0);
                                        ui.vertical_centered(|ui| {
                                            ui.label(egui::RichText::new("Nothing scheduled for this day.").font(regular_font(12.0)).color(TEXT_MUTED()));
                                            ui.add_space(6.0);
                                            if ui.add(egui::Button::new("Add schedule").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(7))).clicked() {
                                                state.new_date = format_iso_date(state.selected_date.0, state.selected_date.1, state.selected_date.2);
                                                state.create_open = true;
                                            }
                                        });
                                    } else {
                                        for (label, min_h, max_h) in [("MORNING", 0u32, 11u32), ("AFTERNOON", 12, 16), ("EVENING", 17, 23)] {
                                            let bucket: Vec<&ScheduleItem> = day_items
                                                .iter()
                                                .copied()
                                                .filter(|it| {
                                                    let h = item_hour(it);
                                                    h >= min_h && h <= max_h
                                                })
                                                .collect();
                                            if bucket.is_empty() {
                                                continue;
                                            }
                                            ui.label(egui::RichText::new(label).font(bold_font(9.5)).color(TEXT_FAINT()));
                                            ui.add_space(4.0);
                                            for it in bucket {
                                                render_schedule_card(ui, it, agents, now_secs, time, &mut action);
                                                ui.add_space(6.0);
                                            }
                                            ui.add_space(6.0);
                                        }
                                    }
                                });
                            });
                    });
                }
                CalendarViewMode::Week => {
                    let dow = weekday_from_ymd(state.selected_date.0, state.selected_date.1, state.selected_date.2) as i64;
                    let week_start = add_days(state.selected_date, -dow);
                    let avail = ui.available_rect_before_wrap();
                    let col_w = ((avail.width() - 36.0) / 7.0).max(110.0);
                    egui::ScrollArea::horizontal().id_salt("cal_week_hscroll").show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 6.0;
                            for i in 0..7 {
                                let ymd = add_days(week_start, i);
                                let is_today = ymd == today;
                                let is_sel = ymd == state.selected_date;
                                egui::Frame::NONE
                                    .fill(BG_SIDEBAR())
                                    .stroke(Stroke::new(1.0, if is_sel { BORDER_STRONG() } else if is_today { with_alpha(ACCENT_BLUE(), 140) } else { BORDER_HAIRLINE() }))
                                    .corner_radius(CornerRadius::same(10))
                                    .inner_margin(egui::Margin::same(8))
                                    .show(ui, |ui| {
                                        ui.set_width(col_w);
                                        ui.set_min_height((avail.height() - 24.0).max(320.0));
                                        let h_resp = ui.horizontal(|ui| {
                                            ui.label(egui::RichText::new(WEEKDAYS[i as usize]).font(bold_font(10.5)).color(if is_today { ACCENT_BLUE() } else { TEXT_MUTED() }));
                                            ui.label(egui::RichText::new(format!("{}", ymd.2)).font(bold_font(12.0)).color(TEXT_PRIMARY()));
                                        }).response;
                                        if h_resp.interact(Sense::click()).clicked() {
                                            state.selected_date = ymd;
                                        }
                                        ui.add_space(6.0);
                                        let mut day_items: Vec<&ScheduleItem> = filtered
                                            .iter()
                                            .copied()
                                            .filter(|it| matches_calendar_date(it, ymd, today))
                                            .collect();
                                        day_items.sort_by_key(|a| item_time_label(a));
                                        for it in day_items {
                                            render_schedule_card(ui, it, agents, now_secs, time, &mut action);
                                            ui.add_space(5.0);
                                        }
                                    });
                            }
                        });
                    });
                }
                CalendarViewMode::List => {
                    egui::ScrollArea::vertical().id_salt("cal_list_scroll").auto_shrink([false, false]).show(ui, |ui| {
                        if filtered.is_empty() {
                            ui.add_space(24.0);
                            ui.vertical_centered(|ui| {
                                ui.label(egui::RichText::new("No schedules match your current filter.").font(regular_font(13.0)).color(TEXT_MUTED()));
                            });
                        } else {
                            for it in &filtered {
                                render_schedule_card(ui, it, agents, now_secs, time, &mut action);
                                ui.add_space(7.0);
                            }
                        }
                    });
                }
            }
        });

    // Create Schedule Modal
    if state.create_open {
        let mut close_modal = ctx.input(|i| i.key_pressed(Key::Escape));
        egui::Window::new("calendar_create_modal")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .min_width(440.0)
            .max_width(440.0)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(14))
                    .inner_margin(egui::Margin::same(18))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 14],
                        blur: 36,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("New Schedule").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        paint_close(ui.painter(), xr.center(), 10.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_modal = true;
                        }
                    });
                });
                ui.add_space(10.0);

                ui.label(egui::RichText::new("TYPE").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                ui.horizontal(|ui| {
                    for (id, lbl) in [("cowork", "Routine"), ("cron", "Coding task"), ("followup", "Reminder")] {
                        let sel = state.new_source == id;
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new(lbl).font(medium_font(11.5)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }))
                                    .fill(if sel { ACCENT_WHITE_BTN() } else { BG_INPUT() })
                                    .corner_radius(CornerRadius::same(7))
                                    .min_size(vec2(88.0, 28.0)),
                            )
                            .clicked()
                        {
                            state.new_source = id.to_string();
                            state.form_error = None;
                            if id == "followup" {
                                state.new_recurrence = "once".to_string();
                            } else if state.new_recurrence == "once" {
                                state.new_recurrence = "weekdays".to_string();
                            }
                        }
                    }
                });

                ui.add_space(10.0);
                ui.label(egui::RichText::new("TITLE (OPTIONAL)").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(3.0);
                ui.add(TextEdit::singleline(&mut state.new_title).hint_text("e.g. Morning briefing").desired_width(f32::INFINITY));

                ui.add_space(8.0);
                ui.label(egui::RichText::new("GOAL / INSTRUCTION").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(3.0);
                ui.add(TextEdit::multiline(&mut state.new_goal).hint_text("What should run when this triggers?").desired_rows(3).desired_width(f32::INFINITY));

                if state.new_source != "cron" && !agents.is_empty() {
                    ui.add_space(8.0);
                    ui.label(egui::RichText::new("TEAMMATE").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(3.0);
                    let sel_name = agents
                        .iter()
                        .find(|a| a.id == state.new_agent_id)
                        .map(|a| a.name.as_str())
                        .unwrap_or("Select teammate");
                    egui::ComboBox::from_id_salt("cal_new_agent_combo")
                        .width(ui.available_width())
                        .selected_text(sel_name)
                        .show_ui(ui, |ui| {
                            for a in agents {
                                if ui.selectable_label(state.new_agent_id == a.id, &a.name).clicked() {
                                    state.new_agent_id = a.id.clone();
                                }
                            }
                        });
                }

                if state.new_source != "followup" {
                    ui.add_space(8.0);
                    ui.label(egui::RichText::new("REPEAT").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(3.0);
                    ui.horizontal_wrapped(|ui| {
                        for (id, lbl) in [("daily", "Daily"), ("weekdays", "Weekdays"), ("weekly", "Weekly"), ("interval", "Interval"), ("once", "Once")] {
                            let sel = state.new_recurrence == id;
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(lbl).font(regular_font(11.0)).color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                        .fill(if sel { BG_ELEVATED() } else { BG_INPUT() })
                                        .stroke(Stroke::new(1.0, if sel { BORDER_STRONG() } else { BORDER_HAIRLINE() }))
                                        .corner_radius(CornerRadius::same(6)),
                                )
                                .clicked()
                            {
                                state.new_recurrence = id.to_string();
                            }
                        }
                    });
                }

                ui.add_space(8.0);
                let rec = if state.new_source == "followup" { "once" } else { state.new_recurrence.as_str() };
                match rec {
                    "interval" => {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Every").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            for preset in INTERVAL_PRESETS {
                                let sel = state.new_every == preset;
                                if ui.selectable_label(sel, preset).clicked() {
                                    state.new_every = preset.to_string();
                                }
                            }
                        });
                    }
                    "weekly" => {
                        ui.horizontal_wrapped(|ui| {
                            for (idx, lbl) in WEEKDAYS.iter().enumerate() {
                                let day_num = idx as i32;
                                let sel = state.new_days.contains(&day_num);
                                if ui
                                    .add(
                                        egui::Button::new(egui::RichText::new(*lbl).font(regular_font(10.5)).color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }))
                                            .fill(if sel { ACCENT_WHITE_BTN() } else { BG_INPUT() })
                                            .corner_radius(CornerRadius::same(6))
                                            .min_size(vec2(38.0, 24.0)),
                                    )
                                    .clicked()
                                {
                                    if sel {
                                        state.new_days.retain(|d| *d != day_num);
                                    } else {
                                        state.new_days.push(day_num);
                                        state.new_days.sort();
                                    }
                                }
                            }
                        });
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Time (HH:MM)").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            ui.add(TextEdit::singleline(&mut state.new_time).desired_width(86.0));
                        });
                    }
                    "once" => {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Date").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            ui.add(TextEdit::singleline(&mut state.new_date).hint_text("YYYY-MM-DD").desired_width(110.0));
                            ui.add_space(8.0);
                            ui.label(egui::RichText::new("Time").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            ui.add(TextEdit::singleline(&mut state.new_time).hint_text("HH:MM").desired_width(72.0));
                        });
                    }
                    _ => {
                        ui.horizontal(|ui| {
                            ui.label(egui::RichText::new("Time (HH:MM)").font(regular_font(11.5)).color(TEXT_SECONDARY()));
                            ui.add(TextEdit::singleline(&mut state.new_time).desired_width(86.0));
                        });
                    }
                }

                if let Some(err) = state.form_error.as_deref() {
                    ui.add_space(8.0);
                    ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
                }

                ui.add_space(14.0);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_save = !state.new_goal.trim().is_empty();
                    if ui
                        .add_enabled(
                            can_save,
                            egui::Button::new(egui::RichText::new("Save Schedule").font(medium_font(12.0)).color(ACCENT_WHITE_BTN_TEXT()))
                                .fill(ACCENT_WHITE_BTN())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(114.0, 32.0)),
                        )
                        .clicked()
                    {
                        let effective_rec = if state.new_source == "followup" {
                            "once".to_string()
                        } else {
                            state.new_recurrence.clone()
                        };
                        let t_str = state.new_time.trim();
                        let time_opt = if t_str.is_empty() {
                            Some("09:00".to_string())
                        } else {
                            parse_hhmm(t_str).map(|(h, m)| format_at_time(h, m))
                        };
                        let needs_time = matches!(effective_rec.as_str(), "once" | "daily" | "weekdays" | "weekly");
                        let mut form_err: Option<String> = None;
                        let mut run_at: Option<String> = None;
                        if needs_time && time_opt.is_none() {
                            form_err = Some("Enter the time as HH:MM (for example 09:00).".to_string());
                        }
                        if form_err.is_none() && effective_rec == "once" {
                            let date_raw = if state.new_date.trim().is_empty() {
                                format_iso_date(state.selected_date.0, state.selected_date.1, state.selected_date.2)
                            } else {
                                state.new_date.trim().to_string()
                            };
                            if parse_iso_date(&date_raw).is_none() {
                                form_err = Some("Enter the date as YYYY-MM-DD (for example 2026-12-25).".to_string());
                            } else {
                                let tm = time_opt.as_deref().unwrap_or("09:00");
                                match local_datetime_to_utc_iso(&date_raw, tm) {
                                    Some(iso) => run_at = Some(iso),
                                    None => {
                                        form_err = Some("That date and time does not exist in your local time zone. Pick another time.".to_string())
                                    }
                                }
                            }
                        }
                        if let Some(msg) = form_err {
                            state.form_error = Some(msg);
                        } else {
                            state.form_error = None;
                            action.create_schedule = Some(CreateScheduleRequest {
                                source: state.new_source.clone(),
                                title: state.new_title.trim().to_string(),
                                goal: state.new_goal.trim().to_string(),
                                every: (effective_rec == "interval").then(|| state.new_every.trim().to_string()),
                                at_time: matches!(effective_rec.as_str(), "daily" | "weekdays" | "weekly").then(|| time_opt.clone()).flatten(),
                                days_of_week: (effective_rec == "weekly").then(|| {
                                    if state.new_days.is_empty() { vec![1] } else { state.new_days.clone() }
                                }),
                                run_at,
                                agent_id: (state.new_source != "cron" && !state.new_agent_id.is_empty()).then(|| state.new_agent_id.clone()),
                                recurrence: effective_rec,
                            });
                            close_modal = true;
                        }
                    }
                    if ui
                        .add(
                            egui::Button::new("Cancel")
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(72.0, 32.0)),
                        )
                        .clicked()
                    {
                        close_modal = true;
                    }
                });
            });
        if close_modal {
            state.create_open = false;
            state.form_error = None;
        }
    }

    action
}

fn render_schedule_card(
    ui: &mut egui::Ui,
    item: &ScheduleItem,
    agents: &[Teammate],
    now_secs: i64,
    time: f64,
    action: &mut CalendarAction,
) {
    let sc = status_color(item);
    let ag = item.agent_id.as_deref().and_then(|aid| agents.iter().find(|a| a.id == aid));
    egui::Frame::NONE
        .fill(BG_CARD())
        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
        .corner_radius(CornerRadius::same(9))
        .inner_margin(egui::Margin::symmetric(10, 8))
        .show(ui, |ui| {
            ui.set_width(ui.available_width());
            ui.vertical(|ui| {
                ui.spacing_mut().item_spacing.y = 5.0;
                ui.horizontal(|ui| {
                    if let Some(teammate) = ag {
                        let (ar, _) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::hover());
                        paint_agent_avatar(ui.ctx(), ui.painter(), ar, Some(teammate), AvatarExpression::Idle, time, 0.0);
                    } else {
                        let (dr, _) = ui.allocate_exact_size(vec2(12.0, 12.0), Sense::hover());
                        ui.painter().circle_filled(dr.center(), 3.6, sc);
                    }
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 1.5;
                        let title_resp = ui.add(
                            egui::Label::new(egui::RichText::new(&item.title).font(medium_font(12.0)).color(TEXT_PRIMARY()))
                                .wrap()
                                .sense(Sense::click()),
                        );
                        if title_resp.clicked() {
                            if let Some(cid) = item.conversation_id.clone() {
                                action.jump_to_conversation = Some(cid);
                            }
                        }
                        if title_resp.hovered() && item.conversation_id.is_some() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        let cd = if item.enabled {
                            format_relative_countdown(item.next_run_at.as_deref(), now_secs)
                        } else {
                            "Paused".to_string()
                        };
                        let meta = format!("{} · {} · {cd}", format_cadence_summary(item), source_label(&item.source));
                        ui.add(egui::Label::new(egui::RichText::new(meta).font(regular_font(10.5)).color(TEXT_MUTED())).wrap());
                    });
                });

                ui.horizontal(|ui| {
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.spacing_mut().item_spacing.x = 5.0;
                        let (tr, tresp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                        if tresp.hovered() {
                            ui.painter().rect_filled(tr, CornerRadius::same(5), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_trash(ui.painter(), tr.center(), 11.0, if tresp.hovered() { ACCENT_RED() } else { TEXT_FAINT() });
                        if tresp.on_hover_text("Delete").clicked() {
                            action.delete = Some((item.source.clone(), item.source_id.clone()));
                        }

                        if item.source != "followup" {
                            let toggle_lbl = if item.enabled { "Pause" } else { "Resume" };
                            if ui
                                .add(
                                    egui::Button::new(egui::RichText::new(toggle_lbl).font(regular_font(10.0)).color(if item.enabled { TEXT_MUTED() } else { ACCENT_GREEN() }))
                                        .fill(BG_INPUT())
                                        .corner_radius(CornerRadius::same(5))
                                        .min_size(vec2(48.0, 22.0)),
                                )
                                .clicked()
                            {
                                action.toggle_enabled = Some((item.source.clone(), item.source_id.clone(), !item.enabled));
                            }
                        }

                        let (pr, presp) = ui.allocate_exact_size(vec2(22.0, 22.0), Sense::click());
                        if presp.hovered() {
                            ui.painter().rect_filled(pr, CornerRadius::same(5), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_play_triangle(ui.painter(), pr.center(), 10.0, if presp.hovered() { ACCENT_GREEN() } else { TEXT_SECONDARY() });
                        if presp.on_hover_text("Run now").clicked() {
                            action.run_now = Some((item.source.clone(), item.source_id.clone()));
                        }
                    });
                });

                if let Some(err) = item.error.as_deref().filter(|s| !s.trim().is_empty()) {
                    ui.label(egui::RichText::new(err).font(mono_font(10.0)).color(ACCENT_RED()));
                }
            });
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn date_math_handles_leap_years_and_weekdays() {
        assert_eq!(days_in_month(2024, 2), 29);
        assert_eq!(days_in_month(2026, 2), 28);
        assert_eq!(days_in_month(2000, 2), 29);
        assert_eq!(days_in_month(1900, 2), 28);
        // 2026-12-23 is a Wednesday (3).
        assert_eq!(weekday_from_ymd(2026, 12, 23), 3);
        assert_eq!(add_days((2026, 12, 23), 9), (2027, 1, 1));
    }

    #[test]
    fn matches_calendar_date_across_recurrence_modes() {
        let today = (2026, 12, 23); // Wednesday
        let sat = (2026, 12, 26);
        let mon = (2026, 12, 28);

        let daily = ScheduleItem { recurrence: "daily".into(), ..Default::default() };
        assert!(matches_calendar_date(&daily, sat, today));

        let weekdays = ScheduleItem { recurrence: "weekdays".into(), ..Default::default() };
        assert!(matches_calendar_date(&weekdays, today, today));
        assert!(!matches_calendar_date(&weekdays, sat, today));

        let weekly = ScheduleItem { recurrence: "weekly".into(), days_of_week: vec![1, 3], ..Default::default() };
        assert!(matches_calendar_date(&weekly, today, today));
        assert!(matches_calendar_date(&weekly, mon, today));
        assert!(!matches_calendar_date(&weekly, sat, today));

        let once_iso = local_datetime_to_utc_iso("2026-12-26", "10:00").expect("local datetime");
        let once = ScheduleItem { source: "followup".into(), recurrence: "once".into(), run_at: Some(once_iso.clone()), ..Default::default() };
        assert!(matches_calendar_date(&once, sat, today));
        assert!(!matches_calendar_date(&once, today, today));
        assert_eq!(format_cadence_summary(&once), "Once · 12-26 10:00");
        assert_eq!(item_time_label(&once), "10:00");

        let interval = ScheduleItem { recurrence: "interval".into(), every: "1h".into(), ..Default::default() };
        assert!(matches_calendar_date(&interval, today, today));
        assert!(matches_calendar_date(&interval, mon, today));
        assert!(!matches_calendar_date(&interval, (2026, 12, 22), today));
    }

    #[test]
    fn parses_schedule_time_inputs() {
        assert_eq!(parse_hhmm("09:00"), Some((9, 0)));
        assert_eq!(parse_hhmm("9:05"), Some((9, 5)));
        assert_eq!(parse_hhmm("23:59"), Some((23, 59)));
        assert_eq!(parse_hhmm("24:00"), None);
        assert_eq!(parse_hhmm("09:60"), None);
        assert_eq!(parse_hhmm("0900"), None);
        assert_eq!(parse_hhmm(""), None);
        assert_eq!(format_at_time(9, 5), "09:05");
    }

    #[test]
    fn local_datetime_round_trips_through_utc_iso() {
        let iso = local_datetime_to_utc_iso("2026-12-26", "10:30").expect("valid local datetime");
        assert!(iso.ends_with('Z'));
        let local = parse_iso_local(&iso).unwrap();
        assert_eq!(local.format("%Y-%m-%d %H:%M").to_string(), "2026-12-26 10:30");
        assert!(local_datetime_to_utc_iso("2026-02-30", "10:00").is_none());
        assert!(local_datetime_to_utc_iso("2026-12-26", "25:00").is_none());
    }
}
