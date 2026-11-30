import type { MetadataRoute } from "next";
import { indexingEnabled, siteOrigin } from '@/lib/site-config';
export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots {
  if (!indexingEnabled()) return { rules: { userAgent: '*', disallow: '/' } };
  // Crawlers need access to the CMS sign-in page to read its noindex directive.
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' }, sitemap: `${siteOrigin()}/sitemap.xml` };
}
