document.addEventListener("DOMContentLoaded", () => {
  const painel = document.querySelector("[data-fornecedores]");
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const porId = id => document.getElementById(id);
  const listagem = porId("fornecedores-listagem");
  const lista = porId("fornecedores-lista");
  const busca = porId("fornecedor-busca");
  const tipoFiltro = porId("fornecedor-tipo-filtro");
  const ficha = porId("fornecedor-ficha");
  const tituloFicha = porId("fornecedor-ficha-titulo");
  const edicao = porId("fornecedor-edicao");
  const form = porId("fornecedor-form");
  const formStatus = porId("fornecedor-form-status");
  const vinculo = porId("fornecedor-vinculo");
  const formVinculo = porId("fornecedor-vinculo-form");
  const vinculoStatus = porId("fornecedor-vinculo-status");
  const status = porId("fornecedores-status");
  const novo = porId("novo-fornecedor");
  const recarregar = porId("recarregar-fornecedores");
  const links = globalThis.DoSimFornecedoresLinks;
  const tipos = { fisica: "Física", online: "On-line", ambas: "Física e on-line" };
  const categorias = { ingrediente: "Ingrediente", material: "Material de produção", embalagem: "Embalagem" };
  const campos = ["nome", "tipo", "contato", "whatsapp", "endereco", "bairro", "cidade", "site", "observacoes"];
  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const colador = new Intl.Collator("pt-BR", { sensitivity: "base" });
  const diaLocal = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
  const buscaChave = valor => (valor ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

  let dados;
  let insumos = new Map();
  let selecionado = new URLSearchParams(location.search).get("fornecedor");
  let rascunho;
  let tentativa;
  let ocupado = false;

  function elemento(tag, texto, classe) {
    const node = document.createElement(tag);
    if (texto) node.textContent = texto;
    if (classe) node.className = classe;
    return node;
  }

  function link(rotulo, destino, externo = false) {
    const node = elemento("a", rotulo, "order-action");
    node.href = destino;
    if (externo) {
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
    return node;
  }

  function definirOcupado(valor) {
    ocupado = valor;
    const bloqueado = ocupado || !dados;
    novo.disabled = busca.disabled = tipoFiltro.disabled = bloqueado;
    listagem.inert = ficha.inert = form.inert = formVinculo.inert = bloqueado;
    recarregar.disabled = ocupado;
  }

  function mostrarPainel(painelAtivo) {
    for (const caixa of [listagem, ficha, edicao]) caixa.hidden = caixa !== painelAtivo;
  }

  function atualizarEndereco() {
    const endereco = new URL(location.href);
    if (selecionado) endereco.searchParams.set("fornecedor", selecionado);
    else endereco.searchParams.delete("fornecedor");
    history.replaceState(null, "", endereco);
  }

  function insumosDoFornecedor(id) {
    return (dados?.vinculos ?? []).filter(item => item.fornecedor_id === id)
      .map(item => insumos.get(item.insumo_id)).filter(Boolean).sort((a, b) => colador.compare(a.nome, b.nome));
  }

  function renderizarLista() {
    const pesquisa = buscaChave(busca.value);
    const tipo = tipoFiltro.value;
    const lojas = (dados?.fornecedores ?? []).map(fornecedor => ({ fornecedor, produtos: insumosDoFornecedor(fornecedor.id) }))
      .filter(({ fornecedor, produtos }) => {
        const correspondenciaTipo = !tipo || tipo === fornecedor.tipo || (tipo !== "ambas" && fornecedor.tipo === "ambas");
        return correspondenciaTipo && [fornecedor.nome, fornecedor.bairro, fornecedor.cidade, ...produtos.map(item => item.nome)]
          .some(valor => buscaChave(valor).includes(pesquisa));
      }).sort((a, b) => colador.compare(a.fornecedor.nome, b.fornecedor.nome));
    lista.replaceChildren(...lojas.map(({ fornecedor, produtos }) => {
      const linha = elemento("li", "", "fornecedor-item");
      const conteudo = elemento("div");
      const informacoes = [tipos[fornecedor.tipo], fornecedor.bairro, fornecedor.cidade].filter(Boolean).join(" · ");
      const quantidade = produtos.length;
      const rotulo = quantidade === 1 ? "1 insumo" : `${quantidade} insumos`;
      conteudo.append(elemento("strong", fornecedor.nome), elemento("p", `${informacoes} · ${rotulo}`, "receitas-nota"));
      const abrir = elemento("button", "Abrir fornecedor", "order-action fornecedores-toque");
      abrir.type = "button";
      abrir.setAttribute("aria-label", `Abrir fornecedor ${fornecedor.nome}`);
      abrir.onclick = () => mostrarFicha(fornecedor.id);
      linha.append(conteudo, abrir);
      return linha;
    }));
    porId("fornecedores-lista-status").textContent = !dados || lojas.length ? ""
      : dados.fornecedores.length ? "Nenhum fornecedor encontrado para essa busca." : "Nenhum fornecedor cadastrado.";
  }

  function rotuloRegistro(registro) {
    const partes = [registro.tipo === "compra" ? "Última compra" : "Última cotação", registro.marca, registro.variante];
    const calculo = globalThis.DoSimInsumosComparador?.calcular(registro);
    if (calculo?.valorUnitario != null) partes.push(`${moeda.format(calculo.valorUnitario)}/${calculo.unidadeBase}`);
    else if (registro.preco_centavos != null) partes.push(`${moeda.format(registro.preco_centavos / 100)} por pacote`);
    if (calculo?.quantidadePacotes > 1 && calculo.desembolsoCentavos != null) {
      const total = moeda.format(calculo.desembolsoCentavos / 100);
      partes.push(`${total} por ${calculo.quantidadePacotes} pacotes`);
    }
    if (registro.frete_status === "desconhecido") partes.push("Frete a confirmar");
    if (registro.data) partes.push(registro.data.split("-").reverse().join("/"));
    if (registro.tipo === "cotacao" && registro.validade && registro.validade < diaLocal.format(new Date())) partes.push("Vencida");
    if (registro.tipo === "cotacao" && !registro.confirmado) partes.push("Estimativa");
    return partes.filter(Boolean).join(" · ");
  }

  function historicoUrl(fornecedorId, insumoId, acao) {
    const query = new URLSearchParams({ insumo_id: insumoId, fornecedor: fornecedorId });
    if (acao) query.set("acao", acao);
    return `/custos-de-producao/?${query}`;
  }

  function cartaoProduto(produto, fornecedor, registros) {
    const linha = elemento("li");
    const titulo = elemento("strong", produto.nome);
    const categoria = elemento("p", categorias[produto.categoria], "receitas-nota");
    linha.append(titulo, categoria);
    for (const tipo of ["cotacao", "compra"]) {
      const ultimo = registros.find(registro => registro.tipo === tipo);
      if (ultimo) linha.append(elemento("p", rotuloRegistro(ultimo), "fornecedor-produto-preco"));
    }
    const acoes = elemento("div", "", "fornecedores-acoes");
    acoes.append(link("Histórico", historicoUrl(fornecedor.id, produto.id)), link("Adicionar cotação", historicoUrl(fornecedor.id, produto.id, "cotacao")),
      link("Registrar compra", historicoUrl(fornecedor.id, produto.id, "compra")));
    linha.append(acoes);

    const produtosOnline = new Map();
    for (const registro of registros) {
      const destino = links.url(registro.url_produto);
      if (destino && !produtosOnline.has(destino)) produtosOnline.set(destino, registro);
    }
    if (produtosOnline.size) {
      const online = elemento("details");
      const atalhos = elemento("div", "", "fornecedores-acoes");
      for (const [destino, registro] of produtosOnline) {
        const rotulo = [registro.marca, registro.variante, registro.vendedor].filter(Boolean).join(" · ");
        atalhos.append(link(rotulo || "Abrir link de compra", destino, true));
      }
      online.append(elemento("summary", "Links dos produtos"), atalhos);
      linha.append(online);
    }
    return linha;
  }

  function prepararVinculo(produtos) {
    const vinculados = new Set(produtos.map(produto => produto.id));
    const disponiveis = [...insumos.values()].filter(item => !vinculados.has(item.id)).sort((a, b) => colador.compare(a.nome, b.nome));
    formVinculo.elements.insumo_id.replaceChildren(new Option("Selecione um insumo", ""),
      ...disponiveis.map(item => new Option([item.nome, categorias[item.categoria]].filter(Boolean).join(" · "), item.id)));
    formVinculo.elements.insumo_id.disabled = !disponiveis.length;
    porId("salvar-vinculo").disabled = true;
    vinculoStatus.textContent = disponiveis.length ? "" : insumos.size
      ? "Todos os insumos cadastrados já estão vinculados." : "Cadastre um insumo em Custos de produção para vinculá-lo.";
    vinculo.open = false;
  }

  function mostrarFicha(id, focar = true) {
    const fornecedor = dados?.fornecedores.find(item => item.id === id);
    if (!fornecedor) {
      voltarParaLista(focar);
      return;
    }
    selecionado = id;
    atualizarEndereco();
    mostrarPainel(ficha);
    tituloFicha.textContent = fornecedor.nome;
    porId("fornecedor-ficha-tipo").textContent = tipos[fornecedor.tipo] ?? "";
    const informacoes = [
      ["Contato", fornecedor.contato], ["WhatsApp", fornecedor.whatsapp],
      ["Endereço", [fornecedor.endereco, fornecedor.bairro, fornecedor.cidade].filter(Boolean).join(" · ")],
      ["Observações", fornecedor.observacoes],
    ];
    porId("fornecedor-informacoes").replaceChildren(...informacoes.filter(([, texto]) => texto).map(([rotulo, texto]) => {
      const linha = elemento("div");
      linha.append(elemento("dt", rotulo), elemento("dd", texto));
      return linha;
    }));
    const atalhos = [["WhatsApp", links.whatsapp(fornecedor.whatsapp ?? fornecedor.contato)],
      ["Ver rota", links.rota(fornecedor)], ["Abrir site da loja", links.url(fornecedor.site)]];
    porId("fornecedor-links").replaceChildren(...atalhos.filter(([, destino]) => destino).map(([rotulo, destino]) => link(rotulo, destino, true)));

    const produtos = insumosDoFornecedor(id);
    const registros = dados.registros.filter(item => item.fornecedor_id === id)
      .sort((a, b) => (b.data ?? "").localeCompare(a.data ?? "") || (b.criado_em ?? "").localeCompare(a.criado_em ?? ""));
    porId("fornecedor-produtos").replaceChildren(...produtos.map(item => cartaoProduto(item, fornecedor,
      registros.filter(registro => registro.insumo_id === item.id))));
    porId("fornecedor-produtos-status").textContent = produtos.length ? "" : "Nenhum insumo vinculado.";
    prepararVinculo(produtos);
    if (focar) tituloFicha.focus();
  }

  function voltarParaLista(focar = true) {
    selecionado = null;
    atualizarEndereco();
    mostrarPainel(listagem);
    renderizarLista();
    if (focar) busca.focus();
  }

  function abrirEdicao(fornecedor) {
    if (ocupado || !dados) return;
    rascunho = { id: fornecedor?.id ?? crypto.randomUUID(), anterior: fornecedor?.versao ?? null };
    tentativa = null;
    for (const campo of campos) {
      form.elements[campo].value = fornecedor?.[campo] ?? "";
      form.elements[campo].setCustomValidity("");
    }
    porId("fornecedor-edicao-titulo").textContent = fornecedor ? "Editar fornecedor" : "Novo fornecedor";
    formStatus.textContent = status.textContent = "";
    mostrarPainel(edicao);
    form.elements.nome.focus();
  }

  async function carregar() {
    if (ocupado) return;
    definirOcupado(true);
    status.textContent = "Carregando fornecedores…";
    recarregar.hidden = true;
    try {
      const [catalogo, itens] = await Promise.all([auth.fornecedores(), auth.insumos()]);
      dados = catalogo;
      insumos = new Map(itens.map(item => [item.id, item]));
      status.textContent = "";
      if (selecionado) mostrarFicha(selecionado, false);
      else voltarParaLista(false);
    } catch (erro) {
      status.textContent = erro.message;
      recarregar.hidden = false;
    } finally {
      definirOcupado(false);
    }
  }

  function dadosForm() {
    const camposPreenchidos = Object.fromEntries(campos.map(campo => [campo, form.elements[campo].value.trim() || null]));
    const site = links.url(camposPreenchidos.site);
    const invalidos = [
      [!camposPreenchidos.nome, "nome", "Informe o nome da loja."],
      [camposPreenchidos.site && !site, "site", "Informe um endereço de site com HTTP ou HTTPS."],
      [camposPreenchidos.whatsapp && !links.whatsapp(camposPreenchidos.whatsapp), "whatsapp", "Informe um telefone válido com DDD."],
    ];
    const erro = invalidos.find(([invalido]) => invalido);
    if (erro) {
      const [, campo, mensagem] = erro;
      form.elements[campo].setCustomValidity(mensagem);
      form.elements[campo].reportValidity();
      return null;
    }
    return { ...rascunho, ...camposPreenchidos, site };
  }

  form.onsubmit = async evento => {
    evento.preventDefault();
    if (ocupado) return;
    const entradas = dadosForm();
    if (!entradas) return;
    const assinatura = JSON.stringify(entradas);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    definirOcupado(true);
    formStatus.textContent = "Salvando fornecedor…";
    try {
      dados = await auth.fornecedores("salvar_fornecedor", { ...entradas, operacao: tentativa.operacao });
      status.textContent = "Fornecedor salvo.";
    } catch (erro) {
      formStatus.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
      return;
    } finally {
      definirOcupado(false);
    }
    mostrarFicha(entradas.id);
  };

  formVinculo.onsubmit = async evento => {
    evento.preventDefault();
    if (ocupado || !selecionado || !formVinculo.elements.insumo_id.value) return;
    const fornecedorId = selecionado;
    definirOcupado(true);
    vinculoStatus.textContent = "Vinculando insumo…";
    try {
      dados = await auth.fornecedores("vincular", { fornecedor_id: fornecedorId, insumo_id: formVinculo.elements.insumo_id.value });
      status.textContent = "Insumo vinculado.";
    } catch (erro) {
      vinculoStatus.textContent = erro.message;
      return;
    } finally {
      definirOcupado(false);
    }
    mostrarFicha(fornecedorId);
  };

  recarregar.onclick = carregar;
  novo.onclick = () => abrirEdicao();
  busca.oninput = tipoFiltro.onchange = renderizarLista;
  porId("editar-fornecedor").onclick = () => abrirEdicao(dados?.fornecedores.find(item => item.id === selecionado));
  porId("cancelar-fornecedor").onclick = () => selecionado ? mostrarFicha(selecionado) : voltarParaLista();
  porId("voltar-fornecedores").onclick = () => voltarParaLista();
  porId("cancelar-vinculo").onclick = () => { vinculo.open = false; vinculo.querySelector("summary").focus(); };
  formVinculo.elements.insumo_id.onchange = () => { porId("salvar-vinculo").disabled = !formVinculo.elements.insumo_id.value; };
  form.oninput = evento => evento.target.setCustomValidity("");
  painel.hidden = false;
  carregar();
});
