'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  Search,
  Users,
  Flame,
  CheckCircle2,
  XCircle,
  Bell,
  BellOff,
  Copy,
  Check,
  MoreHorizontal,
  Send,
  StickyNote,
  Eye,
  CalendarPlus,
  Download,
  Layers,
  Grid3X3,
  BookOpen,
  Loader2,
  AlertCircle,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
  UserCheck,
  TrendingDown,
  Sparkles,
} from 'lucide-react'
import UserAvatar from '@/components/UserAvatar'
import {
  getAccountabilityMembers,
  getDailyAccountabilityGrid,
  getCourseLessonFunnel,
  getMemberProgressDetail,
  getAccountabilityExportRows,
  getMemberAccountabilityNotes,
  addAccountabilityNote,
  markMemberFollowedUp,
  previewManualReminders,
  sendManualReminders,
} from '@/lib/actions/accountability'
import { extendMemberCourseAccess } from '@/lib/actions/admin'
import {
  getStatusMeta,
  buildWhatsAppNudgeMessage,
  ACCOUNTABILITY_CONFIG,
} from '@/lib/accountability-config'
import { getShareUrl } from '@/lib/share-utils'
import type {
  ChallengeWithStats,
  AccountabilitySummary,
  AccountabilityMembersPage,
  AccountabilityMemberRow,
  AccountabilityGridData,
  CourseLessonFunnelData,
  AccountabilityNote,
  ManualReminderPreview,
} from '@/lib/types'

interface AccountabilityDashboardProps {
  challenges: ChallengeWithStats[]
  selectedChallenge: ChallengeWithStats | null
  initialSummary: AccountabilitySummary | null
  initialMembersPage: AccountabilityMembersPage | null
  initialFunnel: CourseLessonFunnelData | null
  loadError?: string | null
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Never'
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return 'Never'
  }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never'
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return 'Never'
  }
}

function escapeCsv(val: unknown): string {
  if (val === null || val === undefined) return '""'
  return `"${String(val).replace(/"/g, '""')}"`
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export default function AccountabilityDashboard({
  challenges,
  selectedChallenge,
  initialSummary,
  initialMembersPage,
  initialFunnel,
  loadError = null,
}: AccountabilityDashboardProps) {
  const router = useRouter()
  const isCourse = selectedChallenge?.type === 'course'
  const challengeId = selectedChallenge?.id ?? ''

  // Filter / Pagination / Sort state
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [searchInput, setSearchInput] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')
  const [sortBy, setSortBy] = useState<'attention' | 'last_active'>('attention')
  const [page, setPage] = useState<number>(1)

  // Data state
  const [summary, setSummary] = useState<AccountabilitySummary | null>(initialSummary)
  const [membersPage, setMembersPage] = useState<AccountabilityMembersPage | null>(initialMembersPage)
  const [funnel, setFunnel] = useState<CourseLessonFunnelData | null>(initialFunnel)
  const [isLoadingRows, setIsLoadingRows] = useState<boolean>(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(loadError)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  // Lazy Daily Day-by-Day Grid state
  const [showGrid, setShowGrid] = useState<boolean>(false)
  const [gridData, setGridData] = useState<AccountabilityGridData | null>(null)
  const [loadingGrid, setLoadingGrid] = useState<boolean>(false)

  // Row UI helpers
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null)
  const [copiedUserId, setCopiedUserId] = useState<string | null>(null)
  const [markingFollowUpId, setMarkingFollowUpId] = useState<string | null>(null)
  const [exportingCsv, setExportingCsv] = useState<boolean>(false)

  // Modals: Send Reminder, Notes, Progress Detail, Extend Access
  const [reminderModal, setReminderModal] = useState<{
    mode: 'single' | 'bulk'
    targetMember?: AccountabilityMemberRow
    loadingPreview: boolean
    preview: ManualReminderPreview | null
    previewError: string | null
    customMessage: string
    sending: boolean
  } | null>(null)

  const [notesModal, setNotesModal] = useState<{
    member: AccountabilityMemberRow
    loading: boolean
    notes: AccountabilityNote[]
    draft: string
    saving: boolean
    error: string | null
  } | null>(null)

  const [progressModal, setProgressModal] = useState<{
    member: AccountabilityMemberRow
    loading: boolean
    data: { challenge_type: 'daily' | 'course'; items: Array<Record<string, unknown>> } | null
    error: string | null
  } | null>(null)

  const [extendModal, setExtendModal] = useState<{
    member: AccountabilityMemberRow
    dateValue: string
    saving: boolean
    error: string | null
  } | null>(null)

  const isFirstRender = useRef(true)

  // Sync when selectedChallenge changes via route navigation
  useEffect(() => {
    setSummary(initialSummary)
    setMembersPage(initialMembersPage)
    setFunnel(initialFunnel)
    setStatusFilter('all')
    setSearchInput('')
    setDebouncedSearch('')
    setSortBy('attention')
    setPage(1)
    setShowGrid(false)
    setGridData(null)
    setErrorBanner(loadError)
    isFirstRender.current = true
  }, [challengeId, initialSummary, initialMembersPage, initialFunnel, loadError])

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  // Close row overflow menu on outside click
  useEffect(() => {
    if (!openMenuUserId) return
    const close = () => setOpenMenuUserId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuUserId])

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4000)
  }, [])

  // Fetch paginated rows whenever filter/search/sort/page changes
  const fetchMembers = useCallback(async () => {
    if (!challengeId) return
    setIsLoadingRows(true)
    setErrorBanner(null)
    try {
      const res = await getAccountabilityMembers({
        challengeId,
        status: statusFilter,
        search: debouncedSearch,
        sort: sortBy,
        page,
        pageSize: ACCOUNTABILITY_CONFIG.DEFAULT_PAGE_SIZE,
      })
      if (!res.success || !res.data) {
        setErrorBanner(res.error || 'Failed to load members.')
      } else {
        setMembersPage(res.data)
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load members.')
    } finally {
      setIsLoadingRows(false)
    }
  }, [challengeId, statusFilter, debouncedSearch, sortBy, page])

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }
    fetchMembers()
  }, [fetchMembers])

  // Lazy load Day-by-Day Grid ONLY when opened
  async function handleToggleGrid() {
    const next = !showGrid
    setShowGrid(next)
    if (next && !gridData && challengeId && !isCourse) {
      setLoadingGrid(true)
      const res = await getDailyAccountabilityGrid(challengeId)
      if (res.success && res.data) {
        setGridData(res.data)
      } else {
        setErrorBanner(res.error || 'Could not load day-by-day grid.')
      }
      setLoadingGrid(false)
    }
  }

  // Copy WhatsApp nudge message
  async function handleCopyWhatsApp(member: AccountabilityMemberRow) {
    if (!selectedChallenge) return
    const firstName = (member.full_name || 'Friend').split(' ')[0]
    const shareUrl = selectedChallenge.share_code
      ? getShareUrl(selectedChallenge.share_code)
      : null

    const text = buildWhatsAppNudgeMessage({
      firstName,
      challengeType: isCourse ? 'course' : 'daily',
      challengeName: selectedChallenge.name,
      todayDone: member.today_done,
      todayTotal: member.today_total,
      currentStreak: member.current_streak,
      lessonsCompleted: member.lessons_completed,
      totalLessons: member.total_lessons,
      currentLessonPosition: member.current_lesson_position,
      shareUrl,
    })

    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }

    setCopiedUserId(member.user_id)
    showToast(`Copied WhatsApp message for ${member.full_name}.`)
    setTimeout(() => setCopiedUserId((prev) => (prev === member.user_id ? null : prev)), 2500)
  }

  // Quick "Mark followed up"
  async function handleQuickFollowUp(member: AccountabilityMemberRow) {
    if (!challengeId) return
    setMarkingFollowUpId(member.user_id)
    const res = await markMemberFollowedUp(challengeId, member.user_id)
    setMarkingFollowUpId(null)
    if (!res.success) {
      setErrorBanner(res.error || 'Failed to record follow-up.')
      return
    }
    const nowIso = res.followedUpAt || new Date().toISOString()
    setMembersPage((prev) =>
      prev
        ? {
            ...prev,
            rows: prev.rows.map((r) =>
              r.user_id === member.user_id
                ? {
                    ...r,
                    last_followed_up_at: nowIso,
                    notes_count: (r.notes_count ?? 0) + 1,
                    latest_note: 'Marked as followed up',
                  }
                : r
            ),
          }
        : prev
    )
    showToast(`Marked ${member.full_name} as followed up.`)
  }

  // Open Send Reminder modal (single or filtered bulk)
  async function handleOpenReminderModal(mode: 'single' | 'bulk', member?: AccountabilityMemberRow) {
    if (!challengeId) return
    setReminderModal({
      mode,
      targetMember: member,
      loadingPreview: true,
      preview: null,
      previewError: null,
      customMessage: '',
      sending: false,
    })

    const res = await previewManualReminders({
      challengeId,
      userIds: mode === 'single' && member ? [member.user_id] : undefined,
      status: mode === 'bulk' ? statusFilter : undefined,
      search: mode === 'bulk' ? debouncedSearch : undefined,
    })

    setReminderModal((prev) =>
      prev
        ? {
            ...prev,
            loadingPreview: false,
            preview: res.success && res.preview ? res.preview : null,
            previewError: res.success ? null : res.error || 'Could not compute preview.',
          }
        : null
    )
  }

  async function handleConfirmSendReminder() {
    if (!reminderModal || !challengeId) return
    setReminderModal((prev) => (prev ? { ...prev, sending: true, previewError: null } : null))

    const res = await sendManualReminders({
      challengeId,
      userIds:
        reminderModal.mode === 'single' && reminderModal.targetMember
          ? [reminderModal.targetMember.user_id]
          : undefined,
      status: reminderModal.mode === 'bulk' ? statusFilter : undefined,
      search: reminderModal.mode === 'bulk' ? debouncedSearch : undefined,
      customMessage: reminderModal.customMessage,
    })

    if (!res.success) {
      setReminderModal((prev) =>
        prev
          ? { ...prev, sending: false, previewError: res.error || 'Failed to send reminders.' }
          : null
      )
      return
    }

    setReminderModal(null)
    showToast(
      `Sent ${res.sent ?? 0} reminder${(res.sent ?? 0) === 1 ? '' : 's'}${
        res.skipped ? ` (${res.skipped} skipped)` : ''
      }.`
    )
    fetchMembers()
  }

  // Open Follow-up Notes modal
  async function handleOpenNotesModal(member: AccountabilityMemberRow) {
    if (!challengeId) return
    setNotesModal({
      member,
      loading: true,
      notes: [],
      draft: '',
      saving: false,
      error: null,
    })
    const res = await getMemberAccountabilityNotes(challengeId, member.user_id)
    setNotesModal((prev) =>
      prev
        ? {
            ...prev,
            loading: false,
            notes: res.success && res.notes ? res.notes : [],
            error: res.success ? null : res.error || 'Could not load notes.',
          }
        : null
    )
  }

  async function handleSaveNote() {
    if (!notesModal || !challengeId || !notesModal.draft.trim()) return
    setNotesModal((prev) => (prev ? { ...prev, saving: true, error: null } : null))
    const res = await addAccountabilityNote(
      challengeId,
      notesModal.member.user_id,
      notesModal.draft.trim()
    )
    if (!res.success || !res.note) {
      setNotesModal((prev) =>
        prev ? { ...prev, saving: false, error: res.error || 'Failed to save note.' } : null
      )
      return
    }
    const createdNote = res.note
    setNotesModal((prev) =>
      prev
        ? {
            ...prev,
            saving: false,
            draft: '',
            notes: [createdNote, ...prev.notes],
          }
        : null
    )
    setMembersPage((prev) =>
      prev
        ? {
            ...prev,
            rows: prev.rows.map((r) =>
              r.user_id === notesModal.member.user_id
                ? {
                    ...r,
                    last_followed_up_at: createdNote.created_at,
                    latest_note: createdNote.note,
                    notes_count: (r.notes_count ?? 0) + 1,
                  }
                : r
            ),
          }
        : prev
    )
    showToast(`Saved follow-up note for ${notesModal.member.full_name}.`)
  }

  // Open Per-Member Progress Detail modal (no journal content!)
  async function handleOpenProgressModal(member: AccountabilityMemberRow) {
    if (!challengeId) return
    setProgressModal({ member, loading: true, data: null, error: null })
    const res = await getMemberProgressDetail(challengeId, member.user_id)
    setProgressModal((prev) =>
      prev
        ? {
            ...prev,
            loading: false,
            data: res.success && res.data ? res.data : null,
            error: res.success ? null : res.error || 'Could not load member progress.',
          }
        : null
    )
  }

  // Open Extend Access modal (courses only)
  function handleOpenExtendModal(member: AccountabilityMemberRow) {
    const defaultDate = new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]
    setExtendModal({
      member,
      dateValue: member.access_expires_at
        ? new Date(member.access_expires_at).toISOString().split('T')[0]
        : defaultDate,
      saving: false,
      error: null,
    })
  }

  async function handleSaveExtendAccess() {
    if (!extendModal || !challengeId || !extendModal.dateValue) return
    setExtendModal((prev) => (prev ? { ...prev, saving: true, error: null } : null))
    const isoEnd = `${extendModal.dateValue}T23:59:59Z`
    const res = await extendMemberCourseAccess({
      courseId: challengeId,
      userId: extendModal.member.user_id,
      overrideUntil: isoEnd,
    })
    if (!res.success) {
      setExtendModal((prev) =>
        prev ? { ...prev, saving: false, error: res.error || 'Failed to extend access.' } : null
      )
      return
    }
    const memberName = extendModal.member.full_name
    setExtendModal(null)
    showToast(`Extended access for ${memberName} until ${extendModal.dateValue}.`)
    fetchMembers()
  }

  // CSV Export scoped to selected challenge & filter (includes status + last active, zero journals)
  async function handleExportCsv() {
    if (!challengeId || !selectedChallenge) return
    setExportingCsv(true)
    try {
      const res = await getAccountabilityExportRows({
        challengeId,
        status: statusFilter,
        search: debouncedSearch,
      })
      if (!res.success || !res.rows) {
        setErrorBanner(res.error || 'Failed to export CSV.')
        return
      }

      const safeSlug = selectedChallenge.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)
      const stamp = new Date().toISOString().split('T')[0]

      if (res.challengeType === 'course') {
        const headers = [
          'Member Name',
          'Email',
          'Tag',
          'Fellowship Unit',
          'Status',
          'Lessons Completed',
          'Total Lessons',
          'Current Lesson',
          'Started Date',
          'Last Active Date',
          'Access Expiry',
          'Push Reachable',
          'Last Followed Up',
        ]
        const lines = res.rows.map((r) => [
          escapeCsv(r.full_name),
          escapeCsv(r.email),
          escapeCsv(r.display_tag || ''),
          escapeCsv(r.fellowship_unit || ''),
          escapeCsv(getStatusMeta(String(r.status || '')).label),
          Number(r.lessons_completed ?? 0),
          Number(r.total_lessons ?? 0),
          escapeCsv(
            r.current_lesson_position
              ? `Lesson ${r.current_lesson_position}: ${r.current_lesson_title || ''}`
              : 'Completed'
          ),
          escapeCsv(formatShortDate(r.started_at as string | null)),
          escapeCsv(formatShortDate(r.last_active_at as string | null)),
          escapeCsv(r.access_expires_at ? formatShortDate(r.access_expires_at as string) : 'Unlimited'),
          escapeCsv(r.reachable_by_push ? 'Yes' : 'No'),
          escapeCsv(formatShortDate(r.last_followed_up_at as string | null)),
        ])
        downloadCsv(
          `bbcc_accountability_${safeSlug}_${stamp}.csv`,
          [headers.join(','), ...lines.map((l) => l.join(','))].join('\r\n')
        )
      } else {
        const headers = [
          'Member Name',
          'Email',
          'Tag',
          'Fellowship Unit',
          'Status',
          'Today Done',
          'Today Total',
          'Current Streak',
          'Longest Streak',
          'Days Completed',
          'Days Missed',
          'Total Activities',
          'Last Active Date',
          'Push Reachable',
          'Last Followed Up',
        ]
        const lines = res.rows.map((r) => [
          escapeCsv(r.full_name),
          escapeCsv(r.email),
          escapeCsv(r.display_tag || ''),
          escapeCsv(r.fellowship_unit || ''),
          escapeCsv(getStatusMeta(String(r.status || '')).label),
          Number(r.today_done ?? 0),
          Number(r.today_total ?? 0),
          Number(r.current_streak ?? 0),
          Number(r.longest_run ?? 0),
          Number(r.days_completed ?? 0),
          Number(r.days_missed ?? 0),
          Number(r.total_activities_completed ?? 0),
          escapeCsv(formatShortDate(r.last_active_at as string | null)),
          escapeCsv(r.reachable_by_push ? 'Yes' : 'No'),
          escapeCsv(formatShortDate(r.last_followed_up_at as string | null)),
        ])
        downloadCsv(
          `bbcc_accountability_${safeSlug}_${stamp}.csv`,
          [headers.join(','), ...lines.map((l) => l.join(','))].join('\r\n')
        )
      }
      showToast(`Exported ${res.rows.length} rows to CSV.`)
    } finally {
      setExportingCsv(false)
    }
  }

  // Empty state: no challenges created yet
  if (!selectedChallenge) {
    return (
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-hairline)] p-10 text-center space-y-3">
        <Users size={28} className="mx-auto text-[var(--text-muted)]" />
        <h2 className="text-base font-semibold text-[var(--text-ink)]">
          No challenges or courses yet
        </h2>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
          Create a daily challenge or self-paced course from the Admin Console to track member progress and send pastoral nudges.
        </p>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[var(--flame-accent)] text-white text-xs font-semibold"
        >
          <ArrowLeft size={14} />
          <span>Back to Admin Console</span>
        </Link>
      </div>
    )
  }

  const rows = membersPage?.rows ?? []
  const totalCount = membersPage?.total_count ?? 0
  const pageSize = membersPage?.page_size ?? ACCOUNTABILITY_CONFIG.DEFAULT_PAGE_SIZE
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  const filterChips = isCourse
    ? [
        { key: 'all', label: 'All', count: summary?.enrolled ?? 0 },
        { key: 'stalled', label: 'Stalled', count: summary?.behind_or_stalled ?? 0 },
        { key: 'not_started', label: 'Not started', count: summary?.not_started ?? 0 },
        { key: 'in_progress', label: 'In progress', count: summary?.in_progress ?? 0 },
        { key: 'completed', label: 'Completed', count: summary?.completed ?? 0 },
        { key: 'access_ended', label: 'Access ended', count: summary?.access_ended ?? 0 },
      ]
    : [
        { key: 'all', label: 'All', count: summary?.enrolled ?? 0 },
        { key: 'inactive', label: 'Inactive (5d+)', count: summary?.inactive ?? 0 },
        { key: 'behind', label: 'Behind (2d+)', count: summary?.behind ?? 0 },
        { key: 'not_started', label: 'Not started', count: summary?.not_started ?? 0 },
        { key: 'on_track', label: 'On track', count: summary?.on_track ?? 0 },
        { key: 'completed_today', label: 'Completed today', count: summary?.completed ?? 0 },
      ]

  return (
    <div className="space-y-5 min-w-0">
      {/* ── Top Header & Actions ──────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Link
              href={`/admin?challenge=${selectedChallenge.id}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] transition"
            >
              <ArrowLeft size={13} />
              <span>Admin Console</span>
            </Link>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="text-xs font-semibold text-[var(--flame-accent)]">
              Accountability
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-ink)] break-words">
            Pastoral Accountability
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Live engagement, follow-up notes, and gentle reminders scoped to{' '}
            <strong className="text-[var(--text-ink)]">{selectedChallenge.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exportingCsv}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {exportingCsv ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenReminderModal('bulk')}
            disabled={totalCount === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--flame-accent)] hover:opacity-95 transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <Send size={14} />
            <span>Remind Filtered ({totalCount})</span>
          </button>
        </div>
      </div>

      {/* ── Challenge / Course Selector ───────────────────────── */}
      <div className="bg-[var(--bg-surface)] rounded-xl p-3.5 border border-[var(--border-hairline)] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 flex-1">
          <span className="text-xs font-semibold text-[var(--text-ink)] uppercase tracking-wider flex items-center gap-1.5 shrink-0">
            <Layers size={14} className="text-[var(--flame-accent)]" />
            <span>Scope:</span>
          </span>
          <select
            value={selectedChallenge.id}
            onChange={(e) => router.push(`/admin/analytics?challenge=${e.target.value}`)}
            className="w-full sm:w-auto max-w-full min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-1 focus:ring-[var(--flame-accent)] cursor-pointer"
          >
            {challenges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.type === 'course'
                  ? `[Course] ${c.name}${c.is_published ? '' : ' (Draft)'}`
                  : `[Daily · ${String(c.status).toUpperCase()}] ${c.name} (${c.duration_days ?? 40}d)`}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] shrink-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <Bell size={11} className="text-[var(--covenant-accent)]" />
            <span>
              <strong className="text-[var(--text-ink)]">{summary?.reachable_by_push ?? 0}</strong> reachable by push
            </span>
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
            <Clock size={11} />
            <span>{summary?.reminders_sent_7d ?? 0} reminders (7d)</span>
          </span>
        </div>
      </div>

      {/* Feedback / Error Banners */}
      {toastMsg && (
        <div className="p-3 rounded-xl bg-[var(--covenant-subtle)] border border-[var(--covenant-accent)]/30 text-[var(--covenant-accent)] text-xs font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={14} className="shrink-0" />
            <span>{toastMsg}</span>
          </span>
          <button type="button" onClick={() => setToastMsg(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-400 text-xs font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            <span>{errorBanner}</span>
          </span>
          <button type="button" onClick={() => setErrorBanner(null)} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Summary Tiles ─────────────────────────────────────── */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <SummaryTile
          label="Enrolled"
          value={summary?.enrolled ?? 0}
          sub={selectedChallenge.enrollment_mode === 'approval' ? 'Approved enrollees' : 'Approved members'}
        />
        <SummaryTile
          label={isCourse ? 'Active (7d)' : 'Active (24h)'}
          value={summary?.active_recent ?? 0}
          sub={isCourse ? 'Recent lesson progress' : 'Recent activity'}
          accent="course"
        />
        <SummaryTile
          label={isCourse ? 'Stalled' : 'Behind / Inactive'}
          value={summary?.behind_or_stalled ?? 0}
          sub={isCourse ? 'Needs a gentle nudge' : '2+ days without activity'}
          accent="flame"
        />
        <SummaryTile
          label="Not Started"
          value={summary?.not_started ?? 0}
          sub={isCourse ? 'Enrolled, never opened' : 'No completions yet'}
        />
        <SummaryTile
          label={isCourse ? 'Completed' : 'Done Today'}
          value={summary?.completed ?? 0}
          sub={
            isCourse
              ? `${summary?.access_ended ?? 0} access ended`
              : `Day ${summary?.current_day ?? 0} of ${summary?.duration_days ?? 40}`
          }
          accent="covenant"
        />
      </section>

      {/* ── Daily Extra: Lazy Day-by-Day Grid Toggle ─────────── */}
      {!isCourse && (
        <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] overflow-hidden">
          <button
            type="button"
            onClick={handleToggleGrid}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-subtle)]/50 transition cursor-pointer min-h-[44px]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Grid3X3 size={15} className="text-[var(--flame-accent)] shrink-0" />
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[var(--text-ink)] block">
                  Day-by-Day Completion Grid
                </span>
                <span className="text-[11px] text-[var(--text-muted)] block">
                  Compact matrix of done, partial, and missed days (loads on demand).
                </span>
              </div>
            </div>
            <span className="text-xs font-semibold text-[var(--flame-accent)] shrink-0">
              {showGrid ? 'Hide Grid' : 'Open Grid'}
            </span>
          </button>

          {showGrid && (
            <div className="border-t border-[var(--border-hairline)] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[var(--covenant-accent)] inline-block" />
                  <span>Done</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[var(--flame-accent)] inline-block" />
                  <span>Partial</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[var(--bg-subtle)] border border-[var(--border-strong)] inline-block" />
                  <span>Missed</span>
                </span>
              </div>

              {loadingGrid ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 size={16} className="animate-spin text-[var(--flame-accent)]" />
                  <span>Loading day-by-day grid…</span>
                </div>
              ) : gridData && gridData.members.length > 0 && gridData.days.length > 0 ? (
                <div className="w-full max-w-full overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
                  <table className="border-collapse text-[11px] w-max min-w-full">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                        <th className="sticky left-0 z-10 bg-[var(--bg-subtle)] px-3 py-2 text-left font-semibold border-r border-[var(--border-hairline)] min-w-[140px] max-w-[180px]">
                          Member
                        </th>
                        {gridData.days.map((d) => (
                          <th
                            key={d.day_number}
                            className="px-1.5 py-2 text-center font-semibold min-w-[28px]"
                            title={`Day ${d.day_number}: ${d.title}`}
                          >
                            {d.day_number}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {gridData.members.map((m) => (
                        <tr key={m.user_id} className="bg-[var(--bg-surface)]">
                          <td className="sticky left-0 z-10 bg-[var(--bg-surface)] px-3 py-2 font-medium text-[var(--text-ink)] border-r border-[var(--border-hairline)] truncate max-w-[180px]">
                            {m.full_name}
                          </td>
                          {gridData.days.map((d) => {
                            const state = m.cells[String(d.day_number)] || 'missed'
                            return (
                              <td key={d.day_number} className="px-1 py-1.5 text-center">
                                <span
                                  title={`${m.full_name} · Day ${d.day_number}: ${state}`}
                                  className={`inline-block w-4 h-4 rounded-xs ${
                                    state === 'done'
                                      ? 'bg-[var(--covenant-accent)]'
                                      : state === 'partial'
                                      ? 'bg-[var(--flame-accent)]'
                                      : 'bg-[var(--bg-subtle)] border border-[var(--border-subtle)]'
                                  }`}
                                />
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  No daily completion data to display yet.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Course Extra: Lesson Funnel ───────────────────────── */}
      {isCourse && funnel && funnel.lessons.length > 0 && (
        <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingDown size={15} className="text-[var(--course-accent)]" />
              <h2 className="text-xs font-semibold text-[var(--text-ink)] uppercase tracking-wider">
                Lesson Progression Funnel
              </h2>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              {funnel.started} of {funnel.enrolled} enrolled learners have started
            </span>
          </div>

          <div className="space-y-2.5">
            {funnel.lessons.map((lesson) => {
              const denom = Math.max(funnel.enrolled, 1)
              const reachedPct = Math.min(100, Math.round((lesson.reached_count / denom) * 100))
              const completedPct = Math.min(100, Math.round((lesson.completed_count / denom) * 100))
              const stuck = Math.max(0, lesson.reached_count - lesson.completed_count)
              return (
                <div key={lesson.lesson_id} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--text-ink)] min-w-0 truncate">
                      <span className="text-[var(--text-muted)] mr-1.5">L{lesson.position}</span>
                      {lesson.title}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      <strong className="text-[var(--text-ink)]">{lesson.reached_count}</strong> reached ·{' '}
                      <strong className="text-[var(--covenant-accent)]">{lesson.completed_count}</strong> finished
                      {stuck > 0 ? ` · ${stuck} here` : ''}
                    </span>
                  </div>
                  <div className="relative h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-[var(--course-accent)]/35 rounded-full"
                      style={{ width: `${reachedPct}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-[var(--covenant-accent)] rounded-full"
                      style={{ width: `${completedPct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Filters, Search & Sort Bar ────────────────────────── */}
      <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((chip) => {
            const active = statusFilter === chip.key
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setStatusFilter(chip.key)
                  setPage(1)
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold transition border cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--text-ink)] text-[var(--bg-surface)] border-[var(--text-ink)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)] hover:text-[var(--text-ink)]'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    active ? 'bg-white/20 text-[var(--bg-surface)]' : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Search + Sort */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-0 sm:max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search member by name, email, or tag…"
              className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-subtle)] placeholder:text-[var(--text-muted)] rounded-lg focus:outline-none focus:ring-1 focus:ring-[var(--flame-accent)]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-medium text-[var(--text-muted)]">Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as 'attention' | 'last_active')
                setPage(1)
              }}
              className="min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-ink)] border border-[var(--border-subtle)] rounded-lg focus:outline-none focus:ring-1 focus:ring-[var(--flame-accent)] cursor-pointer"
            >
              <option value="attention">Needs attention first</option>
              <option value="last_active">Last active (newest)</option>
            </select>
          </div>
        </div>
      </div>

      {/* ── Member Cards / Rows (Mobile-First, Zero Overflow) ── */}
      <div className="space-y-3 relative">
        {isLoadingRows && (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-[var(--text-muted)]">
            <Loader2 size={14} className="animate-spin text-[var(--flame-accent)]" />
            <span>Updating member list…</span>
          </div>
        )}

        {rows.length > 0 ? (
          rows.map((member) => {
            const statusMeta = getStatusMeta(member.status)
            const pushReady = member.has_push_subscription && member.reminders_enabled
            const menuOpen = openMenuUserId === member.user_id

            return (
              <div
                key={member.user_id}
                className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] p-4 shadow-2xs transition-colors min-w-0"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
                  {/* Left: Identity + Status + Push Indicator */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <UserAvatar
                      avatarUrl={member.avatar_url}
                      name={member.full_name}
                      size="md"
                    />

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--text-ink)] break-words min-w-0">
                          {member.full_name}
                        </h3>
                        {member.display_tag && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                            {member.display_tag}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      {/* Key Metrics Row */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        {isCourse ? (
                          <>
                            <span>
                              <strong className="text-[var(--text-ink)]">
                                {member.lessons_completed ?? 0}/{member.total_lessons ?? 0}
                              </strong>{' '}
                              lessons
                            </span>
                            {member.current_lesson_position && member.status !== 'completed' && (
                              <span className="truncate max-w-[220px]">
                                On Lesson {member.current_lesson_position}
                                {member.current_lesson_title ? `: ${member.current_lesson_title}` : ''}
                              </span>
                            )}
                            <span>Last progress: {formatShortDate(member.last_active_at)}</span>
                            {member.access_expires_at && (
                              <span>
                                {member.is_access_expired
                                  ? `Expired ${formatShortDate(member.access_expires_at)}`
                                  : `Expires ${formatShortDate(member.access_expires_at)}`}
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span>
                              Today:{' '}
                              <strong className="text-[var(--text-ink)]">
                                {member.today_done ?? 0}/{member.today_total ?? 0}
                              </strong>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Flame size={12} className="text-[var(--flame-accent)]" />
                              <strong className="text-[var(--text-ink)]">
                                {member.current_streak ?? 0}d
                              </strong>{' '}
                              streak
                            </span>
                            <span>
                              <strong className="text-[var(--text-ink)]">
                                {member.days_missed ?? 0}
                              </strong>{' '}
                              missed
                            </span>
                            <span>
                              <strong className="text-[var(--text-ink)]">
                                {member.total_activities_completed ?? 0}
                              </strong>{' '}
                              total acts
                            </span>
                            <span>Last active: {formatShortDate(member.last_active_at)}</span>
                          </>
                        )}
                      </div>

                      {/* Push Reachability + Last Followed Up */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        {pushReady ? (
                          <span className="inline-flex items-center gap-1 text-[var(--covenant-accent)] font-medium">
                            <Bell size={12} />
                            <span>Push reachable</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <BellOff size={12} />
                            <span>
                              {!member.has_push_subscription
                                ? 'No push on device'
                                : 'Reminders toggled off'}
                            </span>
                          </span>
                        )}

                        {member.last_followed_up_at && (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <span>•</span>
                            <UserCheck size={12} className="text-[var(--course-accent)]" />
                            <span>Followed up {formatShortDate(member.last_followed_up_at)}</span>
                          </span>
                        )}

                        {member.reminded_today && (
                          <span className="inline-flex items-center gap-1 text-[var(--flame-accent)]">
                            <span>•</span>
                            <span>Reminded today</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Max 2 inline actions + "⋯" Overflow Menu (44px+ touch targets) */}
                  <div className="flex items-center justify-end gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-[var(--border-hairline)]">
                    {!pushReady ? (
                      <button
                        type="button"
                        onClick={() => handleCopyWhatsApp(member)}
                        className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink)] bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-subtle)] transition inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedUserId === member.user_id ? (
                          <>
                            <Check size={14} className="text-[var(--covenant-accent)]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>Copy message</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenReminderModal('single', member)}
                        className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-[var(--flame-accent)] bg-[var(--flame-subtle)] hover:opacity-90 border border-[var(--flame-accent)]/25 transition inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send size={13} />
                        <span>Remind</span>
                      </button>
                    )}

                    {/* Quick Mark Followed Up */}
                    <button
                      type="button"
                      disabled={markingFollowUpId === member.user_id}
                      onClick={() => handleQuickFollowUp(member)}
                      className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink)] bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-subtle)] transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      title="Mark followed up now"
                    >
                      {markingFollowUpId === member.user_id ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <UserCheck size={13} className="text-[var(--covenant-accent)]" />
                      )}
                      <span className="hidden sm:inline">Followed up</span>
                    </button>

                    {/* Overflow "⋯" Menu */}
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`More actions for ${member.full_name}`}
                        onClick={() =>
                          setOpenMenuUserId((prev) =>
                            prev === member.user_id ? null : member.user_id
                          )
                        }
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-ink)] bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] border border-[var(--border-subtle)] transition cursor-pointer"
                      >
                        <MoreHorizontal size={16} />
                      </button>

                      {menuOpen && (
                        <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl py-1.5 z-30">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuUserId(null)
                              handleOpenReminderModal('single', member)
                            }}
                            className="w-full min-h-[44px] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <Send size={14} className="text-[var(--flame-accent)]" />
                            <span>Send reminder</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuUserId(null)
                              handleOpenNotesModal(member)
                            }}
                            className="w-full min-h-[44px] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <StickyNote size={14} className="text-[var(--course-accent)]" />
                              <span>Follow-up notes</span>
                            </span>
                            {member.notes_count > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                                {member.notes_count}
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuUserId(null)
                              handleCopyWhatsApp(member)
                            }}
                            className="w-full min-h-[44px] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <Copy size={14} className="text-[var(--text-muted)]" />
                            <span>Copy WhatsApp nudge</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuUserId(null)
                              handleOpenProgressModal(member)
                            }}
                            className="w-full min-h-[44px] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer"
                          >
                            <Eye size={14} className="text-[var(--covenant-accent)]" />
                            <span>View member progress</span>
                          </button>

                          {isCourse && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuUserId(null)
                                handleOpenExtendModal(member)
                              }}
                              className="w-full min-h-[44px] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] flex items-center gap-2 cursor-pointer border-t border-[var(--border-hairline)] mt-1 pt-2"
                            >
                              <CalendarPlus size={14} className="text-[var(--flame-accent)]" />
                              <span>Extend access</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })
        ) : !isLoadingRows ? (
          <div className="bg-[var(--bg-surface)] rounded-xl border border-[var(--border-hairline)] p-10 text-center space-y-2">
            <Users size={24} className="mx-auto text-[var(--text-muted)]" />
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">
              {(summary?.enrolled ?? 0) === 0
                ? 'No enrolled members yet'
                : 'No members match these filters'}
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              {(summary?.enrolled ?? 0) === 0
                ? 'Approved members with access to this challenge or course will appear here automatically.'
                : 'Try clearing your search or switching back to the "All" status filter.'}
            </p>
          </div>
        ) : null}
      </div>

      {/* ── Server-Side Pagination Controls ───────────────────── */}
      {totalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[var(--text-muted)]">
          <span>
            Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalCount)} of{' '}
            <strong className="text-[var(--text-ink)]">{totalCount}</strong> members
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoadingRows}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] font-semibold disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft size={14} />
              <span>Previous</span>
            </button>
            <span className="font-semibold text-[var(--text-ink)] px-2">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || isLoadingRows}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] font-semibold disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          MODAL 1: SEND MANUAL REMINDER (WITH PREVIEW & CONFIRM)
         ═══════════════════════════════════════════════════════════ */}
      {reminderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <Send size={16} className="text-[var(--flame-accent)]" />
                <h3 className="text-sm font-bold text-[var(--text-ink)]">
                  {reminderModal.mode === 'single' && reminderModal.targetMember
                    ? `Send Reminder to ${reminderModal.targetMember.full_name}`
                    : 'Send Reminder to Filtered Group'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReminderModal(null)}
                disabled={reminderModal.sending}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {reminderModal.loadingPreview ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 size={16} className="animate-spin text-[var(--flame-accent)]" />
                <span>Checking push reachability &amp; cooldowns…</span>
              </div>
            ) : reminderModal.preview ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2">
                  <p className="text-sm font-bold text-[var(--text-ink)]">
                    {reminderModal.preview.willReceive} of {reminderModal.preview.totalTargeted} will receive this
                  </p>
                  <ul className="text-[11px] text-[var(--text-muted)] space-y-1">
                    {reminderModal.preview.skippedNoPush > 0 && (
                      <li>• {reminderModal.preview.skippedNoPush} skipped — no push subscription on device</li>
                    )}
                    {reminderModal.preview.skippedRemindersOff > 0 && (
                      <li>• {reminderModal.preview.skippedRemindersOff} skipped — Reminders toggle turned off</li>
                    )}
                    {reminderModal.preview.skippedCooldown24h > 0 && (
                      <li>• {reminderModal.preview.skippedCooldown24h} skipped — reminded within last 24 hours</li>
                    )}
                    {reminderModal.preview.skippedDailyCap > 0 && (
                      <li>• {reminderModal.preview.skippedDailyCap} skipped — already received today&apos;s 1 reminder</li>
                    )}
                    {reminderModal.preview.willReceive === reminderModal.preview.totalTargeted &&
                      reminderModal.preview.totalTargeted > 0 && (
                        <li className="text-[var(--covenant-accent)] font-medium">
                          ✓ All targeted members are eligible right now.
                        </li>
                      )}
                  </ul>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink)] mb-1">
                    Custom Message (Optional)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={220}
                    value={reminderModal.customMessage}
                    onChange={(e) =>
                      setReminderModal((prev) =>
                        prev ? { ...prev, customMessage: e.target.value } : null
                      )
                    }
                    placeholder="Leave blank to send the warm default nudge with each member's current day/lesson and streak…"
                    className="bbcc-input text-xs resize-none"
                  />
                  <p className="text-[10px] text-[var(--text-muted)] mt-1">
                    Server enforces a 24-hour cooldown per challenge and max 1 reminder per member per day.
                  </p>
                </div>
              </div>
            ) : null}

            {reminderModal.previewError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-400 text-xs">
                {reminderModal.previewError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={reminderModal.sending}
                onClick={() => setReminderModal(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  reminderModal.loadingPreview ||
                  reminderModal.sending ||
                  !reminderModal.preview ||
                  reminderModal.preview.willReceive === 0
                }
                onClick={handleConfirmSendReminder}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--flame-accent)] hover:opacity-95 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {reminderModal.sending ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Sending…</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>
                      Confirm &amp; Send ({reminderModal.preview?.willReceive ?? 0})
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          MODAL 2: PRIVATE ADMIN FOLLOW-UP NOTES
         ═══════════════════════════════════════════════════════════ */}
      {notesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-ink)] truncate">
                  Private Follow-up Notes · {notesModal.member.full_name}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Visible only to admins. Members can never read these notes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotesModal(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="space-y-2">
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={notesModal.draft}
                  onChange={(e) =>
                    setNotesModal((prev) => (prev ? { ...prev, draft: e.target.value } : null))
                  }
                  placeholder="Record a pastoral check-in, call note, or prayer follow-up…"
                  className="bbcc-input text-xs resize-none"
                />
                {notesModal.error && (
                  <p className="text-xs text-red-600 dark:text-red-400">{notesModal.error}</p>
                )}
                <button
                  type="button"
                  disabled={notesModal.saving || !notesModal.draft.trim()}
                  onClick={handleSaveNote}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--flame-accent)] hover:opacity-95 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {notesModal.saving ? <Loader2 size={14} className="animate-spin" /> : <StickyNote size={14} />}
                  <span>Save Follow-up Note</span>
                </button>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  History ({notesModal.notes.length})
                </h4>
                {notesModal.loading ? (
                  <div className="py-6 flex justify-center">
                    <Loader2 size={16} className="animate-spin text-[var(--flame-accent)]" />
                  </div>
                ) : notesModal.notes.length > 0 ? (
                  notesModal.notes.map((n) => (
                    <div
                      key={n.id}
                      className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-1"
                    >
                      <p className="text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words">
                        {n.note}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {n.author_name || 'Admin'} · {formatDateTime(n.created_at)}
                      </p>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-[var(--text-muted)] italic">No notes recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          MODAL 3: PER-MEMBER PROGRESS BREAKDOWN (NO JOURNALS)
         ═══════════════════════════════════════════════════════════ */}
      {progressModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-ink)] truncate">
                  Progress · {progressModal.member.full_name}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Activities &amp; completion milestones only (journal reflections remain private).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProgressModal(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {progressModal.loading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 size={16} className="animate-spin text-[var(--flame-accent)]" />
                  <span>Loading breakdown…</span>
                </div>
              ) : progressModal.error ? (
                <p className="text-xs text-red-600 dark:text-red-400">{progressModal.error}</p>
              ) : progressModal.data?.challenge_type === 'course' ? (
                <div className="space-y-2">
                  {progressModal.data.items.map((item) => {
                    const completed = Boolean(item.completed)
                    return (
                      <div
                        key={String(item.lesson_id)}
                        className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {completed ? (
                            <CheckCircle2 size={15} className="text-[var(--covenant-accent)] shrink-0" />
                          ) : (
                            <BookOpen size={15} className="text-[var(--text-muted)] shrink-0" />
                          )}
                          <span className="text-xs font-medium text-[var(--text-ink)] truncate">
                            Lesson {String(item.position)}: {String(item.title)}
                          </span>
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                          {completed ? formatShortDate(item.completed_at as string) : 'Not finished'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  {(progressModal.data?.items ?? []).map((day) => {
                    const acts = (day.activities as Array<Record<string, unknown>>) ?? []
                    return (
                      <div
                        key={String(day.day_id)}
                        className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--text-ink)]">
                            Day {String(day.day_number)} · {String(day.title)}
                          </span>
                          {Boolean(day.day_completed) && (
                            <span className="text-[10px] font-semibold text-[var(--covenant-accent)] inline-flex items-center gap-1">
                              <Sparkles size={11} />
                              <span>Full day</span>
                            </span>
                          )}
                        </div>
                        <div className="space-y-1">
                          {acts.map((a) => (
                            <div
                              key={String(a.id)}
                              className="flex items-start gap-2 text-xs text-[var(--text-muted)]"
                            >
                              {a.completed ? (
                                <CheckCircle2 size={13} className="text-[var(--covenant-accent)] mt-0.5 shrink-0" />
                              ) : (
                                <XCircle size={13} className="text-[var(--text-faint)] mt-0.5 shrink-0" />
                              )}
                              <span className={a.completed ? 'text-[var(--text-ink)]' : ''}>
                                {String(a.description)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════
          MODAL 4: EXTEND COURSE ACCESS (REUSES EXISTING ACTION)
         ═══════════════════════════════════════════════════════════ */}
      {extendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-hairline)]">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">
                Extend Course Access
              </h3>
              <button
                type="button"
                onClick={() => setExtendModal(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-ink)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-[var(--text-muted)]">
                Set a custom access override end date for{' '}
                <strong className="text-[var(--text-ink)]">{extendModal.member.full_name}</strong>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink)] mb-1">
                  Access Valid Through
                </label>
                <input
                  type="date"
                  value={extendModal.dateValue}
                  onChange={(e) =>
                    setExtendModal((prev) =>
                      prev ? { ...prev, dateValue: e.target.value } : null
                    )
                  }
                  className="bbcc-input text-xs"
                />
              </div>
              {extendModal.error && (
                <p className="text-xs text-red-600 dark:text-red-400">{extendModal.error}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setExtendModal(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={extendModal.saving || !extendModal.dateValue}
                onClick={handleSaveExtendAccess}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[var(--flame-accent)] hover:opacity-95 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {extendModal.saving ? <Loader2 size={14} className="animate-spin" /> : <CalendarPlus size={14} />}
                <span>Save Extension</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SummaryTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string
  value: number
  sub: string
  accent?: 'flame' | 'covenant' | 'course'
}) {
  const valueClass =
    accent === 'flame'
      ? 'text-[var(--flame-accent)]'
      : accent === 'covenant'
      ? 'text-[var(--covenant-accent)]'
      : accent === 'course'
      ? 'text-[var(--course-accent)]'
      : 'text-[var(--text-ink)]'

  return (
    <div className="bg-[var(--bg-surface)] rounded-xl p-3.5 border border-[var(--border-hairline)] shadow-2xs min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] truncate">
        {label}
      </p>
      <p className={`text-xl font-bold tracking-tight mt-1 ${valueClass}`}>{value}</p>
      <p className="text-[10px] text-[var(--text-muted)] mt-0.5 truncate">{sub}</p>
    </div>
  )
}
