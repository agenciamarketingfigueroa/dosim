document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }
  const listaInsumos = document.querySelector("#insumos-lista");
  const buscaInsumo = document.querySelector("#insumo-busca");
  const filtroCategoria = document.querySelector("#insumo-categoria-filtro");
  const novoInsumo = document.querySelector("#novo-insumo");
  const editorInsumo = document.querySelector("#editar-insumo");
  const statusInsumo = document.querySelector("#insumo-status");
  const formInsumo = document.querySelector("#insumo-form");
  const formForno = document.querySelector("#forno-form");
  const selecionarFoto = globalThis.DoSimFotosProducao.configurar(document.querySelector("#foto-insumo"), "insumos");
  const status = document.querySelector("#custos-status");
  const recarregar = document.querySelector("#recarregar-custos");
  const camposForno = ["tempo_minutos", "preco_botijao", "capacidade_kg", "consumo_g_h", "preheat_minutes"];
  const fotos = globalThis.DoSimFotosProducao.criarMiniaturas();
  const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const custo = valor => valor == null ? "Pendente de preenchimento" : reais.format(valor);
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const numero = input => input.value === "" ? null : input.valueAsNumber;
  const modeloCustos = globalThis.DoSimDirectCosts;
  const categorias = { ingrediente: "Ingrediente", material: "Material de produção", embalagem: "Embalagem" };
  const chave = modeloCustos.chaveInsumo;
  let receitas, insumos, forno, idInsumo, insumoEmEdicao, tentativa;
  const parametros = new URLSearchParams(location.search);
  let insumoInicial = parametros.get("insumo");
  let fichaInicial = parametros.get("insumo_id");
  let catalogo = new Map();
  let ocupado = false;
  const fornecedores = globalThis.DoSimCustosFornecedores.configurar({
    insumoAtual: id => insumos?.find(item => item.id === id),
    editarCadastro: id => {
      const entrada = [...catalogo.values()].find(item => item.compra?.id === id);
      if (entrada) abrirInsumo(entrada);
    },
    descreverCusto: descreverCompra,
    celulasDaCompra,
    sincronizarInsumos: async () => {
      insumos = await auth.insumos();
      montarCatalogo();
    },
    aoFiltrar: renderizarCatalogo,
  });
  document.addEventListener("dosim-foto-atualizada", event => {
    if (event.detail.tipo !== "insumos") return;
    fotos.invalidar("insumos", event.detail.id);
    renderizarCatalogo();
  });

  function definirOcupado(valor) {
    ocupado = valor;
    formInsumo.inert = ocupado || !insumos;

    formForno.inert = ocupado || !forno;
    novoInsumo.disabled = buscaInsumo.disabled = filtroCategoria.disabled = listaInsumos.inert = ocupado || !insumos;
    recarregar.disabled = ocupado;
  }

  function compraCompleta(compra) {
    return compra?.quantidade > 0 && Boolean(compra.unidade) && Number.isFinite(compra.preco);
  }

  function valoresDaCompra(compra) {
    if (!compra) return {};
    const quantidade = compra.quantidade > 0 ? `${quantidades.format(compra.quantidade)} ${compra.unidade}` : null;
    const preco = compra.preco == null ? null : reais.format(compra.preco);
    const fatores = { kg: [1000, "g"], l: [1000, "ml"] };
    const [fator, unidade] = fatores[compra.unidade] ?? [1, compra.unidade];
    const unitario = compraCompleta(compra) ? `${reais.format(compra.preco / (compra.quantidade * fator))}/${unidade}` : null;
    return { quantidade, preco, unitario };
  }

  function descreverCompra(compra) {
    if (!compra) return "Preço a cadastrar";
    const { quantidade, preco, unitario } = valoresDaCompra(compra);
    return [quantidade ?? "Quantidade pendente", preco ? `Custo atual ${preco}` : "Preço pendente",
      unitario ?? "Custo por medida pendente"].join(" · ");
  }

  function celulasDaCompra(compra) {
    const { quantidade, preco, unitario } = valoresDaCompra(compra);
    const lista = document.createElement("dl");
    lista.className = "custos-insumo-valores";
    for (const [rotulo, valor] of [["Quantidade", quantidade], ["Custo atual", preco], ["Por medida", unitario]]) {
      const celula = document.createElement("div");
      const titulo = document.createElement("dt");
      const dado = document.createElement("dd");
      titulo.textContent = rotulo;
      dado.textContent = valor ?? "Pendente";
      if (valor == null) dado.className = "receitas-nota";
      celula.append(titulo, dado);
      lista.append(celula);
    }
    return lista;
  }

  function contarReceitas(total) {
    return total ? `Em ${total} ${total === 1 ? "receita" : "receitas"}` : "";
  }

  function montarCatalogo() {
    catalogo = new Map((insumos ?? []).map(compra => [chave(compra.nome), { nome: compra.nome, compra, receitas: new Set() }]));
    for (const receita of receitas ?? []) {
      const finalizacao = modeloCustos.recipeFinishing(receita);
      for (const { nome } of [...receita.ingredientes, ...(finalizacao ? [{ nome: finalizacao.insumo }] : [])]) {
        const codigo = chave(nome);
        if (!catalogo.has(codigo)) catalogo.set(codigo, { nome, receitas: new Set() });
        catalogo.get(codigo).receitas.add(receita.id);
      }
    }
    const sugestoes = [...catalogo.values()].filter(entrada => entrada.receitas.size).map(entrada => entrada.nome);
    document.querySelector("#nomes-ingredientes").replaceChildren(...sugestoes.sort().map(nome => new Option(nome, nome)));
    renderizarCatalogo();
  }

  function botaoDeCompra(entrada) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "order-action";
    botao.textContent = entrada.compra ? "Ver ficha" : "Cadastrar insumo";
    botao.onclick = () => {
      if (!entrada.compra) abrirInsumo(entrada);
      else {
        fecharInsumo(false);
        fornecedores.abrir(entrada.compra.id);
      }
    };
    return botao;
  }

  function renderizarCatalogo() {
    const filtro = chave(buscaInsumo.value);
    const entradas = insumos ? [...catalogo.values()].filter(entrada => {
      const textoBusca = chave(entrada.nome + " " + (entrada.compra?.marca ?? ""));
      const categoria = entrada.compra?.categoria ?? (entrada.receitas.size ? "ingrediente" : "");
      return textoBusca.includes(filtro) && (!filtroCategoria.value || categoria === filtroCategoria.value)
        && fornecedores.passarFiltro(entrada.compra?.id);
    }) : [];
    entradas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    listaInsumos.replaceChildren(...entradas.map(entrada => {
      const linha = document.createElement("li");
      const detalhes = document.createElement("div");
      const nome = document.createElement("strong");
      const miniatura = fotos.botao("insumos", entrada.compra?.id, entrada.nome, () => abrirInsumo(entrada));
      const uso = document.createElement("p");
      nome.textContent = `${entrada.nome} · ${entrada.compra?.marca || "Marca pendente"}`;
      uso.className = "receitas-nota";
      const categoria = categorias[entrada.compra?.categoria] ?? (entrada.receitas.size ? "Ingrediente" : "Categoria a informar");
      uso.textContent = [categoria, contarReceitas(entrada.receitas.size)].filter(Boolean).join(" · ");
      detalhes.append(nome, uso);
      linha.append(miniatura, detalhes, celulasDaCompra(entrada.compra), botaoDeCompra(entrada));
      return linha;
    }));
    fornecedores.mostrarResumo(entradas.flatMap(entrada => entrada.compra ? [entrada.compra] : []));
    texto("insumos-estado", !insumos ? "Os preços de compra estão indisponíveis."
      : entradas.length ? "" : catalogo.size ? "Nenhum insumo nos filtros atuais." : "Nenhum insumo cadastrado.");
  }

  function preencherForno() {
    for (const campo of camposForno) formForno.elements[campo].value = forno?.[campo] ?? "";
  }

  function mostrarCustoDoForno() {
    texto("custo-fornada", custo(modeloCustos.custoFornada(forno)));
    const pre = forno?.preheat_minutes === 0 ? 0 : forno?.preheat_minutes == null ? null : modeloCustos.custoFornada({ ...forno, tempo_minutos: forno.preheat_minutes });
    const assar = modeloCustos.custoFornada(forno);
    texto("custo-preaquecimento", custo(pre));
    texto("custo-gas-sessao", custo(pre != null && assar != null ? pre + assar : null));
  }

  function abrirInsumo(entrada) {
    if (ocupado || !insumos || !fornecedores.fechar(false)) return;
    insumoEmEdicao = entrada?.compra;
    idInsumo = insumoEmEdicao?.id ?? crypto.randomUUID();
    formInsumo.reset();
    statusInsumo.textContent = "";
    formInsumo.elements.nome.setCustomValidity("");
    formInsumo.elements.nome.value = entrada?.nome ?? "";
    formInsumo.elements.marca.value = insumoEmEdicao?.marca ?? "";
    formInsumo.elements.categoria.value = insumoEmEdicao?.categoria ?? (entrada?.receitas.size ? "ingrediente" : "");
    for (const campo of ["quantidade", "unidade", "preco"]) formInsumo.elements[campo].value = insumoEmEdicao?.[campo] ?? "";
    texto("insumo-editor-titulo", entrada?.nome ?? "Novo insumo");
    texto("insumo-contexto", entrada?.receitas.size
      ? `${contarReceitas(entrada.receitas.size)}. O nome do ingrediente vincula o preço ao caderninho.`
      : "Informe a quantidade total comprada e o preço pago.");
    editorInsumo.hidden = false;
    selecionarFoto(insumoEmEdicao?.id);
    const campoInicial = entrada?.compra ? "preco" : entrada ? "quantidade" : "nome";
    formInsumo.elements[campoInicial].focus();
  }

  function fecharInsumo(focar = true) {
    editorInsumo.hidden = true;
    selecionarFoto(undefined);
    if (focar && !buscaInsumo.disabled) buscaInsumo.focus();
  }

  async function carregar() {
    if (ocupado) return;
    definirOcupado(true);
    fecharInsumo(false);
    fornecedores.fechar(false);
    status.textContent = "Carregando informações de produção…";
    const [resultadoReceitas, resultadoInsumos, resultadoForno] = await Promise.allSettled([
      auth.receitas(), auth.insumos(), auth.forno(), fornecedores.carregar(),
    ]);
    const dados = [resultadoReceitas, resultadoInsumos, resultadoForno];
    [receitas, insumos, forno] = dados.map(resultado => resultado.value);
    const erro = dados.find(resultado => resultado.status === "rejected");
    status.textContent = erro?.reason.message ?? "";
    recarregar.hidden = !erro;
    montarCatalogo();
    preencherForno();
    mostrarCustoDoForno();
    definirOcupado(false);
    if (fichaInicial && insumos) {
      fornecedores.abrir(fichaInicial, { fornecedor: parametros.get("fornecedor"), acao: parametros.get("acao") });
      fichaInicial = null;
    } else if (insumoInicial && insumos) {
      const entrada = catalogo.get(chave(insumoInicial));
      if (entrada) abrirInsumo(entrada);
      insumoInicial = null;
    }
  }

  async function gravar(api, valores, atualizar, feedback = status) {
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    definirOcupado(true);
    feedback.textContent = "Salvando…";
    try {
      atualizar(await api({ ...valores, operacao: tentativa.operacao }));
      mostrarCustoDoForno();
      feedback.textContent = "Dados salvos.";
    } catch (erro) {
      feedback.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      definirOcupado(false);
    }
  }

  buscaInsumo.oninput = renderizarCatalogo;
  novoInsumo.onclick = () => abrirInsumo();
  document.querySelector("#cancelar-insumo").onclick = () => fecharInsumo();
  recarregar.onclick = carregar;
  formInsumo.elements.nome.oninput = () => formInsumo.elements.nome.setCustomValidity("");
  formInsumo.onsubmit = event => {
    event.preventDefault();
    if (ocupado) return;
    const input = formInsumo.elements.nome;
    const nome = input.value.trim();
    if (!nome) {
      input.setCustomValidity("Informe o nome do insumo.");
      input.reportValidity();
      return;
    }
    const cadastrado = catalogo.get(chave(nome))?.compra;
    if (cadastrado && cadastrado.id !== idInsumo) {
      input.setCustomValidity("Este insumo já está na lista. Use Atualizar preço no cadastro existente.");
      input.reportValidity();
      return;
    }
    gravar(auth.insumos, {
      insumo: idInsumo, anterior: insumoEmEdicao?.versao ?? null, nome,
      unidade: formInsumo.elements.unidade.value, categoria: formInsumo.elements.categoria.value,
      marca: formInsumo.elements.marca.value.trim(),
      quantidade: numero(formInsumo.elements.quantidade), preco: numero(formInsumo.elements.preco),
    }, lista => {
      insumos = lista;
      insumoEmEdicao = insumos.find(insumo => insumo.id === idInsumo);
      texto("insumo-editor-titulo", insumoEmEdicao.nome);
      selecionarFoto(insumoEmEdicao.id);
      montarCatalogo();
    }, statusInsumo);
  };
  formForno.onsubmit = event => {
    event.preventDefault();
    if (ocupado || !forno) return;
    const valores = { anterior: forno.versao, preaquecimento_informado: true };
    for (const campo of camposForno) valores[campo] = numero(formForno.elements[campo]);
    gravar(auth.forno, valores, atual => { forno = atual; });
  };

  document.querySelector("[data-custos-producao]").hidden = false;
  carregar();
});
