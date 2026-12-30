/**
 * Lightweight browser error telemetry reporter.
 *
 * Captures uncaught runtime errors and unhandled promise rejections and posts
 * them to `/api/v1/telemetry/client-errors` so admins can inspect FE errors
 * alongside BE and AI logs inside `/admin/logs`.
 */

import { authStoreApi } from '@/stores/authStore';

let installed = false;
let lastSentKey = '';
let lastSentAt = 0;

export interface ClientErrorPayload {
  level?: 'ERROR' | 'WARN' | 'INFO';
  source?: string;
  message: string;
  stackTrace?: string;
  url?: string;
}

export function reportClientError(payload: ClientErrorPayload): void {
  const token = authStoreApi.getAccessToken();
  if (!token) return;

  const key = `${payload.source ?? ''}|${payload.message}`;
  const now = Date.now();
  // Deduplicate rapid repeats within 2 seconds
  if (key === lastSentKey && now - lastSentAt < 2000) return;
  lastSentKey = key;
  lastSentAt = now;

  try {
    void fetch('/api/v1/telemetry/client-errors', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        level: payload.level ?? 'ERROR',
        source: payload.source ?? 'window',
        message: payload.message.slice(0, 1000),
        stackTrace: payload.stackTrace?.slice(0, 4000),
        url: payload.url ?? window.location.pathname + window.location.search,
      }),
      keepalive: true,
    }).catch(() => {
      // Never throw from telemetry
    });
  } catch {
    // Ignore
  }
}

export function installClientErrorReporter(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    const err = event.error as Error | undefined;
    reportClientError({
      level: 'ERROR',
      source: 'window.onerror',
      message: event.message || err?.message || 'Unhandled runtime error',
      stackTrace: err?.stack,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as unknown;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    const stackTrace = reason instanceof Error ? reason.stack : undefined;
    reportClientError({
      level: 'ERROR',
      source: 'unhandledrejection',
      message,
      stackTrace,
    });
  });
}
