(() => {
  const PAYMENT_METHODS = [
    "Pix",
    "Dinheiro",
    "Cartão de crédito",
    "Cartão de débito",
    "Transferência",
    "Outro",
  ];

  function formatMoney(cents) {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  }

  function formatInputMoney(cents) {
    return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
  }

  function parseMoney(value) {
    let normalized = String(value).trim().replace(/\s|R\$/gi, "");
    if (!/^[\d.,]+$/.test(normalized)) return Number.NaN;
    const lastComma = normalized.lastIndexOf(",");
    const lastDot = normalized.lastIndexOf(".");
    if (lastComma > lastDot) normalized = normalized.replace(/\./g, "").replace(",", ".");
    else if (lastDot > lastComma && lastComma >= 0) normalized = normalized.replace(/,/g, "");
    else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(normalized)) normalized = normalized.replace(/\./g, "");
    else if (lastComma >= 0) normalized = normalized.replace(",", ".");
    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN;
    const amount = Number(normalized);
    return Number.isFinite(amount) ? Math.round(amount * 100) : Number.NaN;
  }

  globalThis.DoSimValores = Object.freeze({ formatMoney, formatInputMoney, parseMoney, PAYMENT_METHODS });
})();
