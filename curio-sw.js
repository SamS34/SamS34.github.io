// The app moved to /app/. This ends the offline copy that an earlier version
// of this page kept, and touches no saved inventory.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({type: 'window'})) {
    if (new URL(client.url).pathname === '/') client.navigate(client.url).catch(() => {});
  }
})()));
