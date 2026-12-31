import { HomeClient, type HomeInitialData } from "@/components/HomeClient"
import type { SeasonSettlement } from "@/types"

/**
 * 首页：ISR（增量静态再生）
 * - 每 15 分钟在服务端预取全部首屏数据，HTML 直接带内容（不再白屏等 3 秒）
 * - 预取失败（如后端暂时不可用）时降级为客户端渲染，不影响可用性
 */
export const revalidate = 900

const API_BASE =
  process.env.API_BASE_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:8000"
    : "https://sweep-the-board-api.vercel.app")

async function safeFetch<T>(path: string): Promise<T | null> {
  try {
    // Separate cached price-only payloads from the holding-return contract.
    const res = await fetch(`${API_BASE}${path}?basis=holding-v1`, {
      next: { revalidate: 900 },
    })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

export default async function Home() {
  const [rankings, weeklyRankings, snapshot, allChart, weeklyChart, season] =
    await Promise.all([
      safeFetch<{ user_rankings: object[] }>("/api/ranking"),
      safeFetch<{ items: any[] }>("/api/ranking/weekly"),
      safeFetch<any[]>("/api/data/snapshot"),
      safeFetch<any[]>("/api/data/charts/all"),
      safeFetch<any[]>("/api/data/charts/weekly"),
      safeFetch<SeasonSettlement>("/api/season/2026"),
    ])

  const initialData: HomeInitialData = {
    rankings: rankings?.user_rankings?.every((row: object) => "price_change_rate" in row)
      ? rankings : null,
    weeklyRankings,
    snapshot: snapshot?.every(row => "price_change_rate" in row) ? snapshot : null,
    allChart: allChart?.every(series => series.data.every((row: object) => "price_change_rate" in row))
      ? allChart : null,
    weeklyChart,
    season,
  }

  return <HomeClient initialData={initialData} />
}
