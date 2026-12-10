import { describe, expect, it, vi } from "vitest";
import { callWithPayment, requestPaymentRequirement, resilient, withQuery } from "../src/stoa.js";
import { live402 } from "./fixtures.js";

const respond = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("withQuery", () => {
  it("adds parameters and refuses plain http", () => {
    expect(withQuery("https://x.test/a", { token: "0x1" })).toBe("https://x.test/a?token=0x1");
    expect(() => withQuery("http://x.test/a", {})).toThrow(/non-HTTPS/);
  });
});

describe("requestPaymentRequirement", () => {
  it("parses a 402", async () => {
    const f = vi.fn().mockResolvedValue(respond(402, live402));
    const r = await requestPaymentRequirement("https://x.test", f);
    expect(r.kind).toBe("payment-required");
  });

  it("surfaces a 400 with the service's message", async () => {
    const f = vi.fn().mockResolvedValue(respond(400, { error: "token: a Robinhood Chain token address" }));
    await expect(requestPaymentRequirement("https://x.test", f)).rejects.toThrow(/HTTP 400.*token/);
  });
});

describe("resilient", () => {
  it("retries a network failure and returns the eventual response", async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(respond(200, "ok"));
    const res = await resilient(f, 3, 1)("https://x.test");
    expect(res.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe("callWithPayment", () => {
  it("retries while the seller has not indexed the payment, then returns the result", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(respond(402, { error: "payment not found", why: "not paid yet" }))
      .mockResolvedValueOnce(respond(200, { ok: true }));
    const r = await callWithPayment("https://x.test", "X-Stoa-Pay", "stoa3009:a:b:1:0xabc", { fetchImpl: f, baseDelayMs: 1 });
    expect(r).toEqual({ status: 200, body: '{"ok":true}', attempts: 2 });
    expect(f.mock.calls[0]![1].headers["X-Stoa-Pay"]).toBe("stoa3009:a:b:1:0xabc");
  });

  it("does not retry a client error and keeps the last response", async () => {
    const f = vi.fn().mockResolvedValue(respond(400, { error: "bad" }));
    await expect(callWithPayment("https://x.test", "X-Stoa-Pay", "v", { fetchImpl: f, baseDelayMs: 1 })).rejects.toMatchObject({
      last: { status: 400 },
    });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
