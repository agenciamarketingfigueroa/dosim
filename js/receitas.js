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
  const camposTempo = tempos.map(item => item.dataset.tempoReceita);
  const ingredientes = document.querySelector("#ingredientes-receita");
  const modeloIngrediente = document.querySelector("#modelo-ingrediente");
  const adicionarIngrediente = document.querySelector("#adicionar-ingrediente");
  const selecionarFoto = globalThis.DoSimFotosProducao.configurar(document.querySelector("#foto-receita"), "receitas");
  const quantidades = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const minutos = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, style: "unit", unit: "minute" });
  const texto = (id, valor) => { document.getElementById(id).textContent = valor; };
  const receitaAtual = () => receitas.find(receita => receita.id === selecao.value);

  let receitas = [];
  let edicao;
  let tentativa;
  let ocupado = false;
  let receitaSelecionada = new URLSearchParams(location.search).get("receita");

  function renderizarCaderno() {
    const receita = receitaAtual();
    detalhes.hidden = !receita;
    selecionarFoto(receita?.id);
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
  }

  function incluirIngrediente(dados = {}, focar = false) {
    const linha = modeloIngrediente.content.firstElementChild.cloneNode(true);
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
    edicao = { id: receita?.id ?? crypto.randomUUID(), versao: receita?.versao ?? null };
    tentativa = null;
    form.reset();
    form.elements.nome.setCustomValidity("");
    form.elements.nome.value = receita?.nome ?? "";
    form.elements.modo_preparo.value = receita?.modo_preparo ?? "";
    for (const campo of camposTempo) form.elements[campo].value = receita?.[campo] ?? "";
    ingredientes.replaceChildren();
    adicionarIngrediente.disabled = false;
    for (const ingrediente of receita?.ingredientes ?? []) incluirIngrediente(ingrediente);
    if (!receita) form.elements.oven_minutes_per_batch.value = 32;
    texto("receita-edicao-titulo", receita ? "Editar receita" : "Nova receita");
    painel.hidden = false;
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
      const item = {};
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
    for (const campo of camposTempo) {
      const input = form.elements[campo];
      valores[campo] = input.value === "" ? null : input.valueAsNumber;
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
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally {
      ocupado = form.inert = recarregar.disabled = false;
    }
  };

  document.querySelector("[data-receitas]").hidden = false;
  carregar();
});
