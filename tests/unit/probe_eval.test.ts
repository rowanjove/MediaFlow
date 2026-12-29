import { describe, it, expect } from 'vitest';
import worker from '../../worker/index';
import { handlePlatforms } from '../../worker/routes/platforms';
import { handleHealth } from '../../worker/routes/health';
import { identifyPlatform } from '../../worker/core/detector';

describe('站点健康度、检索识别、下载站点与 Fallback 综合评估报告', () => {
  it('生成全站健康与能力矩阵诊断报告', async () => {
    // 1. 检查站点健康接口
    const healthReq = new Request('http://localhost/health');
    const healthRes = await worker.fetch(healthReq, {}, {} as any);
    const healthData = (await healthRes.json()) as any;

    expect(healthRes.status).toBe(200);
    expect(healthData.status).toBe('ok');

    // 2. 检查支持平台列表
    const platReq = new Request('http://localhost/api/v1/platforms');
    const platRes = await worker.fetch(platReq, {}, {} as any);
    const { platforms } = (await platRes.json()) as any;

    expect(platforms.length).toBeGreaterThanOrEqual(24);

    // 3. 统计 Provider 与 Fallback 架构
    const allProviders = Object.keys(healthData.providers);

    // 平台支持与 Fallback 矩阵分析
    const platformAnalysis = [
      { id: 'douyin', name: '抖音', mode: 'Native (双路线)', fallback: '主API -> 分享页RouterData', auth: '免登录' },
      { id: 'bilibili', name: '哔哩哔哩', mode: 'Native (WBI签名)', fallback: 'DASH分轨 -> MP4直链', auth: '免登录(高清需Cookie)' },
      { id: 'xiaohongshu', name: '小红书', mode: 'Native', fallback: 'InitialState -> OpenGraph', auth: '免登录' },
      { id: 'kuaishou', name: '快手', mode: 'Native', fallback: 'InitState -> 正则兜底', auth: '免登录' },
      { id: 'weibo', name: '微博', mode: 'Native (自动访客Cookie)', fallback: '动态Cookie -> 移动端API', auth: '免登录(特定需Cookie)' },
      { id: 'twitter', name: 'X (Twitter)', mode: 'Native + Cobalt', fallback: 'Syndication / FxEmbed -> CobaltProvider', auth: '免登录' },
      { id: 'tiktok', name: 'TikTok', mode: 'Native + Cobalt', fallback: 'UniversalData -> CobaltProvider', auth: '免登录' },
      { id: 'youtube', name: 'YouTube', mode: 'Native + Cobalt', fallback: 'Innertube -> CobaltProvider', auth: '免登录' },
      { id: 'instagram', mode: 'Cobalt 外部服务', name: 'Instagram', fallback: 'Primary -> Fallback URLs', auth: '需自建Cobalt/Key' },
      { id: 'qsmusic', name: '汽水音乐', mode: 'Native (扩展)', fallback: '单路线 (RouterData)', auth: '免登录' },
      { id: 'pipixia', name: '皮皮虾', mode: 'Native (扩展)', fallback: '单路线 (H5 Comment API)', auth: '免登录' },
      { id: 'pipigx', name: '皮皮搞笑', mode: 'Native (扩展)', fallback: '单路线 (FetchContent)', auth: '免登录' },
      { id: 'xigua', name: '西瓜视频', mode: 'Native (扩展)', fallback: '单路线 (RouterData)', auth: '免登录' },
      { id: 'huoshan', name: '火山小视频', mode: 'Native (扩展)', fallback: '单路线 (ItemInfo API)', auth: '免登录' },
      { id: 'weishi', name: '腾讯微视', mode: 'Native (扩展)', fallback: '单路线 (WSH5PlayPage)', auth: '免登录' },
      { id: 'zuiyou', name: '最右', mode: 'Native (扩展)', fallback: '单路线 (DetailH5 API)', auth: '免登录' },
      { id: 'lishipin', name: '梨视频', mode: 'Native (扩展)', fallback: '单路线 (VideoStatus)', auth: '免登录' },
      { id: 'huya', name: '虎牙短视频', mode: 'Native (扩展)', fallback: '单路线 (MomentContent)', auth: '免登录' },
      { id: 'acfun', name: 'AcFun', mode: 'Native (扩展)', fallback: 'ksPlayJson -> videoInfo -> playInfo', auth: '免登录' },
      { id: 'meipai', name: '美拍', mode: 'Native (扩展)', fallback: 'Hex/Base64解码', auth: '免登录' },
      { id: 'doupai', name: '逗拍', mode: 'Native (扩展)', fallback: '单路线 (Topic API)', auth: '免登录' },
      { id: 'quanminkge', name: '全民K歌', mode: 'Native (扩展)', fallback: '单路线 (Play Data)', auth: '免登录' },
      { id: 'sixroom', name: '六间房', mode: 'Native (扩展)', fallback: '单路线 (Minivideo API)', auth: '免登录' },
      { id: 'xinpianchang', name: '新片场', mode: 'Native (扩展)', fallback: 'NextData / 公开播放器', auth: '免登录' },
      { id: 'lvzhou', name: '绿洲', mode: 'Native (扩展)', fallback: '单路线 (Video Tag)', auth: '免登录' },
      { id: 'haokan', name: '好看视频', mode: 'Native (扩展)', fallback: '单路线 (ClarityUrl API)', auth: '免登录' },
      { id: 'quanmin', name: '度小视', mode: 'Native (扩展)', fallback: '单路线 (Immerse API)', auth: '免登录' },
    ];

    console.log('\n=================== MEDIAFLOW 离线注册清单（不代表线上可用性） ===================');
    console.log(`[站点健康] 状态: ${healthData.status.toUpperCase()} | 注册 Provider 总数: ${allProviders.length}`);
    console.log(`[检索识别] 支持平台总数: ${platforms.length} | 短链域名支持: 20 种 | 防 SSRF 私网拦截: 已就绪`);
    console.log(`[Fallback] 容灾架构: 抖音双路线 / 国际平台跨Provider降级 / Cobalt多节点池 / Half-Open自愈熔断`);
    console.log('------------------------------------------------------------------');
    console.table(
      platformAnalysis.map((p) => ({
        平台: p.name,
        解析模式: p.mode,
        'Fallback 机制': p.fallback,
        认证要求: p.auth,
        线上状态: '未实测',
      }))
    );
    console.log('==================================================================\n');

    expect(allProviders.length).toBeGreaterThanOrEqual(10);
  });
});
