import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createPaymentLink: vi.fn(),
  withRateLimit: vi.fn(() => (handler: unknown) => handler),
  withVerifiedAccount: vi.fn((handler: unknown) => handler),
}));

vi.mock("stripe", () => ({
  default: vi.fn().mockImplementation(() => ({
    paymentLinks: {
      create: mocks.createPaymentLink,
    },
  })),
}));

vi.mock("../../server/api/lib/rateLimiter.js", () => ({
  withRateLimit: mocks.withRateLimit,
}));

vi.mock("../../server/api/lib/withAuth.js", () => ({
  withVerifiedAccount: mocks.withVerifiedAccount,
}));

import Stripe from "stripe";
import handler from "../../server/api/create-payment-link.js";

const makeResponse = () => ({
  statusCode: 200,
  headers: {} as Record<string, string | string[]>,
  body: undefined as unknown,
  setHeader(name: string, value: string | string[]) {
    this.headers[name] = value;
    return this;
  },
  status(code: number) {
    this.statusCode = code;
    return this;
  },
  json(body: unknown) {
    this.body = body;
    return this;
  },
});

const verifiedRequest = (overrides: Record<string, unknown> = {}) =>
  ({
    method: "POST",
    body: {
      userId: 999,
      email: "attacker@example.test",
    },
    firebaseUser: {
      uid: "firebase-user-7",
      email: "verified@example.test",
      emailVerified: true,
    },
    dbUser: {
      id: 7,
      role: "member",
      membershipStatus: "unverified",
      accountStatus: "active",
    },
    ...overrides,
  }) as never;

describe("create payment link authorization", () => {
  const originalSecret = process.env.STRIPE_SECRET_KEY;
  const originalPrice = process.env.STRIPE_MEMBERSHIP_PRICE_ID;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.STRIPE_SECRET_KEY;
    } else {
      process.env.STRIPE_SECRET_KEY = originalSecret;
    }

    if (originalPrice === undefined) {
      delete process.env.STRIPE_MEMBERSHIP_PRICE_ID;
    } else {
      process.env.STRIPE_MEMBERSHIP_PRICE_ID = originalPrice;
    }
  });

  beforeEach(() => {
    mocks.createPaymentLink.mockReset();
    vi.mocked(Stripe).mockClear();
    process.env.STRIPE_SECRET_KEY = "stripe-secret-fixture";
    process.env.STRIPE_MEMBERSHIP_PRICE_ID = "price_mock123";
    mocks.createPaymentLink.mockResolvedValue({
      url: "https://checkout.stripe.test/link",
    });
  });

  it("applies verified-account authentication and a dedicated rate limit", () => {
    expect(mocks.withVerifiedAccount).toHaveBeenCalled();
    expect(mocks.withRateLimit).toHaveBeenCalledWith("create_payment_link");
  });

  it("rejects unsupported methods", async () => {
    const req = verifiedRequest({ method: "GET" });
    const res = makeResponse();

    await handler(req, res as never);

    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toEqual(["POST"]);
    expect(Stripe).not.toHaveBeenCalled();
  });

  it("rejects missing trusted account identity", async () => {
    const req = verifiedRequest({
      firebaseUser: undefined,
      dbUser: undefined,
    });
    const res = makeResponse();

    await handler(req, res as never);

    expect(res.statusCode).toBe(401);
    expect(Stripe).not.toHaveBeenCalled();
  });

  it("rejects unverified identities before creating a Stripe client", async () => {
    const req = verifiedRequest({
      firebaseUser: {
        uid: "firebase-user-7",
        email: "unverified@example.test",
        emailVerified: false,
      },
    });
    const res = makeResponse();

    await handler(req, res as never);

    expect(res.statusCode).toBe(403);
    expect(Stripe).not.toHaveBeenCalled();
  });

  it.each([
    ["missing secret", undefined, "price_mock123"],
    ["missing price", "stripe-secret-fixture", undefined],
    ["invalid price", "stripe-secret-fixture", "prod_wrong-type"],
  ])(
    "fails closed when Stripe configuration is %s",
    async (_, secret, price) => {
      if (secret === undefined) {
        delete process.env.STRIPE_SECRET_KEY;
      } else {
        process.env.STRIPE_SECRET_KEY = secret;
      }

      if (price === undefined) {
        delete process.env.STRIPE_MEMBERSHIP_PRICE_ID;
      } else {
        process.env.STRIPE_MEMBERSHIP_PRICE_ID = price;
      }

      const res = makeResponse();

      await handler(verifiedRequest(), res as never);

      expect(res.statusCode).toBe(503);
      expect(res.body).toEqual({
        error: "Payment service is not configured.",
      });
      expect(Stripe).not.toHaveBeenCalled();
      expect(mocks.createPaymentLink).not.toHaveBeenCalled();
    },
  );

  it("uses the database user id and verified Firebase email, ignoring request identity", async () => {
    const res = makeResponse();

    await handler(verifiedRequest(), res as never);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ url: "https://checkout.stripe.test/link" });
    expect(Stripe).toHaveBeenCalledWith("stripe-secret-fixture", {
      apiVersion: "2024-11-20.acacia",
    });
    expect(mocks.createPaymentLink).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [{ price: "price_mock123", quantity: 1 }],
        metadata: {
          userId: "7",
          email: "verified@example.test",
        },
        payment_intent_data: {
          metadata: {
            userId: "7",
            email: "verified@example.test",
          },
        },
      }),
    );
    expect(
      mocks.createPaymentLink.mock.calls[0][0].after_completion.redirect.url,
    ).toContain("userId=7");
    expect(
      mocks.createPaymentLink.mock.calls[0][0].after_completion.redirect.url,
    ).not.toContain("999");
    expect(
      mocks.createPaymentLink.mock.calls[0][0].metadata.email,
    ).not.toContain("attacker");
  });

  it("does not disclose Stripe errors to clients", async () => {
    mocks.createPaymentLink.mockRejectedValueOnce(
      new Error("private Stripe test failure"),
    );
    const res = makeResponse();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    await handler(verifiedRequest(), res as never);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: "Failed to create payment link",
      message: "Unable to create a checkout link right now. Please try again.",
    });
    expect(JSON.stringify(res.body)).not.toContain(
      "private Stripe test failure",
    );
    consoleError.mockRestore();
  });
});
