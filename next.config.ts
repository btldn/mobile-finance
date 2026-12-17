import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ['10.98.23.52', '10.98.9.245'],

  async headers() {
    return [
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      { source: '/:path*', headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ] },
    ]
  },
}

export default config
