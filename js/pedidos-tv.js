document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const dashboard = document.querySelector("[data-tv-dashboard]");
  const sync = document.querySelector("[data-tv-sync]");
  const status = document.querySelector("[data-tv-status]");
  const retry = document.querySelector("[data-tv-retry]");
  const period = document.querySelector("[data-tv-period]");
  const fullscreen = document.querySelector("[data-tv-fullscreen]");
  const screen = document.querySelector("#conteudo");
  const orderList = document.querySelector("[data-tv-orders]");
  const orderEmpty = document.querySelector("[data-tv-orders-empty]");
  const flavorList = document.querySelector("[data-tv-flavors]");
  const flavorEmpty = document.querySelector("[data-tv-flavors-empty]");
  const orderCount = document.querySelector("[data-tv-order-count]");
  const unitsCount = document.querySelector("[data-tv-units-count]");
  const updated = document.querySelector("[data-tv-updated]");
  const quantity = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const day = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
  const updateTime = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  let orders = null;
  let lots = null;
  let lastUpdate = null;
  let refreshing = false;
  let wakeLock = null;
  let requestingWakeLock = false;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function orderCard(order, today) {
    const card = element("li", "tv-order");
    const date = element("div", "tv-order-date");
    const delivery = element("time", "", day.format(new Date(`${order.deliveryDate}T00:00:00Z`)));
    delivery.dateTime = order.deliveryDate;
    if (globalThis.DoSimOrderSchedule.isValidTime(order.deliveryTime)) {
      delivery.dateTime = `${order.deliveryDate}T${order.deliveryTime}`;
      delivery.append(element("br"), order.deliveryTime);
    }
    date.append(delivery);
    if (order.overdue || order.deliveryDate === today) {
      card.dataset.state = order.overdue ? "atrasado" : "hoje";
      date.append(element("span", "tv-order-state", order.overdue ? "Atrasado" : "Hoje"));
    }
    const body = element("div", "tv-order-body");
    const number = `DS-${String(order.number).padStart(4, "0")}`;
    body.append(element("h3", "", [number, order.customer].filter(Boolean).join(" · ")));
    const packaging = [order.packaging, order.packagingDetails].filter(Boolean).join(" · ");
    const details = [order.occasion, packaging, order.customMold ? `Forminha ${order.customMold}` : ""].filter(Boolean);
    if (details.length) body.append(element("p", "tv-order-meta", details.join(" · ")));
    const { groupByFlavor } = globalThis.DoSimPedidosTvModel;
    const flavors = Array.from(groupByFlavor(order.items).values(), ({ flavor, units }) => `${quantity.format(units)} × ${flavor}`);
    if (flavors.length) body.append(element("p", "tv-order-flavors", flavors.join(" · ")));
    card.append(date, body);
    return card;
  }

  function flavorCard(row) {
    const card = element("li", "tv-flavor");
    const body = element("div", "tv-flavor-body");
    const count = `${quantity.format(row.units)} ${row.units === 1 ? "biscoito" : "biscoitos"}`;
    const thickness = row.thickness == null ? "" : ` · ${row.thickness} mm`;
    const sample = row.yieldPerRecipe == null ? "" : ` · ${quantity.format(row.yieldPerRecipe)} vendáveis/receita em ${row.lotsCount} ${row.lotsCount === 1 ? "lote" : "lotes"}`;
    body.append(element("h3", "", row.flavor));
    body.append(element("p", "tv-flavor-detail", count + thickness + sample));
    const forecast = element("div", "tv-flavor-quantity");
    if (row.suggestedRecipes == null) {
      card.dataset.state = "pendente";
      const pending = row.thickness == null ? "Sabor a informar"
        : !lots ? "Diário indisponível"
        : !row.lotsCount ? "Aguardando primeira produção" : "Sem rendimento vendável";
      forecast.append(element("strong", "", pending));
    } else {
      const label = row.suggestedRecipes === 1 ? "receita inteira" : "receitas inteiras";
      forecast.append(element("strong", "", quantity.format(row.suggestedRecipes)), element("span", "", label));
      if (row.recipes !== row.suggestedRecipes) {
        forecast.append(element("span", "", `≈ ${quantity.format(row.recipes)} ${row.recipes === 1 ? "receita" : "receitas"}`));
      }
    }
    card.append(body, forecast);
    return card;
  }

  function render() {
    const plan = globalThis.DoSimPedidosTvModel.plan(orders, lots, { days: Number(period.value) });
    orderList.replaceChildren(...plan.orders.map(order => orderCard(order, plan.today)));
    flavorList.replaceChildren(...plan.demand.map(flavorCard));
    orderEmpty.hidden = plan.orders.length > 0;
    flavorEmpty.hidden = plan.demand.length > 0;
    orderCount.textContent = quantity.format(plan.orders.length);
    unitsCount.textContent = quantity.format(plan.unitCount);
    updated.hidden = !lastUpdate;
    if (lastUpdate) updated.textContent = `Atualizado em ${updateTime.format(lastUpdate)}`;
    dashboard.hidden = false;
  }

  function showStatus(message, canRetry = false) {
    sync.hidden = !message;
    status.textContent = message;
    retry.hidden = !canRetry;
  }

  async function keepScreenOn() {
    if (!navigator.wakeLock || document.hidden || wakeLock || requestingWakeLock) return;
    requestingWakeLock = true;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; }, { once: true });
    } catch {
      // TVs e navegadores em economia de energia podem gerenciar a tela por conta própria.
    } finally {
      requestingWakeLock = false;
    }
  }

  async function refresh() {
    if (refreshing) return;
    if (!auth.isAuthenticated()) {
      location.replace("/area-interna/");
      return;
    }
    refreshing = true;
    retry.disabled = true;
    try {
      const [pedidos, diario] = await Promise.allSettled([auth.painel({ painel: "orders" }), auth.producao()]);
      if ([pedidos, diario].some(result => [401, 403].includes(result.reason?.status))) {
        orders = lots = null;
        lastUpdate = null;
        dashboard.hidden = true;
        orderList.replaceChildren();
        flavorList.replaceChildren();
        showStatus("O acesso à área interna precisa ser renovado. Volte ao Controle de pedidos para entrar novamente.", true);
        return;
      }
      const haveOrders = Array.isArray(pedidos.value?.orders);
      const haveDiary = Array.isArray(diario.value);
      if (haveOrders) orders = pedidos.value.orders;
      if (haveDiary) lots = diario.value;
      if (haveOrders && haveDiary) {
        lastUpdate = new Date();
        showStatus("");
      } else if (!haveOrders) {
        showStatus(orders ? "Pedidos em atualização. Exibindo a última lista disponível." : "Não foi possível carregar os pedidos.", true);
      } else {
        showStatus(lots ? "Diário em atualização. A previsão usa a última leitura disponível." : "Não foi possível carregar o Diário de produção.", true);
      }
      if (orders) {
        render();
        keepScreenOn();
      }
    } finally {
      refreshing = false;
      retry.disabled = false;
    }
  }

  function updateFullscreen() {
    const active = Boolean(document.fullscreenElement);
    fullscreen.textContent = active ? "Sair da tela cheia" : "Tela cheia";
    fullscreen.setAttribute("aria-pressed", String(active));
  }
  fullscreen.hidden = !document.fullscreenEnabled || !screen.requestFullscreen;
  updateFullscreen();
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await screen.requestFullscreen();
    } catch {
      if (sync.hidden) showStatus("A tela cheia está indisponível neste navegador.");
    }
  };
  document.addEventListener("fullscreenchange", updateFullscreen);
  retry.onclick = refresh;
  period.onchange = () => { if (orders) render(); };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  window.setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  refresh();
});
