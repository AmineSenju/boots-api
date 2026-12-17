'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { buildSessionMetadata } = require('@strapi/utils');
const { ApplicationError, ForbiddenError, ValidationError } = require('@strapi/utils').errors;

const USER = 'plugin::users-permissions.user';
const STATE_COOKIE = 'boots_google_state';
const STATE_TTL = 600;
const EXCHANGE_TTL = 60;
const MAX_PENDING = 1000;
const randomToken = () => randomBytes(32).toString('base64url');

function remember(entries, value, ttl) {
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (entry.expires <= now) entries.delete(key);
  }
  if (entries.size >= MAX_PENDING) throw new ApplicationError('Connexion Google temporairement indisponible.');
  const key = randomToken();
  entries.set(key, { ...value, expires: now + ttl * 1000 });
  return key;
}

function consume(entries, key) {
  const entry = entries.get(key);
  entries.delete(key);
  return entry?.expires > Date.now() ? entry : undefined;
}

function allowedRedirects(urls) {
  return urls.filter((value) => {
    try {
      const url = new URL(value);
      return !url.username && !url.password && !url.search && !url.hash &&
        (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost'));
    } catch {
      return false;
    }
  });
}

function redirect(ctx, target, key, value) {
  const url = new URL(target);
  url.searchParams.set(key, value);
  ctx.redirect(url.href);
}

function setStateCookie(ctx, value, maxAge) {
  // Serve terminates HTTPS before forwarding the request to Strapi.
  ctx.append('Set-Cookie', `${STATE_COOKIE}=${value}; Path=/api/connect/google; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`);
}

async function fetchProfile(config, code, verifier) {
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.callbackUrl,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!tokenResponse.ok) throw new Error('Google token exchange failed');
  const { access_token: accessToken } = await tokenResponse.json();
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('Missing Google token');

  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Google profile request failed');
  const { sub, email, email_verified: verified, hd } = await response.json();
  if (typeof sub !== 'string' || !sub || sub.length > 255 ||
      typeof email !== 'string' || email.length > 255 ||
      !/^[^\s@]+@[^\s@]+$/.test(email) || verified !== true) {
    throw new Error('Unverified Google identity');
  }
  const normalizedEmail = email.toLowerCase();
  return {
    subject: sub,
    email: normalizedEmail,
    authoritativeEmail: normalizedEmail.endsWith('@gmail.com') || (typeof hd === 'string' && hd.length > 0),
  };
}

async function findOrCreateUser(strapi, profile) {
  const users = strapi.db.query(USER);
  const { subject, email, authoritativeEmail } = profile;
  const linked = await users.findOne({ where: { googleSubject: subject } });
  if (linked) return linked;

  const existing = await users.findOne({ where: { email: { $eqi: email } } });
  if (existing) {
    if (existing.blocked) throw new ForbiddenError('Ce compte est bloqué.');
    if (!authoritativeEmail || existing.provider !== 'local' || !existing.confirmed || existing.googleSubject) {
      throw new ValidationError('Impossible de rattacher ce compte à Google.');
    }
    await users.updateMany({
      where: { id: existing.id, googleSubject: { $null: true }, confirmed: true, blocked: false },
      data: { googleSubject: subject },
    });
    const updated = await users.findOne({ where: { id: existing.id, googleSubject: subject } });
    if (!updated) throw new ValidationError('Impossible de rattacher ce compte à Google.');
    return updated;
  }

  const role = await strapi.db.query('plugin::users-permissions.role').findOne({
    where: { type: 'authenticated' },
  });
  if (!role) throw new ApplicationError('Le rôle Authenticated est introuvable.');

  const base = email.split('@')[0].slice(0, 240).padEnd(3, '_');
  for (let suffix = 1; ; suffix += 1) {
    const username = suffix === 1 ? base : `${base}-${suffix}`;
    if (await users.findOne({ where: { username: { $eqi: username } }, select: ['id'] })) continue;
    try {
      return await strapi.plugin('users-permissions').service('user').add({
        username, email, provider: 'google', googleSubject: subject, confirmed: true, role: role.id,
      });
    } catch (error) {
      const concurrentUser = await users.findOne({ where: { googleSubject: subject } });
      if (concurrentUser) return concurrentUser;
      if (await users.findOne({ where: { email: { $eqi: email } }, select: ['id'] })) {
        throw new ValidationError('Impossible de créer le compte Google. Réessaie la connexion.');
      }
      if (!(await users.findOne({ where: { username: { $eqi: username } }, select: ['id'] }))) throw error;
    }
  }
}

module.exports = (strapi) => {
  // Boots runs one Strapi process. Restarting it expires pending login attempts.
  const pending = new Map();
  const exchanges = new Map();

  function configuration() {
    const { clientId, clientSecret, redirectUrls } = strapi.config.get('plugin::users-permissions.bootsGoogle');
    const redirects = allowedRedirects(redirectUrls);
    const publicUrl = strapi.config.get('server.url');
    if (!clientId || !clientSecret || !redirects.length || !publicUrl?.startsWith('https://')) return null;
    return {
      clientId, clientSecret, redirects,
      callbackUrl: `${publicUrl.replace(/\/$/, '')}/api/connect/google/callback`,
    };
  }

  return {
    async start(ctx) {
      ctx.set('Cache-Control', 'no-store');
      const config = configuration();
      if (!config) throw new ApplicationError('This provider is disabled');
      const target = config.redirects.includes(ctx.query.redirect) ? ctx.query.redirect : config.redirects[0];
      const verifier = randomToken();
      const state = remember(pending, { target, verifier }, STATE_TTL);
      setStateCookie(ctx, state, STATE_TTL);
      const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authorization.search = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: config.callbackUrl,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      ctx.redirect(authorization.href);
    },

    async complete(ctx) {
      ctx.set('Cache-Control', 'no-store');
      ctx.set('Referrer-Policy', 'no-referrer');
      const config = configuration();
      if (!config) throw new ApplicationError('This provider is disabled');
      const { state, code, error } = ctx.query;
      const attempt = typeof state === 'string' && state === ctx.cookies.get(STATE_COOKIE, { signed: false })
        ? consume(pending, state) : undefined;
      if (!attempt) return redirect(ctx, config.redirects[0], 'error', 'invalid_state');
      setStateCookie(ctx, '', 0);
      if (error || typeof code !== 'string' || !code) {
        return redirect(ctx, attempt.target, 'error', error === 'access_denied' ? 'access_denied' : 'google_failed');
      }
      try {
        const profile = await fetchProfile(config, code, attempt.verifier);
        const exchangeCode = remember(exchanges, profile, EXCHANGE_TTL);
        return redirect(ctx, attempt.target, 'access_token', exchangeCode);
      } catch {
        return redirect(ctx, attempt.target, 'error', 'google_failed');
      }
    },

    async exchange(ctx) {
      ctx.set('Cache-Control', 'no-store');
      ctx.set('Referrer-Policy', 'no-referrer');
      if (!configuration()) throw new ApplicationError('This provider is disabled');
      const token = ctx.query.access_token;
      const profile = typeof token === 'string' ? consume(exchanges, token) : undefined;
      if (!profile) throw new ValidationError('Code de connexion Google absent, invalide ou expiré.');
      const user = await findOrCreateUser(strapi, profile);
      if (user.blocked) throw new ForbiddenError('Ce compte est bloqué.');
      const sessions = strapi.sessionManager('users-permissions');
      const refresh = await sessions.generateRefreshToken(String(user.id), undefined, {
        type: 'refresh',
        metadata: buildSessionMetadata({ userAgent: ctx.request.headers['user-agent'] }),
      });
      const access = await sessions.generateAccessToken(refresh.token);
      if ('error' in access) throw new ApplicationError('Impossible de créer la session.');
      const { id, documentId, username, email } = user;
      ctx.send({ jwt: access.token, refreshToken: refresh.token, user: { id, documentId, username, email } });
    },

    async checkLocalAccount(ctx) {
      const { identifier } = ctx.request.body || {};
      if (typeof identifier !== 'string' || !identifier) return;
      const googleUser = await strapi.db.query(USER).findOne({
        where: {
          provider: 'google',
          $or: [{ email: identifier.toLowerCase() }, { username: identifier }],
        },
        select: ['id'],
      });
      if (googleUser) throw new ValidationError('Ce compte utilise la connexion Google.');
    },
  };
};
