import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/lib/types'
import type { Profile } from '@/lib/types'

/**
 * Middleware Supabase client.
 * Refreshes user sessions and enforces route guards with minimal network hops.
 */
export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl

  // ── Canonical Domain Redirection ───────────────────────────
  const canonicalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
  if (canonicalSiteUrl) {
    try {
      const canonical = new URL(canonicalSiteUrl)
      const host = request.headers.get('host') || request.nextUrl.host
      const proto = request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.replace(':', '')

      // Exclude local dev/testing
      if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
        const isHostMismatch = canonical.host && host.toLowerCase() !== canonical.host.toLowerCase()
        const isProtoMismatch = canonical.protocol === 'https:' && proto === 'http'

        if (isHostMismatch || isProtoMismatch) {
          const redirectUrl = new URL(request.nextUrl.pathname + request.nextUrl.search, canonicalSiteUrl)
          return NextResponse.redirect(redirectUrl, 308)
        }
      }
    } catch {
      // Ignore invalid canonical URL
    }
  }

  const isProtectedMember =
    pathname.startsWith('/home') ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/community') ||
    pathname.startsWith('/leaderboard') ||
    pathname.startsWith('/hub') ||
    pathname.startsWith('/challenges') ||
    pathname.startsWith('/courses') ||
    pathname.startsWith('/profile')
  const isProtectedAdmin = pathname.startsWith('/admin')
  const isHoldingRoute = pathname.startsWith('/pending')
  const isAuthRoute =
    pathname.startsWith('/login') || pathname.startsWith('/signup')
  const isPublicShareLanding = pathname.startsWith('/join/')

  // Check if any Supabase session cookies exist in request
  const allCookies = request.cookies.getAll()
  const hasAuthCookie = allCookies.some(
    (c) =>
      c.name.includes('-auth-token') ||
      (c.name.startsWith('sb-') && c.name.endsWith('-token'))
  )

  // FAST PATH 1: Unauthenticated user with no auth cookies
  if (!hasAuthCookie) {
    if (isProtectedMember || isProtectedAdmin || isHoldingRoute) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      return NextResponse.redirect(url)
    }
    // Public routes (/login, /signup, /join/*, /) require no Supabase network call
    return NextResponse.next({ request })
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresh session
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Unauthenticated user hitting any protected or holding route → redirect to login
  if (!user && (isProtectedMember || isProtectedAdmin || isHoldingRoute)) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Authenticated user checks
  if (user) {
    // Only query profile when route access depends on role/status
    const needsProfileCheck =
      isProtectedMember || isProtectedAdmin || isHoldingRoute || isAuthRoute

    if (!needsProfileCheck) {
      return supabaseResponse
    }

    const { data: profile } = (await supabase
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .single()) as { data: Pick<Profile, 'role' | 'status'> | null; error: unknown }

    const isAdmin = profile?.role === 'admin'
    // Status is considered pending or rejected if explicitly set as such.
    // Existing members without status (or status = 'approved') are approved.
    const isUnapproved =
      !isAdmin &&
      (profile?.status === 'pending' || profile?.status === 'rejected')

    // 1. Pending or Rejected members:
    if (isUnapproved) {
      // Allow them to stay on the holding page
      if (isHoldingRoute) {
        return supabaseResponse
      }
      // Redirect away from all other routes (dashboard, community, admin, login, etc.) to /pending
      const url = request.nextUrl.clone()
      url.pathname = '/pending'
      return NextResponse.redirect(url)
    }

    // 2. Approved members & admins:
    // If they hit /pending holding page, redirect to their home
    if (isHoldingRoute) {
      const url = request.nextUrl.clone()
      url.pathname = isAdmin ? '/admin' : '/home'
      return NextResponse.redirect(url)
    }

    // If they hit an auth route (login/signup) → redirect to their home
    if (isAuthRoute) {
      const url = request.nextUrl.clone()
      url.pathname = isAdmin ? '/admin' : '/home'
      return NextResponse.redirect(url)
    }

    // Admin-only area accessed by a non-admin → redirect to home
    if (isProtectedAdmin && !isAdmin) {
      const url = request.nextUrl.clone()
      url.pathname = '/home'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}
