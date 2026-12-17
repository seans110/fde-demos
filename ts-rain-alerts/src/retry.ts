export interface RetryOptions {
  /** Total tries, including the first one. */
  maxAttempts: number;
  /** Wait before the 2nd try; doubles on each later try. */
  baseDelayMs: number;
  maxDelayMs: number;
  /** Per-attempt timeout. */
  timeoutMs: number;
  fetchFn: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  onRetry: (info: { attempt: number; delayMs: number; reason: string }) => void;
}

export const DEFAULT_RETRY: RetryOptions = {
  maxAttempts: 4,
  baseDelayMs: 500,
  maxDelayMs: 8000,
  timeoutMs: 10_000,
  fetchFn: (input, init) => fetch(input, init),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onRetry: () => {},
};

/** A response that will not get better by asking again (e.g. 400 Bad Request). */
export class NonRetryableError extends Error {
  override name = "NonRetryableError";
}

/** Every attempt failed. */
export class RetryExhaustedError extends Error {
  override name = "RetryExhaustedError";
  constructor(
    readonly attempts: number,
    readonly lastReason: string,
  ) {
    super(`gave up after ${attempts} attempts: ${lastReason}`);
  }
}

export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  return Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * GET a URL and parse the body as JSON, retrying with exponential backoff on
 * network errors, timeouts, unparseable bodies, and 408/429/5xx responses.
 * Other 4xx responses fail immediately: the request itself is wrong.
 */
export async function fetchJsonWithRetry(
  url: string,
  options: Partial<RetryOptions> = {},
): Promise<unknown> {
  const opts: RetryOptions = { ...DEFAULT_RETRY, ...options };
  let lastReason = "no attempts made";

  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    try {
      const response = await opts.fetchFn(url, { signal: AbortSignal.timeout(opts.timeoutMs) });
      if (response.ok) {
        const body: unknown = await response.json();
        return body;
      }
      const reason = `HTTP ${response.status} ${response.statusText}`.trim();
      if (!isRetryableStatus(response.status)) {
        throw new NonRetryableError(reason);
      }
      lastReason = reason;
    } catch (error) {
      if (error instanceof NonRetryableError) throw error;
      lastReason = reasonOf(error);
    }

    if (attempt < opts.maxAttempts) {
      const delayMs = backoffDelay(attempt, opts.baseDelayMs, opts.maxDelayMs);
      opts.onRetry({ attempt, delayMs, reason: lastReason });
      await opts.sleep(delayMs);
    }
  }

  throw new RetryExhaustedError(opts.maxAttempts, lastReason);
}
