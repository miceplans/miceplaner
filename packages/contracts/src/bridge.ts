import { z } from 'zod';
import { isoDateTime, uuid } from './common';

/**
 * 데스크톱 브리지 계약 (명세 F-11). 외부 에이전트가 직원 본인의 데스크톱 앱에 명령을 맡기고 결과를 읽는다.
 * 기기는 데스크톱 앱에서 로그인하면 등록되고, 명령은 허용 목록(BRIDGE_COMMANDS)만 받는다.
 */

export const BRIDGE_COMMANDS = ['ping'] as const;

/** 앱에 보이는 기기 이름(예: 'macOS 데스크톱'). */
export const registerBridgeDeviceBody = z.object({ name: z.string().trim().min(1).max(100) });
export type RegisterBridgeDeviceBody = z.infer<typeof registerBridgeDeviceBody>;

/** 등록 응답. token은 이때 한 번만 주며 앱은 바로 OS 키체인에 넣는다. */
export const registeredBridgeDeviceDto = z.object({ id: uuid, token: z.string() });
export type RegisteredBridgeDeviceDto = z.infer<typeof registeredBridgeDeviceDto>;

export const bridgeDeviceDto = z.object({ id: uuid, name: z.string(), createdAt: isoDateTime, lastSeen: isoDateTime.nullable() });
export type BridgeDeviceDto = z.infer<typeof bridgeDeviceDto>;
export const bridgeDevicesDto = z.object({ devices: z.array(bridgeDeviceDto) });
export type BridgeDevicesDto = z.infer<typeof bridgeDevicesDto>;

/** 앱이 가져가는 명령과 ping 결과. */
export const bridgeCommand = z.strictObject({ id: uuid, command: z.enum(BRIDGE_COMMANDS) });
export const pingResult = z.strictObject({
  app_version: z.string().regex(/^\d+\.\d+\.\d+([+-][\w.-]+)?$/).max(64),
  os: z.enum(['macos', 'windows', 'linux']),
});
export type PingResult = z.infer<typeof pingResult>;

export const bridgeJob = z.object({ jobId: uuid, state: z.enum(['queued', 'running', 'completed', 'expired']), result: pingResult.nullable() });

// ── 외부 에이전트(MCP) 전용 도구. 웹 AI의 AGENT_TOOLS에는 넣지 않는다. ────────

const deviceId = uuid.describe('list_devices로 얻은 기기 id');

export const BRIDGE_TOOLS = {
  list_devices: {
    description: '내 데스크톱 앱(기기) 목록과 연결 상태를 조회한다. online은 최근 45초 안에 앱이 서버에 접속했는지다.',
    input: z.object({}),
    readOnly: true,
  },
  ping_device: {
    description: '내 기기에 앱 버전·OS 확인을 맡긴다. 바로 끝나지 않으므로 돌려받은 jobId로 get_device_status를 불러 결과를 읽는다. 재시도할 때는 같은 commandId(UUID)를 넘긴다.',
    input: z.object({ deviceId, commandId: uuid.optional().describe('재시도해도 한 번만 실행되게 하는 명령 id') }),
    readOnly: false,
  },
  get_device_status: {
    description: '내 기기의 연결 상태·마지막 앱 정보와, jobId를 주면 그 작업의 상태(queued·running·completed·expired)와 결과를 읽는다.',
    input: z.object({ deviceId, jobId: uuid.optional() }),
    readOnly: true,
  },
} as const;

export type BridgeToolName = keyof typeof BRIDGE_TOOLS;
export const isBridgeToolName = (name: string): name is BridgeToolName => Object.hasOwn(BRIDGE_TOOLS, name);

export const bridgeDeviceStatusDto = z.object({
  deviceId: uuid, name: z.string(), online: z.boolean(), lastSeen: isoDateTime.nullable(), app: pingResult.nullable(), job: bridgeJob.nullable(),
});
