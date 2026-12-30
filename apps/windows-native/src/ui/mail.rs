use crate::models::{
    MailAccountInfo, MailFolderInfo, MailMessageDetail, MailMessageSummary, Teammate,
};
use crate::theme::{
    bold_font, medium_font, mono_font, paint_curved_canvas, paint_modal_backdrop, regular_font,
    with_alpha, ACCENT_AMBER, ACCENT_BLUE, ACCENT_COBALT, ACCENT_GREEN, ACCENT_RED,
    ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED, BG_HOVER, BG_INPUT, BG_RAIL,
    BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE, SHELL_GUTTER, TEXT_FAINT,
    TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{
    paint_check, paint_close, paint_eye, paint_eye_off, paint_plus, paint_refresh, paint_search,
    paint_send_arrow, paint_trash,
};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit,
};
use serde_json::json;

#[derive(Debug, Clone)]
pub struct MailSendRequest {
    pub account_id: String,
    pub to: String,
    pub cc: Option<String>,
    pub subject: String,
    pub text: String,
    pub in_reply_to: Option<String>,
    pub references: Option<String>,
}

#[derive(Debug, Clone)]
pub struct MailViewState {
    pub selected_account_id: Option<String>,
    pub selected_folder: String,
    pub selected_uid: Option<u64>,
    pub search_query: String,
    pub unread_only: bool,
    pub reply_text: String,
    pub reply_cc: String,
    pub compose_open: bool,
    pub compose_to: String,
    pub compose_cc: String,
    pub compose_subject: String,
    pub compose_body: String,
    pub loading_messages: bool,
    pub loading_detail: bool,
    pub sending: bool,
    pub error: Option<String>,
    // Built-in Connect Mailbox (IMAP/SMTP) modal state
    pub connect_open: bool,
    pub connect_provider: String,
    pub connect_address: String,
    pub connect_password: String,
    pub connect_show_password: bool,
    pub connect_label: String,
    pub connect_username: String,
    pub connect_imap_host: String,
    pub connect_imap_port: String,
    pub connect_imap_secure: bool,
    pub connect_smtp_host: String,
    pub connect_smtp_port: String,
    pub connect_smtp_secure: bool,
    pub connect_self_signed: bool,
    pub connect_watch_inbox: bool,
    pub connect_agent_id: String,
    pub connect_pending_request_id: Option<String>,
    pub connect_advanced_open: bool,
    pub connect_detecting: bool,
    pub connect_submitting: bool,
    pub connect_note: Option<String>,
    pub connect_error: Option<String>,
}

impl Default for MailViewState {
    fn default() -> Self {
        Self {
            selected_account_id: None,
            selected_folder: "INBOX".to_string(),
            selected_uid: None,
            search_query: String::new(),
            unread_only: false,
            reply_text: String::new(),
            reply_cc: String::new(),
            compose_open: false,
            compose_to: String::new(),
            compose_cc: String::new(),
            compose_subject: String::new(),
            compose_body: String::new(),
            loading_messages: false,
            loading_detail: false,
            sending: false,
            error: None,
            connect_open: false,
            connect_provider: "gmail".to_string(),
            connect_address: String::new(),
            connect_password: String::new(),
            connect_show_password: false,
            connect_label: String::new(),
            connect_username: String::new(),
            connect_imap_host: "imap.gmail.com".to_string(),
            connect_imap_port: "993".to_string(),
            connect_imap_secure: true,
            connect_smtp_host: "smtp.gmail.com".to_string(),
            connect_smtp_port: "465".to_string(),
            connect_smtp_secure: true,
            connect_self_signed: false,
            connect_watch_inbox: true,
            connect_agent_id: String::new(),
            connect_pending_request_id: None,
            connect_advanced_open: false,
            connect_detecting: false,
            connect_submitting: false,
            connect_note: Some("Gmail requires a 16-character Google App Password when 2-Step Verification is enabled.".to_string()),
            connect_error: None,
        }
    }
}

impl MailViewState {
    pub fn open_connect_modal(&mut self, agent_id: Option<String>, request_id: Option<String>) {
        self.connect_open = true;
        self.connect_error = None;
        self.connect_submitting = false;
        self.connect_detecting = false;
        self.connect_pending_request_id = request_id;
        if let Some(aid) = agent_id {
            self.connect_agent_id = aid;
        }
        if self.connect_imap_host.trim().is_empty() && self.connect_provider != "custom" {
            self.apply_mail_preset(&self.connect_provider.clone());
        }
    }

    pub fn apply_mail_preset(&mut self, preset: &str) {
        self.connect_provider = preset.to_string();
        self.connect_error = None;
        match preset {
            "gmail" => {
                self.connect_imap_host = "imap.gmail.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.gmail.com".into();
                self.connect_smtp_port = "465".into();
                self.connect_smtp_secure = true;
                self.connect_note = Some("Gmail requires a 16-character Google App Password when 2-Step Verification is enabled.".into());
            }
            "outlook" => {
                self.connect_imap_host = "outlook.office365.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.office365.com".into();
                self.connect_smtp_port = "587".into();
                self.connect_smtp_secure = false;
                self.connect_note = Some("Enable IMAP in Outlook settings and use an App Password if 2FA is active.".into());
            }
            "icloud" => {
                self.connect_imap_host = "imap.mail.me.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.mail.me.com".into();
                self.connect_smtp_port = "587".into();
                self.connect_smtp_secure = false;
                self.connect_note = Some("iCloud Mail requires an App-Specific Password from appleid.apple.com.".into());
            }
            "fastmail" => {
                self.connect_imap_host = "imap.fastmail.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.fastmail.com".into();
                self.connect_smtp_port = "465".into();
                self.connect_smtp_secure = true;
                self.connect_note = Some("Generate an App Password in Fastmail Settings → Privacy & Security.".into());
            }
            "yahoo" => {
                self.connect_imap_host = "imap.mail.yahoo.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.mail.yahoo.com".into();
                self.connect_smtp_port = "465".into();
                self.connect_smtp_secure = true;
                self.connect_note = Some("Yahoo Mail requires a generated App Password from Account Security.".into());
            }
            "zoho" => {
                self.connect_imap_host = "imap.zoho.com".into();
                self.connect_imap_port = "993".into();
                self.connect_imap_secure = true;
                self.connect_smtp_host = "smtp.zoho.com".into();
                self.connect_smtp_port = "465".into();
                self.connect_smtp_secure = true;
                self.connect_note = Some("Enable IMAP Access in Zoho Mail Settings and use an App Password if 2FA is on.".into());
            }
            _ => {
                self.connect_provider = "custom".into();
                self.connect_advanced_open = true;
                self.connect_note = Some("Enter your IMAP and SMTP host & ports, or click Auto-detect after entering your email.".into());
            }
        }
    }
}

#[derive(Debug, Default)]
pub struct MailViewAction {
    pub refresh_accounts: bool,
    pub load_folders: Option<String>,
    pub load_messages: Option<(String, String, bool, String)>, // (account_id, folder, unread_only, query)
    pub read_message: Option<(String, String, u64)>,
    pub mark_read: Option<(String, String, u64, bool)>,
    pub send_mail: Option<MailSendRequest>,
    pub detect_mail: Option<String>,
    pub connect_mail: Option<serde_json::Value>,
    pub assign_existing_mail: Option<(String, String, Option<String>)>, // (agent_id, account_id, request_id)
    pub check_mail: Option<String>,
    pub remove_mail: Option<String>,
    pub open_connections_settings: bool,
}

pub fn extract_reply_address(raw: &str) -> String {
    let trimmed = raw.trim();
    if let (Some(lt), Some(gt)) = (trimmed.rfind('<'), trimmed.rfind('>')) {
        if gt > lt + 1 {
            return trimmed[lt + 1..gt].trim().to_string();
        }
    }
    trimmed.to_string()
}

pub fn extract_sender_display(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(lt) = trimmed.find('<') {
        let name = trimmed[..lt].trim().trim_matches('"');
        if !name.is_empty() {
            return name.to_string();
        }
    }
    trimmed.to_string()
}

pub fn format_reply_subject(subject: &str) -> String {
    let s = subject.trim();
    if s.to_ascii_lowercase().starts_with("re:") {
        s.to_string()
    } else if s.is_empty() {
        "Re:".to_string()
    } else {
        format!("Re: {s}")
    }
}

fn short_mail_date(raw: &str) -> String {
    let s = raw.trim();
    if let Some(local) = crate::ui::parse_local_datetime(s).or_else(|| {
        chrono::DateTime::parse_from_rfc2822(s)
            .ok()
            .map(|dt| dt.with_timezone(&chrono::Local))
    }) {
        return local.format("%m-%d %H:%M").to_string();
    }
    if s.len() >= 16 {
        format!("{} {}", &s[5..10], &s[11..16])
    } else {
        s.to_string()
    }
}

#[allow(clippy::too_many_arguments)]
pub fn show_mail_view(
    ctx: &egui::Context,
    state: &mut MailViewState,
    accounts: &[MailAccountInfo],
    folders: &[MailFolderInfo],
    messages: &[MailMessageSummary],
    detail: Option<&MailMessageDetail>,
    agents: &[Teammate],
) -> MailViewAction {
    let mut action = MailViewAction::default();

    // Auto-select first mailbox when loaded.
    if state.selected_account_id.is_none() {
        if let Some(first) = accounts.first() {
            state.selected_account_id = Some(first.id.clone());
        }
    }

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
            if accounts.is_empty() {
                paint_curved_canvas(ui.painter(), ui.max_rect());
                ui.vertical_centered(|ui| {
                    ui.add_space((ui.available_height() * 0.28).max(48.0));
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(14))
                        .inner_margin(egui::Margin::same(28))
                        .show(ui, |ui| {
                            ui.set_max_width(420.0);
                            ui.vertical_centered(|ui| {
                                ui.label(egui::RichText::new("No Mailbox Connected").font(bold_font(18.0)).color(TEXT_PRIMARY()));
                                ui.add_space(6.0);
                                ui.label(
                                    egui::RichText::new("Connect any IMAP/SMTP mailbox (Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho, or custom server) to read and reply to real emails here.")
                                        .font(regular_font(12.5))
                                        .color(TEXT_MUTED()),
                                );
                                ui.add_space(16.0);
                                ui.horizontal(|ui| {
                                    if ui
                                        .add(
                                            egui::Button::new(
                                                egui::RichText::new("Connect Mailbox")
                                                    .font(medium_font(12.5))
                                                    .color(ACCENT_WHITE_BTN_TEXT()),
                                            )
                                            .fill(ACCENT_WHITE_BTN())
                                            .corner_radius(CornerRadius::same(8))
                                            .min_size(vec2(146.0, 34.0)),
                                        )
                                        .clicked()
                                    {
                                        state.open_connect_modal(None, None);
                                    }
                                    if ui
                                        .add(
                                            egui::Button::new("Refresh")
                                                .fill(BG_ELEVATED())
                                                .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                                                .corner_radius(CornerRadius::same(8))
                                                .min_size(vec2(82.0, 34.0)),
                                        )
                                        .clicked()
                                    {
                                        action.refresh_accounts = true;
                                    }
                                });
                            });
                        });
                });
                return;
            }

            let full = ui.max_rect();
            let left_w = 248.0_f32.min((full.width() * 0.26).max(200.0));
            let left_rect = Rect::from_min_max(full.min, pos2(full.min.x + left_w, full.max.y));
            let mail_canvas = Rect::from_min_max(pos2(left_rect.max.x + SHELL_GUTTER, full.min.y), full.max);
            let list_w = 316.0_f32.min((mail_canvas.width() * 0.36).max(240.0));
            let list_rect = Rect::from_min_max(
                pos2(mail_canvas.min.x + 2.0, mail_canvas.min.y + 2.0),
                pos2(mail_canvas.min.x + list_w, mail_canvas.max.y - 2.0),
            );
            let read_rect = Rect::from_min_max(
                pos2(list_rect.max.x, mail_canvas.min.y + 2.0),
                pos2(mail_canvas.max.x - 2.0, mail_canvas.max.y - 2.0),
            );

            // 1. Seamless #111113 Left Pane: Compose + Mailboxes + Folders
            ui.painter().rect_filled(left_rect, CornerRadius::ZERO, BG_SIDEBAR());
            // Curved #0C0C0D workspace container for Mail List + Reader.
            paint_curved_canvas(ui.painter(), mail_canvas);
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(left_rect.shrink(12.0)), |ui| {
                ui.horizontal(|ui| {
                    ui.label(egui::RichText::new("Mail").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (rr, rresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        if rresp.hovered() {
                            ui.painter().rect_filled(rr, CornerRadius::same(6), BG_ELEVATED());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_refresh(ui.painter(), rr.center(), 12.0, TEXT_SECONDARY());
                        if rresp.on_hover_text("Refresh mail").clicked() {
                            action.refresh_accounts = true;
                            if let Some(aid) = state.selected_account_id.clone() {
                                action.load_messages = Some((aid, state.selected_folder.clone(), state.unread_only, state.search_query.clone()));
                            }
                        }

                        let (pr, presp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        if presp.hovered() {
                            ui.painter().rect_filled(pr, CornerRadius::same(6), BG_ELEVATED());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_plus(ui.painter(), pr.center(), 12.0, TEXT_SECONDARY());
                        if presp.on_hover_text("Connect another mailbox (IMAP/SMTP)").clicked() {
                            state.open_connect_modal(None, None);
                        }
                    });
                });
                ui.add_space(10.0);

                if ui
                    .add(
                        egui::Button::new(
                            egui::RichText::new("+  Compose")
                                .font(medium_font(12.0))
                                .color(ACCENT_WHITE_BTN_TEXT()),
                        )
                        .fill(ACCENT_WHITE_BTN())
                        .corner_radius(CornerRadius::same(8))
                        .min_size(vec2(ui.available_width(), 32.0)),
                    )
                    .clicked()
                {
                    state.compose_open = true;
                }

                ui.add_space(14.0);
                ui.label(egui::RichText::new("MAILBOXES").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                for acc in accounts {
                    let sel = state.selected_account_id.as_deref() == Some(acc.id.as_str());
                    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 44.0), Sense::click());
                    let row_hovered = resp.hovered() || ui.rect_contains_pointer(r);
                    if sel {
                        ui.painter().rect_filled(r, CornerRadius::same(8), BG_ELEVATED());
                    } else if row_hovered {
                        ui.painter().rect_filled(r, CornerRadius::same(8), BG_HOVER());
                    }
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().circle_filled(pos2(r.min.x + 10.0, r.min.y + 15.0), 3.0, ACCENT_GREEN());
                    let right_reserve = if row_hovered || sel { 46.0 } else { 14.0 };
                    let max_c = ((r.width() - 22.0 - right_reserve) / 6.2).max(10.0) as usize;
                    let addr_short: String = if acc.address.chars().count() > max_c {
                        format!("{}…", acc.address.chars().take(max_c.saturating_sub(1)).collect::<String>())
                    } else {
                        acc.address.clone()
                    };
                    ui.painter().text(pos2(r.min.x + 19.0, r.min.y + 15.0), Align2::LEFT_CENTER, addr_short, if sel { medium_font(11.5) } else { regular_font(11.5) }, TEXT_PRIMARY());
                    let prov = if !acc.provider.is_empty() { &acc.provider } else { &acc.label };
                    ui.painter().text(pos2(r.min.x + 19.0, r.min.y + 30.0), Align2::LEFT_CENTER, prov, regular_font(10.0), TEXT_MUTED());

                    let mut action_clicked = false;
                    if row_hovered || sel {
                        let del_r = Rect::from_center_size(pos2(r.max.x - 12.0, r.center().y), vec2(20.0, 20.0));
                        let del_resp = ui
                            .interact(del_r, egui::Id::new(("mail_acc_del", &acc.id)), Sense::click())
                            .on_hover_text("Disconnect mailbox");
                        if del_resp.hovered() {
                            ui.painter().rect_filled(del_r, CornerRadius::same(5), with_alpha(ACCENT_RED(), 32));
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_trash(ui.painter(), del_r.center(), 10.5, if del_resp.hovered() { ACCENT_RED() } else { TEXT_MUTED() });
                        if del_resp.clicked() {
                            action.remove_mail = Some(acc.id.clone());
                            action_clicked = true;
                        }

                        let chk_r = Rect::from_center_size(pos2(del_r.min.x - 12.0, r.center().y), vec2(20.0, 20.0));
                        let chk_resp = ui
                            .interact(chk_r, egui::Id::new(("mail_acc_chk", &acc.id)), Sense::click())
                            .on_hover_text("Test IMAP / SMTP connection");
                        if chk_resp.hovered() {
                            ui.painter().rect_filled(chk_r, CornerRadius::same(5), BG_HOVER());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_check(ui.painter(), chk_r.center(), 10.5, if chk_resp.hovered() { ACCENT_GREEN() } else { TEXT_MUTED() });
                        if chk_resp.clicked() {
                            action.check_mail = Some(acc.id.clone());
                            action_clicked = true;
                        }
                    }

                    if !action_clicked && resp.clicked() && !sel {
                        state.selected_account_id = Some(acc.id.clone());
                        state.selected_folder = "INBOX".to_string();
                        state.selected_uid = None;
                        action.load_folders = Some(acc.id.clone());
                        action.load_messages = Some((acc.id.clone(), "INBOX".to_string(), state.unread_only, state.search_query.clone()));
                    }
                }

                ui.add_space(14.0);
                ui.label(egui::RichText::new("FOLDERS").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                egui::ScrollArea::vertical().id_salt("mail_folders_scroll").auto_shrink([false, false]).show(ui, |ui| {
                    let default_folders = [MailFolderInfo { path: "INBOX".into(), name: "Inbox".into(), ..Default::default() }];
                    let list: &[MailFolderInfo] = if folders.is_empty() { &default_folders } else { folders };
                    for f in list {
                        let sel = state.selected_folder.eq_ignore_ascii_case(&f.path);
                        let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 28.0), Sense::click());
                        if sel {
                            ui.painter().rect_filled(r, CornerRadius::same(7), BG_ELEVATED());
                        } else if resp.hovered() {
                            ui.painter().rect_filled(r, CornerRadius::same(7), BG_HOVER());
                        }
                        if resp.hovered() {
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        ui.painter().text(
                            pos2(r.min.x + 10.0, r.center().y),
                            Align2::LEFT_CENTER,
                            &f.name,
                            if sel { medium_font(11.8) } else { regular_font(11.8) },
                            if sel { TEXT_PRIMARY() } else { TEXT_SECONDARY() },
                        );
                        if resp.clicked() {
                            state.selected_folder = f.path.clone();
                            state.selected_uid = None;
                            if let Some(aid) = state.selected_account_id.clone() {
                                action.load_messages = Some((aid, f.path.clone(), state.unread_only, state.search_query.clone()));
                            }
                        }
                    }
                });
            });

            // 2. Middle Pane: Search + All/Unread + Message List
            ui.painter().line_segment(
                [pos2(list_rect.max.x - 0.5, list_rect.min.y), pos2(list_rect.max.x - 0.5, list_rect.max.y)],
                Stroke::new(1.0, BORDER_HAIRLINE()),
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(list_rect.shrink(10.0)), |ui| {
                // Search bar
                let sr = Rect::from_min_size(ui.cursor().min, vec2(ui.available_width(), 30.0));
                ui.allocate_exact_size(sr.size(), Sense::hover());
                ui.painter().rect_filled(sr, CornerRadius::same(8), BG_INPUT());
                ui.painter().rect_stroke(sr, CornerRadius::same(8), Stroke::new(1.0, BORDER_SUBTLE()), StrokeKind::Inside);
                paint_search(ui.painter(), pos2(sr.min.x + 14.0, sr.center().y), 11.5, TEXT_MUTED());
                let er = Rect::from_min_max(pos2(sr.min.x + 26.0, sr.min.y + 4.0), pos2(sr.max.x - 8.0, sr.max.y - 4.0));
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(er), |ui| {
                    let sresp = ui.add(
                        TextEdit::singleline(&mut state.search_query)
                            .hint_text(egui::RichText::new("Search mail…").color(TEXT_FAINT()))
                            .frame(false)
                            .desired_width(er.width()),
                    );
                    if sresp.lost_focus() && ui.input(|i| i.key_pressed(Key::Enter)) {
                        if let Some(aid) = state.selected_account_id.clone() {
                            action.load_messages = Some((aid, state.selected_folder.clone(), state.unread_only, state.search_query.clone()));
                        }
                    }
                });

                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    for (unread, lbl) in [(false, "All"), (true, "Unread")] {
                        let sel = state.unread_only == unread;
                        if ui
                            .add(
                                egui::Button::new(egui::RichText::new(lbl).font(if sel { medium_font(11.0) } else { regular_font(11.0) }).color(if sel { TEXT_PRIMARY() } else { TEXT_MUTED() }))
                                    .fill(if sel { BG_ELEVATED() } else { Color32::TRANSPARENT })
                                    .corner_radius(CornerRadius::same(6))
                                    .min_size(vec2(52.0, 22.0)),
                            )
                            .clicked()
                            && !sel
                        {
                            state.unread_only = unread;
                            if let Some(aid) = state.selected_account_id.clone() {
                                action.load_messages = Some((aid, state.selected_folder.clone(), unread, state.search_query.clone()));
                            }
                        }
                    }
                    if state.loading_messages {
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(egui::RichText::new("Syncing…").font(regular_font(10.5)).color(TEXT_FAINT()));
                        });
                    }
                });

                ui.add_space(6.0);
                if let Some(err) = &state.error {
                    ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
                    ui.add_space(4.0);
                }

                egui::ScrollArea::vertical().id_salt("mail_list_scroll").auto_shrink([false, false]).show(ui, |ui| {
                    if messages.is_empty() {
                        ui.add_space(16.0);
                        ui.label(
                            egui::RichText::new(if state.loading_messages {
                                "Loading messages…"
                            } else {
                                "No messages in this folder."
                            })
                            .font(regular_font(12.0))
                            .color(TEXT_MUTED()),
                        );
                    } else {
                        for m in messages {
                            let sel = state.selected_uid == Some(m.uid);
                            let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 58.0), Sense::click());
                            if sel {
                                ui.painter().rect_filled(r, CornerRadius::same(8), BG_ELEVATED());
                                ui.painter().rect_stroke(r, CornerRadius::same(8), Stroke::new(1.0, BORDER_STRONG()), StrokeKind::Inside);
                            } else if resp.hovered() {
                                ui.painter().rect_filled(r, CornerRadius::same(8), BG_HOVER());
                            }
                            if resp.hovered() {
                                ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                            }
                            if !m.seen {
                                ui.painter().circle_filled(pos2(r.min.x + 9.0, r.min.y + 18.0), 3.2, ACCENT_BLUE());
                            }
                            let sender = extract_sender_display(&m.from);
                            let max_s = ((r.width() - 96.0) / 6.3).max(10.0) as usize;
                            let sender_short: String = if sender.chars().count() > max_s {
                                format!("{}…", sender.chars().take(max_s.saturating_sub(1)).collect::<String>())
                            } else {
                                sender
                            };
                            ui.painter().text(
                                pos2(r.min.x + 18.0, r.min.y + 18.0),
                                Align2::LEFT_CENTER,
                                sender_short,
                                if !m.seen || sel { bold_font(11.8) } else { medium_font(11.8) },
                                TEXT_PRIMARY(),
                            );
                            ui.painter().text(
                                pos2(r.max.x - 8.0, r.min.y + 18.0),
                                Align2::RIGHT_CENTER,
                                short_mail_date(&m.date),
                                mono_font(9.5),
                                TEXT_FAINT(),
                            );
                            let max_sub = ((r.width() - 28.0) / 6.1).max(14.0) as usize;
                            let sub_short: String = if m.subject.chars().count() > max_sub {
                                format!("{}…", m.subject.chars().take(max_sub.saturating_sub(1)).collect::<String>())
                            } else {
                                m.subject.clone()
                            };
                            ui.painter().text(
                                pos2(r.min.x + 18.0, r.min.y + 39.0),
                                Align2::LEFT_CENTER,
                                sub_short,
                                regular_font(11.2),
                                if !m.seen { TEXT_SECONDARY() } else { TEXT_MUTED() },
                            );
                            if resp.clicked() {
                                state.selected_uid = Some(m.uid);
                                state.reply_text.clear();
                                state.reply_cc.clear();
                                if let Some(aid) = state.selected_account_id.clone() {
                                    action.read_message = Some((aid.clone(), state.selected_folder.clone(), m.uid));
                                    if !m.seen {
                                        action.mark_read = Some((aid, state.selected_folder.clone(), m.uid, true));
                                    }
                                }
                            }
                            ui.add_space(3.0);
                        }
                    }
                });
            });

            // 3. Right Pane: Reader + Inline Reply Composer
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(read_rect), |ui| {
                let Some(d) = detail else {
                    ui.vertical_centered(|ui| {
                        ui.add_space((read_rect.height() * 0.4).max(60.0));
                        ui.label(
                            egui::RichText::new(if state.loading_detail {
                                "Loading email…"
                            } else {
                                "Select a message to read and reply."
                            })
                            .font(regular_font(13.0))
                            .color(TEXT_MUTED()),
                        );
                    });
                    return;
                };

                let reply_h = 152.0_f32;
                let reader_rect = Rect::from_min_max(read_rect.min, pos2(read_rect.max.x, read_rect.max.y - reply_h));
                let reply_rect = Rect::from_min_max(pos2(read_rect.min.x, reader_rect.max.y), read_rect.max);

                // Reader Header + Body
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(reader_rect.shrink(18.0)), |ui| {
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(&d.subject).font(bold_font(17.0)).color(TEXT_PRIMARY()));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let mark_lbl = if d.seen { "Mark unread" } else { "Mark read" };
                            if ui
                                .add(egui::Button::new(egui::RichText::new(mark_lbl).font(regular_font(11.0)).color(TEXT_SECONDARY())).fill(BG_CARD()).stroke(Stroke::new(1.0, BORDER_SUBTLE())).corner_radius(CornerRadius::same(7)))
                                .clicked()
                            {
                                if let Some(aid) = state.selected_account_id.clone() {
                                    action.mark_read = Some((aid, d.folder.clone(), d.uid, !d.seen));
                                }
                            }
                        });
                    });
                    ui.add_space(6.0);
                    ui.horizontal_wrapped(|ui| {
                        ui.label(egui::RichText::new(format!("From: {}", d.from)).font(regular_font(11.5)).color(TEXT_SECONDARY()));
                        ui.label(egui::RichText::new("·").color(TEXT_FAINT()));
                        ui.label(egui::RichText::new(short_mail_date(&d.date)).font(mono_font(10.5)).color(TEXT_FAINT()));
                    });
                    if !d.to.is_empty() {
                        ui.label(egui::RichText::new(format!("To: {}", d.to)).font(regular_font(11.0)).color(TEXT_MUTED()));
                    }
                    if !d.cc.is_empty() {
                        ui.label(egui::RichText::new(format!("Cc: {}", d.cc)).font(regular_font(11.0)).color(TEXT_MUTED()));
                    }
                    if !d.attachments.is_empty() {
                        ui.add_space(6.0);
                        ui.horizontal_wrapped(|ui| {
                            for att in &d.attachments {
                                egui::Frame::NONE
                                    .fill(BG_CARD())
                                    .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                                    .corner_radius(CornerRadius::same(6))
                                    .inner_margin(egui::Margin::symmetric(8, 3))
                                    .show(ui, |ui| {
                                        ui.label(egui::RichText::new(&att.filename).font(mono_font(10.5)).color(TEXT_SECONDARY()));
                                    });
                            }
                        });
                    }
                    ui.add_space(10.0);
                    let (div, _) = ui.allocate_exact_size(vec2(ui.available_width(), 1.0), Sense::hover());
                    ui.painter().rect_filled(div, CornerRadius::ZERO, BORDER_HAIRLINE());
                    ui.add_space(10.0);

                    egui::ScrollArea::vertical().id_salt("mail_body_scroll").auto_shrink([false, false]).show(ui, |ui| {
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(if d.body.trim().is_empty() { "(empty message)" } else { &d.body })
                                    .font(regular_font(13.0))
                                    .color(TEXT_PRIMARY()),
                            )
                            .selectable(true)
                            .wrap(),
                        );
                    });
                });

                // Inline Reply Composer
                ui.painter().line_segment(
                    [pos2(reply_rect.min.x, reply_rect.min.y + 0.5), pos2(reply_rect.max.x, reply_rect.min.y + 0.5)],
                    Stroke::new(1.0, BORDER_HAIRLINE()),
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(reply_rect.shrink(14.0)), |ui| {
                    let reply_to = extract_reply_address(&d.from);
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(format!("Reply to {reply_to}")).font(medium_font(11.5)).color(TEXT_SECONDARY()));
                        ui.add_space(12.0);
                        ui.label(egui::RichText::new("Cc:").font(regular_font(11.0)).color(TEXT_FAINT()));
                        ui.add(TextEdit::singleline(&mut state.reply_cc).hint_text("optional").desired_width(180.0));
                    });
                    ui.add_space(5.0);
                    egui::Frame::NONE
                        .fill(BG_CARD())
                        .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::symmetric(10, 7))
                        .show(ui, |ui| {
                            ui.add(
                                TextEdit::multiline(&mut state.reply_text)
                                    .hint_text(egui::RichText::new("Write your reply…").color(TEXT_FAINT()))
                                    .frame(false)
                                    .desired_rows(3)
                                    .desired_width(f32::INFINITY),
                            );
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let can_send = !state.sending && !state.reply_text.trim().is_empty() && state.selected_account_id.is_some();
                                let btn_lbl = if state.sending { "Sending…" } else { "Send Reply" };
                                if ui
                                    .add_enabled(
                                        can_send,
                                        egui::Button::new(egui::RichText::new(btn_lbl).font(medium_font(11.5)).color(ACCENT_WHITE_BTN_TEXT()))
                                            .fill(if can_send { ACCENT_WHITE_BTN() } else { with_alpha(ACCENT_WHITE_BTN(), 110) })
                                            .corner_radius(CornerRadius::same(7))
                                            .min_size(vec2(96.0, 26.0)),
                                    )
                                    .clicked()
                                {
                                    if let Some(aid) = state.selected_account_id.clone() {
                                        state.sending = true;
                                        action.send_mail = Some(MailSendRequest {
                                            account_id: aid,
                                            to: reply_to,
                                            cc: (!state.reply_cc.trim().is_empty()).then(|| state.reply_cc.trim().to_string()),
                                            subject: format_reply_subject(&d.subject),
                                            text: state.reply_text.trim().to_string(),
                                            in_reply_to: d.message_id.clone(),
                                            references: d.message_id.clone(),
                                        });
                                    }
                                }
                            });
                        });
                });
            });
        });

    // Compose New Email Modal
    if state.compose_open {
        let mut close_c = ctx.input(|i| i.key_pressed(Key::Escape));
        egui::Window::new("mail_compose_modal")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .fixed_size(vec2(480.0, 0.0))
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
                    ui.label(egui::RichText::new("New Message").font(bold_font(15.0)).color(TEXT_PRIMARY()));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(24.0, 24.0), Sense::click());
                        paint_close(ui.painter(), xr.center(), 10.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_c = true;
                        }
                    });
                });
                ui.add_space(10.0);
                ui.add(TextEdit::singleline(&mut state.compose_to).hint_text("To (email@example.com)").desired_width(f32::INFINITY));
                ui.add_space(6.0);
                ui.add(TextEdit::singleline(&mut state.compose_cc).hint_text("Cc (optional)").desired_width(f32::INFINITY));
                ui.add_space(6.0);
                ui.add(TextEdit::singleline(&mut state.compose_subject).hint_text("Subject").desired_width(f32::INFINITY));
                ui.add_space(6.0);
                ui.add(TextEdit::multiline(&mut state.compose_body).hint_text("Write your email…").desired_rows(7).desired_width(f32::INFINITY));
                ui.add_space(12.0);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_send = !state.sending && !state.compose_to.trim().is_empty() && !state.compose_body.trim().is_empty();
                    let (sr, sresp) = ui.allocate_exact_size(vec2(92.0, 30.0), Sense::click());
                    ui.painter().rect_filled(sr, CornerRadius::same(8), if can_send { ACCENT_WHITE_BTN() } else { with_alpha(ACCENT_WHITE_BTN(), 100) });
                    paint_send_arrow(ui.painter(), pos2(sr.min.x + 18.0, sr.center().y), 11.0, ACCENT_WHITE_BTN_TEXT());
                    ui.painter().text(pos2(sr.min.x + 32.0, sr.center().y), Align2::LEFT_CENTER, if state.sending { "Sending…" } else { "Send" }, medium_font(12.0), ACCENT_WHITE_BTN_TEXT());
                    if can_send && sresp.clicked() {
                        if let Some(aid) = state.selected_account_id.clone() {
                            state.sending = true;
                            action.send_mail = Some(MailSendRequest {
                                account_id: aid,
                                to: state.compose_to.trim().to_string(),
                                cc: (!state.compose_cc.trim().is_empty()).then(|| state.compose_cc.trim().to_string()),
                                subject: state.compose_subject.trim().to_string(),
                                text: state.compose_body.trim().to_string(),
                                in_reply_to: None,
                                references: None,
                            });
                            close_c = true;
                        }
                    }
                    if ui.add(egui::Button::new("Cancel").fill(BG_ELEVATED()).corner_radius(CornerRadius::same(8)).min_size(vec2(72.0, 30.0))).clicked() {
                        close_c = true;
                    }
                });
            });
        if close_c {
            state.compose_open = false;
        }
    }

    // Connect Mailbox (IMAP / SMTP) Modal
    if state.connect_open {
        // Server requires a real teammate `agentId` for both creating and assigning mailboxes.
        if state.connect_agent_id.is_empty() {
            if let Some(first) = agents.first() {
                state.connect_agent_id = first.id.clone();
            }
        }
        paint_modal_backdrop(ctx, "mail_connect_backdrop");
        let mut close_m = ctx.input(|i| i.key_pressed(Key::Escape));
        let max_modal_h = (ctx.screen_rect().height() - 48.0).clamp(440.0, 760.0);
        egui::Window::new("mail_connect_modal")
            .title_bar(false)
            .collapsible(false)
            .resizable(false)
            .order(egui::Order::Foreground)
            .anchor(Align2::CENTER_CENTER, vec2(0.0, 0.0))
            .default_width(560.0)
            .min_width(560.0)
            .max_width(560.0)
            .max_height(max_modal_h)
            .frame(
                egui::Frame::NONE
                    .fill(BG_CARD())
                    .stroke(Stroke::new(1.0, BORDER_STRONG()))
                    .corner_radius(CornerRadius::same(14))
                    .inner_margin(egui::Margin::same(20))
                    .shadow(egui::epaint::Shadow {
                        offset: [0, 16],
                        blur: 40,
                        spread: 0,
                        color: crate::theme::popover_shadow().color,
                    }),
            )
            .show(ctx, |ui| {
                ui.set_width(520.0);
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.spacing_mut().item_spacing.y = 2.0;
                        ui.label(egui::RichText::new("Connect Mailbox (IMAP / SMTP)").font(bold_font(16.0)).color(TEXT_PRIMARY()));
                        ui.label(
                            egui::RichText::new("Assign an already-connected mailbox or connect a new IMAP/SMTP server.")
                                .font(regular_font(11.5))
                                .color(TEXT_MUTED()),
                        );
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::TOP), |ui| {
                        let (xr, xresp) = ui.allocate_exact_size(vec2(26.0, 26.0), Sense::click());
                        if xresp.hovered() {
                            ui.painter().rect_filled(xr, CornerRadius::same(6), BG_ELEVATED());
                            ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                        }
                        paint_close(ui.painter(), xr.center(), 10.0, if xresp.hovered() { TEXT_PRIMARY() } else { TEXT_MUTED() });
                        if xresp.clicked() {
                            close_m = true;
                        }
                    });
                });

                ui.add_space(10.0);
                egui::ScrollArea::vertical()
                    .id_salt("mail_connect_modal_scroll")
                    .max_height((max_modal_h - 132.0).max(320.0))
                    .auto_shrink([false, true])
                    .show(ui, |ui| {
                let target_agent_name = agents
                    .iter()
                    .find(|a| a.id == state.connect_agent_id)
                    .map(|a| a.name.as_str())
                    .unwrap_or("teammate");

                if !accounts.is_empty() && !state.connect_agent_id.is_empty() {
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, with_alpha(ACCENT_GREEN(), 80)))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::same(12))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                egui::RichText::new(format!("USE AN ALREADY-CONNECTED MAILBOX FOR {}", target_agent_name.to_uppercase()))
                                    .font(bold_font(9.5))
                                    .color(ACCENT_GREEN()),
                            );
                            ui.add_space(6.0);
                            for acc in accounts {
                                ui.horizontal(|ui| {
                                    ui.vertical(|ui| {
                                        ui.spacing_mut().item_spacing.y = 1.0;
                                        ui.label(egui::RichText::new(&acc.address).font(medium_font(12.0)).color(TEXT_PRIMARY()));
                                        let sub = if !acc.label.is_empty() && acc.label != acc.address {
                                            format!("{} · {}", acc.label, acc.provider)
                                        } else {
                                            acc.provider.clone()
                                        };
                                        ui.label(egui::RichText::new(sub).font(regular_font(10.0)).color(TEXT_MUTED()));
                                    });
                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                        if ui
                                            .add(
                                                egui::Button::new(
                                                    egui::RichText::new(format!("Assign to {target_agent_name}"))
                                                        .font(bold_font(11.0))
                                                        .color(ACCENT_WHITE_BTN_TEXT()),
                                                )
                                                .fill(ACCENT_WHITE_BTN())
                                                .corner_radius(CornerRadius::same(7))
                                                .min_size(vec2(118.0, 28.0)),
                                            )
                                            .clicked()
                                        {
                                            action.assign_existing_mail = Some((
                                                state.connect_agent_id.clone(),
                                                acc.id.clone(),
                                                state.connect_pending_request_id.take(),
                                            ));
                                            close_m = true;
                                        }
                                    });
                                });
                                ui.add_space(4.0);
                            }
                        });
                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("OR CONNECT A NEW MAILBOX").font(bold_font(9.5)).color(TEXT_FAINT()));
                    ui.add_space(6.0);
                }

                ui.label(egui::RichText::new("PROVIDER").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(4.0);
                ui.horizontal_wrapped(|ui| {
                    ui.spacing_mut().item_spacing = vec2(6.0, 6.0);
                    for (pid, pname) in [
                        ("gmail", "Gmail"),
                        ("outlook", "Outlook"),
                        ("icloud", "iCloud"),
                        ("fastmail", "Fastmail"),
                        ("yahoo", "Yahoo"),
                        ("zoho", "Zoho"),
                        ("custom", "Custom"),
                    ] {
                        let sel = state.connect_provider.eq_ignore_ascii_case(pid);
                        if ui
                            .add(
                                egui::Button::new(
                                    egui::RichText::new(pname)
                                        .font(if sel { medium_font(11.5) } else { regular_font(11.5) })
                                        .color(if sel { ACCENT_WHITE_BTN_TEXT() } else { TEXT_SECONDARY() }),
                                )
                                .fill(if sel { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                                .stroke(Stroke::new(1.0, if sel { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                                .corner_radius(CornerRadius::same(7))
                                .min_size(vec2(60.0, 26.0)),
                            )
                            .clicked()
                        {
                            state.apply_mail_preset(pid);
                        }
                    }
                });

                if let Some(note) = &state.connect_note {
                    if !note.trim().is_empty() {
                        ui.add_space(8.0);
                        egui::Frame::NONE
                            .fill(with_alpha(ACCENT_COBALT(), 18))
                            .stroke(Stroke::new(1.0, with_alpha(ACCENT_COBALT(), 70)))
                            .corner_radius(CornerRadius::same(8))
                            .inner_margin(egui::Margin::symmetric(10, 7))
                            .show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.label(egui::RichText::new(note).font(regular_font(11.0)).color(TEXT_SECONDARY()));
                            });
                    }
                }

                ui.add_space(10.0);
                ui.label(egui::RichText::new("EMAIL ADDRESS").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(3.0);
                ui.horizontal(|ui| {
                    let detect_w = 104.0;
                    let field_w = (ui.available_width() - detect_w - 8.0).max(180.0);
                    ui.add(
                        TextEdit::singleline(&mut state.connect_address)
                            .hint_text("you@example.com")
                            .desired_width(field_w),
                    );
                    let can_detect = !state.connect_detecting && state.connect_address.contains('@');
                    if ui
                        .add_enabled(
                            can_detect,
                            egui::Button::new(
                                egui::RichText::new(if state.connect_detecting { "Detecting…" } else { "Auto-detect" })
                                    .font(medium_font(11.0))
                                    .color(TEXT_PRIMARY()),
                            )
                            .fill(BG_ELEVATED())
                            .stroke(Stroke::new(1.0, BORDER_SUBTLE()))
                            .corner_radius(CornerRadius::same(7))
                            .min_size(vec2(detect_w, 28.0)),
                        )
                        .on_hover_text("Auto-detect IMAP & SMTP settings from your email domain")
                        .clicked()
                    {
                        state.connect_detecting = true;
                        state.connect_error = None;
                        action.detect_mail = Some(state.connect_address.trim().to_string());
                    }
                });

                ui.add_space(8.0);
                ui.label(egui::RichText::new("PASSWORD OR APP PASSWORD").font(bold_font(9.5)).color(TEXT_FAINT()));
                ui.add_space(3.0);
                ui.horizontal(|ui| {
                    let field_w = (ui.available_width() - 36.0).max(180.0);
                    ui.add(
                        TextEdit::singleline(&mut state.connect_password)
                            .password(!state.connect_show_password)
                            .hint_text("App password or mailbox password")
                            .desired_width(field_w),
                    );
                    let (er, eresp) = ui.allocate_exact_size(vec2(28.0, 28.0), Sense::click());
                    if eresp.hovered() {
                        ui.painter().rect_filled(er, CornerRadius::same(6), BG_ELEVATED());
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    if state.connect_show_password {
                        paint_eye_off(ui.painter(), er.center(), 13.0, TEXT_SECONDARY());
                    } else {
                        paint_eye(ui.painter(), er.center(), 13.0, TEXT_SECONDARY());
                    }
                    if eresp.on_hover_text("Toggle password visibility").clicked() {
                        state.connect_show_password = !state.connect_show_password;
                    }
                });

                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    let half = (ui.available_width() - 10.0) * 0.5;
                    ui.vertical(|ui| {
                        ui.set_width(half);
                        ui.label(egui::RichText::new("LABEL (OPTIONAL)").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(3.0);
                        ui.add(
                            TextEdit::singleline(&mut state.connect_label)
                                .hint_text("Work Mail, Support, Personal…")
                                .desired_width(half),
                        );
                    });
                    ui.add_space(8.0);
                    ui.vertical(|ui| {
                        ui.set_width(half);
                        ui.label(egui::RichText::new("ASSIGN TO TEAMMATE").font(bold_font(9.5)).color(TEXT_FAINT()));
                        ui.add_space(3.0);
                        let sel_agent = agents
                            .iter()
                            .find(|a| a.id == state.connect_agent_id)
                            .map(|a| a.name.as_str())
                            .unwrap_or("Select teammate");
                        egui::ComboBox::from_id_salt("mail_connect_agent_combo")
                            .selected_text(sel_agent)
                            .width(half)
                            .show_ui(ui, |ui| {
                                for ag in agents {
                                    ui.selectable_value(&mut state.connect_agent_id, ag.id.clone(), &ag.name);
                                }
                            });
                    });
                });

                ui.add_space(10.0);
                ui.horizontal(|ui| {
                    ui.checkbox(&mut state.connect_watch_inbox, "Watch inbox for incoming emails");
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let toggle_lbl = if state.connect_advanced_open {
                            "Hide IMAP/SMTP settings"
                        } else {
                            "Edit IMAP/SMTP settings"
                        };
                        if ui
                            .add(egui::Button::new(egui::RichText::new(toggle_lbl).font(medium_font(11.0)).color(ACCENT_BLUE())).frame(false))
                            .clicked()
                        {
                            state.connect_advanced_open = !state.connect_advanced_open;
                        }
                    });
                });

                if state.connect_advanced_open {
                    ui.add_space(8.0);
                    egui::Frame::NONE
                        .fill(BG_INPUT())
                        .stroke(Stroke::new(1.0, BORDER_HAIRLINE()))
                        .corner_radius(CornerRadius::same(10))
                        .inner_margin(egui::Margin::same(12))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(egui::RichText::new("IMAP (INCOMING)").font(bold_font(9.5)).color(TEXT_FAINT()));
                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                ui.add(TextEdit::singleline(&mut state.connect_imap_host).hint_text("imap.example.com").desired_width(220.0));
                                ui.add(TextEdit::singleline(&mut state.connect_imap_port).hint_text("993").desired_width(64.0));
                                ui.checkbox(&mut state.connect_imap_secure, "TLS/SSL");
                            });
                            ui.add_space(8.0);
                            ui.label(egui::RichText::new("SMTP (OUTGOING)").font(bold_font(9.5)).color(TEXT_FAINT()));
                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                ui.add(TextEdit::singleline(&mut state.connect_smtp_host).hint_text("smtp.example.com").desired_width(220.0));
                                ui.add(TextEdit::singleline(&mut state.connect_smtp_port).hint_text("465").desired_width(64.0));
                                ui.checkbox(&mut state.connect_smtp_secure, "TLS/SSL");
                            });
                            ui.add_space(8.0);
                            ui.horizontal(|ui| {
                                ui.add(
                                    TextEdit::singleline(&mut state.connect_username)
                                        .hint_text("Username override (leave blank to use email)")
                                        .desired_width(280.0),
                                );
                                ui.checkbox(&mut state.connect_self_signed, "Self-signed TLS");
                            });
                        });
                }

                if let Some(err) = &state.connect_error {
                    ui.add_space(8.0);
                    egui::Frame::NONE
                        .fill(with_alpha(ACCENT_RED(), 22))
                        .stroke(Stroke::new(1.0, with_alpha(ACCENT_RED(), 110)))
                        .corner_radius(CornerRadius::same(8))
                        .inner_margin(egui::Margin::symmetric(10, 7))
                        .show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(egui::RichText::new(err).font(regular_font(11.0)).color(ACCENT_RED()));
                        });
                }
                });

                ui.add_space(12.0);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    let can_submit = !state.connect_submitting
                        && !state.connect_address.trim().is_empty()
                        && !state.connect_password.is_empty()
                        && !state.connect_agent_id.trim().is_empty();
                    let btn_lbl = if state.connect_submitting { "Connecting…" } else { "Connect Mailbox" };
                    if ui
                        .add_enabled(
                            can_submit,
                            egui::Button::new(
                                egui::RichText::new(btn_lbl)
                                    .font(medium_font(12.0))
                                    .color(if can_submit { ACCENT_WHITE_BTN_TEXT() } else { TEXT_MUTED() }),
                            )
                            .fill(if can_submit { ACCENT_WHITE_BTN() } else { BG_ELEVATED() })
                            .stroke(Stroke::new(1.0, if can_submit { Color32::TRANSPARENT } else { BORDER_SUBTLE() }))
                            .corner_radius(CornerRadius::same(8))
                            .min_size(vec2(138.0, 32.0)),
                        )
                        .clicked()
                    {
                        let imap_port = state.connect_imap_port.trim().parse::<u16>().unwrap_or(993);
                        let smtp_port = state.connect_smtp_port.trim().parse::<u16>().unwrap_or(if state.connect_smtp_secure { 465 } else { 587 });
                        if state.connect_imap_host.trim().is_empty() || state.connect_smtp_host.trim().is_empty() {
                            state.connect_advanced_open = true;
                            state.connect_error = Some("Enter IMAP and SMTP hostnames, or click Auto-detect first.".into());
                        } else {
                            state.connect_submitting = true;
                            state.connect_error = None;
                            let mut payload = json!({
                                "provider": state.connect_provider.trim(),
                                "address": state.connect_address.trim(),
                                "password": state.connect_password,
                                "label": if state.connect_label.trim().is_empty() { state.connect_address.trim() } else { state.connect_label.trim() },
                                "imapHost": state.connect_imap_host.trim(),
                                "imapPort": imap_port,
                                "imapSecure": state.connect_imap_secure,
                                "smtpHost": state.connect_smtp_host.trim(),
                                "smtpPort": smtp_port,
                                "smtpSecure": state.connect_smtp_secure,
                                "allowSelfSigned": state.connect_self_signed,
                                "watchInbox": state.connect_watch_inbox,
                            });
                            if !state.connect_agent_id.trim().is_empty() {
                                payload["agentId"] = json!(state.connect_agent_id.trim());
                            }
                            if !state.connect_username.trim().is_empty() {
                                payload["username"] = json!(state.connect_username.trim());
                            }
                            action.connect_mail = Some(payload);
                        }
                    }
                    if ui
                        .add(
                            egui::Button::new("Cancel")
                                .fill(BG_ELEVATED())
                                .corner_radius(CornerRadius::same(8))
                                .min_size(vec2(76.0, 32.0)),
                        )
                        .clicked()
                    {
                        close_m = true;
                    }
                    let _ = ACCENT_AMBER;
                });
            });
        if close_m && !state.connect_submitting {
            state.connect_open = false;
            state.connect_pending_request_id = None;
        }
    }

    action
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_reply_address_and_formats_subject() {
        assert_eq!(extract_reply_address("Alice <alice@example.com>"), "alice@example.com");
        assert_eq!(extract_reply_address("bob@example.com"), "bob@example.com");
        assert_eq!(extract_sender_display("\"Alice Smith\" <alice@example.com>"), "Alice Smith");
        assert_eq!(format_reply_subject("Hello"), "Re: Hello");
        assert_eq!(format_reply_subject("Re: Hello"), "Re: Hello");
        assert_eq!(format_reply_subject("re: Follow up"), "re: Follow up");
    }

    #[test]
    fn mail_presets_populate_imap_smtp_defaults() {
        let mut st = MailViewState::default();
        st.open_connect_modal(Some("agent-pa".into()), Some("req-1".into()));
        assert!(st.connect_open);
        assert_eq!(st.connect_agent_id, "agent-pa");
        assert_eq!(st.connect_pending_request_id.as_deref(), Some("req-1"));
        assert_eq!(st.connect_imap_host, "imap.gmail.com");
        assert_eq!(st.connect_smtp_port, "465");

        st.apply_mail_preset("outlook");
        assert_eq!(st.connect_imap_host, "outlook.office365.com");
        assert_eq!(st.connect_smtp_port, "587");
        assert!(!st.connect_smtp_secure);

        st.apply_mail_preset("custom");
        assert!(st.connect_advanced_open);
    }
}
