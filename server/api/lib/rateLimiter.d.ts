export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number;
  retryAfter?: number;
}

export function checkRateLimit(ip: string, action: string): RateLimitResult;
