import React, { useEffect, useState } from "react";
import { Check, Clock3, ReceiptText } from "lucide-react";
import { api, money } from "./api.js";
import { Orders } from "./Studio.jsx";
import { PaymentLogo } from "./PaymentLogo.jsx";
import { Empty } from "./ui.jsx";

export function OrderReceipt({ ready, user, signIn, go }) {
  const params = new URLSearchParams(location.search);
  const orderId = params.get("order");
  const transferId = params.get("transfer");
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user || (!orderId && !transferId)) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    async function load() {
      let id = orderId;
      if (!id) {
        const payments = await api("/payments", options);
        const transfer = payments.find(
          (p) => p.id === transferId && p.provider === "upi",
        );
        if (!transfer) return {};
        if (!transfer.order_id) return { transfer };
        id = transfer.order_id;
      }
      const orders = await api("/orders?view=mine", options);
      return { order: orders.find((o) => o.id === id) };
    }
    setError("");
    load()
      .then((result) => {
        if (!controller.signal.aborted) setRecord(result);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [user, orderId, transferId, attempt]);

  if (!ready) return <p role="status">Loading your receipt…</p>;
  if (!user)
    return (
      <Empty
        icon={ReceiptText}
        title="Your order receipt"
        detail="Sign in to the account used at checkout."
        action="Sign in"
        go={signIn}
      />
    );
  if (error)
    return (
      <Empty
        icon={ReceiptText}
        title="Couldn’t load your receipt"
        detail={error}
        action="Try again"
        go={() => setAttempt((n) => n + 1)}
      />
    );
  if (!record && (orderId || transferId))
    return <p role="status">Loading your receipt…</p>;
  const order = record?.order;
  const transfer = record?.transfer;
  if (!order && !transfer)
    return (
      <Empty
        icon={ReceiptText}
        title="Receipt unavailable"
        detail="You can find this account’s purchases in My orders."
        action="My orders"
        go={() => go("orders")}
      />
    );

  const title = order
    ? "Your order receipt"
    : transfer.status === "rejected"
      ? "Transfer declined"
      : transfer.status === "pending_verification"
        ? "Awaiting bank confirmation"
        : "Transfer details needed";
  const Icon = order ? Check : Clock3;
  return (
    <section className="receipt-page" aria-labelledby="receipt-title">
      <header className="receipt-heading">
        <span className="receipt-emblem" aria-hidden="true">
          <Icon />
        </span>
        <h1 id="receipt-title">{title}</h1>
      </header>
      {order ? (
        <Orders rows={[order]} />
      ) : (
        <article className="order transfer-receipt">
          <div className="order-head">
            <div>
              <small>Transfer reference</small>
              <h3>#{transfer.id.slice(0, 8).toUpperCase()}</h3>
            </div>
            <PaymentLogo name="UPI" />
          </div>
          <p>
            {transfer.customer_message ||
              transfer.failure_reason ||
              (transfer.status === "pending_verification"
                ? "The studio will check your bank reference before preparing your order."
                : "Open My orders to review this transfer.")}
          </p>
          {transfer.upi_reference && (
            <div className="transfer-line">
              <span>Bank reference</span>
              <b>{transfer.upi_reference}</b>
            </div>
          )}
          <div className="order-total">
            <span>Transfer amount</span>
            <b>{money(transfer.amount, transfer.currency)}</b>
          </div>
        </article>
      )}
      <div className="receipt-actions">
        <button className="primary" onClick={() => go("orders")}>
          My orders
        </button>
        <button className="secondary" onClick={() => go("shop")}>
          Continue shopping
        </button>
      </div>
    </section>
  );
}
