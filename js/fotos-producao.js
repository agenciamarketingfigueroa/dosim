(() => {
  const formatos = ["image/jpeg", "image/png", "image/webp"];
  const limite = 6 * 1024 * 1024;

  function configurar(painel, tipo) {
    const form = painel.querySelector("form");
    const input = form.querySelector('input[type="file"]');
    const foto = painel.querySelector("img");
    const status = painel.querySelector("[role=status]");
    let idAtual;
    let url;
    let leitura = 0;

    function limparFoto() {
      foto.hidden = true;
      foto.removeAttribute("src");
      if (url) URL.revokeObjectURL(url);
      url = null;
    }

    async function carregar(id) {
      const sequencia = ++leitura;
      try {
        const arquivo = await globalThis.DoSimInternalAuth.fotoProducao(tipo, id);
        if (sequencia !== leitura) return;
        limparFoto();
        if (arquivo && formatos.includes(arquivo.type)) {
          url = URL.createObjectURL(arquivo);
          foto.src = url;
          foto.hidden = false;
        }
      } catch (erro) {
        if (sequencia === leitura) status.textContent = erro.message;
      }
    }

    input.onchange = () => input.setCustomValidity("");
    form.onsubmit = async event => {
      event.preventDefault();
      const id = idAtual;
      const arquivo = input.files[0];
      if (!id || !arquivo || form.inert) return;
      if (!formatos.includes(arquivo.type) || arquivo.size > limite) {
        input.setCustomValidity("Escolha uma imagem JPEG, PNG ou WebP de até 6 MB.");
        input.reportValidity();
        return;
      }
      form.inert = true;
      status.textContent = "Enviando foto…";
      try {
        await globalThis.DoSimInternalAuth.fotoProducao(tipo, id, arquivo);
        if (idAtual !== id) return;
        input.value = "";
        status.textContent = "Foto salva.";
        await carregar(id);
      } catch (erro) {
        if (idAtual === id) status.textContent = erro.message;
      } finally {
        if (idAtual === id) form.inert = false;
      }
    };
    window.addEventListener("pagehide", limparFoto);

    return id => {
      if (id === idAtual) return;
      idAtual = id;
      ++leitura;
      painel.hidden = !id;
      form.inert = false;
      input.value = "";
      input.setCustomValidity("");
      status.textContent = "";
      limparFoto();
      if (id) carregar(id);
    };
  }

  globalThis.DoSimFotosProducao = Object.freeze({ configurar });
})();
