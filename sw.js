/* SkanNest Service Worker */
const VERSION = "skannest-v4";
const CORE = ["./","./index.html","./manifest.json","./icon-192.png","./icon-512.png"];

self.addEventListener("install", e=>{
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate", e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(k=>k!==VERSION).map(k=>caches.delete(k))
  )).then(()=>self.clients.claim()));
});
self.addEventListener("fetch", e=>{
  const url = e.request.url;
  // never cache API calls or CDN libs — always network
  if(/googleapis|openai|anthropic|jsdelivr|cloudflare|unpkg|opencv|openfoodfacts/.test(url)){
    return; // let it go to network normally
  }
  e.respondWith(
    caches.match(e.request).then(r=> r || fetch(e.request).then(resp=>{
      if(e.request.method==="GET" && resp.status===200 && url.startsWith(self.location.origin)){
        const clone=resp.clone(); caches.open(VERSION).then(c=>c.put(e.request,clone));
      }
      return resp;
    }).catch(()=>caches.match("./index.html")))
  );
});
