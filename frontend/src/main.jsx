import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Heart,
  Search,
  ShoppingBag,
  UserRound,
  ChevronDown,
  Menu,
  X,
  Check,
  Plus,
  CreditCard,
  Smartphone,
  Landmark,
  Wallet,
  Truck,
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./style.css";
import { api, money, loadCheckout } from "./api.js";
import { accountBag, readGuestCart, updateGuestCart } from "./guestCart.js";
import { cartAmount, unitAmount, prices } from "../../shared/pricing.mjs";
import { Catalog, categories } from "./Catalog.jsx";
import { ProductGallery, FloatingBag } from "./ShopDetails.jsx";
import { Studio } from "./Studio.jsx";
import { PaymentLogo } from "./PaymentLogo.jsx";
import { DirectUpi } from "./DirectUpi.jsx";
import { Account } from "./Account.jsx";
import {
  Brand,
  HomeBrand,
  Modal,
  IconButton,
  Empty,
  ProductCard,
  Bag,
} from "./ui.jsx";

const emptyBag = { cart: [], wishlist: [] };
const demoQrPattern = [
  "111010111",
  "101010101",
  "111111101",
  "000101010",
  "111010111",
  "101110001",
  "111001111",
  "100111001",
  "111010111",
];
const demoPaymentMethods = [
  {
    value: "upi",
    label: "UPI",
    icon: Smartphone,
    brands: ["UPI", "Google Pay", "PhonePe"],
  },
  {
    value: "card",
    label: "Credit or debit card",
    icon: CreditCard,
    brands: ["VISA", "Mastercard", "AMEX", "RuPay"],
  },
  {
    value: "netbanking",
    label: "Net banking",
    icon: Landmark,
    brands: ["Bank transfer"],
  },
  {
    value: "wallet",
    label: "Digital wallet",
    icon: Wallet,
    brands: ["Apple Pay", "Google Pay"],
  },
  {
    value: "cod",
    label: "Cash on delivery",
    icon: Truck,
    brands: ["Simulated only"],
  },
];
const route = () => {
  if (location.pathname === "/admin") return "admin";
  if (location.pathname === "/checkout") return "order-summary";
  if (location.pathname.startsWith("/order-confirmation")) return "order-confirmation";
  if (location.pathname === "/orders") return "orders";
  return [
    "shop",
    "paintings",
    "wishlist",
    "bag",
    "order-summary",
    "studio",
    "orders",
  ].includes(location.hash.slice(1))
    ? location.hash.slice(1)
    : "shop";
};
function App() {
  const [availableCurrencies, setAvailableCurrencies] = useState(["INR"]);
  const [preferredCurrency, setPreferredCurrency] = useState(() => {
    try {
      return localStorage.getItem("yume.currency") || "INR";
    } catch {
      return "INR";
    }
  });
  const currency = availableCurrencies.includes(preferredCurrency)
    ? preferredCurrency
    : "INR";
  const canVibrate =
    typeof navigator.vibrate === "function" && navigator.maxTouchPoints > 0;
  const [touchFeedback, setTouchFeedback] = useState(() => {
    try {
      return localStorage.getItem("yume.touchFeedback") !== "off";
    } catch {
      return true;
    }
  });
  const [page, setPage] = useState(route),
    [user, setUser] = useState(null),
    [ready, setReady] = useState(false),
    [demo, setDemo] = useState(false),
    [paymentMode, setPaymentMode] = useState("unavailable");
  const [bag, setBag] = useState(() => ({
      ...emptyBag,
      cart: readGuestCart().items,
    })),
    [auth, setAuth] = useState(false),
    [account, setAccount] = useState(false),
    [mobile, setMobile] = useState(false);
  const [categoryMenu, setCategoryMenu] = useState(false),
    [selection, setSelection] = useState(() =>
      location.hash === "#paintings" ? { category: "Paintings" } : null,
    ),
    [searchSignal, setSearchSignal] = useState(0);
  const [piece, setPiece] = useState(null),
    [choice, setChoice] = useState(1),
    [toast, setToast] = useState(""),
    [toastBag, setToastBag] = useState(false),
    [working, setWorking] = useState(false),
    [paymentError, setPaymentError] = useState(""),
    [demoPayment, setDemoPayment] = useState(null),
    [demoMethod, setDemoMethod] = useState("upi"),
    [demoScenario, setDemoScenario] = useState("success");
  const [directUpi, setDirectUpi] = useState(false);
  const [upiPayment, setUpiPayment] = useState(null);
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [revision, setRevision] = useState(0);
  const pending = useRef(null),
    lock = useRef(false),
    timer = useRef(null),
    menuRef = useRef(null);
  const notify = (text, showBag = false) => {
    clearTimeout(timer.current);
    setToastBag(showBag);
    setToast(text);
    timer.current = setTimeout(() => setToast(""), 4000);
  };
  useEffect(() => {
    const controller = new AbortController();
    function refreshSettings() {
      api("/settings", { signal: controller.signal })
        .then((s) => {
          setDirectUpi(s.directUpi === true);
          setDemo(s.demoAccounts);
          setPaymentMode(s.paymentMode);
          setAvailableCurrencies(
            (s.currencies || ["INR"]).filter((code) =>
              Object.hasOwn(prices, code),
            ),
          );
        })
        .catch(() => {});
    }
    refreshSettings();
    window.addEventListener("online", refreshSettings);
    return () => {
      controller.abort();
      window.removeEventListener("online", refreshSettings);
    };
  }, [page]);
  useEffect(() => {
    if (sessionStorage.getItem("yume.token"))
      Promise.all([api("/auth/me"), accountBag()])
        .then(([u, b]) => {
          setUser(u);
          setBag(b);
        })
        .catch((e) => {
          if (e.status === 401) sessionStorage.removeItem("yume.token");
          else notify(e.message);
        })
        .finally(() => setReady(true));
    else setReady(true);
    const changed = (event) => {
      setPage(route());
      setCategoryMenu(false);
      setMobile(false);
      if (location.hash === "#paintings")
        setSelection({ category: "Paintings" });
      else if (
        event.oldURL?.endsWith("#paintings") &&
        location.hash === "#shop"
      )
        setSelection((current) =>
          current?.category === "Paintings" ? { category: "" } : current,
        );
      if (location.hash !== "#paintings") window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", changed);
    window.addEventListener("popstate", changed);
    return () => {
      window.removeEventListener("hashchange", changed);
      window.removeEventListener("popstate", changed);
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    function refreshGuest() {
      if (!user) setBag({ ...emptyBag, cart: readGuestCart().items });
    }
    window.addEventListener("storage", refreshGuest);
    return () => window.removeEventListener("storage", refreshGuest);
  }, [user]);
  useEffect(() => {
    if (!canVibrate || !touchFeedback) return;
    const feedback = (e) => {
      const button = e.target.closest?.(
        "button:enabled, a[href], input[type=radio]",
      );
      if (
        e.pointerType === "touch" &&
        button &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        const kind = button.dataset.feedback;
        if (kind !== "toggle")
          navigator.vibrate(
            kind === "checkout" ? [9, 32, 12] : kind === "add" ? 14 : 7,
          );
      }
    };
    document.addEventListener("click", feedback, { passive: true });
    return () => document.removeEventListener("click", feedback);
  }, [canVibrate, touchFeedback]);
  useEffect(() => {
    if (!categoryMenu) return;
    const click = (e) => {
      if (!menuRef.current?.contains(e.target)) setCategoryMenu(false);
    };
    const key = (e) => {
      if (e.key === "Escape") setCategoryMenu(false);
    };
    document.addEventListener("pointerdown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", click);
      document.removeEventListener("keydown", key);
    };
  }, [categoryMenu]);
  function go(next) {
    if (next === "admin") history.pushState(null, "", "/admin");
    else if (next === "order-summary") history.pushState(null, "", "/checkout");
    else if (next === "order-confirmation") history.pushState(null, "", "/order-confirmation");
    else if (next === "orders") history.pushState(null, "", "/orders");
    else if (location.pathname !== "/" && location.pathname !== "/admin")
      history.pushState(null, "", next === "shop" ? "/" : "/#" + next);
    else if (location.pathname === "/admin")
      history.pushState(null, "", next === "shop" ? "/" : "/#" + next);
    else location.hash = next;
    setPage(next);
    setMobile(false);
    setCategoryMenu(false);
    setAccount(false);
    setPiece(null);
  }
  function collection(c = "") {
    go(c === "Paintings" ? "paintings" : "shop");
    setSearchSignal(0);
    setSelection({ category: c });
  }
  function search() {
    go("shop");
    setSelection(null);
    setSearchSignal((v) => v + 1);
  }
  function inspect(p) {
    setPiece(p);
    setChoice(1);
  }
  function signIn(action) {
    pending.current = action;
    setPiece(null);
    setAuth(true);
    setMobile(false);
  }
  const saved = (p) => bag.wishlist.some((i) => i.id === p.id);
  async function writeBag(kind, p, quantity, guest = !user) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    try {
      if (guest && kind === "cart") {
        setBag({ ...emptyBag, cart: updateGuestCart(p, quantity) });
        return true;
      }
      const result = await api("/bag/" + kind + "/" + p.id, {
        method: "PUT",
        body: { quantity },
      });
      setBag(result);
      return true;
    } catch (e) {
      notify(e.message);
      return false;
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  async function apply(action, currentBag, guest = !user) {
    if (!action) return;
    const { kind, p, quantity = 1 } = action;
    if (kind === "wishlist") {
      const exists = currentBag.wishlist.some((i) => i.id === p.id);
      if (await writeBag(kind, p, exists ? 0 : 1))
        notify(exists ? "Removed from wishlist" : "Saved to wishlist");
    } else {
      const qty =
        (currentBag.cart.find((i) => i.id === p.id)?.quantity || 0) + quantity;
      if (qty > 99) {
        notify("A bag can hold up to 99 of one piece.");
        return;
      }
      if (await writeBag("cart", p, qty, guest)) {
        setPiece(null);
        notify(p.name + " added to your bag", true);
      }
    }
  }
  function action(kind, p, quantity) {
    if (!ready || working) return;
    const item = { kind, p, quantity };
    if (!user && kind !== "cart") signIn(item);
    else apply(item, bag);
  }
  async function signedIn(result) {
    sessionStorage.setItem("yume.token", result.token);
    const guestItems = readGuestCart().items;
    const current = await accountBag();
    setBag(current);
    setUser(result.user);
    setAuth(false);
    const next = pending.current;
    pending.current = null;
    if (next) await apply(next, current, false);
    else if (
      guestItems.some((item) => !current.cart.some((p) => p.id === item.id))
    )
      notify("Your bag was saved. Unavailable pieces were removed.");
    else notify("Welcome, " + result.user.name);
  }
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch (e) {
      if (e.status !== 401) {
        notify(e.message);
        return;
      }
    }
    sessionStorage.removeItem("yume.token");
    setUser(null);
    setBag({ ...emptyBag, cart: readGuestCart().items });
    setPaymentError("");
    go("shop");
    notify("Signed out");
  }
  const pendingKey = "yume.payment." + (user?.id || "guest");
  async function verify(details) {
    sessionStorage.setItem(pendingKey, JSON.stringify(details));
    const isStripe = !!details.stripe_session_id;
    const receipt = await api(
      isStripe ? "/checkout/stripe/verify" : "/checkout/verify",
      {
        method: "POST",
        body: isStripe ? { session_id: details.stripe_session_id } : details,
      },
    );
    sessionStorage.removeItem(pendingKey);
    setBag(await api("/bag"));
    setPaymentError("");
    setConfirmedOrder({
      id: receipt.id,
      amount: receipt.amount,
      currency: receipt.currency || "INR",
      paymentStatus: isStripe ? "Payment Verified" : "Payment Verified",
      paymentMethod: isStripe ? "Stripe" : "Payment",
    });
    go("order-confirmation");
    notify(
      isStripe
        ? "Stripe payment verified. Order #" +
            receipt.id.slice(0, 8).toUpperCase() +
            " confirmed."
        : "Order #" + receipt.id.slice(0, 8).toUpperCase() + " confirmed.",
    );
  }
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(location.search);
    const checkout = params.get("checkout");
    if (checkout === "cancel") {
      history.replaceState(null, "", location.pathname + location.hash);
      setPaymentError("");
      go("order-summary");
      notify("Stripe Checkout canceled. Your bag is unchanged.");
      return;
    }
    if (checkout !== "success" || !user) return;
    const sessionId = params.get("session_id");
    history.replaceState(null, "", location.pathname + location.hash);
    go("order-summary");
    if (!sessionId) {
      setPaymentError("Stripe did not return a checkout session.");
      return;
    }
    lock.current = true;
    setWorking(true);
    verify({ stripe_session_id: sessionId })
      .catch((e) => setPaymentError(e.message))
      .finally(() => {
        lock.current = false;
        setWorking(false);
      });
  }, [ready, user]);
  async function checkout(
    delivery,
    {
      saveAddress = false,
      addressId = "",
      label = "Home",
      preferredMethod = "",
    } = {},
  ) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setPaymentError("");
    const release = () => {
      lock.current = false;
      setWorking(false);
    };
    try {
      const cached = sessionStorage.getItem(pendingKey);
      if (cached) {
        await verify(JSON.parse(cached));
        release();
        return;
      }
      if (saveAddress) {
        await api(addressId ? "/addresses/" + addressId : "/addresses", {
          method: addressId ? "PUT" : "POST",
          body: { ...delivery, label, isDefault: true },
        });
      }
      const chargeCurrency = preferredMethod === "UPI" ? "INR" : currency;
      const order = await api("/checkout", {
        method: "POST",
        body: {
          delivery,
          currency: chargeCurrency,
          expectedAmount: cartAmount(bag.cart, chargeCurrency),
          preferredMethod,
        },
      });
      if (order.directUpi) {
        setUpiPayment(order);
        release();
        return;
      }
      if (order.demo) {
        setDemoPayment({
          orderId: order.order_id,
          amount: order.amount,
          currency: order.currency,
          idempotencyKey: crypto.randomUUID(),
        });
        setDemoMethod("upi");
        setDemoScenario("success");
        release();
        return;
      }
      if (order.stripe) {
        if (order.paid) {
          await verify({ stripe_session_id: order.session_id });
          release();
          return;
        }
        window.location.assign(order.checkout_url);
        release();
        return;
      }
      await loadCheckout();
      const widget = new window.Razorpay({
        ...order,
        name: "Yume — 夢",
        description: "Yume design collection",
        prefill: { name: user.name, email: user.email },
        theme: { color: "#655574" },
        modal: { ondismiss: release },
        handler: async (details) => {
          try {
            await verify(details);
          } catch (e) {
            setPaymentError(e.message);
          } finally {
            release();
          }
        },
      });
      widget.on("payment.failed", () =>
        setPaymentError("Payment failed. Your bag has been saved."),
      );
      widget.open();
    } catch (e) {
      setPaymentError(e.message);
      if (e.status === 409)
        api("/bag")
          .then(setBag)
          .catch(() => {});
      release();
    }
  }
  async function completeDemoPayment() {
    if (!demoPayment || lock.current) return;
    lock.current = true;
    setWorking(true);
    setPaymentError("");
    try {
      const receipt = await api("/checkout/demo/complete", {
        method: "POST",
        body: {
          order_id: demoPayment.orderId,
          method: demoMethod,
          scenario: demoScenario,
          idempotencyKey: demoPayment.idempotencyKey,
        },
      });
      if (receipt.status !== "succeeded") {
        setDemoPayment((current) =>
          current
            ? {
                ...current,
                idempotencyKey: crypto.randomUUID(),
                lastAttempt: receipt,
              }
            : current,
        );
        setPaymentError(
          receipt.message || "The demo payment did not complete.",
        );
        return;
      }
      setDemoPayment(null);
      setBag(await api("/bag"));
      go("orders");
      notify(
        "Demo order #" +
          receipt.id.slice(0, 8).toUpperCase() +
          " confirmed. No money was collected. " +
          receipt.transactionId,
      );
    } catch (e) {
      setPaymentError(e.message);
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  function profile() {
    setMobile(false);
    if (user) setAccount(true);
    else signIn(null);
  }
  const count = bag.cart.reduce((s, p) => s + p.quantity, 0);
  const showBottomBag =
    count > 0 && ["shop", "paintings", "wishlist"].includes(page);
  const shared = {
    saved,
    save: (p) => action("wishlist", p),
    add: (p) => action("cart", p, 1),
    inspect,
    currency,
  };
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content").focus();
        }}
      >
        Skip to content
      </a>
      <div className="announcement">
        <span>Where dreams meet everyday essentials.</span>
        {availableCurrencies.length > 1 && (
          <label className="currency-switch">
            <select
              aria-label="Shop currency"
              value={currency}
              disabled={working}
              onChange={(e) => {
                setPreferredCurrency(e.target.value);
                try {
                  localStorage.setItem("yume.currency", e.target.value);
                } catch {}
              }}
            >
              {availableCurrencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        )}
      </div>
      <header className="masthead shell">
        <HomeBrand
          onHome={() => {
            go("shop");
            setSelection({ category: "", scroll: false });
            setSearchSignal(0);
            window.scrollTo(0, 0);
          }}
        />
        <nav className="desktop-nav" aria-label="Main navigation">
          <button
            className={page === "shop" ? "nav-active" : ""}
            onClick={() => collection()}
          >
            Shop all
          </button>
          <button onClick={() => collection("Paintings")}>Paintings</button>
          <div className="menu-holder" ref={menuRef}>
            <button
              aria-expanded={categoryMenu}
              onClick={() => setCategoryMenu(!categoryMenu)}
            >
              Categories <ChevronDown size={13} />
            </button>
            {categoryMenu && (
              <div className="dropdown">
                {categories.map((c) => (
                  <button key={c} onClick={() => collection(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
          {user && user.role !== "admin" && (
            <button
              onClick={() => go(user.role === "user" ? "orders" : "studio")}
            >
              {user.role === "user" ? "My orders" : "Studio"}
            </button>
          )}
        </nav>
        <div className="utilities">
          <IconButton label="Search collection" onClick={search}>
            <Search />
          </IconButton>
          <IconButton label="Wishlist" onClick={() => go("wishlist")}>
            <Heart />
          </IconButton>
          <button
            className="bag-button"
            aria-label={"Shopping bag, " + count + " items"}
            onClick={() => go("bag")}
          >
            <ShoppingBag size={19} />
            <span key={count}>{count}</span>
          </button>
          <span className="divider" />
          <button
            className="account-btn"
            aria-label={user ? "Your account" : "Sign in"}
            onClick={profile}
          >
            <UserRound size={18} />
            <span>{user ? user.name.split(" ")[0] : "Sign in"}</span>
          </button>
          <button
            className="mobile-nav-btn icon-btn"
            aria-label="Toggle navigation"
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
          >
            {mobile ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      {mobile && (
        <nav className="mobile-nav shell">
          <button onClick={() => collection()}>Shop all</button>
          {categories.map((c) => (
            <button key={c} onClick={() => collection(c)}>
              {c}
            </button>
          ))}
          <button onClick={profile}>Account</button>
          {user && user.role !== "admin" && (
            <button
              onClick={() => go(user.role === "user" ? "orders" : "studio")}
            >
              {user.role === "user" ? "My orders" : "Studio"}
            </button>
          )}
        </nav>
      )}
      <main id="main-content" tabIndex={-1}>
        {page === "shop" || page === "paintings" ? (
          <Catalog
            key={revision}
            {...shared}
            {...{ selection, searchSignal }}
            onCategory={collection}
          />
        ) : (
          <div className="inner-page shell">
            {page === "bag" ||
            page === "order-summary" ||
            page === "wishlist" ? (
              <>
                <div className="page-intro">
                  <h1>
                    {page === "order-summary"
                      ? "Order summary"
                      : page === "bag"
                        ? "Shopping bag"
                        : "Your wishlist"}
                  </h1>
                </div>
                {!ready ? (
                  <p>Loading…</p>
                ) : !user && page === "wishlist" ? (
                  <Empty
                    icon={Heart}
                    title="Save the pieces you love"
                    detail="Your account keeps your selection across visits."
                    action="Sign in"
                    go={() => signIn(null)}
                  />
                ) : page !== "wishlist" ? (
                  <>
                    {paymentError && (
                      <p role="alert" className="error">
                        {paymentError}
                      </p>
                    )}
                    <Bag
                      directUpi={directUpi}
                      reviewing={page === "order-summary"}
                      navigate={go}
                      bag={bag.cart}
                      change={(p, q) => writeBag("cart", p, q)}
                      checkout={user ? checkout : () => signIn(null)}
                      guest={!user}
                      user={user}
                      working={working}
                      shop={() => collection()}
                      retry={!!sessionStorage.getItem(pendingKey)}
                      paymentMode={paymentMode}
                      currency={currency}
                    />
                  </>
                ) : bag.wishlist.length ? (
                  <div className="product-grid">
                    {bag.wishlist.map((p) => (
                      <ProductCard
                        key={p.id}
                        p={p}
                        saved
                        currency={currency}
                        {...{ save: shared.save, add: shared.add, inspect }}
                      />
                    ))}
                  </div>
                ) : (
                  <Empty
                    icon={Heart}
                    title="Your wishlist is empty"
                    detail="Use the heart on a piece to save it here."
                    action="Browse the collection"
                    go={() => collection()}
                  />
                )}
              </>
            ) : page === "order-confirmation" ? (
              <section className="confirmation-page">
                <div className="confirmation-mark"><Check size={28} /></div>
                <p className="eyebrow">Order placed</p>
                <h1>{confirmedOrder?.paymentStatus === "Pending Verification" ? "Payment verification pending" : "Thank you for your order"}</h1>
                {confirmedOrder ? (
                  <div className="confirmation-card">
                    <div><span>Order reference</span><b>#{confirmedOrder.id.slice(0, 8).toUpperCase()}</b></div>
                    <div><span>Payment</span><b>{confirmedOrder.paymentMethod}</b></div>
                    <div><span>Payment status</span><b>{confirmedOrder.paymentStatus}</b></div>
                    <div><span>Total</span><b>{money(confirmedOrder.amount, confirmedOrder.currency)}</b></div>
                  </div>
                ) : (
                  <p>Open your account to review recent order and payment statuses.</p>
                )}
                {confirmedOrder?.paymentStatus === "Pending Verification" && (
                  <p className="preview-note">Real money was transferred only if you completed the UPI payment. YUME will process this order only after an administrator verifies the bank credit.</p>
                )}
                <div className="confirmation-actions">
                  <button className="primary" onClick={() => go("orders")}>Track order</button>
                  <button className="secondary" onClick={() => collection()}>Continue shopping</button>
                </div>
              </section>
            ) : !ready ? (
              <p>Loading…</p>
            ) : page === "admin" ? (
              user?.role === "admin" ? (
                <Studio
                  key={user.id + page}
                  user={user}
                  demo={demo}
                  notify={notify}
                  onCatalogChange={() => {
                    setRevision((v) => v + 1);
                    api("/bag")
                      .then(setBag)
                      .catch((e) => notify(e.message));
                  }}
                />
              ) : (
                <Empty
                  icon={UserRound}
                  title={user ? "Admin access required" : "Private admin area"}
                  detail={
                    user
                      ? "This account does not have administrator access."
                      : "Sign in with the private administrator account to continue."
                  }
                  action={user ? "Return to the shop" : "Sign in"}
                  go={() => (user ? go("shop") : signIn(null))}
                />
              )
            ) : user ? (
              <Studio
                key={user.id + page}
                user={user}
                demo={demo}
                personal={page === "orders"}
                notify={notify}
                onCatalogChange={() => {
                  setRevision((v) => v + 1);
                  api("/bag")
                    .then(setBag)
                    .catch((e) => notify(e.message));
                }}
              />
            ) : (
              <Empty
                icon={UserRound}
                title="Your account"
                detail="Sign in to view your orders."
                action="Sign in"
                go={() => signIn(null)}
              />
            )}
          </div>
        )}
      </main>
      <footer>
        <div className="shell footer-row">
          <div>
            <Brand />
            <p>Paintings and pieces for the home.</p>
          </div>
          <div className="footer-links">
            <button onClick={() => collection()}>Collection</button>
            <button onClick={() => go("wishlist")}>Wishlist</button>
            <button onClick={profile}>Account</button>
            {canVibrate && (
              <button
                data-feedback="toggle"
                aria-pressed={touchFeedback}
                onClick={() => {
                  const enabled = !touchFeedback;
                  setTouchFeedback(enabled);
                  try {
                    localStorage.setItem(
                      "yume.touchFeedback",
                      enabled ? "on" : "off",
                    );
                  } catch {}
                  if (
                    enabled &&
                    !window.matchMedia("(prefers-reduced-motion: reduce)")
                      .matches
                  )
                    navigator.vibrate(7);
                }}
              >
                Touch feedback {touchFeedback ? "on" : "off"}
              </button>
            )}
          </div>
          <span className="kanji" lang="ja" aria-label="Dream">
            夢
          </span>
        </div>
      </footer>
      {auth && (
        <Account
          demo={demo}
          signedIn={signedIn}
          close={() => {
            setAuth(false);
            pending.current = null;
          }}
        />
      )}
      {account && user && (
        <Modal title="Your account" close={() => setAccount(false)}>
          <p>
            <strong>{user.name}</strong>
            <br />
            {user.email}
          </p>
          <div className="account-actions">
            {user.role !== "admin" && (
              <button
                className="primary"
                onClick={() => go(user.role === "user" ? "orders" : "studio")}
              >
                {user.role === "user"
                  ? "View order history"
                  : "Open studio dashboard"}
              </button>
            )}
            {user.role !== "user" && (
              <button className="secondary" onClick={() => go("orders")}>
                My purchases
              </button>
            )}
            <button className="secondary" onClick={logout}>
              Sign out
            </button>
          </div>
        </Modal>
      )}
      {piece && (
        <Modal title="Product details" wide close={() => setPiece(null)}>
          <div className="piece-detail">
            <ProductGallery key={piece.id} piece={piece} />
            <div>
              <p className="type">{piece.category}</p>
              <h2>{piece.name}</h2>
              <p className="piece-price">
                {money(unitAmount(piece.price, currency), currency)}
              </p>
              <p>{piece.description}</p>
              <dl>
                <dt>
                  {piece.category === "Paintings" ? "Medium" : "Material"}
                </dt>
                <dd>{piece.material}</dd>
                {piece.dimensions && (
                  <>
                    <dt>Dimensions</dt>
                    <dd>{piece.dimensions}</dd>
                  </>
                )}
              </dl>
              {piece.preview ? (
                <p className="preview-note">
                  This is a preview. Reconnect to the collection to check
                  availability.
                </p>
              ) : (
                <>
                  <label className="piece-qty">
                    Quantity
                    <input
                      type="number"
                      min="1"
                      max="99"
                      value={choice}
                      onChange={(e) => setChoice(e.target.value)}
                    />
                  </label>
                  <button
                    className="primary full"
                    data-feedback="add"
                    disabled={
                      working ||
                      !Number.isInteger(+choice) ||
                      +choice < 1 ||
                      +choice > 99
                    }
                    onClick={() => action("cart", piece, +choice)}
                  >
                    <Plus size={16} /> Add to bag
                  </button>
                  <button
                    className="secondary full"
                    onClick={() => shared.save(piece)}
                  >
                    <Heart size={16} />
                    {saved(piece) ? "Remove from wishlist" : "Save to wishlist"}
                  </button>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
      {upiPayment && (
        <DirectUpi
          payment={upiPayment}
          close={() => setUpiPayment(null)}
          submitted={async () => {
            setUpiPayment(null);
            setBag(await api("/bag"));
            setConfirmedOrder({
              id: upiPayment.id,
              amount: upiPayment.amount,
              currency: "INR",
              paymentStatus: "Pending Verification",
              paymentMethod: "Direct UPI",
            });
            go("order-confirmation");
            notify("Reference received. Awaiting bank confirmation.");
          }}
        />
      )}
      {demoPayment && (
        <Modal
          title="Demo payment"
          close={() => {
            if (!working) {
              setDemoPayment(null);
              setPaymentError("");
            }
          }}
        >
          <p className="demo-payment-note">
            <strong>DEMO PAYMENT — No real money will be deducted.</strong>
            <br />
            No provider is contacted, no payment details are collected, and no
            money or cash-on-delivery commitment is made. Payment brand names
            below are previews only; Stripe and other payment services are not
            connected.
          </p>
          <div className="demo-payment-total">
            <span>Demo order total</span>
            <strong>{money(demoPayment.amount, demoPayment.currency)}</strong>
          </div>
          {demoMethod === "upi" && (
            <div
              className="demo-qr"
              role="img"
              aria-label="Demonstration QR graphic. Not payable."
            >
              <div className="demo-qr-grid" aria-hidden="true">
                {demoQrPattern.flatMap((row, rowIndex) =>
                  Array.from(row, (cell, columnIndex) => (
                    <span
                      className={cell === "1" ? "marked" : ""}
                      key={rowIndex + "-" + columnIndex}
                    />
                  )),
                )}
              </div>
              <strong>DEMO · NOT PAYABLE</strong>
            </div>
          )}
          {demoMethod === "card" && (
            <div className="demo-card" aria-label="Fictional demo card">
              <small>YUME · DEMO</small>
              <strong>FICTIONAL · NOT PAYABLE</strong>
            </div>
          )}
          {["netbanking", "wallet", "cod"].includes(demoMethod) && (
            <p className="demo-payment-preview">
              This {demoMethod === "cod" ? "cash-on-delivery" : demoMethod}{" "}
              choice is simulated only. No external service or delivery
              commitment is involved.
            </p>
          )}
          <fieldset className="demo-payment-methods">
            <legend>Choose a simulated payment method</legend>
            {demoPaymentMethods.map(
              ({ value, label, icon: MethodIcon, brands }) => (
                <label
                  className={demoMethod === value ? "selected" : ""}
                  key={value}
                >
                  <input
                    type="radio"
                    name="demo-payment-method"
                    value={value}
                    checked={demoMethod === value}
                    onChange={() => setDemoMethod(value)}
                    disabled={working}
                  />
                  <span className="demo-method-icon" aria-hidden="true">
                    <MethodIcon size={18} />
                  </span>
                  <span className="demo-method-copy">
                    <strong>{label}</strong>
                    <span className="demo-payment-brands">
                      {brands.map((brand) => (
                        <span className="demo-payment-brand" key={brand}>
                          <PaymentLogo name={brand} />
                        </span>
                      ))}
                    </span>
                  </span>
                  <small>Demo only</small>
                </label>
              ),
            )}
          </fieldset>
          <label className="demo-scenario">
            Simulated outcome
            <select
              value={demoScenario}
              disabled={working}
              onChange={(event) => setDemoScenario(event.target.value)}
            >
              <option value="success">Successful payment</option>
              <option value="failure">Declined payment</option>
              <option value="pending">Pending payment</option>
              <option value="cancelled">Cancelled payment</option>
              <option value="timeout">Timed-out payment</option>
            </select>
          </label>
          {demoPayment.lastAttempt && (
            <div className="demo-attempt-result" role="status">
              <strong>Status: {demoPayment.lastAttempt.status}</strong>
              <small>
                Demo transaction: {demoPayment.lastAttempt.transactionId}
              </small>
            </div>
          )}
          {paymentError && (
            <p role="alert" className="error">
              {paymentError}
            </p>
          )}
          <div className="account-actions">
            <button
              className="secondary"
              disabled={working}
              onClick={() => {
                setDemoPayment(null);
                setPaymentError("");
              }}
            >
              Cancel
            </button>
            <button
              className="primary"
              disabled={working}
              onClick={completeDemoPayment}
            >
              {working
                ? "Simulating…"
                : demoMethod === "cod"
                  ? "Place demo order"
                  : "Simulate payment"}
            </button>
          </div>
        </Modal>
      )}
      {showBottomBag && (
        <FloatingBag
          items={bag.cart}
          count={count}
          currency={currency}
          message={toastBag ? toast : ""}
          openBag={() => {
            setToast("");
            go("bag");
          }}
        />
      )}
      {toast && !(toastBag && showBottomBag) && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
          <IconButton label="Dismiss notification" onClick={() => setToast("")}>
            <X size={14} />
          </IconButton>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
