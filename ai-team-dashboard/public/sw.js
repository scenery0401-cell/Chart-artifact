// 알림 클릭 처리와 앱 설치(PWA)용. 캐시는 하지 않는다(항상 최신 서버 화면).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const view = event.notification.data?.view || 'chat';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        c.postMessage({ view });
        return c.focus();
      }
    }
    return self.clients.openWindow(`/#${view}`);
  })());
});
