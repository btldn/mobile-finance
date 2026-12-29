import { Card, CardHeader } from '@/components/ui/card'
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
  return <div className="loading-delay grid grid-cols-1 gap-4 sm:gap-5" role="status">
    <span className="sr-only">Загружаем бюджет…</span>
    <div className="flex h-11 items-center gap-1">
      <Skeleton className="mx-3.5 size-4 rounded-full" />
      <Skeleton className="h-7 w-56 max-w-[60%]" />
      <Skeleton className="mx-3.5 size-4 rounded-full" />
    </div>
    <Card className="grid gap-3 p-4 sm:p-5 lg:p-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-3 w-10" />
      </div>
      <Skeleton className="h-1.5 rounded-full" />
      <CardHeader className="min-h-32 content-center gap-3 p-0 sm:p-0">
        <Skeleton className="h-8 w-2/3 max-w-60" />
        <Skeleton className="h-3 w-1/2 max-w-44" />
      </CardHeader>
      <Skeleton className="h-12 rounded-full" />
    </Card>
    <div className="grid grid-cols-2 gap-2 sm:gap-3">
      {[0, 1].map(i => <Card key={i} className="grid gap-2 p-3 sm:p-4">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-5 w-2/3" />
      </Card>)}
    </div>
    <Card className="grid gap-1 p-4 sm:p-5">
      <Skeleton className="h-6 w-32" />
      <Row icon />
      <Row icon />
    </Card>
    <div>
      <div className="flex h-11 items-center justify-between">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mr-3 h-3 w-10" />
      </div>
      <Card className="divide-y divide-border px-4">
        {[0, 1, 2].map(i => <div key={i} className="flex items-center gap-2 py-2 lg:py-2.5">
          <Skeleton className="size-8 rounded-full" />
          <div className="grid h-9 flex-1 content-center gap-2">
            <Skeleton className="h-3 w-2/3 max-w-36" />
            <Skeleton className="h-2.5 w-16" />
          </div>
          <Skeleton className="h-3 w-16" />
        </div>)}
      </Card>
    </div>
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
