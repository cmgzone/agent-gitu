// Pure-Rust GPU vector icons and detection for programming languages,
// file types, toolchains, and project stacks.

use crate::theme::{auto_contrast_ink, bold_font, with_alpha};
use eframe::egui::{pos2, vec2, Align2, Color32, CornerRadius, Painter, Pos2, Rect, Shape, Stroke, StrokeKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum LangKind {
    Rust,
    TypeScript,
    JavaScript,
    React,
    Python,
    Kotlin,
    Go,
    Java,
    Swift,
    Dart,
    Cpp,
    C,
    CSharp,
    Ruby,
    Php,
    Html,
    Css,
    Vue,
    Svelte,
    Json,
    Config,
    Sql,
    Shell,
    Docker,
    Markdown,
    Git,
}

impl LangKind {
    #[allow(dead_code)]
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Rust => "Rust",
            Self::TypeScript => "TypeScript",
            Self::JavaScript => "JavaScript",
            Self::React => "React",
            Self::Python => "Python",
            Self::Kotlin => "Kotlin",
            Self::Go => "Go",
            Self::Java => "Java",
            Self::Swift => "Swift",
            Self::Dart => "Dart",
            Self::Cpp => "C++",
            Self::C => "C",
            Self::CSharp => "C#",
            Self::Ruby => "Ruby",
            Self::Php => "PHP",
            Self::Html => "HTML",
            Self::Css => "CSS",
            Self::Vue => "Vue",
            Self::Svelte => "Svelte",
            Self::Json => "JSON",
            Self::Config => "Config",
            Self::Sql => "SQL",
            Self::Shell => "Shell",
            Self::Docker => "Docker",
            Self::Markdown => "Markdown",
            Self::Git => "Git",
        }
    }

    pub fn short_badge(self) -> &'static str {
        match self {
            Self::Rust => "RS",
            Self::TypeScript => "TS",
            Self::JavaScript => "JS",
            Self::React => "JSX",
            Self::Python => "PY",
            Self::Kotlin => "KT",
            Self::Go => "GO",
            Self::Java => "JAVA",
            Self::Swift => "SWFT",
            Self::Dart => "DART",
            Self::Cpp => "C++",
            Self::C => "C",
            Self::CSharp => "C#",
            Self::Ruby => "RB",
            Self::Php => "PHP",
            Self::Html => "HTML",
            Self::Css => "CSS",
            Self::Vue => "VUE",
            Self::Svelte => "SVLT",
            Self::Json => "JSON",
            Self::Config => "CFG",
            Self::Sql => "SQL",
            Self::Shell => "SH",
            Self::Docker => "DKR",
            Self::Markdown => "MD",
            Self::Git => "GIT",
        }
    }

    pub fn brand_color(self) -> Color32 {
        match self {
            Self::Rust => Color32::from_rgb(0xE4, 0x5A, 0x2A),
            Self::TypeScript => Color32::from_rgb(0x31, 0x78, 0xC6),
            Self::JavaScript => Color32::from_rgb(0xF0, 0xDB, 0x4F),
            Self::React => Color32::from_rgb(0x38, 0xBD, 0xF8),
            Self::Python => Color32::from_rgb(0x37, 0x76, 0xAB),
            Self::Kotlin => Color32::from_rgb(0x7F, 0x52, 0xFF),
            Self::Go => Color32::from_rgb(0x00, 0xAD, 0xD8),
            Self::Java => Color32::from_rgb(0xEA, 0x58, 0x0C),
            Self::Swift => Color32::from_rgb(0xF0, 0x51, 0x38),
            Self::Dart => Color32::from_rgb(0x02, 0xB7, 0xF4),
            Self::Cpp => Color32::from_rgb(0x3B, 0x82, 0xF6),
            Self::C => Color32::from_rgb(0x63, 0x66, 0xF1),
            Self::CSharp => Color32::from_rgb(0x93, 0x33, 0xEA),
            Self::Ruby => Color32::from_rgb(0xCC, 0x34, 0x2D),
            Self::Php => Color32::from_rgb(0x77, 0x7B, 0xB4),
            Self::Html => Color32::from_rgb(0xE3, 0x4F, 0x26),
            Self::Css => Color32::from_rgb(0x29, 0x65, 0xF1),
            Self::Vue => Color32::from_rgb(0x42, 0xB8, 0x83),
            Self::Svelte => Color32::from_rgb(0xFF, 0x3E, 0x00),
            Self::Json => Color32::from_rgb(0xEA, 0xB3, 0x08),
            Self::Config => Color32::from_rgb(0x94, 0xA3, 0xB8),
            Self::Sql => Color32::from_rgb(0x38, 0xBD, 0xF8),
            Self::Shell => Color32::from_rgb(0x22, 0xC5, 0x5E),
            Self::Docker => Color32::from_rgb(0x24, 0x96, 0xED),
            Self::Markdown => Color32::from_rgb(0x94, 0xA3, 0xB8),
            Self::Git => Color32::from_rgb(0xF0, 0x50, 0x32),
        }
    }
}

/// Detects a programming language / file type from a file path or filename.
pub fn detect_lang_from_path(raw: &str) -> Option<LangKind> {
    let cleaned = raw
        .trim()
        .trim_matches(|c| matches!(c, '"' | '\'' | '`' | ',' | ';'));
    if cleaned.is_empty() {
        return None;
    }
    // Strip trailing `:line:col` suffixes like `src/main.rs:42:10`.
    let without_line = cleaned.split(':').next().unwrap_or(cleaned);
    let leaf = without_line
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(without_line)
        .trim();
    if leaf.is_empty() {
        return None;
    }
    let lower = leaf.to_ascii_lowercase();

    // Special well-known filenames first.
    match lower.as_str() {
        "cargo.toml" | "cargo.lock" | "rust-toolchain" | "rust-toolchain.toml" => {
            return Some(LangKind::Rust);
        }
        "tsconfig.json" | "tsconfig.base.json" | "vitest.config.ts" => {
            return Some(LangKind::TypeScript);
        }
        "package.json" | "package-lock.json" | "pnpm-lock.yaml" | "yarn.lock" => {
            return Some(LangKind::JavaScript);
        }
        "pyproject.toml" | "requirements.txt" | "pipfile" | "setup.py" | "poetry.lock" => {
            return Some(LangKind::Python);
        }
        "go.mod" | "go.sum" => return Some(LangKind::Go),
        "build.gradle.kts" | "settings.gradle.kts" => return Some(LangKind::Kotlin),
        "build.gradle" | "settings.gradle" | "pom.xml" => return Some(LangKind::Java),
        "package.swift" => return Some(LangKind::Swift),
        "pubspec.yaml" | "pubspec.lock" => return Some(LangKind::Dart),
        "cmakelists.txt" => return Some(LangKind::Cpp),
        "gemfile" | "gemfile.lock" | "rakefile" => return Some(LangKind::Ruby),
        "composer.json" => return Some(LangKind::Php),
        "dockerfile" | "containerfile" | ".dockerignore" | "docker-compose.yml"
        | "docker-compose.yaml" | "compose.yml" | "compose.yaml" => {
            return Some(LangKind::Docker);
        }
        ".gitignore" | ".gitattributes" | ".gitmodules" => return Some(LangKind::Git),
        _ => {}
    }
    if lower.starts_with("dockerfile.") || lower.ends_with(".dockerfile") {
        return Some(LangKind::Docker);
    }

    let ext = lower.rsplit_once('.').map(|(_, e)| e)?;
    match ext {
        "rs" => Some(LangKind::Rust),
        "ts" | "mts" | "cts" | "d.ts" => Some(LangKind::TypeScript),
        "tsx" | "jsx" => Some(LangKind::React),
        "js" | "mjs" | "cjs" => Some(LangKind::JavaScript),
        "py" | "pyw" | "pyi" | "ipynb" => Some(LangKind::Python),
        "kt" | "kts" => Some(LangKind::Kotlin),
        "go" => Some(LangKind::Go),
        "java" | "gradle" => Some(LangKind::Java),
        "swift" => Some(LangKind::Swift),
        "dart" => Some(LangKind::Dart),
        "cpp" | "cc" | "cxx" | "hpp" | "hh" | "hxx" => Some(LangKind::Cpp),
        "c" | "h" => Some(LangKind::C),
        "cs" | "csproj" | "sln" => Some(LangKind::CSharp),
        "rb" | "erb" => Some(LangKind::Ruby),
        "php" => Some(LangKind::Php),
        "html" | "htm" => Some(LangKind::Html),
        "css" | "scss" | "sass" | "less" => Some(LangKind::Css),
        "vue" => Some(LangKind::Vue),
        "svelte" => Some(LangKind::Svelte),
        "json" | "jsonc" | "jsonl" => Some(LangKind::Json),
        "toml" | "yaml" | "yml" | "ini" | "env" | "cfg" | "conf" | "xml" | "plist" => {
            Some(LangKind::Config)
        }
        "sql" | "prisma" => Some(LangKind::Sql),
        "sh" | "bash" | "zsh" | "fish" | "ps1" | "psm1" | "bat" | "cmd" => Some(LangKind::Shell),
        "md" | "mdx" | "markdown" => Some(LangKind::Markdown),
        "diff" | "patch" => Some(LangKind::Git),
        _ => None,
    }
}

/// Detects a language from a Markdown code fence tag (e.g. `rust`, `tsx`, `python`).
pub fn detect_lang_from_fence(raw: &str) -> Option<LangKind> {
    let token = raw
        .trim()
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    if token.is_empty() {
        return None;
    }
    match token.as_str() {
        "rust" | "rs" => Some(LangKind::Rust),
        "typescript" | "ts" => Some(LangKind::TypeScript),
        "tsx" | "jsx" | "react" => Some(LangKind::React),
        "javascript" | "js" | "node" | "mjs" | "cjs" => Some(LangKind::JavaScript),
        "python" | "py" | "python3" => Some(LangKind::Python),
        "kotlin" | "kt" | "kts" => Some(LangKind::Kotlin),
        "go" | "golang" => Some(LangKind::Go),
        "java" => Some(LangKind::Java),
        "swift" => Some(LangKind::Swift),
        "dart" | "flutter" => Some(LangKind::Dart),
        "cpp" | "c++" | "cxx" | "cc" => Some(LangKind::Cpp),
        "c" => Some(LangKind::C),
        "csharp" | "c#" | "cs" | "dotnet" => Some(LangKind::CSharp),
        "ruby" | "rb" => Some(LangKind::Ruby),
        "php" => Some(LangKind::Php),
        "html" | "htm" => Some(LangKind::Html),
        "css" | "scss" | "sass" | "less" => Some(LangKind::Css),
        "vue" => Some(LangKind::Vue),
        "svelte" => Some(LangKind::Svelte),
        "json" | "jsonc" | "jsonl" => Some(LangKind::Json),
        "toml" | "yaml" | "yml" | "ini" | "xml" | "env" => Some(LangKind::Config),
        "sql" | "postgres" | "postgresql" | "sqlite" | "mysql" => Some(LangKind::Sql),
        "sh" | "bash" | "zsh" | "shell" | "powershell" | "ps1" | "pwsh" | "cmd" | "bat"
        | "terminal" | "console" => Some(LangKind::Shell),
        "docker" | "dockerfile" => Some(LangKind::Docker),
        "md" | "markdown" | "mdx" => Some(LangKind::Markdown),
        "git" | "diff" | "patch" => Some(LangKind::Git),
        _ => detect_lang_from_path(&token),
    }
}

/// Detects a language / toolchain from a shell command string (e.g. `cargo test`, `npx tsc`, `pytest`).
pub fn detect_lang_from_command(cmd: &str) -> Option<LangKind> {
    let trimmed = cmd.trim().trim_start_matches("$ ").trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();

    // Check prominent toolchains anywhere in chained commands (`Push-Location ...; cargo test`).
    let words: Vec<&str> = lower
        .split(|c: char| c.is_whitespace() || matches!(c, ';' | '|' | '&' | '(' | ')'))
        .filter(|w| !w.is_empty())
        .collect();

    for (idx, word) in words.iter().enumerate() {
        let exe = word
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(word)
            .trim_end_matches(".exe")
            .trim_end_matches(".bat")
            .trim_end_matches(".cmd");
        match exe {
            "cargo" | "rustc" | "rustup" | "rustfmt" | "clippy-driver" => {
                return Some(LangKind::Rust);
            }
            "tsc" | "tsx" | "vitest" | "ts-node" | "deno" => return Some(LangKind::TypeScript),
            "pytest" | "python" | "python3" | "py" | "pip" | "pip3" | "uv" | "poetry" | "ruff"
            | "mypy" => return Some(LangKind::Python),
            "gradlew" | "gradle" | "kotlinc" | "adb" => return Some(LangKind::Kotlin),
            "go" if words.get(idx + 1).is_some_and(|n| {
                matches!(*n, "test" | "build" | "run" | "mod" | "fmt" | "vet" | "get" | "install")
            }) =>
            {
                return Some(LangKind::Go);
            }
            "javac" | "mvn" | "mvnw" => return Some(LangKind::Java),
            "swift" | "swiftc" | "xcodebuild" => return Some(LangKind::Swift),
            "flutter" | "dart" => return Some(LangKind::Dart),
            "dotnet" => return Some(LangKind::CSharp),
            "g++" | "clang++" | "cmake" => return Some(LangKind::Cpp),
            "gcc" | "clang" => return Some(LangKind::C),
            "ruby" | "bundle" | "rails" | "rspec" => return Some(LangKind::Ruby),
            "php" | "composer" => return Some(LangKind::Php),
            "docker" | "docker-compose" | "podman" => return Some(LangKind::Docker),
            "psql" | "sqlite3" | "mysql" | "prisma" => return Some(LangKind::Sql),
            "npm" | "npx" | "node" | "pnpm" | "yarn" | "bun" => {
                // Distinguish TS commands run via npx/npm (e.g. `npx tsc`, `npx vitest`).
                if words
                    .iter()
                    .skip(idx + 1)
                    .any(|w| matches!(*w, "tsc" | "vitest" | "tsx") || w.ends_with(".ts") || w.ends_with(".tsx"))
                {
                    return Some(LangKind::TypeScript);
                }
                return Some(LangKind::JavaScript);
            }
            "git" => return Some(LangKind::Git),
            _ => {}
        }
    }

    // Fallback: inspect tokens for a file path (e.g. `cat src/main.rs`).
    for tok in trimmed.split_whitespace() {
        if let Some(lang) = detect_lang_from_path(tok) {
            return Some(lang);
        }
    }
    None
}

/// Detects a primary language icon from a project's detected `stack_label` (e.g. `"Rust / TS"`, `"Android"`, `"Next.js"`).
pub fn detect_lang_from_stack(stack: &str) -> Option<LangKind> {
    let lower = stack.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.contains("rust") {
        Some(LangKind::Rust)
    } else if lower.contains("typescript") || lower.split(['/', '·', ',', ' ']).any(|p| p == "ts") {
        Some(LangKind::TypeScript)
    } else if lower.contains("react") || lower.contains("next") || lower.contains("expo") {
        Some(LangKind::React)
    } else if lower.contains("vue") || lower.contains("nuxt") {
        Some(LangKind::Vue)
    } else if lower.contains("svelte") {
        Some(LangKind::Svelte)
    } else if lower.contains("node") || lower.contains("javascript") {
        Some(LangKind::JavaScript)
    } else if lower.contains("python") || lower.contains("django") || lower.contains("fastapi") {
        Some(LangKind::Python)
    } else if lower.contains("android") || lower.contains("kotlin") {
        Some(LangKind::Kotlin)
    } else if lower.contains("flutter") || lower.contains("dart") {
        Some(LangKind::Dart)
    } else if lower.contains("swift") || lower.contains("ios") {
        Some(LangKind::Swift)
    } else if lower.split(['/', '·', ',', ' ']).any(|p| p == "go") || lower.contains("golang") {
        Some(LangKind::Go)
    } else if lower.contains("java") {
        Some(LangKind::Java)
    } else if lower.contains("c++") || lower.contains("cpp") {
        Some(LangKind::Cpp)
    } else if lower.contains("c#") || lower.contains("dotnet") {
        Some(LangKind::CSharp)
    } else if lower.contains("docker") {
        Some(LangKind::Docker)
    } else if lower.contains("web") || lower.contains("html") || lower.contains("astro") {
        Some(LangKind::Html)
    } else {
        None
    }
}

/// Best-effort detection across paths, commands, status strings, and fences.
#[allow(dead_code)]
pub fn detect_lang_any(raw: &str) -> Option<LangKind> {
    detect_lang_from_path(raw)
        .or_else(|| detect_lang_from_command(raw))
        .or_else(|| detect_lang_from_fence(raw))
}

/// Paints a crisp brand-colored vector language icon centered at `center` within `size × size`.
pub fn paint_lang_icon(painter: &Painter, center: Pos2, size: f32, lang: LangKind) {
    paint_lang_glyph(painter, center, size, lang, None);
}

/// Paints a monochrome (silver-shimmer friendly) vector language icon centered at `center`.
pub fn paint_lang_icon_mono(
    painter: &Painter,
    center: Pos2,
    size: f32,
    lang: LangKind,
    color: Color32,
) {
    paint_lang_glyph(painter, center, size, lang, Some(color));
}

fn paint_lang_glyph(
    painter: &Painter,
    c: Pos2,
    s: f32,
    lang: LangKind,
    mono: Option<Color32>,
) {
    let primary = mono.unwrap_or_else(|| lang.brand_color());
    let is_mono = mono.is_some();

    match lang {
        LangKind::Rust => {
            // Authentic Rust cog/gear ring with crisp centered `R`.
            let outer_r = s * 0.45;
            let ring_r = s * 0.34;
            let teeth = 10usize;
            for i in 0..teeth {
                let a = (i as f32 / teeth as f32) * std::f32::consts::TAU;
                let p0 = pos2(c.x + a.cos() * (ring_r - 0.5), c.y + a.sin() * (ring_r - 0.5));
                let p1 = pos2(c.x + a.cos() * outer_r, c.y + a.sin() * outer_r);
                painter.line_segment([p0, p1], Stroke::new((s * 0.13).clamp(1.3, 2.4), primary));
            }
            painter.circle_stroke(c, ring_r, Stroke::new((s * 0.12).clamp(1.2, 2.2), primary));
            painter.text(
                pos2(c.x + s * 0.02, c.y + s * 0.02),
                Align2::CENTER_CENTER,
                "R",
                bold_font((s * 0.52).clamp(7.0, 14.0)),
                primary,
            );
        }
        LangKind::TypeScript | LangKind::JavaScript => {
            let label = if lang == LangKind::TypeScript { "TS" } else { "JS" };
            let r = Rect::from_center_size(c, vec2(s * 0.92, s * 0.92));
            let rad = CornerRadius::same(((s * 0.22).round() as u8).clamp(2, 5));
            if is_mono {
                painter.rect_stroke(r, rad, Stroke::new(1.15, primary), StrokeKind::Inside);
                painter.text(
                    pos2(c.x, c.y + s * 0.04),
                    Align2::CENTER_CENTER,
                    label,
                    bold_font((s * 0.48).clamp(6.8, 12.5)),
                    primary,
                );
            } else {
                painter.rect_filled(r, rad, primary);
                let ink = auto_contrast_ink(primary);
                painter.text(
                    pos2(c.x + s * 0.03, c.y + s * 0.06),
                    Align2::CENTER_CENTER,
                    label,
                    bold_font((s * 0.48).clamp(6.8, 12.5)),
                    ink,
                );
            }
        }
        LangKind::React => {
            // 3 tilted orbital ellipses + nucleus dot.
            let rx = s * 0.45;
            let ry = s * 0.18;
            let st = Stroke::new((s * 0.085).clamp(1.0, 1.7), primary);
            for deg in [0.0_f32, 60.0, 120.0] {
                let rot = deg.to_radians();
                let (cr, sr) = (rot.cos(), rot.sin());
                let segs = 18usize;
                let pts: Vec<Pos2> = (0..=segs)
                    .map(|i| {
                        let a = (i as f32 / segs as f32) * std::f32::consts::TAU;
                        let ex = a.cos() * rx;
                        let ey = a.sin() * ry;
                        pos2(c.x + ex * cr - ey * sr, c.y + ex * sr + ey * cr)
                    })
                    .collect();
                for w in pts.windows(2) {
                    painter.line_segment([w[0], w[1]], st);
                }
            }
            painter.circle_filled(c, (s * 0.11).clamp(1.4, 2.6), primary);
        }
        LangKind::Python => {
            // Classic twin interlocking Python halves (blue top-left, gold bottom-right).
            let top_col = primary;
            let bot_col = mono.unwrap_or(Color32::from_rgb(0xFF, 0xD4, 0x3B));
            let top_r = Rect::from_min_max(
                pos2(c.x - s * 0.34, c.y - s * 0.42),
                pos2(c.x + s * 0.16, c.y + s * 0.04),
            );
            let bot_r = Rect::from_min_max(
                pos2(c.x - s * 0.16, c.y - s * 0.04),
                pos2(c.x + s * 0.34, c.y + s * 0.42),
            );
            let rad = CornerRadius::same(((s * 0.2).round() as u8).clamp(2, 5));
            if is_mono {
                painter.rect_stroke(top_r, rad, Stroke::new(1.15, top_col), StrokeKind::Inside);
                painter.rect_stroke(bot_r, rad, Stroke::new(1.15, bot_col), StrokeKind::Inside);
                painter.circle_filled(pos2(c.x - s * 0.14, c.y - s * 0.24), (s * 0.07).clamp(1.0, 1.8), top_col);
                painter.circle_filled(pos2(c.x + s * 0.14, c.y + s * 0.24), (s * 0.07).clamp(1.0, 1.8), bot_col);
            } else {
                painter.rect_filled(top_r, rad, top_col);
                painter.rect_filled(bot_r, rad, bot_col);
                painter.circle_filled(pos2(c.x - s * 0.14, c.y - s * 0.24), (s * 0.075).clamp(1.1, 2.0), Color32::WHITE);
                painter.circle_filled(pos2(c.x + s * 0.14, c.y + s * 0.24), (s * 0.075).clamp(1.1, 2.0), Color32::from_rgb(0x1E, 0x29, 0x3B));
            }
        }
        LangKind::Kotlin => {
            // Iconic Kotlin notched polygon flag.
            let h = s * 0.40;
            let pts = vec![
                pos2(c.x - h, c.y - h),
                pos2(c.x + h, c.y - h),
                pos2(c.x + s * 0.02, c.y),
                pos2(c.x + h, c.y + h),
                pos2(c.x - h, c.y + h),
            ];
            if is_mono {
                painter.add(Shape::closed_line(pts, Stroke::new(1.25, primary)));
            } else {
                painter.add(Shape::convex_polygon(
                    vec![pts[0], pts[1], pts[2], pts[4]],
                    primary,
                    Stroke::NONE,
                ));
                painter.add(Shape::convex_polygon(
                    vec![pts[2], pts[3], pts[4]],
                    Color32::from_rgb(0xE4, 0x48, 0x57),
                    Stroke::NONE,
                ));
            }
        }
        LangKind::Go => {
            let r = Rect::from_center_size(c, vec2(s * 0.94, s * 0.80));
            let rad = CornerRadius::same(((s * 0.24).round() as u8).clamp(2, 5));
            if is_mono {
                painter.rect_stroke(r, rad, Stroke::new(1.1, primary), StrokeKind::Inside);
                painter.text(c, Align2::CENTER_CENTER, "Go", bold_font((s * 0.48).clamp(6.8, 12.5)), primary);
            } else {
                painter.rect_filled(r, rad, with_alpha(primary, 36));
                painter.rect_stroke(r, rad, Stroke::new(1.1, primary), StrokeKind::Inside);
                painter.text(c, Align2::CENTER_CENTER, "Go", bold_font((s * 0.48).clamp(6.8, 12.5)), primary);
            }
        }
        LangKind::Dart => {
            // Flutter / Dart dual geometric chevron.
            let st = Stroke::new((s * 0.14).clamp(1.4, 2.5), primary);
            let secondary = mono.unwrap_or(Color32::from_rgb(0x38, 0xBD, 0xF8));
            painter.line_segment([pos2(c.x + s * 0.26, c.y - s * 0.36), pos2(c.x - s * 0.26, c.y + s * 0.06)], st);
            painter.line_segment([pos2(c.x + s * 0.26, c.y - s * 0.02), pos2(c.x - s * 0.08, c.y + s * 0.26)], Stroke::new((s * 0.14).clamp(1.4, 2.5), secondary));
            painter.line_segment([pos2(c.x - s * 0.08, c.y + s * 0.26), pos2(c.x + s * 0.24, c.y + s * 0.38)], st);
        }
        LangKind::Swift => {
            let st = Stroke::new((s * 0.12).clamp(1.3, 2.2), primary);
            painter.line_segment([pos2(c.x - s * 0.34, c.y - s * 0.24), pos2(c.x + s * 0.28, c.y + s * 0.28)], st);
            painter.line_segment([pos2(c.x - s * 0.16, c.y - s * 0.34), pos2(c.x + s * 0.32, c.y + s * 0.16)], st);
            painter.line_segment([pos2(c.x - s * 0.34, c.y + s * 0.18), pos2(c.x + s * 0.34, c.y + s * 0.28)], st);
        }
        LangKind::Java => {
            // Minimal coffee cup + steam.
            let st = Stroke::new((s * 0.10).clamp(1.1, 1.8), primary);
            let cup = Rect::from_min_max(pos2(c.x - s * 0.28, c.y - s * 0.04), pos2(c.x + s * 0.20, c.y + s * 0.34));
            painter.rect_stroke(cup, CornerRadius::same(2), st, StrokeKind::Inside);
            painter.line_segment([pos2(c.x - s * 0.32, c.y + s * 0.40), pos2(c.x + s * 0.28, c.y + s * 0.40)], st);
            painter.line_segment([pos2(c.x - s * 0.10, c.y - s * 0.16), pos2(c.x - s * 0.06, c.y - s * 0.36)], st);
            painter.line_segment([pos2(c.x + s * 0.08, c.y - s * 0.16), pos2(c.x + s * 0.12, c.y - s * 0.36)], st);
        }
        LangKind::Ruby => {
            let pts = vec![
                pos2(c.x - s * 0.22, c.y - s * 0.34),
                pos2(c.x + s * 0.22, c.y - s * 0.34),
                pos2(c.x + s * 0.40, c.y - s * 0.06),
                pos2(c.x, c.y + s * 0.38),
                pos2(c.x - s * 0.40, c.y - s * 0.06),
            ];
            if is_mono {
                painter.add(Shape::closed_line(pts, Stroke::new(1.2, primary)));
            } else {
                painter.add(Shape::convex_polygon(pts, primary, Stroke::NONE));
            }
        }
        LangKind::Vue => {
            let st = Stroke::new((s * 0.13).clamp(1.3, 2.2), primary);
            let inner_col = mono.unwrap_or(Color32::from_rgb(0x35, 0x49, 0x5E));
            painter.line_segment([pos2(c.x - s * 0.38, c.y - s * 0.32), pos2(c.x, c.y + s * 0.36)], st);
            painter.line_segment([pos2(c.x, c.y + s * 0.36), pos2(c.x + s * 0.38, c.y - s * 0.32)], st);
            let st2 = Stroke::new((s * 0.10).clamp(1.1, 1.8), inner_col);
            painter.line_segment([pos2(c.x - s * 0.19, c.y - s * 0.32), pos2(c.x, c.y + s * 0.04)], st2);
            painter.line_segment([pos2(c.x, c.y + s * 0.04), pos2(c.x + s * 0.19, c.y - s * 0.32)], st2);
        }
        LangKind::Html => {
            let st = Stroke::new((s * 0.12).clamp(1.2, 2.0), primary);
            // `<` and `>`
            painter.line_segment([pos2(c.x - s * 0.12, c.y - s * 0.28), pos2(c.x - s * 0.38, c.y)], st);
            painter.line_segment([pos2(c.x - s * 0.38, c.y), pos2(c.x - s * 0.12, c.y + s * 0.28)], st);
            painter.line_segment([pos2(c.x + s * 0.12, c.y - s * 0.28), pos2(c.x + s * 0.38, c.y)], st);
            painter.line_segment([pos2(c.x + s * 0.38, c.y), pos2(c.x + s * 0.12, c.y + s * 0.28)], st);
            painter.line_segment([pos2(c.x + s * 0.06, c.y - s * 0.32), pos2(c.x - s * 0.06, c.y + s * 0.32)], st);
        }
        LangKind::Css => {
            let st = Stroke::new((s * 0.12).clamp(1.2, 2.0), primary);
            // Crisp `#` symbol for stylesheets.
            painter.line_segment([pos2(c.x - s * 0.12, c.y - s * 0.34), pos2(c.x - s * 0.20, c.y + s * 0.34)], st);
            painter.line_segment([pos2(c.x + s * 0.20, c.y - s * 0.34), pos2(c.x + s * 0.12, c.y + s * 0.34)], st);
            painter.line_segment([pos2(c.x - s * 0.34, c.y - s * 0.12), pos2(c.x + s * 0.34, c.y - s * 0.12)], st);
            painter.line_segment([pos2(c.x - s * 0.34, c.y + s * 0.14), pos2(c.x + s * 0.34, c.y + s * 0.14)], st);
        }
        LangKind::Json => {
            painter.text(
                c,
                Align2::CENTER_CENTER,
                "{}",
                bold_font((s * 0.62).clamp(8.5, 14.5)),
                primary,
            );
        }
        LangKind::Sql => {
            // 3-tier database cylinder.
            let st = Stroke::new((s * 0.10).clamp(1.1, 1.8), primary);
            let w = s * 0.34;
            painter.line_segment([pos2(c.x - w, c.y - s * 0.26), pos2(c.x + w, c.y - s * 0.26)], st);
            painter.line_segment([pos2(c.x - w, c.y), pos2(c.x + w, c.y)], st);
            painter.line_segment([pos2(c.x - w, c.y + s * 0.26), pos2(c.x + w, c.y + s * 0.26)], st);
            painter.line_segment([pos2(c.x - w, c.y - s * 0.26), pos2(c.x - w, c.y + s * 0.26)], st);
            painter.line_segment([pos2(c.x + w, c.y - s * 0.26), pos2(c.x + w, c.y + s * 0.26)], st);
        }
        LangKind::Shell => {
            let st = Stroke::new((s * 0.12).clamp(1.25, 2.0), primary);
            painter.line_segment([pos2(c.x - s * 0.34, c.y - s * 0.22), pos2(c.x - s * 0.08, c.y)], st);
            painter.line_segment([pos2(c.x - s * 0.08, c.y), pos2(c.x - s * 0.34, c.y + s * 0.22)], st);
            painter.line_segment([pos2(c.x + s * 0.02, c.y + s * 0.22), pos2(c.x + s * 0.34, c.y + s * 0.22)], st);
        }
        LangKind::Docker => {
            // Stacked container grid.
            let cell = s * 0.20;
            let gap = s * 0.06;
            for (gx, gy) in [(-1, -1), (0, -1), (-1, 0), (0, 0), (1, 0)] {
                let r = Rect::from_center_size(
                    pos2(c.x + gx as f32 * (cell + gap), c.y + gy as f32 * (cell + gap) - s * 0.04),
                    vec2(cell, cell),
                );
                if is_mono {
                    painter.rect_stroke(r, CornerRadius::same(1), Stroke::new(1.0, primary), StrokeKind::Inside);
                } else {
                    painter.rect_filled(r, CornerRadius::same(1), primary);
                }
            }
            painter.line_segment(
                [pos2(c.x - s * 0.38, c.y + s * 0.28), pos2(c.x + s * 0.38, c.y + s * 0.28)],
                Stroke::new((s * 0.11).clamp(1.2, 2.0), primary),
            );
        }
        LangKind::Git => {
            let st = Stroke::new((s * 0.11).clamp(1.2, 1.9), primary);
            let n1 = pos2(c.x - s * 0.22, c.y - s * 0.28);
            let n2 = pos2(c.x - s * 0.22, c.y + s * 0.28);
            let n3 = pos2(c.x + s * 0.24, c.y - s * 0.06);
            painter.line_segment([n1, n2], st);
            painter.line_segment([n1, n3], st);
            for p in [n1, n2, n3] {
                painter.circle_filled(p, (s * 0.12).clamp(1.5, 2.6), primary);
            }
        }
        LangKind::Markdown => {
            painter.text(
                c,
                Align2::CENTER_CENTER,
                "M↓",
                bold_font((s * 0.50).clamp(7.0, 12.5)),
                primary,
            );
        }
        LangKind::Config => {
            let st = Stroke::new((s * 0.10).clamp(1.1, 1.8), primary);
            for (dy, dot_x) in [(-0.24_f32, -0.10_f32), (0.0, 0.14), (0.24, -0.04)] {
                let y = c.y + s * dy;
                painter.line_segment([pos2(c.x - s * 0.34, y), pos2(c.x + s * 0.34, y)], st);
                painter.circle_filled(pos2(c.x + s * dot_x, y), (s * 0.10).clamp(1.3, 2.2), primary);
            }
        }
        LangKind::Cpp | LangKind::C | LangKind::CSharp | LangKind::Php | LangKind::Svelte => {
            let txt = match lang {
                LangKind::Cpp => "C+",
                LangKind::C => "C",
                LangKind::CSharp => "C#",
                LangKind::Php => "P",
                LangKind::Svelte => "S",
                _ => "",
            };
            let r = Rect::from_center_size(c, vec2(s * 0.90, s * 0.90));
            let rad = CornerRadius::same(((s * 0.24).round() as u8).clamp(2, 5));
            if is_mono {
                painter.rect_stroke(r, rad, Stroke::new(1.1, primary), StrokeKind::Inside);
                painter.text(c, Align2::CENTER_CENTER, txt, bold_font((s * 0.48).clamp(6.8, 12.5)), primary);
            } else {
                painter.rect_filled(r, rad, with_alpha(primary, 38));
                painter.rect_stroke(r, rad, Stroke::new(1.1, primary), StrokeKind::Inside);
                painter.text(c, Align2::CENTER_CENTER, txt, bold_font((s * 0.48).clamp(6.8, 12.5)), primary);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_languages_from_paths_commands_fences_and_stacks() {
        assert_eq!(detect_lang_from_path("apps/windows-native/src/ui/coding.rs"), Some(LangKind::Rust));
        assert_eq!(detect_lang_from_path("Cargo.toml"), Some(LangKind::Rust));
        assert_eq!(detect_lang_from_path("src/server/server.ts:42"), Some(LangKind::TypeScript));
        assert_eq!(detect_lang_from_path("src/App.tsx"), Some(LangKind::React));
        assert_eq!(detect_lang_from_path("OffersScreen.kt"), Some(LangKind::Kotlin));
        assert_eq!(detect_lang_from_path("main.py"), Some(LangKind::Python));
        assert_eq!(detect_lang_from_path("Dockerfile"), Some(LangKind::Docker));

        assert_eq!(detect_lang_from_command("cargo test --release"), Some(LangKind::Rust));
        assert_eq!(detect_lang_from_command("npx tsc --noEmit"), Some(LangKind::TypeScript));
        assert_eq!(detect_lang_from_command("npm run build"), Some(LangKind::JavaScript));
        assert_eq!(detect_lang_from_command("pytest tests/"), Some(LangKind::Python));
        assert_eq!(detect_lang_from_command(".\\gradlew.bat :app:compileDebugKotlin"), Some(LangKind::Kotlin));
        assert_eq!(detect_lang_from_command("go test ./..."), Some(LangKind::Go));
        assert_eq!(detect_lang_from_command("git status"), Some(LangKind::Git));

        assert_eq!(detect_lang_from_fence("rust"), Some(LangKind::Rust));
        assert_eq!(detect_lang_from_fence("ts"), Some(LangKind::TypeScript));
        assert_eq!(detect_lang_from_fence("python"), Some(LangKind::Python));

        assert_eq!(detect_lang_from_stack("Rust / TS"), Some(LangKind::Rust));
        assert_eq!(detect_lang_from_stack("React · Vite"), Some(LangKind::React));
        assert_eq!(detect_lang_from_stack("Android"), Some(LangKind::Kotlin));
        assert_eq!(detect_lang_from_stack("Python"), Some(LangKind::Python));
    }
}
