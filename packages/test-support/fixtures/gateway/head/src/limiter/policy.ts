export interface RateLimitPolicy {
  windowMs: number;
  maxRequests: number;
  burst: number;
}

export const defaultPolicy: RateLimitPolicy = {
  windowMs: 60_000,
  maxRequests: 100,
  burst: 20,
};

export function isAllowed(count: number, policy: RateLimitPolicy): boolean {
  return count <= policy.maxRequests + policy.burst;
}
