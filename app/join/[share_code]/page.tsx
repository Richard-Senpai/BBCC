import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import {
  Calendar,
  Lock,
  Clock,
  ArrowLeft,
  BookOpen,
  Flame,
  ShieldCheck,
  Eye,
  ArrowRight,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
} from 'lucide-react'
import { createClient, getCurrentUser, getCurrentProfile } from '@/lib/supabase/server'
import {
  getSharePreview,
  getChallengeByShareCode,
  setSessionChallenge,
} from '@/lib/actions/challenges'
import { NEXT_DESTINATION_COOKIE } from '@/lib/share-utils'
import BBCCLogo from '@/components/BBCCLogo'
import ThemeToggle from '@/components/ThemeToggle'
import RequestJoinButton from '@/components/join/RequestJoinButton'
import type { Challenge, Profile } from '@/lib/types'

interface PageProps {
  params: Promise<{ share_code: string }>
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

/**
 * Generate Open Graph metadata safely using public SECURITY DEFINER preview function.
 * Never exposes private tables or member info to crawlers or anon users.
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { share_code } = await params
  const preview = await getSharePreview(share_code)

  if (!preview || preview.status === 'unavailable') {
    return {
      title: 'Link Not Available | BBCC Challenge Hub',
      description: 'This challenge or course link is no longer available.',
    }
  }

  const typeLabel = preview.type === 'course' ? 'Course' : 'Daily Challenge'
  const title = `${preview.name} | BBCC Challenge Hub`
  const description =
    preview.description ||
    `Join ${preview.name} (${typeLabel}) on Believers' Banquet Christian Centre Challenge Hub.`

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      images: ['/icon.png'],
    },
    twitter: {
      card: 'summary',
      title,
      description,
      images: ['/icon.png'],
    },
  }
}

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return ''
  try {
    const d = new Date(dateStr + (dateStr.includes('T') ? '' : 'T00:00:00Z'))
    return d.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return dateStr
  }
}

export default async function JoinShareCodePage({ params }: PageProps) {
  const { share_code } = await params
  const code = (share_code || '').trim()

  const user = await getCurrentUser()

  // ────────────────────────────────────────────────────────────
  // CASE A: ANONYMOUS VISITOR (Not logged in)
  // ────────────────────────────────────────────────────────────
  if (!user) {
    const preview = await getSharePreview(code)

    if (!preview || preview.status === 'unavailable') {
      return (
        <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
          <div className="absolute top-4 right-4">
            <ThemeToggle />
          </div>
          <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-muted)] flex items-center justify-center">
              <ShieldAlert size={22} />
            </div>
            <h1 className="text-base font-semibold text-[var(--text-ink)]">
              This Link Isn&apos;t Available
            </h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              The challenge or course you are looking for may have ended, been removed, or isn&apos;t live yet.
            </p>
            <Link
              href="/signup?tab=login"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--flame-accent)] text-white text-xs font-semibold shadow-xs"
            >
              <span>Go to Sign In</span>
              <ArrowRight size={13} />
            </Link>
          </div>
        </main>
      )
    }

    const isCourse = preview.type === 'course'
    const isUpcoming = preview.status === 'upcoming'
    const joinDest = `/join/${code}`

    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>

        {/* Church branding */}
        <div className="mb-6 text-center">
          <BBCCLogo size="lg" className="mx-auto mb-3" />
          <h1 className="text-base font-semibold tracking-tight text-[var(--text-ink)]">
            Believers&apos; Banquet Christian Centre
          </h1>
          <p className="text-[var(--flame-accent)] text-xs font-medium mt-0.5">
            ...Raising Kingdom Leaders
          </p>
        </div>

        {/* Public Invitation Card */}
        <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs overflow-hidden">
          <div className="p-6 text-center space-y-4">
            {/* Type badge */}
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-hairline)]">
              {isCourse ? (
                <>
                  <BookOpen size={11} className="text-purple-600 dark:text-purple-400" />
                  <span>Interactive Course</span>
                </>
              ) : (
                <>
                  <Flame size={11} className="text-[var(--flame-accent)]" />
                  <span>Daily Challenge</span>
                </>
              )}
            </div>

            <div>
              <h2 className="text-lg font-bold text-[var(--text-ink)] leading-snug">
                {preview.name}
              </h2>
              {preview.description && (
                <p className="text-xs text-[var(--text-muted)] mt-1.5 line-clamp-3 leading-relaxed">
                  {preview.description}
                </p>
              )}
            </div>

            {/* Status / Enrollment details */}
            <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-left text-xs space-y-1">
              {isUpcoming && preview.start_date && (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Starts:</span>
                  <span className="font-semibold text-[var(--text-ink)]">
                    {formatDate(preview.start_date)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-muted)]">Enrollment:</span>
                <span className="font-semibold text-[var(--flame-accent)]">
                  {preview.enrollment_mode === 'approval'
                    ? 'Requires pastoral approval'
                    : 'Open to BBCC members'}
                </span>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <Link
                href={`/signup?tab=login&next=${encodeURIComponent(joinDest)}`}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--flame-accent)] hover:opacity-90 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-xs"
              >
                <span>Already have an account? Log in</span>
                <ArrowRight size={13} />
              </Link>
              <Link
                href={`/signup?tab=register&next=${encodeURIComponent(joinDest)}`}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-hairline)] text-[var(--text-ink)] text-xs font-medium flex items-center justify-center gap-1.5 transition"
              >
                <Sparkles size={13} />
                <span>Create account</span>
              </Link>
              <p className="text-[11px] text-[var(--text-muted)] pt-1 text-center">
                Opened from WhatsApp or another app? Log in with your church account to jump straight in.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 text-center">
          <p className="text-xs text-[var(--text-ink)] font-medium">
            Believers&apos; Banquet Christian Centre
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            BBCC, Ile-Ife, Osun State
          </p>
        </div>
      </main>
    )
  }

  // ────────────────────────────────────────────────────────────
  // CASE B: AUTHENTICATED USER
  // ────────────────────────────────────────────────────────────
  const profile = await getCurrentProfile()
  const supabase = await createClient()

  // 1. Pending or Rejected church account holding check
  if (profile && profile.role !== 'admin' && (profile.status === 'pending' || profile.status === 'rejected')) {
    const cookieStore = await cookies()
    cookieStore.set(NEXT_DESTINATION_COOKIE, `/join/${code}`, {
      path: '/',
      maxAge: 3600, // 1 hour max
      sameSite: 'lax',
    })
    redirect('/pending')
  }

  // 2. Fetch challenge row (using authenticated member permissions)
  const challenge: Challenge | null = await getChallengeByShareCode(code)

  if (!challenge) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-muted)] flex items-center justify-center">
            <ShieldAlert size={22} />
          </div>
          <h1 className="text-base font-semibold text-[var(--text-ink)]">
            This Link Isn&apos;t Available
          </h1>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            The challenge or course you are looking for may have been removed or isn&apos;t live yet.
          </p>
          <Link
            href="/challenges"
            className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--flame-accent)] text-white text-xs font-semibold shadow-xs"
          >
            <ArrowLeft size={13} />
            <span>Go to Challenges</span>
          </Link>
        </div>
      </main>
    )
  }

  // 3. Admin user experience
  if (profile?.role === 'admin') {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs overflow-hidden">
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--flame-subtle)] text-[var(--flame-accent)] border border-[var(--flame-accent)]/20 flex items-center justify-center">
              <ShieldCheck size={22} />
            </div>

            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-subtle)] text-[var(--flame-accent)] border border-[var(--border-hairline)] mb-2">
                <span>Administrator Access</span>
              </div>
              <h1 className="text-lg font-bold text-[var(--text-ink)]">
                {challenge.name}
              </h1>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                You are viewing this link as church administrator.
              </p>
            </div>

            <div className="pt-2 space-y-2">
              <Link
                href={`/admin?challenge=${challenge.id}`}
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--flame-accent)] hover:opacity-90 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-xs"
              >
                <span>Open in Admin Dashboard</span>
                <ArrowRight size={13} />
              </Link>
              <Link
                href={
                  challenge.type === 'course'
                    ? `/courses/${challenge.id}?preview=true`
                    : `/dashboard?challenge=${challenge.id}&preview=true`
                }
                className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-hairline)] text-[var(--text-ink)] text-xs font-medium flex items-center justify-center gap-1.5 transition"
              >
                <Eye size={13} />
                <span>Preview as Member</span>
              </Link>
            </div>
          </div>
        </div>
      </main>
    )
  }

  // 4. Approved Member Experience
  // Check enrollment row
  const { data: enrollment } = await supabase
    .from('challenge_enrollments')
    .select('id, status')
    .eq('challenge_id', challenge.id)
    .eq('user_id', user.id)
    .maybeSingle()

  const userEnrollmentStatus = enrollment?.status ?? 'none'
  const isEnrolled = challenge.enrollment_mode === 'open' || userEnrollmentStatus === 'approved'

  // ─────────────────────────────────────────────
  // 4A. COURSE TYPE
  // ─────────────────────────────────────────────
  if (challenge.type === 'course') {
    if (!challenge.is_published) {
      return (
        <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
          <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <Clock size={22} />
            </div>
            <h1 className="text-base font-semibold text-[var(--text-ink)]">
              Course Not Available Yet
            </h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              This course is currently being prepared by church administration and is not live yet.
            </p>
            <Link
              href="/challenges"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-hairline)] text-xs font-semibold"
            >
              <ArrowLeft size={13} />
              <span>Back to Challenges</span>
            </Link>
          </div>
        </main>
      )
    }

    // Check expiry
    const now = new Date()
    const tz = challenge.timezone || 'Africa/Lagos'
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now)

    let isExpired = false
    let expiryDateFormatted = ''
    if (challenge.access_mode === 'fixed_end' && challenge.access_end_date) {
      if (todayStr > challenge.access_end_date) {
        isExpired = true
        expiryDateFormatted = formatDate(challenge.access_end_date)
      }
    } else if (challenge.access_mode === 'per_member_days' && challenge.access_days) {
      const { data: progress } = (await supabase
        .from('course_member_progress' as any)
        .select('started_at')
        .eq('course_id', challenge.id)
        .eq('user_id', user.id)
        .maybeSingle()) as { data: { started_at: string | null } | null }

      if (progress?.started_at) {
        const startTime = new Date(progress.started_at).getTime()

        const expiryTime = startTime + challenge.access_days * 86400000
        if (now.getTime() >= expiryTime) {
          isExpired = true
          expiryDateFormatted = formatDate(new Date(expiryTime).toISOString())
        }
      }
    }

    if (isExpired) {
      return (
        <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
          <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Lock size={22} />
            </div>
            <h1 className="text-base font-semibold text-[var(--text-ink)]">
              Course Access Ended
            </h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Your access to this course ended on {expiryDateFormatted}. Please reach out to church admin.
            </p>
            <Link
              href="/challenges"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-hairline)] text-xs font-semibold"
            >
              <ArrowLeft size={13} />
              <span>Back to Challenges</span>
            </Link>
          </div>
        </main>
      )
    }

    // Has access: straight in!
    if (isEnrolled) {
      redirect(`/courses/${challenge.id}`)
    }

    // Approval-mode course and not enrolled:
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
            <BookOpen size={22} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[var(--text-ink)]">
              {challenge.name}
            </h1>
            {challenge.description && (
              <p className="text-xs text-[var(--text-muted)] mt-1.5 leading-relaxed">
                {challenge.description}
              </p>
            )}
          </div>

          {userEnrollmentStatus === 'pending' ? (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium">
              Join Request Under Review: Church admin is reviewing your request.
            </div>
          ) : userEnrollmentStatus === 'rejected' ? (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 text-xs font-medium">
              Not Enrolled: Your entry request was not approved. Please reach out to church admin.
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-muted)] bg-[var(--bg-subtle)] p-2.5 rounded-xl border border-[var(--border-hairline)]">
                This course requires enrollment approval before lessons can be accessed.
              </p>
              <RequestJoinButton challengeId={challenge.id} challengeName={challenge.name} />
            </div>
          )}

          <Link
            href="/challenges"
            className="inline-flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-ink)] pt-2"
          >
            <ArrowLeft size={13} />
            <span>Back to Challenges</span>
          </Link>
        </div>
      </main>
    )
  }

  // ─────────────────────────────────────────────
  // 4B. DAILY CHALLENGE TYPE
  // ─────────────────────────────────────────────
  const tz = challenge.timezone || 'Africa/Lagos'
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
  const startStr = challenge.start_date || '2026-01-01'
  const duration = challenge.duration_days || 40
  const endDateTime = new Date(new Date(startStr + 'T00:00:00Z').getTime() + (duration - 1) * 86400000)
  const endStr = endDateTime.toISOString().split('T')[0]

  let dailyStatus: 'upcoming' | 'active' | 'completed' = 'active'
  if (todayStr < startStr) {
    dailyStatus = 'upcoming'
  } else if (todayStr > endStr) {
    dailyStatus = 'completed'
  }

  // Case: Upcoming daily challenge
  if (dailyStatus === 'upcoming') {
    const todayDate = new Date(todayStr + 'T00:00:00Z').getTime()
    const startDate = new Date(startStr + 'T00:00:00Z').getTime()
    const diffDays = Math.max(1, Math.round((startDate - todayDate) / 86400000))

    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--flame-subtle)] text-[var(--flame-accent)] border border-[var(--flame-accent)]/20 flex items-center justify-center">
            <Calendar size={22} />
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--flame-subtle)] text-[var(--flame-accent)] border border-[var(--flame-accent)]/20 mb-2">
              <span>Starts in {diffDays} {diffDays === 1 ? 'day' : 'days'}</span>
            </div>
            <h1 className="text-lg font-bold text-[var(--text-ink)]">
              {challenge.name}
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Launches {formatDate(startStr)} • {duration} Days of Consecration
            </p>
          </div>

          {challenge.enrollment_mode === 'approval' && (
            <div className="pt-2">
              {userEnrollmentStatus === 'pending' ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium">
                  Entry Request Received: Church admin is reviewing your entry.
                </div>
              ) : userEnrollmentStatus === 'rejected' ? (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 text-xs font-medium">
                  Not Enrolled: Your entry request was not approved.
                </div>
              ) : userEnrollmentStatus === 'approved' ? (
                <div className="p-3 rounded-xl bg-[var(--covenant-subtle)] border border-[var(--covenant-accent)]/20 text-[var(--covenant-accent)] text-xs font-medium flex items-center justify-center gap-1.5">
                  <CheckCircle2 size={13} />
                  <span>Enrolled & Ready! Opens on launch day.</span>
                </div>
              ) : (
                <RequestJoinButton challengeId={challenge.id} challengeName={challenge.name} />
              )}
            </div>
          )}

          {challenge.enrollment_mode === 'open' && (
            <div className="p-3 rounded-xl bg-[var(--covenant-subtle)] border border-[var(--covenant-accent)]/20 text-[var(--covenant-accent)] text-xs font-medium flex items-center justify-center gap-1.5">
              <CheckCircle2 size={13} />
              <span>Open enrollment: Access opens on {formatDate(startStr)}</span>
            </div>
          )}

          <Link
            href="/challenges"
            className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-hairline)] text-xs font-semibold"
          >
            <ArrowLeft size={13} />
            <span>Go to Challenges</span>
          </Link>
        </div>
      </main>
    )
  }

  // Case: Active daily challenge
  if (dailyStatus === 'active') {
    if (isEnrolled) {
      await setSessionChallenge(challenge.id)
      redirect(`/dashboard?challenge=${challenge.id}`)
    }

    // Approval mode & not enrolled:
    return (
      <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--flame-subtle)] text-[var(--flame-accent)] border border-[var(--flame-accent)]/20 flex items-center justify-center">
            <Lock size={22} />
          </div>

          <div>
            <h1 className="text-lg font-bold text-[var(--text-ink)]">
              {challenge.name}
            </h1>
            {challenge.description && (
              <p className="text-xs text-[var(--text-muted)] mt-1.5 leading-relaxed">
                {challenge.description}
              </p>
            )}
          </div>

          {userEnrollmentStatus === 'pending' ? (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium">
              Join Request Under Review: Church admin is reviewing your entry request.
            </div>
          ) : userEnrollmentStatus === 'rejected' ? (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 text-xs font-medium">
              Not Enrolled: Your entry request was not approved. Please reach out to church admin.
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-muted)] bg-[var(--bg-subtle)] p-2.5 rounded-xl border border-[var(--border-hairline)]">
                This challenge requires pastoral approval to join.
              </p>
              <RequestJoinButton challengeId={challenge.id} challengeName={challenge.name} />
            </div>
          )}

          <Link
            href="/challenges"
            className="inline-flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-ink)] pt-2"
          >
            <ArrowLeft size={13} />
            <span>Back to Challenges</span>
          </Link>
        </div>
      </main>
    )
  }

  // Case: Completed daily challenge
  if (isEnrolled) {
    await setSessionChallenge(challenge.id)
    redirect(`/dashboard?challenge=${challenge.id}`)
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-8 bg-[var(--bg-canvas)] text-[var(--text-ink)] relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-sm bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-2xl shadow-xs p-6 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-hairline)] flex items-center justify-center">
          <Lock size={22} />
        </div>
        <div>
          <h1 className="text-base font-semibold text-[var(--text-ink)]">
            Challenge Completed
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
            {challenge.name} has ended and is closed to new participants.
          </p>
        </div>
        <Link
          href="/challenges"
          className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[var(--flame-accent)] text-white text-xs font-semibold shadow-xs"
        >
          <ArrowLeft size={13} />
          <span>Explore Challenges</span>
        </Link>
      </div>
    </main>
  )
}
