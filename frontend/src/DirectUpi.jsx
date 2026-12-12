import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { api, money } from "./api.js";
import { Modal } from "./ui.jsx";
import { PaymentLogo } from "./PaymentLogo.jsx";

export function DirectUpi({ payment, close, submitted }) {
  const [reference, setReference] = useState(payment.upi_reference || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [proof, setProof] = useState(null);
  const canvas = useRef(null);
  const params = new URLSearchParams({
    pa: payment.upi_payee,
    cu: "INR",
    am: (payment.amount / 100).toFixed(2),
    tr: payment.id.replaceAll("-", ""),
    tn: "Yume " + payment.id.slice(0, 8),
  });
  const uri = "upi://pay?" + params.toString().replaceAll("+", "%20");
  useEffect(() => {
    if (canvas.current)
      QRCode.toCanvas(canvas.current, uri, { width: 224, margin: 4 }).catch(
        () => setError("Use the payment app link or copy the UPI ID."),
      );
  }, [uri]);
  return (
    <Modal
      title="Direct UPI transfer"
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        {payment.customer_message
          ? "The studio requested more payment information: " +
            payment.customer_message
          : payment.upi_reference
          ? "Awaiting the studio’s bank confirmation."
          : "This is a real bank transfer. Check the recipient in your UPI app before paying."}
      </p>
      <div className="upi-recipient">
        <div className="upi-amount"><strong>{money(payment.amount, "INR")}</strong><PaymentLogo name="UPI" /></div>
        <span>
          {payment.upi_payee}
          <button
            type="button"
            className="text-btn"
            onClick={async () => {
              await navigator.clipboard?.writeText(payment.upi_payee);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy UPI ID"}
          </button>
        </span>
        <small>Order reference: {payment.id.toUpperCase()}</small>
      </div>
      {!payment.upi_reference && (
        <>
          <canvas
            className="upi-code"
            ref={canvas}
            aria-label="Scan with your UPI app"
          />
          <a className="primary upi-open" href={uri}>
            Open UPI app
          </a>
          <div className="upi-apps" aria-label="Compatible UPI applications">
            {["PhonePe", "Google Pay", "Paytm", "BHIM"].map((name) => (
              <span className="upi-app-logo" key={name}>
                <PaymentLogo name={name} />
              </span>
            ))}
          </div>
        </>
      )}
      <form
        className="form"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api("/upi/" + payment.id + "/reference", {
              method: "POST",
              body: { reference, proof },
            });
            await submitted();
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          12-digit bank reference (UTR)
          <input
            required
            inputMode="numeric"
            pattern="[0-9]{12}"
            maxLength={12}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </label>
        <label>
          Payment screenshot (optional)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) {
                setProof(null);
                return;
              }
              if (
                !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
                file.size > 5 * 1024 * 1024
              ) {
                setError("Choose a JPG, PNG or WebP image under 5 MB.");
                setProof(null);
                return;
              }
              const bitmap = await createImageBitmap(file);
              const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
              const canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.round(bitmap.width * scale));
              canvas.height = Math.max(1, Math.round(bitmap.height * scale));
              canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              bitmap.close();
              setProof({
                mime: "image/webp",
                name: file.name,
                data: canvas.toDataURL("image/webp", 0.82),
              });
              setError("");
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="secondary" disabled={busy}>
          {busy ? "Submitting…" : "Submit bank reference"}
        </button>
      </form>
    </Modal>
  );
}
