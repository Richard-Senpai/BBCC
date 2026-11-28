import { redirect } from 'next/navigation'

/**
 * /login redirects to /signup which handles both
 * Register and Sign In tabs in a single combined page.
 * Forwards query params (such as ?next=... or ?tab=login).
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const params = searchParams ? await searchParams : {}
  const qs = new URLSearchParams()
  if (!params.tab) {
    qs.set('tab', 'login')
  }
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string') qs.set(k, v)
  }
  const qStr = qs.toString()
  redirect(`/signup${qStr ? `?${qStr}` : ''}`)
}

