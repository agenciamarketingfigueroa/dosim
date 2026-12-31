-- Aplicar após painel.sql e custos-producao.sql.
begin;

create table if not exists dosim_private.fornecedores (
  id uuid primary key,
  versao uuid not null,
  nome text not null check (length(nome) between 1 and 120),
  tipo text not null check (tipo in ('fisica', 'online', 'ambas')),
  contato text check (length(contato) <= 120),
  whatsapp text check (length(whatsapp) <= 40),
  endereco text check (length(endereco) <= 240),
  bairro text check (length(bairro) <= 100),
  cidade text check (length(cidade) <= 100),
  site text check (length(site) <= 2048 and site ~* '^https?://[^[:space:]/?#]+[^[:space:]]*$'),
  observacoes text check (length(observacoes) <= 1500),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists fornecedores_nome_local_unique on dosim_private.fornecedores (
  lower(nome), lower(coalesce(endereco, '')), lower(coalesce(bairro, '')), lower(coalesce(cidade, ''))
);

create table if not exists dosim_private.fornecedores_insumos (
  fornecedor_id uuid not null references dosim_private.fornecedores(id),
  insumo_id uuid not null references dosim_private.insumos(id),
  criado_em timestamptz not null default now(),
  primary key (fornecedor_id, insumo_id)
);
create index if not exists fornecedores_insumos_por_insumo on dosim_private.fornecedores_insumos (insumo_id);

create table if not exists dosim_private.fornecedores_registros (
  id uuid primary key,
  fornecedor_id uuid not null,
  insumo_id uuid not null,
  tipo text not null check (tipo in ('cotacao', 'compra')),
  marca text check (length(marca) <= 120),
  variante text check (length(variante) <= 120),
  embalagem_quantidade numeric not null check (embalagem_quantidade > 0 and embalagem_quantidade <= 999999
    and embalagem_quantidade = round(embalagem_quantidade, 4)),
  unidade text not null check (unidade in ('g', 'kg', 'ml', 'l', 'un', 'cm', 'm')),
  preco_centavos integer not null check (preco_centavos between 0 and 99999900),
  frete_status text not null check (frete_status in ('desconhecido', 'informado', 'nao_se_aplica')),
  frete_centavos integer check (frete_centavos between 0 and 99999900),
  quantidade_minima integer not null default 1 check (quantidade_minima between 1 and 999999),
  pacotes integer check (pacotes between 1 and 999999),
  data date not null check (isfinite(data)),
  validade date check (isfinite(validade) and validade >= data),
  confirmado boolean not null default false,
  url_produto text check (length(url_produto) <= 2048 and url_produto ~* '^https?://[^[:space:]/?#]+[^[:space:]]*$'),
  vendedor text check (length(vendedor) <= 120),
  observacoes text check (length(observacoes) <= 1500),
  atualizou_custo boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid not null,
  foreign key (fornecedor_id, insumo_id) references dosim_private.fornecedores_insumos(fornecedor_id, insumo_id),
  check ((frete_status = 'informado') = (frete_centavos is not null)),
  check ((tipo = 'cotacao' and pacotes is null and not atualizou_custo)
      or (tipo = 'compra' and confirmado and validade is null and pacotes is not null and pacotes >= quantidade_minima)),
  check (not atualizou_custo or frete_status <> 'desconhecido')
);
create index if not exists fornecedores_registros_por_insumo on dosim_private.fornecedores_registros (insumo_id, data desc, criado_em desc);
create index if not exists fornecedores_registros_por_fornecedor on dosim_private.fornecedores_registros (fornecedor_id, insumo_id, data desc);

alter table dosim_private.fornecedores enable row level security;
alter table dosim_private.fornecedores_insumos enable row level security;
alter table dosim_private.fornecedores_registros enable row level security;
revoke all on dosim_private.fornecedores, dosim_private.fornecedores_insumos, dosim_private.fornecedores_registros
  from public, anon, authenticated;

create or replace function dosim_private.dimensao_insumo(unidade text) returns text
language sql immutable strict set search_path = '' as $$
  select case
    when unidade in ('g', 'kg') then 'massa'
    when unidade in ('ml', 'l') then 'volume'
    when unidade in ('cm', 'm') then 'comprimento'
    when unidade = 'un' then 'unidade'
  end;
$$;
revoke all on function dosim_private.dimensao_insumo(text) from public, anon, authenticated;

create or replace function public.dosim_fornecedores(acao text default 'ler', dados jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  usuario_atual uuid := auth.uid();
  ficha dosim_private.fornecedores%rowtype;
  ficha_anterior dosim_private.fornecedores%rowtype;
  vinculo dosim_private.fornecedores_insumos%rowtype;
  novo dosim_private.fornecedores_registros%rowtype;
  salvo dosim_private.fornecedores_registros%rowtype;
  insumo_atual dosim_private.insumos%rowtype;
  operacao uuid;
  preco_por_pacote numeric;
  historico jsonb := '[]';
begin
  if not exists (select 1 from dosim_private.equipe e where e.usuario = usuario_atual) then
    raise insufficient_privilege using message = 'Conta sem acesso a fornecedores';
  end if;
  if acao is null or acao not in ('ler', 'salvar_fornecedor', 'vincular', 'registrar')
      or jsonb_typeof(dados) is distinct from 'object' then
    raise sqlstate '22023' using message = 'Operação de fornecedores inválida';
  end if;

  if acao = 'salvar_fornecedor' then
    ficha := jsonb_populate_record(null::dosim_private.fornecedores, dados);
    operacao := (dados->>'operacao')::uuid;
    if ficha.id is null or operacao is null then
      raise sqlstate '22023' using message = 'Identificador do fornecedor ou operação ausente';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('dosim-fornecedor:' || ficha.id::text, 0));
    select f.* into ficha_anterior from dosim_private.fornecedores f where f.id = ficha.id;
    if ficha_anterior.versao is distinct from operacao then
      if ficha_anterior.versao is distinct from (dados->>'anterior')::uuid then
        raise sqlstate 'PT409' using message = 'O fornecedor mudou em outro aparelho';
      end if;
      if nullif(trim(ficha.nome), '') is null then
        raise sqlstate '22023' using message = 'Informe o nome da loja';
      end if;
      if ficha.tipo is null or ficha.tipo not in ('fisica', 'online', 'ambas') then
        raise sqlstate '22023' using message = 'Informe o tipo da loja';
      end if;
      begin
        insert into dosim_private.fornecedores (id, versao, nome, tipo, contato, whatsapp, endereco, bairro, cidade, site, observacoes)
        values (ficha.id, operacao, trim(ficha.nome), ficha.tipo, nullif(trim(ficha.contato), ''),
          nullif(trim(ficha.whatsapp), ''), nullif(trim(ficha.endereco), ''), nullif(trim(ficha.bairro), ''), nullif(trim(ficha.cidade), ''),
          nullif(trim(ficha.site), ''), nullif(trim(ficha.observacoes), ''))
        on conflict (id) do update set
          versao = excluded.versao, nome = excluded.nome, tipo = excluded.tipo, contato = excluded.contato, whatsapp = excluded.whatsapp,
          endereco = excluded.endereco, bairro = excluded.bairro, cidade = excluded.cidade,
          site = excluded.site, observacoes = excluded.observacoes, atualizado_em = now();
      exception when unique_violation then
        raise sqlstate 'PT409' using message = 'Já existe um fornecedor com esse nome nesse local';
      end;
    end if;
  elsif acao = 'vincular' then
    vinculo := jsonb_populate_record(null::dosim_private.fornecedores_insumos, dados);
    if vinculo.fornecedor_id is null or vinculo.insumo_id is null then
      raise sqlstate '22023' using message = 'Selecione o fornecedor e o insumo';
    end if;
    insert into dosim_private.fornecedores_insumos (fornecedor_id, insumo_id)
    values (vinculo.fornecedor_id, vinculo.insumo_id) on conflict do nothing;
  elsif acao = 'registrar' then
    novo := jsonb_populate_record(null::dosim_private.fornecedores_registros, dados);
    if novo.id is null or novo.fornecedor_id is null or novo.insumo_id is null then
      raise sqlstate '22023' using message = 'Informe a operação, o fornecedor e o insumo';
    end if;
    novo.marca := nullif(trim(novo.marca), '');
    novo.variante := nullif(trim(novo.variante), '');
    novo.url_produto := nullif(trim(novo.url_produto), '');
    novo.vendedor := nullif(trim(novo.vendedor), '');
    novo.observacoes := nullif(trim(novo.observacoes), '');
    novo.quantidade_minima := coalesce(novo.quantidade_minima, 1);
    novo.frete_status := coalesce(novo.frete_status, 'desconhecido');
    novo.confirmado := coalesce(novo.confirmado, false);
    novo.atualizou_custo := coalesce((dados->>'usar_no_custo')::boolean, false);
    novo.criado_por := usuario_atual;
    novo.criado_em := now();

    perform pg_advisory_xact_lock(hashtextextended('dosim-registro-fornecedor:' || novo.id::text, 0));
    select r.* into salvo from dosim_private.fornecedores_registros r where r.id = novo.id;
    if salvo.id is not null then
      if (to_jsonb(salvo) - 'criado_em') is distinct from (to_jsonb(novo) - 'criado_em') then
        raise sqlstate 'PT409' using message = 'A operação já foi usada em outro registro';
      end if;
    else
      if novo.atualizou_custo then
        if novo.tipo is distinct from 'compra' or not novo.confirmado or novo.frete_status = 'desconhecido'
            or novo.pacotes is null or novo.pacotes < 1 then
          raise sqlstate '22023' using message = 'Confirme a compra, a quantidade e o frete para atualizar o custo';
        end if;
        perform pg_advisory_xact_lock(hashtextextended('dosim-insumo:' || novo.insumo_id::text, 0));
        select i.* into insumo_atual from dosim_private.insumos i where i.id = novo.insumo_id for update;
        if insumo_atual.id is null or insumo_atual.versao is distinct from (dados->>'insumo_versao')::uuid then
          raise sqlstate 'PT409' using message = 'O insumo mudou em outro aparelho';
        end if;
        if novo.unidade is null or dosim_private.dimensao_insumo(novo.unidade)
            is distinct from dosim_private.dimensao_insumo(insumo_atual.unidade) then
          raise sqlstate '22023' using message = 'Use uma unidade compatível com a do insumo para atualizar o custo';
        end if;
        if exists (select 1 from dosim_private.fornecedores_registros r
            where r.insumo_id = novo.insumo_id and r.atualizou_custo and r.data > novo.data) then
          raise sqlstate 'PT409' using message = 'Há uma compra mais recente aplicada ao custo deste insumo';
        end if;
        preco_por_pacote := round((novo.preco_centavos + coalesce(novo.frete_centavos, 0)::numeric / novo.pacotes) / 100, 4);
        if preco_por_pacote > 999999 then
          raise sqlstate '22023' using message = 'O custo por pacote ultrapassa o limite do cadastro de insumos';
        end if;
      end if;

      insert into dosim_private.fornecedores_insumos (fornecedor_id, insumo_id)
      values (novo.fornecedor_id, novo.insumo_id) on conflict do nothing;
      insert into dosim_private.fornecedores_registros select (novo).*;
      if novo.atualizou_custo then
        update dosim_private.insumos set versao = novo.id, quantidade = novo.embalagem_quantidade,
          unidade = novo.unidade, preco = preco_por_pacote where id = novo.insumo_id;
      end if;
    end if;
  end if;

  if to_regclass('dosim_private.insumos_historico') is not null then
    select coalesce(jsonb_agg(to_jsonb(h) order by h.registrado_em desc, h.id desc), '[]') into historico
    from dosim_private.insumos_historico h;
  end if;
  return jsonb_build_object(
    'fornecedores', (select coalesce(jsonb_agg(to_jsonb(f) order by f.nome, f.id), '[]') from dosim_private.fornecedores f),
    'vinculos', (select coalesce(jsonb_agg(to_jsonb(v) order by v.fornecedor_id, v.insumo_id), '[]') from dosim_private.fornecedores_insumos v),
    'registros', (select coalesce(jsonb_agg(to_jsonb(r) - 'criado_por' order by r.data desc, r.criado_em desc, r.id), '[]')
      from dosim_private.fornecedores_registros r),
    'historico_insumos', historico
  );
end;
$$;
revoke all on function public.dosim_fornecedores(text,jsonb) from public, anon;
grant execute on function public.dosim_fornecedores(text,jsonb) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dosim-fotos-fornecedores', 'dosim-fotos-fornecedores', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function dosim_private.pode_acessar_foto_fornecedor(caminho text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dosim_private.equipe e where e.usuario = auth.uid())
    and case
      when caminho ~ '^registros/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        exists (select 1 from dosim_private.fornecedores_registros r where r.id = split_part(caminho, '/', 2)::uuid)
      else false
    end;
$$;
revoke all on function dosim_private.pode_acessar_foto_fornecedor(text) from public, anon;
grant execute on function dosim_private.pode_acessar_foto_fornecedor(text) to authenticated;

drop policy if exists dosim_fotos_fornecedores_recusar_anonimo on storage.objects;
create policy dosim_fotos_fornecedores_recusar_anonimo on storage.objects as restrictive for all to anon
  using (bucket_id is distinct from 'dosim-fotos-fornecedores')
  with check (bucket_id is distinct from 'dosim-fotos-fornecedores');

drop policy if exists dosim_fotos_fornecedores_restringir_equipe on storage.objects;
create policy dosim_fotos_fornecedores_restringir_equipe on storage.objects as restrictive for all to authenticated
  using (bucket_id is distinct from 'dosim-fotos-fornecedores' or dosim_private.pode_acessar_foto_fornecedor(name))
  with check (bucket_id is distinct from 'dosim-fotos-fornecedores' or dosim_private.pode_acessar_foto_fornecedor(name));

drop policy if exists dosim_fotos_fornecedores_recusar_exclusao on storage.objects;
create policy dosim_fotos_fornecedores_recusar_exclusao on storage.objects as restrictive for delete to authenticated
  using (bucket_id is distinct from 'dosim-fotos-fornecedores');

drop policy if exists dosim_fotos_fornecedores_ler on storage.objects;
create policy dosim_fotos_fornecedores_ler on storage.objects for select to authenticated
  using (bucket_id = 'dosim-fotos-fornecedores');

drop policy if exists dosim_fotos_fornecedores_enviar on storage.objects;
create policy dosim_fotos_fornecedores_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'dosim-fotos-fornecedores');

drop policy if exists dosim_fotos_fornecedores_substituir on storage.objects;
create policy dosim_fotos_fornecedores_substituir on storage.objects for update to authenticated
  using (bucket_id = 'dosim-fotos-fornecedores')
  with check (bucket_id = 'dosim-fotos-fornecedores');

notify pgrst, 'reload schema';
commit;
