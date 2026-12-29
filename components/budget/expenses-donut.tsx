import { useId, useState } from 'react'
import { ArrowDownLeft } from 'lucide-react'
import { CategoryIcon } from './presentation'
import { Button } from '@/components/ui/button'
import { money } from '@/lib/budget'

type DonutSlice = { id: string; name: string; value: number; color: string; icon?: string }

function percent(share: number) {
  return `${Math.round(share * 100) || '<1'}%`
}

// Keep each rounded end inside its category's angular bounds.
function Arc({ share, thickness }: { share: number; thickness: number }) {
  const transition = 'motion-safe:transition-[stroke-width,stroke-dasharray,stroke-dashoffset] motion-safe:duration-180'
  if (share === 1) return <circle className={transition} cx="120" cy="120" r="76" strokeWidth={thickness} />

  const sweep = share * 2 * Math.PI
  const gap = Math.min(1.5 / 76, sweep * 0.2)
  const inset = Math.asin(thickness / 152) + gap / 2
  if (sweep <= 2 * inset) {
    // Narrow sectors become radial capsules so adjacent caps never overlap.
    const sine = Math.sin((sweep - gap) / 2)
    const radius = (76 - thickness / 2) * sine / (1 - sine)
    return <line className={transition} x1={196 - thickness / 2 + radius} x2={196 + thickness / 2 - radius}
      y1="120" y2="120" strokeWidth={2 * radius} transform={`rotate(${share * 180} 120 120)`} />
  }
  return <circle className={transition} cx="120" cy="120" r="76" pathLength={2 * Math.PI} strokeWidth={thickness}
    strokeDasharray={`${sweep - 2 * inset} ${2 * Math.PI}`} strokeDashoffset={-inset} />
}

function layoutSlices(data: DonutSlice[], total: number, selected?: string) {
  let offset = 0
  const slices = data.map(slice => {
    const share = slice.value / total
    const start = offset / total
    offset += slice.value
    const angle = (start + share / 2) * 2 * Math.PI
    const point = (radius: number) => ({
      x: 120 + radius * Math.sin(angle),
      y: 120 - radius * Math.cos(angle),
    })
    return { ...slice, start, share, center: point(76), label: point(108) }
  })
  // Give the selected label priority without changing the order of the arcs.
  const chosen = slices.find(slice => slice.id === selected)
  const labels = chosen ? [chosen] : []
  for (const slice of slices) {
    if (labels.some(({ label }) => Math.abs(label.x - slice.label.x) < 36 && Math.abs(label.y - slice.label.y) < 18)) continue
    labels.push(slice)
  }
  return { slices, labels }
}

export function OperationsDonut({ data, totalAmount, selected, onSelect, ready = false }: {
  ready?: boolean
  data: DonutSlice[]
  totalAmount: number
  selected?: string
  onSelect: (id?: string) => void
}) {
  const [hovered, setHovered] = useState<string>()
  const [skipReveal] = useState(ready)
  const totalLabel = data[0]?.icon ? 'Все расходы' : 'Все поступления'
  const active = hovered ?? selected
  const toggle = (id: string) => {
    setHovered(undefined)
    onSelect(id === selected ? undefined : id)
  }
  const { slices, labels } = layoutSlices(data, totalAmount, selected)
  const maskId = useId()

  return <section aria-label={totalLabel} className="grid items-center gap-1 sm:grid-cols-[240px_minmax(0,1fr)] sm:gap-5">
    <div data-ready={skipReveal || undefined} className="operation-ring relative mx-auto w-full max-w-[208px] sm:max-w-[240px]" aria-hidden="true">
      <svg viewBox="0 0 240 240" className="block w-full overflow-visible">
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="240" height="240">
          <circle className="donut-reveal" cx="120" cy="120" r="76" pathLength="1"
            fill="none" stroke="white" strokeWidth="70" strokeLinecap="round" strokeDasharray="1 1" />
        </mask>
        <g transform="rotate(-90 120 120)" fill="none" strokeWidth="28">
          <circle cx="120" cy="120" r="76" stroke="var(--muted)" />
          <g mask={`url(#${maskId})`} strokeLinecap="round">
            {slices.map(slice => <g key={slice.id}
              className="donut-arc cursor-pointer"
              color={slice.color} stroke="currentColor"
              style={{ transform: `rotate(${slice.start * 360}deg)`,
                opacity: !active || active === slice.id ? 1 : 0.4 }}
              onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(slice.id) }}
              onPointerLeave={() => setHovered(undefined)} onClick={() => toggle(slice.id)}>
              <Arc share={slice.share} thickness={selected === slice.id ? 33 : 28} />
            </g>)}
          </g>
        </g>
        <g className="donut-details pointer-events-none fill-muted-foreground text-xs tabular-nums" textAnchor="middle">
          {labels.map(({ id, label, share }) =>
            <text key={id} x={label.x} y={label.y} dy="0.35em"
              className={selected === id ? 'fill-foreground font-bold' : undefined}>{percent(share)}</text>)}
        </g>
      </svg>
      {slices.map(({ id, share, center, icon }) => share >= 0.065 &&
        <span key={id} className="donut-details pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-zinc-950"
          style={{ left: `${center.x / 2.4}%`, top: `${center.y / 2.4}%`, opacity: active && active !== id ? 0.32 : 1 }}>
          {icon ? <CategoryIcon id={icon} className="size-4 bg-transparent [&>svg]:size-4" />
            : <ArrowDownLeft className="size-4" />}
        </span>)}
    </div>
    <div className="month-fade flex min-w-0 flex-wrap justify-start gap-x-1.5">
      {data.map(slice => {
        const pressed = selected === slice.id
        return <Button key={slice.id} variant="ghost" aria-pressed={pressed}
          className="max-w-full bg-transparent p-0 text-left hover:bg-transparent"
          onClick={() => toggle(slice.id)}
          onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(slice.id) }}
          onPointerLeave={() => setHovered(undefined)}>
          <span className="flex min-w-0 items-center gap-1 rounded-2xl py-1.5 pl-1 pr-2 text-xs tabular-nums motion-safe:transition-colors"
            style={{ backgroundColor: `color-mix(in srgb, ${slice.color} ${pressed ? 46 : 16}%, var(--card))` }}>
            <span className="grid size-5 shrink-0 place-items-center rounded-full text-zinc-950 [&_svg]:size-3.5" style={{ backgroundColor: slice.color }}>
              {slice.icon ? <CategoryIcon id={slice.icon} className="size-5 bg-transparent" /> : <ArrowDownLeft aria-hidden />}
            </span>
            <span className="min-w-0 wrap-anywhere">{slice.name}</span>
            <strong className="shrink-0 font-semibold">{money(slice.value)}</strong>
            <span className="sr-only">{percent(slice.value / totalAmount)}</span>
          </span>
        </Button>
      })}
    </div>
  </section>
}
