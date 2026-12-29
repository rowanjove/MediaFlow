import { isDomainMatch } from '../../worker/core/security';
import type { MediaResource } from '../../worker/schemas/result';

// Restrict outbound requests to known CDNs for the public samples. Never fetch
// arbitrary parse results, follow redirects, or print signed URLs in Actions.
const domains: Record<string, string[]> = {
  twitter: ['twimg.com'], lishipin: ['pearvideo.com'], bilibili: ['bilivideo.com', 'bilivideo.cn'],
  xinpianchang: ['xpccdn.com'], xiaohongshu: ['xhscdn.com'], meipai: ['meitudata.com'],
  youtube: ['googlevideo.com'],
};

export function mediaHeader(bytes: Uint8Array, kind: MediaResource['type']): boolean {
  if (bytes.length < 32) return false;
  const tag = (at: number, n = 4) => String.fromCharCode(...bytes.slice(at, at + n));
  if (kind === 'image') {
    return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
      (bytes[0] === 0x89 && tag(1, 3) === 'PNG') || tag(0, 3) === 'GIF' ||
      (tag(0) === 'RIFF' && tag(8) === 'WEBP') ||
      (tag(4) === 'ftyp' && /^(avif|avis|heic|mif1)$/.test(tag(8)));
  }
  return tag(4) === 'ftyp' && /^(iso.|mp4.|avc1|dash|M4A |M4V |MSNV)/.test(tag(8));
}

export async function verifyMedia(platform: string, items: MediaResource[], canonical: string) {
  if (!domains[platform]) return false;
  if (!items.length || items.length > 32) throw new Error('Unexpected resource count');
  if (platform === 'bilibili' && (!items.some(m => m.type === 'video') ||
      (items.some(m => m.filename?.endsWith('.m4s')) && !items.some(m => m.type === 'audio')))) {
    throw new Error('Missing video or DASH audio');
  }
  if (['youtube', 'meipai', 'xinpianchang', 'lishipin'].includes(platform) &&
      !items.some(m => m.type === 'video')) throw new Error('Expected video');
  for (const item of items) {
    let url: URL;
    try { url = new URL(item.url); } catch { throw new Error('Malformed media URL'); }
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !domains[platform].some(host => isDomainMatch(url.hostname, host))) {
      throw new Error('Media origin outside probe allowlist');
    }
    const headers: Record<string, string> = { Range: 'bytes=0-1023' };
    if (platform === 'bilibili') {
      if (!/^https:\/\/www\.bilibili\.com\/video\/(?:BV\w+|av\d+)$/.test(canonical)) {
        throw new Error('Invalid Bilibili source');
      }
      headers.Referer = canonical;
    }
    const response = await fetch(url.href, {
      signal: AbortSignal.timeout(10000), redirect: 'manual', headers,
    }).catch(() => { throw new Error('Media request failed'); });
    const reader = response.body?.getReader();
    try {
      if (![200, 206].includes(response.status) || !reader) throw new Error('Media HTTP ' + response.status);
      const type = response.headers.get('content-type') || '';
      if (/^(text\/|application\/(?:json|xml))/i.test(type)) throw new Error('Non-media response');
      const head = new Uint8Array(1024);
      let used = 0;
      while (used < head.length) {
        const chunk = await reader.read().catch(() => { throw new Error('Media stream unavailable'); });
        if (chunk.done) break;
        const bytes = chunk.value.subarray(0, head.length - used);
        head.set(bytes, used);
        used += bytes.length;
      }
      if (used < 256 || !mediaHeader(head, item.type)) throw new Error('Truncated or invalid media header');
      console.log(JSON.stringify({ platform, type: item.type, http: response.status, bytes: used,
        sourceProvided: Boolean(headers.Referer) }));
    } finally {
      await reader?.cancel().catch(() => {});
    }
  }
  return true;
}
