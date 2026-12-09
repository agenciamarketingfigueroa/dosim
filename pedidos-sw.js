self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("DoSim · Pedidos para amanhã", {
    body: "Há pedidos em aberto para preparar. Toque para consultar a agenda.",
    icon: "/assets/icons/dosim-app-icon-192.png",
    tag: "dosim-producao",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const pedidos = windows.find(client => ["/pedidos", "/pedidos/", "/pedidos.html"].includes(new URL(client.url).pathname));
    if (pedidos) {
      const refreshed = await pedidos.navigate("/pedidos/");
      if (refreshed) return refreshed.focus();
    }
    return self.clients.openWindow("/pedidos/");
  })());
});
