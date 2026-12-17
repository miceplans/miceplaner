import { Module } from '@nestjs/common';
import { DbModule } from '../db.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LeaveController } from './leave.controller';
import { LeaveService } from './leave.service';

@Module({ imports: [DbModule, RealtimeModule], controllers: [LeaveController], providers: [LeaveService] })
export class LeaveModule {}
