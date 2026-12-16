import { getSiteUrl } from '@/lib/siteUrl';
import type { MetadataRoute } from 'next';

const siteUrl = getSiteUrl();

// '/' redirects to '/home', so only '/home' is listed.
const publicRoutes = [
  '/home',
  '/cost-to-build-a-house-in-zimbabwe',
  '/estimate',
  '/quick-budget',
  '/ai/vision-takeoff',
  '/marketplace',
  '/marketplace/suppliers',
  '/market-insights',
  '/quick-projects',
  '/privacy',
  '/delete-account',
  '/terms',
  '/support',
];

export default function sitemap(): MetadataRoute.Sitemap {
  // No lastModified: stamping every page with the build time told search
  // engines that all of them changed on every deploy.
  return publicRoutes.map((route) => ({
    url: `${siteUrl}${route}`,
    changeFrequency: route === '/home' || route === '/marketplace' || route === '/market-insights' || route === '/cost-to-build-a-house-in-zimbabwe' ? 'weekly' : 'monthly',
    priority: route === '/home' ? 1 : ['/cost-to-build-a-house-in-zimbabwe', '/estimate', '/quick-budget', '/ai/vision-takeoff'].includes(route) ? 0.9 : 0.7,
  }));
}
