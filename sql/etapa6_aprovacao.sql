-- =====================================================================
-- MOTOBOYS24H - ETAPA 6 (OPCIONAL) - Aprovação de motoboys
-- Rode no SQL Editor SE quiser que todo motoboy novo comece
-- PENDENTE (ativo = false) e só entre depois que o admin aprovar.
-- Empresas continuam ativas automaticamente.
-- Motoboys que já existem NÃO são alterados.
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo text := case when new.raw_user_meta_data->>'tipo' = 'motoboy'
                      then 'motoboy' else 'empresa' end;
begin
  insert into public.perfis (id, tipo, nome, telefone, ativo)
  values (
    new.id,
    v_tipo,
    coalesce(nullif(new.raw_user_meta_data->>'nome',''), 'Sem nome'),
    new.raw_user_meta_data->>'telefone',
    v_tipo <> 'motoboy'          -- motoboy nasce pendente
  );
  return new;
end;
$$;

-- Para VOLTAR ao modo "todo mundo ativo", rode de novo a função da Etapa 1
-- (seção 4 do arquivo etapa1_motoboys24h.sql).
