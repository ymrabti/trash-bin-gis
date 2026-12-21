"use client";
import { FormEvent, useState } from "react";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (r.ok) {
      window.location.href = "/";
    } else {
      setError((await r.json().catch(() => ({}))).error ?? "Could not sign in");
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="box">
        <h1>Bin register</h1>
        <p>Sign in to see and manage trash bins.</p>
        {error && <div className="msg error" role="alert">{error}</div>}
        <form className="edit" onSubmit={submit}>
          <label className="f">Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required autoFocus />
          </label>
          <label className="f">Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button className="btn primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        <div className="demo">
          Demo accounts
          <table>
            <tbody>
              <tr><td>viewer / viewer123</td><td>view only</td></tr>
              <tr><td>contributor / contrib123</td><td>view and add</td></tr>
              <tr><td>editor / editor123</td><td>view, add, change, delete</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
