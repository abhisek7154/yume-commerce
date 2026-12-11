import assert from "node:assert/strict";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { PNG } from "pngjs";

const uri = process.argv[2];
const expectedPayee = process.env.UPI_EXPECTED_PAYEE;
assert.ok(uri?.startsWith("upi://pay?"), "Pass the generated UPI payment URI.");
assert.ok(expectedPayee, "Set UPI_EXPECTED_PAYEE for this verification.");
const png = PNG.sync.read(await QRCode.toBuffer(uri, { width: 360, margin: 4 }));
const decoded = jsQR(
  new Uint8ClampedArray(png.data),
  png.width,
  png.height,
  { inversionAttempts: "attemptBoth" },
);
assert.ok(decoded, "The generated QR image must be scannable.");

const fields = new URL(decoded.data).searchParams;
const result = {
  payee: fields.get("pa"),
  amount: fields.get("am"),
  currency: fields.get("cu"),
  orderReference: fields.get("tr"),
  payeeName: fields.get("pn"),
};
assert.equal(result.payee, expectedPayee);
assert.match(result.amount || "", /^\d+\.\d{2}$/);
assert.equal(result.currency, "INR");
assert.ok(result.orderReference);
console.log(JSON.stringify(result));
