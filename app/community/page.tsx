import { redirect } from 'next/navigation'
import { createClient, getCurrentUser, getCurrentProfile } from '@/lib/supabase/server'
import { getEffectiveChallenge } from '@/lib/challenge-session'
import CommunityChat from '@/components/community/CommunityChat'
import type { MessageWithSender, Profile } from '@/lib/types'

export const dynamic = 'force-dynamic'

export default async function CommunityPage() {
  const supabase = await createClient()

  const user = await getCurrentUser()
  if (!user) {
    redirect('/login')
  }

  const profile = await getCurrentProfile()
  if (!profile) {
    redirect('/login')
  }

  const isAdmin = profile.role === 'admin'
  if (!isAdmin && (profile.status === 'pending' || profile.status === 'rejected')) {
    redirect('/pending')
  }

  // Parallel fetches for effective challenge and initial messages
  const [challengeCtx, messagesRes] = await Promise.all([
    getEffectiveChallenge(),
    supabase
      .from('messages')
      .select('id, user_id, content, image_url, created_at, profiles(id, full_name, avatar_url, fellowship_unit, role, display_tag)')
      .order('created_at', { ascending: true })
      .limit(100),
  ])

  const durationDays = challengeCtx.durationDays
  const challengeName = challengeCtx.challengeName
  const currentDay = challengeCtx.currentDay

  let initialMessages: MessageWithSender[] = []
  if (messagesRes.data) {
    initialMessages = messagesRes.data as unknown as MessageWithSender[]
  } else if (messagesRes.error) {
    console.error('CommunityPage messages query error:', messagesRes.error)
    // Fallback: try querying without profile join to ensure user still sees messages
    const fallbackRes = await supabase
      .from('messages')
      .select('id, user_id, content, image_url, created_at')
      .order('created_at', { ascending: true })
      .limit(150)
    if (fallbackRes.data) {
      initialMessages = fallbackRes.data.map((m) => ({
        ...m,
        profiles: null,
      })) as unknown as MessageWithSender[]
    }
  }

  return (
    <CommunityChat
      initialMessages={initialMessages}
      currentUserId={user.id}
      isAdmin={profile?.role === 'admin'}
      currentUserProfile={profile}
      currentDay={currentDay}
      durationDays={durationDays}
      challengeName={challengeName}
    />
  )
}
