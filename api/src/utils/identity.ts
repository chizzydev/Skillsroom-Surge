export function normalizeUsername(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
}

export function normalizeGameHandle(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

export function isProfileComplete(input: {
  username?: string | null;
  ageConfirmedAt?: string | null;
  primaryGameAccountCount: number;
}) {
  return Boolean(input.username && input.ageConfirmedAt && input.primaryGameAccountCount > 0);
}
