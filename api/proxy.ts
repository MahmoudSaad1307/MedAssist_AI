import type { IncomingMessage } from 'node:http';

export const config = {
  api: {
    bodyParser: false,
  },
};

interface VercelRequest extends IncomingMessage {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  setHeader: (name: string, value: string | string[]) => void;
  send: (body: unknown) => void;
  end: () => void;
  json: (body: unknown) => void;
}

const UPSTREAM_TIMEOUT_MS = 50_000;

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const gatewayUrl = (process.env.GATEWAY_API_URL || '').replace(/\/+$/, '');

  if (!gatewayUrl) {
    return res.status(500).json({ error: 'GATEWAY_API_URL is not configured', code: 'CONFIG_ERROR' });
  }

  const parsed = new URL(req.url || '/', 'http://localhost');
  const rawPath = parsed.searchParams.get('__path') ?? req.query?.__path;
  parsed.searchParams.delete('__path');

  const pathPart = Array.isArray(rawPath) ? rawPath.join('/') : rawPath || '';
  const apiPath = pathPart ? `/api/${pathPart.replace(/^\/+/, '')}` : parsed.pathname;
  const search = parsed.searchParams.toString();
  const targetUrl = `${gatewayUrl}${apiPath}${search ? `?${search}` : ''}`;

  const forwardHeaders: Record<string, string> = {};
  for (const headerName of ['content-type', 'authorization', 'cookie', 'x-csrf-token', 'x-medassist-sandbox']) {
    const value = req.headers[headerName];
    if (typeof value === 'string' && value) {
      forwardHeaders[headerName] = value;
    }
  }

  const method = (req.method || 'GET').toUpperCase();
  let body: BodyInit | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const raw = await readRawBody(req);
    if (raw.length > 0) {
      body = new Uint8Array(raw);
    }
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const upstreamContentType = upstream.headers.get('content-type');
    if (upstreamContentType) {
      res.setHeader('Content-Type', upstreamContentType);
    }
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) {
      res.setHeader('Content-Disposition', disposition);
    }

    const headersWithSetCookie = upstream.headers as Headers & { getSetCookie?: () => string[] };
    const setCookies =
      typeof headersWithSetCookie.getSetCookie === 'function'
        ? headersWithSetCookie.getSetCookie()
        : upstream.headers.get('set-cookie')
          ? [upstream.headers.get('set-cookie') as string]
          : [];
    if (setCookies.length > 0) {
      res.setHeader('Set-Cookie', setCookies);
    }

    if (upstream.status === 204 || upstream.status === 304) {
      return res.status(upstream.status).end();
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    return res.status(upstream.status).send(buffer);
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      return res.status(504).json({
        error: `Upstream gateway timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s`,
        code: 'TIMEOUT',
      });
    }
    const message = err instanceof Error ? err.message : 'Upstream gateway request failed';
    return res.status(502).json({ error: message, code: 'BAD_GATEWAY' });
  }
}
