// @ts-ignore
import * as serverBundle from '../dist/server.cjs';

const app = (serverBundle as any)?.app || (serverBundle as any)?.default?.app;
const serverInitPromise = (serverBundle as any)?.serverInitPromise;

export default async function handler(req: any, res: any) {
  // CORS & Preflight OPTIONS handler
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-organization-id, X-Organization-ID, x-requested-with');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  
  const pathParam = String(req.query?.path || req.headers?.['x-matched-path'] || req.url || '');
  if (pathParam.includes('google/callback')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    if (serverInitPromise) {
      await serverInitPromise;
    }
  } catch (err) {
    console.error('[SERVERLESS INIT ERROR]', err);
  }

  // Restore request URL from Vercel rewrite parameter if present
  if (req.query && req.query.path && typeof req.query.path === 'string') {
    const queryEntries = Object.entries(req.query).filter(([k]) => k !== 'path');
    if (queryEntries.length > 0) {
      const qs = new URLSearchParams(queryEntries.map(([k, v]) => [k, String(v)])).toString();
      req.url = `${req.query.path}${req.query.path.includes('?') ? '&' : '?'}${qs}`;
    } else {
      req.url = req.query.path;
    }
  } else if (req.headers && req.headers['x-matched-path'] && typeof req.headers['x-matched-path'] === 'string') {
    req.url = req.headers['x-matched-path'];
  }

  const isMalformedJsonError = (err: any): boolean => {
    const msg = String(err?.message || '');
    return (
      err?.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && ((err as any)?.status === 400 || (err as any)?.statusCode === 400 || 'body' in err)) ||
      /invalid json|unexpected token|unexpected end of json/i.test(msg)
    );
  };

  return new Promise((resolve) => {
    res.on('finish', resolve);
    res.on('close', resolve);
    try {
      if (typeof app === 'function') {
        app(req, res, (err: any) => {
          if (err) {
            console.error('[SERVERLESS EXPRESS ERROR]', err);
            if (!res.headersSent) {
              if (isMalformedJsonError(err)) {
                res.status(400).json({ success: false, error: 'Malformed JSON request body.', code: 'INVALID_JSON' });
              } else {
                res.status(500).json({ success: false, error: err?.message || 'Server error', code: 'SERVER_ERROR' });
              }
            }
          }
          resolve(undefined);
        });
      } else {
        console.error('[SERVERLESS ERROR] app is not an executable function:', typeof app);
        if (!res.headersSent) {
          res.status(500).json({ success: false, error: 'Server initialization error', code: 'SERVER_INIT_FAILED' });
        }
        resolve(undefined);
      }
    } catch (unhandledErr: any) {
      console.error('[SERVERLESS UNHANDLED ERROR]', unhandledErr);
      if (!res.headersSent) {
        if (isMalformedJsonError(unhandledErr)) {
          res.status(400).json({ success: false, error: 'Malformed JSON request body.', code: 'INVALID_JSON' });
        } else {
          res.status(500).json({ success: false, error: unhandledErr?.message || 'Server execution failed', code: 'SERVER_ERROR' });
        }
      }
      resolve(undefined);
    }
  });
}
