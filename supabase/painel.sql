begin;

create schema if not exists dosim_private;
revoke all on schema dosim_private from public, anon, authenticated;

-- Only the account explicitly paired by the owner can open the panel.
create table if not exists dosim_private.equipe (
  unica boolean primary key default true check (unica),
  usuario uuid not null unique references auth.users(id)
);
create table if not exists dosim_private.contadores (
  painel text primary key check (painel in ('orders','entries')),
  ultimo integer not null default 0
);
insert into dosim_private.contadores(painel) values ('orders'), ('entries')
on conflict do nothing;

create table if not exists dosim_private.registros (
  painel text not null references dosim_private.contadores,
  id text not null check (length(id) between 1 and 200),
  numero integer,
  dados jsonb,
  operacao uuid not null,
  primary key (painel, id),
  unique (painel, numero)
);

alter table dosim_private.equipe enable row level security;
alter table dosim_private.contadores enable row level security;
alter table dosim_private.registros enable row level security;

create or replace function public.dosim_painel(
  painel text, modo text default 'ler', alteracoes jsonb default '[]',
  operacao uuid default null, ultimo integer default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sequencia integer;
  mudanca jsonb;
  anterior jsonb;
  novo jsonb;
  registro dosim_private.registros%rowtype;
  n_pedido integer;
  conflitos integer := 0;
  renumerados integer := 0;
  lista jsonb;
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid()) then
    raise insufficient_privilege using message = 'Conta sem acesso ao painel';
  end if;
  if painel not in ('orders','entries') or modo not in ('ler','salvar','importar')
     or painel is null or modo is null then
    raise exception 'Painel inválido';
  end if;
  if modo <> 'ler' then
    if operacao is null or jsonb_typeof(alteracoes) is distinct from 'array'
       or (modo = 'salvar' and jsonb_array_length(alteracoes) <> 1) then
      raise exception 'Alterações inválidas';
    end if;
    select c.ultimo into sequencia from dosim_private.contadores c
      where c.painel = $1 for update;
    if modo = 'importar' and painel = 'orders' then
      sequencia := greatest(sequencia, ultimo);
    end if;
    for mudanca in select value from jsonb_array_elements(alteracoes) loop
      anterior := nullif(mudanca->'antes', 'null'::jsonb);
      novo := nullif(mudanca->'depois', 'null'::jsonb);
      select r.* into registro from dosim_private.registros r
        where r.painel = $1 and r.id = mudanca->>'id';
      if registro.operacao = operacao then continue; end if;
      if modo = 'salvar' then
        if painel = 'orders' and novo->'payment' is distinct from registro.dados->'payment' then
          raise sqlstate 'PT409' using message = 'Confirme ou desfaça o pagamento no caixa';
        end if;
        if painel = 'entries' and (registro.dados ? 'order' or novo ? 'order') then
          raise sqlstate 'PT409' using message = 'Atualize o pedido vinculado ou confirme seu recebimento';
        end if;
      end if;
      if modo = 'importar' and registro.id is not null then
        if registro.dados is distinct from novo then conflitos := conflitos + 1; end if;
        continue;
      end if;
      if registro.dados is distinct from anterior or
          (registro.id is not null and anterior is null) then
        raise sqlstate 'PT409' using message = 'Registro alterado em outro aparelho';
      end if;
      if novo is null and (anterior is null or modo = 'importar') then raise exception 'Registro ausente'; end if;
      if novo is not null and (jsonb_typeof(novo) <> 'object' or
          novo->>'id' is distinct from mudanca->>'id') then raise exception 'Registro inválido'; end if;
      n_pedido := registro.numero;
      if painel = 'orders' and novo is not null then
        if n_pedido is null then
          if modo = 'importar' then
            n_pedido := (novo->>'number')::integer;
            if exists (select 1 from dosim_private.registros r where r.painel = $1 and r.numero = n_pedido)
              then n_pedido := null; renumerados := renumerados + 1; end if;
          end if;
          n_pedido := coalesce(n_pedido, sequencia + 1);
          sequencia := greatest(sequencia, n_pedido);
        end if;
        novo := jsonb_set(novo, '{number}', to_jsonb(n_pedido));
      end if;
      insert into dosim_private.registros as r values ($1, mudanca->>'id', n_pedido, novo, operacao)
        on conflict on constraint registros_pkey do update set dados = excluded.dados, operacao = excluded.operacao;
    end loop;
    update dosim_private.contadores c set ultimo = sequencia where c.painel = $1;
  end if;
  -- A single statement gives the counter and the list the same snapshot.
  select jsonb_build_object('lastNumber', c.ultimo, $1, coalesce((
    select jsonb_agg(r.dados order by r.id) from dosim_private.registros r
    where r.painel = $1 and r.dados is not null
  ), '[]'::jsonb), 'conflitos', conflitos, 'renumerados', renumerados)
  into lista from dosim_private.contadores c where c.painel = $1;
  return lista;
end;
$$;

revoke all on function public.dosim_painel(text,text,jsonb,uuid,integer) from public, anon;
grant execute on function public.dosim_painel(text,text,jsonb,uuid,integer) to authenticated;
commit;
