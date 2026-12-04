-- ============================================================================
-- Kaya Mundi — Schema Completo do Sistema de Notificações, Viagens e Canais
-- Execute este script no SQL Editor do Supabase APÓS o `supabase-schema.sql`.
-- ============================================================================

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTENSÃO DA TABELA `profiles` (Permissões Admin e Consentimentos)
-- ============================================================================
alter table public.profiles
  add column if not exists role text not null default 'client'
    check (role in ('client', 'admin')),
  add column if not exists whatsapp_opt_in boolean not null default true,
  add column if not exists push_opt_in boolean not null default true;

-- Função auxiliar para verificar se o usuário autenticado é administrador
-- Remove eventual sobrecarga antiga is_admin(uuid) para evitar ambiguidade com is_admin()
drop function if exists public.is_admin(uuid);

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

-- Impede que um cliente comum altere a própria coluna `role` via API pública
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    if new.role is distinct from old.role then
      raise exception 'Operação não permitida: alteração de perfil administrativo restrita ao backend.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_profiles_protect_role on public.profiles;
create trigger on_profiles_protect_role
  before update on public.profiles
  for each row
  execute procedure public.protect_profile_role();

-- ============================================================================
-- 2. TABELA `trip_requests` (Solicitações de Viagem)
-- ============================================================================
create table if not exists public.trip_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  destination_id text not null,
  destination_name text,
  date_range text not null,
  travelers text not null,
  designer text not null default 'Sofia Albuquerque',
  notes text,
  status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'approved', 'rejected', 'Solicitação enviada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Caso a tabela já exista de versões anteriores, garante as colunas e a constraint de status
alter table public.trip_requests
  add column if not exists destination_name text;

alter table public.trip_requests
  drop constraint if exists trip_requests_status_check;

alter table public.trip_requests
  add constraint trip_requests_status_check
  check (status in (
    'Solicitação enviada',
    'Em análise',
    'Proposta enviada',
    'Confirmada',
    'Cancelada',
    'pending',
    'reviewing',
    'approved',
    'rejected'
  ));

comment on table public.trip_requests is 'Solicitações de viagem enviadas pelos clientes Kaya Mundi.';

create index if not exists idx_trip_requests_user_created
  on public.trip_requests (user_id, created_at desc);

create index if not exists idx_trip_requests_status
  on public.trip_requests (status);

drop trigger if exists on_trip_requests_updated on public.trip_requests;
create trigger on_trip_requests_updated
  before update on public.trip_requests
  for each row
  execute procedure public.handle_updated_at();

alter table public.trip_requests enable row level security;

drop policy if exists "Cliente visualiza suas próprias viagens" on public.trip_requests;
drop policy if exists "Usuário consulta apenas suas próprias solicitações" on public.trip_requests;
drop policy if exists "Cliente cria solicitação apenas como pending" on public.trip_requests;
drop policy if exists "Usuário insere apenas suas próprias solicitações pendentes" on public.trip_requests;
drop policy if exists "Apenas admin atualiza status da viagem" on public.trip_requests;

create policy "Cliente visualiza suas próprias viagens"
  on public.trip_requests
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

create policy "Cliente cria solicitação apenas como pending"
  on public.trip_requests
  for insert
  to authenticated
  with check (auth.uid() = user_id and status in ('pending', 'Solicitação enviada'));

create policy "Apenas admin atualiza status da viagem"
  on public.trip_requests
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 3. TABELA `travel_packages` (Estrutura para Pacotes Publicados pelo Admin)
-- ============================================================================
create table if not exists public.travel_packages (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  subtitle text,
  country text,
  region text,
  description text,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.travel_packages is 'Pacotes de viagem cadastrados e publicados pelo painel administrativo.';

create index if not exists idx_travel_packages_status
  on public.travel_packages (status, published_at desc);

drop trigger if exists on_travel_packages_updated on public.travel_packages;
create trigger on_travel_packages_updated
  before update on public.travel_packages
  for each row
  execute procedure public.handle_updated_at();

alter table public.travel_packages enable row level security;

drop policy if exists "Clientes leem pacotes publicados" on public.travel_packages;
drop policy if exists "Apenas admin gerencia pacotes" on public.travel_packages;

create policy "Clientes leem pacotes publicados"
  on public.travel_packages
  for select
  to authenticated
  using (status = 'published' or public.is_admin());

create policy "Apenas admin gerencia pacotes"
  on public.travel_packages
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 4. TABELA `notifications` (Central de Notificações)
-- ============================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null
    check (type in ('trip_pending', 'trip_reviewing', 'trip_approved', 'trip_rejected', 'new_package', 'package_updated', 'general')),
  related_trip_id uuid references public.trip_requests(id) on delete set null,
  related_package_id uuid references public.travel_packages(id) on delete set null,
  event_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.notifications is 'Notificações in-app dos clientes Kaya Mundi.';

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, is_read)
  where is_read = false;

create index if not exists idx_notifications_trip
  on public.notifications (related_trip_id)
  where related_trip_id is not null;

-- Garante que o cliente só altere `is_read` e `read_at` ao marcar como lida
create or replace function public.protect_notification_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    if new.user_id is distinct from old.user_id
       or new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.type is distinct from old.type
       or new.related_trip_id is distinct from old.related_trip_id
       or new.related_package_id is distinct from old.related_package_id
       or new.event_key is distinct from old.event_key then
      raise exception 'Operação não permitida: apenas o status de leitura pode ser atualizado pelo cliente.';
    end if;
    if new.is_read = true and old.is_read = false and new.read_at is null then
      new.read_at = now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_notifications_protect_fields on public.notifications;
create trigger on_notifications_protect_fields
  before update on public.notifications
  for each row
  execute procedure public.protect_notification_fields();

alter table public.notifications enable row level security;

drop policy if exists "Usuário consulta apenas suas próprias notificações" on public.notifications;
drop policy if exists "Usuário atualiza apenas suas próprias notificações" on public.notifications;

-- Política SELECT: usuário lê exclusivamente suas notificações
create policy "Usuário consulta apenas suas próprias notificações"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Política UPDATE: usuário marca apenas suas notificações como lidas
create policy "Usuário atualiza apenas suas próprias notificações"
  on public.notifications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- OBS: Não há política INSERT/DELETE para `authenticated` ou `anon`.
-- Notificações são criadas exclusivamente por triggers/Edge Functions via `service_role`.

-- Habilitar Supabase Realtime para `notifications`
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

-- ============================================================================
-- 5. TABELA `device_tokens` (Push Mobile Android / iOS / Web)
-- ============================================================================
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token text not null,
  platform text not null check (platform in ('android', 'ios', 'web')),
  device_id text,
  app_version text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, token)
);

comment on table public.device_tokens is 'Tokens de notificação push (FCM/APNs/Web) vinculados aos dispositivos dos usuários.';

create index if not exists idx_device_tokens_user_active
  on public.device_tokens (user_id)
  where is_active = true;

create index if not exists idx_device_tokens_token
  on public.device_tokens (token);

drop trigger if exists on_device_tokens_updated on public.device_tokens;
create trigger on_device_tokens_updated
  before update on public.device_tokens
  for each row
  execute procedure public.handle_updated_at();

alter table public.device_tokens enable row level security;

drop policy if exists "Usuário gerencia apenas seus próprios tokens" on public.device_tokens;

create policy "Usuário gerencia apenas seus próprios tokens"
  on public.device_tokens
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ============================================================================
-- 6. TABELA `notification_deliveries` (Log, Auditoria e Idempotência Push/WhatsApp)
-- ============================================================================
create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('push', 'whatsapp')),
  status text not null default 'processing'
    check (status in ('processing', 'sent', 'failed', 'skipped')),
  provider text,
  provider_message_id text,
  error_message text,
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (notification_id, channel)
);

comment on table public.notification_deliveries is 'Auditoria de envios externos (Push e WhatsApp) com trava de idempotência por canal.';

create index if not exists idx_notification_deliveries_status
  on public.notification_deliveries (channel, status, created_at desc);

drop trigger if exists on_notification_deliveries_updated on public.notification_deliveries;
create trigger on_notification_deliveries_updated
  before update on public.notification_deliveries
  for each row
  execute procedure public.handle_updated_at();

alter table public.notification_deliveries enable row level security;

drop policy if exists "Apenas admin consulta logs de entrega" on public.notification_deliveries;

create policy "Apenas admin consulta logs de entrega"
  on public.notification_deliveries
  for select
  to authenticated
  using (public.is_admin());

-- ============================================================================
-- 7. TRIGGER DE NOTIFICAÇÕES AUTOMÁTICAS PARA MUDANÇAS DE STATUS DE VIAGEM
-- ============================================================================
create or replace function public.handle_trip_request_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_message text;
  v_type text;
  v_event_key text;
begin
  -- Em UPDATE, só gera notificação quando houver mudança real de status
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;

  case new.status
    when 'pending', 'Solicitação enviada' then
      v_title := 'Solicitação recebida!';
      v_message := 'Recebemos sua solicitação de viagem. Nossa equipe está analisando as informações e em breve teremos novidades.';
      v_type := 'trip_pending';
    when 'reviewing', 'Em análise' then
      v_title := 'Sua viagem está em análise!';
      v_message := 'Nossa equipe está analisando sua solicitação de viagem. Avisaremos assim que houver uma atualização.';
      v_type := 'trip_reviewing';
    when 'Proposta enviada' then
      v_title := 'Sua proposta está pronta!';
      v_message := 'Nossa equipe preparou uma proposta personalizada para a sua viagem. Acesse o aplicativo para conferir os detalhes.';
      v_type := 'trip_reviewing';
    when 'approved', 'Confirmada' then
      v_title := 'Sua viagem foi confirmada!';
      v_message := 'Temos uma ótima notícia! Sua solicitação de viagem foi confirmada pela equipe Kaya Mundi. Acesse o aplicativo para conferir os detalhes.';
      v_type := 'trip_approved';
    when 'rejected', 'Cancelada' then
      v_title := 'Atualização sobre sua viagem.';
      v_message := 'Sua solicitação foi analisada pela equipe Kaya Mundi. Entre em contato com nossa equipe para obter mais informações.';
      v_type := 'trip_rejected';
    else
      return new;
  end case;

  v_event_key := 'trip:' || new.id::text || ':status:' || new.status;

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    related_trip_id,
    event_key,
    metadata
  )
  values (
    new.user_id,
    v_title,
    v_message,
    v_type,
    new.id,
    v_event_key,
    jsonb_build_object(
      'destination_id', new.destination_id,
      'destination_name', coalesce(new.destination_name, new.destination_id),
      'trip_status', new.status
    )
  )
  on conflict (event_key) do nothing;

  return new;
end;
$$;

drop trigger if exists on_trip_request_notify on public.trip_requests;
create trigger on_trip_request_notify
  after insert or update of status on public.trip_requests
  for each row
  execute procedure public.handle_trip_request_notification();

-- ============================================================================
-- 8. TRIGGER DE NOTIFICAÇÕES AUTOMÁTICAS PARA PACOTES DE VIAGEM
-- ============================================================================
create or replace function public.handle_travel_package_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_message text;
  v_type text;
  v_event_prefix text;
  v_should_notify boolean := false;
begin
  -- Só notifica pacotes publicados
  if new.status is distinct from 'published' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_should_notify := true;
    v_type := 'new_package';
    v_event_prefix := 'package_published:' || new.id::text;
    v_title := 'Novo pacote disponível!';
    v_message := 'A Kaya Mundi acaba de adicionar uma nova experiência de viagem: ' || new.title || '. Confira os detalhes no aplicativo!';
  elsif tg_op = 'UPDATE' then
    -- Pacote acabou de ser publicado
    if old.status is distinct from 'published' then
      v_should_notify := true;
      v_type := 'new_package';
      v_event_prefix := 'package_published:' || new.id::text;
      v_title := 'Novo pacote disponível!';
      v_message := 'A Kaya Mundi acaba de adicionar uma nova experiência de viagem: ' || new.title || '. Confira os detalhes no aplicativo!';
    -- Pacote já publicado e algum conteúdo relevante mudou
    elsif new.title is distinct from old.title
       or new.subtitle is distinct from old.subtitle
       or new.country is distinct from old.country
       or new.region is distinct from old.region
       or new.description is distinct from old.description then
      v_should_notify := true;
      v_type := 'package_updated';
      v_event_prefix := 'package_updated:' || new.id::text || ':' || extract(epoch from new.updated_at)::text;
      v_title := 'Pacote atualizado!';
      v_message := 'O pacote ' || new.title || ' foi atualizado pela equipe Kaya Mundi. Confira as novidades no aplicativo!';
    end if;
  end if;

  if not v_should_notify then
    return new;
  end if;

  insert into public.notifications (
    user_id,
    title,
    message,
    type,
    related_package_id,
    event_key,
    metadata
  )
  select
    p.id,
    v_title,
    v_message,
    v_type,
    new.id,
    v_event_prefix || ':' || p.id::text,
    jsonb_build_object(
      'package_id', new.id,
      'package_slug', new.slug,
      'package_title', new.title,
      'package_status', new.status
    )
  from public.profiles p
  where p.role = 'client'
  on conflict (event_key) do nothing;

  return new;
end;
$$;

drop trigger if exists on_travel_package_notify on public.travel_packages;
create trigger on_travel_package_notify
  after insert or update of status, title, subtitle, country, region, description
  on public.travel_packages
  for each row
  execute procedure public.handle_travel_package_notification();
