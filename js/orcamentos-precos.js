(() => {
  const individualThreshold = 30;
  const minimumCents = Object.freeze({ collective: 150, individual: 300, volume: 250 });

  function minimumPriceCents({ units, cookiesPerSale, packaging }) {
    if (!Number.isSafeInteger(units) || units < 1 || !Number.isSafeInteger(cookiesPerSale) || cookiesPerSale < 1) return null;
    if (packaging === "collective") return cookiesPerSale * minimumCents.collective;
    if (packaging === "individual") {
      const cookieCount = units * cookiesPerSale;
      return cookiesPerSale * (cookieCount >= individualThreshold ? minimumCents.volume : minimumCents.individual);
    }
    return null;
  }

  function suggestPriceCents(sale, baseCents = 0) {
    return Math.max(minimumPriceCents(sale) ?? 0, baseCents);
  }

  function offerAtThirty({ units, chosenUnitCents, nextUnitCents }) {
    if (!Number.isSafeInteger(units) || units < 25 || units >= individualThreshold) return null;
    if (!Number.isSafeInteger(chosenUnitCents) || chosenUnitCents < minimumCents.individual) return null;
    if (!Number.isSafeInteger(nextUnitCents) || nextUnitCents < minimumCents.volume) return null;
    const currentCents = units * chosenUnitCents;
    const proposedCents = individualThreshold * nextUnitCents;
    if (proposedCents > currentCents) return null;
    return { units: individualThreshold, currentCents, proposedCents, savingCents: currentCents - proposedCents };
  }

  globalThis.DoSimQuotePricing = Object.freeze({ individualThreshold, minimumCents, minimumPriceCents, suggestPriceCents, offerAtThirty });
})();
