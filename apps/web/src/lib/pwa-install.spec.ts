import { describe, expect, it } from 'vitest';
import { countVisit, decodePwaInstallState, isIosUserAgent, isPortalPath, shouldAutoShowIosGuide, shouldShowInstallButton } from './pwa-install';

describe('isIosUserAgent', () => {
  it('iPhone·iPad·iPadOS 터치 Mac을 iOS로 본다', () => {
    expect(isIosUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 'iPhone', 5)).toBe(true);
    expect(isIosUserAgent('Mozilla/5.0 (iPad; CPU OS 17_0)', 'iPad', 5)).toBe(true);
    expect(isIosUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true);
  });
  it('일반 Mac·Android·Windows는 iOS가 아니다', () => {
    expect(isIosUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false);
    expect(isIosUserAgent('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 'Linux armv8l', 5)).toBe(false);
    expect(isIosUserAgent('Mozilla/5.0 (Windows NT 10.0)', 'Win32', 0)).toBe(false);
  });
});

describe('isPortalPath', () => {
  it('Client 포털 경로만 포털로 본다', () => {
    expect(isPortalPath('/client')).toBe(true);
    expect(isPortalPath('/client/calendar')).toBe(true);
    expect(isPortalPath('/client-list')).toBe(false);
    expect(isPortalPath('/')).toBe(false);
  });
});

describe('decodePwaInstallState', () => {
  it('정상 값과 깨진 값을 정규화한다', () => {
    expect(decodePwaInstallState({ visits: 3, dismissed: true })).toEqual({ visits: 3, dismissed: true, guided: false });
    expect(decodePwaInstallState(undefined)).toEqual({ visits: 0, dismissed: false, guided: false });
    expect(decodePwaInstallState({ visits: -1, dismissed: 'yes', guided: false })).toEqual({ visits: 0, dismissed: false, guided: false });
  });
});

describe('countVisit과 안내 조건', () => {
  const base = { visits: 1, dismissed: false, guided: false };
  it('새 세션만 방문 수를 올린다', () => {
    expect(countVisit(base, true).visits).toBe(2);
    expect(countVisit(base, false).visits).toBe(1);
  });
  it('iOS는 설치 전이고 다시 보지 않음이 아니면 두 번째 방문에 자동 안내한다', () => {
    expect(shouldAutoShowIosGuide(base, { installed: false, isIos: true })).toBe(false); // 첫 방문
    expect(shouldAutoShowIosGuide({ ...base, visits: 2 }, { installed: false, isIos: true })).toBe(true);
    expect(shouldAutoShowIosGuide({ visits: 2, dismissed: false, guided: true }, { installed: false, isIos: true })).toBe(false); // 이미 자동 안내함
    expect(shouldAutoShowIosGuide({ visits: 5, dismissed: true, guided: false }, { installed: false, isIos: true })).toBe(false);
    expect(shouldAutoShowIosGuide({ visits: 5, dismissed: false, guided: false }, { installed: true, isIos: true })).toBe(false);
    expect(shouldAutoShowIosGuide({ visits: 5, dismissed: false, guided: false }, { installed: false, isIos: false })).toBe(false);
  });
});

describe('shouldShowInstallButton', () => {
  const ready = { mounted: true, installed: false, isIos: false, hasPrompt: true };
  it('Android·Chrome은 설치 이벤트가 있을 때만 버튼을 보인다', () => {
    expect(shouldShowInstallButton({ visits: 0, dismissed: false, guided: false }, ready)).toBe(true);
    expect(shouldShowInstallButton({ visits: 0, dismissed: false, guided: false }, { ...ready, hasPrompt: false })).toBe(false);
  });
  it('iOS는 항상 안내 버튼을 보이고, 설치됐거나 다시 보지 않음이면 숨긴다', () => {
    const ios = { ...ready, isIos: true, hasPrompt: false };
    expect(shouldShowInstallButton({ visits: 0, dismissed: false, guided: false }, ios)).toBe(true);
    expect(shouldShowInstallButton({ visits: 0, dismissed: true, guided: false }, ios)).toBe(false);
    expect(shouldShowInstallButton({ visits: 0, dismissed: false, guided: false }, { ...ios, installed: true })).toBe(false);
    expect(shouldShowInstallButton({ visits: 0, dismissed: false, guided: false }, { ...ios, mounted: false })).toBe(false);
  });
});
