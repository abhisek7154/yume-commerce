import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { guard } from "./auth.js";
import { one } from "./db.js";
import { requireValue } from "./http.js";

export function paymentMode(settings) {
  if (settings.demoPayments) return "demo";
  if (
    !settings.razorSecret ||
    !/^(rzp_test_|rzp_live_)[a-zA-Z0-9]+$/.test(settings.razorKey || "")
  )
    return "unavailable";
  return settings.razorKey.startsWith("rzp_live_") ? "live" : "test";
}

export function razorpay(settings) {
  const mode = paymentMode(settings);
  const configured =
    mode === "test" || mode === "live";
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
  return {
    key: settings.razorKey,
    secret: settings.razorSecret,
    mode,
    create: (amount, receipt) =>
      request("orders", { amount, currency: "INR", receipt }),
    payment: (id) => request("payments/" + encodeURIComponent(id)),
  };
}
async function completeAttempt(tx, attempt, user, payment) {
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
    "INSERT INTO orders(id,user_id,attempt_id,payment_id,amount) VALUES($1,$2,$3,$4,$5)",
    [id, user, attempt.id, payment, attempt.amount],
  );
  for (const item of attempt.items) {
    await tx.query(
      "INSERT INTO order_items(order_id,product_id,owner_id,name,image,price,quantity) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [
        id,
        item.id,
        item.owner_id,
        item.name,
        item.image,
        item.price,
        item.quantity,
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
      requireValue(
        Number.isSafeInteger(amount) && amount <= 100000000,
        400,
        "This bag exceeds the checkout limit of ₹10,00,000.",
      );
      const snapshot = JSON.stringify(items);
      const existing = await one(
        tx,
        "SELECT a.* FROM checkout_attempts a LEFT JOIN orders o ON o.attempt_id=a.id WHERE a.user_id=$1 AND a.items=$2::jsonb AND o.id IS NULL AND (left(a.provider_order,11)='demo_order_')=$3 AND a.created_at>now()-interval '15 minutes' ORDER BY a.created_at DESC LIMIT 1",
        [user, snapshot, gateway.mode === "demo"],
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
          : await gateway.create(amount, id);
      requireValue(
        order.id && order.amount === amount && order.currency === "INR",
        502,
        "Razorpay returned an inconsistent order.",
      );
      return one(
        tx,
        "INSERT INTO checkout_attempts(id,user_id,provider_order,amount,items) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING *",
        [id, user, order.id, amount, snapshot],
      );
    });
    res.json({
      order_id: attempt.provider_order,
      key: gateway.key,
      amount: attempt.amount,
      currency: "INR",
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
      return completeAttempt(tx, attempt, req.user.id, payment);
    });
    res.json({ id: result, demo: true });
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
      return completeAttempt(tx, attempt, req.user.id, payment);
    });
    res.json({ id: result });
  });
}
