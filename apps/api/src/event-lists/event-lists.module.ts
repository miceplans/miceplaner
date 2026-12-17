import { Module } from '@nestjs/common';
import { DbModule } from '../db.module';
import { EventListsController, ProductsController } from './event-lists.controller';
import { EventListsService } from './event-lists.service';

@Module({ imports: [DbModule], controllers: [EventListsController, ProductsController], providers: [EventListsService] })
export class EventListsModule {}
