const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/production-metrics.js");
require("../js/order-schedule.js");
require("../js/pedidos-tv-model.js");
const { businessDay, plan, productionYields, estimate } = globalThis.DoSimPedidosTvModel;

const today = "2026-12-29";
const order = (number, deliveryDate, items, options = {}) => ({ number, deliveryDate, items, ...options });
const item = (flavor, quantity, options = {}) => ({ flavor, quantity, ...options });
const lot = (sabor, massas, biscoitos, perdas, options = {}) => ({ sabor, massas, biscoitos, perdas, ...options });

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

test("uses only eligible lots of the same flavor and thickness", () => {
  const result = plan([order(1, today, [item("Canela", 34)])], [
    lot("CANELA", 1, 22, 2),
    lot(" Canela ", 2, 40, 6, { espessura_mm: 6 }),
    lot("Canela", 1, 50, 0, { corte_parcial: true }),
    lot("Canela", 1, 50, 0, { fora_das_medias: true }),
    lot("Canela", 1, 50, 0, { dados_perdidos: true }),
    lot("Canela", 1, 50, 0, { cancelado: true }),
    lot("Canela", 1, 50, null),
    lot("Canela", 1, 20, 21),
    lot("Canela", 1, 60, 0, { espessura_mm: 3 }),
    lot("Chocolate", 1, 60, 0, { espessura_mm: 6 }),
  ], { today });

  assert.deepEqual(result.demand, [
    { flavor: "Canela", units: 34, thickness: 6, lotsCount: 2, yieldPerRecipe: 18, recipes: 34 / 18, suggestedRecipes: 2 },
  ]);
});

test("groups known spelling aliases and leaves flavors without their own measurements pending", () => {
  const result = plan([
    order(1, today, [item("Capuccino", 11), item("Queijo (Faça Você Mesmo)", 11), item("Queijo", 11), item("Ovo Maltine", 11)]),
    order(2, today, [item("Ovomaltine", 11), item("Ninho com Nutella", 11, { recipeId: "ninho" })]),
  ], [
    lot("Cappuccino", 1, 12, 1),
    lot("Queijo Congelado", 2, 25, 3, { receita_id: "queijo-congelado", espessura_mm: 3 }),
    lot("Queijo", 1, 26, 4),
    lot("Ovomaltine", 1, 12, 1),
    lot("Ninho", 1, 12, 1, { receita_id: "ninho", espessura_mm: 6 }),
  ], { today });

  assert.deepEqual(result.demand.map(row => [row.flavor, row.units, row.thickness, row.yieldPerRecipe]), [
    ["Ovomaltine", 22, 6, 11], ["Salgado", 22, 3, 11], ["Cappuccino", 11, 6, 11], ["Ninho com Nutella", 11, 6, null],
  ]);
});

test("ignores legacy order links and keeps only confirmed 3 mm lots for Salgado", () => {
  const legacy = { recipeId: "queijo", productionPatternId: "salgado-5-mm" };
  const orders = [
    order(1, today, [item("Queijo", 180, legacy)]),
    order(2, today, [item("Salgado", 20)]),
    order(3, today, [item("Tradicional", 100)]),
  ];
  const registeredLots = [
    lot("Queijo", 1, 104, 4, { espessura_mm: 5 }),
    lot("Queijo", 1, 102, 2, { espessura_mm: 6 }),
    lot("Queijo", 1, 100, 0),
    lot("Tradicional", 1, 500, 0, { espessura_mm: 3 }),
    lot("Tradicional", 1, 100, 0),
  ];
  const first = lot("Salgado", 1, 212, 12);
  const second = lot("Queijo", 2, 400, 20, { receita_id: "queijo", espessura_mm: 3 });
  const yields = (lots) => {
    const forecast = plan(orders, lots, { today });
    assert.deepEqual(forecast.orders[0].items, orders[0].items);
    return forecast.demand.map(row => [row.flavor, row.units, row.yieldPerRecipe, row.suggestedRecipes]);
  };

  assert.deepEqual(yields(registeredLots), [["Salgado", 200, null, null], ["Tradicional", 100, 100, 1]]);
  assert.deepEqual(yields([...registeredLots, first]), [["Salgado", 200, 200, 1], ["Tradicional", 100, 100, 1]]);
  assert.deepEqual(yields([...registeredLots, first, second]), [["Salgado", 200, 580 / 3, 2], ["Tradicional", 100, 100, 1]]);
});

test("estimates mixed flavors for an individual order independently", () => {
  const items = [item("Tradicional", 150), item("Salgado", 90), item("Queijo para Assar", 10), item("", 5)];
  const yields = productionYields([lot("Tradicional", 1, 100, 0), lot("Salgado", 1, 200, 0)]);
  assert.deepEqual(estimate(items, yields).map(row => [row.flavor, row.units, row.thickness, row.recipes]), [
    ["Tradicional", 150, 6, 1.5], ["Salgado", 100, 3, 0.5], ["Sabor a informar", 5, null, null],
  ]);
});

test("keeps unavailable yield unknown even if a finished lot had no sellable cookies", () => {
  const orders = [order(1, today, [item("Canela", 12)])];
  assert.deepEqual(plan(orders, [lot("Canela", 1, 12, 12)], { today }).demand, [
    { flavor: "Canela", units: 12, thickness: 6, lotsCount: 1, yieldPerRecipe: null, recipes: null, suggestedRecipes: null },
  ]);
  assert.equal(plan(orders, null, { today }).demand[0].suggestedRecipes, null);
});

test("does not round an exact whole recipe up due to fractional recorded batches", () => {
  const { demand } = plan([order(1, today, [item("Canela", 9)])], [
    lot("Canela", 0.33, 3, 0), lot("Canela", 0.56, 5, 0), lot("Canela", 0.11, 1, 0),
  ], { today });
  assert.equal(demand[0].recipes, 1);
  assert.equal(demand[0].suggestedRecipes, 1);
});
