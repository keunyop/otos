export async function action(name: string, data: object = {}) {
  const response = await fetch("/api/action/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      result.error || "The connection was interrupted. Please try again.",
    );
  return result;
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
