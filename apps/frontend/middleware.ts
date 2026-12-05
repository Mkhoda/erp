import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const CANONICAL_HOST = 'sja.arzeshinstitute.ir';
// Old public hosts permanently redirect to the new domain.
const LEGACY_HOSTS = new Set(['erp.arzesh.net', '91.92.181.146']);

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(':')[0].toLowerCase();
  if (LEGACY_HOSTS.has(host)) {
    return NextResponse.redirect(`https://${CANONICAL_HOST}${pathname}${req.nextUrl.search}`, 301);
  }

  if (pathname === '/_next/app-build-manifest.json') {
    return NextResponse.next();
  }

  if (pathname.startsWith('/dashboard')) {
    const token = req.cookies.get('token')?.value;
    if (!token) {
      const loginUrl = new URL('/', req.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  // Everything except Next internals, API/uploads (proxied) and static files
  matcher: ['/((?!_next/|api/|uploads/|favicon.ico|.*\\..*).*)'],
};
