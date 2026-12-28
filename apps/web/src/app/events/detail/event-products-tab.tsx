'use client';

import { useState } from 'react';
import { SegmentControl } from '@miceplans/ui';
import { DesignRequestTable } from './design-request-table';
import { VideoSection } from './event-video';
import { ProgressTable } from './progress-table';
import type { ProductPart } from './event-parts';
import type { RequestRow, Team } from './event-products-model';

type Section = '진행상황' | ProductPart;

const SECTIONS: { value: Section; label: string }[] = [
  { value: '진행상황', label: '진행상황' },
  { value: '디자인', label: '디자인 요청' },
  { value: '영상', label: '영상' },
  { value: '3D', label: '3D' },
];

/** 제작물 탭. 진행상황·디자인 요청·영상·3D를 나눠 각 화면에서 그 파트의 내용만 보고 요청한다 (명세 F-04). */
export function EventProductsTab({ team, eventId, canEdit, eventName, eventPeriod, eventPlace, eventPm, eventOrg, rows, onRowsChange }: {
  team: Team; eventId: string; canEdit: boolean; eventName: string; eventPeriod: string; eventPlace: string; eventPm: string; eventOrg: string;
  rows: RequestRow[]; onRowsChange: (rows: RequestRow[]) => void;
}) {
  const [section, setSection] = useState<Section>('진행상황');
  return (
    <div className="mt-[24px] flex w-full flex-col items-start gap-[24px]">
      <SegmentControl<Section> options={SECTIONS} value={section} onChange={setSection} size="sm" />
      {section === '진행상황' ? (
        <ProgressTable
          team={team}
          eventId={eventId}
          rows={rows}
          onPartChange={canEdit ? (id, part) => onRowsChange(rows.map((r) => (r.id === id ? { ...r, part } : r))) : undefined}
        />
      ) : (
        <>
          {section === '영상' ? <VideoSection eventId={eventId} /> : null}
          <DesignRequestTable
            key={section}
            team={team}
            canEdit={canEdit}
            part={section}
            eventId={eventId}
            eventName={eventName}
            eventPeriod={eventPeriod}
            eventPlace={eventPlace}
            eventPm={eventPm}
            eventOrg={eventOrg}
            rows={rows}
            onRowsChange={onRowsChange}
          />
        </>
      )}
    </div>
  );
}
