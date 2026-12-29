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
  const haystack = text.toLowerCase();
  const terms = words(q);
  if (!terms.length) return true;
  // Require every meaningful search word, but recognize common footwear terms.
  const aliases: Record<string, string[]> = {
    kids: ["kids", "kid", "children", "child", "boys", "girls"],
    child: ["kids", "kid", "children", "child", "boys", "girls"],
    trainers: ["trainer", "trainers", "sneaker", "sneakers", "running"],
    sneakers: ["sneaker", "sneakers", "trainer", "trainers"],
    heels: ["heel", "heels", "high heel", "court shoe"],
    flats: ["flat", "flats", "ballet flat", "loafers"],
    sandals: ["sandal", "sandals", "slides", "flip flop"],
    boots: ["boot", "boots", "ankle boot"],
    jordan: ["jordan"],
    nike: ["nike"],
    adidas: ["adidas"],
  };
  return terms.every((term) => (aliases[term] || [term]).some((variant) => haystack.includes(variant)));
}
function matchesAudience(text: string, audience: string) {
  // Retailer feeds often omit audience labels. Keep ambiguous listings rather
  // than hiding valid shoes; exclude only clearly labelled opposite audiences.
  if (!audience || /unisex/i.test(audience)) return true;
  const value = text.toLowerCase();
  const womenOnly = /\b(women|woman|ladies|female|girls|girl)\b/.test(value);
  const menOnly = /\b(men|mens|man|male|boys|boy)\b/.test(value);
  const kidsOnly = /\b(kids|children|child|boys|girls|toddler)\b/.test(value);
  if (/women|ladies|female/i.test(audience)) return !menOnly || womenOnly;
  if (/^men$/i.test(audience)) return !womenOnly || menOnly;
  if (/kids|children/i.test(audience)) return kidsOnly || (!womenOnly && !menOnly);
  return true;
}
async function getJson(url: string) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "MtaaKicksProductDiscovery/2.0" }, signal: AbortSignal.timeout(4500) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}
async function wooProducts(retailer: typeof RETAILERS[number], q: string) {
  async function fetchPage(search: string) {
    const primary = new URL(retailer.api);
    primary.searchParams.set("per_page", "50");
    primary.searchParams.set("orderby", "date");
    primary.searchParams.set("order", "desc");
    if (search && search.toLowerCase() !== "shoes") primary.searchParams.set("search", search);

    // Some WordPress hosts disable pretty REST permalinks or redirect between
    // www and apex domains. Try the standard Store API, query-route fallback,
    // and alternate hostname before marking a retailer unavailable.
    // Keep the first pass fast: try the canonical catalogue endpoint and
    // one WordPress query-route fallback. Avoid four serial retries per shop.
    const candidates = [primary.toString()];
    const queryRoute = new URL(retailer.url);
    queryRoute.searchParams.set("rest_route", "/wc/store/v1/products");
    for (const [key, value] of primary.searchParams) queryRoute.searchParams.set(key, value);
    candidates.push(queryRoute.toString());

    let data: any = null;
    let lastError: unknown = null;
    for (const endpoint of [...new Set(candidates)]) {
      try {
        data = await getJson(endpoint);
        if (Array.isArray(data)) break;
        throw new Error("Store API returned a non-product response");
      } catch (error) {
        lastError = error;
      }
    }
    if (!Array.isArray(data)) throw lastError || new Error("No working WooCommerce Store API endpoint");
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
        image_url: p.images?.[0]?.src || "", image_urls: (p.images || []).map((image: any) => image.src).filter(Boolean), stock: p.is_in_stock ? 1 : 0,
        available_sizes: [...new Set(attributes.join(" ").match(/\b(?:EU\s*)?(?:3[5-9]|4[0-9]|5[0-3])(?:\.5)?\b/gi) || [])], size_text: attributes.join(" "),
        seller_name: retailer.name, seller_verified: false, city: "Kenya", country: retailer.country,
        product_url: p.permalink || retailer.url, seller_url: retailer.url,
        source: "Retailer public product catalogue", _text: text,
      };
    }).filter((p: any) => p.stock > 0 && shoePattern.test(p._text));
  }
  let rows = await fetchPage(q);
  // A strict retailer search can miss titles with different word order. Retry
  // the current catalogue and match the user's words locally before returning.
  if (!rows.length && q.toLowerCase() !== "shoes") rows = await fetchPage("shoes");
  return rows.filter((p: any) => matchesQuery(p._text, q));
}
// Best-effort isolate cache: repeat searches reuse provider results instead of spending credits.
const discoveryCache = new Map<string, { expiresAt: number; payload: any; savedAt: number }>();
const COUNTRY_GL: Record<string, string> = {
  "Kenya":"ke", "United States":"us", "United Kingdom":"gb", "United Arab Emirates":"ae",
  "Germany":"de", "France":"fr", "Italy":"it", "Japan":"jp", "China":"cn",
  "South Korea":"kr", "South Africa":"za", "Canada":"ca", "Australia":"au",
};
const COUNTRY_LABEL: Record<string, string> = Object.fromEntries(Object.entries(COUNTRY_GL).map(([name, code]) => [code, name]));
const COUNTRY_CURRENCY: Record<string, string> = {
  ke:"KES", us:"USD", gb:"GBP", ae:"AED", de:"EUR", fr:"EUR", it:"EUR",
  jp:"JPY", cn:"CNY", kr:"KRW", za:"ZAR", ca:"CAD", au:"AUD",
};
async function googleShoppingProducts(q: string, gl: string, searchTerm = q) {
  const key = Deno.env.get("SERPER_API_KEY");
  if (!key) throw new Error("SERPER_API_KEY is not configured in Supabase Edge Function secrets");
  async function requestShopping(term: string, page: number) {
    const response = await fetch("https://google.serper.dev/shopping", {
      method: "POST",
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify({ q: term || "shoes", gl, hl: "en", num: 10 }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) { const detail = await response.text().catch(() => ""); throw new Error("Shopping search returned HTTP " + response.status + (detail ? ": " + detail.slice(0, 220) : "")); }
    return await response.json();
  }
  const term = searchTerm || q || "shoes";
  // One provider request per market keeps worldwide search responsive.
  // A failed market is isolated by the caller; other countries still return.
  const first = await requestShopping(term, 1);
  let cards = first.shopping || [];
  if (!cards.length && q.toLowerCase() !== "shoes") {
    const broad = await requestShopping(term + " shoes", 1);
    cards = broad.shopping || [];
  }
  return cards.flatMap((p: any, i: number) => {
    const title = String(p.title || "").trim();
    const link = String(p.link || "").trim();
    const image = String(p.imageUrl || p.thumbnail || "").trim();
    if (!title || !link || !shoePattern.test(title) || !matchesQuery(title, q)) return [];
    const priceText = String(p.price || "");
    const numeric = Number(priceText.replace(/[^0-9.,]/g, "").replace(/,(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
    const currency = (priceText.match(/KES|KSh|USD|US\$|GBP|£|EUR|€|AED|ZAR|CAD|AUD|JPY|CNY|KRW/i)?.[0] || COUNTRY_CURRENCY[gl] || "USD").toUpperCase().replace("KSH","KES").replace("US$","USD");
    return [{
      id: "google-shopping:" + (p.productId || i + ":" + link),
      name: title, brand: "", price: Number.isFinite(numeric) ? numeric : 0,
      currency: currency === "£" ? "GBP" : currency === "€" ? "EUR" : currency,
      image_url: image, image_urls: [image, p.thumbnail, p.image].filter((v: any) => typeof v === "string" && (v.startsWith("https://") || v.startsWith("http://"))), stock: 0, available_sizes: [], size_text: "", seller_name: String(p.source || "Online retailer"),
      seller_verified: false, city: "", country: COUNTRY_LABEL[gl] || gl.toUpperCase(),
      product_url: link, seller_url: link, source: "Google Shopping live listing",
      _text: [title, p.source, p.delivery, p.rating].join(" "),
    }];
  });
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
      image_url: p.thumbnail.url, image_urls: (p.images || []).map((image: any) => image.url || image).filter((url: any) => typeof url === "string"), stock: Number(p.stock || 0),
      available_sizes: [...new Set(String(text).match(/\b(?:EU\s*)?(?:3[5-9]|4[0-9]|5[0-3])(?:\.5)?\b/gi) || [])], size_text: text,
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
    const size = String(body.size || "").trim().slice(0, 8);
    // A selected category must narrow the default "shoes" query.
    const categoryTerm = category.replace(/all footwear|all styles|all shoes/ig, "")
      .replace(/women|woman|ladies|female|men|man|mens|male|unisex|kids|children/ig, "").trim();
    const searchQ = /^shoes?$/i.test(q) && categoryTerm ? categoryTerm : q;
    const cacheKey = JSON.stringify({ q: searchQ.toLowerCase(), country: country.toLowerCase(), audience: audience.toLowerCase(), category: category.toLowerCase(), size });
    const cached = discoveryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return json({ ...cached.payload, cache: { hit: true, age_seconds: Math.floor((Date.now() - cached.savedAt) / 1000) } });
    if (cached) discoveryCache.delete(cacheKey);
    const includeKenya = !country || /kenya/i.test(country);
    const tasks: Promise<any[]>[] = [];
    const warnings: string[] = [];
    if (includeKenya) {
      for (const retailer of RETAILERS) {
        tasks.push(wooProducts(retailer, searchQ).catch((e) => {
          warnings.push(retailer.name + ": catalogue unavailable (" + e.message + ")");
          return [];
        }));
      }
    }
    // Google Shopping supplies live retailer product cards internationally.
    // Worldwide mode searches every configured international market, not Kenya alone.
    // A selected country narrows Google Shopping to that market; brand shortcuts
    // clear the country filter in the website so they always use worldwide mode.
    const markets = country ? [COUNTRY_GL[country] || "ke"] : [...new Set(Object.values(COUNTRY_GL))];
    for (const gl of markets) {
      const shoppingQuery = searchQ;
      tasks.push(googleShoppingProducts(searchQ, gl, shoppingQuery).catch((e) => {
        warnings.push("Google Shopping (" + gl.toUpperCase() + "): " + e.message);
        return [];
      }));
    }
    tasks.push(shoPeakProducts(searchQ, country).catch((e) => {
      warnings.push("Shopeak marketplace: unavailable (" + e.message + ")");
      return [];
    }));
    // Hard per-source deadline prevents one stalled retailer/provider from
    // holding the entire global search response open.
    const boundedTasks = tasks.map((task) => Promise.race([
      task,
      new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 8000)),
    ]));
    const batches = await Promise.all(boundedTasks);
    let rows = batches.flat().filter((p: any) => {
      const text = [p.name, p.brand, p.seller_name, p._text].join(" ");
      return matchesAudience(text, audience) && (!size || (p.available_sizes || []).some((v: any) => String(v).replace(/[^0-9.]/g, "") === size) || new RegExp("(?:EU|EUR|European\\s+size|size)\\s*[:#-]?\\s*" + size + "(?:\\.0)?(?:\\b|$)", "i").test(String(p.size_text || "")));
    });
    // Remove only duplicate product links, not different offers from different sellers.
    const seen = new Set<string>();
    rows = rows.filter((p: any) => {
      const key = String(p.product_url || p.id);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });

    // Diversify the first screen: round-robin offers by seller so one large
    // catalogue cannot fill the results before other sellers are displayed.
    const sellerGroups = new Map<string, any[]>();
    for (const product of rows) {
      const sellerKey = String(product.seller_name || product.seller_url || "Independent seller").trim().toLowerCase();
      if (!sellerGroups.has(sellerKey)) sellerGroups.set(sellerKey, []);
      sellerGroups.get(sellerKey)!.push(product);
    }
    const diversified: any[] = [];
    const queues = [...sellerGroups.values()];
    while (queues.length && diversified.length < 80) {
      for (let i = queues.length - 1; i >= 0; i--) {
        const product = queues[i].shift();
        if (product) diversified.push(product);
        if (!queues[i].length) queues.splice(i, 1);
        if (diversified.length >= 80) break;
      }
    }
    rows = diversified.map(({ _text, ...p }: any) => p);
    const payload = { products: rows, total: rows.length, sellers_found: sellerGroups.size, query: q, sources_checked: (includeKenya ? RETAILERS.length : 0) + markets.length + 1, warnings };
    // Cache clean results for 12 minutes; partial provider failures for only 90 seconds.
    const ttl = warnings.length ? 90_000 : 12 * 60_000;
    discoveryCache.set(cacheKey, { payload, savedAt: Date.now(), expiresAt: Date.now() + ttl });
    if (discoveryCache.size > 150) [...discoveryCache.entries()].sort((a, b) => a[1].savedAt - b[1].savedAt).slice(0, 30).forEach(([key]) => discoveryCache.delete(key));
    return json({ ...payload, cache: { hit: false, ttl_seconds: Math.floor(ttl / 1000) } });
  } catch (error) {
    console.error("mtaa-product-discovery:", error);
    return json({ error: "Unable to search live seller products" }, 500);
  }
});
