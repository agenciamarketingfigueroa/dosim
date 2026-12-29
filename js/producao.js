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
  const observacao = document.querySelector("#lote-observacao");
  const fornoAjuda = document.querySelector("#forno-ajuda");
  const receita = form.elements.receita_id;
  const receitasStatus = document.querySelector("#receitas-status");
  const selecaoTempos = document.querySelector("#selecao-tempos");
  const amostraTempos = document.querySelector("#medias-tempo-amostra");
  const indicadoresTempo = {
    activeMinutesPerRecipe: document.querySelector("#tempo-ativo-receita"),
    activeMinutesPerCookie: document.querySelector("#tempo-ativo-biscoito"),
    ovenMinutesPerBatch: document.querySelector("#tempo-forno-medio"),
  };
  const metricas = globalThis.DoSimProductionMetrics;
  const camposTempo = ["prep_minutes", "shaping_minutes", "packaging_minutes", "oven_minutes_per_batch"];
  const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const media = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
  const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const codigo = lote => "L-" + String(lote.numero).padStart(3, "0");
  const minutos = valor => valor == null ? "A informar" : numero.format(valor) + " min";
  let lotesAtuais = [];
  let receitaPreferida = new URLSearchParams(location.search).get("receita");
  let receitas;
  let edicao, id, tentativa, ocupado = false;

  function prepararReceita(vinculo = "") {
    const opcoes = [new Option("Sem receita vinculada", "")];
    for (const [idReceita, nome] of receitas || []) opcoes.push(new Option(nome, idReceita));
    if (vinculo && !receitas?.has(vinculo)) opcoes.push(new Option("Receita vinculada", vinculo));
    receita.replaceChildren(...opcoes);
    receita.value = vinculo;
    receita.disabled = !receitas;
  }

  function mostrarReceita(rotulo) {
    const nome = receitas?.get(rotulo.dataset.receitaId);
    rotulo.textContent = nome ? "Receita · " + nome : "";
    rotulo.hidden = !nome;
  }

  function mostrarMediasTempos() {
    const idReceita = selecaoTempos.value;
    const dados = idReceita && metricas.summarize(lotesAtuais.filter(lote => lote.receita_id === idReceita));
    for (const [campo, indicador] of Object.entries(indicadoresTempo)) {
      indicador.textContent = dados?.[campo] == null ? "—" : media.format(dados[campo]);
    }
    if (!dados) {
      amostraTempos.textContent = "Vincule um lote a uma receita para acompanhar os tempos médios.";
    } else if (dados.activeCount || dados.ovenCount) {
      amostraTempos.textContent = `Lotes com tempos registrados · ${dados.activeCount} com trabalho ativo completo e ${dados.ovenCount} com tempo de forno.`;
    } else {
      amostraTempos.textContent = "Os lotes finalizados desta receita ainda não têm medições suficientes.";
    }
  }

  function prepararMediasTempos() {
    const opcoes = new Map();
    for (const lote of lotesAtuais) {
      if (!lote.receita_id || opcoes.has(lote.receita_id)) continue;
      const nome = receitas?.get(lote.receita_id) || (lote.sabor ? `${lote.sabor} · ${codigo(lote)}` : `Receita do lote ${codigo(lote)}`);
      opcoes.set(lote.receita_id, nome);
    }
    const opcoesOrdenadas = [...opcoes].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
    selecaoTempos.replaceChildren(...opcoesOrdenadas.map(([idReceita, nome]) => new Option(nome, idReceita)));
    if (opcoes.has(receitaPreferida)) selecaoTempos.value = receitaPreferida;
    if (!opcoes.size) selecaoTempos.append(new Option("Sem lotes vinculados", ""));
    selecaoTempos.disabled = !opcoes.size;
    mostrarMediasTempos();
  }

  async function carregarReceitas() {
    try {
      const dados = await auth.receitas();
      receitas = new Map(dados.map(item => [item.id, item.nome]));
      prepararReceita(receita.value);
      corpo.querySelectorAll(".lote-receita[data-receita-id]").forEach(mostrarReceita);
      prepararMediasTempos();
    } catch {
      receitasStatus.textContent = "Receitas indisponíveis. Você pode salvar os demais dados do lote.";
      receitasStatus.hidden = false;
    }
  }

  function preparar(lote = null, somenteTempos = false) {
    edicao = lote;
    id = lote?.id || crypto.randomUUID();
    tentativa = null;
    form.reset();
    dadosLote.hidden = dadosLote.disabled = somenteTempos;
    observacao.hidden = somenteTempos;
    fornoAjuda.hidden = Boolean(lote);
    form.elements.data_producao.value = lote?.data_producao || calendario.format(new Date());
    form.elements.sabor.setCustomValidity("");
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
      form.elements.sabor.value = lote.sabor || "";
      if (!lote.sabor) form.elements.gramas.value = "";
    }
    const acao = somenteTempos ? "Informar tempos do lote " : "Editar lote ";
    titulo.textContent = lote ? acao + codigo(lote) : "Registrar lote";
    salvar.textContent = somenteTempos ? "Salvar tempos" : "Salvar lote";
  }

  function abrirFormulario(lote, campo, somenteTempos = false) {
    if (ocupado) return;
    preparar(lote, somenteTempos);
    painel.hidden = false;
    novo.disabled = true;
    novo.setAttribute("aria-expanded", "true");
    status.textContent = "";
    campo.focus();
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
    let massasCortadas = 0, biscoitos = 0, pesoTotal = 0, massasPesadas = 0, totalPerdas = 0;
    let perdasAposCorte = 0;
    for (const lote of lotes) {
      const aguardaCorte = lote.biscoitos == null;
      const incompleto = aguardaCorte || lote.corte_parcial || lote.perdas == null;
      if (!lote.dados_perdidos && !lote.fora_das_medias && !incompleto) {
        massasCortadas += lote.massas;
        biscoitos += lote.biscoitos;
        perdasAposCorte += lote.perdas;
        if (lote.sabor) {
          pesoTotal += lote.gramas;
          massasPesadas += lote.massas;
        }
      }
      totalPerdas += lote.perdas ?? 0;
      const linha = modelo.content.firstElementChild.cloneNode(true);
      linha.querySelector("h3").textContent = lote.sabor || "Sabor a definir";
      if (lote.receita_id) {
        const rotuloReceita = linha.querySelector(".lote-receita");
        rotuloReceita.dataset.receitaId = lote.receita_id;
        mostrarReceita(rotuloReceita);
      }
      linha.querySelector(".lote-codigo").textContent = codigo(lote);
      const dia = linha.querySelector("time");
      dia.dateTime = lote.data_producao;
      dia.textContent = lote.data_producao.split("-").reverse().join("/");
      linha.querySelector(".lote-massas").textContent = numero.format(lote.massas);
      linha.querySelector(".lote-peso").textContent = lote.sabor ? numero.format(lote.gramas / lote.massas) + " g" : "A definir";
      const ausente = lote.dados_perdidos ? "Sem registro" : "A informar";
      linha.querySelector(".lote-corte").textContent = aguardaCorte ? ausente : numero.format(lote.biscoitos);
      linha.querySelector(".lote-perdas").textContent = lote.perdas == null ? ausente : numero.format(lote.perdas);
      if (lote.corte_parcial && !aguardaCorte) linha.querySelector(".lote-corte").append(" (parcial)");
      for (const campo of linha.querySelectorAll("[data-tempo]")) campo.textContent = minutos(lote[campo.dataset.tempo]);
      linha.querySelector(".lote-tempo-ativo").textContent = "Trabalho ativo total · " + minutos(metricas.activeMinutes(lote));

      const situacao = linha.querySelector(".lote-situacao");
      if (lote.dados_perdidos || lote.fora_das_medias) {
        situacao.textContent = lote.dados_perdidos ? "Dados perdidos" : "Fora das médias";
        situacao.dataset.tipo = "inativo";
      } else if (incompleto) {
        situacao.textContent = lote.corte_parcial ? "Corte parcial" : "Incompleto";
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
      const editar = document.createElement("button");
      editar.type = "button";
      editar.textContent = "Editar lote";
      editar.onclick = () => abrirFormulario(lote, form.elements.massas);
      acoes.append(editar);
      const informarTempos = document.createElement("button");
      informarTempos.type = "button";
      informarTempos.textContent = "Informar tempos";
      informarTempos.onclick = () => abrirFormulario(lote, form.elements.prep_minutes, true);
      acoes.append(informarTempos);
      if (!lote.dados_perdidos) {
        if (aguardaCorte || lote.corte_parcial) {
          const informar = document.createElement("button");
          informar.type = "button";
          informar.textContent = lote.corte_parcial ? "Atualizar corte" : "Informar quantidade";
          informar.onclick = () => abrirFormulario(lote, form.elements.biscoitos);
          acoes.append(informar);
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
    document.querySelector("#media-gramas").textContent = massasPesadas ? numero.format(pesoTotal / massasPesadas) : "—";
    document.querySelector("#media-rendimento").textContent = massasCortadas ? numero.format(biscoitos / massasCortadas) : "—";
    document.querySelector("#media-perdas").textContent = massasCortadas ? numero.format(perdasAposCorte / massasCortadas) : "—";
    document.querySelector("#total-perdas").textContent = numero.format(totalPerdas);
    prepararMediasTempos();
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
  selecaoTempos.onchange = () => {
    receitaPreferida = selecaoTempos.value;
    mostrarMediasTempos();
  };
  novo.onclick = () => abrirFormulario(null, form.elements.data_producao);
  cancelar.onclick = () => { fecharFormulario(edicao?.id); status.textContent = ""; };
  recarregar.onclick = () => location.reload();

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
      perdas_pendentes: form.elements.perdas.value === "", receita_id: receita.value || null, tempos_informados: true,
    };
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (ocupado || salvar.disabled) return;
    const dados = dadosLote.disabled ? { somente_tempos: true } : lerDadosLote();
    if (!dados) return;
    const tempos = {};
    for (const campo of camposTempo) {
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
