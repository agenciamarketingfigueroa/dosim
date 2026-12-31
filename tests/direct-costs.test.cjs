const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/direct-costs.js");
require("../js/production-metrics.js");
const { calcular, calcularPadrao, custoFornada } = globalThis.DoSimDirectCosts;
const { summarize } = globalThis.DoSimProductionMetrics;

const receita = [{ nome: "Farinha", quantidade: 250, unidade: "g" }];
const compras = [
  { id: "farinha", nome: "farinha", quantidade: 1, unidade: "kg", preco: 12, categoria: "ingrediente" },
  { id: "papel", nome: "Papel", quantidade: 2, unidade: "m", preco: 4, categoria: "material" },
  { id: "pacote", nome: "Saquinho", quantidade: 100, unidade: "un", preco: 24, categoria: "embalagem" },
];
const consumo = {
  fornadas_por_receita: 0.5,
  materiais: [{ insumo_id: "papel", quantidade: 100, unidade: "cm" }],
  embalagem: { insumo_id: "pacote", unidades_por_embalagem: 4 },
};
const forno = { tempo_minutos: 32, preco_botijao: 132, capacidade_kg: 11, consumo_g_h: 100 };

test("uses registered costs, compatible units, shared gas and weighted sellable yield", () => {
  const rendimento = summarize([
    { massas: 1, biscoitos: 18, perdas: 2 },
    { massas: 2, biscoitos: 47, perdas: 3 },
    { massas: 1, biscoitos: 80, perdas: 0, corte_parcial: true },
  ]);
  const resultado = calcular(receita, compras, consumo, forno, rendimento.sellableCount / rendimento.recipeCount);
  assert.equal(resultado.ingredientesPorReceita, 3);
  assert.equal(resultado.materiaisPorReceita, 2);
  assert.ok(Math.abs(resultado.gasPorReceita - 0.32) < 1e-10);
  assert.equal(resultado.embalagemPorBiscoito, 0.06);
  assert.ok(Math.abs(resultado.porReceita - 5.32) < 1e-10);
  assert.ok(Math.abs(resultado.porBiscoito - 0.326) < 1e-10);
});

test("requires cylinder capacity and measured consumption before costing gas", () => {
  assert.ok(Math.abs(custoFornada(forno) - 0.64) < 1e-10);
  for (const campo of ["capacidade_kg", "consumo_g_h", "preco_botijao", "tempo_minutos"]) {
    const incompleto = { ...forno, [campo]: null };
    assert.equal(custoFornada(incompleto), null);
    assert.equal(calcular(receita, compras, consumo, incompleto, 20).porBiscoito, null);
  }
  assert.equal(custoFornada({ tempo_minutos: 32, preco_botijao: 132 }), null);
});

test("converts recipe scoops by their explicitly marked weight", () => {
  for (const [unidade, custo] of [["scoop 3g", 0.072], ["scoop 5g", 0.12], ["scoop 15g", 0.36]]) {
    const ingredientes = [{ ...receita[0], quantidade: 2, unidade }];
    assert.equal(calcular(ingredientes, compras, consumo, forno, 20).ingredientesPorReceita, custo);
  }
});

test("keeps caps and incompatible scoop purchases pending", () => {
  const porTampa = [{ ...receita[0], quantidade: 2, unidade: "tampa" }];
  assert.equal(calcular(porTampa, compras, consumo, forno, 20).ingredientesPorReceita, null);
  const porScoop = [{ ...receita[0], quantidade: 2, unidade: "scoop 3g" }];
  for (const unidade of ["ml", "un", "scoop 3g"]) {
    const compraIncompativel = [{ ...compras[0], unidade }, ...compras.slice(1)];
    assert.equal(calcular(porScoop, compraIncompativel, consumo, forno, 20).ingredientesPorReceita, null);
  }
});

test("leaves missing prices, unknown amounts, missing associations and incompatible units pending", () => {
  for (const unidade of ["ml", "colher de sopa"]) {
    assert.equal(calcular([{ ...receita[0], unidade }], compras, consumo, forno, 20).porBiscoito, null);
  }
  assert.equal(calcular([{ ...receita[0], quantidade: null }], compras, consumo, forno, 20).porReceita, null);
  const semPreco = compras.map(insumo => ({ ...insumo, preco: null }));
  assert.equal(calcular(receita, semPreco, consumo, forno, 20).porReceita, null);
  assert.equal(calcular([], compras, consumo, forno, 20).ingredientesPorReceita, null);
  assert.equal(calcular(receita, compras, { ...consumo, materiais: null }, forno, 20).porBiscoito, null);
  assert.equal(calcular(receita, compras, { ...consumo, embalagem: null }, forno, 20).porBiscoito, null);
  assert.equal(calcular(receita, compras, consumo, forno, 0).porBiscoito, null);
  const antigo = { energia_por_receita: 8, materiais_por_receita: 2, embalagem_por_biscoito: 1 };
  assert.equal(calcular(receita, compras, antigo, forno, 20).porBiscoito, null);
});

test("distinguishes explicit nonapplicability from unknown costs", () => {
  const semExtras = { materiais: [], embalagem: { sem_embalagem: true }, fornadas_por_receita: 0 };
  assert.equal(calcular(receita, compras, semExtras, null, 20).porBiscoito, 0.15);
  assert.equal(calcular(receita, compras, { ...semExtras, fornadas_por_receita: null }, null, 20).porBiscoito, null);
});

test("uses each pattern's ingredients, materials, oven time, batches and measured yield independently", () => {
  const doce = { id: "doce", ingredientes: receita };
  const salgado = { id: "salgado", ingredientes: [{ ...receita[0], quantidade: 500 }] };
  const fino = { id: "fino", grupo: "salgado", espessura_mm: 3 };
  const lotes = [
    { receita_id: doce.id, massas: 2, biscoitos: 200, perdas: 0 },
    { receita_id: salgado.id, padrao_id: fino.id, massas: 1, biscoitos: 205, perdas: 5 },
    { receita_id: salgado.id, padrao_id: fino.id, massas: 2, biscoitos: 382, perdas: 2 },
    { receita_id: salgado.id, massas: 1, biscoitos: 50, perdas: 0 },
  ];
  const salgadoConsumo = {
    ...consumo, materiais: [{ ...consumo.materiais[0], quantidade: 50 }],
    tempo_forno_minutos: 24, fornadas_por_receita: 1.5,
  };
  const historico = calcularPadrao(doce, null, lotes, compras, consumo, forno);
  const atual = calcularPadrao(salgado, fino, lotes, compras, salgadoConsumo, forno);
  assert.equal(historico.producao.yieldPerRecipe, 100);
  assert.equal(atual.producao.yieldPerRecipe, 580 / 3);
  assert.equal(historico.porReceita, 5.32);
  assert.ok(Math.abs(atual.porReceita - 7.72) < 1e-12);
  assert.ok(Math.abs(atual.porBiscoitoSemEmbalagem - 7.72 / (580 / 3)) < 1e-12);
  assert.ok(Math.abs(atual.porBiscoito - (atual.porBiscoitoSemEmbalagem + 0.06)) < 1e-12);
  assert.equal(calcularPadrao(salgado, fino, lotes, compras, consumo, forno).porBiscoito, null);
  assert.equal(calcularPadrao(salgado, { id: "outro" }, lotes, compras, salgadoConsumo, forno).porBiscoito, null);
});

test("prices each flavor from comparable lots and applies the chosen package by sold unit", () => {
  const ficha = { id: "salgado", ingredientes: receita };
  const lotes = [
    { sabor: "Tradicional", espessura_mm: 6, massas: 1, biscoitos: 100, perdas: 0 },
    { sabor: "Salgado", espessura_mm: 3, massas: 1, biscoitos: 205, perdas: 5 },
    { sabor: "Salgado", espessura_mm: 6, massas: 1, biscoitos: 90, perdas: 0 },
  ];
  const { calcularPorSabor, consumoPorSabor } = globalThis.DoSimDirectCosts;
  const { SALGADO_3_MM } = globalThis.DoSimProductionPatterns;
  const config = { ...consumo, tempo_forno_minutos: 24 };
  const registros = [{ receita_id: ficha.id, configuracao: consumo },
    { receita_id: ficha.id, padrao_id: SALGADO_3_MM, configuracao: config }];
  assert.equal(consumoPorSabor(ficha.id, "Salgado", registros).registro.configuracao, config);
  assert.equal(consumoPorSabor(ficha.id, "Tradicional", registros).registro.configuracao, consumo);
  const resultado = calcularPorSabor(ficha, "Salgado", lotes, compras, config, forno);
  assert.equal(resultado.producao.yieldPerRecipe, 200);
  assert.ok(Math.abs(resultado.porBiscoitoSemEmbalagem - 5.24 / 200) < 1e-12);
  assert.ok(Math.abs(resultado.porBiscoito - (5.24 / 200 + 0.06)) < 1e-12);
  assert.equal(calcularPorSabor(ficha, "Salgado", lotes, compras, consumo, forno).porBiscoito, null);
  const comVinculo = [...lotes, { sabor: "Salgado", receita_id: "outra", espessura_mm: 3, massas: 1, biscoitos: 175, perdas: 0 }];
  assert.equal(calcularPorSabor(ficha, "Salgado", comVinculo, compras, config, forno).producao.yieldPerRecipe, null);
});

test("Precificação uses current recipe minutes, real oven batches and one shared preheat allocation", () => {
  const { calcularPrecificacao } = globalThis.DoSimDirectCosts;
  const doce = { id: "d", nome: "Tradicional", ingredientes: receita, oven_minutes_per_batch: 20 };
  const salgado = { id: "s", nome: "Salgado", ingredientes: receita, oven_minutes_per_batch: 40 };
  const lotes = [
    { receita_id: doce.id, sabor: "Tradicional", espessura_mm: 6, massas: 2, biscoitos: 82, perdas: 2,
      oven_minutes_per_batch: 30, gas: { sessao_id: "s1", fornadas: 3 } },
    { receita_id: salgado.id, sabor: "Salgado", espessura_mm: 3, massas: 1, biscoitos: 25, perdas: 0,
      oven_minutes_per_batch: 30, gas: { sessao_id: "s1", fornadas: 1 } },
  ];
  const sessoes = [{ id: "s1", ciclos: 2, preheat_minutes: 10 }];
  const gastos = [doce, salgado].map(ficha => ({ receita_id: ficha.id, configuracao: { ...consumo, tempo_forno_minutos: 95 } }));
  const dados = { receitas: [doce, salgado], lotes, sessoes, gastos, forno, insumos: compras };
  const a = calcularPrecificacao({ ...dados, receita: doce });
  const b = calcularPrecificacao({ ...dados, receita: salgado });
  assert.equal(a.producao.yieldPerRecipe, 40);
  assert.equal(b.producao.yieldPerRecipe, 25);
  assert.equal(a.gas.minutosForno, 30);
  assert.equal(b.gas.minutosForno, 40);
  assert.equal(a.gas.minutosPre * 2 + b.gas.minutosPre, 20);
  assert.ok(Math.abs(a.porReceita - 5.75) < 1e-10);
  const novaFicha = calcularPrecificacao({ ...dados, receita: { ...doce, oven_minutes_per_batch: 30 } });
  assert.equal(novaFicha.gas.minutosForno, 45);
  assert.equal(novaFicha.gas.minutosPre, a.gas.minutosPre);
  const temposPendentes = lotes.map(lote => ({ ...lote, oven_minutes_per_batch: null }));
  const rateado = calcularPrecificacao({ ...dados, lotes: temposPendentes, receita: doce });
  assert.equal(rateado.gas.minutosPre, 6);
  assert.match(rateado.estimativas.join(" "), /rateio.*fichas/i);
});

test("Precificação keeps a newer recorded thickness and does not use a different recipe version", () => {
  const { calcularPrecificacao } = globalThis.DoSimDirectCosts;
  const ficha = { id: "s", versao: "v2", nome: "Salgado", ingredientes: receita, oven_minutes_per_batch: 30, preheat_minutes: 0 };
  const lotes = [
    { receita_id: "s", receita_versao: "v1", sabor: "Salgado", espessura_mm: 3, massas: 1, biscoitos: 50, perdas: 0, data_producao: "2026-01-01" },
    { receita_id: "s", receita_versao: "v2", sabor: "Salgado", espessura_mm: 3, massas: 1, biscoitos: 40, perdas: 0, data_producao: "2026-02-01" },
    { receita_id: "s", receita_versao: "v2", sabor: "Salgado", espessura_mm: 4, massas: 2, biscoitos: 60, perdas: 4, data_producao: "2026-03-01" },
    { receita_id: "outro", sabor: "Salgado", espessura_mm: 4, massas: 7, biscoitos: 600, perdas: 0, data_producao: "2026-03-10" },
  ];
  const dados = { lotes, insumos: compras, forno, embalagem: { sem_embalagem: true } };
  assert.equal(calcularPrecificacao({ ...dados, receita: ficha }).perfil.espessura_mm, 4);
  assert.equal(calcularPrecificacao({ ...dados, receita: ficha }).producao.yieldPerRecipe, 28);
  assert.equal(calcularPrecificacao({ ...dados, receita: { ...ficha, espessura_mm: 3 } }).producao.yieldPerRecipe, 40);
  const outroSabor = [{ ...lotes[2], sabor: "Tradicional", grupo: "doce", espessura_mm: 6 }];
  const salgadoSemAmostra = calcularPrecificacao({ ...dados, receita: ficha, lotes: outroSabor });
  assert.equal(salgadoSemAmostra.perfil.espessura_mm, 3);
  assert.equal(salgadoSemAmostra.producao.yieldPerRecipe, null);
});

test("Precificação flags reference costs and missing prices and never borrows oven minutes by thickness", () => {
  const { calcularPrecificacao } = globalThis.DoSimDirectCosts;
  const ficha = { id: "s", nome: "Salgado", ingredientes: receita, oven_minutes_per_batch: 30, preheat_minutes: 12 };
  const lotes = [{ sabor: "Salgado", espessura_mm: 3, massas: 2, biscoitos: 63, perdas: 3 }];
  const dados = { lotes, insumos: compras, forno, embalagem: { insumo_id: "pacote", unidades_por_embalagem: 4 } };
  const referencia = calcularPrecificacao({ ...dados, receita: ficha });
  assert.equal(referencia.custosParciais, true);
  assert.equal(referencia.materiaisPorReceita, null);
  assert.equal(referencia.gas.minutosForno, 30);
  assert.equal(referencia.gas.minutosPre, 12);
  assert.ok(Math.abs(referencia.porBiscoito - (3.84 / 30 + 0.06)) < 1e-10);
  assert.match(referencia.estimativas.join(" "), /uma fornada.*Materiais adicionais/i);
  const semForno = calcularPrecificacao({ ...dados, receita: { ...ficha, oven_minutes_per_batch: null } });
  assert.equal(semForno.porReceita, null);
  assert.match(semForno.pendencias.join(" "), /tempo por fornada na ficha/i);
  const semPreco = calcularPrecificacao({ ...dados, receita: ficha, insumos: compras.slice(1) });
  assert.equal(semPreco.porBiscoito, null);
  assert.match(semPreco.pendencias.join(" "), /preço de compra de Farinha/i);
  const semRendimento = calcularPrecificacao({ ...dados, receita: ficha, lotes: [] });
  assert.equal(semRendimento.porBiscoitoSemEmbalagem, null);
  assert.match(semRendimento.pendencias.join(" "), /lote concluído com unidades vendáveis/i);
});

test("Precificação uses a weighted 6 mm yield reference and the selected recipe's own costs", () => {
  const { calcularPrecificacao } = globalThis.DoSimDirectCosts;
  const ficha = { id: "c", nome: "Canela", ingredientes: receita, oven_minutes_per_batch: 25, preheat_minutes: 4 };
  const precoForaDaReferencia = { massas: 1, biscoitos: 900, perdas: 0 };
  const lotes = [
    { sabor: "Tradicional", massas: 2, biscoitos: 124, perdas: 4, gas: { fornadas: 9, sessao_id: "s1" } },
    { sabor: "Chocolate", padrao_id: "doce-6", massas: 1, biscoitos: 103, perdas: 3 },
    { sabor: "Ovomaltine", ...precoForaDaReferencia, espessura_mm: 3 },
    { sabor: "Salgado", ...precoForaDaReferencia },
    { sabor: "Cappuccino", ...precoForaDaReferencia, fora_das_medias: true },
    { sabor: "Canela", receita_id: ficha.id, ...precoForaDaReferencia, corte_parcial: true },
    { sabor: "Ninho com Nutella", espessura_mm: 6, massas: 1,
      montagem: { discos: 800, finalizados: 400, vendaveis: 400, partes_por_unidade: 2 } },
  ];
  const dados = { receita: ficha, lotes, forno, insumos: compras, embalagem: { sem_embalagem: true },
    padroes: [{ id: "doce-6", grupo: "doce", espessura_mm: 6 }],
    sessoes: [{ id: "s1", ciclos: 3, preheat_minutes: 40 }] };
  const referencia = calcularPrecificacao(dados);
  assert.equal(referencia.usaRendimentoDeSeisMm, true);
  assert.equal(referencia.producao.productionCount, 2);
  assert.equal(referencia.producao.yieldPerRecipe, 220 / 3);
  assert.equal(referencia.gas.minutosForno, 25);
  assert.equal(referencia.gas.minutosPre, 4);
  assert.ok(Math.abs(referencia.porBiscoito - 3.58 / (220 / 3)) < 1e-12);
  assert.match(referencia.estimativas.join(" "), /outros sabores de 6 mm/);

  const loteProprio = { sabor: "Canela", receita_id: ficha.id, massas: 2, biscoitos: 150, perdas: 2 };
  const proprio = calcularPrecificacao({ ...dados, lotes: [...lotes, loteProprio] });
  assert.equal(proprio.usaRendimentoDeSeisMm, false);
  assert.equal(proprio.producao.yieldPerRecipe, 74);
  const semVendaveis = calcularPrecificacao({ ...dados, lotes: [...lotes, { ...loteProprio, perdas: 150 }] });
  assert.equal(semVendaveis.producao.yieldPerRecipe, 0);
  assert.equal(semVendaveis.usaRendimentoDeSeisMm, false);

  const semReferencia = calcularPrecificacao({ ...dados, lotes: lotes.slice(2) });
  assert.equal(semReferencia.producao.yieldPerRecipe, null);
  assert.equal(semReferencia.porBiscoito, null);
  for (const nome of ["Salgado", "Ninho com Nutella"]) {
    const especial = calcularPrecificacao({ ...dados, receita: { ...ficha, nome }, lotes: lotes.slice(0, 2) });
    assert.equal(especial.producao.yieldPerRecipe, null);
    assert.equal(especial.usaRendimentoDeSeisMm, false);
  }
});
