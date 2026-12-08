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
