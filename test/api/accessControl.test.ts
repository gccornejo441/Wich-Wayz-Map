import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyFirebaseToken: vi.fn(),
  getTursoClient: vi.fn(),
  getUsersTableCapabilities: vi.fn(),
  execute: vi.fn(),
}));

vi.mock("../../server/api/lib/firebaseAdmin.js", () => ({
  verifyFirebaseToken: mocks.verifyFirebaseToken,
}));
vi.mock("../../server/api/lib/turso.js", () => ({
  getTursoClient: mocks.getTursoClient,
}));
vi.mock("../../server/api/lib/usersTable.js", () => ({
  getUsersTableCapabilities: mocks.getUsersTableCapabilities,
}));

import {
  withDbUser,
  withVerifiedAccount,
} from "../../server/api/lib/withAuth.js";

const makeResponse = () => ({
  statusCode: 200,
  body: undefined as unknown,
  status(code: number) {
    this.statusCode = code;
    return this;
  },
  json(body: unknown) {
    this.body = body;
    return this;
  },
});

describe("verified account access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTursoClient.mockResolvedValue({ execute: mocks.execute });
    mocks.getUsersTableCapabilities.mockResolvedValue({ hasDeletedAt: false });
    mocks.execute.mockResolvedValue({
      rows: [
        {
          id: 4,
          role: "member",
          account_status: "active",
          membership_status: "unverified",
          verified: 0,
        },
      ],
    });
  });

  it("rejects missing authentication before account-scoped handlers run", async () => {
    const accountHandler = vi.fn((_req, res) =>
      res.status(200).json({ ok: true }),
    );
    const res = makeResponse();

    await withDbUser(accountHandler as never)(
      { headers: {} } as never,
      res as never,
    );

    expect(res.statusCode).toBe(401);
    expect(accountHandler).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("rejects an unverified identity before the protected handler can write", async () => {
    mocks.verifyFirebaseToken.mockResolvedValue({
      uid: "uid-4",
      email: "user@example.test",
      email_verified: false,
    });
    const protectedWrite = vi.fn((_req, res) =>
      res.status(200).json({ ok: true }),
    );
    const res = makeResponse();

    await withVerifiedAccount(protectedWrite as never)(
      { headers: { authorization: "Bearer test-token" } } as never,
      res as never,
    );

    expect(res.statusCode).toBe(403);
    expect(protectedWrite).not.toHaveBeenCalled();
  });

  it("allows verified registered users without paid membership", async () => {
    mocks.verifyFirebaseToken.mockResolvedValue({
      uid: "uid-4",
      email: "user@example.test",
      email_verified: true,
    });
    const protectedWrite = vi.fn((_req, res) =>
      res.status(200).json({ ok: true }),
    );
    const res = makeResponse();

    await withVerifiedAccount(protectedWrite as never)(
      { headers: { authorization: "Bearer test-token" } } as never,
      res as never,
    );

    expect(res.statusCode).toBe(200);
    expect(protectedWrite).toHaveBeenCalledOnce();
  });
});
