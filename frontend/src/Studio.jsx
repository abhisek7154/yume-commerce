import React, { useEffect, useState } from "react";
import {
  Boxes,
  ClipboardList,
  Plus,
  Pencil,
  Trash2,
  UsersRound,
  CreditCard,
} from "lucide-react";
import { api, imageSource, money, uploadImage } from "./api.js";
import { prices } from "../../shared/pricing.mjs";
import { fulfillmentStages as stages } from "../../shared/fulfillment.mjs";
import { categories } from "./Catalog.jsx";
import { Empty, IconButton, Modal } from "./ui.jsx";

import { DirectUpi } from "./DirectUpi.jsx";

const roleNames = { admin: "Admin", sales: "Sales person", user: "Buyer" };
const paymentLabels = {
  upi: "UPI transfer confirmed",
  demo: "Demo order · no charge",
  "stripe-test": "Stripe test payment",
  "stripe-live": "Paid with Stripe",
  test: "Razorpay test payment",
  live: "Paid with Razorpay",
  razorpay: "Razorpay payment",
};
const methodLabels = {
  upi: "UPI",
  card: "Card",
  netbanking: "Net banking",
  wallet: "Digital wallet",
  cod: "Cash on delivery",
  stripe: "Stripe Checkout",
};
const shortDate = (date) =>
  new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
export function Orders({ rows, admin, update, linkReceipts = false }) {
  if (!rows.length)
    return (
      <Empty
        icon={ClipboardList}
        title="No orders yet"
        detail="Completed checkouts appear here."
      />
    );
  return (
    <div className="orders">
      {rows.map((o) => (
        <article className="order" key={o.id}>
          <div className="order-head">
            <div>
              <small>
                {new Date(o.created_at).toLocaleDateString("en-IN", {
                  dateStyle: "long",
                })}
              </small>
              <h3>Order #{o.id.slice(0, 8).toUpperCase()}</h3>
            </div>
            {admin && o.payment_mode !== "stripe-test" ? (
              <select
                aria-label={"Order status " + o.id}
                value={o.status}
                onChange={(e) => update(o, e.target.value)}
              >
                {stages.map((s, i) => (
                  <option key={s} disabled={i < stages.indexOf(o.status)}>
                    {s}
                  </option>
                ))}
              </select>
            ) : (
              <span className="status">
                {o.payment_mode === "stripe-test" && o.status !== "Cancelled" ? "Test order" : o.status}
              </span>
            )}
          </div>
          {o.payment_mode !== "stripe-test" && stages.includes(o.status) && <ol className="fulfillment" aria-label="Order progress">
            {stages.map((stage, i) => {
              const date = { "Order Confirmed": o.created_at, Shipped: o.shipped_at, Delivered: o.delivered_at }[stage];
              return (
                <li
                  key={stage}
                  className={i <= stages.indexOf(o.status) ? "reached" : ""}
                  aria-current={stage === o.status ? "step" : undefined}
                >
                  {stage}
                  {date && <small>{shortDate(date)}</small>}
                </li>
              );
            })}
          </ol>}
          {o.items.map((p, i) => (
            <div className="order-item" key={i}>
              <img src={imageSource(p.image)} alt="" loading="lazy" />
              <span>
                {p.name}
                <small>Quantity {p.quantity}</small>
              </span>
              <b>{money(p.price * p.quantity, o.currency)}</b>
            </div>
          ))}
          <div className="order-payment-line">
            <span>Payment</span>
            <strong>{paymentLabels[o.payment_mode] || "Payment received"}{o.demo_method && " · " + methodLabels[o.demo_method]}</strong>
          </div>
          <div className="order-total">
            <span>Order total</span>
            <b>{money(o.total, o.currency)}</b>
          </div>
          {o.delivery && (
            <details className="order-delivery">
              <summary>Delivery details</summary>
              <address>
                <strong>{o.delivery.name}</strong>
                <br />
                {o.delivery.street}
                <br />
                {o.delivery.city}, {o.delivery.region} {o.delivery.postalCode}
                <br />
                {o.delivery.country}
                <br />
                {o.delivery.phone}
              </address>
            </details>
          )}
          {(o.carrier || o.tracking_number) && (
            <p className="tracking-ref">
              Shipment ·{" "}
              {[o.carrier, o.tracking_number].filter(Boolean).join(" · ")}
            </p>
          )}
          {linkReceipts && <a className="order-receipt-link" href={"/order-confirmation?order=" + encodeURIComponent(o.id)}>View receipt</a>}
          {admin && o.payment_mode !== "stripe-test" && (
            <details className="order-delivery">
              <summary>Edit shipment details</summary>
              <form
                className="form shipment-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  update(o, o.status, {
                    carrier: data.get("carrier"),
                    trackingNumber: data.get("trackingNumber"),
                  });
                }}
              >
                <label>
                  Carrier
                  <input
                    name="carrier"
                    defaultValue={o.carrier}
                    maxLength={100}
                  />
                </label>
                <label>
                  Tracking number
                  <input
                    name="trackingNumber"
                    defaultValue={o.tracking_number}
                    maxLength={100}
                  />
                </label>
                <button className="secondary">Save shipment</button>
              </form>
            </details>
          )}
        </article>
      ))}
    </div>
  );
}
function TransferRows({ payments, open }) {
  return (
    <ul className="transfer-list">
      {payments.map((payment) => {
        const items = payment.checkout_items || [];
        const title = items.map((item) => item.name).join(", ") || "UPI checkout";
        const status = payment.status === "rejected" ? "Transfer declined"
          : payment.customer_message ? "Details requested"
          : payment.upi_reference ? "Awaiting bank confirmation" : "No reference submitted";
        return (
          <li key={payment.id}>
            <div>
              <strong>{title}</strong>
              <small>{shortDate(payment.created_at)} · {status}</small>
              {payment.customer_message && <p>{payment.customer_message}</p>}
              {payment.failure_reason && <p>{payment.failure_reason}</p>}
            </div>
            <div className="transfer-action">
              <b>{money(payment.amount, "INR")}</b>
              {payment.status !== "rejected" && (
                <button type="button" className="text-btn" onClick={() => open(payment)}>
                  {payment.customer_message ? "Update details" : payment.upi_reference ? "View reference" : "View instructions"}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
function Payments({ rows, busy, refund, confirmUpi, reviewUpi }) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [history, setHistory] = useState({});
  const [historyErrors, setHistoryErrors] = useState({});
  const filtered = rows.filter((payment) => {
    const text = [
      payment.id,
      payment.order_id,
      payment.customer_name,
      payment.customer_email,
      payment.upi_reference,
      payment.transaction_id,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return (
      text.includes(query.trim().toLowerCase()) &&
      (statusFilter === "all" || payment.status === statusFilter)
    );
  });
  if (!rows.length)
    return (
      <Empty
        icon={CreditCard}
        title="No payment records yet"
        detail="Demo and Stripe checkout attempts appear here."
      />
    );
  return (
    <div className="payment-management">
      <div className="payment-filters">
        <label>
          Search payments
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Order, customer, UTR or payment ID"
          />
        </label>
        <label>
          Payment status
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="pending">Awaiting payment</option>
            <option value="pending_verification">Pending verification</option>
            <option value="succeeded">Payment verified</option>
            <option value="rejected">Payment rejected</option>
            <option value="failed">Payment failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </label>
      </div>
      {!filtered.length ? (
        <Empty
          icon={CreditCard}
          title="No matching payments"
          detail="Try a different search or status filter."
        />
      ) : (
      <div className="payment-list">
      {filtered.map((payment) => {
        const refunded = payment.refunds
          .filter((item) => item.status === "completed")
          .reduce((sum, item) => sum + item.amount, 0);
        const remaining = payment.amount - refunded;
        const digits = prices[payment.currency]?.digits ?? 2;
        const scale = 10 ** digits;
        return (
          <article className="payment-record" key={payment.id}>
            <div className="payment-record-head">
              <div>
                <small>
                  {payment.provider === "demo"
                    ? "DEMO · No money collected"
                    : payment.provider.toUpperCase() +
                      " · " +
                      payment.mode.toUpperCase() +
                      " MODE"}
                </small>
                <h3>{payment.transaction_id || "Payment record"}</h3>
                <span>
                  {payment.order_id
                    ? "Order #" + payment.order_id.slice(0, 8).toUpperCase()
                    : "No order created"}
                </span>
              </div>
              <div className="payment-record-total">
                <b>{money(payment.amount, payment.currency)}</b>
                <small>{payment.status}</small>
              </div>
            </div>
            <p>
              {payment.method.toUpperCase()} ·{" "}
              {new Date(payment.created_at).toLocaleString("en-IN")}
            </p>
            <p>
              Customer: {payment.customer_name} · {payment.customer_email}
            </p>
            <details>
              <summary>Associated order details</summary>
              <ul>
                {(payment.checkout_items || []).map((item) => (
                  <li key={item.id}>
                    {item.name} × {item.quantity}
                  </li>
                ))}
              </ul>
              {payment.delivery && (
                <address>
                  {payment.delivery.name}<br />
                  {payment.delivery.street}<br />
                  {payment.delivery.city}, {payment.delivery.region} {payment.delivery.postalCode}<br />
                  {payment.delivery.phone}
                </address>
              )}
            </details>
            {payment.provider === "upi" &&
              ["pending", "pending_verification"].includes(payment.status) &&
              (payment.upi_reference ? (
                <>
                <form
                  className="form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    confirmUpi(payment, {
                      reference: fields.get("bankRef"),
                      amount: Math.round(Number(fields.get("credited")) * 100),
                    });
                  }}
                >
                  <p>
                    Buyer reference {payment.upi_reference}. Check the credit to{" "}
                    {payment.upi_payee} before confirming.
                  </p>
                  <label>
                    Reference from bank statement
                    <input
                      name="bankRef"
                      required
                      pattern="[0-9]{12}"
                      inputMode="numeric"
                    />
                  </label>
                  <label>
                    Amount credited (INR)
                    <input
                      name="credited"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                    />
                  </label>
                  <button className="secondary" disabled={busy}>
                    Confirm bank credit and create order
                  </button>
                </form>
                {payment.has_upi_proof && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={async () => {
                      const token = sessionStorage.getItem("yume.token");
                      const response = await fetch(
                        "/api/admin/payments/" + payment.id + "/proof",
                        { headers: { Authorization: "Bearer " + token } },
                      );
                      if (!response.ok) return;
                      const blob = await response.blob();
                      window.open(URL.createObjectURL(blob), "_blank", "noopener");
                    }}
                  >
                    View uploaded payment proof
                  </button>
                )}
                <form
                  className="form payment-review"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    reviewUpi(payment, {
                      action: fields.get("action"),
                      reason: fields.get("reason"),
                      notes: fields.get("notes"),
                    });
                  }}
                >
                  <label>
                    Review action
                    <select name="action" defaultValue="request_info">
                      <option value="request_info">Request additional information</option>
                      <option value="reject">Reject payment</option>
                    </select>
                  </label>
                  <label>
                    Reason
                    <input name="reason" required maxLength={500} />
                  </label>
                  <label>
                    Internal verification notes
                    <textarea name="notes" maxLength={2000} defaultValue={payment.verification_notes || ""} />
                  </label>
                  <button className="secondary" disabled={busy}>Record review</button>
                </form>
                </>
              ) : (
                <p>Awaiting the buyer’s bank reference.</p>
              ))}
            <details
              onToggle={(event) => {
                if (!event.currentTarget.open || history[payment.id]) return;
                api("/admin/payments/" + payment.id + "/history")
                  .then((items) =>
                    setHistory((current) => ({ ...current, [payment.id]: items })),
                  )
                  .catch((error) =>
                    setHistoryErrors((current) => ({
                      ...current,
                      [payment.id]: error.message,
                    })),
                  );
              }}
            >
              <summary>Attempts, verification history and refunds</summary>
              {historyErrors[payment.id] && (
                <p role="alert">{historyErrors[payment.id]}</p>
              )}
              {history[payment.id] && (
                <ul>
                  {history[payment.id].map((entry) => (
                    <li key={entry.id}>
                      {entry.previous_status} → {entry.next_status} ·{" "}
                      {entry.actor_name} ·{" "}
                      {new Date(entry.created_at).toLocaleString("en-IN")} ·{" "}
                      {entry.reason}
                    </li>
                  ))}
                </ul>
              )}
              <ul>
                {payment.attempts.map((attempt) => (
                  <li key={attempt.reference}>
                    Attempt {attempt.attemptNumber}: {attempt.status} ·{" "}
                    {attempt.reference}
                    {attempt.error && " · " + attempt.error}
                  </li>
                ))}
                {payment.refunds.map((item) => (
                  <li key={item.id}>
                    Refund {money(item.amount, payment.currency)} ·{" "}
                    {item.status} · {item.reference} · {item.reason}
                  </li>
                ))}
              </ul>
            </details>
            {payment.provider === "demo" &&
              remaining > 0 &&
              ["succeeded", "partially_refunded"].includes(payment.status) && (
                <form
                  className="form payment-refund"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    refund(payment, {
                      amount: Math.round(Number(form.get("amount")) * scale),
                      reason: form.get("reason"),
                    });
                  }}
                >
                  <label>
                    Refund amount ({payment.currency})
                    <input
                      name="amount"
                      type="number"
                      min={1 / scale}
                      max={remaining / scale}
                      step={1 / scale}
                      defaultValue={remaining / scale}
                      required
                    />
                  </label>
                  <label>
                    Reason
                    <input
                      name="reason"
                      maxLength={500}
                      defaultValue="Demo refund requested"
                      required
                    />
                  </label>
                  <button className="secondary small" disabled={busy}>
                    Record simulated refund
                  </button>
                </form>
              )}
            {payment.provider === "stripe" &&
              ["succeeded", "partially_refunded"].includes(payment.status) && (
                <p className="preview-note">
                  Manage Stripe refunds in your Stripe Dashboard.
                </p>
              )}
          </article>
        );
      })}
      </div>
      )}
    </div>
  );
}
function ProductForm({ piece, close, done }) {
  const [category, setCategory] = useState(piece.category || "Paintings");
  const [file, setFile] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [gallery, setGallery] = useState(() =>
    (piece.gallery || []).map((image) => ({ image })),
  );
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const imageFields = file
        ? await uploadImage(file)
        : { image: piece.image };
      await api(piece.id ? "/products/" + piece.id : "/products", {
        method: piece.id ? "PUT" : "POST",
        body: {
          name: data.name,
          category: data.category,
          material: data.material,
          dimensions: data.dimensions || "",
          description: data.description,
          price: Math.round(Number(data.price) * 100),
          gallery: await Promise.all(
            gallery.map((entry) =>
              entry.file ? uploadImage(entry.file) : entry,
            ),
          ),
          ...imageFields,
        },
      });
      done();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={piece.id ? "Edit product" : "Add product"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="form" onSubmit={submit}>
        <label>
          {category === "Paintings" ? "Painting title" : "Product name"}
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={piece.name}
          />
        </label>
        <div className="two-col">
          <label>
            Category
            <select
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Price (₹)
            <input
              name="price"
              type="number"
              min="1"
              max="1000000"
              step=".01"
              required
              defaultValue={piece.price / 100 || ""}
            />
          </label>
        </div>
        <label>
          {category === "Paintings" ? "Medium" : "Material"}
          <input
            name="material"
            maxLength={100}
            required
            defaultValue={piece.material}
            placeholder={
              category === "Paintings" ? "e.g. Oil on linen" : undefined
            }
          />
        </label>
        {category === "Paintings" && (
          <label>
            Dimensions (optional)
            <input
              name="dimensions"
              defaultValue={piece.dimensions}
              maxLength={80}
              placeholder="e.g. 40 × 50 cm, unframed"
            />
          </label>
        )}
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            maxLength={1800}
            required
            defaultValue={piece.description}
          />
        </label>
        <label>
          {piece.id ? "Replace image (optional)" : "Product image"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required={!piece.image}
            onChange={(e) => setFile(e.target.files[0])}
          />
          <small>JPG, PNG or WebP up to 5 MB</small>
        </label>
        <label>
          Additional photographs ({gallery.length}/3)
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={gallery.length >= 3 || busy}
            onChange={(e) => {
              const files = Array.from(e.target.files);
              e.target.value = "";
              if (files.length + gallery.length > 3)
                return setError("Choose up to three additional photographs.");
              setError("");
              setGallery([...gallery, ...files.map((file) => ({ file }))]);
            }}
          />
        </label>
        {gallery.map((entry, i) => (
          <div key={i} className="upload-view">
            {entry.image && <img src={imageSource(entry.image)} alt="" />}
            <span>{entry.file?.name || "Photograph " + (i + 2)}</span>
            <button
              type="button"
              disabled={busy}
              aria-label={"Remove photograph " + (i + 2)}
              onClick={() => setGallery(gallery.filter((_, n) => n !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Save product"}
        </button>
      </form>
    </Modal>
  );
}
export function Studio({
  user,
  demo,
  personal = false,
  notify,
  onCatalogChange,
}) {
  const admin = !personal && user.role === "admin",
    manager = !personal && user.role !== "user";
  const [tab, setTab] = useState(manager ? "products" : "orders"),
    [rows, setRows] = useState(null),
    [stats, setStats] = useState(null),
    [error, setError] = useState("");
  const [editing, setEditing] = useState(null),
    [removing, setRemoving] = useState(null),
    [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false);
  const [transfers, setTransfers] = useState([]);
  const [openTransfer, setOpenTransfer] = useState(null);
  const drafts = transfers.filter((p) => p.status === "pending" && !p.upi_reference && !p.customer_message);
  const submittedTransfers = transfers.filter((p) => p.status !== "pending" || p.upi_reference || p.customer_message);
  const reload = () => setRevision((v) => v + 1);
  useEffect(() => {
    let alive = true;
    setRows(null);
    setError("");
    const path = {
      products: "/manage/products",
      orders: personal ? "/orders?view=mine" : "/orders",
      users: "/admin/users",
      payments: "/admin/payments",
    }[tab];
    Promise.all([
      api(path),
      admin ? api("/admin/stats") : null,
      tab === "orders" && !manager ? api("/payments") : [],
    ])
      .then(([items, numbers, payments]) => {
        if (alive) {
          setTransfers(
            payments.filter(
              (p) =>
                p.provider === "upi" &&
                !["succeeded", "refunded", "cancelled"].includes(p.status),
            ),
          );
          setRows(items);
          setStats(numbers);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [tab, revision, admin, personal]);
  async function mutate(path, options, text) {
    setBusy(true);
    try {
      await api(path, options);
      notify(text);
      reload();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-intro">
        <div className="eyebrow">
          <span className="rule" />
          {admin
            ? "ADMINISTRATION"
            : manager
              ? "SELLER WORKSPACE"
              : "YOUR ACCOUNT"}
        </div>
        <h1>{manager ? "Studio dashboard" : "Order history"}</h1>
      </div>
      {stats && (
        <div className="stats">
          {[
            ["Total order value", money(stats.sales)],
            ["Orders", stats.orders],
            ["Active products", stats.products],
            ["Active accounts", stats.accounts],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
      )}
      {manager && (
        <div className="studio-tools">
          <div className="tabs">
            {[
              ["products", "Products", Boxes],
              ["orders", "Orders", ClipboardList],
              ...(admin ? [["payments", "Payments", CreditCard]] : []),
              ...(admin ? [["users", "Accounts", UsersRound]] : []),
            ].map(([key, label, Icon]) => (
              <button
                className={tab === key ? "active" : ""}
                key={key}
                onClick={() => {
                  if (key !== tab) {
                    setRows(null);
                    setTab(key);
                  }
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
          {tab === "products" && (
            <button className="primary small" onClick={() => setEditing({})}>
              <Plus size={16} /> Add product
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          <button className="text-btn" onClick={reload}>
            Try again
          </button>
        </div>
      )}
      {rows === null ? (
        !error && <p className="loading">Loading…</p>
      ) : tab === "orders" ? (
        <>
          {submittedTransfers.length > 0 && (
            <section className="transfer-section" aria-label="UPI payment updates">
              <h3>UPI payment updates</h3>
              <TransferRows payments={submittedTransfers} open={setOpenTransfer} />
            </section>
          )}
          {openTransfer && (
            <DirectUpi
              payment={openTransfer}
              close={() => setOpenTransfer(null)}
              submitted={() => {
                setOpenTransfer(null);
                reload();
              }}
            />
          )}
          {(rows.length > 0 || !submittedTransfers.length) && (
            <Orders
              rows={rows}
              linkReceipts={!manager}
              admin={admin}
              update={(o, status, tracking) =>
                mutate(
                  "/orders/" + o.id,
                  { method: "PATCH", body: { status, ...tracking } },
                  "Order updated",
                )
              }
            />
          )}
          {drafts.length > 0 && (
            <details className="transfer-drafts">
              <summary>Unfinished UPI checkouts <span>({drafts.length})</span></summary>
              <TransferRows payments={drafts} open={setOpenTransfer} />
            </details>
          )}
        </>
      ) : tab === "products" ? (
        rows.length ? (
          <div className="inventory">
            {rows.map((p) => (
              <div className="inventory-row" key={p.id}>
                <img src={imageSource(p.image)} alt="" />
                <div>
                  <small>{p.category}</small>
                  <h3>{p.name}</h3>
                  <span>{p.material}</span>
                </div>
                <b>{money(p.price)}</b>
                <div className="row-actions">
                  <IconButton
                    label={"Edit " + p.name}
                    onClick={() => setEditing(p)}
                  >
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label={"Delete " + p.name}
                    onClick={() => setRemoving(p)}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            icon={Boxes}
            title="No products yet"
            detail="Add your first piece to the collection."
          />
        )
      ) : tab === "payments" ? (
        <Payments
          rows={rows}
          busy={busy}
          confirmUpi={(p, body) =>
            mutate(
              "/admin/upi/" + p.id + "/confirm",
              { method: "POST", body },
              "Bank credit confirmed",
            )
          }
          reviewUpi={(p, body) =>
            mutate(
              "/admin/upi/" + p.id + "/review",
              { method: "POST", body },
              "Payment review recorded",
            )
          }
          refund={(payment, body) =>
            mutate(
              "/admin/payments/" + payment.id + "/refunds",
              {
                method: "POST",
                body: { ...body, idempotencyKey: crypto.randomUUID() },
              },
              "Demo refund recorded. No money was returned.",
            )
          }
        />
      ) : (
        <div className="user-list">
          {rows.map((u) => (
            <div className="user-row" key={u.id}>
              <div>
                <strong>{u.name}</strong>
                <small>{u.email}</small>
              </div>
              <select
                aria-label={"Role for " + u.name}
                disabled={u.id === user.id || busy}
                value={u.role}
                onChange={(e) =>
                  mutate(
                    "/admin/users/" + u.id,
                    {
                      method: "PATCH",
                      body: { role: e.target.value, enabled: u.enabled },
                    },
                    "Role updated",
                  )
                }
              >
                {Object.entries(roleNames)
                  .filter(([r]) => demo || r !== "admin")
                  .map(([r, l]) => (
                    <option key={r} value={r}>
                      {l}
                    </option>
                  ))}
              </select>
              <button
                className="secondary small"
                disabled={u.id === user.id || busy}
                onClick={() =>
                  mutate(
                    "/admin/users/" + u.id,
                    {
                      method: "PATCH",
                      body: { role: u.role, enabled: !u.enabled },
                    },
                    "Account updated",
                  )
                }
              >
                {u.enabled ? "Disable" : "Enable"}
              </button>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <ProductForm
          piece={editing}
          close={() => setEditing(null)}
          done={() => {
            setEditing(null);
            reload();
            onCatalogChange();
            notify("Product saved");
          }}
        />
      )}
      {removing && (
        <Modal title="Remove product?" close={() => setRemoving(null)}>
          <p>
            {removing.name} will be removed from the collection. Past orders
            retain their details.
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setRemoving(null)}>
              Keep product
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                if (
                  await mutate(
                    "/products/" + removing.id,
                    { method: "DELETE" },
                    "Product removed",
                  )
                ) {
                  setRemoving(null);
                  onCatalogChange();
                }
              }}
            >
              Remove product
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
