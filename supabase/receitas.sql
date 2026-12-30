-- Aplicar após painel.sql e antes de producao.sql.
begin;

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

create or replace function public.dosim_receitas(
  receita uuid default null, operacao uuid default null, anterior uuid default null, nome text default null,
  prep_minutes numeric default null, shaping_minutes numeric default null, packaging_minutes numeric default null,
  oven_minutes_per_batch numeric default null, ingredientes jsonb default '[]', modo_preparo text default ''
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  versao_atual uuid;
  ingredientes_atuais jsonb;
  ingrediente jsonb;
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
      if nullif(trim(nome), '') is null then raise exception 'Informe o nome da receita'; end if;
      if jsonb_typeof(coalesce(ingredientes, '[]')) <> 'array' then
        raise exception 'Lista de ingredientes inválida';
      end if;
      if jsonb_array_length(coalesce(ingredientes, '[]')) > 100 then
        raise exception 'A receita pode ter até 100 ingredientes';
      end if;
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
          -- O formulário anterior omitia a marca. Preserve-a quando o ingrediente puder ser identificado sem ambiguidade.
          select max(atual.item->>'marca') into marca_ingrediente
          from jsonb_array_elements(ingredientes_atuais) as atual(item)
          where atual.item->>'nome' = nome_ingrediente and atual.item->>'unidade' = unidade_ingrediente
          having count(*) = 1;
          if marca_ingrediente is not null and (
            select count(*) from jsonb_array_elements(ingredientes) as entrada(item)
            where trim(entrada.item->>'nome') = nome_ingrediente and trim(entrada.item->>'unidade') = unidade_ingrediente
          ) <> 1 then
            marca_ingrediente := null;
          end if;
        end if;
        lista_ingredientes := lista_ingredientes || jsonb_build_array(jsonb_build_object(
          'nome', nome_ingrediente, 'quantidade', quantidade_ingrediente, 'unidade', unidade_ingrediente
        ) || jsonb_strip_nulls(jsonb_build_object('marca', marca_ingrediente)));
      end loop;
      insert into dosim_private.receitas (
        id, nome, versao, prep_minutes, shaping_minutes, packaging_minutes, oven_minutes_per_batch,
        ingredientes, modo_preparo
      ) values (receita, trim($4), operacao, $5, $6, $7, $8, lista_ingredientes, coalesce($10, ''))
      on conflict (id) do update set
        nome = excluded.nome, versao = excluded.versao, prep_minutes = excluded.prep_minutes,
        shaping_minutes = excluded.shaping_minutes, packaging_minutes = excluded.packaging_minutes,
        oven_minutes_per_batch = excluded.oven_minutes_per_batch,
        ingredientes = excluded.ingredientes, modo_preparo = excluded.modo_preparo;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.nome, r.id), '[]') from dosim_private.receitas r);
end;
$$;

revoke all on function public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text) from public,anon;
grant execute on function public.dosim_receitas(uuid,uuid,uuid,text,numeric,numeric,numeric,numeric,jsonb,text) to authenticated;
notify pgrst, 'reload schema';
commit;
