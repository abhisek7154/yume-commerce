import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { guard } from "./auth.js";
import { normalizeDelivery } from "./addresses.js";
import { one } from "./db.js";
import { field, integer, requireValue } from "./http.js";
import { checkoutCurrencies, unitAmount } from "../../shared/pricing.mjs";

const checkoutMethods = [
  "VISA",
  "Mastercard",
  "AMEX",
  "Apple Pay",
  "Google Pay",
];

export function paymentMode(settings = {}) {
  const mode = settings.paymentMode || "demo";
  const webhookConfigured =
    typeof settings.stripeWebhookSecret === "string" &&
    settings.stripeWebhookSecret.startsWith("whsec_");
  if (mode === "demo") return "demo";
  if (
    mode === "stripe-test" &&
    settings.stripeSecretKey?.startsWith("sk_test_") &&
    webhookConfigured
  )
    return "stripe-test";
  if (
    mode === "stripe-live" &&
    settings.stripeSecretKey?.startsWith("sk_live_") &&
    webhookConfigured
  )
    return "stripe-live";
  return "unavailable";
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
  async function stripeRequest(path, body, idempotencyKey) {
    requireValue(
      mode === "stripe-test" || mode === "stripe-live",
      503,
      "Stripe checkout is not configured. Your bag has been saved.",
    );
    let response;
    try {
      response = await fetch("https://api.stripe.com/v1/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + settings.stripeSecretKey,
          "Content-Type": "application/x-www-form-urlencoded",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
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
      "Stripe could not process this request. Please check the Stripe Dashboard and try again.",
    );
    return response.json();
  }
  async function createStripeCheckout(
    amount,
    attemptId,
    items,
    userId,
    currency = "INR",
    preferredMethod = "",
  ) {
    const form = new URLSearchParams();
    form.set("mode", "payment");
    if (preferredMethod) {
      form.set("allowed_payment_method_types[0]", "card");
      form.set("metadata[requested_method]", preferredMethod);
      const wallet = preferredMethod.endsWith("Pay");
      form.set(
        "custom_text[submit][message]",
        wallet
          ? "Choose " +
              preferredMethod +
              " if it appears on this device, or pay by card."
          : "Enter your " + preferredMethod + " card details to pay.",
      );
    }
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
    const session = await stripeRequest(
      "checkout/sessions",
      form.toString(),
      "yume-checkout-" + attemptId,
    );
    requireValue(
      session.id &&
        new RegExp(
          "^cs_" +
            (mode === "stripe-live" ? "live" : "test") +
            "_[a-zA-Z0-9]+$",
        ).test(session.id) &&
        session.amount_total === amount &&
        session.currency === currency.toLowerCase() &&
        typeof session.url === "string" &&
        session.url.startsWith("https://checkout.stripe.com/"),
      502,
      "Stripe returned an inconsistent checkout.",
    );
    return session;
  }
  return {
    upiPayee: settings.demo ? null : settings.upiPayee,
    key: settings.razorKey,
    secret: settings.razorSecret,
    mode,
    create: (
      amount,
      receipt,
      items,
      userId,
      currency = "INR",
      preferredMethod = "",
    ) =>
      mode === "stripe-test" || mode === "stripe-live"
        ? createStripeCheckout(
            amount,
            receipt,
            items,
            userId,
            currency,
            preferredMethod,
          )
        : request("orders", { amount, currency: "INR", receipt }),
    payment: (id) => request("payments/" + encodeURIComponent(id)),
    stripeSession: (id) =>
      stripeRequest("checkout/sessions/" + encodeURIComponent(id)),
    webhookSecret: settings.stripeWebhookSecret,
  };
}
async function completeAttempt(
  tx,
  attempt,
  user,
  payment,
  mode,
  demoMethod = null,
  clearBag = true,
  initialStatus = mode === "stripe-test" ? "Payment Pending" : "Processing",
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
    "INSERT INTO orders(id,user_id,attempt_id,payment_id,amount,payment_mode,demo_method,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [id, user, attempt.id, payment, attempt.amount, mode, demoMethod, initialStatus],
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
    if (!clearBag) continue;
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
function stripeWebhookEvent(signature, body, secret) {
  requireValue(
    Buffer.isBuffer(body) &&
      typeof signature === "string" &&
      typeof secret === "string",
    400,
    "Invalid Stripe webhook.",
  );
  const parts = signature.split(",");
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
  const signatures = parts
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3))
    .filter((part) => /^[a-f0-9]{64}$/i.test(part));
  requireValue(
    timestamp && /^\d+$/.test(timestamp) && signatures.length > 0,
    400,
    "Invalid Stripe webhook signature.",
  );
  requireValue(
    Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300,
    400,
    "Expired Stripe webhook signature.",
  );
  const expected = createHmac("sha256", secret)
    .update(timestamp + "." + body.toString("utf8"))
    .digest();
  requireValue(
    signatures.some((signatureValue) =>
      timingSafeEqual(expected, Buffer.from(signatureValue, "hex")),
    ),
    400,
    "Invalid Stripe webhook signature.",
  );
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    requireValue(false, 400, "Invalid Stripe webhook payload.");
  }
}
async function completeStripePayment(
  tx,
  attempt,
  session,
  mode,
  eventId,
  eventType,
) {
  const prefix = mode === "stripe-live" ? "cs_live_" : "cs_test_";
  const paymentIntent =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  const methodTypes = session.payment_method_types;
  requireValue(
    session.id === attempt.provider_order &&
      session.id.startsWith(prefix) &&
      session.status === "complete" &&
      session.payment_status === "paid" &&
      session.mode === "payment" &&
      session.client_reference_id === attempt.id &&
      session.metadata?.attempt_id === attempt.id &&
      session.metadata?.user_id === attempt.user_id &&
      session.amount_total === (attempt.charge_amount ?? attempt.amount) &&
      session.currency === attempt.currency.toLowerCase() &&
      typeof paymentIntent === "string" &&
      /^pi_[A-Za-z0-9]+$/.test(paymentIntent) &&
      Array.isArray(methodTypes) &&
      methodTypes.every((method) => /^[a-z][a-z0-9_]{0,39}$/.test(method)),
    409,
    "Stripe has not confirmed this payment for the current order.",
  );
  const method = methodTypes.length === 1 ? methodTypes[0] : "stripe";
  const paymentModeValue = mode === "stripe-live" ? "live" : "test";
  const orderMode = mode === "stripe-live" ? "stripe-live" : "stripe-test";
  const priorPayment = await one(
    tx,
    "SELECT id,order_id,transaction_id FROM payments WHERE checkout_attempt_id=$1 FOR UPDATE",
    [attempt.id],
  );
  if (priorPayment) {
    requireValue(
      priorPayment.transaction_id === paymentIntent && priorPayment.order_id,
      409,
      "This Stripe checkout was already recorded with different payment details.",
    );
    await tx.query(
      "INSERT INTO payment_events(id,payment_id,provider,provider_event_id,event_type,payload) VALUES($1,$2,'stripe',$3,$4,$5::jsonb) ON CONFLICT(provider_event_id) DO NOTHING",
      [
        randomUUID(),
        priorPayment.id,
        eventId,
        eventType,
        JSON.stringify({
          sessionId: session.id,
          amount: session.amount_total,
          currency: session.currency,
          paymentIntent,
        }),
      ],
    );
    return priorPayment.order_id;
  }
  const orderId = await completeAttempt(
    tx,
    attempt,
    attempt.user_id,
    paymentIntent,
    orderMode,
  );
  const payment = await one(
    tx,
    "INSERT INTO payments(id,checkout_attempt_id,order_id,user_id,provider,mode,method,currency,amount,status,idempotency_key,transaction_id,verified_at) VALUES($1,$2,$3,$4,'stripe',$5,$6,$7,$8,'succeeded',$9,$10,now()) RETURNING id",
    [
      randomUUID(),
      attempt.id,
      orderId,
      attempt.user_id,
      paymentModeValue,
      method,
      attempt.currency,
      attempt.charge_amount ?? attempt.amount,
      "stripe-checkout:" + attempt.id,
      paymentIntent,
    ],
  );
  await tx.query(
    "INSERT INTO payment_attempts(id,payment_id,attempt_number,method,status,idempotency_key,provider_reference,completed_at) VALUES($1,$2,1,$3,'succeeded',$4,$5,now())",
    [
      randomUUID(),
      payment.id,
      method,
      "stripe-session:" + session.id,
      session.id,
    ],
  );
  await tx.query(
    "INSERT INTO payment_events(id,payment_id,provider,provider_event_id,event_type,payload) VALUES($1,$2,'stripe',$3,$4,$5::jsonb) ON CONFLICT(provider_event_id) DO NOTHING",
    [
      randomUUID(),
      payment.id,
      eventId,
      eventType,
      JSON.stringify({
        sessionId: session.id,
        amount: session.amount_total,
        currency: session.currency,
        paymentIntent,
      }),
    ],
  );
  return orderId;
}
export function paymentRoutes(app, db, gateway) {
  app.post("/api/checkout", guard(), async (req, res) => {
    const directUpi = req.body.preferredMethod === "UPI";
    requireValue(
      !directUpi || gateway.upiPayee,
      503,
      "Direct UPI is unavailable.",
    );
    requireValue(
      directUpi || gateway.mode !== "unavailable",
      503,
      "Checkout is paused until Stripe configuration is complete.",
    );
    const user = req.user.id;
    const currency = req.body?.currency ?? "INR";
    requireValue(
      checkoutCurrencies(gateway.mode).includes(currency),
      400,
      "This currency is unavailable for checkout.",
    );
    const preferredMethod = req.body?.preferredMethod ?? "";
    requireValue(
      !directUpi || currency === "INR",
      400,
      "UPI requires an INR total.",
    );
    requireValue(
      directUpi ||
        preferredMethod === "" ||
        (gateway.mode.startsWith("stripe-") &&
          checkoutMethods.includes(preferredMethod)),
      400,
      "Choose an available payment method.",
    );
    const address = req.body?.delivery;
    requireValue(
      address && typeof address === "object",
      400,
      "Enter a delivery address before checkout.",
    );
    const delivery = normalizeDelivery(address);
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
      const provider = directUpi ? "upi" : gateway.mode;
      const existing = await one(
        tx,
        "SELECT a.* FROM checkout_attempts a LEFT JOIN orders o ON o.attempt_id=a.id WHERE a.user_id=$1 AND a.items=$2::jsonb AND o.id IS NULL AND (CASE WHEN left(a.provider_order,4)='upi_' THEN 'upi' WHEN left(a.provider_order,11)='demo_order_' THEN 'demo' WHEN left(a.provider_order,8)='cs_test_' THEN 'stripe-test' WHEN left(a.provider_order,8)='cs_live_' THEN 'stripe-live' ELSE 'razorpay' END)=$3 AND a.delivery=$4::jsonb AND a.currency=$5 AND a.preferred_method=$6 AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.checkout_attempt_id=a.id AND p.upi_reference IS NOT NULL) AND a.created_at>now()-interval '15 minutes' ORDER BY a.created_at DESC LIMIT 1",
        [
          user,
          snapshot,
          provider,
          JSON.stringify(delivery),
          currency,
          preferredMethod,
        ],
      );
      if (existing) return existing;
      const id = randomUUID();
      const order = directUpi
        ? { id: "upi_" + id }
        : gateway.mode === "demo"
          ? {
              id: "demo_order_" + id.replaceAll("-", ""),
              amount,
              currency: "INR",
            }
          : await gateway.create(
              chargeAmount,
              id,
              items,
              user,
              currency,
              preferredMethod,
            );
      if (
        !directUpi &&
        gateway.mode !== "demo" &&
        !gateway.mode.startsWith("stripe-")
      )
        requireValue(
          order.id && order.amount === amount && order.currency === "INR",
          502,
          "Razorpay returned an inconsistent order.",
        );
      return one(
        tx,
        "INSERT INTO checkout_attempts(id,user_id,provider_order,amount,items,delivery,currency,charge_amount,preferred_method) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9) RETURNING *",
        [
          id,
          user,
          order.id,
          amount,
          snapshot,
          JSON.stringify(delivery),
          currency,
          chargeAmount,
          preferredMethod,
        ],
      );
    });
    if (directUpi) {
      const payment = await one(
        db,
        "INSERT INTO payments(id,checkout_attempt_id,user_id,provider,mode,method,currency,amount,status,idempotency_key,upi_payee) VALUES($1,$2,$3,'upi','live','upi','INR',$4,'pending',$5,$6) ON CONFLICT(checkout_attempt_id) DO UPDATE SET checkout_attempt_id=excluded.checkout_attempt_id RETURNING id,amount,upi_payee,upi_reference,status",
        [
          randomUUID(),
          attempt.id,
          user,
          attempt.amount,
          "upi-" + attempt.id,
          gateway.upiPayee,
        ],
      );
      return res.json({ directUpi: true, ...payment });
    }
    if (gateway.mode === "stripe-test" || gateway.mode === "stripe-live") {
      const session = await gateway.stripeSession(attempt.provider_order);
      const prefix = gateway.mode === "stripe-live" ? "cs_live_" : "cs_test_";
      requireValue(
        session.id === attempt.provider_order &&
          session.id.startsWith(prefix) &&
          session.amount_total === (attempt.charge_amount ?? attempt.amount) &&
          session.currency === attempt.currency.toLowerCase() &&
          ((session.status === "open" && session.payment_status === "unpaid") ||
            session.payment_status === "paid") &&
          (session.payment_status === "paid" ||
            (typeof session.url === "string" &&
              session.url.startsWith("https://checkout.stripe.com/"))),
        502,
        "Stripe returned an inconsistent checkout.",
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
    const method = req.body.method;
    const scenario = req.body.scenario ?? "success";
    const idempotencyKey = req.body.idempotencyKey;
    const methods = ["upi", "card", "netbanking", "wallet", "cod"];
    const scenarios = ["success", "failure", "pending", "cancelled", "timeout"];
    requireValue(
      methods.includes(method),
      400,
      "Choose a simulated payment method.",
    );
    requireValue(
      scenarios.includes(scenario),
      400,
      "Choose a valid demo payment outcome.",
    );
    requireValue(
      typeof order === "string" && /^demo_order_[a-f0-9]{32}$/.test(order),
      400,
      "Invalid demo checkout.",
    );
    requireValue(
      typeof idempotencyKey === "string" &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(idempotencyKey),
      400,
      "Invalid demo payment attempt.",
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
      let payment = await one(
        tx,
        "SELECT * FROM payments WHERE checkout_attempt_id=$1 FOR UPDATE",
        [attempt.id],
      );
      if (!payment) {
        payment = await one(
          tx,
          "INSERT INTO payments(id,checkout_attempt_id,user_id,provider,mode,method,currency,amount,status,idempotency_key) VALUES($1,$2,$3,'demo','demo',$4,$5,$6,'pending',$7) RETURNING *",
          [
            randomUUID(),
            attempt.id,
            req.user.id,
            method,
            attempt.currency,
            attempt.charge_amount ?? attempt.amount,
            "checkout:" + attempt.id,
          ],
        );
      }
      const previous = await one(
        tx,
        `SELECT pa.status,pa.provider_reference,p.checkout_attempt_id,p.status AS payment_status,
          p.transaction_id,p.order_id FROM payment_attempts pa JOIN payments p ON p.id=pa.payment_id
          WHERE pa.idempotency_key=$1 FOR UPDATE OF pa,p`,
        [idempotencyKey],
      );
      if (previous) {
        requireValue(
          previous.checkout_attempt_id === attempt.id,
          409,
          "This demo payment attempt belongs to another checkout.",
        );
        return {
          status: previous.status,
          id: previous.order_id,
          transactionId: previous.provider_reference,
          demo: true,
        };
      }
      if (payment.status === "succeeded") {
        return {
          status: payment.status,
          id: payment.order_id,
          transactionId: payment.transaction_id,
          demo: true,
        };
      }
      if (
        payment.status === "refunded" ||
        payment.status === "partially_refunded"
      ) {
        return {
          status: payment.status,
          id: payment.order_id,
          transactionId: payment.transaction_id,
          demo: true,
        };
      }
      const outcomes = {
        success: ["succeeded", ""],
        failure: ["failed", "The simulated payment was declined."],
        pending: [
          "pending",
          "The simulated payment is pending. You can retry.",
        ],
        cancelled: ["cancelled", "The simulated payment was cancelled."],
        timeout: [
          "timed_out",
          "The simulated payment timed out. You can retry.",
        ],
      };
      const [status, reason] = outcomes[scenario];
      const attemptNumber = await one(
        tx,
        "SELECT coalesce(max(attempt_number),0)::int+1 AS value FROM payment_attempts WHERE payment_id=$1",
        [payment.id],
      );
      const transactionId =
        "YUME-DEMO-TXN-" + randomBytes(4).toString("hex").toUpperCase();
      await tx.query(
        "INSERT INTO payment_attempts(id,payment_id,attempt_number,method,status,idempotency_key,provider_reference,error_details,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $5='pending' THEN NULL ELSE now() END)",
        [
          randomUUID(),
          payment.id,
          attemptNumber.value,
          method,
          status,
          idempotencyKey,
          transactionId,
          reason,
        ],
      );
      await tx.query(
        "INSERT INTO payment_events(id,payment_id,provider,provider_event_id,event_type,payload) VALUES($1,$2,'demo',$3,$4,$5::jsonb)",
        [
          randomUUID(),
          payment.id,
          idempotencyKey,
          "payment." + status,
          JSON.stringify({ method, scenario, status }),
        ],
      );
      let orderId = null;
      if (status === "succeeded") {
        orderId = await completeAttempt(
          tx,
          attempt,
          req.user.id,
          transactionId,
          "demo",
          method,
        );
      }
      await tx.query(
        "UPDATE payments SET method=$1,status=$2,transaction_id=$3,failure_reason=$4,order_id=$5,verified_at=CASE WHEN $2='succeeded' THEN now() ELSE NULL END WHERE id=$6",
        [
          method,
          status,
          status === "succeeded" ? transactionId : null,
          reason,
          orderId,
          payment.id,
        ],
      );
      return {
        status,
        id: orderId,
        transactionId,
        message: reason,
        demo: true,
      };
    });
    res.json(result);
  });
  const paymentColumns = `
    SELECT p.id,p.order_id,p.provider,p.mode,p.method,p.currency,p.amount,p.status,p.upi_reference,p.upi_payee,
      p.transaction_id,p.failure_reason,p.created_at,p.verified_at,
      p.upi_proof_mime,p.upi_proof_name,p.verification_notes,p.customer_message,
      u.name AS customer_name,u.email AS customer_email,a.delivery,a.items AS checkout_items,
      (p.upi_proof_bytes IS NOT NULL) AS has_upi_proof,
      coalesce((SELECT json_agg(json_build_object(
        'attemptNumber',pa.attempt_number,'method',pa.method,'status',pa.status,
        'reference',pa.provider_reference,'error',pa.error_details,'createdAt',pa.created_at
      ) ORDER BY pa.attempt_number) FROM payment_attempts pa WHERE pa.payment_id=p.id),'[]'::json) AS attempts,
      coalesce((SELECT json_agg(json_build_object(
        'id',r.id,'amount',r.amount,'reason',r.reason,'status',r.status,
        'reference',r.provider_refund_id,'createdAt',r.created_at
      ) ORDER BY r.created_at) FROM refunds r WHERE r.payment_id=p.id),'[]'::json) AS refunds
    FROM payments p
    JOIN users u ON u.id=p.user_id
    JOIN checkout_attempts a ON a.id=p.checkout_attempt_id`;
  app.post("/api/upi/:id/reference", guard(), async (req, res) => {
    const reference = field(req.body, "reference", 12);
    requireValue(
      /^\d{12}$/.test(reference),
      400,
      "Enter the 12-digit UPI bank reference.",
    );
    let proof = null;
    if (req.body.proof) {
      requireValue(
        typeof req.body.proof.data === "string" &&
          typeof req.body.proof.mime === "string" &&
          typeof req.body.proof.name === "string",
        400,
        "Invalid payment proof.",
      );
      requireValue(
        ["image/jpeg", "image/png", "image/webp"].includes(
          req.body.proof.mime,
        ),
        400,
        "Payment proof must be a JPG, PNG or WebP image.",
      );
      requireValue(
        req.body.proof.name.length <= 255,
        400,
        "Payment proof filename is too long.",
      );
      const match = req.body.proof.data.match(
        /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i,
      );
      requireValue(match, 400, "Invalid payment proof.");
      proof = {
        mime: req.body.proof.mime,
        name: req.body.proof.name,
        bytes: Buffer.from(match[1], "base64"),
      };
      requireValue(
        proof.bytes.length > 0 && proof.bytes.length <= 5 * 1024 * 1024,
        400,
        "Payment proof must be under 5 MB.",
      );
    }
    await db.transaction(async (tx) => {
      const payment = await one(
        tx,
        "SELECT * FROM payments WHERE id=$1 AND user_id=$2 AND provider='upi' FOR UPDATE",
        [req.params.id, req.user.id],
      );
      requireValue(payment, 404, "Payment not found.");
      requireValue(
        payment.status === "pending",
        409,
        "Payment already reviewed.",
      );
      requireValue(
        !(await one(
          tx,
          "SELECT id FROM payments WHERE upi_reference=$1 AND id<>$2",
          [reference, payment.id],
        )),
        409,
        "This UTR has already been submitted for another payment.",
      );
      if (!payment.upi_reference) {
        const attempt = await one(
          tx,
          "SELECT items FROM checkout_attempts WHERE id=$1",
          [payment.checkout_attempt_id],
        );
        for (const item of attempt.items) {
          const line = await one(
            tx,
            "SELECT quantity FROM cart WHERE user_id=$1 AND product_id=$2 FOR UPDATE",
            [req.user.id, item.id],
          );
          if (!line) continue;
          if (line.quantity > item.quantity)
            await tx.query(
              "UPDATE cart SET quantity=quantity-$3 WHERE user_id=$1 AND product_id=$2",
              [req.user.id, item.id, item.quantity],
            );
          else
            await tx.query(
              "DELETE FROM cart WHERE user_id=$1 AND product_id=$2",
              [req.user.id, item.id],
            );
        }
      }
      await tx.query(
        "UPDATE payments SET upi_reference=$2,status='pending_verification',upi_proof_mime=coalesce($3,upi_proof_mime),upi_proof_name=coalesce($4,upi_proof_name),upi_proof_bytes=coalesce($5,upi_proof_bytes) WHERE id=$1",
        [
          payment.id,
          reference,
          proof?.mime || null,
          proof?.name || null,
          proof?.bytes || null,
        ],
      );
      await tx.query(
        "INSERT INTO payment_status_history(id,payment_id,actor_id,previous_status,next_status,reason) VALUES($1,$2,$3,$4,$5,$6)",
        [
          randomUUID(),
          payment.id,
          req.user.id,
          payment.status,
          "pending_verification",
          "Customer submitted a UTR for manual bank verification.",
        ],
      );
    });
    res.json({ status: "pending_verification" });
  });
  app.post("/api/admin/upi/:id/confirm", guard("admin"), async (req, res) => {
    const reference = field(req.body, "reference", 12);
    const id = await db.transaction(async (tx) => {
      const p = await one(
        tx,
        "SELECT * FROM payments WHERE id=$1 AND provider='upi' FOR UPDATE",
        [req.params.id],
      );
      requireValue(p, 404, "Payment not found.");
      requireValue(
        reference === p.upi_reference && req.body.amount === p.amount,
        409,
        "Match the reference and credited amount against your bank record.",
      );
      if (p.order_id) return p.order_id;
      requireValue(
        ["pending", "pending_verification"].includes(p.status),
        409,
        "Payment already reviewed.",
      );
      const transaction = "upi_" + reference;
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        transaction,
      ]);
      requireValue(
        !(await one(tx, "SELECT id FROM orders WHERE payment_id=$1", [
          transaction,
        ])),
        409,
        "This bank reference has already paid for an order.",
      );
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE id=$1 FOR UPDATE",
        [p.checkout_attempt_id],
      );
      const order = await completeAttempt(
        tx,
        attempt,
        p.user_id,
        transaction,
        "upi",
        null,
        false,
        "Order Confirmed",
      );
      await tx.query(
        "UPDATE payments SET status='succeeded',order_id=$2,transaction_id=$3,verified_at=now() WHERE id=$1",
        [p.id, order, transaction],
      );
      await tx.query(
        "INSERT INTO payment_events(id,payment_id,provider,provider_event_id,event_type,payload) VALUES($1,$2,'upi',$3,'bank_credit_confirmed',$4::jsonb)",
        [
          randomUUID(),
          p.id,
          transaction,
          JSON.stringify({ confirmedBy: req.user.id }),
        ],
      );
      await tx.query(
        "INSERT INTO payment_status_history(id,payment_id,actor_id,previous_status,next_status,reason) VALUES($1,$2,$3,$4,$5,$6)",
        [
          randomUUID(),
          p.id,
          req.user.id,
          p.status,
          "succeeded",
          "Administrator confirmed the actual UPI bank credit.",
        ],
      );
      return order;
    });
    res.json({ orderId: id });
  });
  app.get("/api/payments", guard(), async (req, res) => {
    const data = await db.query(
      paymentColumns + " WHERE p.user_id=$1 ORDER BY p.created_at DESC",
      [req.user.id],
    );
    res.json(data.rows);
  });
  app.get("/api/admin/payments", guard("admin"), async (req, res) => {
    const data = await db.query(paymentColumns + " ORDER BY p.created_at DESC");
    res.json(data.rows);
  });
  app.post("/api/admin/upi/:id/review", guard("admin"), async (req, res) => {
    const action = req.body.action;
    const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
    requireValue(
      ["reject", "request_info"].includes(action),
      400,
      "Choose a valid payment review action.",
    );
    requireValue(reason.length > 0 && reason.length <= 500, 400, "Enter a review reason.");
    const notes =
      typeof req.body.notes === "string" ? req.body.notes.trim().slice(0, 2000) : "";
    const result = await db.transaction(async (tx) => {
      const payment = await one(
        tx,
        "SELECT * FROM payments WHERE id=$1 AND provider='upi' FOR UPDATE",
        [req.params.id],
      );
      requireValue(payment, 404, "Payment not found.");
      requireValue(
        ["pending", "pending_verification"].includes(payment.status),
        409,
        "Payment already reviewed.",
      );
      const nextStatus = action === "reject" ? "rejected" : "pending";
      await tx.query(
        "UPDATE payments SET status=$2,failure_reason=CASE WHEN $3='reject' THEN $4 ELSE failure_reason END,customer_message=CASE WHEN $3='request_info' THEN $4 ELSE customer_message END,verification_notes=$5 WHERE id=$1",
        [payment.id, nextStatus, action, reason, notes],
      );
      await tx.query(
        "INSERT INTO payment_status_history(id,payment_id,actor_id,previous_status,next_status,reason) VALUES($1,$2,$3,$4,$5,$6)",
        [
          randomUUID(),
          payment.id,
          req.user.id,
          payment.status,
          nextStatus,
          action === "reject"
            ? "Rejected: " + reason
            : "Additional information requested: " + reason,
        ],
      );
      return { status: nextStatus, reason, notes };
    });
    res.json(result);
  });
  app.get("/api/admin/payments/:id/proof", guard("admin"), async (req, res) => {
    const payment = await one(
      db,
      "SELECT upi_proof_mime,upi_proof_name,upi_proof_bytes FROM payments WHERE id=$1 AND provider='upi'",
      [req.params.id],
    );
    requireValue(payment?.upi_proof_bytes, 404, "Payment proof not found.");
    res.setHeader("Content-Type", payment.upi_proof_mime);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(payment.upi_proof_bytes);
  });
  app.get("/api/payments/:id/proof", guard(), async (req, res) => {
    const payment = await one(
      db,
      "SELECT upi_proof_mime,upi_proof_bytes FROM payments WHERE id=$1 AND user_id=$2 AND provider='upi'",
      [req.params.id, req.user.id],
    );
    requireValue(payment?.upi_proof_bytes, 404, "Payment proof not found.");
    res.setHeader("Content-Type", payment.upi_proof_mime);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(payment.upi_proof_bytes);
  });
  app.get("/api/admin/payments/:id/history", guard("admin"), async (req, res) => {
    const data = await db.query(
      "SELECT h.id,h.previous_status,h.next_status,h.reason,h.created_at,u.name AS actor_name,u.email AS actor_email FROM payment_status_history h JOIN users u ON u.id=h.actor_id WHERE h.payment_id=$1 ORDER BY h.created_at DESC",
      [req.params.id],
    );
    res.json(data.rows);
  });
  app.post(
    "/api/admin/payments/:id/refunds",
    guard("admin"),
    async (req, res) => {
      requireValue(
        gateway.mode === "demo",
        503,
        "Only simulated refunds are enabled.",
      );
      const reason = field(req.body, "reason", 500);
      const key = req.body.idempotencyKey;
      requireValue(
        typeof key === "string" &&
          /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key),
        400,
        "Invalid refund request.",
      );
      const requestedAmount =
        req.body.amount === undefined
          ? null
          : integer(req.body.amount, 1, 100000000, "amount");
      const refund = await db.transaction(async (tx) => {
        const previous = await one(
          tx,
          "SELECT * FROM refunds WHERE idempotency_key=$1 FOR UPDATE",
          [key],
        );
        if (previous) {
          requireValue(
            previous.payment_id === req.params.id &&
              previous.reason === reason &&
              (requestedAmount === null || previous.amount === requestedAmount),
            409,
            "This refund key was already used for a different request.",
          );
          return previous;
        }
        const payment = await one(
          tx,
          "SELECT * FROM payments WHERE id=$1 FOR UPDATE",
          [req.params.id],
        );
        requireValue(payment, 404, "Payment not found.");
        requireValue(
          payment.provider === "demo" && payment.mode === "demo",
          409,
          "Only demo payments can be refunded in the current payment mode.",
        );
        requireValue(
          ["succeeded", "partially_refunded"].includes(payment.status),
          409,
          "Only successful demo payments can be refunded.",
        );
        const refunded = await one(
          tx,
          "SELECT coalesce(sum(amount),0)::int AS value FROM refunds WHERE payment_id=$1 AND status='completed'",
          [payment.id],
        );
        const remaining = payment.amount - refunded.value;
        const amount = requestedAmount ?? remaining;
        requireValue(
          remaining > 0 && amount <= remaining,
          409,
          "Refund exceeds the remaining demo payment balance.",
        );
        const refundId = randomUUID();
        const reference =
          "YUME-DEMO-REF-" + randomBytes(4).toString("hex").toUpperCase();
        const inserted = await one(
          tx,
          "INSERT INTO refunds(id,payment_id,amount,reason,status,idempotency_key,provider_refund_id,completed_at) VALUES($1,$2,$3,$4,'completed',$5,$6,now()) RETURNING *",
          [refundId, payment.id, amount, reason, key, reference],
        );
        const nextStatus =
          refunded.value + amount === payment.amount
            ? "refunded"
            : "partially_refunded";
        await tx.query("UPDATE payments SET status=$1 WHERE id=$2", [
          nextStatus,
          payment.id,
        ]);
        await tx.query(
          "INSERT INTO payment_events(id,payment_id,provider,provider_event_id,event_type,payload) VALUES($1,$2,'demo',$3,'refund.completed',$4::jsonb)",
          [
            randomUUID(),
            payment.id,
            "refund:" + key,
            JSON.stringify({ amount, reason, simulated: true }),
          ],
        );
        return inserted;
      });
      res.status(201).json({
        ...refund,
        simulated: true,
        message: "Demo refund recorded. No money was returned.",
      });
    },
  );
  app.post("/api/webhooks/stripe", async (req, res) => {
    requireValue(
      (gateway.mode === "stripe-test" || gateway.mode === "stripe-live") &&
        gateway.webhookSecret,
      503,
      "Stripe webhooks are not configured.",
    );
    const event = stripeWebhookEvent(
      req.headers["stripe-signature"],
      req.body,
      gateway.webhookSecret,
    );
    requireValue(
      typeof event.id === "string" && /^evt_[A-Za-z0-9]+$/.test(event.id),
      400,
      "Invalid Stripe event.",
    );
    if (
      ![
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
      ].includes(event.type)
    ) {
      res.json({ received: true });
      return;
    }
    const session = event.data?.object;
    requireValue(
      session &&
        typeof session.id === "string" &&
        typeof session.metadata?.attempt_id === "string" &&
        typeof session.metadata?.user_id === "string",
      400,
      "Invalid Stripe checkout event.",
    );
    if (session.payment_status !== "paid") {
      res.json({ received: true });
      return;
    }
    const orderId = await db.transaction(async (tx) => {
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE id=$1 AND user_id=$2 AND provider_order=$3 FOR UPDATE",
        [session.metadata.attempt_id, session.metadata.user_id, session.id],
      );
      requireValue(attempt, 404, "Stripe checkout attempt not found.");
      return completeStripePayment(
        tx,
        attempt,
        session,
        gateway.mode,
        event.id,
        event.type,
      );
    });
    res.json({ received: true, order_id: orderId });
  });
  app.post("/api/checkout/stripe/verify", guard(), async (req, res) => {
    requireValue(
      (gateway.mode === "stripe-test" || gateway.mode === "stripe-live") &&
        gateway.stripeSession,
      503,
      "Stripe checkout is not configured.",
    );
    const sessionId = req.body.session_id;
    const prefix = gateway.mode === "stripe-live" ? "cs_live_" : "cs_test_";
    requireValue(
      typeof sessionId === "string" &&
        sessionId.startsWith(prefix) &&
        /^[a-zA-Z0-9_]+$/.test(sessionId),
      400,
      "Invalid Stripe checkout session.",
    );
    const result = await db.transaction(async (tx) => {
      const attempt = await one(
        tx,
        "SELECT * FROM checkout_attempts WHERE provider_order=$1 AND user_id=$2 FOR UPDATE",
        [sessionId, req.user.id],
      );
      requireValue(attempt, 404, "Checkout not found.");
      const session = await gateway.stripeSession(sessionId);
      return completeStripePayment(
        tx,
        attempt,
        session,
        gateway.mode,
        "stripe-verification:" + session.id,
        "checkout.session.verified",
      );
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
