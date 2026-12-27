-- =====================================================================
-- MOTOBOYS24H - ETAPA 8 - Geocodificação
-- Rode no SQL Editor ANTES de publicar os arquivos novos do app.
-- 1) Adiciona as coordenadas da entrega na tabela corridas.
-- 2) Atualiza o trigger de proteção para que ninguém do app altere
--    essas coordenadas depois que a corrida foi criada.
-- =====================================================================

alter table public.corridas
  add column if not exists lat_entrega double precision,
  add column if not exists lng_entrega double precision;

create or replace function public.corridas_proteger_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  t   text;
  uid uuid := (select auth.uid());
begin
  if current_user not in ('authenticated','anon') then
    return new;
  end if;

  t := public.meu_tipo();
  if t = 'admin' then
    return new;
  end if;

  -- Campos que ninguém do app pode alterar
  if new.id                      is distinct from old.id
  or new.empresa_id              is distinct from old.empresa_id
  or new.endereco_coleta         is distinct from old.endereco_coleta
  or new.endereco_entrega        is distinct from old.endereco_entrega
  or new.lat_coleta              is distinct from old.lat_coleta
  or new.lng_coleta              is distinct from old.lng_coleta
  or new.lat_entrega             is distinct from old.lat_entrega
  or new.lng_entrega             is distinct from old.lng_entrega
  or new.valor_motoboy           is distinct from old.valor_motoboy
  or new.taxa_app                is distinct from old.taxa_app
  or new.total_empresa           is distinct from old.total_empresa
  or new.forma_pagamento_motoboy is distinct from old.forma_pagamento_motoboy
  or new.criada_em               is distinct from old.criada_em
  or new.cobrada                 is distinct from old.cobrada
  or new.concluida_em            is distinct from old.concluida_em then
    raise exception 'Alteração não permitida nesses campos da corrida.'
      using errcode = '42501';
  end if;

  if t = 'empresa' and old.empresa_id = uid then
    -- Empresa só cancela (antes de entrar em rota)
    if not (old.status in ('buscando','aceita')
            and new.status = 'cancelada'
            and new.motoboy_id is not distinct from old.motoboy_id) then
      raise exception 'A empresa só pode cancelar corridas ainda não iniciadas.'
        using errcode = '42501';
    end if;

  elsif t = 'motoboy' then
    if old.status = 'buscando' and new.status = 'aceita'
       and old.motoboy_id is null and new.motoboy_id = uid then
      null; -- aceitou a corrida
    elsif old.motoboy_id = uid and new.motoboy_id = uid
          and ((old.status = 'aceita'  and new.status = 'em_rota')
            or (old.status = 'em_rota' and new.status = 'concluida')) then
      null; -- avançou o status da própria corrida
    else
      raise exception 'Transição de status não permitida.'
        using errcode = '42501';
    end if;

  else
    raise exception 'Operação não permitida.' using errcode = '42501';
  end if;

  return new;
end;
$$;
