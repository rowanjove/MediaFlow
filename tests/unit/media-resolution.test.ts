import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderRouter } from '../../worker/core/router';
import { identifyPlatform } from '../../worker/core/detector';
import { CobaltProvider } from '../../worker/providers/cobalt/provider';
import { TwitterProvider } from '../../worker/providers/native/twitter';
import { YoutubeNativeProvider } from '../../worker/providers/native/youtube';
import { XiaohongshuProvider } from '../../worker/providers/native/xiaohongshu';
import { extendedProviders } from '../../worker/providers/native/extended';
import { verifyMedia } from '../live/media';

const ctx = { signal: new AbortController().signal, requestId: 'test', env: {} };
const input = (rawInput: string) => {
  const url = new URL(rawInput);
  return { url, rawInput, ...identifyPlatform(url) };
};
const parse = (s: string) => {
  const req = input(s);
  return extendedProviders.find(p => p.supports(req.platform))!.parse(req, ctx);
};
afterEach(() => vi.unstubAllGlobals());

describe('public player responses', () => {
  it('retries a transient connection error once but never retries an HTTP denial', async () => {
    const get = vi.fn().mockRejectedValueOnce({ cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })
      .mockResolvedValueOnce(Response.json({ data: { moment: { videoInfo: {
        definitions: [{ url: 'https://cdn.huya.com/video.mp4' }],
      } } } })).mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', get);
    const url = 'https://v.huya.com/play/928604826.html';
    expect((await parse(url)).media).toHaveLength(1);
    await expect(parse(url)).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
    expect(get).toHaveBeenCalledTimes(3);
  });
  it('distinguishes a denied XPC page from a page missing structured data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<title>请求已被阻断</title>'))
      .mockResolvedValueOnce(new Response('<title>作品页</title>')));
    const url = 'https://www.xinpianchang.com/a123';
    await expect(parse(url)).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
    await expect(parse(url)).rejects.toMatchObject({ code: 'PARSE_FAILED' });
  });
  it('recognizes the current Pear link and rejects a removed article', async () => {
    const get = vi.fn(async () => Response.json({ resultCode: '5', resultMsg: '该文章已经下线！' }));
    vi.stubGlobal('fetch', get);
    await expect(parse('https://www.pearvideo.com/video_1808520')).rejects.toMatchObject({ code: 'CONTENT_NOT_FOUND' });
    expect(get).toHaveBeenCalledWith(expect.stringContaining('contId=1808520&'), expect.anything());
  });
  it('uses the public XPC player metadata and skips inaccessible qualities', async () => {
    const video = { isNewModServer: true, appKey: 'app', vid: 'testId', token: 'short+term', expiredAt: 123 };
    const html = '<script id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps: {
      detail: { video, title: 'Test' },
    } } }) + '</script>';
    const get = vi.fn().mockResolvedValueOnce(new Response(html)).mockResolvedValueOnce(Response.json({
      data: { mid: video.vid, private: 0, resource: { progressive: [
        { url: '', profile: '1080p' }, { url: 'https://cdn.xpccdn.com/a.mp4', profile: '720p' },
      ] } },
    }));
    vi.stubGlobal('fetch', get);
    const result = await parse('https://www.xinpianchang.com/a123');
    expect(result.media.map(m => m.quality)).toEqual(['720p']);
    const api = new URL(get.mock.calls[1][0]);
    expect(api.hostname).toBe('mod-api.xinpianchang.com');
    expect(api.searchParams.get('expiredAt')).toBe('123');
    expect(api.searchParams.get('token')).toBe(video.token);
    expect(get.mock.calls[1][1].redirect).toBe('manual');
    expect(get.mock.calls[1][1].headers.Origin).toBe('https://www.xinpianchang.com');
    expect(JSON.stringify(result)).not.toContain(video.token);
  });
  it('does not parse an app-only placeholder as a Meipai video', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<div id="detailVideo"><p>请打开美拍APP查看~</p></div>')));
    await expect(parse('https://www.meipai.com/media/123')).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
  });
  it('uses a public HTML video source when present', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<video><source src="https://cdn.meitudata.com/v.mp4?a=1&amp;b=2"></video>')));
    expect((await parse('https://www.meipai.com/media/123')).media[0].url).toContain('?a=1&b=2');
  });
  it('retains signed queries and never succeeds with an empty gallery', async () => {
    const url = 'https://sns.xhscdn.com/a.jpg?expires=123&sign=test';
    for (const imageList of [[{ urlDefault: url }], [{}]]) {
      const state = { note: { note: { noteId: 'abc', imageList } } };
      vi.stubGlobal('fetch', vi.fn(async () => new Response('<script>window.__INITIAL_STATE__=' + JSON.stringify(state) + '</script>')));
      const req = new XiaohongshuProvider().parse(input('https://www.xiaohongshu.com/explore/abc'), ctx);
      if ('urlDefault' in imageList[0]) expect((await req).media[0].url).toBe(url);
      else await expect(req).rejects.toMatchObject({ code: 'PARSE_FAILED' });
    }
  });
});

describe('optional international backends', () => {
  const post = input('https://x.com/author/status/1234?private=never-forward');
  it('preserves the native error when no backend is configured, even after circuit opening', async () => {
    const router = new ProviderRouter();
    router.register(new TwitterProvider());
    router.register(new CobaltProvider());
    const get = vi.fn(async () => new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', get);
    for (let i = 0; i < 4; i++) {
      await expect(router.parse(post, ctx)).rejects.toMatchObject({ code: 'UPSTREAM_BLOCKED' });
    }
    expect(get).toHaveBeenCalledTimes(4);
  });
  it.each(['https://video.twimg.com/ok.mp4', 'https://video.twimg.com.evil.test/v.mp4'])('restricts FxEmbed responses to matching CDN origins: %s', async url => {
    const get = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ tweet: { id: '1234', media: { all: [{ type: 'video', url }] } } }));
    vi.stubGlobal('fetch', get);
    const req = new TwitterProvider().parse(post, { ...ctx, env: { ENABLE_FXEMBED: '1' } });
    if (url.includes('evil')) await expect(req).rejects.toMatchObject({ code: 'PARSE_FAILED' });
    else expect((await req).media[0].url).toBe(url);
    expect(get.mock.calls[1][0]).toBe('https://api.fxtwitter.com/i/status/1234');
    expect(get.mock.calls[1][1].redirect).toBe('manual');
    expect(JSON.stringify(get.mock.calls[1])).not.toContain('never-forward');
  });
  it('keeps YouTube login restrictions visible and rejects audio-only streams', async () => {
    const req = input('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    for (const restricted of [true, false]) {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json({
        playabilityStatus: { status: restricted ? 'LOGIN_REQUIRED' : 'OK' },
        streamingData: { adaptiveFormats: [{ mimeType: 'audio/mp4', url: 'https://cdn.googlevideo.com/a' }] },
      })));
      await expect(new YoutubeNativeProvider().parse(req, ctx)).rejects.toMatchObject({
        code: restricted ? 'COOKIE_REQUIRED' : 'PARSE_FAILED',
      });
    }
  });
});

describe('live media checks', () => {
  const media = { type: 'video' as const, url: 'https://video.twimg.com/v.mp4' };
  it('rejects HTML, short reads, redirects and untrusted origins', async () => {
    const get = vi.fn().mockResolvedValueOnce(new Response('<html>'.repeat(100)))
      .mockResolvedValueOnce(new Response('1234ftypisom'))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'http://localhost' } }));
    vi.stubGlobal('fetch', get);
    for (let i = 0; i < 3; i++) await expect(verifyMedia('twitter', [media], '')).rejects.toThrow();
    await expect(verifyMedia('twitter', [{ ...media, url: 'https://twimg.com.evil.test/' }], '')).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(3);
  });
  it('requires both DASH tracks and checks both headers', async () => {
    const source = 'https://www.bilibili.com/video/BV1Gb8d6dEJB';
    const v = { ...media, url: 'https://cdn.bilivideo.com/video', filename: 'track.m4s' };
    const get = vi.fn(async () => new Response(new TextEncoder().encode('1234ftypiso5' + '0'.repeat(1012)), { status: 206 }));
    vi.stubGlobal('fetch', get);
    await expect(verifyMedia('bilibili', [v], source)).rejects.toThrow('audio');
    await verifyMedia('bilibili', [v, { type: 'audio', url: 'https://cdn.bilivideo.com/audio' }], source);
    expect(get).toHaveBeenCalledTimes(2);
  });
});
