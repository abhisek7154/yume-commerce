import React, { useEffect, useRef, useState } from "react";
import { X, Heart, Plus, ShoppingBag, Minus, Trash2 } from "lucide-react";
import { imageSource, money } from "./api.js";
import { cartAmount, unitAmount } from "../../shared/pricing.mjs";

export function Brand() {
  return (
    <span className="brand">
      <span className="crest" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      yume<span className="brand-dot">.</span>
    </span>
  );
}
export function HomeBrand({ onHome }) {
  const [turning, setTurning] = useState(false);
  function turn() {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      setTurning(true);
  }
  return (
    <a
      className={turning ? "brand-link turning" : "brand-link"}
      href="#shop"
      aria-label="Yume home"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") turn();
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse") turn();
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) turn();
      }}
      onAnimationEnd={(e) => {
        if (e.animationName === "petal-spin-join") setTurning(false);
      }}
      onClick={(e) => {
        e.preventDefault();
        onHome();
      }}
    >
      <Brand />
    </a>
  );
}
export function IconButton({ label, children, ...props }) {
  return (
    <button className="icon-btn" title={label} aria-label={label} {...props}>
      {children}
    </button>
  );
}
export function Modal({ title, children, close, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const previous = document.activeElement;
    el.showModal();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = before;
      previous?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={"modal " + (wide ? "wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
      aria-label={title}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <IconButton label="Close dialog" onClick={close}>
          <X />
        </IconButton>
      </div>
      {children}
    </dialog>
  );
}
export function Empty({ icon: Icon = ShoppingBag, title, detail, action, go }) {
  return (
    <section className="empty">
      <Icon size={32} strokeWidth={1.2} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action && (
        <button className="primary" onClick={go}>
          {action}
        </button>
      )}
    </section>
  );
}
export function ProductCard({
  p,
  saved,
  save,
  inspect,
  add,
  currency = "INR",
}) {
  return (
    <article className="product">
      <div className="product-photo">
        <button
          className="photo-link"
          onClick={() => inspect(p)}
          aria-label={"View " + p.name}
        >
          <img
            className={
              p.category === "Paintings" ? "painting-photo" : undefined
            }
            src={imageSource(p.image)}
            alt={p.name}
            loading="lazy"
          />
        </button>
        <button
          className={"heart " + (saved ? "is-saved" : "")}
          aria-label={
            (saved ? "Remove from" : "Add to") + " wishlist: " + p.name
          }
          aria-pressed={saved}
          disabled={p.preview}
          onClick={() => save(p)}
        >
          <Heart size={17} />
        </button>
      </div>
      <div className="product-info">
        <div>
          <p className="type">{p.category}</p>
          <button className="product-name" onClick={() => inspect(p)}>
            {p.name}
          </button>
          <p className="material">{p.material}</p>
        </div>
        <div className="price-col">
          <b>{money(unitAmount(p.price, currency), currency)}</b>
          <button
            className="quick-add"
            data-feedback="add"
            disabled={p.preview}
            aria-label={"Add " + p.name + " to bag"}
            onClick={() => add(p)}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
    </article>
  );
}
export function Bag({
  bag,
  change,
  checkout,
  working,
  shop,
  retry,
  paymentMode,
  guest,
  user,
  currency = "INR",
}) {
  const total = cartAmount(bag, currency);
  if (!bag.length && !retry)
    return (
      <Empty
        title="Your bag is empty"
        detail="Find something you’d like to live with."
        action="Browse the collection"
        go={shop}
      />
    );
  return (
    <div className="bag-layout">
      <div>
        {bag.map((p) => (
          <div className="bag-row" key={p.id}>
            <img src={imageSource(p.image)} alt={p.name} />
            <div className="bag-detail">
              <small>{p.category}</small>
              <h3>{p.name}</h3>
              <p>{money(unitAmount(p.price, currency), currency)}</p>
              <div className="quantity">
                <IconButton
                  label={"Decrease " + p.name + " quantity"}
                  disabled={working}
                  onClick={() => change(p, p.quantity - 1)}
                >
                  <Minus size={14} />
                </IconButton>
                <span>{p.quantity}</span>
                <IconButton
                  label={"Increase " + p.name + " quantity"}
                  disabled={working || p.quantity >= 99}
                  onClick={() => change(p, p.quantity + 1)}
                >
                  <Plus size={14} />
                </IconButton>
              </div>
            </div>
            <div className="bag-end">
              <b>
                {money(p.quantity * unitAmount(p.price, currency), currency)}
              </b>
              <IconButton
                label={"Remove " + p.name}
                disabled={working}
                onClick={() => change(p, 0)}
              >
                <Trash2 size={16} />
              </IconButton>
            </div>
          </div>
        ))}
        {user && !retry && (
          <DeliveryForm
            key={user.id}
            user={user}
            checkout={checkout}
            working={working}
          />
        )}
      </div>
      <aside className="summary-box">
        <h2>Order summary</h2>
        <div>
          <span>Subtotal</span>
          <b>{money(total, currency)}</b>
        </div>
        <div>
          <span>Delivery</span>
          <span>Included</span>
        </div>
        <div className="total">
          <b>Total</b>
          <b>{money(total, currency)}</b>
        </div>
        <button
          className="primary full"
          data-feedback="checkout"
          disabled={
            working || (paymentMode === "unavailable" && !retry && !guest)
          }
          type={user && !retry ? "submit" : "button"}
          form={user && !retry ? "delivery-form" : undefined}
          onClick={user && !retry ? undefined : () => checkout()}
        >
          {working
            ? "Please wait…"
            : guest
              ? "Sign in to check out"
              : retry
                ? "Retry payment verification"
                : paymentMode === "demo"
                  ? "Continue to demo payment"
                  : paymentMode === "unavailable"
                    ? "Checkout unavailable"
                    : paymentMode === "stripe-test"
                      ? "Continue to Stripe test checkout"
                      : "Checkout"}
        </button>
        <small>
          {paymentMode === "demo"
            ? "Demo checkout — no payment will be collected."
            : paymentMode === "stripe-test"
              ? "Stripe test mode — use test card details only; no real charge."
              : paymentMode === "live"
                ? "Secure checkout powered by Razorpay."
                : paymentMode === "test"
                  ? "Test checkout powered by Razorpay."
                  : "Checkout is being configured."}
        </small>
      </aside>
    </div>
  );
}

function DeliveryForm({ user, checkout, working }) {
  const key = "yume.delivery." + user.id;
  const [delivery, setDelivery] = useState(() => {
    try {
      return (
        JSON.parse(sessionStorage.getItem(key)) || {
          name: user.name,
          country: "India",
        }
      );
    } catch {
      return { name: user.name, country: "India" };
    }
  });
  const fields = [
    ["name", "Recipient name", "name", 100],
    ["phone", "Contact number", "tel", 30],
    ["street", "Street address and apartment", "street-address", 200],
    ["city", "City or town", "address-level2", 100],
    ["region", "State or region", "address-level1", 100],
    ["postalCode", "Postal code", "postal-code", 20],
    ["country", "Country", "country-name", 80],
  ];
  return (
    <form
      id="delivery-form"
      className="form delivery-form"
      onSubmit={(e) => {
        e.preventDefault();
        checkout(delivery);
      }}
    >
      <h2>Delivery address</h2>
      <div className="delivery-fields">
        {fields.map(([id, label, autoComplete, maxLength]) => (
          <label
            key={id}
            className={id === "street" ? "street-field" : undefined}
          >
            {label}
            <input
              required
              name={id}
              autoComplete={autoComplete}
              type={id === "phone" ? "tel" : "text"}
              maxLength={maxLength}
              disabled={working}
              value={delivery[id] || ""}
              pattern={
                id === "postalCode" &&
                delivery.country?.trim().toLowerCase() === "india"
                  ? "[1-9][0-9]{5}"
                  : undefined
              }
              title={
                id === "postalCode" &&
                delivery.country?.trim().toLowerCase() === "india"
                  ? "Enter a six-digit Indian PIN code"
                  : undefined
              }
              onChange={(e) => {
                const next = { ...delivery, [id]: e.target.value };
                setDelivery(next);
                try {
                  sessionStorage.setItem(key, JSON.stringify(next));
                } catch {}
              }}
            />
          </label>
        ))}
      </div>
    </form>
  );
}
