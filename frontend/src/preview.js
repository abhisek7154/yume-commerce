import pieces from "../../shared/collection.json";
import categories from "../../shared/categories.json";
export { categories };

// These bundled pieces are for browsing until live inventory is available.
export function previewCatalog(search) {
  const q = new URLSearchParams(search);
  const keyword = (q.get("q") || "").toLowerCase();
  const products = pieces
    .map((p) => ({ ...p, id: p.image, preview: true }))
    .filter(
      (p) =>
        (!q.get("category") || p.category === q.get("category")) &&
        (!q.get("min") || p.price >= Number(q.get("min")) * 100) &&
        (!q.get("max") || p.price <= Number(q.get("max")) * 100) &&
        [p.name, p.material, p.category]
          .join(" ")
          .toLowerCase()
          .includes(keyword),
    );
  if (q.get("sort") === "low") products.sort((a, b) => a.price - b.price);
  if (q.get("sort") === "high") products.sort((a, b) => b.price - a.price);
  return { products, categories };
}
