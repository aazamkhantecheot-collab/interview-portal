import { cookies } from "next/headers";
import { ADMIN_COOKIE, checkPassword } from "@/lib/auth";

export async function POST(req: Request) {
  if (!process.env.ADMIN_PASSWORD) {
    return Response.json({ error: "ADMIN_PASSWORD is not set in .env.local" }, { status: 500 });
  }
  const body = await req.json().catch(() => ({}));
  const token = checkPassword(String(body?.password ?? ""));
  if (!token) return Response.json({ error: "Wrong password" }, { status: 401 });
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return Response.json({ ok: true });
}

export async function DELETE() {
  (await cookies()).delete(ADMIN_COOKIE);
  return Response.json({ ok: true });
}
