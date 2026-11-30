'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/react';
import { capturePageView, sanitizeAnalyticsUrl } from '@/lib/productAnalytics';

export default function ProductAnalyticsProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    capturePageView(pathname);
  }, [pathname]);

  return <>{children}<Analytics beforeSend={(event) => ({ ...event, url: sanitizeAnalyticsUrl(event.url) })} /></>;
}
