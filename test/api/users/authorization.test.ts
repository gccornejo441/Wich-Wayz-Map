import { beforeEach, describe, expect, it, vi } from "vitest";

const { executeQuery } = vi.hoisted(() => ({ executeQuery: vi.fn() }));

vi.mock("../../../server/api/lib/withAuth.js", () => ({
  withDbUser: (handler: unknown) => handler,
}));
vi.mock("../../../server/api/lib/db.js", () => ({ executeQuery }));

import handler from "../../../server/api/users/[id].js";

const makeResponse = () => {
  const response = {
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
    end() {
      return this;
    },
  };
  return response;
};

describe("account route authorization", () => {
  beforeEach(() => executeQuery.mockReset());

  it("rejects access to another account before any database operation", async () => {
    const req = {
      method: "PATCH",
      query: { id: "2" },
      body: { first_name: "Changed" },
      dbUser: { id: 1, role: "member" },
    };
    const res = makeResponse();

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(403);
    expect(executeQuery).not.toHaveBeenCalled();
  });

  it.each([
    { role: "admin" },
    { membership_status: "member" },
    { membershipStatus: "member" },
    { accountStatus: "active" },
  ])(
    "rejects protected account field updates without a write: %o",
    async (body) => {
      const req = {
        method: "PATCH",
        query: { id: "1" },
        body,
        dbUser: { id: 1, role: "member" },
      };
      const res = makeResponse();

      await handler(req as never, res as never);

      expect(res.statusCode).toBe(403);
      expect(executeQuery).not.toHaveBeenCalled();
    },
  );

  it("returns only the explicit safe account fields to its owner", async () => {
    executeQuery.mockResolvedValueOnce([
      {
        id: 1,
        firebase_uid: "uid-1",
        email: "user@example.test",
        username: "sample",
        role: "member",
        membership_status: "unverified",
        account_status: "active",
        hashed_password: "must-not-leak",
        reset_token: "must-not-leak",
      },
    ]);
    const req = {
      method: "GET",
      query: { id: "1" },
      dbUser: { id: 1, role: "member" },
    };
    const res = makeResponse();

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ id: 1, email: "user@example.test" });
    expect(res.body).not.toHaveProperty("hashed_password");
    expect(res.body).not.toHaveProperty("reset_token");
    expect(executeQuery).toHaveBeenCalledOnce();
    expect(executeQuery.mock.calls[0][0]).toContain(
      "SELECT id, firebase_uid, email, username",
    );
  });

  it("allows an administrator to change a role through the account route", async () => {
    executeQuery.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: 1,
        firebase_uid: "uid-1",
        email: "user@example.test",
        username: "sample",
        role: "editor",
        membership_status: "unverified",
        account_status: "active",
      },
    ]);
    const req = {
      method: "PATCH",
      query: { id: "1" },
      body: { role: "editor" },
      dbUser: { id: 99, role: "admin" },
    };
    const res = makeResponse();

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ id: 1, role: "editor" });
    expect(executeQuery.mock.calls[0][0]).toMatch(
      /^UPDATE users SET role = \?/,
    );
  });
});
