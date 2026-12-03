// Cache para funcionar offline. Mude CACHE ao publicar uma versão nova do app.
const CACHE = "corretor-v2.1.1";
const ARQS = ["./", "index.html", "app.js", "reader.js", "vendor/jsQR.js", "vendor/jszip.min.js", "vendor/qrcode.min.js", "vendor/jspdf.umd.min.js", "criador.js", "criar.js", "alunos.js", "ocr.js", "sync.js", "nuvem.js", "firebase-config.js", "manifest.webmanifest", "icone.svg", "icone-192.png", "icone-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQS))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// rede primeiro (pega atualizações), cache se estiver offline
self.addEventListener("fetch", (e) => {
  // só arquivos do próprio app: login e sincronização nunca passam pelo cache
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (!r.ok) return r;
    const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); return r;
  }).catch(() => caches.match(e.request)));
});
