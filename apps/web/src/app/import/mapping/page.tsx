import { Suspense } from 'react';
import { FlowTopbar, ImportStepper, PageFrame } from '@miceplans/ui';
import { AppShell } from '@miceplans/ui/sidebar';
import { MappingForm } from './mapping-form';

export default function ImportMappingPage() {
  return (
    <AppShell active="events">
      <PageFrame topbar={<FlowTopbar showToggle breadcrumb={['행사', 'Excel 가져오기']} />} mainClassName="items-center">
        <div className="flex w-full max-w-[760px] shrink-0 flex-col items-start py-[60px] max-md:px-[16px] max-md:py-[32px]">
          <div className="flex w-full shrink-0 flex-col items-start gap-[6px]">
            <h1 className="m-0 text-xl font-bold whitespace-nowrap text-fg">Excel에서 행사가져오기</h1>
            <ImportStepper current={3} />
          </div>
          <Suspense fallback={<div className="mt-[32px] h-[300px] w-full rounded-lg bg-surface shadow-card" />}>
            <MappingForm />
          </Suspense>
        </div>
      </PageFrame>
    </AppShell>
  );
}
