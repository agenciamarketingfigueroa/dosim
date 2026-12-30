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
