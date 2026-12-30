-- Aplicar após receitas.sql e custos-producao.sql.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dosim-fotos-producao', 'dosim-fotos-producao', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function dosim_private.pode_acessar_foto_producao(caminho text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid())
    and case
      when caminho ~ '^(receitas|insumos)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        case split_part(caminho, '/', 1)
          when 'receitas' then exists (select 1 from dosim_private.receitas where id = split_part(caminho, '/', 2)::uuid)
          when 'insumos' then exists (select 1 from dosim_private.insumos where id = split_part(caminho, '/', 2)::uuid)
        end
      when caminho ~ '^ingredientes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        exists (
          select 1 from dosim_private.receitas r
          cross join lateral jsonb_array_elements(r.ingredientes) as ingredientes(item)
          where r.id = split_part(caminho, '/', 2)::uuid and item->>'id' = split_part(caminho, '/', 3)
        )
      else false
    end;
$$;
revoke all on function dosim_private.pode_acessar_foto_producao(text) from public, anon;
grant execute on function dosim_private.pode_acessar_foto_producao(text) to authenticated;

-- As regras restritivas também valem se o projeto tiver políticas permissivas genéricas.
drop policy if exists dosim_fotos_producao_recusar_anonimo on storage.objects;
create policy dosim_fotos_producao_recusar_anonimo on storage.objects as restrictive for all to anon
  using (bucket_id is distinct from 'dosim-fotos-producao')
  with check (bucket_id is distinct from 'dosim-fotos-producao');

drop policy if exists dosim_fotos_producao_restringir_equipe on storage.objects;
create policy dosim_fotos_producao_restringir_equipe on storage.objects as restrictive for all to authenticated
  using (bucket_id is distinct from 'dosim-fotos-producao' or dosim_private.pode_acessar_foto_producao(name))
  with check (bucket_id is distinct from 'dosim-fotos-producao' or dosim_private.pode_acessar_foto_producao(name));

drop policy if exists dosim_fotos_producao_recusar_exclusao on storage.objects;
create policy dosim_fotos_producao_recusar_exclusao on storage.objects as restrictive for delete to authenticated
  using (bucket_id is distinct from 'dosim-fotos-producao');

drop policy if exists dosim_fotos_producao_ler on storage.objects;
create policy dosim_fotos_producao_ler on storage.objects for select to authenticated
  using (bucket_id = 'dosim-fotos-producao');

drop policy if exists dosim_fotos_producao_enviar on storage.objects;
create policy dosim_fotos_producao_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'dosim-fotos-producao');

drop policy if exists dosim_fotos_producao_substituir on storage.objects;
create policy dosim_fotos_producao_substituir on storage.objects for update to authenticated
  using (bucket_id = 'dosim-fotos-producao')
  with check (bucket_id = 'dosim-fotos-producao');

commit;
