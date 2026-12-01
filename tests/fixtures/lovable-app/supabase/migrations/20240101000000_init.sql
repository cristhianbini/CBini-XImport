-- Esquema sintético
create extension if not exists pgcrypto;
create extension if not exists pg_cron;

create type public.app_role as enum ('admin', 'user');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text
);
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null
);
create table public.tasks (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  title text not null,
  done boolean default false,
  created_at timestamptz default now()
);
create table public.audit_notes (id bigint primary key, note text);

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.tasks enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.complete_task(task_id bigint) returns void language plpgsql as $$
begin update public.tasks set done = true where id = task_id and user_id = auth.uid(); end; $$;

create policy "Users read own tasks" on public.tasks for select using (auth.uid() = user_id);
create policy "Users write own tasks" on public.tasks for all using (auth.uid() = user_id);
create policy "Admins read roles" on public.user_roles for select using (public.has_role(auth.uid(), 'admin'));

create or replace function public.handle_new_user() returns trigger language plpgsql security definer as $$
begin insert into public.profiles (id) values (new.id); return new; end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true);
create policy "Avatar read" on storage.objects for select using (bucket_id = 'avatars');

alter publication supabase_realtime add table public.tasks;
select cron.schedule('cleanup', '0 3 * * *', $$ delete from public.tasks where done $$);
