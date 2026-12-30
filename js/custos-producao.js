document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const selecaoReceita = document.querySelector("#custo-receita");
  const selecaoPadrao = document.querySelector("#custo-padrao");
  const linksCustos = document.querySelectorAll("[data-custos-painel]");
  const listaInsumos = document.querySelector("#insumos-lista");
  const buscaInsumo = document.querySelector("#insumo-busca");
  const novoInsumo = document.querySelector("#novo-insumo");
  const editorInsumo = document.querySelector("#editar-insumo");
  const statusInsumo = document.querySelector("#insumo-status");
  const formInsumo = document.querySelector("#insumo-form");
  const formGastos = document.querySelector("#gastos-form");
  const formForno = document.querySelector("#forno-form");
  const materiaisReceita = document.querySelector("#materiais-receita");
  const modeloMaterial = document.querySelector("#modelo-material");
  const adicionarMaterial = document.querySelector("#adicionar-material");
  const selecionarFoto = globalThis.DoSimFotosProducao.configurar(document.querySelector("#foto-insumo"), "insumos");
  const status = document.querySelector("#custos-status");
  const recarregar = document.querySelector("#recarregar-custos");
  const camposForno = ["tempo_minutos", "preco_botijao", "capacidade_kg", "consumo_g_h"];
  const camposLegados = ["energia_por_receita", "materiais_por_receita", "embalagem_por_biscoito"];
  const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const custo = valor => valor == null ? "Pendente de preenchimento" : reais.format(valor);
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const numero = input => input.value === "" ? null : input.valueAsNumber;
  const modeloPadroes = globalThis.DoSimProductionPatterns;
  const modeloCustos = globalThis.DoSimDirectCosts;
  const categorias = { ingrediente: "Ingrediente", material: "Material de produção", embalagem: "Embalagem" };
  const chave = modeloCustos.chaveInsumo;
  let receitas, gastos, insumos, lotes, forno, padroes, idInsumo, insumoEmEdicao, tentativa;
  let catalogo = new Map();
  let ocupado = false;

  function mostrarPainel() {
    const pagina = location.hash.slice(1) || "custo-por-receita";
    if (pagina !== "custo-por-receita" && pagina !== "precos-de-compra") return;
    for (const link of linksCustos) {
      const id = link.dataset.custosPainel;
      document.getElementById(id).hidden = id !== pagina;
      if (id === pagina) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }

  function definirOcupado(valor) {
    ocupado = valor;
    formInsumo.inert = ocupado || !insumos;
    formGastos.inert = ocupado || !gastos || !insumos || !selecaoReceita.value;
    formForno.inert = ocupado || !forno;
    selecaoReceita.disabled = ocupado || !receitas?.length;
    selecaoPadrao.disabled = ocupado || !receitas?.length || !padroes?.length;
    novoInsumo.disabled = buscaInsumo.disabled = listaInsumos.inert = ocupado || !insumos;
    recarregar.disabled = ocupado;
  }

  function compraCompleta(compra) {
    return compra?.quantidade > 0 && Boolean(compra.unidade) && Number.isFinite(compra.preco);
  }

  function descreverCompra(compra) {
    if (!compra) return "Preço a cadastrar";
    if (!compraCompleta(compra)) return "Compra incompleta";
    return `${quantidades.format(compra.quantidade)} ${compra.unidade} · ${reais.format(compra.preco)}`;
  }

  function contarReceitas(total) {
    return total ? `Em ${total} ${total === 1 ? "receita" : "receitas"}` : "";
  }

  function montarCatalogo() {
    catalogo = new Map((insumos ?? []).map(compra => [chave(compra.nome), { nome: compra.nome, compra, receitas: new Set() }]));
    for (const receita of receitas ?? []) {
      for (const { nome } of receita.ingredientes) {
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
    botao.textContent = !entrada.compra ? "Cadastrar preço" : compraCompleta(entrada.compra) ? "Atualizar preço" : "Completar compra";
    botao.onclick = () => abrirInsumo(entrada);
    return botao;
  }

  function renderizarCatalogo() {
    const filtro = chave(buscaInsumo.value);
    const entradas = insumos ? [...catalogo.entries()].filter(([codigo]) => codigo.includes(filtro)).map(([, entrada]) => entrada) : [];
    entradas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    listaInsumos.replaceChildren(...entradas.map(entrada => {
      const linha = document.createElement("li");
      const detalhes = document.createElement("div");
      const nome = document.createElement("strong");
      const uso = document.createElement("p");
      const compra = document.createElement("p");
      nome.textContent = entrada.nome;
      uso.className = "receitas-nota";
      const categoria = categorias[entrada.compra?.categoria] ?? (entrada.receitas.size ? "Ingrediente" : "Categoria a informar");
      uso.textContent = [categoria, contarReceitas(entrada.receitas.size)].filter(Boolean).join(" · ");
      compra.textContent = descreverCompra(entrada.compra);
      detalhes.append(nome, uso);
      linha.append(detalhes, compra, botaoDeCompra(entrada));
      return linha;
    }));
    texto("insumos-estado", !insumos ? "Os preços de compra estão indisponíveis."
      : entradas.length ? "" : filtro ? "Nenhum insumo encontrado." : "Nenhum insumo cadastrado.");
  }

  function opcoesDeInsumo(categoria) {
    return (insumos ?? []).filter(item => item.categoria === categoria && (categoria !== "embalagem" || item.unidade === "un"));
  }

  function preencherOpcoes(select, padrao, opcoes, valor) {
    select.replaceChildren(...padrao, ...opcoes.map(item => new Option(item.nome, item.id)));
    if (valor && !Array.from(select.options).some(opcao => opcao.value === valor)) {
      select.add(new Option("Insumo precisa ser recategorizado", valor));
    }
    select.value = valor;
  }

  function atualizarEmbalagem() {
    const selecao = formGastos.elements.embalagem;
    const comEmbalagem = Boolean(selecao.value && selecao.value !== "sem");
    document.querySelector("#rendimento-embalagem").hidden = !comEmbalagem;
    formGastos.elements.unidades_por_embalagem.disabled = !comEmbalagem;
    formGastos.elements.unidades_por_embalagem.required = comEmbalagem;
  }

  function atualizarMateriais() {
    const semMateriais = formGastos.elements.sem_materiais.checked;
    materiaisReceita.hidden = semMateriais;
    for (const campo of materiaisReceita.querySelectorAll("input, select, button")) campo.disabled = semMateriais;
    adicionarMaterial.disabled = semMateriais || materiaisReceita.childElementCount >= 100 || !opcoesDeInsumo("material").length;
  }

  function incluirMaterial(item = {}, focar = false) {
    const linha = modeloMaterial.content.firstElementChild.cloneNode(true);
    const selecao = linha.querySelector('[data-material="insumo_id"]');
    const unidade = linha.querySelector('[data-material="unidade"]');
    unidade.replaceChildren(...Array.from(formInsumo.elements.unidade.options, opcao => opcao.cloneNode(true)));
    preencherOpcoes(selecao, [new Option("Selecione", "")], opcoesDeInsumo("material"), item.insumo_id ?? "");
    unidade.value = item.unidade ?? "";
    linha.querySelector('[data-material="quantidade"]').value = item.quantidade ?? "";
    linha.querySelector("button").onclick = () => {
      linha.remove();
      atualizarMateriais();
      adicionarMaterial.focus();
    };
    materiaisReceita.append(linha);
    atualizarMateriais();
    if (focar) selecao.focus();
  }

  function atualizarVinculos() {
    const embalagem = formGastos.elements.embalagem;
    preencherOpcoes(embalagem, [new Option("Pendente de preenchimento", ""), new Option("Sem embalagem", "sem")],
      opcoesDeInsumo("embalagem"), embalagem.value);
    for (const selecao of materiaisReceita.querySelectorAll('[data-material="insumo_id"]')) {
      preencherOpcoes(selecao, [new Option("Selecione", "")], opcoesDeInsumo("material"), selecao.value);
    }
    atualizarMateriais();
    atualizarEmbalagem();
  }

  function preencherConsumo(configuracao, padrao) {
    const { embalagem, materiais, fornadas_por_receita } = configuracao ?? {};
    formGastos.elements.fornadas_por_receita.value = fornadas_por_receita ?? "";
    document.querySelector("#tempo-forno-padrao").hidden = !padrao;
    formGastos.elements.tempo_forno_minutos.disabled = !padrao;
    formGastos.elements.tempo_forno_minutos.value = configuracao?.tempo_forno_minutos ?? "";
    formGastos.elements.unidades_por_embalagem.value = embalagem?.unidades_por_embalagem ?? "";
    preencherOpcoes(formGastos.elements.embalagem, [new Option("Pendente de preenchimento", ""), new Option("Sem embalagem", "sem")],
      opcoesDeInsumo("embalagem"), embalagem?.sem_embalagem ? "sem" : (embalagem?.insumo_id ?? ""));
    atualizarEmbalagem();
    materiaisReceita.replaceChildren();
    formGastos.elements.sem_materiais.checked = Array.isArray(materiais) && materiais.length === 0;
    for (const item of materiais ?? []) incluirMaterial(item);
    atualizarMateriais();
  }

  function preencherForno() {
    for (const campo of camposForno) formForno.elements[campo].value = forno?.[campo] ?? "";
  }

  function renderizarCusto(atualizarFormulario = false) {
    const receita = receitas?.find(item => item.id === selecaoReceita.value);
    const padrao = padroes?.find(item => item.id === selecaoPadrao.value);
    const extras = gastos?.find(item => item.receita_id === receita?.id && (item.padrao_id ?? null) === (padrao?.id ?? null)) ?? {};
    document.querySelector("#custo-resultado").hidden = !receita;
    document.querySelector("#consumo-receita").hidden = !receita;
    document.querySelector("#custos-sem-receita").hidden = receitas?.length !== 0;
    texto("custo-fornada", custo(modeloCustos.custoFornada(forno)));
    if (atualizarFormulario) preencherConsumo(extras.configuracao, padrao);
    texto("gastos-nome", receita ? `${receita.nome} · ${modeloPadroes.label(padrao)}` : "Selecione uma receita para registrar seus gastos.");
    formGastos.inert = ocupado || !gastos || !insumos || !receita;
    if (!receita) return;

    const dados = modeloCustos.calcularPadrao(receita, padrao, lotes, insumos ?? [], extras.configuracao, forno);
    const { producao } = dados;
    const aguardando = producao?.productionCount === 0;
    texto("custo-ingredientes", custo(dados.ingredientesPorReceita));
    texto("custo-materiais", custo(dados.materiaisPorReceita));
    texto("custo-gas", custo(dados.gasPorReceita));
    texto("custo-embalagem", custo(dados.embalagemPorBiscoito));
    texto("custo-total-receita", custo(dados.porReceita));
    texto("custo-yield", aguardando ? "Aguardando primeira produção" : (producao ? decimal.format(producao.yieldPerRecipe) : "Indisponível"));
    texto("custo-biscoito-sem-embalagem", aguardando ? "—" : custo(dados.porBiscoitoSemEmbalagem));
    texto("custo-direto-biscoito", aguardando ? "—" : custo(dados.porBiscoito));
    document.querySelector("#custo-legado").hidden = camposLegados.every(campo => extras[campo] == null);
    for (const campo of camposLegados) texto(`legado-${campo}`, custo(extras[campo]));
    let amostra = "Rendimento do Diário de produção indisponível.";
    if (aguardando) amostra = "Registre um lote concluído dessa receita e desse padrão no Diário de produção.";
    if (producao?.productionCount) {
      const quantidadeLotes = `${producao.productionCount} ${producao.productionCount === 1 ? "lote" : "lotes"}`;
      const data = producao.latestDate ? ` Último lote em ${producao.latestDate.split("-").reverse().join("/")}.` : "";
      amostra = `${quantidadeLotes}, ${decimal.format(producao.recipeCount)} receitas equivalentes e ${decimal.format(producao.sellableCount)} biscoitos vendáveis.${data}`;
    }
    texto("custo-rendimento", amostra);

    const lista = document.querySelector("#custos-ingredientes-lista");
    lista.replaceChildren();
    for (const item of dados.itens) {
      const linha = document.createElement("div");
      const nome = document.createElement("dt");
      const quantidade = document.createElement("small");
      const valor = document.createElement("dd");
      const compra = document.createElement("small");
      nome.textContent = item.nome;
      quantidade.className = compra.className = "receita-ingrediente-marca";
      quantidade.textContent = item.quantidade == null ? "Quantidade a informar em Receitas" : `${quantidades.format(item.quantidade)} ${item.unidade}`;
      nome.append(quantidade);
      valor.textContent = custo(item.custo);
      const entrada = catalogo.get(chave(item.nome));
      if (insumos && entrada) {
        compra.textContent = descreverCompra(item.compra);
        if (item.compra && compraCompleta(item.compra) && item.custo == null && item.quantidade != null) {
          compra.textContent += " · confira as unidades";
        } else if (!item.compra && entrada.compra) {
          compra.textContent = `Cadastrado como ${categorias[entrada.compra.categoria].toLocaleLowerCase("pt-BR")}`;
        }
        valor.append(compra, botaoDeCompra(entrada));
      }
      linha.append(nome, valor);
      lista.append(linha);
    }
    document.querySelector("#custos-ingredientes-vazio").hidden = Boolean(dados.itens.length);
  }

  function abrirInsumo(entrada) {
    if (ocupado || !insumos) return;
    if (location.hash !== "#precos-de-compra") location.hash = "precos-de-compra";
    mostrarPainel();
    insumoEmEdicao = entrada?.compra;
    idInsumo = insumoEmEdicao?.id ?? crypto.randomUUID();
    formInsumo.reset();
    statusInsumo.textContent = "";
    formInsumo.elements.nome.setCustomValidity("");
    formInsumo.elements.nome.value = entrada?.nome ?? "";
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

  function fecharInsumo() {
    editorInsumo.hidden = true;
    selecionarFoto(undefined);
    if (!buscaInsumo.disabled) buscaInsumo.focus();
  }

  async function carregar() {
    if (ocupado) return;
    definirOcupado(true);
    fecharInsumo();
    status.textContent = "Carregando informações de produção…";
    const id = selecaoReceita.value;
    const padraoId = selecaoPadrao.value;
    const dados = await Promise.allSettled([auth.receitas(), auth.custosProducao(), auth.insumos(), auth.producao(), auth.forno(), auth.padroesProducao()]);
    [receitas, gastos, insumos, lotes, forno] = dados.map(resultado => resultado.value);
    if (dados[5].status === "fulfilled") padroes = dados[5].value;
    const erro = dados.find(resultado => resultado.status === "rejected");
    status.textContent = erro?.reason.message ?? "";
    recarregar.hidden = !erro;
    selecaoReceita.replaceChildren(...(receitas ?? []).map(item => new Option(item.nome, item.id)));
    if (receitas?.some(item => item.id === id)) selecaoReceita.value = id;
    selecaoPadrao.replaceChildren(new Option("Espessura não informada · Histórico", ""), ...(padroes ?? []).map(padrao => new Option(
      modeloPadroes.label(padrao), padrao.id
    )));
    if (padroes?.some(padrao => padrao.id === padraoId)) selecaoPadrao.value = padraoId;
    montarCatalogo();
    preencherForno();
    renderizarCusto(true);
    definirOcupado(false);
  }

  async function gravar(api, valores, atualizar, feedback = status) {
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    definirOcupado(true);
    feedback.textContent = "Salvando…";
    try {
      atualizar(await api({ ...valores, operacao: tentativa.operacao }));
      renderizarCusto();
      feedback.textContent = "Dados salvos.";
    } catch (erro) {
      feedback.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      definirOcupado(false);
    }
  }

  selecaoReceita.onchange = () => renderizarCusto(true);
  selecaoPadrao.onchange = () => renderizarCusto(true);
  window.addEventListener("hashchange", mostrarPainel);
  buscaInsumo.oninput = renderizarCatalogo;
  novoInsumo.onclick = () => abrirInsumo();
  document.querySelector("#cancelar-insumo").onclick = fecharInsumo;
  formGastos.elements.embalagem.onchange = atualizarEmbalagem;
  formGastos.elements.sem_materiais.onchange = atualizarMateriais;
  adicionarMaterial.onclick = () => incluirMaterial({}, true);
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
      quantidade: numero(formInsumo.elements.quantidade), preco: numero(formInsumo.elements.preco),
    }, lista => {
      insumos = lista;
      insumoEmEdicao = insumos.find(insumo => insumo.id === idInsumo);
      texto("insumo-editor-titulo", insumoEmEdicao.nome);
      selecionarFoto(insumoEmEdicao.id);
      montarCatalogo();
      atualizarVinculos();
    }, statusInsumo);
  };
  formGastos.onsubmit = event => {
    event.preventDefault();
    if (ocupado || !selecaoReceita.value) return;
    const receita = selecaoReceita.value;
    const padrao_id = selecaoPadrao.value || null;
    const anterior = gastos.find(item => item.receita_id === receita && (item.padrao_id ?? null) === padrao_id)?.versao ?? null;
    const materiais = Array.from(materiaisReceita.children, linha => ({
      insumo_id: linha.querySelector('[data-material="insumo_id"]').value,
      quantidade: numero(linha.querySelector('[data-material="quantidade"]')),
      unidade: linha.querySelector('[data-material="unidade"]').value,
    }));
    const embalagem = formGastos.elements.embalagem.value;
    const configuracao = {
      fornadas_por_receita: numero(formGastos.elements.fornadas_por_receita),
      materiais: formGastos.elements.sem_materiais.checked ? [] : (materiais.length ? materiais : null),
      embalagem: embalagem === "sem" ? { sem_embalagem: true } : (embalagem ? {
        insumo_id: embalagem, unidades_por_embalagem: numero(formGastos.elements.unidades_por_embalagem),
      } : null),
    };
    if (padrao_id) configuracao.tempo_forno_minutos = numero(formGastos.elements.tempo_forno_minutos);
    gravar(auth.custosProducao, { receita, anterior, configuracao, ...(padrao_id ? { padrao_id } : {}) }, lista => { gastos = lista; });
  };
  formForno.onsubmit = event => {
    event.preventDefault();
    if (ocupado || !forno) return;
    const valores = { anterior: forno.versao };
    for (const campo of camposForno) valores[campo] = numero(formForno.elements[campo]);
    gravar(auth.forno, valores, atual => { forno = atual; });
  };

  document.querySelector("[data-custos-producao]").hidden = false;
  mostrarPainel();
  carregar();
});
