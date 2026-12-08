import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { one } from "./db.js";
import { guard } from "./auth.js";
import { categories } from "./seed.js";
import { field, integer, requireValue } from "./http.js";

export function catalogRoutes(app, db, settings) {
  const manage = guard("sales", "admin");
  app.get("/api/catalog", async (req, res) => {
    const { q = "", category, min, max, sort = "featured" } = req.query;
    const filters = ["active"],
      args = [];
    const param = (value) => {
      args.push(value);
      return "$" + args.length;
    };
    requireValue(
      typeof q === "string" && q.length <= 180,
      400,
      "Search is too long.",
    );
    if (q.trim()) {
      const keyword = param(q.trim());
      filters.push(
        "strpos(lower(name || ' ' || material || ' ' || category),lower(" +
          keyword +
          "))>0",
      );
    }
    if (category) {
      requireValue(categories.includes(category), 400, "Unknown category.");
      filters.push("category=" + param(category));
    }
    for (const [value, op] of [
      [min, ">="],
      [max, "<="],
    ]) {
      if (value !== undefined && value !== "") {
        requireValue(
          typeof value === "string" && /^\d{1,8}(\.\d{1,2})?$/.test(value),
          400,
          "Enter a valid price in rupees.",
        );
        filters.push(
          "price::bigint " + op + " " + param(Math.round(Number(value) * 100)),
        );
      }
    }
    requireValue(
      !min || !max || Number(min) <= Number(max),
      400,
      "Minimum price exceeds maximum price.",
    );
    const orders = new Map([
      ["featured", "position,created_at DESC"],
      ["low", "price ASC"],
      ["high", "price DESC"],
      ["new", "created_at DESC"],
    ]);
    requireValue(orders.has(sort), 400, "Unknown sort order.");
    const products = await db.query(
      "SELECT * FROM products WHERE " +
        filters.join(" AND ") +
        " ORDER BY " +
        orders.get(sort) +
        ",id",
      args,
    );
    res.json({ products: products.rows, categories });
  });
  app.get("/api/manage/products", manage, async (req, res) => {
    res.json(
      (
        await db.query(
          "SELECT * FROM products WHERE active AND ($1='admin' OR owner_id=$2) ORDER BY position,created_at DESC",
          [req.user.role, req.user.id],
        )
      ).rows,
    );
  });
  app.post("/api/uploads/sign", manage, (req, res) => {
    requireValue(
      settings.cloud && settings.cloudKey && settings.cloudSecret,
      503,
      "Cloudinary is not configured. Add the Cloudinary settings to enable uploads.",
    );
    const params = {
      allowed_formats: "jpg,jpeg,png,webp",
      folder: "yume/" + req.user.id,
      overwrite: "false",
      public_id: randomUUID(),
      timestamp: String(Math.floor(Date.now() / 1000)),
    };
    const canonical = Object.keys(params)
      .sort()
      .map((key) => key + "=" + params[key])
      .join("&");
    res.json({
      url:
        "https://api.cloudinary.com/v1_1/" + settings.cloud + "/image/upload",
      params: {
        ...params,
        api_key: settings.cloudKey,
        signature: createHash("sha1")
          .update(canonical + settings.cloudSecret)
          .digest("hex"),
      },
    });
  });
  function fields(body, previous, actor) {
    const name = field(body, "name", 100),
      category = field(body, "category"),
      material = field(body, "material", 100),
      description = field(body, "description", 1800);
    requireValue(
      categories.includes(category),
      400,
      "Choose a catalog category.",
    );
    const price = integer(body.price, 100, 100000000, "price"),
      image = field(body, "image", 600);
    if (image !== previous?.image) {
      let url;
      try {
        url = new URL(image);
      } catch {}
      const prefix = "/" + settings.cloud + "/image/upload/";
      const receipt = body.upload;
      requireValue(
        settings.cloudSecret &&
          receipt &&
          typeof receipt.public_id === "string" &&
          receipt.public_id.startsWith("yume/" + actor + "/") &&
          Number.isSafeInteger(receipt.version) &&
          /^[a-f0-9]{40}$/.test(receipt.signature),
        400,
        "Choose an image uploaded through the product form.",
      );
      const proof = createHash("sha1")
        .update(
          "public_id=" +
            receipt.public_id +
            "&version=" +
            receipt.version +
            settings.cloudSecret,
        )
        .digest();
      const pathWithoutExtension = url?.pathname.replace(/\.[a-z]+$/i, "");
      requireValue(
        settings.cloud &&
          url?.origin === "https://res.cloudinary.com" &&
          timingSafeEqual(proof, Buffer.from(receipt.signature, "hex")) &&
          pathWithoutExtension ===
            prefix + "v" + receipt.version + "/" + receipt.public_id &&
          /\.(jpg|jpeg|png|webp)$/i.test(url.pathname),
        400,
        "Upload an image to this shop’s Cloudinary account.",
      );
    }
    return [name, category, material, description, price, image];
  }
  async function owned(tx, id, user) {
    const product = await one(
      tx,
      "SELECT * FROM products WHERE active AND id=$1 FOR UPDATE",
      [id],
    );
    requireValue(product, 404, "Product not found.");
    requireValue(
      user.role === "admin" || product.owner_id === user.id,
      403,
      "You can only manage your own products.",
    );
    return product;
  }
  app.post("/api/products", manage, async (req, res) => {
    const args = fields(req.body, null, req.user.id);
    res
      .status(201)
      .json(
        await one(
          db,
          "INSERT INTO products(name,category,material,description,price,image,id,owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
          [...args, randomUUID(), req.user.id],
        ),
      );
  });
  app.put("/api/products/:id", manage, async (req, res) => {
    res.json(
      await db.transaction(async (tx) => {
        const old = await owned(tx, req.params.id, req.user);
        return one(
          tx,
          "UPDATE products SET name=$1,category=$2,material=$3,description=$4,price=$5,image=$6 WHERE id=$7 RETURNING *",
          [...fields(req.body, old, req.user.id), old.id],
        );
      }),
    );
  });
  app.delete("/api/products/:id", manage, async (req, res) => {
    await db.transaction(async (tx) => {
      const p = await owned(tx, req.params.id, req.user);
      await tx.query("UPDATE products SET active=false WHERE id=$1", [p.id]);
      await tx.query("DELETE FROM cart WHERE product_id=$1", [p.id]);
      await tx.query("DELETE FROM wishlist WHERE product_id=$1", [p.id]);
    });
    res.sendStatus(204);
  });
}
