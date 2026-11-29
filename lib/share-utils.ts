/**
 * Utilities for Shareable Challenge & Course Links
 */

/**
 * Validates and sanitizes a `next` redirect path.
 * SECURITY: Only accept relative paths beginning with a single '/' to prevent open redirects.
 * Rejects full URLs, protocol-relative URLs ('//'), backslash tricks ('/\'), and invalid formats.
 */
export function sanitizeNextUrl(next: string | null | undefined): string | null {
  if (!next) return null
  const trimmed = next.trim()

  // Must begin with a single slash, but NOT '//' or '/\'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null
  }

  try {
    // Validate by attempting to parse as relative URL with a fixed internal dummy origin
    const parsed = new URL(trimmed, 'https://bbcc.internal')
    if (parsed.origin !== 'https://bbcc.internal') {
      return null
    }

    return parsed.pathname + parsed.search + parsed.hash
  } catch {
    return null
  }
}

/**
 * Formats the full shareable URL for a given share code.
 * Format: {NEXT_PUBLIC_SITE_URL}/join/{share_code}
 * Uses NEXT_PUBLIC_SITE_URL when configured, or window.location.origin in browser.
 * Never hardcodes localhost.
 */
export function getShareUrl(shareCode: string): string {
  const code = (shareCode || '').trim()
  if (!code) return ''

  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') ||
    (typeof window !== 'undefined' ? window.location.origin : '')

  return `${baseUrl}/join/${code}`
}

export const NEXT_DESTINATION_COOKIE = 'bbcc_next_destination'

export interface DestinationPayload {
  dest: string
  expiresAt: number
  inviteName?: string
}

const DESTINATION_MAX_AGE_SECONDS = 3600 // 1 hour short lifecycle

/**
 * Saves the sanitized next destination to cookie with a 1-hour expiry.
 */
export function setDestinationCookie(dest: string, inviteName?: string): void {
  if (typeof document === 'undefined') return
  const safe = sanitizeNextUrl(dest)
  if (!safe) return

  const payload: DestinationPayload = {
    dest: safe,
    expiresAt: Date.now() + DESTINATION_MAX_AGE_SECONDS * 1000,
    inviteName: inviteName || undefined,
  }

  const encoded = encodeURIComponent(JSON.stringify(payload))
  document.cookie = `${NEXT_DESTINATION_COOKIE}=${encoded}; path=/; max-age=${DESTINATION_MAX_AGE_SECONDS}; SameSite=Lax`
}

/**
 * Reads the next destination from cookie if present and unexpired.
 * Clears the cookie if it is expired.
 */
export function getDestinationCookie(): DestinationPayload | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${NEXT_DESTINATION_COOKIE}=([^;]*)`))
  if (!match) return null

  try {
    const raw = decodeURIComponent(match[1])
    // Support JSON payload
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as DestinationPayload
      if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
        clearDestinationCookie()
        return null
      }
      const safe = sanitizeNextUrl(parsed.dest)
      if (!safe) {
        clearDestinationCookie()
        return null
      }
      return { ...parsed, dest: safe }
    }

    // Support legacy string cookie with sanitize check
    const safe = sanitizeNextUrl(raw)
    if (!safe) {
      clearDestinationCookie()
      return null
    }
    return {
      dest: safe,
      expiresAt: Date.now() + DESTINATION_MAX_AGE_SECONDS * 1000,
    }
  } catch {
    clearDestinationCookie()
    return null
  }
}

/**
 * Clears the next destination cookie after consumption or abandonment.
 */
export function clearDestinationCookie(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${NEXT_DESTINATION_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax`
}

/**
 * Generates an 8-character random, URL-safe, non-sequential code.
 * Used for client-side generation or fallback when inserting.
 */
export function generateShareCode(): string {
  const chars = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ'
  let result = ''
  for (let i = 0; i < 8; i++) {
    const randIndex = Math.floor(Math.random() * chars.length)
    result += chars[randIndex]
  }
  return result
}
