(() => {
  function url(valor) {
    if (typeof valor !== "string" || !valor.trim()) return null;
    try {
      const destino = new URL(valor.trim());
      return ["https:", "http:"].includes(destino.protocol) && !destino.username && !destino.password ? destino.href : null;
    } catch {
      return null;
    }
  }

  function whatsapp(valor) {
    const contato = typeof valor === "string" ? valor.trim() : "";
    if (!/^\+?[\d\s().-]+$/.test(contato)) return null;
    let numero = contato.replace(/\D/g, "");
    if (!contato.startsWith("+") && (numero.length === 10 || numero.length === 11)) numero = "55" + numero;
    return /^[1-9]\d{7,14}$/.test(numero) ? `https://wa.me/${numero}` : null;
  }

  function rota(fornecedor) {
    if (!fornecedor?.endereco?.trim() || fornecedor.tipo === "online") return null;
    const destino = [fornecedor.endereco, fornecedor.bairro, fornecedor.cidade].filter(Boolean).join(", ");
    const parametros = new URLSearchParams({ api: "1", destination: destino });
    return "https://www.google.com/maps/dir/?" + parametros;
  }

  globalThis.DoSimFornecedoresLinks = Object.freeze({ url, whatsapp, rota });
})();
