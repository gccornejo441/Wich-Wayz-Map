import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../../server/api/lib/withAuth.js", () => ({
  withDbUser: (handler: unknown) => handler,
}));
vi.mock("../../server/api/lib/db.js", () => ({
  db: { transaction: mocks.transaction },
}));

import handler from "../../server/api/delete-account.js";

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

describe("account deletion ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.execute.mockImplementation(async ({ sql }: { sql: string }) => {
      if (sql.includes("SELECT id FROM users")) return { rows: [{ id: 4 }] };
      if (sql.includes("SELECT id FROM shops")) return { rows: [] };
      return { rows: [], rowsAffected: 0 };
    });
    mocks.transaction.mockResolvedValue({
      execute: mocks.execute,
      commit: mocks.commit,
      rollback: mocks.rollback,
    });
  });

  it("uses the authenticated account id instead of a client-supplied id", async () => {
    const req = {
      method: "POST",
      body: { userId: 999 },
      dbUser: { id: 4 },
    };
    const res = makeResponse();

    await handler(req as never, res as never);

    expect(res.statusCode).toBe(200);
    const userLookup = mocks.execute.mock.calls.find(([query]) =>
      query.sql.includes("SELECT id FROM users"),
    );
    expect(userLookup?.[0].args).toEqual([4]);
    const userUpdate = mocks.execute.mock.calls.find(([query]) =>
      query.sql.includes("UPDATE users"),
    );
    expect(userUpdate?.[0].args.at(-1)).toBe(4);
    expect(mocks.commit).toHaveBeenCalledOnce();
  });
});
