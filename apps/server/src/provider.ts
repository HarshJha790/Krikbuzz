const deadlines = {
  interactive: 4000,
  ask: 8000,
  moderation: 8000,
  summary: 15000,
  commentary: 30000,
};

export interface LLMProvider {
  enabled: boolean;
  json(instructions: string, data: unknown, task?: keyof typeof deadlines): Promise<unknown>;
}
type Backend = {
  name: string;
  key: string;
  model: string;
  budget: number;
  count: number;
  retry: number;
};
export function provider(env: NodeJS.ProcessEnv = process.env, request = fetch): LLMProvider {
  const backends: Backend[] = ["GEMINI", "GROQ"]
    .map((name) => ({
      name,
      key: env[`${name}_API_KEY`] ?? "",
      model: env[`${name}_MODEL`] ?? "",
      budget: Number(env[`${name}_DAILY_LIMIT`] ?? 20),
      count: 0,
      retry: 0,
    }))
    .filter((b) => b.key && b.model && b.budget > 0);
  let day = "";
  function available(b: Backend) {
    return b.count < b.budget && Date.now() >= b.retry;
  }
  function refreshBudget() {
    const today = new Date().toISOString().slice(0, 10);
    if (day === today) return;
    day = today;
    for (const b of backends) b.count = 0;
  }
  return {
    get enabled() {
      refreshBudget();
      return backends.some(available);
    },
    async json(instructions, data, task = "interactive") {
      const timeoutMs = deadlines[task];
      refreshBudget();
      for (const b of backends) {
        if (!available(b)) continue;
        b.count++;
        const gemini = b.name === "GEMINI",
          input = JSON.stringify(data);
        const url = gemini
          ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(b.model)}:generateContent`
          : "https://api.groq.com/openai/v1/chat/completions";
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (gemini) headers["x-goog-api-key"] = b.key;
        else headers.authorization = `Bearer ${b.key}`;
        const body = gemini
          ? {
              system_instruction: { parts: [{ text: instructions }] },
              contents: [{ parts: [{ text: input }] }],
              generationConfig: { responseMimeType: "application/json" },
            }
          : {
              model: b.model,
              messages: [
                { role: "system", content: instructions },
                { role: "user", content: input },
              ],
              response_format: { type: "json_object" },
            };
        const signal = AbortSignal.timeout(timeoutMs);
        const label = `${b.name} ${task}`;
        try {
          const response = await request(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal,
          });
          if (!response.ok) {
            // Avoid repeating a rejected setup request for every remaining batch.
            if (
              response.status === 429 ||
              (task === "commentary" && [400, 401, 403, 404].includes(response.status))
            ) {
              b.retry = Date.now() + 60000;
            }
            console.warn(`${label} HTTP ${response.status}`);
            continue;
          }
          const result = await response.json();
          const parts = result?.candidates?.[0]?.content?.parts;
          const text = gemini
            ? Array.isArray(parts) &&
              parts
                .filter((part) => !part?.thought && typeof part?.text === "string")
                .map((part) => part.text)
                .join("")
            : result?.choices?.[0]?.message?.content;
          if (typeof text !== "string" || !text.trim()) {
            console.warn(`${label} returned no text`);
            continue;
          }
          return JSON.parse(text);
        } catch (error) {
          // Exception messages and provider payloads may include private input.
          const reason = signal.aborted
            ? `timed out after ${timeoutMs / 1000}s`
            : error instanceof SyntaxError
              ? "returned invalid JSON"
              : "network request failed";
          console.warn(`${label} ${reason}`);
        }
      }
      return null;
    },
  };
}
