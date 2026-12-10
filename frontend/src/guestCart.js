import { api } from "./api.js";

const storageKey = "yume.guestCart.v1";
export function readGuestCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(storageKey));
    if (cart?.importId && Array.isArray(cart.items)) return cart;
  } catch {}
  return { items: [] };
}

export function updateGuestCart(product, quantity) {
  const { items } = readGuestCart();
  const next = items.filter((item) => item.id !== product.id);
  if (quantity > 0) next.push({ ...product, quantity });
  if (next.length > 100)
    throw new Error("A bag can hold up to 100 different pieces.");
  const cart = { importId: crypto.randomUUID(), items: next };
  localStorage.setItem(storageKey, JSON.stringify(cart));
  return next;
}

export async function accountBag() {
  const { items, importId } = readGuestCart();
  if (!items.length) return api("/bag");
  const result = await api("/bag/import", {
    method: "POST",
    body: {
      importId,
      items: items.map(({ id, quantity }) => ({ id, quantity })),
    },
  });
  if (readGuestCart().importId === importId)
    localStorage.removeItem(storageKey);
  return result;
}
