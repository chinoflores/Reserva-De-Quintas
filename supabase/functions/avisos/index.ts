// Edge Function «avisos»: manda notificaciones al celular (Web Push) a la familia.
//
// La llaman tres cosas:
//   · la base, cuando entra un pedido desde la página  → { tipo: "consulta", id }
//   · la base, todos los días a las 9                  → { tipo: "diario" }
//   · la app, con el botón «Probar aviso»              → { tipo: "prueba" }
// Las dos primeras traen el encabezado x-aviso-secret; la prueba trae la sesión de quien la toca.
//
// Secretos (Supabase → Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (mailto:…) y AVISO_SECRET. SUPABASE_URL y la clave de servicio ya vienen puestas.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-aviso-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
function claveServicio(): string {
  const legacy = env("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try { // proyectos con claves nuevas: {"default":"sb_secret_..."}
    const o = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
    return String(Object.values(o)[0] ?? "");
  } catch { return ""; }
}

const DIA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const corto = (s: string) => { const [y, m, d] = s.split("-").map(Number); const f = new Date(Date.UTC(y, m - 1, d)); return `${DIA[f.getUTCDay()]} ${d}/${m}`; };
const hm = (t: string) => String(t || "").slice(0, 5);
const hoyAR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const sumar = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const plata = (n: number) => "$" + Math.round(n).toLocaleString("es-AR");

type Aviso = { title: string; body: string; tag: string; url?: string };

// Compara la clave sin delatar por el tiempo de respuesta cuántas letras coinciden.
function igual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
// Los avisos solo salen hacia los servicios de notificación de Google, Mozilla, Microsoft y Apple.
const PUSH_OK = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)\//;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "solo POST" }, 405);

  const pub = env("VAPID_PUBLIC_KEY"), priv = env("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return json({ error: "Faltan las claves VAPID en los secretos de la función" }, 500);
  webpush.setVapidDetails(env("VAPID_SUBJECT") || "mailto:avisos@example.com", pub, priv);

  const url = env("SUPABASE_URL"), key = claveServicio();
  if (!url || !key) return json({ error: "Falta la conexión a la base" }, 500);
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* cuerpo vacío */ }
  const tipo = String(body.tipo ?? "");
  const interno = env("AVISO_SECRET").length >= 20 && igual(req.headers.get("x-aviso-secret") ?? "", env("AVISO_SECRET"));

  let destinatarios: string[] | null = null; // null = toda la familia que puede cargar
  let avisos: Aviso[] = [];

  if (tipo === "prueba") {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await db.auth.getUser(token);
    const email = (u?.user?.email ?? "").toLowerCase();
    if (!email) return json({ error: "sin sesión" }, 401);
    const { data: m } = await db.from("members").select("role").eq("email", email).maybeSingle();
    if (!m || !["admin", "editor"].includes(m.role)) return json({ error: "sin permiso" }, 403);
    destinatarios = [email];
    avisos = [{ title: "Prueba de aviso", body: "¡Listo! Este celular va a recibir los avisos de las quintas.", tag: "prueba" }];
  } else if (!interno) {
    return json({ error: "no autorizado" }, 401);
  } else if (tipo === "consulta") {
    const { data: r } = await db.from("reservas").select("*").eq("id", String(body.id ?? "")).maybeSingle();
    if (!r || r.estado !== "consulta") return json({ enviados: 0, motivo: "sin consulta" });
    const { data: q } = await db.from("quintas").select("nombre").eq("id", r.quinta_id).maybeSingle();
    const muchos = (await db.from("quintas").select("id", { count: "exact", head: true }).eq("estado", "Alquilando")).count ?? 1;
    avisos = [{
      title: `Nueva consulta: ${r.nombre}`,
      body: `${corto(r.fecha)} de ${hm(r.hora_inicio)} a ${hm(r.hora_fin)}` + (r.personas ? ` · ${r.personas} personas` : "")
        + (muchos > 1 && q ? ` · ${q.nombre}` : "") + ". Tocá para responder.",
      tag: `consulta-${r.id}`,
    }];
  } else if (tipo === "diario") {
    const hoy = hoyAR(), man = sumar(hoy, 1);
    const { data: rs } = await db.from("reservas").select("*").neq("estado", "cancelada").gte("fecha_fin", sumar(hoy, -60));
    const lista = rs ?? [];
    const manana = lista.filter((r) => r.estado === "confirmada" && r.fecha === man);
    const deps = lista.filter((r) => r.deposito_estado === "cobrado" && Number(r.deposito) > 0 && r.fecha_fin < hoy);
    const cons = lista.filter((r) => r.estado === "consulta" && r.fecha_fin >= hoy);
    const partes: string[] = [];
    if (manana.length) partes.push(`Mañana: ${manana.map((r) => `${r.nombre} (${hm(r.hora_inicio)})`).join(", ")}. Mandá el recordatorio.`);
    if (deps.length) partes.push(`${deps.length === 1 ? "1 depósito" : deps.length + " depósitos"} para devolver (${plata(deps.reduce((s, r) => s + Number(r.deposito), 0))}).`);
    // Si ya existe la marca de respondida (SQL 10), cuenta solo las que nadie contestó.
    const sinResp = cons.filter((r) => !("respondida_at" in r) || !r.respondida_at);
    if (sinResp.length) partes.push(`${sinResp.length === 1 ? "1 consulta" : sinResp.length + " consultas"} sin responder.`);
    if (!partes.length) return json({ enviados: 0, motivo: "nada para hoy" });
    avisos = [{ title: "Quintas: para hoy", body: partes.join(" "), tag: `diario-${hoy}` }];
  } else {
    return json({ error: "tipo desconocido" }, 400);
  }

  // A quién: familia con permiso para cargar (admin y editor).
  let q = db.from("push_subs").select("endpoint,p256dh,auth,email");
  if (destinatarios) q = q.in("email", destinatarios);
  const { data: subs, error } = await q;
  if (error) return json({ error: "no se pudieron leer las suscripciones" }, 500);
  let permitidos = new Set<string>();
  if (!destinatarios) {
    const { data: ms } = await db.from("members").select("email,role").in("role", ["admin", "editor"]);
    permitidos = new Set((ms ?? []).map((m) => m.email));
  }
  const objetivo = (subs ?? []).filter((s) => (destinatarios || permitidos.has(s.email)) && PUSH_OK.test(s.endpoint));

  let enviados = 0, fallidos = 0;
  const vencidos: string[] = [];
  for (const s of objetivo) {
    for (const a of avisos) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(a),
          { TTL: 24 * 3600, urgency: tipo === "consulta" ? "high" : "normal" },
        );
        enviados++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) vencidos.push(s.endpoint); // el celular se desuscribió
        else fallidos++;
      }
    }
  }
  if (vencidos.length) await db.from("push_subs").delete().in("endpoint", vencidos);
  return json({ enviados, fallidos, vencidos: vencidos.length });
});
