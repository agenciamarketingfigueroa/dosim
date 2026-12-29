(() => {
  const activeFields = ["prep_minutes", "shaping_minutes", "packaging_minutes"];
  const isMeasured = value => Number.isFinite(value) && value >= 0;

  function activeMinutes(lote) {
    const times = activeFields.map(field => lote[field]);
    return times.every(isMeasured) ? times.reduce((total, minutes) => total + minutes, 0) : null;
  }

  function summarize(lotes) {
    let productionCount = 0, recipeCount = 0, sellableCount = 0, latestDate = null;
    let activeCount = 0, activeTotal = 0, timedRecipes = 0, timedSellable = 0;
    let ovenCount = 0, ovenTotal = 0;

    for (const lote of lotes) {
      if (lote.corte_parcial || lote.fora_das_medias || lote.dados_perdidos) continue;
      if (!Number.isFinite(lote.massas) || lote.massas <= 0) continue;
      if (!isMeasured(lote.biscoitos) || !isMeasured(lote.perdas) || lote.perdas > lote.biscoitos) continue;

      const sellable = lote.biscoitos - lote.perdas;
      productionCount += 1;
      recipeCount += lote.massas;
      sellableCount += sellable;
      if (lote.data_producao && (!latestDate || lote.data_producao > latestDate)) latestDate = lote.data_producao;

      const minutes = activeMinutes(lote);
      if (minutes !== null) {
        activeCount += 1;
        activeTotal += minutes;
        timedRecipes += lote.massas;
        timedSellable += sellable;
      }

      if (isMeasured(lote.oven_minutes_per_batch)) {
        ovenCount += 1;
        ovenTotal += lote.oven_minutes_per_batch;
      }
    }

    return {
      productionCount,
      recipeCount,
      sellableCount,
      activeCount,
      activeMinutes: activeCount ? activeTotal : null,
      activeMinutesPerRecipe: timedRecipes ? activeTotal / timedRecipes : null,
      activeMinutesPerCookie: timedSellable ? activeTotal / timedSellable : null,
      ovenCount,
      ovenMinutesPerBatch: ovenCount ? ovenTotal / ovenCount : null,
      latestDate,
    };
  }

  globalThis.DoSimProductionMetrics = Object.freeze({ activeMinutes, summarize });
})();
