import "server-only";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function requireValue(
  condition: unknown,
  message: string,
): asserts condition {
  if (!condition) throw new ApiError(400, "INVALID_REQUEST", message);
}

export function errorResponse(error: unknown): Response {
  const known = error instanceof ApiError;
  // Provider exceptions may contain credentials in request URLs or headers.
  return Response.json(
    {
      error: {
        code: known ? error.code : "INTERNAL_ERROR",
        message: known ? error.message : "The request could not be completed.",
      },
    },
    {
      status: known ? error.status : 500,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
