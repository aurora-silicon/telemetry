export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  TELEMETRY_BUCKET: R2Bucket;
  INSTALLS_DB?: D1Database;
  INSTALL_RATE_LIMIT?: RateLimitBinding;
  CLIENT_RATE_LIMIT?: RateLimitBinding;
  LOCATION_BURST_LIMIT?: RateLimitBinding;
  EXPORT_TOKEN?: string;
  RATE_LIMIT_SALT?: string;
  MAX_BODY_BYTES?: string;
}

export interface IngestRequest {
  type: string;
  data: Record<string, unknown>;
  schema_version?: number;
  source?: string;
}

export interface StoredEvent {
  id: string;
  received_at: string;
  type: string;
  schema_version?: number;
  source?: string;
  data: Record<string, unknown>;
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}
