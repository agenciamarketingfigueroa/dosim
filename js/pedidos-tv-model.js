(() => {
  const calendar = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  });

  function businessDay(now = new Date()) {
    return calendar.format(now);
  }

  function lastDay(today, days) {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days - 1);
    return date.toISOString().slice(0, 10);
  }

  function isCalendarDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function productionYields(lots) {
    const { saborKey, matchesFlavor } = globalThis.DoSimProductionPatterns;
    const byFlavor = new Map();
    for (const lot of lots ?? []) {
      const flavor = saborKey(lot.sabor);
      if (!flavor || !matchesFlavor(lot, flavor)) continue;
      if (!byFlavor.has(flavor)) byFlavor.set(flavor, []);
      byFlavor.get(flavor).push(lot);
    }

    const { summarize } = globalThis.DoSimProductionMetrics;
    return new Map([...byFlavor].map(([flavor, records]) => [flavor, summarize(records)]));
  }

  function groupByFlavor(items) {
    const { flavorLabel, saborKey } = globalThis.DoSimProductionPatterns;
    const demandByFlavor = new Map();
    for (const item of items) {
      if (!Number.isSafeInteger(item?.quantity) || item.quantity <= 0) continue;
      const registered = typeof item.flavor === "string" ? item.flavor : "";
      const key = saborKey(registered);
      if (!demandByFlavor.has(key)) demandByFlavor.set(key, { flavor: flavorLabel(registered) || "Sabor a informar", units: 0 });
      demandByFlavor.get(key).units += item.quantity;
    }
    return demandByFlavor;
  }

  function estimate(items, yields) {
    const { profile } = globalThis.DoSimProductionPatterns;
    const demand = Array.from(groupByFlavor(items), ([key, { flavor, units }]) => {
      const { sellableCount = 0, recipeCount = 0, productionCount = 0 } = yields.get(key) ?? {};
      // O Diário grava a quantidade de receitas com duas casas decimais.
      const recipeHundredths = Math.round(recipeCount * 100);
      const yieldPerRecipe = sellableCount > 0 ? (sellableCount * 100) / recipeHundredths : null;
      const recipes = yieldPerRecipe == null ? null : (units * recipeHundredths) / sellableCount / 100;
      return {
        flavor, units, thickness: profile(key)?.espessura_mm ?? null,
        lotsCount: productionCount, yieldPerRecipe, recipes,
        suggestedRecipes: recipes == null ? null : Math.ceil(recipes),
      };
    });
    return demand.sort((left, right) => right.units - left.units || left.flavor.localeCompare(right.flavor, "pt-BR"));
  }

  function plan(orders, lots, { today = businessDay(), days = 7 } = {}) {
    const until = days === 0 ? null : lastDay(today, days);
    const upcoming = [];
    let overdueCount = 0;
    let unitCount = 0;

    for (const order of orders) {
      if (order?.completed === true || !isCalendarDay(order?.deliveryDate)) continue;
      if (until && order.deliveryDate > until) continue;
      const overdue = order.deliveryDate < today;
      if (overdue) overdueCount += 1;
      const items = Array.isArray(order.items) ? order.items.filter(item => Number.isSafeInteger(item?.quantity) && item.quantity > 0) : [];
      const units = items.reduce((sum, item) => sum + item.quantity, 0);
      unitCount += units;
      upcoming.push({ ...order, overdue, items, units });
    }
    upcoming.sort(globalThis.DoSimOrderSchedule.compare);

    const demand = estimate(upcoming.flatMap(order => order.items), productionYields(lots));
    return { orders: upcoming, demand, today, until, overdueCount, unitCount };
  }

  globalThis.DoSimPedidosTvModel = Object.freeze({ businessDay, plan, productionYields, estimate, groupByFlavor });
})();
