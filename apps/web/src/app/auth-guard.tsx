'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { getToken, OAUTH_AUTHORIZE_PATH, renewRememberedSession } from '../lib/api';

/** 로그인 없이 접근할 수 있는 경로다. Client 포털은 별도 링크로 공유된다. 에이전트 연결 허용 화면은 스스로 로그인을 확인한다. */
export const isPublicPath = (pathname: string): boolean =>
  pathname === '/login' || pathname === OAUTH_AUTHORIZE_PATH || pathname === '/client' || pathname.startsWith('/client/');

/** 토큰이 없는 상태로 내부 페이지에 들어오면 로그인 페이지로 보낸다. */
export function AuthGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  // 자동 로그인 세션은 앱을 열 때 연장한다. Client 포털 화면도 같은 레이아웃을 지나므로 함께 처리된다.
  useEffect(() => {
    void renewRememberedSession();
  }, []);

  useEffect(() => {
    if (!isPublicPath(pathname) && !getToken()) window.location.replace('/login');
  }, [pathname]);

  return <>{children}</>;
}
