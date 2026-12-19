const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

/**
 * Resolves an API path against an optional VITE_API_BASE_URL.
 * When deployed as a static SPA (e.g. on Vercel without Express), setting
 * VITE_API_BASE_URL to the hosted backend routes /api/* calls correctly.
 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalized}` : normalized;
}

export function hasConfiguredApiBase(): boolean {
  return Boolean(RAW_API_BASE);
}

/**
 * Safely parses JSON API responses without throwing
 * `SyntaxError: Unexpected token 'T', "The page c"... is not valid JSON`
 * when a static host returns a plain-text or HTML 404 page for /api/* routes.
 */
export async function parseJsonResponse<T>(
  res: Response,
  unavailableMessage = 'The backend API endpoint is not available on this host. Configure VITE_API_BASE_URL or use the full-stack server.'
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (!rawText.trim()) {
    if (!res.ok) {
      throw new Error(res.status === 404 ? unavailableMessage : `Request failed (HTTP ${res.status}).`);
    }
    return {} as T;
  }

  const looksLikeJson =
    contentType.includes('application/json') ||
    rawText.trimStart().startsWith('{') ||
    rawText.trimStart().startsWith('[');

  if (!looksLikeJson) {
    if (
      res.status === 404 ||
      /the page could not be found|not_found|<!doctype html/i.test(rawText)
    ) {
      throw new Error(unavailableMessage);
    }
    throw new Error(
      !res.ok ? `Request failed (HTTP ${res.status}).` : unavailableMessage
    );
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(unavailableMessage);
  }
}
