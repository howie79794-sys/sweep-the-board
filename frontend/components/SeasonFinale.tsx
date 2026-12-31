"use client"

import { ArrowDown, ArrowUpRight, Clock3, Flag, LockKeyhole, Trophy } from "lucide-react"
import { UserAvatar } from "@/components/UserAvatar"
import { formatPercent } from "@/lib/utils"
import type { SeasonRank, SeasonSettlement } from "@/types"

const podium = [
  { rank: 1, title: "年度冠军", trim: "border-amber-300/60 bg-amber-300/[0.08]", medal: "text-amber-300", height: "md:min-h-[244px]" },
  { rank: 2, title: "年度亚军", trim: "border-slate-300/40 bg-slate-300/[0.06]", medal: "text-slate-200", height: "md:min-h-[210px]" },
  { rank: 3, title: "年度季军", trim: "border-orange-300/40 bg-orange-300/[0.06]", medal: "text-orange-200", height: "md:min-h-[190px]" },
]

function ReturnText({ value, large = false }: { value: number, large?: boolean }) {
  return <span className={`font-semibold tabular-nums ${large ? "text-3xl sm:text-4xl" : "text-lg"} ${value > 0 ? "text-rose-300" : value < 0 ? "text-emerald-300" : "text-slate-200"}`}>{formatPercent(value)}</span>
}

function price(row: SeasonRank) {
  return row.current_price.toFixed(/^(SH5|SZ15|5|15)/i.test(row.asset.code) ? 3 : 2)
}

export function SeasonFinale({ season }: { season?: SeasonSettlement | null }) {
  const rows = season?.state === "finalized" ? [...season.rankings].sort((a, b) => a.user_rank - b.user_rank) : []
  const finalized = !!season && season.state === "finalized" && rows.length === season.expected
  const needsReview = season?.state === "verification_required"
  return (
    <section aria-labelledby="season-title" className="relative overflow-hidden rounded-[1.75rem] border border-slate-700/90 bg-[#111c2c] px-5 py-8 text-slate-100 shadow-xl sm:px-10 sm:py-12">
      <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-20 h-72 w-72 rounded-full border border-amber-200/15" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-32 h-96 w-96 rounded-full border border-amber-200/10" />
      <div className="relative mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.20em] text-amber-200"><Flag size={16} aria-hidden="true" /> CoolDown / 2026 Season</span>
          <span role="status" className="inline-flex items-center gap-2 rounded-full border border-slate-500/60 bg-slate-800 px-3 py-1.5 text-sm text-slate-200">
            {finalized ? <LockKeyhole size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}
            {finalized ? "年度成绩已锁定" : needsReview ? "结算数据需重新核验" : "收盘数据核验中"}
          </span>
        </div>
        <div className="mt-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="font-serif text-6xl font-normal leading-none tracking-tight text-[#f2d8a2] sm:text-8xl">2026</div>
            <h2 id="season-title" className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">年度收官 · 龙虎榜</h2>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">一年的判断，一份真实的答卷。{finalized ? "感谢每一位认真参与、坚持到底的选手。" : "成绩以最终核验通过的收盘价及分配记录为准。"}</p>
          </div>
          <div className="border-l border-slate-600 pl-4 text-xs leading-6 text-slate-300 sm:text-sm">
            <p>2026.01.05 — 2026.12.31</p>
            <p>{season ? `${season.expected} 位选手 · 每人一项核心资产` : "核心资产年度竞赛"}</p>
            <p>基准日收盘至赛季末收盘</p>
          </div>
        </div>
        {!finalized ? (
          <div className="my-8 rounded-2xl border border-slate-600 bg-slate-900/45 p-6 text-slate-200">
            <h3 className="text-xl font-semibold">{needsReview ? "暂不公布名次" : "等待最终结算确认"}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">只有完整收盘数据、排名及独立核验一致后，才会公布年度冠军及全部名次。历史图表仍可在下方查看。</p>
            {season?.coverage != null && <p className="mt-3 font-mono text-sm text-amber-200">日期与收益口径一致性：{season.coverage}/{season.expected}</p>}
          </div>
        ) : (
          <>
            <div className="mt-8 grid gap-3 md:grid-cols-3 md:items-end">
              {podium.map((item) => {
                const row = rows.find(r => r.user_rank === item.rank)
                if (!row) return null
                return (
                  <article key={row.asset_id} className={`relative flex flex-col justify-between rounded-2xl border p-5 ${item.trim} ${item.height} ${item.rank === 1 ? "md:order-2" : item.rank === 2 ? "md:order-1" : "md:order-3"}`}>
                    <div className="flex items-center justify-between gap-3">
                      <p className={`text-sm font-semibold ${item.medal}`}>{item.title}</p>
                      <span className={`font-serif text-3xl ${item.medal}`} aria-label={`第 ${item.rank} 名`}>0{item.rank}</span>
                    </div>
                    <div className="mt-4 flex items-center gap-3">
                      <UserAvatar user={row.user} size="lg" className="shrink-0 border border-white/20 bg-slate-700" />
                      <div className="min-w-0">
                        <p className="break-words text-xl font-semibold">{row.user.name}</p>
                        <p className="mt-1 break-words text-xs text-slate-300">{row.asset.name} · {row.asset.code}</p>
                      </div>
                    </div>
                    <div className="mt-5">
                      <p className="text-xs text-slate-300">年度持有收益</p>
                      <ReturnText value={row.change_rate} large />
                    </div>
                    {item.rank === 1 && <Trophy aria-hidden="true" size={44} className="absolute bottom-5 right-5 text-amber-200/25" />}
                  </article>
                )
              })}
            </div>
            <div className="mt-8 rounded-2xl border border-slate-700 bg-slate-900/45 px-4 py-5 sm:px-6">
              <h3 className="mb-4 text-lg font-semibold">最终名次</h3>
              <ol className="divide-y divide-slate-700/70">
                {rows.map(row => (
                  <li key={row.asset_id} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 py-3 sm:grid-cols-[3rem_minmax(0,1fr)_7rem_8rem]">
                    <span className="font-mono text-sm text-slate-300">{String(row.user_rank).padStart(2,"0")}</span>
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar user={row.user} size="sm" className="shrink-0 bg-slate-700" />
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{row.user.name}</p>
                        <p className="break-words text-xs text-slate-300">{row.asset.name} · {row.asset.code}</p>
                      </div>
                    </div>
                    <span className="hidden text-right text-sm text-slate-300 sm:block">¥{price(row)}<span className="block text-[11px]">最后收盘价</span></span>
                    <div className="text-right">
                      <ReturnText value={row.change_rate} />
                      <span className="block text-[11px] text-slate-300 sm:hidden">收盘 ¥{price(row)}</span>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs leading-relaxed text-slate-300">按核心资产累计持有收益率降序排名，含税前现金分配和送转，不计再投资及交易费用。股指连续合约等辅助资产不参与年度名次。</p>
            </div>
          </>
        )}
        <div className="mt-7 flex flex-wrap items-center gap-3 text-sm">
          <a href="#season-history" className="inline-flex items-center gap-2 rounded-full bg-[#f2d8a2] px-4 py-2.5 font-semibold text-[#162132] focus-visible:outline focus-visible:outline-offset-4 focus-visible:outline-amber-200">回顾全年走势 <ArrowDown size={16} aria-hidden="true" /></a>
          <a href="#next-season" className="inline-flex items-center gap-2 rounded-full border border-slate-400 px-4 py-2.5 text-slate-100 focus-visible:outline focus-visible:outline-offset-4 focus-visible:outline-amber-200">展望下一季 <ArrowUpRight size={16} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  )
}

export function NextSeason({ paused }: { paused: boolean }) {
  return (
    <section id="next-season" aria-labelledby="next-season-title" className="relative scroll-mt-6 overflow-hidden rounded-[1.75rem] border border-slate-300 bg-[#ecf0ed] p-7 text-slate-800 sm:p-12">
      <svg aria-hidden="true" viewBox="0 0 460 212" className="pointer-events-none absolute bottom-0 right-0 hidden h-full w-1/2 sm:block">
        <path d="M0 212 L460 0 M90 212 L460 42 M180 212 L460 84 M270 212 L460 126 M360 212 L460 168" stroke="#8b9c94" strokeOpacity=".22" fill="none"/>
        <path d="M0 167 H460 M0 122 H460 M0 77 H460 M0 32 H460" stroke="#8b9c94" strokeOpacity=".20" fill="none"/>
        <circle cx="344" cy="66" r="32" fill="#c7d5c5"/>
      </svg>
      <div className="relative max-w-2xl">
        <p className="mb-4 text-xs font-semibold tracking-[0.22em] text-slate-700">NEXT SEASON / 下一局</p>
        <h2 id="next-season-title" className="font-serif text-3xl leading-tight sm:text-5xl">收盘不是终点。<br />等下一次出发。</h2>
        <p className="mt-5 max-w-lg text-sm leading-7 text-slate-700 sm:text-base">把这一年的得失留给时间，也把新的判断留给下一场竞赛。新的策略和竞赛规则公布后，我们再一起启程。</p>
        <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-slate-500/50 px-3 py-1.5 text-sm font-medium">
          <span className="h-2 w-2 rounded-full bg-slate-600" />
          {paused ? "行情更新已暂停 · 待策略揭晓" : "2027 新行情暂不纳入 · 待策略揭晓"}
        </div>
      </div>
    </section>
  )
}
