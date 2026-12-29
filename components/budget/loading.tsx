import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

function Row({ icon = false }: { icon?: boolean }) {
  return <div className="flex min-h-16 items-center gap-3">
    {icon && <Skeleton className="size-10 rounded-full" />}
    <div className="grid flex-1 gap-2">
      <Skeleton className="h-4 w-3/4 max-w-48" />
      <Skeleton className="h-3 w-1/2 max-w-32" />
    </div>
    <Skeleton className="h-4 w-16" />
  </div>
}

export function OperationsSkeleton({ detail = false }: { detail?: boolean }) {
  return <div className="grid gap-4" role="status" aria-label="Загрузка операций">
    {detail ? <Card className="grid gap-3 p-4">
      <Skeleton className="h-8 w-36" />
      <Skeleton className="mx-auto my-6 size-36 rounded-full [mask-image:radial-gradient(transparent_46%,black_47%)]" />
      <Skeleton className="h-8 w-2/3" />
    </Card> : <div className="grid grid-cols-2 gap-3">
      {['Поступления', 'Расходы'].map(title => <Card key={title} className="grid gap-2 p-3 sm:p-5">
        <Skeleton className="h-6 w-3/4" />
        {title}
        <Skeleton className="mt-2 h-2.5 rounded-full" />
      </Card>)}
    </div>}
    <Skeleton className="h-7 w-32" />
    <Card className="px-4 sm:px-5">
      {[0, 1, 2, 3].map(i => <Row key={i} icon />)}
    </Card>
  </div>
}

export function DashboardSkeleton() {
  return <div className="loading-delay grid gap-4 sm:gap-5" role="status">
    <span className="sr-only">Загружаем бюджет…</span>
    <Skeleton className="my-2 ml-12 h-7 w-44" />
    <Card className="grid gap-4 p-4 sm:p-5 lg:flex lg:items-center">
      <div className="flex min-h-28 flex-1 items-center gap-3">
        <div className="grid flex-1 gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-full max-w-60" />
          <Skeleton className="h-3 w-3/4 max-w-44" />
        </div>
        <Skeleton className="size-[min(28vw,7rem)] rounded-full" />
      </div>
      <Skeleton className="h-12 rounded-full lg:w-56" />
    </Card>
    <div className="grid gap-3 sm:grid-cols-2">
      <Card className="p-3"><Row icon /></Card>
      <Card className="p-3"><Row icon /></Card>
    </div>
    <Skeleton className="my-2 h-5 w-48" />
    <Card className="divide-y divide-border px-4"><Row icon /><Row icon /><Row icon /></Card>
  </div>
}

export function ReceiptSkeleton({ view, delayed = true }: { view: 'summary' | 'history' | 'prices'; delayed?: boolean }) {
  if (view === 'prices') return <div role="status" className="loading-delay">
    <span className="sr-only">Загружаем историю цен…</span>
    <Row />
  </div>

  return <div role="status" className={delayed ? "loading-delay grid gap-4" : "grid gap-4"}>
    <span className="sr-only">Загружаем чеки…</span>
    {view === 'summary' ? <Card className="grid gap-2 p-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-3 w-48" />
    </Card> : <Skeleton className="h-11" />}
    {[0, 1, 2].map(index => <Card key={index} className="px-4"><Row icon={view === 'summary'} /></Card>)}
  </div>
}
