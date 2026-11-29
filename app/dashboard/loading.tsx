import { Skeleton } from '@/components/ui/Skeleton'

export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] pb-24">
      {/* Top navigation header skeleton */}
      <div className="sticky top-0 z-30 bg-[var(--bg-canvas)]/90 backdrop-blur-md border-b border-[var(--border-hairline)] px-4 py-3">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <Skeleton className="w-8 h-8 rounded-lg" />
          <Skeleton className="w-40 h-6" />
          <Skeleton className="w-8 h-8 rounded-lg" />
        </div>
      </div>

      <div className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {/* Segmented tabs skeleton */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-subtle)] rounded-xl">
          <Skeleton className="h-8 rounded-lg" />
          <Skeleton className="h-8 rounded-lg" />
          <Skeleton className="h-8 rounded-lg" />
        </div>

        {/* Day Header Skeleton */}
        <div className="rounded-2xl p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3 shadow-2xs">
          <Skeleton className="w-24 h-4 rounded-full" />
          <Skeleton className="w-56 h-6" />
          <Skeleton className="w-full h-12 rounded-xl" />
        </div>

        {/* Activities Checklist Skeleton */}
        <div className="space-y-2 pt-2">
          <Skeleton className="w-28 h-4" />
          <div className="space-y-2">
            <Skeleton className="w-full h-14 rounded-xl" />
            <Skeleton className="w-full h-14 rounded-xl" />
            <Skeleton className="w-full h-14 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  )
}
