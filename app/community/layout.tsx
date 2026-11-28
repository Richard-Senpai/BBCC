export const metadata = {
  title: 'BBCC CHAT | BBCC',
  description: 'BBCC CHAT and daily spiritual encouragement for BBCC.',
}


export default function CommunityLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] transition-colors">
      <div className="max-w-md mx-auto relative">{children}</div>
    </div>
  )
}
