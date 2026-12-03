import { describe, expect, test } from "vitest";
import { jaroWinkler, nameSimilarity } from "@/lib/ingest/similarity";

describe("jaroWinkler", () => {
  test("textbook values", () => {
    expect(jaroWinkler("MARTHA", "MARHTA")).toBeCloseTo(0.961, 3);
    expect(jaroWinkler("DWAYNE", "DUANE")).toBeCloseTo(0.84, 2);
    expect(jaroWinkler("DIXON", "DICKSONX")).toBeCloseTo(0.813, 3);
  });
  test("identity, empty and disjoint", () => {
    expect(jaroWinkler("abc", "abc")).toBe(1);
    expect(jaroWinkler("", "abc")).toBe(0);
    expect(jaroWinkler("abc", "xyz")).toBe(0);
  });
  test("is symmetric", () => {
    expect(jaroWinkler("ramesh", "rakesh")).toBeCloseTo(
      jaroWinkler("rakesh", "ramesh"),
      10,
    );
  });
});

describe("nameSimilarity", () => {
  test.each([
    ["Ramesh K", "K. Ramesh"],
    ["Ramesh Kumar", "K. Ramesh"],
    ["Ramesh Kumar", "Ramesh K"],
    ["Ramesh Kumar", "R. Kumar"],
    ["Ramesh Kumar", "KUMAR ramesh"],
    ["Ramesh Kumar", "  ramesh   KUMAR "],
    ["Ramesh Kumar", "RameshKumar"],
    ["Ramesh Kumar", "Rmaesh Kumar"],
  ])("%s ~ %s ≥ 0.9", (a, b) =>
    expect(nameSimilarity(a, b)).toBeGreaterThanOrEqual(0.9),
  );

  test.each([
    ["Ramesh Kumar", "Rakesh Kumar"],
    ["Ramesh Kumar", "Suresh Kumar"],
    ["Asha Rao", "Usha Rao"],
    ["Ramesh Kumar", "Ramesh"],
    ["Ramesh Kumar", "S. Kumar"],
  ])("%s vs %s < 0.9", (a, b) =>
    expect(nameSimilarity(a, b)).toBeLessThan(0.9),
  );

  test("Devanagari names compare by code point", () => {
    expect(nameSimilarity("रमेश कुमार", "कुमार रमेश")).toBe(1);
    expect(nameSimilarity("रमेश कुमार", "Ramesh Kumar")).toBeLessThan(0.5);
  });

  test("empty input scores 0", () => {
    expect(nameSimilarity("", "Asha")).toBe(0);
  });
});
