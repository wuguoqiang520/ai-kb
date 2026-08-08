/**
 * 天气与位置 API
 *
 * 【定位策略】不再依赖用户端请求 IP（本地开发是 127.0.0.1 无法定位），
 * 改为"服务端出口 IP 定位"——直接让 ip-api.com / 太平洋 whois 按我们服务器的请求 IP 识别中文城市。
 * 这样本地开发（你在家/公司）和部署到公网服务器都能拿到正确的中文城市名。
 *
 * 数据源：
 * 1. 中文位置：ip-api.com/json/  (lang=zh-CN，返回中文 regionName / city)
 *    —— 故障兜底：太平洋 whois.pconline.com.cn/ipJson.jsp (国内、免 Key、纯中文)
 * 2. 天气：wttr.in (免费、免 Key)，天气描述完整翻译为中文
 *
 * 返回格式：{ success, city, region, temp, desc, humidity, feelsLike }
 */
import { defineEventHandler } from 'h3'

/** 英文天气描述 → 中文映射（比较时先归一化） */
const weatherDescMap: Record<string, string> = {
  'sunny': '晴', 'clear': '晴',
  'partly cloudy': '多云', 'cloudy': '阴', 'overcast': '阴',
  'mist': '薄雾', 'fog': '雾', 'foggy': '雾',
  'patchy rain possible': '局部可能有雨',
  'patchy rain nearby': '附近局部有雨',
  'light rain': '小雨', 'light drizzle': '小雨', 'patchy light rain': '小雨',
  'light rain shower': '小阵雨',
  'moderate rain': '中雨', 'moderate rain at times': '间歇性中雨', 'rain': '雨',
  'heavy rain': '大雨', 'torrential rain shower': '暴雨', 'heavy rain at times': '间歇性大雨',
  'light sleet': '小冰雨', 'moderate or heavy sleet': '冰雨',
  'light snow': '小雪', 'moderate snow': '中雪', 'heavy snow': '大雪', 'snow': '雪',
  'patchy light snow': '局部小雪', 'patchy moderate snow': '局部中雪', 'patchy heavy snow': '局部大雪',
  'ice pellets': '冰粒', 'light showers of ice pellets': '小冰粒',
  'moderate or heavy showers of ice pellets': '强冰粒',
  'thunder': '雷暴', 'thunderstorm': '雷雨', 'thundery showers': '雷阵雨',
  'patchy light rain with thunder': '雷伴小雨',
  'moderate or heavy rain with thunder': '雷伴大雨',
  'patchy light snow with thunder': '雷伴小雪',
  'moderate or heavy snow with thunder': '雷伴大雪',
  'blowing snow': '飘雪', 'blizzard': '暴风雪',
  'freezing fog': '冻雾', 'freezing drizzle': '冻毛毛雨',
  'heavy freezing drizzle': '强冻毛毛雨',
  'light freezing rain': '小冻雨', 'moderate or heavy freezing rain': '强冻雨',
}

/** 天气描述翻译：归一化空格+大小写后查表 */
function translateWeather(desc: string): string {
  const key = (desc || '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (!key) return ''
  return weatherDescMap[key] || desc
}

/** 兜底：从 wttr.in 返回的 addr 英文描述中提取信息（仅极端 fallback） */

export default defineEventHandler(async () => {
  try {
    let city = ''
    let region = ''

    // ────────────── 1. 定位中文城市（服务端出口 IP）──────────────
    try {
      // 直接请求 ip-api.com/json/ 不传具体 IP → 对方按我们的出口 IP 定位
      const locRes = await fetch(
        'http://ip-api.com/json/?lang=zh-CN&fields=status,regionName,city,country',
        { cache: 'no-store' }
      )
      const locData = await locRes.json() as any
      if (locData.status === 'success') {
        city = locData.city || ''
        region = locData.regionName || ''
      }
    } catch (_) {
      // 失败不抛，立即用国内太平洋接口兜底（UTF-8 JSON 格式）
      try {
        const buf = await fetch(
          'https://whois.pconline.com.cn/ipJson.jsp?json=true',
          { cache: 'no-store' }
        ).then(r => r.arrayBuffer())
        // 太平洋接口返回 GBK，用 TextDecoder 解码
        let text: string
        try {
          text = new TextDecoder('gbk').decode(new Uint8Array(buf))
        } catch (_) {
          text = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf))
        }
        const d = JSON.parse(text)
        city = d.city || ''
        region = d.pro || ''
      } catch (__) { /* 两个定位接口都挂了，稍后再兜底 */ }
    }

    // 最后兜底：省 + 市拼接时去掉重复（例如 city 已有"广州"，region 已有"广东"）
    if (!city) city = '本地'

    // ────────────── 2. 查天气（用中文城市名，wttr.in 可以识别绝大部分国内城市中文名）──────────────
    let temp: string | null = null
    let desc: string | null = null
    let humidity: string | null = null
    let feelsLike: string | null = null

    try {
      // wttr.in 支持中文名，如 "广州市" 它内部会先做 geocoding
      const url = `https://wttr.in/${encodeURIComponent(city)}?format=j1`
      const weatherRes = await fetch(url, {
        headers: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5' },
        cache: 'no-store',
      })
      if (weatherRes.ok) {
        const weatherData = await weatherRes.json() as any
        const current = weatherData.current_condition?.[0]
        if (current) {
          temp = current.temp_C || null
          desc = translateWeather(current.weatherDesc?.[0]?.value || '')
          humidity = current.humidity || null
          feelsLike = current.FeelsLikeC || null
        }
      }
    } catch (_) {
      // 天气接口失败，位置已经拿到，天气字段留空即可
    }

    return {
      success: true,
      city,
      region,
      temp,
      desc,
      humidity,
      feelsLike,
    }
  } catch (_error: any) {
    return {
      success: false,
      city: '未知',
      region: '',
      temp: null,
      desc: null,
      humidity: null,
      feelsLike: null,
      message: '天气信息获取失败',
    }
  }
})
