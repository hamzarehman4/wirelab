import { NextResponse } from "next/server";
import { isAllowedHost } from "./lib/hosts.js";

/** Serve only requests addressed to this computer (or a name in ALLOWED_HOSTS). See lib/hosts.js. */
export function middleware(request) {
  if (isAllowedHost(request.headers.get("host"))) return NextResponse.next();
  return new NextResponse("WireLab only answers requests addressed to this computer. To open it under another name, add that name to ALLOWED_HOSTS.", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}

export const config = {
  // Node.js runtime, so ALLOWED_HOSTS is read when the server starts, not when it is built.
  runtime: "nodejs",
  matcher: "/((?!_next/static|_next/image).*)"
};
