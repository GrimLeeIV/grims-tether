// Grim's Tether service worker. It exists so phones can install the app; it caches nothing,
// so every launch always loads the current version straight from the PC.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* network only */ });
