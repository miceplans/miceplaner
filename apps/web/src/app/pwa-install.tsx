'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Button, Dialog, InstallSlotProvider, usePersisted } from '@miceplans/ui';
import { isDesktopShell } from '@/lib/desktop';
import { countVisit, isIosUserAgent, isPortalPath, pwaInstallStore, shouldAutoShowIosGuide, shouldShowInstallButton } from '@/lib/pwa-install';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const VISIT_SESSION_KEY = 'miceplans.pwa-install-visit';

// beforeinstallprompt는 페이지마다 한 번뿐이고 hydration(effect 등록)보다 먼저 올 수 있어, 모듈을 읽는 즉시 받아 둔다.
let earlyPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    earlyPrompt = event as BeforeInstallPromptEvent;
  });
}

const isInstalledMode = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

const detectIos = (): boolean => isIosUserAgent(window.navigator.userAgent, window.navigator.platform, window.navigator.maxTouchPoints);

/**
 * PWA 설치 진입점 (HTTPS 웹 전용). Tauri 셸은 이미 설치된 앱이므로 서비스 워커도 설치 버튼도 두지 않는다.
 * Android·Chrome은 beforeinstallprompt로 설치 팝업을 열고, iOS는 공유 → 홈 화면에 추가 안내를 띄운다.
 */
export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const isPortal = isPortalPath(usePathname());
  const [state, setState] = usePersisted(pwaInstallStore);
  const [mounted, setMounted] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const countedRef = useRef(false);

  useEffect(() => {
    if (isPortal || isDesktopShell() || !('serviceWorker' in navigator)) return;
    const { protocol, hostname } = window.location;
    const secure = protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
    if (secure) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, [isPortal]);

  useEffect(() => {
    if (isDesktopShell()) return;
    setMounted(true);
    const media = window.matchMedia('(display-mode: standalone)');
    const refreshInstalled = () => setInstalled(isInstalledMode());
    refreshInstalled();
    setIsIos(detectIos());
    setPromptEvent(earlyPrompt);

    const onPrompt = (event: Event) => {
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      earlyPrompt = null;
      setPromptEvent(null);
      setGuideOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    media.addEventListener('change', refreshInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      media.removeEventListener('change', refreshInstalled);
    };
  }, []);

  // 방문 수는 탭 단위로 한 번만 센다. 첫 방문에는 안내하지 않고 두 번째 방문부터 자동으로 띄운다.
  useEffect(() => {
    if (isPortal || countedRef.current) return;
    countedRef.current = true;
    if (isInstalledMode() || isDesktopShell()) return;
    try {
      const isNewSession = window.sessionStorage.getItem(VISIT_SESSION_KEY) !== '1';
      window.sessionStorage.setItem(VISIT_SESSION_KEY, '1');
      const next = countVisit(pwaInstallStore.get(), isNewSession);
      if (isNewSession) pwaInstallStore.set(next);
      if (shouldAutoShowIosGuide(next, { installed: false, isIos: detectIos() })) setGuideOpen(true);
    } catch {
      /* 저장소를 쓸 수 없으면 방문 카운팅 없이 버튼만 보인다. */
    }
  }, [isPortal]);

  const visible = !isPortal && shouldShowInstallButton(state, { mounted, installed, isIos, hasPrompt: promptEvent !== null });

  // 띄울 때가 아니라 닫을 때 본 것으로 남긴다. 로그인 화면으로 이동하느라 못 본 안내는 다시 띄운다.
  const closeGuide = (dismissed = false) => {
    setState((prev) => ({ ...prev, guided: true, dismissed: prev.dismissed || dismissed }));
    setGuideOpen(false);
  };

  const openInstall = async () => {
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch {
        /* 이미 쓴 이벤트 등으로 열 수 없으면 버튼만 숨긴다. */
      } finally {
        // Chrome의 beforeinstallprompt는 한 번만 쓸 수 있다. 거절하면 같은 페이지에서 다시 띄우지 않는다.
        earlyPrompt = null;
        setPromptEvent(null);
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <InstallSlotProvider
      value={
        visible ? (
          <button
            type="button"
            onClick={() => void openInstall()}
            className="flex h-[30px] shrink-0 items-center gap-[4px] rounded-sm border border-solid border-border bg-surface px-[10px] text-base font-medium text-fg-secondary hover:bg-surface-chip"
          >
            <svg viewBox="0 0 16 16" fill="none" className="size-[14px]" aria-hidden="true">
              <path d="M8 2v8m0 0 3-3M8 10 5 7M3 12v1h10v-1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="whitespace-nowrap">앱 설치</span>
          </button>
        ) : null
      }
    >
      {children}
      {guideOpen && !isPortal ? (
        <Dialog onClose={() => closeGuide()}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="iPhone·iPad에서 설치"
            onClick={(e) => e.stopPropagation()}
            className="flex w-[360px] max-w-full flex-col gap-[16px] rounded-lg bg-surface p-[20px] shadow-card"
          >
            <div className="flex flex-col gap-[6px]">
              <h2 className="m-0 text-lg font-semibold text-fg">홈 화면에 추가</h2>
              <p className="m-0 text-base text-fg-secondary">iPhone·iPad은 공유 메뉴로 설치할 수 있습니다.</p>
            </div>
            <ol className="m-0 flex list-none flex-col gap-[10px] p-0 text-base text-fg">
              <li className="flex items-center gap-[8px]">
                <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-brand-tint text-2xs font-semibold text-brand">1</span>
                <span>
                  브라우저의 <ShareIcon /> <strong>공유</strong> 버튼을 누르세요.
                </span>
              </li>
              <li className="flex items-center gap-[8px]">
                <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-brand-tint text-2xs font-semibold text-brand">2</span>
                <span>
                  <HomePlusIcon /> <strong>홈 화면에 추가</strong>를 누르세요.
                </span>
              </li>
            </ol>
            <div className="flex justify-end gap-[8px]">
              <Button variant="secondary" onClick={() => closeGuide(true)}>
                다시 보지 않기
              </Button>
              <Button onClick={() => closeGuide()}>확인</Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </InstallSlotProvider>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="inline-block size-[15px] align-[-2px] text-fg" aria-hidden="true">
      <path d="M8 9V2m0 0L5.5 4.5M8 2l2.5 2.5M4 6H3v8h10V6h-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HomePlusIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="inline-block size-[15px] align-[-2px] text-fg" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 5v6M5 8h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
