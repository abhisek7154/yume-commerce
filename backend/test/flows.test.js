import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { openDatabase, one } from "../src/db.js";
import { seed } from "../src/seed.js";
import { createApp } from "../src/app.js";
import { paymentMode, razorpay } from "../src/payments.js";

const settings = {
  demo: true,
  localData: "memory://",
  origin: "http://localhost:5173",
  cloud: "fixture",
  cloudKey: "example",
  cloudSecret: "unit-test-only",
  paymentProvider: "razorpay",
  enableRealPayments: true,
  demoPayments: false,
};
const delivery = {
  name: "Test Buyer",
  phone: "0000000000",
  street: "12 Sample Street",
  city: "Test City",
  region: "Test State",
  postalCode: "110001",
  country: "India",
};
let db, server, base, buyer, sales, admin, catalog;
async function request(
  path,
  { token, method = "GET", body, status = 200 } = {},
) {
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json();
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
}
async function login(role) {
  return request("/auth/login", {
    method: "POST",
    body: { email: role + "@yume.example", password: "YumeDemo24!" },
  });
}
before(async () => {
  db = await openDatabase(settings);
  await seed(db, settings);
  server = createApp(db, settings).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = "http://127.0.0.1:" + server.address().port + "/api";
  [buyer, sales, admin] = await Promise.all(
    ["buyer", "sales", "admin"].map(login),
  );
  catalog = (await request("/catalog")).products;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
});
test("Stripe requires an explicit mode, matching key, and webhook secret", () => {
  assert.equal(
    paymentMode({
      stripeSecretKey: "sk_test_fixture",
      razorKey: "rzp_live_fixture",
      razorSecret: "private-fixture-secret",
      paymentProvider: "razorpay",
      enableRealPayments: true,
      demoPayments: false,
    }),
    "demo",
  );
  assert.equal(
    paymentMode({
      paymentMode: "stripe-test",
      stripeSecretKey: "sk_test_fixture",
      stripeWebhookSecret: "whsec_fixture",
    }),
    "stripe-test",
  );
  assert.equal(
    paymentMode({
      paymentMode: "stripe-live",
      stripeSecretKey: "sk_live_fixture",
      stripeWebhookSecret: "whsec_fixture",
    }),
    "stripe-live",
  );
  assert.equal(
    paymentMode({
      paymentMode: "stripe-live",
      stripeSecretKey: "sk_test_fixture",
      stripeWebhookSecret: "whsec_fixture",
    }),
    "unavailable",
  );
  assert.equal(
    paymentMode({
      paymentMode: "stripe-live",
      stripeSecretKey: "sk_live_fixture",
    }),
    "unavailable",
  );
});

test("Catalog combines keyword, category and inclusive price filters", async () => {
  assert.equal(catalog.length, 9);
  const { products } = await request(
    "/catalog?category=Lighting&q=paper&min=4800&max=4800&sort=high",
  );
  assert.deepEqual(
    products.map((p) => p.name),
    ["Halo Paper Pendant"],
  );
  await request("/catalog?min=9&max=1", { status: 400 });
  const usd = await request(
    "/catalog?currency=USD&category=Paintings&min=9.59&max=9.59",
  );
  assert.deepEqual(
    usd.products.map((p) => p.name),
    ["Reed Water"],
  );
  const yen = await request(
    "/catalog?currency=JPY&category=Paintings&min=1546&max=1546",
  );
  assert.deepEqual(
    yen.products.map((p) => p.name),
    ["Reed Water"],
  );
  await request("/catalog?currency=invalid", { status: 400 });
});
test("New accounts receive the buyer role, sessions follow current permissions and disablement", async () => {
  const registered = await request("/auth/register", {
    method: "POST",
    status: 201,
    body: {
      name: "Test Buyer",
      email: "test@yume.example",
      password: "unique-test-password",
      role: "admin",
    },
  });
  assert.equal(registered.user.role, "user");
  const stored = await one(db, "SELECT password_hash FROM users WHERE id=$1", [
    registered.user.id,
  ]);
  assert.notEqual(stored.password_hash, "unique-test-password");
  await request("/admin/stats", { token: registered.token, status: 403 });
  await request("/admin/users/" + registered.user.id, {
    token: admin.token,
    method: "PATCH",
    body: { role: "sales", enabled: true },
  });
  assert.equal(
    (await request("/auth/me", { token: registered.token })).role,
    "sales",
  );
  await request("/admin/users/" + registered.user.id, {
    token: admin.token,
    method: "PATCH",
    body: { role: "sales", enabled: false },
  });
  await request("/auth/me", { token: registered.token, status: 401 });
});
test("Saved delivery addresses persist privately and can be updated or removed", async () => {
  assert.deepEqual(await request("/addresses", { token: buyer.token }), []);
  const home = await request("/addresses", {
    token: buyer.token,
    method: "POST",
    status: 201,
    body: { ...delivery, label: "Home", isDefault: true },
  });
  const office = await request("/addresses", {
    token: buyer.token,
    method: "POST",
    status: 201,
    body: {
      ...delivery,
      label: "Studio",
      street: "24 Gallery Lane",
      city: "North City",
      isDefault: true,
    },
  });
  assert.equal(office.isDefault, true);
  assert.deepEqual(
    (await request("/addresses", { token: buyer.token })).map((address) => [
      address.label,
      address.isDefault,
    ]),
    [
      ["Studio", true],
      ["Home", false],
    ],
  );
  assert.deepEqual(await request("/addresses", { token: sales.token }), []);
  await request("/addresses/" + office.id, {
    token: sales.token,
    method: "PUT",
    body: { ...delivery, label: "Other", isDefault: true },
    status: 404,
  });
  const updated = await request("/addresses/" + office.id, {
    token: buyer.token,
    method: "PUT",
    body: {
      ...delivery,
      label: "Studio",
      street: "25 Gallery Lane",
      city: "North City",
      isDefault: true,
    },
  });
  assert.equal(updated.street, "25 Gallery Lane");
  await request("/addresses/" + home.id, {
    token: buyer.token,
    method: "DELETE",
    status: 204,
  });
  const remaining = await request("/addresses", { token: buyer.token });
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].isDefault, true);
  await request("/addresses", {
    token: buyer.token,
    method: "POST",
    status: 400,
    body: { ...delivery, label: "Invalid", postalCode: "bad" },
  });
});
test("Sales staff can manage their own signed uploads and admins can manage every product", async () => {
  await request("/manage/products", { status: 401 });
  await request("/uploads/sign", {
    method: "POST",
    token: buyer.token,
    status: 403,
  });
  const ticket = await request("/uploads/sign", {
    method: "POST",
    token: sales.token,
  });
  const params = { ...ticket.params };
  delete params.api_key;
  delete params.signature;
  const canonical = Object.keys(params)
    .sort()
    .map((k) => k + "=" + params[k])
    .join("&");
  assert.equal(
    ticket.params.signature,
    createHash("sha1")
      .update(canonical + settings.cloudSecret)
      .digest("hex"),
  );
  const public_id = params.folder + "/" + params.public_id,
    version = 1780000000;
  const signature = createHash("sha1")
    .update(
      "public_id=" + public_id + "&version=" + version + settings.cloudSecret,
    )
    .digest("hex");
  const body = {
    name: "Test bowl",
    category: "Ceramics",
    material: "Clay",
    description: "A handmade bowl.",
    price: 140000,
    image:
      "https://res.cloudinary.com/fixture/image/upload/v" +
      version +
      "/" +
      public_id +
      ".jpg",
    upload: { public_id, version, signature },
  };
  const p = await request("/products", {
    method: "POST",
    token: sales.token,
    body,
    status: 201,
  });
  assert.equal(p.owner_id, sales.user.id);
  await request("/products/" + p.id, {
    method: "PUT",
    token: sales.token,
    body: { ...p, name: "Small bowl" },
  });
  const other = catalog.find((item) => item.owner_id !== sales.user.id);
  await request("/products/" + other.id, {
    method: "PUT",
    token: sales.token,
    body: other,
    status: 403,
  });
  await request("/products/" + p.id, {
    method: "DELETE",
    token: admin.token,
    status: 204,
  });
  assert.equal(
    (await request("/manage/products", { token: sales.token })).some(
      (item) => item.id === p.id,
    ),
    false,
  );
});
test("Wishlist and bag changes persist and remain private", async () => {
  const id = catalog[0].id;
  const write = (kind, quantity) =>
    request("/bag/" + kind + "/" + id, {
      method: "PUT",
      token: buyer.token,
      body: { quantity },
    });
  await write("wishlist", 1);
  await write("wishlist", 1);
  await write("cart", 2);
  const bag = await request("/bag", { token: buyer.token });
  assert.equal(bag.wishlist.length, 1);
  assert.equal(bag.cart[0].quantity, 2);
  assert.equal((await request("/bag", { token: admin.token })).cart.length, 0);
  await write("wishlist", 0);
  await write("cart", 0);
});
test("A painting can be published with a stored photo, found by medium and edited without reuploading", async () => {
  const cloud = settings.cloud;
  let product;
  try {
    settings.cloud = "";
    assert.equal(
      (await request("/uploads/sign", { token: sales.token, method: "POST" }))
        .storage,
      "database",
    );
    const photo = await readFile(
      new URL("../../frontend/public/images/halo.webp", import.meta.url),
    );
    const listing = {
      name: "Window study",
      category: "Paintings",
      material: "Gouache",
      dimensions: "20 × 30 cm",
      description: "Study on paper.",
      price: 250000,
      photoData: photo.toString("base64"),
      gallery: [{ photoData: photo.toString("base64") }],
    };
    await request("/products", {
      token: buyer.token,
      method: "POST",
      body: listing,
      status: 403,
    });
    await request("/products", {
      token: sales.token,
      method: "POST",
      body: { ...listing, photoData: "invalid" },
      status: 400,
    });
    product = await request("/products", {
      token: sales.token,
      method: "POST",
      body: listing,
      status: 201,
    });
    assert.equal(product.dimensions, listing.dimensions);
    const photoResponse = await fetch(new URL(product.image, base));
    assert.equal(photoResponse.headers.get("content-type"), "image/webp");
    assert.deepEqual(Buffer.from(await photoResponse.arrayBuffer()), photo);
    const found = await request("/catalog?category=Paintings&q=gouache");
    assert.deepEqual(
      found.products.map((p) => p.id),
      [product.id],
    );
    const edited = await request("/products/" + product.id, {
      token: sales.token,
      method: "PUT",
      body: { ...product, dimensions: "21 × 30 cm" },
    });
    assert.equal(product.gallery.length, 1);
    assert.deepEqual(edited.gallery, product.gallery);
    assert.equal(edited.image, product.image);
    assert.equal(edited.dimensions, "21 × 30 cm");
  } finally {
    settings.cloud = cloud;
    if (product)
      await request("/products/" + product.id, {
        token: sales.token,
        method: "DELETE",
        status: 204,
      });
  }
});
test("A guest bag merges into the account once and uses current catalog prices", async () => {
  const item = catalog[0];
  const cartPath = "/bag/cart/" + item.id;
  await request(cartPath, {
    token: buyer.token,
    method: "PUT",
    body: { quantity: 1 },
  });
  const payload = {
    importId: randomUUID(),
    items: [
      { id: item.id, quantity: 2, price: 1 },
      { id: randomUUID(), quantity: 1 },
    ],
  };
  const merge = () =>
    request("/bag/import", {
      method: "POST",
      token: buyer.token,
      body: payload,
    });
  for (const result of [await merge(), await merge()]) {
    assert.equal(result.cart.length, 1);
    assert.equal(result.cart[0].quantity, 3);
    assert.equal(result.cart[0].price, item.price);
  }
  await request(cartPath, {
    token: buyer.token,
    method: "PUT",
    body: { quantity: 0 },
  });
});
test("Demo capture creates one order, preserves cart additions, scopes seller revenue and updates fulfillment", async () => {
  const owned = catalog.find((p) => p.owner_id === sales.user.id),
    other = catalog.find((p) => p.owner_id !== sales.user.id);
  const set = (p, quantity) =>
    request("/bag/cart/" + p.id, {
      method: "PUT",
      token: buyer.token,
      body: { quantity },
    });
  await set(owned, 2);
  await set(other, 1);
  await request("/checkout", {
    method: "POST",
    token: buyer.token,
    status: 400,
  });
  await request("/checkout", {
    method: "POST",
    token: buyer.token,
    body: { delivery, expectedAmount: 1 },
    status: 409,
  });
  await request("/checkout", {
    method: "POST",
    token: buyer.token,
    body: { delivery: { ...delivery, postalCode: "bad" } },
    status: 400,
  });
  const checkout = await request("/checkout", {
    method: "POST",
    token: buyer.token,
    body: { amount: 1, delivery },
  });
  assert.equal(checkout.amount, 2 * owned.price + other.price);
  assert.equal(checkout.demo, true);
  assert.equal(
    (
      await request("/checkout", {
        method: "POST",
        token: buyer.token,
        body: { delivery },
      })
    ).order_id,
    checkout.order_id,
  );
  await set(owned, 3);
  const idempotencyKey = randomUUID();
  const complete = () =>
    request("/checkout/demo/complete", {
      method: "POST",
      token: buyer.token,
      body: {
        order_id: checkout.order_id,
        method: "card",
        scenario: "success",
        idempotencyKey,
      },
    });
  const receipts = await Promise.all([complete(), complete()]);
  assert.equal(receipts[0].id, receipts[1].id);
  assert.equal(receipts[0].demo, true);
  assert.equal(receipts[0].status, "succeeded");
  const remaining = (await request("/bag", { token: buyer.token })).cart;
  assert.deepEqual(
    remaining.map((i) => [i.id, i.quantity]),
    [[owned.id, 1]],
  );
  const sellerOrders = await request("/orders", { token: sales.token });
  assert.equal(sellerOrders[0].total, owned.price * 2);
  assert.equal(sellerOrders[0].items.length, 1);
  assert.equal(
    (await request("/orders", { token: admin.token }))[0].items.length,
    2,
  );
  const stats = await request("/admin/stats", { token: admin.token });
  assert.equal(stats.orders, 1);
  assert.equal(stats.sales, checkout.amount);
  await request("/orders/" + receipts[0].id, {
    token: admin.token,
    method: "PATCH",
    body: {
      status: "Shipped",
      carrier: "Test post",
      trackingNumber: "TEST001",
    },
  });
  assert.equal(
    (await request("/orders", { token: buyer.token }))[0].status,
    "Shipped",
  );
  const shipment = (await request("/orders", { token: buyer.token }))[0];
  assert.deepEqual(shipment.delivery, delivery);
  assert.equal(shipment.tracking_number, "TEST001");
  assert.ok(shipment.shipped_at);
  await request("/orders/" + shipment.id, {
    token: admin.token,
    method: "PATCH",
    body: { status: "Processing" },
    status: 409,
  });
});
test("Logout revokes the session", async () => {
  const fresh = await login("buyer");
  await request("/auth/logout", {
    token: fresh.token,
    method: "POST",
    status: 204,
  });
  await request("/auth/me", { token: fresh.token, status: 401 });
});

test("Private startup disables demo access and reconciles exactly one administrator", async () => {
  const privateDb = await openDatabase({
    ...settings,
    localData: "memory://",
  });
  const privateSettings = {
    ...settings,
    production: true,
    demo: false,
    adminEmail: "owner@example.com",
    adminPassword: "A private owner password 123!",
  };
  let privateServer;
  try {
    await seed(privateDb, settings);
    const oldAdmin = await one(
      privateDb,
      "SELECT id FROM users WHERE email='admin@yume.example'",
    );
    await privateDb.query(
      "INSERT INTO sessions VALUES ('legacy-demo-session',$1,now()+interval '1 day')",
      [oldAdmin.id],
    );
    await seed(privateDb, privateSettings);
    await seed(privateDb, privateSettings);

    const accounts = (
      await privateDb.query(
        "SELECT email,role,enabled FROM users ORDER BY email",
      )
    ).rows;
    assert.deepEqual(
      accounts
        .filter((account) => account.role === "admin")
        .map((a) => a.email),
      ["owner@example.com"],
    );
    assert.equal(
      accounts
        .filter((account) => account.email.endsWith("@yume.example"))
        .every((account) => !account.enabled),
      true,
    );
    assert.equal(
      await one(
        privateDb,
        "SELECT digest FROM sessions WHERE digest='legacy-demo-session'",
      ),
      undefined,
    );
    assert.equal(
      (await privateDb.query("SELECT id FROM products")).rows.length,
      10,
    );
    const qaPainting = await one(
      privateDb,
      "SELECT name,price,image FROM products WHERE name='Moon Over Still Water'",
    );
    assert.deepEqual(qaPainting, {
      name: "Moon Over Still Water",
      price: 100,
      image: "/images/moon-over-still-water.svg",
    });
    assert.equal(accounts.length, 4);

    privateServer = createApp(privateDb, privateSettings).listen(
      0,
      "127.0.0.1",
    );
    await new Promise((resolve) => privateServer.once("listening", resolve));
    const privateBase =
      "http://127.0.0.1:" + privateServer.address().port + "/api";
    const login = await fetch(privateBase + "/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: privateSettings.adminEmail,
        password: privateSettings.adminPassword,
      }),
    });
    assert.equal(login.status, 200);
    const owner = await login.json();
    assert.equal(owner.user.role, "admin");
    const promote = await fetch(privateBase + "/admin/users/" + oldAdmin.id, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + owner.token,
      },
      body: JSON.stringify({ role: "admin", enabled: true }),
    });
    assert.equal(promote.status, 400);
  } finally {
    if (privateServer)
      await new Promise((resolve) => privateServer.close(resolve));
    await privateDb.close();
  }
});

test("Demo checkout creates a no-charge order once and clears only purchased cart quantities", async () => {
  const demoSettings = {
    ...settings,
    localData: "memory://",
    demoPayments: true,
  };
  const demoDb = await openDatabase(demoSettings);
  let demoServer;
  try {
    await seed(demoDb, demoSettings);
    demoServer = createApp(demoDb, demoSettings).listen(0, "127.0.0.1");
    await new Promise((resolve) => demoServer.once("listening", resolve));
    const demoBase = "http://127.0.0.1:" + demoServer.address().port + "/api";
    const call = async (
      path,
      { token, method = "GET", body, status = 200 } = {},
    ) => {
      const response = await fetch(demoBase + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = response.status === 204 ? null : await response.json();
      assert.equal(response.status, status, JSON.stringify(data));
      return data;
    };
    assert.equal((await call("/settings")).paymentMode, "demo");
    const session = await call("/auth/login", {
      method: "POST",
      body: { email: "buyer@yume.example", password: "YumeDemo24!" },
    });
    const product = (await call("/catalog")).products[0];
    await call("/bag/cart/" + product.id, {
      token: session.token,
      method: "PUT",
      body: { quantity: 2 },
    });
    const checkout = await call("/checkout", {
      token: session.token,
      method: "POST",
      body: { amount: 1, delivery },
    });
    assert.equal(checkout.demo, true);
    assert.equal(checkout.amount, product.price * 2);
    assert.equal(checkout.key, undefined);
    const reused = await call("/checkout", {
      token: session.token,
      method: "POST",
      body: { delivery },
    });
    assert.equal(reused.order_id, checkout.order_id);
    const retryKey = randomUUID();
    const scenarios = [
      ["failure", "upi", "failed"],
      ["pending", "wallet", "pending"],
      ["cancelled", "cod", "cancelled"],
      ["timeout", "netbanking", "timed_out"],
    ];
    let firstFailure;
    for (const [scenario, method, status] of scenarios) {
      const body = {
        order_id: checkout.order_id,
        method,
        scenario,
        idempotencyKey: scenario === "failure" ? retryKey : randomUUID(),
      };
      const result = await call("/checkout/demo/complete", {
        token: session.token,
        method: "POST",
        body,
      });
      assert.equal(result.demo, true);
      assert.equal(result.status, status);
      assert.match(result.transactionId, /^YUME-DEMO-TXN-[A-F0-9]{8}$/);
      if (scenario === "failure") firstFailure = result;
    }
    const repeatedFailure = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: {
        order_id: checkout.order_id,
        method: "upi",
        scenario: "success",
        idempotencyKey: retryKey,
      },
    });
    assert.equal(repeatedFailure.status, "failed");
    assert.equal(repeatedFailure.transactionId, firstFailure.transactionId);
    assert.equal((await call("/orders", { token: session.token })).length, 0);
    const successKey = randomUUID();
    const completed = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: {
        order_id: checkout.order_id,
        method: "card",
        scenario: "success",
        idempotencyKey: successKey,
      },
    });
    const repeated = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: {
        order_id: checkout.order_id,
        method: "card",
        scenario: "success",
        idempotencyKey: successKey,
      },
    });
    const anotherSuccess = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: {
        order_id: checkout.order_id,
        method: "cod",
        scenario: "success",
        idempotencyKey: randomUUID(),
      },
    });
    assert.equal(completed.status, "succeeded");
    assert.equal(completed.demo, true);
    assert.match(completed.transactionId, /^YUME-DEMO-TXN-[A-F0-9]{8}$/);
    assert.equal(repeated.id, completed.id);
    assert.equal(repeated.transactionId, completed.transactionId);
    assert.equal(anotherSuccess.id, completed.id);
    assert.equal(
      (await one(demoDb, "SELECT count(*)::int AS value FROM payments")).value,
      1,
    );
    assert.equal(
      (await one(demoDb, "SELECT count(*)::int AS value FROM payment_attempts"))
        .value,
      5,
    );
    assert.equal(
      (await one(demoDb, "SELECT count(*)::int AS value FROM payment_events"))
        .value,
      5,
    );
    const orders = await call("/orders", { token: session.token });
    assert.equal(orders.length, 1);
    assert.equal(orders[0].payment_mode, "demo");
    assert.equal(orders[0].demo_method, "card");
    assert.deepEqual((await call("/bag", { token: session.token })).cart, []);
    const [buyerPayment] = await call("/payments", { token: session.token });
    assert.equal(buyerPayment.status, "succeeded");
    assert.equal(buyerPayment.attempts.length, 5);
    const adminSession = await call("/auth/login", {
      method: "POST",
      body: { email: "admin@yume.example", password: "YumeDemo24!" },
    });
    const denied = await fetch(demoBase + "/admin/payments", {
      headers: { Authorization: "Bearer " + session.token },
    });
    assert.equal(denied.status, 403);
    const [adminPayment] = await call("/admin/payments", {
      token: adminSession.token,
    });
    assert.equal(adminPayment.id, buyerPayment.id);
    const refundKey = randomUUID();
    const partialAmount = Math.floor(buyerPayment.amount / 2);
    const firstRefund = await call(
      "/admin/payments/" + buyerPayment.id + "/refunds",
      {
        token: adminSession.token,
        method: "POST",
        status: 201,
        body: {
          amount: partialAmount,
          reason: "Demo refund test",
          idempotencyKey: refundKey,
        },
      },
    );
    const repeatedRefund = await call(
      "/admin/payments/" + buyerPayment.id + "/refunds",
      {
        token: adminSession.token,
        method: "POST",
        status: 201,
        body: {
          amount: partialAmount,
          reason: "Demo refund test",
          idempotencyKey: refundKey,
        },
      },
    );
    assert.equal(firstRefund.simulated, true);
    assert.equal(firstRefund.status, "completed");
    assert.equal(firstRefund.id, repeatedRefund.id);
    assert.match(firstRefund.provider_refund_id, /^YUME-DEMO-REF-[A-F0-9]{8}$/);
    const finalRefund = await call(
      "/admin/payments/" + buyerPayment.id + "/refunds",
      {
        token: adminSession.token,
        method: "POST",
        status: 201,
        body: { reason: "Complete demo refund", idempotencyKey: randomUUID() },
      },
    );
    assert.equal(finalRefund.amount, buyerPayment.amount - partialAmount);
    const afterRefund = await call("/admin/payments", {
      token: adminSession.token,
    });
    assert.equal(afterRefund[0].status, "refunded");
    assert.equal(afterRefund[0].refunds.length, 2);
    await call("/admin/payments/" + buyerPayment.id + "/refunds", {
      token: adminSession.token,
      method: "POST",
      status: 409,
      body: { reason: "Too much", idempotencyKey: randomUUID() },
    });
  } finally {
    if (demoServer) await new Promise((resolve) => demoServer.close(resolve));
    await demoDb.close();
  }
});

test("Provider gateways stay disabled even when credentials are configured", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error("Payment providers must not be contacted.");
  };
  try {
    const gateway = razorpay({
      stripeSecretKey: "sk_test_fixture",
      razorKey: "rzp_live_fixture",
      razorSecret: "private-fixture-secret",
      paymentProvider: "razorpay",
      enableRealPayments: true,
      demoPayments: false,
    });
    assert.equal(gateway.mode, "demo");
    await assert.rejects(gateway.create(100, "receipt"), { status: 503 });
    assert.deepEqual(calls, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Stripe Checkout verifies payment, records it once, and accepts signed webhooks", async () => {
  const stripeSettings = {
    ...settings,
    paymentMode: "stripe-test",
    stripeSecretKey: "sk_test_fixture",
    stripeWebhookSecret: "whsec_fixture",
  };
  const stripeDb = await openDatabase({
    ...stripeSettings,
    localData: "memory://",
  });
  let stripeServer;
  const originalFetch = globalThis.fetch;
  let session;
  let paymentCompleted = false;
  const stripeCalls = [];
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).startsWith("https://api.stripe.com/"))
      return originalFetch(url, options);
    stripeCalls.push({ url: String(url), options });
    if (options.method === "POST") {
      const body = new URLSearchParams(options.body);
      const quantity = Number(body.get("line_items[0][quantity]"));
      const unitAmount = Number(
        body.get("line_items[0][price_data][unit_amount]"),
      );
      session = {
        id: "cs_test_checkout123",
        url: "https://checkout.stripe.com/c/pay/cs_test_checkout123",
        amount_total: quantity * unitAmount,
        currency: body.get("line_items[0][price_data][currency]"),
        status: "open",
        payment_status: "unpaid",
        mode: "payment",
        client_reference_id: body.get("client_reference_id"),
        metadata: {
          attempt_id: body.get("metadata[attempt_id]"),
          user_id: body.get("metadata[user_id]"),
        },
        payment_intent: null,
        payment_method_types: ["card"],
      };
      return new Response(JSON.stringify(session), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        ...session,
        status: paymentCompleted ? "complete" : "open",
        payment_status: paymentCompleted ? "paid" : "unpaid",
        payment_intent: paymentCompleted ? "pi_testfixture123" : null,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  try {
    await seed(stripeDb, stripeSettings);
    stripeServer = createApp(stripeDb, stripeSettings).listen(0, "127.0.0.1");
    await new Promise((resolve) => stripeServer.once("listening", resolve));
    const stripeBase =
      "http://127.0.0.1:" + stripeServer.address().port + "/api";
    const call = async (
      path,
      { token, method = "GET", body, status = 200 } = {},
    ) => {
      const response = await originalFetch(stripeBase + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await response.json();
      assert.equal(response.status, status, JSON.stringify(data));
      return data;
    };
    const settingsResult = await call("/settings");
    assert.equal(settingsResult.paymentMode, "stripe-test");
    const buyerSession = await call("/auth/login", {
      method: "POST",
      body: { email: "buyer@yume.example", password: "YumeDemo24!" },
    });
    const product = (await call("/catalog")).products[0];
    await call("/bag/cart/" + product.id, {
      token: buyerSession.token,
      method: "PUT",
      body: { quantity: 1 },
    });
    const checkout = await call("/checkout", {
      token: buyerSession.token,
      method: "POST",
      body: {
        delivery,
        currency: "INR",
        expectedAmount: product.price,
      },
    });
    assert.equal(checkout.stripe, true);
    assert.match(checkout.checkout_url, /^https:\/\/checkout\.stripe\.com\//);
    paymentCompleted = true;
    const createSession = stripeCalls.find(
      (request) => request.options.method === "POST",
    );
    assert.equal(
      createSession.options.headers["Idempotency-Key"].startsWith(
        "yume-checkout-",
      ),
      true,
    );
    assert.equal(
      new URLSearchParams(createSession.options.body).has(
        "payment_method_types[0]",
      ),
      false,
      "Stripe Dashboard dynamic payment methods remain enabled",
    );
    const verified = await call("/checkout/stripe/verify", {
      token: buyerSession.token,
      method: "POST",
      body: { session_id: checkout.session_id },
    });
    assert.equal(verified.stripe, true);
    let payments = await call("/payments", { token: buyerSession.token });
    assert.equal(payments.length, 1);
    assert.equal(payments[0].provider, "stripe");
    assert.equal(payments[0].mode, "test");
    assert.equal(payments[0].method, "card");
    assert.equal(payments[0].status, "succeeded");
    const testOrders = await call("/orders", { token: buyerSession.token });
    assert.equal(testOrders.length, 1);
    assert.equal(testOrders[0].status, "Payment Pending");
    const adminSession = await call("/auth/login", {
      method: "POST",
      body: { email: "admin@yume.example", password: "YumeDemo24!" },
    });
    await call("/orders/" + testOrders[0].id, {
      token: adminSession.token,
      method: "PATCH",
      body: { status: "Processing" },
      status: 409,
    });

    const eventBody = JSON.stringify({
      id: "evt_testfixture123",
      type: "checkout.session.completed",
      data: {
        object: {
          ...session,
          status: "complete",
          payment_status: "paid",
          payment_intent: "pi_testfixture123",
        },
      },
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", stripeSettings.stripeWebhookSecret)
      .update(timestamp + "." + eventBody)
      .digest("hex");
    const invalidWebhook = await originalFetch(
      stripeBase + "/webhooks/stripe",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Stripe-Signature": "t=" + timestamp + ",v1=" + "0".repeat(64),
        },
        body: eventBody,
      },
    );
    assert.equal(invalidWebhook.status, 400);
    const webhook = await originalFetch(stripeBase + "/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": "t=" + timestamp + ",v1=" + signature,
      },
      body: eventBody,
    });
    assert.equal(webhook.status, 200, await webhook.clone().text());
    const repeatedWebhook = await originalFetch(
      stripeBase + "/webhooks/stripe",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Stripe-Signature": "t=" + timestamp + ",v1=" + signature,
        },
        body: eventBody,
      },
    );
    assert.equal(repeatedWebhook.status, 200);
    payments = await call("/payments", { token: buyerSession.token });
    assert.equal(payments.length, 1);
    assert.equal((await call("/orders", { token: buyerSession.token })).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (stripeServer)
      await new Promise((resolve) => stripeServer.close(resolve));
    await stripeDb.close();
  }
});

test("Direct UPI needs a matched bank credit and creates a single fulfillment order", async () => {
  const upiServer = createApp(db, {
    ...settings,
    demo: false,
    upiPayee: "studio@test",
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => upiServer.once("listening", resolve));
  const prior = base;
  base = "http://127.0.0.1:" + upiServer.address().port + "/api";
  try {
    const customer = await request("/auth/register", {
      method: "POST",
      status: 201,
      body: {
        name: "UPI buyer",
        email: "upi@example.test",
        password: "Yume-local-12345",
      },
    });
    await request("/bag/cart/" + catalog[0].id, {
      token: customer.token,
      method: "PUT",
      body: { quantity: 1 },
    });
    const options = {
      token: customer.token,
      method: "POST",
      body: {
        preferredMethod: "UPI",
        currency: "INR",
        delivery,
        expectedAmount: catalog[0].price,
      },
    };
    const pay = await request("/checkout", options);
    assert.equal(pay.upi_payee, "studio@test");
    assert.equal(pay.amount, catalog[0].price);
    assert.equal((await request("/checkout", options)).id, pay.id);
    const proof = {
      reference: "123456789012",
      proof: {
        mime: "image/png",
        name: "transfer-proof.png",
        data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=",
      },
    };
    const confirm = "/admin/upi/" + pay.id + "/confirm";
    await request(confirm, {
      token: admin.token,
      method: "POST",
      status: 409,
      body: proof,
    });
    await request("/upi/" + pay.id + "/reference", {
      token: sales.token,
      method: "POST",
      status: 404,
      body: proof,
    });
    await request("/upi/" + pay.id + "/reference", {
      token: customer.token,
      method: "POST",
      body: proof,
    });
    const [buyerPayment] = await request("/payments", { token: customer.token });
    assert.equal(buyerPayment.status, "pending_verification");
    assert.equal(buyerPayment.upi_reference, proof.reference);
    assert.equal(buyerPayment.has_upi_proof, true);
    assert.equal(
      (await request("/orders", { token: customer.token })).length,
      0,
    );
    const adminPayments = await request("/admin/payments", {
      token: admin.token,
    });
    assert.equal(
      adminPayments.find((payment) => payment.id === pay.id).has_upi_proof,
      true,
    );
    const proofResponse = await fetch(
      base + "/admin/payments/" + pay.id + "/proof",
      { headers: { Authorization: "Bearer " + admin.token } },
    );
    assert.equal(proofResponse.status, 200);
    assert.equal(proofResponse.headers.get("content-type"), "image/png");
    const review = await request("/admin/upi/" + pay.id + "/review", {
      token: admin.token,
      method: "POST",
      body: {
        action: "request_info",
        reason: "Confirm the bank posting date.",
        notes: "QA-only test transaction.",
      },
    });
    assert.equal(review.status, "pending");
    const [buyerAfterReview] = await request("/payments", {
      token: customer.token,
    });
    assert.equal(buyerAfterReview.customer_message, "Confirm the bank posting date.");
    assert.equal(
      (await request("/admin/payments/" + pay.id + "/history", {
        token: admin.token,
      })).length,
      2,
    );
    await request("/bag/cart/" + catalog[0].id, {
      token: customer.token,
      method: "PUT",
      body: { quantity: 1 },
    });
    const duplicatePayment = await request("/checkout", options);
    await request("/upi/" + duplicatePayment.id + "/reference", {
      token: customer.token,
      method: "POST",
      status: 409,
      body: { reference: proof.reference },
    });
    await request(confirm, {
      token: customer.token,
      method: "POST",
      status: 403,
      body: { reference: proof.reference, amount: pay.amount },
    });
    await request(confirm, {
      token: admin.token,
      method: "POST",
      status: 409,
      body: { reference: proof.reference, amount: 1 },
    });
    const receipt = await request(confirm, {
      token: admin.token,
      method: "POST",
      body: { reference: proof.reference, amount: pay.amount },
    });
    assert.deepEqual(
      await request(confirm, {
        token: admin.token,
        method: "POST",
        body: { reference: proof.reference, amount: pay.amount },
      }),
      receipt,
    );
    const orders = await request("/orders", { token: customer.token });
    assert.equal(orders.length, 1);
    assert.equal(orders[0].status, "Order Confirmed");
    assert.equal(orders[0].payment_mode, "upi");
    for (const status of ["Processing", "Packed", "Shipped", "Out for Delivery", "Delivered"]) {
      const updated = await request("/orders/" + orders[0].id, {
        token: admin.token, method: "PATCH", body: { status },
      });
      assert.equal(updated.status, status);
    }
    await request("/admin/upi/" + duplicatePayment.id + "/review", {
      token: admin.token,
      method: "POST",
      body: {
        action: "reject",
        reason: "QA-only duplicate reference scenario.",
      },
    });
    const rejected = await request("/admin/payments", { token: admin.token });
    assert.equal(
      rejected.find((payment) => payment.id === duplicatePayment.id).status,
      "rejected",
    );
    assert.equal(
      (await request("/orders", { token: customer.token })).length,
      1,
      "Rejected or unverified UPI payments do not create fulfillment orders",
    );
  } finally {
    base = prior;
    await new Promise((resolve) => upiServer.close(resolve));
  }
});
