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

  function calcularPorSabor(receita, sabor, lotes, insumos, configuracao, forno, sessoes = [], opcoes = {}) {
    const modelo = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const finalizacao = recipeFinishing(receita);
    const comparaveis = (lotes ?? []).filter(lote => modelo.matchesFlavor(lote, sabor)
      && (finalizacao ? lote.montagem?.partes_por_unidade === finalizacao.partes_por_unidade : !lote.montagem));
    const vinculados = comparaveis.filter(lote => lote.receita_id);
    const usaHistoricoDoSabor = opcoes.amostra ? opcoes.amostra.some(lote => !lote.receita_id) : !summarize(vinculados).productionCount;
    const amostra = opcoes.amostra ?? (usaHistoricoDoSabor ? comparaveis : vinculados.filter(lote => lote.receita_id === receita.id));
    const producao = lotes == null ? null : opcoes.producaoDeReferencia ?? summarize(amostra);
    const tempo = opcoes.fichaTecnica ? receita.oven_minutes_per_batch
      : configuracao?.tempo_forno_minutos ?? (modelo.profile(sabor)?.grupo === "salgado" ? null : forno?.tempo_minutos);
    // A finalização nunca entra no peso ou custo dos ingredientes da massa.
    const ingredientes = finalizacao ? receita.ingredientes.filter(item => chave(item.nome) !== chave(finalizacao.insumo)) : receita.ingredientes;
    const base = calcular(ingredientes, insumos, configuracao, { ...forno, tempo_minutos: tempo }, producao?.yieldPerRecipe);
    const reais = amostra.filter(lote => summarize([lote]).productionCount && custoValido(lote.montagem?.recheio_gramas)
      && finalizacao && chave(lote.montagem.insumo ?? (modelo.saborKey(lote.sabor) === "ninho com nutella" ? "Nutella" : "")) === chave(finalizacao.insumo));
    const vendaveis = reais.reduce((total, lote) => total + globalThis.DoSimProductionMetrics.sellableUnits(lote), 0);
    const gramasPorUnidade = vendaveis > 0 ? reais.reduce((total, lote) => total + lote.montagem.recheio_gramas, 0) / vendaveis : finalizacao?.gramas_por_unidade;
    const compra = finalizacao && insumos.find(item => chave(item.nome) === chave(finalizacao.insumo) && item.categoria === "ingrediente");
    const recheioPorBiscoito = finalizacao ? custoDoInsumo({ quantidade: gramasPorUnidade, unidade: "g" }, compra) : 0;
    const gas = opcoes.fichaTecnica ? gasPelaFicha(amostra, lotes ?? [], sessoes, forno, receita, configuracao, opcoes.receitas)
      : productionGas(amostra, lotes ?? [], sessoes, forno, configuracao, base.gasPorReceita);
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

  function minutosMedidos(lote) {
    return quantidadeValida(lote.gas?.fornadas) && custoValido(lote.oven_minutes_per_batch)
      ? lote.gas.fornadas * lote.oven_minutes_per_batch : null;
  }

  function ratearPreaquecimento(sessao, relacionados, lote, calcularMinutos = minutosMedidos, unicoSemMedicao = false) {
    if (!sessao || !custoValido(sessao.preheat_minutes) || !quantidadeValida(sessao.ciclos)) return null;
    const aquecimento = sessao.preheat_minutes * sessao.ciclos;
    if (unicoSemMedicao && (aquecimento === 0 || relacionados.length === 1)) return aquecimento;
    const totalMinutos = somarCustos(relacionados.map(calcularMinutos));
    const minutos = calcularMinutos(lote);
    return quantidadeValida(totalMinutos) && minutos != null ? aquecimento * minutos / totalMinutos : null;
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
        const minutos = minutosMedidos(lote);
        const parcela = ratearPreaquecimento(sessao, relacionados, lote);
        if (parcela == null) return { total: null, pre: null, forno: null, estimado: false };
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

  function gasPelaFicha(amostra, todos, sessoes, forno, receita, configuracao, fichas = []) {
    const { summarize } = globalThis.DoSimProductionMetrics;
    const { saborKey } = globalThis.DoSimProductionPatterns;
    const concluidos = amostra.filter(lote => summarize([lote]).productionCount);
    const semGas = configuracao.fornadas_por_receita === 0
      && !concluidos.some(lote => lote.gas?.sessao_id || quantidadeValida(lote.gas?.fornadas));
    if (semGas) return { total: 0, pre: 0, forno: 0, minutosPre: 0, minutosForno: 0, estimado: false, estimativas: [], pendencias: [] };

    const pendencias = new Set();
    const estimativas = new Set();
    const amostraGas = concluidos.length ? concluidos : [{ massas: 1 }];
    const receitas = amostraGas.reduce((total, lote) => total + lote.massas, 0);
    const sessoesPorId = new Map((sessoes ?? []).map(sessao => [sessao.id, sessao]));
    const fichasPorId = new Map(fichas.map(item => [item.id, item]));
    fichasPorId.set(receita.id, receita);
    const lotesDaSessao = new Map();
    for (const lote of todos) {
      const id = lote.gas?.sessao_id;
      if (!id) continue;
      if (!lotesDaSessao.has(id)) lotesDaSessao.set(id, []);
      lotesDaSessao.get(id).push(lote);
    }

    const tempo = receita.oven_minutes_per_batch;
    const tempos = amostraGas.map(lote => {
      const reais = lote.gas?.fornadas;
      const medida = quantidadeValida(reais);
      const fornadas = medida ? reais : lote.massas * (configuracao.fornadas_por_receita ?? 1);
      if (!medida) estimativas.add(configuracao.fornadas_por_receita == null
        ? "Gás de forno estimado com uma fornada por receita de referência."
        : "Fornadas não medidas usam a quantidade registrada no custo da receita.");
      if (fornadas > 0 && !quantidadeValida(tempo)) pendencias.add("Informe o tempo por fornada na ficha técnica.");
      const assar = fornadas === 0 ? 0 : quantidadeValida(tempo) ? tempo * fornadas : null;
      if (lote.gas?.sessao_id) {
        const sessao = sessoesPorId.get(lote.gas.sessao_id);
        let estimouRateio = false;
        const duracao = associado => {
          const medido = minutosMedidos(associado);
          if (medido != null) return medido;
          const pares = associado.receita_id ? [] : [...fichasPorId.values()].filter(ficha => saborKey(ficha.nome) === saborKey(associado.sabor));
          const ficha = associado.receita_id ? fichasPorId.get(associado.receita_id) : pares.length === 1 ? pares[0] : null;
          if (!quantidadeValida(ficha?.oven_minutes_per_batch) || !quantidadeValida(associado.gas?.fornadas)) return null;
          estimouRateio = true;
          return ficha.oven_minutes_per_batch * associado.gas.fornadas;
        };
        const pre = ratearPreaquecimento(sessao, lotesDaSessao.get(lote.gas.sessao_id) ?? [], lote, duracao, true);
        if (!sessao) pendencias.add("A sessão de forno vinculada no Diário está indisponível.");
        else if (!custoValido(sessao.preheat_minutes)) pendencias.add("Informe o tempo de pré-aquecimento da sessão no Diário.");
        else if (pre == null) pendencias.add("Complete as fornadas e os tempos dos lotes da sessão para calcular o rateio.");
        if (sessao?.estimativa) estimativas.add("O pré-aquecimento desta sessão foi registrado como estimativa.");
        if (pre != null && estimouRateio) estimativas.add("O rateio do pré-aquecimento usa tempos das fichas nos lotes sem medição.");
        return { assar, pre };
      }

      if (fornadas === 0) return { assar, pre: 0 };
      const preheat = receita.preheat_minutes ?? forno?.preheat_minutes;
      if (!custoValido(preheat)) {
        pendencias.add("Informe o pré-aquecimento na ficha técnica ou nos parâmetros do forno em Custos de Produção.");
        return { assar, pre: null };
      }
      if (preheat === 0) return { assar, pre: 0 };
      const divisor = configuracao.receitas_por_sessao ?? 1;
      estimativas.add(configuracao.receitas_por_sessao == null
        ? "Pré-aquecimento sem sessão medida usa um ciclo por receita de referência."
        : "Pré-aquecimento sem sessão medida usa o rateio cadastrado para a receita.");
      return { assar, pre: preheat * lote.massas / divisor };
    });

    const somaPre = somarCustos(tempos.map(item => item.pre));
    const somaForno = somarCustos(tempos.map(item => item.assar));
    const minutosPre = somaPre == null ? null : somaPre / receitas;
    const minutosForno = somaForno == null ? null : somaForno / receitas;
    const pre = gasMinutes(forno, minutosPre);
    const assar = gasMinutes(forno, minutosForno);
    if ((minutosPre > 0 && pre == null) || (minutosForno > 0 && assar == null)) {
      if (!custoValido(forno?.preco_botijao)) pendencias.add("Cadastre o preço do botijão em Custos de Produção.");
      if (!quantidadeValida(forno?.capacidade_kg)) pendencias.add("Cadastre a capacidade do botijão em Custos de Produção.");
      if (!quantidadeValida(forno?.consumo_g_h)) pendencias.add("Cadastre o consumo do forno em Custos de Produção.");
    }
    return { total: somarCustos([pre, assar]), pre, forno: assar, minutosPre, minutosForno,
      estimado: Boolean(estimativas.size), estimativas: [...estimativas], pendencias: [...pendencias] };
  }

  function selecionarAmostra(receita, sabor, lotes, padroes, gastos) {
    const { saborKey, profile, matchesFlavor, SALGADO_3_MM, NINHO_RECHEADO } = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const finalizacao = recipeFinishing(receita);
    const mesmaFicha = lote => lote.receita_id === receita.id
      && (!lote.receita_versao || !receita.versao || lote.receita_versao === receita.versao);
    const mesmaMontagem = lote => finalizacao
      ? lote.montagem?.partes_por_unidade === finalizacao.partes_por_unidade
        && (!lote.montagem.insumo || chave(lote.montagem.insumo) === chave(finalizacao.insumo))
      : !lote.montagem;
    const maisRecentes = lotes.filter(lote => mesmaFicha(lote) && mesmaMontagem(lote) && lote.sabor
      && !lote.cancelado && !lote.cancelada && !lote.fora_das_medias && !lote.dados_perdidos)
      .sort((a, b) => (b.data_producao ?? "").localeCompare(a.data_producao ?? "") || (b.numero ?? 0) - (a.numero ?? 0));
    const ultimo = maisRecentes.find(lote => saborKey(lote.sabor) === saborKey(sabor));
    const saborReal = ultimo?.sabor ?? sabor;
    const regra = profile(saborReal);
    const registros = gastos.filter(item => item.receita_id === receita.id);
    const cadastrados = padroes.filter(padrao => registros.some(registro => registro.padrao_id === padrao.id));
    const padraoFicha = padroes.find(padrao => padrao.id === receita.padrao_id && receita.padrao_id);
    const padraoLote = padroes.find(padrao => padrao.id === ultimo?.padrao_id && ultimo?.padrao_id);
    const unicoCadastrado = cadastrados.length === 1 ? cadastrados[0] : null;
    const espessura = receita.espessura_mm ?? padraoFicha?.espessura_mm ?? ultimo?.espessura_mm
      ?? padraoLote?.espessura_mm ?? unicoCadastrado?.espessura_mm ?? regra?.espessura_mm;
    const grupo = padraoFicha?.grupo ?? ultimo?.grupo ?? padraoLote?.grupo ?? unicoCadastrado?.grupo ?? regra?.grupo;
    const idRegra = saborKey(saborReal) === "ninho com nutella" ? NINHO_RECHEADO : grupo === "salgado" ? SALGADO_3_MM : null;
    const mesmoPadrao = padrao => padrao.grupo === grupo && padrao.espessura_mm === espessura;
    const correspondentes = cadastrados.filter(mesmoPadrao);
    const padraoId = receita.padrao_id ?? (ultimo?.espessura_mm == null || ultimo.espessura_mm === espessura ? ultimo?.padrao_id : null)
      ?? (correspondentes.length === 1 ? correspondentes[0].id : null) ?? (espessura === regra?.espessura_mm ? idRegra : null);
    const perfil = { nome: receita.nome, espessura_mm: espessura, grupo, padrao_id: padraoId, partes_por_unidade: finalizacao?.partes_por_unidade };
    const registro = registros.find(item => padraoId && item.padrao_id === padraoId) ?? registros.find(item => !item.padrao_id);

    const comparaveis = lotes.filter(lote => {
      if (saborKey(lote.sabor) !== saborKey(saborReal) || (lote.grupo && lote.grupo !== grupo)) return false;
      if (!mesmaMontagem(lote)) return false;
      if (lote.padrao_id && lote.padrao_id !== padraoId) return false;
      if (lote.espessura_mm != null) return lote.espessura_mm === espessura;
      if (lote.padrao_id) return true;
      return espessura === regra?.espessura_mm && matchesFlavor(lote, saborReal);
    });
    const vinculados = comparaveis.filter(lote => lote.receita_id);
    const amostra = summarize(vinculados).productionCount ? vinculados.filter(mesmaFicha) : comparaveis;
    return { perfil, amostra, registro, saborReal };
  }

  function descreverInsumo(nome, compra, quantidade) {
    if (!quantidadeValida(quantidade)) return `Informe a quantidade de ${nome} na ficha técnica.`;
    if (!compra || !custoValido(compra.preco)) return `Cadastre o preço de compra de ${nome} em Custos de Produção.`;
    if (!quantidadeValida(compra.quantidade)) return `Cadastre a quantidade da embalagem de ${nome} em Custos de Produção.`;
    return `Verifique a compatibilidade das unidades de ${nome}.`;
  }

  function rendimentoDeSeisMm(lotes, padroes, receita, sabor, perfil) {
    const { saborKey, profile, matchesFlavor } = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const padroesPorId = new Map(padroes.map(padrao => [padrao.id, padrao]));
    const chaveSabor = saborKey(sabor);
    const comparaveis = lotes.filter(lote => {
      if (lote.montagem || lote.receita_id === receita.id || saborKey(lote.sabor) === chaveSabor) return false;
      const regra = profile(lote.sabor);
      if (regra?.espessura_mm !== 6 || regra.grupo !== perfil.grupo) return false;
      const padrao = padroesPorId.get(lote.padrao_id);
      if ((lote.grupo ?? padrao?.grupo ?? regra.grupo) !== perfil.grupo) return false;
      const espessura = lote.espessura_mm ?? padrao?.espessura_mm;
      return espessura == null ? matchesFlavor(lote, lote.sabor) : espessura === 6;
    });
    const producao = summarize(comparaveis);
    return quantidadeValida(producao.yieldPerRecipe) ? producao : null;
  }

  function calcularPrecificacao({ receita, receitas, sabor = receita.nome, lotes, insumos = [], gastos = [], padroes = [], forno, sessoes, embalagem }) {
    const { perfil, amostra, registro, saborReal } = selecionarAmostra(receita, sabor, lotes ?? [], padroes, gastos);
    const finalizacao = recipeFinishing(receita);
    const { profile } = globalThis.DoSimProductionPatterns;
    const { summarize } = globalThis.DoSimProductionMetrics;
    const podeUsarReferencia = lotes != null && perfil.espessura_mm === 6 && profile(saborReal)?.espessura_mm === 6
      && !finalizacao && !summarize(amostra).productionCount;
    const producaoDeReferencia = podeUsarReferencia ? rendimentoDeSeisMm(lotes, padroes, receita, saborReal, perfil) : null;
    const configuracao = registro?.configuracao;
    const embalagemCadastrada = configuracao?.embalagem ?? null;
    const custosParciais = !Array.isArray(configuracao?.materiais);
    const consumo = { ...configuracao, materiais: custosParciais ? [] : configuracao.materiais,
      embalagem: embalagem === undefined ? embalagemCadastrada : embalagem };
    const dados = calcularPorSabor(receita, saborReal, lotes, insumos, consumo, forno, sessoes,
      { amostra, producaoDeReferencia, fichaTecnica: true, receitas });
    const pendencias = [...dados.gas.pendencias];
    const estimativas = [...dados.gas.estimativas];
    if (producaoDeReferencia) estimativas.unshift("O rendimento estimado usa a média ponderada de outros sabores de 6 mm.");
    if (custosParciais) estimativas.push("O custo parcial usa os valores conhecidos. Materiais adicionais sem cadastro ficam pendentes.");
    if (!perfil.espessura_mm) pendencias.push("Informe a espessura do padrão de produção.");
    if (lotes == null) pendencias.push("O Diário de Produção está indisponível para consulta.");
    else if (!quantidadeValida(dados.producao?.yieldPerRecipe)) pendencias.push(finalizacao
      ? "Falta contar os biscoitos recheados vendáveis em um lote concluído deste padrão no Diário."
      : "Falta um lote concluído com unidades vendáveis para este padrão no Diário.");
    if (!dados.itens.length) pendencias.push("Cadastre os ingredientes da massa na ficha técnica.");
    for (const item of dados.itens) {
      if (item.custo == null) pendencias.push(descreverInsumo(item.nome, item.compra, item.quantidade));
    }
    if (dados.materiaisPorReceita == null) {
      for (const item of consumo.materiais) {
        const compra = insumos.find(insumo => insumo.id === item.insumo_id && insumo.categoria === "material");
        if (!compra || custoDoInsumo(item, compra) == null) pendencias.push(descreverInsumo(compra?.nome ?? "um material de produção", compra, item.quantidade));
      }
    }
    if (finalizacao && dados.recheioPorBiscoito == null) {
      const compra = insumos.find(insumo => chave(insumo.nome) === chave(finalizacao.insumo) && insumo.categoria === "ingrediente");
      pendencias.push(quantidadeValida(dados.gramasPorUnidade) ? descreverInsumo(finalizacao.insumo, compra, dados.gramasPorUnidade)
        : `Falta o consumo por biscoito vendável do recheio ${finalizacao.insumo}.`);
    }
    if (finalizacao && dados.recheioEstimado && dados.recheioPorBiscoito != null) estimativas.push("O recheio usa o consumo de referência cadastrado na ficha técnica.");
    if (dados.embalagemPorBiscoito == null) {
      if (!consumo.embalagem?.insumo_id) pendencias.push("Escolha a embalagem ou informe que será vendido sem embalagem.");
      else if (!quantidadeValida(consumo.embalagem.unidades_por_embalagem)) pendencias.push("Informe quantos biscoitos vão em cada embalagem.");
      else {
        const compra = insumos.find(insumo => insumo.id === consumo.embalagem.insumo_id && insumo.categoria === "embalagem");
        pendencias.push(descreverInsumo(compra?.nome ?? "a embalagem escolhida", compra, 1));
      }
    }
    const recheioTotal = finalizacao && quantidadeValida(dados.producao?.yieldPerRecipe) && dados.recheioPorBiscoito != null
      ? dados.producao.yieldPerRecipe * dados.recheioPorBiscoito : null;
    const subtotalConhecidoPorReceita = dados.ingredientesPorReceita == null ? null : dados.ingredientesPorReceita
      + (dados.materiaisPorReceita ?? 0) + (dados.gas.pre ?? 0) + (dados.gas.forno ?? 0) + (recheioTotal ?? 0);
    return { ...dados, perfil, embalagemCadastrada, usaRendimentoDeSeisMm: producaoDeReferencia != null,
      materiaisPorReceita: custosParciais ? null : dados.materiaisPorReceita,
      custosParciais, pendencias: [...new Set(pendencias)], estimativas, subtotalConhecidoPorReceita };
  }

  globalThis.DoSimDirectCosts = Object.freeze({ calcular, calcularPadrao, calcularPorSabor, calcularPrecificacao, consumoPorSabor,
    custoFornada, recipeFinishing, productionGas, chaveInsumo: chave });
})();
