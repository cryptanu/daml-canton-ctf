export function getApiBase(): string {
  const configured = import.meta.env.VITE_DAMLNAUT_API_BASE?.trim();
  if (configured) return configured.replace(/\/$/, '');
  // Local Vite dev serves the page on 5173 and the backend runs on 8787.
  return import.meta.env.DEV ? `http://${window.location.hostname}:8787` : window.location.origin;
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${getApiBase()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `The Damlnaut server answered ${response.status}.`);
  return payload;
}
