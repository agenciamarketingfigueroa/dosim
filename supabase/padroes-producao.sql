-- Aplicar após receitas.sql e antes de producao.sql e custos-producao.sql.
begin;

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
notify pgrst, 'reload schema';
commit;
