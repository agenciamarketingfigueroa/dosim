const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/production-metrics.js");
require("../js/order-schedule.js");
require("../js/pedidos-tv-model.js");
const { businessDay, plan } = globalThis.DoSimPedidosTvModel;

const today = "2026-12-29";
const order = (number, deliveryDate, items, options = {}) => ({ number, deliveryDate, items, ...options });
const item = (flavor, quantity) => ({ flavor, quantity });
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

test("estimates dough from weighted sellable yield and only uses finished, valid lots", () => {
  const result = plan([order(1, today, [item("Canela", 34)])], [
    lot("CANELA", 1, 22, 2),
    lot(" Canela ", 2, 40, 6),
    lot("Canela", 1, 50, 0, { corte_parcial: true }),
    lot("Canela", 1, 50, 0, { fora_das_medias: true }),
    lot("Canela", 1, 50, 0, { dados_perdidos: true }),
    lot("Canela", 1, 50, null),
    lot("Canela", 1, 20, 21),
    lot("Chocolate", 1, 60, 0),
  ], { today });

  assert.deepEqual(result.demand, [{ flavor: "Canela", units: 34, lotsCount: 2, yieldPerDough: 18, dough: 34 / 18, suggestedDough: 2 }]);
});

test("recognizes known spelling aliases while keeping distinct flavors separate", () => {
  const result = plan([
    order(1, today, [item("Capuccino", 11), item("Queijo (Faça Você Mesmo)", 11), item("Queijo", 11), item("Ovo Maltine", 11), item("Ninho com Nutella", 11)]),
  ], [
    lot("Cappuccino", 1, 12, 1),
    lot("Queijo Congelado", 2, 25, 3),
    lot("Queijo", 1, 26, 4),
    lot("Ovomaltine", 1, 12, 1),
    lot("Ninho", 1, 12, 1),
  ], { today });

  assert.deepEqual(result.demand.map(row => [row.flavor, row.yieldPerDough]), [
    ["Cappuccino", 11], ["Ninho com Nutella", null], ["Ovomaltine", 11], ["Queijo", 22], ["Queijo para Assar", 11],
  ]);
});

test("keeps unavailable yield unknown even if a finished lot had no sellable cookies", () => {
  const orders = [order(1, today, [item("Canela", 12)])];
  assert.deepEqual(plan(orders, [lot("Canela", 1, 12, 12)], { today }).demand, [
    { flavor: "Canela", units: 12, lotsCount: 1, yieldPerDough: null, dough: null, suggestedDough: null },
  ]);
  assert.equal(plan(orders, null, { today }).demand[0].suggestedDough, null);
});

test("does not round an exact whole dough up due to fractional recorded batches", () => {
  const { demand } = plan([order(1, today, [item("Canela", 9)])], [
    lot("Canela", 0.33, 3, 0), lot("Canela", 0.56, 5, 0), lot("Canela", 0.11, 1, 0),
  ], { today });
  assert.equal(demand[0].dough, 1);
  assert.equal(demand[0].suggestedDough, 1);
});
