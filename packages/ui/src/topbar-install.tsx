'use client';

import { createContext, useContext, type ReactNode } from 'react';

/** 상단바에 둘 설치 버튼을 앱이 주입한다. 없으면 아무것도 렌더링하지 않는다. */
const InstallSlotContext = createContext<ReactNode>(null);
export const InstallSlotProvider = InstallSlotContext.Provider;

export function TopbarInstall(): ReactNode {
  return useContext(InstallSlotContext);
}
