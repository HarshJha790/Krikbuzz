import type { Session } from "shared";
export async function api<T>(path: string, body?: object, session?: Session | null): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
  });
  if (session && response.status === 401)
    window.dispatchEvent(new CustomEvent("krikbuzz-expired", { detail: session.token }));
  const json = await response.json();
  if (!response.ok) throw Error(json.error ?? "Please try again");
  return json;
}
export const demo = "matches/demo/";
