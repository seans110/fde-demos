import { describe, expect, it, vi } from "vitest";
import {
  backoffDelay,
  fetchJsonWithRetry,
  NonRetryableError,
  RetryExhaustedError,
} from "../src/retry.js";

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Options that record the backoff waits instead of actually sleeping. */
function harness(fetchFn: typeof fetch, maxAttempts = 3) {
  const sleep = vi.fn(async (_ms: number) => {});
  return { sleep, options: { fetchFn, sleep, maxAttempts, baseDelayMs: 100, maxDelayMs: 1000 } };
}

describe("fetchJsonWithRetry", () => {
  it("gives up after N tries when the network keeps failing", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    const { sleep, options } = harness(fetchFn, 3);

    const attempt = fetchJsonWithRetry("https://example.test/forecast", options);

    await expect(attempt).rejects.toBeInstanceOf(RetryExhaustedError);
    await expect(attempt).rejects.toThrow("gave up after 3 attempts: fetch failed");
    expect(fetchFn).toHaveBeenCalledTimes(3);
    // Backs off between tries, but not after the last one.
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([100, 200]);
  });

  it("gives up after N tries on repeated 503s", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json({ error: true }, 503));
    const { options } = harness(fetchFn, 4);

    await expect(fetchJsonWithRetry("https://example.test/forecast", options)).rejects.toThrow(
      /gave up after 4 attempts: HTTP 503/,
    );
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("returns the body once a retry succeeds", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({ ok: 1 }));
    const { sleep, options } = harness(fetchFn, 5);

    await expect(fetchJsonWithRetry("https://example.test/forecast", options)).resolves.toEqual({ ok: 1 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 400: asking again cannot fix a bad request", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json({ error: true }, 400));
    const { sleep, options } = harness(fetchFn, 5);

    await expect(fetchJsonWithRetry("https://example.test/forecast", options)).rejects.toBeInstanceOf(
      NonRetryableError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("backoffDelay", () => {
  it("doubles each attempt up to the cap", () => {
    expect([1, 2, 3, 4, 5].map((n) => backoffDelay(n, 500, 4000))).toEqual([500, 1000, 2000, 4000, 4000]);
  });
});
