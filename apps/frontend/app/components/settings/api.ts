export const API = process.env.NEXT_PUBLIC_API_URL || "/api";

/** Settings request; throws an Error with the server's own message. */
export async function callApi<T = any>(url: string, method = "GET", body?: unknown): Promise<T> {
  const token = localStorage.getItem("token") || "";
  const r = await fetch(`${API}${url}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error([d?.message].flat().filter(Boolean).join("، ") || "ارتباط با سرور برقرار نشد");
  return d as T;
}
export const fa = (n: number) => n.toLocaleString("fa-IR");
