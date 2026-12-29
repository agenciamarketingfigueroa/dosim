const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/direct-costs.js");
const { calcular } = globalThis.DoSimDirectCosts;

const receita = [{ nome: "Farinha", quantidade: 250, unidade: "g" }];
const compras = [{ nome: "farinha", quantidade: 1, unidade: "kg", preco: 12 }];
const gastos = { energia_por_receita: 1, materiais_por_receita: 2, embalagem_por_biscoito: 0.089 };

test("costs the amount used across compatible units and adds packaging after applying actual yield", () => {
  const resultado = calcular(receita, compras, gastos, 20);
  assert.equal(resultado.ingredientesPorReceita, 3);
  assert.equal(resultado.porReceita, 6);
  assert.ok(Math.abs(resultado.porBiscoito - 0.389) < 1e-10);
});

test("leaves missing prices, unknown amounts, and incompatible units pending", () => {
  for (const unidades of ["ml", "colher de sopa"]) {
    assert.equal(calcular([{ ...receita[0], unidade: unidades }], compras, gastos, 20).porBiscoito, null);
  }
  assert.equal(calcular([{ ...receita[0], quantidade: null }], compras, gastos, 20).porReceita, null);
  assert.equal(calcular(receita, [{ ...compras[0], preco: null }], gastos, 20).porReceita, null);
  assert.equal(calcular(receita, [], gastos, 20).ingredientesPorReceita, null);
  assert.equal(calcular([], compras, gastos, 20).ingredientesPorReceita, null);
});

test("distinguishes explicit zero costs from unknown costs and yields", () => {
  assert.equal(calcular(receita, compras, { ...gastos, energia_por_receita: null }, 20).porReceita, null);
  assert.equal(calcular(receita, compras, { ...gastos, embalagem_por_biscoito: null }, 20).porBiscoito, null);
  assert.equal(calcular(receita, compras, { ...gastos, embalagem_por_biscoito: 0 }, 20).porBiscoito, 0.3);
  assert.equal(calcular(receita, compras, gastos, 0).porBiscoito, null);
});
