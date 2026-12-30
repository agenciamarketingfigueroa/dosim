-- Gerado por scripts/build-production-migration.cjs. Não editar diretamente.
-- Atualiza um projeto com painel.sql já instalado, preservando os cadastros e lotes.
begin;

-- Fonte: receitas.sql
-- Aplicar após painel.sql e antes de producao.sql.

create table if not exists dosim_private.receitas (
  id uuid primary key,
  nome text not null check (length(nome) between 1 and 80),
  versao uuid not null,
  prep_minutes numeric check (prep_minutes between 0 and 999999 and prep_minutes = round(prep_minutes, 2)),
  shaping_minutes numeric check (shaping_minutes between 0 and 999999 and shaping_minutes = round(shaping_minutes, 2)),
  packaging_minutes numeric check (packaging_minutes between 0 and 999999 and packaging_minutes = round(packaging_minutes, 2)),
  oven_minutes_per_batch numeric check (oven_minutes_per_batch between 0 and 999999 and oven_minutes_per_batch = round(oven_minutes_per_batch, 2)),
  ingredientes jsonb not null default '[]' check (jsonb_typeof(ingredientes) = 'array' and jsonb_array_length(ingredientes) <= 100),
  modo_preparo text not null default '' check (length(modo_preparo) <= 12000)
);
alter table dosim_private.receitas enable row level security;
alter table dosim_private.receitas
  add column if not exists preheat_minutes numeric check (preheat_minutes between 0 and 999999 and preheat_minutes = round(preheat_minutes, 2)),
  add column if not exists oven_temperature_celsius integer check (oven_temperature_celsius between 1 and 999);

alter table dosim_private.receitas add column if not exists finalizacao jsonb check (finalizacao is null or jsonb_typeof(finalizacao) = 'object');

-- Adiciona identificadores preservando a versão. O ALTER TABLE acima bloqueia gravações concorrentes até o fim da transação.
with ingredientes_atualizados as (
  select r.id, jsonb_agg(
    case when jsonb_typeof(item) = 'object' and item->>'id' is null
      then item || jsonb_build_object('id', gen_random_uuid())
      else item end order by ordem
  ) as ingredientes
  from dosim_private.receitas r
  cross join lateral jsonb_array_elements(r.ingredientes) with ordinality as itens(item, ordem)
  group by r.id
  having bool_or(jsonb_typeof(item) = 'object' and item->>'id' is null)
)
update dosim_private.receitas r set ingredientes = atualizados.ingredientes
  from ingredientes_atualizados atualizados where r.id = atualizados.id;

drop function if exists public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text);
drop function if exists public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text,numeric,integer,boolean);
create or replace function public.dosim_receitas(
  receita uuid default null, operacao uuid default null, anterior uuid default null, nome text default null,
  prep_minutes numeric default null, shaping_minutes numeric default null, packaging_minutes numeric default null,
  oven_minutes_per_batch numeric default null, ingredientes jsonb default '[]', modo_preparo text default '',
  preheat_minutes numeric default null, oven_temperature_celsius integer default null, parametros_forno_informados boolean default false, finalizacao jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  versao_atual uuid;
  ingredientes_atuais jsonb;
  ingrediente jsonb;
  ids_informados text[];
  id_ingrediente text;
  nome_ingrediente text;
  unidade_ingrediente text;
  marca_ingrediente text;
  quantidade_ingrediente numeric;
  lista_ingredientes jsonb := '[]';
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso às receitas';
  end if;
  if receita is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    perform pg_advisory_xact_lock(hashtextextended('dosim-receita:' || receita::text, 0));
    select r.versao, r.ingredientes into versao_atual, ingredientes_atuais
      from dosim_private.receitas r where r.id = receita;
    if versao_atual is distinct from operacao then
      if versao_atual is distinct from anterior then
        raise sqlstate 'PT409' using message = 'A receita mudou em outro aparelho';
      end if;
      if finalizacao is not null and finalizacao->>'ativa' is distinct from 'false' then
        if coalesce(finalizacao->>'partes_por_unidade', '') !~ '^[1-9][0-9]{0,2}$'
          or length(trim(coalesce(finalizacao->>'insumo', ''))) not between 1 and 80
          or coalesce(jsonb_typeof(finalizacao->'gramas_por_unidade'), 'null') not in ('number', 'null')
          or (finalizacao->>'gramas_por_unidade')::numeric <= 0
          or (finalizacao->>'gramas_por_unidade')::numeric > 999999
          or length(coalesce(finalizacao->>'modo', '')) > 12000 then
          raise exception 'Finalização inválida: informe partes, insumo e consumo em gramas quando conhecido';
        end if;
      end if;
      if nullif(trim(nome), '') is null then raise exception 'Informe o nome da receita'; end if;
      if jsonb_typeof(coalesce(ingredientes, '[]')) <> 'array' then
        raise exception 'Lista de ingredientes inválida';
      end if;
      if jsonb_array_length(coalesce(ingredientes, '[]')) > 100 then
        raise exception 'A receita pode ter até 100 ingredientes';
      end if;
      select coalesce(array_agg(value->>'id'), '{}') into ids_informados
      from jsonb_array_elements(coalesce(ingredientes, '[]')) where value->>'id' is not null;
      for ingrediente in select value from jsonb_array_elements(coalesce(ingredientes, '[]')) loop
        if jsonb_typeof(ingrediente) is distinct from 'object' then
          raise exception 'Ingrediente inválido';
        end if;
        nome_ingrediente := trim(ingrediente->>'nome');
        unidade_ingrediente := trim(ingrediente->>'unidade');
        if jsonb_typeof(ingrediente->'nome') is distinct from 'string'
           or length(nome_ingrediente) not between 1 and 80
           or jsonb_typeof(ingrediente->'unidade') is distinct from 'string'
           or length(unidade_ingrediente) not between 1 and 32
           or coalesce(jsonb_typeof(ingrediente->'quantidade'), 'null') not in ('null', 'number') then
          raise exception 'Informe nome, unidade e, quando conhecida, quantidade válida para cada ingrediente';
        end if;
        quantidade_ingrediente := (ingrediente->>'quantidade')::numeric;
        if quantidade_ingrediente <= 0 or quantidade_ingrediente > 999999
           or quantidade_ingrediente <> round(quantidade_ingrediente, 4) then
          raise exception 'Quantidade de ingrediente inválida';
        end if;

        id_ingrediente := ingrediente->>'id';
        if coalesce(jsonb_typeof(ingrediente->'id'), 'null') not in ('string', 'null')
           or id_ingrediente !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception 'Identificador de ingrediente inválido';
        end if;
        if id_ingrediente is null then
          -- O formulário anterior só identifica a linha pelo nome e pela unidade.
          select min(atual.item->>'id') into id_ingrediente
          from jsonb_array_elements(ingredientes_atuais) as atual(item)
          where atual.item->>'nome' = nome_ingrediente and atual.item->>'unidade' = unidade_ingrediente
          having count(*) = 1;
          if id_ingrediente is not null and (id_ingrediente = any(ids_informados) or (
            select count(*) from jsonb_array_elements(ingredientes) as entrada(item)
            where trim(entrada.item->>'nome') = nome_ingrediente and trim(entrada.item->>'unidade') = unidade_ingrediente
          ) <> 1) then
            id_ingrediente := null;
          end if;
        end if;
        id_ingrediente := coalesce(id_ingrediente, gen_random_uuid()::text);
        if lista_ingredientes @> jsonb_build_array(jsonb_build_object('id', id_ingrediente)) then
          raise exception 'Identificador de ingrediente duplicado';
        end if;

        marca_ingrediente := null;
        if ingrediente ? 'marca' then
          if jsonb_typeof(ingrediente->'marca') not in ('string', 'null') then
            raise exception 'Marca de ingrediente inválida';
          end if;
          marca_ingrediente := nullif(regexp_replace(ingrediente->>'marca', '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
          if length(marca_ingrediente) > 80 then
            raise exception 'Informe uma marca com até 80 caracteres';
          end if;
        else
          select atual.item->>'marca' into marca_ingrediente
          from jsonb_array_elements(ingredientes_atuais) as atual(item)
          where atual.item->>'id' = id_ingrediente;
        end if;
        lista_ingredientes := lista_ingredientes || jsonb_build_array(jsonb_build_object(
          'id', id_ingrediente, 'nome', nome_ingrediente, 'quantidade', quantidade_ingrediente, 'unidade', unidade_ingrediente
        ) || jsonb_strip_nulls(jsonb_build_object('marca', marca_ingrediente)));
      end loop;
      insert into dosim_private.receitas as r (
        id, nome, versao, prep_minutes, shaping_minutes, packaging_minutes, oven_minutes_per_batch,
        ingredientes, modo_preparo, preheat_minutes, oven_temperature_celsius, finalizacao
      ) values (
        receita, trim($4), operacao, $5, $6, $7, $8, lista_ingredientes, coalesce($10, ''),
        case when parametros_forno_informados then $11 end,
        case when parametros_forno_informados then $12 end, $14
      )
      on conflict (id) do update set
        nome = excluded.nome, versao = excluded.versao, prep_minutes = excluded.prep_minutes,
        shaping_minutes = excluded.shaping_minutes, packaging_minutes = excluded.packaging_minutes,
        oven_minutes_per_batch = excluded.oven_minutes_per_batch,
        ingredientes = excluded.ingredientes, modo_preparo = excluded.modo_preparo,
        finalizacao = coalesce(excluded.finalizacao, r.finalizacao),
        preheat_minutes = case when parametros_forno_informados then excluded.preheat_minutes else r.preheat_minutes end,
        oven_temperature_celsius = case when parametros_forno_informados then excluded.oven_temperature_celsius else r.oven_temperature_celsius end;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.nome, r.id), '[]') from dosim_private.receitas r);
end;
$$;

revoke all on function public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text,numeric,integer,boolean,jsonb) from public,anon;
grant execute on function public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text,numeric,integer,boolean,jsonb) to authenticated;

-- Fonte: padroes-producao.sql
-- Aplicar após receitas.sql e antes de producao.sql e custos-producao.sql.

create table if not exists dosim_private.padroes_producao (
  id uuid primary key,
  nome text not null check (length(nome) between 1 and 80),
  grupo text not null check (grupo in ('doce', 'salgado')),
  espessura_mm numeric not null check (espessura_mm > 0 and espessura_mm <= 999.99 and espessura_mm = round(espessura_mm, 2)),
  formato text check (length(formato) between 1 and 80)
);
alter table dosim_private.padroes_producao enable row level security;

insert into dosim_private.padroes_producao (id, nome, grupo, espessura_mm)
values ('8f2b7341-bd27-4342-9058-304e84f35303', 'Salgado 3 mm', 'salgado', 3)
on conflict (id) do nothing;

insert into dosim_private.padroes_producao (id, nome, grupo, espessura_mm, formato)
values ('8f2b7341-bd27-4342-9058-304e84f35304', 'Ninho com Nutella recheado', 'doce', 3, 'Dois discos por unidade vendável')
on conflict (id) do nothing;

create or replace function public.dosim_padroes_producao(
  padrao uuid default null, nome text default null, grupo text default null,
  espessura_mm numeric default null, formato text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso aos padrões de produção';
  end if;
  if padrao is not null then
    if nullif(trim(nome), '') is null then raise exception 'Informe o nome do padrão'; end if;
    insert into dosim_private.padroes_producao (id, nome, grupo, espessura_mm, formato)
    values (padrao, trim($2), $3, $4, nullif(trim($5), ''))
    on conflict (id) do nothing;
    if exists (
      select 1 from dosim_private.padroes_producao p where p.id = padrao
        and row(p.nome, p.grupo, p.espessura_mm, p.formato)
        is distinct from row(trim($2), $3, $4, nullif(trim($5), ''))
    ) then
      raise sqlstate 'PT409' using message = 'Já existe um padrão com esse identificador';
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(p) order by p.grupo, p.espessura_mm, p.nome, p.id), '[]')
    from dosim_private.padroes_producao p);
end;
$$;

revoke all on function public.dosim_padroes_producao(uuid,text,text,numeric,text) from public, anon;
grant execute on function public.dosim_padroes_producao(uuid,text,text,numeric,text) to authenticated;

-- Fonte: custos-producao.sql
-- Aplicar após painel.sql, receitas.sql e padroes-producao.sql.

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

-- Fonte: sessoes-forno.sql
-- Aplicar após custos-producao.sql e antes de producao.sql.
create table if not exists dosim_private.sessoes_forno (
  id uuid primary key, versao uuid not null,
  nome text not null check (length(trim(nome)) between 1 and 80),
  ciclos integer not null check (ciclos between 1 and 999),
  preheat_minutes numeric check (preheat_minutes between 0 and 999999),
  estimativa boolean not null default false,
  criado_em timestamptz not null default now()
);
alter table dosim_private.sessoes_forno enable row level security;
create or replace function public.dosim_sessoes_forno(
  sessao uuid default null, operacao uuid default null, anterior uuid default null,
  nome text default null, ciclos integer default 1, preheat_minutes numeric default null,
  estimativa boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare atual uuid; minutos numeric;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso às sessões do forno';
  end if;
  if sessao is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    perform pg_advisory_xact_lock(hashtextextended('dosim-sessao:' || sessao::text, 0));
    select s.versao into atual from dosim_private.sessoes_forno s where s.id = sessao;
    if atual is distinct from operacao then
      if atual is distinct from anterior then raise sqlstate 'PT409' using message = 'A sessão mudou em outro aparelho'; end if;
      minutos := $6;
      if estimativa then select f.preheat_minutes into minutos from dosim_private.forno f where f.unico; end if;
      insert into dosim_private.sessoes_forno(id, versao, nome, ciclos, preheat_minutes, estimativa)
      values (sessao, operacao, trim($4), $5, minutos, $7)
      on conflict(id) do update set versao = excluded.versao, nome = excluded.nome,
        ciclos = excluded.ciclos, preheat_minutes = excluded.preheat_minutes, estimativa = excluded.estimativa;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) order by s.criado_em desc, s.id), '[]') from dosim_private.sessoes_forno s);
end;
$$;
revoke all on function public.dosim_sessoes_forno(uuid,uuid,uuid,text,integer,numeric,boolean) from public,anon;
grant execute on function public.dosim_sessoes_forno(uuid,uuid,uuid,text,integer,numeric,boolean) to authenticated;

-- Fonte: producao.sql
-- Aplicar após painel.sql, receitas.sql e padroes-producao.sql.
create table if not exists dosim_private.producao (
  id uuid primary key,
  numero integer not null unique check (numero > 0),
  criado_em timestamptz not null default now(),
  massas numeric not null check (massas between 0.01 and 999999 and massas = round(massas, 2)),
  gramas numeric not null check (gramas between 0.01 and 999999 and gramas = round(gramas, 2)),
  biscoitos integer check (biscoitos between 0 and 9999999),
  versao uuid not null
);
alter table dosim_private.producao enable row level security;
alter table dosim_private.producao
  add column if not exists montagem jsonb check (montagem is null or jsonb_typeof(montagem) = 'object'),
  add column if not exists gas jsonb check (gas is null or jsonb_typeof(gas) = 'object');
alter table dosim_private.producao alter column biscoitos drop not null;
alter table dosim_private.producao add column if not exists perdas integer check (perdas between 0 and 9999999);
alter table dosim_private.producao alter column perdas drop not null, alter column perdas drop default;
alter table dosim_private.producao add column if not exists corte_parcial boolean not null default false;
alter table dosim_private.producao add column if not exists fora_das_medias boolean not null default false;
alter table dosim_private.producao add column if not exists dados_perdidos boolean not null default false;
alter table dosim_private.producao add column if not exists observacao text not null default '' check (length(observacao) <= 600);
alter table dosim_private.producao
  add column if not exists prep_minutes numeric check (prep_minutes between 0 and 999999 and prep_minutes = round(prep_minutes, 2)),
  add column if not exists shaping_minutes numeric check (shaping_minutes between 0 and 999999 and shaping_minutes = round(shaping_minutes, 2)),
  add column if not exists packaging_minutes numeric check (packaging_minutes between 0 and 999999 and packaging_minutes = round(packaging_minutes, 2)),
  add column if not exists oven_minutes_per_batch numeric check (oven_minutes_per_batch between 0 and 999999 and oven_minutes_per_batch = round(oven_minutes_per_batch, 2)),
  add column if not exists receita_id uuid references dosim_private.receitas(id);
alter table dosim_private.producao
  add column if not exists padrao_id uuid references dosim_private.padroes_producao(id)
    check (padrao_id is null or receita_id is not null),
  add column if not exists grupo text check (grupo in ('doce', 'salgado')),
  add column if not exists espessura_mm numeric check (espessura_mm > 0 and espessura_mm <= 999.99 and espessura_mm = round(espessura_mm, 2)),
  add column if not exists formato text check (length(formato) between 1 and 80);

alter table dosim_private.producao add column if not exists sabor text check (length(trim(sabor)) between 1 and 80);
alter table dosim_private.producao add column if not exists data_producao date;
update dosim_private.producao set data_producao = (criado_em at time zone 'America/Sao_Paulo')::date
  where data_producao is null;
alter table dosim_private.producao alter column data_producao set not null;
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean,numeric,numeric,numeric,numeric,boolean,uuid,boolean);
drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean,numeric,numeric,numeric,numeric,boolean,uuid,boolean,uuid,boolean,boolean);

create or replace function dosim_private.sabor_producao_canonico(sabor text) returns text
language sql immutable set search_path = '' as $$
  select case
    when chave in ('queijo', 'queijo para assar', 'queijo congelado', 'queijo (faca voce mesmo)',
      'queijo para assar (congelado)', 'queijo para assar · congelado') then 'salgado'
    when chave = 'capuccino' then 'cappuccino'
    when chave = 'ovo maltine' then 'ovomaltine'
    else chave
  end
  from (
    select trim(regexp_replace(regexp_replace(normalize(lower(coalesce(sabor, '')), NFD),
      U&'[\0300-\036f]', '', 'g'), '[[:space:]]+', ' ', 'g')) as chave
  ) normalizado
$$;
revoke all on function dosim_private.sabor_producao_canonico(text) from public,anon,authenticated;

drop function if exists public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean,numeric,numeric,numeric,numeric,boolean,uuid,boolean,uuid,boolean,boolean,boolean);
create or replace function public.dosim_producao(
  lote uuid default null, massas numeric default null, gramas numeric default null,
  biscoitos integer default null, anterior uuid default null, operacao uuid default null, sabor text default null,
  data_producao date default null, perdas integer default null, corte_parcial boolean default null,
  observacao text default null, fora_das_medias boolean default null, perdas_pendentes boolean default false,
  dados_perdidos boolean default null, prep_minutes numeric default null, shaping_minutes numeric default null,
  packaging_minutes numeric default null, oven_minutes_per_batch numeric default null, tempos_informados boolean default false,
  receita_id uuid default null, somente_tempos boolean default false,
  padrao_id uuid default null, padrao_informado boolean default false, somente_classificacao boolean default false,
  classificacao_por_sabor boolean default false, montagem jsonb default null, montagem_informada boolean default false,
  gas jsonb default null, gas_informado boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  atual dosim_private.producao%rowtype;
  padrao dosim_private.padroes_producao%rowtype;
  automatico boolean := coalesce(classificacao_por_sabor, false);
  sabor_canonico text;
  classificar_sabor boolean := false;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso ao diário';
  end if;
  if lote is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    -- A mesma transação reserva o número e salva o lote, inclusive em dois aparelhos.
    perform pg_advisory_xact_lock(hashtextextended('dosim-diario-producao', 0));
    select * into atual from dosim_private.producao p where p.id = lote;
    if atual.versao is distinct from operacao then
      if atual.versao is distinct from anterior then
        raise sqlstate 'PT409' using message = 'O lote mudou em outro aparelho';
      end if;
      if montagem_informada and montagem is not null then
        if montagem ? 'insumo' and (jsonb_typeof(montagem->'insumo') is distinct from 'string'
          or length(trim(montagem->>'insumo')) not between 1 and 80) then
          raise exception 'Informe o insumo do recheio';
        end if;
        if coalesce(montagem->>'partes_por_unidade', '') !~ '^[1-9][0-9]{0,2}$'
          or coalesce(jsonb_typeof(montagem->'discos'), 'null') not in ('null', 'number')
          or coalesce(jsonb_typeof(montagem->'finalizados'), 'null') not in ('null', 'number')
          or coalesce(jsonb_typeof(montagem->'vendaveis'), 'null') not in ('null', 'number')
          or coalesce(jsonb_typeof(montagem->'recheio_gramas'), 'null') not in ('null', 'number') then
          raise exception 'Contagens da montagem inválidas';
        end if;
        if exists (select 1 from jsonb_each(montagem) e where e.key in ('discos','finalizados','vendaveis')
          and ((e.value #>> '{}')::numeric < 0 or (e.value #>> '{}')::numeric > 9999999 or (e.value #>> '{}')::numeric <> trunc((e.value #>> '{}')::numeric)))
          or (montagem->>'finalizados')::numeric > floor((montagem->>'discos')::numeric / (montagem->>'partes_por_unidade')::numeric)
          or (montagem->>'vendaveis')::numeric > (montagem->>'finalizados')::numeric
          or (montagem->>'recheio_gramas')::numeric < 0 or (montagem->>'recheio_gramas')::numeric > 999999 then
          raise exception 'Revise discos, finalizados, vendáveis e consumo de recheio';
        end if;
        if montagem->>'vendaveis' is not null and (montagem->>'discos' is null or montagem->>'finalizados' is null) then
          raise exception 'Informe discos e finalizados antes dos vendáveis';
        end if;
      end if;
      if gas_informado and gas is not null then
        if coalesce(jsonb_typeof(gas->'fornadas'), 'null') not in ('null', 'number')
          or (gas->>'fornadas')::numeric <= 0 or (gas->>'fornadas')::numeric > 999999
          or (gas->>'sessao_id' is not null and not exists (select 1 from dosim_private.sessoes_forno s where s.id = (gas->>'sessao_id')::uuid)) then
          raise exception 'Sessão ou quantidade de fornadas inválida';
        end if;
      end if;
      if automatico then
        sabor_canonico := dosim_private.sabor_producao_canonico(sabor);
        padrao.grupo := case when sabor_canonico = 'salgado' then 'salgado' else 'doce' end;
        padrao.espessura_mm := case when sabor_canonico in ('salgado', 'ninho com nutella') then 3 else 6 end;
        classificar_sabor := atual.id is null
          or sabor_canonico is distinct from dosim_private.sabor_producao_canonico(atual.sabor);
      elsif (padrao_informado or somente_classificacao) and $22 is not null then
        if $20 is null then raise exception 'Vincule a receita antes de classificar o lote'; end if;
        select p.* into padrao from dosim_private.padroes_producao p where p.id = $22;
        if padrao.id is null then raise exception 'Padrão de produção não encontrado'; end if;
      end if;
      if somente_classificacao and automatico then
        if atual.id is null then raise exception 'Lote não encontrado'; end if;
        update dosim_private.producao p set receita_id = $20,
          padrao_id = case when $20 is null then null else p.padrao_id end,
          versao = operacao where p.id = lote;
      elsif somente_classificacao then
        if atual.id is null then raise exception 'Lote não encontrado'; end if;
        update dosim_private.producao p set receita_id = $20, padrao_id = padrao.id,
          grupo = padrao.grupo, espessura_mm = padrao.espessura_mm, formato = padrao.formato,
          versao = operacao where p.id = lote;
      elsif somente_tempos then
        if atual.id is null then raise exception 'Lote não encontrado'; end if;
        update dosim_private.producao p set prep_minutes = $15, shaping_minutes = $16,
          packaging_minutes = $17, oven_minutes_per_batch = $18, versao = operacao
          where p.id = lote;
      elsif fora_das_medias is not null or dados_perdidos is not null then
        if atual.id is null then raise exception 'Lote não encontrado'; end if;
        update dosim_private.producao p set fora_das_medias = coalesce($12, p.fora_das_medias),
          dados_perdidos = coalesce($14, p.dados_perdidos), versao = operacao where p.id = lote;
      elsif nullif(trim(sabor), '') is null then
        raise exception 'Informe o sabor';
      elsif atual.id is null then
        insert into dosim_private.producao(
          id, numero, massas, gramas, biscoitos, versao, sabor, data_producao, perdas, corte_parcial, observacao,
          prep_minutes, shaping_minutes, packaging_minutes, oven_minutes_per_batch, receita_id,
          padrao_id, grupo, espessura_mm, formato
        )
          select lote, coalesce(max(p.numero), 0) + 1, $2, $3, $4, operacao, trim($7),
            coalesce($8, (now() at time zone 'America/Sao_Paulo')::date), $9, coalesce($10, false),
            coalesce(trim($11), ''), $15, $16, $17, $18, $20, padrao.id, padrao.grupo, padrao.espessura_mm, padrao.formato
          from dosim_private.producao p;
      else
        if not automatico and atual.padrao_id is not null and tempos_informados and not coalesce(padrao_informado, false)
           and atual.receita_id is distinct from $20 then
          raise sqlstate 'PT409' using message = 'Reabra o diário para alterar a receita e o padrão do lote';
        end if;
        update dosim_private.producao p set massas = $2, gramas = $3, biscoitos = $4, versao = operacao, sabor = trim($7),
          data_producao = coalesce($8, p.data_producao),
          perdas = case when perdas_pendentes then null else coalesce($9, p.perdas) end,
          corte_parcial = coalesce($10, p.corte_parcial), observacao = coalesce(trim($11), p.observacao),
          prep_minutes = case when tempos_informados then $15 else p.prep_minutes end,
          shaping_minutes = case when tempos_informados then $16 else p.shaping_minutes end,
          packaging_minutes = case when tempos_informados then $17 else p.packaging_minutes end,
          oven_minutes_per_batch = case when tempos_informados then $18 else p.oven_minutes_per_batch end,
          receita_id = case when tempos_informados or padrao_informado then $20 else p.receita_id end,
          padrao_id = case
            when automatico and (classificar_sabor or ((tempos_informados or padrao_informado) and $20 is null)) then null
            when not automatico and padrao_informado then padrao.id
            else p.padrao_id
          end,
          grupo = case
            when classificar_sabor then padrao.grupo
            when not automatico and padrao_informado then padrao.grupo
            else p.grupo
          end,
          espessura_mm = case
            when classificar_sabor then padrao.espessura_mm
            when not automatico and padrao_informado then padrao.espessura_mm
            else p.espessura_mm
          end,
          formato = case
            when classificar_sabor then null
            when not automatico and padrao_informado then padrao.formato
            else p.formato
          end
          where p.id = lote;
      end if;
      update dosim_private.producao p set
        montagem = case when montagem_informada then $26 else p.montagem end,
        gas = case when gas_informado then $28 else p.gas end
      where p.id = lote;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(p) order by p.data_producao desc, p.numero desc), '[]')
    from dosim_private.producao p);
end;
$$;
revoke all on function public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean,numeric,numeric,numeric,numeric,boolean,uuid,boolean,uuid,boolean,boolean,boolean,jsonb,boolean,jsonb,boolean) from public,anon;
grant execute on function public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean,numeric,numeric,numeric,numeric,boolean,uuid,boolean,uuid,boolean,boolean,boolean,jsonb,boolean,jsonb,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
