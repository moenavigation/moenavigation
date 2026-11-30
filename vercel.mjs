// Apply the public launch settings only to the production deployment of this site.
const publicLaunch = process.env.VERCEL_ENV === 'production'
  && process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') === 'https://moe-navigation.com';
const indexing = { SITE_CONTENT_APPROVED: 'true', SITE_INDEXING_ENABLED: 'true' };

export const config = publicLaunch ? { build: { env: indexing }, env: indexing } : {};
