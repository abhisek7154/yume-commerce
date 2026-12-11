import pieces from "../../shared/collection.json";
import categories from "../../shared/categories.json";
import { prices, unitAmount } from "../../shared/pricing.mjs";
export { categories };

// These bundled pieces are for browsing until live inventory is available.
export function previewCatalog(search) {
  const q = new URLSearchParams(search);
  const keyword = (q.get("q") || "").toLowerCase();
  const currency = q.get("currency") || "INR";
  const scale = 10 ** prices[currency].digits;
  const products = pieces
    .map((p) => ({ ...p, id: p.image, preview: true }))
    .filter(
      (p) =>
        (!q.get("category") || p.category === q.get("category")) &&
        (!q.get("min") ||
          unitAmount(p.price, currency) >=
            Math.round(Number(q.get("min")) * scale)) &&
        (!q.get("max") ||
          unitAmount(p.price, currency) <=
            Math.round(Number(q.get("max")) * scale)) &&
        [p.name, p.material, p.category]
          .join(" ")
          .toLowerCase()
          .includes(keyword),
    );
  if (q.get("sort") === "low") products.sort((a, b) => a.price - b.price);
  if (q.get("sort") === "high") products.sort((a, b) => b.price - a.price);
  return { products, categories };
}
