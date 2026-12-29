(() => {
  const unidades = {
    g: { tipo: "massa", fator: 1 }, kg: { tipo: "massa", fator: 1000 },
    ml: { tipo: "volume", fator: 1 }, l: { tipo: "volume", fator: 1000 },
    cm: { tipo: "comprimento", fator: 1 }, m: { tipo: "comprimento", fator: 100 },
    un: { tipo: "unidade", fator: 1 },
  };
  const chave = texto => texto.trim().toLocaleLowerCase("pt-BR");
  const quantidadeValida = quantidade => Number.isFinite(quantidade) && quantidade > 0;
  const custoValido = custo => Number.isFinite(custo) && custo >= 0;

  function custoIngrediente(ingrediente, compra) {
    if (!compra || !quantidadeValida(ingrediente.quantidade) || !quantidadeValida(compra.quantidade) || !custoValido(compra.preco)) return null;
    const uso = chave(ingrediente.unidade);
    const compraUnidade = chave(compra.unidade);
    if (!Object.hasOwn(unidades, uso) || !Object.hasOwn(unidades, compraUnidade)) return null;
    const unidadeUsada = unidades[uso];
    const unidadeComprada = unidades[compraUnidade];
    if (unidadeUsada.tipo !== unidadeComprada.tipo) return null;
    return compra.preco * (ingrediente.quantidade * unidadeUsada.fator) / (compra.quantidade * unidadeComprada.fator);
  }

  function calcular(ingredientes, insumos, gastos, rendimento) {
    const compras = new Map(insumos.map(insumo => [chave(insumo.nome), insumo]));
    const itens = ingredientes.map(item => ({ nome: item.nome, custo: custoIngrediente(item, compras.get(chave(item.nome))) }));
    const ingredientesPorReceita = itens.length && itens.every(item => item.custo != null)
      ? itens.reduce((total, item) => total + item.custo, 0) : null;
    const componentes = [ingredientesPorReceita, gastos.energia_por_receita, gastos.materiais_por_receita];
    const porReceita = componentes.every(custoValido) ? componentes.reduce((total, custo) => total + custo, 0) : null;
    const porBiscoito = porReceita != null && quantidadeValida(rendimento) && custoValido(gastos.embalagem_por_biscoito)
      ? porReceita / rendimento + gastos.embalagem_por_biscoito : null;
    return { itens, ingredientesPorReceita, porReceita, porBiscoito };
  }

  globalThis.DoSimDirectCosts = Object.freeze({ calcular });
})();
