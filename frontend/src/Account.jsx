import React, { useState } from "react";
import { api } from "./api.js";
import { Modal } from "./ui.jsx";

export function Account({ close, signedIn, demo }) {
  const [mode, setMode] = useState("login"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signedIn(
        await api("/auth/" + mode, {
          method: "POST",
          body: { name, email, password },
        }),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={mode === "login" ? "Welcome to Yume" : "Create your account"}
      close={close}
    >
      <div className="tabs">
        {[
          ["login", "Sign in"],
          ["register", "Register"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={mode === key ? "active" : ""}
            onClick={() => {
              setMode(key);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form className="form" onSubmit={submit}>
        {mode === "register" && (
          <label>
            Name
            <input
              required
              autoComplete="name"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <label>
          Email address
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            minLength={mode === "register" ? 10 : 1}
            maxLength={128}
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary full" disabled={busy}>
          {busy
            ? "Please wait…"
            : mode === "login"
              ? "Sign in"
              : "Create account"}
        </button>
      </form>
      {demo && mode === "login" && (
        <div className="demo">
          <p>Try a demo account</p>
          <div className="chips">
            {[
              ["buyer", "Buyer"],
              ["sales", "Sales person"],
              ["admin", "Admin"],
            ].map(([id, label]) => (
              <button
                key={id}
                className="chip"
                onClick={() => {
                  setEmail(id + "@yume.example");
                  setPassword("YumeDemo24!");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
