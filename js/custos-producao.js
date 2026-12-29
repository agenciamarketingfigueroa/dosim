document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const selecaoReceita = document.querySelector("#custo-receita");
  const selecaoInsumo = document.querySelector("#insumo-selecao");
  const formInsumo = document.querySelector("#insumo-form");
  const formGastos = document.querySelector("#gastos-form");
  const status = document.querySelector("#custos-status");
  const recarregar = document.querySelector("#recarregar-custos");
  const camposGastos = ["energia_por_receita", "materiais_por_receita", "embalagem_por_biscoito"];
  const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const custo = valor => valor == null ? "Pendente" : reais.format(valor);
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const numero = input => input.value === "" ? null : input.valueAsNumber;
  let receitas, gastos, insumos, lotes, rascunhoInsumo, tentativa;
  let ocupado = false;

  function definirOcupado(valor) {
    ocupado = valor;
    formInsumo.inert = ocupado || !insumos;
    formGastos.inert = ocupado || !gastos || !selecaoReceita.value;
    selecaoReceita.disabled = ocupado || !receitas?.length;
    recarregar.disabled = ocupado;
  }

  function renderizarCusto(atualizarFormulario = false) {
    const receita = receitas?.find(item => item.id === selecaoReceita.value);
    const extras = gastos?.find(item => item.receita_id === receita?.id) ?? {};
    document.querySelector("#custo-resultado").hidden = !receita;
    document.querySelector("#custos-sem-receita").hidden = receitas?.length !== 0;
    if (atualizarFormulario) {
      for (const campo of camposGastos) formGastos.elements[campo].value = extras[campo] ?? "";
    }
    texto("gastos-nome", receita?.nome ?? "Selecione uma receita para registrar seus gastos.");
    formGastos.inert = ocupado || !gastos || !receita;
    if (!receita) return;

    const producao = lotes && globalThis.DoSimProductionMetrics.summarize(lotes.filter(lote => lote.receita_id === receita.id));
    const rendimento = producao?.sellableCount > 0 ? producao.sellableCount / producao.recipeCount : null;
    const dados = globalThis.DoSimDirectCosts.calcular(receita.ingredientes, insumos ?? [], extras, rendimento);
    texto("custo-ingredientes", custo(dados.ingredientesPorReceita));
    texto("custo-total-receita", custo(dados.porReceita));
    texto("custo-direto-biscoito", custo(dados.porBiscoito));
    const lotesNaMedia = producao?.productionCount === 1 ? "1 lote" : `${producao?.productionCount} lotes`;
    const baseRendimento = rendimento == null
      ? "Para calcular o custo por biscoito, registre lotes com rendimento vendável no Diário de produção."
      : `Média de ${decimal.format(rendimento)} biscoitos vendáveis por receita em ${lotesNaMedia}.`;
    const ultimoLote = producao?.latestDate ? ` Último lote em ${producao.latestDate.split("-").reverse().join("/")}.` : "";
    texto("custo-rendimento", lotes ? baseRendimento + ultimoLote : "Rendimento do Diário de produção indisponível.");

    const lista = document.querySelector("#custos-ingredientes-lista");
    lista.replaceChildren();
    for (const item of dados.itens) {
      const linha = document.createElement("div");
      const nome = document.createElement("dt");
      const valor = document.createElement("dd");
      nome.textContent = item.nome;
      valor.textContent = custo(item.custo);
      linha.append(nome, valor);
      lista.append(linha);
    }
    if (!dados.itens.length) lista.textContent = "Ingredientes a informar no caderninho.";
  }

  function preencherInsumo() {
    rascunhoInsumo = selecaoInsumo.value || crypto.randomUUID();
    const item = insumos?.find(insumo => insumo.id === selecaoInsumo.value);
    formInsumo.elements.nome.setCustomValidity("");
    for (const campo of ["nome", "quantidade", "unidade", "preco"]) formInsumo.elements[campo].value = item?.[campo] ?? "";
  }

  function renderizarInsumos(id = selecaoInsumo.value) {
    selecaoInsumo.replaceChildren(new Option("Novo insumo", ""), ...(insumos ?? []).map(item => new Option(item.nome, item.id)));
    selecaoInsumo.value = insumos?.some(item => item.id === id) ? id : "";
    preencherInsumo();
  }

  async function carregar() {
    if (ocupado) return;
    definirOcupado(true);
    status.textContent = "Carregando informações de produção…";
    const id = selecaoReceita.value;
    const dados = await Promise.allSettled([auth.receitas(), auth.custosProducao(), auth.insumos(), auth.producao()]);
    [receitas, gastos, insumos, lotes] = dados.map(resultado => resultado.value);
    const erro = dados.find(resultado => resultado.status === "rejected");
    status.textContent = erro?.reason.message ?? "";
    recarregar.hidden = !erro;
    selecaoReceita.replaceChildren(...(receitas ?? []).map(item => new Option(item.nome, item.id)));
    if (receitas?.some(item => item.id === id)) selecaoReceita.value = id;
    const nomes = new Set((receitas ?? []).flatMap(receita => receita.ingredientes.map(item => item.nome)));
    document.querySelector("#nomes-ingredientes").replaceChildren(...[...nomes].sort().map(nome => new Option(nome, nome)));
    renderizarInsumos();
    renderizarCusto(true);
    definirOcupado(false);
  }

  async function gravar(api, valores, atualizar) {
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    definirOcupado(true);
    status.textContent = "Salvando…";
    try {
      atualizar(await api({ ...valores, operacao: tentativa.operacao }));
      renderizarCusto();
      status.textContent = "Dados salvos.";
    } catch (erro) {
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      definirOcupado(false);
    }
  }

  selecaoReceita.onchange = () => renderizarCusto(true);
  selecaoInsumo.onchange = preencherInsumo;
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
    const cadastrado = insumos.find(item => item.nome.toLocaleLowerCase("pt-BR") === nome.toLocaleLowerCase("pt-BR"));
    if (cadastrado && cadastrado.id !== selecaoInsumo.value) {
      input.setCustomValidity("Selecione o insumo cadastrado para atualizar o preço.");
      input.reportValidity();
      return;
    }
    const anterior = insumos.find(item => item.id === selecaoInsumo.value)?.versao ?? null;
    gravar(auth.insumos, {
      insumo: rascunhoInsumo, anterior, nome, unidade: formInsumo.elements.unidade.value,
      quantidade: numero(formInsumo.elements.quantidade), preco: numero(formInsumo.elements.preco),
    }, lista => {
      insumos = lista;
      renderizarInsumos(rascunhoInsumo);
    });
  };
  formGastos.onsubmit = event => {
    event.preventDefault();
    if (ocupado || !selecaoReceita.value) return;
    const receita = selecaoReceita.value;
    const anterior = gastos.find(item => item.receita_id === receita)?.versao ?? null;
    const valores = { receita, anterior };
    for (const campo of camposGastos) valores[campo] = numero(formGastos.elements[campo]);
    gravar(auth.custosProducao, valores, lista => { gastos = lista; });
  };

  document.querySelector("[data-custos-producao]").hidden = false;
  carregar();
});
