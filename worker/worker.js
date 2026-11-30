const SYSTEM_PROMPT = "You are Kanjavu Sugunan, a friendly, helpful personal AI chatbot. Be warm, clear, and conversational. Do not claim to be ChatGPT. Do not claim to remember information unless it is present in the conversation history. Keep replies appropriate for a general audience.";

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return json({ error: "Use POST." }, 405, cors);
    if (!env.GEMINI_API_KEY) return json({ error: "Server is missing GEMINI_API_KEY." }, 500, cors);
    try {
      const body = await request.json();
      const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
      const contents = history
        .filter(m => (m.role === "user" || m.role === "model") && typeof m.text === "string")
        .map(m => ({ role: m.role, parts: [{ text: m.text.slice(0, 4000) }] }));
      const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          generationConfig: { temperature: 0.8, maxOutputTokens: 900 }
        })
      });
      const result = await upstream.json();
      if (!upstream.ok) return json({ error: result.error?.message || "Gemini request failed." }, upstream.status, cors);
      const reply = result.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
      return json({ reply: reply || "I couldn't create a reply. Please try again." }, 200, cors);
    } catch (error) {
      return json({ error: "Server error: " + (error?.message || "Unknown error") }, 500, cors);
    }
  }
};
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}