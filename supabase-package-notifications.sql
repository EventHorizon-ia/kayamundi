-- ============================================================================
-- Notificações automáticas para pacotes de viagem
-- Execute este arquivo no SQL Editor do Supabase (uma única vez).
--
-- Regras:
--   * Pacote inserido já como `published` -> notifica todos os clientes.
--   * Pacote que mudou de `draft`/`archived` para `published` -> notifica.
--   * Pacote já publicado cujo título/subtítulo/país/região/descrição mudou
--     -> notifica todos os clientes com "Pacote atualizado".
--   * Pacotes em `draft`/`archived` não notificam.
-- ============================================================================

-- 1. Permite o novo tipo de notificação `package_updated`
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'trip_pending',
    'trip_reviewing',
    'trip_approved',
    'trip_rejected',
    'new_package',
    'package_updated',
    'general'
  ));

-- 2. Função que cria as notificações para todos os clientes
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

-- 3. Trigger na tabela de pacotes
drop trigger if exists on_travel_package_notify on public.travel_packages;

create trigger on_travel_package_notify
  after insert or update of status, title, subtitle, country, region, description
  on public.travel_packages
  for each row
  execute procedure public.handle_travel_package_notification();
