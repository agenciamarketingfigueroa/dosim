const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/production-metrics.js");
const { activeMinutes, summarize } = globalThis.DoSimProductionMetrics;
const { groups, matches } = globalThis.DoSimProductionPatterns;
const { matchesFlavor, profile, saborKey } = globalThis.DoSimProductionPatterns;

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
    yieldPerRecipe: 12, avgLosses: 2, avgWeight: null,
    activeCount: 2, activeMinutes: 51, activeMinutesPerRecipe: 17, activeMinutesPerCookie: 51 / 36,
    ovenCount: 2, ovenMinutesPerBatch: 35,
  });
});

test("keeps the historical average at 100 while the 3 mm production goes from 200 to 193.33", () => {
  const antiga = { receita_id: "antiga", padrao_id: null };
  const salgado = { receita_id: "salgado", padrao_id: "fino" };
  const historico = [
    { ...antiga, sabor: "Tradicional", massas: 1, biscoitos: 102, perdas: 2 },
    { ...antiga, sabor: "Tradicional", massas: 1, biscoitos: 100, perdas: 0 },
    { ...salgado, padrao_id: null, sabor: "Queijo", massas: 1, biscoitos: 65, perdas: 0 },
    { ...salgado, massas: 1, biscoitos: 222, perdas: 0, corte_parcial: true },
    { ...salgado, massas: 1, biscoitos: 222, perdas: 0, cancelada: true },
    { ...salgado, massas: 1, biscoitos: 222, perdas: 0, fora_das_medias: true },
  ];
  const primeira = [...historico, { ...salgado, massas: 1, biscoitos: 205, perdas: 5, data_producao: "2026-12-30" }];
  const segunda = [...primeira, { ...salgado, massas: 2, biscoitos: 382, perdas: 2, data_producao: "2026-12-31" }];
  const media = (lista, selecao) => summarize(lista.filter(lote => matches(lote, selecao)));
  assert.equal(media(primeira, antiga).yieldPerRecipe, 100);
  assert.equal(media(primeira, salgado).yieldPerRecipe, 200);
  const fino = media(segunda, salgado);
  assert.equal(fino.yieldPerRecipe, 580 / 3);
  assert.equal(fino.productionCount, 2);
  assert.equal(fino.recipeCount, 3);
  assert.equal(fino.sellableCount, 580);
  assert.equal(fino.latestDate, "2026-12-31");
  assert.equal(media(segunda, antiga).yieldPerRecipe, 100);
  assert.equal(media(segunda, { ...salgado, padrao_id: null }).yieldPerRecipe, 65);
});

test("keeps unlinked legacy flavors distinct and lists a pattern before its first batch", () => {
  const lotes = [
    { sabor: "Tradicional", massas: 1, biscoitos: 100, perdas: 0 },
    { sabor: "Queijo", massas: 1, biscoitos: 60, perdas: 0 },
    { receita_id: "queijo", sabor: "Queijo", massas: 1, biscoitos: 62, perdas: 0 },
    { massas: 1, biscoitos: 10, perdas: 0 },
  ];
  const classificados = groups(lotes, [{ id: "queijo", nome: "Queijo" }], [{ id: "fino", nome: "Salgado 3 mm", grupo: "salgado", espessura_mm: 3 }]);
  assert.equal(classificados.length, 4);
  const historico = classificados.find(item => item.sabor === "Queijo");
  assert.equal(historico.grupo, "salgado");
  assert.equal(historico.padraoNome, "Espessura não informada");
  assert.equal(lotes.filter(lote => matches(lote, historico)).length, 1);
  const inicial = classificados.find(item => item.padrao_id === "fino");
  assert.equal(inicial.espessura_mm, 3);
  assert.equal(summarize(lotes.filter(lote => matches(lote, inicial))).yieldPerRecipe, null);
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

test("infers 3 mm only for Salgado and keeps contrary historical measurements separate", () => {
  assert.equal(saborKey(" QUEIJO (Faça Você Mesmo) "), "salgado");
  assert.equal(profile("Salgado").espessura_mm, 3);
  assert.equal(profile("Tradicional").espessura_mm, 6);
  assert.equal(profile("Novo sabor").espessura_mm, 6);
  assert.equal(profile(""), null);
  const { flavorsForRecipe } = globalThis.DoSimProductionPatterns;
  assert.ok(!flavorsForRecipe({ nome: "Tradicional" }).includes("Salgado"));
  assert.deepEqual(flavorsForRecipe({ nome: "Salgado" }), ["Salgado"]);

  const lotes = [
    { sabor: "Tradicional", massas: 1, biscoitos: 103, perdas: 3 },
    { sabor: "Tradicional", grupo: "salgado", espessura_mm: 3, massas: 1, biscoitos: 300, perdas: 0 },
    { sabor: "Salgado", massas: 1, biscoitos: 202, perdas: 2 },
    { sabor: "Salgado", espessura_mm: 6, massas: 2, biscoitos: 100, perdas: 0 },
    { sabor: "Queijo", massas: 1, biscoitos: 1000, perdas: 0 },
    { sabor: "Queijo para Assar", grupo: "salgado", espessura_mm: 3, massas: 2, biscoitos: 384, perdas: 4 },
    { sabor: "Salgado", massas: 1, biscoitos: 900, perdas: 0, corte_parcial: true },
  ];
  const media = sabor => summarize(lotes.filter(lote => matchesFlavor(lote, sabor))).yieldPerRecipe;
  assert.equal(media("Tradicional"), 100);
  assert.equal(media("Salgado"), 580 / 3);
  assert.equal(media("Chocolate"), null);
});
