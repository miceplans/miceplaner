import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';

/** pg 오류를 HTTP 응답으로 바꾼다. DB 트리거가 한국어로 던진 메시지를 그대로 돌려준다. */
export const mapDbError = (error: unknown): never => {
  const { code, message } = error as { code?: string; message?: string };
  if (code === '42501') throw new ForbiddenException(message ?? '[403] 권한이 없습니다.');
  if (code === '23505' || code === '23514' || code === 'P0001') throw new ConflictException(message ?? '[409] 요청이 현재 상태와 맞지 않습니다.');
  if (code === '23503' || code === '23502') throw new BadRequestException(message ?? '[400] 요청이 올바르지 않습니다.');
  throw error;
};

/** 낙관적 잠금 충돌 응답 (contracts의 versionConflict 형태). */
export const versionConflictError = (currentVersion: number) =>
  new ConflictException({ code: 'VERSION_CONFLICT', currentVersion } as const);

/** null·undefined이면 404다. 값이 있으면 그대로 돌려준다. */
export function assertFound<T>(value: T | undefined | null, what = '대상'): T {
  if (value === undefined || value === null) throw new NotFoundException(`[404] ${what}을 찾을 수 없습니다.`);
  return value;
}

/** 416 범위 요청이 파일 크기를 벗어났다. RFC 7233대로 Content-Range 헤더(총크기 포함)를 함께 돌려준다. */
export class RangeNotSatisfiableException extends HttpException {
  constructor(readonly totalBytes: number) {
    super('[416] 범위 시작이 파일 크기를 벗어났습니다.', 416);
  }
}

/** false면 404다. */
export function assertOk(ok: boolean, what = '대상'): void {
  if (!ok) throw new NotFoundException(`[404] ${what}을 찾을 수 없습니다.`);
}
