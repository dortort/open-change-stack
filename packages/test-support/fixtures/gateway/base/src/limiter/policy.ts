export interface RateLimitPolicy {
  windowMs: number;
  maxRequests: number;
}

export const defaultPolicy: RateLimitPolicy = {
  windowMs: 60_000,
  maxRequests: 100,
};

export function isAllowed(count: number, policy: RateLimitPolicy): boolean {
  return count <= policy.maxRequests;
}
