-- =====================================================================
-- MOTOBOYS24H - ETAPA 9 - Notificação push de corrida nova
-- Rode no SQL Editor. ANTES de rodar, troque TROQUE_PELO_SEGREDO (na
-- função notificar_nova_corrida, mais abaixo) pelo mesmo valor que você
-- cadastrou como WEBHOOK_SECRET nos Secrets da Edge Function.
-- =====================================================================

-- 1) Extensão que permite o banco chamar a Edge Function
create extension if not exists pg_net with schema extensions;

-- 2) Inscrições push (uma por aparelho). Só as RPCs abaixo escrevem nela.
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.perfis(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  criada_em  timestamptz not null default now()
);
create index if not exists idx_push_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
-- (sem policies: ninguém lê nem escreve direto; a Edge Function usa service_role)

-- 3) RPC: registrar o aparelho do usuário logado
--    (se o aparelho já estava ligado a outra conta, passa para a atual)
create or replace function public.registrar_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh  = excluded.p256dh,
        auth    = excluded.auth;
end;
$$;

-- 4) RPC: remover o aparelho do usuário logado
create or replace function public.remover_push(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = auth.uid();
end;
$$;

revoke all on function public.registrar_push(text, text, text) from public, anon;
revoke all on function public.remover_push(text)               from public, anon;
grant execute on function public.registrar_push(text, text, text) to authenticated;
grant execute on function public.remover_push(text)               to authenticated;

-- 5) Gatilho: ao criar corrida 'buscando', chama a Edge Function.
--    Falha no push NUNCA impede a corrida de ser criada.
create or replace function public.notificar_nova_corrida()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform net.http_post(
      url     := 'https://udokiibmbabaelktgkhs.supabase.co/functions/v1/notificar-corrida',
      headers := jsonb_build_object(
                   'Content-Type',     'application/json',
                   'Authorization',    'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkb2tpaWJtYmFiYWVsa3Rna2hzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1NjQ3MjMsImV4cCI6MjExMzE0MDcyM30.QrJG4tVMty_Rs-LkHI0jPNxr4ITvTdyTxE8rKfdmCWY',
                   'x-webhook-secret', 'TROQUE_PELO_SEGREDO'
                 ),
      body    := jsonb_build_object('corrida_id', new.id)
    );
  exception when others then
    raise warning 'Falha ao acionar o push: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trg_notificar_corrida on public.corridas;
create trigger trg_notificar_corrida
  after insert on public.corridas
  for each row
  when (new.status = 'buscando')
  execute function public.notificar_nova_corrida();
