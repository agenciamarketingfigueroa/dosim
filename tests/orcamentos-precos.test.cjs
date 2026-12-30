const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/orcamentos-precos.js");
const { minimumPriceCents, offerAtThirty, suggestPriceCents } = globalThis.DoSimQuotePricing;

const single = (units, packaging = "individual") => ({ units, cookiesPerSale: 1, packaging });

test("standard automatic floor changes at 30 individual biscuits", () => {
  for (const [units, totalCents] of [[1, 300], [20, 6000], [25, 7500], [29, 8700], [30, 7500], [31, 7750], [100, 25000]]) {
    assert.equal(units * suggestPriceCents(single(units)), totalCents);
  }
});

test("collective floor applies per biscuit and keeps higher fixed kit prices", () => {
  assert.equal(100 * suggestPriceCents(single(100, "collective")), 15000);
  const trio = { units: 10, cookiesPerSale: 3, packaging: "collective" };
  assert.equal(minimumPriceCents(trio), 450);
  assert.equal(suggestPriceCents(trio, 1200), 1200);
  assert.equal(suggestPriceCents({ ...trio, packaging: null, cookiesPerSale: null }, 2200), 2200);
});

test("a premium suggestion can remain above the standard floor", () => {
  assert.equal(suggestPriceCents(single(1), 450), 450);
  assert.equal(suggestPriceCents(single(30), 350), 350);
  assert.equal(suggestPriceCents(single(30), 230), 250);
});

test("offer compares actual products at both quantities without changing the quote", () => {
  assert.deepEqual(offerAtThirty({ units: 25, chosenUnitCents: 300, nextUnitCents: 250 }), {
    units: 30, currentCents: 7500, proposedCents: 7500, savingCents: 0,
  });
  assert.deepEqual(offerAtThirty({ units: 29, chosenUnitCents: 300, nextUnitCents: 250 }), {
    units: 30, currentCents: 8700, proposedCents: 7500, savingCents: 1200,
  });
  assert.equal(offerAtThirty({ units: 24, chosenUnitCents: 300, nextUnitCents: 250 }), null);
  assert.equal(offerAtThirty({ units: 29, chosenUnitCents: 350, nextUnitCents: 350 }), null);
  assert.equal(offerAtThirty({ units: 29, chosenUnitCents: 200, nextUnitCents: 250 }), null);
  assert.equal(offerAtThirty({ units: 29, chosenUnitCents: 300, nextUnitCents: Number.NaN }), null);
  assert.equal(offerAtThirty({ units: 30, chosenUnitCents: 300, nextUnitCents: 250 }), null);
});
