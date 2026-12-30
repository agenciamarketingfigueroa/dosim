(() => {
  const STORAGE_KEY = "dosim_orders_v1";
  const { formatMoney, formatInputMoney, parseMoney, PAYMENT_METHODS } = DoSimValores;
  const { isValidTime, compare: compareDelivery } = DoSimOrderSchedule;
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  const historico = "historico";
  const PACKAGING = ["Individual", "3x Sim", "Sem Embalagem", "Outro formato"];
  const FLAVORS = [
    "Tradicional",
    "Chocolate",
    "Canela",
    "Cappuccino",
    "Ninho com Nutella",
    "Ovomaltine",
    "Queijo",
    "Queijo para Assar",
  ];

  document.addEventListener("DOMContentLoaded", async () => {
    const auth = globalThis.DoSimInternalAuth;
    if (!auth?.isAuthenticated()) {
      globalThis.location.replace("/area-interna");
      return;
    }

    const dashboard = document.querySelector("[data-orders-dashboard]");
    const orderForm = document.querySelector("[data-orders-form]");
    const customerInput = document.querySelector("[data-orders-customer]");
    const clientSelect = document.querySelector("[data-client-select]");
    const custom = document.querySelector("[data-personalizado]");
    const moldSelect = document.querySelector("[data-mold-select]");
    const moldName = document.querySelector("[data-mold-name]");
    const ownMold = document.querySelector("[data-own-mold]");
    let clients = [];
    function renderClients() {
      const selected = clientSelect.value;
      clientSelect.replaceChildren(new Option("Cadastrar novo cliente", ""));
      clients.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      for (const c of clients) clientSelect.add(new Option(c.nome + (c.telefone ? " · " + c.telefone : ""), c.id));
      clientSelect.value = selected;
    }
    function updateMold() {
      const manual = custom.checked && !moldSelect.value;
      document.querySelector("[data-mold-fields]").hidden = !custom.checked;
      document.querySelector("[data-new-mold]").hidden = !manual;
      document.querySelector("[data-own-field]").hidden = !manual;
      moldName.required = manual;
      moldName.disabled = !manual;
    }
    function selectClient(mold = "", owned = false) {
      const cliente = clients.find(c => c.id === clientSelect.value);
      customerInput.readOnly = Boolean(cliente);
      if (cliente) customerInput.value = cliente.nome;
      moldSelect.replaceChildren(new Option("Informar outra forminha", ""));
      for (const nome of cliente?.moldes || []) moldSelect.add(new Option(nome, nome));
      moldSelect.value = cliente?.moldes.includes(mold) ? mold : "";
      moldName.value = moldSelect.value ? "" : mold;
      ownMold.checked = owned;
      updateMold();
    }
    clientSelect.onchange = () => { customerInput.value = ""; selectClient(); };
    custom.onchange = updateMold;
    moldSelect.onchange = updateMold;
    const deliveryDateInput = document.querySelector("[data-orders-delivery-date]");
    const deliveryTimeInput = document.querySelector("[data-orders-delivery-time]");
    const clearDeliveryTimeButton = document.querySelector("[data-orders-clear-delivery-time]");
    const occasionInput = document.querySelector("[data-orders-occasion]");
    const amountInput = document.querySelector("[data-orders-amount]");
    const packaging = document.querySelector("[data-orders-packaging]");
    const details = document.querySelector("[data-orders-packaging-details]");
    const detailsField = document.querySelector("[data-packaging-details]");
    const flavorsContainer = document.querySelector("[data-orders-flavors]");
    const productionStatus = document.querySelector("[data-orders-production-status]");
    const formError = document.querySelector("[data-orders-form-error]");
    const formTitle = document.querySelector("[data-orders-form-title]");
    const formEyebrow = document.querySelector("[data-orders-form-eyebrow]");
    const numberPreview = document.querySelector("[data-orders-number-preview]");
    const submitButton = document.querySelector("[data-orders-submit]");
    const cancelEditButton = document.querySelector("[data-orders-cancel-edit]");
    const list = document.querySelector("[data-orders-list]");
    const emptyMessage = document.querySelector("[data-orders-empty]");
    const filterSelect = document.querySelector("[data-orders-filter]");
    const openCount = document.querySelector("[data-orders-open-count]");
    const todayCount = document.querySelector("[data-orders-today-count]");
    const nextDate = document.querySelector("[data-orders-next-date]");
    const exportButton = document.querySelector("[data-orders-export]");
    const importInput = document.querySelector("[data-orders-import]");
    const logoutButton = document.querySelector("[data-orders-logout]");
    const toast = document.querySelector("[data-orders-toast]");

    if (
      !auth ||
      !(dashboard instanceof HTMLElement) ||
      !(orderForm instanceof HTMLFormElement) ||
      !(customerInput instanceof HTMLInputElement) ||
      !(deliveryDateInput instanceof HTMLInputElement) ||
      !(deliveryTimeInput instanceof HTMLInputElement) ||
      !(clearDeliveryTimeButton instanceof HTMLButtonElement) ||
      !(flavorsContainer instanceof HTMLElement) ||
      !(list instanceof HTMLElement)
    ) {
      return;
    }

    const store = DoSimPainel("orders", STORAGE_KEY, normalizeState);
    let state;
    let editingOrder = null;
    let editingId = null;
    let toastTimer = null;
    let recipes = [];
    let productionPatterns = [];

    const formatOrderNumber = (number) => `DS-${String(number).padStart(4, "0")}`;

    const getLocalDateKey = () => {
      const now = new Date();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      return `${now.getFullYear()}-${month}-${day}`;
    };

    const formatDate = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
      const [year, month, day] = value.split("-").map(Number);
      return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(
        new Date(year, month - 1, day)
      );
    };

    const formatDelivery = ({ deliveryDate, deliveryTime }) =>
      formatDate(deliveryDate) + (deliveryTime ? ` às ${deliveryTime}` : "");

    const escapeHtml = (value) =>
      String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

    const showToast = (message) => {
      if (!(toast instanceof HTMLElement)) return;
      globalThis.clearTimeout(toastTimer);
      toast.textContent = message;
      toast.hidden = false;
      toastTimer = globalThis.setTimeout(() => {
        toast.hidden = true;
      }, 2600);
    };

    const createFlavorFields = () => {
      flavorsContainer.innerHTML = FLAVORS.map(
        (flavor, index) => `
          <div class="orders-flavor" data-flavor-row="${index}">
            <label class="orders-flavor-choice">
              <input type="checkbox" value="${escapeHtml(flavor)}" data-flavor-check="${index}" />
              <span>${escapeHtml(flavor)}</span>
            </label>
            <div class="orders-flavor-qty">
              <button type="button" data-flavor-step="${index}" data-step="-1" disabled aria-label="Diminuir ${escapeHtml(flavor)}">−</button>
              <input type="number" min="1" step="1" value="1" data-flavor-qty="${index}" disabled aria-label="Quantidade de ${escapeHtml(flavor)}" />
              <button type="button" data-flavor-step="${index}" data-step="1" disabled aria-label="Aumentar ${escapeHtml(flavor)}">+</button>
            </div>
            <div class="orders-flavor-production" data-flavor-production hidden>
              <label class="orders-field">
                <span>Receita (opcional)</span>
                <select data-flavor-recipe disabled aria-label="Receita para ${escapeHtml(flavor)}"></select>
              </label>
              <label class="orders-field">
                <span>Padrão (opcional)</span>
                <select data-flavor-pattern disabled aria-label="Padrão para ${escapeHtml(flavor)}"></select>
              </label>
            </div>
          </div>
        `
      ).join("");
    };

    const updateFlavorRow = (index) => {
      const checkbox = flavorsContainer.querySelector(`[data-flavor-check="${index}"]`);
      const row = flavorsContainer.querySelector(`[data-flavor-row="${index}"]`);
      const quantity = flavorsContainer.querySelector(`[data-flavor-qty="${index}"]`);
      const stepButtons = Array.from(flavorsContainer.querySelectorAll(`[data-flavor-step="${index}"]`));
      if (!(checkbox instanceof HTMLInputElement) || !(row instanceof HTMLElement) || !(quantity instanceof HTMLInputElement)) return;

      row.classList.toggle("is-selected", checkbox.checked);
      quantity.disabled = !checkbox.checked;
      row.querySelector("[data-flavor-production]").hidden = !checkbox.checked;
      row.querySelector("[data-flavor-recipe]").disabled = !checkbox.checked || !recipes.length;
      row.querySelector("[data-flavor-pattern]").disabled = !checkbox.checked;
      stepButtons.forEach((button) => {
        if (button instanceof HTMLButtonElement) button.disabled = !checkbox.checked;
      });
    };

    const patternLabel = DoSimProductionPatterns.label;
    const flavorRows = () => flavorsContainer.querySelectorAll("[data-flavor-row]");

    function setProductionSelection(select, options, selected, placeholder) {
      select.replaceChildren(new Option(placeholder, "", true), ...options.map(item => new Option(item.label, item.id)));
      if (selected && !options.some(item => item.id === selected)) select.add(new Option("Vínculo salvo", selected));
      select.value = selected ?? "";
    }

    function populateProduction(row, item) {
      setProductionSelection(row.querySelector("[data-flavor-recipe]"), recipes,
        item?.recipeId, "Selecione a receita");
      setProductionSelection(row.querySelector("[data-flavor-pattern]"), [
        { id: historico, label: `${patternLabel(null)} · Histórico` }, ...productionPatterns,
      ],
        item?.productionPatternId, "Selecione o padrão");
    }

    const productionLabel = (item) => {
      if (!item.productionPatternId) return "";
      const recipe = recipes.find(recipe => recipe.id === item.recipeId)?.label;
      if (item.productionPatternId === historico) return [recipe, patternLabel(null), "Histórico"].filter(Boolean).join(" · ");
      const pattern = productionPatterns.find(pattern => pattern.id === item.productionPatternId)?.label;
      return recipe && pattern ? `${recipe} · ${pattern}` : "Produção vinculada";
    };

    async function loadProductionCatalog() {
      const [recipeResult, patternResult] = await Promise.allSettled([auth.receitas(), auth.padroesProducao()]);
      if (Array.isArray(recipeResult.value)) recipes = recipeResult.value.map(item => ({ id: item.id, label: item.nome }));
      if (Array.isArray(patternResult.value)) productionPatterns = patternResult.value.map(item => ({ id: item.id, label: patternLabel(item) }));
      if (recipeResult.status === "rejected" || patternResult.status === "rejected") {
        productionStatus.textContent = "O catálogo de produção está indisponível. Você pode registrar o pedido e informar o padrão depois.";
      } else if (!recipes.length || !productionPatterns.length) {
        productionStatus.textContent = "Cadastre uma receita e um padrão de produção para vincular ao pedido.";
      }
      productionStatus.hidden = !productionStatus.textContent;
      flavorRows().forEach((row, index) => {
        populateProduction(row, {
          recipeId: row.querySelector("[data-flavor-recipe]").value,
          productionPatternId: row.querySelector("[data-flavor-pattern]").value,
        });
        updateFlavorRow(index);
      });
      renderOrders();
    }

    function collectItems() {
      const items = [];
      for (const row of flavorRows()) {
        const checkbox = row.querySelector("[data-flavor-check]");
        if (!checkbox.checked) continue;
        const flavor = checkbox.value;
        const parsedQuantity = Number.parseInt(row.querySelector("[data-flavor-qty]").value, 10);
        const recipe = row.querySelector("[data-flavor-recipe]");
        const pattern = row.querySelector("[data-flavor-pattern]");
        if (pattern.value !== historico && Boolean(recipe.value) !== Boolean(pattern.value)) {
          formError.textContent = `Em ${flavor}, selecione a receita e o padrão. No histórico, a receita é opcional.`;
          (recipe.value ? pattern : recipe).focus();
          return null;
        }
        const assignment = pattern.value ? { productionPatternId: pattern.value, ...(recipe.value ? { recipeId: recipe.value } : {}) } : {};
        items.push({ flavor, quantity: Number.isFinite(parsedQuantity) ? Math.max(1, parsedQuantity) : 1, ...assignment });
      }
      return items;
    }

    const updatePackaging = () => {
      const other = packaging.value === "Outro formato";
      detailsField.hidden = !other;
      details.disabled = !other;
      details.required = other;
      details.setCustomValidity("");
    };
    packaging.addEventListener("change", updatePackaging);
    details.addEventListener("input", () => details.setCustomValidity(""));

    const updateDeliveryTime = () => { clearDeliveryTimeButton.hidden = !deliveryTimeInput.value; };
    deliveryTimeInput.addEventListener("input", updateDeliveryTime);
    deliveryTimeInput.addEventListener("change", updateDeliveryTime);
    clearDeliveryTimeButton.addEventListener("click", () => {
      deliveryTimeInput.value = "";
      updateDeliveryTime();
      deliveryTimeInput.focus();
    });

    const resetForm = () => {
      editingId = null;
      editingOrder = null;
      orderForm.reset();
      updateDeliveryTime();
      selectClient();
      amountInput.readOnly = false;
      updatePackaging();
      flavorRows().forEach((row, index) => {
        populateProduction(row);
        updateFlavorRow(index);
      });
      if (formError instanceof HTMLElement) formError.textContent = "";
      if (formTitle instanceof HTMLElement) formTitle.textContent = "Adicionar pedido";
      if (formEyebrow instanceof HTMLElement) formEyebrow.textContent = "Novo registro";
      if (submitButton instanceof HTMLButtonElement) submitButton.textContent = "Salvar pedido";
      if (cancelEditButton instanceof HTMLButtonElement) cancelEditButton.hidden = true;
      updateNumberPreview();
    };

    const updateNumberPreview = () => {
      if (!(numberPreview instanceof HTMLElement)) return;
      const currentOrder = editingId ? state.orders.find((order) => order.id === editingId) : null;
      numberPreview.textContent = formatOrderNumber(currentOrder?.number || state.lastNumber + 1);
    };

    const getFilteredOrders = () => {
      const filter = filterSelect instanceof HTMLSelectElement ? filterSelect.value : "open";
      return state.orders
        .filter((order) => filter === "all" || (filter === "completed" ? order.completed : !order.completed))
        .sort((left, right) => {
          if (filter === "all" && left.completed !== right.completed) return left.completed ? 1 : -1;
          return compareDelivery(left, right);
        });
    };

    const renderStats = () => {
      const today = getLocalDateKey();
      const openOrders = state.orders.filter((order) => !order.completed);
      const nextOrder = openOrders.sort(compareDelivery)[0];
      if (openCount instanceof HTMLElement) openCount.textContent = String(openOrders.length);
      if (todayCount instanceof HTMLElement) {
        todayCount.textContent = String(openOrders.filter((order) => order.deliveryDate === today).length);
      }
      if (nextDate instanceof HTMLElement) nextDate.textContent = nextOrder ? formatDelivery(nextOrder) : "—";
    };

    const renderOrders = () => {
      const orders = getFilteredOrders();
      if (emptyMessage instanceof HTMLElement) emptyMessage.hidden = orders.length > 0;
      list.innerHTML = orders
        .map((order) => {
          const total = order.items.reduce((sum, item) => sum + item.quantity, 0);
          const delivery = order.deliveryTime ? `${order.deliveryDate}T${order.deliveryTime}` : order.deliveryDate;
          return `
            <article class="order-card ${order.completed ? "is-completed" : ""}" data-order-id="${escapeHtml(order.id)}">
              <div class="order-card-head">
                <span class="order-card-number">${formatOrderNumber(order.number)}</span>
                <time class="order-card-date" datetime="${escapeHtml(delivery)}">${escapeHtml(formatDelivery(order))}</time>
              </div>
              <h3>${escapeHtml(order.customer)}</h3>
              ${order.occasion ? `<p>Ocasião ou tema · ${escapeHtml(order.occasion)}</p>` : ""}
              <p>${order.amountCents ? `<strong>${formatMoney(order.amountCents)}</strong> · ${order.payment ? "Recebido" : "A receber"} · <a href="/caixa/?pedido=${encodeURIComponent(order.id)}">Ver no caixa</a>` : "Valor a definir"}</p>
              <p>${order.customMold ? "Personalizado · Forminha: " + escapeHtml(order.customMold) : "Sem personalização"}</p>
              <p class="order-packaging">Embalagem: ${escapeHtml(order.packaging || "A definir")}${order.packaging === "Outro formato" && order.packagingDetails ? " · " + escapeHtml(order.packagingDetails) : ""}</p>
              <div class="order-card-flavors">
                ${order.items.map((item) => {
                  const production = productionLabel(item);
                  return `<span>${item.quantity}× ${escapeHtml(item.flavor)}${production ? ` · ${escapeHtml(production)}` : ""}</span>`;
                }).join("")}
              </div>
              <div class="order-card-actions">
                <span class="order-card-total">${total} unidade${total === 1 ? "" : "s"}</span>
                <button class="order-action" type="button" data-order-toggle="${escapeHtml(order.id)}">${order.completed ? "Reabrir" : "Concluir"}</button>
                <button class="order-action" type="button" data-order-edit="${escapeHtml(order.id)}">Editar</button>
                <button class="order-action is-danger" type="button" data-order-delete="${escapeHtml(order.id)}">Excluir</button>
              </div>
            </article>
          `;
        })
        .join("");
    };

    const renderAll = () => {
      updateNumberPreview();
      renderStats();
      renderOrders();
    };

    const startEditing = (id) => {
      const order = state.orders.find((item) => item.id === id);
      if (!order) return;
      editingId = id;
      editingOrder = order;
      customerInput.value = order.customer;
      clientSelect.value = order.clientId || "";
      custom.checked = Boolean(order.customMold);
      selectClient(order.customMold, order.saveMold);
      amountInput.readOnly = Boolean(order.payment);
      amountInput.value = order.amountCents ? formatInputMoney(order.amountCents) : "";
      packaging.value = order.packaging || "";
      details.value = order.packagingDetails || "";
      updatePackaging();
      deliveryDateInput.value = order.deliveryDate;
      deliveryTimeInput.value = order.deliveryTime ?? "";
      updateDeliveryTime();
      occasionInput.value = order.occasion || "";
      flavorRows().forEach((row, index) => {
        const checkbox = row.querySelector("[data-flavor-check]");
        const quantity = row.querySelector("[data-flavor-qty]");
        const savedItem = order.items.find((item) => item.flavor === checkbox.value);
        checkbox.checked = Boolean(savedItem);
        quantity.value = String(savedItem?.quantity || 1);
        populateProduction(row, savedItem);
        updateFlavorRow(index);
      });
      if (formTitle instanceof HTMLElement) formTitle.textContent = "Editar pedido";
      if (formEyebrow instanceof HTMLElement) formEyebrow.textContent = "Atualização";
      if (submitButton instanceof HTMLButtonElement) submitButton.textContent = "Salvar alterações";
      if (cancelEditButton instanceof HTMLButtonElement) cancelEditButton.hidden = false;
      if (formError instanceof HTMLElement) formError.textContent = "";
      updateNumberPreview();
      customerInput.focus();
      globalThis.scrollTo({ top: 0, behavior: "smooth" });
    };

    const saveOrder = async (event) => {
      event.preventDefault();
      const amountCents = parseMoney(amountInput.value);
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
        formError.textContent = "Informe um valor cobrado maior que zero, em reais.";
        amountInput.focus();
        return;
      }
      const customer = customerInput.value.trim();
      const deliveryDate = deliveryDateInput.value;
      const deliveryTime = deliveryTimeInput.value;
      const items = collectItems();
      if (!items) return;
      if (!PACKAGING.includes(packaging.value)) {
        packaging.reportValidity();
        return;
      }
      if (details.required && !details.value.trim()) {
        details.setCustomValidity("Descreva como o pedido será embalado.");
        details.reportValidity();
        return;
      }
      if (!customer || !deliveryDate || !items.length) {
        if (formError instanceof HTMLElement) {
          formError.textContent = "Preencha cliente, data e selecione pelo menos um sabor.";
        }
        return;
      }
      if (deliveryTime && !isValidTime(deliveryTime)) {
        formError.textContent = "Informe um horário de entrega válido.";
        deliveryTimeInput.focus();
        return;
      }

      const molde = moldSelect.value || moldName.value.trim();
      if (custom.checked && !molde) {
        formError.textContent = "Informe a forminha do pedido personalizado.";
        moldName.focus();
        return;
      }
      const now = new Date().toISOString();
      const order = {
        ...(editingOrder || { id: crypto.randomUUID(), number: state.lastNumber + 1, completed: false, createdAt: now }),
        customer, deliveryDate, items, amountCents, packaging: packaging.value, updatedAt: now,
      };
      if (deliveryTime) order.deliveryTime = deliveryTime;
      else delete order.deliveryTime;
      order.clientId = clientSelect.value || crypto.randomUUID();
      const occasion = occasionInput.value.trim();
      if (occasion) order.occasion = occasion;
      else delete order.occasion;
      if (custom.checked) {
        order.customMold = molde;
        order.saveMold = Boolean(moldSelect.value || ownMold.checked);
      } else {
        delete order.customMold;
        delete order.saveMold;
      }
      if (details.required) order.packagingDetails = details.value.trim();
      else delete order.packagingDetails;
      const next = await store.save(editingOrder, order);
      if (!next) return;
      state = next;
      const saved = next.orders.find(item => item.id === order.id);
      let client = clients.find(c => c.id === saved.clientId);
      if (!client) {
        client = { id: saved.clientId, nome: saved.customer, telefone: "", moldes: [] };
        clients.push(client);
      }
      if (saved.saveMold && !client.moldes.includes(saved.customMold)) client.moldes.push(saved.customMold);
      renderClients();
      showToast(`${formatOrderNumber(saved.number)} salvo.`);
      resetForm();
      renderAll();
    };

    const exportBackup = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `dosim-pedidos-${getLocalDateKey()}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast("Backup exportado.");
    };

    const importBackup = async () => {
      if (!(importInput instanceof HTMLInputElement) || !importInput.files?.[0]) return;
      try {
        const parsed = JSON.parse(await importInput.files[0].text());
        const imported = normalizeState(parsed);
        const next = await store.importBackup(imported);
        if (!next) return;
        state = next;
        resetForm();
        renderAll();
        showToast("Backup importado.");
      } catch {
        globalThis.alert("O arquivo selecionado não é um backup válido da DoSim.");
      } finally {
        importInput.value = "";
      }
    };

    state = await store.open(next => { state = next; resetForm(); renderAll(); });
    if (!state) return;
    try {
      clients = await auth.clientes();
      renderClients();
    } catch (error) {
      document.querySelector("[data-sync-status]").hidden = false;
      document.querySelector("[data-sync-message]").textContent = error.message;
      const retry = document.querySelector("[data-sync-retry]");
      retry.hidden = false;
      retry.onclick = () => location.reload();
      return;
    }
    createFlavorFields();
    resetForm();
    loadProductionCatalog();

    flavorsContainer.addEventListener("change", (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-flavor-check")) {
        updateFlavorRow(Number.parseInt(target.getAttribute("data-flavor-check"), 10));
      } else if (!(target instanceof HTMLSelectElement) || !target.matches("[data-flavor-recipe], [data-flavor-pattern]")) {
        return;
      }
      if (formError instanceof HTMLElement) formError.textContent = "";
    });

    flavorsContainer.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const button = target.closest("[data-flavor-step]");
      if (!(button instanceof HTMLButtonElement) || button.disabled) return;
      const index = Number.parseInt(button.getAttribute("data-flavor-step") || "", 10);
      const step = Number.parseInt(button.getAttribute("data-step") || "0", 10);
      const quantity = flavorsContainer.querySelector(`[data-flavor-qty="${index}"]`);
      if (!(quantity instanceof HTMLInputElement)) return;
      quantity.value = String(Math.max(1, (Number.parseInt(quantity.value, 10) || 1) + step));
    });

    amountInput.addEventListener("blur", () => {
      const cents = parseMoney(amountInput.value);
      if (Number.isSafeInteger(cents) && cents > 0) amountInput.value = formatInputMoney(cents);
    });
    orderForm.addEventListener("submit", saveOrder);
    customerInput.addEventListener("input", () => {
      if (formError instanceof HTMLElement) formError.textContent = "";
    });
    deliveryDateInput.addEventListener("change", () => {
      if (formError instanceof HTMLElement) formError.textContent = "";
    });

    if (cancelEditButton instanceof HTMLButtonElement) cancelEditButton.addEventListener("click", resetForm);
    if (filterSelect instanceof HTMLSelectElement) filterSelect.addEventListener("change", renderOrders);
    if (exportButton instanceof HTMLButtonElement) exportButton.addEventListener("click", exportBackup);
    if (importInput instanceof HTMLInputElement) importInput.addEventListener("change", importBackup);

    list.addEventListener("click", async (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const editButton = target.closest("[data-order-edit]");
      const toggleButton = target.closest("[data-order-toggle]");
      const deleteButton = target.closest("[data-order-delete]");

      if (editButton instanceof HTMLElement) {
        startEditing(editButton.getAttribute("data-order-edit") || "");
        return;
      }

      if (toggleButton instanceof HTMLElement) {
        const order = state.orders.find((item) => item.id === toggleButton.getAttribute("data-order-toggle"));
        if (!order) return;
        const changed = { ...order, completed: !order.completed, updatedAt: new Date().toISOString() };
        const next = await store.save(order, changed);
        if (!next) return;
        state = next;
        if (editingId === order.id) resetForm();
        renderAll();
        showToast(`${formatOrderNumber(order.number)} ${changed.completed ? "concluído" : "reaberto"}.`);
        return;
      }

      if (deleteButton instanceof HTMLElement) {
        const id = deleteButton.getAttribute("data-order-delete") || "";
        const order = state.orders.find((item) => item.id === id);
        if (!order) return;
        if (order.payment) {
          globalThis.alert("Para excluir um pedido recebido, desfaça a confirmação do pagamento no caixa.");
          return;
        }
        const effect = order.amountCents ? " O lançamento vinculado também será removido do fluxo de caixa." : "";
        if (!globalThis.confirm(`Excluir o pedido ${formatOrderNumber(order.number)}?${effect}`)) return;
        const next = await store.save(order, null);
        if (!next) return;
        state = next;
        if (editingId === id) resetForm();
        renderAll();
        showToast("Pedido excluído.");
      }
    });

    if (logoutButton instanceof HTMLButtonElement) {
      logoutButton.addEventListener("click", () => {
        auth.logout();
        globalThis.location.replace("/area-interna");
      });
    }

    renderAll();
    dashboard.hidden = false;
    globalThis.DoSimLembretes?.iniciar();
    const requestedId = new URLSearchParams(location.search).get("pedido");
    if (requestedId && state.orders.some(order => order.id === requestedId)) startEditing(requestedId);
    else {
      clientSelect.value = new URLSearchParams(location.search).get("cliente") || "";
      selectClient();
    }
  });

  function normalizeState(value) {
    if (!value || typeof value !== "object" || !Array.isArray(value.orders)) throw new Error("Estado inválido");
    const orders = value.orders.map((order) => {
      if (
        !order ||
        typeof order.id !== "string" ||
        !Number.isInteger(order.number) ||
        order.number < 1 ||
        typeof order.customer !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(order.deliveryDate) ||
        !Array.isArray(order.items)
      ) {
        throw new Error("Pedido inválido");
      }
      if (order.amountCents !== undefined && (!Number.isSafeInteger(order.amountCents) || order.amountCents <= 0)) throw new Error("Valor do pedido inválido");
      if (order.payment !== undefined && (!order.amountCents || !order.payment ||
          !/^\d{4}-\d{2}-\d{2}$/.test(order.payment.date) || !PAYMENT_METHODS.includes(order.payment.method))) {
        throw new Error("Recebimento inválido");
      }
      if (order.packaging !== undefined && !PACKAGING.includes(order.packaging)) throw new Error("Embalagem inválida");
      if (order.occasion !== undefined && (typeof order.occasion !== "string" || order.occasion.length > 120)) throw new Error("Ocasião ou tema inválido");
      if (order.deliveryTime != null && order.deliveryTime !== "" && !isValidTime(order.deliveryTime)) throw new Error("Horário de entrega inválido");
      if (order.packagingDetails !== undefined && (typeof order.packagingDetails !== "string" || order.packagingDetails.length > 100)) throw new Error("Descrição de embalagem inválida");
      const items = order.items.map((item) => {
        if (!item || typeof item.flavor !== "string" || !Number.isInteger(item.quantity) || item.quantity < 1) {
          throw new Error("Item inválido");
        }
        const legacyCheeseNames = ["Queijo Congelado", "Queijo (Faça Você Mesmo)"];
        const flavor = legacyCheeseNames.includes(item.flavor) ? "Queijo para Assar" : item.flavor;
        const { recipeId, productionPatternId } = item;
        const invalidRecipe = recipeId && !uuid.test(recipeId);
        const invalidPattern = productionPatternId !== historico && (recipeId || productionPatternId)
          && (!recipeId || !uuid.test(productionPatternId ?? ""));
        if (invalidRecipe || invalidPattern) {
          throw new Error("Receita ou padrão do pedido inválido");
        }
        return {
          flavor: flavor.slice(0, 80), quantity: item.quantity,
          ...(productionPatternId ? { productionPatternId } : {}),
          ...(recipeId ? { recipeId } : {}),
        };
      });
      if (!items.length) throw new Error("Pedido sem itens");
      return {
        id: order.id,
        number: order.number,
        customer: order.customer.slice(0, 80),
        ...(order.occasion !== undefined ? { occasion: order.occasion } : {}),
        ...(order.clientId ? { clientId: order.clientId } : {}),
        ...(order.customMold ? { customMold: order.customMold, saveMold: order.saveMold === true } : {}),
        ...(order.payment ? { payment: { date: order.payment.date, method: order.payment.method } } : {}),
        ...(order.amountCents !== undefined ? { amountCents: order.amountCents } : {}),
        ...(order.packaging !== undefined ? { packaging: order.packaging } : {}),
        ...(order.packagingDetails !== undefined ? { packagingDetails: order.packagingDetails } : {}),
        deliveryDate: order.deliveryDate,
        ...(isValidTime(order.deliveryTime) ? { deliveryTime: order.deliveryTime } : {}),
        items,
        completed: order.completed === true,
        createdAt: typeof order.createdAt === "string" ? order.createdAt : "",
        updatedAt: typeof order.updatedAt === "string" ? order.updatedAt : "",
      };
    });
    const maximumNumber = orders.reduce((maximum, order) => Math.max(maximum, order.number), 0);
    return { version: 1, lastNumber: Math.max(Number.parseInt(value.lastNumber, 10) || 0, maximumNumber), orders };
  }

})();
