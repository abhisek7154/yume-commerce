import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { api, imageSource, money } from "./api.js";
import { unitAmount } from "../../shared/pricing.mjs";
import { previewCatalog } from "./preview.js";
import { IconButton } from "./ui.jsx";

const query = "category=Paintings";
const rotationInterval = 7500;
export function PrintRoom({ inspect, onCategory, currency, revision }) {
  const [prints, setPrints] = useState(() => previewCatalog(query).products);
  const [selected, setSelected] = useState(null);
  const [inView, setInView] = useState(false);
  const [visible, setVisible] = useState(() => !document.hidden);
  const [reducedMotion, setReducedMotion] = useState(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [paused, setPaused] = useState(false);
  const hero = useRef(null);
  const touchStart = useRef(null);
  const swiped = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const data = await api("/catalog?" + query, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setPrints(data.products);
      } catch {
        // Keep the last gallery visible while the shop reconnects.
      } finally {
        loading = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [revision]);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(motion.matches);
    const updateVisibility = () => setVisible(!document.hidden);
    motion.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    if (!("IntersectionObserver" in window)) {
      setInView(true);
      return () => {
        motion.removeEventListener("change", updateMotion);
        document.removeEventListener("visibilitychange", updateVisibility);
      };
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.35 },
    );
    if (hero.current) observer.observe(hero.current);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);
  const index = Math.max(
    0,
    prints.findIndex((p) => p.id === selected),
  );
  const print = prints[index];
  const headline = print?.name?.trim() || "The print room.";
  const headlineWords = headline.split(/\s+/);
  const headlineLead = headlineWords.slice(0, -1).join(" ");
  const headlineAccent = headlineWords[headlineWords.length - 1];
  const isPlaying =
    prints.length > 1 && inView && visible && !reducedMotion && !paused;
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setSelected((current) => {
        const currentIndex = prints.findIndex((p) => p.id === current);
        return prints[((currentIndex < 0 ? 0 : currentIndex) + 1) % prints.length].id;
      });
    }, rotationInterval);
    return () => clearInterval(timer);
  }, [isPlaying, prints, selected]);
  const step = (direction) =>
    setSelected(prints[(index + prints.length + direction) % prints.length].id);
  const startTouch = (event) => {
    const touch = event.changedTouches[0];
    touchStart.current = { x: touch.clientX, y: touch.clientY };
  };
  const endTouch = (event) => {
    if (!touchStart.current) return;
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    touchStart.current = null;
    if (
      Math.abs(dx) > 48 &&
      Math.abs(dx) > Math.abs(dy) &&
      prints.length > 1
    ) {
      swiped.current = true;
      step(dx < 0 ? 1 : -1);
    }
  };
  return (
    <section
      className="hero shell"
      aria-labelledby="hero-title"
      aria-roledescription="carousel"
      data-autoplay={isPlaying}
      ref={hero}
    >
      <div className="hero-copy">
        <div className="eyebrow">
          <span className="rule" />
          {print ? "Featured " + print.category.toLowerCase() : "Yume studio"}
        </div>
        <h1 id="hero-title" key={print?.id}>
          {headlineLead && <>{headlineLead} </>}
          <em>{headlineAccent}</em>
        </h1>
        <p>
          {print?.description?.match(/^[^.!?]+[.!?]?/)?.[0] ||
            "Explore the studio collection."}
        </p>
        <button
          className="primary"
          onClick={() => onCategory(print ? "Paintings" : "")}
        >
          {print ? "Shop paintings" : "Browse collection"}
        </button>
      </div>
      {print && (
        <figure className="hero-photo">
          <button
            className="hero-print"
            aria-label={"View featured painting: " + print.name}
            onClick={() => inspect(print)}
            onTouchStart={startTouch}
            onTouchEnd={endTouch}
            onClickCapture={(event) => {
              if (swiped.current) {
                swiped.current = false;
                event.preventDefault();
                event.stopPropagation();
              }
            }}
          >
            <img
              key={print.id}
              src={imageSource(print.image)}
              alt={print.name}
              fetchPriority="high"
            />
          </button>
          <figcaption className="print-caption">
            {prints.length > 1 && (
              <IconButton label="Previous painting" onClick={() => step(-1)}>
                <ChevronLeft size={17} />
              </IconButton>
            )}
            <span aria-live={isPlaying ? "off" : "polite"}>
              {print.name}
              <small>
                {print.preview
                  ? "Collection preview"
                  : money(unitAmount(print.price, currency), currency)}
              </small>
            </span>
            {prints.length > 1 && (
              <div className="print-controls">
                {!reducedMotion && (
                  <IconButton
                    label={
                      paused
                        ? "Resume automatic artwork rotation"
                        : "Pause automatic artwork rotation"
                    }
                    aria-pressed={paused}
                    onClick={() => setPaused((value) => !value)}
                  >
                    {paused ? <Play size={16} /> : <Pause size={16} />}
                  </IconButton>
                )}
                <IconButton label="Next painting" onClick={() => step(1)}>
                  <ChevronRight size={17} />
                </IconButton>
              </div>
            )}
          </figcaption>
          {prints.length > 1 && (
            <div
              className="print-progress"
              aria-label="Choose a featured painting"
              role="group"
            >
              {prints.map((item, itemIndex) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={
                    "Show painting " + (itemIndex + 1) + ": " + item.name
                  }
                  aria-pressed={itemIndex === index}
                  onClick={() => setSelected(item.id)}
                >
                  <span />
                </button>
              ))}
            </div>
          )}
        </figure>
      )}
    </section>
  );
}
