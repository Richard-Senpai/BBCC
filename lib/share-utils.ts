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
    // Validate by attempting to parse as relative URL with a fixed base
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

/**
 * Saves the sanitized next destination to cookie (valid for 7 days).
 */
export function setDestinationCookie(dest: string): void {
  if (typeof document === 'undefined') return
  const safe = sanitizeNextUrl(dest)
  if (!safe) return
  document.cookie = `${NEXT_DESTINATION_COOKIE}=${encodeURIComponent(safe)}; path=/; max-age=604800; SameSite=Lax`
}

/**
 * Reads the next destination from cookie, if present and valid.
 */
export function getDestinationCookie(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${NEXT_DESTINATION_COOKIE}=([^;]*)`))
  if (!match) return null
  try {
    return sanitizeNextUrl(decodeURIComponent(match[1]))
  } catch {
    return null
  }
}

/**
 * Clears the next destination cookie after consumption.
 */
export function clearDestinationCookie(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${NEXT_DESTINATION_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`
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


