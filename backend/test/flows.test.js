import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { openDatabase, one } from "../src/db.js";
import { seed } from "../src/seed.js";
import { createApp } from "../src/app.js";
import { razorpay } from "../src/payments.js";

const settings = {
  demo: true,
  localData: "memory://",
  origin: "http://localhost:5173",
  cloud: "fixture",
  cloudKey: "example",
  cloudSecret: "unit-test-only",
};
const gateway = {
  key: "rzp_test_fixture",
  secret: "offline-fixture",
  status: "captured",
  orders: new Map(),
  async create(amount) {
    const id = "order_" + randomUUID().replaceAll("-", "");
    this.orders.set(id, amount);
    return { id, amount, currency: "INR" };
  },
  async payment(id) {
    const order = "order_" + id.slice(4);
    return {
      id,
      order_id: order,
      amount: this.orders.get(order),
      currency: "INR",
      status: this.status,
    };
  },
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
  server = createApp(db, settings, gateway).listen(0, "127.0.0.1");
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
test("Catalog combines keyword, category and inclusive price filters", async () => {
  assert.equal(catalog.length, 6);
  const { products } = await request(
    "/catalog?category=Lighting&q=paper&min=4800&max=4800&sort=high",
  );
  assert.deepEqual(
    products.map((p) => p.name),
    ["Halo Paper Pendant"],
  );
  await request("/catalog?min=9&max=1", { status: 400 });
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
test("Verified capture creates one order, preserves cart additions, scopes seller revenue and updates fulfillment", async () => {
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
  const order = await request("/checkout", {
    method: "POST",
    token: buyer.token,
    body: { amount: 1 },
  });
  assert.equal(order.amount, 2 * owned.price + other.price);
  assert.equal(
    (await request("/checkout", { method: "POST", token: buyer.token }))
      .order_id,
    order.order_id,
  );
  const payment = "pay_" + order.order_id.slice(6);
  const signature = createHmac("sha256", gateway.secret)
    .update(order.order_id + "|" + payment)
    .digest("hex");
  const body = {
    razorpay_order_id: order.order_id,
    razorpay_payment_id: payment,
    razorpay_signature: signature,
  };
  const verify = (token, payload, status = 200) =>
    request("/checkout/verify", {
      method: "POST",
      token,
      body: payload,
      status,
    });
  await verify(sales.token, body, 404);
  await verify(
    buyer.token,
    { ...body, razorpay_signature: "0".repeat(64) },
    400,
  );
  gateway.status = "authorized";
  await verify(buyer.token, body, 409);
  assert.equal((await request("/orders", { token: buyer.token })).length, 0);
  await set(owned, 3);
  gateway.status = "captured";
  const receipts = await Promise.all([
    verify(buyer.token, body),
    verify(buyer.token, body),
  ]);
  assert.equal(receipts[0].id, receipts[1].id);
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
  assert.equal(stats.sales, order.amount);
  await request("/orders/" + receipts[0].id, {
    token: admin.token,
    method: "PATCH",
    body: { status: "Shipped" },
  });
  assert.equal(
    (await request("/orders", { token: buyer.token }))[0].status,
    "Shipped",
  );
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
      await privateDb.query("SELECT email,role,enabled FROM users ORDER BY email")
    ).rows;
    assert.deepEqual(
      accounts.filter((account) => account.role === "admin").map((a) => a.email),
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
      6,
    );
    assert.equal(accounts.length, 4);

    privateServer = createApp(privateDb, privateSettings, gateway).listen(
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
    const promote = await fetch(
      privateBase + "/admin/users/" + oldAdmin.id,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + owner.token,
        },
        body: JSON.stringify({ role: "admin", enabled: true }),
      },
    );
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
    const call = async (path, { token, method = "GET", body } = {}) => {
      const response = await fetch(demoBase + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = response.status === 204 ? null : await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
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
      body: { amount: 1 },
    });
    assert.equal(checkout.demo, true);
    assert.equal(checkout.amount, product.price * 2);
    assert.equal(checkout.key, undefined);
    const reused = await call("/checkout", {
      token: session.token,
      method: "POST",
    });
    assert.equal(reused.order_id, checkout.order_id);
    const completed = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: { order_id: checkout.order_id },
    });
    const repeated = await call("/checkout/demo/complete", {
      token: session.token,
      method: "POST",
      body: { order_id: checkout.order_id },
    });
    assert.equal(completed.demo, true);
    assert.equal(repeated.id, completed.id);
    assert.equal((await call("/orders", { token: session.token })).length, 1);
    assert.deepEqual((await call("/bag", { token: session.token })).cart, []);
  } finally {
    if (demoServer)
      await new Promise((resolve) => demoServer.close(resolve));
    await demoDb.close();
  }
});

test("Razorpay gateway accepts test and live key IDs but rejects unknown key types", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      json: async () => ({ id: "order_fixture", amount: 100, currency: "INR" }),
    };
  };
  try {
    for (const prefix of ["rzp_test_", "rzp_live_"]) {
      const gateway = razorpay({
        razorKey: prefix + "fixture",
        razorSecret: "private-fixture-secret",
      });
      await gateway.create(100, "receipt");
      assert.equal(
        calls.at(-1).url,
        "https://api.razorpay.com/v1/orders",
      );
      assert.equal(
        calls.at(-1).options.headers.Authorization,
        "Basic " +
          Buffer.from(prefix + "fixture:private-fixture-secret").toString(
            "base64",
          ),
      );
    }
    await assert.rejects(
      razorpay({
        razorKey: "unknown_fixture",
        razorSecret: "private-fixture-secret",
      }).create(100, "receipt"),
      { status: 503 },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
