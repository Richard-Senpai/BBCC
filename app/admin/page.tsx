import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  Eye,
  ShieldCheck,
  BarChart3,
  Megaphone,
  Users,
  Flame,
  Calendar,
  UserCheck,
  BookOpen,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { createClient, getCurrentUser, getCurrentProfile } from '@/lib/supabase/server'
import BBCCLogo from '@/components/BBCCLogo'
import ThemeToggle from '@/components/ThemeToggle'
import LogoutButton from '@/components/LogoutButton'
import { calculateMemberStreakFromCompletions } from '@/lib/streak-utils'
import { getAdminChallenges } from '@/lib/actions/admin'
import type { MemberRosterItem } from '@/components/admin/MemberRosterTable'

const AdminChallengeSelector = dynamic(() => import('@/components/admin/AdminChallengeSelector'), { ssr: true })
const ChallengesManager = dynamic(() => import('@/components/admin/ChallengesManager'), { ssr: true })
const ScheduleSettingsCard = dynamic(() => import('@/components/admin/ScheduleSettingsCard'), { ssr: true })
const CurriculumArchitect = dynamic(() => import('@/components/admin/CurriculumArchitect'), { ssr: true })
const MemberRosterTable = dynamic(() => import('@/components/admin/MemberRosterTable'), { ssr: true })
const AnnouncementManager = dynamic(() => import('@/components/admin/AnnouncementManager'), { ssr: true })
const PendingApprovalsSection = dynamic(() => import('@/components/admin/PendingApprovalsSection'), { ssr: true })
import type {
  Profile,
  ChallengeSettings,
  ChallengeDayWithActivities,
  DayCompletionCount,
  AnnouncementWithAuthor,
} from '@/lib/types'

interface AdminPageProps {
  searchParams?: Promise<{
    challenge?: string
  }>
}

export default async function AdminPage({ searchParams }: AdminPageProps) {
  const resolvedParams = searchParams ? await searchParams : {}
  const supabase = await createClient()

  const user = await getCurrentUser()
  if (!user) redirect('/login')

  // Double-check admin role
  const profile = await getCurrentProfile()
  if (!profile || profile.role !== 'admin') {
    redirect('/dashboard')
  }

  // Fetch all challenges first to determine target challenge scope
  const adminChallenges = await getAdminChallenges()

  let selectedChallenge = adminChallenges.find((c) => c.id === resolvedParams.challenge)
  if (!selectedChallenge) {
    selectedChallenge = adminChallenges.find((c) => c.status === 'active') || adminChallenges[0] || null
  }
  const targetChallengeId = selectedChallenge?.id

  // Fetch all admin data in parallel
  let daysQuery = supabase
    .from('challenge_days')
    .select('*, activities(id, challenge_day_id, description, sort_order, video_url)')
    .order('day_number', { ascending: true })

  if (targetChallengeId) {
    daysQuery = daysQuery.eq('challenge_id', targetChallengeId)
  }

  let completionsQuery = supabase
    .from('completions')
    .select('user_id, challenge_day_id, completed_at, challenge_days!inner(day_number, challenge_id)')

  if (targetChallengeId) {
    completionsQuery = completionsQuery.eq('challenge_days.challenge_id', targetChallengeId)
  }

  const [
    daysRes,
    countsRes,
    currentDayRes,
    membersRes,
    completionsRes,
    announcementsRes,
  ] = await Promise.all([
    daysQuery,
    targetChallengeId
      ? supabase.rpc('get_day_completion_counts', { target_challenge_id: targetChallengeId })
      : supabase.rpc('get_day_completion_counts'),
    targetChallengeId
      ? supabase.rpc('get_current_challenge_day', { target_challenge_id: targetChallengeId })
      : supabase.rpc('get_current_challenge_day'),
    supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false }),
    completionsQuery,
    supabase
      .from('announcements')
      .select('id, title, body, created_by, created_at, profiles(full_name, avatar_url, role)')
      .order('created_at', { ascending: false }),
  ])

  const rawDays = daysRes.data ?? []
  const days: ChallengeDayWithActivities[] = rawDays.map((d) => ({
    ...d,
    activities: (d.activities ?? []).sort((a, b) => a.sort_order - b.sort_order),
  }))

  const completionCounts: DayCompletionCount[] = (countsRes.data as DayCompletionCount[] | null) ?? []
  const currentDay = (currentDayRes.data as number) ?? 0
  const allMembers: Profile[] = membersRes.data ?? []
  const pendingMembers = allMembers.filter((m) => m.role !== 'admin' && m.status === 'pending')
  const approvedMembers = allMembers.filter((m) => m.role === 'admin' || m.status === 'approved' || !m.status)
  const rejectedMembers = allMembers.filter((m) => m.role !== 'admin' && m.status === 'rejected')
  const allCompletions = completionsRes.data ?? []
  const announcements: AnnouncementWithAuthor[] = (announcementsRes.data as unknown as AnnouncementWithAuthor[]) ?? []

  // Calculate Member Roster details for active approved members in memory (eliminates N+1 RPC loop)
  const rosterItems: MemberRosterItem[] = approvedMembers.map((m) => {
    const userComps = allCompletions.filter((c) => c.user_id === m.id)
    const lastComp = userComps.sort(
      (a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()
    )[0]

    const dayNumbers = userComps
      .map((c) => (c.challenge_days as any)?.day_number)
      .filter((n): n is number => typeof n === 'number')

    const { currentStreak, longestRun } = calculateMemberStreakFromCompletions(dayNumbers, currentDay)

    return {
      id: m.id,
      full_name: m.full_name || 'Anonymous Believer',
      email: m.email,
      fellowship_unit: m.fellowship_unit || 'General Assembly',
      avatar_url: m.avatar_url ?? null,
      display_tag: m.display_tag ?? null,
      role: m.role,
      current_streak: currentStreak,
      longest_run: longestRun,
      total_completed: userComps.length,
      last_activity_date: lastComp?.completed_at ?? null,
    }
  })

  const durationDays = selectedChallenge?.duration_days ?? 40
  const challengeName = selectedChallenge?.name ?? 'Overcomer'
  const startDateStr = selectedChallenge?.start_date ?? null

  // ── Stat calculations ──────────────────────────────────────
  const readyDaysCount = days.filter((d) => (d.activities?.length ?? 0) > 0).length
  const readinessPct = Math.round((readyDaysCount / durationDays) * 100)
  const totalEnrolled = approvedMembers.length

  const avgStreak =
    rosterItems.length > 0
      ? Math.round(
          rosterItems.reduce((acc, curr) => acc + curr.current_streak, 0) /
            rosterItems.length
        )
      : 0

  const endDateStr = (() => {
    if (!startDateStr) return 'Not set'
    const d = new Date(startDateStr)
    d.setDate(d.getDate() + (durationDays - 1))
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  })()

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] pb-20 transition-colors">
      {/* ── Top Admin Bar ───────────────────────────────────── */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] sticky top-0 z-40 transition-colors">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BBCCLogo size="sm" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xs font-semibold text-[var(--text-ink)] leading-tight">
                  Believers&apos; Banquet Christian Centre
                </h1>
                <span className="text-[10px] bg-[var(--bg-subtle)] text-[var(--flame-accent)] font-medium px-2 py-0.5 rounded-full border border-[var(--border-hairline)]">
                  Ile-Ife Assembly
                </span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                {selectedChallenge?.type === 'course'
                  ? `Course: ${challengeName} — Pastoral Administration`
                  : `${durationDays} Days of ${challengeName} — Pastoral Administration`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href={
                selectedChallenge?.type === 'course'
                  ? `/courses/${selectedChallenge.id}?preview=true`
                  : selectedChallenge?.id
                  ? `/dashboard?challenge=${selectedChallenge.id}&preview=true`
                  : '/dashboard?preview=true'
              }
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-hairline)] px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition shadow-2xs"
              title="Preview member dashboard experience"
            >
              <Eye size={13} strokeWidth={1.75} className="text-[var(--flame-accent)]" />
              <span>Member View</span>
            </Link>

            <div className="hidden sm:flex items-center gap-1.5 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-ink)] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)]">
              <ShieldCheck size={13} strokeWidth={1.75} className="text-[var(--flame-accent)]" />
              <span>{profile.full_name}</span>
            </div>
            <ThemeToggle />
            <LogoutButton />
          </div>
        </div>
      </header>

      {/* ── Main Container ──────────────────────────────────── */}
      <div className="max-w-6xl mx-auto px-4 pt-6">
        {/* Header Section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-6">
          <div>
            <span className="inline-flex items-center gap-1.5 bg-[var(--bg-subtle)] text-[var(--olive-accent)] text-xs font-medium px-2.5 py-0.5 rounded-full mb-1.5 border border-[var(--border-hairline)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--olive-accent)] inline-block" />
              Corporate Consecration &amp; Dominion
            </span>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--text-ink)]">
              Curriculum &amp; Fellowship Management
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Supervising devotional milestones, prayer adherence, and daily spiritual nourishment across Ile-Ife fellowships.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            <Link
              href={targetChallengeId ? `/admin/analytics?challenge=${targetChallengeId}` : '/admin/analytics'}
              className="text-xs font-medium text-[var(--text-ink)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] px-3 py-1.5 rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <BarChart3 size={13} strokeWidth={1.75} className="text-[var(--flame-accent)]" />
              <span>Accountability &amp; Reminders</span>
            </Link>
            {pendingMembers.length > 0 && (
              <a
                href="#pending-approvals"
                className="text-xs font-semibold text-[var(--flame-accent)] bg-[var(--flame-subtle)] border border-[var(--flame-accent)]/30 hover:bg-[var(--flame-accent)]/15 px-3 py-1.5 rounded-lg shadow-2xs transition flex items-center gap-1.5 cursor-pointer animate-pulse"
                title="Review pending member signups"
              >
                <UserCheck size={13} strokeWidth={2} />
                <span>{pendingMembers.length} Pending Approval{pendingMembers.length > 1 ? 's' : ''}</span>
              </a>
            )}
            <a
              href="#announcement-manager"
              className="text-xs font-medium text-white bg-[var(--flame-accent)] hover:opacity-95 px-3 py-1.5 rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Megaphone size={13} strokeWidth={1.75} />
              <span>Broadcast Notice</span>
            </a>
          </div>
        </div>

        {/* ── Pending Approvals Alert Banner ─────────────────────── */}
        {pendingMembers.length > 0 && (
          <div className="mb-6 p-4 rounded-xl bg-[var(--flame-subtle)] border border-[var(--flame-accent)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--flame-accent)] text-white flex items-center justify-center shrink-0 shadow-2xs">
                <UserCheck size={20} strokeWidth={2} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-[var(--text-ink)]">
                    {pendingMembers.length} New Membership Application{pendingMembers.length > 1 ? 's' : ''} Awaiting Approval
                  </p>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--flame-accent)] text-white">
                    Action Required
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Confirm these disciples belong to the BBCC congregation before granting access to dashboard, chat, and challenge milestones.
                </p>
              </div>
            </div>
            <a
              href="#pending-approvals"
              className="text-xs font-semibold text-white bg-[var(--flame-accent)] hover:opacity-95 px-3.5 py-2 rounded-xl shadow-xs transition flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
            >
              <span>Review Applications</span>
              <span>&darr;</span>
            </a>
          </div>
        )}

        {/* ── Challenge Scope & Live Synchronization Readout ─────────── */}
        <div className="mb-6">
          <AdminChallengeSelector
            challenges={adminChallenges}
            selectedChallengeId={targetChallengeId ?? ''}
          />
        </div>

        {/* ── 4 Stat Summary Cards ────────────────────────────── */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {selectedChallenge?.type === 'course' ? (
            <>
              {/* Card 1: Curriculum Depth */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Curriculum Depth
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {selectedChallenge.lesson_count ?? 0} <span className="text-xs font-normal text-[var(--text-muted)]">Lessons</span>
                  </p>
                  <p className="text-[10px] text-[var(--olive-accent)] font-medium mt-0.5">
                    {selectedChallenge.is_published ? 'Published & Active' : 'Draft in Progress'}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center font-bold text-[var(--flame-accent)] text-xs">
                  <BookOpen size={16} strokeWidth={1.75} />
                </div>
              </div>

              {/* Card 2: Enrolled Students */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Enrolled Students
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {selectedChallenge.participant_count ?? 0} <span className="text-xs font-normal text-[var(--text-muted)]">Enrolled</span>
                  </p>
                  <p className="text-[10px] text-[var(--olive-accent)] font-medium mt-0.5">
                    {selectedChallenge.members_started ?? 0} Active Learners
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Users size={16} strokeWidth={1.75} />
                </div>
              </div>

              {/* Card 3: Completions */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Completions
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {selectedChallenge.members_completed ?? 0} <span className="text-xs font-normal text-[var(--text-muted)]">Finished</span>
                  </p>
                  <p className="text-[10px] text-[var(--flame-accent)] font-medium mt-0.5">
                    {selectedChallenge.participant_count
                      ? `${Math.round(((selectedChallenge.members_completed ?? 0) / selectedChallenge.participant_count) * 100)}% Rate`
                      : 'No completions yet'}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--flame-accent)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Flame size={16} strokeWidth={1.75} />
                </div>
              </div>

              {/* Card 4: Access Policy */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Access Policy
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {selectedChallenge.access_mode === 'unlimited'
                      ? 'Unlimited'
                      : selectedChallenge.access_mode === 'fixed_end'
                      ? 'Fixed End'
                      : `${selectedChallenge.access_days ?? 0} Days`}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)] font-medium mt-0.5">
                    {selectedChallenge.enrollment_mode === 'approval' ? 'Approval Required' : 'Open Access'}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Calendar size={16} strokeWidth={1.75} />
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Card 1: Curriculum Readiness */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Curriculum Readiness
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {readyDaysCount} / {durationDays} <span className="text-xs font-normal text-[var(--text-muted)]">Days</span>
                  </p>
                  <p className="text-[10px] text-[var(--olive-accent)] font-medium mt-0.5">
                    {readinessPct}% Complete ({Math.max(0, durationDays - readyDaysCount)} Remaining)
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center font-bold text-[var(--flame-accent)] text-xs">
                  {readinessPct}%
                </div>
              </div>

              {/* Card 2: Active Members */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Active Church Members
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {totalEnrolled} <span className="text-xs font-normal text-[var(--text-muted)]">Enrolled</span>
                  </p>
                  <p className="text-[10px] text-[var(--olive-accent)] font-medium mt-0.5">
                    All Active in Cohort
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Users size={16} strokeWidth={1.75} />
                </div>
              </div>

              {/* Card 3: Collective Streak */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Collective Church Streak
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    {avgStreak} <span className="text-xs font-normal text-[var(--text-muted)]">Days Avg.</span>
                  </p>
                  <p className="text-[10px] text-[var(--flame-accent)] font-medium mt-0.5">
                    High Spiritual Adherence
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--flame-accent)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Flame size={16} strokeWidth={1.75} />
                </div>
              </div>

              {/* Card 4: Challenge Timeline */}
              <div className="bg-[var(--bg-surface)] rounded-xl p-4 shadow-xs border border-[var(--border-hairline)] flex items-center justify-between transition-colors">
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                    Challenge Timeline
                  </p>
                  <p className="text-lg font-bold tracking-tight text-[var(--text-ink)] mt-1">
                    Day {currentDay > 0 ? currentDay : 0}{' '}
                    <span className="text-xs font-normal text-[var(--text-muted)]">of {durationDays}</span>
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)] font-medium mt-0.5">
                    Ends {endDateStr}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] flex items-center justify-center border border-[var(--border-hairline)]">
                  <Calendar size={16} strokeWidth={1.75} />
                </div>
              </div>
            </>
          )}
        </section>

        {/* ── Section 0: Challenges Manager ─────────────────────── */}
        <div className="mt-6">
          <ChallengesManager
            challenges={adminChallenges}
            selectedChallengeId={targetChallengeId ?? ''}
          />
        </div>

        {/* ── Section 1: Schedule Settings ────────────────────── */}
        <div className="mt-6">
          <ScheduleSettingsCard
            challenge={selectedChallenge}
            allChallenges={adminChallenges}
            hasChallengeDays={days.length > 0}
            existingDaysCount={days.length}
          />
        </div>

        {/* ── Section: Church Announcements & Broadcasts ────────── */}
        <div className="mt-6">
          <AnnouncementManager initialAnnouncements={announcements} />
        </div>

        {/* ── Section: Pending Membership Approvals ─────────────── */}
        <div className="mt-6">
          <PendingApprovalsSection
            initialPendingMembers={pendingMembers}
            initialRejectedMembers={rejectedMembers}
          />
        </div>

        {/* ── Section 2: Curriculum Matrix & Architect ─── */}
        {selectedChallenge?.type !== 'course' && (
          <div className="mt-6">
            <CurriculumArchitect
              days={days}
              completionCounts={completionCounts}
              startDate={startDateStr}
              durationDays={durationDays}
              challengeName={challengeName}
              challengeId={targetChallengeId}
              challenges={adminChallenges}
              challengeStatus={selectedChallenge?.status !== 'course' ? selectedChallenge?.status : undefined}
            />
          </div>
        )}

        {/* ── Section 3: Fellowship Member Roster ──────────────── */}
        <div className="mt-6">
          <MemberRosterTable
            members={rosterItems}
            durationDays={durationDays}
            challengeId={targetChallengeId}
          />
        </div>
      </div>
    </main>
  )
}
