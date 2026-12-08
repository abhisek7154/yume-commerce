import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { openDatabase, one } from "../src/db.js";
import { seed } from "../src/seed.js";
import { createApp } from "../src/app.js";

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
