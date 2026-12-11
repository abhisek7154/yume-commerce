import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { one } from "./db.js";
import { guard } from "./auth.js";
import { categories } from "./seed.js";
import { field, integer, requireValue } from "./http.js";
import { prices } from "../../shared/pricing.mjs";

export function catalogRoutes(app, db, settings) {
  const manage = guard("sales", "admin");
  app.get("/api/images/:id", async (req, res) => {
    const photo = await one(
      db,
      "SELECT bytes FROM catalog_images WHERE id=$1",
      [req.params.id],
    );
    requireValue(photo, 404, "Image not found.");
    res
      .set("Cache-Control", "public, max-age=31536000, immutable")
      .set("Cross-Origin-Resource-Policy", "cross-origin")
      .type("image/webp")
      .send(Buffer.from(photo.bytes));
  });
  app.get("/api/catalog", async (req, res) => {
    const {
      q = "",
      category,
      min,
      max,
      sort = "featured",
      currency = "INR",
    } = req.query;
    requireValue(
      typeof currency === "string" && Object.hasOwn(prices, currency),
      400,
      "Unknown currency.",
    );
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
          "GREATEST(1, ROUND(price * " +
            param(prices[currency].multiplier) +
            "::numeric)) " +
            op +
            " " +
            param(Math.round(Number(value) * 10 ** prices[currency].digits)),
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
    if (!(settings.cloud && settings.cloudKey && settings.cloudSecret))
      return res.json({ storage: "database" });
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
  async function fields(tx, body, previous, actor) {
    const name = field(body, "name", 100),
      category = field(body, "category"),
      material = field(body, "material", 100),
      description = field(body, "description", 1800);
    requireValue(
      categories.includes(category),
      400,
      "Choose a catalog category.",
    );
    const price = integer(body.price, 100, 100000000, "price");
    const dimensions =
      category === "Paintings"
        ? (body.dimensions ?? previous?.dimensions ?? "")
        : "";
    requireValue(
      typeof dimensions === "string" && dimensions.length <= 80,
      400,
      "Enter dimensions in 80 characters or fewer.",
    );
    const existing = previous
      ? [previous.image, ...(previous.gallery || [])]
      : [];
    const image = await storeImage(tx, body, existing, actor);
    let gallery = previous?.gallery || [];
    if (body.gallery !== undefined) {
      requireValue(
        Array.isArray(body.gallery) && body.gallery.length <= 3,
        400,
        "Choose up to three additional photographs.",
      );
      gallery = [];
      for (const entry of body.gallery) {
        const photo = typeof entry === "string" ? { image: entry } : entry;
        requireValue(
          photo && typeof photo === "object",
          400,
          "Invalid gallery photograph.",
        );
        const url = await storeImage(tx, photo, existing, actor);
        requireValue(
          url !== image && !gallery.includes(url),
          400,
          "Choose different photographs for each view.",
        );
        gallery.push(url);
      }
    }
    return [
      name,
      category,
      material,
      description,
      price,
      image,
      dimensions.trim(),
      JSON.stringify(gallery),
    ];
  }
  async function storeImage(tx, body, existing, actor) {
    let image;
    if (body.photoData !== undefined) {
      requireValue(
        typeof body.photoData === "string" && body.photoData.length <= 1400000,
        400,
        "Choose a smaller photograph.",
      );
      const bytes = Buffer.from(body.photoData, "base64");
      requireValue(
        bytes.length >= 20 &&
          bytes.toString("ascii", 0, 4) === "RIFF" &&
          bytes.readUInt32LE(4) === bytes.length - 8 &&
          bytes.toString("ascii", 8, 12) === "WEBP" &&
          ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)),
        400,
        "Choose a valid WebP photograph.",
      );
      const id = randomUUID();
      await tx.query("INSERT INTO catalog_images(id, bytes) VALUES ($1,$2)", [
        id,
        bytes,
      ]);
      image = "/api/images/" + id;
    } else {
      image = field(body, "image", 600);
    }
    if (!body.photoData && !existing.includes(image)) {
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
    return image;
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
    const product = await db.transaction(async (tx) => {
      const args = await fields(tx, req.body, null, req.user.id);
      return one(
        tx,
        "INSERT INTO products(name,category,material,description,price,image,dimensions,gallery,id,owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
        [...args, randomUUID(), req.user.id],
      );
    });
    res.status(201).json(product);
  });
  app.put("/api/products/:id", manage, async (req, res) => {
    res.json(
      await db.transaction(async (tx) => {
        const old = await owned(tx, req.params.id, req.user);
        return one(
          tx,
          "UPDATE products SET name=$1,category=$2,material=$3,description=$4,price=$5,image=$6,dimensions=$7,gallery=$8 WHERE id=$9 RETURNING *",
          [...(await fields(tx, req.body, old, req.user.id)), old.id],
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
