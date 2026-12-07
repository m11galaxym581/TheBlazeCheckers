'use strict';

// This application handles authenticated and user-specific data. Never cache
// pages or API responses in the service worker; HTTP caching is handled by
// Nginx for versioned public assets only.
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key.indexOf('ws-checker-') === 0;
      }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});
