-- 送付状：取引先台帳（顧問先以外の送付先）と送付ログ
create table if not exists public.cover_letter_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  honorific text,
  postal_code text,
  address1 text,
  address2 text,
  tel text,
  fax text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cover_letter_logs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,               -- normal（通常）／window（窓付き封筒）／fax
  sent_date date not null,          -- ダウンロード日（あとから手で直せる）
  client_id uuid references public.clients(id) on delete set null,
  client_code text,
  partner_id uuid references public.cover_letter_partners(id) on delete set null,
  recipient text not null,          -- 宛先（敬称込み）
  items jsonb not null default '[]'::jsonb,  -- 送る書類 [{name, qty}]
  subject text,
  note text,
  sender text,                      -- 差出人（ダウンロードした人）
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cover_letter_logs_client_id_idx on public.cover_letter_logs(client_id);
create index if not exists cover_letter_logs_sent_date_idx on public.cover_letter_logs(sent_date desc);

alter table public.cover_letter_partners enable row level security;
alter table public.cover_letter_logs enable row level security;
drop policy if exists "cover_letter_partners_all" on public.cover_letter_partners;
create policy "cover_letter_partners_all" on public.cover_letter_partners for all to authenticated using (true) with check (true);
drop policy if exists "cover_letter_logs_all" on public.cover_letter_logs;
create policy "cover_letter_logs_all" on public.cover_letter_logs for all to authenticated using (true) with check (true);

NOTIFY pgrst, 'reload schema';
