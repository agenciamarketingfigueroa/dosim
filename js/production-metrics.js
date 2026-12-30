(() => {
  const activeFields = ["prep_minutes", "shaping_minutes", "packaging_minutes"];
  const isMeasured = value => Number.isFinite(value) && value >= 0;
  const espessuraFormatada = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const chaveSabor = sabor => (sabor ?? "").trim().toLocaleLowerCase("pt-BR");
  const SABORES = Object.freeze(["Tradicional", "Chocolate", "Canela", "Cappuccino", "Ninho com Nutella", "Ovomaltine", "Salgado"]);
  const aliases = new Map([
    ["capuccino", "cappuccino"], ["ovo maltine", "ovomaltine"],
    ["queijo", "salgado"], ["queijo para assar", "salgado"], ["queijo congelado", "salgado"],
    ["queijo (faca voce mesmo)", "salgado"], ["queijo para assar (congelado)", "salgado"],
    ["queijo para assar · congelado", "salgado"],
  ]);
  const normalizeFlavor = sabor => typeof sabor === "string"
    ? sabor.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim().replace(/\s+/g, " ") : "";
  const saboresConhecidos = new Map(SABORES.map(sabor => [normalizeFlavor(sabor), sabor]));
  const SALGADO_3_MM = "8f2b7341-bd27-4342-9058-304e84f35303";
  const NINHO_RECHEADO = "8f2b7341-bd27-4342-9058-304e84f35304";
  const grupoPorSabor = new Map([
    ["tradicional", "doce"], ["chocolate", "doce"], ["canela", "doce"],
    ["cappuccino", "doce"], ["capuccino", "doce"], ["ninho com nutella", "doce"], ["ovomaltine", "doce"],
    ["queijo", "salgado"], ["queijo para assar", "salgado"], ["queijo congelado", "salgado"],
  ]);

  function saborKey(sabor) {
    const key = normalizeFlavor(sabor);
    return aliases.get(key) ?? key;
  }

  function flavorLabel(sabor) {
    return saboresConhecidos.get(saborKey(sabor)) ?? (typeof sabor === "string" ? sabor.trim() : "");
  }

  function profile(sabor) {
    const key = saborKey(sabor);
    if (!key) return null;
    if (key === "ninho com nutella") return { grupo: "doce", espessura_mm: 3, nome: "Ninho com Nutella", partes_por_unidade: 2 };
    return key === "salgado" ? { grupo: "salgado", espessura_mm: 3, nome: "Salgado" }
      : { grupo: "doce", espessura_mm: 6, nome: flavorLabel(sabor) };
  }

  function matchesFlavor(lote, sabor) {
    const esperado = profile(sabor);
    if (!esperado || saborKey(lote.sabor) !== saborKey(sabor)) return false;
    if (esperado.partes_por_unidade && (!lote.montagem || Number(lote.espessura_mm) !== 3)) return false;
    if (lote.grupo && lote.grupo !== esperado.grupo) return false;
    if (lote.espessura_mm != null) return Number(lote.espessura_mm) === esperado.espessura_mm;
    if (lote.padrao_id) return lote.padrao_id === SALGADO_3_MM && esperado.grupo === "salgado";
    return esperado.grupo === "doce" || normalizeFlavor(lote.sabor) === "salgado";
  }

  function flavors(lotes = []) {
    const opcoes = new Map(saboresConhecidos);
    for (const { sabor } of lotes) {
      const key = saborKey(sabor);
      if (key && !opcoes.has(key)) opcoes.set(key, flavorLabel(sabor));
    }
    return [...opcoes.values()];
  }

  function flavorsForRecipe(receita, lotes) {
    const nome = saborKey(receita?.nome);
    const opcoes = flavors(lotes);
    if (!saboresConhecidos.has(nome)) return opcoes;
    const { grupo } = profile(nome);
    return opcoes.filter(sabor => profile(sabor).grupo === grupo);
  }

  function activeMinutes(lote) {
    const times = activeFields.map(field => lote[field]);
    return times.every(isMeasured) ? times.reduce((total, minutes) => total + minutes, 0) : null;
  }

  function summarize(lotes) {
    let productionCount = 0, recipeCount = 0, sellableCount = 0, latestDate = null;
    let losses = 0, weight = 0, weighedRecipes = 0;
    let activeCount = 0, activeTotal = 0, timedRecipes = 0, timedSellable = 0;
    let ovenCount = 0, ovenTotal = 0;

    for (const lote of lotes) {
      if (lote.corte_parcial || lote.fora_das_medias || lote.dados_perdidos || lote.cancelado || lote.cancelada) continue;
      if (!Number.isFinite(lote.massas) || lote.massas <= 0) continue;
      if (!lote.montagem && (!isMeasured(lote.biscoitos) || !isMeasured(lote.perdas) || lote.perdas > lote.biscoitos)) continue;

      const sellable = sellableUnits(lote);
      if (sellable === null) continue;
      productionCount += 1;
      recipeCount += lote.massas;
      sellableCount += sellable;
      losses += lote.montagem ? lote.montagem.finalizados - sellable : lote.perdas;
      if (lote.sabor && Number.isFinite(lote.gramas) && lote.gramas > 0) {
        weight += lote.gramas;
        weighedRecipes += lote.massas;
      }
      if (lote.data_producao && (!latestDate || lote.data_producao > latestDate)) latestDate = lote.data_producao;

      const minutes = activeMinutes(lote);
      if (minutes !== null) {
        activeCount += 1;
        activeTotal += minutes;
        timedRecipes += lote.massas;
        timedSellable += sellable;
      }

      if (isMeasured(lote.oven_minutes_per_batch)) {
        ovenCount += 1;
        ovenTotal += lote.oven_minutes_per_batch;
      }
    }

    return {
      productionCount,
      recipeCount,
      sellableCount,
      yieldPerRecipe: recipeCount ? sellableCount / recipeCount : null,
      avgLosses: recipeCount ? losses / recipeCount : null,
      avgWeight: weighedRecipes ? weight / weighedRecipes : null,
      activeCount,
      activeMinutes: activeCount ? activeTotal : null,
      activeMinutesPerRecipe: timedRecipes ? activeTotal / timedRecipes : null,
      activeMinutesPerCookie: timedSellable ? activeTotal / timedSellable : null,
      ovenCount,
      ovenMinutesPerBatch: ovenCount ? ovenTotal / ovenCount : null,
      latestDate,
    };
  }

  function sellableUnits(lote) {
    const montagem = lote.montagem;
    if (!montagem) return saborKey(lote.sabor) === "ninho com nutella" ? null
      : isMeasured(lote.biscoitos) && isMeasured(lote.perdas) && lote.perdas <= lote.biscoitos ? lote.biscoitos - lote.perdas : null;
    const { discos, finalizados, vendaveis, partes_por_unidade } = montagem;
    if (![discos, finalizados, vendaveis, partes_por_unidade].every(Number.isSafeInteger)
      || partes_por_unidade < 1 || vendaveis < 0 || finalizados < vendaveis || discos < 0
      || finalizados > Math.floor(discos / partes_por_unidade)) return null;
    return vendaveis;
  }

  function matches(lote, selecao) {
    if (!selecao || (lote.padrao_id ?? null) !== (selecao.padrao_id ?? null)) return false;
    if (selecao.receita_id) return lote.receita_id === selecao.receita_id;
    if (selecao.padrao_id || lote.receita_id || !selecao.sabor) return false;
    return chaveSabor(lote.sabor) === chaveSabor(selecao.sabor);
  }

  function label(padrao) {
    if (!padrao) return "Espessura não informada";
    if (!Number.isFinite(padrao.espessura_mm)) return padrao.nome || "Espessura não informada";
    const espessura = `${espessuraFormatada.format(padrao.espessura_mm)} mm`;
    const grupo = padrao.grupo === "salgado" ? "Salgado" : "Doce";
    const nome = padrao.nome || grupo;
    const grupoNoNome = chaveSabor(nome).includes(chaveSabor(grupo));
    return [nome, grupoNoNome ? "" : grupo, nome.includes(espessura) ? "" : espessura, padrao.formato].filter(Boolean).join(" · ");
  }

  function groups(lotes, receitas, padroes) {
    const grupos = new Map();
    const nomes = new Map((receitas ?? []).map(receita => [receita.id, receita.nome]));
    const catalogo = new Map((padroes ?? []).map(padrao => [padrao.id, padrao]));
    const historicos = new Map();

    function incluir(receita_id, padrao_id, sabor, padrao) {
      const key = JSON.stringify([receita_id, padrao_id, chaveSabor(sabor)]);
      if (!grupos.has(key)) {
        grupos.set(key, {
          key, receita_id, padrao_id, sabor,
          grupo: padrao?.grupo ?? null,
          receitaNome: nomes.get(receita_id) || sabor || "Receita vinculada",
          padraoNome: label(padrao),
          espessura_mm: padrao?.espessura_mm ?? null,
          formato: padrao?.formato ?? null,
        });
      }
      return grupos.get(key);
    }

    for (const [id] of nomes) {
      incluir(id, null, null, null);
      for (const [padraoId, padrao] of catalogo) incluir(id, padraoId, null, padrao);
    }

    for (const lote of lotes ?? []) {
      const receitaId = lote.receita_id ?? null;
      const padraoId = lote.padrao_id ?? null;
      const sabor = lote.sabor?.trim();
      if (!receitaId && (!sabor || padraoId)) continue;
      if (padraoId) {
        incluir(receitaId, padraoId, null, catalogo.get(padraoId) ?? lote);
        continue;
      }
      const grupo = incluir(receitaId, null, receitaId ? null : sabor, null);
      if (!nomes.has(receitaId) && sabor) grupo.receitaNome = sabor;
      if (!historicos.has(grupo.key)) historicos.set(grupo.key, new Set());
      if (sabor) historicos.get(grupo.key).add(grupoPorSabor.get(chaveSabor(sabor)) ?? null);
    }
    for (const [key, categorias] of historicos) {
      if (categorias.size === 1) grupos.get(key).grupo = [...categorias][0];
    }

    return [...grupos.values()].sort((a, b) => a.receitaNome.localeCompare(b.receitaNome, "pt-BR")
      || (a.espessura_mm ?? Infinity) - (b.espessura_mm ?? Infinity)
      || a.padraoNome.localeCompare(b.padraoNome, "pt-BR"));
  }

  globalThis.DoSimProductionMetrics = Object.freeze({ activeMinutes, summarize, sellableUnits });
  globalThis.DoSimProductionPatterns = Object.freeze({
    groups, label, matches, SABORES, SALGADO_3_MM, NINHO_RECHEADO, saborKey, flavorLabel, profile, matchesFlavor, flavorsForRecipe,
  });
})();
