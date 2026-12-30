import { API_BASE_URL } from '../config/env';
import { latestToken, useSessionStore } from '../store/sessionStore';

type RequestOptions = RequestInit & {
  timeoutMs?: number;
  token?: string | null;
};

export class ApiError extends Error {
  status: number;
  body: string;

  constructor(status: number, message: string, body: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export async function requestJson<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await sendRequest(path, options);
  return response.json() as Promise<T>;
}

export async function requestVoid(
  path: string,
  options: RequestOptions = {},
): Promise<void> {
  await sendRequest(path, options);
}

async function sendRequest(
  path: string,
  options: RequestOptions,
): Promise<Response> {
  const { token, timeoutMs, ...init } = options;
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (!(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${latestToken(token)}`);
  }

  const controller = new AbortController();
  const timeout = timeoutMs ?? (!options.method ? 20000 : 0);
  const timer = timeout ? setTimeout(() => controller.abort(), timeout) : null;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    signal: init.signal ?? controller.signal,
    headers,
  }).finally(() => {
    if (timer) clearTimeout(timer);
  });

  if (!response.ok) {
    if (response.status === 401 && token) {
      useSessionStore.getState().expireSession(token);
    }
    const body = await response.text();
    throw new ApiError(
      response.status,
      getErrorMessage(response.status, body),
      body,
    );
  }

  return response;
}

// A gateway restart or a dropped connection, not an answer from the API.
function isTransientError(error: unknown) {
  if (error instanceof ApiError) {
    return [502, 503, 504].includes(error.status);
  }
  return error instanceof Error && error.message === 'Network request failed';
}

export async function retryTransient<T>(
  request: () => Promise<T>,
  delaysMs: number[],
): Promise<T> {
  for (const delay of delaysMs) {
    try {
      return await request();
    } catch (error) {
      if (!isTransientError(error)) {
        throw error;
      }
      await new Promise<void>(resolve => setTimeout(resolve, delay));
    }
  }
  return request();
}

function getErrorMessage(status: number, body: string) {
  if (!body) {
    return `Request failed: ${status}`;
  }

  try {
    const data = JSON.parse(body) as { detail?: unknown };
    if (typeof data.detail === 'string') {
      return data.detail;
    }
    if (Array.isArray(data.detail)) {
      return data.detail
        .map(item => {
          if (item && typeof item === 'object' && 'msg' in item) {
            return String(item.msg);
          }
          return JSON.stringify(item);
        })
        .join('\n');
    }
  } catch {
    // Fall through to the raw response body.
  }

  return body;
}
