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

  const baseColumns = [
    "id",
    "firebase_uid",
    "email",
    "username",
    "verified",
    "first_name",
    "last_name",
    "role",
    "membership_status",
    "account_status",
    "avatar",
    "date_created",
    "last_login",
    "deleted_at",
  ].map((name) => ({ name }));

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
    executeQuery.mockResolvedValueOnce(baseColumns).mockResolvedValueOnce([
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
    expect(executeQuery).toHaveBeenCalledTimes(2);
    expect(executeQuery.mock.calls[1][0]).toContain(
      "SELECT id, firebase_uid, email, username",
    );
    expect(executeQuery.mock.calls[1][0]).not.toContain("bio");
  });

  it("allows an administrator to change a role through the account route", async () => {
    executeQuery
      .mockResolvedValueOnce(baseColumns)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(baseColumns)
      .mockResolvedValueOnce([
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
    expect(executeQuery.mock.calls[1][0]).toMatch(
      /^UPDATE users SET role = \?/,
    );
  });

  it("rejects profile fields absent from the database schema without writing", async () => {
    executeQuery.mockResolvedValueOnce(baseColumns);
    const req = {
      method: "PATCH",
      query: { id: "1" },
      body: { bio: "Synthetic profile" },
      dbUser: { id: 1, role: "member" },
    };
    const res = makeResponse();

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(409);
    expect(executeQuery).toHaveBeenCalledOnce();
    expect(String(executeQuery.mock.calls[0][0])).toContain(
      "PRAGMA table_info",
    );
  });
});
