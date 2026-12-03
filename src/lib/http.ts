import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(
  code: string,
  message: string,
  status: number,
  details?: unknown,
) {
  return NextResponse.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    { status },
  );
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function withHandler<Args extends unknown[]>(
  fn: (...args: Args) => Response | Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof AppError)
        return fail(error.code, error.message, error.status);
      if (error instanceof ZodError) {
        const details = error.issues.map(({ code }) => ({ code }));
        return fail(
          "VALIDATION_FAILED",
          "Invalid request input.",
          422,
          details,
        );
      }
      console.error("Unhandled route error");
      return fail("INTERNAL", "An unexpected error occurred.", 500);
    }
  };
}
