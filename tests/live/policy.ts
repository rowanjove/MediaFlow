// Only built-in public probes use this policy. Operator-provided samples stay strict.
export function warningReason(
  platform: string,
  code: string,
  message: string,
  hosted: boolean,
  cobaltConfigured: boolean
): string | undefined {
  if (!hosted) return;
  if (platform === 'bilibili' && code === 'UPSTREAM_BLOCKED' &&
      /HTTP (403|412|429)\b/.test(message)) return 'access-limited';
  if (['xiaohongshu', 'meipai'].includes(platform) && code === 'UPSTREAM_BLOCKED' &&
      message.includes('仅允许在应用内查看')) return 'app-only';
  if (platform === 'xiaohongshu' && code === 'UPSTREAM_BLOCKED' &&
      message.includes('返回应用或登录限制页')) return 'access-limited';
  if (platform === 'xiaohongshu' && code === 'CONTENT_NOT_FOUND' &&
      message.includes('返回 404 提示页')) return 'upstream-404';
  if (platform === 'youtube' && !cobaltConfigured && code === 'COOKIE_REQUIRED' &&
      message.includes('YouTube 要求登录或人机验证')) return 'login-required';
  if (platform === 'weibo' && code === 'COOKIE_REQUIRED') return 'login-required';
  if (['weibo', 'lishipin', 'xiaohongshu'].includes(platform) &&
      code === 'PARSE_FAILED' && /(?:^|: )fetch failed$/i.test(message)) return 'network';
}
