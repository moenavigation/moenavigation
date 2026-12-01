import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base=process.argv[2]||'http://localhost:3005';
const indexed=process.argv.includes('--indexed');
const queue=['/','/th','/projects','/th/projects','/news','/th/news','/cms'];
const seen=new Set();
const assets=new Set();
const photoManifest = JSON.parse(readFileSync(new URL('./data/media-manifest.json', import.meta.url), 'utf8'));
const ownerVideos = JSON.parse(readFileSync(new URL('../src/lib/owner-videos.json', import.meta.url), 'utf8'));
const bundledVideos = new Set(ownerVideos.flatMap(video => video.desktopUrl ? [video.url, video.desktopUrl] : [video.url]));
const videoAssets = new Set(bundledVideos);
const mobileOwnerPhotos = [
  '/images/owner-media/mobile-archive-moe-line-3-underway.webp',
  '/images/owner-media/mobile-dumai-moe-anchorage.webp',
];
const ownerPhotos = [
  ...mobileOwnerPhotos,
  ...photoManifest.map(asset => asset.sourcePath).filter(path => path.startsWith('/images/owner-media/')),
  ...ownerVideos.map(video => video.poster),
];
const retiredIdentities = JSON.parse(readFileSync(new URL('../src/server/retired-photo-identities.json', import.meta.url), 'utf8'));
const cloudAssetKey = url => new URL(url).pathname.replace(/\/image\/upload\/.*?v\d+\//, '/image/upload/');
const retiredCloudPhotos = new Set(retiredIdentities.map(item => item.url || item.source)
  .filter(url => url.startsWith('https://res.cloudinary.com/')).map(cloudAssetKey));
const bundledPhotos = new Set([
  ...mobileOwnerPhotos,
  ...photoManifest.map(asset => asset.sourcePath),
  ...ownerVideos.map(video => video.poster),
  ...['moe-line-3', 'moe-line-4', 'moe-line-5', 'ranong-moe', 'moe-line-7']
    .flatMap(name => [`/images/hero/${name}.webp`, `/images/hero/${name}-mobile.webp`]),
]);
// Inactive videos are mounted only when selected, so verify all included
// files even when a saved homepage opens with another banner.
const bundledAssets = new Set(ownerPhotos);
const errors=[];
const fetchHeaders=async(input,options)=>{
  const response=await fetch(input,options);
  const result={status:response.status,headers:response.headers};
  await response.body?.cancel();
  return result;
};
const attr=(html,name)=>[...html.matchAll(new RegExp(`\\s${name}="([^"]+)"`,'gi'))].map(m=>m[1].replaceAll('&amp;','&'));
const faviconPath = '/brand/moe-favicon.png';
function checkPublicIcons(markup, siteOrigin, label) {
  const icons = (markup.match(/<link\b[^>]*>/gi) || [])
    .filter(tag => attr(tag, 'rel')[0]?.toLowerCase().split(/\s+/).includes('icon'))
    .map(tag => ({ url: new URL(attr(tag, 'href')[0], siteOrigin), type: attr(tag, 'type')[0], sizes: attr(tag, 'sizes')[0] }));
  assert(icons.some(icon => icon.url.href === new URL(faviconPath, siteOrigin).href
    && icon.type === 'image/png' && icon.sizes === '192x192'), `${label} stable 192×192 PNG favicon`);
  assert(icons.some(icon => icon.url.origin === siteOrigin && icon.url.pathname === '/icon.svg'
    && icon.type === 'image/svg+xml'), `${label} SVG favicon fallback`);
  assert(icons.some(icon => icon.url.origin === siteOrigin && icon.url.pathname === '/favicon.ico'
    && ['image/x-icon', 'image/vnd.microsoft.icon'].includes(icon.type)), `${label} ICO favicon fallback`);
}

function checkHomepageIdentity(html, siteOrigin, path) {
  const entities = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => attr(attributes, 'type').includes('application/ld+json'))
    .flatMap(([, , json]) => {
      const document = JSON.parse(json);
      return document['@graph'] || document;
    });
  const organization = entities.find(item => item['@type'] === 'Organization');
  const website = entities.find(item => item['@type'] === 'WebSite');
  assert(organization && website, `${path} Organization and WebSite structured data`);
  assert.equal(organization.logo?.url || organization.logo, new URL('/brand/moe-logo.svg', siteOrigin).href, `${path} public company logo`);
  assert.equal(new URL(website.url).href, new URL('/', siteOrigin).href, `${path} canonical WebSite URL`);
  assert(website.name?.trim(), `${path} WebSite name`);
  assert(organization['@id'] && organization['@id'] === website.publisher?.['@id'], `${path} WebSite publisher matches the Organization`);
}
const documentLanguage=path=>path==='/th'||path.startsWith('/th/')?'th':'en';
const linkPath=(html,rel,language)=>{
  const tag=(html.match(/<link\b[^>]*>/g)||[]).find(value=>attr(value,'rel').includes(rel)&&(!language||attr(value,'hrefLang').includes(language)));
  assert.ok(tag,`${rel}${language?` ${language}`:''} link exists`);
  return new URL(attr(tag,'href')[0],base).pathname;
};
const sharedHeaderCount=html=>(html.match(/<header\b[^>]*data-site-header="true"/g)||[]).length;
const completedHeaderFallbacks=html=>[...html.matchAll(/<!--\$\?--><template id="B:([^"]+)"><\/template>([\s\S]*?)<!--\/\$-->/g)]
  .filter(([,id,fallback])=>
    (html.includes(`<div hidden id="S:${id}">`)||html.includes(`<div hidden="" id="S:${id}">`))
    &&fallback.includes('data-loading-screen="public"')&&sharedHeaderCount(fallback)===1).length;
while(queue.length) {
  const path=queue.shift();
  if(seen.has(path))continue;
  seen.add(path);
  try {
    const response=await fetch(new URL(path,base),{redirect:'manual'});
    assert.equal(response.status,200,`${path} HTTP status`);
    const html=await response.text();
    const lang=documentLanguage(path);
    const canonicalTag = html.match(/<link\b[^>]*rel="canonical"[^>]*>/i)?.[0];
    const siteOrigin = canonicalTag ? new URL(attr(canonicalTag,'href')[0],base).origin : new URL(base).origin;
    assert.match(html,new RegExp(`<html[^>]*lang="${lang}"`),`${path} document language`);
    if(path==='/cms') {
      // Authentication resolves in the browser. SSR intentionally sends its
      // localized live loading region; browser workflows check the login h1.
      assert.match(html,/<title>Moe Navigation Co\.,Ltd\.[^<]+<\/title>/,`${path} CMS title`);
      assert.match(html,/data-cms-language="en"/,`${path} English-default CMS locale`);
      assert.match(html,/data-loading-screen="cms"/,`${path} session loading screen`);
      assert.match(html,/role="status"[^>]*aria-live="polite"/,`${path} accessible session loading status`);
    }else assert.equal((html.match(/<h1(?:\s|>)/g)||[]).length,1,`${path} one primary heading`);
    assert.match(html,indexed && path!=='/cms' ? /<meta name="robots" content="index, follow"\s*\/>/ : /<meta name="robots" content="noindex, nofollow"\s*\/>/,`${path} indexing policy`);
    if (indexed && path !== '/cms') {
      assert.doesNotMatch(response.headers.get('x-robots-tag') || '', /\b(?:noindex|none)\b/i, `${path} HTTP indexing policy`);
    }
    if(path!=='/cms') {
      assert.match(html,/<link rel="canonical"/,`${path} canonical`);
      assert.match(html,/hrefLang="th"/,`${path} Thai alternate`);
      assert.match(html,/hrefLang="en"/,`${path} English alternate`);
      const english=lang==='th'?path.slice(3)||'/':path;
      const thai=english==='/'?'/th':`/th${english}`;
      assert.equal(linkPath(html,'canonical'),path,`${path} canonical path`);
      assert.equal(linkPath(html,'alternate','en'),english,`${path} English alternate path`);
      assert.equal(linkPath(html,'alternate','th'),thai,`${path} Thai alternate path`);
      assert.equal(linkPath(html,'alternate','x-default'),english,`${path} default alternate path`);
      const switchLabel = lang === 'th' ? 'เปลี่ยนเป็นภาษาอังกฤษ' : 'Switch to Thai';
      const switches = (html.match(/<a\b[^>]*>/gi) || []).filter(tag => attr(tag,'aria-label').includes(switchLabel));
      assert(switches.length, `${path} language switch present`);
      for (const link of switches) {
        assert.equal(attr(link,'href')[0], lang === 'th' ? english : thai, `${path} language switch destination`);
      }
      const shareImages = (html.match(/<meta\b[^>]*>/gi) || []).filter(tag => /(?:property="og:image"|name="twitter:image")/i.test(tag));
      for (const tag of shareImages) {
        const url = new URL(attr(tag, 'content')[0]);
        assert(url.origin === siteOrigin || url.origin === 'https://res.cloudinary.com', `${path} approved absolute social photo URL`);
        assert(!/\.(mp4|webm)$/i.test(url.pathname), `${path} social card must use a photograph or video poster`);
      }
      // Completed React streams include both the loading fallback and the
      // hidden replacement before browser scripts remove the fallback.
      const headers=sharedHeaderCount(html), fallbacks=completedHeaderFallbacks(html);
      assert(headers>=1&&headers<=2,`${path} bounded streamed shared headers`);
      assert.equal(headers-fallbacks,1,`${path} one shared header after completed loading fallback`);
    }
    const sourceSets = [...attr(html,'srcset'), ...attr(html,'imagesrcset')].flatMap(value => value
      .split(/,\s*(?=https?:\/\/|\/images\/|\/_next\/)/i)
      .map(candidate => candidate.trim().split(/\s+/)[0]));
    const mediaSources = [...['src','poster','content'].flatMap(name => attr(html,name)), ...sourceSets];
    const videoSources = new Set((html.match(/<video\b[^>]*>[\s\S]*?<\/video>/gi) || []).flatMap(video => attr(video, 'src')));
    for(let src of mediaSources) {
      if (src.startsWith('/_next/image?')) src = new URL(src,base).searchParams.get('url') || '';
      if(src.startsWith('/images/') || src.startsWith(siteOrigin+'/images/')) {
        const pathname = new URL(src,base).pathname;
        if (bundledVideos.has(pathname)) {
          assert(videoSources.has(src), `${path} bundled clips must be rendered as video`);
          continue;
        }
        assert(bundledPhotos.has(pathname),`${path} still references an unapproved local content image: ${pathname}`);
        bundledAssets.add(pathname);
      }
      if(src.startsWith('https://res.cloudinary.com/')) {
        const url=src;
        assert(!retiredCloudPhotos.has(cloudAssetKey(url)), `${path} still references a retired Cloudinary photo`);
        if (new URL(url).pathname.includes('/video/upload/') && /\.(mp4|webm)$/i.test(new URL(url).pathname)) {
          videoAssets.add(url);
          continue;
        }
        // Verify each original plus one responsive size, without generating every srcset derivative.
        const original=url.replace(/\/f_auto,q_auto:good,c_limit,w_\d+\//,'/');
        assets.add(original);
        if(url!==original) assets.add(original.replace('/image/upload/','/image/upload/f_auto,q_auto:good,c_limit,w_640/'));
      }
    }
    for(const link of attr(html,'href')) {
      if(!link.startsWith('/')||link.startsWith('/_next/')||link.includes('.')||link.startsWith('//'))continue;
      const pathname=new URL(link,base).pathname;
      if(!seen.has(pathname))queue.push(pathname);
    }
    if (path !== '/cms') checkPublicIcons(html, siteOrigin, path);
    if (indexed && (path === '/' || path === '/th')) checkHomepageIdentity(html, siteOrigin, path);
  }catch(error){errors.push(error.message);}
}
// Google extracts its favicon from the homepage head before any client scripts run.
const googlebot = 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
for (const path of ['/', '/th']) {
  try {
    const response = await fetch(new URL(path, base), { headers: { 'User-Agent': googlebot }, redirect: 'manual' });
    assert.equal(response.status, 200, `${path} Googlebot response`);
    const head = (await response.text()).match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
    assert(head, `${path} Googlebot document head`);
    checkPublicIcons(head, new URL(base).origin, `${path} Googlebot head`);
  } catch (error) { errors.push(error.message); }
}
try {
  const response = await fetch(new URL(faviconPath, base), { headers: { 'User-Agent': 'Googlebot-Image/1.0' }, redirect: 'manual' });
  assert.equal(response.status, 200, 'Public PNG favicon response');
  assert.match(response.headers.get('content-type') || '', /^image\/png(?:;|$)/i, 'PNG favicon content type');
  if (indexed) assert.doesNotMatch(response.headers.get('x-robots-tag') || '', /\b(?:noindex|noimageindex|none)\b/i, 'PNG favicon crawler header');
  const png = Buffer.from(await response.arrayBuffer());
  assert(png.length >= 33 && png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'PNG favicon file signature');
  assert.equal(png.readUInt32BE(8), 13, 'PNG IHDR length');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR', 'PNG favicon image header');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [192, 192], 'PNG favicon pixel dimensions');
} catch (error) { errors.push(error.message); }
for(const path of [...assets,...bundledAssets]) {
  try{const response=await fetchHeaders(new URL(path,base));assert.equal(response.status,200,`${path} available`);assert.match(response.headers.get('content-type')||'',/^image\//,`${path} image content type`);}catch(error){errors.push(error.message);}
}
for (const url of videoAssets) {
  try {
    const response = await fetchHeaders(new URL(url, base), { method: 'HEAD' });
    assert.equal(response.status, 200, `${url} available`);
    assert.match(response.headers.get('content-type') || '', /^video\//, `${url} video content type`);
  } catch (error) { errors.push(error.message); }
}
for(const path of ['/missing-page','/th/missing-page','/about/unsupported','/th/routes/unsupported']){
  try{assert.equal((await fetchHeaders(new URL(path,base),{redirect:'manual'})).status,404,`${path} 404`);}catch(error){errors.push(error.message);}
}
for(const [path,target] of [['/en','/'],['/en/fleet?campaign=legacy','/fleet?campaign=legacy']]){
  try{
    const response=await fetchHeaders(new URL(path,base),{redirect:'manual'});
    assert.equal(response.status,308,`${path} permanent English redirect`);
    const actual=new URL(response.headers.get('location'),base);
    assert.equal(actual.pathname+actual.search,target,`${path} redirect destination`);
  }catch(error){errors.push(error.message);}
}
try{
  const response=await fetchHeaders(new URL('/?campaign=return',base),{redirect:'manual',headers:{Cookie:'moe-public-language=th'}});
  assert.equal(response.status,307,'Remembered Thai homepage redirect is temporary');
  const target=new URL(response.headers.get('location'),base);
  assert.equal(target.pathname+target.search,'/th?campaign=return','Remembered homepage preserves query');
  assert.match(response.headers.get('cache-control')||'',/no-store/i,'Language preference redirect is not cached');
}catch(error){errors.push(error.message);}
const robots = await (await fetch(new URL('/robots.txt',base))).text();
if (indexed) {
  assert.match(robots, /^Allow: \/\s*$/im);
  assert.doesNotMatch(robots, /^Disallow: \/(?:\s*$|(?:en\/|th\/)?cms)/im);
  assert.match(robots, /^Disallow: \/api\/\s*$/im);
  assert.equal(robots.match(/^Sitemap:\s*(\S+)/im)?.[1], new URL('/sitemap.xml',base).href);
} else {
  assert.match(robots, /^Disallow: \/\s*$/im);
}
assert.match(await (await fetch(new URL('/sitemap.xml',base))).text(),/<xhtml:link/);
if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else{console.log(`PASS: ${seen.size} linked routes, ${assets.size} Cloudinary image URLs (originals and responsive deliveries), ${bundledAssets.size} approved bundled images, ${videoAssets.size} video files, localized HTML/metadata/navigation, 4 invalid routes, legacy and preference redirects, robots and sitemap.`);}
