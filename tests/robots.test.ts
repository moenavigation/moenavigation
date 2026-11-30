import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import robots from '../src/app/robots';

function robotsFor(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const previous = process.env;
  try {
    process.env = {
      ...previous,
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://moe-navigation.com',
      SITE_INDEXING_ENABLED: 'true',
      SITE_CONTENT_APPROVED: 'true',
      ...overrides,
    };
    return robots();
  } finally {
    process.env = previous;
  }
}

test('approved production advertises the canonical sitemap and allows crawlers to read the CMS noindex directive', () => {
  const result = robotsFor();
  assert.equal(result.sitemap, 'https://moe-navigation.com/sitemap.xml');
  const rules = [result.rules].flat();
  assert.equal(rules.length, 1);
  assert.deepEqual([rules[0].userAgent].flat(), ['*']);
  assert.deepEqual([rules[0].allow].flat(), ['/']);
  assert.deepEqual([rules[0].disallow].flat(), ['/api/']);
});

test('preview, local and unapproved deployments block all crawling and omit the sitemap', () => {
  const cases: Record<string, Partial<NodeJS.ProcessEnv>> = {
    preview: { VERCEL_ENV: 'preview' },
    development: { NODE_ENV: 'development' },
    localhost: { NEXT_PUBLIC_SITE_URL: 'http://localhost:3005' },
    'indexing disabled': { SITE_INDEXING_ENABLED: 'false' },
    'content approval disabled': { SITE_CONTENT_APPROVED: 'false' },
  };
  for (const [name, env] of Object.entries(cases)) {
    const result = robotsFor(env);
    assert.equal(result.sitemap, undefined, name);
    assert.deepEqual(result.rules, { userAgent: '*', disallow: '/' }, name);
  }
});

test('Vercel sets build and runtime launch flags only for the canonical production deployment', () => {
  const canonical = 'https://moe-navigation.com';
  const flags = { SITE_CONTENT_APPROVED: 'true', SITE_INDEXING_ENABLED: 'true' };
  const launched = { build: { env: flags }, env: flags };
  const cases = [
    { environment: 'production', origin: canonical, expected: launched },
    { environment: 'production', origin: canonical + '/', expected: launched },
    { environment: 'preview', origin: canonical, expected: {} },
    { environment: 'development', origin: canonical, expected: {} },
    { environment: 'production', origin: 'https://www.moe-navigation.com', expected: {} },
    { environment: 'production', origin: 'https://moe-navigation-staging.vercel.app', expected: {} },
    { environment: 'production', origin: '', expected: {} },
  ];
  for (const { environment, origin, expected } of cases) {
    const output = execFileSync(process.execPath, [
      '--input-type=module', '--eval',
      'import { config } from "./vercel.mjs"; process.stdout.write(JSON.stringify(config));',
    ], {
      encoding: 'utf8',
      env: { ...process.env, VERCEL_ENV: environment, NEXT_PUBLIC_SITE_URL: origin },
    });
    assert.deepEqual(JSON.parse(output), expected, `${environment} deployment with origin ${origin}`);
  }
});
