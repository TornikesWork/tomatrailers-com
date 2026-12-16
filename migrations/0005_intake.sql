-- Document intake by email and Telegram.
CREATE TABLE fin_telegram_links (chat_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE fin_telegram_codes (code TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
-- Comma-separated sender addresses allowed to email documents in.
INSERT INTO fin_settings (key, value) VALUES ('email_senders', '');
