import { beforeEach, describe, expect, it, vi } from "vitest";

const { authApiRequest } = vi.hoisted(() => ({
  authApiRequest: vi.fn(),
}));

vi.mock("../../src/services/apiClient", () => ({
  authApiRequest,
}));

import { createPaymentLink } from "../../src/services/stripe";

describe("create payment link client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the authenticated API client without sending client identity", async () => {
    authApiRequest.mockResolvedValue({
      url: "https://checkout.stripe.test/link",
    });

    await expect(createPaymentLink()).resolves.toBe(
      "https://checkout.stripe.test/link",
    );

    expect(authApiRequest).toHaveBeenCalledWith("/create-payment-link", {
      method: "POST",
    });
  });

  it("rejects responses without a URL", async () => {
    authApiRequest.mockResolvedValue({});

    await expect(createPaymentLink()).rejects.toThrow(
      "Payment link response did not include a URL.",
    );
  });
});
