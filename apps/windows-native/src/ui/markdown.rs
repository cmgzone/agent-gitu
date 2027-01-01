use crate::system::open_url;
use crate::theme::{bold_font, medium_font, mono_font, regular_font, with_alpha};
use eframe::egui::{
    self, pos2, text::{CCursor, LayoutJob}, vec2, Color32, CornerRadius, CursorIcon, FontId, Rect,
    Sense, Stroke, TextFormat,
};

#[derive(Debug, Clone)]
pub struct MarkdownStyle {
    pub body_size: f32,
    pub text_color: Color32,
    pub strong_color: Color32,
    pub muted_color: Color32,
    pub accent_color: Color32,
    pub code_bg: Color32,
    pub code_fg: Color32,
    pub quote_bg: Color32,
    pub link_color: Color32,
    pub highlight_bg: Color32,
    pub highlight_fg: Color32,
    pub thick_body: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InlineSpan {
    Plain(String),
    Bold(String),
    Italic(String),
    BoldItalic(String),
    Code(String),
    Highlight(String),
    Strike(String),
    Link { label: String, url: String },
}

#[derive(Debug, Clone)]
pub struct InlineLink {
    pub url: String,
    pub start_char: usize,
    pub end_char: usize,
}

fn is_word_char(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_'
}

/// Parses inline Markdown spans cleanly without stripping unclosed delimiters.
pub fn parse_inline_spans(input: &str) -> Vec<InlineSpan> {
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut i = 0usize;
    let mut plain = String::new();
    let mut out = Vec::new();

    let flush_plain = |buf: &mut String, out: &mut Vec<InlineSpan>| {
        if !buf.is_empty() {
            out.push(InlineSpan::Plain(std::mem::take(buf)));
        }
    };

    while i < len {
        // 1. Inline code: `code` (highest precedence)
        if chars[i] == '`' {
            let mut j = i + 1;
            while j < len && chars[j] != '`' {
                j += 1;
            }
            if j < len && j > i + 1 {
                flush_plain(&mut plain, &mut out);
                let code: String = chars[i + 1..j].iter().collect();
                out.push(InlineSpan::Code(code));
                i = j + 1;
                continue;
            }
        }

        // 2. Link: [label](url)
        if chars[i] == '[' {
            if let Some(close_bracket) = chars[i + 1..].iter().position(|&c| c == ']').map(|p| i + 1 + p) {
                if close_bracket + 1 < len && chars[close_bracket + 1] == '(' {
                    if let Some(close_paren) = chars[close_bracket + 2..]
                        .iter()
                        .position(|&c| c == ')')
                        .map(|p| close_bracket + 2 + p)
                    {
                        let label: String = chars[i + 1..close_bracket].iter().collect();
                        let url: String = chars[close_bracket + 2..close_paren].iter().collect();
                        let url_trim = url.trim();
                        if !label.is_empty()
                            && !url_trim.is_empty()
                            && (url_trim.starts_with("http://")
                                || url_trim.starts_with("https://")
                                || url_trim.starts_with('/')
                                || url_trim.starts_with('#'))
                        {
                            flush_plain(&mut plain, &mut out);
                            out.push(InlineSpan::Link {
                                label,
                                url: url_trim.to_string(),
                            });
                            i = close_paren + 1;
                            continue;
                        }
                    }
                }
            }
        }

        // 2b. Bare URL: https://... or http://...
        if (i + 7 < len && chars[i..i + 7] == ['h', 't', 't', 'p', ':', '/', '/'])
            || (i + 8 < len && chars[i..i + 8] == ['h', 't', 't', 'p', 's', ':', '/', '/'])
        {
            let prev_ok = i == 0 || !chars[i - 1].is_alphanumeric();
            if prev_ok {
                let mut end = i;
                while end < len
                    && !chars[end].is_whitespace()
                    && !matches!(chars[end], '<' | '>' | '"' | '\'' | '`')
                {
                    end += 1;
                }
                while end > i {
                    let tail = chars[end - 1];
                    if matches!(tail, '.' | ',' | ';' | ':' | '!' | '?') {
                        end -= 1;
                    } else if tail == ')' {
                        let slice = &chars[i..end];
                        let opens = slice.iter().filter(|&&c| c == '(').count();
                        let closes = slice.iter().filter(|&&c| c == ')').count();
                        if closes > opens {
                            end -= 1;
                        } else {
                            break;
                        }
                    } else if tail == ']' {
                        let slice = &chars[i..end];
                        let opens = slice.iter().filter(|&&c| c == '[').count();
                        let closes = slice.iter().filter(|&&c| c == ']').count();
                        if closes > opens {
                            end -= 1;
                        } else {
                            break;
                        }
                    } else {
                        break;
                    }
                }
                let scheme_len = if chars[i + 4] == 's' { 8 } else { 7 };
                if end > i + scheme_len {
                    flush_plain(&mut plain, &mut out);
                    let url: String = chars[i..end].iter().collect();
                    out.push(InlineSpan::Link {
                        label: url.clone(),
                        url,
                    });
                    i = end;
                    continue;
                }
            }
        }

        // 3. Bold + Italic: ***text***
        if i + 2 < len && chars[i] == '*' && chars[i + 1] == '*' && chars[i + 2] == '*' {
            if let Some(end) = find_delim(&chars, i + 3, &['*', '*', '*']) {
                if end > i + 3 {
                    flush_plain(&mut plain, &mut out);
                    let txt: String = chars[i + 3..end].iter().collect();
                    out.push(InlineSpan::BoldItalic(txt));
                    i = end + 3;
                    continue;
                }
            }
        }

        // 4. Bold: **text** or __text__
        if i + 1 < len && ((chars[i] == '*' && chars[i + 1] == '*') || (chars[i] == '_' && chars[i + 1] == '_')) {
            let d = chars[i];
            let prev_word = i > 0 && d == '_' && is_word_char(chars[i - 1]);
            if !prev_word {
                if let Some(end) = find_delim(&chars, i + 2, &[d, d]) {
                    let next_word = d == '_' && end + 2 < len && is_word_char(chars[end + 2]);
                    if end > i + 2 && !next_word {
                        flush_plain(&mut plain, &mut out);
                        let txt: String = chars[i + 2..end].iter().collect();
                        out.push(InlineSpan::Bold(txt));
                        i = end + 2;
                        continue;
                    }
                }
            }
        }

        // 5. Highlight: ==text== or <mark>text</mark>
        if i + 1 < len && chars[i] == '=' && chars[i + 1] == '=' {
            if let Some(end) = find_delim(&chars, i + 2, &['=', '=']) {
                if end > i + 2 {
                    flush_plain(&mut plain, &mut out);
                    let txt: String = chars[i + 2..end].iter().collect();
                    out.push(InlineSpan::Highlight(txt));
                    i = end + 2;
                    continue;
                }
            }
        }
        if chars[i] == '<' && i + 6 <= len {
            let slice_open: String = chars[i..i + 6].iter().collect();
            if slice_open.eq_ignore_ascii_case("<mark>") {
                if let Some(rel_end) = chars[i + 6..]
                    .windows(7)
                    .position(|w| w.iter().collect::<String>().eq_ignore_ascii_case("</mark>"))
                {
                    let end = i + 6 + rel_end;
                    if end > i + 6 {
                        flush_plain(&mut plain, &mut out);
                        let txt: String = chars[i + 6..end].iter().collect();
                        out.push(InlineSpan::Highlight(txt));
                        i = end + 7;
                        continue;
                    }
                }
            }
        }

        // 6. Strikethrough: ~~text~~
        if i + 1 < len && chars[i] == '~' && chars[i + 1] == '~' {
            if let Some(end) = find_delim(&chars, i + 2, &['~', '~']) {
                if end > i + 2 {
                    flush_plain(&mut plain, &mut out);
                    let txt: String = chars[i + 2..end].iter().collect();
                    out.push(InlineSpan::Strike(txt));
                    i = end + 2;
                    continue;
                }
            }
        }

        // 6. Italic: *text* or _text_ (respecting word boundaries for '_' so snake_case stays literal)
        if chars[i] == '*' || chars[i] == '_' {
            let d = chars[i];
            let prev_word = d == '_' && i > 0 && is_word_char(chars[i - 1]);
            let followed_by_space = i + 1 < len && chars[i + 1].is_whitespace();
            if !prev_word && !followed_by_space {
                if let Some(end) = find_single_delim(&chars, i + 1, d) {
                    let next_word = d == '_' && end + 1 < len && is_word_char(chars[end + 1]);
                    let prev_close_space = end > i + 1 && chars[end - 1].is_whitespace();
                    if end > i + 1 && !next_word && !prev_close_space {
                        flush_plain(&mut plain, &mut out);
                        let txt: String = chars[i + 1..end].iter().collect();
                        out.push(InlineSpan::Italic(txt));
                        i = end + 1;
                        continue;
                    }
                }
            }
        }

        plain.push(chars[i]);
        i += 1;
    }

    flush_plain(&mut plain, &mut out);
    out
}

fn find_delim(chars: &[char], start: usize, delim: &[char]) -> Option<usize> {
    let dlen = delim.len();
    if chars.len() < dlen {
        return None;
    }
    let mut i = start;
    while i + dlen <= chars.len() {
        if &chars[i..i + dlen] == delim {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn find_single_delim(chars: &[char], start: usize, d: char) -> Option<usize> {
    let mut i = start;
    while i < chars.len() {
        if chars[i] == d {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn body_font(style: &MarkdownStyle, size: f32) -> FontId {
    if style.thick_body {
        medium_font(size)
    } else {
        regular_font(size)
    }
}

pub fn build_inline_layout_job(
    input: &str,
    style: &MarkdownStyle,
    size_override: Option<f32>,
    force_bold: bool,
    wrap_width: f32,
) -> (LayoutJob, Vec<InlineLink>) {
    let size = size_override.unwrap_or(style.body_size);
    let line_height = (size * 1.5).round();
    let body_tracking = if size >= 13.5 { -(size * 0.01) } else { 0.0 };
    let code_size = (size * 0.9).max(10.5);
    let mut job = LayoutJob::default();
    job.wrap.max_width = wrap_width.max(40.0);
    let mut links = Vec::new();
    let mut char_count = 0usize;

    for span in parse_inline_spans(input) {
        match span {
            InlineSpan::Plain(t) => {
                char_count += t.chars().count();
                job.append(
                    &t,
                    0.0,
                    TextFormat {
                        font_id: if force_bold { bold_font(size) } else { body_font(style, size) },
                        color: if force_bold { style.strong_color } else { style.text_color },
                        extra_letter_spacing: body_tracking,
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::Bold(t) => {
                if let Some(inner_code) = t.strip_prefix('`').and_then(|s| s.strip_suffix('`')).filter(|s| !s.is_empty() && !s.contains('`')) {
                    let text = format!(" {inner_code} ");
                    char_count += text.chars().count();
                    job.append(
                        &text,
                        0.0,
                        TextFormat {
                            font_id: mono_font(code_size),
                            color: style.code_fg,
                            background: style.code_bg,
                            line_height: Some(line_height),
                            ..Default::default()
                        },
                    );
                } else {
                    char_count += t.chars().count();
                    job.append(
                        &t,
                        0.0,
                        TextFormat {
                            font_id: bold_font(size),
                            color: style.strong_color,
                            extra_letter_spacing: body_tracking,
                            line_height: Some(line_height),
                            ..Default::default()
                        },
                    );
                }
            }
            InlineSpan::Italic(t) => {
                char_count += t.chars().count();
                job.append(
                    &t,
                    0.0,
                    TextFormat {
                        font_id: if force_bold { bold_font(size) } else { body_font(style, size) },
                        color: if force_bold { style.strong_color } else { style.text_color },
                        extra_letter_spacing: body_tracking,
                        italics: true,
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::BoldItalic(t) => {
                char_count += t.chars().count();
                job.append(
                    &t,
                    0.0,
                    TextFormat {
                        font_id: bold_font(size),
                        color: style.strong_color,
                        extra_letter_spacing: body_tracking,
                        italics: true,
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::Code(t) => {
                let text = format!(" {t} ");
                char_count += text.chars().count();
                job.append(
                    &text,
                    0.0,
                    TextFormat {
                        font_id: mono_font(code_size),
                        color: style.code_fg,
                        background: style.code_bg,
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::Highlight(t) => {
                let text = format!(" {t} ");
                char_count += text.chars().count();
                job.append(
                    &text,
                    0.0,
                    TextFormat {
                        font_id: medium_font(size),
                        color: style.highlight_fg,
                        background: style.highlight_bg,
                        extra_letter_spacing: body_tracking,
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::Strike(t) => {
                char_count += t.chars().count();
                job.append(
                    &t,
                    0.0,
                    TextFormat {
                        font_id: if force_bold { bold_font(size) } else { body_font(style, size) },
                        color: style.muted_color,
                        extra_letter_spacing: body_tracking,
                        strikethrough: Stroke::new(1.1, style.muted_color),
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
            }
            InlineSpan::Link { label, url } => {
                let start_char = char_count;
                char_count += label.chars().count();
                job.append(
                    &label,
                    0.0,
                    TextFormat {
                        font_id: medium_font(size),
                        color: style.link_color,
                        extra_letter_spacing: body_tracking,
                        underline: Stroke::new(1.0, with_alpha(style.link_color, 190)),
                        line_height: Some(line_height),
                        ..Default::default()
                    },
                );
                links.push(InlineLink {
                    url,
                    start_char,
                    end_char: char_count,
                });
            }
        }
    }

    (job, links)
}

fn parse_ordered_item(trimmed: &str) -> Option<(&str, &str)> {
    let dot = trimmed.find(". ")?;
    if dot == 0 || dot > 4 {
        return None;
    }
    let num = &trimmed[..dot];
    if num.chars().all(|c| c.is_ascii_digit()) {
        Some((num, &trimmed[dot + 2..]))
    } else {
        None
    }
}

fn is_hr(trimmed: &str) -> bool {
    let t = trimmed.trim();
    t.len() >= 3 && (t.chars().all(|c| c == '-') || t.chars().all(|c| c == '*') || t.chars().all(|c| c == '_'))
}

/// Measures the tight rendered width of Markdown text capped at `max_w`,
/// allowing chat bubbles to hug short text and expand cleanly as text grows.
pub fn measure_markdown_width(ui: &egui::Ui, text: &str, style: &MarkdownStyle, max_w: f32) -> f32 {
    let max_w = max_w.max(36.0);
    let mut widest = 0.0_f32;
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0usize;
    while i < lines.len() {
        let trimmed = lines[i].trim_start();
        if trimmed.is_empty() {
            i += 1;
            continue;
        }
        if let Some((fence_char, fence_len, _)) = parse_fence_open(trimmed) {
            widest = widest.max(max_w.min(460.0));
            i += 1;
            while i < lines.len() {
                if is_fence_close(lines[i].trim_start(), fence_char, fence_len) {
                    i += 1;
                    break;
                }
                i += 1;
            }
            continue;
        }
        if is_hr(trimmed) {
            widest = widest.max(max_w.min(180.0));
            i += 1;
            continue;
        }
        let (content, size_override, force_bold, extra_w) = if let Some(h) = trimmed.strip_prefix("#### ") {
            (h, Some(style.body_size), true, 0.0)
        } else if let Some(h) = trimmed.strip_prefix("### ") {
            (h, Some(style.body_size + 0.8), true, 0.0)
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            (h, Some(style.body_size + 2.0), true, 0.0)
        } else if let Some(h) = trimmed.strip_prefix("# ") {
            (h, Some(style.body_size + 4.0), true, 0.0)
        } else if let Some(q) = trimmed.strip_prefix("> ").or_else(|| trimmed.strip_prefix(">")) {
            (q.trim_start(), None, false, 28.0)
        } else if let Some(item) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
            .or_else(|| trimmed.strip_prefix("• "))
        {
            (item, None, false, 18.0)
        } else if let Some((num, item)) = parse_ordered_item(trimmed) {
            (item, None, false, 14.0 + num.len() as f32 * 8.0)
        } else {
            (trimmed, None, false, 0.0)
        };
        let (job, _) = build_inline_layout_job(content, style, size_override, force_bold, (max_w - extra_w).max(40.0));
        let galley = ui.fonts(|f| f.layout_job(job));
        widest = widest.max(galley.rect.width() + extra_w + 4.0);
        if widest >= max_w {
            return max_w;
        }
        i += 1;
    }
    widest.min(max_w)
}

fn parse_fence_open(trimmed: &str) -> Option<(char, usize, &str)> {
    let first = trimmed.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed.chars().take_while(|&c| c == first).count();
    if count < 3 {
        return None;
    }
    let rest = trimmed[count..].trim();
    // Backtick info strings cannot contain backticks (those are inline code spans like ```foo```).
    if first == '`' && rest.contains('`') {
        return None;
    }
    let lang = rest.split_whitespace().next().unwrap_or("");
    Some((first, count, lang))
}

fn is_fence_close(trimmed: &str, fence_char: char, min_len: usize) -> bool {
    let count = trimmed.chars().take_while(|&c| c == fence_char).count();
    count >= min_len && trimmed[count..].trim().is_empty()
}

fn render_markdown_code_block(
    ui: &mut egui::Ui,
    lang: &str,
    code: &str,
    style: &MarkdownStyle,
    wrap_w: f32,
    block_idx: usize,
) {
    let display_lang = if lang.is_empty() { "code" } else { lang };
    let copy_id = ui.id().with(("md_code_copy", block_idx, code.len(), display_lang));
    let now = ui.ctx().input(|i| i.time);
    let copied_until: f64 = ui.ctx().data(|d| d.get_temp(copy_id).unwrap_or(0.0));
    let recently_copied = now < copied_until;
    if recently_copied {
        ui.ctx().request_repaint_after(std::time::Duration::from_millis(120));
    }

    let bg = if crate::theme::is_light_mode() {
        Color32::from_rgb(0xF3, 0xF4, 0xF7)
    } else {
        Color32::from_rgb(0x12, 0x13, 0x18)
    };
    let hdr_bg = if crate::theme::is_light_mode() {
        Color32::from_rgb(0xE8, 0xEA, 0xF0)
    } else {
        Color32::from_rgb(0x1A, 0x1C, 0x23)
    };
    let border = with_alpha(style.muted_color, 55);

    egui::Frame::NONE
        .fill(bg)
        .stroke(Stroke::new(1.0, border))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(egui::Margin::same(0))
        .show(ui, |ui| {
            ui.set_width(wrap_w);
            // Header bar with language pill + Copy action
            egui::Frame::NONE
                .fill(hdr_bg)
                .corner_radius(CornerRadius { nw: 10, ne: 10, sw: 0, se: 0 })
                .inner_margin(egui::Margin::symmetric(10, 5))
                .show(ui, |ui| {
                    ui.set_width((wrap_w - 20.0).max(40.0));
                    ui.horizontal(|ui| {
                        ui.label(
                            egui::RichText::new(display_lang)
                                .font(mono_font(10.5))
                                .color(style.muted_color),
                        );
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let lbl = if recently_copied { "Copied" } else { "Copy" };
                            let col = if recently_copied {
                                crate::theme::ACCENT_GREEN()
                            } else {
                                style.muted_color
                            };
                            let btn = ui.add(
                                egui::Button::new(egui::RichText::new(lbl).font(medium_font(10.0)).color(col))
                                    .fill(Color32::TRANSPARENT)
                                    .stroke(Stroke::NONE),
                            );
                            if btn.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if btn.clicked() {
                                ui.ctx().copy_text(code.to_string());
                                ui.ctx().data_mut(|d| d.insert_temp(copy_id, now + 1.6));
                            }
                        });
                    });
                });

            // Code body (horizontal scroll for long lines, crisp monospace, selectable)
            egui::Frame::NONE
                .inner_margin(egui::Margin::symmetric(12, 9))
                .show(ui, |ui| {
                    egui::ScrollArea::horizontal()
                        .id_salt(("md_code_scroll", block_idx, code.len()))
                        .auto_shrink([false, true])
                        .show(ui, |ui| {
                            let code_size = (style.body_size - 1.5).clamp(11.0, 13.0);
                            let mut job = LayoutJob::default();
                            job.wrap.max_width = f32::INFINITY;
                            job.append(
                                code,
                                0.0,
                                TextFormat {
                                    font_id: mono_font(code_size),
                                    color: style.code_fg,
                                    line_height: Some((code_size * 1.48).round()),
                                    ..Default::default()
                                },
                            );
                            ui.add(egui::Label::new(job).selectable(true));
                        });
                });
        });
}

fn is_table_divider_line(line: &str) -> bool {
    let t = line.trim();
    if !t.contains('-') {
        return false;
    }
    let cells = split_pipe_row(t);
    !cells.is_empty()
        && cells.iter().all(|c| {
            let ct = c.trim();
            !ct.is_empty()
                && ct.chars().all(|ch| ch == '-' || ch == ':' || ch == ' ')
                && ct.contains('-')
        })
}

fn split_pipe_row(line: &str) -> Vec<String> {
    let trimmed = line.trim().trim_start_matches('|').trim_end_matches('|');
    trimmed
        .split('|')
        .map(|c| c.trim().to_string())
        .collect()
}

pub fn parse_pipe_table_lines(lines: &[&str]) -> Option<(Vec<String>, Vec<Vec<String>>)> {
    if lines.len() < 3 || !is_table_divider_line(lines[1]) {
        return None;
    }
    let headers = split_pipe_row(lines[0]);
    if headers.is_empty() {
        return None;
    }
    let mut rows = Vec::new();
    for line in &lines[2..] {
        let mut row = split_pipe_row(line);
        if row.is_empty() {
            continue;
        }
        while row.len() < headers.len() {
            row.push(String::new());
        }
        row.truncate(headers.len());
        rows.push(row);
    }
    Some((headers, rows))
}

fn render_inline_line(
    ui: &mut egui::Ui,
    input: &str,
    style: &MarkdownStyle,
    size_override: Option<f32>,
    force_bold: bool,
    wrap_w: f32,
) -> Option<String> {
    let (job, links) = build_inline_layout_job(input, style, size_override, force_bold, wrap_w);
    let has_links = !links.is_empty();
    let hit_galley = if has_links {
        Some(ui.fonts(|f| f.layout_job(job.clone())))
    } else {
        None
    };
    let response = ui.add(egui::Label::new(job).selectable(!has_links).wrap());
    let Some(galley) = hit_galley else {
        return None;
    };
    let mut clicked: Option<String> = None;
    for link in links {
        let start = galley.pos_from_ccursor(CCursor::new(link.start_char));
        let end = galley.pos_from_ccursor(CCursor::new(link.end_char));
        let same_row = (end.min.y - start.min.y).abs() < 1.0;
        let hit = Rect::from_min_max(
            pos2(
                response.rect.min.x + start.min.x - 2.0,
                response.rect.min.y + start.min.y - 2.0,
            ),
            pos2(
                response.rect.min.x
                    + if same_row {
                        end.min.x.max(start.min.x + 1.0)
                    } else {
                        galley.size().x
                    }
                    + 2.0,
                response.rect.min.y
                    + if same_row {
                        start.max.y
                    } else {
                        end.max.y
                    }
                    + 2.0,
            ),
        );
        let link_resp = ui.interact(
            hit,
            response.id.with(("md_link", link.start_char, link.url.as_str())),
            Sense::click(),
        );
        if link_resp.hovered() {
            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
        }
        if link_resp.clicked() {
            clicked = Some(link.url.clone());
        }
    }
    if let Some(url) = clicked {
        if url.starts_with('#') {
            return Some(url);
        }
        open_url(&url);
    }
    None
}

/// Renders rich Markdown blocks cleanly (headings, tables, blockquotes, lists, dividers,
/// bold/italic/code/highlight/strikethrough/links) with selectable text.
/// Returns a clicked in-app link such as `#run=...` for the host screen to navigate.
pub fn render_rich_markdown(
    ui: &mut egui::Ui,
    text: &str,
    style: &MarkdownStyle,
    avail_w: f32,
) -> Option<String> {
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0usize;
    let mut code_block_idx = 0usize;
    let wrap_w = avail_w.max(60.0);
    let mut clicked: Option<String> = None;

    while i < lines.len() {
        let trimmed = lines[i].trim_start();
        if trimmed.is_empty() {
            while i < lines.len() && lines[i].trim().is_empty() {
                i += 1;
            }
            if i < lines.len() {
                ui.add_space(8.0);
            }
            continue;
        }

        // Fenced code block (```lang ... ``` or ~~~lang ... ~~~)
        if let Some((fence_char, fence_len, lang)) = parse_fence_open(trimmed) {
            i += 1;
            let mut code_lines = Vec::new();
            while i < lines.len() {
                if is_fence_close(lines[i].trim_start(), fence_char, fence_len) {
                    i += 1;
                    break;
                }
                code_lines.push(lines[i]);
                i += 1;
            }
            let code_text = code_lines.join("\n");
            render_markdown_code_block(ui, lang, &code_text, style, wrap_w, code_block_idx);
            code_block_idx += 1;
            ui.add_space(6.0);
            continue;
        }

        // Markdown pipe table (header |---| rows)
        if trimmed.starts_with('|') && i + 2 < lines.len() && is_table_divider_line(lines[i + 1]) {
            let start = i;
            i += 2;
            while i < lines.len() && lines[i].trim_start().starts_with('|') {
                i += 1;
            }
            if let Some((headers, rows)) = parse_pipe_table_lines(&lines[start..i]) {
                crate::ui::a2ui::show_table_block(ui, &headers, &rows, wrap_w);
                ui.add_space(6.0);
                continue;
            }
            i = start;
        }

        // Horizontal rule
        if is_hr(trimmed) {
            ui.add_space(4.0);
            let (hr, _) = ui.allocate_exact_size(vec2(wrap_w, 2.0), Sense::hover());
            ui.painter().line_segment(
                [pos2(hr.min.x, hr.center().y), pos2(hr.max.x, hr.center().y)],
                Stroke::new(1.0, with_alpha(style.muted_color, 70)),
            );
            ui.add_space(4.0);
            i += 1;
            continue;
        }

        // Blockquote (group consecutive `>` lines)
        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while i < lines.len() {
                let qt = lines[i].trim_start();
                if let Some(rest) = qt.strip_prefix("> ").or_else(|| qt.strip_prefix(">")) {
                    quote_lines.push(rest);
                    i += 1;
                } else {
                    break;
                }
            }
            let joined = quote_lines.join("\n");
            let inner = egui::Frame::NONE
                .fill(style.quote_bg)
                .corner_radius(CornerRadius { nw: 2, ne: 10, sw: 2, se: 10 })
                .inner_margin(egui::Margin { left: 14, right: 12, top: 8, bottom: 8 })
                .show(ui, |ui| {
                    ui.set_max_width((wrap_w - 26.0).max(60.0));
                    render_inline_line(ui, &joined, style, None, false, (wrap_w - 26.0).max(60.0))
                });
            if clicked.is_none() {
                clicked = inner.inner;
            }
            let qr = inner.response.rect;
            ui.painter().rect_filled(
                egui::Rect::from_min_max(qr.min, pos2(qr.min.x + 3.0, qr.max.y)),
                CornerRadius::same(2),
                style.accent_color,
            );
            ui.add_space(4.0);
            continue;
        }

        // Headings
        let heading = if let Some(h) = trimmed.strip_prefix("#### ") {
            Some((h, style.body_size))
        } else if let Some(h) = trimmed.strip_prefix("### ") {
            Some((h, style.body_size + 0.8))
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            Some((h, style.body_size + 2.0))
        } else if let Some(h) = trimmed.strip_prefix("# ") {
            Some((h, style.body_size + 4.0))
        } else {
            None
        };
        if let Some((h_text, h_size)) = heading {
            if i > 0 {
                ui.add_space(6.0);
            }
            let link = render_inline_line(ui, h_text, style, Some(h_size), true, wrap_w);
            if clicked.is_none() {
                clicked = link;
            }
            ui.add_space(4.0);
            i += 1;
            continue;
        }

        // Unordered list item
        if let Some(item) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
            .or_else(|| trimmed.strip_prefix("• "))
        {
            let row_h = (style.body_size * 1.5).round();
            ui.horizontal_top(|ui| {
                let (dr, _) = ui.allocate_exact_size(vec2(12.0, row_h), Sense::hover());
                ui.painter().circle_filled(pos2(dr.center().x - 1.0, dr.min.y + row_h * 0.50), 2.3, style.accent_color);
                ui.add_space(2.0);
                let item_w = (wrap_w - 18.0).max(50.0);
                ui.vertical(|ui| {
                    let link = render_inline_line(ui, item, style, None, false, item_w);
                    if clicked.is_none() {
                        clicked = link;
                    }
                });
            });
            ui.add_space(6.0);
            i += 1;
            continue;
        }

        // Ordered list item
        if let Some((num, item)) = parse_ordered_item(trimmed) {
            let row_h = (style.body_size * 1.5).round();
            ui.horizontal_top(|ui| {
                let prefix = format!("{num}.");
                let num_w = (prefix.len() as f32 * 8.0 + 6.0).max(18.0);
                ui.allocate_ui_with_layout(vec2(num_w, row_h), egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                    ui.label(egui::RichText::new(prefix).font(medium_font(style.body_size - 0.5)).color(style.muted_color));
                });
                ui.add_space(4.0);
                let item_w = (wrap_w - num_w - 8.0).max(50.0);
                ui.vertical(|ui| {
                    let link = render_inline_line(ui, item, style, None, false, item_w);
                    if clicked.is_none() {
                        clicked = link;
                    }
                });
            });
            ui.add_space(6.0);
            i += 1;
            continue;
        }

        // Regular paragraph line
        let is_next = trimmed.to_ascii_lowercase().starts_with("next:");
        let next_style = is_next.then(|| MarkdownStyle {
            text_color: style.muted_color,
            ..style.clone()
        });
        let line_style = next_style.as_ref().unwrap_or(style);
        let link = render_inline_line(ui, lines[i], line_style, None, false, wrap_w);
        if clicked.is_none() {
            clicked = link;
        }
        i += 1;
    }
    clicked
}

/// Ports `cwVisibleReply` from `src/server/ui-cowork.ts`: strips leaked
/// `<cowork_state>`, `<tool>`, and DSML/tool-call XML outside code blocks
/// while preserving fenced and inline code verbatim.
pub fn strip_protocol_noise(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut i = 0usize;
    let mut prose = String::new();

    while i < len {
        // Fenced code block ```...```
        if i + 2 < len && chars[i] == '`' && chars[i + 1] == '`' && chars[i + 2] == '`' {
            if !prose.is_empty() {
                out.push_str(&clean_prose_protocol(&prose));
                prose.clear();
            }
            let start = i;
            i += 3;
            while i < len {
                if i + 2 < len && chars[i] == '`' && chars[i + 1] == '`' && chars[i + 2] == '`' {
                    i += 3;
                    break;
                }
                i += 1;
            }
            let seg: String = chars[start..i].iter().collect();
            out.push_str(&seg);
            continue;
        }
        // Inline code span `...` (single line)
        if chars[i] == '`' {
            let mut j = i + 1;
            while j < len && chars[j] != '`' && chars[j] != '\n' {
                j += 1;
            }
            if j < len && chars[j] == '`' && j > i + 1 {
                if !prose.is_empty() {
                    out.push_str(&clean_prose_protocol(&prose));
                    prose.clear();
                }
                let seg: String = chars[i..=j].iter().collect();
                out.push_str(&seg);
                i = j + 1;
                continue;
            }
        }
        prose.push(chars[i]);
        i += 1;
    }

    if !prose.is_empty() {
        out.push_str(&clean_prose_protocol(&prose));
    }
    out.trim_start().to_string()
}

fn clean_prose_protocol(input: &str) -> String {
    let mut s = input.to_string();
    for (open, close) in [
        ("<cowork_state>", "</cowork_state>"),
        ("<tool>", "</tool>"),
        ("<think>", "</think>"),
    ] {
        loop {
            let lower = s.to_ascii_lowercase();
            let Some(start) = lower.find(open) else { break };
            if let Some(rel_end) = lower[start + open.len()..].find(close) {
                let end = start + open.len() + rel_end + close.len();
                let trim_start = s[..start].trim_end_matches(|c: char| c == ' ' || c == '\t').len();
                s.replace_range(trim_start..end, "");
            } else {
                // Unclosed trailing protocol block: drop through end of prose segment.
                s.truncate(s[..start].trim_end().len());
                break;
            }
        }
    }
    // Strip trailing DSML / tool-call / invoke leaks.
    let lower = s.to_ascii_lowercase();
    let markers = [
        "<|dsml",
        "<｜dsml",
        "<|tool_call",
        "<｜tool_call",
        "<|tool_name",
        "<|parameters",
        "<|calls",
        "<|invoke",
        "<tool_call",
        "<tool_calls",
        "<invoke name=",
    ];
    let mut cut: Option<usize> = None;
    for m in markers {
        if let Some(pos) = lower.find(m) {
            cut = Some(cut.map_or(pos, |c| c.min(pos)));
        }
    }
    if let Some(pos) = cut {
        s.truncate(s[..pos].trim_end().len());
    }
    // Strip leaked internal compaction prompt scaffolding (line-anchored, outside code blocks).
    let mut compaction_cut: Option<usize> = None;
    let mut line_start = 0usize;
    for line in s.split_inclusive('\n') {
        let trimmed = line.trim_start();
        let after_user = trimmed
            .strip_prefix("User:")
            .map(str::trim_start)
            .unwrap_or(trimmed);
        if after_user.starts_with("COMPACTED HISTORY —")
            || after_user.starts_with("COMPACTED HISTORY -")
            || trimmed.starts_with("TASK SNAPSHOT BEGIN:")
        {
            compaction_cut = Some(line_start);
            break;
        }
        line_start += line.len();
    }
    if let Some(pos) = compaction_cut {
        s.truncate(s[..pos].trim_end().len());
    }
    // Strip partial trailing `<cowork_state` prefix if streaming cut off mid-tag.
    let marker = "<cowork_state>";
    let lower_end = s.to_ascii_lowercase();
    for n in (2..marker.len()).rev() {
        if lower_end.ends_with(&marker[..n]) {
            s.truncate(s.len() - n);
            let trimmed_len = s.trim_end().len();
            s.truncate(trimmed_len);
            break;
        }
    }
    s
}

fn is_rt_signature(s: &str) -> bool {
    let bytes = s.as_bytes();
    let len = bytes.len();
    for start in 0..len {
        let valid_start = start == 0 || bytes[start - 1] == b'=';
        if !valid_start || start + 5 >= len {
            continue;
        }
        if !bytes[start].eq_ignore_ascii_case(&b'r') || !bytes[start + 1].eq_ignore_ascii_case(&b't') {
            continue;
        }
        let mut i = start + 2;
        let digits_start = i;
        while i < len && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i == digits_start || i >= len || bytes[i] != b'.' {
            continue;
        }
        i += 1;
        let seg_start = i;
        while i < len && bytes[i].is_ascii_alphanumeric() {
            i += 1;
        }
        if i > seg_start && i < len && bytes[i] == b'.' {
            return true;
        }
    }
    false
}

fn has_source_file_ext(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    const EXTS: &[&str] = &[
        ".kt", ".kts", ".java", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".json", ".md",
        ".css", ".scss", ".html", ".xml", ".yml", ".yaml", ".toml", ".gradle", ".py", ".go", ".rs",
        ".sh", ".ps1", ".txt", ".log",
    ];
    EXTS.iter().any(|ext| lower.ends_with(ext))
}

fn is_normal_unix_path(s: &str) -> bool {
    if !s.contains('/') {
        return false;
    }
    let mut parts = s.split('/');
    let Some(first) = parts.next() else {
        return false;
    };
    if first.is_empty()
        || !first
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
    {
        return false;
    }
    let mut count = 0usize;
    for seg in parts {
        if seg.is_empty()
            || !seg
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        {
            return false;
        }
        count += 1;
    }
    count > 0
}

fn is_pure_base64_padded(s: &str) -> bool {
    let eq_count = s.bytes().rev().take_while(|&b| b == b'=').count();
    if eq_count == 0 || eq_count > 2 || s.len() <= eq_count {
        return false;
    }
    let body = &s[..s.len() - eq_count];
    body.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

/// Detect opaque/encrypted reasoning signatures (`rt1.prd1.<base64>`,
/// `...=rt1.1.<sig>`, Fernet `gAAAA…`, or long base64 ciphertext chunks)
/// so they are never shown inside Thinking / Reasoning UI panels.
pub fn is_opaque_reasoning_token(token: &str) -> bool {
    let cleaned = token.trim().trim_matches(|c: char| {
        matches!(c, '"' | '\'' | ',' | ';' | '(' | ')' | '[' | ']' | '{' | '}')
    });
    if cleaned.is_empty() || cleaned.contains("://") {
        return false;
    }
    if is_rt_signature(cleaned) && cleaned.len() >= 8 {
        return true;
    }
    if cleaned.starts_with("gAAAA") && cleaned.len() >= 32 {
        return true;
    }
    if cleaned.len() < 24 {
        return false;
    }
    if !cleaned
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=' | b'.' | b'_' | b':' | b'-'))
    {
        return false;
    }
    let has_plus = cleaned.contains('+');
    let has_slash = cleaned.contains('/');
    let has_eq = cleaned.contains('=');
    if has_source_file_ext(cleaned) && !has_plus && !has_eq {
        return false;
    }
    let has_upper = cleaned.bytes().any(|b| b.is_ascii_uppercase());
    let has_lower = cleaned.bytes().any(|b| b.is_ascii_lowercase());
    let has_digit = cleaned.bytes().any(|b| b.is_ascii_digit());
    if is_pure_base64_padded(cleaned) && ((has_upper && has_lower) || has_plus || has_slash) {
        return true;
    }
    if cleaned.len() < 28 {
        return false;
    }
    if is_normal_unix_path(cleaned) && !has_plus && !has_eq && !(has_upper && has_digit) {
        return false;
    }
    if cleaned.len() >= 40
        && (has_plus || has_slash || has_eq)
        && has_upper
        && has_lower
        && (has_digit || has_plus || has_eq)
    {
        return true;
    }
    if !(has_upper && has_lower && has_digit) {
        return false;
    }
    if cleaned.len() >= 64 {
        return true;
    }
    if cleaned.len() >= 32 && (cleaned.ends_with('=') || has_plus) {
        return true;
    }
    false
}

/// Strip opaque/encrypted reasoning signatures from thinking/reasoning traces
/// while preserving readable prose, URLs, and source file paths.
pub fn sanitize_visible_reasoning(raw: &str) -> String {
    if raw.trim().is_empty() {
        return String::new();
    }
    let normalized = raw.replace("\r\n", "\n");
    let mut out_lines: Vec<String> = Vec::new();
    let mut prev_blank = false;
    for line in normalized.split('\n') {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if !out_lines.is_empty() && !prev_blank {
                out_lines.push(String::new());
                prev_blank = true;
            }
            continue;
        }
        let kept: Vec<&str> = trimmed
            .split_whitespace()
            .filter(|tok| !is_opaque_reasoning_token(tok))
            .collect();
        if !kept.is_empty() {
            out_lines.push(kept.join(" "));
            prev_blank = false;
        }
    }
    let cleaned = out_lines.join("\n").trim().to_string();
    if cleaned.len() >= 2 && cleaned.bytes().any(|b| b.is_ascii_alphabetic()) {
        cleaned
    } else {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_inline_link_ranges_for_click_targets() {
        let style = MarkdownStyle {
            body_size: 14.5,
            text_color: Color32::from_rgb(0xF0, 0xF0, 0xF4),
            strong_color: Color32::WHITE,
            muted_color: Color32::GRAY,
            accent_color: Color32::GRAY,
            code_bg: Color32::BLACK,
            code_fg: Color32::WHITE,
            quote_bg: Color32::BLACK,
            link_color: Color32::from_rgb(0x7A, 0xA2, 0xF7),
            highlight_bg: Color32::BLACK,
            highlight_fg: Color32::WHITE,
            thick_body: false,
        };
        let (job, links) = build_inline_layout_job(
            "See [View task](#run=r1) now",
            &style,
            None,
            false,
            300.0,
        );
        assert_eq!(job.text, "See View task now");
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].start_char, 4);
        assert_eq!(links[0].end_char, 13);
        assert_eq!(links[0].url, "#run=r1");

        // Verify typography tokens: bold uses strong_color (#FFFFFF), inline code scales to ~0.9em (~13px),
        // and bare URLs are cleanly linkified without trailing sentence punctuation.
        let (rich_job, rich_links) = build_inline_layout_job(
            "**Lead-in:** open http://127.0.0.1:8124/ and run `npm test`.",
            &style,
            None,
            false,
            400.0,
        );
        assert_eq!(rich_links.len(), 1);
        assert_eq!(rich_links[0].url, "http://127.0.0.1:8124/");
        assert_eq!(rich_job.sections[0].format.color, Color32::WHITE);
        assert!((rich_job.sections[0].format.extra_letter_spacing + 0.145).abs() < 0.01);
        let code_sec = rich_job
            .sections
            .iter()
            .find(|s| s.format.font_id.family == egui::FontFamily::Monospace)
            .expect("inline code section");
        assert!((code_sec.format.font_id.size - 13.05).abs() < 0.1);
        assert_eq!(code_sec.format.extra_letter_spacing, 0.0);
    }

    #[test]
    fn parses_inline_run_links_as_links() {
        let spans = parse_inline_spans("Main Agent Gitu: [View task](#run=run-20261227-173129).");
        assert!(spans.contains(&InlineSpan::Link {
            label: "View task".into(),
            url: "#run=run-20261227-173129".into(),
        }));
        assert!(!spans.iter().any(|span| matches!(span, InlineSpan::Plain(text) if text.contains("[View task]"))));
    }

    #[test]
    fn parses_bold_italic_code_strike_and_links_without_raw_delimiters() {
        let spans = parse_inline_spans("Run **`pg_dump`** or *fast* ~~old~~ [docs](https://pikpam.com/docs)");
        assert!(spans.contains(&InlineSpan::Bold("`pg_dump`".into())));
        assert!(spans.contains(&InlineSpan::Italic("fast".into())));
        assert!(spans.contains(&InlineSpan::Strike("old".into())));
        assert!(spans.contains(&InlineSpan::Link {
            label: "docs".into(),
            url: "https://pikpam.com/docs".into(),
        }));

        let spans2 = parse_inline_spans("Use **bold** and `inline_code` and *italic*");
        assert!(spans2.contains(&InlineSpan::Bold("bold".into())));
        assert!(spans2.contains(&InlineSpan::Code("inline_code".into())));
        assert!(spans2.contains(&InlineSpan::Italic("italic".into())));
        assert!(!spans2.iter().any(|s| matches!(s, InlineSpan::Plain(t) if t.contains("**") || t.contains('`'))));
    }

    #[test]
    fn preserves_snake_case_underscores_in_prose() {
        let spans = parse_inline_spans("Check user_account_id and staging_backup_dir today");
        assert_eq!(spans, vec![InlineSpan::Plain("Check user_account_id and staging_backup_dir today".into())]);
    }

    #[test]
    fn strips_cowork_state_and_tool_protocol_outside_code() {
        let raw = "Hello! <cowork_state>{\"busy\":true}</cowork_state> Keep `<tool>ok</tool>` and ```xml\n<cowork_state>demo</cowork_state>\n```\n<|DSML|tool_calls>junk";
        let cleaned = strip_protocol_noise(raw);
        assert!(cleaned.starts_with("Hello!"));
        assert!(cleaned.contains("`<tool>ok</tool>`"));
        assert!(cleaned.contains("<cowork_state>demo</cowork_state>"));
        assert!(!cleaned.contains("{\"busy\":true}"));
        assert!(!cleaned.contains("DSML"));
        assert!(!cleaned.contains("junk"));
    }

    #[test]
    fn parses_highlights_and_strips_think_tags() {
        let spans = parse_inline_spans("Focus on ==revenue growth== and <mark>net margin</mark>.");
        assert!(spans.contains(&InlineSpan::Highlight("revenue growth".into())));
        assert!(spans.contains(&InlineSpan::Highlight("net margin".into())));

        let cleaned = strip_protocol_noise("<think>internal reasoning</think>Final answer ready.<think>trailing");
        assert_eq!(cleaned, "Final answer ready.");
    }

    #[test]
    fn sanitizes_pikrouter_encrypted_reasoning_blobs_and_preserves_prose() {
        let rt_blob = "rt1.prd1.UHvCWSGG0ktcRbDTRM+SpseWkk6KHQs0ltnV6XcdOw4Caw78oJF/csLXyu9guqnxwL8ulZco9WbWKfD+YhcCO3E+dlESRtzmJ6wEfW8Zvu3BOPOEOw==";
        let b64_blob = "UUeXY2OxINMC+P/HSHaLqoXrzKETxwZMW7jXAGyfhcVGQkl7R4Dlpm5CIzQB12/qL0mRZ1pOOo9N1OKgr/JZ89nF03WQWRWY/p9F9VwKnI/HGqNDiu//YDjAMsSJs8y2BykLvOS/XY1KBkObgoNUH6MWWIWi3Y099GIHhm8Y1sQ8ttE922OITi+6Cw7hR/HQ=";
        assert!(is_opaque_reasoning_token(rt_blob));
        assert!(is_opaque_reasoning_token(b64_blob));
        assert!(is_opaque_reasoning_token("dlESRtzmJ6wEfW8Zvu3BOPOEOw=="));
        assert!(!is_opaque_reasoning_token("dist-client/assets/CloudPage-Dlkhw34K.js"));
        assert!(!is_opaque_reasoning_token("https://pikpam.com/api/v1/models"));

        assert_eq!(sanitize_visible_reasoning(rt_blob), "");
        assert_eq!(sanitize_visible_reasoning(b64_blob), "");
        let mixed = format!("Inspecting dist-client/assets/CloudPage-Dlkhw34K.js\n{rt_blob}\nChecking redeploy button.");
        assert_eq!(
            sanitize_visible_reasoning(&mixed),
            "Inspecting dist-client/assets/CloudPage-Dlkhw34K.js\nChecking redeploy button."
        );
    }

    #[test]
    fn parses_markdown_pipe_tables() {
        let lines = vec!["| Plan | Price |", "| --- | ---: |", "| Core | $15 |", "| Pro | $29 |"];
        let (h, r) = parse_pipe_table_lines(&lines).unwrap();
        assert_eq!(h, vec!["Plan", "Price"]);
        assert_eq!(r.len(), 2);
        assert_eq!(r[1][1], "$29");
    }

    #[test]
    fn renders_short_and_long_chat_markdown_without_layout_regression() {
        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let assistant_style = MarkdownStyle {
            body_size: 14.5,
            text_color: crate::theme::COWORK_TEXT(),
            strong_color: crate::theme::COWORK_STRONG(),
            muted_color: crate::theme::COWORK_SOFT(),
            accent_color: crate::theme::COWORK_SOFT(),
            code_bg: crate::theme::BG_ELEVATED(),
            code_fg: crate::theme::COWORK_STRONG(),
            quote_bg: crate::theme::BG_CARD(),
            link_color: crate::theme::COWORK_LINK(),
            highlight_bg: crate::theme::highlight_text_bg(),
            highlight_fg: crate::theme::COWORK_STRONG(),
            thick_body: false,
        };
        let user_style = MarkdownStyle {
            thick_body: true,
            text_color: Color32::WHITE,
            strong_color: Color32::WHITE,
            ..assistant_style.clone()
        };
        let long_md = "## Deployment Summary\n\n\
            **Server ready:** local preview is live at http://127.0.0.1:8124/ with zero errors.\n\n\
            - **Build:** ran `npm run build` and verified `dist/bundle/cli.js`.\n\
            - **Docs:** see [API Reference](https://pikpam.com/docs) for route details.\n\n\
            1. Check the preview in your browser.\n\
            2. Confirm the `pikpam.exe` installer boots cleanly.";

        let mut short_w = 0.0_f32;
        let mut long_w = 0.0_f32;
        let mut long_rect = Rect::NOTHING;
        let _ = ctx.run(egui::RawInput::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                short_w = measure_markdown_width(ui, "run the app", &user_style, 540.0);
                long_w = measure_markdown_width(ui, long_md, &assistant_style, 724.0);
                let resp = ui.allocate_ui_with_layout(
                    vec2(724.0, 0.0),
                    egui::Layout::top_down(egui::Align::LEFT),
                    |ui| {
                        render_rich_markdown(ui, long_md, &assistant_style, 724.0);
                    },
                );
                long_rect = resp.response.rect;
            });
        });

        assert!(short_w > 40.0 && short_w < 140.0, "short user bubble should hug text tightly, got {short_w}");
        assert!(long_w <= 724.0 && long_w > 220.0, "long markdown width should stay bounded, got {long_w}");
        assert!(long_rect.width() <= 726.0, "rendered markdown must not overflow bubble width: {}", long_rect.width());
        assert!(long_rect.height() > 120.0, "long markdown should render full multi-block height: {}", long_rect.height());
    }

    #[test]
    fn strips_leaked_compaction_prompt_outside_code_blocks() {
        let leaked = "User: COMPACTED HISTORY — 33 earlier messages were condensed.\nTASK SNAPSHOT BEGIN:\nTASK STATE: secret";
        assert_eq!(strip_protocol_noise(leaked), "");

        let mixed = "All done!\n\nUser: COMPACTED HISTORY — 12 earlier messages\nTASK SNAPSHOT BEGIN:\nfoo";
        assert_eq!(strip_protocol_noise(mixed), "All done!");

        let fenced = "Example:\n```txt\nCOMPACTED HISTORY — literal example\n```";
        assert!(strip_protocol_noise(fenced).contains("COMPACTED HISTORY — literal example"));
    }

    #[test]
    fn parses_and_renders_fenced_code_blocks_in_rich_markdown() {
        assert_eq!(parse_fence_open("```js"), Some(('`', 3, "js")));
        assert_eq!(parse_fence_open("~~~rust"), Some(('~', 3, "rust")));
        assert_eq!(parse_fence_open("``not-a-fence"), None);
        assert!(is_fence_close("```", '`', 3));
        assert!(is_fence_close("````", '`', 3));
        assert!(!is_fence_close("```extra", '`', 3));

        let ctx = egui::Context::default();
        crate::theme::configure_style_and_fonts(&ctx);
        let style = MarkdownStyle {
            body_size: 13.8,
            text_color: crate::theme::TEXT_PRIMARY(),
            strong_color: Color32::WHITE,
            muted_color: crate::theme::TEXT_MUTED(),
            accent_color: crate::theme::ACCENT_BLUE(),
            code_bg: crate::theme::BG_INPUT(),
            code_fg: crate::theme::TEXT_PRIMARY(),
            quote_bg: crate::theme::BG_CARD(),
            link_color: crate::theme::ACCENT_BLUE(),
            highlight_bg: crate::theme::highlight_text_bg(),
            highlight_fg: crate::theme::TEXT_PRIMARY(),
            thick_body: false,
        };
        let md = "**M1 — timeout fix**\n\n```js\nvar activeController = null;\nconst REQUEST_TIMEOUT_MS = 30000;\n```\n\nDone.";
        let mut rect = Rect::NOTHING;
        let mut measured = 0.0_f32;
        let _ = ctx.run(egui::RawInput::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                measured = measure_markdown_width(ui, md, &style, 560.0);
                let resp = ui.allocate_ui_with_layout(
                    vec2(560.0, 0.0),
                    egui::Layout::top_down(egui::Align::LEFT),
                    |ui| {
                        render_rich_markdown(ui, md, &style, 560.0);
                    },
                );
                rect = resp.response.rect;
            });
        });
        assert!(measured >= 320.0 && measured <= 560.0, "expected code block width in [320, 560], got {measured}");
        assert!(rect.height() > 90.0, "expected rendered code card height > 90, got {}", rect.height());
    }
}
