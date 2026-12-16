import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';

@Module({
  imports: [AiModule],
  controllers: [McpController],
  providers: [McpService],
})
export class McpModule {}
