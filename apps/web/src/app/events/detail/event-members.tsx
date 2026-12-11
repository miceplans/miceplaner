'use client';

import { useMemo } from 'react';
import { avatarPalette } from '@miceplans/ui';
import { getToken } from '../../../lib/api';
import { useDirectoryUsers, useEventsMembers, useGetMe } from '../../../lib/api/generated/endpoints';

export type MemberInfo = {
  /** 사용자 id. '나' 표시와 목록 key에 쓴다. */
  id: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  note?: string;
};

/** 흔한 한 글자 성으로 시작하는 3글자 이상 이름은 이름만 뽑는다. 서준처럼 이름만 있는 2글자 이름은 그대로 둔다. */
const FAMILY_NAMES = new Set(
  '김 이 박 최 정 강 조 윤 장 한 오 서 신 권 황 안 송 류 홍 전 고 문 양 배 백 허 유 남 심 노 하 곽 성 차 주 우 구 라 민 진 엄 채 원 천 방 공 현 함 변 염 여 추 도 소 설 마 길 봉 표 명 기'.split(' '),
);
const givenName = (name: string) => (name.length >= 3 && FAMILY_NAMES.has(name.charAt(0)) ? name.slice(1) : name);

function MemberRow({ member, index, meId }: { member: MemberInfo; index: number; meId: string | null }) {
  const me = member.id === meId;
  return (
    <li className="flex items-center gap-[12px] rounded-md px-[8px] py-[9px] hover:bg-surface-sunken">
      <span
        style={{ backgroundColor: avatarPalette[index % avatarPalette.length] }}
        className="flex size-[34px] shrink-0 items-center justify-center rounded-full text-2xs font-bold text-fg-inverse"
      >
        {givenName(member.name)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-[6px] text-base font-medium text-fg">
          {member.name}
          {me && <span className="rounded-sm bg-brand-tint px-[5px] py-px text-2xs font-semibold text-brand">나</span>}
        </span>
        <span className="truncate text-sm text-fg-secondary">
          {[member.phone, member.email].filter(Boolean).join(' · ')}
        </span>
      </div>
      <span className="shrink-0 rounded-md bg-surface-chip px-[7px] py-[3px] text-2xs font-semibold text-fg-secondary">{member.role}</span>
      {member.note && <span className="w-[110px] shrink-0 truncate text-right text-sm text-fg-tertiary">{member.note}</span>}
    </li>
  );
}

function MemberList({ members, meId }: { members: MemberInfo[]; meId: string | null }) {
  return (
    <ul className="m-0 flex w-full list-none flex-col gap-[2px] p-0">
      {members.map((m, i) => (
        <MemberRow key={m.id} member={m} index={i} meId={meId} />
      ))}
    </ul>
  );
}

function MemberGroup({ title, members, meId, fallback }: { title: string; members: MemberInfo[]; meId: string | null; fallback?: string }) {
  return (
    <div className="flex w-full flex-col gap-[6px]">
      <h3 className="m-0 px-[8px] pt-[12px] text-base font-semibold text-fg-secondary">{title}</h3>
      {members.length ? (
        <MemberList members={members} meId={meId} />
      ) : (
        <p className="m-0 px-[8px] py-[12px] text-base text-fg-tertiary">{fallback}</p>
      )}
    </div>
  );
}

const ROLE_LABEL = { pm: 'PM', am: 'AM', design: '디자인', video: '영상', member: '스태프' } as const;
const LEAD_ORDER = ['pm', 'am', 'design', 'video'] as const;

/**
 * 행사 인력: 담당 인력(PM·AM·디자인·영상)과 지원 인력(스태프) 명단. 모두 멤버 API 기준이고,
 * '나' 표시는 로그인 사용자 id로 한다(이름이 같은 직원이 있어도 섞이지 않는다).
 */
export function EventMembers({ eventId }: { eventId: string }) {
  const members = useEventsMembers(eventId, { query: { enabled: eventId !== '' && getToken() !== null } });
  const users = useDirectoryUsers({ query: { enabled: getToken() !== null, staleTime: 60_000 } });
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const userById = useMemo(() => new Map((users.data ?? []).map((u) => [u.id, u])), [users.data]);

  const { leads, staff } = useMemo(() => {
    const toInfo = (m: { userId: string; role: keyof typeof ROLE_LABEL }): MemberInfo => {
      const user = userById.get(m.userId);
      return { id: m.userId, name: user?.name ?? '알 수 없음', role: ROLE_LABEL[m.role], phone: '', email: user?.email ?? '' };
    };
    const list = members.data ?? [];
    return {
      leads: LEAD_ORDER.flatMap((role) => list.filter((m) => m.role === role).map(toInfo)),
      staff: list.filter((m) => m.role === 'member').map(toInfo),
    };
  }, [members.data, userById]);
  const meId = me.data?.id ?? null;
  const loading = members.isPending ? '명단을 불러오는 중입니다.' : undefined;
  return (
    <div className="flex w-full flex-col gap-[6px] py-[12px]">
      <MemberGroup title="담당 인력" members={leads} meId={meId} fallback={loading ?? '지정된 담당 인력이 없습니다.'} />
      <MemberGroup
        title="지원 인력"
        members={staff}
        meId={meId}
        fallback={loading ?? "배정된 지원 인력이 없습니다. 상단의 '+ 멤버 초대'로 스태프를 초대해 보세요."}
      />
    </div>
  );
}
