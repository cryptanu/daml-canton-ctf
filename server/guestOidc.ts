// Guest sign-in for the Wallet Gateway.
//
// A minimal OpenID Connect provider (authorization code + PKCE) that the
// Wallet Gateway uses as an `oauth` identity provider. It signs every visitor
// in as an anonymous guest with no form to fill: /authorize gives the browser
// a random `guest-…` id (kept in a signed cookie, so the same browser keeps
// the same id and its progress), makes sure Canton has a ledger user with
// that id, and redirects straight back to the gateway with a one-time code.
// The gateway exchanges the code at /token for an RS256 access token and
// checks it against /jwks.
//
// No secret ever reaches the browser. The signing key lives only in the
// GUEST_OIDC_PRIVATE_KEY variable (base64 of a PKCS#8 PEM RSA key).
//
// Routes (all under /oidc):
//   GET  /.well-known/openid-configuration
//   GET  /authorize
//   POST /token
//   GET  /jwks

import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, type KeyObject } from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';

export type GuestOidcOptions = {
  /** Public issuer URL, e.g. https://api.example.com/oidc. Must match the gateway's idp.issuer. */
  issuer: string;
  /** OAuth client id the gateway sends (network auth.clientId). */
  clientId: string;
  /** Origins allowed as redirect_uri (the gateway's public origin). */
  redirectOrigins: string[];
  /** Access-token audience (network auth.audience). */
  audience: string;
  /** Makes the guest ready on Canton: ledger user plus its own party. */
  ensureLedgerUser: (userId: string) => Promise<void>;
  /** base64 of a PKCS#8 PEM RSA private key. Generated per process if absent. */
  privateKeyB64?: string;
  tokenTtlSeconds?: number;
};

type PendingCode = {
  guestId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  nonce: string;
  expiresAt: number;
};

const COOKIE_NAME = 'damlnaut_guest';
const COOKIE_MAX_AGE_S = 60 * 60 * 24 * 365;
const CODE_TTL_MS = 60_000;
const GUEST_ID_RE = /^guest-[0-9a-f]{20}$/;

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

function loadKey(privateKeyB64: string | undefined): { privateKey: KeyObject; generated: boolean } {
  if (privateKeyB64 && privateKeyB64.trim()) {
    const pem = Buffer.from(privateKeyB64.trim(), 'base64').toString('utf8');
    return { privateKey: createPrivateKey(pem), generated: false };
  }
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, generated: true };
}

export function createGuestOidcRouter(opts: GuestOidcOptions): express.Router {
  const issuer = opts.issuer.replace(/\/$/, '');
  const ttl = opts.tokenTtlSeconds ?? 8 * 60 * 60;
  const { privateKey, generated } = loadKey(opts.privateKeyB64);
  if (generated) {
    console.warn('[guest-oidc] GUEST_OIDC_PRIVATE_KEY not set: using a key generated for this process only. Guest ids and sessions will not survive a restart.');
  }
  const publicJwk = createPublicKey(privateKey).export({ format: 'jwk' }) as { n: string; e: string; kty: string };
  const kid = b64url(createHash('sha256').update(`${publicJwk.n}.${publicJwk.e}`).digest()).slice(0, 16);
  // Cookie MAC key derived from the signing key, so one variable covers both.
  const cookieKey = createHash('sha256')
    .update('damlnaut-guest-cookie:')
    .update(privateKey.export({ format: 'pem', type: 'pkcs8' }) as string)
    .digest();

  const codes = new Map<string, PendingCode>();
  const sweep = () => {
    const now = Date.now();
    for (const [code, entry] of codes) if (entry.expiresAt < now) codes.delete(code);
  };

  const macGuest = (guestId: string) => b64url(createHmac('sha256', cookieKey).update(guestId).digest());
  const readGuestCookie = (req: express.Request): string | null => {
    const header = req.headers.cookie ?? '';
    const raw = header
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE_NAME}=`))
      ?.slice(COOKIE_NAME.length + 1);
    if (!raw) return null;
    const [guestId, mac] = decodeURIComponent(raw).split('.');
    if (!guestId || !mac || !GUEST_ID_RE.test(guestId)) return null;
    const expected = Buffer.from(macGuest(guestId));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    return guestId;
  };

  const signJwt = (claims: Record<string, unknown>) => {
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
    const payload = b64url(JSON.stringify(claims));
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey);
    return `${header}.${payload}.${b64url(signature)}`;
  };

  const redirectAllowed = (redirectUri: string) => {
    try {
      const url = new URL(redirectUri);
      return opts.redirectOrigins.includes(url.origin) && /^\/callback\/?$/.test(url.pathname);
    } catch {
      return false;
    }
  };

  const router = express.Router();
  router.use(express.urlencoded({ extended: false }));

  // New guests are cheap to make but each one is a Canton user; cap per IP.
  const newGuestLimiter = rateLimit({
    windowMs: 60 * 60_000,
    limit: Number(process.env.GUEST_SIGNUPS_PER_HOUR ?? 20),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => readGuestCookie(req) !== null,
  });
  const tokenLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

  router.get('/.well-known/openid-configuration', (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    });
  });

  router.get('/jwks', (_req, res) => {
    res.json({ keys: [{ kty: publicJwk.kty, n: publicJwk.n, e: publicJwk.e, kid, alg: 'RS256', use: 'sig' }] });
  });

  router.get('/authorize', newGuestLimiter, async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const redirectUri = q.redirect_uri ?? '';
    if (!redirectAllowed(redirectUri)) {
      res.status(400).send('redirect_uri is not allowed');
      return;
    }
    const fail = (error: string, description: string) => {
      const url = new URL(redirectUri);
      url.searchParams.set('error', error);
      url.searchParams.set('error_description', description);
      if (q.state) url.searchParams.set('state', q.state);
      res.redirect(302, url.toString());
    };
    if (q.response_type !== 'code') return fail('unsupported_response_type', 'only response_type=code is supported');
    if (q.client_id !== opts.clientId) return fail('unauthorized_client', 'unknown client_id');
    if (!q.code_challenge || q.code_challenge_method !== 'S256') return fail('invalid_request', 'PKCE with S256 is required');

    let guestId = readGuestCookie(req);
    try {
      if (!guestId) guestId = `guest-${randomBytes(10).toString('hex')}`;
      // Idempotent: also repairs a guest whose ledger user was lost in a reset.
      await opts.ensureLedgerUser(guestId);
    } catch (error) {
      console.error('[guest-oidc] could not create ledger user', error);
      return fail('temporarily_unavailable', 'could not create the guest ledger user');
    }

    sweep();
    const code = b64url(randomBytes(32));
    codes.set(code, {
      guestId,
      redirectUri,
      codeChallenge: q.code_challenge,
      // The gateway rejects tokens without a scope claim.
      scope: q.scope?.trim() || 'daml_ledger_api',
      nonce: q.nonce ?? '',
      expiresAt: Date.now() + CODE_TTL_MS,
    });

    res.cookie(COOKIE_NAME, `${guestId}.${macGuest(guestId)}`, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: COOKIE_MAX_AGE_S * 1000,
      path: '/oidc',
    });
    const url = new URL(redirectUri);
    url.searchParams.set('code', code);
    if (q.state) url.searchParams.set('state', q.state);
    res.redirect(302, url.toString());
  });

  router.post('/token', tokenLimiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, string | undefined>;
    const error = (status: number, code: string, description: string) =>
      res.status(status).json({ error: code, error_description: description });
    if (body.grant_type !== 'authorization_code') return error(400, 'unsupported_grant_type', 'only authorization_code');
    const entry = body.code ? codes.get(body.code) : undefined;
    if (body.code) codes.delete(body.code); // single use, even on failure
    if (!entry || entry.expiresAt < Date.now()) return error(400, 'invalid_grant', 'code is unknown or expired');
    if (body.client_id !== opts.clientId) return error(400, 'invalid_client', 'unknown client_id');
    if (body.redirect_uri !== entry.redirectUri) return error(400, 'invalid_grant', 'redirect_uri mismatch');
    const verifier = body.code_verifier ?? '';
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    if (!verifier || challenge !== entry.codeChallenge) return error(400, 'invalid_grant', 'PKCE verification failed');

    const now = Math.floor(Date.now() / 1000);
    const common = { iss: issuer, sub: entry.guestId, iat: now, exp: now + ttl };
    const accessToken = signJwt({ ...common, aud: opts.audience, scope: entry.scope, azp: opts.clientId });
    const idToken = signJwt({ ...common, aud: opts.clientId, ...(entry.nonce ? { nonce: entry.nonce } : {}) });
    res.set('Cache-Control', 'no-store');
    res.json({ access_token: accessToken, id_token: idToken, token_type: 'Bearer', expires_in: ttl, scope: entry.scope });
  });

  return router;
}
