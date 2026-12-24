-- Aplicar após painel.sql.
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
alter table dosim_private.producao alter column biscoitos drop not null;
alter table dosim_private.producao add column if not exists perdas integer check (perdas between 0 and 9999999);
alter table dosim_private.producao alter column perdas drop not null, alter column perdas drop default;
alter table dosim_private.producao add column if not exists corte_parcial boolean not null default false;
alter table dosim_private.producao add column if not exists fora_das_medias boolean not null default false;
alter table dosim_private.producao add column if not exists dados_perdidos boolean not null default false;
alter table dosim_private.producao add column if not exists observacao text not null default '' check (length(observacao) <= 600);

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
create or replace function public.dosim_producao(
  lote uuid default null, massas numeric default null, gramas numeric default null,
  biscoitos integer default null, anterior uuid default null, operacao uuid default null, sabor text default null,
  data_producao date default null, perdas integer default null, corte_parcial boolean default null,
  observacao text default null, fora_das_medias boolean default null, perdas_pendentes boolean default false,
  dados_perdidos boolean default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  atual dosim_private.producao%rowtype;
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
      if fora_das_medias is not null or dados_perdidos is not null then
        if atual.id is null then raise exception 'Lote não encontrado'; end if;
        update dosim_private.producao p set fora_das_medias = coalesce($12, p.fora_das_medias),
          dados_perdidos = coalesce($14, p.dados_perdidos), versao = operacao where p.id = lote;
      elsif nullif(trim(sabor), '') is null then
        raise exception 'Informe o sabor';
      elsif atual.id is null then
        insert into dosim_private.producao(id, numero, massas, gramas, biscoitos, versao, sabor, data_producao, perdas, corte_parcial, observacao)
          select lote, coalesce(max(p.numero), 0) + 1, $2, $3, $4, operacao, trim($7),
            coalesce($8, (now() at time zone 'America/Sao_Paulo')::date), $9, coalesce($10, false),
            coalesce(trim($11), '') from dosim_private.producao p;
      else
        update dosim_private.producao p set massas = $2, gramas = $3, biscoitos = $4, versao = operacao, sabor = trim($7),
          data_producao = coalesce($8, p.data_producao),
          perdas = case when perdas_pendentes then null else coalesce($9, p.perdas) end,
          corte_parcial = coalesce($10, p.corte_parcial), observacao = coalesce(trim($11), p.observacao)
          where p.id = lote;
      end if;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(p) order by p.data_producao desc, p.numero desc), '[]')
    from dosim_private.producao p);
end;
$$;
revoke all on function public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean) from public,anon;
grant execute on function public.dosim_producao(uuid,numeric,numeric,integer,uuid,uuid,text,date,integer,boolean,text,boolean,boolean,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
