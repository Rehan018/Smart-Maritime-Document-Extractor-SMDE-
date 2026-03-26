export interface HealthDependencyStatus {
  status: 'unknown' | 'up' | 'down';
  provider?: string;
  error?: string;
}

export interface HealthResponseDTO {
  status: 'ok' | 'error';
  service: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  dependencies: {
    database: HealthDependencyStatus;
    llm: HealthDependencyStatus;
    queue: HealthDependencyStatus;
  };
}
