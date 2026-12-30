document.addEventListener("DOMContentLoaded", () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }

  const form = document.querySelector("#receita-form");
  const painel = document.querySelector("#receita-edicao");
  const detalhes = document.querySelector("#receita-detalhes");
  const selecao = document.querySelector("#receita-selecao");
  const nova = document.querySelector("#nova-receita");
  const editar = document.querySelector("#editar-receita");
  const status = document.querySelector("#receitas-status");
  const recarregar = document.querySelector("#recarregar-receitas");
  const tempos = [...document.querySelectorAll("[data-tempo-receita]")];
  const camposForno = ["preheat_minutes", "oven_temperature_celsius"];
  const camposTempo = tempos.map(item => item.dataset.tempoReceita).filter(campo => !camposForno.includes(campo));
  const ingredientes = document.querySelector("#ingredientes-receita");
  const modeloIngrediente = document.querySelector("#modelo-ingrediente");
  const adicionarIngrediente = document.querySelector("#adicionar-ingrediente");
  const fotosIngredientes = document.querySelector("#fotos-ingredientes");
  const painelFoto = document.querySelector("#foto-ingrediente");
  const ingredienteDaFoto = document.querySelector("#foto-ingrediente-selecao");
  const selecionarFoto = globalThis.DoSimFotosProducao.configurar(painelFoto, "ingredientes");
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const minutos = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, style: "unit", unit: "minute" });
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const valorNumerico = campo => form.elements[campo].value === "" ? null : form.elements[campo].valueAsNumber;
  const receitaAtual = () => receitas.find(receita => receita.id === selecao.value);
  const formPadrao = document.querySelector("#padrao-producao-form");
  const statusPadroes = document.querySelector("#padroes-producao-status");
  const recarregarPadroes = document.querySelector("#recarregar-padroes");
  let rascunhoPadrao = crypto.randomUUID();

  let receitas = [];
  let edicao;
  let tentativa;
  let ocupado = false;
  let receitaSelecionada = new URLSearchParams(location.search).get("receita");

  function atualizarFoto() {
    const receita = receitaAtual();
    const ingrediente = receita?.ingredientes.find(item => item.id === ingredienteDaFoto.value);
    if (ingrediente) painelFoto.querySelector("img").alt = `Foto de ${ingrediente.nome}`;
    selecionarFoto(ingrediente ? `${receita.id}/${ingrediente.id}` : undefined);
  }

  function renderizarFotos(receita) {
    const itens = receita?.ingredientes ?? [];
    const disponiveis = itens.filter(item => item.id);
    const anterior = ingredienteDaFoto.value;
    fotosIngredientes.hidden = !itens.length;
    document.querySelector("#foto-ingrediente-campo").hidden = !disponiveis.length;
    document.querySelector("#foto-ingrediente-pendente").hidden = Boolean(disponiveis.length);
    ingredienteDaFoto.replaceChildren(...disponiveis.map(item => new Option(
      [item.nome, item.marca].filter(Boolean).join(" · "), item.id
    )));
    if (disponiveis.some(item => item.id === anterior)) ingredienteDaFoto.value = anterior;
    atualizarFoto();
  }

  function renderizarCaderno() {
    const receita = receitaAtual();
    detalhes.hidden = !receita;
    renderizarFotos(receita);
    if (!receita) return;
    receitaSelecionada = receita.id;
    texto("receita-titulo", receita.nome);

    const lista = document.querySelector("#receita-ingredientes-lista");
    lista.replaceChildren();
    for (const ingrediente of receita.ingredientes) {
      const linha = document.createElement("div");
      const nome = document.createElement("dt");
      const quantidade = document.createElement("dd");
      nome.textContent = ingrediente.nome;
      if (ingrediente.marca) {
        const marca = document.createElement("small");
        marca.className = "receita-ingrediente-marca";
        marca.textContent = ingrediente.marca;
        nome.append(marca);
      }
      quantidade.textContent = ingrediente.quantidade == null
        ? "Quantidade a informar"
        : quantidades.format(ingrediente.quantidade) + " " + ingrediente.unidade;
      linha.append(nome, quantidade);
      lista.append(linha);
    }
    document.querySelector("#receita-ingredientes-vazio").hidden = receita.ingredientes.length > 0;
    texto("receita-preparo", receita.modo_preparo || "Modo de preparo a informar.");
    tempos.forEach(item => {
      const tempo = receita[item.dataset.tempoReceita];
      item.textContent = tempo == null ? "Não informado" : minutos.format(tempo);
    });
    const temperatura = receita.oven_temperature_celsius;
    texto("temperatura-forno-receita", temperatura == null ? "Não informada" : `${quantidades.format(temperatura)} °C`);
  }

  function renderizarPadroes(padroes) {
    document.querySelector("#lista-padroes-producao").replaceChildren(...padroes.map(padrao => {
      const opcao = document.createElement("li");
      opcao.textContent = globalThis.DoSimProductionPatterns.label(padrao);
      return opcao;
    }));
  }

  async function carregarPadroes() {
    formPadrao.inert = true;
    recarregarPadroes.hidden = true;
    statusPadroes.textContent = "Carregando padrões…";
    try {
      renderizarPadroes(await auth.padroesProducao());
      statusPadroes.textContent = "";
      formPadrao.inert = false;
    } catch (erro) {
      statusPadroes.textContent = erro.message;
      recarregarPadroes.hidden = false;
    }
  }

  function incluirIngrediente(dados = {}, focar = false) {
    const linha = modeloIngrediente.content.firstElementChild.cloneNode(true);
    linha.dataset.ingredienteId = dados.id ?? crypto.randomUUID();
    for (const campo of linha.querySelectorAll("[data-ingrediente]")) {
      campo.value = dados[campo.dataset.ingrediente] ?? "";
    }
    const nome = linha.querySelector('[data-ingrediente="nome"]');
    linha.querySelector("button").onclick = () => {
      linha.remove();
      adicionarIngrediente.disabled = false;
      adicionarIngrediente.focus();
    };
    ingredientes.append(linha);
    adicionarIngrediente.disabled = ingredientes.childElementCount >= 100;
    if (focar) nome.focus();
  }

  function renderizarReceitas() {
    selecao.replaceChildren(...receitas.map(receita => new Option(receita.nome, receita.id)));
    if (receitas.some(receita => receita.id === receitaSelecionada)) selecao.value = receitaSelecionada;
    document.querySelector("#receitas-vazio").hidden = receitas.length > 0 || !painel.hidden;
    renderizarCaderno();
  }

  function abrirFormulario(receita) {
    if (ocupado) return;
    edicao = {
      id: receita?.id ?? crypto.randomUUID(),
      versao: receita?.versao ?? null,
      fornoInformado: camposForno.some(campo => receita?.[campo] != null),
    };
    tentativa = null;
    form.reset();
    form.elements.nome.setCustomValidity("");
    form.elements.nome.value = receita?.nome ?? "";
    form.elements.modo_preparo.value = receita?.modo_preparo ?? "";
    for (const campo of [...camposTempo, ...camposForno]) form.elements[campo].value = receita?.[campo] ?? "";
    ingredientes.replaceChildren();
    adicionarIngrediente.disabled = false;
    for (const ingrediente of receita?.ingredientes ?? []) incluirIngrediente(ingrediente);
    if (!receita) form.elements.oven_minutes_per_batch.value = 32;
    texto("receita-edicao-titulo", receita ? "Editar receita" : "Nova receita");
    painel.hidden = false;
    fotosIngredientes.hidden = true;
    document.querySelector("#receitas-vazio").hidden = true;
    nova.disabled = editar.disabled = selecao.disabled = true;
    form.elements.nome.focus();
  }

  function fecharFormulario() {
    painel.hidden = true;
    nova.disabled = editar.disabled = selecao.disabled = false;
    renderizarReceitas();
    (edicao?.versao ? editar : nova).focus();
  }

  async function carregar() {
    if (ocupado) return;
    ocupado = form.inert = true;
    nova.disabled = editar.disabled = recarregar.disabled = true;
    status.textContent = "Carregando receitas…";
    try {
      receitas = await auth.receitas();
      if (!painel.hidden) fecharFormulario();
      else renderizarReceitas();
      nova.disabled = editar.disabled = false;
      status.textContent = "";
      recarregar.hidden = true;
    } catch (erro) {
      status.textContent = erro.message;
      recarregar.hidden = false;
    } finally {
      recarregar.disabled = ocupado = form.inert = false;
    }
  }

  selecao.onchange = renderizarCaderno;
  recarregarPadroes.onclick = carregarPadroes;
  formPadrao.elements.nome.oninput = () => formPadrao.elements.nome.setCustomValidity("");
  formPadrao.onsubmit = async event => {
    event.preventDefault();
    if (formPadrao.inert) return;
    const { nome, grupo, espessura_mm, formato } = formPadrao.elements;
    if (!nome.value.trim()) {
      nome.setCustomValidity("Informe o nome do padrão.");
      nome.reportValidity();
      return;
    }
    formPadrao.inert = true;
    statusPadroes.textContent = "Salvando padrão…";
    try {
      renderizarPadroes(await auth.padroesProducao({
        padrao: rascunhoPadrao, nome: nome.value.trim(), grupo: grupo.value,
        espessura_mm: espessura_mm.valueAsNumber, formato: formato.value.trim() || null,
      }));
      rascunhoPadrao = crypto.randomUUID();
      formPadrao.reset();
      statusPadroes.textContent = "Padrão cadastrado.";
    } catch (erro) {
      statusPadroes.textContent = erro.message;
    } finally {
      formPadrao.inert = false;
    }
  };
  ingredienteDaFoto.onchange = atualizarFoto;
  nova.onclick = () => abrirFormulario(null);
  editar.onclick = () => abrirFormulario(receitaAtual());
  recarregar.onclick = carregar;
  document.querySelector("#cancelar-receita").onclick = fecharFormulario;
  adicionarIngrediente.onclick = () => incluirIngrediente({}, true);
  form.oninput = event => event.target.setCustomValidity("");
  form.onsubmit = async event => {
    event.preventDefault();
    if (ocupado) return;
    const nome = form.elements.nome.value.trim();
    if (!nome) {
      form.elements.nome.setCustomValidity("Informe o nome da receita.");
      form.elements.nome.reportValidity();
      return;
    }
    const itens = [];
    for (const linha of ingredientes.children) {
      const item = { id: linha.dataset.ingredienteId };
      for (const campo of linha.querySelectorAll("[data-ingrediente]")) {
        if (campo.type === "number") {
          item[campo.dataset.ingrediente] = campo.value === "" ? null : campo.valueAsNumber;
        } else {
          const valor = campo.value.trim();
          if (!valor && campo.required) {
            campo.setCustomValidity("Preencha este campo do ingrediente.");
            campo.reportValidity();
            return;
          }
          item[campo.dataset.ingrediente] = valor || null;
        }
      }
      itens.push(item);
    }

    const valores = {
      receita: edicao.id, anterior: edicao.versao, nome,
      ingredientes: itens, modo_preparo: form.elements.modo_preparo.value.trim(),
    };
    for (const campo of camposTempo) valores[campo] = valorNumerico(campo);
    const forno = Object.fromEntries(camposForno.map(campo => [campo, valorNumerico(campo)]));
    const informarForno = edicao.fornoInformado || Object.values(forno).some(valor => valor != null);
    if (informarForno) {
      Object.assign(valores, forno, { parametros_forno_informados: true });
    }
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    ocupado = form.inert = recarregar.disabled = true;
    status.textContent = "Salvando receita…";
    try {
      receitas = await auth.receitas({ ...valores, operacao: tentativa.operacao });
      receitaSelecionada = edicao.id;
      const confirmada = receitas.find(receita => receita.id === edicao.id);
      if (confirmada && itens.some((item, indice) => (item.marca ?? null) !== (confirmada.ingredientes[indice]?.marca ?? null))) {
        edicao.versao = confirmada.versao;
        status.textContent = "O banco ainda precisa da atualização para salvar as marcas. Elas continuam no formulário.";
        return;
      }
      fecharFormulario();
      status.textContent = "Receita salva.";
    } catch (erro) {
      status.textContent = erro.status === 404 && informarForno
        ? "O banco ainda precisa da atualização para salvar os parâmetros do forno. Os dados continuam no formulário."
        : erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      ocupado = form.inert = recarregar.disabled = false;
    }
  };

  document.querySelector("[data-receitas]").hidden = false;
  carregar();
  carregarPadroes();
});
