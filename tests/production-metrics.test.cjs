const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/production-metrics.js");
const { activeMinutes, summarize } = globalThis.DoSimProductionMetrics;

const measured = {
  massas: 2, biscoitos: 28, perdas: 4, data_producao: "2026-12-20",
  prep_minutes: 12, shaping_minutes: 18, packaging_minutes: 0, oven_minutes_per_batch: 32,
};

test("uses the corresponding recipe equivalents and sellable cookies for the timing sample", () => {
  const result = summarize([
    measured,
    { ...measured, massas: 1, biscoitos: 14, perdas: 2, prep_minutes: 5, shaping_minutes: 10, packaging_minutes: 6, oven_minutes_per_batch: 38 },
    { ...measured, packaging_minutes: null, oven_minutes_per_batch: null, data_producao: "2026-12-28" },
  ]);
  assert.deepEqual(result, {
    productionCount: 3, recipeCount: 5, sellableCount: 60, latestDate: "2026-12-28",
    activeCount: 2, activeMinutes: 51, activeMinutesPerRecipe: 17, activeMinutesPerCookie: 51 / 36,
    ovenCount: 2, ovenMinutesPerBatch: 35,
  });
});

test("excludes unfinished, excluded, lost, and invalid batches", () => {
  const result = summarize([
    { ...measured, corte_parcial: true },
    { ...measured, fora_das_medias: true },
    { ...measured, dados_perdidos: true },
    { ...measured, biscoitos: null },
    { ...measured, perdas: null },
    { ...measured, perdas: measured.biscoitos + 1 },
  ]);
  assert.equal(result.productionCount, 0);
  assert.equal(result.activeMinutesPerRecipe, null);
  assert.equal(result.activeMinutesPerCookie, null);
  assert.equal(result.ovenMinutesPerBatch, null);
});

test("keeps blank times unknown and accepts explicit zero", () => {
  assert.equal(activeMinutes({ ...measured, packaging_minutes: null }), null);
  assert.equal(activeMinutes({ ...measured, packaging_minutes: "" }), null);
  assert.equal(activeMinutes({ ...measured, packaging_minutes: 0, oven_minutes_per_batch: 90 }), 30);
  assert.equal(summarize([{ ...measured, prep_minutes: null }]).activeMinutes, null);
  assert.equal(summarize([{ ...measured, oven_minutes_per_batch: null }]).activeMinutesPerRecipe, 15);
});

test("includes fully lost batches as timed work with zero sellable cookies", () => {
  const fullyLost = { ...measured, perdas: measured.biscoitos };
  assert.equal(summarize([fullyLost]).activeMinutesPerCookie, null);
  assert.equal(summarize([fullyLost]).activeMinutesPerRecipe, 15);
  assert.equal(summarize([fullyLost, measured]).activeMinutesPerCookie, 60 / 24);
});
