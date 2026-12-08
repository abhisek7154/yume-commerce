import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "./passwords.js";
import { one } from "./db.js";

export const categories = [
  "Lighting",
  "Furniture",
  "Ceramics",
  "Textiles",
  "Objects",
];
const pieces = [
  [
    "Halo Paper Pendant",
    "Lighting",
    "Washi paper",
    "An airy sphere of ribbed paper diffuses light into a soft, even glow. Suspend it above a reading chair or a small dining table.",
    480000,
    "halo",
  ],
  [
    "Frame Lounge Chair",
    "Furniture",
    "Oak & linen",
    "Generous linen cushions rest on an exposed oak frame. A low seat and gently angled back invite a slower afternoon.",
    2450000,
    "frame",
  ],
  [
    "Rill Terracotta Vase",
    "Ceramics",
    "Unglazed terracotta",
    "Fine ridges trace the curve of this terracotta vessel. Display it on its own or fill it with a few dried stems.",
    265000,
    "rill",
  ],
  [
    "Moss Linen Throw",
    "Textiles",
    "Washed linen",
    "A soft olive throw with a relaxed weave and a short fringed edge. Fold it across the foot of a bed or over a favourite chair.",
    390000,
    "moss",
  ],
  [
    "Quarry Footed Bowl",
    "Objects",
    "Natural travertine",
    "A shallow bowl carved from pale, porous stone. Its low foot lifts the profile just above the tabletop.",
    340000,
    "quarry",
  ],
  [
    "Dome Table Lamp",
    "Lighting",
    "Lacquered metal",
    "A rounded shade and compact base in glossy rust red. A warm pool of light for a bedside or a desk.",
    620000,
    "dome",
  ],
];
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
      const [name, category, material, description, price, slug] = piece;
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
          "/images/" + slug + ".webp",
          i + 1,
        ],
      );
    }
  });
}
