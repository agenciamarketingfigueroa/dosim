-- Aplicar após custos-producao.sql e antes de producao.sql.
begin;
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
notify pgrst, 'reload schema';
commit;
