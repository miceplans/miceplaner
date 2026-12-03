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
