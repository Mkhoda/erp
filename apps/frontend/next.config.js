const { execSync } = require('child_process');

// Identifies this build for the "new version" prompt (lib/appUpdate.ts). Kept in the environment so that every
// build worker, which loads this file again, gets the same value.
if (!process.env.APP_BUILD_ID) {
  try {
    process.env.APP_BUILD_ID = execSync('git rev-parse HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    process.env.APP_BUILD_ID = String(Date.now()); // no git here (e.g. the Docker build)
  }
}

const isProd = process.env.NODE_ENV === 'production';

// Content-Security-Policy.
// X-Frame-Options / nosniff / Referrer-Policy are already added by the TLS gateway
// in front of nginx, so they are intentionally NOT repeated here (a duplicated
// X-Frame-Options value is invalid and browsers drop it). frame-ancestors below
// is the modern equivalent for who may embed *us*; frame-src lists the external
// dashboards we embed via <iframe> (biosecurity monitor, world monitor).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.unsplash.com",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://sja.arzeshinstitute.ir wss://sja.arzeshinstitute.ir" + (isProd ? '' : ' ws: http://localhost:*'),
  "frame-src 'self' https://f.arzeshinstitute.ir https://www.worldmonitor.app",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  env: { APP_BUILD_ID: process.env.APP_BUILD_ID },

  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
  },

  // Allow build to continue despite type errors
  typescript: {
    ignoreBuildErrors: true,
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self), payment=(), usb=(), fullscreen=(self)' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
    ];
  },

  // Proxy /api/* to the backend server-side. This lets the browser always call
  // a relative /api path (same-origin), so it works no matter which host served
  // the page — sja.arzeshinstitute.ir (via nginx) — with no CORS.
  // BACKEND_INTERNAL_URL is a server-side env (NOT NEXT_PUBLIC) pointing
  // at the backend as reachable from the frontend server.
  async rewrites() {
    const backend = process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:3001';
    return [
      { source: '/api/:path*', destination: `${backend}/api/:path*` },
      // Uploaded files (asset images, announcement attachments, …) live on the backend
      { source: '/uploads/:path*', destination: `${backend}/uploads/:path*` },
    ];
  },

  // Next.js 16 host-header security: whitelist trusted origins.
  // Without this, static assets and pages return 400 when proxied via nginx
  // with a Host header that differs from localhost.
  experimental: {
    serverActions: {
      allowedOrigins: [
        'localhost',
        'localhost:3000',
        '127.0.0.1',
        '127.0.0.1:3000',
        'sja.arzeshinstitute.ir',
        'sja.arzeshinstitute.ir:443',
        // legacy hosts kept so old bookmarks keep working during the move
        'erp.arzesh.net',
        'erp.arzesh.net:443',
        '91.92.181.146',
        '172.17.100.13',
      ],
    },
  },
}

module.exports = nextConfig
