import { Module } from '@nestjs/common';
import { DbModule } from '../db.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { GeneralTasksController } from './general-tasks.controller';
import { GeneralTasksService } from './general-tasks.service';

@Module({ imports: [DbModule, RealtimeModule], controllers: [GeneralTasksController], providers: [GeneralTasksService] })
export class GeneralTasksModule {}
