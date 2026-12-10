/* 체리톡 알림 전용 서비스 워커 — 캐시는 하지 않음 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  // 답장 내용은 앱이 다음에 켜질 때 바로 넣을 수 있게 잠깐 보관
  var keep = d.items ? caches.open('cherry-push').then(function (c) { return c.put('./__push/' + Date.now() + '-' + Math.random().toString(36).slice(2), new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } })); }).catch(function () {}) : Promise.resolve();
  var tag = d.tag ? 'm-' + d.tag : 'room-' + (d.room || 'main') + '-' + Date.now();
  var show = function () { return self.registration.showNotification(d.sub ? d.title + ' · ' + d.sub : (d.title || '체리톡'), { body: d.body || '', icon: 'icon-180.png', badge: 'icon-180.png', tag: tag, data: { room: d.room || 'main', letter: !!d.letter } }); };
  // 앱을 보고 있으면 앱 안 알림(위에서 내려오는 띠)으로만 보여 줌. 폰 알림은 규칙상 띄우되 바로 닫음
  e.waitUntil(keep.then(function () { return self.clients.matchAll({ type: 'window', includeUncontrolled: true }); }).then(function (cs) {
    var vis = cs.filter(function (c) { return c.visibilityState === 'visible'; });
    cs.forEach(function (c) { c.postMessage({ push: d.room || 'main', data: d.items ? d : null, banner: vis.length ? { title: d.sub ? d.title + ' · ' + d.sub : (d.title || '체리톡'), body: d.body || '', room: d.room || 'main', letter: !!d.letter } : null }); });
    if (!vis.length) return show();
    return show().then(function () { return self.registration.getNotifications({ tag: tag }); }).then(function (ns) { ns.forEach(function (n) { n.close(); }); }).catch(function () {});
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var data = e.notification.data || {}, room = data.room || 'main', hash = data.letter ? '#letter' : '#room-' + room;
  var msg = { open: room, letter: !!data.letter };
  // 앱이 다른 화면에 있다가 늦게 깨어나도 옮겨 가게 잠깐 적어 둠
  var note = caches.open('cherry-open').then(function (c) { return c.put('./__open', new Response(JSON.stringify(Object.assign({ at: Date.now() }, msg)), { headers: { 'Content-Type': 'application/json' } })); }).catch(function () {});
  e.waitUntil(note.then(function () { return self.clients.matchAll({ type: 'window', includeUncontrolled: true }); }).then(function (cs) {
    if (!cs.length) return self.clients.openWindow('./' + hash);
    var solo = cs.filter(function (c) { return c.url.indexOf('room=' + encodeURIComponent(room)) >= 0; })[0];       // 그 방이 따로 창으로 열려 있으면 거기로
    var main = cs.filter(function (c) { return c.url.indexOf('room=') < 0 && c.url.indexOf('hompy') < 0; });
    var c = solo || main.filter(function (x) { return x.focused || x.visibilityState === 'visible'; })[0] || main[0] || cs[0];
    c.postMessage(msg);
    return c.focus().catch(function () {});
  }));
});
