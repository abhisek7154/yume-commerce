import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "./passwords.js";
import { one } from "./db.js";

import pieces from "../../shared/collection.json" with { type: "json" };
export const categories = [...new Set(pieces.map((p) => p.category))];

export async function seed(db, settings) {
  await db.transaction(async (tx) => {
    const first = await one(
      tx,
      "INSERT INTO installation VALUES ('catalog-v1') ON CONFLICT DO NOTHING RETURNING key",
    );
    if (!first) return;
    async function add(name, email, role, password, enabled = true) {
      const id = randomUUID();
      await tx.query(
        "INSERT INTO users(id,name,email,role,password_hash,enabled) VALUES ($1,$2,$3,$4,$5,$6)",
        [id, name, email, role, await hashPassword(password), enabled],
      );
      return id;
    }
    const locked = () => randomBytes(32).toString("hex");
    const demoPassword = "YumeDemo24!";
    const studio = await add(
      "Yume Studio",
      settings.demo ? "sales@yume.example" : "studio@yume.invalid",
      "sales",
      settings.demo ? demoPassword : locked(),
      settings.demo,
    );
    let curator;
    if (settings.demo) {
      curator = await add(
        "Studio Admin",
        "admin@yume.example",
        "admin",
        demoPassword,
      );
      await add("Alex Morgan", "buyer@yume.example", "user", demoPassword);
    } else {
      if (
        !settings.adminEmail ||
        !settings.adminPassword ||
        settings.adminPassword.length < 12
      )
        throw new Error(
          "Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters for the first start.",
        );
      curator = await add(
        "Studio Admin",
        settings.adminEmail.trim().toLowerCase(),
        "admin",
        settings.adminPassword,
      );
    }
    for (const [i, piece] of pieces.entries()) {
      const { name, category, material, description, price, image } = piece;
      await tx.query(
        "INSERT INTO products(id,owner_id,name,category,material,description,price,image,position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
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
        ],
      );
    }
  });
}
