import { NextResponse } from "next/server";
import { extractCookieToken, revokeToken, SESSION_COOKIE_NAME } from "@/lib/auth";

export async function POST(request: Request) {
  const token = extractCookieToken(request);
  if (token) {
    await revokeToken(token).catch(() => {});
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
