// FanGraphs headshots for /fg-photos/<file>.
// A plain vercel.json rewrite forwards the visitor's User-Agent, and images.fangraphs.com
// (Cloudflare) answers 403 to every Chrome UA (desktop Windows/Mac and Android) while
// letting Safari/iPhone and Firefox through, so the photos showed on phones but not on
// most computers. This fetches with a neutral UA instead and caches the result.
export const config = { runtime: 'edge' };

const UA = 'ptet-photos/1.0';

export default async function handler(req) {
  const file = new URL(req.url).searchParams.get('path') || '';
  // Only plain image file names (nobg_small_123.png, etc.): no folders, no other hosts.
  if (!/^[\w.-]+\.(png|jpe?g|webp)$/i.test(file)) return new Response('bad path', { status: 400 });

  const up = await fetch(`https://images.fangraphs.com/${file}`, {
    headers: { 'user-agent': UA, accept: 'image/*,*/*;q=0.8' },
  });
  if (!up.ok) {
    return new Response(null, { status: up.status, headers: { 'cache-control': 'public, max-age=300' } });
  }
  return new Response(up.body, {
    status: 200,
    headers: {
      'content-type': up.headers.get('content-type') || 'image/png',
      'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      'access-control-allow-origin': '*',
    },
  });
}
