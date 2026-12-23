import Stripe from "stripe";
import { getTursoClient } from "./lib/turso.js";

const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
const expectedPriceCents = Number.parseInt(
  process.env.STRIPE_MEMBERSHIP_PRICE_CENTS || "500",
  10,
);
const validatePaymentAmount = process.env.VALIDATE_PAYMENT_AMOUNT !== "false";

export const config = {
  api: {
    bodyParser: false,
  },
  runtime: "nodejs",
};

const readRawBody = async (req) => {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (req.rawBody instanceof Uint8Array) return Buffer.from(req.rawBody);
  if (typeof req.rawBody === "string") return Buffer.from(req.rawBody);

  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
};

const isValidAmount = (amount) => {
  if (!validatePaymentAmount) return true;
  if (!Number.isFinite(amount) || !Number.isFinite(expectedPriceCents)) {
    return false;
  }
  return (
    amount >= expectedPriceCents * 0.9 && amount <= expectedPriceCents * 1.1
  );
};

const getPaymentDetails = (event) => {
  if (event.type === "payment_intent.succeeded") {
    const paymentIntent = event.data?.object;
    if (
      paymentIntent?.status !== "succeeded" ||
      !paymentIntent?.id ||
      !paymentIntent?.metadata?.userId ||
      !isValidAmount(paymentIntent.amount)
    ) {
      return null;
    }

    return {
      paymentIntentId: paymentIntent.id,
      userId: String(paymentIntent.metadata.userId),
    };
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data?.object;
    const paymentIntentId =
      typeof session?.payment_intent === "string"
        ? session.payment_intent
        : session?.payment_intent?.id;
    if (
      session?.payment_status !== "paid" ||
      !paymentIntentId ||
      !session?.metadata?.userId ||
      !isValidAmount(session.amount_total)
    ) {
      return null;
    }

    return {
      paymentIntentId,
      userId: String(session.metadata.userId),
    };
  }

  return undefined;
};

const processPaymentEventOnce = async (event, payment) => {
  const transaction = await getTursoClient().transaction("write");
  let completed = false;

  try {
    const inserted = await transaction.execute({
      sql: `INSERT OR IGNORE INTO stripe_webhook_events
        (event_id, payment_intent_id, event_type)
        VALUES (?, ?, ?)`,
      args: [event.id, payment.paymentIntentId, event.type],
    });

    if (inserted.rowsAffected === 0) {
      await transaction.commit();
      completed = true;
      return { duplicate: true };
    }

    const updated = await transaction.execute({
      sql: `UPDATE users
        SET membership_status = 'member', date_modified = CURRENT_TIMESTAMP
        WHERE id = ?`,
      args: [payment.userId],
    });

    if (updated.rowsAffected !== 1) {
      await transaction.rollback();
      completed = true;
      return { missingUser: true };
    }

    await transaction.commit();
    completed = true;
    return { duplicate: false };
  } catch (error) {
    if (!completed) {
      try {
        await transaction.rollback();
      } catch {
        completed = true;
      }
    }
    throw error;
  } finally {
    try {
      transaction.close();
    } catch {
      completed = true;
    }
  }
};

const processPaymentEventWithRetry = async (event, payment) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await processPaymentEventOnce(event, payment);
    } catch (error) {
      const code = String(error?.code || "");
      const retryable = /SQLITE_(BUSY|LOCKED)|TRANSACTION_BUSY/.test(code);
      if (!retryable || attempt >= 7) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(500, 25 * 2 ** attempt)),
      );
    }
  }
};

let paymentProcessingQueue = Promise.resolve();

const processPaymentEvent = (event, payment) => {
  const processing = paymentProcessingQueue.then(() =>
    processPaymentEventWithRetry(event, payment),
  );
  paymentProcessingQueue = processing.then(
    () => undefined,
    () => undefined,
  );
  return processing;
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).send("Method Not Allowed");
  }

  if (!endpointSecret) {
    return res.status(503).send("Webhook processing is unavailable.");
  }

  const signature = req.headers?.["stripe-signature"];
  if (!signature) {
    return res.status(400).send("Invalid webhook signature.");
  }

  let event;
  try {
    const rawBody = await readRawBody(req);
    event = Stripe.webhooks.constructEvent(rawBody, signature, endpointSecret);
  } catch {
    return res.status(400).send("Invalid webhook signature.");
  }

  const payment = getPaymentDetails(event);
  if (payment === undefined) {
    return res.status(200).json({ received: true, unhandled: true });
  }
  if (!payment) {
    return res.status(400).send("Invalid payment event.");
  }

  try {
    const result = await processPaymentEvent(event, payment);
    if (result.missingUser) {
      return res.status(400).send("Invalid payment event.");
    }
    return res
      .status(200)
      .json({ received: true, duplicate: result.duplicate });
  } catch {
    return res.status(500).send("Webhook processing failed.");
  }
}
