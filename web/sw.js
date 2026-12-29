const CACHE='neko-arena-app-20261229-29';
const APP_SHELL=['./','./index.html','./style.css','./mobile.css','./game.js','./native-pose.js','./native-cat-effects.js','./catcursor-engine.js','./favicon.svg','./app.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png','./sounds/fall.wav','./sounds/purr.wav','./sounds/roll.wav','./sounds/tap.wav','./sounds/tap2.wav','./sounds/voice-bear.wav','./sounds/voice-bunny.wav','./sounds/voice-cat.wav','./sounds/voice-dog.wav','./sounds/voice-fox.wav','./sounds/voice-picture.wav'];
// Precache the common Cat Cursor web samples; other animals are fetched and
// cached lazily when the player selects them, avoiding 65 startup requests.
APP_SHELL.push(...['meow1','meow2','meow3','meow4','mew1','mew2','pat','pats','rub','drop','fall','roll','purr','sleep'].map(name=>`./sounds/catcursor-live/${name}.mp3`));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(APP_SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('neko-arena-app-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.endsWith('/ws'))return;
  if(request.mode==='navigate'){
    event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put('./index.html',copy));}return response;}).catch(()=>caches.match('./index.html')));
    return;
  }
  event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}return response;})));
});
