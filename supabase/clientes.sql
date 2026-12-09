-- Executar após painel.sql e lembretes.sql.
begin;
create table if not exists dosim_private.clientes (
  id uuid primary key, nome text not null check (length(trim(nome)) between 1 and 80),
  telefone text not null default '' check (length(telefone)<=40),
  moldes text[] not null default '{}', versao uuid not null default gen_random_uuid(),
  dez_pedidos_em timestamptz
);
alter table dosim_private.clientes enable row level security;

create or replace function public.dosim_clientes(
  ficha jsonb default null, anterior uuid default null, operacao uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  atual dosim_private.clientes%rowtype;
  moldes text[];
begin
  if not exists(select 1 from dosim_private.equipe e where e.usuario=auth.uid()) then raise insufficient_privilege; end if;
  if ficha is not null then
    if operacao is null or ficha->>'id' is null or nullif(trim(ficha->>'nome'),'') is null or
       jsonb_typeof(ficha->'moldes') is distinct from 'array' then raise exception 'Ficha inválida'; end if;
    if exists(select 1 from jsonb_array_elements(ficha->'moldes') m where jsonb_typeof(m)<>'string' or length(trim(m#>>'{}')) not between 1 and 100) then
      raise exception 'Molde inválido';
    end if;
    select coalesce(array_agg(distinct trim(m) order by trim(m)),'{}') into moldes from jsonb_array_elements_text(ficha->'moldes') m;
    perform pg_advisory_xact_lock(hashtextextended(ficha->>'id',0));
    select * into atual from dosim_private.clientes where id=(ficha->>'id')::uuid for update;
    if atual.versao is distinct from operacao then
      if atual.versao is distinct from anterior then raise sqlstate 'PT409' using message='Cadastro alterado em outro aparelho'; end if;
      insert into dosim_private.clientes(id,nome,telefone,moldes,versao)
        values((ficha->>'id')::uuid,trim(ficha->>'nome'),trim(coalesce(ficha->>'telefone','')),moldes,operacao)
        on conflict(id) do update set nome=excluded.nome, telefone=excluded.telefone,moldes=excluded.moldes,versao=excluded.versao;
    end if;
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('concluidos',coalesce(t.total,0)) order by lower(c.nome),c.id),'[]')
    from dosim_private.clientes c left join (
      select dados->>'clientId' as cliente,count(*) as total from dosim_private.registros
      where painel='orders' and dados->>'completed'='true' group by dados->>'clientId'
    ) t on t.cliente=c.id::text);
end;
$$;
revoke all on function public.dosim_clientes(jsonb,uuid,uuid) from public,anon;
grant execute on function public.dosim_clientes(jsonb,uuid,uuid) to authenticated;

create or replace function dosim_private.cliente_do_pedido() returns trigger language plpgsql set search_path='' as $$
declare
  cliente uuid := (new.dados->>'clientId')::uuid;
  molde text := trim(new.dados->>'customMold');
  ganho uuid;
begin
  if cliente is null then return null; end if;
  if new.dados ? 'customMold' and (coalesce(length(molde),0) not between 1 and 100) then raise exception 'Informe a forminha'; end if;
  perform pg_advisory_xact_lock(hashtextextended(cliente::text,0));
  insert into dosim_private.clientes(id,nome) values(cliente,new.dados->>'customer') on conflict(id) do nothing;
  if molde is not null and new.dados->>'saveMold'='true' and (tg_op='INSERT' or
     old.dados->'clientId' is distinct from new.dados->'clientId' or old.dados->'customMold' is distinct from new.dados->'customMold' or
     old.dados->>'saveMold' is distinct from 'true') then
    update dosim_private.clientes c set moldes=array_append(c.moldes,molde),versao=gen_random_uuid()
      where c.id=cliente and not (molde=any(c.moldes));
  end if;
  if new.dados->>'completed'='true' and (tg_op='INSERT' or old.dados->>'completed' is distinct from 'true'
      or old.dados->'clientId' is distinct from new.dados->'clientId') then
    update dosim_private.clientes c set dez_pedidos_em=now()
      where c.id=cliente and c.dez_pedidos_em is null and 10 <= (
        select count(*) from dosim_private.registros r where r.painel='orders'
        and r.dados->>'clientId'=cliente::text and r.dados->>'completed'='true')
      returning c.id into ganho;
    if ganho is not null then
      insert into dosim_private.avisos_clientes(cliente_id,aparelho_id)
        select ganho,id from dosim_private.push_aparelhos on conflict do nothing;
      perform dosim_private.disparar_lembretes();
    end if;
  end if;
  return null;
end;
$$;
revoke all on function dosim_private.cliente_do_pedido() from public,anon,authenticated;
create or replace trigger cliente_do_pedido after insert or update of dados on dosim_private.registros
for each row when (new.painel='orders' and new.dados ? 'clientId') execute function dosim_private.cliente_do_pedido();
commit;
