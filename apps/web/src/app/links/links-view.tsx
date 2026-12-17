'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { canManageCompanyLinks } from '@miceplans/domain';
import { Button, ConfirmDialog, Dialog, Input, PageBody, PageTopbar, toast } from '@miceplans/ui';
import { ApiError, getToken } from '../../lib/api';
import {
  getCompanyLinksListQueryKey, useCompanyLinksCreate, useCompanyLinksList, useCompanyLinksRemove, useCompanyLinksUpdate, useGetMe,
} from '../../lib/api/generated/endpoints';
import type { CompanyLinkDto, SaveCompanyLinkBody } from '../../lib/api/generated/model';

/** 등록 순서를 지키며 카테고리별로 묶는다. */
function groupByCategory(links: readonly CompanyLinkDto[]): [string, CompanyLinkDto[]][] {
  const groups = new Map<string, CompanyLinkDto[]>();
  for (const link of links) groups.set(link.category, [...(groups.get(link.category) ?? []), link]);
  return [...groups];
}

const errorText = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/** 회사 바로가기 (명세 F-15). 로고 대신 카테고리별 이름 목록으로 보여 준다. 주소는 최고 관리자만 고친다. */
export function LinksView() {
  const queryClient = useQueryClient();
  const me = useGetMe({ query: { enabled: getToken() !== null, staleTime: Infinity } });
  const manager = me.data ? canManageCompanyLinks(me.data.role) : false;
  const links = useCompanyLinksList({ query: { enabled: getToken() !== null } });
  const create = useCompanyLinksCreate();
  const update = useCompanyLinksUpdate();
  const remove = useCompanyLinksRemove();
  const [editing, setEditing] = useState<CompanyLinkDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CompanyLinkDto | null>(null);
  const groups = groupByCategory(links.data ?? []);
  const refresh = () => queryClient.invalidateQueries({ queryKey: getCompanyLinksListQueryKey() });

  const save = async (data: SaveCompanyLinkBody) => {
    try {
      if (editing === 'new') await create.mutateAsync({ data });
      else if (editing) await update.mutateAsync({ id: editing.id, data });
      setEditing(null);
    } catch (error) {
      toast.error(errorText(error, '[500] 바로가기를 저장하지 못했습니다.'));
    } finally {
      void refresh();
    }
  };

  return (
    <div className="flex min-h-[900px] flex-col">
      <PageTopbar title="바로가기">{manager ? <Button onClick={() => setEditing('new')}>+ 바로가기 추가</Button> : null}</PageTopbar>
      <PageBody className="gap-[28px]">
        {groups.map(([category, items]) => (
          <section key={category} className="flex w-full max-w-[720px] flex-col gap-[8px]">
            <h2 className="m-0 text-base font-semibold text-fg-secondary">{category}</h2>
            <ul className="m-0 flex w-full list-none flex-col rounded-lg border border-solid border-border p-0">
              {items.map((link) => (
                <li key={link.id} className="flex min-h-[52px] items-center gap-[12px] border-b border-solid border-border px-[16px] last:border-b-0">
                  {link.url ? (
                    <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url} className="flex min-w-0 flex-1 items-center gap-[12px] self-stretch no-underline hover:text-brand">
                      <span className="shrink-0 text-lg font-medium text-fg">{link.label}</span>
                      <span className="min-w-0 truncate text-sm text-fg-tertiary">{link.url.replace(/^https?:\/\//, '')}</span>
                      <span aria-hidden className="ml-auto shrink-0 text-base text-fg-secondary">↗</span>
                    </a>
                  ) : (
                    <span className="flex min-w-0 flex-1 items-center gap-[12px]">
                      <span className="shrink-0 text-lg font-medium text-fg-tertiary">{link.label}</span>
                      <span className="truncate text-sm text-fg-tertiary">{manager ? '주소를 입력해 주세요' : '주소 준비 중'}</span>
                    </span>
                  )}
                  {manager ? (
                    <span className="flex shrink-0 gap-[6px]">
                      <Button variant="secondary" aria-label={`${link.label} 수정`} onClick={() => setEditing(link)}>수정</Button>
                      <Button variant="secondary" aria-label={`${link.label} 삭제`} onClick={() => setDeleting(link)}>삭제</Button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!groups.length ? (
          <p className="m-0 text-base text-fg-tertiary">
            {links.isPending ? '바로가기를 불러오는 중입니다.' : links.isError ? '바로가기를 불러오지 못했습니다.' : '등록된 바로가기가 없습니다.'}
          </p>
        ) : null}
      </PageBody>
      {editing ? <LinkDialog initial={editing === 'new' ? undefined : editing} categories={groups.map(([c]) => c)} saving={create.isPending || update.isPending} onClose={() => setEditing(null)} onSubmit={save} /> : null}
      {deleting ? (
        <ConfirmDialog
          title={`'${deleting.label}' 바로가기를 삭제할까요?`}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            remove.mutate({ id: deleting.id }, { onSettled: refresh, onError: (error) => toast.error(errorText(error, '[500] 바로가기를 삭제하지 못했습니다.')) });
            setDeleting(null);
          }}
        />
      ) : null}
    </div>
  );
}

function LinkDialog({ initial, categories, saving, onClose, onSubmit }: {
  initial?: CompanyLinkDto; categories: string[]; saving: boolean; onClose: () => void; onSubmit: (data: SaveCompanyLinkBody) => void | Promise<void>;
}) {
  const [category, setCategory] = useState(initial?.category ?? categories[0] ?? '');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const field = 'flex flex-col gap-[4px] text-sm text-fg-secondary';
  const title = initial ? '바로가기 수정' : '바로가기 추가';
  return (
    <Dialog onClose={onClose}>
      <form
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit({ category: category.trim(), label: label.trim(), url: url.trim() });
        }}
        className="flex w-[420px] max-w-full flex-col gap-[14px] rounded-lg bg-surface p-[20px] shadow-card"
      >
        <h2 className="m-0 text-lg font-semibold text-fg">{title}</h2>
        <label className={field}>
          카테고리
          <Input required list="link-categories" maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="예: 회사 채널" className="w-full" />
          <datalist id="link-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className={field}>
          이름
          <Input required autoFocus={!initial} maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="예: 블로그" className="w-full" />
        </label>
        <label className={field}>
          주소
          <Input type="url" autoFocus={!!initial} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className="w-full" />
        </label>
        <div className="flex justify-end gap-[8px]">
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button type="submit" disabled={saving || !category.trim() || !label.trim()}>{saving ? '저장 중…' : '저장'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
