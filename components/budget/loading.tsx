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

export function SidebarSkeleton({ count }: { count: number }) {
  return <div aria-hidden className="loading-delay hidden flex-col gap-3 px-3 pt-8 md:flex lg:px-5">
    <div className="mb-5 flex h-11 items-center justify-center gap-2 lg:justify-start lg:pl-3">
      <Skeleton className="size-6" />
      <Skeleton className="hidden h-5 w-32 lg:block" />
    </div>
    {Array.from({ length: count }, (_, i) =>
      <div key={i} className="flex h-12 items-center justify-center gap-3 lg:justify-start lg:px-3">
        <Skeleton className="size-5 rounded-full" />
        <Skeleton className="hidden h-4 w-20 lg:block" />
      </div>)}
  </div>
}

export function DashboardSkeleton() {
  return <div className="loading-delay grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" role="status">
    <span className="sr-only">Загружаем бюджет…</span>
    <div className="flex h-11 items-center gap-1 lg:col-span-2">
      <Skeleton className="mx-3.5 size-4 rounded-full" />
      <Skeleton className="h-7 w-56 max-w-[60%]" />
      <Skeleton className="mx-3.5 size-4 rounded-full" />
    </div>
    <Card className="grid gap-3 p-4 sm:p-5 lg:col-span-2 lg:gap-0 lg:p-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-3 w-10" />
      </div>
      <Skeleton className="h-1.5 rounded-full lg:mt-3 lg:mb-1" />
      <div className="contents lg:flex lg:items-center lg:gap-4">
        <CardHeader className="min-h-32 content-center gap-3 p-0 sm:p-0 lg:min-h-28 lg:flex-1">
          <Skeleton className="h-8 w-2/3 max-w-60" />
          <Skeleton className="h-3 w-1/2 max-w-44" />
        </CardHeader>
        <Skeleton className="hidden size-28 rounded-full lg:block" />
        <Skeleton className="h-12 rounded-full lg:w-56" />
      </div>
    </Card>
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:col-span-2 lg:-mt-1">
      {[0, 1].map(i => <Card key={i} className="grid gap-2 p-3 sm:p-4 lg:gap-1">
        <div className="contents lg:flex lg:items-center lg:gap-2">
          <Skeleton className="hidden size-10 rounded-full lg:block" />
          <Skeleton className="h-8 w-3/4 lg:h-4 lg:w-32" />
        </div>
        <Skeleton className="h-5 w-2/3 lg:h-8 lg:w-40" />
      </Card>)}
    </div>
    <div className="hidden lg:col-span-2 lg:grid lg:grid-cols-4 lg:gap-3">
      {[0, 1, 2, 3].map(i => <div key={i} className="flex h-16 items-center gap-2 rounded-2xl bg-card px-4">
        <Skeleton className="size-9 rounded-full" />
        <Skeleton className="h-4 w-1/2" />
      </div>)}
    </div>
    <Card className="grid content-start gap-1 p-4 sm:p-5">
      <Skeleton className="h-6 w-32" />
      <Row icon />
      <Row icon />
    </Card>
    <div className="lg:rounded-3xl lg:bg-card lg:px-5 lg:py-2">
      <div className="flex h-11 items-center justify-between">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mr-3 h-3 w-10" />
      </div>
      <Card className="divide-y divide-border px-4 lg:px-0">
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
    <Card className="hidden lg:col-span-2 lg:flex lg:h-14 lg:items-center lg:justify-between lg:px-5">
      <Skeleton className="h-5 w-44" />
      <Skeleton className="size-4" />
    </Card>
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
