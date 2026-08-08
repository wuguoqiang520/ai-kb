/**
 * 导航栏信息 composable
 *
 * 提供三类信息供导航栏展示：
 * 1. 实时日期时间（每秒更新）：2026年8月8日 周五 14:30:25
 * 2. 当前位置城市：通过 /api/weather 获取
 * 3. 天气信息：温度 + 天气描述
 */
export const useHeaderInfo = () => {
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

  /** 格式化日期时间字符串 */
  const formattedDate = ref('')

  /** 天气与位置信息 */
  const weatherInfo = ref({
    city: '',
    temp: null as string | null,
    desc: null as string | null,
    feelsLike: null as string | null,
    loaded: false,
  })

  /** 更新当前时间 */
  function updateTime() {
    const now = new Date()
    const y = now.getFullYear()
    const m = now.getMonth() + 1
    const d = now.getDate()
    const w = weekdays[now.getDay()]
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    const ss = String(now.getSeconds()).padStart(2, '0')
    formattedDate.value = `${y}年${m}月${d}日 ${w} ${hh}:${mm}:${ss}`
  }

  /** 获取位置和天气 */
  async function fetchWeather() {
    try {
      const data = await $fetch<any>('/api/weather')
      weatherInfo.value = {
        city: data.city || '',
        temp: data.temp,
        desc: data.desc,
        feelsLike: data.feelsLike,
        loaded: true,
      }
    } catch (_) {
      weatherInfo.value.loaded = true
    }
  }

  let timer: ReturnType<typeof setInterval> | null = null

  onMounted(() => {
    updateTime()
    timer = setInterval(updateTime, 1000)
    fetchWeather()
  })

  onUnmounted(() => {
    if (timer) clearInterval(timer)
  })

  return { formattedDate, weatherInfo }
}
