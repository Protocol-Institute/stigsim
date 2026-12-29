import { createHash, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import express, { type RequestHandler } from 'express';
export function previewEnabled(env: NodeJS.ProcessEnv): boolean {
  return env.MODEL_ANT_PREVIEW_ENABLED === 'true' && (env.MODEL_ANT_PREVIEW_PASSWORD?.length ?? 0) >= 16;
}
export function previewAuthorized(header: string | undefined, password: string): boolean {
  const expected = createHash('sha256').update(`preview:${password}`).digest();
  const credentials = header?.startsWith('Basic ') ? Buffer.from(header.slice(6), 'base64').toString('utf8') : '';
  const actual = createHash('sha256').update(credentials).digest();
  return timingSafeEqual(actual, expected);
}
export function previewAccess(password: string): RequestHandler {
  return (req, res, next) => {
    if (previewAuthorized(req.get('authorization'), password)) { next(); return; }
    res.set('WWW-Authenticate', 'Basic realm="Stigsim preview", charset="UTF-8"');
    res.set('Cache-Control', 'no-store');
    res.status(401).send('This preview requires the shared access password.');
  };
}

// Only the standalone game files are public here. Dashboard reads require Basic auth.
export function previewPages(dist: string, password: string) {
  const router = express.Router({ caseSensitive: true });
  const game = join(dist, 'super-ant');
  router.get(['/super-ant', '/super-ant/index.html'], (_req, res) => {
    res.sendFile(join(game, 'index.html'));
  });
  router.use('/super-ant/assets', express.static(join(game, 'assets'), {
    index: false, redirect: false, fallthrough: false,
  }));
  router.use(previewAccess(password));
  return router;
}
