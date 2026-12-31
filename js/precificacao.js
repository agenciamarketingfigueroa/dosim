document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const porId = id => document.getElementById(id);
  const texto = (id, valor) => { porId(id).textContent = valor; };
  const produto = porId("custo-produto");
  const sabor = porId("custo-sabor");
  const resultado = porId("custo-resultado");
  const status = porId("custos-status");
  const recarregar = porId("recarregar-custos");
  const embalagem = porId("precificacao-embalagem");
  const unidadesEmbalagem = porId("precificacao-unidades-embalagem");
  const preco = porId("precificacao-preco");
  const quantidade = porId("precificacao-quantidade");
  const simulacaoEmbalagem = porId("simulacao-embalagem");
  const simulacaoVenda = porId("simulacao-venda");
  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const percentual = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
  const custo = valor => Number.isFinite(valor) ? moeda.format(valor) : "Pendente de preenchimento";
  const numero = input => input.value && input.validity.valid ? input.valueAsNumber : null;
  const familias = new Map([["biscoitos", "Biscoitos"]]);
  const consultas = {
    receitas: ["receitas", "fichas técnicas"],
    gastos: ["custosProducao", "consumo de produção"],
    insumos: ["insumos", "preços dos insumos"],
    lotes: ["producao", "Diário de Produção"],
    forno: ["forno", "parâmetros do forno"],
    padroes: ["padroesProducao", "padrões de produção"],
    sessoes: ["sessoesForno", "sessões do forno"],
  };
  const producao = globalThis.DoSimProductionPatterns;
  const modelo = globalThis.DoSimDirectCosts;
  const parametros = new URLSearchParams(location.search);
  const receitaAtual = () => fontes.receitas?.find(item => item.id === sabor.value
    && (item.categoria_produto ?? "biscoitos") === produto.value);
  let fontes = {};
  let ocupado = false;
  let custoVenda = null;
  let custoVendaParcial = false;
  let custoVendaEstimado = false;
  let apresentacao = "";

  function sincronizarURL() {
    const url = new URL(location.href);
    if (produto.value) url.searchParams.set("produto", produto.value);
    else url.searchParams.delete("produto");
    if (sabor.value) url.searchParams.set("receita", sabor.value);
    else url.searchParams.delete("receita");
    history.replaceState(null, "", url);
  }

  function saborDaFicha(receita) {
    const nome = receita.sabor || receita.nome;
    const chave = producao.saborKey(nome);
    if (receita.sabor || producao.SABORES.some(opcao => producao.saborKey(opcao) === chave)) return nome;
    const vinculados = new Map();
    for (const lote of fontes.lotes ?? []) {
      if (lote.receita_id !== receita.id || !lote.sabor) continue;
      vinculados.set(producao.saborKey(lote.sabor), producao.flavorLabel(lote.sabor));
    }
    return vinculados.size === 1 ? vinculados.values().next().value : nome;
  }

  function preencherSabores(idAnterior) {
    const fichas = (fontes.receitas ?? []).filter(item => (item.categoria_produto ?? "biscoitos") === produto.value);
    sabor.replaceChildren(new Option("Selecione o sabor", ""),
      ...fichas.map(item => new Option(item.nome, item.id)));
    sabor.value = fichas.some(item => item.id === idAnterior) ? idAnterior : "";
    const semReceita = porId("custos-sem-receita");
    semReceita.hidden = !fontes.receitas || fichas.length > 0;
    semReceita.textContent = "Cadastre uma ficha desta categoria no caderninho de Receitas.";
    sabor.disabled = ocupado || !fichas.length;
  }

  function preencherEmbalagem(cadastrada) {
    const itens = (fontes.insumos ?? []).filter(item => item.categoria === "embalagem" && item.unidade === "un");
    const atual = cadastrada?.sem_embalagem ? "sem" : (cadastrada?.insumo_id ?? "");
    embalagem.replaceChildren(new Option("Selecione a embalagem", ""), new Option("Sem embalagem", "sem"),
      ...itens.map(item => new Option(item.nome, item.id)));
    if (atual && atual !== "sem" && !itens.some(item => item.id === atual)) {
      embalagem.add(new Option("Embalagem cadastrada indisponível", atual));
    }
    embalagem.value = atual;
    unidadesEmbalagem.value = cadastrada?.unidades_por_embalagem ?? "";
  }

  function lerEmbalagem() {
    if (embalagem.value === "sem") return { sem_embalagem: true };
    if (!embalagem.value) return null;
    return { insumo_id: embalagem.value, unidades_por_embalagem: numero(unidadesEmbalagem) };
  }

  function atualizarVenda() {
    const valor = numero(preco);
    const unidades = numero(quantidade);
    texto("precificacao-margem", valor == null ? "—" : custoVenda == null || custoVendaParcial
      ? "Custo total pendente" : percentual.format((valor - custoVenda) / valor) + (custoVendaEstimado ? " · estimada" : ""));
    texto("precificacao-custo-encomenda", unidades == null ? "—" : custoVenda == null
      ? "Custo pendente" : custo(custoVenda * unidades) + (custoVendaParcial ? " · parcial" : custoVendaEstimado ? " · estimado" : ""));
  }

  function limparVenda() {
    preco.value = "";
    quantidade.value = "";
  }

  function mostrarLista(id, itens) {
    porId(id).hidden = !itens.length;
    const lista = porId(id + "-lista");
    lista.replaceChildren(...[...new Set(itens)].map(item => {
      const linha = document.createElement("li");
      linha.textContent = item;
      return linha;
    }));
  }

  function renderizarIngredientes(itens) {
    const lista = porId("custos-ingredientes-lista");
    lista.replaceChildren(...itens.map(item => {
      const linha = document.createElement("div");
      const nome = document.createElement("dt");
      const quantidadeUsada = document.createElement("small");
      const valor = document.createElement("dd");
      nome.textContent = item.nome;
      quantidadeUsada.className = "receita-ingrediente-marca";
      quantidadeUsada.textContent = item.quantidade == null
        ? "Quantidade a informar em Receitas"
        : quantidades.format(item.quantidade) + " " + item.unidade;
      nome.append(quantidadeUsada);
      valor.textContent = custo(item.custo);
      if (fontes.insumos && (!item.compra || item.compra.preco == null || item.compra.quantidade == null)) {
        const atalho = document.createElement("a");
        atalho.className = "receita-ingrediente-marca";
        atalho.href = "/custos-de-producao/?insumo=" + encodeURIComponent(item.nome);
        atalho.textContent = "Preencher em Custos";
        valor.append(atalho);
      }
      linha.append(nome, valor);
      return linha;
    }));
    porId("custos-ingredientes-vazio").hidden = Boolean(itens.length);
  }

  function renderizarCusto(recarregarEmbalagem = false) {
    const receita = receitaAtual();
    resultado.hidden = !receita;
    simulacaoEmbalagem.inert = simulacaoVenda.inert = ocupado || !receita;
    if (!receita) return;

    const dados = modelo.calcularPrecificacao({
      ...fontes, receita, sabor: saborDaFicha(receita),
      embalagem: recarregarEmbalagem ? undefined : lerEmbalagem(),
    });
    const estimado = Boolean(dados.estimativas.length);
    const custoComOrigem = (valor, comEstimativa = estimado) => Number.isFinite(valor)
      ? custo(valor) + (dados.custosParciais ? " · parcial" : comEstimativa ? " · estimado" : "") : custo(valor);
    if (recarregarEmbalagem) preencherEmbalagem(dados.embalagemCadastrada);
    const embalagemUsada = lerEmbalagem();
    const comPacote = Boolean(embalagemUsada?.insumo_id);
    const pacote = comPacote ? embalagemUsada.unidades_por_embalagem : null;
    porId("rendimento-embalagem").hidden = !comPacote;
    unidadesEmbalagem.disabled = !comPacote;
    porId("custo-do-pacote").hidden = !comPacote;

    const medidaVenda = comPacote ? embalagemUsada.insumo_id + "/" + (pacote ?? "") : "biscoito";
    if (medidaVenda !== apresentacao) limparVenda();
    apresentacao = medidaVenda;
    const custoPacote = pacote && dados.porBiscoito != null ? dados.porBiscoito * pacote : null;
    custoVenda = comPacote ? custoPacote : dados.porBiscoito;
    custoVendaParcial = dados.custosParciais;
    custoVendaEstimado = estimado;
    texto("custo-total-pacote", custoComOrigem(custoPacote));
    texto("precificacao-rotulo-preco", comPacote ? "Preço de venda por pacote (R$)" : "Preço de venda por biscoito (R$)");
    texto("precificacao-rotulo-quantidade", comPacote ? "Pacotes na encomenda" : "Biscoitos na encomenda");
    atualizarVenda();

    const espessura = dados.perfil?.espessura_mm;
    const partes = dados.perfil?.partes_por_unidade;
    const descricao = [espessura > 0 ? decimal.format(espessura) + " mm" : "Espessura a informar",
      partes > 1 ? partes + " discos por unidade final" : ""].filter(Boolean);
    texto("custo-espessura", descricao.join(" · "));
    porId("precificacao-ficha").href = "/receitas/?receita=" + encodeURIComponent(receita.id);
    const amostra = dados.producao;
    const referenciaYield = dados.usaRendimentoDeSeisMm ? " · referência de 6 mm" : "";
    texto("custo-yield", amostra?.productionCount ? decimal.format(amostra.yieldPerRecipe) + referenciaYield
      : amostra ? "Rendimento pendente" : "Diário indisponível");
    if (amostra?.productionCount) {
      const total = amostra.productionCount + (amostra.productionCount === 1 ? " lote" : " lotes");
      const origem = dados.usaHistoricoDoSabor ? " do histórico do sabor" : " desta receita";
      const resumo = dados.usaRendimentoDeSeisMm ? "Média ponderada de 6 mm · " + total : total + origem;
      texto("custo-rendimento", resumo + " · " + decimal.format(amostra.sellableCount)
        + " vendáveis em " + decimal.format(amostra.recipeCount) + " receitas equivalentes.");
    } else texto("custo-rendimento", "");

    texto("custo-total-receita", custoComOrigem(dados.porReceita, dados.usaRendimentoDeSeisMm ? dados.gas.estimado : estimado));
    texto("custo-biscoito-sem-embalagem", custoComOrigem(dados.porBiscoitoSemEmbalagem));
    texto("custo-direto-biscoito", custoComOrigem(dados.porBiscoito));
    const subtotal = porId("custo-subtotal-conhecido");
    subtotal.hidden = dados.porReceita != null || !Number.isFinite(dados.subtotalConhecidoPorReceita);
    if (!subtotal.hidden) subtotal.textContent = "Subtotal conhecido por receita · " + custo(dados.subtotalConhecidoPorReceita);
    texto("custo-ingredientes", custo(dados.ingredientesPorReceita));
    texto("custo-materiais", custo(dados.materiaisPorReceita));
    texto("custo-gas", custo(dados.gasPorReceita));
    texto("custo-embalagem", custo(dados.embalagemPorBiscoito));
    texto("custo-massa", custo(dados.massaPorBiscoito));
    texto("custo-recheio", custo(dados.recheioPorBiscoito));
    const referencia = !modelo.recipeFinishing(receita) ? "Sem recheio"
      : dados.gramasPorUnidade == null ? "Consumo pendente"
      : quantidades.format(dados.gramasPorUnidade) + " g por vendável · "
        + (dados.recheioEstimado ? "estimativa da ficha" : "consumo informado");
    texto("recheio-referencia", referencia);
    texto("gas-pre", custo(dados.gas.pre));
    texto("gas-forno", custo(dados.gas.forno));
    const semUsoDeGas = dados.gas.total === 0 && dados.gas.minutosPre === 0 && dados.gas.minutosForno === 0;
    texto("gas-origem", dados.gas.total == null ? "Pendente de preenchimento"
      : semUsoDeGas ? "Produção sem uso de gás"
      : dados.gas.estimado ? "Estimativa pelos parâmetros cadastrados" : "Sessões do Diário");
    mostrarLista("precificacao-pendencias", dados.pendencias);
    mostrarLista("precificacao-estimativas", dados.estimativas);
    renderizarIngredientes(dados.itens);
  }

  async function carregar() {
    if (ocupado) return;
    const saborAnterior = sabor.value || new URLSearchParams(location.search).get("receita");
    ocupado = recarregar.disabled = produto.disabled = sabor.disabled = true;
    simulacaoEmbalagem.inert = simulacaoVenda.inert = true;
    recarregar.hidden = true;
    status.textContent = "Carregando informações de produção…";
    const entradas = Object.entries(consultas);
    const respostas = await Promise.allSettled(entradas.map(async ([, [metodo]]) => auth[metodo]()));
    fontes = Object.fromEntries(entradas.map(([nome], indice) => [nome, respostas[indice].value]));
    const falhas = entradas.filter((_, indice) => respostas[indice].status === "rejected");
    const acesso = respostas.find(({ reason }) => reason?.status === 401 || reason?.status === 403);
    status.textContent = acesso?.reason.message ?? (falhas.length
      ? "Dados indisponíveis no momento. Confira " + falhas.map(([, [, rotulo]]) => rotulo).join(", ") + "." : "");
    recarregar.hidden = !falhas.length;
    recarregar.disabled = produto.disabled = ocupado = false;
    preencherSabores(saborAnterior);
    renderizarCusto(true);
  }

  produto.replaceChildren(...Array.from(familias, ([id, nome]) => new Option(nome, id)));
  if (familias.has(parametros.get("produto"))) produto.value = parametros.get("produto");
  produto.onchange = () => {
    preencherSabores(sabor.value);
    sincronizarURL();
    limparVenda();
    renderizarCusto(true);
  };
  sabor.onchange = () => {
    sincronizarURL();
    limparVenda();
    renderizarCusto(true);
  };
  simulacaoEmbalagem.oninput = () => renderizarCusto();
  simulacaoVenda.oninput = atualizarVenda;
  recarregar.onclick = carregar;

  document.querySelector("[data-precificacao]").hidden = false;
  carregar();
});
