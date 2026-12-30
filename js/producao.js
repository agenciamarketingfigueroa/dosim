document.addEventListener("DOMContentLoaded", async () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }
  const form = document.querySelector("#lote-form");
  const painel = document.querySelector("#painel-lote");
  const novo = document.querySelector("#novo-lote");
  const modelo = document.querySelector("#modelo-lote");
  const titulo = document.querySelector("#lote-titulo");
  const status = document.querySelector("#producao-status");
  const cancelar = document.querySelector("#cancelar-lote");
  const recarregar = document.querySelector("#recarregar-lotes");
  const corpo = document.querySelector("#lotes");
  const salvar = form.querySelector('[type="submit"]');
  const dadosLote = document.querySelector("#lote-dados");
  const classificacaoLote = document.querySelector("#lote-classificacao");
  const temposLote = document.querySelector("#lote-tempos");
  const observacao = document.querySelector("#lote-observacao");
  const fornoAjuda = document.querySelector("#forno-ajuda");
  const receita = form.elements.receita_id;
  const padrao = form.elements.padrao_id;
  const padraoAjuda = document.querySelector("#padrao-ajuda");
  const receitasStatus = document.querySelector("#receitas-status");
  const filtroGrupo = document.querySelector("#filtro-grupo");
  const selecaoTempos = document.querySelector("#selecao-tempos");
  const filtroPadrao = document.querySelector("#filtro-padrao");
  const amostra = document.querySelector("#producao-amostra");
  const medidas = document.querySelector("#producao-medidas");
  const amostraTempos = document.querySelector("#medias-tempo-amostra");
  const indicadoresTempo = {
    activeMinutesPerRecipe: document.querySelector("#tempo-ativo-receita"),
    activeMinutesPerCookie: document.querySelector("#tempo-ativo-biscoito"),
    ovenMinutesPerBatch: document.querySelector("#tempo-forno-medio"),
  };
  const metricas = globalThis.DoSimProductionMetrics;
  const classificacoes = globalThis.DoSimProductionPatterns;
  const camposTempo = ["prep_minutes", "shaping_minutes", "packaging_minutes", "oven_minutes_per_batch"];
  const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const media = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
  const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const codigo = lote => "L-" + String(lote.numero).padStart(3, "0");
  const dataBr = valor => valor.split("-").reverse().join("/");
  const minutos = valor => valor == null ? "A informar" : numero.format(valor) + " min";
  const formatoNumero = valor => valor == null ? "—" : numero.format(valor);
  const nomesGrupos = { doce: "Doces", salgado: "Salgados", historico: "Grupo não informado" };
  const semEspessura = "Espessura não informada";
  const acoesEdicao = {
    lote: ["Editar lote ", "Salvar lote"],
    classificacao: ["Classificar lote ", "Salvar classificação"],
    tempos: ["Informar tempos do lote ", "Salvar tempos"],
  };
  const parametros = new URLSearchParams(location.search);
  let lotesAtuais = [];
  let filtrosAlterados = false;
  let modoEdicao = "lote";
  let receitas;
  let padroes;
  let falhaPadroes = false;
  let edicao, id, tentativa, ocupado = false;

  function prepararReceita(vinculo = "") {
    const opcoes = [new Option("Sem receita vinculada", "")];
    for (const item of receitas?.values() || []) opcoes.push(new Option(item.nome, item.id));
    if (vinculo && !receitas?.has(vinculo)) opcoes.push(new Option("Receita vinculada", vinculo));
    receita.replaceChildren(...opcoes);
    receita.value = vinculo;
    receita.disabled = !receitas;
  }

  function rotuloEspessura(item) {
    if (item.espessura_mm == null) return semEspessura;
    return [numero.format(item.espessura_mm) + " mm", item.formato].filter(Boolean).join(" · ");
  }

  function prepararPadrao(vinculo = "") {
    const opcoes = [new Option(semEspessura, "")];
    for (const item of padroes || []) {
      opcoes.push(new Option(classificacoes.label(item), item.id));
    }
    if (vinculo && !padroes?.some(item => item.id === vinculo)) {
      opcoes.push(new Option(edicao ? rotuloEspessura(edicao) : "Padrão vinculado", vinculo));
    }
    padrao.replaceChildren(...opcoes);
    padrao.value = vinculo;
    padrao.disabled = !receita.value || !padroes;
    padraoAjuda.textContent = falhaPadroes
      ? "O catálogo de padrões está indisponível. Os vínculos já informados são mantidos."
      : "Selecione a receita e o padrão usado neste lote.";
  }

  function mostrarReceita(rotulo) {
    const nome = receitas?.get(rotulo.dataset.receitaId)?.nome;
    rotulo.textContent = nome ? "Receita · " + nome : "";
    rotulo.hidden = !nome;
  }

  function mostrarIndicadores(grupo) {
    const dados = grupo && metricas.summarize(lotesAtuais.filter(lote => classificacoes.matches(lote, grupo)));
    document.querySelector("#media-rendimento").textContent = formatoNumero(dados?.yieldPerRecipe);
    document.querySelector("#lotes-amostra").textContent = formatoNumero(dados?.productionCount);
    document.querySelector("#receitas-amostra").textContent = formatoNumero(dados?.recipeCount);
    document.querySelector("#vendaveis-amostra").textContent = formatoNumero(dados?.sellableCount);
    amostra.textContent = !grupo ? "Os rendimentos aparecem quando há uma receita ou um sabor registrado no lote."
      : dados.latestDate ? `Última produção concluída da amostra em ${dataBr(dados.latestDate)}.`
      : "Aguardando primeira produção";
    const extras = [];
    if (dados?.avgWeight != null) extras.push(`Peso médio ${numero.format(dados.avgWeight)} g por receita`);
    if (dados?.avgLosses != null) extras.push(`Perdas médias ${numero.format(dados.avgLosses)} unidades por receita`);
    medidas.textContent = extras.join(" · ");
    medidas.hidden = !extras.length;

    for (const [campo, indicador] of Object.entries(indicadoresTempo)) {
      indicador.textContent = dados?.[campo] == null ? "—" : media.format(dados[campo]);
    }
    amostraTempos.textContent = dados?.activeCount || dados?.ovenCount
      ? `Lotes com tempos registrados · ${dados.activeCount} com trabalho ativo completo e ${dados.ovenCount} com tempo de forno.`
      : "Os tempos aparecem conforme os lotes finalizados são medidos.";
  }

  function preencherFiltro(campo, opcoes, preferido, vazio) {
    campo.replaceChildren(...Array.from(opcoes, ([valor, nome]) => new Option(nome, valor)));
    if (!opcoes.size) campo.append(new Option(vazio, ""));
    campo.disabled = !opcoes.size;
    if (opcoes.has(preferido)) campo.value = preferido;
  }

  function prepararFiltros() {
    const grupos = classificacoes.groups(lotesAtuais, Array.from(receitas?.values() || []), padroes || []);
    const chaveGrupo = item => item.grupo || "historico";
    const chaveReceita = item => item.receita_id || "sabor:" + item.sabor;
    const destino = !filtrosAlterados && parametros.has("receita") && grupos.find(item =>
      item.receita_id === parametros.get("receita") && (!parametros.has("padrao") || item.padrao_id === parametros.get("padrao")));
    const gruposDisponiveis = new Map(grupos.map(item => [chaveGrupo(item), nomesGrupos[chaveGrupo(item)]]));
    preencherFiltro(filtroGrupo, gruposDisponiveis, destino ? chaveGrupo(destino) : filtroGrupo.value, "Sem grupos");
    const porGrupo = grupos.filter(item => chaveGrupo(item) === filtroGrupo.value);
    const receitasDisponiveis = new Map(porGrupo.map(item => [chaveReceita(item), item.receitaNome]));
    preencherFiltro(selecaoTempos, receitasDisponiveis, destino ? chaveReceita(destino) : selecaoTempos.value, "Sem receitas");
    const porReceita = porGrupo.filter(item => chaveReceita(item) === selecaoTempos.value);
    const padroesDisponiveis = new Map(porReceita.map(item => [item.key, item.padraoNome || rotuloEspessura(item)]));
    preencherFiltro(filtroPadrao, padroesDisponiveis, destino?.key || filtroPadrao.value, "Sem padrões");
    mostrarIndicadores(porReceita.find(item => item.key === filtroPadrao.value));
  }

  async function carregarReceitas() {
    try {
      const dados = await auth.receitas();
      receitas = new Map(dados.map(item => [item.id, item]));
      prepararReceita(receita.value);
      prepararPadrao(padrao.value);
      corpo.querySelectorAll(".lote-receita[data-receita-id]").forEach(mostrarReceita);
      prepararFiltros();
    } catch {
      receitasStatus.textContent = "Receitas indisponíveis. Você pode salvar os demais dados do lote.";
      receitasStatus.hidden = false;
    }
  }

  async function carregarPadroes() {
    try {
      padroes = await auth.padroesProducao();
    } catch {
      falhaPadroes = true;
    }
    prepararPadrao(padrao.value);
    prepararFiltros();
  }

  function preparar(lote = null, modo = "lote") {
    edicao = lote;
    modoEdicao = modo;
    id = lote?.id || crypto.randomUUID();
    tentativa = null;
    form.reset();
    dadosLote.hidden = dadosLote.disabled = modo !== "lote";
    classificacaoLote.hidden = classificacaoLote.disabled = modo === "tempos";
    temposLote.hidden = temposLote.disabled = modo === "classificacao";
    observacao.hidden = modo !== "lote";
    fornoAjuda.hidden = Boolean(lote);
    form.elements.data_producao.value = lote?.data_producao || calendario.format(new Date());
    form.elements.sabor.setCustomValidity("");
    for (const campo of ["massas", "gramas"]) {
      form.elements[campo].setCustomValidity("");
      if (lote) form.elements[campo].value = String(lote[campo]).replace(".", ",");
    }
    prepararReceita(lote?.receita_id || "");
    prepararPadrao(lote?.padrao_id || "");
    for (const campo of camposTempo) {
      const valor = lote ? lote[campo] : campo === "oven_minutes_per_batch" ? 32 : null;
      form.elements[campo].setCustomValidity("");
      form.elements[campo].value = String(valor ?? "").replace(".", ",");
    }
    if (lote) {
      form.elements.biscoitos.value = lote.biscoitos ?? "";
      form.elements.perdas.value = lote.perdas ?? "";
      form.elements.corte_parcial.checked = Boolean(lote.corte_parcial);
      form.elements.observacao.value = lote.observacao || "";
      form.elements.sabor.value = lote.sabor || "";
      if (!lote.sabor) form.elements.gramas.value = "";
    }
    const [acao, gravar] = acoesEdicao[modo];
    titulo.textContent = lote ? acao + codigo(lote) : "Registrar lote";
    salvar.textContent = gravar;
  }

  function abrirFormulario(lote, campo, modo = "lote") {
    if (ocupado) return;
    preparar(lote, modo);
    painel.hidden = false;
    novo.disabled = true;
    novo.setAttribute("aria-expanded", "true");
    status.textContent = "";
    campo.focus();
  }

  function botaoDeEdicao(lote, rotulo, campo, modo) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.textContent = rotulo;
    botao.onclick = () => abrirFormulario(lote, campo, modo);
    return botao;
  }

  function fecharFormulario(idLote) {
    painel.hidden = true;
    novo.disabled = false;
    novo.setAttribute("aria-expanded", "false");
    preparar();
    (document.getElementById("acoes-" + idLote) || novo).focus();
  }

  function botaoDeSituacao(lote, campo, rotulo, resultado) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "order-action";
    botao.textContent = rotulo;
    botao.setAttribute("aria-label", botao.textContent + " · lote " + codigo(lote));
    let operacao;
    botao.onclick = async () => {
      if (ocupado) return;
      operacao ??= crypto.randomUUID();
      ocupado = form.inert = true;
      status.textContent = "Atualizando lote " + codigo(lote) + "…";
      try {
        const lotes = await auth.producao({
          lote: lote.id, anterior: lote.versao, operacao, [campo]: !lote[campo]
        });
        const atualizado = lotes.find(item => item.id === lote.id);
        if (edicao?.id === lote.id) edicao = atualizado;
        renderizar(lotes);
        document.getElementById("acoes-" + lote.id)?.focus();
        status.textContent = "Lote " + codigo(lote) + resultado;
      } catch (erro) {
        status.textContent = erro.message;
        if (erro.status === 409) recarregar.hidden = false;
      } finally { ocupado = form.inert = false; }
    };
    botao.id = campo + "-" + lote.id;
    return botao;
  }

  function botaoMedias(lote, incompleto) {
    let rotulo = lote.fora_das_medias ? "Incluir nas médias" : "Retirar das médias";
    let resultado = lote.fora_das_medias ? " incluído nas médias." : " retirado das médias.";
    if (incompleto) {
      rotulo = lote.fora_das_medias ? "Incluir ao completar" : "Manter fora ao completar";
      if (lote.fora_das_medias) resultado = " entrará nas médias ao ser completado.";
    }
    return botaoDeSituacao(lote, "fora_das_medias", rotulo, resultado);
  }

  function renderizar(lotes) {
    lotesAtuais = lotes;
    corpo.replaceChildren();
    let totalPerdas = 0;
    for (const lote of lotes) {
      const aguardaCorte = lote.biscoitos == null;
      const incompleto = aguardaCorte || lote.corte_parcial || lote.perdas == null;
      totalPerdas += lote.perdas ?? 0;
      const linha = modelo.content.firstElementChild.cloneNode(true);
      linha.querySelector("h3").textContent = lote.sabor || "Sabor a definir";
      if (lote.receita_id) {
        const rotuloReceita = linha.querySelector(".lote-receita");
        rotuloReceita.dataset.receitaId = lote.receita_id;
        mostrarReceita(rotuloReceita);
      }
      linha.querySelector(".lote-padrao").textContent = [nomesGrupos[lote.grupo], rotuloEspessura(lote)].filter(Boolean).join(" · ");
      linha.querySelector(".lote-codigo").textContent = codigo(lote);
      const dia = linha.querySelector("time");
      dia.dateTime = lote.data_producao;
      dia.textContent = dataBr(lote.data_producao);
      linha.querySelector(".lote-massas").textContent = numero.format(lote.massas);
      linha.querySelector(".lote-peso").textContent = lote.sabor ? numero.format(lote.gramas / lote.massas) + " g" : "A definir";
      const ausente = lote.dados_perdidos ? "Sem registro" : "A informar";
      linha.querySelector(".lote-corte").textContent = aguardaCorte ? ausente : numero.format(lote.biscoitos);
      linha.querySelector(".lote-perdas").textContent = lote.perdas == null ? ausente : numero.format(lote.perdas);
      if (lote.corte_parcial && !aguardaCorte) linha.querySelector(".lote-corte").append(" (parcial)");
      for (const campo of linha.querySelectorAll("[data-tempo]")) campo.textContent = minutos(lote[campo.dataset.tempo]);
      linha.querySelector(".lote-tempo-ativo").textContent = "Trabalho ativo total · " + minutos(metricas.activeMinutes(lote));

      const situacao = linha.querySelector(".lote-situacao");
      if (lote.cancelado || lote.cancelada) {
        situacao.textContent = "Cancelado";
        situacao.dataset.tipo = "inativo";
      } else if (lote.dados_perdidos || lote.fora_das_medias) {
        situacao.textContent = lote.dados_perdidos ? "Dados perdidos" : "Fora das médias";
        situacao.dataset.tipo = "inativo";
      } else if (incompleto) {
        situacao.textContent = lote.corte_parcial ? "Corte parcial" : "Incompleto";
        situacao.dataset.tipo = "pendente";
      } else if (lote.perdas > lote.biscoitos) {
        situacao.textContent = "Revisar perdas";
        situacao.dataset.tipo = "pendente";
      } else {
        situacao.textContent = "Nas médias";
      }

      const acoes = linha.querySelector(".lote-acoes");
      const menu = linha.querySelector(".lote-menu");
      acoes.id = "opcoes-" + lote.id;
      menu.id = "acoes-" + lote.id;
      menu.setAttribute("aria-label", "Ações do lote " + codigo(lote));
      menu.setAttribute("aria-controls", acoes.id);
      menu.onclick = () => {
        acoes.hidden = !acoes.hidden;
        menu.setAttribute("aria-expanded", String(!acoes.hidden));
      };
      acoes.append(
        botaoDeEdicao(lote, "Editar lote", form.elements.massas),
        botaoDeEdicao(lote, "Classificar lote", receita, "classificacao"),
        botaoDeEdicao(lote, "Informar tempos", form.elements.prep_minutes, "tempos"),
      );
      if (!lote.dados_perdidos) {
        if (aguardaCorte || lote.corte_parcial) {
          const rotulo = lote.corte_parcial ? "Atualizar corte" : "Informar quantidade";
          acoes.append(botaoDeEdicao(lote, rotulo, form.elements.biscoitos));
        }
        acoes.append(botaoMedias(lote, incompleto));
      }
      if (incompleto || lote.dados_perdidos) {
        const rotulo = lote.dados_perdidos ? "Desfazer marcação" : "Marcar dados como perdidos";
        const resultado = lote.dados_perdidos ? " reaberto." : " marcado com dados perdidos.";
        acoes.append(botaoDeSituacao(lote, "dados_perdidos", rotulo, resultado));
      }
      if (lote.observacao) {
        const nota = linha.querySelector(".lote-nota");
        nota.textContent = "Observação · " + lote.observacao;
        nota.hidden = false;
      }
      corpo.append(linha);
    }
    if (!lotes.length) {
      const vazio = document.createElement("li");
      vazio.className = "diario-vazio";
      vazio.textContent = "Nenhum lote registrado.";
      corpo.append(vazio);
    }
    document.querySelector("#total-perdas").textContent = numero.format(totalPerdas);
    prepararFiltros();
  }

  function decimal(input, minimo = 0.01) {
    const texto = input.value.trim();
    const valor = Number(texto.replace(",", "."));
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(texto) || valor < minimo || valor > 999999) {
      input.setCustomValidity("Informe de " + numero.format(minimo) + " a 999999, com até duas casas decimais.");
      input.reportValidity();
      return null;
    }
    return valor;
  }
  form.oninput = event => event.target.setCustomValidity("");
  receita.onchange = () => prepararPadrao(receita.value ? padrao.value : "");
  for (const campo of [filtroGrupo, selecaoTempos, filtroPadrao]) {
    campo.onchange = () => {
      filtrosAlterados = true;
      prepararFiltros();
    };
  }
  novo.onclick = () => abrirFormulario(null, form.elements.data_producao);
  cancelar.onclick = () => { fecharFormulario(edicao?.id); status.textContent = ""; };
  recarregar.onclick = () => location.reload();

  function lerClassificacao() {
    return { receita_id: receita.value || null, padrao_id: padrao.value || null, padrao_informado: true };
  }

  function lerDadosLote() {
    const massas = decimal(form.elements.massas);
    if (massas === null) return null;
    const gramas = decimal(form.elements.gramas);
    if (gramas === null || !form.reportValidity()) return null;
    const sabor = form.elements.sabor.value.trim();
    if (!sabor) {
      form.elements.sabor.setCustomValidity("Informe o sabor do lote.");
      form.elements.sabor.reportValidity();
      return null;
    }
    return {
      data_producao: form.elements.data_producao.value, sabor, massas, gramas,
      biscoitos: form.elements.biscoitos.value === "" ? null : form.elements.biscoitos.valueAsNumber,
      corte_parcial: form.elements.corte_parcial.checked, observacao: form.elements.observacao.value.trim(),
      perdas: form.elements.perdas.value === "" ? null : form.elements.perdas.valueAsNumber,
      perdas_pendentes: form.elements.perdas.value === "", tempos_informados: true, ...lerClassificacao(),
    };
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (ocupado || salvar.disabled) return;
    let dados;
    if (modoEdicao === "classificacao") dados = { somente_classificacao: true, ...lerClassificacao() };
    else if (modoEdicao === "tempos") dados = { somente_tempos: true };
    else dados = lerDadosLote();
    if (!dados) return;
    const tempos = {};
    for (const campo of temposLote.disabled ? [] : camposTempo) {
      const input = form.elements[campo];
      const preenchido = input.value.trim() !== "";
      const valor = preenchido ? decimal(input, 0) : null;
      if (preenchido && valor === null) return;
      tempos[campo] = valor;
    }
    const valores = {
      lote: id, anterior: edicao?.versao || null, ...dados, ...tempos,
    };
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    ocupado = form.inert = true;
    status.textContent = "Salvando lote…";
    try {
      const lotes = await auth.producao({ ...valores, operacao: tentativa.operacao });
      renderizar(lotes);
      status.textContent = "Lote " + codigo(lotes.find(lote => lote.id === id)) + " salvo.";
      fecharFormulario(id);
    } catch (erro) {
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally { ocupado = form.inert = false; }
  };
  document.querySelector("[data-diario]").hidden = false;
  preparar();
  carregarReceitas();
  carregarPadroes();
  status.textContent = "Carregando diário…";
  try {
    renderizar(await auth.producao());
    salvar.disabled = novo.disabled = false;
    status.textContent = "";
  } catch (erro) {
    status.textContent = erro.message;
    recarregar.hidden = false;
  }
});
