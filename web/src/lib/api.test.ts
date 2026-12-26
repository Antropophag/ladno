import { describe, expect, it, vi } from "vitest";
import { api, parseMoney, setCsrf } from "./api";

it("does not continue a write chain under a new login, even after headers arrived", async () => {
  const request = vi.fn(async () => ({
    ok: true, status: 200,
    json: async () => {
      setCsrf();
      setCsrf("second");
      return { id: 7 };
    },
  }));
  vi.stubGlobal("fetch", request);
  try {
    setCsrf("first");
    const operation = api("/presets/7").then(() => api("/presets/7/weight-proposals", { method: "POST" }));
    await expect(operation).rejects.toMatchObject({ code: "session_changed" });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    setCsrf();
    vi.unstubAllGlobals();
  }
});

describe("parseMoney", () => {
  it.each([
    ["1 234,56", 123456],
    ["0,01", 1],
    ["12", 1200],
    ["", null],
  ])("converts Russian amount %s without floating point", (input, expected) => {
    expect(parseMoney(input as string)).toBe(expected);
  });

  it.each(["1.005", "-1", "1e3", "рубль"])("rejects imprecise amount %s", (input) => {
    expect(parseMoney(input)).toBeNaN();
  });
});
