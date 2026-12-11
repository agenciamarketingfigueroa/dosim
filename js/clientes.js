document.addEventListener("DOMContentLoaded", async () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }
  const form = document.querySelector("[data-client-form]");
  const status = document.querySelector("[data-client-status]");
  const list = document.querySelector("[data-client-list]");
  const search = document.querySelector("[data-client-search]");
  const historyList = document.querySelector("[data-client-history]");
  const params = new URLSearchParams(location.search);
  const clienteId = params.get("cliente");
  const novo = !clienteId && params.has("novo");
  const local = { timeZone: "America/Sao_Paulo" };
  const data = new Intl.DateTimeFormat("pt-BR", local);
  const calendario = new Intl.DateTimeFormat("sv-SE", local);
  const porCliente = new Map();
  let clientes = [], editando = null, tentativa = null;
  const idNovo = crypto.randomUUID();

  function elemento(tag, texto, classe) {
    const el = document.createElement(tag);
    el.textContent = texto;
    if (classe) el.className = classe;
    return el;
  }

  function link(texto, href) {
    const a = elemento("a", texto, "order-action");
    a.href = href;
    return a;
  }

  function resumirPedidos(pedidos) {
    for (const pedido of pedidos) {
      if (!pedido.clientId) continue;
      const resumo = porCliente.get(pedido.clientId) || { pedidos: [], sabores: new Map() };
      const registro = Date.parse(pedido.createdAt);
      resumo.pedidos.push({ pedido, registro: Number.isFinite(registro) ? registro : null });
      for (const item of pedido.items) {
        let sabor = item.flavor;
        if (sabor === "Capuccino") sabor = "Cappuccino";
        if (["Queijo Congelado", "Queijo (Faça Você Mesmo)"].includes(sabor)) sabor = "Queijo para Assar";
        resumo.sabores.set(sabor, (resumo.sabores.get(sabor) || 0) + item.quantity);
      }
      porCliente.set(pedido.clientId, resumo);
    }
    for (const resumo of porCliente.values()) {
      resumo.pedidos.sort((a, b) => (b.registro ?? -Infinity) - (a.registro ?? -Infinity) || b.pedido.number - a.pedido.number);
      const sabores = Array.from(resumo.sabores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
      resumo.favoritos = sabores.filter(sabor => sabor[1] === sabores[0][1]).map(sabor => sabor[0]).join(" e ");
    }
  }

  function mostrarLista() {
    list.replaceChildren();
    const busca = search.value.trim().toLocaleLowerCase("pt-BR");
    for (const cliente of clientes) {
      if (!(cliente.nome + " " + cliente.telefone).toLocaleLowerCase("pt-BR").includes(busca)) continue;
      const resumo = porCliente.get(cliente.id);
      const ultimo = resumo?.pedidos[0]?.registro;
      const card = elemento("article", "", "order-card");
      card.append(elemento("h3", cliente.nome));
      if (cliente.telefone) card.append(elemento("p", cliente.telefone));
      const indicadores = elemento("dl", "", "client-summary");
      for (const [rotulo, valor] of [
        ["Pedidos", resumo?.pedidos.length || 0],
        ["Sabor mais pedido", resumo?.favoritos || "—"],
        ["Último pedido feito", ultimo != null ? data.format(ultimo) : resumo ? "Data indisponível" : "—"],
      ]) {
        const grupo = document.createElement("div");
        grupo.append(elemento("dt", rotulo), elemento("dd", valor));
        indicadores.append(grupo);
      }
      card.append(indicadores);
      if (cliente.dez_pedidos_em) card.append(elemento("strong", "Completou 10 pedidos"));
      const acoes = elemento("div", "", "order-card-actions");
      acoes.append(link("Abrir cadastro", "/clientes/?cliente=" + encodeURIComponent(cliente.id)),
        link("Novo pedido", "/pedidos/?cliente=" + encodeURIComponent(cliente.id)));
      card.append(acoes);
      list.append(card);
    }
    if (!list.children.length) list.textContent = busca ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado.";
  }

  function mostrarFicha(cliente) {
    editando = cliente;
    document.querySelector("[data-client-profile]").hidden = false;
    document.querySelector("[data-client-title]").textContent = cliente?.nome || "Novo cliente";
    for (const campo of ["nome", "telefone", "endereco", "nascimento"]) form.elements[campo].value = cliente?.[campo] || "";
    form.elements.nascimento.max = calendario.format(new Date());
    form.elements.moldes.value = (cliente?.moldes || []).join("\n");
    if (!cliente) return;
    const pedidoLink = document.querySelector("[data-client-new-order]");
    pedidoLink.href = "/pedidos/?cliente=" + encodeURIComponent(cliente.id);
    pedidoLink.hidden = false;
    document.querySelector("[data-client-history-panel]").hidden = false;
    historyList.replaceChildren();
    const pedidos = porCliente.get(cliente.id)?.pedidos || [];
    const concluidos = pedidos.filter(({ pedido }) => pedido.completed).length;
    document.querySelector("[data-client-completed]").textContent = pedidos.length
      ? concluidos + (concluidos === 1 ? " pedido concluído" : " pedidos concluídos") : "";
    for (const { pedido, registro } of pedidos) {
      const card = elemento("article", "", "order-card");
      const codigo = "DS-" + String(pedido.number).padStart(4, "0");
      card.append(link(codigo, "/pedidos/?pedido=" + encodeURIComponent(pedido.id)),
        elemento("p", (registro === null ? "Data do pedido indisponível" : "Pedido em " + data.format(registro)) +
          " · Entrega em " + pedido.deliveryDate.split("-").reverse().join("/")));
      if (pedido.occasion) card.append(elemento("p", "Ocasião ou tema · " + pedido.occasion));
      card.append(elemento("p", pedido.items.map(item => item.quantity + "× " + item.flavor).join(" · ")),
        elemento("strong", pedido.completed ? "Concluído" : "Em aberto"));
      historyList.append(card);
    }
    if (!pedidos.length) historyList.textContent = "Nenhum pedido vinculado a este cliente.";
  }

  search.oninput = mostrarLista;
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.inert) return;
    const ficha = { id: editando?.id || idNovo, nome: form.elements.nome.value.trim(),
      telefone: form.elements.telefone.value.trim(), nascimento: form.elements.nascimento.value || null,
      endereco: form.elements.endereco.value.trim(),
      moldes: form.elements.moldes.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean) };
    if (!ficha.nome || ficha.moldes.some(m => m.length > 100)) {
      status.textContent = "Informe o nome do cliente e use até 100 caracteres por molde.";
      return;
    }
    const conteudo = JSON.stringify(ficha);
    if (tentativa?.conteudo !== conteudo) tentativa = { conteudo, operacao: crypto.randomUUID() };
    form.inert = true;
    status.textContent = "Salvando…";
    try {
      clientes = await auth.clientes({ ficha, anterior: editando?.versao || null, operacao: tentativa.operacao });
      const salvo = clientes.find(cliente => cliente.id === ficha.id);
      if (!salvo) throw new Error("O banco não confirmou este cadastro.");
      window.history.replaceState(null, "", "?cliente=" + encodeURIComponent(salvo.id));
      mostrarFicha(salvo);
      tentativa = null;
      status.textContent = "Cadastro salvo.";
    } catch (error) { status.textContent = error.message; }
    finally { form.inert = false; }
  };

  document.querySelector("[data-clientes]").hidden = false;
  DoSimLembretes.iniciar();
  status.textContent = "Carregando cadastro…";
  try {
    if (novo) {
      mostrarFicha(null);
    } else {
      const [fichas, painel] = await Promise.all([auth.clientes(), auth.painel({ painel: "orders" })]);
      clientes = fichas;
      resumirPedidos(painel.orders);
      if (clienteId) {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) {
          status.textContent = "Cliente não encontrado. ";
          status.append(link("Ver clientes", "/clientes/"));
          return;
        }
        mostrarFicha(cliente);
      } else {
        mostrarLista();
        document.querySelector("[data-client-directory]").hidden = false;
      }
    }
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message + " ";
    status.append(link("Tentar novamente", location.href));
  }
});
