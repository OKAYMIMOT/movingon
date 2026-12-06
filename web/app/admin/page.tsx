"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AdminOverview,
  AuditLogEntry,
  getAdminOverview,
  listAuditLogs,
  login,
} from "../../lib/api";

export default function AdminPage() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await login(email, password);
      setToken(res.access_token);
      const [ov, al] = await Promise.all([
        getAdminOverview(res.access_token),
        listAuditLogs(res.access_token),
      ]);
      setOverview(ov);
      setLogs(al);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data");
    }
  }

  return (
    <main>
      <h1>MovingOn Admin Portal</h1>
      <p className="note">
        <Link href="/portal">Back to Customer Portal</Link>
      </p>
      {error && <p style={{ color: "#b91c1c" }}>{error}</p>}

      {!token ? (
        <section>
          <h2>Admin Sign In</h2>
          <form onSubmit={handleLogin} style={{ display: "grid", gap: "0.75rem", maxWidth: 360 }}>
            <input
              type="email"
              placeholder="Admin email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button className="button" type="submit">
              Sign in
            </button>
          </form>
        </section>
      ) : (
        <section>
          {overview && (
            <div>
              <h2>Platform Overview</h2>
              <p>
                Users: {overview.total_users} · Properties: {overview.total_properties} · Items:{" "}
                {overview.total_items} (Needs review: {overview.items_needing_review}) · Listings:{" "}
                {overview.total_listings} · Partners: {overview.total_partners}
              </p>
            </div>
          )}

          <h3>Audit Logs ({logs.length})</h3>
          <ul>
            {logs.map((log) => (
              <li key={log.id}>
                <strong>{log.action}</strong> — {log.resource_type}
                {log.resource_id ? ` #${log.resource_id}` : ""} ({log.created_at})
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
