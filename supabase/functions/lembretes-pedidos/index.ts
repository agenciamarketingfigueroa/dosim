import webPush from "npm:web-push@3.6.7";
type Chaves = { publica: string; privada: JsonWebKey };
type Aparelho = { id: string; destino: string; cliente?: string; aniversario?: string; nome?: string; keys?: { p256dh: string; auth: string } };
type Lote = { chaves: Chaves | null; hoje: string; fim_do_dia: string; destinos: Aparelho[] };

async function rpc<T>(nome: string, corpo: object): Promise<T> {
  const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) throw new Error("Credencial do serviço indisponível");
  const res = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/" + nome, {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
  if (!res.ok) {
    console.error("RPC", nome, res.status);
    throw new Error(String(res.status));
  }
  const texto = await res.text();
  return JSON.parse(texto || "null") as T;
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const utf8 = new TextEncoder();
const algoritmo = { name: "ECDSA", namedCurve: "P-256" };

async function criarChaves(): Promise<Chaves> {
  const par = await crypto.subtle.generateKey(algoritmo, true, ["sign", "verify"]) as CryptoKeyPair;
  return rpc("dosim_chave_inicial", { nova: {
    publica: b64(new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey))),
    privada: await crypto.subtle.exportKey("jwk", par.privateKey),
  } });
}

async function autorizar(origem: string, chaves: Chaves) {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 6;
  const cab = b64(utf8.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const dados = b64(utf8.encode(JSON.stringify({ aud: origem, exp, sub: "https://dosim.com.br/contato/" })));
  const chave = await crypto.subtle.importKey("jwk", chaves.privada, algoritmo, false, ["sign"]);
  const assinatura = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, utf8.encode(cab + "." + dados));
  return "vapid t=" + cab + "." + dados + "." + b64(new Uint8Array(assinatura)) + ", k=" + chaves.publica;
}

Deno.serve(async req => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const { chamado } = await req.json().catch(() => ({})) || {};
  if (typeof chamado !== "string" || !/^[a-f0-9-]{36}$/.test(chamado)) return new Response(null, { status: 403 });
  let lote: Lote;
  try {
    lote = await rpc("dosim_reservar_lembretes", { chamado });
  } catch (erro) {
    return new Response(null, { status: erro instanceof Error && erro.message === "403" ? 403 : 503 });
  }
  const chaves = lote.chaves || await criarChaves();
  const tokens = new Map<string,Promise<string>>();
  await Promise.all(lote.destinos.map(async ({ id, destino, cliente, keys, aniversario, nome }) => {
    const url = new URL(destino);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !/^([a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)$/.test(url.hostname)) return;
    if (!tokens.has(url.origin)) tokens.set(url.origin, autorizar(url.origin, chaves));
    const headers: Record<string,string> = {
      Authorization: (await tokens.get(url.origin))!, TTL: cliente ? "86400" : "3600",
      Urgency: "high", Topic: cliente ? cliente.replaceAll("-", "") : "dosim-" + lote.hoje,
    };
    if (aniversario && cliente) {
      headers.TTL = String(Math.max(0, Math.floor((Date.parse(lote.fim_do_dia) - Date.now()) / 1000)));
      headers.Topic = "n" + cliente.replaceAll("-", "").slice(1);
    }
    let body: Uint8Array<ArrayBuffer> | undefined;
    if (cliente && keys) {
      const payload = aniversario ? { cliente, aniversario, nome } : { cliente };
      const encrypted = webPush.encrypt(keys.p256dh, keys.auth, JSON.stringify(payload), "aes128gcm");
      body = new Uint8Array(encrypted.cipherText);
      headers["Content-Encoding"] = "aes128gcm";
    }
    const res = await fetch(url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(12000), headers, body });
    await res.body?.cancel();
    const confirmacao = { lote: chamado, aparelho: id, resposta: res.status };
    if (aniversario) await rpc("dosim_confirmar_aviso", { ...confirmacao, cliente, aniversario });
    else if (cliente) await rpc("dosim_confirmar_marco", { ...confirmacao, cliente });
    else await rpc("dosim_confirmar_lembrete", { ...confirmacao, dia: lote.hoje });
  }));
  return new Response(null, { status: 204 });
});
