export interface LLMProvider {
  enabled: boolean;
  json(instructions: string, data: unknown): Promise<unknown>;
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
      key: env[name + "_API_KEY"] ?? "",
      model: env[name + "_MODEL"] ?? "",
      budget: Number(env[name + "_DAILY_LIMIT"] ?? 20),
      count: 0,
      retry: 0,
    }))
    .filter((b) => b.key && b.model && b.budget > 0);
  let day = "";
  return {
    enabled: backends.length > 0,
    async json(instructions, data) {
      const today = new Date().toISOString().slice(0, 10);
      if (day !== today) {
        day = today;
        for (const b of backends) b.count = 0;
      }
      for (const b of backends) {
        if (b.count >= b.budget || Date.now() < b.retry) continue;
        b.count++;
        const gemini = b.name === "GEMINI",
          input = JSON.stringify(data);
        const url = gemini
          ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(b.model)}:generateContent`
          : "https://api.groq.com/openai/v1/chat/completions";
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (gemini) headers["x-goog-api-key"] = b.key;
        else headers.authorization = "Bearer " + b.key;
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
        try {
          const response = await request(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(4000),
          });
          if (response.status === 429) b.retry = Date.now() + 60000;
          if (!response.ok) continue;
          const result = await response.json();
          return JSON.parse(
            gemini ? result.candidates[0].content.parts[0].text : result.choices[0].message.content,
          );
        } catch {
          console.warn(b.name, "unavailable");
        }
      }
      return null;
    },
  };
}
