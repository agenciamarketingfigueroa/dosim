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
  const copiar = document.querySelector("#copiar-ingredientes");
  const importacao = document.querySelector("#receita-importacao");
  const origemIngredientes = document.querySelector("#origem-ingredientes");
  const importar = document.querySelector("#importar-ingredientes");
  const statusImportacao = document.querySelector("#ingredientes-copiados");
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
  const galeria = document.querySelector("#receitas-galeria");
  const fotos = globalThis.DoSimFotosProducao.criarMiniaturas();
  const fotoReceita = globalThis.DoSimFotosProducao.configurar(document.querySelector("#foto-receita"), "receitas");
  const finalizacao = receita => globalThis.DoSimDirectCosts.recipeFinishing(receita);
  let lotes = [];
  let vendoFicha = Boolean(new URLSearchParams(location.search).get("receita"));
  document.addEventListener("dosim-foto-atualizada", event => {
    if (event.detail.tipo !== "receitas") return;
    fotos.invalidar("receitas", event.detail.id);
    renderizarReceitas();
  });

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
    detalhes.hidden = !receita || !vendoFicha || !painel.hidden;
    galeria.hidden = vendoFicha || !painel.hidden;
    copiar.disabled = !painel.hidden || !receita?.ingredientes.length;
    renderizarFotos(receita);
    if (!receita) return;
    receitaSelecionada = receita.id;
    texto("receita-titulo", receita.nome);
    fotoReceita(receita.id);
    const perfil = globalThis.DoSimProductionPatterns.profile(receita.nome);
    const amostra = globalThis.DoSimProductionMetrics.summarize(lotes.filter(lote => lote.receita_id === receita.id
      && globalThis.DoSimProductionPatterns.matchesFlavor(lote, receita.nome)));
    texto("receita-espessura", perfil ? `${perfil.espessura_mm} mm` : "A informar");
    texto("receita-rendimento", amostra.yieldPerRecipe == null ? "Rendimento pendente no Diário" : `${quantidades.format(amostra.yieldPerRecipe)} vendáveis por receita equivalente`);
    const fim = finalizacao(receita);
    document.querySelector("#receita-finalizacao").hidden = !fim;
    if (fim) {
      texto("receita-finalizacao-texto", `${fim.partes_por_unidade} discos/partes por unidade vendável. ${fim.insumo}: ${fim.gramas_por_unidade == null ? "consumo pendente" : `${quantidades.format(fim.gramas_por_unidade)} g por unidade (${fim.estimativa ? "estimativa editável até medição real" : "referência cadastrada"})`}. ${fim.modo || "Aplicar o recheio após o forno. O Diário substitui a referência quando houver medições comparáveis."}`);
    }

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

  function prepararImportacao(novaReceita) {
    const bases = novaReceita ? receitas.filter(receita => receita.ingredientes.length) : [];
    importacao.hidden = !bases.length;
    origemIngredientes.replaceChildren(new Option("Selecione a receita de origem", ""),
      ...bases.map(receita => new Option(receita.nome, receita.id)));
    importar.disabled = true;
    statusImportacao.textContent = "";
  }

  function usarIngredientesDa(origem) {
    const chave = nome => nome.trim().toLocaleLowerCase("pt-BR");
    const repeticoes = new Map();
    for (const linha of ingredientes.children) {
      const nome = linha.querySelector('[data-ingrediente="nome"]').value;
      const codigo = chave(nome);
      repeticoes.set(codigo, (repeticoes.get(codigo) ?? 0) + 1);
    }
    const faltantes = origem.ingredientes.filter(({ nome }) => {
      const codigo = chave(nome);
      const quantidade = repeticoes.get(codigo) ?? 0;
      if (quantidade) repeticoes.set(codigo, quantidade - 1);
      return !quantidade;
    });
    if (ingredientes.childElementCount + faltantes.length > 100) {
      statusImportacao.textContent = "A receita aceita até 100 ingredientes. Retire alguns itens antes de importar.";
      return;
    }
    for (const { nome, marca, quantidade, unidade } of faltantes) incluirIngrediente({ nome, marca, quantidade, unidade });
    const total = faltantes.length;
    statusImportacao.textContent = !total ? "A lista já contém os ingredientes dessa receita."
      : total === 1 ? "1 ingrediente adicionado. Ajuste a quantidade para a nova receita."
      : `${total} ingredientes adicionados. Ajuste as quantidades para a nova receita.`;
  }

  function renderizarReceitas() {
    selecao.replaceChildren(...receitas.map(receita => new Option(receita.nome, receita.id)));
    if (receitas.some(receita => receita.id === receitaSelecionada)) selecao.value = receitaSelecionada;
    galeria.replaceChildren(...receitas.map(receita => {
      const cartao = document.createElement("button");
      cartao.type = "button";
      cartao.className = "receita-cartao";
      const key = globalThis.DoSimProductionPatterns.saborKey(receita.nome);
      cartao.dataset.sabor = key;
      const foto = document.createElement("span"); foto.className = "receita-capa"; foto.textContent = "DoSim · Receitas";
      const acervo = { tradicional: "tradicional-gramas.webp", chocolate: "chocolate-gramas.webp", canela: "canela-gramas.webp",
        "ninho com nutella": "ninho-com-nutella.webp", ovomaltine: "ovomaltine-gramas.webp", salgado: "biscoito-salgado.webp" };
      if (acervo[key]) {
        const img = document.createElement("img"); img.src = `/assets/img/${acervo[key]}`; img.alt = receita.nome; img.loading = "lazy";
        foto.replaceChildren(img);
      }
      const nome = document.createElement("strong"); nome.textContent = receita.nome;
      cartao.append(foto, nome);
      fotos.carregar("receitas", receita.id).then(url => {
        if (!url) return;
        const img = document.createElement("img"); img.src = url; img.alt = receita.nome; img.loading = "lazy";
        foto.replaceChildren(img);
      });
      cartao.onclick = () => { selecao.value = receita.id; vendoFicha = true; renderizarCaderno(); document.querySelector("#voltar-galeria").focus(); };
      return cartao;
    }));
    document.querySelector("#receitas-vazio").hidden = receitas.length > 0 || !painel.hidden;
    renderizarCaderno();
  }

  function abrirFormulario(receita, origem) {
    if (ocupado) return;
    edicao = {
      id: receita?.id ?? crypto.randomUUID(),
      versao: receita?.versao ?? null,
      fornoInformado: camposForno.some(campo => receita?.[campo] != null),
    };
    tentativa = null;
    form.reset();
    status.textContent = "";
    form.elements.nome.setCustomValidity("");
    form.elements.nome.value = receita?.nome ?? "";
    form.elements.modo_preparo.value = receita?.modo_preparo ?? "";
    const fim = finalizacao(receita);
    form.elements.tem_finalizacao.checked = Boolean(fim);
    form.elements.partes_por_unidade.value = fim?.partes_por_unidade ?? 2;
    form.elements.recheio_insumo.value = fim?.insumo ?? "Nutella";
    form.elements.recheio_gramas.value = fim?.gramas_por_unidade ?? "";
    form.elements.recheio_estimativa.checked = fim?.estimativa ?? true;
    form.elements.finalizacao_modo.value = fim?.modo ?? "";
    atualizarFinalizacao();
    for (const campo of [...camposTempo, ...camposForno]) form.elements[campo].value = receita?.[campo] ?? "";
    ingredientes.replaceChildren();
    adicionarIngrediente.disabled = false;
    for (const ingrediente of receita?.ingredientes ?? []) incluirIngrediente(ingrediente);
    prepararImportacao(!receita);
    if (origem) {
      origemIngredientes.value = origem.id;
      importar.disabled = false;
      usarIngredientesDa(origem);
    }
    if (!receita) form.elements.oven_minutes_per_batch.value = 32;
    texto("receita-edicao-titulo", receita ? "Editar receita" : "Nova receita");
    painel.hidden = false;
    detalhes.hidden = galeria.hidden = true;
    fotosIngredientes.hidden = true;
    document.querySelector("#receitas-vazio").hidden = true;
    nova.disabled = editar.disabled = copiar.disabled = selecao.disabled = true;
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
    nova.disabled = editar.disabled = copiar.disabled = recarregar.disabled = true;
    status.textContent = "Carregando receitas…";
    try {
      receitas = await auth.receitas();
      try { lotes = await auth.producao(); } catch { lotes = []; }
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
  document.querySelector("#voltar-galeria").onclick = () => { vendoFicha = false; renderizarCaderno(); galeria.querySelector("button")?.focus(); };
  function atualizarFinalizacao() {
    document.querySelector("#finalizacao-campos").disabled = !form.elements.tem_finalizacao.checked;
    document.querySelector("#finalizacao-campos").hidden = !form.elements.tem_finalizacao.checked;
  }
  form.elements.tem_finalizacao.onchange = atualizarFinalizacao;
  form.elements.nome.addEventListener("change", () => {
    if (globalThis.DoSimProductionPatterns.saborKey(form.elements.nome.value) === "ninho com nutella" && !form.elements.tem_finalizacao.checked) {
      form.elements.tem_finalizacao.checked = true;
      form.elements.partes_por_unidade.value = 2;
      form.elements.recheio_insumo.value = "Nutella";
      form.elements.recheio_gramas.value = 7;
      form.elements.recheio_estimativa.checked = true;
      atualizarFinalizacao();
    }
  });
  ingredienteDaFoto.onchange = atualizarFoto;
  nova.onclick = () => abrirFormulario(null);
  editar.onclick = () => abrirFormulario(receitaAtual());
  copiar.onclick = () => {
    const base = receitaAtual();
    if (base?.ingredientes.length) abrirFormulario(null, base);
  };
  origemIngredientes.onchange = () => {
    importar.disabled = !origemIngredientes.value;
    statusImportacao.textContent = "";
  };
  importar.onclick = () => {
    const base = receitas.find(receita => receita.id === origemIngredientes.value);
    if (!ocupado && base) usarIngredientesDa(base);
  };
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
      finalizacao: form.elements.tem_finalizacao.checked ? {
        partes_por_unidade: valorNumerico("partes_por_unidade"), insumo: form.elements.recheio_insumo.value.trim(),
        gramas_por_unidade: valorNumerico("recheio_gramas"), estimativa: form.elements.recheio_estimativa.checked,
        modo: form.elements.finalizacao_modo.value.trim(),
      } : { ativa: false },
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
      vendoFicha = true;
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
});
