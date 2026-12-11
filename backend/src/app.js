import express from "express";
import cors from "cors";
import helmet from "helmet";
import { authRoutes } from "./auth.js";
import { addressRoutes } from "./addresses.js";
import { catalogRoutes } from "./catalog.js";
import { bagRoutes } from "./bag.js";
import { orderRoutes } from "./orders.js";
import { paymentMode, paymentRoutes, razorpay } from "./payments.js";
import { checkoutCurrencies } from "../../shared/pricing.mjs";

export function createApp(db, settings) {
  const gateway = razorpay(settings);
  const app = express();
  if (settings.production) app.set("trust proxy", 1);
  app.use(helmet(), cors({ origin: settings.origin }));
  app.use(
    "/api/webhooks/stripe",
    express.raw({ type: "application/json", limit: "1mb" }),
  );
  app.use("/api/products", express.json({ limit: "5600kb" }));
  app.use(express.json({ limit: "6mb" }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/health", async (req, res) => {
    await db.query("SELECT 1");
    res.json({ status: "ok" });
  });
  app.get("/api/settings", (req, res) =>
    res.json({
      demoAccounts: settings.demo,
      directUpi: Boolean(settings.upiPayee && !settings.demo),
      paymentMode: paymentMode(settings),
      currencies: checkoutCurrencies(paymentMode(settings)),
    }),
  );
  authRoutes(app, db, settings);
  addressRoutes(app, db);
  catalogRoutes(app, db, settings);
  bagRoutes(app, db);
  paymentRoutes(app, db, gateway);
  orderRoutes(app, db);
  app.use((req, res) => res.status(404).json({ error: "Page not found." }));
  app.use((error, req, res, next) => {
    const status = error.status || (error.code === "22P02" ? 400 : 500);
    if (status >= 500 && !error.status) console.error(error.message);
    res.status(status).json({
      error:
        status === 500
          ? "An unexpected error occurred. Please try again."
          : error.code === "22P02"
            ? "Invalid identifier."
            : error.message,
    });
  });
  return app;
}
