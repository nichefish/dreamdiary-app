export function httpLogContext(error: unknown, context: Record<string, string | number> = {}) {
  const status = error !== null && typeof error === "object" && "status" in error ? error.status : undefined;
  return typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
    ? { ...context, status }
    : context;
}
