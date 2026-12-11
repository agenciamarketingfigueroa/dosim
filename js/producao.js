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
      form.elements.perdas.value = lote.perdas ?? 0;
      form.elements.corte_parcial.checked = Boolean(lote.corte_parcial);
      form.elements.observacao.value = lote.observacao || "";
      form.elements.sabor.value = lote.sabor || "";
      if (!lote.sabor) form.elements.gramas.value = "";
    }
    titulo.textContent = lote ? "Editar lote " + codigo(lote) : "Registrar lote";
    cancelar.hidden = !lote;
  }

  function renderizar(lotes) {
    corpo.replaceChildren();
    let massasCortadas = 0, biscoitos = 0, pesoTotal = 0, massasPesadas = 0, totalPerdas = 0;
    let perdasAposCorte = 0;
    for (const lote of lotes) {
      const perdas = lote.perdas ?? 0;
      const aguardaCorte = lote.biscoitos == null;
      if (!aguardaCorte && !lote.corte_parcial) {
        massasCortadas += lote.massas;
        biscoitos += lote.biscoitos;
        perdasAposCorte += perdas;
      }
      if (lote.sabor) {
        pesoTotal += lote.gramas;
        massasPesadas += lote.massas;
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
      if (aguardaCorte || lote.corte_parcial) {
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
      linha.insertCell().textContent = numero.format(perdas);
      totalPerdas += perdas;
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
      perdas: form.elements.perdas.valueAsNumber, anterior: edicao?.versao || null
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
