-- ayapharmacy — database schema
-- Applied to the live project (ref gpovgmrqkzycmycizbef) on 2026-12-12.
-- Safe to re-run on a fresh project: everything is IF NOT EXISTS / drop-then-create for policies.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One row per working day. `expenses` is a list of {name, amount} objects.
create table if not exists public.days (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  day        date        not null,
  sales      numeric(12,2) not null default 0 check (sales >= 0),
  expenses   jsonb       not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Company claims / amounts owed. kind: 'claim' = الشركة بتاخدها, 'due' = عليا للشركة.
-- `month` is the sales month the amount is charged to (not the collection month).
create table if not exists public.claims (
  id         uuid          primary key default gen_random_uuid(),
  user_id    uuid          not null references auth.users (id) on delete cascade,
  company    text          not null,
  amount     numeric(12,2) not null check (amount >= 0),
  kind       text          not null default 'claim' check (kind in ('claim','due')),
  month      date          not null,
  due_date   date,
  settled    boolean       not null default false,
  created_at timestamptz   not null default now()
);

create index if not exists days_user_day_idx   on public.days (user_id, day desc);
create index if not exists claims_user_month_idx on public.claims (user_id, month desc);

-- ---------------------------------------------------------------------------
-- Row level security: every user sees and writes only their own rows
-- ---------------------------------------------------------------------------

alter table public.days   enable row level security;
alter table public.claims enable row level security;

drop policy if exists "days: owner reads"   on public.days;
drop policy if exists "days: owner writes"  on public.days;
drop policy if exists "days: owner updates" on public.days;
drop policy if exists "days: owner deletes" on public.days;

create policy "days: owner reads"   on public.days for select using (auth.uid() = user_id);
create policy "days: owner writes"  on public.days for insert with check (auth.uid() = user_id);
create policy "days: owner updates" on public.days for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "days: owner deletes" on public.days for delete using (auth.uid() = user_id);

drop policy if exists "claims: owner reads"   on public.claims;
drop policy if exists "claims: owner writes"  on public.claims;
drop policy if exists "claims: owner updates" on public.claims;
drop policy if exists "claims: owner deletes" on public.claims;

create policy "claims: owner reads"   on public.claims for select using (auth.uid() = user_id);
create policy "claims: owner writes"  on public.claims for insert with check (auth.uid() = user_id);
create policy "claims: owner updates" on public.claims for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "claims: owner deletes" on public.claims for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- API access for signed-in users (RLS above decides which rows they reach)
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.days   to authenticated;
grant select, insert, update, delete on public.claims to authenticated;

-- ---------------------------------------------------------------------------
-- الدفعات (2026-12-15): دفعة كاملة أو جزء على أي مطالبة، لكل دفعة تاريخها.
-- جدول جديد لوحده، مفيش أي تغيير في جدول claims، فالمطالبات القديمة زي ما هي.
-- المطالبة اللي عليها دفعات مجموعها = المبلغ بتتحسب «خلصت»، وأقل من كده «مدفوع جزء».
-- ---------------------------------------------------------------------------

create table if not exists public.claim_payments (
  id         uuid          primary key default gen_random_uuid(),
  user_id    uuid          not null references auth.users (id) on delete cascade,
  claim_id   uuid          not null references public.claims (id) on delete cascade,
  amount     numeric(12,2) not null check (amount > 0),
  paid_on    date          not null default current_date,
  created_at timestamptz   not null default now()
);

create index if not exists claim_payments_user_idx  on public.claim_payments (user_id, paid_on desc);
create index if not exists claim_payments_claim_idx on public.claim_payments (claim_id);

alter table public.claim_payments enable row level security;

drop policy if exists "claim_payments: owner reads"   on public.claim_payments;
drop policy if exists "claim_payments: owner writes"  on public.claim_payments;
drop policy if exists "claim_payments: owner updates" on public.claim_payments;
drop policy if exists "claim_payments: owner deletes" on public.claim_payments;

create policy "claim_payments: owner reads"   on public.claim_payments for select using (auth.uid() = user_id);
create policy "claim_payments: owner writes"  on public.claim_payments for insert with check (auth.uid() = user_id);
create policy "claim_payments: owner updates" on public.claim_payments for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "claim_payments: owner deletes" on public.claim_payments for delete using (auth.uid() = user_id);

grant select, insert, update, delete on public.claim_payments to authenticated;
