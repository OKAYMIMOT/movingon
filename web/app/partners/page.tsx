"use client";

import { useEffect, useState } from "react";
import {
  PartnerReferral,
  PartnerSummary,
  createPartnerReferral,
  getPartnerSummary,
  login,
} from "../../lib/api";

export default function PartnersPage() {
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [partnerId, setPartnerId] = useState("1");
  const [summary, setSummary] = useState<PartnerSummary | null>(null);
  const [propertyName, setPropertyName] = useState("");
  const [propertyAddress, setPropertyAddress] = useState("");
  const [referral, setReferral] = useState<PartnerReferral | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [harborRequests, setHarborRequests] = useState<
    Array<{
      id: string;
      propertyAddress: string;
      sellerName: string;
      totalEstimatedValue: number;
      status: "pending" | "confirmed" | "completed";
      items: Array<{ id: number; name: string; category: string; estimatedValue: number }>;
    }>
  >([]);

  async function loadHarborQueue(authToken?: string | null) {
    const activeToken = authToken ?? token;
    if (!activeToken) return;
    const res = await fetch("/api/harbor-light", {
      headers: { Authorization: `Bearer ${activeToken}` },
    }).catch(() => null);
    if (res?.ok) {
      const data = await res.json();
      setHarborRequests(Array.isArray(data.requests) ? data.requests : []);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await login(email, password);
      setToken(res.access_token);
      void loadHarborQueue(res.access_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    }
  }

  async function handleLoadPartner(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    try {
      const s = await getPartnerSummary(token, Number(partnerId));
      setSummary(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load partner");
    }
  }

  async function handleRefer(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    try {
      const ref = await createPartnerReferral(
        token,
        Number(partnerId),
        propertyName,
        propertyAddress
      );
      setReferral(ref);
      setPropertyName("");
      setPropertyAddress("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create referral");
    }
  }

  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", padding: "0 1rem" }}>
      <p style={{ marginBottom: "0.5rem" }}>
        <a href="/portal">← Customer Portal</a>
      </p>
      <h1>Enterprise &amp; Insurance Partner Portal</h1>
      {error && <p style={{ color: "crimson" }}>{error}</p>}

      {!token ? (
        <form onSubmit={handleLogin} style={{ display: "grid", gap: "0.75rem", maxWidth: 360 }}>
          <input
            type="email"
            placeholder="Partner email"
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
      ) : (
        <section style={{ display: "grid", gap: "1.25rem" }}>
          <form onSubmit={handleLoadPartner} style={{ display: "flex", gap: "0.5rem" }}>
            <input
              type="number"
              min={1}
              value={partnerId}
              onChange={(e) => setPartnerId(e.target.value)}
              placeholder="Partner ID"
            />
            <button className="button" type="submit">
              Load Partner
            </button>
          </form>

          {summary && (
            <div>
              <h2>{summary.name}</h2>
              <p>
                Type: {summary.partner_type} · Status: {summary.active ? "Active" : "Inactive"}
              </p>
            </div>
          )}

          <form onSubmit={handleRefer} style={{ display: "grid", gap: "0.5rem", maxWidth: 420 }}>
            <h3>Refer a Family Property</h3>
            <input
              placeholder="Property name"
              value={propertyName}
              onChange={(e) => setPropertyName(e.target.value)}
              required
            />
            <input
              placeholder="Property address"
              value={propertyAddress}
              onChange={(e) => setPropertyAddress(e.target.value)}
              required
            />
            <button className="button" type="submit">
              Submit Referral
            </button>
          </form>

          {referral && (
            <p>
              Referral created: <strong>{referral.property_name}</strong> (Property #
              {referral.property_id}, status: {referral.status})
            </p>
          )}
        </section>
      )}

      <section className="card" style={{ marginTop: 20 }}>
        <h2>Harbor Light Project — Donation Intake Queue</h2>
        {harborRequests.length === 0 ? (
          <p className="muted">No pending donation pickup requests yet.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 12 }}>
            {harborRequests.map((req) => (
              <li
                key={req.id}
                style={{
                  border: "1px solid #e5e5e5",
                  borderRadius: 8,
                  padding: 12,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong>{req.sellerName}</strong> — {req.propertyAddress}
                  <div className="muted" style={{ fontSize: 13 }}>
                    {req.items.length} items · Est. ${req.totalEstimatedValue} · Status:{" "}
                    <strong>{req.status}</strong>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {req.status === "pending" && (
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch("/api/harbor-light", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ id: req.id, status: "confirmed" }),
                        });
                        void loadHarborQueue();
                      }}
                    >
                      Confirm Pickup
                    </button>
                  )}
                  {req.status === "confirmed" && (
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch("/api/harbor-light", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ id: req.id, status: "completed" }),
                        });
                        void loadHarborQueue();
                      }}
                    >
                      Mark Completed
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
