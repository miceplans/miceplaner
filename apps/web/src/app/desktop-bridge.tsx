'use client';

import { useEffect, useRef } from 'react';
import { getToken } from '@/lib/api';
import { registerBridgeDevice, useGetMe } from '@/lib/api/generated/endpoints';
import { ensureBridgeDevice } from '@/lib/desktop';

/** 데스크톱 앱에서 내부 직원으로 로그인하면 이 앱을 내 기기로 등록한다 (명세 F-11 데스크톱 브리지). 실패하면 다음 실행 때 다시 시도한다. */
export function DesktopBridge() {
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !me.data || me.data.role === 'client') return;
    started.current = true;
    void ensureBridgeDevice((name) => registerBridgeDevice({ name })).catch(() => undefined);
  }, [me.data]);
  return null;
}
