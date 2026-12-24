// The one signing key of the deployment.
//
// Canton trusts this key to say who is calling it (it reads the public half
// from /oidc/jwks). The backend uses it to sign guests in, to sign its own
// calls to Canton, and to check that a request to the game API comes from a
// signed-in guest. Whoever holds the private key can act as anyone, so it
// lives only in GUEST_OIDC_PRIVATE_KEY (base64 of a PKCS#8 PEM RSA key).
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';

export type Claims = Record<string, unknown> & { sub?: string; aud?: string | string[]; exp?: number };

const b64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');

function load(): { privateKey: KeyObject; generated: boolean } {
  const configured = process.env.GUEST_OIDC_PRIVATE_KEY?.trim();
  if (configured) {
    return { privateKey: createPrivateKey(Buffer.from(configured, 'base64').toString('utf8')), generated: false };
  }
  return { privateKey: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey, generated: true };
}

const { privateKey, generated } = load();
if (generated) {
  console.warn('[keys] GUEST_OIDC_PRIVATE_KEY is not set: using a key made for this process only. Guests lose their accounts when the backend restarts.');
}
const publicKey = createPublicKey(privateKey);
const jwk = publicKey.export({ format: 'jwk' }) as { kty: string; n: string; e: string };
const kid = b64url(createHash('sha256').update(`${jwk.n}.${jwk.e}`).digest()).slice(0, 16);

/** Audience of every token this deployment issues; Canton accepts only this one. */
export const AUDIENCE = process.env.GUEST_OIDC_AUDIENCE ?? 'damlnaut';

export const publicJwks = { keys: [{ kty: jwk.kty, n: jwk.n, e: jwk.e, kid, alg: 'RS256', use: 'sig' }] };

/** A secret that changes with the key, for values that must not outlive it. */
export function deriveSecret(label: string): Buffer {
  return createHash('sha256')
    .update(label)
    .update(privateKey.export({ format: 'pem', type: 'pkcs8' }) as string)
    .digest();
}

export function signJwt(claims: Claims): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payload = b64url(JSON.stringify(claims));
  return `${header}.${payload}.${b64url(sign('sha256', Buffer.from(`${header}.${payload}`), privateKey))}`;
}

/** The claims of a token we signed for `audience` that has not expired, else null. */
export function verifyJwt(token: string, audience: string): Claims | null {
  try {
    const [header, payload, signature, extra] = token.split('.');
    if (!header || !payload || !signature || extra !== undefined) return null;
    const { alg } = JSON.parse(Buffer.from(header, 'base64url').toString()) as { alg?: string };
    if (alg !== 'RS256') return null;
    if (!verify('sha256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url'))) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Claims;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return audiences.includes(audience) ? claims : null;
  } catch {
    return null;
  }
}

/** A short-lived token for one of the deployment's own ledger users. */
export function serviceToken(userId: string, ttlSeconds = 120): string {
  const now = Math.floor(Date.now() / 1000);
  return signJwt({ sub: userId, aud: AUDIENCE, scope: 'daml_ledger_api', iat: now, exp: now + ttlSeconds });
}
