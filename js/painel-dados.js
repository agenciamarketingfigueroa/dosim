(() => {
  globalThis.DoSimPainel = function (painel, storageKey, normalize) {
    const status = document.querySelector("[data-sync-status]");
    const message = status.querySelector("[data-sync-message]");
    const retry = status.querySelector("button");
    const dashboard = document.querySelector(".orders-dashboard");
    const legacy = document.querySelector("[data-legacy]");
    const legacyMessage = legacy.querySelector("p");
    const migrate = legacy.querySelector("button");
    let busy = false;

    function showStatus(text) {
      status.hidden = false;
      message.textContent = text;
    }

    async function send(params, request = body => DoSimInternalAuth.painel({ painel, ...body })) {
      const result = await request(params);
      const state = normalize({ ...result, version: painel === "orders" ? 1 : 3 });
      return { state, conflitos: result.conflitos, renumerados: result.renumerados };
    }

    async function write(params, request) {
      if (busy) return null;
      busy = true;
      dashboard.inert = true;
      params.operacao = crypto.randomUUID();
      try {
        for (;;) {
          showStatus("Salvando no banco…");
          try {
            const result = await send(params, request);
            status.hidden = true;
            return result;
          } catch (error) {
            showStatus(error.message);
            if (error.status && error.status < 500) return null;
            // A lost response may follow a committed write. Retry the identical operation.
            retry.hidden = false;
            retry.focus();
            await new Promise(resolve => retry.addEventListener("click", resolve, { once: true }));
            retry.hidden = true;
          }
        }
      } finally {
        busy = false;
        dashboard.inert = false;
      }
    }

    async function merge(source) {
      const changes = source[painel].map(row => ({ id: row.id, depois: row }));
      return write({ modo: "importar", alteracoes: changes, ultimo: source.lastNumber || 0 });
    }

    function report(result) {
      let text = "Histórico conferido com o banco.";
      if (result.conflitos) text += ` Registros com outra versão ou já excluídos: ${result.conflitos}. A versão do banco foi preservada.`;
      if (result.renumerados) text += ` Pedidos que receberam um novo número: ${result.renumerados}.`;
      return text;
    }

    return {
      async open(onMigration) {
        let result;
        try {
          result = await send({});
        } catch (error) {
          showStatus(error.message);
          retry.hidden = false;
          retry.onclick = () => location.reload();
          return null;
        }
        status.hidden = true;
        const marker = storageKey + ":migrado:" + DoSimConfig.url;
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw && !localStorage.getItem(marker)) {
            const source = normalize(JSON.parse(raw));
            if (source[painel].length || source.lastNumber) {
              legacy.hidden = false;
              legacyMessage.textContent = `Há ${source[painel].length} registro(s) no histórico deste aparelho.`;
              migrate.onclick = async () => {
                const imported = await merge(source);
                if (!imported) return;
                onMigration(imported.state);
                migrate.hidden = true;
                legacyMessage.textContent = report(imported);
                localStorage.setItem(marker, "1");
              };
            }
          }
        } catch {
          legacy.hidden = false;
          migrate.hidden = true;
          legacyMessage.textContent = "Não foi possível ler o histórico deste aparelho. Você pode trazer uma cópia pelo botão de importação.";
        }
        return result.state;
      },
      async save(before, after) {
        const result = await write({ modo: "salvar", alteracoes: [{ id: (after || before).id, antes: before, depois: after }] });
        return result?.state;
      },
      async pagamento(venda, pagamento) {
        const result = await write({ venda, pagamento }, DoSimInternalAuth.pagamento);
        return result?.state;
      },
      async corrigirDataRecebimento(venda, nova_data) {
        const result = await write({ venda, nova_data }, DoSimInternalAuth.corrigirDataRecebimento);
        return result?.state;
      },
      async importBackup(source) {
        if (!confirm(`Adicionar os registros deste arquivo (${source[painel].length}) ao painel compartilhado? Os existentes serão preservados.`)) return null;
        const result = await merge(source);
        if (result) alert(report(result));
        return result?.state;
      },
    };
  };
})();
