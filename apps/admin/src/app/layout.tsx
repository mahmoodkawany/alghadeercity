import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/app';
export const metadata: Metadata = { title: 'مدينة الغدير — لوحة الإدارة', robots: { index: false } };
export default function RootLayout({ children }: { children: React.ReactNode }) { return <html lang="ar" dir="rtl"><body><Providers>{children}</Providers></body></html>; }
