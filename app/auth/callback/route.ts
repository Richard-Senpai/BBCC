import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { sanitizeNextUrl, NEXT_DESTINATION_COOKIE } from '@/lib/share-utils'
import type { Profile } from '@/lib/types'

/**
 * Supabase email confirmation callback.
 * Supabase redirects here after the user clicks the confirmation link in their email.
 * We exchange the code for a session, then route based on role and destination.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  
  const cookieStore = await cookies()
  const rawNext = searchParams.get('next')
  const cookieNext = cookieStore.get(NEXT_DESTINATION_COOKIE)?.value
  const targetNext = sanitizeNextUrl(rawNext) || sanitizeNextUrl(cookieNext)

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      // Determine role and redirect to the right place
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        const { data: profile } = (await supabase
          .from('profiles')
          .select('role, status')
          .eq('id', user.id)
          .single()) as { data: Pick<Profile, 'role' | 'status'> | null; error: unknown }

        const responseHeaders = new Headers()

        let destination = targetNext || '/home'
        if (profile?.role === 'admin') {
          destination = targetNext || '/admin'
          cookieStore.delete(NEXT_DESTINATION_COOKIE)
        } else if (profile?.status === 'pending' || profile?.status === 'rejected') {
          // Remember destination in cookie so it's restored after pastoral approval (1 hour max)
          if (targetNext) {
            cookieStore.set(NEXT_DESTINATION_COOKIE, targetNext, {
              path: '/',
              maxAge: 3600, // 1 hour
              sameSite: 'lax',
            })
          }
          destination = '/pending'
        } else {
          // Approved member
          cookieStore.delete(NEXT_DESTINATION_COOKIE)
          if (!targetNext && (destination === '/dashboard' || destination === '/hub')) {
            destination = '/home'
          }
        }

        return NextResponse.redirect(`${origin}${destination}`)
      }
    }
  }


  // If something went wrong, redirect to login with an error hint
  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`)
}
