import { describe, expect, it } from 'vitest';
import { warningReason } from '../live/policy';

describe('public live probe policy', () => {
  it.each([
    ['bilibili', 'UPSTREAM_BLOCKED', 'B站 API 请求受阻 HTTP 412'],
    ['xiaohongshu', 'UPSTREAM_BLOCKED', '小红书仅允许在应用内查看此内容'],
    ['youtube', 'COOKIE_REQUIRED', 'YouTube 要求登录或人机验证'],
    ['meipai', 'UPSTREAM_BLOCKED', '美拍仅允许在应用内查看此内容'],
    ['xiaohongshu', 'CONTENT_NOT_FOUND', '小红书返回 404 提示页，无法确认笔记状态'],
    ['xiaohongshu', 'UPSTREAM_BLOCKED', '小红书返回应用或登录限制页'],
    ['weibo', 'COOKIE_REQUIRED', 'login'],
    ['weibo', 'PARSE_FAILED', '所有解析尝试均未成功: fetch failed'],
    ['lishipin', 'PARSE_FAILED', 'fetch failed'],
    ['xiaohongshu', 'PARSE_FAILED', '所有解析尝试均未成功: fetch failed'],
  ])('warns only for identified hosted limits on %s', (platform, code, message) => {
    expect(warningReason(platform, code, message, true, false)).toBeTruthy();
    expect(warningReason(platform, code, message, false, false)).toBeUndefined();
    expect(warningReason(platform, 'INTERNAL_ERROR', message, true, false)).toBeUndefined();
  });
  it.each([
    ['bilibili', 'UPSTREAM_BLOCKED', 'HTTP 500'],
    ['xiaohongshu', 'CONTENT_NOT_FOUND', 'deleted'],
    ['xiaohongshu', 'PARSE_FAILED', '小红书页面状态数据 JSON 反序列化失败'],
    ['weibo', 'PARSE_FAILED', 'empty media'],
    ['lishipin', 'PARSE_FAILED', '梨视频数据缺失'],
    ['douyin', 'PARSE_FAILED', 'fetch failed'],
    ['twitter', 'PARSE_FAILED', '需要自建 Cobalt'],
    ['youtube', 'COOKIE_REQUIRED', 'YouTube 要求登录或人机验证'],
    ['meipai', 'PARSE_FAILED', '无法解析美拍视频参数'],
  ])('preserves strict failures for %s with configured endpoints', (platform, code, message) => {
    expect(warningReason(platform, code, message, true, true)).toBeUndefined();
  });
});
