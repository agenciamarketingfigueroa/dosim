(() => {
  const config = globalThis.DoSimConfig;
  const key = `dosim_session_v2:${config?.url}`;
  let refreshing;

  function storage() {
    return localStorage.getItem(key) ? localStorage : sessionStorage;
  }

  function session() {
    return JSON.parse(storage().getItem(key) || "null");
  }

  async function request(path, body, token) {
    if (!config?.url || !config.publishableKey) {
      throw new Error("O banco da DoSim ainda precisa ser conectado.");
    }
    let response;
    try {
      response = await fetch(config.url.replace(/\/$/, "") + path, {
        method: "POST",
        headers: { apikey: config.publishableKey, "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("Não foi possível conectar. Confira a internet e tente novamente.");
    }
    if (!response.ok) {
      const messages = {
        400: path === "/auth/v1/token?grant_type=password"
          ? "Confira o e-mail e a senha da DoSim."
          : "O banco recusou a operação. Confira os dados e tente novamente.",
        401: "Sua sessão expirou. Entre novamente na área interna.",
        403: "Esta conta ainda não tem acesso ao painel da DoSim.",
        409: "Esse registro mudou em outro aparelho. Reabra o painel para conferir a versão atual.",
        429: "Aguarde um pouco antes de tentar novamente.",
      };
      throw Object.assign(new Error(messages[response.status] || "O banco não confirmou a operação. Tente novamente."), { status: response.status });
    }
    return response.status === 204 ? null : response.json();
  }

  function remember(data, target) {
    target.setItem(key, JSON.stringify({
      access: data.access_token, refresh: data.refresh_token,
      expires: Date.now() + data.expires_in * 1000,
    }));
    return data.access_token;
  }

  async function accessToken() {
    const saved = session();
    if (!saved) throw new Error("Entre novamente na área interna.");
    if (saved.expires > Date.now() + 30000) return saved.access;
    async function refresh() {
      const target = storage();
      const current = session();
      if (!current) throw new Error("Entre novamente na área interna.");
      if (current.expires > Date.now() + 30000) return current.access;
      try {
        const data = await request("/auth/v1/token?grant_type=refresh_token", { refresh_token: current.refresh });
        if (session()?.refresh !== current.refresh) throw new Error("A sessão mudou. Abra o painel novamente.");
        return remember(data, target);
      } catch (error) {
        if ([400, 401].includes(error.status) && session()?.refresh === current.refresh) {
          target.removeItem(key);
          throw new Error("Sua sessão expirou. Entre novamente na área interna.");
        }
        throw error;
      }
    }
    if (!refreshing) {
      const operation = navigator.locks ? navigator.locks.request(key, refresh) : refresh();
      refreshing = operation.finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function fotoProducao(tipo, id, arquivo) {
    const ids = typeof id === "string" ? id.split("/") : [];
    const partesEsperadas = tipo === "ingredientes" ? 2 : (["receitas", "insumos", "registros"].includes(tipo) ? 1 : 0);
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if (!partesEsperadas || ids.length !== partesEsperadas || !ids.every(parte => uuid.test(parte))) {
      throw new Error("Cadastro de produção inválido.");
    }
    const caminho = ids.map(parte => parte.toLowerCase()).join("/");
    const armazenamento = tipo === "registros" ? "dosim-fotos-fornecedores" : "dosim-fotos-producao";
    const token = await accessToken();
    const rota = arquivo ? "object" : "object/authenticated";
    let response;
    try {
      response = await fetch(`${config.url.replace(/\/$/, "")}/storage/v1/${rota}/${armazenamento}/${tipo}/${caminho}`, {
        method: arquivo ? "POST" : "GET",
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}`,
          ...(arquivo ? { "Content-Type": arquivo.type, "x-upsert": "true", "Cache-Control": "max-age=0" } : {}) },
        body: arquivo,
        cache: "no-store",
      });
    } catch {
      throw new Error("A conexão com as fotos de produção falhou.");
    }
    if (!arquivo && response.status === 404) return null;
    if (!arquivo && response.status === 400) {
      const erro = await response.json().catch(() => ({}));
      if (String(erro.statusCode) === "404") return null;
    }
    if (!response.ok) throw new Error(arquivo ? "O banco não confirmou o envio da foto." : "A foto não pôde ser carregada.");
    return arquivo ? null : response.blob();
  }

  window.addEventListener("storage", event => {
    if (event.key === key && !event.newValue && !session()) location.replace("/area-interna");
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });

  const rpcPath = "/rest/v1/rpc/dosim_painel";
  globalThis.DoSimInternalAuth = Object.freeze({
    isAuthenticated: () => Boolean(session()),
    fotoProducao,
    async authenticate(email, password, persist) {
      const data = await request("/auth/v1/token?grant_type=password", { email, password });
      await request(rpcPath, { painel: "orders" }, data.access_token);
      sessionStorage.removeItem(key);
      localStorage.removeItem(key);
      remember(data, persist ? localStorage : sessionStorage);
    },
    async painel(body) {
      return request(rpcPath, body, await accessToken());
    },
    async producao(body = {}) {
      return request("/rest/v1/rpc/dosim_producao", body, await accessToken());
    },
    async receitas(body = {}) {
      return request("/rest/v1/rpc/dosim_receitas", body, await accessToken());
    },
    async padroesProducao(body = {}) {
      return request("/rest/v1/rpc/dosim_padroes_producao", body, await accessToken());
    },
    async insumos(body = {}) {
      return request("/rest/v1/rpc/dosim_insumos", body, await accessToken());
    },
    async fornecedores(acao = "ler", dados = {}) {
      try {
        return await request("/rest/v1/rpc/dosim_fornecedores", { acao, dados }, await accessToken());
      } catch (erro) {
        if (erro.status === 404) erro.message = "O banco ainda precisa da atualização de Fornecedores.";
        throw erro;
      }
    },
    async custosProducao(body = {}) {
      return request("/rest/v1/rpc/dosim_custos_producao", body, await accessToken());
    },
    async forno(body = {}) {
      return request("/rest/v1/rpc/dosim_forno", body, await accessToken());
    },
    async sessoesForno(body = {}) {
      return request("/rest/v1/rpc/dosim_sessoes_forno", body, await accessToken());
    },
    async clientes(body = {}) {
      return request("/rest/v1/rpc/dosim_clientes", body, await accessToken());
    },
    async chavesAparelho(subscription) {
      return request("/rest/v1/rpc/dosim_chaves_aparelho", {
        destino: subscription.endpoint, chaves: subscription.toJSON().keys,
      }, await accessToken());
    },
    async pagamento(body) {
      return request("/rest/v1/rpc/dosim_pagamento", body, await accessToken());
    },
    async corrigirDataRecebimento(body) {
      return request("/rest/v1/rpc/dosim_corrigir_data_recebimento", body, await accessToken());
    },
    async lembretes(body) {
      return request("/rest/v1/rpc/dosim_aparelho", body, await accessToken());
    },
    logout() {
      const token = session()?.access;
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      if (token) fetch(config.url + "/auth/v1/logout?scope=local", {
        method: "POST", keepalive: true,
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${token}` },
      }).catch(() => {});
    },
  });
})();
