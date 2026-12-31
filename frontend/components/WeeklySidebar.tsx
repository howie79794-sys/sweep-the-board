"use client"

import { UserAvatar } from "@/components/UserAvatar"
import { Skeleton } from "@/components/ui/skeleton"
import { useWeeklyRankings } from "@/lib/hooks"
import { formatPercent, cn, getChangeColor, getChangeArrow } from "@/lib/utils"

/** 周一至周四显示「本周领先」，周五至周日显示「本周荣誉之星」 */
function getWeeklyTitle(): string {
  const day = new Date().getDay() // 0=周日, 1=周一, ..., 6=周六
  if (day >= 5) return "本周荣誉之星"
  return "本周领先"
}

interface WeeklySidebarProps {
  className?: string
  archived?: boolean
  /** 当前选中的资产代码，用于高亮 */
  selectedAssetCode?: string | null
  /** 点击榜单项时回调 */
  onSelectAssetCode?: (assetCode: string | null) => void
  /** 服务端预取数据（ISR）：存在时首屏不再请求 */
  initialData?: { items: any[] }
}

export function WeeklySidebar({ className, selectedAssetCode, onSelectAssetCode, initialData, archived }: WeeklySidebarProps) {
  const { data, error: swrError, isLoading } = useWeeklyRankings(
    { fallbackData: initialData ?? undefined, revalidateOnMount: true, refreshInterval: 300000 }
  )
  const items = data?.items ?? []
  const loading = isLoading && !data
  const error = swrError ? (swrError.message || "加载失败") : null

  return (
    <aside
      className={cn(
        // 移动端：整宽横向滚动条；lg 以上：固定 240px 侧栏
        "w-full lg:w-[240px] shrink-0 self-start rounded-xl overflow-hidden",
        // Glassmorphism: 半透明白 + 模糊
        "bg-white/70 backdrop-blur-[10px]",
        "border border-white/80 shadow-lg",
        className
      )}
      style={{
        backgroundColor: "rgba(255, 255, 255, 0.7)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
      }}
    >
      <div className="p-4">
        <h3 className="text-sm font-semibold text-muted-foreground mb-3">
          {archived ? "赛季最后一周 · 榜单" : "自然周榜单"}
        </h3>

        {loading && (
          <div className="space-y-2" aria-label="加载中">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2">
                <Skeleton className="h-8 w-8 rounded-full" />
                <div className="flex-1 space-y-1">
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && !loading && (
          <p className="text-sm text-destructive">{error}</p>
        )}

        {!loading && !error && items.length === 0 && (
          <p className="text-sm text-muted-foreground">暂无数据</p>
        )}

        {!loading && !error && items.length > 0 && (
          <ul className="flex gap-2 overflow-x-auto pb-2 lg:block lg:space-y-2 lg:overflow-visible lg:pb-0 lg:pr-1">
            {items.map((item) => {
              const isChampion = item.rank === 1
              const isLastPlace = item.rank === items.length
              const isPositive = item.change_rate >= 0
              const isSelected = selectedAssetCode === item.asset_code

              return (
                <li key={`${item.asset_id}-${item.rank}`} className="min-w-[190px] shrink-0 lg:min-w-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => onSelectAssetCode?.(isSelected ? null : item.asset_code)}
                    className={cn(
                      "w-full text-left rounded-lg p-2 transition-all duration-200 active:scale-[0.98]",
                      "border cursor-pointer",
                      isChampion
                        ? "bg-gradient-to-r from-amber-50/80 via-yellow-50/80 to-amber-50/80 border-2 border-amber-400/60 shadow-sm hover:from-amber-50 hover:to-amber-50"
                        : isLastPlace
                        ? "bg-gradient-to-r from-slate-50/80 via-gray-50/80 to-slate-50/80 border-2 border-slate-400/60 shadow-sm hover:from-slate-50 hover:to-slate-50"
                        : cn(
                            "border-transparent hover:bg-white/40",
                            isSelected
                              ? "bg-white/60 ring-2 ring-primary/40 ring-inset"
                              : "bg-white/20"
                          )
                    )}
                  >
                  {/* 第一名专属标签 */}
                  {isChampion && (
                    <div className="text-xs font-semibold text-amber-600 mb-2">
                      {archived ? "最后一周领先" : getWeeklyTitle()}
                    </div>
                  )}
                  {/* 最后一名专属标签 */}
                  {isLastPlace && (
                    <div className="text-xs font-semibold text-slate-600 mb-2">
                      {archived ? "最后一周末位" : "我是本周小丑"}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {/* 头像 + 星形图标（冠军） */}
                    <div className="relative shrink-0">
                      <UserAvatar
                        user={{
                          id: item.user_id,
                          name: item.user_name,
                          avatar_url: item.avatar_url ?? undefined,
                          created_at: "",
                          is_active: true,
                        }}
                        size="sm"
                      />
                      {isChampion && (
                        <span
                          className="absolute -top-1 -right-1 text-amber-500"
                          aria-hidden
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="w-4 h-4 drop-shadow"
                          >
                            <path
                              fillRule="evenodd"
                              d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-medium truncate">
                          {item.user_name}
                        </span>
                        <span
                          className={cn(
                            "text-sm font-semibold shrink-0 inline-flex items-center gap-0.5",
                            getChangeColor(item.change_rate)
                          )}
                        >
                          <span aria-hidden="true">{getChangeArrow(item.change_rate)}</span>
                          <span>{formatPercent(item.change_rate)}</span>
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {item.asset_code}
                      </div>
                    </div>
                  </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
