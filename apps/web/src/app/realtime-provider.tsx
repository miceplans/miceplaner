'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectRealtime } from '@/lib/realtime';

const RealtimeConnected = createContext(false);

/** 실시간 서버와 연결돼 있는지. 끊겨 있으면 화면이 폴링으로 대신 확인한다. */
export const useRealtimeConnected = () => useContext(RealtimeConnected);

/**
 * 서버 푸시(Socket.IO)를 받아 알림 조회 캐시를 무효화한다(F-06).
 * 새 알림이 생기면 서버가 `notification.new`를 보내고, 다시 연결되면 끊긴 사이의 알림을 한 번 다시 받는다.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const socket = connectRealtime();
    if (!socket) return;
    const refreshNotifications = () => void queryClient.invalidateQueries({ queryKey: ['/notifications'] });
    socket.on('connect', () => {
      setConnected(true);
      refreshNotifications();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('notification.new', refreshNotifications);
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient]);
  return <RealtimeConnected.Provider value={connected}>{children}</RealtimeConnected.Provider>;
}
