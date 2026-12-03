'use client';

import { useEffect, useRef, useState } from 'react';
import { getToken } from '@/lib/api';
import { useNotificationsList } from '@/lib/api/generated/endpoints';
import {
  DESKTOP_NOTIFICATION_CHANGE,
  desktopNotificationsEnabled,
  ensureNotificationPermission,
  isDesktopShell,
  notificationPermissionUndecided,
  sendDesktopNotification,
} from '@/lib/desktop';

/** Client 가입 신청 알림 끝의 `[신청 ID]`는 승인용 식별자라 OS 알림에서는 뺀다. */
function notificationText(title: string): string {
  return title.replace(/\s*\[[0-9a-f-]{36}\]$/i, '');
}

/**
 * 새 알림을 OS 데스크톱 알림으로 띄운다(웹 브라우저·데스크톱 앱 공통, 기본 켜짐).
 * 앱을 연 순간의 기존 알림은 다시 표시하지 않는다. 창이 뒤에 있을 때도 알려야 하므로 백그라운드에서도 조회한다.
 */
export function DesktopNotifications() {
  const initialIds = useRef<Set<number> | null>(null);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const refresh = () => setEnabled(desktopNotificationsEnabled());
    refresh();
    window.addEventListener(DESKTOP_NOTIFICATION_CHANGE, refresh);
    return () => window.removeEventListener(DESKTOP_NOTIFICATION_CHANGE, refresh);
  }, []);

  // 권한 요청: 데스크톱 앱은 바로, 브라우저는 사용자 동작이 있어야 하므로 첫 클릭·키 입력 때 한 번 묻는다.
  useEffect(() => {
    if (!enabled) return;
    if (isDesktopShell()) {
      void ensureNotificationPermission();
      return;
    }
    if (!notificationPermissionUndecided()) return;
    const ask = () => {
      window.removeEventListener('pointerdown', ask);
      window.removeEventListener('keydown', ask);
      void ensureNotificationPermission();
    };
    window.addEventListener('pointerdown', ask);
    window.addEventListener('keydown', ask);
    return () => {
      window.removeEventListener('pointerdown', ask);
      window.removeEventListener('keydown', ask);
    };
  }, [enabled]);

  const active = enabled && Boolean(getToken());
  const notifications = useNotificationsList({ unread: true, limit: 20 }, {
    query: { enabled: active, refetchInterval: 30_000, refetchIntervalInBackground: true },
  });

  useEffect(() => {
    const items = notifications.data;
    if (!items) return;
    if (!initialIds.current) {
      initialIds.current = new Set(items.map((item) => item.id));
      return;
    }
    for (const item of items) {
      if (!initialIds.current.has(item.id)) void sendDesktopNotification(notificationText(item.title), `notification-${item.id}`);
    }
    initialIds.current = new Set(items.map((item) => item.id));
  }, [notifications.data]);

  return null;
}
