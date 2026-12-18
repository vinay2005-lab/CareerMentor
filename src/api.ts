let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  missingStep?: string;

  constructor(message: string, status: number, code?: string, missingStep?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.missingStep = missingStep;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || 'Unexpected server response' };
  }

  if (!res.ok) {
    let msg = String(data.error || `Request failed (${res.status})`);
    try {
      const trimmed = msg.trim();
      if (trimmed.startsWith('{')) {
        const inner = JSON.parse(trimmed) as { error?: { message?: string } };
        if (inner?.error?.message) msg = inner.error.message;
      }
    } catch {
      // keep msg
    }
    throw new ApiError(
      msg,
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
      typeof data.missingStep === 'string' ? data.missingStep : undefined
    );
  }

  return data as T;
}
