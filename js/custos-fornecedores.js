(() => {
  const auth = globalThis.DoSimInternalAuth;
  const modelo = globalThis.DoSimInsumosComparador;
  const links = globalThis.DoSimFornecedoresLinks;
  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const moedaUnit = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 4 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  const percentual = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const dataBr = data => data.split("-").reverse().join("/");
  const hoje = () => calendario.format(new Date());
  const preco = (valor, unidade) => moedaUnit.format(valor) + "/" + unidade;
  const formatoPacote = registro => decimal.format(registro.embalagem_quantidade) + " " + registro.unidade;
  const criar = (tag, valor, classe) => {
    const no = document.createElement(tag);
    if (valor) no.textContent = valor;
    if (classe) no.className = classe;
    return no;
  };

  function link(rotulo, href, externo = false) {
    if (!href) return null;
    const ancora = criar("a", rotulo, "order-action");
    ancora.href = href;
    if (externo) {
      ancora.target = "_blank";
      ancora.rel = "noopener noreferrer";
    }
    return ancora;
  }

  function botao(rotulo, acao) {
    const controle = criar("button", rotulo, "order-action");
    controle.type = "button";
    controle.onclick = acao;
    return controle;
  }

  function configurar({ insumoAtual, editarCadastro, descreverCusto, sincronizarInsumos, aoFiltrar }) {
    const ficha = document.querySelector("#ficha-compras");
    const titulo = document.querySelector("#ficha-compras-titulo");
    const feedback = document.querySelector("#ficha-compras-status");
    const filtroFornecedor = document.querySelector("#insumo-fornecedor-filtro");
    const filtroCategoria = document.querySelector("#insumo-categoria-filtro");
    const resumo = document.querySelector("#melhores-precos-compras");
    const listaResumo = document.querySelector("#melhores-precos-lista");
    const form = document.querySelector("#registro-compra-form");
    const campos = form.elements;
    const status = document.querySelector("#registro-compra-status");
    const tituloForm = document.querySelector("#registro-compra-titulo");
    const salvar = document.querySelector("#registro-compra-salvar");
    const fotoPainel = document.querySelector("#foto-registro-compra");
    const fotoRegistro = globalThis.DoSimFotosProducao.configurar(fotoPainel, "registros");
    let dados, falha, idInsumo, rascunho, tipo, gravando = false;
    let grupos = new Map();
    let fornecedores = new Map();

    function prepararDados(resposta) {
      dados = resposta;
      fornecedores = new Map(dados.fornecedores.map(item => [item.id, item]));
      grupos = new Map();
      for (const grupo of modelo.comparar(dados.registros, hoje())) {
        if (!grupos.has(grupo.insumo_id)) grupos.set(grupo.insumo_id, []);
        grupos.get(grupo.insumo_id).push(grupo);
      }
      const filtro = filtroFornecedor.value;
      filtroFornecedor.replaceChildren(new Option("Todos os fornecedores", ""),
        ...dados.fornecedores.map(item => new Option(item.nome, item.id)));
      filtroFornecedor.value = fornecedores.has(filtro) ? filtro : "";
      filtroFornecedor.disabled = !fornecedores.size;
    }

    async function carregar() {
      falha = "";
      try {
        prepararDados(await auth.fornecedores());
      } catch (erro) {
        falha = erro.message;
        filtroFornecedor.disabled = !fornecedores.size;
      }
    }

    const vinculosDoInsumo = id => (dados?.vinculos ?? []).filter(item => item.insumo_id === id);
    const registrosDoInsumo = id => (dados?.registros ?? []).filter(item => item.insumo_id === id);
    const nomeFornecedor = id => fornecedores.get(id)?.nome ?? "Fornecedor";
    const passarFiltro = id => !filtroFornecedor.value || vinculosDoInsumo(id).some(item => item.fornecedor_id === filtroFornecedor.value);

    function linksDoRegistro(registro) {
      const loja = fornecedores.get(registro.fornecedor_id);
      const acoes = criar("div", "", "compras-acoes");
      const internos = link("Fornecedor", "/fornecedores/?fornecedor=" + encodeURIComponent(registro.fornecedor_id));
      const rota = link("Traçar rota", links.rota(loja), true);
      const produto = link("Abrir produto", links.url(registro.url_produto), true);
      acoes.append(...[internos, rota, produto].filter(Boolean));
      return acoes;
    }

    function textoDaMedida(opcao) {
      if (opcao.valorUnitario != null) {
        const menor = { kg: "g", l: "ml", m: "cm" }[opcao.unidadeBase];
        const alternativo = menor ? " · " + preco(opcao.valoresUnitarios[menor], menor) : "";
        return preco(opcao.valorUnitario, opcao.unidadeBase) + alternativo;
      }
      if (opcao.fretePendente && opcao.valorUnitarioSemFrete != null) {
        return "Frete a confirmar · " + preco(opcao.valorUnitarioSemFrete, opcao.unidadeBase) + " só no produto";
      }
      return "Custo por medida pendente";
    }

    function textoDoDesembolso(opcao, registro) {
      if (!opcao.quantidadePacotes) return "";
      const pacotes = opcao.quantidadePacotes === 1 ? "1 embalagem" : opcao.quantidadePacotes + " embalagens";
      const quantidade = registro.tipo === "cotacao" && registro.quantidade_minima > 1 ? "Mínimo de " + pacotes : pacotes;
      if (opcao.desembolsoCentavos != null) return quantidade + " · " + moeda.format(opcao.desembolsoCentavos / 100) + " no total";
      return opcao.subtotalCentavos == null ? quantidade : quantidade + " · " + moeda.format(opcao.subtotalCentavos / 100) + " + frete a confirmar";
    }

    function descreverRegistro(registro, opcao = modelo.calcular(registro)) {
      const linha = criar("li");
      const produto = [registro.marca, registro.variante, formatoPacote(registro)].filter(Boolean).join(" · ");
      const tituloRegistro = registro.tipo === "compra" ? "Compra em " : "Cotação em ";
      const situacoes = [tituloRegistro + dataBr(registro.data)];
      if (registro.validade) situacoes.push((registro.validade < hoje() ? "Vencida em " : "Válida até ") + dataBr(registro.validade));
      if (!registro.confirmado) situacoes.push("Estimativa · confirmação pendente");
      if (registro.atualizou_custo) situacoes.push("Usada no custo");
      if (registro.vendedor) situacoes.push("Vendedor " + registro.vendedor);
      linha.append(criar("strong", nomeFornecedor(registro.fornecedor_id)),
        criar("p", produto + " · " + moeda.format(registro.preco_centavos / 100) + "/embalagem"),
        criar("p", textoDaMedida(opcao)), criar("p", textoDoDesembolso(opcao, registro), "receitas-nota"),
        criar("p", situacoes.join(" · "), "receitas-nota"));
      const loja = fornecedores.get(registro.fornecedor_id);
      if (links.rota(loja)) linha.append(criar("p", [loja.endereco, loja.bairro, loja.cidade].filter(Boolean).join(" · "), "receitas-nota"));
      if (registro.observacoes) linha.append(criar("p", registro.observacoes, "receitas-nota"));
      const acoes = linksDoRegistro(registro);
      acoes.append(botao("Foto do registro", () => abrirFoto(registro)), botao("Cotar novamente", () => abrirRegistro("cotacao", registro)));
      linha.append(acoes);
      return linha;
    }

    function abrirFoto(registro) {
      document.querySelector("#historico-compras").open = true;
      fotoRegistro(registro.id);
      const tituloFoto = document.querySelector("#foto-registro-compra-titulo");
      tituloFoto.textContent = "Foto · " + nomeFornecedor(registro.fornecedor_id) + " · " + dataBr(registro.data);
      tituloFoto.focus();
    }

    function renderizarComparacao(id) {
      const secao = document.querySelector("#ficha-compras-comparacao");
      const comparacoes = grupos.get(id) ?? [];
      secao.replaceChildren();
      if (!comparacoes.length) {
        secao.append(criar("p", "Nenhuma cotação disponível para este insumo.", "receitas-nota"));
        return;
      }
      for (const grupo of comparacoes) {
        const bloco = criar("section", "", "compras-grupo");
        bloco.append(criar("h5", [grupo.marca || "Marca a informar", grupo.variante || "Variante a informar"].join(" · ")));
        if (grupo.melhor) {
          bloco.append(criar("p", "Melhor preço confirmado · " + nomeFornecedor(grupo.melhor.registro.fornecedor_id)
            + " · " + preco(grupo.melhor.valorUnitario, grupo.unidadeBase), "compras-melhor"));
        } else if (grupo.identificado === false) {
          bloco.append(criar("p", "Informe marca e variante para comparar produtos equivalentes.", "receitas-nota"));
        } else {
          bloco.append(criar("p", "Sem preço vigente confirmado com frete definido.", "receitas-nota"));
        }
        if (grupo.melhorEstimativa) {
          const estimativa = grupo.melhorEstimativa;
          bloco.append(criar("p", "Melhor estimativa · " + nomeFornecedor(estimativa.registro.fornecedor_id)
            + " · " + preco(estimativa.valorUnitario, grupo.unidadeBase), "receitas-nota"));
        }
        if (grupo.segunda && grupo.diferencaCentavos > 0) {
          bloco.append(criar("p", moedaUnit.format(grupo.diferencaCentavos / 100) + "/" + grupo.unidadeBase + " a menos ("
            + percentual.format(grupo.diferencaPercentual) + "% em relação à segunda opção).", "receitas-nota"));
        }
        const lista = criar("ul", "", "compras-lista");
        lista.append(...grupo.opcoes.map(opcao => descreverRegistro(opcao.registro, opcao)));
        bloco.append(lista);
        secao.append(bloco);
      }
    }

    function renderizarFicha() {
      const item = insumoAtual(idInsumo);
      if (!item) return;
      titulo.textContent = item.nome;
      document.querySelector("#ficha-compras-custo").textContent = "Cadastro atual · " + descreverCusto(item);
      document.querySelector("#ficha-compras-dados").hidden = !dados;
      document.querySelector("#ficha-compras-acoes").hidden = !fornecedores.size;
      document.querySelector("#ficha-compras-sem-fornecedor").hidden = !dados || Boolean(fornecedores.size);
      if (!dados) {
        feedback.textContent = falha || "Carregando fornecedores…";
        return;
      }
      document.querySelector("#ficha-compras-data").textContent = "Comparação em " + dataBr(hoje()) + " · cotações por marca, variante e medida.";
      renderizarComparacao(idInsumo);
      const vinculados = vinculosDoInsumo(idInsumo);
      const listaFornecedores = document.querySelector("#ficha-compras-fornecedores");
      listaFornecedores.replaceChildren(...vinculados.map(vinculo => {
        const loja = fornecedores.get(vinculo.fornecedor_id);
        const linha = criar("li");
        linha.append(criar("strong", nomeFornecedor(vinculo.fornecedor_id)));
        const endereco = [loja?.endereco, loja?.bairro, loja?.cidade].filter(Boolean).join(" · ");
        if (endereco) linha.append(criar("p", endereco, "receitas-nota"));
        const acoes = criar("div", "", "compras-acoes");
        acoes.append(...[link("Ver fornecedor", "/fornecedores/?fornecedor=" + encodeURIComponent(vinculo.fornecedor_id)),
          link("Traçar rota", links.rota(loja), true), link("Site da loja", links.url(loja?.site), true),
          link("WhatsApp", links.whatsapp(loja?.whatsapp || loja?.contato), true)].filter(Boolean));
        linha.append(acoes);
        return linha;
      }));
      if (!vinculados.length) listaFornecedores.append(criar("li", "O fornecedor será vinculado ao registrar uma cotação ou compra.", "receitas-nota"));
      const historico = registrosDoInsumo(idInsumo);
      const ultima = historico.find(registro => registro.tipo === "compra");
      const resumoCompra = document.querySelector("#ficha-compras-ultima");
      resumoCompra.hidden = !ultima;
      if (ultima) {
        const valores = modelo.calcular(ultima);
        resumoCompra.textContent = "Última compra registrada · " + nomeFornecedor(ultima.fornecedor_id) + " · " + dataBr(ultima.data)
          + " · " + textoDoDesembolso(valores, ultima);
      }
      document.querySelector("#ficha-compras-historico").replaceChildren(...(historico.length
        ? historico.map(registro => descreverRegistro(registro)) : [criar("li", "Nenhum registro de compra ou cotação.", "receitas-nota")]));
      const legado = (dados.historico_insumos ?? []).filter(entrada => entrada.insumo_id === idInsumo);
      document.querySelector("#historico-precos-anteriores").hidden = !legado.length;
      document.querySelector("#ficha-compras-legado").replaceChildren(...legado.map(entrada => criar("li",
        dataBr(calendario.format(new Date(entrada.registrado_em))) + " · " + descreverCusto(entrada.dados))));
    }

    function abrir(id, contexto = {}) {
      if (gravando || !insumoAtual(id)) return;
      fechar(false);
      idInsumo = id;
      ficha.hidden = false;
      renderizarFicha();
      titulo.focus();
      if (fornecedores.size && ["cotacao", "compra"].includes(contexto.acao)) {
        abrirRegistro(contexto.acao, { fornecedor_id: contexto.fornecedor });
      }
    }

    function fechar(focar = true) {
      if (gravando) return false;
      form.hidden = ficha.hidden = true;
      feedback.textContent = "";
      fotoRegistro(undefined);
      idInsumo = null;
      if (focar) document.querySelector("#insumo-busca").focus();
      return true;
    }

    function mostrarResumo(insumos) {
      resumo.hidden = !dados;
      listaResumo.replaceChildren();
      for (const item of insumos) {
        for (const grupo of grupos.get(item.id) ?? []) {
          const melhor = grupo.melhor ?? grupo.melhorEstimativa;
          if (!melhor) continue;
          const linha = criar("li");
          linha.append(botao(item.nome, () => abrir(item.id)), criar("p", [grupo.marca, grupo.variante,
            nomeFornecedor(melhor.registro.fornecedor_id), preco(melhor.valorUnitario, grupo.unidadeBase),
            melhor.estimativa && "Estimativa"].filter(Boolean).join(" · ")));
          listaResumo.append(linha);
        }
      }
      if (!listaResumo.children.length) listaResumo.append(criar("li", "Nenhum preço comparável nos filtros atuais.", "receitas-nota"));
    }

    const textoCampo = nome => campos[nome].value.trim();
    const dinheiro = campo => campo.value === "" ? null : Math.round(campo.valueAsNumber * 100);
    const numero = campo => campo.value === "" ? null : campo.valueAsNumber;

    function lerRegistro() {
      const compra = tipo === "compra";
      return {
        id: rascunho, fornecedor_id: campos.fornecedor_id.value, insumo_id: idInsumo, tipo,
        marca: textoCampo("marca"), variante: textoCampo("variante"),
        embalagem_quantidade: numero(campos.embalagem_quantidade), unidade: campos.unidade.value,
        preco_centavos: dinheiro(campos.preco), frete_status: campos.frete_status.value,
        frete_centavos: campos.frete_status.value === "informado" ? dinheiro(campos.frete) : null,
        quantidade_minima: numero(campos.quantidade_minima), pacotes: compra ? numero(campos.pacotes) : null,
        data: campos.data.value, validade: compra ? null : (campos.validade.value || null),
        confirmado: compra || campos.confirmado.checked, url_produto: textoCampo("url_produto"),
        vendedor: textoCampo("vendedor"), observacoes: textoCampo("observacoes"),
        usar_no_custo: compra && !campos.usar_no_custo.disabled && campos.usar_no_custo.checked, insumo_versao: compra ? insumoAtual(idInsumo)?.versao : null,
      };
    }

    function atualizarFormulario() {
      const compra = tipo === "compra";
      const freteInformado = campos.frete_status.value === "informado";
      document.querySelector("#registro-compra-frete").hidden = !freteInformado;
      campos.frete.disabled = !freteInformado;
      campos.frete.required = freteInformado;
      campos.pacotes.min = campos.quantidade_minima.value || 1;
      campos.validade.min = campos.data.value;
      const registro = lerRegistro();
      const valores = modelo.calcular(registro);
      const unidadeAtual = modelo.calcular({ unidade: insumoAtual(idInsumo)?.unidade }).unidadeBase;
      const medidasCompativeis = Boolean(unidadeAtual && unidadeAtual === valores.unidadeBase);
      const atualizavel = compra && medidasCompativeis && valores.desembolsoCentavos != null;
      campos.usar_no_custo.disabled = !atualizavel;
      if (!atualizavel) campos.usar_no_custo.checked = false;
      const ajuda = document.querySelector("#registro-compra-custo-ajuda");
      ajuda.hidden = !compra;
      ajuda.textContent = atualizavel ? "A opção aplica o preço efetivo desta compra aos cálculos daqui em diante."
        : !medidasCompativeis && campos.unidade.value ? "Use uma medida compatível com o cadastro para atualizar o custo."
        : "Informe preço, quantidade e frete do lote para habilitar a atualização do custo.";
      document.querySelector("#registro-compra-previa").textContent = valores.subtotalCentavos == null ? ""
        : [textoDaMedida(valores), textoDoDesembolso(valores, registro)].filter(Boolean).join(" · ");
    }

    function abrirRegistro(modo, base = {}) {
      const item = insumoAtual(idInsumo);
      if (!item || gravando || !fornecedores.size) return;
      fotoRegistro(undefined);
      tipo = modo;
      rascunho = crypto.randomUUID();
      form.reset();
      status.textContent = "";
      campos.foto.setCustomValidity("");
      campos.url_produto.setCustomValidity("");
      campos.fornecedor_id.replaceChildren(new Option("Selecione o fornecedor", ""),
        ...dados.fornecedores.map(loja => new Option(loja.nome, loja.id)));
      campos.fornecedor_id.value = fornecedores.has(base.fornecedor_id) ? base.fornecedor_id : "";
      campos.marca.value = base.marca ?? item.marca ?? "";
      campos.variante.value = base.variante ?? "";
      campos.embalagem_quantidade.value = base.embalagem_quantidade ?? item.quantidade ?? "";
      campos.unidade.value = base.unidade ?? item.unidade ?? "";
      campos.quantidade_minima.value = base.quantidade_minima ?? 1;
      campos.data.value = hoje();
      campos.url_produto.value = base.url_produto ?? "";
      campos.vendedor.value = base.vendedor ?? "";
      const compra = modo === "compra";
      for (const campo of form.querySelectorAll("[data-registro-compra]")) campo.hidden = !compra;
      for (const campo of form.querySelectorAll("[data-registro-cotacao]")) campo.hidden = compra;
      campos.pacotes.disabled = !compra;
      campos.pacotes.required = compra;
      campos.validade.disabled = campos.confirmado.disabled = compra;
      campos.usar_no_custo.checked = false;
      tituloForm.textContent = compra ? "Registrar compra" : "Adicionar cotação";
      salvar.textContent = compra ? "Salvar compra" : "Salvar cotação";
      document.querySelector("#registro-compra-preco").textContent = compra ? "Preço pago por embalagem (R$)" : "Preço cotado por embalagem (R$)";
      document.querySelector("#registro-compra-data").textContent = compra ? "Data da compra" : "Data da consulta";
      form.hidden = false;
      atualizarFormulario();
      (campos.fornecedor_id.value ? campos.preco : campos.fornecedor_id).focus();
    }

    form.addEventListener("input", event => {
      event.target.setCustomValidity("");
      atualizarFormulario();
    });
    form.onsubmit = async event => {
      event.preventDefault();
      if (gravando) return;
      const arquivo = campos.foto.files[0];
      if (arquivo && (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type) || arquivo.size > 6 * 1024 * 1024)) {
        campos.foto.setCustomValidity("Escolha uma imagem JPEG, PNG ou WebP de até 6 MB.");
        campos.foto.reportValidity();
        return;
      }
      const registro = lerRegistro();
      if (registro.url_produto && !links.url(registro.url_produto)) {
        campos.url_produto.setCustomValidity("Use um link HTTP ou HTTPS válido para o produto.");
        campos.url_produto.reportValidity();
        return;
      }
      gravando = form.inert = true;
      status.textContent = "Salvando…";
      try {
        prepararDados(await auth.fornecedores("registrar", registro));
      } catch (erro) {
        status.textContent = erro.message;
        gravando = form.inert = false;
        return;
      }
      let mensagem = registro.tipo === "compra" ? "Compra registrada." : "Cotação registrada.";
      if (registro.usar_no_custo) {
        mensagem += " Custo do insumo atualizado.";
        try {
          await sincronizarInsumos();
        } catch {
          mensagem += " Recarregue os dados para ver o novo custo.";
        }
      }
      let fotoPendente = false;
      if (arquivo) {
        try {
          await auth.fotoProducao("registros", registro.id, arquivo);
        } catch {
          fotoPendente = true;
          mensagem += " A foto ficou pendente. Selecione a imagem e tente de novo.";
        }
      }
      gravando = form.inert = false;
      form.hidden = true;
      feedback.textContent = mensagem;
      renderizarFicha();
      aoFiltrar();
      if (fotoPendente) abrirFoto(registro);
      else titulo.focus();
    };

    document.querySelector("#nova-cotacao").onclick = () => abrirRegistro("cotacao");
    document.querySelector("#nova-compra").onclick = () => abrirRegistro("compra");
    document.querySelector("#registro-compra-cancelar").onclick = () => {
      if (gravando) return;
      form.hidden = true;
      document.querySelector(tipo === "compra" ? "#nova-compra" : "#nova-cotacao").focus();
    };
    document.querySelector("#ficha-compras-editar").onclick = () => {
      if (!gravando) editarCadastro(idInsumo);
    };
    document.querySelector("#ficha-compras-fechar").onclick = () => fechar();
    filtroFornecedor.onchange = filtroCategoria.onchange = aoFiltrar;
    return { abrir, fechar, carregar, passarFiltro, mostrarResumo };
  }

  globalThis.DoSimCustosFornecedores = Object.freeze({ configurar });
})();
