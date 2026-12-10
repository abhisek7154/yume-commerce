import { guard } from "./auth.js";
import { one } from "./db.js";
import { integer, requireValue } from "./http.js";

export async function bag(db, userId) {
  const cart = (
    await db.query(
      "SELECT p.*,c.quantity FROM cart c JOIN products p ON p.id=c.product_id WHERE c.user_id=$1 AND active ORDER BY position,p.id",
      [userId],
    )
  ).rows;
  const wishlist = (
    await db.query(
      "SELECT p.* FROM wishlist w JOIN products p ON p.id=w.product_id WHERE w.user_id=$1 AND active ORDER BY position,p.id",
      [userId],
    )
  ).rows;
  return { cart, wishlist };
}
export function bagRoutes(app, db) {
  app.get("/api/bag", guard(), async (req, res) =>
    res.json(await bag(db, req.user.id)),
  );
  app.post("/api/bag/import", guard(), async (req, res) => {
    const { importId, items } = req.body;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    requireValue(
      uuid.test(importId) && Array.isArray(items) && items.length <= 100,
      400,
      "Invalid shopping bag.",
    );
    const ids = new Set();
    for (const item of items) {
      requireValue(
        item && uuid.test(item.id) && !ids.has(item.id),
        400,
        "Invalid bag item.",
      );
      integer(item.quantity, 1, 99, "quantity");
      ids.add(item.id);
    }
    const user = req.user.id;
    const result = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
      const first = await one(
        tx,
        "INSERT INTO guest_cart_imports VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING import_id",
        [user, importId],
      );
      if (first) {
        for (const item of items) {
          await tx.query(
            `INSERT INTO cart(user_id, product_id, quantity)
             SELECT $1, id, $3 FROM products WHERE id=$2 AND active
             ON CONFLICT(user_id, product_id) DO UPDATE SET quantity=LEAST(99,cart.quantity+excluded.quantity)`,
            [user, item.id, item.quantity],
          );
        }
      }
      return bag(tx, user);
    });
    res.json(result);
  });
  app.put("/api/bag/:kind/:id", guard(), async (req, res) => {
    const { kind, id } = req.params,
      user = req.user.id;
    requireValue(["cart", "wishlist"].includes(kind), 404, "Unknown list.");
    const value = integer(
      req.body.quantity,
      0,
      kind === "cart" ? 99 : 1,
      "quantity",
    );
    await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
      if (!value) {
        await tx.query(
          "DELETE FROM " + kind + " WHERE user_id=$1 AND product_id=$2",
          [user, id],
        );
        return;
      }
      requireValue(
        await one(
          tx,
          "SELECT id FROM products WHERE id=$1 AND active FOR SHARE",
          [id],
        ),
        404,
        "This piece is no longer available.",
      );
      if (kind === "cart")
        await tx.query(
          "INSERT INTO cart VALUES ($1,$2,$3) ON CONFLICT(user_id,product_id) DO UPDATE SET quantity=excluded.quantity",
          [user, id, value],
        );
      else
        await tx.query(
          "INSERT INTO wishlist VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [user, id],
        );
    });
    res.json(await bag(db, user));
  });
}
