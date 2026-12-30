document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const selecaoReceita = document.querySelector("#custo-receita");
  const selecaoSabor = document.querySelector("#custo-sabor");
  const formGastos = document.querySelector("#gastos-form");
  const simulacaoEmbalagem = document.querySelector("#simulacao-embalagem");
  const materiaisReceita = document.querySelector("#materiais-receita");
  const modeloMaterial = document.querySelector("#modelo-material");
  const modeloUnidades = document.querySelector("#unidades-material").content;
  const adicionarMaterial = document.querySelector("#adicionar-material");
  const status = document.querySelector("#custos-status");
  const recarregar = document.querySelector("#recarregar-custos");
  const camposLegados = ["energia_por_receita", "materiais_por_receita", "embalagem_por_biscoito"];
  const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const custo = valor => valor == null ? "Pendente de preenchimento" : reais.format(valor);
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const numero = input => input.value === "" ? null : input.valueAsNumber;
  const producao = globalThis.DoSimProductionPatterns;
  const modelo = globalThis.DoSimDirectCosts;
  const receitaAtual = () => receitas?.find(item => item.id === selecaoReceita.value);
  const saborAtual = () => selecaoSabor.value;
  let receitas, gastos, insumos, lotes, forno, padroes, tentativa, sessoes;
  let ocupado = false;

  function atualizarControles() {
    selecaoReceita.disabled = ocupado || !receitas?.length;
    selecaoSabor.disabled = ocupado || !receitas?.length;
    const podeEditar = !ocupado && gastos && insumos && selecaoReceita.value && saborAtual();
    formGastos.inert = simulacaoEmbalagem.inert = !podeEditar;
    recarregar.disabled = ocupado;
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
    unidade.replaceChildren(...Array.from(modeloUnidades.querySelectorAll("option"), opcao => opcao.cloneNode(true)));
    preencherOpcoes(selecao, [new Option("Selecione", "")], opcoesDeInsumo("material"), item.insumo_id ?? "");
    unidade.value = item.unidade ?? "";
    linha.querySelector('[data-material="quantidade"]').value = item.quantidade ?? "";
    linha.querySelector("button").onclick = () => {
      linha.remove();
      atualizarMateriais();
      adicionarMaterial.focus();
      renderizarCusto();
    };
    materiaisReceita.append(linha);
    atualizarMateriais();
    if (focar) selecao.focus();
  }

  function preencherConsumo(configuracao) {
    const { embalagem, materiais, fornadas_por_receita } = configuracao ?? {};
    formGastos.elements.fornadas_por_receita.value = fornadas_por_receita ?? "";
    formGastos.elements.tempo_forno_minutos.value = configuracao?.tempo_forno_minutos ?? "";
    formGastos.elements.receitas_por_sessao.value = configuracao?.receitas_por_sessao ?? "";
    formGastos.elements.unidades_por_embalagem.value = embalagem?.unidades_por_embalagem ?? "";
    preencherOpcoes(formGastos.elements.embalagem, [new Option("Pendente de preenchimento", ""), new Option("Sem embalagem", "sem")],
      opcoesDeInsumo("embalagem"), embalagem?.sem_embalagem ? "sem" : (embalagem?.insumo_id ?? ""));
    atualizarEmbalagem();
    materiaisReceita.replaceChildren();
    formGastos.elements.sem_materiais.checked = Array.isArray(materiais) && materiais.length === 0;
    for (const item of materiais ?? []) incluirMaterial(item);
    atualizarMateriais();
  }


  function lerConsumo() {
    const campos = formGastos.elements;
    const materiais = Array.from(materiaisReceita.children, linha => ({
      insumo_id: linha.querySelector('[data-material="insumo_id"]').value,
      quantidade: numero(linha.querySelector('[data-material="quantidade"]')),
      unidade: linha.querySelector('[data-material="unidade"]').value,
    }));
    const embalagem = campos.embalagem.value;
    return {
      fornadas_por_receita: numero(campos.fornadas_por_receita),
      tempo_forno_minutos: numero(campos.tempo_forno_minutos),
      receitas_por_sessao: numero(campos.receitas_por_sessao),
      materiais: campos.sem_materiais.checked ? [] : (materiais.length ? materiais : null),
      embalagem: embalagem === "sem" ? { sem_embalagem: true } : (embalagem ? {
        insumo_id: embalagem, unidades_por_embalagem: numero(campos.unidades_por_embalagem),
      } : null),
    };
  }

  function renderizarIngredientes(itens) {
    const lista = document.querySelector("#custos-ingredientes-lista");
    lista.replaceChildren();
    for (const item of itens) {
      const linha = document.createElement("div");
      const nome = document.createElement("dt");
      const quantidade = document.createElement("small");
      const valor = document.createElement("dd");
      nome.textContent = item.nome;
      quantidade.className = "receita-ingrediente-marca";
      quantidade.textContent = item.quantidade == null ? "Quantidade a informar em Receitas" : `${quantidades.format(item.quantidade)} ${item.unidade}`;
      nome.append(quantidade);
      valor.textContent = custo(item.custo);
      if (!item.compra && insumos) {
        const atalho = document.createElement("a");
        atalho.className = "receita-ingrediente-marca";
        atalho.href = "/custos-de-producao/?insumo=" + encodeURIComponent(item.nome);
        atalho.textContent = "Cadastrar preço de compra";
        valor.append(atalho);
      }
      linha.append(nome, valor);
      lista.append(linha);
    }
    document.querySelector("#custos-ingredientes-vazio").hidden = Boolean(itens.length);
  }

  function renderizarCusto(recarregarConsumo = false) {
    const receita = receitaAtual();
    const sabor = saborAtual();
    const perfil = producao.profile(sabor);
    const visivel = Boolean(receita && perfil);
    document.querySelector("#custo-resultado").hidden = !visivel;
    document.querySelector("#consumo-receita").hidden = !visivel;
    document.querySelector("#custos-sem-receita").hidden = receitas?.length !== 0;
    atualizarControles();
    if (!visivel) return;

    const { registro } = modelo.consumoPorSabor(receita.id, sabor, gastos ?? [], padroes);
    if (recarregarConsumo) preencherConsumo(registro?.configuracao);
    const descricao = `${perfil.nome} · ${perfil.espessura_mm} mm`;
    texto("custo-espessura", descricao);
    texto("gastos-nome", `${receita.nome} · ${descricao}`);
    const consumo = lerConsumo();
    const dados = modelo.calcularPorSabor(receita, sabor, lotes, insumos ?? [], consumo, forno, sessoes);
    const amostra = dados.producao;
    const aguardando = amostra?.productionCount === 0;
    texto("custo-yield", aguardando ? "Rendimento pendente" : (amostra ? decimal.format(amostra.yieldPerRecipe) : "Indisponível"));
    texto("custo-total-receita", custo(dados.porReceita));
    texto("custo-biscoito-sem-embalagem", aguardando ? "—" : custo(dados.porBiscoitoSemEmbalagem));
    texto("custo-direto-biscoito", aguardando ? "—" : custo(dados.porBiscoito));
    texto("custo-ingredientes", custo(dados.ingredientesPorReceita));
    texto("custo-materiais", custo(dados.materiaisPorReceita));
    texto("custo-gas", custo(dados.gasPorReceita));
    texto("custo-embalagem", custo(dados.embalagemPorBiscoito));
    texto("custo-massa", custo(dados.massaPorBiscoito));
    texto("custo-recheio", custo(dados.recheioPorBiscoito));
    texto("recheio-referencia", !modelo.recipeFinishing(receita) ? "Sem recheio" : dados.gramasPorUnidade == null ? "Consumo pendente" : `${quantidades.format(dados.gramasPorUnidade)} g/vendável · ${dados.recheioEstimado ? "referência cadastrada (estimativa editável na receita)" : "média real do Diário, incluindo perdas"}`);
    texto("gas-pre", `${dados.gas.minutosPre == null ? "Tempo pendente" : decimal.format(dados.gas.minutosPre) + " min"} · ${custo(dados.gas.pre)}`);
    texto("gas-forno", `${Number.isFinite(dados.gas.minutosForno) ? decimal.format(dados.gas.minutosForno) + " min" : "Tempo pendente"} · ${custo(dados.gas.forno)}`);
    texto("gas-origem", dados.gas.estimado ? "Estimativa pelos parâmetros cadastrados" : "Sessões do Diário (rateio por tempo de forno)");
    const comPacote = Boolean(consumo.embalagem?.insumo_id);
    document.querySelector("#custo-do-pacote").hidden = !comPacote;
    const custoPacote = comPacote && dados.porBiscoito != null ? dados.porBiscoito * consumo.embalagem.unidades_por_embalagem : null;
    texto("custo-total-pacote", custo(custoPacote));
    if (amostra?.productionCount) {
      const total = `${amostra.productionCount} ${amostra.productionCount === 1 ? "lote" : "lotes"}`;
      const origem = dados.usaHistoricoDoSabor ? " do histórico do sabor" : " desta receita";
      texto("custo-rendimento", `${total}${origem} · ${decimal.format(amostra.sellableCount)} vendáveis em ${decimal.format(amostra.recipeCount)} receitas equivalentes.`);
    } else {
      texto("custo-rendimento", aguardando ? "Registre uma produção concluída desse sabor no Diário." : "Diário de produção indisponível.");
    }

    document.querySelector("#custo-legado").hidden = camposLegados.every(campo => registro?.[campo] == null);
    for (const campo of camposLegados) texto(`legado-${campo}`, custo(registro?.[campo]));
    renderizarIngredientes(dados.itens);
  }

  function preencherSabores(saborAnterior = "") {
    const receita = receitaAtual();
    const preferido = producao.saborKey(receita?.nome);
    const opcoes = producao.flavorsForRecipe(receita, lotes);
    selecaoSabor.replaceChildren(new Option("Selecione o sabor", ""), ...opcoes.map(nome => new Option(nome, nome)));
    selecaoSabor.value = opcoes.includes(saborAnterior) ? saborAnterior
      : opcoes.find(nome => producao.saborKey(nome) === preferido) ?? "";
  }

  async function carregar() {
    if (ocupado) return;
    ocupado = true;
    atualizarControles();
    recarregar.hidden = true;
    status.textContent = "Carregando informações de produção…";
    const receitaId = selecaoReceita.value;
    const sabor = saborAtual();
    const dados = await Promise.allSettled([auth.receitas(), auth.custosProducao(), auth.insumos(), auth.producao(), auth.forno(), auth.padroesProducao(), auth.sessoesForno()]);
    [receitas, gastos, insumos, lotes, forno, padroes, sessoes] = dados.map(resultado => resultado.value);
    const erro = dados.find(resultado => resultado.status === "rejected");
    status.textContent = erro?.reason.message ?? "";
    recarregar.hidden = !erro;
    selecaoReceita.replaceChildren(...(receitas ?? []).map(item => new Option(item.nome, item.id)));
    if (receitas?.some(item => item.id === receitaId)) selecaoReceita.value = receitaId;
    preencherSabores(sabor);
    ocupado = false;
    renderizarCusto(true);
  }

  selecaoReceita.onchange = () => {
    preencherSabores();
    renderizarCusto(true);
  };
  selecaoSabor.onchange = () => renderizarCusto(true);
  simulacaoEmbalagem.oninput = () => {
    atualizarEmbalagem();
    renderizarCusto();
  };
  formGastos.elements.sem_materiais.onchange = () => {
    atualizarMateriais();
    renderizarCusto();
  };
  formGastos.oninput = () => renderizarCusto();
  adicionarMaterial.onclick = () => {
    incluirMaterial({}, true);
    renderizarCusto();
  };
  recarregar.onclick = carregar;
  formGastos.onsubmit = async event => {
    event.preventDefault();
    const receita = receitaAtual();
    const sabor = saborAtual();
    if (ocupado || !receita || !sabor) return;
    const { padraoId, registro } = modelo.consumoPorSabor(receita.id, sabor, gastos ?? [], padroes);
    const anterior = registro?.versao ?? null;
    const valores = { receita: receita.id, anterior, configuracao: lerConsumo(), ...(padraoId ? { padrao_id: padraoId } : {}) };
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    ocupado = true;
    atualizarControles();
    status.textContent = "Salvando consumo…";
    try {
      gastos = await auth.custosProducao({ ...valores, operacao: tentativa.operacao });
      status.textContent = "Consumo salvo.";
    } catch (erro) {
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      ocupado = false;
      renderizarCusto();
    }
  };

  document.querySelector("[data-precificacao]").hidden = false;
  carregar();
});
