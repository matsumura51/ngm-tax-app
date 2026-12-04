-- 確定申告進捗：税理士報酬（税抜）
alter table public.tax_return_records add column if not exists tax_fee integer;

NOTIFY pgrst, 'reload schema';
