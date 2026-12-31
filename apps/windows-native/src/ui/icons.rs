use eframe::egui::{pos2, vec2, Color32, CornerRadius, Painter, Pos2, Rect, Shape, Stroke, StrokeKind};

// Pure-Rust GPU vector icons so there are zero missing-glyph ("tofu") boxes.

pub fn paint_arrow_left(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x + s * 0.45, c.y), pos2(c.x - s * 0.45, c.y)], st);
    p.line_segment([pos2(c.x - s * 0.45, c.y), pos2(c.x - s * 0.05, c.y - s * 0.40)], st);
    p.line_segment([pos2(c.x - s * 0.45, c.y), pos2(c.x - s * 0.05, c.y + s * 0.40)], st);
}

pub fn paint_arrow_right(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x - s * 0.45, c.y), pos2(c.x + s * 0.45, c.y)], st);
    p.line_segment([pos2(c.x + s * 0.45, c.y), pos2(c.x + s * 0.05, c.y - s * 0.40)], st);
    p.line_segment([pos2(c.x + s * 0.45, c.y), pos2(c.x + s * 0.05, c.y + s * 0.40)], st);
}

pub fn paint_chevron_up(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x - s * 0.42, c.y + s * 0.2), pos2(c.x, c.y - s * 0.24)], st);
    p.line_segment([pos2(c.x, c.y - s * 0.24), pos2(c.x + s * 0.42, c.y + s * 0.2)], st);
}

pub fn paint_chevron_down(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x - s * 0.42, c.y - s * 0.2), pos2(c.x, c.y + s * 0.24)], st);
    p.line_segment([pos2(c.x, c.y + s * 0.24), pos2(c.x + s * 0.42, c.y - s * 0.2)], st);
}

pub fn paint_plus(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x - s * 0.45, c.y), pos2(c.x + s * 0.45, c.y)], st);
    p.line_segment([pos2(c.x, c.y - s * 0.45), pos2(c.x, c.y + s * 0.45)], st);
}

pub fn paint_minus(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.5, col);
    p.line_segment([pos2(c.x - s * 0.42, c.y), pos2(c.x + s * 0.42, c.y)], st);
}

pub fn paint_close(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let r = s * 0.36;
    p.line_segment([pos2(c.x - r, c.y - r), pos2(c.x + r, c.y + r)], st);
    p.line_segment([pos2(c.x + r, c.y - r), pos2(c.x - r, c.y + r)], st);
}

pub fn paint_sidebar_toggle(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = Rect::from_center_size(c, vec2(s, s * 0.8));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    let x = r.min.x + r.width() * 0.34;
    p.line_segment([pos2(x, r.min.y), pos2(x, r.max.y)], st);
}

pub fn paint_inspector_toggle(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = Rect::from_center_size(c, vec2(s, s * 0.8));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    let x = r.max.x - r.width() * 0.34;
    p.line_segment([pos2(x, r.min.y), pos2(x, r.max.y)], st);
}

#[allow(dead_code)]
pub fn paint_pin(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    p.line_segment([pos2(c.x - s * 0.25, c.y - s * 0.35), pos2(c.x + s * 0.35, c.y - s * 0.25)], st);
    p.line_segment([pos2(c.x + s * 0.35, c.y - s * 0.25), pos2(c.x + s * 0.08, c.y + s * 0.16)], st);
    p.line_segment([pos2(c.x - s * 0.25, c.y - s * 0.35), pos2(c.x - s * 0.16, c.y + s * 0.08)], st);
    p.line_segment([pos2(c.x - s * 0.22, c.y + s * 0.06), pos2(c.x + s * 0.14, c.y + s * 0.22)], st);
    p.line_segment([pos2(c.x - s * 0.04, c.y + s * 0.14), pos2(c.x - s * 0.32, c.y + s * 0.42)], st);
}

pub fn paint_search(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.45, col);
    let cc = pos2(c.x - s * 0.1, c.y - s * 0.1);
    p.circle_stroke(cc, s * 0.34, st);
    p.line_segment([pos2(cc.x + s * 0.24, cc.y + s * 0.24), pos2(c.x + s * 0.44, c.y + s * 0.44)], st);
}

pub fn paint_filter_funnel(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let l = c.x - s * 0.42;
    let r = c.x + s * 0.42;
    let t = c.y - s * 0.32;
    let m = c.y + s * 0.04;
    let b = c.y + s * 0.40;
    p.line_segment([pos2(l, t), pos2(r, t)], st);
    p.line_segment([pos2(l, t), pos2(c.x - s * 0.1, m)], st);
    p.line_segment([pos2(r, t), pos2(c.x + s * 0.1, m)], st);
    p.line_segment([pos2(c.x - s * 0.1, m), pos2(c.x - s * 0.1, b)], st);
    p.line_segment([pos2(c.x + s * 0.1, m), pos2(c.x + s * 0.1, b * 0.85 + m * 0.15)], st);
}

pub fn paint_sliders(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    for (dy, kx) in [(-0.28_f32, -0.15_f32), (0.0, 0.20), (0.28, -0.05)] {
        let y = c.y + dy * s;
        p.line_segment([pos2(c.x - s * 0.44, y), pos2(c.x + s * 0.44, y)], st);
        p.circle_filled(pos2(c.x + kx * s, y), 2.0, col);
    }
}

pub fn paint_waveform(p: &Painter, c: Pos2, s: f32, col: Color32, time: f64, animated: bool) {
    let heights = [0.42_f32, 0.85, 0.62, 0.34];
    for (i, base) in heights.into_iter().enumerate() {
        let x = c.x - s * 0.42 + (i as f32) * (s * 0.28);
        let h = if animated {
            (0.28 + ((time * 7.0 + i as f64 * 1.1).sin().abs() as f32) * 0.72) * s
        } else {
            base * s
        };
        p.line_segment([pos2(x, c.y - h * 0.5), pos2(x, c.y + h * 0.5)], Stroke::new(1.5, col));
    }
}

pub fn paint_mic(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let body = Rect::from_center_size(pos2(c.x, c.y - s * 0.14), vec2(s * 0.36, s * 0.54));
    p.rect_stroke(body, CornerRadius::same(4), st, StrokeKind::Inside);
    p.line_segment([pos2(c.x - s * 0.30, c.y + s * 0.04), pos2(c.x - s * 0.24, c.y + s * 0.24)], st);
    p.line_segment([pos2(c.x - s * 0.24, c.y + s * 0.24), pos2(c.x + s * 0.24, c.y + s * 0.24)], st);
    p.line_segment([pos2(c.x + s * 0.24, c.y + s * 0.24), pos2(c.x + s * 0.30, c.y + s * 0.04)], st);
    p.line_segment([pos2(c.x, c.y + s * 0.24), pos2(c.x, c.y + s * 0.44)], st);
}

pub fn paint_send_arrow(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.8, col);
    p.line_segment([pos2(c.x, c.y + s * 0.38), pos2(c.x, c.y - s * 0.36)], st);
    p.line_segment([pos2(c.x, c.y - s * 0.36), pos2(c.x - s * 0.32, c.y - s * 0.04)], st);
    p.line_segment([pos2(c.x, c.y - s * 0.36), pos2(c.x + s * 0.32, c.y - s * 0.04)], st);
}

pub fn paint_stop_square(p: &Painter, c: Pos2, s: f32, col: Color32) {
    p.rect_filled(Rect::from_center_size(c, vec2(s * 0.65, s * 0.65)), CornerRadius::same(2), col);
}

pub fn paint_sparkle(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let r = s * 0.5;
    let pts = vec![
        pos2(c.x, c.y - r),
        pos2(c.x + r * 0.24, c.y - r * 0.24),
        pos2(c.x + r, c.y),
        pos2(c.x + r * 0.24, c.y + r * 0.24),
        pos2(c.x, c.y + r),
        pos2(c.x - r * 0.24, c.y + r * 0.24),
        pos2(c.x - r, c.y),
        pos2(c.x - r * 0.24, c.y - r * 0.24),
    ];
    p.add(Shape::convex_polygon(pts, col, Stroke::NONE));
}

pub fn paint_workflow_branch(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let p1 = pos2(c.x - s * 0.36, c.y - s * 0.26);
    let p2 = pos2(c.x + s * 0.36, c.y - s * 0.26);
    let p3 = pos2(c.x - s * 0.36, c.y + s * 0.26);
    let p4 = pos2(c.x + s * 0.36, c.y + s * 0.26);
    p.line_segment([p1, p2], st);
    p.line_segment([p3, p4], st);
    p.line_segment([pos2(c.x - s * 0.08, c.y - s * 0.26), pos2(c.x + s * 0.08, c.y + s * 0.26)], st);
    p.circle_filled(p1, 1.8, col);
    p.circle_filled(p4, 1.8, col);
}

pub fn paint_grid(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let off = s * 0.24;
    let sq = s * 0.34;
    for dx in [-off, off] {
        for dy in [-off, off] {
            p.rect_stroke(Rect::from_center_size(pos2(c.x + dx, c.y + dy), vec2(sq, sq)), CornerRadius::same(1), st, StrokeKind::Inside);
        }
    }
}

pub fn paint_lightning(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let pts = [
        pos2(c.x + s * 0.08, c.y - s * 0.45),
        pos2(c.x - s * 0.28, c.y + s * 0.04),
        pos2(c.x + s * 0.04, c.y + s * 0.04),
        pos2(c.x - s * 0.12, c.y + s * 0.45),
    ];
    for w in pts.windows(2) {
        p.line_segment([w[0], w[1]], Stroke::new(1.5, col));
    }
}

pub fn paint_calendar_badge(p: &Painter, c: Pos2, s: f32) {
    let amber = Color32::from_rgb(0xF5, 0x9E, 0x0B);
    let r = Rect::from_center_size(c, vec2(s, s * 0.92));
    p.rect_filled(r, CornerRadius::same(3), Color32::from_rgba_unmultiplied(0xF5, 0x9E, 0x0B, 42));
    p.rect_stroke(r, CornerRadius::same(3), Stroke::new(1.2, amber), StrokeKind::Inside);
    p.line_segment([pos2(r.min.x + 1.0, r.min.y + r.height() * 0.36), pos2(r.max.x - 1.0, r.min.y + r.height() * 0.36)], Stroke::new(1.2, amber));
    p.circle_filled(pos2(c.x - s * 0.2, c.y + s * 0.14), 1.3, amber);
    p.circle_filled(pos2(c.x + s * 0.2, c.y + s * 0.14), 1.3, amber);
}

pub fn paint_robot(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = Rect::from_center_size(pos2(c.x, c.y + s * 0.06), vec2(s * 0.88, s * 0.68));
    p.rect_stroke(r, CornerRadius::same(3), st, StrokeKind::Inside);
    p.circle_filled(pos2(c.x - s * 0.18, c.y + s * 0.06), 1.3, col);
    p.circle_filled(pos2(c.x + s * 0.18, c.y + s * 0.06), 1.3, col);
    p.line_segment([pos2(c.x, r.min.y), pos2(c.x, r.min.y - s * 0.2)], st);
}

pub fn paint_paper_plane(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let tip = pos2(c.x + s * 0.44, c.y - s * 0.36);
    let left = pos2(c.x - s * 0.44, c.y - s * 0.02);
    let bot = pos2(c.x + s * 0.04, c.y + s * 0.42);
    let mid = pos2(c.x - s * 0.04, c.y + s * 0.04);
    p.line_segment([left, tip], st);
    p.line_segment([tip, bot], st);
    p.line_segment([bot, mid], st);
    p.line_segment([mid, left], st);
    p.line_segment([mid, tip], st);
}

pub fn paint_bell_badge(p: &Painter, c: Pos2, s: f32) {
    let blue = Color32::from_rgb(0x60, 0xA5, 0xFA);
    let bg = Color32::from_rgba_unmultiplied(0x3B, 0x82, 0xF6, 44);
    p.circle_filled(c, s * 0.56, bg);
    let st = Stroke::new(1.3, blue);
    p.line_segment([pos2(c.x - s * 0.26, c.y + s * 0.16), pos2(c.x + s * 0.26, c.y + s * 0.16)], st);
    p.line_segment([pos2(c.x - s * 0.20, c.y + s * 0.16), pos2(c.x - s * 0.14, c.y - s * 0.18)], st);
    p.line_segment([pos2(c.x + s * 0.20, c.y + s * 0.16), pos2(c.x + s * 0.14, c.y - s * 0.18)], st);
    p.line_segment([pos2(c.x - s * 0.14, c.y - s * 0.18), pos2(c.x + s * 0.14, c.y - s * 0.18)], st);
    p.circle_filled(pos2(c.x, c.y + s * 0.28), 1.4, blue);
}

pub fn paint_play(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let pts = vec![
        pos2(c.x - s * 0.30, c.y - s * 0.38),
        pos2(c.x + s * 0.38, c.y),
        pos2(c.x - s * 0.30, c.y + s * 0.38),
    ];
    p.add(Shape::convex_polygon(pts, Color32::TRANSPARENT, Stroke::new(1.4, col)));
}

pub fn paint_pause(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.6, col);
    p.line_segment([pos2(c.x - s * 0.2, c.y - s * 0.34), pos2(c.x - s * 0.2, c.y + s * 0.34)], st);
    p.line_segment([pos2(c.x + s * 0.2, c.y - s * 0.34), pos2(c.x + s * 0.2, c.y + s * 0.34)], st);
}

pub fn paint_pointer(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let pts = vec![
        pos2(c.x - s * 0.28, c.y - s * 0.42),
        pos2(c.x + s * 0.38, c.y + s * 0.04),
        pos2(c.x + s * 0.02, c.y + s * 0.12),
        pos2(c.x - s * 0.18, c.y + s * 0.44),
    ];
    p.add(Shape::convex_polygon(pts, Color32::TRANSPARENT, Stroke::new(1.35, col)));
}

pub fn paint_hand(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    p.rect_stroke(Rect::from_center_size(pos2(c.x, c.y + s * 0.14), vec2(s * 0.56, s * 0.48)), CornerRadius::same(3), st, StrokeKind::Inside);
    for dx in [-0.18_f32, 0.0, 0.18] {
        p.line_segment([pos2(c.x + dx * s, c.y - s * 0.10), pos2(c.x + dx * s, c.y - s * 0.40)], st);
    }
}

pub fn paint_pencil(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    p.line_segment([pos2(c.x - s * 0.34, c.y + s * 0.34), pos2(c.x + s * 0.30, c.y - s * 0.30)], st);
    p.line_segment([pos2(c.x - s * 0.34, c.y + s * 0.34), pos2(c.x - s * 0.40, c.y + s * 0.40)], Stroke::new(2.0, col));
    p.line_segment([pos2(c.x + s * 0.16, c.y - s * 0.40), pos2(c.x + s * 0.40, c.y - s * 0.16)], st);
}

pub fn paint_sticky_note(p: &Painter, c: Pos2, s: f32, fill: Color32) {
    let r = Rect::from_center_size(c, vec2(s * 0.88, s * 0.88));
    p.rect_filled(r, CornerRadius::same(3), fill);
    p.line_segment([pos2(r.max.x - 4.0, r.max.y), pos2(r.max.x, r.max.y - 4.0)], Stroke::new(1.2, Color32::from_black_alpha(90)));
}

pub fn paint_comment(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let r = Rect::from_center_size(pos2(c.x, c.y - s * 0.05), vec2(s * 0.88, s * 0.66));
    p.rect_filled(r, CornerRadius::same(4), col);
    let tail = vec![
        pos2(r.min.x + 3.0, r.max.y - 1.0),
        pos2(r.min.x + 2.0, r.max.y + 4.0),
        pos2(r.min.x + 7.5, r.max.y - 1.0),
    ];
    p.add(Shape::convex_polygon(tail, col, Stroke::NONE));
}

pub fn paint_fit_view(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let h = s * 0.38;
    let l = s * 0.18;
    p.line_segment([pos2(c.x - h, c.y - h), pos2(c.x - h + l, c.y - h)], st);
    p.line_segment([pos2(c.x - h, c.y - h), pos2(c.x - h, c.y - h + l)], st);
    p.line_segment([pos2(c.x + h, c.y - h), pos2(c.x + h - l, c.y - h)], st);
    p.line_segment([pos2(c.x + h, c.y - h), pos2(c.x + h, c.y - h + l)], st);
    p.line_segment([pos2(c.x - h, c.y + h), pos2(c.x - h + l, c.y + h)], st);
    p.line_segment([pos2(c.x - h, c.y + h), pos2(c.x - h, c.y + h - l)], st);
    p.line_segment([pos2(c.x + h, c.y + h), pos2(c.x + h - l, c.y + h)], st);
    p.line_segment([pos2(c.x + h, c.y + h), pos2(c.x + h, c.y + h - l)], st);
}

pub fn paint_minimap(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let r = Rect::from_center_size(c, vec2(s * 0.94, s * 0.72));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    p.rect_filled(Rect::from_min_size(r.min + vec2(3.0, 3.0), vec2(4.0, 3.0)), CornerRadius::same(1), col);
}

pub fn paint_code_brackets(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.45, col);
    // Left <
    p.line_segment([pos2(c.x - s * 0.14, c.y - s * 0.30), pos2(c.x - s * 0.44, c.y)], st);
    p.line_segment([pos2(c.x - s * 0.44, c.y), pos2(c.x - s * 0.14, c.y + s * 0.30)], st);
    // Right >
    p.line_segment([pos2(c.x + s * 0.14, c.y - s * 0.30), pos2(c.x + s * 0.44, c.y)], st);
    p.line_segment([pos2(c.x + s * 0.44, c.y), pos2(c.x + s * 0.14, c.y + s * 0.30)], st);
}

pub fn paint_monitor(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let screen = Rect::from_center_size(pos2(c.x, c.y - s * 0.10), vec2(s * 0.96, s * 0.66));
    p.rect_stroke(screen, CornerRadius::same(2), st, StrokeKind::Inside);
    // Stand neck
    p.line_segment([pos2(c.x, screen.max.y), pos2(c.x, screen.max.y + s * 0.18)], st);
    // Stand base
    p.line_segment(
        [
            pos2(c.x - s * 0.24, screen.max.y + s * 0.18),
            pos2(c.x + s * 0.24, screen.max.y + s * 0.18),
        ],
        st,
    );
}

pub fn paint_copy(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let front = Rect::from_center_size(pos2(c.x + s * 0.12, c.y + s * 0.12), vec2(s * 0.58, s * 0.62));
    let back_min = pos2(front.min.x - s * 0.24, front.min.y - s * 0.22);
    p.rect_stroke(front, CornerRadius::same(2), st, StrokeKind::Inside);
    p.line_segment([back_min, pos2(back_min.x + front.width() * 0.78, back_min.y)], st);
    p.line_segment([back_min, pos2(back_min.x, back_min.y + front.height() * 0.78)], st);
}

pub fn paint_check(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.6, col);
    let p1 = pos2(c.x - s * 0.34, c.y + s * 0.02);
    let p2 = pos2(c.x - s * 0.08, c.y + s * 0.28);
    let p3 = pos2(c.x + s * 0.36, c.y - s * 0.26);
    p.line_segment([p1, p2], st);
    p.line_segment([p2, p3], st);
}

#[allow(dead_code)]
pub fn paint_retry(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = s * 0.36;
    let steps = 16;
    let start = -0.35_f32;
    let sweep = std::f32::consts::TAU * 0.78;
    let pts: Vec<Pos2> = (0..=steps)
        .map(|i| {
            let a = start + (i as f32 / steps as f32) * sweep;
            pos2(c.x + a.cos() * r, c.y + a.sin() * r)
        })
        .collect();
    for w in pts.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
    let tip = pos2(c.x + start.cos() * r, c.y + start.sin() * r);
    p.line_segment([tip, pos2(tip.x - s * 0.22, tip.y - s * 0.02)], st);
    p.line_segment([tip, pos2(tip.x + s * 0.02, tip.y - s * 0.22)], st);
}

pub fn paint_refresh(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = s * 0.34;
    let draw_arc = |start: f32, sweep: f32| {
        let steps = 10;
        let pts: Vec<Pos2> = (0..=steps)
            .map(|i| {
                let a = start + (i as f32 / steps as f32) * sweep;
                pos2(c.x + a.cos() * r, c.y + a.sin() * r)
            })
            .collect();
        for w in pts.windows(2) {
            p.line_segment([w[0], w[1]], st);
        }
        pts
    };
    let top = draw_arc(-2.6, 2.0);
    if let Some(&tip) = top.last() {
        p.line_segment([tip, pos2(tip.x - s * 0.16, tip.y - s * 0.08)], st);
        p.line_segment([tip, pos2(tip.x + s * 0.06, tip.y - s * 0.18)], st);
    }
    let bot = draw_arc(0.54, 2.0);
    if let Some(&tip) = bot.last() {
        p.line_segment([tip, pos2(tip.x + s * 0.16, tip.y + s * 0.08)], st);
        p.line_segment([tip, pos2(tip.x - s * 0.06, tip.y + s * 0.18)], st);
    }
}

pub fn paint_trash(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let top_y = c.y - s * 0.24;
    let bot_y = c.y + s * 0.38;
    // Lid
    p.line_segment([pos2(c.x - s * 0.36, top_y), pos2(c.x + s * 0.36, top_y)], st);
    p.line_segment([pos2(c.x - s * 0.14, top_y), pos2(c.x - s * 0.10, top_y - s * 0.14)], st);
    p.line_segment([pos2(c.x - s * 0.10, top_y - s * 0.14), pos2(c.x + s * 0.10, top_y - s * 0.14)], st);
    p.line_segment([pos2(c.x + s * 0.10, top_y - s * 0.14), pos2(c.x + s * 0.14, top_y)], st);
    // Body
    let l = c.x - s * 0.26;
    let r = c.x + s * 0.26;
    p.line_segment([pos2(l, top_y), pos2(l + s * 0.04, bot_y)], st);
    p.line_segment([pos2(r, top_y), pos2(r - s * 0.04, bot_y)], st);
    p.line_segment([pos2(l + s * 0.04, bot_y), pos2(r - s * 0.04, bot_y)], st);
    // Inner lines
    p.line_segment([pos2(c.x - s * 0.08, top_y + s * 0.14), pos2(c.x - s * 0.06, bot_y - s * 0.12)], st);
    p.line_segment([pos2(c.x + s * 0.08, top_y + s * 0.14), pos2(c.x + s * 0.06, bot_y - s * 0.12)], st);
}

pub fn paint_external_link(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let box_r = Rect::from_min_max(pos2(c.x - s * 0.36, c.y - s * 0.16), pos2(c.x + s * 0.18, c.y + s * 0.38));
    p.line_segment([pos2(box_r.min.x, box_r.min.y), pos2(box_r.min.x, box_r.max.y)], st);
    p.line_segment([pos2(box_r.min.x, box_r.max.y), pos2(box_r.max.x, box_r.max.y)], st);
    p.line_segment([pos2(box_r.max.x, box_r.max.y), pos2(box_r.max.x, c.y + s * 0.04)], st);
    p.line_segment([pos2(box_r.min.x, box_r.min.y), pos2(c.x - s * 0.02, box_r.min.y)], st);
    let tip = pos2(c.x + s * 0.38, c.y - s * 0.36);
    p.line_segment([pos2(c.x - s * 0.08, c.y + s * 0.10), tip], st);
    p.line_segment([tip, pos2(tip.x - s * 0.28, tip.y)], st);
    p.line_segment([tip, pos2(tip.x, tip.y + s * 0.28)], st);
}

pub fn paint_cpu(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.25, col);
    let body = Rect::from_center_size(c, vec2(s * 0.56, s * 0.56));
    p.rect_stroke(body, CornerRadius::same(2), st, StrokeKind::Inside);
    p.rect_stroke(Rect::from_center_size(c, vec2(s * 0.24, s * 0.24)), CornerRadius::same(1), st, StrokeKind::Inside);
    for off in [-0.14_f32, 0.14] {
        let d = off * s;
        p.line_segment([pos2(c.x + d, body.min.y), pos2(c.x + d, body.min.y - s * 0.16)], st);
        p.line_segment([pos2(c.x + d, body.max.y), pos2(c.x + d, body.max.y + s * 0.16)], st);
        p.line_segment([pos2(body.min.x, c.y + d), pos2(body.min.x - s * 0.16, c.y + d)], st);
        p.line_segment([pos2(body.max.x, c.y + d), pos2(body.max.x + s * 0.16, c.y + d)], st);
    }
}

pub fn paint_memory(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.25, col);
    let body = Rect::from_center_size(pos2(c.x, c.y - s * 0.06), vec2(s * 0.88, s * 0.44));
    p.rect_stroke(body, CornerRadius::same(2), st, StrokeKind::Inside);
    for dx in [-0.22_f32, 0.0, 0.22] {
        let chip = Rect::from_center_size(pos2(c.x + dx * s, body.center().y), vec2(s * 0.12, s * 0.18));
        p.rect_filled(chip, CornerRadius::same(1), col);
        p.line_segment([pos2(c.x + dx * s, body.max.y), pos2(c.x + dx * s, body.max.y + s * 0.16)], st);
    }
}

pub fn paint_storage(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.25, col);
    let top = Rect::from_center_size(pos2(c.x, c.y - s * 0.20), vec2(s * 0.78, s * 0.30));
    let bot = Rect::from_center_size(pos2(c.x, c.y + s * 0.20), vec2(s * 0.78, s * 0.30));
    p.rect_stroke(top, CornerRadius::same(2), st, StrokeKind::Inside);
    p.rect_stroke(bot, CornerRadius::same(2), st, StrokeKind::Inside);
    p.circle_filled(pos2(top.min.x + s * 0.16, top.center().y), 1.3, col);
    p.circle_filled(pos2(bot.min.x + s * 0.16, bot.center().y), 1.3, col);
    p.line_segment([pos2(top.max.x - s * 0.28, top.center().y), pos2(top.max.x - s * 0.12, top.center().y)], st);
    p.line_segment([pos2(bot.max.x - s * 0.28, bot.center().y), pos2(bot.max.x - s * 0.12, bot.center().y)], st);
}

pub fn paint_lock(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let body = Rect::from_center_size(pos2(c.x, c.y + s * 0.14), vec2(s * 0.72, s * 0.52));
    p.rect_stroke(body, CornerRadius::same(3), st, StrokeKind::Inside);
    let arc_c = pos2(c.x, body.min.y);
    let r = s * 0.20;
    let pts: Vec<Pos2> = (0..=10)
        .map(|i| {
            let a = std::f32::consts::PI + (i as f32 / 10.0) * std::f32::consts::PI;
            pos2(arc_c.x + a.cos() * r, arc_c.y - r * 0.35 + a.sin() * r)
        })
        .collect();
    p.line_segment([pos2(arc_c.x - r, body.min.y), pts[0]], st);
    p.line_segment([pos2(arc_c.x + r, body.min.y), *pts.last().unwrap()], st);
    for w in pts.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
    p.circle_filled(pos2(c.x, body.center().y), s * 0.07, col);
}

pub fn paint_shield_check(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let pts = vec![
        pos2(c.x, c.y - s * 0.44),
        pos2(c.x + s * 0.36, c.y - s * 0.28),
        pos2(c.x + s * 0.32, c.y + s * 0.08),
        pos2(c.x, c.y + s * 0.44),
        pos2(c.x - s * 0.32, c.y + s * 0.08),
        pos2(c.x - s * 0.36, c.y - s * 0.28),
    ];
    p.add(Shape::closed_line(pts, st));
    let ck = Stroke::new(1.35, col);
    p.line_segment([pos2(c.x - s * 0.16, c.y), pos2(c.x - s * 0.03, c.y + s * 0.14)], ck);
    p.line_segment([pos2(c.x - s * 0.03, c.y + s * 0.14), pos2(c.x + s * 0.19, c.y - s * 0.12)], ck);
}

pub fn paint_credit_card(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let r = Rect::from_center_size(c, vec2(s * 0.90, s * 0.62));
    p.rect_stroke(r, CornerRadius::same(3), st, StrokeKind::Inside);
    let stripe_y = r.min.y + r.height() * 0.34;
    p.line_segment([pos2(r.min.x, stripe_y), pos2(r.max.x, stripe_y)], Stroke::new(1.5, col));
    p.line_segment(
        [
            pos2(r.min.x + s * 0.14, r.max.y - s * 0.16),
            pos2(r.min.x + s * 0.38, r.max.y - s * 0.16),
        ],
        st,
    );
}

pub fn paint_key(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let head = pos2(c.x - s * 0.20, c.y + s * 0.16);
    p.circle_stroke(head, s * 0.22, st);
    let tip = pos2(c.x + s * 0.40, c.y - s * 0.40);
    let start = pos2(head.x + s * 0.15, head.y - s * 0.15);
    p.line_segment([start, tip], st);
    p.line_segment([pos2(tip.x - s * 0.10, tip.y + s * 0.10), pos2(tip.x + s * 0.04, tip.y + s * 0.24)], st);
    p.line_segment([pos2(tip.x - s * 0.22, tip.y + s * 0.22), pos2(tip.x - s * 0.10, tip.y + s * 0.34)], st);
}

pub fn paint_user(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    p.circle_stroke(pos2(c.x, c.y - s * 0.18), s * 0.20, st);
    let pts: Vec<Pos2> = (0..=10)
        .map(|i| {
            let a = std::f32::consts::PI + (i as f32 / 10.0) * std::f32::consts::PI;
            pos2(c.x + a.cos() * s * 0.34, c.y + s * 0.38 + a.sin() * s * 0.26)
        })
        .collect();
    for w in pts.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
}

pub fn paint_file_text(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let r = Rect::from_center_size(c, vec2(s * 0.68, s * 0.86));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    for dy in [-0.14_f32, 0.04, 0.22] {
        let y = c.y + dy * s;
        let end_x = if dy > 0.15 { r.max.x - s * 0.20 } else { r.max.x - s * 0.12 };
        p.line_segment([pos2(r.min.x + s * 0.12, y), pos2(end_x, y)], st);
    }
}

pub fn paint_link(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let r1 = Rect::from_center_size(pos2(c.x - s * 0.18, c.y + s * 0.08), vec2(s * 0.48, s * 0.30));
    let r2 = Rect::from_center_size(pos2(c.x + s * 0.18, c.y - s * 0.08), vec2(s * 0.48, s * 0.30));
    p.rect_stroke(r1, CornerRadius::same(6), st, StrokeKind::Inside);
    p.rect_stroke(r2, CornerRadius::same(6), st, StrokeKind::Inside);
}

#[allow(dead_code)]
pub fn paint_plug(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let body = Rect::from_center_size(pos2(c.x, c.y + s * 0.06), vec2(s * 0.56, s * 0.40));
    p.rect_stroke(body, CornerRadius::same(4), st, StrokeKind::Inside);
    p.line_segment([pos2(c.x - s * 0.14, body.min.y), pos2(c.x - s * 0.14, body.min.y - s * 0.24)], st);
    p.line_segment([pos2(c.x + s * 0.14, body.min.y), pos2(c.x + s * 0.14, body.min.y - s * 0.24)], st);
    p.line_segment([pos2(c.x, body.max.y), pos2(c.x, body.max.y + s * 0.20)], st);
}

pub fn paint_eye(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let w = s * 0.44;
    let h = s * 0.26;
    let top: Vec<Pos2> = (0..=8)
        .map(|i| {
            let t = i as f32 / 8.0;
            let x = c.x - w + t * w * 2.0;
            let y = c.y - (t * std::f32::consts::PI).sin() * h;
            pos2(x, y)
        })
        .collect();
    let bot: Vec<Pos2> = (0..=8)
        .map(|i| {
            let t = i as f32 / 8.0;
            let x = c.x - w + t * w * 2.0;
            let y = c.y + (t * std::f32::consts::PI).sin() * h;
            pos2(x, y)
        })
        .collect();
    for pair in top.windows(2) {
        p.line_segment([pair[0], pair[1]], st);
    }
    for pair in bot.windows(2) {
        p.line_segment([pair[0], pair[1]], st);
    }
    p.circle_stroke(c, s * 0.13, st);
}

pub fn paint_eye_off(p: &Painter, c: Pos2, s: f32, col: Color32) {
    paint_eye(p, c, s, col);
    let d = s * 0.36;
    p.line_segment([pos2(c.x - d, c.y + d), pos2(c.x + d, c.y - d)], Stroke::new(1.4, col));
}

#[allow(dead_code)]
pub fn paint_globe(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let r = s * 0.40;
    p.circle_stroke(c, r, st);
    p.line_segment([pos2(c.x - r, c.y), pos2(c.x + r, c.y)], st);
    let rx = r * 0.46;
    let left: Vec<Pos2> = (0..=10)
        .map(|i| {
            let a = -std::f32::consts::FRAC_PI_2 + (i as f32 / 10.0) * std::f32::consts::PI;
            pos2(c.x - a.cos() * rx, c.y + a.sin() * r)
        })
        .collect();
    let right: Vec<Pos2> = (0..=10)
        .map(|i| {
            let a = -std::f32::consts::FRAC_PI_2 + (i as f32 / 10.0) * std::f32::consts::PI;
            pos2(c.x + a.cos() * rx, c.y + a.sin() * r)
        })
        .collect();
    for w in left.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
    for w in right.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
}

pub fn paint_sun(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let r = s * 0.22;
    p.circle_stroke(c, r, st);
    let r_in = s * 0.34;
    let r_out = s * 0.46;
    for i in 0..8 {
        let a = i as f32 * std::f32::consts::FRAC_PI_4;
        p.line_segment(
            [
                pos2(c.x + a.cos() * r_in, c.y + a.sin() * r_in),
                pos2(c.x + a.cos() * r_out, c.y + a.sin() * r_out),
            ],
            st,
        );
    }
}

pub fn paint_moon(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let r = s * 0.36;
    let mut pts = Vec::with_capacity(18);
    // Outer crescent arc
    for i in 0..=14 {
        let t = i as f32 / 14.0;
        let a = -0.35 + t * (std::f32::consts::TAU * 0.68);
        pts.push(pos2(c.x + a.cos() * r, c.y + a.sin() * r));
    }
    // Inner cutout arc (backwards)
    let ic = pos2(c.x + s * 0.14, c.y - s * 0.11);
    let ir = r * 0.78;
    let start = pts[0];
    let end = *pts.last().unwrap();
    let a0 = (end.y - ic.y).atan2(end.x - ic.x);
    let a1 = (start.y - ic.y).atan2(start.x - ic.x);
    let mut delta = a1 - a0;
    while delta > std::f32::consts::PI {
        delta -= std::f32::consts::TAU;
    }
    while delta < -std::f32::consts::PI {
        delta += std::f32::consts::TAU;
    }
    for i in 1..10 {
        let t = i as f32 / 10.0;
        let a = a0 + delta * t;
        pts.push(pos2(ic.x + a.cos() * ir, ic.y + a.sin() * ir));
    }
    pts.push(start);
    for w in pts.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
}

pub fn paint_mic_off(p: &Painter, c: Pos2, s: f32, col: Color32) {
    paint_mic(p, c, s, col);
    let d = s * 0.40;
    p.line_segment([pos2(c.x - d, c.y + d), pos2(c.x + d, c.y - d)], Stroke::new(1.5, col));
}

pub fn paint_phone_off(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.7, col);
    let w = s * 0.44;
    let y = c.y - s * 0.04;
    p.line_segment([pos2(c.x - w, y + s * 0.12), pos2(c.x - w * 0.45, y - s * 0.06)], st);
    p.line_segment([pos2(c.x - w * 0.45, y - s * 0.06), pos2(c.x + w * 0.45, y - s * 0.06)], st);
    p.line_segment([pos2(c.x + w * 0.45, y - s * 0.06), pos2(c.x + w, y + s * 0.12)], st);
    p.line_segment([pos2(c.x - w * 0.85, y + s * 0.12), pos2(c.x - w * 0.55, y + s * 0.22)], st);
    p.line_segment([pos2(c.x + w * 0.85, y + s * 0.12), pos2(c.x + w * 0.55, y + s * 0.22)], st);
}

pub fn paint_volume(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let pts = vec![
        pos2(c.x - s * 0.36, c.y - s * 0.16),
        pos2(c.x - s * 0.18, c.y - s * 0.16),
        pos2(c.x + s * 0.04, c.y - s * 0.34),
        pos2(c.x + s * 0.04, c.y + s * 0.34),
        pos2(c.x - s * 0.18, c.y + s * 0.16),
        pos2(c.x - s * 0.36, c.y + s * 0.16),
    ];
    p.add(Shape::closed_line(pts, st));
    let w1: Vec<Pos2> = (0..=6)
        .map(|i| {
            let a = -0.75 + (i as f32 / 6.0) * 1.5;
            pos2(c.x + s * 0.08 + a.cos() * s * 0.18, c.y + a.sin() * s * 0.18)
        })
        .collect();
    let w2: Vec<Pos2> = (0..=6)
        .map(|i| {
            let a = -0.78 + (i as f32 / 6.0) * 1.56;
            pos2(c.x + s * 0.10 + a.cos() * s * 0.32, c.y + a.sin() * s * 0.32)
        })
        .collect();
    for w in w1.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
    for w in w2.windows(2) {
        p.line_segment([w[0], w[1]], st);
    }
}

pub fn paint_volume_off(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    let pts = vec![
        pos2(c.x - s * 0.36, c.y - s * 0.16),
        pos2(c.x - s * 0.18, c.y - s * 0.16),
        pos2(c.x + s * 0.04, c.y - s * 0.34),
        pos2(c.x + s * 0.04, c.y + s * 0.34),
        pos2(c.x - s * 0.18, c.y + s * 0.16),
        pos2(c.x - s * 0.36, c.y + s * 0.16),
    ];
    p.add(Shape::closed_line(pts, st));
    let cx = c.x + s * 0.24;
    let d = s * 0.15;
    p.line_segment([pos2(cx - d, c.y - d), pos2(cx + d, c.y + d)], st);
    p.line_segment([pos2(cx + d, c.y - d), pos2(cx - d, c.y + d)], st);
}

#[allow(dead_code)]
pub fn paint_wand(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.4, col);
    let d = s * 0.34;
    p.line_segment([pos2(c.x - d, c.y + d), pos2(c.x + d, c.y - d)], st);
    paint_sparkle(p, pos2(c.x - s * 0.20, c.y - s * 0.22), s * 0.30, col);
    paint_sparkle(p, pos2(c.x + s * 0.28, c.y + s * 0.16), s * 0.22, col);
}

pub fn paint_terminal(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let r = Rect::from_center_size(c, vec2(s * 0.88, s * 0.72));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    let px = c.x - s * 0.22;
    let py = c.y - s * 0.02;
    p.line_segment([pos2(px, py - s * 0.14), pos2(px + s * 0.16, py)], st);
    p.line_segment([pos2(px + s * 0.16, py), pos2(px, py + s * 0.14)], st);
    p.line_segment([pos2(c.x + s * 0.02, c.y + s * 0.14), pos2(c.x + s * 0.26, c.y + s * 0.14)], st);
}

pub fn paint_folder(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let w = s * 0.86;
    let h = s * 0.66;
    let left = c.x - w * 0.5;
    let right = c.x + w * 0.5;
    let top = c.y - h * 0.5;
    let bottom = c.y + h * 0.5;
    let tab_x = left + w * 0.36;
    let notch_y = top + h * 0.24;
    p.add(eframe::egui::Shape::closed_line(
        vec![
            pos2(left, top),
            pos2(tab_x, top),
            pos2(tab_x + w * 0.10, notch_y),
            pos2(right, notch_y),
            pos2(right, bottom),
            pos2(left, bottom),
        ],
        st,
    ));
}

pub fn paint_mail(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.3, col);
    let r = Rect::from_center_size(c, vec2(s * 0.88, s * 0.64));
    p.rect_stroke(r, CornerRadius::same(2), st, StrokeKind::Inside);
    p.line_segment([pos2(r.min.x + 1.0, r.min.y + 1.5), pos2(c.x, c.y + s * 0.04)], st);
    p.line_segment([pos2(c.x, c.y + s * 0.04), pos2(r.max.x - 1.0, r.min.y + 1.5)], st);
}

pub fn paint_thumbs_up(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    // Left cuff
    let cuff = Rect::from_min_max(
        pos2(c.x - s * 0.44, c.y - s * 0.04),
        pos2(c.x - s * 0.22, c.y + s * 0.40),
    );
    p.rect_stroke(cuff, CornerRadius::same(2), st, StrokeKind::Inside);
    // Hand + upward thumb outline
    p.add(eframe::egui::Shape::closed_line(
        vec![
            pos2(c.x - s * 0.20, c.y - s * 0.02),
            pos2(c.x - s * 0.04, c.y - s * 0.42),
            pos2(c.x + s * 0.10, c.y - s * 0.40),
            pos2(c.x + s * 0.06, c.y - s * 0.10),
            pos2(c.x + s * 0.40, c.y - s * 0.10),
            pos2(c.x + s * 0.44, c.y + s * 0.02),
            pos2(c.x + s * 0.36, c.y + s * 0.36),
            pos2(c.x + s * 0.26, c.y + s * 0.40),
            pos2(c.x - s * 0.20, c.y + s * 0.40),
        ],
        st,
    ));
}

pub fn paint_thumbs_down(p: &Painter, c: Pos2, s: f32, col: Color32) {
    let st = Stroke::new(1.35, col);
    // Right cuff
    let cuff = Rect::from_min_max(
        pos2(c.x + s * 0.22, c.y - s * 0.40),
        pos2(c.x + s * 0.44, c.y + s * 0.04),
    );
    p.rect_stroke(cuff, CornerRadius::same(2), st, StrokeKind::Inside);
    // Hand + downward thumb outline
    p.add(eframe::egui::Shape::closed_line(
        vec![
            pos2(c.x + s * 0.20, c.y + s * 0.02),
            pos2(c.x + s * 0.04, c.y + s * 0.42),
            pos2(c.x - s * 0.10, c.y + s * 0.40),
            pos2(c.x - s * 0.06, c.y + s * 0.10),
            pos2(c.x - s * 0.40, c.y + s * 0.10),
            pos2(c.x - s * 0.44, c.y - s * 0.02),
            pos2(c.x - s * 0.36, c.y - s * 0.36),
            pos2(c.x - s * 0.26, c.y - s * 0.40),
            pos2(c.x + s * 0.20, c.y - s * 0.40),
        ],
        st,
    ));
}

/// 5-point star icon (filled or outline) for favorited models and picker rail.
pub fn paint_star(p: &Painter, c: Pos2, s: f32, col: Color32, filled: bool) {
    let outer_r = s * 0.48;
    let inner_r = s * 0.21;
    let mut pts = Vec::with_capacity(10);
    for i in 0..10 {
        let angle = -std::f32::consts::FRAC_PI_2 + (i as f32) * std::f32::consts::PI / 5.0;
        let r = if i % 2 == 0 { outer_r } else { inner_r };
        pts.push(pos2(c.x + angle.cos() * r, c.y + angle.sin() * r));
    }
    if filled {
        // Convex fan around center renders a crisp filled 5-point star cleanly in egui.
        for i in 0..10 {
            let a = pts[i];
            let b = pts[(i + 1) % 10];
            p.add(eframe::egui::Shape::convex_polygon(
                vec![c, a, b],
                col,
                Stroke::NONE,
            ));
        }
    } else {
        p.add(eframe::egui::Shape::closed_line(pts, Stroke::new(1.3, col)));
    }
}

/// Minimalist outlined Brain icon (Lucide-style symmetrical hemispheres) for
/// Thinking / Reasoning / provider-startup status rows in Coding & Cowork.
pub fn paint_brain(p: &Painter, c: Pos2, sz: f32, col: Color32) {
    let r = sz * 0.5;
    let sw = (sz * 0.088).clamp(1.15, 1.65);
    let s = Stroke::new(sw, col);

    // Center longitudinal fissure between left and right hemispheres.
    p.line_segment(
        [pos2(c.x, c.y - r * 0.64), pos2(c.x, c.y + r * 0.68)],
        s,
    );

    // Mirror-symmetric left (-1) and right (+1) brain hemisphere contours + cortex folds.
    let outer_pts: &[(f32, f32)] = &[
        (0.00, -0.58),
        (0.14, -0.82),
        (0.42, -0.84),
        (0.60, -0.64),
        (0.60, -0.44),
        (0.84, -0.34),
        (0.92, -0.06),
        (0.82, 0.20),
        (0.90, 0.42),
        (0.76, 0.68),
        (0.48, 0.82),
        (0.18, 0.78),
        (0.00, 0.60),
    ];
    let upper_fold: &[(f32, f32)] = &[
        (0.58, -0.44),
        (0.40, -0.34),
        (0.32, -0.14),
    ];
    let lower_fold: &[(f32, f32)] = &[
        (0.00, 0.14),
        (0.28, 0.16),
        (0.46, 0.30),
        (0.42, 0.48),
    ];

    for dir in [-1.0_f32, 1.0] {
        let map_pts = |pts: &[(f32, f32)]| -> Vec<Pos2> {
            pts.iter()
                .map(|&(x, y)| pos2(c.x + dir * x * r, c.y + y * r))
                .collect()
        };
        p.add(eframe::egui::Shape::line(map_pts(outer_pts), s));
        p.add(eframe::egui::Shape::line(map_pts(upper_fold), Stroke::new(sw * 0.9, col)));
        p.add(eframe::egui::Shape::line(map_pts(lower_fold), Stroke::new(sw * 0.9, col)));
    }
}
