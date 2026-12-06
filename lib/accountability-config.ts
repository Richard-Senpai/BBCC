/**
 * BBCC Accountability & Reminder Configuration (Single Source of Truth)
 *
 * Centralizes all status thresholds, reminder defaults, quiet hours,
 * cooldowns, batch sizes, and warm pastoral nudge copy builders.
 */

export const ACCOUNTABILITY_CONFIG = {
  /** Default timezone when a challenge/course has none set */
  DEFAULT_TIMEZONE: 'Africa/Lagos',

  /** Default evening reminder time (24h HH:MM) in the challenge's timezone */
  DEFAULT_REMINDER_TIME: '19:00',

  /** Daily challenge status thresholds (days since last activity) */
  DAILY_BEHIND_DAYS: 2,
  DAILY_INACTIVE_DAYS: 5,

  /** Course reminder & stalled defaults */
  DEFAULT_COURSE_INACTIVITY_DAYS: 3,
  DEFAULT_MAX_NUDGES: 3,
  DEFAULT_EXPIRY_WARNING_DAYS: [7, 2] as readonly number[],

  /** Quiet hours in Lagos time (Africa/Lagos): 9:00 PM to 7:00 AM */
  QUIET_HOURS_TIMEZONE: 'Africa/Lagos',
  QUIET_HOURS_START_HOUR: 21, // 21:00 (9:00 PM)
  QUIET_HOURS_END_HOUR: 7, // 07:00 (7:00 AM)

  /** Server-enforced cooldown for manual reminders per member per challenge */
  MANUAL_COOLDOWN_HOURS: 24,

  /** Batch size for cron reminder dispatch */
  CRON_BATCH_SIZE: 50,

  /** Accountability table default pagination size */
  DEFAULT_PAGE_SIZE: 25,
} as const

export type DailyAccountabilityStatus =
  | 'completed_today'
  | 'on_track'
  | 'behind'
  | 'inactive'
  | 'not_started'

export type CourseAccountabilityStatus =
  | 'not_started'
  | 'in_progress'
  | 'stalled'
  | 'completed'
  | 'access_ended'

export type AccountabilityStatus = DailyAccountabilityStatus | CourseAccountabilityStatus

export const DAILY_STATUS_META: Record<
  DailyAccountabilityStatus,
  { label: string; badgeClass: string }
> = {
  completed_today: {
    label: 'Completed today',
    badgeClass:
      'bg-[var(--covenant-subtle)] text-[var(--covenant-accent)] border-[var(--covenant-accent)]/25',
  },
  on_track: {
    label: 'On track',
    badgeClass:
      'bg-[var(--course-subtle)] text-[var(--course-accent)] border-[var(--course-accent)]/25',
  },
  behind: {
    label: 'Behind',
    badgeClass:
      'bg-[var(--flame-subtle)] text-[var(--flame-accent)] border-[var(--flame-accent)]/30',
  },
  inactive: {
    label: 'Inactive',
    badgeClass:
      'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/25',
  },
  not_started: {
    label: 'Not started',
    badgeClass:
      'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]',
  },
}

export const COURSE_STATUS_META: Record<
  CourseAccountabilityStatus,
  { label: string; badgeClass: string }
> = {
  completed: {
    label: 'Completed',
    badgeClass:
      'bg-[var(--covenant-subtle)] text-[var(--covenant-accent)] border-[var(--covenant-accent)]/25',
  },
  in_progress: {
    label: 'In progress',
    badgeClass:
      'bg-[var(--course-subtle)] text-[var(--course-accent)] border-[var(--course-accent)]/25',
  },
  stalled: {
    label: 'Stalled',
    badgeClass:
      'bg-[var(--flame-subtle)] text-[var(--flame-accent)] border-[var(--flame-accent)]/30',
  },
  not_started: {
    label: 'Not started',
    badgeClass:
      'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]',
  },
  access_ended: {
    label: 'Access ended',
    badgeClass:
      'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/25',
  },
}

export function getStatusMeta(status: string): { label: string; badgeClass: string } {
  if (status in DAILY_STATUS_META) {
    return DAILY_STATUS_META[status as DailyAccountabilityStatus]
  }
  if (status in COURSE_STATUS_META) {
    return COURSE_STATUS_META[status as CourseAccountabilityStatus]
  }
  return {
    label: status.replace(/_/g, ' '),
    badgeClass: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]',
  }
}

/**
 * Checks whether a timestamp falls inside quiet hours (9:00 PM to 7:00 AM Africa/Lagos).
 */
export function isQuietHours(
  now: Date = new Date(),
  timeZone: string = ACCOUNTABILITY_CONFIG.QUIET_HOURS_TIMEZONE
): boolean {
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    hour12: false,
  }).format(now)
  const hour = parseInt(hourStr, 10)
  return (
    hour >= ACCOUNTABILITY_CONFIG.QUIET_HOURS_START_HOUR ||
    hour < ACCOUNTABILITY_CONFIG.QUIET_HOURS_END_HOUR
  )
}

/**
 * Returns local calendar date (YYYY-MM-DD) in the given IANA timezone.
 */
export function getLocalDateString(
  now: Date = new Date(),
  timeZone: string = ACCOUNTABILITY_CONFIG.DEFAULT_TIMEZONE
): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
}

/**
 * Build warm, short, church-appropriate automatic daily evening reminder copy.
 */
export function buildDailyReminderCopy(params: {
  challengeName: string
  currentDay: number
  remainingActivities: number
  currentStreak: number
}): { title: string; body: string } {
  const { challengeName, currentDay, remainingActivities, currentStreak } = params
  const actWord = remainingActivities === 1 ? 'activity' : 'activities'
  const title = `${challengeName} · Day ${currentDay}`

  if (currentStreak > 0) {
    return {
      title,
      body: `${remainingActivities} ${actWord} left today. Keep your ${currentStreak}-day streak going.`,
    }
  }

  return {
    title,
    body: `${remainingActivities} ${actWord} left today. Take a quiet moment to finish Day ${currentDay}.`,
  }
}

/**
 * Build warm, short course stalled nudge copy.
 */
export function buildCourseStalledCopy(params: {
  courseName: string
  lessonPosition: number | null
  totalLessons: number
  lessonTitle?: string | null
}): { title: string; body: string } {
  const { courseName, lessonPosition, totalLessons } = params
  const title = courseName
  if (lessonPosition && totalLessons > 0) {
    return {
      title,
      body: `Pick up at Lesson ${lessonPosition} of ${totalLessons} whenever you're ready.`,
    }
  }
  return {
    title,
    body: `Your course is waiting whenever you have a few quiet minutes to continue.`,
  }
}

/**
 * Build warm course expiring warning copy.
 */
export function buildCourseExpiringCopy(params: {
  courseName: string
  daysLeft: number
  lessonsCompleted: number
  totalLessons: number
}): { title: string; body: string } {
  const { courseName, daysLeft, lessonsCompleted, totalLessons } = params
  const dayLabel = daysLeft === 1 ? '1 day' : `${daysLeft} days`
  const title = `${courseName} · ${dayLabel} left`
  const progress =
    totalLessons > 0 ? ` (${lessonsCompleted} of ${totalLessons} lessons done)` : ''
  return {
    title,
    body: `Your access ends in ${dayLabel}${progress}. Tap to continue where you left off.`,
  }
}

/**
 * Build friendly WhatsApp-ready nudge text for members not reachable by push.
 */
export function buildWhatsAppNudgeMessage(params: {
  firstName: string
  challengeType: 'daily' | 'course'
  challengeName: string
  todayDone?: number
  todayTotal?: number
  currentStreak?: number
  lessonsCompleted?: number
  totalLessons?: number
  currentLessonPosition?: number | null
  shareUrl?: string | null
}): string {
  const name = params.firstName.trim() || 'Friend'
  const linkSuffix = params.shareUrl ? `\n${params.shareUrl}` : ''

  if (params.challengeType === 'course') {
    const lessonPart =
      params.currentLessonPosition && params.totalLessons
        ? ` You can pick right back up at Lesson ${params.currentLessonPosition} of ${params.totalLessons}.`
        : ''
    return `Hi ${name}, praying you're having a peaceful week! Just checking in on "${params.challengeName}".${lessonPart} Take it at your own pace whenever you have a few minutes.${linkSuffix}`
  }

  const remaining = Math.max(0, (params.todayTotal ?? 0) - (params.todayDone ?? 0))
  const streakPart =
    params.currentStreak && params.currentStreak > 0
      ? ` You have a wonderful ${params.currentStreak}-day streak going.`
      : ''
  const leftPart =
    remaining > 0
      ? ` You have ${remaining} ${remaining === 1 ? 'activity' : 'activities'} left for today.`
      : ''

  return `Hi ${name}, warm greetings from BBCC! Just checking in on "${params.challengeName}".${leftPart}${streakPart} We're cheering you on!${linkSuffix}`
}

/**
 * Build a plain-English summary of a challenge or course's reminder rules.
 */
export function describeReminderRules(params: {
  type: 'daily' | 'course'
  remindersEnabled: boolean
  reminderTime?: string | null
  timezone?: string | null
  inactivityDays?: number | null
  maxNudges?: number | null
  accessMode?: string | null
  expiryWarningDays?: number[] | null
}): string {
  if (!params.remindersEnabled) {
    return 'Automatic reminders are turned off for this item. Admins can still send manual nudges from the Accountability screen.'
  }

  const tz = params.timezone || ACCOUNTABILITY_CONFIG.DEFAULT_TIMEZONE

  if (params.type === 'daily') {
    const rawTime = (params.reminderTime || ACCOUNTABILITY_CONFIG.DEFAULT_REMINDER_TIME).slice(0, 5)
    const [hStr, mStr] = rawTime.split(':')
    const h = parseInt(hStr || '19', 10)
    const ampm = h >= 12 ? 'PM' : 'AM'
    const h12 = h % 12 === 0 ? 12 : h % 12
    const formattedTime = `${h12}:${mStr || '00'} ${ampm}`
    return `Sends an evening nudge at ${formattedTime} (${tz}) to enrolled members who haven't finished today's activities. Quiet hours (9:00 PM–7:00 AM WAT) and max 1 reminder per member per day always apply.`
  }

  const inactivity = params.inactivityDays ?? ACCOUNTABILITY_CONFIG.DEFAULT_COURSE_INACTIVITY_DAYS
  const maxNudges = params.maxNudges ?? ACCOUNTABILITY_CONFIG.DEFAULT_MAX_NUDGES
  const expiryDays =
    params.expiryWarningDays && params.expiryWarningDays.length > 0
      ? params.expiryWarningDays
      : [...ACCOUNTABILITY_CONFIG.DEFAULT_EXPIRY_WARNING_DAYS]

  const hasExpiry = params.accessMode === 'fixed_end' || params.accessMode === 'per_member_days'
  const expirySentence = hasExpiry
    ? ` Sends expiry warnings ${expiryDays.join(' and ')} days before access ends.`
    : ''

  return `Nudges learners after ${inactivity} ${inactivity === 1 ? 'day' : 'days'} without progress (up to ${maxNudges} unanswered ${maxNudges === 1 ? 'nudge' : 'nudges'}, resetting when they make progress).${expirySentence} Quiet hours (9:00 PM–7:00 AM WAT) and max 1 reminder per day always apply.`
}
