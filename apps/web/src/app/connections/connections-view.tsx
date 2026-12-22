'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ConfirmDialog, Input, PageBody, PageTopbar, toast } from '@miceplans/ui';
import { ApiError, getToken } from '../../lib/api';
import {
  getBridgeDevicesListQueryKey, getMcpConnectionsListQueryKey, useBridgeDevicesList, useBridgeDevicesRemove, useMcpConnectionsList, useMcpConnectionsRemove,
} from '../../lib/api/generated/endpoints';
import type { BridgeDeviceDto, McpConnectionDto } from '../../lib/api/generated/model';

const day = (iso: string) => new Date(iso).toLocaleDateString('ko-KR');

/** AI 에이전트 연결 (명세 F-11). 붙여 넣을 주소를 주고, 내가 허용한 연결을 보여 주고 끊는다. */
export function ConnectionsView() {
  const queryClient = useQueryClient();
  const list = useMcpConnectionsList({ query: { enabled: getToken() !== null } });
  const remove = useMcpConnectionsRemove();
  const [ending, setEnding] = useState<McpConnectionDto | null>(null);
  const devicesList = useBridgeDevicesList({ query: { enabled: getToken() !== null } });
  const removeDevice = useBridgeDevicesRemove();
  const [endingDevice, setEndingDevice] = useState<BridgeDeviceDto | null>(null);
  const devices = devicesList.data?.devices ?? [];
  const connections = list.data?.connections ?? [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(list.data!.mcpUrl);
      toast.info('연결 주소를 복사했습니다.');
    } catch {
      toast.error('복사하지 못했습니다. 주소를 직접 선택해 복사해 주세요.');
    }
  };

  const disconnect = async (id: string) => {
    try {
      await remove.mutateAsync({ id });
      setEnding(null);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '[500] 연결을 끊지 못했습니다.');
    } finally {
      void queryClient.invalidateQueries({ queryKey: getMcpConnectionsListQueryKey() });
    }
  };

  const disconnectDevice = async (id: string) => {
    try {
      await removeDevice.mutateAsync({ id });
      setEndingDevice(null);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '[500] 기기를 끊지 못했습니다.');
    } finally {
      void queryClient.invalidateQueries({ queryKey: getBridgeDevicesListQueryKey() });
    }
  };

  return (
    <div className="flex min-h-[900px] flex-col">
      <PageTopbar title="AI 에이전트 연결" />
      <PageBody className="gap-[28px]">
        <section className="flex w-full max-w-[720px] flex-col gap-[8px]">
          <h2 className="m-0 text-base font-semibold text-fg-secondary">연결 주소</h2>
          <p className="m-0 text-sm text-fg-secondary">Muse, Claude, ChatGPT 등의 커넥터(MCP) 추가 화면에 이 주소를 붙여 넣고, 열리는 화면에서 로그인한 뒤 허용을 누르세요. 연결한 에이전트는 내가 앱에서 할 수 있는 일을 내 권한으로 바로 실행합니다.</p>
          <div className="flex gap-[8px]">
            <Input readOnly aria-label="연결 주소" className="min-w-0 flex-1" value={list.data?.mcpUrl ?? ''} onFocus={(e) => e.target.select()} />
            <Button disabled={!list.data} onClick={() => void copy()}>복사</Button>
          </div>
        </section>
        <section className="flex w-full max-w-[720px] flex-col gap-[8px]">
          <h2 className="m-0 text-base font-semibold text-fg-secondary">연결된 에이전트</h2>
          {connections.length ? (
            <ul className="m-0 flex w-full list-none flex-col rounded-lg border border-solid border-border p-0">
              {connections.map((c) => (
                <li key={c.id} className="flex min-h-[60px] items-center gap-[12px] border-b border-solid border-border px-[16px] py-[10px] last:border-b-0">
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span className="truncate text-lg font-medium text-fg">{c.clientName}</span>
                    <span className="text-sm text-fg-tertiary">
                      {c.redirectHost} · {c.lastUsedAt ? `마지막 사용 ${day(c.lastUsedAt)}` : '아직 사용 안 함'} · {day(c.expiresAt)}까지
                    </span>
                  </span>
                  <Button variant="secondary" aria-label={`${c.clientName} 연결 끊기`} onClick={() => setEnding(c)}>연결 끊기</Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-base text-fg-tertiary">{list.isPending ? '연결을 불러오는 중입니다.' : list.isError ? '연결을 불러오지 못했습니다.' : '연결된 에이전트가 없습니다.'}</p>
          )}
        </section>
        <section className="flex w-full max-w-[720px] flex-col gap-[8px]">
          <h2 className="m-0 text-base font-semibold text-fg-secondary">내 데스크톱 앱</h2>
          <p className="m-0 text-sm text-fg-secondary">데스크톱 앱에서 로그인하면 자동으로 등록되며, 연결한 에이전트가 이 앱에 명령을 맡길 수 있습니다. 앱 창을 닫아도 트레이에서 계속 받습니다.</p>
          {devices.length ? (
            <ul className="m-0 flex w-full list-none flex-col rounded-lg border border-solid border-border p-0">
              {devices.map((d) => (
                <li key={d.id} className="flex min-h-[60px] items-center gap-[12px] border-b border-solid border-border px-[16px] py-[10px] last:border-b-0">
                  <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <span className="truncate text-lg font-medium text-fg">{d.name}</span>
                    <span className="text-sm text-fg-tertiary">{d.lastSeen ? `마지막 접속 ${day(d.lastSeen)}` : '아직 접속 안 함'} · {day(d.createdAt)} 등록</span>
                  </span>
                  <Button variant="secondary" aria-label={`${d.name} 끊기`} onClick={() => setEndingDevice(d)}>끊기</Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-base text-fg-tertiary">{devicesList.isPending ? '기기를 불러오는 중입니다.' : devicesList.isError ? '기기를 불러오지 못했습니다.' : '등록된 데스크톱 앱이 없습니다.'}</p>
          )}
        </section>
      </PageBody>
      {endingDevice ? (
        <ConfirmDialog
          title={`'${endingDevice.name}'을(를) 끊을까요?`}
          body="이 앱은 바로 명령을 받지 못합니다. 그 앱을 다시 실행하면 새로 등록됩니다."
          confirmLabel="끊기"
          onClose={() => setEndingDevice(null)}
          onConfirm={() => void disconnectDevice(endingDevice.id)}
        />
      ) : null}
      {ending ? (
        <ConfirmDialog
          title={`'${ending.clientName}' 연결을 끊을까요?`}
          body="이 에이전트는 바로 접근할 수 없게 됩니다. 다시 쓰려면 새로 연결해야 합니다."
          confirmLabel="연결 끊기"
          onClose={() => setEnding(null)}
          onConfirm={() => void disconnect(ending.id)}
        />
      ) : null}
    </div>
  );
}
