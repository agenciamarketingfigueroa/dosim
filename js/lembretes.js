(() => {
  async function iniciar() {
    const button = document.querySelector("[data-reminders-toggle]");
    const status = document.querySelector("[data-reminders-status]");
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (iphone && !navigator.standalone && !matchMedia("(display-mode: standalone)").matches) {
      status.textContent = "Para receber lembretes no iPhone, adicione a DoSim à Tela de Início e abra pelo ícone.";
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      status.textContent = "Seu navegador não oferece lembretes. No iPhone, use o app na Tela de Início com iOS 16.4 ou superior.";
      return;
    }

    let registration, subscription, config;
    let enabled = false;
    function render() {
      button.hidden = false;
      button.disabled = false;
      button.textContent = enabled ? "Desativar lembretes neste aparelho" : "Ativar lembretes neste aparelho";
      status.textContent = enabled
        ? "Avisos ativos no dia do aniversário, na véspera das entregas e quando um cliente completa 10 pedidos."
        : "Receba avisos no aniversário dos clientes, na véspera das entregas e ao completar 10 pedidos.";
      if (Notification.permission === "denied") {
        button.hidden = true;
        status.textContent = "Notificações bloqueadas. Autorize a DoSim nos ajustes de notificações do aparelho e reabra o painel.";
      }
    }

    async function preparar() {
      await navigator.serviceWorker.register("/pedidos-sw.js");
      registration = await navigator.serviceWorker.ready;
      subscription = await registration.pushManager.getSubscription();
      config = await DoSimInternalAuth.lembretes({ modo: "consultar", destino: subscription?.endpoint || "" });
      if (!config.chave) throw new Error("O serviço de lembretes está iniciando.");
      enabled = Boolean(subscription && config.ativo);
      if (enabled) await DoSimInternalAuth.chavesAparelho(subscription);
      render();
    }

    button.onclick = async () => {
      button.disabled = true;
      try {
        if (!config?.chave) {
          await preparar();
          return;
        }
        if (enabled) {
          await DoSimInternalAuth.lembretes({ modo: "desativar", destino: subscription.endpoint });
          enabled = false;
          await subscription.unsubscribe();
          subscription = null;
        } else {
          // iOS requires this prompt to run directly from the tap.
          const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
          if (permission !== "granted") { render(); return; }
          const bytes = Uint8Array.from(atob(config.chave.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
          subscription = await registration.pushManager.getSubscription() ||
            await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
          await DoSimInternalAuth.lembretes({ modo: "ativar", destino: subscription.endpoint });
          await DoSimInternalAuth.chavesAparelho(subscription);
          enabled = true;
        }
        render();
      } catch {
        button.disabled = false;
        status.textContent = "Não foi possível confirmar a alteração. Confira a conexão e tente novamente.";
      }
    };

    try {
      await preparar();
    } catch {
      button.hidden = false;
      button.textContent = "Carregar lembretes novamente";
      status.textContent = "Não foi possível consultar os lembretes.";
    }
  }
  globalThis.DoSimLembretes = { iniciar };
})();
