import { randomUUID } from "node:crypto";
import { guard } from "./auth.js";
import { one } from "./db.js";
import { field, requireValue } from "./http.js";

const addressFields = `id,label,name,phone,street,city,region,
  postal_code AS "postalCode",country,is_default AS "isDefault"`;

export function normalizeDelivery(input) {
  const delivery = {};
  for (const [key, limit] of Object.entries({
    name: 100,
    phone: 30,
    street: 200,
    city: 100,
    region: 100,
    postalCode: 20,
    country: 80,
  }))
    delivery[key] = field(input, key, limit);
  requireValue(
    /^[+\d\s().-]+$/.test(delivery.phone) &&
      /^\d{7,15}$/.test(delivery.phone.replace(/\D/g, "")),
    400,
    "Enter a valid delivery phone number.",
  );
  if (delivery.country.toLowerCase() === "india")
    requireValue(
      /^[1-9]\d{5}$/.test(delivery.postalCode),
      400,
      "Enter a six-digit Indian PIN code.",
    );
  return delivery;
}

function addressInput(body) {
  const delivery = normalizeDelivery(body);
  const label = field(body, "label", 60);
  const isDefault = body.isDefault === undefined ? true : body.isDefault;
  requireValue(typeof isDefault === "boolean", 400, "Invalid default address.");
  return { ...delivery, label, isDefault };
}

function values(address) {
  return [
    address.label,
    address.name,
    address.phone,
    address.street,
    address.city,
    address.region,
    address.postalCode,
    address.country,
    address.isDefault,
  ];
}

export function addressRoutes(app, db) {
  app.get("/api/addresses", guard(), async (req, res) => {
    const result = await db.query(
      `SELECT ${addressFields} FROM addresses WHERE user_id=$1
       ORDER BY is_default DESC, created_at DESC`,
      [req.user.id],
    );
    res.json(result.rows);
  });

  app.post("/api/addresses", guard(), async (req, res) => {
    const address = addressInput(req.body);
    const result = await db.transaction(async (tx) => {
      if (address.isDefault)
        await tx.query(
          "UPDATE addresses SET is_default=false WHERE user_id=$1 AND is_default",
          [req.user.id],
        );
      const existing = await one(
        tx,
        `SELECT id FROM addresses WHERE user_id=$1 AND name=$2 AND phone=$3
          AND street=$4 AND city=$5 AND region=$6 AND postal_code=$7 AND country=$8
          LIMIT 1 FOR UPDATE`,
        [
          req.user.id,
          address.name,
          address.phone,
          address.street,
          address.city,
          address.region,
          address.postalCode,
          address.country,
        ],
      );
      const params = values(address);
      if (existing) {
        return {
          created: false,
          address: await one(
            tx,
            `UPDATE addresses SET label=$1,name=$2,phone=$3,street=$4,city=$5,
              region=$6,postal_code=$7,country=$8,is_default=$9,updated_at=now()
              WHERE id=$10 AND user_id=$11 RETURNING ${addressFields}`,
            [...params, existing.id, req.user.id],
          ),
        };
      }
      return {
        created: true,
        address: await one(
          tx,
          `INSERT INTO addresses(id,user_id,label,name,phone,street,city,region,
            postal_code,country,is_default)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            RETURNING ${addressFields}`,
          [randomUUID(), req.user.id, ...params],
        ),
      };
    });
    res.status(result.created ? 201 : 200).json(result.address);
  });

  app.put("/api/addresses/:id", guard(), async (req, res) => {
    const address = addressInput(req.body);
    const updated = await db.transaction(async (tx) => {
      const current = await one(
        tx,
        "SELECT id FROM addresses WHERE id=$1 AND user_id=$2 FOR UPDATE",
        [req.params.id, req.user.id],
      );
      requireValue(current, 404, "Address not found.");
      if (address.isDefault)
        await tx.query(
          "UPDATE addresses SET is_default=false WHERE user_id=$1 AND is_default",
          [req.user.id],
        );
      return one(
        tx,
        `UPDATE addresses SET label=$1,name=$2,phone=$3,street=$4,city=$5,
          region=$6,postal_code=$7,country=$8,is_default=$9,updated_at=now()
          WHERE id=$10 AND user_id=$11 RETURNING ${addressFields}`,
        [...values(address), req.params.id, req.user.id],
      );
    });
    requireValue(updated, 404, "Address not found.");
    res.json(updated);
  });

  app.delete("/api/addresses/:id", guard(), async (req, res) => {
    await db.transaction(async (tx) => {
      const deleted = await one(
        tx,
        "DELETE FROM addresses WHERE id=$1 AND user_id=$2 RETURNING is_default",
        [req.params.id, req.user.id],
      );
      requireValue(deleted, 404, "Address not found.");
      if (deleted.is_default)
        await tx.query(
          `UPDATE addresses SET is_default=true WHERE id=(
            SELECT id FROM addresses WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 1
          )`,
          [req.user.id],
        );
    });
    res.sendStatus(204);
  });
}
