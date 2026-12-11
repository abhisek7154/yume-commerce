// Fixed shop prices derived from the 10 December 2026 reference rates.
// Each multiplier converts one INR paise into the selected currency's minor unit.
export const prices = Object.freeze({
  INR: { multiplier: 1, digits: 2 },
  USD: { multiplier: 0.010778, digits: 2 },
  EUR: { multiplier: 0.0099295, digits: 2 },
  GBP: { multiplier: 0.008283, digits: 2 },
  JPY: { multiplier: 0.017375, digits: 0 },
});
export function checkoutCurrencies(mode) {
  return ["stripe-test", "stripe-live", "demo"].includes(mode)
    ? Object.keys(prices)
    : ["INR"];
}
export function unitAmount(paise, currency) {
  const numerator = Math.round(prices[currency].multiplier * 10000000);
  return Math.max(1, Math.floor((paise * numerator + 5000000) / 10000000));
}
export function cartAmount(items, currency) {
  return items.reduce(
    (sum, item) => sum + unitAmount(item.price, currency) * item.quantity,
    0,
  );
}
export function formatAmount(amount, currency = "INR") {
  const digits = prices[currency].digits;
  const value = amount / 10 ** digits;
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
}
