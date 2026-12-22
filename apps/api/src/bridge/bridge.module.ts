import { Module } from '@nestjs/common';
import { BridgeCommandsController, BridgeDevicesController } from './bridge.controller';

@Module({ controllers: [BridgeDevicesController, BridgeCommandsController] })
export class BridgeModule {}
