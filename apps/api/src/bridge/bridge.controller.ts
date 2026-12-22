import { ConflictException, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiExcludeController, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ServerResponse } from 'node:http';
import {
  bridgeCommand, bridgeDevicesDto, pingResult, registerBridgeDeviceBody,
  type BridgeDevicesDto, type RegisterBridgeDeviceBody, type RegisteredBridgeDeviceDto,
} from '@miceplans/contracts';
import { claimBridgeJob, finishBridgeJob, listBridgeDevices, registerBridgeDevice, revokeBridgeDevice, withContext, type Pool } from '@miceplans/db';
import { Auth, requireInternal, type AuthUser } from '../common/auth';
import { Returns } from '../common/openapi';
import { ZodBody } from '../common/zod';
import { DeviceAuth, newSecret, sha256 } from '../oauth/mcp-token';
import { DB_POOL } from '../tokens';

/** 내 데스크톱 기기 (명세 F-11 데스크톱 브리지). 데스크톱 앱이 로그인 뒤 등록하고, 연결 화면에서 보고 끊는다. */
@ApiTags('bridge')
@Controller('bridge/devices')
export class BridgeDevicesController {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  @Get()
  @ApiOperation({ summary: '내 데스크톱 기기 목록 (브리지)' })
  @Returns('BridgeDevicesDto')
  async list(@Auth() user: AuthUser): Promise<BridgeDevicesDto> {
    requireInternal(user);
    const rows = await withContext(this.pool, user, listBridgeDevices);
    return bridgeDevicesDto.parse({ devices: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), lastSeen: r.lastSeen?.toISOString() ?? null })) });
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '이 데스크톱 앱을 내 기기로 등록 (기기 토큰은 응답으로 한 번만 준다, 감사 로그)', operationId: 'registerBridgeDevice' })
  @Returns('RegisteredBridgeDeviceDto')
  async register(@Auth() user: AuthUser, @ZodBody(registerBridgeDeviceBody) body: RegisterBridgeDeviceBody): Promise<RegisteredBridgeDeviceDto> {
    requireInternal(user);
    const token = newSecret('device');
    const id = await withContext(this.pool, user, (db) => registerBridgeDevice(db, user.userId, body.name, sha256(token)));
    return { id, token };
  }

  @Delete(':id')
  @ApiOperation({ summary: '내 데스크톱 기기 끊기 (즉시 적용, 감사 로그)' })
  async remove(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    requireInternal(user);
    if (!(await withContext(this.pool, user, (db) => revokeBridgeDevice(db, user.userId, id)))) throw new NotFoundException('[404] 기기를 찾을 수 없습니다.');
    return { ok: true };
  }
}

type DeviceUser = AuthUser & { bridgeDeviceId: string };

/**
 * 데스크톱 앱이 기기 토큰으로 명령을 가져가고 결과를 보낸다. 상시 연결 없이 짧은 요청만 받는다(앱이 15초마다 확인).
 * 앱 전용이라 OpenAPI에서 뺀다.
 */
@ApiExcludeController()
@DeviceAuth()
@Controller('v1/commands')
export class BridgeCommandsController {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  @Get('next')
  @Header('Cache-Control', 'no-store')
  async next(@Auth() user: DeviceUser, @Res({ passthrough: true }) res: ServerResponse) {
    const job = await withContext(this.pool, user, (db) => claimBridgeJob(db, user.bridgeDeviceId));
    if (!job) {
      res.statusCode = 204;
      return;
    }
    return bridgeCommand.parse(job);
  }

  @Post(':id/result')
  @HttpCode(204)
  async result(@Auth() user: DeviceUser, @Param('id', ParseUUIDPipe) id: string, @ZodBody(pingResult, { document: false }) body: unknown) {
    if (!(await withContext(this.pool, user, (db) => finishBridgeJob(db, user.bridgeDeviceId, id, body)))) throw new ConflictException('[409] 이미 끝났거나 만료된 작업입니다.');
  }
}
