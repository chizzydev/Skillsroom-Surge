const syntheticTestDomains = new Set(["skillrooms.local", "skillrooms.test", "example.com"]);

export function isSyntheticTestEmail(email: string | null | undefined) {
  const separatorIndex = email?.lastIndexOf("@") ?? -1;
  if (!email || separatorIndex < 1 || separatorIndex === email.length - 1) return false;
  return syntheticTestDomains.has(email.slice(separatorIndex + 1).toLowerCase());
}
