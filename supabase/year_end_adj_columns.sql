-- 年末調整の進捗：画面にあるのにデータベースに無かった欄を追加
alter table public.year_end_adj_records add column if not exists payment_method text;
alter table public.year_end_adj_records add column if not exists material_scanned boolean not null default false;
alter table public.year_end_adj_records add column if not exists tax_amount integer not null default 0;
alter table public.year_end_adj_records add column if not exists payment_confirmed_at date;
alter table public.year_end_adj_records add column if not exists salary_report boolean not null default false;

NOTIFY pgrst, 'reload schema';
