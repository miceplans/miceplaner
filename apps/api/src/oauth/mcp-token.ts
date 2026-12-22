import { createHash, randomBytes } from 'node:crypto';
import { SetMetadata } from '@nestjs/common';
import { config } from '../config';

export const MCP_AUTH_KEY = 'mcpAuth';
/** 에이전트 연결 토큰으로만 접근하는 경로. */
export const McpAuth = () => SetMetadata(MCP_AUTH_KEY, true);

export const DEVICE_AUTH_KEY = 'deviceAuth';
/** 데스크톱 기기 토큰으로만 접근하는 경로 (브리지 명령 가져가기·결과 기록). */
export const DeviceAuth = () => SetMetadata(DEVICE_AUTH_KEY, true);

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** 코드·토큰 원문. 추측할 수 없는 256비트 난수이며 서버에는 해시만 저장한다. */
export const newSecret = (kind: 'code' | 'access' | 'refresh' | 'device') => `mice_${kind}_${randomBytes(32).toString('base64url')}`;

export const mcpUrl = () => `${config.mcpPublicOrigin}/mcp`;

export const mcpChallenge = (invalidToken: boolean) =>
  `Bearer ${invalidToken ? 'error="invalid_token", ' : ''}resource_metadata="${config.mcpPublicOrigin}/.well-known/oauth-protected-resource/mcp"`;
