import { guard } from "./auth.js";
import { one } from "./db.js";
import { requireValue } from "./http.js";
import { fulfillmentStages } from "../../shared/fulfillment.mjs";

export function orderRoutes(app, db) {
  app.get("/api/orders", guard(), async (req, res) => {
    const { id } = req.user;
    const role = req.query.view === "mine" ? "user" : req.user.role;
    const where =
      role === "admin"
        ? "TRUE"
        : role === "sales"
          ? "i.owner_id=$1"
          : "o.user_id=$1";
    const data = await db.query(
      `SELECT o.id,o.created_at,o.status,o.demo_method,a.delivery,a.currency,o.carrier,o.tracking_number,o.shipped_at,o.delivered_at,
      COALESCE(o.payment_mode, CASE WHEN left(o.payment_id,9)='demo_pay_' THEN 'demo'
        WHEN left(o.payment_id,3)='pi_' THEN 'stripe-test' ELSE 'razorpay' END) AS payment_mode,
      SUM(coalesce(i.charge_price,i.price)::bigint*i.quantity)::text AS total,
      json_agg(json_build_object('name',i.name,'image',i.image,'quantity',i.quantity,'price',coalesce(i.charge_price,i.price)) ORDER BY i.name) AS items
      FROM orders o JOIN checkout_attempts a ON a.id=o.attempt_id JOIN order_items i ON o.id=i.order_id WHERE ` +
        where +
        " GROUP BY o.id,a.id ORDER BY o.created_at DESC",
      role === "admin" ? [] : [id],
    );
    res.json(data.rows.map((row) => ({ ...row, total: Number(row.total) })));
  });
  app.patch("/api/orders/:id", guard("admin"), async (req, res) => {
    const { status } = req.body;
    const { carrier, trackingNumber } = req.body;
    for (const value of [carrier, trackingNumber])
      requireValue(
        value === undefined ||
          (typeof value === "string" && value.length <= 100),
        400,
        "Shipment details are too long.",
      );
    requireValue(
      ["Payment Pending", "Cancelled", ...fulfillmentStages].includes(status),
      400,
      "Invalid order status.",
    );
    const current = await one(
      db,
      "SELECT payment_mode,payment_id FROM orders WHERE id=$1",
      [req.params.id],
    );
    requireValue(current, 404, "Order not found.");
    requireValue(
      !(
        current.payment_mode === "stripe-test" ||
        (!current.payment_mode && current.payment_id.startsWith("pi_"))
      ) || status === "Cancelled",
      409,
      "Stripe test payments cannot enter real fulfillment.",
    );
    const previousStages = status === "Cancelled"
      ? ["Payment Pending", "Order Placed", "Order Confirmed", "Processing", "Packed"]
      : fulfillmentStages.includes(status)
        ? ["Order Placed", ...fulfillmentStages.slice(0, fulfillmentStages.indexOf(status))]
        : [];
    const order = await one(
      db,
      `UPDATE orders SET status=$1,carrier=coalesce($3,carrier),tracking_number=coalesce($4,tracking_number),
       shipped_at=CASE WHEN $1='Shipped' THEN coalesce(shipped_at,now()) ELSE shipped_at END,
       delivered_at=CASE WHEN $1='Delivered' THEN coalesce(delivered_at,now()) ELSE delivered_at END
       WHERE id=$2 AND (status=$1 OR status=ANY($5::text[])) RETURNING id,status`,
      [status, req.params.id, carrier?.trim(), trackingNumber?.trim(), previousStages],
    );
    if (!order) {
      requireValue(
        false,
        409,
        "This order has already passed that stage. Refresh to see its status.",
      );
    }
    res.json(order);
  });
  app.get("/api/admin/stats", guard("admin"), async (req, res) => {
    const row = await one(
      db,
      "SELECT count(*)::int AS orders,coalesce(sum(amount),0)::text AS sales,(SELECT count(*)::int FROM products WHERE active) AS products,(SELECT count(*)::int FROM users WHERE enabled) AS accounts FROM orders",
    );
    res.json({ ...row, sales: Number(row.sales) });
  });
}
