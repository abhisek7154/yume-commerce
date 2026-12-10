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
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./style.css";
import { api, money, loadCheckout } from "./api.js";
import { Catalog, categories } from "./Catalog.jsx";
import { Studio } from "./Studio.jsx";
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
const route = () => {
  if (location.pathname === "/admin") return "admin";
  return ["shop", "wishlist", "bag", "studio", "orders"].includes(
    location.hash.slice(1),
  )
    ? location.hash.slice(1)
    : "shop";
};
function App() {
  const [page, setPage] = useState(route),
    [user, setUser] = useState(null),
    [ready, setReady] = useState(false),
    [demo, setDemo] = useState(false),
    [paymentMode, setPaymentMode] = useState("unavailable");
  const [bag, setBag] = useState(emptyBag),
    [auth, setAuth] = useState(false),
    [account, setAccount] = useState(false),
    [mobile, setMobile] = useState(false);
  const [categoryMenu, setCategoryMenu] = useState(false),
    [selection, setSelection] = useState(null),
    [searchSignal, setSearchSignal] = useState(0);
  const [piece, setPiece] = useState(null),
    [choice, setChoice] = useState(1),
    [toast, setToast] = useState(""),
    [working, setWorking] = useState(false),
    [paymentError, setPaymentError] = useState(""),
    [demoPayment, setDemoPayment] = useState(null),
    [demoMethod, setDemoMethod] = useState("upi");
  const [revision, setRevision] = useState(0);
  const pending = useRef(null),
    lock = useRef(false),
    timer = useRef(null),
    menuRef = useRef(null);
  const notify = (text) => {
    clearTimeout(timer.current);
    setToast(text);
    timer.current = setTimeout(() => setToast(""), 4000);
  };
  useEffect(() => {
    const controller = new AbortController();
    function refreshSettings() {
      api("/settings", { signal: controller.signal })
        .then((s) => {
          setDemo(s.demoAccounts);
          setPaymentMode(s.paymentMode);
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
      Promise.all([api("/auth/me"), api("/bag")])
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
    const changed = () => {
      setPage(route());
      setCategoryMenu(false);
      setMobile(false);
      window.scrollTo(0, 0);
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
    go("shop");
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
  async function writeBag(kind, p, quantity) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    try {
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
  async function apply(action, currentBag) {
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
      if (await writeBag("cart", p, qty)) {
        setPiece(null);
        notify(p.name + " added to your bag");
      }
    }
  }
  function action(kind, p, quantity) {
    const item = { kind, p, quantity };
    if (!user) signIn(item);
    else apply(item, bag);
  }
  async function signedIn(result) {
    sessionStorage.setItem("yume.token", result.token);
    const current = await api("/bag");
    setBag(current);
    setUser(result.user);
    setAuth(false);
    const next = pending.current;
    pending.current = null;
    if (next) await apply(next, current);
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
    setBag(emptyBag);
    setPaymentError("");
    go("shop");
    notify("Signed out");
  }
  const pendingKey = "yume.payment." + (user?.id || "guest");
  async function verify(details) {
    sessionStorage.setItem(pendingKey, JSON.stringify(details));
    const isStripe = !!details.stripe_session_id;
    await api(isStripe ? "/checkout/stripe/verify" : "/checkout/verify", {
      method: "POST",
      body: isStripe ? { session_id: details.stripe_session_id } : details,
    });
    sessionStorage.removeItem(pendingKey);
    setBag(await api("/bag"));
    setPaymentError("");
    go("orders");
    notify(
      isStripe
        ? "Stripe test payment verified. Your order has been saved."
        : "Payment verified. Your order has been saved.",
    );
  }
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(location.search);
    const checkout = params.get("checkout");
    if (checkout === "cancel") {
      history.replaceState(null, "", location.pathname + location.hash);
      setPaymentError("");
      go("bag");
      notify("Stripe Checkout canceled. Your bag is unchanged.");
      return;
    }
    if (checkout !== "success" || !user) return;
    const sessionId = params.get("session_id");
    history.replaceState(null, "", location.pathname + location.hash);
    go("bag");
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
  async function checkout() {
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
      const order = await api("/checkout", { method: "POST" });
      if (order.demo) {
        setDemoPayment({ orderId: order.order_id, amount: order.amount });
        setDemoMethod("upi");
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
      release();
    }
  }
  async function completeDemoPayment() {
    if (!demoPayment || lock.current) return;
    lock.current = true;
    setWorking(true);
    setPaymentError("");
    try {
      await api("/checkout/demo/complete", {
        method: "POST",
        body: { order_id: demoPayment.orderId, method: demoMethod },
      });
      setDemoPayment(null);
      setBag(await api("/bag"));
      go("orders");
      notify("Demo payment completed — no money was collected.");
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
  const shared = {
    saved,
    save: (p) => action("wishlist", p),
    add: (p) => action("cart", p, 1),
    inspect,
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
      <div className="announcement">Where dreams meet everyday essentials.</div>
      <header className="masthead shell">
        <HomeBrand
          onHome={() => {
            go("shop");
            setSelection(null);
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
        {page === "shop" ? (
          <Catalog
            key={revision}
            {...shared}
            {...{ selection, searchSignal }}
          />
        ) : (
          <div className="inner-page shell">
            {page === "bag" || page === "wishlist" ? (
              <>
                <div className="page-intro">
                  <h1>{page === "bag" ? "Shopping bag" : "Your wishlist"}</h1>
                </div>
                {!ready ? (
                  <p>Loading…</p>
                ) : !user ? (
                  <Empty
                    icon={page === "bag" ? ShoppingBag : Heart}
                    title={
                      page === "bag"
                        ? "Sign in to see your bag"
                        : "Save the pieces you love"
                    }
                    detail="Your account keeps your selection across visits."
                    action="Sign in"
                    go={() => signIn(null)}
                  />
                ) : page === "bag" ? (
                  <>
                    {paymentError && (
                      <p role="alert" className="error">
                        {paymentError}
                      </p>
                    )}
                    <Bag
                      bag={bag.cart}
                      change={(p, q) => writeBag("cart", p, q)}
                      checkout={checkout}
                      working={working}
                      shop={() => collection()}
                      retry={!!sessionStorage.getItem(pendingKey)}
                      paymentMode={paymentMode}
                    />
                  </>
                ) : bag.wishlist.length ? (
                  <div className="product-grid">
                    {bag.wishlist.map((p) => (
                      <ProductCard
                        key={p.id}
                        p={p}
                        saved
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
            <p>Furniture, lighting and objects for home.</p>
          </div>
          <div className="footer-links">
            <button onClick={() => collection()}>Collection</button>
            <button onClick={() => go("wishlist")}>Wishlist</button>
            <button onClick={profile}>Account</button>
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
            <img src={piece.image} alt={piece.name} />
            <div>
              <p className="type">{piece.category}</p>
              <h2>{piece.name}</h2>
              <p className="piece-price">{money(piece.price)}</p>
              <p>{piece.description}</p>
              <dl>
                <dt>Material</dt>
                <dd>{piece.material}</dd>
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
            Simulation only. No payment provider is connected, no payment
            details are collected, and no money will be charged.
          </p>
          <div className="demo-payment-total">
            <span>Demo order total</span>
            <strong>{money(demoPayment.amount)}</strong>
          </div>
          <fieldset className="demo-payment-methods">
            <legend>Choose a simulated payment method</legend>
            {[
              ["upi", "UPI"],
              ["card", "Credit or debit card"],
              ["netbanking", "Net banking"],
            ].map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="demo-payment-method"
                  value={value}
                  checked={demoMethod === value}
                  onChange={() => setDemoMethod(value)}
                  disabled={working}
                />
                <span>{label}</span>
                <small>Demo only</small>
              </label>
            ))}
          </fieldset>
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
                ? "Completing demo…"
                : `Pay ${money(demoPayment.amount)} (demo)`}
            </button>
          </div>
        </Modal>
      )}
      {toast && (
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
