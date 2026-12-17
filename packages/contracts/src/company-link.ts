import { z } from 'zod';
import { uuid } from './common';

// 회사 바로가기 (명세 F-15). 내부 직원이 보고 Super Admin이 고친다.

/** 브라우저가 실행할 수 있는 javascript: 같은 주소를 막기 위해 http(s)만 받는다. 빈 값은 주소 미등록이다. */
const linkUrl = z.string().trim().max(2000).refine((v) => {
  if (v === '') return true;
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}, '[400] http:// 또는 https://로 시작하는 주소를 입력해 주세요.');

export const saveCompanyLinkBody = z.object({
  category: z.string().trim().min(1, '[400] 카테고리를 입력해 주세요.').max(40),
  label: z.string().trim().min(1, '[400] 이름을 입력해 주세요.').max(60),
  url: linkUrl,
});
export type SaveCompanyLinkBody = z.infer<typeof saveCompanyLinkBody>;

export const companyLinkDto = z.object({ id: uuid, category: z.string(), label: z.string(), url: z.string() });
export type CompanyLinkDto = z.infer<typeof companyLinkDto>;
