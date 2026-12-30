(() => {
  const STORAGE_KEY = "dosim_cash_v1";
  const BACKUP_APP = "dosim-caixa";
  const MAX_BACKUP_SIZE = 5 * 1024 * 1024;
  const CATEGORIES = {
    sale: ["Encomendas", "Pronta entrega", "Evento ou corporativo", "Frete cobrado", "Outras vendas"],
    expense: ["Ingredientes", "Embalagens", "Entrega ou frete", "Marketing", "Equipamentos", "Taxas", "Outras despesas"],
  };
  const { formatMoney, formatInputMoney, parseMoney, PAYMENT_METHODS } = DoSimValores;
  const PRESENTABLE_PRODUCTS = [
    "SimPles",
    "3x Sim",
    "Quarteto DoSim",
    "Quarteto DoSim Ninho com Nutella",
    "Chá das SIMco",
    "07 Padrinhos",
    "Encontro às 09",
    "Sim Completo 25",
    "Sim Completo 40",
    "Sim Completo 55",
    "Biscoito personalizado",
    "Outro presenteável",
  ];
  const WEIGHT_PRODUCTS = [
    "Tradicional",
    "Chocolate",
    "Canela",
    "Capuccino",
    "Ninho com Nutella",
    "Ovomaltine",
    "Queijo",
    "Queijo para Assar",
    "Misto",
    "Outro sabor",
  ];
  const PACKAGE_SIZES = ["200 g", "300 g", "500 g", "Outra"];
  const CHART_COLORS = ["#6f4e37", "#b98567", "#52745c", "#d2a85e", "#8c7188", "#67838a"];
  const BRASILIA_DAY = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  });

  document.addEventListener("DOMContentLoaded", async () => {
    const auth = globalThis.DoSimInternalAuth;
    if (!auth?.isAuthenticated()) {
      globalThis.location.replace("/area-interna");
      return;
    }

    const dashboard = document.querySelector("[data-cash-dashboard]");
    const form = document.querySelector("[data-cash-form]");
    const typeInputs = Array.from(document.querySelectorAll("[data-cash-type]"));
    const dateInput = document.querySelector("[data-cash-date]");
    const descriptionInput = document.querySelector("[data-cash-description]");
    const categorySelect = document.querySelector("[data-cash-category]");
    const paymentSelect = document.querySelector("[data-cash-payment]");
    const amountInput = document.querySelector("[data-cash-amount]");
    const notesInput = document.querySelector("[data-cash-notes]");
    const productFields = document.querySelector("[data-cash-product-fields]");
    const productKindInputs = Array.from(document.querySelectorAll("[data-cash-product-kind]"));
    const productSelect = document.querySelector("[data-cash-product]");
    const productLabel = document.querySelector("[data-cash-product-label]");
    const flavorField = document.querySelector("[data-cash-flavor-field]");
    const flavorInput = document.querySelector("[data-cash-flavor]");
    const flavorChart = document.querySelector("[data-cash-flavor-chart]");
    const flavorEmpty = document.querySelector("[data-cash-flavor-empty]");
    const quantityInput = document.querySelector("[data-cash-quantity]");
    const sizeField = document.querySelector("[data-cash-size-field]");
    const sizeSelect = document.querySelector("[data-cash-size]");
    const customSizeField = document.querySelector("[data-cash-custom-size-field]");
    const customSizeInput = document.querySelector("[data-cash-custom-size]");
    const formError = document.querySelector("[data-cash-form-error]");
    const formEyebrow = document.querySelector("[data-cash-form-eyebrow]");
    const formTitle = document.querySelector("[data-cash-form-title]");
    const submitButton = document.querySelector("[data-cash-submit]");
    const cancelEditButton = document.querySelector("[data-cash-cancel-edit]");
    const monthInput = document.querySelector("[data-cash-month]");
    const currentMonthButton = document.querySelector("[data-cash-current-month]");
    const allPeriodsButton = document.querySelector("[data-cash-all-periods]");
    const periodLabel = document.querySelector("[data-cash-period-label]");
    const salesTotal = document.querySelector("[data-cash-sales]");
    const salesCount = document.querySelector("[data-cash-sales-count]");
    const expensesTotal = document.querySelector("[data-cash-expenses]");
    const expensesCount = document.querySelector("[data-cash-expenses-count]");
    const balanceTotal = document.querySelector("[data-cash-balance]");
    const averageTotal = document.querySelector("[data-cash-average]");
    const list = document.querySelector("[data-cash-list]");
    const emptyMessage = document.querySelector("[data-cash-empty]");
    const searchInput = document.querySelector("[data-cash-search]");
    const typeFilter = document.querySelector("[data-cash-type-filter]");
    const exportButton = document.querySelector("[data-cash-export]");
    const importInput = document.querySelector("[data-cash-import]");
    const logoutButton = document.querySelector("[data-cash-logout]");
    const toast = document.querySelector("[data-cash-toast]");
    const tabButtons = Array.from(document.querySelectorAll("[data-cash-tab]"));
    const tabPanels = Array.from(document.querySelectorAll("[data-cash-tab-panel]"));
    const topProduct = document.querySelector("[data-cash-top-product]");
    const topProductDetail = document.querySelector("[data-cash-top-product-detail]");
    const unitsTotal = document.querySelector("[data-cash-units]");
    const unitsDetail = document.querySelector("[data-cash-units-detail]");
    const bestDay = document.querySelector("[data-cash-best-day]");
    const bestDayDetail = document.querySelector("[data-cash-best-day-detail]");
    const productChart = document.querySelector("[data-cash-product-chart]");
    const productEmpty = document.querySelector("[data-cash-product-empty]");
    const trendChart = document.querySelector("[data-cash-trend-chart]");
    const trendEmpty = document.querySelector("[data-cash-trend-empty]");
    const trendCaption = document.querySelector("[data-cash-trend-caption]");
    const paymentChart = document.querySelector("[data-cash-payment-chart]");
    const paymentEmpty = document.querySelector("[data-cash-payment-empty]");
    const paymentDonut = document.querySelector("[data-cash-payment-donut]");
    const paymentLegend = document.querySelector("[data-cash-payment-legend]");
    const paymentTotal = document.querySelector("[data-cash-payment-total]");

    if (
      !(dashboard instanceof HTMLElement) ||
      !(form instanceof HTMLFormElement) ||
      !(dateInput instanceof HTMLInputElement) ||
      !(descriptionInput instanceof HTMLInputElement) ||
      !(categorySelect instanceof HTMLSelectElement) ||
      !(paymentSelect instanceof HTMLSelectElement) ||
      !(amountInput instanceof HTMLInputElement) ||
      !(notesInput instanceof HTMLInputElement) ||
      !(productFields instanceof HTMLElement) ||
      !(productSelect instanceof HTMLSelectElement) ||
      !(flavorInput instanceof HTMLInputElement) ||
      !(quantityInput instanceof HTMLInputElement) ||
      !(sizeField instanceof HTMLElement) ||
      !(sizeSelect instanceof HTMLSelectElement) ||
      !(customSizeField instanceof HTMLElement) ||
      !(customSizeInput instanceof HTMLInputElement) ||
      !(monthInput instanceof HTMLInputElement) ||
      !(list instanceof HTMLElement)
    ) {
      return;
    }

    const receiptDialog = document.querySelector("[data-cash-payment-dialog]");
    const receiptForm = document.querySelector("[data-cash-receipt-form]");
    const receiptDate = document.querySelector("[data-cash-receipt-date]");
    const receiptMethod = document.querySelector("[data-cash-receipt-method]");
    const receiptMethodField = document.querySelector("[data-cash-receipt-method-field]");
    const receiptSummary = document.querySelector("[data-cash-receipt-summary]");
    const receiptTitle = document.querySelector("#receipt-title");
    const receiptSubmit = document.querySelector("[data-cash-receipt-submit]");
    receiptMethod.add(new Option("Selecione", ""));
    PAYMENT_METHODS.forEach(method => receiptMethod.add(new Option(method, method)));
    let receiving = null;

    const store = DoSimPainel("entries", STORAGE_KEY, normalizeState);
    let state;
    let editingEntry = null;
    let editingId = null;
    let selectedMonth = getLocalDateKey().slice(0, 7);
    let toastTimer = null;
    const flavorOptions = document.querySelector("#cash-flavors");
    WEIGHT_PRODUCTS.filter(name => name !== "Outro sabor").forEach(name => flavorOptions.append(new Option(name)));

    const getSelectedType = () => {
      const selected = typeInputs.find((input) => input instanceof HTMLInputElement && input.checked);
      return selected instanceof HTMLInputElement && selected.value === "expense" ? "expense" : "sale";
    };

    const setSelectedType = (type) => {
      typeInputs.forEach((input) => {
        if (input instanceof HTMLInputElement) input.checked = input.value === type;
      });
    };

    const updateCategories = (preferredCategory = "") => {
      const type = getSelectedType();
      categorySelect.innerHTML = CATEGORIES[type]
        .map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`)
        .join("");
      categorySelect.value = CATEGORIES[type].includes(preferredCategory) ? preferredCategory : CATEGORIES[type][0];
    };

    const getSelectedProductKind = () => {
      const selected = productKindInputs.find(
        (input) => input instanceof HTMLInputElement && input.checked
      );
      return selected instanceof HTMLInputElement && selected.value === "weight" ? "weight" : "presentable";
    };

    const setSelectedProductKind = (kind) => {
      productKindInputs.forEach((input) => {
        if (input instanceof HTMLInputElement) input.checked = input.value === kind;
      });
    };

    const updateCustomSizeField = () => {
      const shouldShow =
        getSelectedType() === "sale" && getSelectedProductKind() === "weight" && sizeSelect.value === "Outra";
      customSizeField.hidden = !shouldShow;
      customSizeInput.disabled = !shouldShow;
      customSizeInput.required = shouldShow;
      if (!shouldShow) customSizeInput.value = "";
    };

    const updateFlavorField = () => {
      const show = getSelectedType() === "sale" && (getSelectedProductKind() === "presentable" || productSelect.value === "Outro sabor");
      flavorField.hidden = !show;
      flavorInput.disabled = !show;
      flavorInput.required = show;
      if (!show) flavorInput.value = "";
    };

    const updateProductOptions = (preferredProduct = "") => {
      const kind = getSelectedProductKind();
      const products = kind === "weight" ? WEIGHT_PRODUCTS : PRESENTABLE_PRODUCTS;
      const placeholder = kind === "weight" ? "Selecione o sabor" : "Selecione o presenteável";
      productSelect.innerHTML = [
        `<option value="">${placeholder}</option>`,
        ...products.map((product) => `<option value="${escapeHtml(product)}">${escapeHtml(product)}</option>`),
      ].join("");
      productSelect.value = products.includes(preferredProduct) ? preferredProduct : "";
      if (productLabel instanceof HTMLElement) productLabel.textContent = kind === "weight" ? "Sabor" : "Presenteável";
      productFields.classList.toggle("is-weight", kind === "weight");
      sizeField.hidden = kind !== "weight";
      sizeSelect.disabled = kind !== "weight";
      sizeSelect.required = kind === "weight";
      updateFlavorField();
      updateCustomSizeField();
    };

    const updateProductFields = (
      preferredProduct = "",
      preferredQuantity = 1,
      preferredKind = "presentable",
      preferredSize = ""
    ) => {
      const isSale = getSelectedType() === "sale";
      productFields.hidden = !isSale;
      productSelect.disabled = !isSale;
      quantityInput.disabled = !isSale;
      productSelect.required = isSale;
      quantityInput.required = isSale;
      if (isSale) {
        setSelectedProductKind(preferredKind === "weight" ? "weight" : "presentable");
        productKindInputs.forEach((input) => {
          if (input instanceof HTMLInputElement) input.disabled = false;
        });
        updateProductOptions(preferredProduct);
        const customSizeMatch = /^([1-9]\d{0,5}) g$/.exec(preferredSize);
        if (preferredKind === "weight" && PACKAGE_SIZES.includes(preferredSize)) {
          sizeSelect.value = preferredSize;
        } else if (preferredKind === "weight" && customSizeMatch) {
          sizeSelect.value = "Outra";
          customSizeInput.value = customSizeMatch[1];
        } else {
          sizeSelect.value = "";
        }
        updateCustomSizeField();
        quantityInput.value = String(Math.max(1, Number.parseInt(preferredQuantity, 10) || 1));
      } else {
        productKindInputs.forEach((input) => {
          if (input instanceof HTMLInputElement) input.disabled = true;
        });
        productSelect.value = "";
        sizeSelect.value = "";
        sizeSelect.disabled = true;
        sizeSelect.required = false;
        updateFlavorField();
        updateCustomSizeField();
        quantityInput.value = "1";
      }
    };

    const showToast = (message) => {
      if (!(toast instanceof HTMLElement)) return;
      globalThis.clearTimeout(toastTimer);
      toast.textContent = message;
      toast.hidden = false;
      toastTimer = globalThis.setTimeout(() => {
        toast.hidden = true;
      }, 2800);
    };

    const setFormError = (message = "") => {
      if (formError instanceof HTMLElement) formError.textContent = message;
    };

    const resetForm = () => {
      editingId = null;
      editingEntry = null;
      form.reset();
      setSelectedType("sale");
      updateCategories();
      updateProductFields();
      dateInput.value = getLocalDateKey();
      setFormError();
      if (formEyebrow instanceof HTMLElement) formEyebrow.textContent = "Novo lançamento";
      if (formTitle instanceof HTMLElement) formTitle.textContent = "Registrar movimentação";
      if (submitButton instanceof HTMLButtonElement) submitButton.textContent = "Salvar lançamento";
      if (cancelEditButton instanceof HTMLButtonElement) cancelEditButton.hidden = true;
    };

    const getPeriodEntries = () =>
      state.entries.filter((entry) => !selectedMonth || entry.date.startsWith(`${selectedMonth}-`));

    const updatePeriodControls = () => {
      monthInput.value = selectedMonth;
      if (!(periodLabel instanceof HTMLElement)) return;
      if (!selectedMonth) {
        periodLabel.textContent = "Todo o período";
        return;
      }
      const [year, month] = selectedMonth.split("-").map(Number);
      periodLabel.textContent = capitalize(
        new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1))
      );
    };

    const renderStats = () => {
      const entries = getPeriodEntries();
      const sales = entries.filter((entry) => entry.type === "sale");
      const expenses = entries.filter((entry) => entry.type === "expense");
      const salesCents = sales.reduce((total, entry) => total + entry.amountCents, 0);
      const expensesCents = expenses.reduce((total, entry) => total + entry.amountCents, 0);
      const balanceCents = salesCents - expensesCents;

      if (salesTotal instanceof HTMLElement) salesTotal.textContent = formatMoney(salesCents);
      if (salesCount instanceof HTMLElement) salesCount.textContent = pluralize(sales.length, "venda", "vendas");
      if (expensesTotal instanceof HTMLElement) expensesTotal.textContent = formatMoney(expensesCents);
      if (expensesCount instanceof HTMLElement) {
        expensesCount.textContent = pluralize(expenses.length, "lançamento", "lançamentos");
      }
      if (balanceTotal instanceof HTMLElement) {
        balanceTotal.textContent = formatMoney(balanceCents);
        balanceTotal.closest("article")?.classList.toggle("is-negative", balanceCents < 0);
      }
      if (averageTotal instanceof HTMLElement) {
        averageTotal.textContent = formatMoney(sales.length ? Math.round(salesCents / sales.length) : 0);
      }
    };

    const orderDetails = (order) => [
      order.items.map(item => `${item.quantity}× ${item.flavor}`).join(", "),
      order.packaging,
      order.packagingDetails,
      "Entrega " + formatDate(order.deliveryDate),
    ].filter(Boolean).join(" · ");

    const getVisibleEntries = () => {
      const query = searchInput instanceof HTMLInputElement ? normalizeSearch(searchInput.value) : "";
      const filter = typeFilter instanceof HTMLSelectElement ? typeFilter.value : "all";
      return getPeriodEntries()
        .filter((entry) => filter === "all" || entry.type === filter)
        .filter((entry) => {
          if (!query) return true;
          return normalizeSearch(
            `${entry.description} ${entry.category} ${entry.paymentMethod} ${entry.product} ${entry.flavor || ""} ${entry.notes} ${entry.order ? orderDetails(entry.order) : ""}`
          ).includes(query);
        })
        .sort((left, right) => right.date.localeCompare(left.date) || right.createdAt.localeCompare(left.createdAt));
    };

    const renderEntries = () => {
      const entries = getVisibleEntries();
      if (emptyMessage instanceof HTMLElement) emptyMessage.hidden = entries.length > 0;
      list.innerHTML = entries
        .map(
          (entry) => `
            <article class="cash-entry ${entry.type === "expense" ? "is-expense" : "is-sale"}">
              <div class="cash-entry-main">
                <div class="cash-entry-meta">
                  <time datetime="${escapeHtml(entry.date)}">${escapeHtml(formatDate(entry.date))}</time>
                  <span>${escapeHtml(entry.category)}</span>
                  <span>${entry.type === "receivable" ? "A receber" : escapeHtml(entry.paymentMethod)}</span>
                  ${
                    entry.type === "sale" && entry.product
                      ? `<span>${escapeHtml(getProductKindLabel(entry.productKind))}: ${entry.quantity}× ${[entry.product, entry.flavor, entry.packageSize].filter(Boolean).map(escapeHtml).join(" · ")}</span>`
                      : ""
                  }
                </div>
                <h3>${escapeHtml(entry.description)}</h3>
                ${entry.order ? `<p class="cash-entry-note">${escapeHtml(orderDetails(entry.order))}</p>` : ""}
                ${entry.notes ? `<p class="cash-entry-note">${escapeHtml(entry.notes)}</p>` : ""}
              </div>
              <strong class="cash-entry-value">${entry.type === "expense" ? "−" : entry.type === "sale" ? "+" : ""} ${formatMoney(entry.amountCents)}</strong>
              <div class="cash-entry-actions">
                ${entry.type === "sale" ? `<button class="order-action" type="button" data-cash-correct-date="${escapeHtml(entry.id)}">Corrigir data de recebimento</button>` : ""}
                ${entry.order ? `<a class="order-action" href="/pedidos/?pedido=${encodeURIComponent(entry.order.id)}">Abrir pedido</a>
                <button class="order-action" type="button" data-cash-receipt="${escapeHtml(entry.id)}">${entry.type === "receivable" ? "Confirmar pagamento" : "Desfazer recebimento"}</button>` : `
                <button class="order-action" type="button" data-cash-edit="${escapeHtml(entry.id)}">Editar</button>
                <button class="order-action is-danger" type="button" data-cash-delete="${escapeHtml(entry.id)}">Excluir</button>`}
              </div>
            </article>
          `
        )
        .join("");
    };

    const getProductSummary = (sales) => {
      const products = new Map();
      function add(kind, name, quantity, revenueCents) {
        const key = JSON.stringify([kind, name]);
        const current = products.get(key) || { kind, name, quantity: 0, revenueCents: 0 };
        current.quantity += quantity;
        current.revenueCents += revenueCents;
        products.set(key, current);
      }
      sales.forEach(entry => {
        if (entry.order) {
          entry.order.items.forEach(item => add("order", item.flavor, item.quantity, 0));
        } else if (entry.product && entry.quantity > 0) {
          const name = entry.productKind === "weight" && entry.packageSize
            ? `${entry.product} · ${entry.packageSize}` : entry.product;
          add(entry.productKind, name, entry.quantity, entry.amountCents);
        }
      });
      return Array.from(products.values()).sort(
        (left, right) => right.quantity - left.quantity || right.revenueCents - left.revenueCents
      );
    };

    const renderInsights = (sales, products) => {
      const totalUnits = products.reduce((total, product) => total + product.quantity, 0);
      const leadingProduct = products[0];
      const dailySales = new Map();
      sales.forEach((entry) => dailySales.set(entry.date, (dailySales.get(entry.date) || 0) + entry.amountCents));
      const leadingDay = Array.from(dailySales.entries()).sort(
        ([leftDate, leftValue], [rightDate, rightValue]) => rightValue - leftValue || leftDate.localeCompare(rightDate)
      )[0];

      if (topProduct instanceof HTMLElement) topProduct.textContent = leadingProduct?.name || "—";
      if (topProductDetail instanceof HTMLElement) {
        topProductDetail.textContent = leadingProduct
          ? `${pluralize(leadingProduct.quantity, "item", "itens")} · ${getProductKindLabel(leadingProduct.kind)}`
          : "Nenhum item registrado";
      }
      if (unitsTotal instanceof HTMLElement) unitsTotal.textContent = String(totalUnits);
      if (unitsDetail instanceof HTMLElement) {
        unitsDetail.textContent = pluralize(products.length, "tipo de produto", "tipos de produto");
      }
      if (bestDay instanceof HTMLElement) bestDay.textContent = leadingDay ? formatShortDate(leadingDay[0]) : "—";
      if (bestDayDetail instanceof HTMLElement) {
        bestDayDetail.textContent = leadingDay ? `${formatMoney(leadingDay[1])} em vendas` : "Nenhuma venda registrada";
      }
    };

    const renderRanking = (products, chart, empty, detail) => {
      if (!(chart instanceof HTMLElement) || !(empty instanceof HTMLElement)) return;
      empty.hidden = products.length > 0;
      chart.hidden = products.length === 0;
      if (!products.length) {
        chart.innerHTML = "";
        return;
      }
      const maximum = products[0].quantity;
      chart.innerHTML = products
        .map(
          (product, index) => `
            <div class="cash-bar-row">
              <div class="cash-bar-label">
                <span><i style="background:${CHART_COLORS[index % CHART_COLORS.length]}"></i>${escapeHtml(product.name)}</span>
                <strong>${pluralize(product.quantity, "item", "itens")}</strong>
              </div>
              <div class="cash-bar-track" aria-hidden="true">
                <span style="width:${Math.max(4, (product.quantity / maximum) * 100)}%; background:${CHART_COLORS[index % CHART_COLORS.length]}"></span>
              </div>
              ${detail ? `<small>${escapeHtml(detail(product))}</small>` : ""}
            </div>
          `
        )
        .join("");
    };

    const getTrendSeries = (sales) => {
      const totals = new Map();
      sales.forEach((entry) => {
        const key = selectedMonth ? entry.date : entry.date.slice(0, 7);
        totals.set(key, (totals.get(key) || 0) + entry.amountCents);
      });
      if (!totals.size) return [];
      if (!selectedMonth) {
        return Array.from(totals.entries())
          .sort(([left], [right]) => left.localeCompare(right))
          .slice(-12)
          .map(([key, value]) => ({ key, label: formatMonthLabel(key), value }));
      }

      const [year, month] = selectedMonth.split("-").map(Number);
      const today = getLocalDateKey();
      const isCurrentMonth = today.startsWith(`${selectedMonth}-`);
      const lastDay = isCurrentMonth ? Number(today.slice(8, 10)) : new Date(year, month, 0).getDate();
      return Array.from({ length: lastDay }, (_, index) => {
        const day = index + 1;
        const key = `${selectedMonth}-${String(day).padStart(2, "0")}`;
        return { key, label: `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`, value: totals.get(key) || 0 };
      });
    };

    const renderTrendChart = (sales) => {
      if (!(trendChart instanceof HTMLElement) || !(trendEmpty instanceof HTMLElement)) return;
      const series = getTrendSeries(sales);
      const hasSales = series.some((point) => point.value > 0);
      trendEmpty.hidden = hasSales;
      trendChart.hidden = !hasSales;
      if (trendCaption instanceof HTMLElement) trendCaption.textContent = selectedMonth ? "por dia" : "últimos 12 meses";
      if (!hasSales) {
        trendChart.innerHTML = "";
        return;
      }

      const width = 720;
      const height = 250;
      const padding = { top: 18, right: 18, bottom: 42, left: 58 };
      const plotWidth = width - padding.left - padding.right;
      const plotHeight = height - padding.top - padding.bottom;
      const maximum = Math.max(...series.map((point) => point.value), 1);
      const coordinates = series.map((point, index) => ({
        ...point,
        x: series.length === 1 ? padding.left + plotWidth / 2 : padding.left + (index / (series.length - 1)) * plotWidth,
        y: padding.top + (1 - point.value / maximum) * plotHeight,
      }));
      const linePath = coordinates.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
      const lastCoordinate = coordinates[coordinates.length - 1];
      const areaPath = `${linePath} L${lastCoordinate.x.toFixed(1)},${padding.top + plotHeight} L${coordinates[0].x.toFixed(1)},${padding.top + plotHeight} Z`;
      const labelStep = Math.max(1, Math.ceil(series.length / 6));
      const xLabels = coordinates
        .map((point, index) =>
          index % labelStep === 0 || index === coordinates.length - 1
            ? `<text x="${point.x.toFixed(1)}" y="${height - 12}" text-anchor="middle">${escapeHtml(point.label)}</text>`
            : ""
        )
        .join("");
      const circles = coordinates
        .filter((point) => point.value > 0)
        .map(
          (point) =>
            `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="4"><title>${escapeHtml(point.label)}: ${formatMoney(point.value)}</title></circle>`
        )
        .join("");
      const grid = [0, 0.5, 1]
        .map((ratio) => {
          const y = padding.top + ratio * plotHeight;
          const value = maximum * (1 - ratio);
          return `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" /><text x="${padding.left - 8}" y="${y + 4}" text-anchor="end">${escapeHtml(formatCompactMoney(value))}</text>`;
        })
        .join("");
      trendChart.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolução do valor vendido no período">
          <title>Evolução do valor vendido no período</title>
          <g class="cash-chart-grid">${grid}</g>
          <path class="cash-chart-area" d="${areaPath}"></path>
          <path class="cash-chart-line" d="${linePath}"></path>
          <g class="cash-chart-points">${circles}</g>
          <g class="cash-chart-labels">${xLabels}</g>
        </svg>
      `;
    };

    const renderPaymentChart = (sales) => {
      if (
        !(paymentChart instanceof HTMLElement) ||
        !(paymentEmpty instanceof HTMLElement) ||
        !(paymentDonut instanceof HTMLElement) ||
        !(paymentLegend instanceof HTMLElement)
      ) {
        return;
      }
      const totals = new Map();
      sales.forEach((entry) => totals.set(entry.paymentMethod, (totals.get(entry.paymentMethod) || 0) + entry.amountCents));
      const payments = Array.from(totals.entries()).sort(([, left], [, right]) => right - left);
      const total = payments.reduce((sum, [, value]) => sum + value, 0);
      paymentEmpty.hidden = payments.length > 0;
      paymentChart.hidden = payments.length === 0;
      if (!payments.length) {
        paymentLegend.innerHTML = "";
        return;
      }

      let cursor = 0;
      const segments = payments.map(([, value], index) => {
        const start = cursor;
        cursor += (value / total) * 360;
        return `${CHART_COLORS[index % CHART_COLORS.length]} ${start.toFixed(2)}deg ${cursor.toFixed(2)}deg`;
      });
      paymentDonut.style.background = `conic-gradient(${segments.join(",")})`;
      if (paymentTotal instanceof HTMLElement) paymentTotal.textContent = formatCompactMoney(total);
      paymentLegend.innerHTML = payments
        .map(
          ([method, value], index) => `
            <div>
              <i style="background:${CHART_COLORS[index % CHART_COLORS.length]}"></i>
              <span>${escapeHtml(method)}</span>
              <strong>${formatMoney(value)}</strong>
              <small>${Math.round((value / total) * 100)}%</small>
            </div>
          `
        )
        .join("");
    };

    const renderAnalytics = () => {
      const sales = getPeriodEntries().filter((entry) => entry.type === "sale");
      const products = getProductSummary(sales);
      renderInsights(sales, products);
      renderRanking(products, productChart, productEmpty, product =>
        getProductKindLabel(product.kind) + " · " + (product.kind === "order" ? "por sabor" : formatMoney(product.revenueCents) + " em vendas")
      );
      renderRanking(getFlavorSummary(sales), flavorChart, flavorEmpty);
      renderTrendChart(sales);
      renderPaymentChart(sales);
    };

    const renderAll = () => {
      updatePeriodControls();
      renderStats();
      renderEntries();
      renderAnalytics();
    };

    const startEditing = (id) => {
      const entry = state.entries.find((item) => item.id === id);
      if (!entry) return;
      editingId = id;
      editingEntry = entry;
      setSelectedType(entry.type);
      updateCategories(entry.category);
      updateProductFields(entry.product, entry.quantity, entry.productKind, entry.packageSize);
      flavorInput.value = entry.flavor || "";
      dateInput.value = entry.date;
      descriptionInput.value = entry.description;
      paymentSelect.value = entry.paymentMethod;
      amountInput.value = formatInputMoney(entry.amountCents);
      notesInput.value = entry.notes;
      setFormError();
      if (formEyebrow instanceof HTMLElement) formEyebrow.textContent = "Atualização";
      if (formTitle instanceof HTMLElement) formTitle.textContent = "Editar lançamento";
      if (submitButton instanceof HTMLButtonElement) submitButton.textContent = "Salvar alterações";
      if (cancelEditButton instanceof HTMLButtonElement) cancelEditButton.hidden = false;
      globalThis.scrollTo({ top: 0, behavior: "smooth" });
      descriptionInput.focus();
    };

    const saveEntry = async (event) => {
      event.preventDefault();
      const type = getSelectedType();
      const description = descriptionInput.value.trim();
      const amountCents = parseMoney(amountInput.value);
      const productKind = type === "sale" ? getSelectedProductKind() : "";
      const product = type === "sale" ? productSelect.value : "";
      const flavor = flavorInput.disabled ? "" : flavorInput.value.trim();
      const customSize = Number.parseInt(customSizeInput.value, 10);
      const packageSize =
        type === "sale" && productKind === "weight"
          ? sizeSelect.value === "Outra"
            ? `${customSize} g`
            : sizeSelect.value
          : "";
      const quantity = type === "sale" ? Number.parseInt(quantityInput.value, 10) : 0;
      const availableProducts = productKind === "weight" ? WEIGHT_PRODUCTS : PRESENTABLE_PRODUCTS;
      if (
        !isValidDate(dateInput.value) ||
        !description ||
        !Number.isSafeInteger(amountCents) ||
        amountCents <= 0 ||
        (type === "sale" &&
          (!availableProducts.includes(product) ||
            (!flavorInput.disabled && !flavor) ||
            (productKind === "weight" && !isValidPackageSize(packageSize)) ||
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 99999))
      ) {
        setFormError(
          type === "sale"
            ? "Preencha a data, a descrição, o produto, o sabor, a gramatura quando necessária, a quantidade e o valor."
            : "Preencha a data, a descrição e um valor maior que zero."
        );
        return;
      }

      const now = new Date().toISOString();
      const entry = {
        id: editingEntry?.id ?? crypto.randomUUID(), createdAt: editingEntry?.createdAt ?? now,
        ...(flavor ? { flavor } : {}),
        type, date: dateInput.value, description, category: categorySelect.value,
        paymentMethod: paymentSelect.value, amountCents, productKind, product,
        packageSize, quantity, notes: notesInput.value.trim(), updatedAt: now,
      };
      const successMessage = editingEntry ? "Lançamento atualizado." : (type === "sale" ? "Venda registrada." : "Saída registrada.");
      const next = await store.save(editingEntry, entry);
      if (!next) return;
      state = next;
      resetForm();
      renderAll();
      showToast(successMessage);
    };

    const exportSession = () => {
      const backup = {
        app: BACKUP_APP,
        version: 3,
        exportedAt: new Date().toISOString(),
        data: state,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dosim-caixa-${getLocalDateKey()}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast("Sessão do caixa exportada.");
    };

    const importSession = async () => {
      if (!(importInput instanceof HTMLInputElement) || !importInput.files?.[0]) return;
      const file = importInput.files[0];
      try {
        if (file.size > MAX_BACKUP_SIZE) throw new Error("Arquivo muito grande");
        const parsed = JSON.parse(await file.text());
        if (parsed?.app !== BACKUP_APP || ![1, 2, 3].includes(parsed?.version)) {
          throw new Error("Backup incompatível");
        }
        const imported = normalizeState(parsed.data);
        const next = await store.importBackup(imported);
        if (!next) return;
        state = next;
        resetForm();
        renderAll();
        showToast("Sessão importada com sucesso.");
      } catch {
        globalThis.alert("O arquivo selecionado não é uma sessão válida do caixa DoSim.");
      } finally {
        importInput.value = "";
      }
    };

    const activateTab = (name, shouldFocus = false) => {
      tabButtons.forEach((button) => {
        if (!(button instanceof HTMLButtonElement)) return;
        const isActive = button.dataset.cashTab === name;
        button.setAttribute("aria-selected", String(isActive));
        button.tabIndex = isActive ? 0 : -1;
        if (isActive && shouldFocus) button.focus();
      });
      tabPanels.forEach((panel) => {
        if (panel instanceof HTMLElement) panel.hidden = panel.dataset.cashTabPanel !== name;
      });
    };

    typeInputs.forEach((input) => {
      input.addEventListener("change", () => {
        updateCategories();
        updateProductFields();
        setFormError();
      });
    });
    productKindInputs.forEach((input) => {
      input.addEventListener("change", () => {
        flavorInput.value = "";
        updateProductOptions();
        sizeSelect.value = "";
        setFormError();
      });
    });
    productSelect.addEventListener("change", updateFlavorField);
    sizeSelect.addEventListener("change", () => {
      updateCustomSizeField();
      if (!customSizeField.hidden) customSizeInput.focus();
      setFormError();
    });
    tabButtons.forEach((button, index) => {
      if (!(button instanceof HTMLButtonElement)) return;
      button.addEventListener("click", () => activateTab(button.dataset.cashTab || "records"));
      button.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        let nextIndex = index;
        if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabButtons.length - 1;
        else nextIndex = (index + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
        const nextButton = tabButtons[nextIndex];
        if (nextButton instanceof HTMLButtonElement) activateTab(nextButton.dataset.cashTab || "records", true);
      });
    });
    form.addEventListener("submit", saveEntry);
    form.addEventListener("input", () => setFormError());
    amountInput.addEventListener("blur", () => {
      const amountCents = parseMoney(amountInput.value);
      if (Number.isSafeInteger(amountCents) && amountCents > 0) amountInput.value = formatInputMoney(amountCents);
    });
    monthInput.addEventListener("change", () => {
      selectedMonth = /^\d{4}-\d{2}$/.test(monthInput.value) ? monthInput.value : "";
      renderAll();
    });
    currentMonthButton?.addEventListener("click", () => {
      selectedMonth = getLocalDateKey().slice(0, 7);
      renderAll();
    });
    allPeriodsButton?.addEventListener("click", () => {
      selectedMonth = "";
      renderAll();
    });
    searchInput?.addEventListener("input", renderEntries);
    typeFilter?.addEventListener("change", renderEntries);
    cancelEditButton?.addEventListener("click", resetForm);
    exportButton?.addEventListener("click", exportSession);
    importInput?.addEventListener("change", importSession);

    const recordPayment = async (entry, payment) => {
      const next = await store.pagamento(entry, payment);
      if (!next) return;
      state = next;
      if (selectedMonth) selectedMonth = (payment?.date || entry.order.deliveryDate).slice(0, 7);
      if (typeFilter.value !== "all") typeFilter.value = payment ? "sale" : "receivable";
      renderAll();
      showToast(payment ? "Pagamento confirmado no saldo." : "Pedido voltou para A receber.");
    };

    const openReceipt = entry => {
      const correction = entry.type === "sale";
      receiving = entry;
      receiptForm.reset();
      receiptDate.value = correction ? entry.date : getLocalDateKey();
      receiptMethodField.hidden = receiptMethod.disabled = correction;
      receiptTitle.textContent = correction ? "Corrigir data de recebimento" : "Confirmar pagamento";
      receiptSubmit.textContent = correction ? "Salvar data" : "Confirmar pagamento";
      receiptSummary.textContent = [entry.description, formatMoney(entry.amountCents), correction && entry.paymentMethod].filter(Boolean).join(" · ");
      receiptDialog.showModal();
    };

    receiptDialog.querySelector("[data-cash-receipt-cancel]").onclick = () => receiptDialog.close();
    receiptDialog.addEventListener("close", () => { receiving = null; });
    receiptForm.addEventListener("submit", async event => {
      event.preventDefault();
      const date = receiptDate.value;
      const method = receiptMethod.value;
      if (!receiving || !isValidDate(date)) return;
      const entry = receiving;
      if (entry.type !== "sale" && !PAYMENT_METHODS.includes(method)) return;
      receiptDialog.close();
      if (entry.type !== "sale") {
        await recordPayment(entry, { date, method });
        return;
      }
      if (date === entry.date) return;
      const next = await store.corrigirDataRecebimento(entry, date);
      if (!next) return;
      state = next;
      if (selectedMonth) selectedMonth = date.slice(0, 7);
      if (editingId === entry.id) {
        editingEntry = state.entries.find(item => item.id === entry.id);
        dateInput.value = date;
      }
      renderAll();
      showToast("Data de recebimento corrigida.");
    });

    list.addEventListener("click", async (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const dateButton = target.closest("[data-cash-correct-date]");
      if (dateButton) {
        const entry = state.entries.find(item => item.id === dateButton.dataset.cashCorrectDate);
        if (entry?.type === "sale") openReceipt(entry);
        return;
      }
      const receiptButton = target.closest("[data-cash-receipt]");
      if (receiptButton) {
        const entry = state.entries.find(item => item.id === receiptButton.dataset.cashReceipt);
        if (!entry?.order) return;
        if (entry.type === "sale") {
          if (confirm(`Retirar ${formatMoney(entry.amountCents)} do saldo e devolver ${entry.description} para A receber?`)) {
            await recordPayment(entry, null);
          }
          return;
        }
        openReceipt(entry);
        return;
      }
      const editButton = target.closest("[data-cash-edit]");
      const deleteButton = target.closest("[data-cash-delete]");
      if (editButton instanceof HTMLElement) {
        startEditing(editButton.getAttribute("data-cash-edit") || "");
        return;
      }
      if (!(deleteButton instanceof HTMLElement)) return;
      const id = deleteButton.getAttribute("data-cash-delete") || "";
      const entry = state.entries.find((item) => item.id === id);
      if (!entry || !globalThis.confirm(`Excluir o lançamento “${entry.description}”?`)) return;
      const next = await store.save(entry, null);
      if (!next) return;
      state = next;
      if (editingId === id) resetForm();
      renderAll();
      showToast("Lançamento excluído.");
    });

    logoutButton?.addEventListener("click", () => {
      auth.logout();
      globalThis.location.replace("/area-interna");
    });

    state = await store.open(next => { state = next; resetForm(); renderAll(); });
    if (!state) return;
    const requestedOrder = new URLSearchParams(location.search).get("pedido");
    const linked = requestedOrder && state.entries.find(entry => entry.order?.id === requestedOrder);
    if (linked) {
      selectedMonth = linked.date.slice(0, 7);
      searchInput.value = linked.description;
    }
    resetForm();
    renderAll();
    dashboard.hidden = false;
    if (linked) list.scrollIntoView({ block: "center" });
  });

  function getLocalDateKey() {
    return BRASILIA_DAY.format(new Date());
  }

  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(year, month - 1, day);
    return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
  }

  function formatDate(value) {
    if (!isValidDate(value)) return value;
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(
      new Date(year, month - 1, day)
    );
  }

  function formatShortDate(value) {
    if (!isValidDate(value)) return value;
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(
      new Date(year, month - 1, day)
    );
  }

  function formatMonthLabel(value) {
    if (!/^\d{4}-\d{2}$/.test(value)) return value;
    const [year, month] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" }).format(
      new Date(year, month - 1, 1)
    );
  }

  function formatCompactMoney(cents) {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(cents / 100);
  }

  function normalizeSearch(value) {
    return String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR")
      .trim();
  }

  function getFlavorSummary(sales) {
    const flavors = new Map();
    function add(flavor, quantity) {
      if (!flavor) return;
      let name = flavor.trim();
      let key = normalizeSearch(name);
      if (!key || key === "outro sabor") return;
      if (key === "cappuccino") key = "capuccino";
      if (["queijo congelado", "queijo (faca voce mesmo)"].includes(key)) key = "queijo para assar";
      name = WEIGHT_PRODUCTS.find(product => normalizeSearch(product) === key) || name;
      const total = flavors.get(key) || { name, quantity: 0 };
      total.quantity += quantity;
      flavors.set(key, total);
    }
    for (const entry of sales) {
      if (entry.order) {
        entry.order.items.forEach(item => add(item.flavor, item.quantity));
      } else {
        add(entry.flavor || (entry.productKind === "weight" && entry.product), entry.quantity);
      }
    }
    return Array.from(flavors.values()).sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, "pt-BR"));
  }

  function capitalize(value) {
    return value ? `${value.charAt(0).toLocaleUpperCase("pt-BR")}${value.slice(1)}` : value;
  }

  function pluralize(count, singular, plural) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function getProductKindLabel(kind) {
    if (kind === "order") return "Encomenda";
    if (kind === "weight") return "Por gramatura";
    if (kind === "presentable") return "Presenteável";
    return "Produto";
  }

  function isValidPackageSize(value) {
    return PACKAGE_SIZES.includes(value) || /^[1-9]\d{0,5} g$/.test(value);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function normalizeState(value) {
    if (!value || typeof value !== "object" || ![1, 2, 3].includes(value.version) || !Array.isArray(value.entries)) {
      throw new Error("Estado inválido");
    }
    if (value.entries.length > 100000) throw new Error("Muitos lançamentos");
    const ids = new Set();
    const entries = value.entries.map((entry) => {
      let product = typeof entry?.product === "string" ? entry.product : "";
      const quantity = Number.isInteger(entry?.quantity) ? entry.quantity : 0;
      let productKind = ["presentable", "weight"].includes(entry?.productKind) ? entry.productKind : "";
      let packageSize = typeof entry?.packageSize === "string" ? entry.packageSize : "";

      if (!productKind && WEIGHT_PRODUCTS.includes(product)) productKind = "weight";
      if (!productKind && PRESENTABLE_PRODUCTS.includes(product)) productKind = "presentable";
      if (product === "Personalizado") {
        product = "Biscoito personalizado";
        productKind = "presentable";
      }
      if (product === "Outro") {
        product = "Outro sabor";
        productKind = "weight";
      }
      if (productKind === "presentable") packageSize = "";

      if (entry?.order !== undefined) {
        const order = entry.order;
        if (!["sale", "receivable"].includes(entry.type) || !order || typeof order.id !== "string" || !isValidDate(order.deliveryDate) ||
            typeof order.packaging !== "string" || typeof order.packagingDetails !== "string" ||
            !Array.isArray(order.items) || !order.items.length ||
            order.items.some(item => !item || typeof item.flavor !== "string" || !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
          throw new Error("Pedido vinculado inválido");
        }
      }
      const hasValidProduct =
        (!product && !productKind && quantity === 0) ||
        (productKind === "presentable" &&
          PRESENTABLE_PRODUCTS.includes(product) &&
          quantity >= 1 &&
          quantity <= 99999) ||
        (productKind === "weight" &&
          WEIGHT_PRODUCTS.includes(product) &&
          (!packageSize || isValidPackageSize(packageSize)) &&
          quantity >= 1 &&
          quantity <= 99999);
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !entry.id ||
        ids.has(entry.id) ||
        (!["sale", "expense"].includes(entry.type) && !(entry.type === "receivable" && entry.order)) ||
        !isValidDate(entry.date) ||
        typeof entry.description !== "string" ||
        !entry.description.trim() ||
        typeof entry.category !== "string" ||
        !CATEGORIES[entry.type === "receivable" ? "sale" : entry.type].includes(entry.category) ||
        typeof entry.paymentMethod !== "string" ||
        (entry.type === "receivable" ? entry.paymentMethod !== "" : !PAYMENT_METHODS.includes(entry.paymentMethod)) ||
        (entry.flavor !== undefined && (typeof entry.flavor !== "string" || !entry.flavor.trim() || entry.flavor.length > 80)) ||
        !Number.isSafeInteger(entry.amountCents) ||
        entry.amountCents <= 0 ||
        typeof entry.notes !== "string" ||
        (entry.type === "sale" && !hasValidProduct)
      ) {
        throw new Error("Lançamento inválido");
      }
      ids.add(entry.id);
      return {
        id: entry.id.slice(0, 100),
        ...(entry.order ? { order: entry.order } : {}),
        ...(entry.type === "sale" && !entry.order && entry.flavor ? { flavor: entry.flavor } : {}),
        type: entry.type,
        date: entry.date,
        description: entry.description.trim().slice(0, 100),
        category: entry.category,
        paymentMethod: entry.paymentMethod,
        amountCents: entry.amountCents,
        productKind: entry.type === "sale" ? productKind : "",
        product: entry.type === "sale" ? product : "",
        packageSize: entry.type === "sale" ? packageSize : "",
        quantity: entry.type === "sale" ? quantity : 0,
        notes: entry.notes.trim().slice(0, 160),
        createdAt: typeof entry.createdAt === "string" ? entry.createdAt.slice(0, 40) : "",
        updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt.slice(0, 40) : "",
      };
    });
    return { version: 3, entries };
  }

})();
