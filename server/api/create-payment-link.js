import Stripe from "stripe";
import { withVerifiedAccount } from "./lib/withAuth.js";
import { withRateLimit } from "./lib/rateLimiter.js";

async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const firebaseUser = req.firebaseUser;
  const databaseUserId = Number(req.dbUser?.id);
  const email =
    typeof firebaseUser?.email === "string" ? firebaseUser.email.trim() : "";

  if (
    typeof firebaseUser?.uid !== "string" ||
    !firebaseUser.uid.trim() ||
    !Number.isSafeInteger(databaseUserId) ||
    databaseUserId <= 0
  ) {
    return res.status(401).json({ error: "Authenticated account required" });
  }

  if (!firebaseUser.emailVerified) {
    return res.status(403).json({ error: "Verified account required" });
  }

  if (!email) {
    return res.status(400).json({
      error: "Verified account email required",
    });
  }

  const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
  const membershipPriceId = process.env.STRIPE_MEMBERSHIP_PRICE_ID?.trim();

  if (
    !stripeSecretKey ||
    !membershipPriceId ||
    !/^price_[A-Za-z0-9]+$/.test(membershipPriceId)
  ) {
    return res.status(503).json({
      error: "Payment service is not configured.",
    });
  }

  const normalizedUserId = String(databaseUserId);

  try {
    const stripe = new Stripe(stripeSecretKey, {
      apiVersion: "2024-11-20.acacia",
    });

    const redirectUrl =
      "https://www.wichwayz.com/payment-success?userId=" +
      encodeURIComponent(normalizedUserId);

    const paymentLink = await stripe.paymentLinks.create({
      line_items: [
        {
          price: membershipPriceId,
          quantity: 1,
        },
      ],
      after_completion: {
        type: "redirect",
        redirect: {
          url: redirectUrl,
        },
      },
      metadata: {
        userId: normalizedUserId,
        email,
      },
      payment_intent_data: {
        metadata: {
          userId: normalizedUserId,
          email,
        },
      },
    });

    return res.status(200).json({ url: paymentLink.url });
  } catch (error) {
    const message =
      error && typeof error === "object" && "message" in error
        ? error.message
        : "Unknown error";
    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : "unknown";

    console.error("Error creating payment link:", { code, message });

    return res.status(500).json({
      error: "Failed to create payment link",
      message: "Unable to create a checkout link right now. Please try again.",
    });
  }
}

export default withRateLimit("create_payment_link")(
  withVerifiedAccount(handler),
);
