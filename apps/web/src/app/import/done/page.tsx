import { Suspense } from 'react';
import { FlowTopbar, ImportStepper, PageFrame } from '@miceplans/ui';
import { AppShell } from '@miceplans/ui/sidebar';
import { DoneView } from './done-view';

export default function ImportDonePage() {
  return (
    <AppShell active="events">
      <PageFrame topbar={<FlowTopbar showToggle breadcrumb={['행사', 'Excel 가져오기']} />} mainClassName="items-center">
        <div className="flex min-h-[527px] w-full max-w-[760px] shrink-0 flex-col items-center justify-between max-md:gap-[24px] max-md:px-[16px]">
          <div className="flex w-full flex-col items-start gap-[6px] py-[36px] break-keep">
            <h1 className="m-0 text-xl font-bold text-fg">Excel에서 행사 가져오기</h1>
            <p className="m-0 text-md text-fg-secondary">기존 스프레드시트의 행사 데이터를 MICEPLANNER로 가져옵니다</p>
          </div>
          <ImportStepper current={5} />
          <Suspense fallback={<div className="h-[313px] w-full rounded-lg bg-surface shadow-card" />}>
            <DoneView />
          </Suspense>
        </div>
      </PageFrame>
    </AppShell>
  );
}
