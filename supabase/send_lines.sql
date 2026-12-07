-- 送付先の宛先・住所を2行に（各行19文字まで）・敬称の選択
alter table public.clients add column if not exists send_recipient2 text;   -- 宛先2行目（役職・氏名）
alter table public.clients add column if not exists send_honorific text;    -- 御中／様／なし（空＝法人は御中・個人は様）
alter table public.clients add column if not exists send_address2 text;     -- 住所2行目（ビル名など）

NOTIFY pgrst, 'reload schema';
