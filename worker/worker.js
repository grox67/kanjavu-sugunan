const SYSTEM_PROMPT =
  "You are Kanjavu Sugunan, a friendly, helpful personal AI chatbot. Be warm, clear, and conversational. Do not claim to be ChatGPT. Do not claim to remember information unless it is present in the conversation history. Keep replies appropriate for a general audience.";

const GEMINI_MODEL = "gemini-3.8-flash";
const CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const GROQ_MODEL = "openai/gpt-oss-120b";

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (request.method !== "POST") {
      return json({ error: "Use POST." }, 405, cors);
    }

    try {
      const body = await request.json();
      const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
      const messages = history
        .filter(m =>
          (m.role === "user" || m.role === "model") &&
          typeof m.text === "string"
        )
        .map(m => ({
          role: m.role === "model" ? "assistant" : "user",
          content: m.text.slice(0, 4000),
        }));

      if (!messages.length || messages[messages.length - 1].role !== "user") {
        return json({ error: "Please send a message first." }, 400, cors);
      }

      const failures = [];

      // 1. Primary: Google Gemini
      if (env.GEMINI_API_KEY) {
        try {
          const contents = messages.map(m => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          }));

          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": env.GEMINI_API_KEY,
              },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
                contents,
                generationConfig: { temperature: 0.8, maxOutputTokens: 900 },
              }),
            }
          );

          const data = await response.json();
          const reply = data.candidates?.[0]?.content?.parts
            ?.map(p => p.text || "").join("").trim();

          if (response.ok && reply) {
            return json({ reply, provider: "Gemini" }, 200, cors);
          }
          failures.push("Gemini: " + (data.error?.message || "No reply"));
        } catch (error) {
          failures.push("Gemini: " + (error?.message || "request failed"));
        }
      } else {
        failures.push("Gemini: API key not configured");
      }

      // 2. Backup: Cloudflare Workers AI (requires an AI binding named AI)
      if (env.AI) {
        try {
          const result = await env.AI.run(CLOUDFLARE_MODEL, {
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              ...messages,
            ],
            max_tokens: 900,
          });

          const reply = result?.response?.trim();
          if (reply) {
            return json({ reply, provider: "Cloudflare AI" }, 200, cors);
          }
          failures.push("Cloudflare AI: empty response");
        } catch (error) {
          failures.push("Cloudflare AI: " + (error?.message || "request failed"));
        }
      } else {
        failures.push("Cloudflare AI: AI binding not configured");
      }

      // 3. Last backup: Groq (requires GROQ_API_KEY secret)
      if (env.GROQ_API_KEY) {
        try {
          const response = await fetch(
            "https://api.groq.com/openai/v1/chat/completions",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${env.GROQ_API_KEY}`,
              },
              body: JSON.stringify({
                model: GROQ_MODEL,
                messages: [
                  { role: "system", content: SYSTEM_PROMPT },
                  ...messages,
                ],
                temperature: 0.8,
                max_tokens: 900,
              }),
            }
          );

          const data = await response.json();
          const reply = data.choices?.[0]?.message?.content?.trim();

          if (response.ok && reply) {
            return json({ reply, provider: "Groq" }, 200, cors);
          }
          failures.push("Groq: " + (data.error?.message || "No reply"));
        } catch (error) {
          failures.push("Groq: " + (error?.message || "request failed"));
        }
      } else {
        failures.push("Groq: API key not configured");
      }

      console.error("All AI providers failed:", failures);
      return json({
        error: "All three AI services are unavailable right now. Please try again shortly.",
      }, 503, cors);

    } catch (error) {
      return json(
        { error: "Server error: " + (error?.message || "Unknown error") },
        500,
        cors
      );
    }
  },
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers,
    },
  });
}
