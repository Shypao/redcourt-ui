import { NextRequest, NextResponse } from "next/server";

function unauthorized(message = "RedCourt staff sign-in is required.") {
  return new NextResponse(message, {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="RedCourt Staff", charset="UTF-8"' },
  });
}

export function proxy(request: NextRequest) {
  const expectedUser = process.env.REDCOURT_APP_USERNAME;
  const expectedPassword = process.env.REDCOURT_APP_PASSWORD;

  // Keep local development convenient when credentials are not configured.
  if (!process.env.VERCEL && (!expectedUser || !expectedPassword)) return NextResponse.next();
  if (!expectedUser || !expectedPassword) {
    return new NextResponse("Set REDCOURT_APP_USERNAME and REDCOURT_APP_PASSWORD in Vercel.", { status: 503 });
  }

  const value = request.headers.get("authorization");
  if (!value?.startsWith("Basic ")) return unauthorized();

  try {
    const decoded = atob(value.slice(6));
    const separator = decoded.indexOf(":");
    const username = decoded.slice(0, separator);
    const password = decoded.slice(separator + 1);
    if (separator < 0 || username !== expectedUser || password !== expectedPassword) return unauthorized("Invalid RedCourt staff credentials.");
  } catch {
    return unauthorized("Invalid RedCourt staff credentials.");
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
