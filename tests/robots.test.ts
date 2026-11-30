import assert from 'node:assert/strict';
import test from 'node:test';
import robots from '../src/app/robots';

const canonical = 'https://moe-navigation.com';
const approved = { SITE_CONTENT_APPROVED: 'true', SITE_INDEXING_ENABLED: 'true' };

function robotsFor(env: Partial<NodeJS.ProcessEnv>) {
  const previous = process.env;
  try {
    process.env = { NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: canonical, ...env };
    return robots();
  } finally {
    process.env = previous;
  }
}

test('indexable deployments advertise their sitemap and allow crawlers to read the CMS noindex directive', () => {
  const cases: Record<string, Partial<NodeJS.ProcessEnv>> = {
    'canonical Vercel production': { VERCEL: '1', VERCEL_ENV: 'production' },
    'production target only': { VERCEL_TARGET_ENV: 'production' },
    'production with the historical flags off': {
      VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'production', SITE_CONTENT_APPROVED: 'false', SITE_INDEXING_ENABLED: 'false',
    },
    'self-hosted opt-in': { ...approved, NEXT_PUBLIC_SITE_URL: 'https://fleet-operations.net' },
  };
  for (const [name, env] of Object.entries(cases)) {
    const result = robotsFor(env);
    assert.equal(result.sitemap, new URL('/sitemap.xml', env.NEXT_PUBLIC_SITE_URL || canonical).href, name);
    const [rule, ...others] = [result.rules].flat();
    assert.deepEqual(others, [], name);
    assert.deepEqual([rule.userAgent].flat(), ['*'], name);
    assert.deepEqual([rule.allow].flat(), ['/'], name);
    assert.deepEqual([rule.disallow].flat(), ['/api/'], name);
  }
});

test('undeclared, paused and nonproduction deployments block all crawling and omit the sitemap', () => {
  const cases: Record<string, Partial<NodeJS.ProcessEnv>> = {
    'Vercel missing both targets': { ...approved, VERCEL: '1' },
    'preview target': { ...approved, VERCEL_ENV: 'preview' },
    'custom target': { ...approved, VERCEL_TARGET_ENV: 'staging' },
    'preview with a production target': { ...approved, VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'production' },
    'production with a custom target': { ...approved, VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'staging' },
    'development runtime': { ...approved, NODE_ENV: 'development', VERCEL_ENV: 'production' },
    'Vercel alternative hostname': { ...approved, VERCEL_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://www.moe-navigation.com' },
    'Vercel HTTP': { ...approved, VERCEL_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'http://moe-navigation.com' },
    'Vercel pause switch': { ...approved, VERCEL_ENV: 'production', SITE_INDEXING_PAUSED: 'true' },
    'self-hosted without flags': {},
    'self-hosted without indexing opt-in': { SITE_CONTENT_APPROVED: 'true' },
    'self-hosted without content approval': { SITE_INDEXING_ENABLED: 'true' },
    'self-hosted pause switch': { ...approved, SITE_INDEXING_PAUSED: 'true' },
    'self-hosted localhost': { ...approved, NEXT_PUBLIC_SITE_URL: 'http://localhost:3005' },
  };
  for (const [name, env] of Object.entries(cases)) {
    const result = robotsFor(env);
    assert.equal(result.sitemap, undefined, name);
    assert.deepEqual(result.rules, { userAgent: '*', disallow: '/' }, name);
  }
});
