import { createServiceClient } from '@/lib/supabase/server'
import { sendPushToUsers } from '@/lib/push-server'
import {
  ACCOUNTABILITY_CONFIG,
  isQuietHours,
  getLocalDateString,
  buildDailyReminderCopy,
  buildCourseStalledCopy,
  buildCourseExpiringCopy,
} from '@/lib/accountability-config'

export interface DueReminderCandidate {
  user_id: string
  challenge_id: string
  challenge_name: string
  challenge_type: 'daily' | 'course'
  kind: 'daily_evening' | 'course_stalled' | 'course_expiring'
  priority: number
  local_date: string
  current_day: number
  remaining_activities: number
  current_streak: number
  lessons_completed: number
  total_lessons: number
  current_lesson_id: string | null
  current_lesson_position: number | null
  current_lesson_title: string | null
  days_until_expiry: number | null
  next_nudge_number: number | null
}

export interface PlannedMemberPush {
  userId: string
  primaryCandidate: DueReminderCandidate
  combinedCount: number
  title: string
  body: string
  url: string
  tag: string
}

/**
 * Pure planner function: groups qualifying candidates by user_id and produces
 * AT MOST ONE notification per member per day.
 * When multiple reminders qualify for the same member, picks the most urgent
 * (course_expiring -> daily_evening -> course_stalled) and combines them cleanly.
 */
export function buildConsolidatedReminderPushes(
  candidates: DueReminderCandidate[]
): PlannedMemberPush[] {
  const byUser = new Map<string, DueReminderCandidate[]>()

  for (const c of candidates) {
    const list = byUser.get(c.user_id) || []
    list.push(c)
    byUser.set(c.user_id, list)
  }

  const planned: PlannedMemberPush[] = []

  for (const [userId, items] of byUser.entries()) {
    // Sort by urgency: priority ASC (1=expiring, 2=daily_evening, 3=stalled), then fewest days_until_expiry
    const sorted = [...items].sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority
      if (a.kind === 'course_expiring' && b.kind === 'course_expiring') {
        return (a.days_until_expiry ?? 99) - (b.days_until_expiry ?? 99)
      }
      return 0
    })

    const primary = sorted[0]
    const extraCount = sorted.length - 1

    let title = primary.challenge_name
    let body = ''
    let url = '/home'

    if (primary.kind === 'daily_evening') {
      const copy = buildDailyReminderCopy({
        challengeName: primary.challenge_name,
        currentDay: primary.current_day,
        remainingActivities: Math.max(1, primary.remaining_activities),
        currentStreak: primary.current_streak,
      })
      title = copy.title
      body = copy.body
      url = `/dashboard?challenge=${primary.challenge_id}`
    } else if (primary.kind === 'course_expiring') {
      const copy = buildCourseExpiringCopy({
        courseName: primary.challenge_name,
        daysLeft: primary.days_until_expiry ?? 1,
        lessonsCompleted: primary.lessons_completed,
        totalLessons: primary.total_lessons,
      })
      title = copy.title
      body = copy.body
      url = primary.current_lesson_id
        ? `/courses/${primary.challenge_id}/lessons/${primary.current_lesson_id}`
        : `/courses/${primary.challenge_id}`
    } else {
      const copy = buildCourseStalledCopy({
        courseName: primary.challenge_name,
        lessonPosition: primary.current_lesson_position,
        totalLessons: primary.total_lessons,
        lessonTitle: primary.current_lesson_title,
      })
      title = copy.title
      body = copy.body
      url = primary.current_lesson_id
        ? `/courses/${primary.challenge_id}/lessons/${primary.current_lesson_id}`
        : `/courses/${primary.challenge_id}`
    }

    if (extraCount > 0) {
      const otherLabel = extraCount === 1 ? '1 other reminder waiting' : `${extraCount} other reminders waiting`
      body = `${body} (${otherLabel} in the app.)`
    }

    planned.push({
      userId,
      primaryCandidate: primary,
      combinedCount: sorted.length,
      title,
      body,
      url,
      tag: `bbcc-reminder-${primary.local_date}`,
    })
  }

  return planned
}

export interface ScheduledReminderRunResult {
  success: boolean
  deferredQuietHours?: boolean
  processed: number
  sent: number
  failed: number
  skipped: number
  cleaned: number
  summary: string
  error?: string
}

/**
 * Processes due automatic reminders across all active daily challenges & published courses.
 * Called by /api/cron/process-reminders (scheduled via Supabase pg_cron every 15 minutes).
 *
 * Enforces:
 * - Quiet hours (9:00 PM - 7:00 AM Africa/Lagos)
 * - Idempotent DB reservation in reminder_log before dispatch (cron retries never double-send)
 * - At most 1 reminder push per member per day (combined if multiple qualify)
 * - Batch processing (never holds long DB transactions)
 * - Reuses sendPushToUsers() from lib/push-server.ts
 */
export async function processScheduledReminders(options?: {
  now?: Date
  dryRun?: boolean
}): Promise<ScheduledReminderRunResult> {
  const now = options?.now ?? new Date()
  const serviceClient = createServiceClient()

  if (!serviceClient) {
    return {
      success: false,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      cleaned: 0,
      summary: 'SUPABASE_SERVICE_ROLE_KEY is not configured.',
      error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to process scheduled reminders.',
    }
  }

  // 1. Quiet Hours Check (9:00 PM - 7:00 AM Africa/Lagos)
  if (isQuietHours(now, ACCOUNTABILITY_CONFIG.QUIET_HOURS_TIMEZONE)) {
    const summary = 'Deferred: currently inside quiet hours (9:00 PM–7:00 AM WAT).'
    if (!options?.dryRun) {
      await serviceClient.from('reminder_runs').insert({
        ran_at: now.toISOString(),
        processed_count: 0,
        sent_count: 0,
        skipped_count: 0,
        deferred_quiet_hours: true,
        summary,
      })
    }
    return {
      success: true,
      deferredQuietHours: true,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      cleaned: 0,
      summary,
    }
  }

  // 2. Fetch due candidates via set-based SQL function (reuses shared definitions)
  const { data: candidates, error: candError } = await serviceClient.rpc('service_get_due_reminders', {
    p_now: now.toISOString(),
    p_batch_limit: 500,
  })

  if (candError) {
    return {
      success: false,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      cleaned: 0,
      summary: `Failed to evaluate due reminders: ${candError.message}`,
      error: candError.message,
    }
  }

  const rawList = (candidates ?? []) as DueReminderCandidate[]
  const plannedPushes = buildConsolidatedReminderPushes(rawList)

  if (plannedPushes.length === 0) {
    const summary = 'Checked all active challenges & courses — no members due for reminders.'
    if (!options?.dryRun) {
      await serviceClient.from('reminder_runs').insert({
        ran_at: now.toISOString(),
        processed_count: 0,
        sent_count: 0,
        skipped_count: 0,
        deferred_quiet_hours: false,
        summary,
      })
    }
    return {
      success: true,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      cleaned: 0,
      summary,
    }
  }

  if (options?.dryRun) {
    return {
      success: true,
      processed: plannedPushes.length,
      sent: 0,
      failed: 0,
      skipped: 0,
      cleaned: 0,
      summary: `Dry run: ${plannedPushes.length} member reminder(s) would be sent.`,
    }
  }

  // 3. Process in batches of CRON_BATCH_SIZE (50)
  const batchSize = ACCOUNTABILITY_CONFIG.CRON_BATCH_SIZE
  const lagosDate = getLocalDateString(now, ACCOUNTABILITY_CONFIG.QUIET_HOURS_TIMEZONE)

  let sentMembers = 0
  let skippedMembers = 0
  let failedDeliveries = 0
  let cleanedSubs = 0

  for (let i = 0; i < plannedPushes.length; i += batchSize) {
    const batch = plannedPushes.slice(i, i + batchSize)

    await Promise.allSettled(
      batch.map(async (item) => {
        const c = item.primaryCandidate

        // Reserve the idempotent slot FIRST so concurrent/retried cron runs can NEVER double-send
        const { error: logErr } = await serviceClient.from('reminder_log').insert({
          user_id: item.userId,
          challenge_id: c.challenge_id,
          kind: c.kind,
          sent_at: now.toISOString(),
          local_date: c.local_date || lagosDate,
          nudge_number: c.kind === 'course_stalled' ? c.next_nudge_number : null,
          expiry_days_left: c.kind === 'course_expiring' ? c.days_until_expiry : null,
          message_preview: `${item.title}: ${item.body}`.slice(0, 240),
        })

        if (logErr) {
          // Unique violation (23505) means another run already sent today — idempotent skip
          if (logErr.code === '23505') {
            skippedMembers++
            return
          }
          console.error('[processScheduledReminders] Log insert error:', logErr.message)
          skippedMembers++
          return
        }

        // Dispatch via existing reusable sendPushToUsers()
        const pushRes = await sendPushToUsers(
          [item.userId],
          'reminders',
          {
            title: item.title,
            body: item.body,
            url: item.url,
            tag: item.tag,
          },
          { supabaseClient: serviceClient }
        )

        cleanedSubs += pushRes.cleaned
        failedDeliveries += pushRes.failed

        if (pushRes.sent > 0) {
          sentMembers++
        } else {
          skippedMembers++
        }
      })
    )
  }

  const summary = `Processed ${plannedPushes.length}: ${sentMembers} sent, ${skippedMembers} skipped${cleanedSubs > 0 ? `, ${cleanedSubs} expired subscriptions cleaned` : ''}.`

  await serviceClient.from('reminder_runs').insert({
    ran_at: now.toISOString(),
    processed_count: plannedPushes.length,
    sent_count: sentMembers,
    skipped_count: skippedMembers,
    deferred_quiet_hours: false,
    summary,
  })

  return {
    success: true,
    processed: plannedPushes.length,
    sent: sentMembers,
    failed: failedDeliveries,
    skipped: skippedMembers,
    cleaned: cleanedSubs,
    summary,
  }
}
