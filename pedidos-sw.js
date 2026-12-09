self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
  const id = event.data?.json()?.cliente;
  const cliente = typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id) ? id : null;
  const title = cliente ? "DoSim · 10 pedidos concluídos" : "DoSim · Pedidos para amanhã";
  event.waitUntil(self.registration.showNotification(title, {
    body: cliente ? "Um cliente completou 10 pedidos. Toque para abrir o cadastro." :
      "Há pedidos em aberto para preparar. Toque para consultar a agenda.",
    icon: "/assets/icons/dosim-app-icon-192.png",
    tag: cliente ? "dosim-cliente-" + cliente : "dosim-producao",
    data: { cliente },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const cliente = event.notification.data?.cliente;
    const path = cliente ? "/clientes" : "/pedidos";
    const target = path + "/" + (cliente ? "?cliente=" + encodeURIComponent(cliente) : "");
    const pedidos = windows.find(client => [path, path + "/", path + ".html"].includes(new URL(client.url).pathname));
    if (pedidos) {
      const refreshed = await pedidos.navigate(target);
      if (refreshed) return refreshed.focus();
    }
    return self.clients.openWindow(target);
  })());
});
