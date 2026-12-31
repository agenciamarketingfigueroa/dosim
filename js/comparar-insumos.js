(() => {
  const medidas = {
    g: { unidadeBase: "kg", fator: 1, escala: 1000, unidadeMenor: "g" },
    kg: { unidadeBase: "kg", fator: 1000, escala: 1000, unidadeMenor: "g" },
    ml: { unidadeBase: "l", fator: 1, escala: 1000, unidadeMenor: "ml" },
    l: { unidadeBase: "l", fator: 1000, escala: 1000, unidadeMenor: "ml" },
    cm: { unidadeBase: "m", fator: 1, escala: 100, unidadeMenor: "cm" },
    m: { unidadeBase: "m", fator: 100, escala: 100, unidadeMenor: "cm" },
    un: { unidadeBase: "un", fator: 1, escala: 1, unidadeMenor: "un" },
  };
  const calendario = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const chave = valor => (valor ?? "").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
  const quantidadeValida = valor => Number.isSafeInteger(valor) && valor > 0;
  const centavosValidos = valor => Number.isSafeInteger(valor) && valor >= 0;

  function dataValida(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
    const data = new Date(valor + "T00:00:00Z");
    return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
  }

  function calcular(registro) {
    const unidade = chave(registro.unidade);
    const medida = Object.hasOwn(medidas, unidade) ? medidas[unidade] : null;
    const unidadesInteiras = Math.round(Number(registro.embalagem_quantidade) * 10000);
    const quantidadePacotes = registro.tipo === "compra" ? registro.pacotes : registro.quantidade_minima ?? 1;
    const quantidadeNormalizada = medida && quantidadeValida(unidadesInteiras * medida.fator)
      ? unidadesInteiras * medida.fator : null;
    const quantidadeTotal = quantidadeNormalizada != null && quantidadeValida(quantidadePacotes)
      ? quantidadeNormalizada * quantidadePacotes / (10000 * medida.escala) : null;
    const subtotal = centavosValidos(registro.preco_centavos) && quantidadeValida(quantidadePacotes)
      ? registro.preco_centavos * quantidadePacotes : null;
    const subtotalCentavos = centavosValidos(subtotal) ? subtotal : null;
    const freteCentavos = registro.frete_status === "nao_se_aplica" ? 0
      : registro.frete_status === "informado" && centavosValidos(registro.frete_centavos) ? registro.frete_centavos : null;
    const total = subtotalCentavos != null && freteCentavos != null ? subtotalCentavos + freteCentavos : null;
    const desembolsoCentavos = centavosValidos(total) ? total : null;
    const centavosPorUnidade = desembolsoCentavos != null && quantidadeTotal > 0 ? desembolsoCentavos / quantidadeTotal : null;
    const valorUnitario = centavosPorUnidade == null ? null : centavosPorUnidade / 100;
    const valoresUnitarios = valorUnitario == null ? {} : {
      [medida.unidadeMenor]: valorUnitario / medida.escala,
      [medida.unidadeBase]: valorUnitario,
    };
    return {
      unidadeBase: medida?.unidadeBase ?? null,
      quantidadePacotes: quantidadeValida(quantidadePacotes) ? quantidadePacotes : null,
      quantidadeNormalizada, quantidadeTotal, subtotalCentavos, freteCentavos, desembolsoCentavos,
      fretePendente: freteCentavos == null,
      valorUnitarioSemFrete: subtotalCentavos != null && quantidadeTotal > 0 ? subtotalCentavos / quantidadeTotal / 100 : null,
      centavosPorUnidade, valorUnitario, valoresUnitarios,
    };
  }

  function comparar(registros, hoje = calendario.format(new Date())) {
    const cotacoes = registros.filter(registro => registro.tipo === "cotacao" && dataValida(registro.data) && registro.data <= hoje);
    cotacoes.sort((a, b) => b.data.localeCompare(a.data)
      || (Date.parse(b.criado_em) || 0) - (Date.parse(a.criado_em) || 0));

    const grupos = new Map();
    for (const registro of cotacoes) {
      const valores = calcular(registro);
      if (!valores.unidadeBase || valores.quantidadeNormalizada == null) continue;
      const marca = chave(registro.marca);
      const variante = chave(registro.variante);
      const grupo = JSON.stringify([registro.insumo_id, marca, variante, valores.unidadeBase]);
      if (!grupos.has(grupo)) {
        grupos.set(grupo, {
          insumo_id: registro.insumo_id, marca: registro.marca, variante: registro.variante,
          unidadeBase: valores.unidadeBase, identificado: Boolean(marca && variante), atuais: new Map(),
        });
      }
      const atuais = grupos.get(grupo).atuais;
      const oferta = JSON.stringify([registro.fornecedor_id, chave(registro.vendedor),
        valores.quantidadeNormalizada, valores.quantidadePacotes]);
      if (!atuais.has(oferta)) {
        atuais.set(oferta, { registro, ...valores, estimativa: registro.confirmado !== true,
          vencida: Boolean(registro.validade && registro.validade < hoje) });
      }
    }

    return [...grupos.values()].map(({ atuais, ...grupo }) => {
      const opcoes = [...atuais.values()];
      const ordenarPorPreco = (a, b) => a.centavosPorUnidade - b.centavosPorUnidade || a.desembolsoCentavos - b.desembolsoCentavos;
      const vigentes = grupo.identificado ? opcoes.filter(opcao => !opcao.vencida && opcao.centavosPorUnidade != null).sort(ordenarPorPreco) : [];
      const [melhor = null, segunda = null] = vigentes.filter(opcao => !opcao.estimativa);
      const melhorEstimativa = vigentes.find(opcao => opcao.estimativa) ?? null;
      const diferencaCentavos = segunda && melhor ? segunda.centavosPorUnidade - melhor.centavosPorUnidade : null;
      const diferencaPercentual = diferencaCentavos == null ? null
        : segunda.centavosPorUnidade ? diferencaCentavos / segunda.centavosPorUnidade * 100 : 0;
      return { ...grupo, dataComparacao: hoje, opcoes, melhor, segunda, melhorEstimativa, diferencaCentavos, diferencaPercentual };
    });
  }

  globalThis.DoSimInsumosComparador = Object.freeze({ calcular, comparar });
})();
