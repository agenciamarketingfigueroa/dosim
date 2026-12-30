-- Aplicar após painel.sql, receitas.sql e padroes-producao.sql.
begin;

create table if not exists dosim_private.insumos (
  id uuid primary key,
  nome text not null check (length(nome) between 1 and 80),
  versao uuid not null,
  quantidade numeric check (quantidade > 0 and quantidade <= 999999 and quantidade = round(quantidade, 4)),
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un', 'cm', 'm')),
  preco numeric check (preco between 0 and 999999 and preco = round(preco, 4))
);
alter table dosim_private.insumos add column if not exists marca text check (length(marca) <= 80);
create unique index if not exists insumos_nome_unique on dosim_private.insumos (lower(nome));
alter table dosim_private.insumos enable row level security;
alter table dosim_private.insumos add column if not exists categoria text check (categoria in ('ingrediente', 'material', 'embalagem'));

-- Preço pago e peso do pote devem ser preenchidos pela equipe.
insert into dosim_private.insumos (id, nome, versao, unidade, categoria)
select gen_random_uuid(), 'Nutella', gen_random_uuid(), 'g', 'ingrediente'
where not exists (select 1 from dosim_private.insumos where lower(nome) = 'nutella')
on conflict do nothing;

create table if not exists dosim_private.custos_producao (
  receita_id uuid primary key references dosim_private.receitas(id),
  versao uuid not null,
  energia_por_receita numeric check (energia_por_receita between 0 and 999999 and energia_por_receita = round(energia_por_receita, 4)),
  materiais_por_receita numeric check (materiais_por_receita between 0 and 999999 and materiais_por_receita = round(materiais_por_receita, 4)),
  embalagem_por_biscoito numeric check (embalagem_por_biscoito between 0 and 999999 and embalagem_por_biscoito = round(embalagem_por_biscoito, 4))
);
alter table dosim_private.custos_producao enable row level security;
alter table dosim_private.custos_producao add column if not exists configuracao jsonb check (jsonb_typeof(configuracao) = 'object');

create table if not exists dosim_private.custos_producao_padroes (
  receita_id uuid not null references dosim_private.receitas(id),
  padrao_id uuid not null references dosim_private.padroes_producao(id),
  versao uuid not null,
  configuracao jsonb check (jsonb_typeof(configuracao) = 'object'),
  primary key (receita_id, padrao_id)
);
alter table dosim_private.custos_producao_padroes enable row level security;

create table if not exists dosim_private.forno (
  unico boolean primary key default true check (unico),
  versao uuid not null,
  tempo_minutos numeric check (tempo_minutos > 0 and tempo_minutos <= 999999 and tempo_minutos = round(tempo_minutos, 2)),
  preco_botijao numeric check (preco_botijao between 0 and 999999 and preco_botijao = round(preco_botijao, 2)),
  capacidade_kg numeric check (capacidade_kg > 0 and capacidade_kg <= 999999 and capacidade_kg = round(capacidade_kg, 4)),
  consumo_g_h numeric check (consumo_g_h > 0 and consumo_g_h <= 999999 and consumo_g_h = round(consumo_g_h, 4))
);
alter table dosim_private.forno enable row level security;
alter table dosim_private.forno add column if not exists preheat_minutes numeric check (preheat_minutes between 0 and 999999);
insert into dosim_private.forno (versao, tempo_minutos, preco_botijao)
  values (gen_random_uuid(), 32, 132) on conflict (unico) do nothing;

create table if not exists dosim_private.insumos_historico (
  id bigint generated always as identity primary key, insumo_id uuid not null,
  registrado_em timestamptz not null default now(), dados jsonb not null
);
alter table dosim_private.insumos_historico enable row level security;
create or replace function dosim_private.historico_insumo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    insert into dosim_private.insumos_historico(insumo_id, dados) values (old.id, to_jsonb(old));
  end if;
  return new;
end;
$$;
revoke all on function dosim_private.historico_insumo() from public,anon,authenticated;
drop trigger if exists guardar_historico_insumo on dosim_private.insumos;
create trigger guardar_historico_insumo before update on dosim_private.insumos for each row execute function dosim_private.historico_insumo();

drop function if exists public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric);
drop function if exists public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric,text);
create or replace function public.dosim_insumos(
  insumo uuid default null, operacao uuid default null, anterior uuid default null, nome text default null,
  quantidade numeric default null, unidade text default null, preco numeric default null, categoria text default null, marca text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  versao_atual uuid;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso aos insumos';
  end if;
  if insumo is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    perform pg_advisory_xact_lock(hashtextextended('dosim-insumo:' || insumo::text, 0));
    select i.versao into versao_atual from dosim_private.insumos i where i.id = insumo;
    if versao_atual is distinct from operacao then
      if versao_atual is distinct from anterior then
        raise sqlstate 'PT409' using message = 'O insumo mudou em outro aparelho';
      end if;
      if nullif(trim(nome), '') is null then raise exception 'Informe o nome do insumo'; end if;
      begin
        insert into dosim_private.insumos as i (id, nome, versao, quantidade, unidade, preco, categoria, marca)
        values (insumo, trim($4), operacao, $5, $6, $7, $8, nullif(trim($9), ''))
        on conflict (id) do update set nome = excluded.nome, versao = excluded.versao,
          quantidade = excluded.quantidade, unidade = excluded.unidade, preco = excluded.preco,
          categoria = coalesce(excluded.categoria, i.categoria),
          marca = case when $9 is null then i.marca else excluded.marca end;
      exception when unique_violation then
        raise sqlstate 'PT409' using message = 'Já existe um insumo com esse nome';
      end;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(i) order by i.nome, i.id), '[]') from dosim_private.insumos i);
end;
$$;

drop function if exists public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric);
drop function if exists public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric,jsonb);
create or replace function public.dosim_custos_producao(
  receita uuid default null, operacao uuid default null, anterior uuid default null,
  energia_por_receita numeric default null, materiais_por_receita numeric default null, embalagem_por_biscoito numeric default null,
  configuracao jsonb default null, padrao_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  versao_atual uuid;
  item jsonb;
  quantidade_item numeric;
  embalagem jsonb := configuracao->'embalagem';
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso aos custos de produção';
  end if;
  if receita is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    perform pg_advisory_xact_lock(hashtextextended(
      'dosim-custos-producao:' || receita::text || coalesce(':' || $8::text, ''), 0
    ));
    if $8 is null then
      select c.versao into versao_atual from dosim_private.custos_producao c where c.receita_id = receita;
    else
      select c.versao into versao_atual from dosim_private.custos_producao_padroes c where c.receita_id = receita and c.padrao_id = $8;
    end if;
    if versao_atual is distinct from operacao then
      if versao_atual is distinct from anterior then
        raise sqlstate 'PT409' using message = 'Os custos mudaram em outro aparelho';
      end if;
      if configuracao is not null then
        if coalesce(jsonb_typeof(configuracao->'receitas_por_sessao'), 'null') not in ('null', 'number')
          or (configuracao->>'receitas_por_sessao')::numeric <= 0
          or (configuracao->>'receitas_por_sessao')::numeric > 999999 then
          raise exception 'Quantidade de receitas por sessão inválida';
        end if;
        if jsonb_typeof(configuracao) <> 'object'
           or coalesce(jsonb_typeof(configuracao->'fornadas_por_receita'), 'null') not in ('null', 'number')
           or coalesce(jsonb_typeof(configuracao->'materiais'), 'null') not in ('null', 'array')
           or coalesce(jsonb_typeof(embalagem), 'null') not in ('null', 'object') then
          raise exception 'Configuração de custo inválida';
        end if;
        quantidade_item := (configuracao->>'fornadas_por_receita')::numeric;
        if quantidade_item not between 0 and 999999 or quantidade_item <> round(quantidade_item, 4) then
          raise exception 'Informe a quantidade de fornadas equivalentes';
        end if;

        if $8 is not null then
          if coalesce(jsonb_typeof(configuracao->'tempo_forno_minutos'), 'null') not in ('null', 'number') then
            raise exception 'Tempo de forno inválido';
          end if;
          quantidade_item := (configuracao->>'tempo_forno_minutos')::numeric;
          if quantidade_item <= 0 or quantidade_item > 999999 or quantidade_item <> round(quantidade_item, 2) then
            raise exception 'Tempo de forno inválido';
          end if;
        end if;

        if jsonb_typeof(configuracao->'materiais') = 'array' then
          if jsonb_array_length(configuracao->'materiais') > 100 then raise exception 'Limite de materiais excedido'; end if;
          for item in select value from jsonb_array_elements(configuracao->'materiais') loop
            if jsonb_typeof(item->'quantidade') is distinct from 'number'
               or coalesce(item->>'unidade', '') not in ('g', 'kg', 'ml', 'l', 'un', 'cm', 'm')
               or not exists (select 1 from dosim_private.insumos i
                 where i.id = (item->>'insumo_id')::uuid and i.categoria = 'material') then
              raise exception 'Material cadastrado, quantidade e unidade são obrigatórios';
            end if;
            quantidade_item := (item->>'quantidade')::numeric;
            if quantidade_item <= 0 or quantidade_item > 999999 or quantidade_item <> round(quantidade_item, 4) then
              raise exception 'Quantidade de material inválida';
            end if;
          end loop;
        end if;

        if jsonb_typeof(embalagem) = 'object' and embalagem is distinct from '{"sem_embalagem":true}'::jsonb then
          if jsonb_typeof(embalagem->'unidades_por_embalagem') is distinct from 'number'
             or not exists (select 1 from dosim_private.insumos i
               where i.id = (embalagem->>'insumo_id')::uuid and i.categoria = 'embalagem' and i.unidade = 'un') then
            raise exception 'Informe a embalagem cadastrada e quantos biscoitos ela contém';
          end if;
          quantidade_item := (embalagem->>'unidades_por_embalagem')::numeric;
          if quantidade_item not between 1 and 999999 or quantidade_item <> trunc(quantidade_item) then
            raise exception 'Quantidade de biscoitos por embalagem inválida';
          end if;
        end if;
      end if;

      if $8 is null then
        insert into dosim_private.custos_producao as c (receita_id, versao, energia_por_receita, materiais_por_receita, embalagem_por_biscoito, configuracao)
        values (receita, operacao, $4, $5, $6, $7)
        on conflict (receita_id) do update set versao = excluded.versao,
          energia_por_receita = case when $7 is null then excluded.energia_por_receita else c.energia_por_receita end,
          materiais_por_receita = case when $7 is null then excluded.materiais_por_receita else c.materiais_por_receita end,
          embalagem_por_biscoito = case when $7 is null then excluded.embalagem_por_biscoito else c.embalagem_por_biscoito end,
          configuracao = coalesce(excluded.configuracao, c.configuracao);
      else
        if $4 is not null or $5 is not null or $6 is not null then
          raise exception 'Informe os custos por padrão na configuração';
        end if;
        insert into dosim_private.custos_producao_padroes (receita_id, padrao_id, versao, configuracao)
        values (receita, $8, operacao, $7)
        on conflict on constraint custos_producao_padroes_pkey do update set
          versao = excluded.versao, configuracao = excluded.configuracao;
      end if;
    end if;
  end if;
  return (
    select coalesce(jsonb_agg(c.dados order by c.padrao_id nulls first, c.receita_id), '[]')
    from (
      select h.receita_id, null::uuid as padrao_id, to_jsonb(h) || jsonb_build_object('padrao_id', null) as dados
      from dosim_private.custos_producao h
      union all
      select p.receita_id, p.padrao_id, to_jsonb(p) from dosim_private.custos_producao_padroes p
    ) c
  );
end;
$$;

drop function if exists public.dosim_forno(uuid,uuid,numeric,numeric,numeric,numeric);
create or replace function public.dosim_forno(
  operacao uuid default null, anterior uuid default null, tempo_minutos numeric default null,
  preco_botijao numeric default null, capacidade_kg numeric default null, consumo_g_h numeric default null, preheat_minutes numeric default null, preaquecimento_informado boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  atual dosim_private.forno%rowtype;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso aos custos de forno';
  end if;
  if operacao is not null then
    select * into atual from dosim_private.forno f where f.unico for update;
    if atual.versao is distinct from operacao then
      if atual.versao is distinct from anterior then
        raise sqlstate 'PT409' using message = 'O forno foi atualizado em outro aparelho';
      end if;
      update dosim_private.forno f set versao = operacao, tempo_minutos = $3,
        preco_botijao = $4, capacidade_kg = $5, consumo_g_h = $6,
        preheat_minutes = case when $8 then $7 else f.preheat_minutes end where f.unico;
    end if;
  end if;
  return (select to_jsonb(f) - 'unico' from dosim_private.forno f where f.unico);
end;
$$;

revoke all on function public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric,text,text) from public,anon;
grant execute on function public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric,text,text) to authenticated;
revoke all on function public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric,jsonb,uuid) from public,anon;
grant execute on function public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric,jsonb,uuid) to authenticated;
revoke all on function public.dosim_forno(uuid,uuid,numeric,numeric,numeric,numeric,numeric,boolean) from public,anon;
grant execute on function public.dosim_forno(uuid,uuid,numeric,numeric,numeric,numeric,numeric,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
