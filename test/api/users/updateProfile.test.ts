import { beforeEach, describe, expect, it, vi } from "vitest";
import { updateUserProfile } from "../../../src/services/apiClient";

const mockFetch = vi.fn();
global.fetch = mockFetch;

vi.mock("../../../src/services/firebase", () => ({
  auth: {
    currentUser: { getIdToken: vi.fn().mockResolvedValue("mock-token") },
  },
}));

describe("User profile update client allowlist", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends permitted profile fields with authenticated requests", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: 1 }),
    });

    await updateUserProfile(1, {
      first_name: "Jane",
      bio: "Sandwich fan",
      profile_visibility: "private",
    });

    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/users/1");
    expect(options.method).toBe("PATCH");
    expect(options.body).toBe(
      JSON.stringify({
        first_name: "Jane",
        bio: "Sandwich fan",
        profile_visibility: "private",
      }),
    );
    expect(options.headers.get("Authorization")).toBe("Bearer mock-token");
  });

  it("surfaces server rejection for invalid profile updates", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ message: "One or more fields cannot be modified" }),
    });

    await expect(updateUserProfile(1, {})).rejects.toThrow(
      "One or more fields cannot be modified",
    );
  });
});
