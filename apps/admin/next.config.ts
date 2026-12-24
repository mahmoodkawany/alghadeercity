import type { NextConfig } from 'next';
const api = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost:54321';
const dev = process.env.NODE_ENV !== 'production';
const csp = ["default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", `img-src 'self' data: blob: ${api}`, `media-src 'self' blob: ${api}`, "font-src 'self' data:", `connect-src 'self' ${api} ${api.replace(/^http/, 'ws')}`, "worker-src 'self' blob:", `frame-src ${api}`, "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
const config: NextConfig = {
  transpilePackages: ['@alghadeer/shared'], poweredByHeader: false,
  headers: async () => [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: csp }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] }],
};
export default config;
