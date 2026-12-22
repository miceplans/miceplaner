'use client';

/** 사용자가 끈 경우에만 'disabled'를 저장한다. 값이 없으면 켜진 것으로 본다. */
const NOTIFICATION_PREFERENCE = 'miceplans.desktop-notifications';
export const DESKTOP_NOTIFICATION_CHANGE = 'miceplans:desktop-notification-change';
const NOTIFICATION_TITLE = 'MICEPLANNER';

export function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function hasBrowserNotification(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** Tauri 앱은 OS 알림 플러그인, 브라우저는 Notification API로 데스크톱 알림을 보낼 수 있다. */
export function desktopNotificationsSupported(): boolean {
  return isDesktopShell() || hasBrowserNotification();
}

export function desktopNotificationsEnabled(): boolean {
  return desktopNotificationsSupported() && window.localStorage.getItem(NOTIFICATION_PREFERENCE) !== 'disabled';
}

/** 브라우저에서 권한을 아직 묻지 않았는지. 브라우저는 사용자 동작 안에서만 권한을 물을 수 있다. */
export function notificationPermissionUndecided(): boolean {
  return !isDesktopShell() && hasBrowserNotification() && Notification.permission === 'default';
}

/** OS 알림 권한을 확인하고, 아직 정하지 않았으면 요청한다. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (isDesktopShell()) {
    const { isPermissionGranted, requestPermission } = await import('@tauri-apps/plugin-notification');
    return (await isPermissionGranted()) || (await requestPermission()) === 'granted';
  }
  if (!hasBrowserNotification()) return false;
  if (Notification.permission === 'default') return (await Notification.requestPermission()) === 'granted';
  return Notification.permission === 'granted';
}

export async function enableDesktopNotifications(): Promise<boolean> {
  if (!desktopNotificationsSupported()) return false;
  const granted = await ensureNotificationPermission();
  if (granted) {
    window.localStorage.removeItem(NOTIFICATION_PREFERENCE);
    window.dispatchEvent(new Event(DESKTOP_NOTIFICATION_CHANGE));
  }
  return granted;
}

export function disableDesktopNotifications(): void {
  if (!desktopNotificationsSupported()) return;
  window.localStorage.setItem(NOTIFICATION_PREFERENCE, 'disabled');
  window.dispatchEvent(new Event(DESKTOP_NOTIFICATION_CHANGE));
}

/** 알림을 OS에 띄운다. 권한이 없으면 조용히 건너뛴다. tag가 같으면 브라우저가 중복 표시를 합친다. */
export async function sendDesktopNotification(body: string, tag?: string): Promise<void> {
  if (!desktopNotificationsEnabled()) return;
  if (isDesktopShell()) {
    const { isPermissionGranted, sendNotification } = await import('@tauri-apps/plugin-notification');
    if (await isPermissionGranted()) sendNotification({ title: NOTIFICATION_TITLE, body });
    return;
  }
  if (!hasBrowserNotification() || Notification.permission !== 'granted') return;
  const notification = new Notification(NOTIFICATION_TITLE, { body, tag });
  notification.onclick = () => {
    window.focus();
    notification.close();
    if (window.location.pathname !== '/notifications') window.location.assign('/notifications');
  };
}

/**
 * 데스크톱 앱에서 알림을 누르면(`tap`) 창을 앞으로 가져오고 onClick을 부른다.
 * 리스너가 있어야 플러그인이 클릭을 알려 주므로 알림을 띄우기 전에 등록한다.
 * Windows는 토스트가 화면에 떠 있는 동안의 클릭만 알려 주고, 알림 센터로 넘어간 뒤의 클릭은 알려 주지 않는다.
 * 반환값은 등록 해제 함수다. 데스크톱 앱이 아니면 아무것도 하지 않는다.
 */
export async function listenDesktopNotificationClicks(onClick: () => void): Promise<() => void> {
  if (!isDesktopShell()) return () => {};
  const [{ onAction }, { getCurrentWindow }] = await Promise.all([import('@tauri-apps/plugin-notification'), import('@tauri-apps/api/window')]);
  const listener = await onAction((event) => {
    if (event.actionId !== 'tap') return;
    const appWindow = getCurrentWindow();
    void appWindow.unminimize().then(() => appWindow.setFocus()).catch(() => undefined);
    onClick();
  });
  return () => void listener.unregister();
}

/**
 * 데스크톱 브리지: 이 앱이 아직 내 기기로 등록되지 않았으면 등록하고, 기기 토큰을 Rust로 넘겨 OS 키체인에 둔다.
 * 토큰은 화면에 남기지 않고 바로 넘긴다. 등록된 앱은 외부 에이전트가 맡긴 명령(허용 목록)을 가져가 실행한다.
 * 이미 등록돼 있거나 데스크톱 앱이 아니면 아무것도 하지 않는다.
 */
export async function ensureBridgeDevice(register: (name: string) => Promise<{ id: string; token: string }>): Promise<void> {
  if (!isDesktopShell()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  const status = await invoke<{ supported: boolean; device_id: string | null }>('bridge_status');
  // 개발 빌드(http API)는 브리지를 쓰지 않는다. 등록만 하고 쓰지 않는 기기가 쌓이지 않게 건너뛴다.
  if (!status.supported || status.device_id) return;
  const os = /Windows/i.test(navigator.userAgent) ? 'Windows' : /Mac/i.test(navigator.userAgent) ? 'macOS' : 'Linux';
  const device = await register(`${os} 데스크톱 앱`);
  await invoke('bridge_register', { deviceId: device.id, token: device.token });
}
