import crypto from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_COOKIE = "ip_admin";

function expectedToken(): string | null {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return null;
  return crypto.createHmac("sha256", pw).update("interview-portal-admin-v1").digest("hex");
}

export function checkPassword(input: string): string | null {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return null;
  const a = Buffer.from(input);
  const b = Buffer.from(pw);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return expectedToken();
}

export async function isAdmin(): Promise<boolean> {
  const want = expectedToken();
  if (!want) return false;
  const got = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!got || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export const unauthorized = () => Response.json({ error: "Not logged in" }, { status: 401 });

export function newToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}
