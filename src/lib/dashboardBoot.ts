/**
 * Dashboard & Auth Boot Resilience Helpers
 * Pure, dependency-free utilities providing bounded timeouts, abortable fetches,
 * and duplicate-load prevention so initialization never stalls indefinitely.
 */

export const AUTH_INIT_TIMEOUT_MS = 10_000;
export const SUPABASE_AUTH_CALL_TIMEOUT_MS = 5_000;
export const DASHBOARD_FETCH_TIMEOUT_MS = 10_000;
export const DASHBOARD_BOOT_FALLBACK_MS = 12_000;

export class BootTimeoutError extends Error {
  readonly code = 'BOOT_TIMEOUT';
  readonly label: string;
  readonly timeoutMs: number;

  constructor(label: string, timeoutMs: number) {
    super(`${label} timed out after ${timeoutMs}ms`);
    this.name = 'BootTimeoutError';
    this.label = label;
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Races any promise against a bounded timer and always clears the timer.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new BootTimeoutError(label, timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Wraps a fetch-like function with an AbortController timeout.
 * Cleans up both the timer and any caller abort listener.
 */
export async function fetchWithTimeout(
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DASHBOARD_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new BootTimeoutError(url, timeoutMs));
  }, timeoutMs);

  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (timedOut) {
      throw new BootTimeoutError(url, timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }
}

/**
 * Prevents duplicate concurrent initialization runs for the same key (e.g. workspace)
 * while still allowing explicit retries or runs for a different key.
 */
export function createDeduplicatedRunner() {
  let inFlightKey: string | null = null;
  let inFlightPromise: Promise<any> | null = null;

  return {
    run<T>(key: string, fn: () => Promise<T>, options?: { force?: boolean }): Promise<T> {
      if (!options?.force && inFlightPromise && inFlightKey === key) {
        return inFlightPromise as Promise<T>;
      }
      inFlightKey = key;
      const promise = fn().finally(() => {
        if (inFlightPromise === promise) {
          inFlightKey = null;
          inFlightPromise = null;
        }
      });
      inFlightPromise = promise;
      return promise;
    },
    isRunning(key?: string): boolean {
      if (!inFlightPromise) return false;
      return key === undefined ? true : inFlightKey === key;
    },
    reset(): void {
      inFlightKey = null;
      inFlightPromise = null;
    },
  };
}

/**
 * Safely parses a JSON response without throwing on empty/non-JSON bodies (e.g., 502/504 HTML).
 */
export async function safeParseJson<T>(res: Response | null | undefined, fallback: T): Promise<T> {
  if (!res) return fallback;
  try {
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}
