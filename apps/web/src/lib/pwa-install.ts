'use client';

import { createPersistedStore } from '@miceplans/ui/persisted-store';

export type PwaInstallState = { visits: number; dismissed: boolean };

export const decodePwaInstallState = (raw: unknown): PwaInstallState => {
  const record = (raw ?? {}) as Partial<PwaInstallState>;
  return {
    visits: typeof record.visits === 'number' && Number.isInteger(record.visits) && record.visits >= 0 ? record.visits : 0,
    dismissed: record.dismissed === true,
  };
};

export const pwaInstallStore = createPersistedStore<PwaInstallState>({
  key: 'miceplans.pwa-install',
  decode: decodePwaInstallState,
  fallback: { visits: 0, dismissed: false },
});

export const isIosUserAgent = (userAgent: string, platform: string, maxTouchPoints: number): boolean =>
  /iphone|ipad|ipod/i.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1);

/** 첫 방문에는 안내하지 않고 두 번째 방문부터 한 번만 자동으로 띄운다(사용자가 '다시 보지 않기'를 누른 뒤에는 다시 띄우지 않는다). */
export const shouldAutoShowIosGuide = (state: PwaInstallState, { installed, isIos }: { installed: boolean; isIos: boolean }): boolean =>
  isIos && !installed && !state.dismissed && state.visits >= 2;

/** 같은 탭에서 새로 고침한 것은 방문으로 세지 않고, 탭을 닫았다 다시 연 방문만 센다. */
export const countVisit = (state: PwaInstallState, isNewSession: boolean): PwaInstallState =>
  isNewSession ? { ...state, visits: state.visits + 1 } : state;

export const shouldShowInstallButton = (
  state: PwaInstallState,
  { mounted, installed, isIos, hasPrompt }: { mounted: boolean; installed: boolean; isIos: boolean; hasPrompt: boolean },
): boolean => mounted && !installed && !state.dismissed && (isIos || hasPrompt);
