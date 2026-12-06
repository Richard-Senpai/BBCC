import { redirect } from 'next/navigation'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Eye, ShieldCheck } from 'lucide-react'
import { getCurrentUser, getCurrentProfile } from '@/lib/supabase/server'
import BBCCLogo from '@/components/BBCCLogo'
import ThemeToggle from '@/components/ThemeToggle'
import LogoutButton from '@/components/LogoutButton'
import { getAdminChallenges } from '@/lib/actions/admin'
import {
  getAccountabilitySummary,
  getAccountabilityMembers,
  getCourseLessonFunnel,
} from '@/lib/actions/accountability'
import { ACCOUNTABILITY_CONFIG } from '@/lib/accountability-config'
import type {
  AccountabilitySummary,
  AccountabilityMembersPage,
  CourseLessonFunnelData,
} from '@/lib/types'

const AccountabilityDashboard = dynamic(
  () => import('@/components/admin/AccountabilityDashboard'),
  { ssr: true }
)

interface AdminAnalyticsPageProps {
  searchParams?: Promise<{
    challenge?: string
  }>
}

export default async function AdminAnalyticsPage({ searchParams }: AdminAnalyticsPageProps) {
  const resolvedParams = searchParams ? await searchParams : {}

  const user = await getCurrentUser()
  if (!user) redirect('/login')

  // Strict admin role guard
  const profile = await getCurrentProfile()
  if (!profile || profile.role !== 'admin') {
    redirect('/home')
  }

  // Fetch all challenges & courses (set-based)
  const adminChallenges = await getAdminChallenges()

  // Default to selected query param -> currently active daily challenge -> most recent item
  let selectedChallenge = adminChallenges.find((c) => c.id === resolvedParams.challenge)
  if (!selectedChallenge) {
    selectedChallenge =
      adminChallenges.find((c) => c.type === 'daily' && c.status === 'active') ||
      adminChallenges[0] ||
      null
  }

  let initialSummary: AccountabilitySummary | null = null
  let initialMembersPage: AccountabilityMembersPage | null = null
  let initialFunnel: CourseLessonFunnelData | null = null
  let loadError: string | null = null

  if (selectedChallenge) {
    const isCourse = selectedChallenge.type === 'course'

    const [summaryRes, membersRes, funnelRes] = await Promise.all([
      getAccountabilitySummary(selectedChallenge.id),
      getAccountabilityMembers({
        challengeId: selectedChallenge.id,
        status: 'all',
        search: '',
        sort: 'attention',
        page: 1,
        pageSize: ACCOUNTABILITY_CONFIG.DEFAULT_PAGE_SIZE,
      }),
      isCourse ? getCourseLessonFunnel(selectedChallenge.id) : Promise.resolve({ success: true, data: undefined }),
    ])

    if (summaryRes.success && summaryRes.data) {
      initialSummary = summaryRes.data
    } else if (!summaryRes.success) {
      loadError = summaryRes.error || 'Could not load accountability summary.'
    }

    if (membersRes.success && membersRes.data) {
      initialMembersPage = membersRes.data
    } else if (!membersRes.success && !loadError) {
      loadError = membersRes.error || 'Could not load accountability members.'
    }

    if (funnelRes.success && funnelRes.data) {
      initialFunnel = funnelRes.data
    }
  }

  return (
    <main className="min-h-screen overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-ink)] pb-20 transition-colors">
      {/* ── Top Admin Bar ───────────────────────────────────── */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] sticky top-0 z-40 transition-colors">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <BBCCLogo size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xs font-semibold text-[var(--text-ink)] leading-tight truncate">
                  Believers&apos; Banquet Christian Centre
                </h1>
                <span className="text-[10px] bg-[var(--bg-subtle)] text-[var(--flame-accent)] font-medium px-2 py-0.5 rounded-full border border-[var(--border-hairline)] shrink-0">
                  Accountability
                </span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)] mt-0.5 truncate">
                {selectedChallenge
                  ? `${selectedChallenge.type === 'course' ? 'Course' : 'Challenge'}: ${selectedChallenge.name}`
                  : 'Pastoral Accountability & Reminders'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={
                selectedChallenge?.type === 'course'
                  ? `/courses/${selectedChallenge.id}?preview=true`
                  : selectedChallenge?.id
                  ? `/dashboard?challenge=${selectedChallenge.id}&preview=true`
                  : '/dashboard?preview=true'
              }
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-hairline)] px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition shadow-2xs"
              title="Preview member experience"
            >
              <Eye size={13} strokeWidth={1.75} className="text-[var(--flame-accent)]" />
              <span className="hidden sm:inline">Member View</span>
            </Link>
            <div className="hidden md:flex items-center gap-1.5 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-ink)] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)]">
              <ShieldCheck size={13} strokeWidth={1.75} className="text-[var(--flame-accent)]" />
              <span>{profile.full_name}</span>
            </div>
            <ThemeToggle />
            <LogoutButton />
          </div>
        </div>
      </header>

      {/* ── Main Accountability Container ───────────────────── */}
      <div className="max-w-6xl mx-auto px-4 pt-6">
        <AccountabilityDashboard
          challenges={adminChallenges}
          selectedChallenge={selectedChallenge}
          initialSummary={initialSummary}
          initialMembersPage={initialMembersPage}
          initialFunnel={initialFunnel}
          loadError={loadError}
        />
      </div>
    </main>
  )
}
