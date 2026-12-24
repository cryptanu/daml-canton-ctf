export function getApiBase(): string {
  const configured = import.meta.env.VITE_DAMLNAUT_API_BASE?.trim();
  if (configured) return configured.replace(/\/$/, '');
  // Local Vite dev serves the page on 5173 and the backend runs on 8787.
  return import.meta.env.DEV ? `http://${window.location.hostname}:8787` : window.location.origin;
}

/** The backend no longer accepts the sign-in this request was made with. */
export class SignedOutError extends Error {}

/** Call the game API as the signed-in guest. */
export async function postJson<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(`${getApiBase()}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (response.status === 401) throw new SignedOutError(payload.error ?? 'Your sign-in has expired. Sign in again.');
  if (!response.ok) throw new Error(payload.error ?? `The Damlnaut server answered ${response.status}.`);
  return payload;
}
