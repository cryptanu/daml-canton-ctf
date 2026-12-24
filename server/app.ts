import { createHash, timingSafeEqual } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  DAML_JSON_API_URL_DEFAULT,
  ENT_FLAG,
  ENT_FLAG_PROOF,
  MOD_FLAG_ISSUER,
  templateId,
  type BootstrapLevelResponse,
  type FlagPayload,
  type FlagProofPayload,
  type VerifyLevelResponse,
} from '../shared/damlnaut.js';
import { createGuestOidcRouter, GUEST_ID_RE } from './guestOidc.js';
import { AUDIENCE, verifyJwt } from './keys.js';
import { ANSWERS } from './answers.js';
import { LEVELS, LedgerContext, matchesTemplateId, type VerifyOutcome } from './ledgerContext.js';

export const jsonApiUrl = process.env.DAML_JSON_API_URL ?? DAML_JSON_API_URL_DEFAULT;
export const ledger = new LedgerContext(jsonApiUrl);

// Backend surface:
//
//   GET  /api/health                  is the ledger awake, and who is the curator
//   POST /api/levels/{0-4}/bootstrap  seed the curator's contracts for the caller, list them
//   POST /api/levels/{0-4}/verify     turn the caller's proof into a flag
//   /oidc/*                           guest sign-in for the Wallet Gateway (guestOidc.ts)
//   /api/admin/*                      operator only (ADMIN_TOKEN)
//
// The level routes act for the signed-in guest named by the bearer token, never
// for a party named in the request. Players sign their own moves in the wallet.

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim().replace(/\/$/, ''))
    .filter(Boolean);

type Guest = { userId: string; party: string };

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy the client IP arrives via X-Forwarded-For; without this
  // every player shares one rate-limit bucket.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

  // Browsers may call this API only from the game's pages, plus the gateway's
  // pages for sign-in. Unset allows any page, which is for local development.
  const gatewayOrigins = list(process.env.GUEST_OIDC_REDIRECT_ORIGINS);
  const gameOrigins = list(process.env.ALLOWED_ORIGINS);
  if (gameOrigins.length === 0) console.warn('[damlnaut] ALLOWED_ORIGINS is not set: pages on any site may call this API');
  app.use(cors({ origin: gameOrigins.length > 0 ? [...gameOrigins, ...gatewayOrigins] : '*' }));
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      console.log(
        JSON.stringify({
          t: new Date().toISOString(),
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: Date.now() - started,
        }),
      );
    });
    next();
  });

  const slowDown = { error: 'Too many requests. Wait a minute and try again.' };
  // Two limits: a loose one per address, checked before anything else, and a
  // tight one per signed-in guest, so a classroom behind one address can play.
  const addressLimiter = rateLimit({
    windowMs: 60_000,
    limit: Number(process.env.RATE_LIMIT_PER_MIN_PER_ADDRESS ?? 300),
    standardHeaders: true,
    legacyHeaders: false,
    message: slowDown,
  });
  const guestLimiter = rateLimit({
    windowMs: 60_000,
    limit: Number(process.env.RATE_LIMIT_PER_MIN ?? 30),
    keyGenerator: (_req, res) => (res.locals.guest as Guest).userId,
    standardHeaders: true,
    legacyHeaders: false,
    message: slowDown,
  });

  /** Who is calling: the guest their access token names. */
  const requireGuest: express.RequestHandler = async (req, res, next) => {
    try {
      const token = /^Bearer (.+)$/.exec(req.header('authorization') ?? '')?.[1];
      const userId = token ? verifyJwt(token, AUDIENCE)?.sub : undefined;
      if (!userId || !GUEST_ID_RE.test(userId)) {
        res.status(401).json({ error: 'Your sign-in has expired. Sign in again.' });
        return;
      }
      await ledger.waitUntilAwake();
      const party = await ledger.partyOfGuest(userId);
      if (!party) {
        res.status(401).json({ error: 'This guest account no longer exists. Sign in again.' });
        return;
      }
      res.locals.guest = { userId, party } satisfies Guest;
      next();
    } catch (error) {
      respondWithError(res, error);
    }
  };
  app.use('/api/levels', addressLimiter, requireGuest, guestLimiter);

  // Guest sign-in for the Wallet Gateway. Off unless an issuer URL is configured.
  const oidcIssuer = process.env.GUEST_OIDC_ISSUER?.trim();
  if (oidcIssuer) {
    app.use(
      '/oidc',
      createGuestOidcRouter({
        issuer: oidcIssuer,
        clientId: process.env.GUEST_OIDC_CLIENT_ID ?? 'damlnaut-web',
        audience: AUDIENCE,
        redirectOrigins: gatewayOrigins,
        ensureLedgerUser: async (userId) => {
          await ledger.waitUntilAwake();
          await ledger.provisionGuest(userId);
        },
      }),
    );
  }

  const digest = (value: string) => createHash('sha256').update(value).digest();
  const requireAdmin: express.RequestHandler = (req, res, next) => {
    const token = process.env.ADMIN_TOKEN;
    if (!token) {
      res.status(503).json({ error: 'ADMIN_TOKEN not configured; admin endpoints disabled' });
      return;
    }
    if (!timingSafeEqual(digest(req.header('authorization') ?? ''), digest(`Bearer ${token}`))) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };

  // Everything an operator needs to debug a deployment. Not for the public:
  // it names internal addresses and contract ids.
  app.get('/api/admin/status', requireAdmin, async (_req, res) => {
    const state = ledger.getState();
    res.json({
      jsonApiUrl,
      canton: await ledger.probeCanton(),
      issuerReady: state.ready,
      issuer: state.issuer || null,
      flagIssuers: state.flagIssuers,
      bootError: state.bootError,
    });
  });

  app.get('/api/admin/packages', requireAdmin, async (_req, res) => {
    try {
      res.json({
        local: await ledger.listLocalDars(),
        packageIds: await ledger.client.listPackageIds(),
        playerPackageIds: ledger.playerClient ? await ledger.playerClient.listPackageIds() : undefined,
      });
    } catch (error) {
      respondWithError(res, error);
    }
  });

  app.post('/api/admin/packages', requireAdmin, async (_req, res) => {
    try {
      const uploaded = await ledger.uploadLocalDars(true);
      res.json({ uploaded });
    } catch (error) {
      respondWithError(res, error);
    }
  });

  app.get('/api/health', async (_req, res) => {
    const state = ledger.getState();
    const awake = await ledger.isAwake();
    res.json({
      ok: true,
      // The page waits for this before it offers sign-in.
      awake: awake && state.ready,
      issuerReady: state.ready,
      issuer: state.issuer || null,
    });
  });

  for (const level of LEVELS) {
    app.post(`/api/levels/${level}/bootstrap`, async (_req, res) => {
      try {
        const { party } = res.locals.guest as Guest;
        const events = await ledger.bootstrapLevel(level, party);
        const response: BootstrapLevelResponse = {
          contracts: events.map((event) => ({
            contractId: event.contractId,
            templateId: event.templateId,
            payload: event.createArgument,
          })),
        };
        res.json(response);
      } catch (error) {
        respondWithError(res, error);
      }
    });

    app.post(`/api/levels/${level}/verify`, async (_req, res) => {
      try {
        const { party } = res.locals.guest as Guest;
        res.json(verifyResponse(await ledger.verifyLevel(level, party)));
      } catch (error) {
        respondWithError(res, error);
      }
    });
  }

  return app;
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/**
 * Log the full error; tell the client only what it can act on. Canton's
 * messages name parties, contracts and internal addresses.
 */
function respondWithError(res: express.Response, error: unknown) {
  const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
  console.error('[damlnaut]', message);
  if (!message.startsWith('JSON Ledger API')) {
    res.status(500).json({ error: message });
    return;
  }
  const code = /"code":"([A-Z_]+)"/.exec(message)?.[1];
  const rejected = /-> 4\d\d/.test(message);
  res.status(rejected ? 400 : 502).json({
    error: `The ledger ${rejected ? 'refused' : 'could not complete'} this request${code ? ` (${code})` : ''}.`,
  });
}

function verifyResponse(outcome: VerifyOutcome): VerifyLevelResponse {
  const proofTid = templateId(MOD_FLAG_ISSUER, ENT_FLAG_PROOF);
  const flagTid = templateId(MOD_FLAG_ISSUER, ENT_FLAG);
  return {
    verified: !!outcome.flag,
    message: outcome.message,
    report: outcome.flag ? (ANSWERS[outcome.flag.createArgument.level as string]?.report ?? null) : null,
    proof:
      outcome.proof && matchesTemplateId(outcome.proof.templateId, proofTid)
        ? {
            contractId: outcome.proof.contractId,
            templateId: outcome.proof.templateId,
            payload: outcome.proof.createArgument as unknown as FlagProofPayload,
          }
        : null,
    flag:
      outcome.flag && matchesTemplateId(outcome.flag.templateId, flagTid)
        ? {
            contractId: outcome.flag.contractId,
            templateId: outcome.flag.templateId,
            payload: outcome.flag.createArgument as unknown as FlagPayload,
          }
        : null,
  };
}
