import { randomBytes, randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { checkPassword, hashPassword, digest } from "./passwords.js";
import { one } from "./db.js";
import { field, requireValue } from "./http.js";

const publicFields = "id,name,email,role";
export function guard(...roles) {
  return (req, res, next) => {
    requireValue(req.user, 401, "Sign in to continue.");
    requireValue(
      !roles.length || roles.includes(req.user.role),
      403,
      "Your account does not have permission for this action.",
    );
    next();
  };
}
export function authRoutes(app, db, settings) {
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 80,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts. Please try again later." },
  });
  app.use("/api", async (req, res, next) => {
    const token = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{64})$/,
    )?.[1];
    if (token) {
      req.sessionHash = digest(token);
      req.user = await one(
        db,
        "SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE digest=$1 AND expires_at>now() AND enabled",
        [req.sessionHash],
      );
    }
    next();
  });
  async function session(user, res) {
    const token = randomBytes(32).toString("hex");
    await db.query(
      "INSERT INTO sessions VALUES ($1,$2,now()+interval '2 days')",
      [digest(token), user.id],
    );
    res.json({ user, token });
  }
  app.post("/api/auth/register", limit, async (req, res) => {
    const name = field(req.body, "name", 80),
      email = field(req.body, "email", 254).toLowerCase();
    const password = req.body.password;
    requireValue(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      400,
      "Please enter a valid email address.",
    );
    requireValue(
      typeof password === "string" &&
        password.length >= 10 &&
        password.length <= 128,
      400,
      "Choose a password between 10 and 128 characters.",
    );
    const user = await one(
      db,
      "INSERT INTO users(id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,'user') ON CONFLICT(email) DO NOTHING RETURNING " +
        publicFields,
      [randomUUID(), name, email, await hashPassword(password)],
    );
    requireValue(user, 409, "An account with this email already exists.");
    res.status(201);
    await session(user, res);
  });
  app.post("/api/auth/login", limit, async (req, res) => {
    const email = field(req.body, "email", 254).toLowerCase();
    const password = req.body.password;
    requireValue(
      typeof password === "string" && password.length <= 128,
      400,
      "Please enter your password.",
    );
    const row = await one(
      db,
      "SELECT * FROM users WHERE email=$1 AND enabled",
      [email],
    );
    requireValue(
      row && (await checkPassword(password, row.password_hash)),
      401,
      "Email or password is incorrect.",
    );
    const { id, name, role } = row;
    await session({ id, name, email, role }, res);
  });
  app.get("/api/auth/me", guard(), (req, res) => res.json(req.user));
  app.post("/api/auth/logout", guard(), async (req, res) => {
    await db.query("DELETE FROM sessions WHERE digest=$1", [req.sessionHash]);
    res.sendStatus(204);
  });
  app.get("/api/admin/users", guard("admin"), async (req, res) => {
    res.json(
      (
        await db.query(
          "SELECT " + publicFields + ",enabled FROM users ORDER BY name",
        )
      ).rows,
    );
  });
  app.patch("/api/admin/users/:id", guard("admin"), async (req, res) => {
    requireValue(
      req.params.id !== req.user.id,
      409,
      "You cannot change your own access.",
    );
    const { role, enabled } = req.body;
    requireValue(
      ["admin", "sales", "user"].includes(role) && typeof enabled === "boolean",
      400,
      "Choose a valid role and account state.",
    );
    requireValue(
      settings.demo || role !== "admin",
      400,
      "This private installation has one administrator.",
    );
    const user = await db.transaction(async (tx) => {
      const result = await one(
        tx,
        "UPDATE users SET role=$1,enabled=$2 WHERE id=$3 RETURNING " +
          publicFields +
          ",enabled",
        [role, enabled, req.params.id],
      );
      if (!enabled)
        await tx.query("DELETE FROM sessions WHERE user_id=$1", [
          req.params.id,
        ]);
      return result;
    });
    requireValue(user, 404, "Account not found.");
    res.json(user);
  });
}
