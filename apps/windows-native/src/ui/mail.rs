use crate::models::{MailAccountInfo, MailFolderInfo, MailMessageDetail, MailMessageSummary};
use crate::theme::{
    bold_font, medium_font, mono_font, paint_curved_canvas, regular_font, with_alpha, ACCENT_BLUE,
    ACCENT_GREEN, ACCENT_RED, ACCENT_WHITE_BTN, ACCENT_WHITE_BTN_TEXT, BG_CARD, BG_ELEVATED,
    BG_HOVER, BG_INPUT, BG_RAIL, BG_SIDEBAR, BORDER_HAIRLINE, BORDER_STRONG, BORDER_SUBTLE,
    SHELL_GUTTER, TEXT_FAINT, TEXT_MUTED, TEXT_PRIMARY, TEXT_SECONDARY,
};
use crate::ui::icons::{paint_close, paint_plus, paint_refresh, paint_search, paint_send_arrow};
use eframe::egui::{
    self, pos2, vec2, Align2, Color32, CornerRadius, CursorIcon, Key, Rect, Sense, Stroke,
    StrokeKind, TextEdit,
};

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
                                    egui::RichText::new("Connect any IMAP/SMTP mailbox (Gmail, Outlook, iCloud, Fastmail, or self-hosted) in Settings → Connections to read and reply to real emails here.")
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
                                            .min_size(vec2(142.0, 34.0)),
                                        )
                                        .clicked()
                                    {
                                        action.open_connections_settings = true;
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
                    let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 40.0), Sense::click());
                    if sel {
                        ui.painter().rect_filled(r, CornerRadius::same(8), BG_ELEVATED());
                    } else if resp.hovered() {
                        ui.painter().rect_filled(r, CornerRadius::same(8), BG_HOVER());
                    }
                    if resp.hovered() {
                        ui.ctx().set_cursor_icon(CursorIcon::PointingHand);
                    }
                    ui.painter().circle_filled(pos2(r.min.x + 10.0, r.min.y + 14.0), 3.0, ACCENT_GREEN());
                    let max_c = ((r.width() - 28.0) / 6.2).max(12.0) as usize;
                    let addr_short: String = if acc.address.chars().count() > max_c {
                        format!("{}…", acc.address.chars().take(max_c.saturating_sub(1)).collect::<String>())
                    } else {
                        acc.address.clone()
                    };
                    ui.painter().text(pos2(r.min.x + 19.0, r.min.y + 14.0), Align2::LEFT_CENTER, addr_short, if sel { medium_font(11.5) } else { regular_font(11.5) }, TEXT_PRIMARY());
                    let prov = if !acc.provider.is_empty() { &acc.provider } else { &acc.label };
                    ui.painter().text(pos2(r.min.x + 19.0, r.min.y + 29.0), Align2::LEFT_CENTER, prov, regular_font(10.0), TEXT_MUTED());
                    if resp.clicked() && !sel {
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

    let _ = paint_plus; // kept for future quick actions if needed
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
}
