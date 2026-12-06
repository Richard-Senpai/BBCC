'use server'

import { revalidatePath } from 'next/cache'
import { createClient, getCurrentUser, getCurrentProfile } from '@/lib/supabase/server'
import { sendPushToUsers } from '@/lib/push-server'
import {
  ACCOUNTABILITY_CONFIG,
  getLocalDateString,
  buildDailyReminderCopy,
  buildCourseStalledCopy,
} from '@/lib/accountability-config'
import type {
  AccountabilitySummary,
  AccountabilityMembersPage,
  AccountabilityMemberRow,
  AccountabilityGridData,
  CourseLessonFunnelData,
  AccountabilityNote,
  ManualReminderPreview,
  ReminderStats,
} from '@/lib/types'

async function assertAdmin() {
  const user = await getCurrentUser()
  if (!user) throw new Error('Unauthenticated: please sign in.')

  const profile = await getCurrentProfile()
  if (!profile || profile.role !== 'admin') {
    throw new Error('Forbidden: administrator access required.')
  }

  const supabase = await createClient()
  return { supabase, user, profile }
}

/**
 * Fetch summary tiles for the selected challenge or course.
 */
export async function getAccountabilitySummary(
  challengeId: string
): Promise<{ success: boolean; data?: AccountabilitySummary; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    if (!challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { data, error } = await supabase.rpc('admin_get_accountability_summary', {
      p_challenge_id: challengeId,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true, data: data as AccountabilitySummary }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load accountability summary.',
    }
  }
}

/**
 * Fetch server-side paginated, filtered, sorted accountability member list.
 */
export async function getAccountabilityMembers(params: {
  challengeId: string
  status?: string
  search?: string
  sort?: 'attention' | 'last_active'
  page?: number
  pageSize?: number
}): Promise<{ success: boolean; data?: AccountabilityMembersPage; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    if (!params.challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { data, error } = await supabase.rpc('admin_get_accountability_members', {
      p_challenge_id: params.challengeId,
      p_status: params.status || 'all',
      p_search: params.search || '',
      p_sort: params.sort || 'attention',
      p_page: params.page || 1,
      p_page_size: params.pageSize || ACCOUNTABILITY_CONFIG.DEFAULT_PAGE_SIZE,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true, data: data as AccountabilityMembersPage }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load accountability members.',
    }
  }
}

/**
 * Lazy-loaded compact day-by-day grid for daily challenges (called ONLY when admin opens grid).
 */
export async function getDailyAccountabilityGrid(
  challengeId: string,
  userIds?: string[]
): Promise<{ success: boolean; data?: AccountabilityGridData; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    if (!challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { data, error } = await supabase.rpc('admin_get_daily_accountability_grid', {
      p_challenge_id: challengeId,
      p_user_ids: userIds && userIds.length > 0 ? userIds : null,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true, data: data as AccountabilityGridData }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load day-by-day grid.',
    }
  }
}

/**
 * Lesson progression funnel for courses (how many reached & finished each lesson).
 */
export async function getCourseLessonFunnel(
  challengeId: string
): Promise<{ success: boolean; data?: CourseLessonFunnelData; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    if (!challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { data, error } = await supabase.rpc('admin_get_course_lesson_funnel', {
      p_challenge_id: challengeId,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true, data: data as CourseLessonFunnelData }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load course lesson funnel.',
    }
  }
}

/**
 * Per-member progress drilldown (activities/lessons ONLY — never exposes journal content).
 */
export async function getMemberProgressDetail(
  challengeId: string,
  userId: string
): Promise<{
  success: boolean
  data?: {
    challenge_type: 'daily' | 'course'
    items: Array<Record<string, unknown>>
  }
  error?: string
}> {
  try {
    const { supabase } = await assertAdmin()
    if (!challengeId || !userId) {
      return { success: false, error: 'Challenge ID and member ID are required.' }
    }

    const { data, error } = await supabase.rpc('admin_get_member_progress_detail', {
      p_challenge_id: challengeId,
      p_user_id: userId,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return {
      success: true,
      data: data as { challenge_type: 'daily' | 'course'; items: Array<Record<string, unknown>> },
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load member progress.',
    }
  }
}

/**
 * Fetch CSV export rows scoped to the selected challenge and active filter.
 */
export async function getAccountabilityExportRows(params: {
  challengeId: string
  status?: string
  search?: string
}): Promise<{
  success: boolean
  challengeType?: 'daily' | 'course'
  rows?: Record<string, unknown>[]
  error?: string
}> {
  try {
    const { supabase } = await assertAdmin()
    if (!params.challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { data, error } = await supabase.rpc('admin_get_accountability_export', {
      p_challenge_id: params.challengeId,
      p_status: params.status || 'all',
      p_search: params.search || '',
    })

    if (error) {
      return { success: false, error: error.message }
    }

    const payload = data as { challenge_type: 'daily' | 'course'; rows: Record<string, unknown>[] }
    return {
      success: true,
      challengeType: payload.challenge_type,
      rows: payload.rows ?? [],
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to export accountability data.',
    }
  }
}

/**
 * Fetch private admin-only follow-up notes for a member within a challenge.
 */
export async function getMemberAccountabilityNotes(
  challengeId: string,
  userId: string
): Promise<{ success: boolean; notes?: AccountabilityNote[]; error?: string }> {
  try {
    const { supabase } = await assertAdmin()

    const { data, error } = await supabase
      .from('accountability_notes')
      .select('id, challenge_id, user_id, note, created_by, created_at')
      .eq('challenge_id', challengeId)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    if (error) {
      return { success: false, error: error.message }
    }

    const rawNotes = data ?? []
    const authorIds = Array.from(
      new Set(rawNotes.map((n) => n.created_by).filter((id): id is string => Boolean(id)))
    )

    const authorMap = new Map<string, string>()
    if (authorIds.length > 0) {
      const { data: authors } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', authorIds)
      for (const a of authors ?? []) {
        authorMap.set(a.id, a.full_name || 'Admin')
      }
    }

    const notes: AccountabilityNote[] = rawNotes.map((n) => ({
      ...n,
      author_name: n.created_by ? authorMap.get(n.created_by) ?? 'Admin' : 'Admin',
    }))

    return { success: true, notes }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load follow-up notes.',
    }
  }
}

/**
 * Add a private admin-only accountability follow-up note.
 */
export async function addAccountabilityNote(
  challengeId: string,
  userId: string,
  note: string
): Promise<{ success: boolean; note?: AccountabilityNote; error?: string }> {
  try {
    const { supabase, user, profile } = await assertAdmin()
    const trimmed = (note || '').trim()
    if (!trimmed) {
      return { success: false, error: 'Note cannot be empty.' }
    }
    if (trimmed.length > 1000) {
      return { success: false, error: 'Note must be 1,000 characters or fewer.' }
    }

    const { data, error } = await supabase
      .from('accountability_notes')
      .insert({
        challenge_id: challengeId,
        user_id: userId,
        note: trimmed,
        created_by: user.id,
      })
      .select('id, challenge_id, user_id, note, created_by, created_at')
      .single()

    if (error || !data) {
      return { success: false, error: error?.message || 'Failed to save follow-up note.' }
    }

    revalidatePath('/admin/analytics')
    return {
      success: true,
      note: {
        ...data,
        author_name: profile.full_name || 'Admin',
      },
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save follow-up note.',
    }
  }
}

/**
 * Quick action: log a timestamped "Followed up" record for a member.
 */
export async function markMemberFollowedUp(
  challengeId: string,
  userId: string
): Promise<{ success: boolean; followedUpAt?: string; error?: string }> {
  const res = await addAccountabilityNote(challengeId, userId, 'Marked as followed up')
  if (!res.success) return { success: false, error: res.error }
  return { success: true, followedUpAt: res.note?.created_at }
}

/**
 * Reminder statistics for a challenge/course (used in Admin Settings UI).
 */
export async function getChallengeReminderStats(
  challengeId: string
): Promise<{ success: boolean; data?: ReminderStats; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    const { data, error } = await supabase.rpc('admin_get_reminder_stats', {
      p_challenge_id: challengeId,
    })

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true, data: data as ReminderStats }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to load reminder statistics.',
    }
  }
}

// ─────────────────────────────────────────────────────────────
// MANUAL REMINDER PREVIEW & SERVER-ENFORCED DISPATCH
// ─────────────────────────────────────────────────────────────

async function fetchTargetRowsForChallenge(
  supabase: Awaited<ReturnType<typeof createClient>>,
  params: {
    challengeId: string
    userIds?: string[]
    status?: string
    search?: string
  }
): Promise<{ rows: AccountabilityMemberRow[]; challengeType: 'daily' | 'course' }> {
  const allRows: AccountabilityMemberRow[] = []
  let page = 1
  const pageSize = 100
  let challengeType: 'daily' | 'course' = 'daily'
  let total = 0

  do {
    const { data, error } = await supabase.rpc('admin_get_accountability_members', {
      p_challenge_id: params.challengeId,
      p_status: params.userIds && params.userIds.length > 0 ? 'all' : params.status || 'all',
      p_search: params.userIds && params.userIds.length > 0 ? '' : params.search || '',
      p_sort: 'attention',
      p_page: page,
      p_page_size: pageSize,
    })
    if (error) throw new Error(error.message)

    const parsed = data as AccountabilityMembersPage
    challengeType = parsed.challenge_type
    total = parsed.total_count
    allRows.push(...(parsed.rows ?? []))
    page++
  } while (allRows.length < total && page <= 20)

  if (params.userIds && params.userIds.length > 0) {
    const targetSet = new Set(params.userIds)
    return {
      rows: allRows.filter((r) => targetSet.has(r.user_id)),
      challengeType,
    }
  }

  return { rows: allRows, challengeType }
}

/**
 * Evaluate exact delivery preview counts before sending a manual reminder.
 * Checks push subscription, member Reminders toggle, 24h per-challenge cooldown, and daily 1/day cap.
 */
export async function evaluateManualReminderEligibility(
  rows: AccountabilityMemberRow[],
  now: Date = new Date()
): Promise<ManualReminderPreview> {
  const cooldownCutoffMs = now.getTime() - ACCOUNTABILITY_CONFIG.MANUAL_COOLDOWN_HOURS * 3600 * 1000

  let skippedNoPush = 0
  let skippedRemindersOff = 0
  let skippedCooldown24h = 0
  let skippedDailyCap = 0
  const eligibleUserIds: string[] = []

  for (const row of rows) {
    if (!row.has_push_subscription) {
      skippedNoPush++
      continue
    }
    if (!row.reminders_enabled) {
      skippedRemindersOff++
      continue
    }
    if (row.last_manual_reminded_at) {
      const lastMs = new Date(row.last_manual_reminded_at).getTime()
      if (!Number.isNaN(lastMs) && lastMs >= cooldownCutoffMs) {
        skippedCooldown24h++
        continue
      }
    }
    if (row.reminded_today) {
      skippedDailyCap++
      continue
    }

    eligibleUserIds.push(row.user_id)
  }

  return {
    totalTargeted: rows.length,
    willReceive: eligibleUserIds.length,
    skippedNoPush,
    skippedRemindersOff,
    skippedCooldown24h,
    skippedDailyCap,
    skippedIneligible: 0,
    eligibleUserIds,
  }
}

export async function previewManualReminders(params: {
  challengeId: string
  userIds?: string[]
  status?: string
  search?: string
}): Promise<{ success: boolean; preview?: ManualReminderPreview; error?: string }> {
  try {
    const { supabase } = await assertAdmin()
    if (!params.challengeId) return { success: false, error: 'Challenge ID is required.' }

    const { rows } = await fetchTargetRowsForChallenge(supabase, params)
    const preview = await evaluateManualReminderEligibility(rows)

    // If specific userIds were requested and some weren't eligible members of this challenge
    if (params.userIds && params.userIds.length > rows.length) {
      preview.skippedIneligible = params.userIds.length - rows.length
      preview.totalTargeted = params.userIds.length
    }

    return { success: true, preview }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to preview reminder recipients.',
    }
  }
}

/**
 * Send a manual reminder to one member or the currently filtered group.
 * Strictly enforces admin privileges, 24-hour per-challenge cooldown, and daily 1-reminder cap on the SERVER.
 * Logs every send to reminder_log and reuses sendPushToUsers().
 */
export async function sendManualReminders(params: {
  challengeId: string
  userIds?: string[]
  status?: string
  search?: string
  customMessage?: string
}): Promise<{
  success: boolean
  sent?: number
  skipped?: number
  failed?: number
  error?: string
}> {
  try {
    const { supabase, user } = await assertAdmin()
    if (!params.challengeId) return { success: false, error: 'Challenge ID is required.' }

    // 1. Load challenge metadata
    const { data: challenge, error: chalErr } = await supabase
      .from('challenges')
      .select('id, name, type, is_published, start_date, duration_days, timezone')
      .eq('id', params.challengeId)
      .single()

    if (chalErr || !challenge) {
      return { success: false, error: 'Challenge or course not found.' }
    }

    if (challenge.type === 'course' && !challenge.is_published) {
      return { success: false, error: 'Cannot send reminders for an unpublished course.' }
    }

    // Compute real current day for daily challenges in challenge timezone
    let challengeCurrentDay = 1
    if (challenge.type === 'daily' && challenge.start_date) {
      const tz = challenge.timezone || ACCOUNTABILITY_CONFIG.DEFAULT_TIMEZONE
      const todayInChalTz = getLocalDateString(new Date(), tz)
      const diff = Math.floor(
        (new Date(todayInChalTz + 'T00:00:00Z').getTime() -
          new Date(challenge.start_date + 'T00:00:00Z').getTime()) /
          86400000
      )
      const dur = challenge.duration_days ?? 40
      challengeCurrentDay = Math.min(Math.max(diff + 1, 1), dur)
    }

    // 2. Re-evaluate targets & server-side cooldowns directly from DB
    const { rows, challengeType } = await fetchTargetRowsForChallenge(supabase, params)
    const now = new Date()
    const lagosDate = getLocalDateString(now, ACCOUNTABILITY_CONFIG.QUIET_HOURS_TIMEZONE)
    const cooldownIso = new Date(
      now.getTime() - ACCOUNTABILITY_CONFIG.MANUAL_COOLDOWN_HOURS * 3600 * 1000
    ).toISOString()

    // Direct double-check against reminder_log in DB (guards against stale reads or direct API calls)
    const candidateIds = rows.map((r) => r.user_id)
    if (candidateIds.length === 0) {
      return { success: false, error: 'No eligible members found to remind.' }
    }

    const [recentManualRes, todayLogRes] = await Promise.all([
      supabase
        .from('reminder_log')
        .select('user_id')
        .eq('challenge_id', params.challengeId)
        .eq('kind', 'manual')
        .gte('sent_at', cooldownIso)
        .in('user_id', candidateIds),
      supabase
        .from('reminder_log')
        .select('user_id')
        .eq('local_date', lagosDate)
        .in('user_id', candidateIds),
    ])

    const cooldownSet = new Set((recentManualRes.data ?? []).map((r) => r.user_id))
    const todayCapSet = new Set((todayLogRes.data ?? []).map((r) => r.user_id))

    const eligibleRows = rows.filter(
      (r) =>
        r.has_push_subscription &&
        r.reminders_enabled &&
        !cooldownSet.has(r.user_id) &&
        !todayCapSet.has(r.user_id)
    )

    if (eligibleRows.length === 0) {
      const reasons: string[] = []
      if (cooldownSet.size > 0) reasons.push('24-hour cooldown active')
      if (todayCapSet.size > 0) reasons.push('daily 1-reminder cap already reached')
      if (rows.every((r) => !r.has_push_subscription)) reasons.push('no push subscription')
      if (rows.every((r) => !r.reminders_enabled)) reasons.push('reminders toggled off')
      return {
        success: false,
        error: `No members are eligible right now (${reasons.join(', ') || 'all skipped'}).`,
      }
    }

    const customMsg = (params.customMessage || '').trim().slice(0, 220)
    let sent = 0
    let skipped = rows.length - eligibleRows.length
    let failed = 0

    // 3. Process in batches, logging FIRST to enforce uniqueness/idempotency
    const batchSize = ACCOUNTABILITY_CONFIG.CRON_BATCH_SIZE
    for (let i = 0; i < eligibleRows.length; i += batchSize) {
      const batch = eligibleRows.slice(i, i + batchSize)

      await Promise.allSettled(
        batch.map(async (member) => {
          let title = challenge.name
          let body = customMsg
          const url =
            challengeType === 'course'
              ? member.current_lesson_id
                ? `/courses/${challenge.id}/lessons/${member.current_lesson_id}`
                : `/courses/${challenge.id}`
              : `/dashboard?challenge=${challenge.id}`

          if (!body) {
            if (challengeType === 'course') {
              const copy = buildCourseStalledCopy({
                courseName: challenge.name,
                lessonPosition: member.current_lesson_position ?? null,
                totalLessons: member.total_lessons ?? 0,
                lessonTitle: member.current_lesson_title,
              })
              title = copy.title
              body = copy.body
            } else {
              const remaining = Math.max(
                1,
                (member.today_total ?? 0) - (member.today_done ?? 0)
              )
              const copy = buildDailyReminderCopy({
                challengeName: challenge.name,
                currentDay: challengeCurrentDay,
                remainingActivities: remaining,
                currentStreak: member.current_streak ?? 0,
              })
              title = copy.title
              body = copy.body
            }
          }

          // Reserve daily slot in reminder_log (enforces 1/day cap at DB level)
          const { error: logErr } = await supabase.from('reminder_log').insert({
            user_id: member.user_id,
            challenge_id: challenge.id,
            kind: 'manual',
            sent_at: now.toISOString(),
            local_date: lagosDate,
            sent_by: user.id,
            message_preview: `${title}: ${body}`.slice(0, 240),
          })

          if (logErr) {
            skipped++
            return
          }

          const pushRes = await sendPushToUsers([member.user_id], 'reminders', {
            title,
            body,
            url,
            tag: `bbcc-manual-reminder-${challenge.id}-${lagosDate}`,
          })

          if (pushRes.sent > 0) {
            sent++
          } else {
            failed += pushRes.failed
            skipped++
          }
        })
      )
    }

    revalidatePath('/admin/analytics')
    revalidatePath('/admin')

    return { success: true, sent, skipped, failed }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to send manual reminders.',
    }
  }
}
