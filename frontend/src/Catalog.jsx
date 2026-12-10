import React, { useEffect, useRef, useState } from "react";
import {
  Search,
  SlidersHorizontal,
  ChevronDown,
  X,
  Plus,
  SearchX,
} from "lucide-react";
import { api } from "./api.js";
import { Empty, ProductCard, Modal, IconButton } from "./ui.jsx";

import { categories, previewCatalog } from "./preview.js";
export { categories };
export function Catalog({
  saved,
  save,
  add,
  inspect,
  searchSignal,
  selection,
}) {
  const [category, setCategory] = useState(selection?.category || ""),
    [query, setQuery] = useState(""),
    [sort, setSort] = useState("featured");
  const [prices, setPrices] = useState({ min: "", max: "" }),
    [filters, setFilters] = useState(false),
    [draft, setDraft] = useState(prices);
  const [products, setProducts] = useState(null),
    [preview, setPreview] = useState(false),
    [revision, setRevision] = useState(0);
  const section = useRef(null),
    search = useRef(null);
  const scroll = () =>
    section.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  useEffect(() => {
    if (searchSignal) {
      scroll();
      search.current?.focus({ preventScroll: true });
    }
  }, [searchSignal]);
  useEffect(() => {
    if (selection) {
      setCategory(selection.category);
      scroll();
    }
  }, [selection]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      category,
      q: query.trim(),
      sort,
      ...prices,
    });
    const showPreview = () => {
      if (!controller.signal.aborted) {
        setProducts(previewCatalog(params).products);
        setPreview(true);
      }
    };
    const slow = setTimeout(showPreview, 1600);
    const timer = setTimeout(
      async () => {
        try {
          const data = await api("/catalog?" + params, {
            signal: controller.signal,
          });
          if (!Array.isArray(data.products)) throw new Error("Invalid catalog");
          if (!controller.signal.aborted) {
            setProducts(data.products);
            setPreview(false);
          }
        } catch {
          showPreview();
        } finally {
          clearTimeout(slow);
        }
      },
      query ? 160 : 0,
    );
    return () => {
      clearTimeout(timer);
      clearTimeout(slow);
      controller.abort();
    };
  }, [category, query, sort, prices, revision]);
  const reset = () => {
    setCategory("");
    setQuery("");
    setPrices({ min: "", max: "" });
    setSort("featured");
  };
  async function viewRoomPiece(name) {
    const params = new URLSearchParams({ q: name });
    try {
      const { products } = await api("/catalog?" + params, {
        signal: AbortSignal.timeout(4500),
      });
      const piece = products.find((p) => p.name === name);
      if (piece) inspect(piece);
      else scroll();
    } catch {
      const piece = previewCatalog(params).products[0];
      if (piece) inspect(piece);
    }
  }
  return (
    <>
      <section className="hero shell" aria-labelledby="hero-title">
        <div className="hero-copy">
          <div className="eyebrow">A reading corner</div>
          <h1 id="hero-title">
            Oak, linen
            <br />
            <em>&amp; paper.</em>
          </h1>
          <p>
            Pull the chair up to the window. The oak frame holds two linen
            cushions. Overhead, a paper shade softens the light.
          </p>
          <button className="primary" onClick={scroll}>
            Browse the pieces
          </button>
        </div>
        <div className="hero-photo">
          <img
            src="/images/still-room.webp"
            width="2172"
            height="724"
            alt="Sunlight falls across an oak lounge chair, a paper pendant and a small ceramic vase."
            fetchPriority="high"
          />
          <button
            className="hotspot chair-tag"
            aria-label="Explore the Frame Lounge Chair"
            onClick={() => viewRoomPiece("Frame Lounge Chair")}
          >
            <Plus size={16} />
            <span>Frame Lounge Chair</span>
          </button>
          <button
            className="hotspot lamp-tag"
            aria-label="Explore the Halo Paper Pendant"
            onClick={() => viewRoomPiece("Halo Paper Pendant")}
          >
            <Plus size={16} />
            <span>Halo Paper Pendant</span>
          </button>
        </div>
      </section>
      <section className="collection shell" id="collection" ref={section}>
        <div className="section-title">
          <div className="title-pair">
            <h2>The collection</h2>
            <span>
              {products?.length ?? "…"}{" "}
              {products?.length === 1 ? "piece" : "pieces"}
            </span>
          </div>
          <label className="search">
            <Search size={17} />
            <input
              ref={search}
              aria-label="Search products"
              placeholder="Search the collection"
              maxLength={180}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <IconButton label="Clear search" onClick={() => setQuery("")}>
                <X size={14} />
              </IconButton>
            )}
          </label>
        </div>
        <div className="catalog-tools">
          <div className="chips" aria-label="Product categories">
            {["", ...categories].map((c) => (
              <button
                aria-pressed={c === category}
                className={c === category ? "chip selected" : "chip"}
                key={c}
                onClick={() => setCategory(c)}
              >
                {c || "All pieces"}
              </button>
            ))}
          </div>
          <div className="sort-filter">
            <button
              className={
                "filter-btn " + (prices.min || prices.max ? "applied" : "")
              }
              onClick={() => {
                setDraft(prices);
                setFilters(true);
              }}
            >
              <SlidersHorizontal size={15} /> Filters
              {prices.min || prices.max ? " · 1" : ""}
            </button>
            <label className="sort">
              <select
                aria-label="Sort products"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="featured">Featured</option>
                <option value="low">Price: low to high</option>
                <option value="high">Price: high to low</option>
                <option value="new">Newest</option>
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
        </div>
        {preview && (
          <p className="preview-note" role="status">
            Previewing the collection while we connect to the shop.{" "}
            <button
              className="text-btn"
              onClick={() => setRevision((r) => r + 1)}
            >
              Reconnect
            </button>
          </p>
        )}
        {products === null ? (
          <p className="loading">Loading the collection…</p>
        ) : products.length ? (
          <div className="product-grid">
            {products.map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                saved={saved(p)}
                {...{ save, add, inspect }}
              />
            ))}
          </div>
        ) : (
          <Empty
            icon={SearchX}
            title={
              category === "Paintings" && !query && !prices.min && !prices.max
                ? "No paintings listed yet"
                : "No pieces found"
            }
            detail={
              category === "Paintings" && !query && !prices.min && !prices.max
                ? "New work will appear here when the studio lists it."
                : "Try another search or adjust your filters."
            }
            action="Clear filters"
            go={reset}
          />
        )}
      </section>
      {filters && (
        <Modal title="Price filter" close={() => setFilters(false)}>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              setPrices(draft);
              setFilters(false);
            }}
          >
            <div className="two-col">
              <label>
                Minimum (₹)
                <input
                  type="number"
                  min="0"
                  max={draft.max || 99999999}
                  step=".01"
                  value={draft.min}
                  onChange={(e) => setDraft({ ...draft, min: e.target.value })}
                />
              </label>
              <label>
                Maximum (₹)
                <input
                  type="number"
                  min={draft.min || 0}
                  max="99999999"
                  step=".01"
                  value={draft.max}
                  onChange={(e) => setDraft({ ...draft, max: e.target.value })}
                />
              </label>
            </div>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setPrices({ min: "", max: "" });
                  setFilters(false);
                }}
              >
                Clear
              </button>
              <button className="primary">Apply filter</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
