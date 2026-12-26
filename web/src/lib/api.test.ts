import { describe, expect, it } from "vitest";
import { parseMoney } from "./api";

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
