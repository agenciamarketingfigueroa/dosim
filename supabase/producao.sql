-- Aplicar após painel.sql, receitas.sql e padroes-producao.sql.
begin;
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
