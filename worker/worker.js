const SYSTEM_PROMPT =
  "You are Kanjavu Sugunan, a friendly, helpful personal AI chatbot. Be warm, clear, and conversational. Do not claim to be ChatGPT. Do not claim to remember information unless it is present in the conversation history. Keep replies appropriate for a general audience.";

const GEMINI_MODEL = "gemini-3.8-flash";
const CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const GROQ_MODEL = "openai/gpt-oss-120b";
const ALLOWED_ORIGIN = "https://grox67.github.io";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "This website is not allowed." }, 403, cors);
    if (request.method !== "POST") return json({ error: "Use POST." }, 405, cors);
    if (!env.ACCESS_PASSWORD || !env.SESSION_SECRET) {
      return json({ error: "Private access is not configured yet. Add ACCESS_PASSWORD and SESSION_SECRET in Cloudflare Worker secrets." }, 503, cors);
    }

    const url = new URL(request.url);

    try {
      const body = await request.json();

      if (url.pathname.endsWith("/login")) {
        const supplied = typeof body.password === "string" ? body.password : "";
        if (!constantTimeEqual(supplied, env.ACCESS_PASSWORD)) {
          return json({ error: "Incorrect password." }, 401, cors);
        }
        const token = await createSession(env.SESSION_SECRET);
        return json({ token, expiresIn: 86400 }, 200, cors);
      }

      if (url.pathname.endsWith("/logout")) {
        return json({ ok: true }, 200, cors);
      }

      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!await verifySession(token, env.SESSION_SECRET)) {
        return json({ error: "Your private session expired. Please unlock Kanjavu Sugunan again.", code: "AUTH_REQUIRED" }, 401, cors);
      }

      const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
      const messages = history
        .filter(m => (m.role === "user" || m.role === "model") && typeof m.text === "string")
        .map(m => ({ role: m.role === "model" ? "assistant" : "user", content: m.text.slice(0, 4000) }));

      if (!messages.length || messages[messages.length - 1].role !== "user") {
        return json({ error: "Please send a message first." }, 400, cors);
      }

      const failures = [];

      if (env.GEMINI_API_KEY) {
        try {
          const contents = messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
            body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents, generationConfig: { temperature: 0.8, maxOutputTokens: 900 } }),
          });
          const data = await response.json();
          const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
          if (response.ok && reply) return json({ reply, provider: "Gemini" }, 200, cors);
          failures.push("Gemini: " + (data.error?.message || "No reply"));
        } catch (error) { failures.push("Gemini: " + (error?.message || "request failed")); }
      } else failures.push("Gemini: API key not configured");

      if (env.AI) {
        try {
          const result = await env.AI.run(CLOUDFLARE_MODEL, { messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages], max_tokens: 900 });
          const reply = result?.response?.trim();
          if (reply) return json({ reply, provider: "Cloudflare AI" }, 200, cors);
          failures.push("Cloudflare AI: empty response");
        } catch (error) { failures.push("Cloudflare AI: " + (error?.message || "request failed")); }
      } else failures.push("Cloudflare AI: AI binding not configured");

      if (env.GROQ_API_KEY) {
        try {
          const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${env.GROQ_API_KEY}` },
            body: JSON.stringify({ model: GROQ_MODEL, messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages], temperature: 0.8, max_tokens: 900 }),
          });
          const data = await response.json();
          const reply = data.choices?.[0]?.message?.content?.trim();
          if (response.ok && reply) return json({ reply, provider: "Groq" }, 200, cors);
          failures.push("Groq: " + (data.error?.message || "No reply"));
        } catch (error) { failures.push("Groq: " + (error?.message || "request failed")); }
      } else failures.push("Groq: API key not configured");

      console.error("All AI providers failed:", failures);
      return json({ error: "All three AI services are unavailable right now. Please try again shortly." }, 503, cors);
    } catch (error) {
      return json({ error: "Server error: " + (error?.message || "Unknown error") }, 500, cors);
    }
  },
};

function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const length = Math.max(x.length, y.length);
  for (let i = 0; i < length; i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function toBase64Url(bytes) {
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function signingKey(secret) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function createSession(secret) {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })));
  const key = await signingKey(secret);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return payload + "." + toBase64Url(signature);
}

async function verifySession(token, secret) {
  if (!token || !token.includes(".")) return false;
  try {
    const [payload, signature] = token.split(".");
    const key = await signingKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(signature), new TextEncoder().encode(payload));
    if (!valid) return false;
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    return Number.isFinite(data.exp) && data.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}