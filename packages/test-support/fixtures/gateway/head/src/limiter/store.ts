import type { RateLimitPolicy } from "./policy.ts";

export class RedisStore {
  private counts = new Map<string, number>();

  consumeToken(key: string, policy: RateLimitPolicy): boolean {
    const current = this.counts.get(key) ?? 0;
    const next = current + 1;
    this.counts.set(key, next);
    return next <= policy.maxRequests + policy.burst;
  }

  reset(key: string): void {
    this.counts.delete(key);
  }

  size(): number {
    return this.counts.size;
  }
}
