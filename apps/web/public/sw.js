// 설치 가능한 PWA 조건을 충족하는 최소 서비스 워커.
// 로그인 토큰·권한에 따라 달라지는 HTML·API 응답을 캐시하면 배포 후 이전 화면이 남거나
// 다른 사용자 데이터가 캐시에 남을 수 있어 캐싱하지 않는다(모든 요청은 네트워크 그대로).
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // Chrome의 beforeinstallprompt는 fetch 핸들러가 있는 서비스 워커를 요구한다.
});
