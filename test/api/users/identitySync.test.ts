import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getTursoClient: vi.fn(),
  getUsersTableCapabilities: vi.fn(),
}));

vi.mock("../../../server/api/lib/withAuth.js", () => ({
  withAuth:
    (handler: (req: unknown, res: unknown) => unknown) =>
    (req: { firebaseUser?: unknown }, res: unknown) => {
      req.firebaseUser = {
        uid: "new-uid",
        email: "account@example.test",
        emailVerified: true,
        signInProvider: "password",
      };
      return handler(req, res);
    },
}));
vi.mock("../../../server/api/lib/turso.js", () => ({
  getTursoClient: mocks.getTursoClient,
}));
vi.mock("../../../server/api/lib/usersTable.js", () => ({
  getUsersTableCapabilities: mocks.getUsersTableCapabilities,
}));

import handler from "../../../server/api/users/me.js";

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

describe("account identity synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTursoClient.mockResolvedValue({ execute: mocks.execute });
    mocks.getUsersTableCapabilities.mockResolvedValue({
      hasDeletedAt: true,
      hasAuthProvider: true,
      hashedPasswordRequired: false,
    });
  });

  it("does not reassign an existing email account to a different Firebase identity", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
      rows: [{ firebase_uid: "original-uid", account_status: "active" }],
    });
    const res = makeResponse();

    await handler({ method: "GET" } as never, res as never);

    expect(res.statusCode).toBe(409);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(
      mocks.execute.mock.calls.some(([query]) =>
        String(typeof query === "string" ? query : query.sql).startsWith(
          "UPDATE",
        ),
      ),
    ).toBe(false);
  });
});
