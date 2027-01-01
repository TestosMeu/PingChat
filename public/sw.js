/* PingChat service worker: local notifications + push payload handling. */
const ICON = '/icon.svg';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function normalizePayload(data) {
  if (!data) return {};
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return { body: data };
    }
  }
  if (data.json) {
    try {
      return data.json();
    } catch {
      return data;
    }
  }
  return data;
}

function showNotificationFromPayload(payload) {
  const title = payload.title || 'PingChat';
  const options = {
    body: payload.body || '',
    icon: payload.icon || ICON,
    badge: payload.badge || ICON,
    tag: payload.tag || `pingchat-${Date.now()}`,
    renotify: Boolean(payload.tag),
    data: {
      chatId: payload.chatId || null,
      url: payload.url || null,
    },
  };
  return self.registration.showNotification(title, options);
}

self.addEventListener('push', (event) => {
  const payload = normalizePayload(event.data);
  event.waitUntil(showNotificationFromPayload(payload));
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SHOW_NOTIFICATION') {
    event.waitUntil(showNotificationFromPayload(data.payload || {}));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const chatId = data.chatId;
  const targetUrl = data.url || '/';

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          let focused = client;
          try {
            focused = (await client.focus()) || client;
          } catch {
            // Focus can fail if the client is closing; still deliver the message.
          }
          if (chatId) {
            focused.postMessage({ type: 'PINGCHAT_OPEN_CHAT', chatId });
          }
          return;
        }
      }
      const openUrl = chatId
        ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}openChat=${encodeURIComponent(chatId)}`
        : targetUrl;
      if (self.clients.openWindow) {
        try {
          await self.clients.openWindow(openUrl);
        } catch {
          // Ignore navigation failures in restricted environments.
        }
      }
    })(),
  );
});
