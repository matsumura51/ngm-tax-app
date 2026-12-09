-- 質問事項の定型文（読むのはログインしている人なら誰でも。追加・変更・削除は管理者だけが API 経由で行う）
create table if not exists question_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'その他',
  body text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

alter table question_templates enable row level security;
drop policy if exists "question_templates_select" on question_templates;
create policy "question_templates_select" on question_templates for select to authenticated using (true);

insert into question_templates (category, body, sort_order)
select * from (values
  ('入金', '{日付}の{金額}円　{相手先}からの入金の内容を教えて下さい。', 10),
  ('入金', '{日付}の{相手先}からの入金について、請求書をお送りください。', 20),
  ('入金', '請求書と実際の入金が{金額}円合いません。差額の内容を教えてください。', 30),
  ('入金', '{相手先}への請求{金額}円の入金が確認できません。どのように回収しましたか？', 40),
  ('支払', '{日付}の{金額}円　{相手先}への支払の内容を教えて下さい。', 50),
  ('支払', '{日付}の{金額}円　{相手先}への支払の請求書（領収書）をお送りください。', 60),
  ('支払', '請求書と実際の支払が{金額}円合いません。差額の内容を教えてください。', 70),
  ('支払', '{相手先}からの請求{金額}円の支払が確認できません。どのように支払いましたか？', 80),
  ('カード・現金', '{カード}の{日付}の{金額}円　{相手先}のご利用の内容を教えて下さい。', 90),
  ('カード・現金', '{日付}の{金額}円の領収書（レシート）をお送りください。', 100),
  ('カード・現金', '添付のレシートの内容（何の購入か）を教えて下さい。', 110),
  ('カード・現金', '{日付}時点の現金残高を教えて下さい。', 120),
  ('資料', '{通帳}の{月}月分の通帳のコピーをお送りください。', 130),
  ('資料', '{通帳}の{期間}の通帳のコピーをお送りください。', 140),
  ('資料', '{カード}の{月}月分のご利用明細をお送りください。', 150),
  ('資料', '{相手先}の契約書をお送りください。', 160)
) as v(category, body, sort_order)
where not exists (select 1 from question_templates);

-- 質問ごとの添付（Storage の attachments バケット qitems/ 以下）をログインしている人が読み書きできるように
drop policy if exists "qitems_all" on storage.objects;
create policy "qitems_all" on storage.objects for all to authenticated
  using (bucket_id = 'attachments' and name like 'qitems/%')
  with check (bucket_id = 'attachments' and name like 'qitems/%');

NOTIFY pgrst, 'reload schema';
