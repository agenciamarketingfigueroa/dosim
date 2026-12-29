-- Aplicar após painel.sql e receitas.sql.
begin;

create table if not exists dosim_private.insumos (
  id uuid primary key,
  nome text not null check (length(nome) between 1 and 80),
  versao uuid not null,
  quantidade numeric check (quantidade > 0 and quantidade <= 999999 and quantidade = round(quantidade, 4)),
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un', 'cm', 'm')),
  preco numeric check (preco between 0 and 999999 and preco = round(preco, 4))
);
create unique index if not exists insumos_nome_unique on dosim_private.insumos (lower(nome));
alter table dosim_private.insumos enable row level security;

create table if not exists dosim_private.custos_producao (
  receita_id uuid primary key references dosim_private.receitas(id),
  versao uuid not null,
  energia_por_receita numeric check (energia_por_receita between 0 and 999999 and energia_por_receita = round(energia_por_receita, 4)),
  materiais_por_receita numeric check (materiais_por_receita between 0 and 999999 and materiais_por_receita = round(materiais_por_receita, 4)),
  embalagem_por_biscoito numeric check (embalagem_por_biscoito between 0 and 999999 and embalagem_por_biscoito = round(embalagem_por_biscoito, 4))
);
alter table dosim_private.custos_producao enable row level security;

create or replace function public.dosim_insumos(
  insumo uuid default null, operacao uuid default null, anterior uuid default null, nome text default null,
  quantidade numeric default null, unidade text default null, preco numeric default null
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
        insert into dosim_private.insumos (id, nome, versao, quantidade, unidade, preco)
        values (insumo, trim($4), operacao, $5, $6, $7)
        on conflict (id) do update set nome = excluded.nome, versao = excluded.versao,
          quantidade = excluded.quantidade, unidade = excluded.unidade, preco = excluded.preco;
      exception when unique_violation then
        raise sqlstate 'PT409' using message = 'Já existe um insumo com esse nome';
      end;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(i) order by i.nome, i.id), '[]') from dosim_private.insumos i);
end;
$$;

create or replace function public.dosim_custos_producao(
  receita uuid default null, operacao uuid default null, anterior uuid default null,
  energia_por_receita numeric default null, materiais_por_receita numeric default null, embalagem_por_biscoito numeric default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  versao_atual uuid;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso aos custos de produção';
  end if;
  if receita is not null then
    if operacao is null then raise exception 'Operação de gravação ausente'; end if;
    perform pg_advisory_xact_lock(hashtextextended('dosim-custos-producao:' || receita::text, 0));
    select c.versao into versao_atual from dosim_private.custos_producao c where c.receita_id = receita;
    if versao_atual is distinct from operacao then
      if versao_atual is distinct from anterior then
        raise sqlstate 'PT409' using message = 'Os custos mudaram em outro aparelho';
      end if;
      insert into dosim_private.custos_producao (receita_id, versao, energia_por_receita, materiais_por_receita, embalagem_por_biscoito)
      values (receita, operacao, $4, $5, $6)
      on conflict (receita_id) do update set versao = excluded.versao, energia_por_receita = excluded.energia_por_receita,
        materiais_por_receita = excluded.materiais_por_receita, embalagem_por_biscoito = excluded.embalagem_por_biscoito;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(c) order by c.receita_id), '[]') from dosim_private.custos_producao c);
end;
$$;

revoke all on function public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric) from public,anon;
grant execute on function public.dosim_insumos(uuid,uuid,uuid,text,numeric,text,numeric) to authenticated;
revoke all on function public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric) from public,anon;
grant execute on function public.dosim_custos_producao(uuid,uuid,uuid,numeric,numeric,numeric) to authenticated;
notify pgrst, 'reload schema';
commit;
