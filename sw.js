/* 藍鷹出擊 — Service Worker：讓遊戲可以安裝到手機、沒有網路也能玩
 * 更新遊戲後，把 CACHE 的版本號改一下（例如 v1.5 → v1.6），手機下次開啟就會抓新版本。
 * Google 試算表（script.google.com）的上傳不會被快取，永遠直接連網。 */
const CACHE = 'skyace-v1.5';
const CORE = [
  './', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './mobile.html', './manifest-mobile.webmanifest',
  './icons/mobile-192.png', './icons/mobile-512.png', './icons/mobile-maskable-512.png',
  "./assets/%E5%9C%B0%E9%9D%A2%E9%98%B2%E7%A9%BA%E7%A0%B2.png",
  "./assets/%E5%A4%A7%E5%9E%8B%E7%88%86%E7%82%B8.png",
  "./assets/%E5%B0%8F%E5%9E%8B%E7%88%86%E7%82%B8.png",
  "./assets/%E5%B3%B6%E5%B6%BC%E8%B7%91%E9%81%93%E6%A9%9F%E5%A0%B4.png",
  "./assets/%E6%84%9B%E5%BF%83%E7%94%9F%E5%91%BD%E9%81%93%E5%85%B7.png",
  "./assets/%E6%95%B5%E6%96%B9%E6%A9%98%E8%89%B2%E5%AD%90%E5%BD%88.png",
  "./assets/%E6%95%B5%E6%96%B9%E7%84%A1%E4%BA%BA%E6%A9%9F.png",
  "./assets/%E6%95%B5%E6%A9%9F%E6%A9%98%E8%89%B2.png",
  "./assets/%E6%95%B5%E6%A9%9F%E7%B4%85%E8%89%B2.png",
  "./assets/%E6%95%B5%E6%A9%9F%E7%B4%AB%E8%89%B2.png",
  "./assets/%E6%98%9F%E6%98%9F%E5%8A%A0%E5%88%86%E9%81%93%E5%85%B7.png",
  "./assets/%E6%A9%8B%E6%A2%81.png",
  "./assets/%E7%87%83%E6%96%99%E8%A3%9C%E7%B5%A6.png",
  "./assets/%E7%8E%A9%E5%AE%B6%E8%97%8D%E8%89%B2%E5%AD%90%E5%BD%88.png",
  "./assets/%E7%8E%A9%E5%AE%B6%E8%97%8D%E8%89%B2%E6%88%B0%E6%A9%9F.png",
  "./assets/%E7%9B%B4%E5%90%91%E9%A3%9B%E8%A1%8C%E5%A4%A9%E7%A9%BA%E8%83%8C%E6%99%AF.png",
  "./assets/%E7%B4%85%E5%B1%8B%E9%A0%82%E5%BB%BA%E7%AF%89.png",
  "./assets/%E8%97%8D%E5%B1%8B%E9%A0%82%E5%BB%BA%E7%AF%89.png",
  "./assets/%E8%97%8D%E8%89%B2%E6%A9%9F%E5%BA%AB.png",
  "./assets/%E8%AD%B7%E7%9B%BE%E9%81%93%E5%85%B7.png",
  "./assets/%E9%99%8D%E8%90%BD%E5%82%98%E8%A3%9C%E7%B5%A6%E7%AE%B1.png",
  "./assets/%E9%9B%AA%E5%B1%B1%E9%9A%9C%E7%A4%99.png",
  "./assets/%E9%9B%B2%E6%9C%B5%E9%9A%9C%E7%A4%99.png",
  "./assets/%E9%9B%B7%E9%81%94%E5%A1%94.png",
  "./assets/%E9%A0%AD%E7%9B%AE%E7%B4%85%E8%89%B2%E5%A4%A7%E5%9E%8B%E6%88%B0%E6%A9%9F.png"
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;   // 雲端紀錄等外部連線不經過快取

  // 網頁本身：先連網抓最新版，沒網路時用快取
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match(url.pathname.endsWith('mobile.html') ? './mobile.html' : './index.html')))
    );
    return;
  }
  // 圖片等素材：先用快取（快），沒有才連網並存起來
  event.respondWith(
    caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }))
  );
});
