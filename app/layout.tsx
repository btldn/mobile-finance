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

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ru" className={`${inter.variable} ${geistMono.variable} font-sans antialiased`}><body>{children}</body></html>
}
