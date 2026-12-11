import { randomBytes, randomUUID } from "node:crypto";
import { checkPassword, hashPassword } from "./passwords.js";
import { one } from "./db.js";

import pieces from "../../shared/collection.json" with { type: "json" };
export { default as categories } from "../../shared/categories.json" with { type: "json" };

export async function seed(db, settings) {
  if (!settings.demo) {
    if (
      typeof settings.adminEmail !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.adminEmail.trim()) ||
      typeof settings.adminPassword !== "string" ||
      settings.adminPassword.length < 12 ||
      settings.adminPassword.length > 128
    )
      throw new Error(
        "Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD between 12 and 128 characters for a private installation.",
      );
  }
  await db.transaction(async (tx) => {
    const first = await one(
      tx,
      "INSERT INTO installation VALUES ('catalog-v1') ON CONFLICT DO NOTHING RETURNING key",
    );
    async function add(name, email, role, password, enabled = true) {
      const id = randomUUID();
      await tx.query(
        "INSERT INTO users(id,name,email,role,password_hash,enabled) VALUES ($1,$2,$3,$4,$5,$6)",
        [id, name, email, role, await hashPassword(password), enabled],
      );
      return id;
    }
    const locked = () => randomBytes(32).toString("hex");
    async function addProductionPainting(ownerId) {
      if (!settings.production) return;
      const migration = await one(
        tx,
        "INSERT INTO installation VALUES ('production-painting-v1') ON CONFLICT DO NOTHING RETURNING key",
      );
      if (!migration) return;
      await tx.query(
        "INSERT INTO products(id,owner_id,name,category,description,material,price,image,position,dimensions) VALUES($1,$2,$3,'Paintings',$4,$5,100,$6,9,$7)",
        [
          "d82a02e7-9e37-4821-9905-5830f6ff21c5",
          ownerId,
          "Moon Over Still Water",
          "A quiet moon hangs above a deep blue inlet, with distant hills and a small vermilion shore light.",
          "Ink wash and mineral pigment on handmade paper",
          "/images/moon-over-still-water.svg",
          "21 × 29.7 cm",
        ],
      );
    }
    const demoPassword = "YumeDemo24!";
    let studio;
    let curator;
    if (settings.demo) {
      if (!first) return;
      curator = await add(
        "Studio Admin",
        "admin@yume.example",
        "admin",
        demoPassword,
      );
      await add("Alex Morgan", "buyer@yume.example", "user", demoPassword);
    } else {
      const email = settings.adminEmail.trim().toLowerCase();
      const existing = await one(
        tx,
        "SELECT id,password_hash FROM users WHERE email=$1",
        [email],
      );
      if (!existing) {
        curator = await add(
          "Studio Admin",
          email,
          "admin",
          settings.adminPassword,
        );
      } else {
        curator = existing.id;
        const passwordMatches = await checkPassword(
          settings.adminPassword,
          existing.password_hash,
        );
        if (!passwordMatches) {
          await tx.query(
            "UPDATE users SET name='Studio Admin',role='admin',password_hash=$1,enabled=true WHERE id=$2",
            [await hashPassword(settings.adminPassword), existing.id],
          );
          await tx.query("DELETE FROM sessions WHERE user_id=$1", [
            existing.id,
          ]);
        } else {
          await tx.query(
            "UPDATE users SET name='Studio Admin',role='admin',enabled=true WHERE id=$1",
            [existing.id],
          );
        }
      }
      await tx.query(
        `DELETE FROM sessions WHERE user_id IN (
          SELECT id FROM users
          WHERE (role='admin' AND email<>$1)
            OR (email IN ('admin@yume.example','sales@yume.example','buyer@yume.example') AND email<>$1)
        )`,
        [email],
      );
      await tx.query(
        `UPDATE users SET role='user',enabled=false
         WHERE email IN ('admin@yume.example','sales@yume.example','buyer@yume.example') AND email<>$1`,
        [email],
      );
      await tx.query(
        "UPDATE users SET role='user' WHERE role='admin' AND email<>$1",
        [email],
      );
      if (!first) {
        await addProductionPainting(curator);
        return;
      }
    }
    studio = await add(
      "Yume Studio",
      settings.demo ? "sales@yume.example" : "studio@yume.invalid",
      "sales",
      settings.demo ? demoPassword : locked(),
      settings.demo,
    );
    for (const [i, piece] of pieces.entries()) {
      const { name, category, material, description, price, image } = piece;
      await tx.query(
        "INSERT INTO products(id,owner_id,name,category,material,description,price,image,position,dimensions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [
          randomUUID(),
          i === 4 ? curator : studio,
          name,
          category,
          material,
          description,
          price,
          image,
          i + 1,
          piece.dimensions || "",
        ],
      );
    }
    await addProductionPainting(curator);
  });
}
