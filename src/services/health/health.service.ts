import { HealthResponseDTO } from '../../dto/health.dto';
import { checkDatabaseConnection } from '../../config/db';
import { env } from '../../config/env';
import { LLMService } from '../../llm/llm.service';

export class HealthService {
  private readonly llmService = new LLMService();

  async getHealthStatus(): Promise<HealthResponseDTO> {
    const databaseUp = await checkDatabaseConnection();
    const llmUp = await this.llmService.checkHealth();

    return {
      status: databaseUp ? 'ok' : 'error',
      service: 'smart-maritime-document-extractor',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      dependencies: {
        database: { status: databaseUp ? 'up' : 'down' },
        llm: { status: llmUp ? 'up' : 'down', provider: env.LLM_PROVIDER },
        queue: { status: databaseUp ? 'up' : 'down' },
      },
    };
  }
}
