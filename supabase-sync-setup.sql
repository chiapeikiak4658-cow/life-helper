-- ============================================================
-- 生活小助手 PWA | Supabase 云端自动同步建表与安全权限脚本
-- 使用方法：
-- 1. 登录 https://supabase.com 进入你的免费项目
-- 2. 左侧菜单 SQL Editor -> New query
-- 3. 复制下面整段 SQL 粘贴进去并点击 Run
-- ============================================================

create table if not exists public.life_helper_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.life_helper_state to authenticated;

alter table public.life_helper_state enable row level security;

drop policy if exists "Users can access only their own life helper state" on public.life_helper_state;

create policy "Users can access only their own life helper state"
on public.life_helper_state
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
