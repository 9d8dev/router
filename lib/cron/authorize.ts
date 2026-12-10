import { createHash, timingSafeEqual } from "node:crypto";

export function configuredCronSecret(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return value;
}

export function cronAuthorizationMatches(header: string | null, secret: string): boolean {
  const actual = createHash("sha256").update(header ?? "", "utf8").digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`, "utf8").digest();
  return timingSafeEqual(actual, expected);
}
