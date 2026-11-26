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
