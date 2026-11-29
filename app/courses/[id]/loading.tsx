import { Skeleton } from '@/components/ui/Skeleton'

export default function CourseDetailLoading() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] pb-24">
      <div className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {/* Top Header */}
        <div className="flex items-center justify-between py-2">
          <Skeleton className="w-8 h-8 rounded-lg" />
          <Skeleton className="w-36 h-6" />
          <Skeleton className="w-8 h-8 rounded-lg" />
        </div>

        {/* Hero Card */}
        <div className="rounded-2xl p-5 border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3 shadow-2xs">
          <Skeleton className="w-20 h-4 rounded-full" />
          <Skeleton className="w-48 h-6" />
          <Skeleton className="w-full h-10 rounded-xl" />
        </div>

        {/* Lessons Outline Skeleton */}
        <div className="space-y-2 pt-2">
          <Skeleton className="w-28 h-4 mb-2" />
          <Skeleton className="w-full h-16 rounded-xl" />
          <Skeleton className="w-full h-16 rounded-xl" />
          <Skeleton className="w-full h-16 rounded-xl" />
        </div>
      </div>
    </div>
  )
}
