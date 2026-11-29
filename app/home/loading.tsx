import { Skeleton } from '@/components/ui/Skeleton'

export default function HomeLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <div className="max-w-md mx-auto px-4 pt-4 pb-24 space-y-4">
        {/* Top bar skeleton */}
        <div className="flex items-center justify-between py-2">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-full" />
            <div className="space-y-1.5">
              <Skeleton className="w-20 h-3" />
              <Skeleton className="w-28 h-4" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="w-8 h-8 rounded-lg" />
            <Skeleton className="w-8 h-8 rounded-lg" />
          </div>
        </div>

        {/* Hero Card Skeleton */}
        <div className="rounded-2xl p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4 shadow-2xs">
          <div className="flex justify-between items-start">
            <div className="space-y-2">
              <Skeleton className="w-24 h-4 rounded-full" />
              <Skeleton className="w-48 h-6" />
            </div>
            <Skeleton className="w-12 h-12 rounded-xl" />
          </div>
          <Skeleton className="w-full h-3 rounded-full" />
          <div className="flex justify-between pt-1">
            <Skeleton className="w-24 h-4" />
            <Skeleton className="w-20 h-4" />
          </div>
        </div>

        {/* Quick Stats Grid Skeleton */}
        <div className="grid grid-cols-3 gap-2.5">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>

        {/* In-progress course skeleton */}
        <div className="space-y-2 pt-2">
          <Skeleton className="w-32 h-4" />
          <Skeleton className="w-full h-24 rounded-2xl" />
        </div>

        {/* Announcement skeleton */}
        <Skeleton className="w-full h-28 rounded-2xl" />
      </div>
    </div>
  )
}
