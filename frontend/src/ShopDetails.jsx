import React, { useEffect, useRef, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { imageSource, money } from "./api.js";
import { cartAmount, unitAmount } from "../../shared/pricing.mjs";

const objectImage = /^\/images\/(halo|frame|rill|moss|quarry|dome)\.webp$/;
export function ProductGallery({ piece }) {
  const [selected, setSelected] = useState(0);
  const artwork = piece.category === "Paintings";
  const views = [{ label: "Front", src: piece.image }];
  for (const [i, src] of (piece.gallery || []).entries())
    views.push({ label: "Photo " + (i + 2), src });
  const studio = piece.image.match(objectImage);
  if (studio)
    views.push({
      label: "Studio angle",
      src: "/images/" + studio[1] + "-angle.webp",
      note: "Studio visualization",
    });
  if (artwork)
    views.push({
      label: "Wall preview",
      src: piece.image,
      mode: "wall",
      note: "Framed display preview · illustrative frame",
    });
  views.push({
    label: "Detail",
    src: piece.image,
    mode: "detail",
    note: "Enlarged detail",
  });
  const view = views[selected] || views[0];
  return (
    <section aria-label="Product gallery" className="piece-gallery">
      <div className={"gallery-stage " + (view.mode || "")} aria-live="polite">
        <img
          key={view.label}
          src={imageSource(view.src)}
          alt={piece.name + " · " + view.label}
        />
        {view.note && <span>{view.note}</span>}
      </div>
      <div className="gallery-choices" aria-label="Product views">
        {views.map((v, i) => (
          <button
            key={v.label}
            type="button"
            aria-pressed={selected === i}
            onClick={() => setSelected(i)}
          >
            {v.label}
          </button>
        ))}
      </div>
    </section>
  );
}

export function FloatingBag({ items, count, currency, message, openBag }) {
  const [expanded, setExpanded] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  useEffect(() => {
    if (!expanded) return;
    function outside(event) {
      if (!root.current?.contains(event.target)) setExpanded(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);
  return (
    <aside
      ref={root}
      className="bottom-bag"
      aria-label="Shopping bag summary"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setExpanded(true);
      }}
      onPointerLeave={(e) => {
        if (
          e.pointerType === "mouse" &&
          !root.current.contains(document.activeElement)
        )
          setExpanded(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          trigger.current.focus();
          setExpanded(false);
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="bag-pill"
        aria-expanded={expanded}
        aria-controls="bag-summary-panel"
        aria-label={
          "Bag summary, " + count + (count === 1 ? " item" : " items")
        }
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) setExpanded(true);
        }}
        onClick={(e) => {
          if (e.detail === 0 || window.matchMedia("(hover: hover) and (pointer: fine)").matches) setExpanded(true);
          else setExpanded((v) => !v);
        }}
      >
        <ShoppingBag size={19} aria-hidden="true" />
        <b>{count}</b>
      </button>
      <span className="sr-only" role="status">
        {message}
      </span>
      <div id="bag-summary-panel" hidden={!expanded} className="bag-popover">
        <strong>Your bag</strong>
        <ul>
          {items.map((p) => (
            <li key={p.id}>
              <img src={imageSource(p.image)} alt="" />
              <span>
                {p.name}
                <small>Qty {p.quantity}</small>
              </span>
              <b>
                {money(unitAmount(p.price, currency) * p.quantity, currency)}
              </b>
            </li>
          ))}
        </ul>
        <div className="bag-subtotal">
          <span>Subtotal</span>
          <strong>{money(cartAmount(items, currency), currency)}</strong>
        </div>
        <button className="primary full" onClick={openBag}>
          View bag
        </button>
      </div>
    </aside>
  );
}
