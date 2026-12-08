/* 체리톡 알림 전용 서비스 워커 — 캐시는 하지 않음 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) { cs.forEach(function (c) { c.postMessage({ push: d.room || 'main' }); }); });
  e.waitUntil(self.registration.showNotification(d.title || '체리톡', {
    body: d.body || '',
    icon: 'icon-180.png',
    badge: 'icon-180.png',
    tag: 'room-' + (d.room || 'main'),
    renotify: true,
    data: { room: d.room || 'main', letter: !!d.letter }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var data = e.notification.data || {}, hash = data.letter ? '#letter' : '#room-' + (data.room || 'main');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) {
      cs[i].postMessage({ open: data.room || 'main', letter: !!data.letter });
      return cs[i].focus();
    }
    return self.clients.openWindow('./' + hash);
  }));
});
