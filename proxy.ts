import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

/**
 * Next.js 16 "proxy" — runs on matched requests to refresh Supabase sessions
 * and enforce role-based route guards.
 *
 * Excludes static files, images, icons, manifests, service worker, and public assets
 * so they are served directly with zero middleware or database overhead.
 */
export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static build files)
     * - _next/image  (Next.js image optimization)
     * - favicon.ico, icon.png, apple-icon.png (app icons)
     * - manifest.webmanifest (PWA manifest)
     * - sw.js, workbox-*.js (service worker)
     * - static media files (.svg, .png, .jpg, .jpeg, .gif, .webp, .ico)
     * - /auth/callback (email confirm redirect — public)
     */
    '/((?!_next/static|_next/image|favicon\\.ico|icon\\.png|apple-icon\\.png|manifest\\.webmanifest|sw\\.js|workbox-.*|auth/callback|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)).*)',
  ],
}
