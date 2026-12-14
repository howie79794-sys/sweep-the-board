import type { HoldingDetails } from "@/types"
import { formatPercent } from "@/lib/utils"

export function HoldingCells({ item }: { item: HoldingDetails }) {
  const events = item.distributions
  return (
    <>
      <td className="border p-2 text-muted-foreground whitespace-nowrap">
        {item.price_change_rate == null ? "--" : formatPercent(item.price_change_rate)}
      </td>
      <td className="border p-2 text-sm">
        {events?.length ? (
          <details>
            <summary className="cursor-pointer whitespace-nowrap text-blue-700">
              {item.share_factor} 股 + {item.cash_per_original} 元
            </summary>
            <ul className="mt-1 text-xs text-muted-foreground">
              {events.map(event => (
                <li key={event.date} className="whitespace-nowrap">
                  {event.date} 每10股
                  {event.cash > 0 ? `派${event.cash}元` : ""}
                  {event.bonus > 0 ? `送${event.bonus}股` : ""}
                  {event.transfer > 0 ? `转增${event.transfer}股` : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : events ? "无分配记录" : "--"}
      </td>
    </>
  )
}
