const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/production-metrics.js');
require('../js/direct-costs.js');
require('../js/pedidos-tv-model.js');
const metrics = globalThis.DoSimProductionMetrics;
const patterns = globalThis.DoSimProductionPatterns;
const costs = globalThis.DoSimDirectCosts;
const assembly = {partes_por_unidade:2,discos:100,finalizados:50,vendaveis:48,recheio_gramas:360};
const lote = {sabor:'Ninho com Nutella',espessura_mm:3,massas:1,gramas:500,montagem:assembly};
const receita = {id:'ninho',nome:'Ninho com Nutella',ingredientes:[{nome:'Farinha',quantidade:250,unidade:'g'}]};
const compras = [{id:'farinha',nome:'Farinha',categoria:'ingrediente',preco:12,quantidade:1000,unidade:'g'},
  {id:'nutella',nome:'Nutella',categoria:'ingrediente',preco:40,quantidade:500,unidade:'g'}];
const config = {fornadas_por_receita:0,materiais:[],embalagem:{sem_embalagem:true}};
const forno = {tempo_minutos:30,preheat_minutes:15,preco_botijao:120,capacidade_kg:12,consumo_g_h:120};

test('100 usable discs allow 50 assembled cookies; yield uses the 48 sellable units', () => {
  assert.equal(metrics.sellableUnits(lote),48);
  assert.equal(metrics.summarize([lote]).yieldPerRecipe,48);
  assert.equal(metrics.summarize([{...lote,massas:2}]).yieldPerRecipe,24);
  for (const montagem of [{...assembly,vendaveis:null},{...assembly,finalizados:null},{...assembly,finalizados:51},{...assembly,vendaveis:51}]) {
    assert.equal(metrics.summarize([{...lote,montagem}]).yieldPerRecipe,null);
  }
});

test('historical discs, sweet 6 mm and salty 3 mm never become the new filled yield', () => {
  const historico = [{...lote,montagem:null,biscoitos:100,perdas:0},
    {...lote,espessura_mm:6}, {...lote,sabor:'Salgado'}, {...lote,sabor:'Tradicional'}];
  assert.equal(metrics.summarize(historico.filter(l => patterns.matchesFlavor(l,'Ninho com Nutella'))).yieldPerRecipe,null);
  assert.equal(costs.consumoPorSabor('ninho','Ninho com Nutella',[]).padraoId,patterns.NINHO_RECHEADO);
  assert.equal(globalThis.DoSimPedidosTvModel.productionYields([lote]).get('ninho com nutella').yieldPerRecipe,48);
});

test('registered 7 g reference gives way to the real weighted filling, including losses', () => {
  let dados = costs.calcularPorSabor(receita,'Ninho com Nutella',[lote],compras,config,forno);
  assert.equal(dados.gramasPorUnidade,7.5);
  assert.equal(dados.recheioPorBiscoito,0.6);
  assert.equal(dados.recheioEstimado,false);
  assert.equal(dados.massaPorBiscoito,3/48);
  assert.equal(dados.porBiscoito,3/48+0.6);
  dados = costs.calcularPorSabor(receita,'Ninho com Nutella',[{...lote,montagem:{...assembly,recheio_gramas:null}}],compras,config,forno);
  assert.equal(dados.gramasPorUnidade,7);
  assert.equal(dados.recheioEstimado,true);
  assert.equal(dados.recheioPorBiscoito,0.56);
  const desconhecido = {...receita,finalizacao:{partes_por_unidade:2,insumo:'Nutella',gramas_por_unidade:null}};
  assert.equal(costs.calcularPorSabor(desconhecido,'Ninho com Nutella',[],compras,config,forno).recheioPorBiscoito,null);
  assert.equal(costs.calcularPorSabor(receita,'Ninho com Nutella',[lote],compras.slice(0,1),config,forno).porBiscoito,null);
});

test('filling from fully lost comparable batches also contributes to the real average', () => {
  const perdido = {...lote,montagem:{...assembly,vendaveis:0,recheio_gramas:40}};
  assert.equal(costs.calcularPorSabor(receita,'Ninho com Nutella',[lote,perdido],compras,config,forno).gramasPorUnidade,400/48);
});

test('configurable three-part units and filling remain separate from dough quantities', () => {
  const ficha = {...receita,nome:'Novo recheado',finalizacao:{partes_por_unidade:3,insumo:'Nutella',gramas_por_unidade:7}};
  const loteTriplo = {...lote,sabor:'Novo recheado',espessura_mm:6,montagem:{...assembly,discos:100,partes_por_unidade:3,finalizados:33,vendaveis:30}};
  assert.equal(costs.calcularPorSabor(ficha,'Novo recheado',[loteTriplo],compras,config,forno).producao.yieldPerRecipe,30);
  const duplicada = {...receita,ingredientes:[...receita.ingredientes,{nome:'Nutella',quantidade:300,unidade:'g'}]};
  assert.equal(costs.calcularPorSabor(duplicada,'Ninho com Nutella',[lote],compras,config,forno).ingredientesPorReceita,3);
});

test('one shared preheat session is allocated once across lots and flavors, including repeated cycles', () => {
  const a = {...lote,gas:{sessao_id:'s',fornadas:1},oven_minutes_per_batch:30};
  const b = {...lote,sabor:'Salgado',gas:{sessao_id:'s',fornadas:2},oven_minutes_per_batch:30};
  const sessoes = [{id:'s',preheat_minutes:15,ciclos:1,estimativa:false}];
  const ga = costs.productionGas([a],[a,b],sessoes,forno,config,null);
  const gb = costs.productionGas([b],[a,b],sessoes,forno,config,null);
  assert.ok(Math.abs(ga.pre + gb.pre - 0.3) < 1e-12);
  assert.ok(Math.abs(ga.total + gb.total - 2.1) < 1e-12);
  assert.equal(ga.minutosPre,5);
  assert.equal(ga.minutosForno,30);
  const segundo = costs.productionGas([a],[a,b],[{...sessoes[0],ciclos:2}],forno,config,null);
  assert.equal(segundo.pre,ga.pre*2);
  assert.equal(metrics.summarize([a]).ovenMinutesPerBatch,30);
  assert.equal(costs.productionGas([a],[a,{...b,oven_minutes_per_batch:null}],sessoes,forno,config,null).total,null);
});

test('unmeasured preheat uses only a registered estimate and explicit session allocation', () => {
  const consumo = {...config,fornadas_por_receita:1,receitas_por_sessao:2};
  const gas = costs.productionGas([],[],[],forno,consumo,0.6);
  assert.ok(Math.abs(gas.total - 0.75) < 1e-12);
  assert.equal(gas.estimado,true);
  assert.equal(costs.productionGas([],[],[],{...forno,preheat_minutes:null},consumo,0.6).total,null);
  assert.equal(costs.productionGas([],[],[],forno,{...consumo,receitas_por_sessao:null},0.6).total,null);
  assert.equal(costs.productionGas([],[],[],{...forno,capacidade_kg:null},consumo,0.6).pre,null);
});

test('measurements for a different filling never replace the registered reference', () => {
  const diferente = {...lote,montagem:{...assembly,insumo:'Outro recheio'}};
  const dados = costs.calcularPorSabor(receita,'Ninho com Nutella',[diferente],compras,config,forno);
  assert.equal(dados.gramasPorUnidade,7);
  assert.equal(dados.recheioEstimado,true);
});

test('Precificação de Ninho soma recheio por vendável e embalagem por unidade de venda', () => {
  const ficha = {...receita, oven_minutes_per_batch:23, preheat_minutes:0};
  const dados = {
    receita:ficha,
    lotes:[lote, {...lote, espessura_mm:6}, {...lote, montagem:null, biscoitos:100, perdas:0},
      {...lote, montagem:{...assembly, insumo:'Outro recheio', vendaveis:20}}],
    insumos:[...compras, {id:'saco', nome:'Saco', categoria:'embalagem', quantidade:20, preco:10, unidade:'un'}],
    forno,
    gastos:[{receita_id:ficha.id, padrao_id:patterns.NINHO_RECHEADO, configuracao:{...config, fornadas_por_receita:1}}],
    embalagem:{insumo_id:'saco', unidades_por_embalagem:5},
  };
  const resultado = costs.calcularPrecificacao(dados);
  assert.equal(resultado.perfil.partes_por_unidade,2);
  assert.equal(resultado.producao.yieldPerRecipe,48);
  assert.equal(resultado.gas.minutosForno,23);
  assert.equal(resultado.recheioPorBiscoito,0.6);
  assert.ok(Math.abs(resultado.porReceita - (3.46 + 48*0.6)) < 1e-12);
  assert.ok(Math.abs(resultado.porBiscoito - (3.46/48 + 0.6 + 0.1)) < 1e-12);
  assert.deepEqual(resultado.embalagemCadastrada,{sem_embalagem:true});
  const loteLegado = {...lote, receita_id:ficha.id, espessura_mm:6, montagem:null, biscoitos:100, perdas:0};
  const pendente = costs.calcularPrecificacao({...dados,lotes:[loteLegado]});
  assert.equal(pendente.perfil.espessura_mm,3);
  assert.equal(pendente.porBiscoito,null);
  assert.equal(pendente.porReceita,null);
  assert.ok(Math.abs(pendente.subtotalConhecidoPorReceita - 3.46) < 1e-12);
  assert.match(pendente.pendencias.join(' '),/biscoitos recheados vendáveis/i);
});
