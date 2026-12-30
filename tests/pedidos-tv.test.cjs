const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/production-metrics.js");
require("../js/order-schedule.js");
require("../js/pedidos-tv-model.js");
const { businessDay, plan, historico } = globalThis.DoSimPedidosTvModel;

const today = "2026-12-29";
const order = (number, deliveryDate, items, options = {}) => ({ number, deliveryDate, items, ...options });
const item = (flavor, quantity, options = {}) => ({ flavor, quantity, ...options });
const lot = (sabor, massas, biscoitos, perdas, options = {}) => ({ sabor, massas, biscoitos, perdas, ...options });
const canela = { recipeId: "canela", productionPatternId: "doce-5-mm" };
const canelaLot = { receita_id: canela.recipeId, padrao_id: canela.productionPatternId };

test("shows overdue and upcoming open orders through the last day, sorted by date and number", () => {
  const result = plan([
    order(4, "2027-01-04", [item("Canela", 12)]),
    order(5, "2027-01-05", [item("Canela", 50)]),
    order(7, today, [item("Canela", 4)], { packaging: "3x Sim" }),
    order(8, today, [item("Canela", 70)], { completed: true }),
    order(3, today, [item("Canela", 10)]),
    order(1, "2026-12-28", [item("Canela", 6), item("Chocolate", 5)]),
  ], [], { today });

  assert.equal(result.until, "2027-01-04");
  assert.deepEqual(result.orders.map(order => [order.number, order.overdue]), [[1, true], [3, false], [7, false], [4, false]]);
  assert.equal(result.overdueCount, 1);
  assert.equal(result.unitCount, 37);
  assert.equal(result.orders[2].units, 4);
  assert.deepEqual(result.demand.map(row => [row.flavor, row.units]), [["Canela", 32], ["Chocolate", 5]]);
});

test("uses the São Paulo calendar around midnight and allows a different inclusive horizon", () => {
  assert.equal(businessDay(new Date("2026-12-29T02:55:00Z")), "2026-12-28");
  assert.equal(businessDay(new Date("2026-12-29T03:05:00Z")), today);
  assert.equal(plan([], [], { today, days: 14 }).until, "2027-01-11");
});

test("sorts orders by time within each day and keeps missing or invalid times last", () => {
  const items = [item("Canela", 2)];
  const { orders } = plan([
    order(7, today, items, { deliveryTime: "16:30" }),
    order(4, today, items, { deliveryTime: "00:00" }),
    order(3, today, items),
    order(2, today, items, { deliveryTime: "16:30" }),
    order(1, today, items, { deliveryTime: "24:00" }),
    order(8, "2026-12-28", items),
  ], [], { today });
  assert.deepEqual(orders.map(order => order.number), [8, 4, 2, 7, 1, 3]);
});

test("all open orders includes far-future deliveries and excludes invalid calendar dates", () => {
  const result = plan([
    order(3, "2027-02-29", [item("Canela", 20)]),
    order(5, "2028-02-29", [item("Canela", 10)]),
    order(7, "2027-13-01", [item("Canela", 60)]),
    order(8, "2027-06-01", [item("Canela", 70)], { completed: true }),
    order(11, "2026-12-27", [item("Canela", 8)]),
  ], [], { today, days: 0 });
  assert.equal(result.until, null);
  assert.deepEqual(result.orders.map(order => order.number), [11, 5]);
  assert.equal(result.unitCount, 18);
});

test("uses only valid finished lots linked to the exact recipe and pattern", () => {
  const result = plan([order(1, today, [item("Canela", 34, canela)])], [
    lot("CANELA", 1, 22, 2, canelaLot),
    lot(" Canela ", 2, 40, 6, canelaLot),
    lot("Canela", 1, 50, 0, { ...canelaLot, corte_parcial: true }),
    lot("Canela", 1, 50, 0, { ...canelaLot, fora_das_medias: true }),
    lot("Canela", 1, 50, 0, { ...canelaLot, dados_perdidos: true }),
    lot("Canela", 1, 50, 0, { ...canelaLot, cancelado: true }),
    lot("Canela", 1, 50, null, canelaLot),
    lot("Canela", 1, 20, 21, canelaLot),
    lot("Canela", 1, 60, 0, { receita_id: "chocolate", padrao_id: canela.productionPatternId }),
  ], { today });

  assert.deepEqual(result.demand, [{ ...canela, flavor: "Canela", units: 34, lotsCount: 2, yieldPerDough: 18, dough: 34 / 18, suggestedDough: 2 }]);
});

test("groups known spelling aliases for unassigned items and leaves every forecast pending", () => {
  const result = plan([
    order(1, today, [item("Capuccino", 11), item("Queijo (Faça Você Mesmo)", 11), item("Queijo", 11), item("Ovo Maltine", 11)]),
    order(2, today, [item("Ovomaltine", 11), item("Ninho com Nutella", 11, { recipeId: "ninho" })]),
  ], [
    lot("Cappuccino", 1, 12, 1, { receita_id: "capuccino", padrao_id: "doce-5-mm" }),
    lot("Queijo Congelado", 2, 25, 3, { receita_id: "queijo-congelado", padrao_id: "salgado-3-mm" }),
    lot("Queijo", 1, 26, 4),
    lot("Ovomaltine", 1, 12, 1),
    lot("Ninho", 1, 12, 1, { receita_id: "ninho", padrao_id: "doce-5-mm" }),
  ], { today });

  assert.deepEqual(result.demand.map(row => [row.flavor, row.units, row.productionPatternId, row.yieldPerDough]), [
    ["Ovomaltine", 22, null, null], ["Cappuccino", 11, null, null], ["Ninho com Nutella", 11, null, null],
    ["Queijo", 11, null, null], ["Queijo para Assar", 11, null, null],
  ]);
});

test("keeps older and 3 mm yields separate even for the same flavor and recipe", () => {
  const antigo = { recipeId: "queijo", productionPatternId: "salgado-5-mm" };
  const novo = { recipeId: "queijo", productionPatternId: "salgado-3-mm" };
  const orders = [
    order(1, today, [item("Queijo", 200, antigo)]),
    order(2, today, [item("Queijo", 180, novo)]),
    order(3, today, [item("Queijo", 20, novo)]),
  ];
  const registeredLots = [
    lot("Queijo", 1, 104, 4, { receita_id: "queijo", padrao_id: "salgado-5-mm" }),
    lot("Queijo", 1, 102, 2, { receita_id: "queijo", padrao_id: "salgado-5-mm" }),
    lot("Queijo", 1, 100, 0, { receita_id: "queijo" }),
    lot("Tradicional", 1, 500, 0, { receita_id: "tradicional", padrao_id: "doce-5-mm" }),
  ];
  const first = lot("Queijo", 1, 212, 12, { receita_id: "queijo", padrao_id: "salgado-3-mm" });
  const second = lot("Queijo", 2, 400, 20, { receita_id: "queijo", padrao_id: "salgado-3-mm" });
  const yields = (lots) => {
    const forecast = plan(orders, lots, { today });
    return forecast.demand.map(row => [row.productionPatternId, row.units, row.yieldPerDough, row.suggestedDough]);
  };

  assert.deepEqual(yields(registeredLots), [["salgado-5-mm", 200, 100, 2], ["salgado-3-mm", 200, null, null]]);
  assert.deepEqual(yields([...registeredLots, first]), [["salgado-5-mm", 200, 100, 2], ["salgado-3-mm", 200, 200, 1]]);
  assert.deepEqual(yields([...registeredLots, first, second]), [["salgado-5-mm", 200, 100, 2], ["salgado-3-mm", 200, 580 / 3, 2]]);
});

test("forecasts unknown thickness only when chosen and keeps historical flavor and recipe references separate", () => {
  const antigo = { productionPatternId: historico };
  const receita = { ...antigo, recipeId: "queijo" };
  const fino = { recipeId: "queijo", productionPatternId: "salgado-3-mm" };
  const result = plan([
    order(1, today, [item("Queijo", 200, antigo), item("Queijo", 70, receita), item("Queijo", 80, fino)]),
    order(2, today, [item(" queijo ", 20, antigo), item("Queijo", 30), item("Queijo para Assar", 11, antigo)]),
  ], [
    lot(" Queijo ", 1, 104, 4),
    lot("QUEIJO", 1, 100, 0),
    lot("Queijo Congelado", 1, 25, 0),
    lot("Queijo", 1, 80, 10, { receita_id: "queijo" }),
    lot("Queijo", 1, 200, 0, { receita_id: "queijo", padrao_id: "salgado-3-mm" }),
    lot("Queijo", 1, 300, 0, { receita_id: "outra-receita" }),
  ], { today });

  assert.deepEqual(result.demand.map(row => [row.flavor, row.units, row.recipeId, row.productionPatternId, row.yieldPerDough, row.suggestedDough]), [
    ["Queijo", 220, null, historico, 100, 3],
    ["Queijo", 80, "queijo", "salgado-3-mm", 200, 1],
    ["Queijo", 70, "queijo", historico, 70, 1],
    ["Queijo", 30, null, null, null, null],
    ["Queijo para Assar", 11, null, historico, null, null],
  ]);
});

test("keeps unavailable yield unknown even if a finished lot had no sellable cookies", () => {
  const orders = [order(1, today, [item("Canela", 12, canela)])];
  assert.deepEqual(plan(orders, [lot("Canela", 1, 12, 12, canelaLot)], { today }).demand, [
    { ...canela, flavor: "Canela", units: 12, lotsCount: 1, yieldPerDough: null, dough: null, suggestedDough: null },
  ]);
  assert.equal(plan(orders, null, { today }).demand[0].suggestedDough, null);
});

test("does not round an exact whole dough up due to fractional recorded batches", () => {
  const { demand } = plan([order(1, today, [item("Canela", 9, canela)])], [
    lot("Canela", 0.33, 3, 0, canelaLot), lot("Canela", 0.56, 5, 0, canelaLot), lot("Canela", 0.11, 1, 0, canelaLot),
  ], { today });
  assert.equal(demand[0].dough, 1);
  assert.equal(demand[0].suggestedDough, 1);
});
