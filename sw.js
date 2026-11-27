/* ── AppNest · Cloudflare Pages fix (Oct 2026) ──
   Cloudflare redirects *.html to clean URLs (/index.html -> /). Chrome refuses a
   "redirected" response that a Service Worker hands to a page load (ERR_FAILED).
   This strips the redirect flag from every response the SW fetches or reads from cache. */
(function(){
  var NB={101:1,204:1,205:1,304:1};
  function clean(r){
    if(!r||!r.redirected||NB[r.status])return r;
    return r.blob().then(function(b){return new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers});});
  }
  var _fetch=self.fetch.bind(self);
  self.fetch=function(input,init){
    if(input&&typeof input==='object'&&input.mode==='navigate')input=input.url;
    return _fetch(input,init).then(clean);
  };
  var cm=Cache.prototype.match;
  Cache.prototype.match=function(){return cm.apply(this,arguments).then(clean);};
  var sm=CacheStorage.prototype.match;
  CacheStorage.prototype.match=function(){return sm.apply(this,arguments).then(clean);};
})();

/* SkanNest Service Worker */
const VERSION = "2.2.0";
const APP_CACHE = "skannest-app-" + VERSION;      // app shell — replaced on every version
const VENDOR_CACHE = "skannest-vendor-1.9.0";     // libraries — kept across versions (same name as the page uses)
const SHARE_CACHE = "skannest-share";             // files shared INTO the app — never deleted by a version update
const SHARE_MAX_BYTES = 80*1024*1024, SHARE_MAX_FILES = 10;
const CORE = ["./","./manifest.json","./icon-192.png","./icon-512.png","./appnest-assistant.js","./appnest-brain.js","./cv-worker.js"];
const CORE_VENDOR = ["./vendor/minisearch.min.js"];   // small, needed by the assistant on the very first offline open
const VENDOR_HOSTS = new Set(["cdn.jsdelivr.net","cdnjs.cloudflare.com","unpkg.com","docs.opencv.org","tessdata.projectnaptha.com"]);

self.addEventListener("install", event=>{
  event.waitUntil(caches.open(APP_CACHE).then(c=>c.addAll(CORE))
    .then(()=>caches.open(VENDOR_CACHE)).then(c=>c.addAll(CORE_VENDOR).catch(()=>{}))
    .then(()=>self.skipWaiting()));
});
self.addEventListener("activate", event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(k=>(k.startsWith("skannest-app-") && k!==APP_CACHE) || (k.startsWith("skannest-vendor-") && k!==VENDOR_CACHE))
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
  const isNav = req.mode==="navigate";
  const url = new URL(req.url);
  const isAppPage = isNav && (url.pathname.endsWith("/") || url.pathname.endsWith("/index.html"));
  try{
    const resp=await fetch(req);
    if(resp && resp.ok){
      // the app page is stored under "./" only; other pages under their own URL
      if(isAppPage) cache.put("./",resp.clone()).catch(()=>{});
      else cache.put(req,resp.clone()).catch(()=>{});
    }
    return resp;
  }catch(e){
    if(isAppPage) return (await cache.match("./")) || Response.error();
    return (await cache.match(req)) || (isNav ? await cache.match("./") : Response.error());
  }
}
/* Share target (part ל״א §9): Android "Share → SkanNest" posts the files here.
   They wait in a separate cache (plain, like CollageNest — the library itself is not encrypted,
   so encrypting the waiting copy would add nothing), are imported when the app opens, then deleted.
   Anything older than 1 hour is removed by the app. */
async function handleShare(req){
  try{
    const len=+(req.headers.get("content-length")||0);
    if(len>SHARE_MAX_BYTES) return Response.redirect("./?share=toobig",303);
    const fd=await req.formData();
    const files=fd.getAll("files").filter(f=>f && typeof f==="object" && f.size>0).slice(0,SHARE_MAX_FILES);
    if(!files.length) return Response.redirect("./?share=none",303);
    const cache=await caches.open(SHARE_CACHE); const t=Date.now();
    for(let i=0;i<files.length;i++){
      const f=files[i];
      await cache.put(`./__share/${t}-${i}`, new Response(f,{headers:{"content-type":f.type||"application/octet-stream","x-name":encodeURIComponent(f.name||"file"),"x-time":String(t)}}));
    }
    return Response.redirect("./?shared="+files.length,303);
  }catch(e){ return Response.redirect("./?share=fail",303); }
}
self.addEventListener("fetch", event=>{
  const req=event.request;
  if(req.method==="POST" && new URL(req.url).pathname.endsWith("/share-target")){ event.respondWith(handleShare(req)); return; }
  if(req.method!=="GET") return;                       // never touch POST etc.
  const u=new URL(req.url);
  if(u.origin===self.location.origin){
    // bundled libraries (vendor/) never change for a given file name → cache-first, kept across app versions
    if(u.pathname.includes("/vendor/")){ event.respondWith(cacheFirst(req,VENDOR_CACHE)); return; }
    event.respondWith(appNetworkFirst(req)); return;
  }
  if(VENDOR_HOSTS.has(u.hostname)){ event.respondWith(cacheFirst(req,VENDOR_CACHE)); return; }
  // every other origin (AI providers, Open Food Facts, local LM Studio…) goes straight to the network
});
