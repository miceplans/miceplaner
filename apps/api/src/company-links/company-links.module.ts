import { Module } from '@nestjs/common';
import { DbModule } from '../db.module';
import { CompanyLinksController } from './company-links.controller';
import { CompanyLinksService } from './company-links.service';

@Module({ imports: [DbModule], controllers: [CompanyLinksController], providers: [CompanyLinksService] })
export class CompanyLinksModule {}
