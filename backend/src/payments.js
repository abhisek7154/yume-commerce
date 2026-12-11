import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { guard } from "./auth.js";
import { one } from "./db.js";
import { field, requireValue } from "./http.js";
import { checkoutCurrencies, unitAmount } from "../../shared/pricing.mjs";

export function paymentMode(settings) {
  if (settings.demoPayments) return "demo";
  if (/^sk_test_[a-zA-Z0-9]+$/.test(settings.stripeSecretKey || ""))
    return "stripe-test";
  if (
    !settings.razorSecret ||
    !/^(rzp_test_|rzp_live_)[a-zA-Z0-9]+$/.test(settings.razorKey || "")
  )
    return "unavailable";
  return settings.razorKey.startsWith("rzp_live_") ? "live" : "test";
}

export function razorpay(settings) {
  const mode = paymentMode(settings);
  const configured = mode === "test" || mode === "live";
  async function request(path, body) {
    requireValue(
      configured,
      503,
      "Checkout needs valid Razorpay credentials. Your bag has been saved.",
    );
    const authorization = Buffer.from(
      settings.razorKey + ":" + settings.razorSecret,
    ).toString("base64");
    let response;
    try {
      response = await fetch("https://api.razorpay.com/v1/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Basic " + authorization,
          "Content-Type": "application/json",
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      requireValue(false, 502, "Razorpay is unreachable. Please try again.");
    }
    requireValue(
      response.ok,
      502,
      "Razorpay could not process this request. Please try again.",
    );
    return response.json();
  }
  async function stripeRequest(path, body) {
    requireValue(
      mode === "stripe-test",
      503,
      "Stripe test checkout needs a valid server-side test key.",
    );
    let response;
    try {
      response = await fetch("https://api.stripe.com/v1/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + settings.stripeSecretKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      requireValue(false, 502, "Stripe is unreachable. Please try again.");
    }
    requireValue(
      response.ok,
      502,
      "Stripe could not process this request. Please check the test account and try again.",
    );
    return response.json();
  }
  async function createStripeCheckout(
    amount,
    attemptId,
    items,
    userId,
    currency = "INR",
  ) {
    const form = new URLSearchParams();
    form.set("mode", "payment");
    form.set("adaptive_pricing[enabled]", "false");
    form.set(
      "success_url",
      settings.origin.replace(/\/$/, "") +
        "/?checkout=success&session_id={CHECKOUT_SESSION_ID}#/bag",
    );
    form.set(
      "cancel_url",
      settings.origin.replace(/\/$/, "") + "/?checkout=cancel#/bag",
    );
    form.set("client_reference_id", attemptId);
    form.set("metadata[attempt_id]", attemptId);
    form.set("metadata[user_id]", userId);
    items.forEach((item, index) => {
      form.set(
        `line_items[${index}][price_data][currency]`,
        currency.toLowerCase(),
      );
      form.set(
        `line_items[${index}][price_data][unit_amount]`,
        String(item.charge_price ?? item.price),
      );
      form.set(
        `line_items[${index}][price_data][product_data][name]`,
        item.name,
      );
      form.set(`line_items[${index}][quantity]`, String(item.quantity));
    });
    const session = await stripeRequest("checkout/sessions", form.toString());
    requireValue(
      session.id &&
        /^cs_test_[a-zA-Z0-9]+$/.test(session.id) &&
        session.amount_total === amount &&
        session.currency === currency.toLowerCase() &&
        typeof session.url === "string" &&
        session.url.startsWith("https://checkout.stripe.com/"),
      502,
      "Stripe returned an inconsistent test checkout.",
    );
    return session;
  }
  return {
    key: settings.razorKey,
    secret: settings.razorSecret,
    mode,
    create: (amount, receipt, items, userId, currency = "INR") =>
      mode === "stripe-test"
        ? createStripeCheckout(amount, receipt, items, userId, currency)
        : request("orders", { amount, currency: "INR", receipt }),
    payment: (id) => request("payments/" + encodeURIComponent(id)),
    stripeSession: (id) =>
      stripeRequest("checkout/sessions/" + encodeURIComponent(id)),
  };
}
async function completeAttempt(
  tx,
  attempt,
  user,
  payment,
  mode,
  demoMethod = null,
) {
  const previous = await one(
    tx,
    "SELECT id,payment_id FROM orders WHERE attempt_id=$1",
    [attempt.id],
  );
  if (previous) {
    requireValue(
      previous.payment_id === payment,
      409,
      "This checkout is already completed.",
    );
    return previous.id;
  }
  const id = randomUUID();
  await tx.query(
    "INSERT INTO orders(id,user_id,attempt_id,payment_id,amount,payment_mode,demo_method) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [id, user, attempt.id, payment, attempt.amount, mode, demoMethod],
  );
  for (const item of attempt.items) {
    await tx.query(
      "INSERT INTO order_items(order_id,product_id,owner_id,name,image,price,quantity,charge_price) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        id,
        item.id,
        item.owner_id,
        item.name,
        item.image,
        item.price,
        item.quantity,
        item.charge_price ?? item.price,
      ],
    );
    const current = await one(
      tx,
      "SELECT quantity FROM cart WHERE user_id=$1 AND product_id=$2 FOR UPDATE",
      [user, item.id],
    );
    if (current && current.quantity > item.quantity)
      await tx.query(
        "UPDATE cart SET quantity=quantity-$3 WHERE user_id=$1 AND product_id=$2",
        [user, item.id, item.quantity],
      );
    else
      await tx.query("DELETE FROM cart WHERE user_id=$1 AND product_id=$2", [
        user,
        item.id,
      ]);
  }
  return id;
}
export function paymentRoutes(app, db, gateway) {
  app.post("/api/checkout", guard(), async (req, res) => {
    const user = req.user.id;
    const currency = req.body?.currency ?? "INR";
    requireValue(
      checkoutCurrencies(gateway.mode).includes(currency),
      400,
      "This currency is unavailable for checkout.",
    );
    const address = req.body?.delivery;
    requireValue(
      address && typeof address === "object",
      400,
      "Enter a delivery address before checkout.",
    );
    const delivery = {};
    for (const [key, limit] of Object.entries({
      name: 100,
      phone: 30,
      street: 200,
      city: 100,
      region: 100,
      postalCode: 20,
      country: 80,
    }))
      delivery[key] = field(address, key, limit);
    requireValue(
      /^[+\d\s().-]+$/.test(delivery.phone) &&
        /^\d{7,15}$/.test(delivery.phone.replace(/\D/g, "")),
      400,
      "Enter a valid delivery phone number.",
    );
    if (delivery.country.toLowerCase() === "india")
      requireValue(
        /^[1-9]\d{5}$/.test(delivery.postalCode),
        400,
        "Enter a six-digit Indian PIN code.",
      );
    const attempt = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
      const items = (
        await tx.query(
          "SELECT p.id,p.owner_id,p.name,p.image,p.price,c.quantity FROM cart c JOIN products p ON p.id=c.product_id WHERE c.user_id=$1 AND p.active ORDER BY p.id",
          [user],
        )
      ).rows;
      requireValue(items.length, 400, "Add a piece to your bag first.");
      const amount = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
      if (currency !== "INR") {
        for (const item of items)
          item.charge_price = unitAmount(item.price, currency);
      }
      const chargeAmount = items.reduce(
        (sum, i) => sum + (i.charge_price ?? i.price) * i.quantity,
        0,
      );
      requireValue(
        req.body.expectedAmount === undefined ||
          req.body.expectedAmount === chargeAmount,
        409,
        "Your bag total has changed. Review the updated total before paying.",
      );
      requireValue(
        Number.isSafeInteger(amount) && amount <= 100000000,
        400,
        "This bag exceeds the checkout limit of ₹10,00,000.",
      );
      const snapshot = JSON.stringify(items);
      const provider =
        gateway.mode === "demo"
          ? "demo"
          : gateway.mode === "stripe-test"
            ? "stripe-test"
            : "razorpay";
      const existing = await one(
        tx,
        "SELECT a.* FROM checkout_attempts a LEFT JOIN orders o ON o.attempt_id=a.id WHERE a.user_id=$1 AND a.items=$2::jsonb AND o.id IS NULL AND (CASE WHEN left(a.provider_order,11)='demo_order_' THEN 'demo' WHEN left(a.provider_order,8)='cs_test_' THEN 'stripe-test' ELSE 'razorpay' END)=$3 AND a.delivery=$4::jsonb AND a.currency=$5 AND a.created_at>now()-interval '15 minutes' ORDER BY a.created_at DESC LIMIT 1",
        [user, snapshot, provider, JSON.stringify(delivery), currency],
      );
      if (existing) return existing;
      const id = randomUUID();
      const order =
        gateway.mode === "demo"
          ? {
              id: "demo_order_" + id.replaceAll("-", ""),
              amount,
              currency: "INR",
            }
          : await gateway.create(chargeAmount, id, items, user, currency);
      if (gateway.mode !== "demo" && gateway.mode !== "stripe-test")
        requireValue(
          order.id && order.amount === amount && order.currency === "INR",
          502,
          "Razorpay returned an inconsistent order.",
        );
      return one(
        tx,
        "INSERT INTO checkout_attempts(id,user_id,provider_order,amount,items,delivery,currency,charge_amount) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8) RETURNING *",
        [
          id,
          user,
          order.id,
          amount,
          snapshot,
          JSON.stringify(delivery),
          currency,
          chargeAmount,
        ],
      );
    });
    if (gateway.mode === "stripe-test") {
      const session = await gateway.stripeSession(attempt.provider_order);
      requireValue(
        session.id === attempt.provider_order &&
          session.amount_total === (attempt.charge_amount ?? attempt.amount) &&
          session.currency === attempt.currency.toLowerCase() &&
          (session.payment_status === "paid" ||
            (typeof session.url === "string" &&
              session.url.startsWith("https://checkout.stripe.com/"))),
        502,
        "Stripe returned an inconsistent test checkout.",
      );
      res.json({
        stripe: true,
        session_id: session.id,
        checkout_url: session.url,
        paid: session.payment_status === "paid",
        amount: attempt.charge_amount ?? attempt.amount,
        currency: attempt.currency,
      });
      return;
    }
    res.json({
      order_id: attempt.provider_order,
      key: gateway.key,
      amount: attempt.charge_amount ?? attempt.amount,
      currency: attempt.currency,
      demo: gateway.mode === "demo",
    });
  });
  app.post("/api/checkout/demo/complete", guard(), async (req, res) => {
    requireValue(
      gateway.mode === "demo",
      503,
      "Simulated checkout is not enabled.",
    );
    const order = req.body.order_id;
    const method = req.body.method ?? null;
    requireValue(
      method === null || ["upi", "card", "netbanking"].includes(method),
      400,
      "Choose a simulated payment method.",
    );
    requireValue(
      typeof order === "string" && /^demo_order_[a-f0-9]{32}$/.test(order),
      400,
      "Invalid demo checkout.",
    );
    const result = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE provider_order=$1 AND user_id=$2 FOR UPDATE",
        [order, req.user.id],
      );
      requireValue(attempt, 404, "Checkout not found.");
      const payment = "demo_pay_" + attempt.id.replaceAll("-", "");
      return completeAttempt(tx, attempt, req.user.id, payment, "demo", method);
    });
    res.json({ id: result, demo: true });
  });
  app.post("/api/checkout/stripe/verify", guard(), async (req, res) => {
    requireValue(
      gateway.mode === "stripe-test" && gateway.stripeSession,
      503,
      "Stripe test checkout is not configured.",
    );
    const sessionId = req.body.session_id;
    requireValue(
      typeof sessionId === "string" && /^cs_test_[a-zA-Z0-9]+$/.test(sessionId),
      400,
      "Invalid Stripe checkout session.",
    );
    const result = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE provider_order=$1 AND user_id=$2 FOR UPDATE",
        [sessionId, req.user.id],
      );
      requireValue(attempt, 404, "Checkout not found.");
      const session = await gateway.stripeSession(sessionId);
      const payment =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;
      requireValue(
        session.id === attempt.provider_order &&
          session.status === "complete" &&
          session.payment_status === "paid" &&
          session.mode === "payment" &&
          session.client_reference_id === attempt.id &&
          session.metadata?.attempt_id === attempt.id &&
          session.metadata?.user_id === req.user.id &&
          session.amount_total === (attempt.charge_amount ?? attempt.amount) &&
          session.currency === attempt.currency.toLowerCase() &&
          typeof payment === "string" &&
          payment.length <= 255,
        409,
        "Stripe has not confirmed this test payment yet.",
      );
      return completeAttempt(tx, attempt, req.user.id, payment, "stripe-test");
    });
    res.json({ id: result, stripe: true });
  });
  app.post("/api/checkout/verify", guard(), async (req, res) => {
    const {
      razorpay_order_id: order,
      razorpay_payment_id: payment,
      razorpay_signature: signature,
    } = req.body;
    requireValue(
      typeof order === "string" &&
        /^order_[a-zA-Z0-9]+$/.test(order) &&
        typeof payment === "string" &&
        /^pay_[a-zA-Z0-9]+$/.test(payment) &&
        typeof signature === "string" &&
        /^[a-f0-9]{64}$/.test(signature),
      400,
      "Invalid payment details.",
    );
    const result = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
        req.user.id,
      ]);
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE provider_order=$1 AND user_id=$2 FOR UPDATE",
        [order, req.user.id],
      );
      requireValue(attempt, 404, "Checkout not found.");
      requireValue(gateway.secret, 503, "Razorpay is not configured.");
      const expected = createHmac("sha256", gateway.secret)
        .update(attempt.provider_order + "|" + payment)
        .digest();
      requireValue(
        timingSafeEqual(expected, Buffer.from(signature, "hex")),
        400,
        "Payment verification failed.",
      );
      const previous = await one(
        tx,
        "SELECT id,payment_id FROM orders WHERE attempt_id=$1",
        [attempt.id],
      );
      if (previous) {
        requireValue(
          previous.payment_id === payment,
          409,
          "This checkout is already completed.",
        );
        return previous.id;
      }
      const received = await gateway.payment(payment);
      requireValue(
        received.id === payment &&
          received.order_id === attempt.provider_order &&
          received.amount === attempt.amount &&
          received.currency === "INR" &&
          received.status === "captured",
        409,
        "Payment capture has not been confirmed. You can retry verification from your bag.",
      );
      return completeAttempt(
        tx,
        attempt,
        req.user.id,
        payment,
        gateway.key?.startsWith("rzp_live_") ? "live" : "test",
      );
    });
    res.json({ id: result });
  });
}
