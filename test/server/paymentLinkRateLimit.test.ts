import { afterEach, describe, expect, it } from "vitest";
import { checkRateLimit } from "../../server/api/lib/rateLimiter.js";

describe("payment link rate limit", () => {
  const envName = "RATE_LIMIT_CREATE_PAYMENT_LINK_PER_HOUR";
  const originalLimit = process.env[envName];

  afterEach(() => {
    if (originalLimit === undefined) {
      delete process.env[envName];
    } else {
      process.env[envName] = originalLimit;
    }
  });

  it("allows three requests per IP per hour and rejects the fourth", () => {
    delete process.env[envName];
    const ip = "payment-link-rate-test-" + Date.now() + "-" + Math.random();

    const requests = [
      checkRateLimit(ip, "create_payment_link"),
      checkRateLimit(ip, "create_payment_link"),
      checkRateLimit(ip, "create_payment_link"),
      checkRateLimit(ip, "create_payment_link"),
    ];

    expect(requests.slice(0, 3).every((result) => result.allowed)).toBe(true);
    expect(requests.slice(0, 3).map((result) => result.limit)).toEqual([
      3, 3, 3,
    ]);
    expect(requests[3]).toMatchObject({
      allowed: false,
      limit: 3,
      remaining: 0,
    });
    expect(requests[3].retryAfter ?? 0).toBeGreaterThan(0);
  });
});
