(() => {
  const unidades = {
    g: { tipo: "massa", fator: 1 }, kg: { tipo: "massa", fator: 1000 },
    ml: { tipo: "volume", fator: 1 }, l: { tipo: "volume", fator: 1000 },
    cm: { tipo: "comprimento", fator: 1 }, m: { tipo: "comprimento", fator: 100 },
    un: { tipo: "unidade", fator: 1 },
  };
  const unidadesReceita = {
    ...unidades,
    "scoop 3g": { tipo: "massa", fator: 3 },
    "scoop 5g": { tipo: "massa", fator: 5 },
    "scoop 15g": { tipo: "massa", fator: 15 },
  };
  const chave = texto => texto.trim().toLocaleLowerCase("pt-BR");
  const quantidadeValida = quantidade => Number.isFinite(quantidade) && quantidade > 0;
  const custoValido = custo => Number.isFinite(custo) && custo >= 0;

  function custoDoInsumo(item, compra, unidadesUso = unidades) {
    if (!compra || !quantidadeValida(item.quantidade) || !quantidadeValida(compra.quantidade) || !custoValido(compra.preco)) return null;
    const uso = chave(item.unidade);
    const compraUnidade = chave(compra.unidade);
    if (!Object.hasOwn(unidadesUso, uso) || !Object.hasOwn(unidades, compraUnidade)) return null;
    const unidadeUsada = unidadesUso[uso];
    const unidadeComprada = unidades[compraUnidade];
    if (unidadeUsada.tipo !== unidadeComprada.tipo) return null;
    return compra.preco * (item.quantidade * unidadeUsada.fator) / (compra.quantidade * unidadeComprada.fator);
  }

  function custoFornada(forno) {
    const { tempo_minutos, preco_botijao, capacidade_kg, consumo_g_h } = forno ?? {};
    if (!custoValido(preco_botijao) || ![tempo_minutos, capacidade_kg, consumo_g_h].every(quantidadeValida)) return null;
    return (preco_botijao / capacidade_kg) * (consumo_g_h / 1000) * (tempo_minutos / 60);
  }

  function somarCustos(valores) {
    return valores.every(custoValido) ? valores.reduce((total, valor) => total + valor, 0) : null;
  }

  function calcular(ingredientes, insumos, configuracao, forno, rendimento) {
    const { materiais, embalagem, fornadas_por_receita } = configuracao ?? {};
    const compras = new Map(insumos.map(insumo => [insumo.id, insumo]));
    const comprasIngredientes = new Map(insumos.filter(insumo => !insumo.categoria || insumo.categoria === "ingrediente")
      .map(insumo => [chave(insumo.nome), insumo]));
    const itens = ingredientes.map(item => {
      const compra = comprasIngredientes.get(chave(item.nome));
      return { nome: item.nome, quantidade: item.quantidade, unidade: item.unidade, compra,
        custo: custoDoInsumo(item, compra, unidadesReceita) };
    });
    const ingredientesPorReceita = itens.length ? somarCustos(itens.map(item => item.custo)) : null;
    const materiaisPorReceita = Array.isArray(materiais) ? somarCustos(materiais.map(item => {
      const compra = compras.get(item.insumo_id);
      return compra?.categoria === "material" ? custoDoInsumo(item, compra) : null;
    })) : null;
    const precoFornada = custoFornada(forno);
    const gasPorReceita = fornadas_por_receita === 0 ? 0 : quantidadeValida(fornadas_por_receita) && precoFornada != null
      ? fornadas_por_receita * precoFornada : null;

    let embalagemPorBiscoito = embalagem?.sem_embalagem === true ? 0 : null;
    const compraEmbalagem = compras.get(embalagem?.insumo_id);
    if (compraEmbalagem?.categoria === "embalagem" && Number.isSafeInteger(embalagem.unidades_por_embalagem) && embalagem.unidades_por_embalagem > 0) {
      const precoPacote = custoDoInsumo({ quantidade: 1, unidade: "un" }, compraEmbalagem);
      if (precoPacote != null) embalagemPorBiscoito = precoPacote / embalagem.unidades_por_embalagem;
    }

    const porReceita = somarCustos([ingredientesPorReceita, materiaisPorReceita, gasPorReceita]);
    const porBiscoitoSemEmbalagem = porReceita != null && quantidadeValida(rendimento) ? porReceita / rendimento : null;
    const porBiscoito = somarCustos([porBiscoitoSemEmbalagem, embalagemPorBiscoito]);
    return { itens, ingredientesPorReceita, materiaisPorReceita, gasPorReceita, embalagemPorBiscoito, porReceita, porBiscoitoSemEmbalagem, porBiscoito };
  }

  function calcularPadrao(receita, padrao, lotes, insumos, configuracao, forno) {
    const selecao = { receita_id: receita.id, padrao_id: padrao?.id ?? null };
    const producao = lotes == null ? null : globalThis.DoSimProductionMetrics.summarize(
      lotes.filter(lote => globalThis.DoSimProductionPatterns.matches(lote, selecao))
    );
    const fornoDoPadrao = padrao ? { ...forno, tempo_minutos: configuracao?.tempo_forno_minutos } : forno;
    return { producao, ...calcular(receita.ingredientes, insumos, configuracao, fornoDoPadrao, producao?.yieldPerRecipe) };
  }

  function consumoPorSabor(receitaId, sabor, gastos, padroes = []) {
    const { profile, SALGADO_3_MM } = globalThis.DoSimProductionPatterns;
    const registros = gastos.filter(item => item.receita_id === receitaId);
    if (profile(sabor)?.grupo === "salgado") {
      return { padraoId: SALGADO_3_MM, registro: registros.find(item => item.padrao_id === SALGADO_3_MM) };
    }
    const base = registros.find(item => !item.padrao_id);
    const idsDeSeisMm = new Set(padroes.filter(item => item.grupo === "doce" && item.espessura_mm === 6).map(item => item.id));
    const historicos = registros.filter(item => idsDeSeisMm.has(item.padrao_id) && item.configuracao);
    if (!base?.configuracao && historicos.length === 1) return { padraoId: historicos[0].padrao_id, registro: historicos[0] };
    return { padraoId: null, registro: base };
  }

  function calcularPorSabor(receita, sabor, lotes, insumos, configuracao, forno) {
    const modelo = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const comparaveis = (lotes ?? []).filter(lote => modelo.matchesFlavor(lote, sabor));
    const vinculados = comparaveis.filter(lote => lote.receita_id);
    const usaHistoricoDoSabor = !summarize(vinculados).productionCount;
    const amostra = usaHistoricoDoSabor ? comparaveis : vinculados.filter(lote => lote.receita_id === receita.id);
    const producao = lotes == null ? null : summarize(amostra);
    const tempo = configuracao?.tempo_forno_minutos ?? (modelo.profile(sabor)?.grupo === "salgado" ? null : forno?.tempo_minutos);
    return { producao, usaHistoricoDoSabor,
      ...calcular(receita.ingredientes, insumos, configuracao, { ...forno, tempo_minutos: tempo }, producao?.yieldPerRecipe) };
  }

  globalThis.DoSimDirectCosts = Object.freeze({ calcular, calcularPadrao, calcularPorSabor, consumoPorSabor, custoFornada, chaveInsumo: chave });
})();
