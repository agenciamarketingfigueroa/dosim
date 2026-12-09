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
  const cancel = document.querySelector("[data-client-cancel]");
  let clientes = [], editando = null, idNovo = crypto.randomUUID(), tentativa = null;
  function preparar(cliente) {
    editando = cliente;
    tentativa = null;
    idNovo = crypto.randomUUID();
    form.elements.nome.value = cliente?.nome || "";
    form.elements.telefone.value = cliente?.telefone || "";
    form.elements.moldes.value = (cliente?.moldes || []).join("\n");
    cancel.hidden = !cliente;
    document.querySelector("[data-client-title]").textContent = cliente ? "Editar cliente" : "Novo cliente";
  }
  function elemento(tag, texto, classe) {
    const el = document.createElement(tag);
    el.textContent = texto;
    if (classe) el.className = classe;
    return el;
  }
  function mostrar() {
    list.replaceChildren();
    const busca = search.value.trim().toLocaleLowerCase("pt-BR");
    for (const cliente of clientes) {
      if (!(cliente.nome + " " + cliente.telefone).toLocaleLowerCase("pt-BR").includes(busca)) continue;
      const card = elemento("article", "", "order-card");
      card.id = "cliente-" + cliente.id;
      card.tabIndex = -1;
      card.append(elemento("h3", cliente.nome));
      if (cliente.telefone) card.append(elemento("p", cliente.telefone));
      card.append(elemento("p", cliente.concluidos + (cliente.concluidos === 1 ? " pedido concluído" : " pedidos concluídos")));
      if (cliente.dez_pedidos_em) card.append(elemento("strong", "Completou 10 pedidos"));
      card.append(elemento("p", cliente.moldes.length ? "Moldes: " + cliente.moldes.join(" · ") : "Nenhum molde cadastrado."));
      const acoes = elemento("div", "", "order-card-actions");
      const editar = elemento("button", "Editar cadastro", "order-action");
      editar.type = "button";
      editar.onclick = () => { preparar(cliente); status.textContent = ""; form.elements.nome.focus(); };
      const pedido = elemento("a", "Novo pedido", "order-action");
      pedido.href = "/pedidos/?cliente=" + encodeURIComponent(cliente.id);
      acoes.append(editar, pedido);
      card.append(acoes);
      list.append(card);
    }
    if (!list.children.length) list.textContent = busca ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado.";
  }
  cancel.onclick = () => { preparar(null); status.textContent = ""; };
  search.oninput = mostrar;
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.inert) return;
    const ficha = { id: editando?.id || idNovo, nome: form.elements.nome.value.trim(),
      telefone: form.elements.telefone.value.trim(), moldes: form.elements.moldes.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean) };
    if (!ficha.nome || ficha.moldes.some(m => m.length > 100)) {
      status.textContent = "Informe o nome do cliente e use até 100 caracteres por molde.";
      return;
    }
    const conteudo = JSON.stringify(ficha);
    if (tentativa?.conteudo !== conteudo) tentativa = { conteudo, operacao: crypto.randomUUID() };
    form.inert = list.inert = true;
    status.textContent = "Salvando…";
    try {
      clientes = await auth.clientes({ ficha, anterior: editando?.versao || null, operacao: tentativa.operacao });
      preparar(null);
      mostrar();
      status.textContent = "Cadastro salvo.";
    } catch (error) { status.textContent = error.message; }
    finally { form.inert = list.inert = false; }
  };
  document.querySelector("[data-clientes]").hidden = false;
  DoSimLembretes.iniciar();
  status.textContent = "Carregando clientes…";
  form.inert = true;
  try {
    clientes = await auth.clientes();
    mostrar();
    form.inert = false;
    status.textContent = "";
    const alvo = new URLSearchParams(location.search).get("cliente");
    if (alvo) document.getElementById("cliente-" + alvo)?.focus();
  } catch (error) {
    status.textContent = error.message + " ";
    const retry = elemento("button", "Tentar novamente", "order-action");
    retry.onclick = () => location.reload();
    status.append(retry);
  }
});
