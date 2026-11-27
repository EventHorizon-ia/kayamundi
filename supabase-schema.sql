-- ============================================================================
-- Kaya Mundi — Schema PostgreSQL e Políticas de Segurança (RLS) para Supabase
-- Execute este script no SQL Editor do seu projeto Supabase.
-- ============================================================================

-- 1. Tabela de perfis dos clientes (vinculada diretamente ao auth.users)
-- Senhas NUNCA são armazenadas nesta tabela; toda credencial fica isolada no Supabase Auth.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  travel_pace text default 'Contemplativo & Sem pressa',
  accommodation_pref text default 'Hotéis Boutique & Eco-lodges',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Perfis de clientes Kaya Mundi vinculados ao Supabase Auth.';

-- 2. Função e trigger para atualizar updated_at automaticamente
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security definer
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_profiles_updated on public.profiles;
create trigger on_profiles_updated
  before update on public.profiles
  for each row
  execute procedure public.handle_updated_at();

-- 3. Função e trigger para criar perfil automaticamente após cadastro no Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Viajante Kaya'),
    coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'phone', '')
  )
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone = coalesce(excluded.phone, public.profiles.phone);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute procedure public.handle_new_user();

-- 4. Habilitar Row Level Security (RLS)
alter table public.profiles enable row level security;

-- Remover políticas antigas caso o script seja reexecutado
drop policy if exists "Usuário consulta apenas seu próprio perfil" on public.profiles;
drop policy if exists "Usuário insere apenas seu próprio perfil" on public.profiles;
drop policy if exists "Usuário edita apenas seu próprio perfil" on public.profiles;

-- Política SELECT: cada cliente lê exclusivamente seu próprio perfil
create policy "Usuário consulta apenas seu próprio perfil"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

-- Política INSERT: cada cliente só pode criar o registro com seu próprio auth.uid()
create policy "Usuário insere apenas seu próprio perfil"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

-- Política UPDATE: cada cliente edita exclusivamente seus próprios dados
create policy "Usuário edita apenas seu próprio perfil"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 5. Tabela de destinos favoritos dos clientes
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  destination_id text not null,
  created_at timestamptz not null default now(),
  constraint favorites_user_destination_unique unique (user_id, destination_id)
);

comment on table public.favorites is 'Destinos favoritos salvos por cada cliente Kaya Mundi.';

alter table public.favorites enable row level security;

drop policy if exists "Usuário consulta apenas seus próprios favoritos" on public.favorites;
drop policy if exists "Usuário insere apenas seus próprios favoritos" on public.favorites;
drop policy if exists "Usuário exclui apenas seus próprios favoritos" on public.favorites;

create policy "Usuário consulta apenas seus próprios favoritos"
  on public.favorites
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Usuário insere apenas seus próprios favoritos"
  on public.favorites
  for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Usuário exclui apenas seus próprios favoritos"
  on public.favorites
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 6. Tabela de solicitações de reserva / viagem dos clientes
create table if not exists public.trip_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  destination_id text not null,
  date_range text not null,
  travelers text not null,
  notes text,
  status text not null default 'Solicitação enviada',
  designer text not null default 'Sofia Albuquerque',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.trip_requests is 'Solicitações de viagem enviadas pelos clientes Kaya Mundi (nascem sempre pendentes de análise).';

drop trigger if exists on_trip_requests_updated on public.trip_requests;
create trigger on_trip_requests_updated
  before update on public.trip_requests
  for each row
  execute procedure public.handle_updated_at();

alter table public.trip_requests enable row level security;

drop policy if exists "Usuário consulta apenas suas próprias solicitações" on public.trip_requests;
drop policy if exists "Usuário insere apenas suas próprias solicitações pendentes" on public.trip_requests;

create policy "Usuário consulta apenas suas próprias solicitações"
  on public.trip_requests
  for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Usuário insere apenas suas próprias solicitações pendentes"
  on public.trip_requests
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status = 'Solicitação enviada'
  );

-- ============================================================================
-- 7. Papéis (roles), controle administrativo e catálogo dinâmico (Prioridade 6)
-- ============================================================================

-- 7.1 Coluna role em public.profiles ('client' por padrão, 'admin' para equipe Kaya Mundi)
alter table public.profiles
  add column if not exists role text not null default 'client';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_role_check'
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('client', 'admin'));
  end if;
end $$;

-- Função auxiliar para checar se o usuário autenticado é administrador
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- Impede que usuários comuns promovam a si mesmos para 'admin' via API
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if auth.uid() is not null and not public.is_admin() then
      raise exception 'Apenas administradores podem alterar o papel do perfil.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_profiles_prevent_role_escalation on public.profiles;
create trigger on_profiles_prevent_role_escalation
  before update on public.profiles
  for each row
  execute procedure public.prevent_profile_role_escalation();

drop policy if exists "Admin consulta todos os perfis" on public.profiles;
create policy "Admin consulta todos os perfis"
  on public.profiles
  for select
  to authenticated
  using (public.is_admin());

-- 7.2 Status válidos e permissões administrativas em public.trip_requests
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'trip_requests_status_check'
  ) then
    alter table public.trip_requests
      add constraint trip_requests_status_check
      check (status in ('Solicitação enviada', 'Em análise', 'Proposta enviada', 'Confirmada', 'Cancelada'));
  end if;
end $$;

drop policy if exists "Admin consulta todas as solicitações" on public.trip_requests;
create policy "Admin consulta todas as solicitações"
  on public.trip_requests
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admin atualiza solicitações" on public.trip_requests;
create policy "Admin atualiza solicitações"
  on public.trip_requests
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7.3 Tabela de destinos (catálogo gerenciável pelo painel administrativo)
create table if not exists public.destinations (
  id text primary key,
  name text not null,
  country text not null,
  region text not null,
  featured boolean not null default false,
  authorial boolean not null default false,
  badge text not null default 'Viagem Autoral',
  days text not null,
  best_period text not null,
  price_from text not null,
  styles text[] not null default '{}',
  short_desc text not null,
  hero_image text not null,
  gallery text[] not null default '{}',
  experience_desc text not null,
  included text[] not null default '{}',
  accommodation jsonb not null default '{}'::jsonb,
  transport jsonb not null default '{}'::jsonb,
  tours jsonb not null default '{}'::jsonb,
  itinerary jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.destinations is 'Catálogo de destinos e roteiros Kaya Mundi.';

drop trigger if exists on_destinations_updated on public.destinations;
create trigger on_destinations_updated
  before update on public.destinations
  for each row
  execute procedure public.handle_updated_at();

alter table public.destinations enable row level security;

drop policy if exists "Leitura pública de destinos ativos" on public.destinations;
drop policy if exists "Admin gerencia destinos" on public.destinations;

create policy "Leitura pública de destinos ativos"
  on public.destinations
  for select
  to anon, authenticated
  using (active = true or public.is_admin());

create policy "Admin gerencia destinos"
  on public.destinations
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7.4 Tabela de experiências recomendadas
create table if not exists public.experiences (
  id text primary key,
  destination_id text not null references public.destinations(id) on delete cascade,
  kicker text not null,
  title text not null,
  sub text not null,
  image text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.experiences is 'Experiências recomendadas exibidas na vitrine Kaya Mundi.';

drop trigger if exists on_experiences_updated on public.experiences;
create trigger on_experiences_updated
  before update on public.experiences
  for each row
  execute procedure public.handle_updated_at();

alter table public.experiences enable row level security;

drop policy if exists "Leitura pública de experiências ativas" on public.experiences;
drop policy if exists "Admin gerencia experiências" on public.experiences;

create policy "Leitura pública de experiências ativas"
  on public.experiences
  for select
  to anon, authenticated
  using (active = true or public.is_admin());

create policy "Admin gerencia experiências"
  on public.experiences
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
