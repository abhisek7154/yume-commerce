import assert from "node:assert/strict";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { openDatabase } from "../backend/src/db.js";
import { seed } from "../backend/src/seed.js";
import { createApp } from "../backend/src/app.js";

const root = fileURLToPath(new URL("../frontend/", import.meta.url));
const screenshot = (name) =>
  fileURLToPath(new URL("../docs/" + name + ".png", import.meta.url));
const capture = process.argv.includes("--screenshots");
const settings = {
  localData: "memory://",
  demo: true,
  demoPayments: true,
};
const db = await openDatabase(settings);
await seed(db, settings);
const api = createApp(db, settings).listen(0, "127.0.0.1");
await once(api, "listening");
const web = await createServer({
  root,
  configFile: root + "/vite.config.js",
  logLevel: "error",
  server: {
    host: "127.0.0.1",
    port: 0,
    strictPort: false,
    proxy: { "/api": "http://127.0.0.1:" + api.address().port },
  },
});
let browser;
try {
  await web.listen();
  const origin = "http://127.0.0.1:" + web.httpServer.address().port;
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  const fillDelivery = async () => {
    for (const [label, value] of Object.entries({
      "Contact number": "0000000000",
      "Street address and apartment": "12 Sample Street",
      "City or town": "Test City",
      "State or region": "Test State",
      "Postal code": "110001",
    }))
      await page.getByLabel(label, { exact: true }).fill(value);
  };
  const verifyHero = async () => {
    const view = await page.locator(".hero-photo img").evaluate(async (img) => {
      await img.decode();
      const box = img.getBoundingClientRect();
      const frame = img.closest("button").getBoundingClientRect();
      return {
        ratio: Math.abs(
          box.width / box.height - img.naturalWidth / img.naturalHeight,
        ),
        fits:
          box.width > 0 &&
          box.height > 0 &&
          box.left >= frame.left - 1 &&
          box.right <= frame.right + 1 &&
          box.top >= frame.top - 1 &&
          box.bottom <= frame.bottom + 1,
      };
    });
    assert.ok(
      view.ratio < 0.01 && view.fits,
      "The whole print fits the hero in its natural proportions",
    );
  };
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await page.locator(".product").first().waitFor();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".product").length === 9 &&
      document.querySelector(".hero")?.dataset.autoplay === "true",
  );
  const firstArtwork = await page
    .locator(".hero-print")
    .getAttribute("aria-label");
  await page.waitForTimeout(7700);
  assert.notEqual(
    await page.locator(".hero-print").getAttribute("aria-label"),
    firstArtwork,
    "The featured artwork advances automatically",
  );
  await page
    .getByRole("button", { name: "Pause automatic artwork rotation" })
    .click();
  assert.equal(await page.locator(".hero").getAttribute("data-autoplay"), "false");
  await page
    .getByRole("button", { name: "Resume automatic artwork rotation" })
    .click();
  assert.equal(await page.locator(".hero").getAttribute("data-autoplay"), "true");
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator(".product").count(), 9);
  const petal = page.locator(".brand-link .crest i").first();
  assert.equal(
    await page
      .locator(".brand-link .crest")
      .evaluate((el) => getComputedStyle(el).animationName),
    "petal-arrive",
  );
  await page.locator(".brand-link").hover();
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".brand-link .crest i"))
        .animationName === "petal-spin-join",
  );
  await page.mouse.move(0, 0);
  await page.waitForFunction(
    () => !document.querySelector(".brand-link").classList.contains("turning"),
  );
  assert.equal(
    await petal.evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.getByRole("link", { name: "Yume home" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.waitForFunction(() =>
    document.querySelector(".brand-link").classList.contains("turning"),
  );
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    ),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(
    () => document.querySelector(".hero")?.dataset.autoplay === "false",
  );
  assert.equal(
    await page
      .getByRole("button", { name: "Pause automatic artwork rotation" })
      .count(),
    0,
  );
  assert.equal(
    await petal.evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  if (capture) await page.screenshot({ path: screenshot("shop-desktop") });
  await verifyHero();
  await page.setViewportSize({ width: 485, height: 820 });
  await verifyHero();
  await page.setViewportSize({ width: 390, height: 844 });
  await verifyHero();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  if (capture) await page.screenshot({ path: screenshot("shop-mobile") });
  for (const width of [320, 360, 768, 1024]) {
    await page.setViewportSize({
      width,
      height: width < 600 ? 844 : 1000,
    });
    await verifyHero();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
      "The storefront fits a " + width + "px viewport without horizontal scrolling",
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const editorialPiece = await page
    .locator(".editorial-work")
    .first()
    .locator("strong")
    .innerText();
  assert.ok(
    (await page.locator(".editorial h2").innerText()).includes(editorialPiece),
    "The editorial headline reflects a live catalog piece",
  );
  await page.locator(".editorial-work").first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.locator(".editorial").evaluate((el) => {
    el.scrollIntoView({ block: "center" });
  });
  await page.waitForFunction(() =>
    document.querySelector(".editorial")?.classList.contains("is-visible"),
  );
  await page.getByRole("button", { name: "Shop paintings" }).click();
  await page.waitForURL("**/#paintings");
  await page.reload();
  await page.waitForFunction(
    () => document.querySelectorAll(".product").length === 3,
  );
  const featured = page.getByRole("button", {
    name: /^View featured painting:/,
  });
  const original = await featured.getAttribute("aria-label");
  await page.getByRole("button", { name: "Next painting" }).click();
  assert.notEqual(await featured.getAttribute("aria-label"), original);
  await page.getByRole("button", { name: "Previous painting" }).click();
  assert.equal(await featured.getAttribute("aria-label"), original);
  await featured.click();
  const gallery = page.getByRole("region", { name: "Product gallery" });
  await gallery.getByRole("button", { name: "Wall preview" }).click();
  await gallery.locator("img[alt$='Wall preview']").waitFor();
  await gallery.getByRole("button", { name: "Detail" }).click();
  await gallery.locator("img[alt$='Detail']").waitFor();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.route("**/api/catalog?**", (route) =>
    route.fulfill({ status: 503, body: "Waking up" }),
  );
  await page.getByRole("button", { name: "Lighting", exact: true }).click();
  await page.getByRole("button", { name: "Reconnect" }).waitFor();
  assert.equal(await page.locator(".product").count(), 2);
  assert.equal(
    await page.locator(".product .quick-add").first().isDisabled(),
    true,
  );
  await page.unroute("**/api/catalog?**");
  await page.getByRole("button", { name: "Reconnect" }).click();
  await page.locator(".preview-note").waitFor({ state: "hidden" });
  assert.equal(
    await page.locator(".product .quick-add").first().isEnabled(),
    true,
  );
  await page.getByRole("button", { name: "Lighting", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".product").length === 2,
  );
  await page.getByRole("textbox", { name: "Search products" }).fill("Halo");
  await page.waitForFunction(
    () => document.querySelectorAll(".product").length === 1,
  );
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Maximum (₹)", { exact: true }).fill("100");
  await page.getByRole("button", { name: "Apply filter" }).click();
  await page.getByText("No pieces found").waitFor();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page
    .locator("#collection")
    .getByRole("button", { name: "View Halo Paper Pendant", exact: true })
    .click();
  await page.getByRole("button", { name: "Add to bag", exact: true }).click();
  const quickBag = page.getByRole("complementary", {
    name: "Shopping bag summary",
  });
  await page.getByLabel("Shop currency").selectOption("USD");
  await quickBag.getByRole("button", { name: /Bag summary/ }).hover();
  await quickBag
    .locator(".bag-subtotal")
    .getByText("$51.73", { exact: true })
    .waitFor();
  await page.reload();
  await quickBag.getByRole("button", { name: /Bag summary/ }).hover();
  await quickBag
    .locator(".bag-subtotal")
    .getByText("$51.73", { exact: true })
    .waitFor();
  await page.getByLabel("Shop currency").selectOption("INR");
  await quickBag.getByRole("button", { name: /Bag summary/ }).focus();
  await quickBag.getByRole("button", { name: /Bag summary/ }).press("Enter");
  await page.getByRole("button", { name: "View bag", exact: true }).click();
  await page.reload();
  await page.getByRole("heading", { name: "Halo Paper Pendant" }).waitFor();
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByRole("heading", { name: "Order summary" }).waitFor();
  await page.getByRole("button", { name: "Sign in to check out" }).click();
  await page.getByRole("button", { name: "Buyer", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "Shopping bag, 1 items" }).waitFor();
  await page.getByRole("link", { name: "Yume home" }).click();
  await page
    .getByRole("button", { name: "Add to wishlist: Rill Terracotta Vase" })
    .click();
  await page
    .getByRole("button", { name: "Remove from wishlist: Rill Terracotta Vase" })
    .waitFor();
  await page
    .getByRole("button", { name: "Wishlist", exact: true })
    .first()
    .click();
  await page
    .locator(".product-name")
    .getByText("Rill Terracotta Vase")
    .waitFor();
  await page.getByRole("button", { name: "Shopping bag, 1 items" }).click();
  await page
    .getByRole("button", { name: "Increase Halo Paper Pendant quantity" })
    .click();
  await page.getByRole("button", { name: "Shopping bag, 2 items" }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Shopping bag, 2 items" }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Review order" }).click();
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ demoAccounts: true, paymentMode: "unavailable" }),
    }),
  );
  await page.reload();
  const pausedCheckout = page.getByRole("button", {
    name: "Checkout paused for safety",
    exact: true,
  });
  await pausedCheckout.waitFor();
  assert.equal(await pausedCheckout.isDisabled(), true);
  await page.unroute("**/api/settings");
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ demoAccounts: true, paymentMode: "stripe-live" }),
    }),
  );
  await page.reload();
  const stripeCheckout = page.getByRole("button", {
    name: "Continue to secure Stripe checkout",
    exact: true,
  });
  await stripeCheckout.waitFor();
  assert.equal(await stripeCheckout.isDisabled(), false);
  await page.unroute("**/api/settings");
  await page.route("**/api/settings", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        demoAccounts: true,
        paymentMode: "stripe-test",
        directUpi: true,
      }),
    }),
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Continue to Stripe test checkout", exact: true })
    .waitFor();
  await fillDelivery();
  if (capture) {
    await page.screenshot({ path: screenshot("checkout-desktop") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".summary-box").scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshot("checkout-mobile") });
  }
  for (const width of [320, 360, 390, 560, 768, 1024, 1440]) {
    await page.setViewportSize({
      width,
      height: width < 600 ? 844 : 1000,
    });
    const layout = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      paymentColumns: getComputedStyle(
        document.querySelector(".checkout-payment-logos"),
      ).gridTemplateColumns.split(" ").length,
      paymentCardHeight: document
        .querySelector(".checkout-payment-mark")
        .getBoundingClientRect().height,
      upiLogoCount: document.querySelectorAll(
        ".direct-upi-option .payment-logo",
      ).length,
    }));
    assert.equal(
      layout.scrollWidth,
      width,
      "Checkout fits a " + width + "px viewport without horizontal scrolling",
    );
    if (width <= 560) {
      assert.equal(layout.paymentColumns, 3);
      assert.ok(layout.paymentCardHeight >= 44);
    }
    assert.equal(layout.upiLogoCount, 1);
  }
  await page.unroute("**/api/settings");
  await page.reload();
  await page
    .getByRole("button", { name: "Continue to demo payment", exact: true })
    .waitFor();
  await fillDelivery();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Continue to demo payment", exact: true })
    .click();
  await page.getByRole("dialog", { name: "Demo payment" }).waitFor();
  await page
    .getByText(/DEMO PAYMENT.*No real money will be deducted/i)
    .waitFor();
  await page.getByRole("img", { name: "VISA", exact: true }).waitFor();
  await page.getByRole("img", { name: "Apple Pay", exact: true }).waitFor();
  await page.getByLabel("Credit or debit card").check();
  await page.getByLabel("Simulated outcome").selectOption("failure");
  await page.getByRole("button", { name: "Simulate payment" }).click();
  await page
    .getByRole("dialog", { name: "Demo payment" })
    .getByText("The simulated payment was declined.", { exact: true })
    .waitFor();
  await page.getByLabel("Simulated outcome").selectOption("success");
  await page.getByRole("button", { name: "Simulate payment" }).click();
  await page
    .locator(".toast")
    .getByText(/no money was collected/i)
    .waitFor();
  await page.getByRole("button", { name: "Shopping bag, 0 items" }).waitFor();
  await page.getByText("Demo order · no charge · Card").waitFor();
  await page.getByText("Delivery details", { exact: true }).click();
  await page.getByText("12 Sample Street", { exact: false }).waitFor();
  const receiptPath = await page.getByRole("link", { name: "View receipt" }).getAttribute("href");
  const receiptId = new URL(receiptPath, origin).searchParams.get("order");
  await page.route("**/api/checkout/stripe/verify", (r) => r.fulfill({ json: { id: receiptId, stripe: true } }));
  await page.goto(origin + "/?checkout=success&session_id=cs_test_receipt");
  await page.getByRole("heading", { name: "Your order receipt" }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("order"), receiptId);
  await page.reload();
  await page.locator(".receipt-page .order-item").first().waitFor();
  assert.match(await page.locator(".receipt-page .order-total").innerText(), /₹9,600/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(await page.locator(".receipt-heading").evaluate((el) => getComputedStyle(el).animationName), "none");
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.unroute("**/api/checkout/stripe/verify");
  const baseTransfer = {
    provider: "upi", status: "pending", created_at: "2026-12-12", checkout_items: [{ name: "Reed Water" }],
  };
  await page.route("**/api/payments", (r) => r.fulfill({ json: [
    { ...baseTransfer, id: "draft", amount: 100 },
    { ...baseTransfer, id: "submitted", amount: 164000, status: "pending_verification", upi_reference: "123456789012" },
  ] }));
  await page.goto(origin + "/orders");
  await page.getByText("Awaiting bank confirmation", { exact: false }).waitFor();
  const unfinished = page.locator(".transfer-drafts");
  assert.equal(await unfinished.locator(".transfer-list").isVisible(), false);
  await unfinished.locator("summary").click();
  await unfinished.getByText("₹1", { exact: true }).waitFor();
  await page.unroute("**/api/payments");
  await page.getByRole("button", { name: "Shop all", exact: true }).click();
  await page
    .locator("#collection")
    .getByRole("button", { name: "View Halo Paper Pendant", exact: true })
    .click();
  await page.getByRole("button", { name: "Add to bag", exact: true }).click();
  await page.getByRole("button", { name: "Shopping bag, 1 items" }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByLabel("Saved delivery address").waitFor();
  assert.equal(
    await page.getByLabel("Street address and apartment").inputValue(),
    "12 Sample Street",
  );
  await page.getByRole("button", { name: "Your account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .last()
    .click();
  await page
    .getByRole("button", { name: "Your account", exact: true })
    .waitFor();
  await page.goto(origin + "/admin");
  await page.locator(".inventory-row").first().waitFor();
  assert.equal(
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: "Studio", exact: true })
      .count(),
    0,
  );
  await page.locator(".toast").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Payments", exact: true }).click();
  await page.locator(".payment-record").first().waitFor();
  await page.getByText("DEMO · No money collected").waitFor();
  if (capture) await page.screenshot({ path: screenshot("admin-payments") });
  await page
    .locator(".payment-refund")
    .getByRole("button", { name: "Record simulated refund" })
    .click();
  await page
    .getByText("Demo refund recorded. No money was returned.", { exact: true })
    .waitFor();
  await page.locator(".payment-record").getByText("refunded", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await page.locator(".order").first().waitFor();
  await page
    .getByRole("combobox", { name: /Order status/ })
    .first()
    .selectOption("Shipped");
  await page.getByText("Order updated", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Products", exact: true }).click();
  await page.locator(".inventory-row").first().waitFor();
  if (capture) await page.screenshot({ path: screenshot("studio") });
  await page.getByRole("button", { name: "Add product" }).click();
  await page.getByLabel("Painting title").fill("Gallery flow study");
  await page.getByLabel("Price (₹)").fill("1500");
  await page.getByLabel("Medium", { exact: true }).fill("Ink on paper");
  await page.getByLabel("Dimensions (optional)").fill("20 × 30 cm");
  await page
    .getByLabel("Description")
    .fill("A test listing in the temporary shop.");
  await page
    .getByLabel(/^Product image/)
    .setInputFiles(root + "/public/images/halo.webp");
  await page
    .getByLabel(/^Additional photographs/)
    .setInputFiles(root + "/public/images/halo-angle.webp");
  await page.getByRole("button", { name: "Save product" }).click();
  const painting = page
    .locator(".inventory-row")
    .filter({ hasText: "Gallery flow study" });
  await painting.waitFor();
  await painting.locator("img").evaluate((image) => image.decode());
  await page.getByRole("button", { name: "Accounts", exact: true }).click();
  await page.getByText("buyer@yume.example").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Desktop/mobile, artwork transitions, filters, bag and wishlist, demo/Stripe checkout-mode gating, saved addresses, and admin product upload passed.",
  );
} finally {
  await browser?.close();
  await web.close();
  await new Promise((resolve) => api.close(resolve));
  await db.close();
}
