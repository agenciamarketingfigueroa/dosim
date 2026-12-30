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
  const receitaLote = document.querySelector("#lote-receita");
  const temposLote = document.querySelector("#lote-tempos");
  const observacao = document.querySelector("#lote-observacao");
  const fornoAjuda = document.querySelector("#forno-ajuda");
  const receita = form.elements.receita_id;
  const sabor = form.elements.sabor;
  const espessuraPeloSabor = document.querySelector("#espessura-pelo-sabor");
  const receitasStatus = document.querySelector("#receitas-status");
  const filtroSabor = document.querySelector("#filtro-sabor");
  const amostra = document.querySelector("#producao-amostra");
  const medidas = document.querySelector("#producao-medidas");
  const espessuraMedia = document.querySelector("#producao-espessura");
  const historicoEspessura = document.querySelector("#producao-historica");
  const amostraTempos = document.querySelector("#medias-tempo-amostra");
  const indicadoresTempo = {
    activeMinutesPerRecipe: document.querySelector("#tempo-ativo-receita"),
    activeMinutesPerCookie: document.querySelector("#tempo-ativo-biscoito"),
    ovenMinutesPerBatch: document.querySelector("#tempo-forno-medio"),
  };
  const metricas = globalThis.DoSimProductionMetrics;
  const classificacoes = globalThis.DoSimProductionPatterns;
  const saboresConhecidos = new Map(classificacoes.SABORES.map(nome => [classificacoes.saborKey(nome), nome]));
  const camposTempo = ["prep_minutes", "shaping_minutes", "packaging_minutes", "oven_minutes_per_batch"];
  const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const media = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
  const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const codigo = lote => "L-" + String(lote.numero).padStart(3, "0");
  const dataBr = valor => valor.split("-").reverse().join("/");
  const minutos = valor => valor == null ? "A informar" : numero.format(valor) + " min";
  const formatoNumero = valor => valor == null ? "—" : numero.format(valor);
  const acoesEdicao = {
    lote: ["Editar lote ", "Salvar lote"],
    receita: ["Vincular receita ao lote ", "Salvar vínculo"],
    tempos: ["Informar tempos do lote ", "Salvar tempos"],
  };
  const parametros = new URLSearchParams(location.search);
  let lotesAtuais = [];
  let modoEdicao = "lote";
  let receitas;
  let edicao, id, tentativa, ocupado = false;
  let sessoes = [];
  const montagemCampos = document.querySelector("#lote-montagem");
  const gasCampos = document.querySelector("#lote-gas");
  const sessaoForm = document.querySelector("#sessao-forno-form");
  let sessaoTentativa;

  function atualizarMontagem() {
    const recheado = classificacoes.saborKey(sabor.value) === "ninho com nutella" || form.elements.receita_recheada.checked;
    if (classificacoes.saborKey(sabor.value) === "ninho com nutella" && !form.elements.recheio_insumo.value) form.elements.recheio_insumo.value = "Nutella";
    form.elements.biscoitos.closest("label").querySelector("span").textContent = recheado ? "Discos cortados antes das perdas (opcional)" : "Biscoitos cortados (opcional)";
    form.elements.perdas.closest("label").querySelector("span").textContent = recheado ? "Perdas de discos no corte/forno (opcional)" : "Perdas em unidades (opcional)";
    montagemCampos.hidden = montagemCampos.disabled = modoEdicao !== "lote" || !recheado;
    form.elements.receita_recheada.closest("label").hidden = modoEdicao !== "lote";
    form.elements.receita_recheada.disabled = modoEdicao !== "lote";
    const d = form.elements.discos.valueAsNumber, p = form.elements.partes_por_unidade.valueAsNumber;
    const final = form.elements.finalizados.valueAsNumber, v = form.elements.vendaveis.valueAsNumber;
    document.querySelector("#montagem-capacidade").textContent = Number.isFinite(d) && p > 0
      ? `Capacidade de montagem: até ${Math.floor(d / p)} unidades. ${Number.isFinite(final) && Number.isFinite(v) ? `Perdas de montagem/finalização: ${final - v}.` : "Rendimento pendente até informar os vendáveis."}` : "Informe os discos aproveitáveis para consultar a capacidade.";
  }

  function prepararSessoes() {
    const selecionada = form.elements.sessao_id.value;
    form.elements.sessao_id.replaceChildren(new Option("Sem sessão registrada", ""), ...sessoes.map(s => new Option(s.nome, s.id)));
    form.elements.sessao_id.value = selecionada;
    const editada = sessaoForm.elements.sessao.value;
    sessaoForm.elements.sessao.replaceChildren(new Option("Nova sessão", ""), ...sessoes.map(s => new Option(s.nome, s.id)));
    sessaoForm.elements.sessao.value = editada;
  }
  sessaoForm.elements.sessao.onchange = () => {
    const atual = sessoes.find(s => s.id === sessaoForm.elements.sessao.value);
    sessaoForm.elements.nome.value = atual?.nome ?? "";
    sessaoForm.elements.ciclos.value = atual?.ciclos ?? 1;
    sessaoForm.elements.preheat_minutes.value = atual?.preheat_minutes ?? "";
    sessaoForm.elements.estimativa.checked = atual?.estimativa ?? false;
    sessaoForm.elements.preheat_minutes.disabled = sessaoForm.elements.estimativa.checked;
    sessaoTentativa = null;
  };
  sessaoForm.elements.estimativa.onchange = () => { sessaoForm.elements.preheat_minutes.disabled = sessaoForm.elements.estimativa.checked; };
  sessaoForm.onsubmit = async event => {
    event.preventDefault();
    if (sessaoForm.inert) return;
    const atual = sessoes.find(s => s.id === sessaoForm.elements.sessao.value);
    const dados = { nome: sessaoForm.elements.nome.value.trim(), ciclos: sessaoForm.elements.ciclos.valueAsNumber,
      preheat_minutes: sessaoForm.elements.preheat_minutes.value === "" ? null : sessaoForm.elements.preheat_minutes.valueAsNumber,
      estimativa: sessaoForm.elements.estimativa.checked, anterior: atual?.versao ?? null };
    const assinatura = JSON.stringify(dados);
    if (sessaoTentativa?.assinatura !== assinatura) sessaoTentativa = { assinatura, sessao: atual?.id ?? crypto.randomUUID(), operacao: crypto.randomUUID() };
    sessaoForm.inert = true;
    try {
      sessoes = await auth.sessoesForno({ ...dados, sessao: sessaoTentativa.sessao, operacao: sessaoTentativa.operacao });
      prepararSessoes();
      sessaoForm.elements.sessao.value = sessaoTentativa.sessao;
      sessaoForm.elements.sessao.onchange();
      document.querySelector("#sessao-status").textContent = "Sessão salva. Vincule os lotes atendidos no cadastro de cada lote.";
      renderizar(lotesAtuais);
    } catch (erro) { document.querySelector("#sessao-status").textContent = erro.message; }
    finally { sessaoForm.inert = false; }
  };

  function prepararReceita(vinculo = "") {
    const opcoes = [new Option("Sem receita vinculada", "")];
    for (const item of receitas?.values() || []) opcoes.push(new Option(item.nome, item.id));
    if (vinculo && !receitas?.has(vinculo)) opcoes.push(new Option("Receita vinculada", vinculo));
    receita.replaceChildren(...opcoes);
    receita.value = vinculo;
    receita.disabled = !receitas;
  }

  function rotuloEspessura(item) {
    if (item.espessura_mm == null) {
      if (espessuraHistorica(item)) return "Espessura não informada · Histórico";
      const regra = classificacoes.profile(item.sabor);
      return regra ? `${regra.espessura_mm} mm pelo sabor` : "Espessura não informada";
    }
    return [numero.format(item.espessura_mm) + " mm", item.formato, espessuraHistorica(item) ? "Histórico" : ""].filter(Boolean).join(" · ");
  }

  function espessuraHistorica(lote) {
    return Boolean(lote.sabor) && !classificacoes.matchesFlavor(lote, lote.sabor);
  }

  function mostrarEspessura() {
    const perfil = classificacoes.profile(sabor.value);
    const espessuraMantida = perfil && classificacoes.saborKey(edicao?.sabor) === classificacoes.saborKey(sabor.value);
    const texto = espessuraMantida ? `Espessura do lote · ${rotuloEspessura(edicao)}`
      : perfil ? `Espessura pelo sabor · ${perfil.espessura_mm} mm` : "Salgado e Ninho com Nutella usam discos de 3 mm. Os demais sabores usam 6 mm.";
    if (espessuraPeloSabor.textContent !== texto) espessuraPeloSabor.textContent = texto;
    atualizarMontagem();
  }

  function mostrarReceita(rotulo) {
    const nome = receitas?.get(rotulo.dataset.receitaId)?.nome;
    rotulo.textContent = nome ? "Receita · " + nome : "";
    rotulo.hidden = !nome;
  }

  function mostrarIndicadores() {
    const nomeSabor = filtroSabor.value;
    const perfil = classificacoes.profile(nomeSabor);
    const dados = perfil && metricas.summarize(lotesAtuais.filter(lote => classificacoes.matchesFlavor(lote, nomeSabor)));
    espessuraMedia.textContent = perfil ? `Espessura pelo sabor · ${perfil.espessura_mm} mm` : "";
    document.querySelector("#media-rendimento").textContent = formatoNumero(dados?.yieldPerRecipe);
    document.querySelector("#lotes-amostra").textContent = formatoNumero(dados?.productionCount);
    document.querySelector("#receitas-amostra").textContent = formatoNumero(dados?.recipeCount);
    document.querySelector("#vendaveis-amostra").textContent = formatoNumero(dados?.sellableCount);
    amostra.textContent = !perfil ? "Selecione um sabor para consultar seu rendimento."
      : dados.latestDate ? `Última produção concluída da amostra em ${dataBr(dados.latestDate)}.`
      : "Rendimento pendente: registre a contagem final vendável de uma produção comparável.";
    const chave = classificacoes.saborKey(nomeSabor);
    const antigos = lotesAtuais.filter(lote => classificacoes.saborKey(lote.sabor) === chave && espessuraHistorica(lote)).length;
    historicoEspessura.hidden = !antigos;
    historicoEspessura.textContent = antigos === 1 ? "1 lote sem espessura comparável segue no histórico."
      : `${antigos} lotes sem espessura comparável seguem no histórico.`;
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

  function prepararFiltro(preferido = filtroSabor.value) {
    const opcoes = new Map(saboresConhecidos);
    for (const lote of lotesAtuais) {
      const chave = classificacoes.saborKey(lote.sabor);
      if (chave && !opcoes.has(chave)) opcoes.set(chave, lote.sabor.trim());
    }
    const destino = parametros.has("receita") && lotesAtuais.find(lote => lote.receita_id === parametros.get("receita") && lote.sabor);
    const chave = classificacoes.saborKey(preferido || parametros.get("sabor") || destino?.sabor);
    filtroSabor.replaceChildren(...Array.from(opcoes.values(), nome => new Option(nome, nome)));
    filtroSabor.disabled = !opcoes.size;
    if (opcoes.has(chave)) filtroSabor.value = opcoes.get(chave);
    mostrarIndicadores();
  }

  async function carregarReceitas() {
    try {
      const dados = await auth.receitas();
      receitas = new Map(dados.map(item => [item.id, item]));
      prepararReceita(receita.value);
      if (!painel.hidden && modoEdicao === "receita") salvar.disabled = false;
      corpo.querySelectorAll(".lote-receita[data-receita-id]").forEach(mostrarReceita);
    } catch {
      receitasStatus.textContent = "Receitas indisponíveis no momento.";
      receitasStatus.hidden = false;
    }
  }

  function preparar(lote = null, modo = "lote") {
    edicao = lote;
    modoEdicao = modo;
    id = lote?.id || crypto.randomUUID();
    tentativa = null;
    form.reset();
    form.elements.receita_recheada.checked = Boolean(lote?.montagem);
    form.elements.partes_por_unidade.value = lote?.montagem?.partes_por_unidade ?? 2;
    for (const campo of ["discos", "finalizados", "vendaveis"]) form.elements[campo].value = lote?.montagem?.[campo] ?? "";
    form.elements.recheio_gramas.value = lote?.montagem?.recheio_gramas ?? "";
    form.elements.recheio_insumo.value = lote?.montagem?.insumo ?? "";
    form.elements.sessao_id.value = lote?.gas?.sessao_id ?? "";
    form.elements.fornadas_reais.value = lote?.gas?.fornadas ?? "";
    gasCampos.hidden = gasCampos.disabled = modo === "receita";
    dadosLote.hidden = dadosLote.disabled = modo !== "lote";
    receitaLote.hidden = receitaLote.disabled = modo !== "receita";
    temposLote.hidden = temposLote.disabled = modo === "receita";
    observacao.hidden = modo !== "lote";
    fornoAjuda.hidden = Boolean(lote);
    form.elements.data_producao.value = lote?.data_producao || calendario.format(new Date());
    sabor.setCustomValidity("");
    for (const campo of ["massas", "gramas"]) {
      form.elements[campo].setCustomValidity("");
      if (lote) form.elements[campo].value = String(lote[campo]).replace(".", ",");
    }
    prepararReceita(lote?.receita_id || "");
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
      sabor.value = lote.sabor || "";
      if (!lote.sabor) form.elements.gramas.value = "";
    }
    mostrarEspessura();
    const [acao, gravar] = acoesEdicao[modo];
    titulo.textContent = lote ? acao + codigo(lote) : "Registrar lote";
    salvar.textContent = gravar;
  }

  function abrirFormulario(lote, campo, modo = "lote") {
    if (ocupado) return;
    preparar(lote, modo);
    painel.hidden = false;
    novo.disabled = true;
    salvar.disabled = modo === "receita" && !receitas;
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
    salvar.disabled = false;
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

  function renderizar(lotes, saborPreferido) {
    lotesAtuais = lotes;
    corpo.replaceChildren();
    let totalPerdas = 0;
    for (const lote of lotes) {
      const aguardaCorte = lote.biscoitos == null;
      const incompleto = lote.corte_parcial || metricas.sellableUnits(lote) == null;
      totalPerdas += lote.perdas ?? 0;
      const linha = modelo.content.firstElementChild.cloneNode(true);
      linha.querySelector("h3").textContent = lote.sabor || "Sabor a definir";
      if (lote.receita_id) {
        const rotuloReceita = linha.querySelector(".lote-receita");
        rotuloReceita.dataset.receitaId = lote.receita_id;
        mostrarReceita(rotuloReceita);
      }
      linha.querySelector(".lote-padrao").textContent = rotuloEspessura(lote);
      linha.querySelector(".lote-codigo").textContent = codigo(lote);
      const dia = linha.querySelector("time");
      dia.dateTime = lote.data_producao;
      dia.textContent = dataBr(lote.data_producao);
      linha.querySelector(".lote-massas").textContent = numero.format(lote.massas);
      linha.querySelector(".lote-peso").textContent = lote.sabor ? numero.format(lote.gramas / lote.massas) + " g" : "A definir";
      const ausente = lote.dados_perdidos ? "Sem registro" : "A informar";
      linha.querySelector(".lote-corte").textContent = aguardaCorte ? ausente : numero.format(lote.biscoitos);
      linha.querySelector(".lote-perdas").textContent = lote.perdas == null ? ausente : numero.format(lote.perdas);
      if (lote.montagem) {
        const info = linha.querySelector(".lote-montagem");
        info.hidden = false;
        info.textContent = `Montagem: ${formatoNumero(lote.montagem.discos)} discos aproveitáveis · ${formatoNumero(lote.montagem.finalizados)} finalizados · ${metricas.sellableUnits(lote) == null ? "Rendimento pendente" : `${formatoNumero(lote.montagem.vendaveis)} vendáveis`} · Recheio real: ${formatoNumero(lote.montagem.recheio_gramas)} g`;
        if (lote.montagem.finalizados != null && lote.montagem.vendaveis != null) info.append(` · Perdas da montagem: ${lote.montagem.finalizados - lote.montagem.vendaveis}`);
      }
      if (lote.gas?.sessao_id) {
        const sessao = sessoes.find(s => s.id === lote.gas.sessao_id);
        const info = linha.querySelector(".lote-gas"); info.hidden = false;
        info.textContent = `Gás: ${sessao?.nome ?? "Sessão indisponível"} · ${formatoNumero(lote.gas.fornadas)} fornadas · Preaquecimento: ${formatoNumero(sessao?.preheat_minutes)} min × ${sessao?.ciclos ?? "—"} ciclos (${sessao?.estimativa ? "estimativa cadastrada" : "medição real"}). Rateado entre os lotes da sessão.`;
      }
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
      } else if (!classificacoes.profile(lote.sabor)) {
        situacao.textContent = "Sabor a informar";
        situacao.dataset.tipo = "pendente";
      } else if (espessuraHistorica(lote)) {
        situacao.textContent = "Histórico separado";
        situacao.dataset.tipo = "inativo";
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
        botaoDeEdicao(lote, "Vincular receita", receita, "receita"),
        botaoDeEdicao(lote, "Informar tempos", form.elements.prep_minutes, "tempos"),
      );
      if (!lote.dados_perdidos) {
        if (aguardaCorte || lote.corte_parcial) {
          const rotulo = lote.corte_parcial ? "Atualizar corte" : "Informar quantidade";
          acoes.append(botaoDeEdicao(lote, rotulo, form.elements.biscoitos));
        }
        if (!espessuraHistorica(lote)) acoes.append(botaoMedias(lote, incompleto));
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
    prepararFiltro(saborPreferido);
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
  form.oninput = event => {
    event.target.setCustomValidity("");
    if (event.target === sabor) mostrarEspessura();
    atualizarMontagem();
  };
  filtroSabor.onchange = mostrarIndicadores;
  novo.onclick = () => abrirFormulario(null, form.elements.data_producao);
  cancelar.onclick = () => { fecharFormulario(edicao?.id); status.textContent = ""; };
  recarregar.onclick = () => location.reload();

  function lerDadosLote() {
    const massas = decimal(form.elements.massas);
    if (massas === null) return null;
    const gramas = decimal(form.elements.gramas);
    if (gramas === null || !form.reportValidity()) return null;
    const informado = sabor.value.trim();
    if (!informado) {
      sabor.setCustomValidity("Informe o sabor do lote.");
      sabor.reportValidity();
      return null;
    }
    const mesmoSabor = edicao && classificacoes.saborKey(informado) === classificacoes.saborKey(edicao.sabor);
    const nomeSabor = mesmoSabor ? edicao.sabor : classificacoes.flavorLabel(informado);
    let montagem = null;
    if (!montagemCampos.disabled) {
      const ler = campo => form.elements[campo].value === "" ? null : form.elements[campo].valueAsNumber;
      montagem = { insumo: form.elements.recheio_insumo.value.trim(), partes_por_unidade: ler("partes_por_unidade"), discos: ler("discos"), finalizados: ler("finalizados"), vendaveis: ler("vendaveis"), recheio_gramas: ler("recheio_gramas") };
      if (montagem.vendaveis != null && metricas.sellableUnits({ montagem }) == null
        || montagem.finalizados != null && montagem.discos != null && montagem.finalizados > Math.floor(montagem.discos / montagem.partes_por_unidade)) {
        form.elements.vendaveis.setCustomValidity("Revise a montagem: os finalizados não podem exceder a capacidade dos discos, e os vendáveis não podem exceder os finalizados.");
        form.elements.vendaveis.reportValidity(); return null;
      }
    }
    return {
      montagem, montagem_informada: true,
      data_producao: form.elements.data_producao.value, sabor: nomeSabor, massas, gramas,
      biscoitos: form.elements.biscoitos.value === "" ? null : form.elements.biscoitos.valueAsNumber,
      corte_parcial: form.elements.corte_parcial.checked, observacao: form.elements.observacao.value.trim(),
      perdas: form.elements.perdas.value === "" ? null : form.elements.perdas.valueAsNumber,
      perdas_pendentes: form.elements.perdas.value === "", tempos_informados: true,
      receita_id: edicao?.receita_id ?? null, classificacao_por_sabor: true,
    };
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (ocupado || salvar.disabled) return;
    let dados;
    if (modoEdicao === "receita") {
      if (!receitas) return;
      dados = { somente_classificacao: true, classificacao_por_sabor: true, receita_id: receita.value || null };
    } else if (modoEdicao === "tempos") dados = { somente_tempos: true };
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
    if (!gasCampos.disabled) Object.assign(valores, { gas_informado: true, gas: {
      sessao_id: form.elements.sessao_id.value || null,
      fornadas: form.elements.fornadas_reais.value === "" ? null : form.elements.fornadas_reais.valueAsNumber,
    } });
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    ocupado = form.inert = true;
    status.textContent = "Salvando lote…";
    try {
      const lotes = await auth.producao({ ...valores, operacao: tentativa.operacao });
      const atualizado = lotes.find(lote => lote.id === id);
      renderizar(lotes, modoEdicao === "lote" ? atualizado.sabor : undefined);
      status.textContent = "Lote " + codigo(atualizado) + " salvo.";
      fecharFormulario(id);
    } catch (erro) {
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally { ocupado = form.inert = false; }
  };
  document.querySelector("[data-diario]").hidden = false;
  document.querySelector("#sabores").replaceChildren(...Array.from(saboresConhecidos.values(), nome => new Option(nome, nome)));
  preparar();
  carregarReceitas();
  status.textContent = "Carregando diário…";
  try {
    try { sessoes = await auth.sessoesForno(); prepararSessoes(); }
    catch (erro) { document.querySelector("#sessao-status").textContent = erro.message; }
    renderizar(await auth.producao());
    salvar.disabled = novo.disabled = false;
    status.textContent = "";
  } catch (erro) {
    status.textContent = erro.message;
    recarregar.hidden = false;
  }
});
