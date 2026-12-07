-- 送付先の宛先・住所の3行目
alter table public.clients add column if not exists send_recipient3 text;
alter table public.clients add column if not exists send_address3 text;

NOTIFY pgrst, 'reload schema';
