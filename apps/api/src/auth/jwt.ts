import { SignJWT, jwtVerify } from 'jose';
import { config } from '../config';

const secret = () => new TextEncoder().encode(config.jwtSecret);

/** 기본 세션은 12시간, 자동 로그인 세션은 30일 동안 유효하다. 퇴사·권한 변경은 매 요청 DB 확인으로 즉시 반영된다. */
export const SESSION_TTL = { default: '12h', remember: '30d' } as const;

/** 로그인 세션 토큰을 만든다. 역할은 페이로드에 넣지만, API는 매 요청 DB 역할로 덮어 쓴다. */
export const signSession = (user: { id: string; role: string }, options: { remember?: boolean } = {}) =>
  new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(options.remember ? SESSION_TTL.remember : SESSION_TTL.default)
    .sign(secret());

/** 에이전트 도구가 사용자 권한으로 앱 API를 부를 때만 서버 안에서 쓰는 짧은 세션. 응답·로그로 내보내지 않는다. */
export const signAgentSession = (user: { id: string; role: string }) =>
  new SignJWT({ role: user.role }).setProtectedHeader({ alg: 'HS256' }).setSubject(user.id).setIssuedAt().setExpirationTime('5m').sign(secret());

export const verifySession = async (token: string) => {
  const { payload } = await jwtVerify(token, secret());
  return payload;
};
