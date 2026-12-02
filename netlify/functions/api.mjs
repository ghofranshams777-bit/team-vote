import { getStore } from "@netlify/blobs";

const TEAMS = ["a", "b", "c", "d"];
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

async function readAll(store) {
  const { blobs } = await store.list({ prefix: "v_" });
  const out = [];
  for (let i = 0; i < blobs.length; i += 25) {
    const chunk = await Promise.all(blobs.slice(i, i + 25).map((b) => store.get(b.key, { type: "json" })));
    out.push(...chunk.filter(Boolean));
  }
  return { ballots: out, keys: blobs.map((b) => b.key) };
}

export default async (req) => {
  const route = new URL(req.url).pathname.replace(/^\/api\/?/, "");
  const store = getStore({ name: "team-votes", consistency: "strong" });
  const meta = (await store.get("meta", { type: "json" })) || {};
  const open = meta.open !== false;

  if (req.method === "GET" && route === "status") return json({ open });
  if (req.method !== "POST") return json({ error: "not_found" }, 404);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }

  if (route === "vote") {
    const voter = String(body.voter || "");
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(voter)) return json({ error: "bad_voter" }, 400);
    const ratings = {};
    for (const t of TEAMS) {
      const n = Number(body.ratings?.[t]);
      if (!Number.isInteger(n) || n < 1 || n > 5) return json({ error: "bad_ratings" }, 400);
      ratings[t] = n;
    }
    if (!open) return json({ error: "closed" }, 403);
    await store.setJSON("v_" + voter, { ratings, ts: Date.now() });
    return json({ ok: true });
  }

  if (route === "admin") {
    const pin = Netlify.env.get("TEACHER_PIN");
    if (!pin) return json({ error: "no_pin_configured" }, 500);
    if (String(body.pin || "") !== pin) return json({ error: "wrong_pin" }, 401);

    if (body.action === "close" || body.action === "open") {
      await store.setJSON("meta", { open: body.action === "open" });
      return json({ ok: true, open: body.action === "open" });
    }
    if (body.action === "reset") {
      const { keys } = await readAll(store);
      await Promise.all(keys.map((k) => store.delete(k)));
      await store.setJSON("meta", { open: true });
      return json({ ok: true });
    }
    if (body.action === "results") {
      const { ballots } = await readAll(store);
      const totals = Object.fromEntries(TEAMS.map((t) => [t, ballots.reduce((s, b) => s + (b.ratings?.[t] || 0), 0)]));
      return json({ open, count: ballots.length, totals });
    }
  }
  return json({ error: "not_found" }, 404);
};

export const config = { path: "/api/*" };
