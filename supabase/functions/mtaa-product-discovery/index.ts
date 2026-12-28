// Mtaa Kicks live product discovery.
// Searches live public seller catalogues. Listings are external seller offers;
// Mtaa Kicks does not collect or hold customer payments.
const SHOPEAK = "https://api.shopeak.co.ke/api/v1";
const RETAILERS = [
  { name: "Forstars Footwear", country: "Kenya", url: "https://forstarsfootwear.co.ke", api: "https://forstarsfootwear.co.ke/wp-json/wc/store/v1/products" },
  { name: "Shoe Hub Kenya", country: "Kenya", url: "https://shoehub.co.ke", api: "https://shoehub.co.ke/wp-json/wc/store/v1/products" },
  { name: "Buy Shoes Online Kenya", country: "Kenya", url: "https://www.buyshoesonline.co.ke", api: "https://www.buyshoesonline.co.ke/wp-json/wc/store/v1/products" },
  { name: "Solemate Kenya", country: "Kenya", url: "https://www.solemate.co.ke", api: "https://www.solemate.co.ke/wp-json/wc/store/v1/products" },
  { name: "UrbanTreks", country: "Kenya", url: "https://urbantreks.co.ke", api: "https://urbantreks.co.ke/wp-json/wc/store/v1/products" },
  { name: "House of Feet Kenya", country: "Kenya", url: "https://www.houseoffeet.co.ke", api: "https://www.houseoffeet.co.ke/wp-json/wc/store/v1/products" },
  { name: "Shoe-In Kenya", country: "Kenya", url: "https://www.shoeinkenya.co.ke", api: "https://www.shoeinkenya.co.ke/wp-json/wc/store/v1/products" },
  { name: "Sir Damehood", country: "Kenya", url: "https://sirdamehood.co.ke", api: "https://sirdamehood.co.ke/wp-json/wc/store/v1/products" },
  { name: "Euromoda Kenya", country: "Kenya", url: "https://euromoda.ke", api: "https://euromoda.ke/wp-json/wc/store/v1/products" },
];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const shoePattern = /shoe|sneaker|trainer|heel|boot|sandal|clog|loafer|slipper|footwear|air max|jordan|samba|new balance|crocs|adidas|nike|puma|asics|vans|converse|reebok|timberland/i;
const words = (q: string) => q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !["shoe","shoes","footwear"].includes(w));
function matchesQuery(text: string, q: string) {
  const terms = words(q);
  return !terms.length || terms.some((term) => text.toLowerCase().includes(term));
}
function matchesAudience(text: string, audience: string) {
  if (!audience || /unisex/i.test(audience)) return true;
  if (/women|ladies|female/i.test(audience)) return /women|ladies|female|unisex|girls/i.test(text);
  if (/men/i.test(audience)) return /men|male|unisex|boys/i.test(text);
  if (/kids|children/i.test(audience)) return /kids|children|child|boys|girls/i.test(text);
  return true;
}
async function getJson(url: string) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "MtaaKicksProductDiscovery/2.0" }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}
async function wooProducts(retailer: typeof RETAILERS[number], q: string) {
  async function fetchPage(search: string) {
    const url = new URL(retailer.api);
    url.searchParams.set("per_page", "50");
    url.searchParams.set("orderby", "date");
    url.searchParams.set("order", "desc");
    if (search && search.toLowerCase() !== "shoes") url.searchParams.set("search", search);
    const data = await getJson(url.toString());
    return (Array.isArray(data) ? data : []).map((p: any) => {
      const priceData = p.prices || {};
      const minor = Number(priceData.currency_minor_unit ?? 2);
      const rawPrice = priceData.price ?? p.price ?? 0;
      const amount = Number(rawPrice) / Math.pow(10, minor);
      const categories = (p.categories || []).map((c: any) => c.name);
      const attributes = (p.attributes || []).map((a: any) => [a.name, ...(a.terms || []).map((t: any) => t.name)].join(" "));
      const text = [p.name, p.short_description, p.description, ...categories, ...attributes].join(" ").replace(/<[^>]*>/g, " ");
      return {
        id: retailer.name + ":" + p.id, name: p.name,
        brand: attributes.find((a: string) => /brand/i.test(a))?.replace(/brand/ig, "").trim() || "",
        price: amount, currency: priceData.currency_code || "KES",
        image_url: p.images?.[0]?.src || "", stock: p.is_in_stock ? 1 : 0,
        seller_name: retailer.name, seller_verified: false, city: "Kenya", country: retailer.country,
        product_url: p.permalink || retailer.url, seller_url: retailer.url,
        source: "Retailer public product catalogue", _text: text,
      };
    }).filter((p: any) => p.stock > 0 && p.image_url && shoePattern.test(p._text));
  }
  let rows = await fetchPage(q);
  // A strict retailer search can miss titles with different word order. Retry
  // the current catalogue and match the user's words locally before returning.
  if (!rows.length && q.toLowerCase() !== "shoes") rows = await fetchPage("shoes");
  return rows.filter((p: any) => matchesQuery(p._text, q));
}
async function shoPeakProducts(q: string, country: string) {
  const storeParams = new URLSearchParams({ payable: "false", page: "1", limit: "50" });
  if (country) storeParams.set("country", country);
  const [storeData, productData] = await Promise.all([
    getJson(SHOPEAK + "/marketplace/stores?" + storeParams.toString()),
    getJson(SHOPEAK + "/search/products?" + new URLSearchParams({ q, page: "1", limit: "50" }).toString()),
  ]);
  const stores = new Map<string, any>((storeData.stores || []).map((s: any) => [s._id, s]));
  let products = productData.products || [];
  if (!products.length && q.toLowerCase() !== "shoes") {
    const broad = await getJson(SHOPEAK + "/search/products?" + new URLSearchParams({ q: "shoes", page: "1", limit: "50" }).toString());
    products = broad.products || [];
  }
  return products.flatMap((p: any) => {
    const s = stores.get(p.seller_id);
    if (!s || Number(p.stock || 0) < 1 || !p.thumbnail?.url) return [];
    const text = [p.title, p.description, p.short_desc, p.brand_name, ...(p.tags || [])].join(" ").replace(/<[^>]*>/g, " ");
    if (!shoePattern.test(text) || !matchesQuery(text, q)) return [];
    const base = String(s.storefront_url || (s.slug ? "https://" + s.slug + ".myshopeak.com" : "")).replace(/\/$/, "");
    if (!base) return [];
    return [{
      id: p._id, name: p.title, brand: p.brand_name || "",
      price: Number(p.price || 0), currency: p.currency || s.currency || "KES",
      image_url: p.thumbnail.url, stock: Number(p.stock || 0),
      seller_name: s.store_name, seller_verified: Boolean(s.verified),
      city: s.city || "", country: s.country || "",
      product_url: base + "/products/" + encodeURIComponent(p.slug || p._id),
      seller_url: base, source: "Shopeak seller marketplace", _text: text,
    }];
  });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const q = String(body.q || "shoes").trim().slice(0, 100) || "shoes";
    const country = String(body.country || "").trim().slice(0, 60);
    const audience = String(body.audience || "").trim().slice(0, 30);
    const category = String(body.category || "").trim().slice(0, 50);
    const includeKenya = !country || /kenya/i.test(country);
    const tasks: Promise<any[]>[] = [];
    const warnings: string[] = [];
    if (includeKenya) {
      for (const retailer of RETAILERS) {
        tasks.push(wooProducts(retailer, q).catch((e) => {
          warnings.push(retailer.name + ": catalogue unavailable (" + e.message + ")");
          return [];
        }));
      }
    }
    // Shopeak's public product search is global. Its directory filter is only
    // applied when the shopper explicitly chooses a country.
    tasks.push(shoPeakProducts(q, country).catch((e) => {
      warnings.push("Shopeak marketplace: unavailable (" + e.message + ")");
      return [];
    }));
    const batches = await Promise.all(tasks);
    let rows = batches.flat().filter((p: any) => {
      const text = [p.name, p.brand, p.seller_name, p._text].join(" ");
      const categoryText = category.toLowerCase().replace(/\s+shoes?$/, "").trim();
      return matchesAudience(text, audience) && (!categoryText || text.toLowerCase().includes(categoryText));
    });
    const seen = new Set<string>();
    rows = rows.filter((p: any) => {
      const key = String(p.product_url || p.id);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0, 60).map(({ _text, ...p }: any) => p);
    return json({ products: rows, total: rows.length, query: q, sources_checked: (includeKenya ? RETAILERS.length : 0) + 1, warnings });
  } catch (error) {
    console.error("mtaa-product-discovery:", error);
    return json({ error: "Unable to search live seller products" }, 500);
  }
});
