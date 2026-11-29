'use client'

import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { clearDestinationCookie } from '@/lib/share-utils'

export default function LogoutButton() {
  const router = useRouter()

  async function handleLogout() {
    clearDestinationCookie()
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  return (
    <button
      onClick={handleLogout}
      className="text-xs text-[var(--text-muted)] hover:text-red-500 font-medium transition cursor-pointer"
    >
      Sign out
    </button>
  )
}
