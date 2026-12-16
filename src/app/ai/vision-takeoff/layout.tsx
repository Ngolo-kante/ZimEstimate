import type { Metadata } from 'next';
import { publicPageMetadata } from '@/lib/seo/publicPageMetadata';

// The page is a client component, so its search and share details live here.
export const metadata: Metadata = publicPageMetadata({
  path: '/ai/vision-takeoff',
  title: 'Upload your floor plan for a building estimate in Zimbabwe | ZimEstimate',
  description: 'Upload a floor plan PDF, photo or screenshot. We read the rooms and sizes, you check them, then get materials and labour priced for Zimbabwe.',
});

export default function VisionTakeoffLayout({ children }: { children: React.ReactNode }) {
  return children;
}
