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
  const data = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
  const codigo = lote => "L-" + String(lote.numero).padStart(3, "0");
  let edicao, id, tentativa, ocupado = false;

  function preparar(lote = null) {
    edicao = lote;
    id = lote?.id || crypto.randomUUID();
    tentativa = null;
    form.reset();
    for (const campo of ["massas", "gramas"]) {
      form.elements[campo].setCustomValidity("");
      if (lote) form.elements[campo].value = String(lote[campo]).replace(".", ",");
    }
    if (lote) form.elements.biscoitos.value = lote.biscoitos;
    titulo.textContent = lote ? "Editar lote " + codigo(lote) : "Registrar lote";
    cancelar.hidden = !lote;
  }

  function renderizar(lotes) {
    corpo.replaceChildren();
    let massas = 0, biscoitos = 0, peso = 0;
    for (const lote of lotes) {
      massas += lote.massas;
      biscoitos += lote.biscoitos;
      peso += lote.gramas * lote.biscoitos;
      const linha = corpo.insertRow();
      const identificacao = document.createElement("th");
      identificacao.scope = "row";
      const editar = document.createElement("button");
      editar.type = "button";
      editar.className = "order-action";
      editar.textContent = codigo(lote);
      editar.setAttribute("aria-label", "Editar lote " + codigo(lote));
      editar.onclick = () => {
        if (ocupado) return;
        preparar(lote);
        status.textContent = "";
        form.elements.massas.focus();
      };
      const dia = document.createElement("small");
      dia.textContent = data.format(new Date(lote.criado_em));
      identificacao.append(editar, dia);
      linha.append(identificacao);
      for (const valor of [numero.format(lote.massas), numero.format(lote.gramas) + " g", numero.format(lote.biscoitos)]) {
        linha.insertCell().textContent = valor;
      }
    }
    if (!lotes.length) {
      const vazio = corpo.insertRow().insertCell();
      vazio.colSpan = 4;
      vazio.textContent = "Nenhum lote registrado.";
    }
    document.querySelector("#media-gramas").textContent = biscoitos ? numero.format(peso / biscoitos) + " g por biscoito" : "—";
    document.querySelector("#media-rendimento").textContent = massas ? numero.format(biscoitos / massas) + " biscoitos por massa" : "—";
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
    const valores = { lote: id, massas, gramas, biscoitos: form.elements.biscoitos.valueAsNumber, anterior: edicao?.versao || null };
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
