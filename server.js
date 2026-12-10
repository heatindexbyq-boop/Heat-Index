require("dotenv").config();

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const Stripe = require("stripe");
const { Pool } = require("pg");

const app = express();
const port = Number(process.env.PORT) || 3000;
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false } })
  : null;
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const money = (price) => {
  const n = Number(String(price || "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

function normalizeProduct(input) {
  const t = String(input.t || "").trim().slice(0, 120);
  const g = String(input.g || "Drop").trim().slice(0, 60);
  const p = String(input.p || "").trim().slice(0, 30);
  const cents = money(p);
  if (!t) throw new Error("Add a product name.");
  if (!cents || cents > 10000000) throw new Error("Enter a valid price.");
  const list = (value, limit = 20) => [...new Set((Array.isArray(value) ? value : String(value || "").split(",")).map(x => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, limit);
  const normalizeImage = (value) => {
    const image = String(value || "").trim();
    if (!image) return "";
    if (image.length <= 2000 && /^https?:\/\/\S+$/i.test(image)) return image;
    if (image.length <= 2500000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) return image;
    throw new Error("Choose a JPG, PNG, or WebP image.");
  };
  const imageInputs = Array.isArray(input.imgs) ? input.imgs : (input.imgs || input.img ? [input.imgs || input.img] : []);
  const img = normalizeImage(input.img || imageInputs[0] || "");
  const imgs = [...new Set(imageInputs.map(normalizeImage).filter(Boolean))].slice(0, 5);
  if (img && !imgs.includes(img)) imgs.unshift(img);
  return {
    id: String(input.id || Date.now()), t, g, p: `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`,
    d: String(input.d || "").trim().slice(0, 3000), c: String(input.c || "").trim().slice(0, 300),
    sz: list(input.sz), cl: list(input.cl), created: Number(input.created) || Date.now(), img, imgs
  };
}

function sign(value) {
  return crypto.createHmac("sha256", process.env.ADMIN_SESSION_SECRET).update(value).digest("hex");
}
function validAdmin(req) {
  const token = String(req.headers.cookie || "").split(";").map(part => part.trim()).find(part => part.startsWith("hi_admin="))?.slice("hi_admin=".length) || "";
  const [expires, mac] = token.split(".");
  if (!expires || !mac || Number(expires) < Date.now() || !process.env.ADMIN_SESSION_SECRET) return false;
  const expected = sign(expires);
  return mac.length === expected.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected));
}
function adminOnly(req, res, next) {
  if (!validAdmin(req)) return res.status(401).json({ error: "Please sign in as the store owner." });
  next();
}

// Stripe requires the untouched request body to verify webhook signatures.
app.post("/api/stripe-webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.status(503).send("Stripe webhook is not configured.");
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET); }
  catch (err) { return res.status(400).send(`Webhook signature error: ${err.message}`); }
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) return res.json({ received: true });
  const session = event.data.object;
  if (session.payment_status !== "paid") return res.json({ received: true });
  if (!process.env.RESEND_API_KEY || !process.env.STORE_EMAIL || !process.env.RESEND_FROM_EMAIL) {
    console.error("Order email setup is incomplete; set RESEND_API_KEY, STORE_EMAIL, and RESEND_FROM_EMAIL.");
    return res.status(500).send("Order email is not configured.");
  }
  try {
    const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: (session.currency || "usd").toUpperCase() }).format((session.amount_total || 0) / 100);
    const details = [
      `Product: ${session.metadata?.itemName || "Item"}`,
      `Size: ${session.metadata?.size || "One Size"}`,
      `Color: ${session.metadata?.color || "No color selected"}`,
      `Quantity: ${session.metadata?.quantity || "1"}`,
      `Paid: ${amount}`,
      `Stripe checkout: ${session.id}`
    ].join("\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL, to: [process.env.STORE_EMAIL], subject: `New Heat Index order: ${session.metadata?.itemName || "Item"}`, text: details })
    });
    if (!response.ok) throw new Error(`Resend returned ${response.status}: ${await response.text()}`);
    return res.json({ received: true });
  } catch (err) {
    console.error("Order email failed:", err.message);
    return res.status(500).send("Could not send order email.");
  }
});

app.use(express.json({ limit: "10mb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

const defaultMensShoeSizes = ["7", "8", "9", "10", "11", "12", "13"];

async function getProducts() {
  const result = await pool.query("SELECT data FROM products ORDER BY (data->>'created')::bigint DESC");
  return result.rows.map(({ data }) =>
    data.g?.toLowerCase() === "sneakers" && !data.sz?.length
      ? { ...data, sz: defaultMensShoeSizes }
      : data
  );
}
async function upsertProduct(product) {
  await pool.query("INSERT INTO products (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data", [product.id, product]);
}

app.get("/api/products", async (_req, res) => {
  try { res.json(await getProducts()); }
  catch (err) { console.error(err); res.status(500).json({ error: "Could not load products." }); }
});
app.get("/api/admin/session", (req, res) => res.json({ authenticated: validAdmin(req) }));
app.post("/api/admin/login", (req, res) => {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || !process.env.ADMIN_SESSION_SECRET) return res.status(503).json({ error: "Store-owner login is not configured." });
  const supplied = String(req.body?.password || "");
  const a = Buffer.from(supplied), b = Buffer.from(password);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "That password did not match." });
  const expires = String(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `hi_admin=${expires}.${sign(expires)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
  res.json({ authenticated: true });
});
app.post("/api/admin/logout", (_req, res) => {
  res.setHeader("Set-Cookie", "hi_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
  res.json({ ok: true });
});
app.post("/api/admin/products", adminOnly, async (req, res) => {
  try {
    const product = normalizeProduct(req.body || {});
    await upsertProduct(product);
    res.json(product);
  } catch (err) { res.status(400).json({ error: err.message || "Could not save the product." }); }
});
app.delete("/api/admin/products/:id", adminOnly, async (req, res) => {
  try {
    await pool.query("DELETE FROM products WHERE id = $1", [String(req.params.id)]);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: "Could not delete the product." }); }
});

app.post("/api/create-checkout-session", async (req, res) => {
  if (!stripe) return res.status(503).json({ error: "Stripe is not configured yet." });
  try {
    const { itemId, size = "", color = "", quantity = 1 } = req.body || {};
    const product = (await getProducts()).find(item => String(item.id) === String(itemId));
    if (!product) return res.status(404).json({ error: "That item is no longer available." });
    if (product.sz?.length && !product.sz.includes(size)) return res.status(400).json({ error: "Choose a size before checkout." });
    if (product.cl?.length && !product.cl.includes(color)) return res.status(400).json({ error: "Choose a color before checkout." });
    const qty = Math.max(1, Math.min(10, Number.parseInt(quantity, 10) || 1));
    const unitAmount = money(product.p);
    if (!unitAmount) return res.status(400).json({ error: "This item needs a valid price." });
    const origin = process.env.DOMAIN || `${req.protocol}://${req.get("host")}`;
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_creation: "always",
      phone_number_collection: { enabled: true },
      shipping_address_collection: { allowed_countries: ["US"] },
      line_items: [{ quantity: qty, price_data: { currency: "usd", unit_amount: unitAmount, product_data: { name: product.t, description: [size && `Size: ${size}`, color && `Color: ${color}`].filter(Boolean).join(" · ") || undefined } } }],
      success_url: `${origin}/?order=success#home`,
      cancel_url: `${origin}/?order=cancel#item-${encodeURIComponent(product.id)}`,
      metadata: { itemId: product.id, itemName: product.t, size: size || "One Size", color: color || "", quantity: String(qty) }
    });
    res.json({ url: session.url });
  } catch (err) { console.error("Stripe checkout error:", err.message); res.status(500).json({ error: "Could not start checkout. Please try again." }); }
});

app.use(express.static(__dirname));

async function start() {
  if (!pool) throw new Error("DATABASE_URL is required. Add a Render PostgreSQL database and set its internal DATABASE_URL.");
  await pool.query("CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data JSONB NOT NULL)");
  const count = await pool.query("SELECT COUNT(*)::int AS count FROM products");
  if (count.rows[0].count === 0) {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "products.json"), "utf8"));
    for (const item of seed) await upsertProduct(normalizeProduct(item));
    console.log(`Loaded ${seed.length} starting products into the catalog.`);
  }
  app.listen(port, "0.0.0.0", () => console.log(`Heat Index running on port ${port}`));
}
start().catch(err => { console.error("Startup failed:", err); process.exit(1); });

