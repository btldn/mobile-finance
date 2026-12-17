import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Личный бюджет',
    short_name: 'Бюджет',
    lang: 'ru',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f5f6f2',
    theme_color: '#f5f6f2',
    icons: [
      { src: '/icons/budget-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/budget-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
