import type { ReactNode } from 'react';
import { ClientGate } from './client-gate';

// 내부 화면은 루트 레이아웃에서 색인을 막고, Client 포털만 검색 엔진 색인을 허용한다.
// 설치 앱(PWA)은 내부 웹 전용이므로 포털에서는 manifest를 뺀다.
export const metadata = {
  manifest: null,
  robots: { index: true, follow: true },
};

export default function ClientLayout({ children }: { children: ReactNode }) {
  return <ClientGate>{children}</ClientGate>;
}
