import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ToastViewport } from '@miceplans/ui';
import { AgentChat } from './agent-chat';
import { AuthGuard } from './auth-guard';
import { GlobalSearch } from './global-search';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'MICEPLANNER',
  manifest: '/manifest.json',
  icons: { icon: '/assets/miceplaner-favicon.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'MICEPLANNER', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <Providers>
          <GlobalSearch>
            <AuthGuard>{children}</AuthGuard>
          </GlobalSearch>
          <AgentChat />
        </Providers>
        <ToastViewport />
      </body>
    </html>
  );
}
