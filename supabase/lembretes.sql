-- Executar após painel.sql. O cron usa o fuso do ateliê mesmo que o banco esteja em UTC.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists dosim_private.push_config (
  unica boolean primary key default true check (unica),
  chaves jsonb,
  chamado uuid,
  validade timestamptz
);
insert into dosim_private.push_config default values on conflict do nothing;

create table if not exists dosim_private.push_aparelhos (
  id uuid primary key default gen_random_uuid(),
  destino text unique not null,
  enviado date,
  lote uuid,
  reservado_ate timestamptz
);
alter table dosim_private.push_config enable row level security;
alter table dosim_private.push_aparelhos enable row level security;

alter table dosim_private.push_aparelhos add column if not exists chaves_web jsonb;
create table if not exists dosim_private.avisos_clientes (
  cliente_id uuid not null, aparelho_id uuid not null references dosim_private.push_aparelhos on delete cascade,
  lote uuid, reservado_ate timestamptz, entregue_em timestamptz
);
alter table dosim_private.avisos_clientes enable row level security;
alter table dosim_private.avisos_clientes add column if not exists aniversario date;
alter table dosim_private.avisos_clientes add column if not exists nome_aniversariante text;
create unique index if not exists avisos_marco_cliente on dosim_private.avisos_clientes(cliente_id,aparelho_id) where aniversario is null;
create unique index if not exists avisos_aniversario_cliente on dosim_private.avisos_clientes(aniversario,cliente_id,aparelho_id) where aniversario is not null;
alter table dosim_private.avisos_clientes drop constraint if exists avisos_clientes_pkey;

create or replace function public.dosim_chaves_aparelho(destino text, chaves jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from dosim_private.equipe where usuario=auth.uid()) then raise insufficient_privilege; end if;
  if coalesce(chaves->>'p256dh','') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(chaves->>'auth','') !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Inscrição inválida'; end if;
  update dosim_private.push_aparelhos a set chaves_web=$2 where a.destino=$1 and a.chaves_web is distinct from $2;
  return true;
end;
$$;
revoke all on function public.dosim_chaves_aparelho(text,jsonb) from public,anon;
grant execute on function public.dosim_chaves_aparelho(text,jsonb) to authenticated;

create or replace function public.dosim_aparelho(modo text, destino text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from dosim_private.equipe where usuario = auth.uid()) then
    raise insufficient_privilege;
  end if;
  if modo = 'ativar' then
    if destino is null or length(destino) > 2048 or destino !~
      '^https://([a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)/[a-zA-Z0-9_%:/?=&.+~-]+$' then
      raise exception 'Destino de notificações inválido';
    end if;
    insert into dosim_private.push_aparelhos(destino) values ($2) on conflict do nothing;
  elsif modo = 'desativar' then
    delete from dosim_private.push_aparelhos a where a.destino = $2;
  elsif modo is distinct from 'consultar' then
    raise exception 'Opção inválida';
  end if;
  return jsonb_build_object('chave', (select chaves->>'publica' from dosim_private.push_config),
    'ativo', exists(select 1 from dosim_private.push_aparelhos a where a.destino = $2));
end;
$$;
revoke all on function public.dosim_aparelho(text,text) from public, anon;
grant execute on function public.dosim_aparelho(text,text) to authenticated;

create or replace function dosim_private.ha_lembrete(hora timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select extract(hour from local_agora) = 9 and exists (
    select 1 from dosim_private.registros r where r.painel = 'orders'
    and r.dados->>'completed' = 'false'
    and r.dados->>'deliveryDate' = to_char(local_agora::date + 1, 'YYYY-MM-DD')
  ) from (select hora at time zone 'America/Sao_Paulo' as local_agora) t;
$$;

create or replace function dosim_private.disparar_lembretes() returns void
language plpgsql security definer set search_path = '' as $$
declare
  config dosim_private.push_config%rowtype;
  senha uuid := gen_random_uuid();
begin
  select * into config from dosim_private.push_config for update;
  if config.validade > now() or (config.chaves is not null and not exists(
      select 1 from dosim_private.avisos_clientes v join dosim_private.push_aparelhos a on a.id=v.aparelho_id
      where (v.aniversario is null or v.aniversario=(now() at time zone 'America/Sao_Paulo')::date)
        and v.entregue_em is null and coalesce(v.reservado_ate,'-infinity')<=now() and a.chaves_web is not null) and
      (not dosim_private.ha_lembrete(now()) or not exists (
        select 1 from dosim_private.push_aparelhos where enviado is distinct from
        (now() at time zone 'America/Sao_Paulo')::date and coalesce(reservado_ate,'-infinity') <= now()
      ))) then return; end if;
  update dosim_private.push_config set chamado = senha, validade = now() + interval '4 minutes' where unica;
  perform net.http_post(
    url := 'https://hgrzxtattodtalrqjmjg.supabase.co/functions/v1/lembretes-pedidos',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('chamado',senha), timeout_milliseconds := 30000);
end;
$$;

-- O chamado de uso único autoriza somente o lote atual. A chave privada fica no servidor.
create or replace function public.dosim_reservar_lembretes(chamado uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  config dosim_private.push_config%rowtype;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  destinos jsonb := '[]';
begin
  select * into config from dosim_private.push_config c
    where c.chamado = $1 and c.validade > now() for update;
  if not found then raise insufficient_privilege; end if;
  update dosim_private.push_config set chamado = null, validade = null where unica;
  if dosim_private.ha_lembrete(now()) then
    with reservas as (
      update dosim_private.push_aparelhos set lote = $1, reservado_ate = now() + interval '4 minutes'
      where enviado is distinct from hoje and coalesce(reservado_ate, '-infinity') <= now()
      returning id,destino
    ) select coalesce(jsonb_agg(to_jsonb(reservas)),'[]') into destinos from reservas;
  end if;
  with reservados as (
    update dosim_private.avisos_clientes v set lote=$1,reservado_ate=now()+interval '4 minutes'
    from dosim_private.push_aparelhos a where a.id=v.aparelho_id and a.chaves_web is not null and
      (v.aniversario is null or v.aniversario=hoje) and v.entregue_em is null and coalesce(v.reservado_ate,'-infinity')<=now()
    returning a.id,a.destino,a.chaves_web as keys,v.cliente_id as cliente,v.aniversario,v.nome_aniversariante as nome
  ) select destinos || coalesce(jsonb_agg(to_jsonb(reservados)),'[]') into destinos from reservados;
  return jsonb_build_object('chaves',config.chaves,'hoje',hoje,'destinos',destinos,
    'fim_do_dia',(hoje+1)::timestamp at time zone 'America/Sao_Paulo');
end;
$$;

create or replace function public.dosim_chave_inicial(nova jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  update dosim_private.push_config set chaves = coalesce(chaves,nova) where unica returning chaves;
$$;

create or replace function public.dosim_confirmar_lembrete(lote uuid, aparelho uuid, dia date, resposta integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if resposta in (404,410) then
    delete from dosim_private.push_aparelhos a where a.id = $2 and a.lote = $1;
  else
    update dosim_private.push_aparelhos a set lote = null, reservado_ate = null,
      enviado = case when resposta between 200 and 299 then dia else enviado end
      where a.id = $2 and a.lote = $1;
  end if;
end;
$$;

create or replace function public.dosim_confirmar_aviso(lote uuid, aparelho uuid, cliente uuid, resposta integer, aniversario date)
returns void language plpgsql security definer set search_path='' as $$
begin
  if resposta in (404,410) then
    delete from dosim_private.push_aparelhos a where a.id=$2 and exists (
      select 1 from dosim_private.avisos_clientes v where v.cliente_id=$3 and v.aparelho_id=a.id and v.lote=$1
        and v.aniversario is not distinct from $5);
  else
    update dosim_private.avisos_clientes v set lote=null,reservado_ate=null,
      entregue_em=case when resposta between 200 and 299 then now() else null end
      where v.lote=$1 and v.cliente_id=$3 and v.aparelho_id=$2 and v.aniversario is not distinct from $5;
  end if;
end;
$$;
revoke all on function public.dosim_confirmar_aviso(uuid,uuid,uuid,integer,date) from public,anon,authenticated;
grant execute on function public.dosim_confirmar_aviso(uuid,uuid,uuid,integer,date) to service_role;
create or replace function public.dosim_confirmar_marco(lote uuid, aparelho uuid, cliente uuid, resposta integer)
returns void language sql security definer set search_path='' as $$
  select public.dosim_confirmar_aviso($1,$2,$3,$4,null);
$$;
revoke all on function public.dosim_confirmar_marco(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.dosim_confirmar_marco(uuid,uuid,uuid,integer) to service_role;

revoke all on function public.dosim_reservar_lembretes(uuid), public.dosim_chave_inicial(jsonb),
  public.dosim_confirmar_lembrete(uuid,uuid,date,integer) from public, anon, authenticated;
grant execute on function public.dosim_reservar_lembretes(uuid), public.dosim_chave_inicial(jsonb),
  public.dosim_confirmar_lembrete(uuid,uuid,date,integer) to service_role;
revoke all on function dosim_private.disparar_lembretes(), dosim_private.ha_lembrete(timestamptz) from public;

select cron.schedule('dosim-lembretes', '*/5 * * * *', 'select dosim_private.disparar_lembretes()');
select dosim_private.disparar_lembretes();
commit;
