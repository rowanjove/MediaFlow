import { appendFileSync } from 'node:fs';
import { verifyMedia } from './media';
import { warningReason } from './policy';
import { describe, it, expect, vi } from 'vitest';
import worker from '../../worker/index';

const enabled =
  process.env.RUN_LIVE_PARSE === '1' || process.env.npm_lifecycle_event === 'test:live';

const cases: Array<{ platform: string; url: string; mustSucceed?: boolean }> = [
  { platform: 'douyin', url: 'https://v.douyin.com/RdT8EVMUD8Q/', mustSucceed: true },
  { platform: 'bilibili', url: 'https://b23.tv/xlg2vP0', mustSucceed: true },
  // Public example listed by https://news.xjtu.edu.cn/info/1219/235513.htm
  { platform: 'xiaohongshu', url: 'https://xhslink.cn/o/8KUUva15p82', mustSucceed: true },
  { platform: 'qsmusic', url: 'https://qishui.douyin.com/s/iXfucf4F/', mustSucceed: true },
  { platform: 'twitter', url: 'https://x.com/AYi_AInotes/status/2094403099234386187', mustSucceed: true },
  { platform: 'lishipin', url: 'https://www.pearvideo.com/video_1808520', mustSucceed: true },
  { platform: 'weibo', url: 'https://weibo.com/1956700750/5338266484347047', mustSucceed: true },
  { platform: 'haokan', url: 'https://haokan.baidu.com/v?vid=3321366250719491589', mustSucceed: true },
  { platform: 'acfun', url: 'https://www.acfun.cn/v/ac48831564', mustSucceed: true },
  { platform: 'huya', url: 'https://v.huya.com/play/928604826.html', mustSucceed: true },
  { platform: 'youtube', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', mustSucceed: true },
  { platform: 'weibo', url: 'https://video.weibo.com/show?fid=1034:5336294365265960' },
  { platform: 'xinpianchang', url: 'https://www.xinpianchang.com/a13813473', mustSucceed: true },
  { platform: 'meipai', url: 'https://www.meipai.com/media/6961962339685660636', mustSucceed: true },
];

async function parse(url: string) {
  const req = new Request('http://localhost/api/v1/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify({ url }),
  });
  const res = await worker.fetch(
    req,
    {
      ENABLE_FXEMBED: '1',
      COBALT_PRIMARY_URL: process.env.COBALT_PRIMARY_URL || '',
      COBALT_API_KEY: process.env.COBALT_API_KEY || '',
      RATE_LIMIT_COUNT: '1000',
    },
    {} as any
  );
  return (await res.json()) as any;
}

describe.skipIf(!enabled)('真实链接冒烟', () => {
  for (const [index, { platform, url, mustSucceed }] of cases.entries()) {
    const label = platform + ' #' + (index + 1);
    it(label, async (ctx) => {
      // Public probes only. Report stage and transport error, never URLs, keys or upstream text.
      const request = globalThis.fetch;
      const trace = vi.spyOn(globalThis, 'fetch').mockImplementation(async (resource, init) => {
        const host = new URL(resource instanceof Request ? resource.url : String(resource)).hostname;
        const stage = host === 'mod-api.xinpianchang.com' ? 'player' :
          host === 'api.fxtwitter.com' ? 'fxembed' : 'source';
        try {
          const response = await request(resource, init);
          console.log(JSON.stringify({ platform, stage, status: response.status }));
          if (platform === 'xinpianchang' && stage === 'source' && response.ok) {
            const text = await response.clone().text();
            console.log(JSON.stringify({ platform, pageLength: text.length,
              next: text.includes('__NEXT_DATA__'), hasArticle: text.includes('media_play_token'),
              accessPage: /请求已被阻断|Web应用防火墙|Access Denied|Request blocked|安全访问验证/i.test(text),
              login: /\/login\b/.test(new URL(response.url).pathname) }));
          }
          return response;
        } catch (err: any) {
          const cause = String(err?.cause?.code || err?.name);
          console.log(JSON.stringify({ platform, stage, transport: /^[A-Z_0-9]{2,45}$/.test(cause) ? cause : 'network' }));
          throw err;
        }
      });
      const data = await parse(url).finally(() => trace.mockRestore());
      expect(data.requestId).toBeTruthy();
      expect(data.platform).toBe(platform);
      expect(typeof data.success).toBe('boolean');
      if (data.success) {
        expect(Array.isArray(data.media)).toBe(true);
        expect(data.media.length).toBeGreaterThan(0);
        expect(data.media[0].url).toMatch(/^https?:\/\//);
        const checked = await verifyMedia(platform, data.media, data.source?.canonicalUrl);
        if (checked && process.env.LIVE_VERIFIED_FILE) {
          appendFileSync(process.env.LIVE_VERIFIED_FILE, JSON.stringify([label, data.media.length]) + '\n');
        }
        console.log(JSON.stringify({ platform, ok: true, media: data.media.length }));
        return;
      }

      const code = data.error?.code;
      expect(code).toMatch(/^[A-Z_]{1,60}$/);
      expect(typeof data.error.message).toBe('string');
      const reason = warningReason(platform, code, data.error.message,
        process.env.LIVE_HOSTED_PROBES === '1', Boolean(process.env.COBALT_PRIMARY_URL?.trim()));
      const optional = !mustSucceed && [
        'PARSE_FAILED', 'UPSTREAM_BLOCKED', 'CONTENT_NOT_FOUND', 'COOKIE_REQUIRED',
        'UPSTREAM_TIMEOUT', 'RATE_LIMITED', 'PRIVATE_CONTENT', 'PROVIDER_UNAVAILABLE',
      ].includes(code);
      const diagnostic = new Map([
        ['新片场页面无数据', 'missing-page-data'],
        ['未获得当前作品的公开播放数据', 'player-mismatch'],
        ['未找到新片场视频', 'no-renditions'],
        ['新片场未返回可用流地址', 'no-public-urls'],
      ]).get(data.error.message);
      console.log(JSON.stringify({ platform, ok: false, code, reason, diagnostic, required: !!mustSucceed }));
      if (!reason && !optional) expect.fail(label + ' failed: ' + code);

      // Distinguish a skipped probe from a successful media extraction in both reports.
      const detail = code + ' / ' + (reason || 'optional');
      if (process.env.GITHUB_ACTIONS === 'true') {
        // The workflow emits annotations from this file, outside Vitest output capture.
        if (process.env.LIVE_WARNINGS_FILE) {
          appendFileSync(process.env.LIVE_WARNINGS_FILE, JSON.stringify([label, detail]) + '\n');
        }
      }
      ctx.skip(detail);
    }, 45000);
  }
});
