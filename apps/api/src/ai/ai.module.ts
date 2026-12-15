import { Module } from '@nestjs/common';
import { createLlmClient } from '@miceplans/ai';
import { config } from '../config';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LLM_CLIENT } from '../tokens';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { ProposalsService } from './proposals.service';

@Module({
  imports: [RealtimeModule, KnowledgeModule],
  controllers: [AiController],
  providers: [
    AiService,
    ProposalsService,
    // 설정이 없으면 null이고 AI 질의는 503이다. 자격 증명은 서버 런타임에서만 읽는다.
    { provide: LLM_CLIENT, useFactory: () => (config.llm ? createLlmClient(config.llm) : null) },
  ],
  // 외부 에이전트용 MCP(McpModule)가 같은 도구 구현을 쓴다.
  exports: [AiService],
})
export class AiModule {}
