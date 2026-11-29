import { Skeleton } from '@/components/ui/Skeleton'

export default function ChallengesLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <div className="max-w-md mx-auto px-4 pt-4 pb-24 space-y-4">
        {/* Top bar skeleton */}
        <div className="flex items-center justify-between py-2">
          <Skeleton className="w-28 h-6" />
          <div className="flex items-center gap-2">
            <Skeleton className="w-8 h-8 rounded-lg" />
            <Skeleton className="w-8 h-8 rounded-lg" />
          </div>
        </div>

        {/* Section title */}
        <div className="pt-2">
          <Skeleton className="w-36 h-4 mb-3" />
          {/* Active challenge card skeleton */}
          <div className="rounded-2xl p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4 shadow-2xs">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <Skeleton className="w-20 h-4 rounded-full" />
                <Skeleton className="w-52 h-6" />
              </div>
              <Skeleton className="w-10 h-10 rounded-xl" />
            </div>
            <Skeleton className="w-full h-3 rounded-full" />
            <div className="flex justify-between items-center pt-2">
              <Skeleton className="w-24 h-4" />
              <Skeleton className="w-28 h-8 rounded-xl" />
            </div>
          </div>
        </div>

        {/* Courses Section title */}
        <div className="pt-4 space-y-3">
          <Skeleton className="w-24 h-4" />
          <div className="rounded-2xl p-4 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3 shadow-2xs">
            <Skeleton className="w-40 h-5" />
            <Skeleton className="w-full h-3" />
            <div className="flex justify-between items-center pt-1">
              <Skeleton className="w-20 h-4" />
              <Skeleton className="w-24 h-8 rounded-xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
