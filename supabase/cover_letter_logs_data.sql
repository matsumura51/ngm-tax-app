-- 送付ログに作ったときの内容を残す（「編集して送付」で住所・郵便番号・FAX番号なども元どおりに入れるため）
alter table public.cover_letter_logs add column if not exists data jsonb;

NOTIFY pgrst, 'reload schema';
