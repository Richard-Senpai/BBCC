'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { UserCheck, Loader2 } from 'lucide-react'
import { requestChallengeEnrollment } from '@/lib/actions/challenges'

interface RequestJoinButtonProps {
  challengeId: string
  challengeName: string
}

export default function RequestJoinButton({
  challengeId,
  challengeName,
}: RequestJoinButtonProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleRequest() {
    setLoading(true)
    setError(null)
    try {
      const res = await requestChallengeEnrollment(challengeId)
      if (res.success) {
        setSubmitted(true)
        router.refresh()
      } else {
        setError(res.error || 'Failed to submit request')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setLoading(false)
    }
  }

  if (submitted) {
    return (
      <div className="w-full py-2.5 px-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium text-center">
        Request Submitted! Church admin will review your entry shortly.
      </div>
    )
  }

  return (
    <div className="w-full space-y-2">
      {error && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 px-3 py-2 rounded-xl text-center">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={handleRequest}
        disabled={loading}
        className="w-full py-2.5 px-4 rounded-xl bg-[var(--flame-accent)] hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-xs cursor-pointer"
      >
        {loading ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            <span>Submitting request…</span>
          </>
        ) : (
          <>
            <UserCheck size={14} />
            <span>Request to Join {challengeName}</span>
          </>
        )}
      </button>
    </div>
  )
}
