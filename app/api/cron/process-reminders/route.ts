import { NextResponse, type NextRequest } from 'next/server'
import { processScheduledReminders } from '@/lib/reminders'

export const dynamic = 'force-dynamic'

function isAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return process.env.NODE_ENV === 'development'
  }

  const authHeader = req.headers.get('authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim()
    if (token === cronSecret) return true
  }

  const { searchParams } = new URL(req.url)
  const secretParam = searchParams.get('secret')
  if (secretParam === cronSecret) return true

  return false
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: invalid or missing cron secret' },
      { status: 401 }
    )
  }

  const { searchParams } = new URL(req.url)
  let dryRun = searchParams.get('dryRun') === 'true'

  try {
    const body = await req.json().catch(() => ({}))
    if (body && body.dryRun === true) {
      dryRun = true
    }
  } catch {
    // Body is optional
  }

  const result = await processScheduledReminders({ dryRun })
  return NextResponse.json(result, { status: result.success ? 200 : 500 })
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: invalid or missing cron secret' },
      { status: 401 }
    )
  }

  const { searchParams } = new URL(req.url)
  const dryRun = searchParams.get('dryRun') === 'true'

  const result = await processScheduledReminders({ dryRun })
  return NextResponse.json(result, { status: result.success ? 200 : 500 })
}
