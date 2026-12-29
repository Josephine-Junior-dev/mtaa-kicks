// Mtaa Kicks AI shopping assistant. Recommendations are restricted to supplied live listings.
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const markets=["Kenya","United States","United Kingdom","United Arab Emirates","Germany","France","Italy","Japan","China","South Korea","South Africa","Canada","Australia"];
const audiences=["Men","Women","Kids","Unisex"];
const categories=["Running shoes","Basketball shoes","Streetwear sneakers","Football boots","Hiking shoes","Luxury shoes","Women heels","Flats","Sandals","Boots"];
async function askGroq(messages:any[],maxTokens=700){
 const key=Deno.env.get("GROQ_API_KEY");
 if(!key)throw new Error("AI service is not configured. Add GROQ_API_KEY to the Garage Supabase Edge Function secrets.");
 const res=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:"llama-3.3-70b-versatile",temperature:0.2,max_tokens:maxTokens,response_format:{type:"json_object"},messages}),signal:AbortSignal.timeout(25000)});
 if(!res.ok)throw new Error("AI provider returned HTTP "+res.status);
 const data=await res.json();const content=data.choices?.[0]?.message?.content;
 if(!content)throw new Error("AI returned an empty response");
 return JSON.parse(content);
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const body=await req.json().catch(()=>({})),mode=String(body.mode||"plan"),prompt=String(body.prompt||"").trim().slice(0,700);
  if(!prompt)return json({error:"Tell the assistant what shoes you are looking for."},400);
  if(mode==="plan"){
   const result=await askGroq([
    {role:"system",content:"You are Mtaa Kicks, a global shoe-shopping assistant. Convert the shopper request into search filters. Never invent products, sellers, stock, prices or links. Return JSON with keys query (short product/brand phrase, 2-6 words), market (exact allowed country or empty), audience (Men, Women, Kids, Unisex or empty), category (exact allowed category or empty), size (EU size string or empty), max_price (number or null), budget_currency (ISO currency code or empty), shopping_advice (one brief sentence). If worldwide, market empty. Countries: "+markets.join(", ")+". Categories: "+categories.join(", ")+". Audience: "+audiences.join(", ")+". Use empty strings for unknown filters."},
    {role:"user",content:prompt}
   ],350);
   return json({ok:true,query:String(result.query||"shoes").trim().slice(0,80)||"shoes",market:markets.includes(result.market)?result.market:"",audience:audiences.includes(result.audience)?result.audience:"",category:categories.includes(result.category)?result.category:"",size:/^\d{2}(?:\.5)?$/.test(String(result.size||""))?String(result.size):"",max_price:Number.isFinite(Number(result.max_price))&&result.max_price!==null?Number(result.max_price):null,budget_currency:String(result.budget_currency||"").toUpperCase().slice(0,3),shopping_advice:String(result.shopping_advice||"I'll look for matching live shoe listings.").slice(0,220)});
  }
  if(mode==="recommend"){
   const products=Array.isArray(body.products)?body.products.slice(0,30):[];
   if(!products.length)return json({ok:true,summary:"I couldn't find live listings matching that request. Try changing the brand, country or filters.",recommendations:[]});
   const safe=products.map((p:any)=>({id:String(p.id||"").slice(0,180),name:String(p.name||"").slice(0,180),brand:String(p.brand||"").slice(0,80),price:Number(p.price)||null,currency:String(p.currency||"").slice(0,5),seller:String(p.seller_name||"").slice(0,100),country:String(p.country||"").slice(0,60),sizes:Array.isArray(p.available_sizes)?p.available_sizes.slice(0,15):[],url:String(p.product_url||"").slice(0,500)})).filter((p:any)=>p.id&&p.name&&/^https?:\/\//i.test(p.url));
   const result=await askGroq([
    {role:"system",content:"You are Mtaa Kicks' product recommendation engine. Recommend ONLY products in the supplied JSON catalogue. Never invent or alter price, seller, stock, size, URL or product identity. Return JSON with keys summary and recommendations (array containing id and reason only). Use exact product IDs. Recommend up to 4. If none suitable, return empty array and explain. Explain uncertainty about sizes/stock. Never call an offer cheapest unless supplied prices and currencies allow a fair comparison."},
    {role:"user",content:"Shopper request: "+prompt+"\nVerified live catalogue candidates (the only products you may recommend): "+JSON.stringify(safe)}
   ],650);
   const valid=new Set(safe.map((p:any)=>p.id)),seen=new Set<string>();
   const recommendations=(Array.isArray(result.recommendations)?result.recommendations:[]).filter((x:any)=>valid.has(String(x.id))&&!seen.has(String(x.id))&&seen.add(String(x.id))).slice(0,4).map((x:any)=>({id:String(x.id),reason:String(x.reason||"Matches your request.").slice(0,220)}));
   return json({ok:true,summary:String(result.summary||"Here are the closest matching live listings.").slice(0,600),recommendations});
  }
  return json({error:"Unknown assistant mode."},400);
 }catch(error){console.error("Mtaa AI assistant:",error);return json({error:error instanceof Error?error.message:"AI assistant temporarily unavailable."},500);}
});
