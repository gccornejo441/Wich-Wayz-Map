import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_phase3_test_secret";
  return { getClient: vi.fn() };
});

vi.mock("../../server/api/lib/turso.js", () => ({
  getTursoClient: state.getClient,
}));

const webhookHandler = (await import(String("../../server/api/webhook.js")))
  .default;
const apiHandler = (await import(String("../../api/index.js"))).default;
const netlifyHandler = (await import(String("../../netlify/functions/api.mjs")))
  .handler;

const secret = "whsec_phase3_test_secret";
const migration = readFileSync(
  "scripts/migrations/20261223_create_stripe_webhook_events.sql",
  "utf8",
);

const makeResponse = () => ({
  statusCode: 200,
  headers: {} as Record<string, string | string[]>,
  body: undefined as unknown,
  headersSent: false,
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
    this.headersSent = true;
    return this;
  },
  send(body: unknown) {
    this.body = body;
    this.headersSent = true;
    return this;
  },
});

const makeEvent = (id: string, paymentIntentId = "pi_synthetic_1") => ({
  id,
  type: "payment_intent.succeeded",
  data: {
    object: {
      id: paymentIntentId,
      amount: 500,
      status: "succeeded",
      metadata: { userId: "7" },
    },
  },
});

const signedRequest = (rawBody: Buffer, signature?: string) => ({
  method: "POST",
  headers: {
    "stripe-signature":
      signature ??
      Stripe.webhooks.generateTestHeaderString({
        payload: rawBody.toString("utf8"),
        secret,
      }),
  },
  rawBody,
  on() {
    throw new Error("The preserved raw body should be used");
  },
});

const dispatch = async (request: unknown) => {
  const response = makeResponse();
  await webhookHandler(request as never, response as never);
  return response;
};

const countRows = async (client: ReturnType<typeof createClient>) => {
  const result = await client.execute(
    "SELECT COUNT(*) AS count FROM stripe_webhook_events",
  );
  return Number(result.rows[0].count);
};

describe("Stripe webhook integrity", () => {
  let client: ReturnType<typeof createClient>;
  let databaseDirectory: string;

  afterEach(() => {
    client.close();
    rmSync(databaseDirectory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    databaseDirectory = mkdtempSync(join(tmpdir(), "wich-wayz-webhook-"));
    client = createClient({
      url: pathToFileURL(join(databaseDirectory, "test.db")).href,
    });
    await client.execute(
      "CREATE TABLE users (id INTEGER PRIMARY KEY, membership_status TEXT NOT NULL, date_modified TEXT)",
    );
    await client.execute(
      "INSERT INTO users (id, membership_status) VALUES (7, 'free')",
    );
    await client.execute(migration);
    state.getClient.mockReturnValue(client);
  });

  it("rejects missing and invalid signatures without writes", async () => {
    const rawBody = Buffer.from(JSON.stringify(makeEvent("evt_invalid")));
    const missing = await dispatch({
      method: "POST",
      headers: {},
      rawBody,
      on() {
        throw new Error("The preserved raw body should be used");
      },
    });
    const invalid = await dispatch(signedRequest(rawBody, "t=1,v1=invalid"));

    expect(missing.statusCode).toBe(400);
    expect(invalid.statusCode).toBe(400);
    expect(await countRows(client)).toBe(0);
    const user = await client.execute(
      "SELECT membership_status FROM users WHERE id = 7",
    );
    expect(user.rows[0].membership_status).toBe("free");
  });

  it("processes a valid event once and acknowledges its retry", async () => {
    const rawBody = Buffer.from(JSON.stringify(makeEvent("evt_duplicate")));
    const first = await dispatch(signedRequest(rawBody));
    const retry = await dispatch(signedRequest(rawBody));

    expect(first.statusCode).toBe(200);
    expect(retry.body).toMatchObject({ duplicate: true });
    expect(await countRows(client)).toBe(1);
    const user = await client.execute(
      "SELECT membership_status FROM users WHERE id = 7",
    );
    expect(user.rows[0].membership_status).toBe("member");
  });

  it("prevents concurrent events for one payment from updating twice", async () => {
    const requests = ["evt_concurrent_a", "evt_concurrent_b"].map((id) =>
      signedRequest(Buffer.from(JSON.stringify(makeEvent(id)))),
    );
    const responses = await Promise.all(requests.map(dispatch));

    expect(responses.every((response) => response.statusCode === 200)).toBe(
      true,
    );
    expect(
      responses
        .map((response) => (response.body as { duplicate: boolean }).duplicate)
        .sort(),
    ).toEqual([false, true]);
    expect(await countRows(client)).toBe(1);
  });

  it("rolls back an interrupted transaction and safely processes a retry", async () => {
    await client.execute(`CREATE TRIGGER fail_membership_update
      BEFORE UPDATE ON users
      BEGIN
        SELECT RAISE(ABORT, 'synthetic interruption');
      END`);
    const rawBody = Buffer.from(JSON.stringify(makeEvent("evt_retry")));

    const failed = await dispatch(signedRequest(rawBody));
    expect(failed.statusCode).toBe(500);
    expect(await countRows(client)).toBe(0);
    let user = await client.execute(
      "SELECT membership_status FROM users WHERE id = 7",
    );
    expect(user.rows[0].membership_status).toBe("free");

    await client.execute("DROP TRIGGER fail_membership_update");
    const retry = await dispatch(signedRequest(rawBody));
    expect(retry.statusCode).toBe(200);
    expect(retry.body).toMatchObject({ duplicate: false });
    expect(await countRows(client)).toBe(1);
    user = await client.execute(
      "SELECT membership_status FROM users WHERE id = 7",
    );
    expect(user.rows[0].membership_status).toBe("member");
  });

  it("preserves exact request bytes through Netlify and Vercel adapters", async () => {
    const rawBody = Buffer.from(
      ` \n${JSON.stringify(makeEvent("evt_raw"))}\n `,
    );
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload: rawBody.toString("utf8"),
      secret,
    });
    const netlify = await netlifyHandler({
      path: "/api/webhook",
      httpMethod: "POST",
      headers: {
        "content-type": "application/json",
        "stripe-signature": signature,
      },
      body: rawBody.toString("utf8"),
      isBase64Encoded: false,
    });

    const vercel = makeResponse();
    const chunks = [rawBody.subarray(0, 5), rawBody.subarray(5)];
    await apiHandler(
      {
        method: "POST",
        query: { path: "webhook" },
        headers: { "stripe-signature": signature },
        on(name: string, listener: (chunk?: Buffer) => void) {
          if (name === "data") chunks.forEach((chunk) => listener(chunk));
          if (name === "end") listener();
          return this;
        },
      } as never,
      vercel as never,
    );

    expect(netlify.statusCode).toBe(200);
    expect(vercel.statusCode).toBe(200);
    expect(await countRows(client)).toBe(1);
  });
});
