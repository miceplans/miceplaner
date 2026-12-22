'use client';

import { useEffect, useState } from 'react';
import { MCP_CONNECTION_DAYS } from '@miceplans/contracts';
import { Button, toast } from '@miceplans/ui';
import { ApiError, getToken, loginPath } from '../../../lib/api';
import { useDecideOauthRequest, useGetMe, useGetOauthRequest } from '../../../lib/api/generated/endpoints';
import type { GetOauthRequestParams } from '../../../lib/api/generated/model';

/** 에이전트를 MICEPLANNER에 연결할지 묻는 화면 (명세 F-11). 요청 값의 검증은 서버가 한다. */
export function AuthorizeView() {
  const [params, setParams] = useState<GetOauthRequestParams | null>(null);
  // 정적 export라 쿼리는 마운트 뒤에 읽는다. 로그인하지 않았으면 로그인하고 이 주소로 돌아온다.
  useEffect(() => {
    if (!getToken()) window.location.replace(loginPath());
    else setParams(Object.fromEntries(new URLSearchParams(window.location.search)) as unknown as GetOauthRequestParams);
  }, []);
  const me = useGetMe({ query: { enabled: params !== null, staleTime: Infinity } });
  const request = useGetOauthRequest(params ?? ({} as GetOauthRequestParams), { query: { enabled: params !== null } });
  const decide = useDecideOauthRequest();
  const [leaving, setLeaving] = useState(false);

  const answer = async (approve: boolean) => {
    if (!params) return;
    setLeaving(true);
    try {
      const { redirectUrl } = await decide.mutateAsync({ data: { ...params, approve } });
      window.location.assign(redirectUrl);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '[500] 연결하지 못했습니다. 다시 시도해 주세요.');
      setLeaving(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface-sunken px-[16px]">
      <section className="flex w-full max-w-[400px] flex-col gap-[16px] rounded-lg border border-solid border-border bg-surface p-[28px]">
        {request.data ? (
          <>
            <h1 className="m-0 break-words text-lg font-semibold text-fg">{request.data.clientName}을(를) MICEPLANNER에 연결할까요?</h1>
            <dl className="m-0 flex flex-col gap-[8px] rounded-md bg-surface-sunken p-[12px] text-sm">
              <div className="flex gap-[12px]">
                <dt className="w-[72px] shrink-0 text-fg-tertiary">내 계정</dt>
                <dd className="m-0 min-w-0 flex-1 break-all text-fg">{me.data ? `${me.data.name} (${me.data.email})` : '확인 중'}</dd>
              </div>
              <div className="flex gap-[12px]">
                <dt className="w-[72px] shrink-0 text-fg-tertiary">연결할 곳</dt>
                <dd className="m-0 min-w-0 flex-1 break-all font-semibold text-fg">{request.data.redirectHost}</dd>
              </div>
            </dl>
            <ul className="m-0 flex list-disc flex-col gap-[6px] pl-[18px] text-sm text-fg-secondary">
              <li className="font-semibold text-fg">내가 앱에서 할 수 있는 일을 내 권한으로 바로 실행합니다. 일정·할 일 추가, 수정, 삭제도 포함됩니다.</li>
              <li>내 데스크톱 앱에 명령(앱 상태 확인)을 맡길 수 있습니다.</li>
              <li>사람 이름, 예산 등 내가 볼 수 있는 정보를 에이전트 회사로 보냅니다.</li>
              <li>에이전트가 실행한 작업은 모두 기록에 남습니다.</li>
              <li>{MCP_CONNECTION_DAYS}일 동안 유지되며, 내 프로필에서 언제든 끊을 수 있습니다.</li>
            </ul>
            <p className="m-0 text-sm text-fg-tertiary">직접 시작한 연결이 아니거나 연결할 곳이 낯설면 거절하세요.</p>
            <div className="flex gap-[8px]">
              <Button variant="secondary" className="h-[40px] flex-1" disabled={leaving} onClick={() => void answer(false)}>거절</Button>
              <Button className="h-[40px] flex-1" disabled={leaving || !me.data} onClick={() => void answer(true)}>{leaving ? '처리 중…' : '허용'}</Button>
            </div>
          </>
        ) : request.isError ? (
          <>
            <h1 className="m-0 text-lg font-semibold text-fg">연결할 수 없습니다</h1>
            <p className="m-0 text-sm text-fg-secondary">{request.error instanceof ApiError ? request.error.message : '[500] 연결 요청을 확인하지 못했습니다.'}</p>
          </>
        ) : (
          <p className="m-0 text-base text-fg-tertiary">연결 요청을 확인하는 중입니다.</p>
        )}
      </section>
    </main>
  );
}
