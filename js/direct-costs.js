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
    const { profile, SALGADO_3_MM, NINHO_RECHEADO, saborKey } = globalThis.DoSimProductionPatterns;
    const registros = gastos.filter(item => item.receita_id === receitaId);
    if (saborKey(sabor) === "ninho com nutella") return { padraoId: NINHO_RECHEADO, registro: registros.find(item => item.padrao_id === NINHO_RECHEADO) };
    if (profile(sabor)?.grupo === "salgado") {
      return { padraoId: SALGADO_3_MM, registro: registros.find(item => item.padrao_id === SALGADO_3_MM) };
    }
    const base = registros.find(item => !item.padrao_id);
    const idsDeSeisMm = new Set(padroes.filter(item => item.grupo === "doce" && item.espessura_mm === 6).map(item => item.id));
    const historicos = registros.filter(item => idsDeSeisMm.has(item.padrao_id) && item.configuracao);
    if (!base?.configuracao && historicos.length === 1) return { padraoId: historicos[0].padrao_id, registro: historicos[0] };
    return { padraoId: null, registro: base };
  }

  function calcularPorSabor(receita, sabor, lotes, insumos, configuracao, forno, sessoes = []) {
    const modelo = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const finalizacao = recipeFinishing(receita);
    const comparaveis = (lotes ?? []).filter(lote => modelo.matchesFlavor(lote, sabor)
      && (finalizacao ? lote.montagem?.partes_por_unidade === finalizacao.partes_por_unidade : !lote.montagem));
    const vinculados = comparaveis.filter(lote => lote.receita_id);
    const usaHistoricoDoSabor = !summarize(vinculados).productionCount;
    const amostra = usaHistoricoDoSabor ? comparaveis : vinculados.filter(lote => lote.receita_id === receita.id);
    const producao = lotes == null ? null : summarize(amostra);
    const tempo = configuracao?.tempo_forno_minutos ?? (modelo.profile(sabor)?.grupo === "salgado" ? null : forno?.tempo_minutos);
    // A finalização nunca entra no peso ou custo dos ingredientes da massa.
    const ingredientes = finalizacao ? receita.ingredientes.filter(item => chave(item.nome) !== chave(finalizacao.insumo)) : receita.ingredientes;
    const base = calcular(ingredientes, insumos, configuracao, { ...forno, tempo_minutos: tempo }, producao?.yieldPerRecipe);
    const reais = amostra.filter(lote => summarize([lote]).productionCount && custoValido(lote.montagem?.recheio_gramas)
      && finalizacao && chave(lote.montagem.insumo ?? (modelo.saborKey(lote.sabor) === "ninho com nutella" ? "Nutella" : "")) === chave(finalizacao.insumo));
    const vendaveis = reais.reduce((total, lote) => total + globalThis.DoSimProductionMetrics.sellableUnits(lote), 0);
    const gramasPorUnidade = vendaveis > 0 ? reais.reduce((total, lote) => total + lote.montagem.recheio_gramas, 0) / vendaveis : finalizacao?.gramas_por_unidade;
    const compra = finalizacao && insumos.find(item => chave(item.nome) === chave(finalizacao.insumo) && item.categoria === "ingrediente");
    const recheioPorBiscoito = finalizacao ? custoDoInsumo({ quantidade: gramasPorUnidade, unidade: "g" }, compra) : 0;
    const gas = productionGas(amostra, lotes ?? [], sessoes, forno, configuracao, base.gasPorReceita);
    const massaPorReceita = somarCustos([base.ingredientesPorReceita, base.materiaisPorReceita, gas.total]);
    const massaPorBiscoito = quantidadeValida(producao?.yieldPerRecipe) && massaPorReceita != null ? massaPorReceita / producao.yieldPerRecipe : null;
    const semEmbalagem = somarCustos([massaPorBiscoito, recheioPorBiscoito]);
    return { ...base, producao, usaHistoricoDoSabor, massaPorBiscoito, recheioPorBiscoito, gramasPorUnidade,
      recheioEstimado: !vendaveis && finalizacao?.estimativa !== false, gas, gasPorReceita: gas.total,
      porReceita: somarCustos([massaPorReceita, quantidadeValida(producao?.yieldPerRecipe) && recheioPorBiscoito != null ? recheioPorBiscoito * producao.yieldPerRecipe : finalizacao ? null : 0]),
      porBiscoitoSemEmbalagem: semEmbalagem, porBiscoito: somarCustos([semEmbalagem, base.embalagemPorBiscoito]) };
  }

  function recipeFinishing(receita) {
    if (receita?.finalizacao !== undefined && receita.finalizacao !== null) return receita.finalizacao.ativa === false ? null : receita.finalizacao;
    return globalThis.DoSimProductionPatterns.saborKey(receita?.nome) === "ninho com nutella"
      ? { partes_por_unidade: 2, insumo: "Nutella", gramas_por_unidade: 7, estimativa: true } : null;
  }

  function gasMinutes(forno, minutos) {
    return minutos === 0 ? 0 : custoFornada({ ...forno, tempo_minutos: minutos });
  }

  function productionGas(amostra, todos, sessoes, forno, configuracao, fallback) {
    const concluidos = amostra.filter(lote => globalThis.DoSimProductionMetrics.summarize([lote]).productionCount);
    const comSessao = concluidos.filter(lote => lote.gas?.sessao_id);
    if (comSessao.length) {
      let aquecimento = 0, assar = 0, receitas = 0, minutosPre = 0, minutosForno = 0, estimado = false;
      if (comSessao.length !== concluidos.length) return { total: null, pre: null, forno: null, estimado: false };
      for (const lote of comSessao) {
        const sessao = sessoes.find(item => item.id === lote.gas.sessao_id);
        const relacionados = todos.filter(item => item.gas?.sessao_id === lote.gas.sessao_id);
        const duracao = item => quantidadeValida(item.gas?.fornadas) && custoValido(item.oven_minutes_per_batch) ? item.gas.fornadas * item.oven_minutes_per_batch : null;
        const totalMinutos = somarCustos(relacionados.map(duracao));
        const minutos = duracao(lote);
        if (!sessao || !quantidadeValida(totalMinutos) || minutos == null || !custoValido(sessao.preheat_minutes)) return { total: null, pre: null, forno: null, estimado: false };
        const parcela = sessao.preheat_minutes * sessao.ciclos * minutos / totalMinutos;
        const pre = gasMinutes(forno, parcela), custo = gasMinutes(forno, minutos);
        if (pre == null || custo == null) return { total: null, pre: null, forno: null, estimado: false };
        aquecimento += pre; assar += custo; receitas += lote.massas;
        minutosPre += parcela; minutosForno += minutos; estimado ||= sessao.estimativa;
      }
      return { total: (aquecimento + assar) / receitas, pre: aquecimento / receitas, forno: assar / receitas,
        minutosPre: minutosPre / receitas, minutosForno: minutosForno / receitas, estimado };
    }
    if (configuracao?.fornadas_por_receita === 0) return { total: 0, pre: 0, forno: 0, estimado: true };
    const precoPre = custoValido(forno?.preheat_minutes) ? gasMinutes(forno, forno.preheat_minutes) : null;
    const pre = precoPre != null && quantidadeValida(configuracao?.receitas_por_sessao)
      ? precoPre / configuracao.receitas_por_sessao : null;
    // Chamadas históricas sem esse parâmetro continuam compatíveis.
    const aquecimento = forno && !Object.hasOwn(forno, "preheat_minutes") ? 0 : pre;
    return { total: somarCustos([fallback, aquecimento]), pre: aquecimento, forno: fallback,
      minutosPre: aquecimento == null ? null : forno.preheat_minutes / configuracao?.receitas_por_sessao,
      minutosForno: configuracao?.fornadas_por_receita * (configuracao?.tempo_forno_minutos ?? forno?.tempo_minutos), estimado: true };
  }

  globalThis.DoSimDirectCosts = Object.freeze({ calcular, calcularPadrao, calcularPorSabor, consumoPorSabor, custoFornada, recipeFinishing, productionGas, chaveInsumo: chave });
})();
