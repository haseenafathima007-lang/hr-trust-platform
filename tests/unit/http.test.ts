import { AppError, withHandler } from "@/lib/http";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";

afterEach(() => vi.restoreAllMocks());

test("maps AppError to its public response", async () => {
  const response = await withHandler(() => {
    throw new AppError("FORBIDDEN", "Access denied", 403);
  })();
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: { code: "FORBIDDEN", message: "Access denied" },
  });
});

test("maps ZodError to validation details", async () => {
  const response = await withHandler(() => {
    z.string().parse(undefined);
    throw new Error("Expected ZodError");
  })();
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    error: { code: "VALIDATION_FAILED", details: [{ code: "invalid_type" }] },
  });
});

test("maps unknown errors without disclosing details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await withHandler(() => {
    throw new Error("private details");
  })();
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: { code: "INTERNAL", message: "An unexpected error occurred." },
  });
  expect(log).toHaveBeenCalledWith("Unhandled route error");
});
