"use client"

import { useState, useEffect } from "react"
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Brush,
} from "recharts"
import { useAllAssetsChart } from "@/lib/hooks"
import { formatPercent, formatNumber, formatChartAxisDate, formatTooltipDate, CHART_DEFAULT_VISIBLE_POINTS, cn } from "@/lib/utils"
import { UserAvatar } from "@/components/UserAvatar"
import { type User } from "@/types"

interface AllAssetsChartProps {
  showChangeRate?: boolean
  className?: string
  /** 联动缩放：受控的显示范围（与 groupId 配合使用） */
  chartRange?: { startIndex: number; endIndex: number }
  onChartRangeChange?: (startIndex: number, endIndex: number) => void
  /** 多图联动时使用相同 groupId */
  groupId?: string
  /** 受控的选中资产代码（与左侧榜单、周收益图联动） */
  selectedAssetCode?: string | null
  /** 图例点击时回调，用于同步全局选中状态 */
  onSelectedAssetCodeChange?: (code: string | null) => void
  /** 服务端预取数据（ISR）：存在时不再发请求 */
  initialData?: AssetChartData[]
}

interface ChartDataPoint {
  date: string
  originalDate: string
  [key: string]: string | number | undefined
}

interface DataPoint {
  date: string
  close_price: number
  change_rate?: number | null
}

interface AssetChartData {
  asset_id: number
  code: string
  name: string
  baseline_price?: number
  baseline_date?: string
  user?: {
    id: number
    name: string
    avatar_url?: string | null
  }
  data: DataPoint[]
}

export function AllAssetsChart({
  showChangeRate = false,
  className,
  chartRange,
  onChartRangeChange,
  groupId,
  selectedAssetCode: selectedAssetCodeProp,
  onSelectedAssetCodeChange,
  initialData,
}: AllAssetsChartProps) {
  const [chartData, setChartData] = useState<ChartDataPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [assets, setAssets] = useState<AssetChartData[]>([])
  const [internalSelected, setInternalSelected] = useState<string | null>(null)
  const [range, setRange] = useState({ startIndex: 0, endIndex: 0 })
  const selectedAssetCode = selectedAssetCodeProp ?? internalSelected
  const { data: liveData, error: fetchError } = useAllAssetsChart(
    { start_date: "2026-01-05" },
    { fallbackData: initialData ?? undefined, revalidateOnMount: true, refreshInterval: 300000 }
  )

  useEffect(() => {
    if (liveData) loadChartData()
    if (fetchError) { setError(fetchError.message); setLoading(false) }
  }, [showChangeRate, liveData, fetchError])

  useEffect(() => {
    if (chartData.length === 0) return
    const totalPoints = chartData.length
    setRange((prev) => {
      if (prev.endIndex > totalPoints || prev.startIndex >= totalPoints) {
        return {
          startIndex: Math.max(0, totalPoints - CHART_DEFAULT_VISIBLE_POINTS),
          endIndex: totalPoints,
        }
      }
      return prev
    })
  }, [chartData.length])

  const loadChartData = async () => {
    try {
      setLoading(true)
      // ISR 仅作为首屏数据，SWR 在挂载、聚焦和定时刷新时获取最新行情。
      const data = liveData

      if (!data || data.length === 0) {
        setError("暂无数据")
        return
      }

      setAssets(data)

      // 辅助函数：判断是否为工作日（周一到周五）
      const isWeekday = (dateStr: string): boolean => {
        const date = new Date(dateStr)
        const day = date.getDay() // 0 = 周日, 6 = 周六
        return day >= 1 && day <= 5 // 周一到周五
      }

      // 将所有资产的数据合并到同一个日期轴上，只包含工作日
      const dateMap = new Map<string, Record<string, string | number | null>>()

      data.forEach((asset: AssetChartData) => {
        asset.data.forEach((point: DataPoint) => {
          const date = point.date
          // 跳过周末（非工作日）
          if (!isWeekday(date)) {
            return
          }
          
          if (!dateMap.has(date)) {
            dateMap.set(date, { date })
          }
          const dateData = dateMap.get(date)!

          if (showChangeRate) {
            // 显示收益率
            dateData[asset.code] = point.change_rate ?? null
          } else {
            // 显示收盘价
            dateData[asset.code] = point.close_price
          }
        })
      })

      // 转换为数组并按日期排序
      const chartDataArray = Array.from(dateMap.values()).sort(
        (a: Record<string, string | number | null>, b: Record<string, string | number | null>) => {
          const dateA = typeof a.date === 'string' ? a.date : ''
          const dateB = typeof b.date === 'string' ? b.date : ''
          return new Date(dateA).getTime() - new Date(dateB).getTime()
        }
      )

      const formattedData = chartDataArray.map((item: Record<string, string | number | null>) => {
        const dateStr = typeof item.date === 'string' ? item.date : ''
        const originalDate = (item.originalDate as string) || dateStr
        return {
          ...item,
          originalDate,
          date: formatChartAxisDate(dateStr),
        }
      })

      setChartData(formattedData)
      setError(null)
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "加载图表数据失败"
      setError(errorMessage)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div className={cn("p-8 text-center", className)}>
        <p className="text-muted-foreground">加载图表数据中...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className={cn("p-8 text-center", className)}>
        <p className="text-destructive">{error}</p>
      </div>
    )
  }

  if (chartData.length === 0) {
    return (
      <div className={cn("p-8 text-center", className)}>
        <p className="text-muted-foreground">暂无图表数据</p>
      </div>
    )
  }

  const totalPoints = chartData.length
  const effectiveRange =
    chartRange != null
      ? chartRange
      : range.endIndex <= 0
        ? { startIndex: Math.max(0, totalPoints - CHART_DEFAULT_VISIBLE_POINTS), endIndex: totalPoints }
        : range

  const handleBrushChange = (newStart: number, newEnd: number) => {
    if (onChartRangeChange) {
      onChartRangeChange(newStart, newEnd)
    } else {
      setRange({ startIndex: newStart, endIndex: newEnd })
    }
  }

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    const delta = e.deltaY > 0 ? 1 : -1
    const step = Math.max(1, Math.floor((effectiveRange.endIndex - effectiveRange.startIndex) * 0.1))
    const update = (prev: { startIndex: number; endIndex: number }) => {
      if (delta > 0) {
        const newStart = Math.min(prev.startIndex + step, prev.endIndex - 5)
        const newEnd = Math.max(prev.endIndex - step, prev.startIndex + 5)
        return { startIndex: newStart, endIndex: newEnd }
      }
      const newStart = Math.max(0, prev.startIndex - step)
      const newEnd = Math.min(totalPoints, prev.endIndex + step)
      return { startIndex: newStart, endIndex: newEnd }
    }
    if (onChartRangeChange) {
      const next = update(effectiveRange)
      onChartRangeChange(next.startIndex, next.endIndex)
    } else {
      setRange((prev) => update(prev.endIndex <= 0 ? effectiveRange : prev))
    }
  }

  // 生成颜色数组
  const colors = [
    "#8884d8",
    "#82ca9d",
    "#ffc658",
    "#ff7300",
    "#0088fe",
    "#00c49f",
    "#ffbb28",
    "#ff8042",
  ]

  // 计算对数坐标的 domain（仅在显示收盘价时使用）
  const getLogDomain = () => {
    if (showChangeRate) return undefined
    
    // 从图表数据中找出最小和最大价格
    let minPrice = Infinity
    let maxPrice = -Infinity
    
    chartData.forEach((point) => {
      assets.forEach((asset) => {
        const price = point[asset.code]
        if (typeof price === 'number' && price > 0) {
          minPrice = Math.min(minPrice, price)
          maxPrice = Math.max(maxPrice, price)
        }
      })
    })
    
    // 如果没有有效数据，使用默认范围
    if (minPrice === Infinity || maxPrice === -Infinity) {
      return [0.1, 200]
    }
    
    // 设置合适的 domain，确保最小值至少为 0.1，最大值向上取整
    const minDomain = Math.max(0.1, Math.floor(minPrice * 0.9 * 10) / 10)
    const maxDomain = Math.ceil(maxPrice * 1.1)
    
    return [minDomain, maxDomain]
  }

  // 对数坐标的刻度格式化函数
  const formatLogTick = (value: number) => {
    if (value < 1) {
      return value.toFixed(1)
    } else if (value < 10) {
      return value.toFixed(1)
    } else {
      return Math.round(value).toString()
    }
  }

  // 处理图例点击事件
  const handleLegendClick = (e: any) => {
    const clickedCode = e.dataKey || e.value
    const next = selectedAssetCode === clickedCode ? null : clickedCode
    if (onSelectedAssetCodeChange) {
      onSelectedAssetCodeChange(next)
    } else {
      setInternalSelected(next)
    }
  }

  return (
    <div className={cn("w-full", className)}>
      <div className="mb-4">
        <h3 className="text-lg font-semibold">
          {showChangeRate
            ? "年度持有收益率（含分红送转）"
            : "股价对数趋势分析图 (Log-Scale)"}
        </h3>
      </div>
      <div className="w-full h-[400px]" onWheel={handleWheel} style={{ overflow: "hidden" }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 20, left: 10, bottom: 80 }} syncId={groupId}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="date"
              domain={[
                chartData[effectiveRange.startIndex]?.date ?? chartData[0]?.date,
                chartData[effectiveRange.endIndex - 1]?.date ?? chartData[chartData.length - 1]?.date,
              ]}
              allowDataOverflow
              interval="preserveStartEnd"
              tick={{ fontSize: 12 }}
            />
            <YAxis
              scale={showChangeRate ? "linear" : "log"}
              domain={showChangeRate ? undefined : getLogDomain()}
              tickFormatter={showChangeRate ? undefined : formatLogTick}
              label={{
                value: showChangeRate ? "累计收益率 (%)" : "收盘价 (元)",
                angle: -90,
                position: "insideLeft",
              }}
            />
            <Tooltip
              labelFormatter={(_, payload) => {
                const raw = (Array.isArray(payload) && payload[0]?.payload?.originalDate) as string | undefined
                return raw ? formatTooltipDate(raw) : ""
              }}
              formatter={(value: any, name: string) => {
                const numValue = typeof value === 'number' ? value : parseFloat(String(value))
                if (isNaN(numValue)) return value
                if (showChangeRate) {
                  return formatPercent(numValue)
                }
                return formatNumber(numValue)
              }}
            />
            <Legend 
              onClick={handleLegendClick}
              wrapperStyle={{ cursor: 'pointer' }}
              content={(props) => {
                const { payload } = props
                if (!payload || !Array.isArray(payload)) return null
                
                return (
                  <div className="flex flex-wrap items-center justify-center gap-4 mt-4">
                    {payload.map((entry: any, index: number) => {
                      const asset = assets.find((a: AssetChartData) => a.code === entry.dataKey)
                      const user = asset?.user
                      
                      return (
                        <div
                          key={`legend-${index}`}
                          onClick={() => handleLegendClick({ dataKey: entry.dataKey })}
                          className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity"
                          style={{ color: entry.color }}
                        >
                          {user && (
                            <UserAvatar
                              user={user as User}
                              size="sm"
                            />
                          )}
                          <span className="text-sm font-medium">{entry.dataKey}</span>
                        </div>
                      )
                    })}
                  </div>
                )
              }}
            />
            {assets.map((asset: AssetChartData, index: number) => {
              const isSelected = selectedAssetCode === null || selectedAssetCode === asset.code
              const opacity = selectedAssetCode === null ? 1 : (isSelected ? 1 : 0.3)
              const strokeWidth = isSelected ? 3 : 2
              
              return (
                <Line
                  key={asset.code}
                  type="monotone"
                  dataKey={asset.code}
                  stroke={colors[index % colors.length]}
                  name={asset.code}
                  strokeWidth={strokeWidth}
                  strokeOpacity={opacity}
                  dot={false}
                  connectNulls
                />
              )
            })}
            <Brush
              dataKey="date"
              height={28}
              stroke="#8884d8"
              startIndex={effectiveRange.startIndex}
              endIndex={effectiveRange.endIndex}
              onChange={(newIndex) => {
                const start = newIndex?.startIndex ?? 0
                const end = newIndex?.endIndex ?? totalPoints
                handleBrushChange(start, end)
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
