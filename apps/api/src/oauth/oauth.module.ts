import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { McpConnectionsController, OauthController } from './oauth.controller';
import { OauthService } from './oauth.service';

@Module({ imports: [AuthModule], controllers: [OauthController, McpConnectionsController], providers: [OauthService] })
export class OauthModule {}
