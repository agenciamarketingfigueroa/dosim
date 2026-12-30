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
        document.dispatchEvent(new CustomEvent("dosim-foto-atualizada", { detail: { tipo, id } }));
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

  function criarMiniaturas() {
    const arquivos = new Map();
    const urls = new Set();
    const modal = document.createElement("dialog");
    modal.className = "foto-ampliada";
    const imagem = document.createElement("img");
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.textContent = "Fechar foto";
    fechar.onclick = () => modal.close();
    const editar = document.createElement("button");
    editar.type = "button";
    editar.textContent = "Editar cadastro";
    modal.append(imagem, fechar, editar);
    document.body.append(modal);
    async function carregar(tipo, id) {
      if (!id) return null;
      const key = `${tipo}/${id}`;
      if (!arquivos.has(key)) arquivos.set(key, globalThis.DoSimInternalAuth.fotoProducao(tipo, id).then(arquivo => {
        if (!arquivo || !formatos.includes(arquivo.type)) return null;
        const url = URL.createObjectURL(arquivo);
        urls.add(url);
        return url;
      }).catch(() => null));
      return arquivos.get(key);
    }
    window.addEventListener("pagehide", () => { urls.forEach(url => URL.revokeObjectURL(url)); arquivos.clear(); urls.clear(); });
    return { carregar, invalidar(tipo, id) { arquivos.delete(`${tipo}/${id}`); }, botao(tipo, id, nome, aoEditar) {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "insumo-miniatura";
      botao.textContent = "Sem foto";
      botao.setAttribute("aria-label", `Foto de ${nome} e edição do cadastro`);
      botao.onclick = aoEditar;
      carregar(tipo, id).then(url => {
        if (!url) return;
        const mini = document.createElement("img");
        mini.src = url; mini.alt = nome; mini.loading = "lazy";
        botao.replaceChildren(mini);
        botao.onclick = () => {
          imagem.src = url; imagem.alt = nome;
          editar.onclick = () => { modal.close(); aoEditar(); };
          modal.showModal();
        };
      });
      return botao;
    } };
  }
  globalThis.DoSimFotosProducao = Object.freeze({ configurar, criarMiniaturas });
})();
