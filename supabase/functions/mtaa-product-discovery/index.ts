// Mtaa Kicks live product discovery.
// Sources: Shopeak public read-only seller marketplace API and public
// WooCommerce Store API endpoints of independent Kenyan footwear retailers.
// These are product-discovery links only: Mtaa Kicks does not take payment
// or guarantee stock, authenticity, shipping or seller performance.
const SHOPEAK = "https://api.shopeak.co.ke/api/v1";
const RETAILERS = [
  { name: "Forstars Footwear", country: "Kenya", url: "https://forstarsfootwear.co.ke", api: "https://forstarsfootwear.co.ke/wp-json/wc/store/v1/products" },
  { name: "Shoe Hub Kenya", country: "Kenya", url: "https://shoehub.co.ke", api: "https://shoehub.co.ke/wp-json/wc/store/v1/products" },
  { name: "Buy Shoes Online Kenya", country: "Kenya", url: "https://www.buyshoesonline.co.ke", api: "https://www.buyshoesonline.co.ke/wp-json/wc/store/v1/products" },
];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const shoePattern = /shoe|sneaker|trainer|heel|boot|sandal|clog|loafer|slipper|footwear|air max|jordan|samba|new balance|crocs|adidas|nike/i;
function matchesAudience(text: string, audience: string) {
  if (!audience) return true;
  if (/women|ladies|female/i.test(audience)) return /women|ladies|female|unisex/i.test(text);
  if (/men/i.test(audience)) return /men|male|unisex/i.test(text);
  if (/kids|children/i.test(audience)) return /kids|children|child|boys|girls/i.test(text);
  return true;
}
async function wooProducts(retailer: typeof RETAILERS[number], q: string) {
  const url = new URL(retailer.api);
  url.searchParams.set("per_page", "24");
  url.searchParams.set("orderby", "date");
  url.searchParams.set("order", "desc");
  if (q && q.toLowerCase() !== "shoes") url.searchParams.set("search", q);
  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json", "User-Agent": "MtaaKicksProductDiscovery/1.0" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(retailer.name + " returned " + res.status);
  const data = await res.json();
  return (Array.isArray(data) ? data : []).map((p: any) => {
    const amount = Number(p.prices?.price || 0) / Math.pow(10, Number(p.prices?.currency_minor_unit ?? 2));
    const text = [p.name, ...(p.categories || []).map((c: any) => c.name), p.short_description].join(" ");
    return {
      id: retailer.name + ":" + p.id,
      name: p.name,
      brand: (p.attributes || []).find((a: any) => /brand/i.test(a.name || ""))?.terms?.[0]?.name || "",
      price: amount,
      currency: p.prices?.currency_code || "KES",
      image_url: p.images?.[0]?.src || "",
      stock: p.is_in_stock ? 1 : 0,
      seller_name: retailer.name,
      seller_verified: false,
      city: "Kenya",
      country: retailer.country,
      product_url: p.permalink || retailer.url,
      seller_url: retailer.url,
      source: "Retailer public product catalogue",
      _search_text: text,
    };
  }).filter((p: any) => p.stock > 0 && p.image_url && shoePattern.test(p._search_text));
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const q = String(body.q || "shoes").trim().slice(0, 100);
    const country = String(body.country || "").trim().slice(0, 60);
    const audience = String(body.audience || "").trim().slice(0, 30);
    const category = String(body.category || "").trim().slice(0, 50);
    const tasks: Promise<any>[] = [];
    if (!country || /kenya/i.test(country)) {
      for (const retailer of RETAILERS) {
        tasks.push(wooProducts(retailer, q).catch((e) => {
          console.warn("Retailer feed unavailable:", retailer.name, e.message);
          return [];
        }));
      }
    }
    const sho = (async () => {
      const [pRes, sRes] = await Promise.all([
        fetch(SHOPEAK + "/search/products?" + new URLSearchParams({ q, page: "1", limit: "50" }), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) }),
        fetch(SHOPEAK + "/marketplace/stores?" + new URLSearchParams({ payable: "false", page: "1", limit: "50", ...(country ? { country } : {}) }), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) }),
      ]);
      if (!pRes.ok || !sRes.ok) throw new Error("Shopeak feed unavailable");
      const [pd, sd] = await Promise.all([pRes.json(), sRes.json()]);
      const stores = new Map<string, any>((sd.stores || []).map((s: any) => [s._id, s]));
      return (pd.products || []).flatMap((p: any) => {
        const s = stores.get(p.seller_id);
        if (!s || Number(p.stock || 0) < 1 || !p.thumbnail?.url) return [];
        const text = [p.title, p.description, p.brand_name, ...(p.tags || [])].join(" ");
        if (!shoePattern.test(text) || !matchesAudience(text, audience)) return [];
        const base = String(s.storefront_url || (s.slug ? "https://" + s.slug + ".myshopeak.com" : "")).replace(/\/$/, "");
        if (!base) return [];
        return [{
          id: p._id, name: p.title, brand: p.brand_name || "",
          price: Number(p.price || 0), currency: p.currency || s.currency || "KES",
          image_url: p.thumbnail.url, stock: Number(p.stock || 0),
          seller_name: s.store_name, seller_verified: Boolean(s.verified),
          city: s.city || "", country: s.country || "",
          product_url: base + "/products/" + encodeURIComponent(p.slug || p._id),
          seller_url: base, source: "Shopeak seller marketplace",
        }];
      });
    })().catch((e) => { console.warn("Shopeak feed unavailable:", e.message); return []; });
    tasks.push(sho);
    const batches = await Promise.all(tasks);
    let rows = batches.flat().filter((p: any) => {
      const text = [p.name, p.brand, p.seller_name].join(" ").toLowerCase();
      return (!category || text.includes(category.toLowerCase().replace(/ shoes?$/, ""))) &&
        matchesAudience(text, audience);
    });
    const seen = new Set<string>();
    rows = rows.filter((p: any) => {
      const key = String(p.product_url || p.id);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0, 60).map(({ _search_text, ...p }: any) => p);
    return json({ products: rows, total: rows.length, query: q, sources_checked: RETAILERS.length + 1 });
  } catch (error) {
    console.error("mtaa-product-discovery:", error);
    return json({ error: "Unable to search live seller products" }, 500);
  }
});
