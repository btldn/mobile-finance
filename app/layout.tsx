import type { Metadata, Viewport } from 'next'
import { Geist_Mono, Inter } from 'next/font/google'
import type { ReactNode } from 'react'
import './globals.css'

const inter = Inter({ variable: '--font-inter', subsets: ['latin', 'cyrillic'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin', 'cyrillic'], preload: false })

export const metadata: Metadata = {
  title: 'Личный бюджет',
  description: 'План выплат, расходов и накоплений',
  applicationName: 'Личный бюджет',
  icons: { icon: '/icons/budget-192.png', apple: '/icons/budget-180.png' },
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Бюджет' },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffffff' }

// Apply the saved palette before the browser paints the app.
const themeScript = `
  (() => {
    const root = document.documentElement
    const system = matchMedia('(prefers-color-scheme: dark)')
    const bar = document.querySelector('meta[name="theme-color"]')
    function apply() {
      const mode = root.dataset.preference
      const dark = mode === 'dark' || (mode !== 'light' && system.matches)
      root.dataset.theme = dark ? 'dark' : 'light'
      if (bar) bar.content = dark ? '#131519' : '#ffffff'
    }
    try {
      root.dataset.preference = localStorage.getItem('budget-theme') || 'system'
    } catch {}
    apply()
    system.addEventListener('change', apply)
    window.addEventListener('budget-theme', apply)
  })()
`

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ru" suppressHydrationWarning className={`${inter.variable} ${geistMono.variable} font-sans antialiased`}>
    <body>
      <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      {children}
    </body>
  </html>
}
