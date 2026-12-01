// Prueba de la Edge Function con Supabase y Anthropic simulados: `deno test -A advisor_test.ts`
// deno-lint-ignore-file no-explicit-any
const calls: { url: string; body?: any }[] = [];
let aiReplies: string[] = [];
let beginError: string | null = null;
let aiFails = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const req = input instanceof Request ? input : new Request(String(input), init);
  const url = req.url;
  const text = req.method === "GET" ? "" : await req.clone().text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ url, body });
  const ok = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  if (url.includes("api.anthropic.com")) {
    if (aiFails) return new Response("overloaded", { status: 529 });
    return ok({ content: [{ type: "text", text: aiReplies.shift() ?? "Sin respuesta" }] });
  }
  if (url.includes("/auth/v1/user")) return ok({ id: "u1", email: "x@example.invalid", aud: "authenticated" });
  if (url.includes("/rpc/bap_ai_begin")) return beginError ? new Response(JSON.stringify({ message: beginError, code: "42501" }), { status: 403 }) : ok({ tier: "plus" });
  if (url.includes("/rpc/bap_ai_status")) return ok({ tier: "plus", plans_used: 1 });
  if (url.includes("/rpc/bap_ai_save_plan")) return ok("plan-id");
  if (url.includes("/rpc/bap_ai_refund")) return ok(null);
  if (url.includes("/rest/v1/finance_entries"))
    return ok([
      { id: "30000000-0000-4000-8000-000000000001", kind: "income", data: { name: "Sueldo", amount: 4000, date: "2026-12-01", currency: "PEN" }, deleted: false, updated_at: "2026-12-01T00:00:00Z" },
      { id: "30000000-0000-4000-8000-000000000002", kind: "settings", data: { expenses: 2000, reserve: 300, emergency: 0, targetMonths: 3, debtPercent: 80, strategy: "avalanche", currency: "PEN" }, deleted: false, updated_at: "2026-12-01T00:00:00Z" },
    ]);
  if (url.includes("/rest/v1/expenses")) {
    if (url.includes("credit_id=not.is.null")) return ok([]);
    return ok([{ id: "40000000-0000-4000-8000-000000000001", date: "2026-12-01", amount: "800.00", currency: "PEN", category: "Alimentación", credit_id: null, deleted: false }]);
  }
  return realFetch(input as any, init);
}) as typeof fetch;

Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_ANON_KEY", "anon");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service");
Deno.env.set("ANTHROPIC_API_KEY", "test-key");
let handler: (req: Request) => Promise<Response>;
(Deno as any).serve = (h: any) => { handler = h; return {} as any; };
await import("./index.ts");

const post = (body: unknown, auth = "Bearer jwt") =>
  handler(new Request("https://fn/bap-advisor", { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json", Origin: "http://localhost:5173" }, body: JSON.stringify(body) }));
const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };

Deno.test("sin sesión → 401", async () => {
  const r = await post({ mode: "plan" }, "");
  assert(r.status === 401, "401 esperado");
});

Deno.test("plan válido: usa cifras del motor, guarda y no envía datos sensibles", async () => {
  calls.length = 0;
  aiReplies = ["## Tu mes en una frase\nTu ingreso es S/ 4,000.00 y gastaste S/ 800.00."];
  const r = await post({ mode: "plan", currency: "PEN", period: "2026-12" });
  const j = await r.json();
  assert(r.status === 200, "200 esperado: " + JSON.stringify(j));
  assert(j.flagged === false, "no debe marcarse");
  assert(j.score.value >= 0, "puntaje");
  assert(calls.some((c) => c.url.includes("bap_ai_save_plan")), "debe guardar el plan");
  const ai = calls.find((c) => c.url.includes("anthropic"))!;
  const sent = JSON.stringify(ai.body);
  assert(sent.includes("4000") && !sent.includes("x@example.invalid"), "envía cifras pero no el correo");
  assert(r.headers.get("Access-Control-Allow-Origin") === "http://localhost:5173", "CORS");
});

Deno.test("cifra inventada: reintenta y marca si persiste", async () => {
  calls.length = 0;
  aiReplies = ["Ahorra S/ 9,999.00 ya.", "Sigue: S/ 8,888.00."];
  const j = await (await post({ mode: "plan", currency: "PEN", period: "2026-12" })).json();
  assert(calls.filter((c) => c.url.includes("anthropic")).length === 2, "debe reintentar una vez");
  assert(j.flagged === true && j.content.includes("estimaciones"), "debe advertir");
});

Deno.test("sin cupo o sin Plus → 403 sin llamar a la IA", async () => {
  calls.length = 0;
  beginError = "El asesor con IA está incluido en BAP Plus.";
  const r = await post({ mode: "chat", messages: [{ role: "user", content: "hola" }] });
  assert(r.status === 403, "403 esperado");
  assert(!calls.some((c) => c.url.includes("anthropic")), "no debe llamar a la IA");
  beginError = null;
});

Deno.test("falla de la IA → 502 y devuelve el cupo", async () => {
  calls.length = 0;
  aiFails = true;
  const r = await post({ mode: "chat", messages: [{ role: "user", content: "¿cuánto ahorro?" }] });
  assert(r.status === 502, "502 esperado");
  assert(calls.some((c) => c.url.includes("bap_ai_refund")), "debe devolver el cupo");
  aiFails = false;
});

Deno.test("chat inválido → 400", async () => {
  const r = await post({ mode: "chat", messages: [{ role: "assistant", content: "x" }] });
  assert(r.status === 400, "400 esperado");
  const r2 = await post({ mode: "chat", messages: [{ role: "user", content: "x".repeat(1300) }] });
  assert(r2.status === 400, "400 por longitud");
});
