import type { Metadata } from 'next';

/**
 * Title, description, canonical link and share card for a public entry page.
 *
 * A page's openGraph replaces the root layout's instead of merging with it, so
 * the site-wide fields (site name, locale, image) are restated here. The
 * canonical never carries a query string: ad tags and shared-estimate
 * parameters all point search engines at the one clean page.
 */
export function publicPageMetadata({ path, title, description }: { path: string; title: string; description: string }): Metadata {
  const image = { url: '/screenshots/home.png', width: 1280, height: 720, alt: 'ZimEstimate on a phone and a laptop' };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: 'website', locale: 'en_ZW', siteName: 'ZimEstimate', url: path, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  };
}
