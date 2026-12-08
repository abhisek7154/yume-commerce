import pieces from "../../shared/collection.json";
export const categories = [...new Set(pieces.map((p) => p.category))];
export const isPreview = __CATALOG_PREVIEW__;

// The Vercel frontend can be reviewed before its Render API has been connected.
export function previewCatalog(search) {
  const q = new URLSearchParams(search);
  const keyword = (q.get("q") || "").toLowerCase();
  const products = pieces
    .map((p) => ({ ...p, id: p.image }))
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
