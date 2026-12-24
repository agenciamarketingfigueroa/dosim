document.addEventListener("DOMContentLoaded", async () => {
  const auth = globalThis.DoSimInternalAuth;
  if (!auth?.isAuthenticated()) {
    location.replace("/area-interna/");
    return;
  }
  const form = document.querySelector("#lote-form");
  const titulo = document.querySelector("#lote-titulo");
  const status = document.querySelector("#producao-status");
  const cancelar = document.querySelector("#cancelar-lote");
  const recarregar = document.querySelector("#recarregar-lotes");
  const corpo = document.querySelector("#lotes");
  const salvar = form.querySelector('[type="submit"]');
  const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const codigo = lote => "L-" + String(lote.numero).padStart(3, "0");
  let edicao, id, tentativa, ocupado = false;

  function preparar(lote = null) {
    edicao = lote;
    id = lote?.id || crypto.randomUUID();
    tentativa = null;
    form.reset();
    form.elements.data_producao.value = lote?.data_producao || calendario.format(new Date());
    form.elements.sabor.setCustomValidity("");
    for (const campo of ["massas", "gramas"]) {
      form.elements[campo].setCustomValidity("");
      if (lote) form.elements[campo].value = String(lote[campo]).replace(".", ",");
    }
    if (lote) {
      form.elements.biscoitos.value = lote.biscoitos ?? "";
      form.elements.perdas.value = lote.perdas ?? "";
      form.elements.corte_parcial.checked = Boolean(lote.corte_parcial);
      form.elements.observacao.value = lote.observacao || "";
      form.elements.sabor.value = lote.sabor || "";
      if (!lote.sabor) form.elements.gramas.value = "";
    }
    titulo.textContent = lote ? "Editar lote " + codigo(lote) : "Registrar lote";
    cancelar.hidden = !lote;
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
        document.getElementById(botao.id)?.focus();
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
      const linha = corpo.insertRow();
      const identificacao = document.createElement("th");
      identificacao.scope = "row";
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "order-action";
      editar.textContent = codigo(lote);
      editar.setAttribute("aria-label", "Editar lote " + codigo(lote));
      const abrirEdicao = campo => {
        if (ocupado) return;
        preparar(lote);
        status.textContent = "";
        campo.focus();
      };
      editar.onclick = () => abrirEdicao(form.elements.massas);
      identificacao.append(editar);
      if (lote.dados_perdidos) identificacao.append(" · Dados perdidos, fora das médias");
      else if (incompleto) identificacao.append(" · Incompleto, fora das médias");
      else if (lote.fora_das_medias) identificacao.append(" · Fora das médias");
      if (!lote.dados_perdidos) identificacao.append(document.createElement("br"), botaoMedias(lote, incompleto));
      if (incompleto || lote.dados_perdidos) {
        const rotulo = lote.dados_perdidos ? "Desfazer marcação" : "Marcar dados como perdidos";
        const resultado = lote.dados_perdidos ? " reaberto." : " marcado com dados perdidos.";
        identificacao.append(document.createElement("br"), botaoDeSituacao(lote, "dados_perdidos", rotulo, resultado));
      }
      linha.append(identificacao);
      const dia = document.createElement("time");
      dia.dateTime = lote.data_producao;
      dia.textContent = lote.data_producao.split("-").reverse().join("/");
      linha.insertCell().append(dia);
      const gramaturaPorMassa = lote.sabor ? numero.format(lote.gramas / lote.massas) + " g" : "A definir";
      for (const valor of [lote.sabor || "A definir", numero.format(lote.massas), gramaturaPorMassa]) {
        linha.insertCell().textContent = valor;
      }
      const corte = linha.insertCell();
      if (lote.dados_perdidos) {
        corte.textContent = aguardaCorte ? "Sem registro" : numero.format(lote.biscoitos) + (lote.corte_parcial ? " · Corte parcial" : "");
      } else if (aguardaCorte || lote.corte_parcial) {
        const informar = document.createElement("button");
        informar.type = "button";
        informar.className = "order-action";
        informar.textContent = lote.corte_parcial ? "Atualizar corte" : "Informar quantidade";
        informar.setAttribute("aria-label", informar.textContent + " do lote " + codigo(lote));
        informar.onclick = () => abrirEdicao(form.elements.biscoitos);
        const quantidade = aguardaCorte ? "" : numero.format(lote.biscoitos) + " · ";
        corte.append(lote.corte_parcial ? quantidade + "Corte parcial" : "Aguardando corte", document.createElement("br"), informar);
      } else {
        corte.textContent = numero.format(lote.biscoitos);
      }
      const perdas = linha.insertCell();
      if (lote.perdas != null) perdas.textContent = numero.format(lote.perdas);
      else perdas.textContent = lote.dados_perdidos ? "Sem registro" : "A informar";
      totalPerdas += lote.perdas ?? 0;
      if (lote.observacao) {
        const nota = corpo.insertRow().insertCell();
        nota.colSpan = 7;
        nota.textContent = "Observação do lote " + codigo(lote) + " — " + lote.observacao;
      }
    }
    if (!lotes.length) {
      const vazio = corpo.insertRow().insertCell();
      vazio.colSpan = 7;
      vazio.textContent = "Nenhum lote registrado.";
    }
    document.querySelector("#media-gramas").textContent = massasPesadas ? numero.format(pesoTotal / massasPesadas) + " g por massa" : "—";
    document.querySelector("#media-rendimento").textContent = massasCortadas ? numero.format(biscoitos / massasCortadas) + " biscoitos por massa" : "—";
    document.querySelector("#media-perdas").textContent = massasCortadas ? numero.format(perdasAposCorte / massasCortadas) + " un. por massa" : "—";
    document.querySelector("#total-perdas").textContent = numero.format(totalPerdas);
  }

  function decimal(input) {
    const texto = input.value.trim();
    const valor = Number(texto.replace(",", "."));
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(texto) || valor < .01 || valor > 999999) {
      input.setCustomValidity("Informe de 0,01 a 999999, com até duas casas decimais.");
      input.reportValidity();
      return null;
    }
    return valor;
  }
  form.oninput = event => event.target.setCustomValidity("");
  cancelar.onclick = () => { preparar(); status.textContent = ""; };
  recarregar.onclick = () => location.reload();
  form.onsubmit = async event => {
    event.preventDefault();
    if (ocupado || salvar.disabled) return;
    const massas = decimal(form.elements.massas);
    if (massas === null) return;
    const gramas = decimal(form.elements.gramas);
    if (gramas === null || !form.reportValidity()) return;
    const sabor = form.elements.sabor.value.trim();
    if (!sabor) {
      form.elements.sabor.setCustomValidity("Informe o sabor do lote.");
      form.elements.sabor.reportValidity();
      return;
    }
    const valores = {
      lote: id, data_producao: form.elements.data_producao.value, sabor, massas, gramas,
      biscoitos: form.elements.biscoitos.value === "" ? null : form.elements.biscoitos.valueAsNumber,
      corte_parcial: form.elements.corte_parcial.checked, observacao: form.elements.observacao.value.trim(),
      perdas: form.elements.perdas.value === "" ? null : form.elements.perdas.valueAsNumber,
      perdas_pendentes: form.elements.perdas.value === "", anterior: edicao?.versao || null
    };
    const assinatura = JSON.stringify(valores);
    if (tentativa?.assinatura !== assinatura) tentativa = { assinatura, operacao: crypto.randomUUID() };
    ocupado = form.inert = true;
    status.textContent = "Salvando lote…";
    try {
      const lotes = await auth.producao({ ...valores, operacao: tentativa.operacao });
      renderizar(lotes);
      status.textContent = "Lote " + codigo(lotes.find(lote => lote.id === id)) + " salvo.";
      preparar();
    } catch (erro) {
      status.textContent = erro.message;
      if (erro.status === 409) recarregar.hidden = false;
    } finally { ocupado = form.inert = false; }
  };
  document.querySelector("[data-diario]").hidden = false;
  preparar();
  status.textContent = "Carregando diário…";
  try {
    renderizar(await auth.producao());
    salvar.disabled = false;
    status.textContent = "";
  } catch (erro) {
    status.textContent = erro.message;
    recarregar.hidden = false;
  }
});
