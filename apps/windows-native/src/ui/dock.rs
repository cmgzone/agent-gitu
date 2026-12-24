use crate::models::{TeamConversation, Teammate};
use crate::theme::{
    bold_font, ACCENT_AMBER, BG_CARD, BG_ELEVATED, BG_RAIL, BORDER_HAIRLINE, BORDER_SUBTLE,
    DOCK_WIDTH, TEXT_MUTED, TEXT_PRIMARY,
};
use crate::ui::icons::paint_plus;
use crate::ui::mascots::{paint_agent_avatar, paint_clay_avatar};
use crate::ui::AvatarExpression;
use eframe::egui::{self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Id, Rect, Sense, Stroke, StrokeKind};
use std::collections::HashMap;

#[derive(Debug, Default)]
pub struct DockAction {
    pub open_agent_id: Option<String>,
    pub open_new_agent: bool,
}

pub fn show_right_dock(
    ctx: &egui::Context,
    agents: &[Teammate],
    _conversations: &[TeamConversation],
    waiting_agent_ids: &[String],
    busy_agent_ids: &[String],
    _open_req_counts: &HashMap<String, usize>,
    time: f64,
) -> DockAction {
    let mut action = DockAction::default();

    egui::SidePanel::right("pikpam_right_dock")
        .exact_width(DOCK_WIDTH)
        .resizable(false)
        .show_separator_line(false)
        .frame(egui::Frame::NONE.fill(BG_RAIL()))
        .show(ctx, |ui| {
            let full = ui.max_rect();
            ui.painter().line_segment(
                [pos2(full.min.x + 0.5, full.min.y), pos2(full.min.x + 0.5, full.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );

            let max_shown = agents.len().clamp(1, 6);
            let pill_h = (max_shown as f32 * 38.0) + 46.0;
            let pill_rect = Rect::from_center_size(full.center(), vec2(40.0, pill_h));
            ui.painter().rect_filled(pill_rect, CornerRadius::same(16), BG_CARD());
            ui.painter().rect_stroke(pill_rect, CornerRadius::same(16), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
            let dock_p = ui.painter().with_clip_rect(pill_rect.shrink(1.0));

            let mut y = pill_rect.min.y + 24.0;
            if agents.is_empty() {
                let ar = Rect::from_center_size(pos2(pill_rect.center().x, y), vec2(26.0, 26.0));
                paint_clay_avatar(ui.ctx(), &dock_p, ar, Some("pill"), Some("#ec4899"), AvatarExpression::Idle, time, 0.0);
                y += 38.0;
            } else {
                for (i, ag) in agents.iter().take(6).enumerate() {
                    let is_wait = waiting_agent_ids.contains(&ag.id);
                    let is_busy = busy_agent_ids.contains(&ag.id);
                    let ar = Rect::from_center_size(pos2(pill_rect.center().x, y), vec2(26.0, 26.0));
                    let resp = ui.interact(ar.expand(4.0), Id::new(("dock_ag", &ag.id)), Sense::click()).on_hover_text(&ag.name);
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    let expr = if is_busy {
                        AvatarExpression::Thinking
                    } else {
                        AvatarExpression::Idle
                    };
                    paint_agent_avatar(ui.ctx(), &dock_p, ar, Some(ag), expr, time, i as f64 * 0.8);
                    if is_wait {
                        let bc = pos2(ar.max.x - 1.0, ar.max.y - 1.0);
                        dock_p.circle_filled(bc, 6.0, ACCENT_AMBER());
                        dock_p.text(bc, Align2::CENTER_CENTER, "?", bold_font(8.5), Color32::from_rgb(0x18, 0x18, 0x1B));
                    }
                    if resp.clicked() {
                        action.open_agent_id = Some(ag.id.clone());
                    }
                    y += 38.0;
                }
            }

            let plus_r = Rect::from_center_size(pos2(pill_rect.center().x, y), vec2(26.0, 26.0));
            let pr = ui.interact(plus_r, Id::new("dock_add_agent"), Sense::click()).on_hover_text("Create new teammate");
            if pr.hovered() {
                dock_p.circle_filled(plus_r.center(), 12.0, BG_ELEVATED());
                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
            }
            paint_plus(&dock_p, plus_r.center(), 11.0, if pr.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
            if pr.clicked() {
                action.open_new_agent = true;
            }
        });

    action
}
