import { guard } from "./auth.js";
import { one } from "./db.js";
import { requireValue } from "./http.js";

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
      `SELECT o.id,o.created_at,o.status,o.demo_method,
      COALESCE(o.payment_mode, CASE WHEN left(o.payment_id,9)='demo_pay_' THEN 'demo'
        WHEN left(o.payment_id,3)='pi_' THEN 'stripe-test' ELSE 'razorpay' END) AS payment_mode,
      SUM(i.price::bigint*i.quantity)::text AS total,
      json_agg(json_build_object('name',i.name,'image',i.image,'quantity',i.quantity,'price',i.price) ORDER BY i.name) AS items
      FROM orders o JOIN order_items i ON o.id=i.order_id WHERE ` +
        where +
        " GROUP BY o.id ORDER BY o.created_at DESC",
      role === "admin" ? [] : [id],
    );
    res.json(data.rows.map((row) => ({ ...row, total: Number(row.total) })));
  });
  app.patch("/api/orders/:id", guard("admin"), async (req, res) => {
    const { status } = req.body;
    requireValue(
      ["Processing", "Shipped", "Delivered"].includes(status),
      400,
      "Invalid order status.",
    );
    const order = await one(
      db,
      "UPDATE orders SET status=$1 WHERE id=$2 RETURNING id,status",
      [status, req.params.id],
    );
    requireValue(order, 404, "Order not found.");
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
