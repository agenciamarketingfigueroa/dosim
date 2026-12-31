const test = require("node:test");
const assert = require("node:assert/strict");

require("../js/comparar-insumos.js");
const { calcular, comparar } = globalThis.DoSimInsumosComparador;
const hoje = "2026-12-30";
const cotacao = {
  id: "primeira", insumo_id: "farinha", fornecedor_id: "loja-a", tipo: "cotacao",
  marca: "Rosa Branca", variante: "Sem fermento", embalagem_quantidade: 1, unidade: "kg",
  preco_centavos: 1520, quantidade_minima: 1, frete_status: "nao_se_aplica",
  confirmado: true, data: "2026-12-29", validade: null,
};
const doisQuilos = {
  ...cotacao, id: "segunda", fornecedor_id: "loja-b", embalagem_quantidade: 2, preco_centavos: 2700,
};

test("compares 1 kg for R$ 15.20 and 2 kg for R$ 27, changing the best supplier with shipping", () => {
  const [semFrete] = comparar([cotacao, doisQuilos], hoje);
  assert.equal(semFrete.dataComparacao, hoje);
  assert.equal(semFrete.unidadeBase, "kg");
  assert.equal(semFrete.melhor.registro.fornecedor_id, "loja-b");
  assert.equal(semFrete.melhor.valorUnitario, 13.5);
  assert.equal(semFrete.melhor.valoresUnitarios.g, 0.0135);
  assert.equal(semFrete.diferencaCentavos, 170);
  assert.equal(semFrete.diferencaPercentual, 170 / 1520 * 100);

  const [comFrete] = comparar([cotacao, { ...doisQuilos, frete_status: "informado", frete_centavos: 500 }], hoje);
  assert.equal(comFrete.melhor.registro.fornecedor_id, "loja-a");
  assert.equal(comFrete.segunda.valorUnitario, 16);
  assert.equal(comFrete.diferencaCentavos, 80);
  assert.equal(comFrete.diferencaPercentual, 5);
});

test("uses the full minimum order, including shipping once, and keeps unknown shipping pending", () => {
  const minimo = { ...doisQuilos, quantidade_minima: 3, frete_status: "informado", frete_centavos: 500 };
  const conhecido = calcular(minimo);
  assert.equal(conhecido.quantidadePacotes, 3);
  assert.equal(conhecido.quantidadeTotal, 6);
  assert.equal(conhecido.subtotalCentavos, 8100);
  assert.equal(conhecido.desembolsoCentavos, 8600);
  assert.ok(Math.abs(conhecido.valorUnitario - 86 / 6) < 1e-12);

  const pendente = { ...minimo, frete_status: "desconhecido", frete_centavos: null };
  const resultado = calcular(pendente);
  assert.equal(resultado.fretePendente, true);
  assert.equal(resultado.valorUnitarioSemFrete, 13.5);
  assert.equal(resultado.valorUnitario, null);
  assert.equal(resultado.desembolsoCentavos, null);
  for (const frete of [null, -1, 1.5]) {
    assert.equal(calcular({ ...minimo, frete_centavos: frete }).valorUnitario, null);
  }
  const [grupo] = comparar([cotacao, pendente], hoje);
  assert.equal(grupo.melhor.registro.id, "primeira");
  assert.equal(grupo.segunda, null);
  assert.equal(grupo.diferencaCentavos, null);
});

test("normalizes volume, counts and length without crossing dimensions", () => {
  const litro = calcular({ ...cotacao, embalagem_quantidade: 750, unidade: "ml", preco_centavos: 675 });
  assert.equal(litro.unidadeBase, "l");
  assert.equal(litro.valorUnitario, 9);
  assert.equal(litro.valoresUnitarios.ml, 0.009);

  const unidades = calcular({ ...cotacao, embalagem_quantidade: 50, unidade: "un", preco_centavos: 525 });
  assert.equal(unidades.valorUnitario, 0.105);
  assert.deepEqual(unidades.valoresUnitarios, { un: 0.105 });

  const metros = calcular({ ...cotacao, embalagem_quantidade: 300, unidade: "cm", preco_centavos: 750 });
  assert.equal(metros.unidadeBase, "m");
  assert.equal(metros.valorUnitario, 2.5);
  assert.equal(metros.valoresUnitarios.cm, 0.025);
  assert.equal(calcular({ ...cotacao, unidade: "tampa" }).valorUnitario, null);
  assert.equal(calcular({ ...cotacao, embalagem_quantidade: 0 }).valorUnitario, null);
});

test("keeps brand, variant, dimension and supply identity separate", () => {
  const opcoes = [
    cotacao,
    { ...doisQuilos, marca: " ROSA BRANCA ", variante: "sem fermento" },
    { ...doisQuilos, marca: "Dona Benta" },
    { ...doisQuilos, variante: "Com fermento" },
    { ...doisQuilos, unidade: "l" },
    { ...doisQuilos, insumo_id: "outro-insumo" },
  ];
  const grupos = comparar(opcoes, hoje);
  assert.equal(grupos.length, 5);
  assert.equal(grupos[0].opcoes.length, 2);
  assert.equal(grupos.filter(grupo => grupo.diferencaCentavos != null).length, 1);
  for (const registro of opcoes.slice(2)) {
    const grupo = grupos.find(item => item.opcoes.some(opcao => opcao.registro === registro));
    assert.ok(grupo);
    assert.equal(grupo.melhor.registro, registro);
    assert.equal(grupo.segunda, null);
  }
});

test("keeps quotes with missing brand or variant visible and ranks explicitly identified generic products", () => {
  const semMarca = { ...cotacao, marca: " " };
  const semVariante = { ...doisQuilos, variante: null, confirmado: false };
  const genericaA = { ...cotacao, marca: "Sem marca", variante: "Padrão" };
  const genericaB = { ...doisQuilos, marca: "sem marca", variante: "padrão" };
  const [marcaPendente, variantePendente, genericos] = comparar([semMarca, semVariante, genericaA, genericaB], hoje);
  assert.equal(marcaPendente.identificado, false);
  assert.equal(marcaPendente.melhor, null);
  assert.equal(marcaPendente.opcoes[0].registro, semMarca);
  assert.equal(variantePendente.identificado, false);
  assert.equal(variantePendente.melhorEstimativa, null);
  assert.equal(variantePendente.opcoes[0].registro, semVariante);
  assert.equal(genericos.identificado, true);
  assert.equal(genericos.melhor.registro, genericaB);
});

test("keeps recent package prices and sellers, leaving old purchases and expired versions out of the ranking", () => {
  const antiga = { ...cotacao, id: "cotacao-antiga", data: "2026-12-24", preco_centavos: 500 };
  const maisRecente = {
    ...cotacao, id: "cotacao-vencida", embalagem_quantidade: 1000, unidade: "g",
    data: "2026-12-28", validade: "2026-12-29", url_produto: "https://loja.example/farinha",
  };
  const outroTamanho = { ...cotacao, id: "cotacao-500g", data: "2026-12-28", embalagem_quantidade: 500, unidade: "g", preco_centavos: 900 };
  const estimativa = { ...doisQuilos, id: "estimativa", confirmado: false, vendedor: "A confirmar", preco_centavos: 1600 };
  const compra = { ...doisQuilos, id: "compra", tipo: "compra", pacotes: 2, frete_status: "informado", frete_centavos: 600 };
  const dados = [antiga, compra, estimativa, maisRecente, outroTamanho, doisQuilos];
  const historico = structuredClone(dados);
  const [grupo] = comparar(dados, hoje);
  assert.deepEqual(dados, historico);
  assert.deepEqual(new Set(grupo.opcoes.map(opcao => opcao.registro.id)),
    new Set(["cotacao-vencida", "cotacao-500g", "estimativa", "segunda"]));
  assert.equal(grupo.opcoes.find(opcao => opcao.registro.id === "cotacao-vencida").vencida, true);
  assert.equal(grupo.melhor.registro.id, "segunda");
  assert.equal(grupo.melhorEstimativa.registro.id, "estimativa");
  assert.equal(grupo.melhorEstimativa.estimativa, true);
  assert.equal(grupo.segunda.valorUnitario, 18);
  assert.equal(calcular(compra).desembolsoCentavos, 6000);
  assert.equal(calcular(compra).valorUnitario, 15);
});

test("retains the most recent quote on the same day and its inclusive validity date", () => {
  const maisAntiga = { ...cotacao, preco_centavos: 400, criado_em: "2026-12-29T11:00:00Z" };
  const recente = { ...cotacao, id: "mais-recente", criado_em: "2026-12-29T12:00:00Z", validade: hoje };
  const [grupo] = comparar([maisAntiga, recente], hoje);
  assert.equal(grupo.opcoes.length, 1);
  assert.equal(grupo.melhor.registro.id, "mais-recente");
  assert.equal(grupo.melhor.vencida, false);
  assert.equal(comparar([maisAntiga, recente], "2026-12-31")[0].melhor, null);
});

test("keeps quantity discounts for the same supplier and package in different price tiers", () => {
  const descontoAntigo = { ...cotacao, id: "desconto-antigo", data: "2026-12-28", quantidade_minima: 4, preco_centavos: 1290 };
  const desconto = { ...cotacao, id: "desconto", quantidade_minima: 4, preco_centavos: 1350 };
  const [grupo] = comparar([descontoAntigo, cotacao, desconto], hoje);
  assert.deepEqual(grupo.opcoes.map(opcao => opcao.registro.id), ["primeira", "desconto"]);
  assert.equal(grupo.melhor.valorUnitario, 13.5);
  assert.equal(grupo.melhor.desembolsoCentavos, 5400);
  assert.equal(grupo.segunda.valorUnitario, 15.2);
});
