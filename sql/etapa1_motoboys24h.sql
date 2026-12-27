-- =====================================================================
-- MOTOBOYS24H - ETAPA 1 - Banco de dados (Supabase / PostgreSQL)
-- Cole tudo no SQL Editor e execute de uma vez. Pode rodar de novo
-- sem erro (script idempotente).
-- =====================================================================


-- =====================================================================
-- 1. TABELA perfis
-- =====================================================================
create table if not exists public.perfis (
  id               uuid primary key references auth.users(id) on delete cascade,
  tipo             text not null check (tipo in ('empresa','motoboy','admin')),
  nome             text not null,
  telefone         text,
  ativo            boolean not null default true,
  status_online    boolean not null default false,
  latitude         double precision,
  longitude        double precision,
  modelo_cobranca  text not null default 'prepago'
                   check (modelo_cobranca in ('prepago','faturado')),
  saldo_prepago    numeric(10,2) not null default 0,
  fatura_atual     numeric(10,2) not null default 0,
  limite_fatura    numeric(10,2) not null default 200
);

create index if not exists idx_perfis_motoboys_online
  on public.perfis (tipo, status_online);


-- =====================================================================
-- 2. TABELA corridas
-- =====================================================================
create table if not exists public.corridas (
  id                       uuid primary key default gen_random_uuid(),
  empresa_id               uuid not null references public.perfis(id),
  motoboy_id               uuid references public.perfis(id),
  endereco_coleta          text not null,
  endereco_entrega         text not null,
  lat_coleta               double precision,
  lng_coleta               double precision,
  valor_motoboy            numeric(10,2) not null check (valor_motoboy >= 0),
  taxa_app                 numeric(10,2) not null default 1.50 check (taxa_app >= 0),
  total_empresa            numeric(10,2) not null default 0,
  forma_pagamento_motoboy  text not null
                           check (forma_pagamento_motoboy in ('pix','dinheiro','cartao')),
  status                   text not null default 'buscando'
                           check (status in ('buscando','aceita','em_rota','concluida','cancelada')),
  criada_em                timestamptz not null default now(),
  -- controle interno (evita cobrar a taxa duas vezes)
  cobrada                  boolean not null default false,
  concluida_em             timestamptz
);

create index if not exists idx_corridas_status     on public.corridas (status);
create index if not exists idx_corridas_empresa    on public.corridas (empresa_id);
create index if not exists idx_corridas_motoboy    on public.corridas (motoboy_id);


-- =====================================================================
-- 3. FUNÇÕES AUXILIARES (security definer evita recursão nas policies)
-- =====================================================================
-- Retorna o tipo do usuário logado (null se não existir ou estiver inativo)
create or replace function public.meu_tipo()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select tipo from public.perfis
  where id = (select auth.uid()) and ativo
$$;


-- =====================================================================
-- 4. CRIAÇÃO AUTOMÁTICA DO PERFIL AO CADASTRAR USUÁRIO
--    No signUp envie: options.data = { nome, telefone, tipo }
--    Só 'empresa' ou 'motoboy' são aceitos. Ninguém vira admin pelo app.
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfis (id, tipo, nome, telefone)
  values (
    new.id,
    case when new.raw_user_meta_data->>'tipo' = 'motoboy'
         then 'motoboy' else 'empresa' end,
    coalesce(nullif(new.raw_user_meta_data->>'nome',''), 'Sem nome'),
    new.raw_user_meta_data->>'telefone'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- =====================================================================
-- 5. RLS - ATIVAR
-- =====================================================================
alter table public.perfis   enable row level security;
alter table public.corridas enable row level security;

-- Remove policies antigas (para poder rodar o script de novo)
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('perfis','corridas')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Ninguém anônimo acessa nada; ninguém apaga registros pelo app
revoke all    on public.perfis, public.corridas from anon;
revoke delete on public.perfis, public.corridas from authenticated;


-- =====================================================================
-- 5.1 RLS - perfis
-- =====================================================================
-- Cada usuário vê o próprio perfil
create policy perfis_select_proprio on public.perfis
  for select to authenticated
  using (id = (select auth.uid()));

-- Admin vê todos
create policy perfis_select_admin on public.perfis
  for select to authenticated
  using (public.meu_tipo() = 'admin');

-- Empresa lê SOMENTE motoboys online (e ativos). Nunca outras empresas.
create policy perfis_select_motoboys_online on public.perfis
  for select to authenticated
  using (
    public.meu_tipo() = 'empresa'
    and tipo = 'motoboy'
    and status_online = true
    and ativo = true
  );

-- Empresa enxerga o motoboy das PRÓPRIAS corridas (mesmo que ele fique offline)
create policy perfis_select_motoboy_da_minha_corrida on public.perfis
  for select to authenticated
  using (
    tipo = 'motoboy'
    and exists (
      select 1 from public.corridas c
      where c.motoboy_id = perfis.id
        and c.empresa_id = (select auth.uid())
    )
  );

-- Motoboy enxerga a empresa das corridas que aceitou
create policy perfis_select_empresa_da_minha_corrida on public.perfis
  for select to authenticated
  using (
    tipo = 'empresa'
    and exists (
      select 1 from public.corridas c
      where c.empresa_id = perfis.id
        and c.motoboy_id = (select auth.uid())
    )
  );

-- Usuário atualiza o próprio perfil (colunas sensíveis protegidas por trigger)
create policy perfis_update_proprio on public.perfis
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Admin atualiza qualquer perfil
create policy perfis_update_admin on public.perfis
  for update to authenticated
  using (public.meu_tipo() = 'admin')
  with check (public.meu_tipo() = 'admin');

-- (Sem policy de INSERT: perfis só nascem pelo trigger de cadastro)


-- =====================================================================
-- 5.2 RLS - corridas
-- =====================================================================
-- Empresa vê só as próprias corridas
create policy corridas_select_empresa on public.corridas
  for select to authenticated
  using (
    public.meu_tipo() = 'empresa'
    and empresa_id = (select auth.uid())
  );

-- Motoboy vê corridas 'buscando' + as suas próprias
create policy corridas_select_motoboy on public.corridas
  for select to authenticated
  using (
    public.meu_tipo() = 'motoboy'
    and (status = 'buscando' or motoboy_id = (select auth.uid()))
  );

-- Admin vê tudo
create policy corridas_select_admin on public.corridas
  for select to authenticated
  using (public.meu_tipo() = 'admin');

-- Só empresa cria corrida, e apenas em nome dela
create policy corridas_insert_empresa on public.corridas
  for insert to authenticated
  with check (
    public.meu_tipo() = 'empresa'
    and empresa_id = (select auth.uid())
    and status = 'buscando'
    and motoboy_id is null
  );

-- Empresa atualiza as próprias (na prática: só cancelar - ver trigger abaixo)
create policy corridas_update_empresa on public.corridas
  for update to authenticated
  using (
    public.meu_tipo() = 'empresa'
    and empresa_id = (select auth.uid())
  )
  with check (empresa_id = (select auth.uid()));

-- Motoboy aceita corrida 'buscando' ou atualiza a sua própria
create policy corridas_update_motoboy on public.corridas
  for update to authenticated
  using (
    public.meu_tipo() = 'motoboy'
    and (
      (status = 'buscando' and motoboy_id is null)
      or motoboy_id = (select auth.uid())
    )
  )
  with check (
    public.meu_tipo() = 'motoboy'
    and motoboy_id = (select auth.uid())
  );

-- Admin atualiza qualquer corrida
create policy corridas_update_admin on public.corridas
  for update to authenticated
  using (public.meu_tipo() = 'admin')
  with check (public.meu_tipo() = 'admin');


-- =====================================================================
-- 6. TRIGGERS DE PROTEÇÃO (RLS controla LINHAS; triggers controlam COLUNAS)
--    Valem para usuários do app. O SQL Editor (postgres) passa direto.
-- =====================================================================

-- 6.1 perfis: usuário comum não mexe em tipo, ativo, saldo, fatura, etc.
create or replace function public.perfis_proteger_colunas()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated','anon')
     and coalesce(public.meu_tipo() = 'admin', false) = false then
    if new.id              is distinct from old.id
    or new.tipo            is distinct from old.tipo
    or new.ativo           is distinct from old.ativo
    or new.modelo_cobranca is distinct from old.modelo_cobranca
    or new.saldo_prepago   is distinct from old.saldo_prepago
    or new.fatura_atual    is distinct from old.fatura_atual
    or new.limite_fatura   is distinct from old.limite_fatura then
      raise exception 'Alteração não permitida nesses campos do perfil.'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_perfis_proteger on public.perfis;
create trigger trg_perfis_proteger
  before update on public.perfis
  for each row execute function public.perfis_proteger_colunas();


-- 6.2 corridas (INSERT): força valores seguros e valida crédito da empresa
create or replace function public.corridas_antes_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c_taxa_app constant numeric := 1.50;   -- <<< taxa fixa do app: mude aqui
  v public.perfis%rowtype;
begin
  if current_user in ('authenticated','anon') then
    new.taxa_app     := c_taxa_app;
    new.status       := 'buscando';
    new.motoboy_id   := null;
    new.cobrada      := false;
    new.concluida_em := null;

    select * into v from public.perfis where id = new.empresa_id;

    if v.modelo_cobranca = 'prepago' and v.saldo_prepago < new.taxa_app then
      raise exception 'Saldo pré-pago insuficiente para criar a corrida.';
    elsif v.modelo_cobranca = 'faturado'
          and v.fatura_atual + new.taxa_app > v.limite_fatura then
      raise exception 'Limite da fatura excedido.';
    end if;
  end if;

  new.total_empresa := new.valor_motoboy + new.taxa_app;
  return new;
end;
$$;

drop trigger if exists trg_corridas_antes_insert on public.corridas;
create trigger trg_corridas_antes_insert
  before insert on public.corridas
  for each row execute function public.corridas_antes_insert();


-- 6.3 corridas (UPDATE): só campos/transições permitidas
--     Nome começa com "trg_a_" para rodar ANTES da cobrança ("trg_b_")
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

drop trigger if exists trg_a_corridas_proteger on public.corridas;
create trigger trg_a_corridas_proteger
  before update on public.corridas
  for each row execute function public.corridas_proteger_update();


-- =====================================================================
-- 7. COBRANÇA AUTOMÁTICA DA taxa_app AO CONCLUIR A CORRIDA
--    prepago  -> desconta de saldo_prepago
--    faturado -> soma em fatura_atual
--    security definer: roda com permissão do dono, sem depender da RLS.
-- =====================================================================
create or replace function public.corridas_cobrar_taxa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_modelo text;
begin
  if new.status = 'concluida'
     and old.status is distinct from 'concluida'
     and old.cobrada = false then

    -- trava a linha da empresa para evitar cobrança simultânea errada
    select modelo_cobranca into v_modelo
    from public.perfis
    where id = new.empresa_id
    for update;

    if v_modelo = 'faturado' then
      update public.perfis
         set fatura_atual = fatura_atual + new.taxa_app
       where id = new.empresa_id;
    else
      update public.perfis
         set saldo_prepago = saldo_prepago - new.taxa_app
       where id = new.empresa_id;
    end if;

    new.cobrada      := true;
    new.concluida_em := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_b_corridas_cobrar on public.corridas;
create trigger trg_b_corridas_cobrar
  before update of status on public.corridas
  for each row execute function public.corridas_cobrar_taxa();


-- =====================================================================
-- 8. REALTIME (para as telas atualizarem sozinhas nas próximas etapas)
--    A RLS continua valendo: cada um recebe só o que pode ver.
-- =====================================================================
do $$
begin
  begin
    alter publication supabase_realtime add table public.corridas;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.perfis;
  exception when duplicate_object then null;
  end;
end $$;


-- =====================================================================
-- 9. COMO CRIAR O PRIMEIRO ADMIN (rode depois de cadastrar o usuário)
--    Troque o e-mail e rode SOZINHO no SQL Editor:
-- =====================================================================
-- update public.perfis
--    set tipo = 'admin'
--  where id = (select id from auth.users where email = 'seu@email.com');

-- Exemplo para dar crédito a uma empresa pré-paga:
-- update public.perfis set saldo_prepago = 50
--  where id = (select id from auth.users where email = 'empresa@email.com');
