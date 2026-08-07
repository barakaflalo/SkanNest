/* SkanNest Service Worker · Offline & Security */
const APP_CACHE = "skannest-app-1.9.0";
const VENDOR_CACHE = "skannest-vendor-1.9.0";
const CORE = ["./","./index.html","./manifest.json","./icon-192.png","./icon-512.png"];
const VENDOR_HOSTS = new Set(["cdn.jsdelivr.net","cdnjs.cloudflare.com","unpkg.com","docs.opencv.org","tessdata.projectnaptha.com"]);
const NEVER_CACHE_HOSTS = new Set(["generativelanguage.googleapis.com","api.openai.com","api.anthropic.com","world.openfoodfacts.org"]);

self.addEventListener("install", event=>{
  event.waitUntil(caches.open(APP_CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate", event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(k=>k.startsWith("skannest-") && k!==APP_CACHE && k!==VENDOR_CACHE)
    .map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

async function cacheFirst(req, cacheName){
  const cache=await caches.open(cacheName);
  const hit=await cache.match(req);
  if(hit) return hit;
  const resp=await fetch(req);
  if(resp && (resp.ok || resp.type==="opaque")) cache.put(req,resp.clone()).catch(()=>{});
  return resp;
}
async function appNetworkFirst(req){
  const cache=await caches.open(APP_CACHE);
  try{
    const resp=await fetch(req);
    if(resp && resp.ok && req.method==="GET") cache.put(req,resp.clone()).catch(()=>{});
    return resp;
  }catch(e){
    return (await cache.match(req)) || (req.mode==="navigate" ? await cache.match("./index.html") : Response.error());
  }
}
self.addEventListener("fetch", event=>{
  if(event.request.method!=="GET") return;
  const u=new URL(event.request.url);
  if(NEVER_CACHE_HOSTS.has(u.hostname)) return; // API/privacy-sensitive calls always go to the network.
  if(VENDOR_HOSTS.has(u.hostname)){
    event.respondWith(cacheFirst(event.request,VENDOR_CACHE));
    return;
  }
  if(u.origin===self.location.origin){
    event.respondWith(appNetworkFirst(event.request));
  }
});
