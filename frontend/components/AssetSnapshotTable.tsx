"use client"

import styles from "./AssetSnapshotTable.module.css"
import { HoldingCells } from "@/components/HoldingCells"

import { useState } from "react"
import { useSnapshot } from "@/lib/hooks"
import { formatPercent, formatNumber, cn, getChangeColor } from "@/lib/utils"
import { UserAvatar } from "@/components/UserAvatar"
import { StabilityTooltip } from "@/components/StabilityTooltip"
import { TableSkeleton } from "@/components/ui/skeleton"

import type { HoldingDetails } from "@/types"

interface SnapshotData extends HoldingDetails {
  asset_id: number
  code: string
  name: string
  user: {
    id: number
    name: string
    avatar_url?: string | null
  }
  baseline_price: number | null
  baseline_date: string
  latest_date: string | null
  latest_close_price: number | null
  yesterday_close_price: number | null
  daily_change_rate: number | null
  latest_market_cap: number | null
  eps_forecast: number | null
  change_rate: number | null
  pe_ratio: number | null
  pb_ratio: number | null
  baseline_pe_ratio: number | null
  stability_score: number | null
  annual_volatility: number | null
  daily_returns: number[] | null
}

function priceText(price: number | null, code: string) {
  if (price == null || price <= 0) return "--"
  return price.toFixed(/^(SH5|SZ15|5|15)/i.test(code) ? 3 : 2)
}

const fields = {
  change_rate: "持有收益率",
  daily_change_rate: "单日收益率",
  baseline_price: "基准价",
  latest_close_price: "最新价",
  latest_market_cap: "市值（亿元）",
  eps_forecast: "EPS 预测",
  stability_score: "稳健度",
} as const

type SortField = keyof typeof fields
type SortDirection = "asc" | "desc"

export function AssetSnapshotTable({
  className,
  initialData,
}: {
  className?: string
  /** 服务端预取数据（ISR）：存在时首屏不再请求 */
  initialData?: any[]
}) {
  const { data: snapshotData, error: swrError, isLoading, mutate } = useSnapshot(
    { fallbackData: initialData ?? undefined, revalidateOnMount: true, refreshInterval: 300000 }
  )
  const data = (snapshotData as SnapshotData[] | undefined) ?? []
  const loading = isLoading && data.length === 0
  const error = swrError ? (swrError instanceof Error ? swrError.message : "加载数据失败") : null
  // 默认按累计收益从高到低排序
  const [sortField, setSortField] = useState<SortField>("change_rate")
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc")

  const loadData = () => mutate()

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      // 切换排序方向
      setSortDirection(sortDirection === "asc" ? "desc" : "asc")
    } else {
      // 设置新的排序字段
      setSortField(field)
      setSortDirection("desc")
    }
  }

  const sortedData = [...data].sort((a, b) => {
    const aValue = a[sortField]
    const bValue = b[sortField]

    // 处理 null 值
    if (aValue === null && bValue === null) return 0
    if (aValue === null) return 1
    if (bValue === null) return -1

    const comparison = aValue - bValue
    return sortDirection === "asc" ? comparison : -comparison
  })

  if (loading) {
    return (
      <div className={cn("p-4", className)}>
        <TableSkeleton rows={8} cols={7} />
      </div>
    )
  }

  if (error) {
    return (
      <div className={cn("p-8 text-center", className)}>
        <p className="text-destructive mb-3">{error}</p>
        <button
          onClick={() => loadData()}
          className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors text-sm"
        >
          重试
        </button>
      </div>
    )
  }

  if (data.length === 0) {
    return (
      <div className={cn("p-8 text-center", className)}>
        <p className="text-muted-foreground">暂无数据</p>
      </div>
    )
  }

  const sortable = (field: SortField) => (
    <th scope="col" aria-sort={field === sortField ? (sortDirection === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" aria-description="点击排序" onClick={() => handleSort(field)}>
        {fields[field]}<span aria-hidden="true" />
      </button>
    </th>
  )

  return (
    <div className={cn("w-full", className)}>
      <h3 className="text-lg font-semibold">核心资产明细表</h3>
      <p className="mt-1 mb-4 text-sm leading-6 text-muted-foreground">
        按持有收益率排名。以 2026 年 1 月 5 日收盘价为基准，计入送转股和税前现金分红，分红不再投资。盘中按最新价估算，价格涨跌仅供参考。点击股数查看分配明细。
      </p>
      <div className={styles.scroll} role="region" aria-labelledby="assets-caption" tabIndex={0}>
        <table className={styles.table}>
          <caption id="assets-caption" className="sr-only">核心资产明细表</caption>
          <thead>
            <tr>
              <th scope="col">用户</th>
              <th scope="col">资产</th>
              {sortable("change_rate")}
              {sortable("daily_change_rate")}
              {sortable("baseline_price")}
              {sortable("latest_close_price")}
              <th scope="col">价格涨跌</th>
              <th scope="col">每股持有结果</th>
              {sortable("latest_market_cap")}
              {sortable("eps_forecast")}
              {sortable("stability_score")}
            </tr>
          </thead>
          <tbody>
            {sortedData.map((item) => {
              // 累计收益颜色：A股惯例（红涨绿跌），调用统一工具函数
              // 注意：原逻辑中 0 值显示为红色（与 getChangeColor 略有不同），保留对 0 的特殊处理
              const changeRateColor = item.change_rate === 0
                ? "text-red-600"
                : getChangeColor(item.change_rate)

              // 涨跌幅颜色
              const dailyChangeRateColor = item.daily_change_rate === 0
                ? "text-red-600"
                : getChangeColor(item.daily_change_rate)

              // 稳健度颜色：>80分绿色，60-80分黄色，<60分红色
              const stabilityColor =
                item.stability_score !== null && item.stability_score > 80
                  ? "text-green-600"
                  : item.stability_score !== null && item.stability_score >= 60
                  ? "text-yellow-600"
                  : "text-red-600"

              return (
                <tr key={item.asset_id}>
                  <th scope="row">
                    <div className="flex items-center gap-2">
                      <UserAvatar user={{ ...item.user, avatar_url: item.user.avatar_url ?? undefined, created_at: "", is_active: true }} size="sm" />
                      {item.user.name}
                    </div>
                  </th>
                  <td>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-xs text-muted-foreground">{item.code}</div>
                  </td>
                  <td className={cn("font-bold", changeRateColor)}>{formatPercent(item.change_rate)}</td>
                  <td className={dailyChangeRateColor}>{formatPercent(item.daily_change_rate)}</td>
                  <td>{priceText(item.baseline_price, item.code)}</td>
                  <td>
                    {priceText(item.latest_close_price, item.code)}
                    <div className="text-xs text-muted-foreground">{item.latest_date ?? "暂无行情"}</div>
                  </td>
                  <HoldingCells item={item} />
                  <td>{item.latest_market_cap?.toFixed(2) ?? "--"}</td>
                  <td>{formatNumber(item.eps_forecast)}</td>
                  <td className={stabilityColor}>
                    <StabilityTooltip
                      stabilityScore={item.stability_score}
                      annualVolatility={item.annual_volatility}
                      dailyReturns={item.daily_returns || []}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p role="status" className="sr-only">{fields[sortField]}，{sortDirection === "asc" ? "升序" : "降序"}</p>
    </div>
  )
}
