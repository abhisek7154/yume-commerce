import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;
export const config = {
  port: Number(env.PORT || 4000),
  origin: env.FRONTEND_ORIGIN || "http://localhost:5173",
  databaseUrl: env.DATABASE_URL,
  localData: env.LOCAL_DATA_DIR || "./data",
  production: env.NODE_ENV === "production",
  demo:
    env.DEMO_ACCOUNTS === "true" ||
    (!env.DEMO_ACCOUNTS && env.NODE_ENV !== "production"),
  upiPayee: env.UPI_PAYEE_VPA?.trim() || "8249090782@ybl",
  paymentMode: env.PAYMENT_MODE || "demo",
  stripeSecretKey: env.STRIPE_SECRET_KEY,
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
  adminEmail: env.ADMIN_EMAIL,
  adminPassword: env.ADMIN_PASSWORD,
  cloud: env.CLOUDINARY_CLOUD_NAME,
  cloudKey: env.CLOUDINARY_API_KEY,
  cloudSecret: env.CLOUDINARY_API_SECRET,
};
