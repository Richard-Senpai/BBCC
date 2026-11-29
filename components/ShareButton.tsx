'use client'

import { useState } from 'react'
import { Share2, Check, Copy, AlertCircle } from 'lucide-react'
import { getShareUrl } from '@/lib/share-utils'

interface ShareButtonProps {
  shareCode?: string | null
  title?: string
  name?: string
  type?: 'daily' | 'course'
  isPublished?: boolean
  isUpcoming?: boolean
  isAdmin?: boolean
  variant?: 'icon' | 'button' | 'pill' | 'outline' | 'secondary'
  className?: string
  label?: string
}

export default function ShareButton({
  shareCode,
  title,
  name,
  type = 'daily',
  isPublished = true,
  isUpcoming = false,
  isAdmin = false,
  variant = 'icon',
  className = '',
  label,
}: ShareButtonProps) {
  const displayName = title || name || 'Challenge'
  const [copied, setCopied] = useState(false)

  const [notice, setNotice] = useState<string | null>(null)

  const shareUrl = shareCode ? getShareUrl(shareCode) : ''

  const handleShare = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()

    if (!shareUrl) {
      alert('Share link is not available yet. Please try again or ask admin to generate one.')
      return
    }

    const shareTitle = `Join ${displayName} on BBCC Challenge Hub`
    const shareText = `Join ${displayName} on BBCC Challenge Hub: ${shareUrl}`


    // 1. Try native Web Share API on supported devices (Mobile Safari, Android Chrome, etc.)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareTitle,
          url: shareUrl,
        })
        return
      } catch (err) {
        // User cancelled/aborted share modal -> do nothing
        if ((err as Error)?.name === 'AbortError') return
        // Other errors -> fallback to clipboard
      }
    }

    // 2. Clipboard fallback
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl)
      } else {
        // Fallback for older browsers
        const input = document.createElement('input')
        input.value = shareUrl
        document.body.appendChild(input)
        input.select()
        document.execCommand('copy')
        document.body.removeChild(input)
      }

      setCopied(true)

      // Feedback notice
      if (isAdmin && type === 'course' && !isPublished) {
        setNotice("Link copied! Note: Members will see 'not available yet' until it goes live.")
      } else if (isAdmin && isUpcoming) {
        setNotice("Link copied! Note: Members will see countdown until it goes live.")
      } else {
        setNotice('Link copied!')
      }

      setTimeout(() => {
        setCopied(false)
        setNotice(null)
      }, 3500)
    } catch (err) {
      console.error('Failed to copy link:', err)
      prompt('Copy share link:', shareUrl)
    }
  }

  return (
    <div className="relative inline-flex items-center">
      {variant === 'icon' ? (
        <button
          type="button"
          onClick={handleShare}
          title="Share challenge or course link"
          aria-label={`Share ${displayName}`}
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition shadow-2xs cursor-pointer ${className}`}
        >
          {copied ? (
            <Check size={14} className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Share2 size={14} />
          )}
        </button>
      ) : variant === 'pill' ? (
        <button
          type="button"
          onClick={handleShare}
          className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] text-[var(--text-ink)] border border-[var(--border-hairline)] transition shadow-2xs cursor-pointer ${className}`}
        >
          {copied ? (
            <Check size={12} className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Share2 size={12} />
          )}
          <span>{copied ? 'Copied' : label || 'Share'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleShare}
          className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] text-[var(--text-ink)] border border-[var(--border-hairline)] transition shadow-2xs cursor-pointer ${className}`}
        >
          {copied ? (
            <Check size={13} className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Share2 size={13} />
          )}
          <span>{copied ? 'Link Copied' : label || 'Share Link'}</span>
        </button>
      )}

      {/* Temporary Toast Popover */}
      {notice && (
        <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-50 whitespace-nowrap bg-[var(--bg-surface)] text-[var(--text-ink)] text-[11px] font-semibold px-3 py-1.5 rounded-xl border border-[var(--border-hairline)] shadow-lg animate-in fade-in duration-200 flex items-center gap-1.5 max-w-xs text-center">
          <Check size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
    </div>
  )
}
