import { Skeleton } from '@/components/ui/Skeleton'

export default function CommunityLoading() {
  return (
    <div className="h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Top Bar Skeleton */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center gap-2">
          <Skeleton className="w-8 h-8 rounded-lg" />
          <div className="space-y-1">
            <Skeleton className="w-28 h-5" />
            <Skeleton className="w-20 h-3" />
          </div>
        </div>
        <Skeleton className="w-8 h-8 rounded-lg" />
      </div>

      {/* Messages Feed Skeleton */}
      <div className="flex-1 p-4 space-y-4 overflow-hidden">
        <div className="flex gap-2.5 items-start">
          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
          <div className="space-y-1.5 max-w-[70%]">
            <Skeleton className="w-24 h-3" />
            <Skeleton className="w-48 h-12 rounded-2xl" />
          </div>
        </div>

        <div className="flex gap-2.5 items-start justify-end">
          <div className="space-y-1.5 max-w-[70%] items-end flex flex-col">
            <Skeleton className="w-16 h-3" />
            <Skeleton className="w-56 h-10 rounded-2xl" />
          </div>
          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
        </div>

        <div className="flex gap-2.5 items-start">
          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
          <div className="space-y-1.5 max-w-[70%]">
            <Skeleton className="w-28 h-3" />
            <Skeleton className="w-64 h-16 rounded-2xl" />
          </div>
        </div>
      </div>

      {/* Input Box Skeleton */}
      <div className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <Skeleton className="w-full h-11 rounded-full" />
      </div>
    </div>
  )
}
