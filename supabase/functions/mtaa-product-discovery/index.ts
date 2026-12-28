// Mtaa Kicks live product discovery proxy.
// Uses Shopeak's documented public, read-only marketplace endpoints.
// No provider secret is required. The upstream API must be called server-side
// because its CORS policy blocks calls from third-party browsers.
const BASE = "https://api.shopeak.co.ke/api/v1";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const q = String(body.q || "shoes").trim().slice(0, 100);
    const country = String(body.country || "").trim().slice(0, 60);
    const audience = String(body.audience || "").trim().slice(0, 30);
    const category = String(body.category || "").trim().slice(0, 50);
    const terms = [q, "shoes", category, audience].filter(Boolean);
    const searchQuery = [...new Set(terms)].join(" ").slice(0, 140);
    const params = new URLSearchParams({ q: searchQuery, page: "1", limit: "50" });
    const storeParams = new URLSearchParams({ payable: "true", page: "1", limit: "50" });
    if (country) storeParams.set("country", country);
    const [productsRes, storesRes] = await Promise.all([
      fetch(BASE + "/search/products?" + params.toString(), { headers: { Accept: "application/json" } }),
      fetch(BASE + "/marketplace/stores?" + storeParams.toString(), { headers: { Accept: "application/json" } }),
    ]);
    if (!productsRes.ok || !storesRes.ok) {
      return json({ error: "Live seller catalogue is temporarily unavailable", upstream_status: !productsRes.ok ? productsRes.status : storesRes.status }, 502);
    }
    const [productData, storeData] = await Promise.all([productsRes.json(), storesRes.json()]);
    const stores = new Map((storeData.stores || []).map((s: any) => [s._id, s]));
    const rows = (productData.products || []).filter((p: any) => {
      const s: any = stores.get(p.seller_id);
      if (!s || p.stock <= 0 || !p.thumbnail?.url || !s.storefront_url) return false;
      const text = [p.title, p.description, p.brand_name, ...(p.tags || [])].join(" ").toLowerCase();
      const shoeWords = /shoe|sneaker|trainer|heel|boot|sandal|clog|loafer|slipper|footwear|air max|jordan|samba|new balance|crocs/i;
      if (!shoeWords.test(text)) return false;
      if (category && !text.includes(category.toLowerCase().replace(" shoes", ""))) return false;
      if (audience && !text.includes(audience.toLowerCase())) return false;
      return true;
    }).map((p: any) => {
      const s: any = stores.get(p.seller_id);
      const base = String(s.storefront_url).replace(/\/$/, "");
      return {
        id: p._id, name: p.title, brand: p.brand_name || "",
        price: Number(p.price || 0), currency: p.currency || s.currency || "KES",
        image_url: p.thumbnail?.url || "", stock: Number(p.stock || 0),
        seller_name: s.store_name, seller_verified: Boolean(s.verified),
        city: s.city || "", country: s.country || "",
        product_url: base + "/products/" + encodeURIComponent(p.slug || p._id),
        seller_url: base,
        source: "Shopeak public seller marketplace",
      };
    });
    return json({ products: rows, total: rows.length, query: q, source: "Shopeak" });
  } catch (error) {
    console.error("mtaa-product-discovery:", error);
    return json({ error: "Unable to search live seller products" }, 500);
  }
});
