import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64);
  return salt + ":" + key.toString("hex");
}
export async function checkPassword(password, encoded) {
  const [salt, key] = encoded.split(":");
  const candidate = await derive(password, salt, 64);
  return timingSafeEqual(Buffer.from(key, "hex"), candidate);
}
export const digest = (token) =>
  createHash("sha256").update(token).digest("hex");
