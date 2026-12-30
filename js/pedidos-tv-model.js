(() => {
  const calendar = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const flavorAliases = new Map([
    ["capuccino", "cappuccino"],
    ["ovo maltine", "ovomaltine"],
    ["queijo congelado", "queijo para assar"],
    ["queijo (faca voce mesmo)", "queijo para assar"],
    ["queijo para assar (congelado)", "queijo para assar"],
    ["queijo para assar · congelado", "queijo para assar"],
  ]);
  const flavorLabels = new Map([
    ["cappuccino", "Cappuccino"],
    ["ovomaltine", "Ovomaltine"],
    ["queijo para assar", "Queijo para Assar"],
  ]);
  const historico = "historico";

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

  function flavorKey(value) {
    const key = value.normalize("NFD").replace(/\p{Diacritic}/gu, "")
      .toLocaleLowerCase("pt-BR").trim().replace(/\s+/g, " ");
    return flavorAliases.get(key) ?? key;
  }

  function plan(orders, lots, { today = businessDay(), days = 7 } = {}) {
    const until = days === 0 ? null : lastDay(today, days);
    const upcoming = [];
    const demandByPattern = new Map();
    let overdueCount = 0;
    let unitCount = 0;

    for (const order of orders) {
      if (order?.completed === true || !isCalendarDay(order?.deliveryDate)) continue;
      if (until && order.deliveryDate > until) continue;
      const overdue = order.deliveryDate < today;
      if (overdue) overdueCount += 1;
      const items = [];
      let units = 0;
      for (const item of Array.isArray(order.items) ? order.items : []) {
        if (!Number.isSafeInteger(item?.quantity) || item.quantity <= 0) continue;
        const registeredFlavor = typeof item.flavor === "string" ? item.flavor.trim() : "";
        const normalizedFlavor = flavorKey(registeredFlavor);
        const flavor = flavorLabels.get(normalizedFlavor) ?? (registeredFlavor || "Sabor a informar");
        const recipeId = typeof item.recipeId === "string" && item.recipeId ? item.recipeId : null;
        const productionPatternId = typeof item.productionPatternId === "string" && item.productionPatternId ? item.productionPatternId : null;
        const assigned = productionPatternId === historico || Boolean(recipeId && productionPatternId);
        const assignment = assigned ? { recipeId, productionPatternId } : {};
        const historicalFlavor = productionPatternId === historico && !recipeId ? registeredFlavor.toLocaleLowerCase("pt-BR") : null;
        const key = JSON.stringify(assigned ? [recipeId, productionPatternId, historicalFlavor] : [normalizedFlavor]);
        items.push({ flavor, quantity: item.quantity, ...assignment });
        units += item.quantity;
        if (!demandByPattern.has(key)) demandByPattern.set(key, { flavors: new Map(), units: 0, historicalFlavor, ...assignment });
        const row = demandByPattern.get(key);
        if (!row.flavors.has(normalizedFlavor)) row.flavors.set(normalizedFlavor, flavor);
        row.units += item.quantity;
      }
      unitCount += units;
      upcoming.push({ ...order, overdue, items, units });
    }
    upcoming.sort(globalThis.DoSimOrderSchedule.compare);

    const demand = Array.from(demandByPattern.values(), ({ flavors, units, historicalFlavor, recipeId = null, productionPatternId = null }) => {
      const requestedPattern = {
        receita_id: recipeId, padrao_id: productionPatternId === historico ? null : productionPatternId, sabor: historicalFlavor,
      };
      const matches = globalThis.DoSimProductionPatterns.matches;
      const matchingLots = productionPatternId ? (lots ?? []).filter(lote => matches(lote, requestedPattern)) : [];
      const { sellableCount, recipeCount, productionCount } = globalThis.DoSimProductionMetrics.summarize(matchingLots);
      // O Diário grava a quantidade de massas com duas casas decimais.
      const doughHundredths = Math.round(recipeCount * 100);
      const yieldPerDough = sellableCount > 0 ? (sellableCount * 100) / doughHundredths : null;
      const dough = yieldPerDough == null ? null : (units * doughHundredths) / sellableCount / 100;
      const suggestedDough = dough == null ? null : Math.ceil(dough);
      const flavor = [...flavors.values()].sort((a, b) => a.localeCompare(b, "pt-BR")).join(" / ");
      return { flavor, units, recipeId, productionPatternId, lotsCount: productionCount, yieldPerDough, dough, suggestedDough };
    });
    demand.sort((left, right) => right.units - left.units || left.flavor.localeCompare(right.flavor, "pt-BR"));

    return { orders: upcoming, demand, today, until, overdueCount, unitCount };
  }

  globalThis.DoSimPedidosTvModel = Object.freeze({ businessDay, plan, historico });
})();
