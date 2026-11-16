interface VercelRequest {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelResponse {
  status: (code: number) => VercelResponse;
  setHeader: (name: string, value: string) => void;
  send: (body: unknown) => void;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const gatewayUrl = (process.env.GATEWAY_API_URL || '').replace(/\/+$/, '');
  const apiKey = process.env.MEDASSIST_WEBHOOK_KEY || '';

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
  const contentType = req.headers['content-type'];
  if (typeof contentType === 'string') forwardHeaders['Content-Type'] = contentType;

  const authorization = req.headers['authorization'];
  if (typeof authorization === 'string') forwardHeaders['Authorization'] = authorization;

  if (apiKey) {
    forwardHeaders['X-MedAssist-Key'] = apiKey;
  }

  const method = (req.method || 'GET').toUpperCase();
  let body: BodyInit | undefined;
  if (method !== 'GET' && method !== 'HEAD' && req.body !== undefined) {
    body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  }

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body,
    });

    const upstreamContentType = upstream.headers.get('content-type');
    if (upstreamContentType) {
      res.setHeader('Content-Type', upstreamContentType);
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    return res.status(upstream.status).send(buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream gateway request failed';
    return res.status(502).json({ error: message, code: 'BAD_GATEWAY' });
  }
}
