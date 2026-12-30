-- Cada encomenda tem um único lançamento vinculado, atualizado na transação do pedido.
begin;
create or replace function dosim_private.atualizar_venda_pedido() returns trigger
language plpgsql set search_path = '' as $$
declare
  pedido jsonb := new.dados;
  pagamento jsonb := pedido->'payment';
  venda_id text := 'pedido-' || md5(new.id);
  venda jsonb;
  centavos numeric;
begin
  if tg_op = 'UPDATE' and old.dados ? 'payment' and
      (pedido is null or pedido->'amountCents' is distinct from old.dados->'amountCents') then
    raise sqlstate 'PT409' using message='Desfaça o recebimento no caixa antes de excluir ou alterar o valor';
  end if;
  if pedido ? 'amountCents' then
    centavos := (pedido->>'amountCents')::numeric;
    if jsonb_typeof(pedido->'amountCents') <> 'number' or centavos <> trunc(centavos)
        or centavos not between 1 and 9007199254740991 then
      raise exception 'Valor cobrado inválido';
    end if;
  end if;
  if pagamento is not null then
    if centavos is null or jsonb_typeof(pagamento) <> 'object'
       or coalesce(pagamento->>'method','') not in ('Pix','Dinheiro','Cartão de crédito','Cartão de débito','Transferência','Outro')
       or coalesce(pagamento->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (pagamento->>'date')::date::text <> pagamento->>'date' then
      raise exception 'Recebimento inválido';
    end if;
  end if;

  if centavos is null then
    update dosim_private.registros set dados=null, operacao=new.operacao
    where painel='entries' and id=venda_id and dados is not null;
    return null;
  end if;

  if tg_op = 'UPDATE' and old.dados ? 'payment' and pagamento is not null
      and (old.dados #- '{payment,date}') = (pedido #- '{payment,date}')
      and (old.dados->'payment'->'date') is distinct from (pagamento->'date') then
    update dosim_private.registros r set dados=jsonb_set(r.dados,'{date}',pagamento->'date'), operacao=new.operacao
      where r.painel='entries' and r.id=venda_id and r.dados->>'type'='sale';
    if found then return null; end if;
  end if;
  venda := jsonb_build_object(
    'id', venda_id, 'type', case when pagamento is null then 'receivable' else 'sale' end,
    'date', coalesce(pagamento->>'date',pedido->>'deliveryDate'),
    'category','Encomendas','paymentMethod',coalesce(pagamento->>'method',''),
    'amountCents',centavos, 'description','DS-' || lpad(new.numero::text,greatest(4,length(new.numero::text)),'0') || ' · ' || (pedido->>'customer'),
    'productKind','','product','','packageSize','','quantity',0,'notes','',
    'createdAt',pedido->>'createdAt','updatedAt',pedido->>'updatedAt',
    'order',jsonb_build_object('id',new.id,'deliveryDate',pedido->>'deliveryDate',
      'items',pedido->'items','packaging',coalesce(pedido->>'packaging',''),
      'packagingDetails',coalesce(pedido->>'packagingDetails',''))
  );
  insert into dosim_private.registros as r (painel,id,dados,operacao)
    values ('entries',venda_id,venda,new.operacao)
    on conflict (painel,id) do update set dados=excluded.dados,operacao=excluded.operacao;
  return null;
end;
$$;
create or replace trigger atualizar_venda_pedido after insert or update of dados
on dosim_private.registros for each row when (new.painel='orders')
execute function dosim_private.atualizar_venda_pedido();
revoke all on function dosim_private.atualizar_venda_pedido() from public, anon, authenticated;

create table if not exists dosim_private.historico_datas_recebimento (
  lancamento_id text not null,
  operacao uuid not null,
  pedido_id text,
  tipo text not null check (tipo in ('confirmacao', 'correcao')),
  data_anterior text,
  data_corrigida text,
  alterado_em timestamptz not null default clock_timestamp(),
  alterado_por uuid,
  primary key (lancamento_id, operacao)
);
alter table dosim_private.historico_datas_recebimento enable row level security;
revoke all on table dosim_private.historico_datas_recebimento from public, anon, authenticated;

-- A confirmação usa a mesma ordem de bloqueios das edições do pedido.
create or replace function public.dosim_pagamento(venda jsonb, pagamento jsonb, operacao uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  lancamento dosim_private.registros%rowtype;
  pedido dosim_private.registros%rowtype;
  atualizado jsonb;
begin
  if not exists(select 1 from dosim_private.equipe e where e.usuario=auth.uid()) then
    raise insufficient_privilege;
  end if;
  if operacao is null or venda->'order'->>'id' is null then raise exception 'Pedido inválido'; end if;
  perform 1 from dosim_private.contadores c where c.painel='orders' for update;
  select r.* into pedido from dosim_private.registros r
    where r.painel='orders' and r.id=venda->'order'->>'id' for update;
  select r.* into lancamento from dosim_private.registros r
    where r.painel='entries' and r.id='pedido-' || md5(pedido.id) for update;

  if lancamento.operacao is distinct from operacao then
    if pedido.dados is null or lancamento.dados is distinct from venda then
      raise sqlstate 'PT409' using message='O pedido foi alterado. Reabra o caixa.';
    end if;
    if pagamento is null or pagamento = 'null'::jsonb then
      if venda->>'type' <> 'sale' then raise exception 'Recebimento não encontrado'; end if;
      atualizado := pedido.dados - 'payment';
    else
      if venda->>'type' <> 'receivable' then raise exception 'Pagamento já recebido'; end if;
      atualizado := jsonb_set(pedido.dados,'{payment}',pagamento);
    end if;
    update dosim_private.registros r set dados=jsonb_set(atualizado,'{updatedAt}',to_jsonb(now())),
      operacao=$3 where r.painel='orders' and r.id=pedido.id;
    if pagamento is not null and pagamento <> 'null'::jsonb then
      insert into dosim_private.historico_datas_recebimento
        (lancamento_id, operacao, pedido_id, tipo, data_corrigida, alterado_por)
      values (lancamento.id, $3, pedido.id, 'confirmacao', pagamento->>'date', auth.uid());
    end if;
  end if;
  return public.dosim_painel('entries');
end;
$$;
revoke all on function public.dosim_pagamento(jsonb,jsonb,uuid) from public, anon;
grant execute on function public.dosim_pagamento(jsonb,jsonb,uuid) to authenticated;

-- Registra também as alterações de data feitas no formulário de edição de vendas avulsas.
create or replace function dosim_private.auditar_data_recebimento() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into dosim_private.historico_datas_recebimento
    (lancamento_id, operacao, pedido_id, tipo, data_anterior, data_corrigida, alterado_por)
  values (new.id, new.operacao, new.dados->'order'->>'id', 'correcao', old.dados->>'date', new.dados->>'date', auth.uid());
  return null;
end;
$$;
create or replace trigger auditar_data_recebimento after update of dados on dosim_private.registros
for each row when (new.painel='entries' and old.dados->>'type'='sale' and new.dados->>'type'='sale'
  and (old.dados->>'date') is distinct from (new.dados->>'date'))
execute function dosim_private.auditar_data_recebimento();
revoke all on function dosim_private.auditar_data_recebimento() from public, anon, authenticated;

create or replace function public.dosim_corrigir_data_recebimento(venda jsonb, nova_data text, operacao uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  id_lancamento text := venda->>'id';
  id_pedido text := venda->'order'->>'id';
  recebimento_do_pedido boolean := coalesce(id_lancamento='pedido-' || md5(id_pedido), false);
  pedido dosim_private.registros%rowtype;
  lancamento dosim_private.registros%rowtype;
  data_ja_corrigida text;
begin
  if not exists(select 1 from dosim_private.equipe e where e.usuario=auth.uid()) then
    raise insufficient_privilege;
  end if;
  if operacao is null or id_lancamento is null then raise exception 'Lançamento inválido'; end if;
  if nova_data is null or nova_data !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Data de recebimento inválida';
  end if;
  if to_char(nova_data::date, 'YYYY-MM-DD') <> nova_data then
    raise exception 'Data de recebimento inválida';
  end if;

  -- Segue a ordem de bloqueios do pedido ou da edição de uma venda avulsa.
  if recebimento_do_pedido then
    perform 1 from dosim_private.contadores c where c.painel='orders' for update;
    select r.* into pedido from dosim_private.registros r where r.painel='orders' and r.id=id_pedido for update;
  else
    perform 1 from dosim_private.contadores c where c.painel='entries' for update;
  end if;
  select r.* into lancamento from dosim_private.registros r where r.painel='entries' and r.id=id_lancamento for update;
  select h.data_corrigida into data_ja_corrigida from dosim_private.historico_datas_recebimento h
    where h.lancamento_id=id_lancamento and h.operacao=$3 and h.tipo='correcao';
  if found then
    if data_ja_corrigida is distinct from nova_data then raise exception 'Operação de gravação já utilizada'; end if;
    return public.dosim_painel('entries');
  end if;

  if lancamento.dados->>'type' is distinct from 'sale' then raise exception 'Recebimento não encontrado'; end if;
  if (lancamento.dados->'order'->>'id') is distinct from id_pedido
      or (lancamento.dados->>'date') is distinct from (venda->>'date')
      or (lancamento.dados->'amountCents') is distinct from (venda->'amountCents')
      or (lancamento.dados->>'paymentMethod') is distinct from (venda->>'paymentMethod') then
    raise sqlstate 'PT409' using message='O recebimento foi alterado. Reabra o caixa.';
  end if;
  if (lancamento.dados->>'date') = nova_data then return public.dosim_painel('entries'); end if;
  if recebimento_do_pedido then
    if (pedido.dados->'payment'->>'date') is distinct from (lancamento.dados->>'date')
        or (pedido.dados->'payment'->>'method') is distinct from (lancamento.dados->>'paymentMethod')
        or (pedido.dados->'amountCents') is distinct from (lancamento.dados->'amountCents') then
      raise sqlstate 'PT409' using message='O pedido foi alterado. Reabra o caixa.';
    end if;
    update dosim_private.registros r set dados=jsonb_set(pedido.dados,'{payment,date}',to_jsonb(nova_data)), operacao=$3
      where r.painel='orders' and r.id=pedido.id;
  else
    update dosim_private.registros r set dados=jsonb_set(lancamento.dados,'{date}',to_jsonb(nova_data)), operacao=$3
      where r.painel='entries' and r.id=lancamento.id;
  end if;
  return public.dosim_painel('entries');
end;
$$;
revoke all on function public.dosim_corrigir_data_recebimento(jsonb,text,uuid) from public, anon;
grant execute on function public.dosim_corrigir_data_recebimento(jsonb,text,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
