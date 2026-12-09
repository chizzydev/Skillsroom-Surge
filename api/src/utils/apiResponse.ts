export function ok<T>(data: T) {
  return { ok: true as const, data };
}

export function accepted<T>(data: T) {
  return { ok: true as const, status: "accepted" as const, data };
}
