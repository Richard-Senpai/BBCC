/**
 * BBCC Safe Course Embed Allowlist & Transform Registry
 *
 * SINGLE SOURCE OF TRUTH for all supported external embed providers.
 * Adding a new platform requires only adding one entry to EMBED_PROVIDERS below:
 * - Provider metadata (name, category, help text, sharing warning)
 * - Accepted hostnames and CSP frame-src origins
 * - URL-to-embed transform & strict URL reconstruction
 * - Default aspect ratio / height, restrictive sandbox, and minimal allow policy
 *
 * SECURITY MODEL:
 * - Only https:// URLs are accepted (javascript:, data:, http:, vbscript:, etc. are rejected).
 * - Pasted HTML snippets have <script>/<style> stripped first; only the iframe `src` is extracted.
 * - Raw pasted HTML is NEVER stored or rendered anywhere.
 * - Every stored embed URL is reconstructed and validated against this allowlist server-side
 *   and re-verified before building the <iframe> at render time.
 */

import { extractYouTubeVideoId } from './course-editor-utils'

export type EmbedProviderId =
  | 'google_drive'
  | 'google_docs'
  | 'google_slides'
  | 'google_sheets'
  | 'google_forms'
  | 'canva'
  | 'youtube'
  | 'vimeo'
  | 'loom'
  | 'spotify'
  | 'soundcloud'
  | 'padlet'
  | 'genially'
  | 'figma'
  | 'typeform'
  | 'microsoft_forms'

export type EmbedAspectRatio = '16:9' | '4:3' | '1:1' | 'tall'

export type EmbedProviderCategory =
  | 'video'
  | 'document'
  | 'presentation'
  | 'form'
  | 'design'
  | 'audio'
  | 'interactive'

export interface EmbedTransformSuccess {
  embedUrl: string
  pageUrl: string
  youtubeVideoId?: string
  youtubeStartSeconds?: number | null
}

export interface EmbedTransformError {
  error: string
}

export type EmbedTransformResult = EmbedTransformSuccess | EmbedTransformError

export interface EmbedProviderConfig {
  id: EmbedProviderId
  name: string
  category: EmbedProviderCategory
  /** Accepted hostnames (lowercase). Prefix with "*." for subdomain wildcard matching. */
  hostnames: string[]
  /** Optional path matcher when multiple providers share a hostname (e.g. docs.google.com). */
  matchUrl?: (url: URL) => boolean
  /** Origins allowed in CSP frame-src for this provider. */
  cspFrameOrigins: string[]
  /** Allowed hostnames for the final normalized embed iframe URL. */
  embedHostnames: string[]
  defaultAspectRatio: EmbedAspectRatio
  /** Default pixel height when aspect ratio is 'tall' (clamped to MIN_EMBED_HEIGHT_PX..MAX_EMBED_HEIGHT_PX). */
  defaultHeightPx?: number
  /** Restrictive iframe sandbox attribute value. */
  sandbox: string
  /** Minimal iframe Permissions-Policy allow attribute value. */
  allow: string
  /** Show public-sharing reminder warning in the admin editor. */
  requiresPublicSharingWarning?: boolean
  /** Custom sharing warning wording when requiresPublicSharingWarning is true. */
  sharingWarningText?: string
  /** Per-provider guidance shown in the admin editor. */
  helpText: string
  /** Transform a parsed https:// URL into a strictly normalized embed URL and safe page URL. */
  transform: (url: URL) => EmbedTransformResult
}

export const MIN_EMBED_HEIGHT_PX = 300
export const MAX_EMBED_HEIGHT_PX = 1200
export const DEFAULT_TALL_HEIGHT_PX = 600

export function clampEmbedHeight(value: unknown, fallback = DEFAULT_TALL_HEIGHT_PX): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? parseInt(value, 10) : NaN
  if (!Number.isFinite(num)) return Math.min(MAX_EMBED_HEIGHT_PX, Math.max(MIN_EMBED_HEIGHT_PX, fallback))
  return Math.min(MAX_EMBED_HEIGHT_PX, Math.max(MIN_EMBED_HEIGHT_PX, Math.round(num)))
}

export function isValidAspectRatio(value: unknown): value is EmbedAspectRatio {
  return value === '16:9' || value === '4:3' || value === '1:1' || value === 'tall'
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,180}$/
const SAFE_SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

const BASE_SANDBOX_INTERACTIVE =
  'allow-scripts allow-same-origin allow-presentation allow-popups allow-forms'
const BASE_SANDBOX_MEDIA =
  'allow-scripts allow-same-origin allow-presentation allow-popups'

/** Strip Google multi-account prefix like `/u/0` from a pathname */
function stripGoogleAccountPrefix(pathname: string): string {
  return pathname.replace(/^\/(file|document|presentation|spreadsheets|forms)\/u\/\d+\//, '/$1/')
}

function matchesHostnamePattern(hostname: string, pattern: string): boolean {
  const host = hostname.toLowerCase()
  const pat = pattern.toLowerCase()
  if (pat.startsWith('*.')) {
    const suffix = pat.slice(2)
    if (!host.endsWith(`.${suffix}`)) return false
    const sub = host.slice(0, -(suffix.length + 1))
    // Allow single-level valid subdomain label only
    return SAFE_SUBDOMAIN_RE.test(sub)
  }
  return host === pat
}

export const EMBED_PROVIDERS: readonly EmbedProviderConfig[] = [
  // 1. GOOGLE DRIVE (videos, PDFs, images)
  {
    id: 'google_drive',
    name: 'Google Drive',
    category: 'document',
    hostnames: ['drive.google.com'],
    cspFrameOrigins: ['https://drive.google.com'],
    embedHostnames: ['drive.google.com'],
    defaultAspectRatio: '16:9',
    defaultHeightPx: 640,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'autoplay; fullscreen',
    requiresPublicSharingWarning: true,
    sharingWarningText: "Members will need access. Set sharing to 'Anyone with the link'.",
    helpText:
      "Google Drive: set sharing to 'Anyone with the link can view', then paste the file link. Works for videos, PDFs, and images.",
    transform(url) {
      const cleanPath = stripGoogleAccountPrefix(url.pathname)
      let fileId: string | null = null

      const fileMatch = cleanPath.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
      if (fileMatch) {
        fileId = fileMatch[1]
      } else if (cleanPath === '/open' || cleanPath === '/uc') {
        const paramId = url.searchParams.get('id')
        if (paramId && /^[a-zA-Z0-9_-]{10,120}$/.test(paramId)) {
          fileId = paramId
        }
      }

      if (!fileId) {
        return {
          error:
            'Could not find a Google Drive file ID. Paste a file share link like https://drive.google.com/file/d/FILE_ID/view.',
        }
      }

      const rk = url.searchParams.get('resourcekey')
      const safeRk = rk && /^[a-zA-Z0-9_-]{4,80}$/.test(rk) ? `?resourcekey=${encodeURIComponent(rk)}` : ''

      return {
        embedUrl: `https://drive.google.com/file/d/${fileId}/preview${safeRk}`,
        pageUrl: `https://drive.google.com/file/d/${fileId}/view${safeRk}`,
      }
    },
  },

  // 2. GOOGLE DOCS
  {
    id: 'google_docs',
    name: 'Google Docs',
    category: 'document',
    hostnames: ['docs.google.com'],
    matchUrl: (url) => url.pathname.startsWith('/document/'),
    cspFrameOrigins: ['https://docs.google.com'],
    embedHostnames: ['docs.google.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 640,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen',
    requiresPublicSharingWarning: true,
    sharingWarningText: "Members will need access. Set sharing to 'Anyone with the link'.",
    helpText:
      "Google Docs: set sharing to 'Anyone with the link can view' (or File → Share → Publish to web), then paste the document link.",
    transform(url) {
      const cleanPath = stripGoogleAccountPrefix(url.pathname)

      const pubMatch = cleanPath.match(/^\/document\/d\/e\/([a-zA-Z0-9_-]{10,160})(?:\/|$)/)
      if (pubMatch) {
        const pubId = pubMatch[1]
        return {
          embedUrl: `https://docs.google.com/document/d/e/${pubId}/pub?embedded=true`,
          pageUrl: `https://docs.google.com/document/d/e/${pubId}/pub`,
        }
      }

      const docMatch = cleanPath.match(/^\/document\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
      if (!docMatch) {
        return {
          error:
            'Could not find a Google Docs document ID. Paste a link like https://docs.google.com/document/d/DOC_ID/edit.',
        }
      }

      const docId = docMatch[1]
      return {
        embedUrl: `https://docs.google.com/document/d/${docId}/preview`,
        pageUrl: `https://docs.google.com/document/d/${docId}/view`,
      }
    },
  },

  // 3. GOOGLE SLIDES
  {
    id: 'google_slides',
    name: 'Google Slides',
    category: 'presentation',
    hostnames: ['docs.google.com'],
    matchUrl: (url) => url.pathname.startsWith('/presentation/'),
    cspFrameOrigins: ['https://docs.google.com'],
    embedHostnames: ['docs.google.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_MEDIA,
    allow: 'fullscreen',
    requiresPublicSharingWarning: true,
    sharingWarningText: "Members will need access. Set sharing to 'Anyone with the link'.",
    helpText:
      "Google Slides: set sharing to 'Anyone with the link can view' (or File → Share → Publish to web), then paste the presentation link.",
    transform(url) {
      const cleanPath = stripGoogleAccountPrefix(url.pathname)

      const pubMatch = cleanPath.match(/^\/presentation\/d\/e\/([a-zA-Z0-9_-]{10,160})(?:\/|$)/)
      if (pubMatch) {
        const pubId = pubMatch[1]
        return {
          embedUrl: `https://docs.google.com/presentation/d/e/${pubId}/embed?start=false&loop=false&delayms=3000`,
          pageUrl: `https://docs.google.com/presentation/d/e/${pubId}/pub`,
        }
      }

      const presMatch = cleanPath.match(/^\/presentation\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
      if (!presMatch) {
        return {
          error:
            'Could not find a Google Slides presentation ID. Paste a link like https://docs.google.com/presentation/d/SLIDES_ID/edit.',
        }
      }

      const presId = presMatch[1]
      return {
        embedUrl: `https://docs.google.com/presentation/d/${presId}/embed?start=false&loop=false&delayms=3000`,
        pageUrl: `https://docs.google.com/presentation/d/${presId}/present`,
      }
    },
  },

  // 4. GOOGLE SHEETS
  {
    id: 'google_sheets',
    name: 'Google Sheets',
    category: 'document',
    hostnames: ['docs.google.com'],
    matchUrl: (url) => url.pathname.startsWith('/spreadsheets/'),
    cspFrameOrigins: ['https://docs.google.com'],
    embedHostnames: ['docs.google.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 560,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen',
    requiresPublicSharingWarning: true,
    sharingWarningText: "Members will need access. Set sharing to 'Anyone with the link'.",
    helpText:
      "Google Sheets: set sharing to 'Anyone with the link can view' (or File → Share → Publish to web), then paste the spreadsheet link.",
    transform(url) {
      const cleanPath = stripGoogleAccountPrefix(url.pathname)

      const pubMatch = cleanPath.match(/^\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]{10,160})(?:\/|$)/)
      if (pubMatch) {
        const pubId = pubMatch[1]
        return {
          embedUrl: `https://docs.google.com/spreadsheets/d/e/${pubId}/pubhtml?widget=true&headers=false`,
          pageUrl: `https://docs.google.com/spreadsheets/d/e/${pubId}/pubhtml`,
        }
      }

      const sheetMatch = cleanPath.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
      if (!sheetMatch) {
        return {
          error:
            'Could not find a Google Sheets spreadsheet ID. Paste a link like https://docs.google.com/spreadsheets/d/SHEET_ID/edit.',
        }
      }

      const sheetId = sheetMatch[1]
      const rawGid = url.searchParams.get('gid')
      const safeGid = rawGid && /^\d{1,20}$/.test(rawGid) ? `?gid=${rawGid}` : ''
      return {
        embedUrl: `https://docs.google.com/spreadsheets/d/${sheetId}/preview${safeGid}`,
        pageUrl: `https://docs.google.com/spreadsheets/d/${sheetId}/view${safeGid}`,
      }
    },
  },

  // 5. GOOGLE FORMS
  {
    id: 'google_forms',
    name: 'Google Forms',
    category: 'form',
    hostnames: ['docs.google.com'],
    matchUrl: (url) => url.pathname.startsWith('/forms/'),
    cspFrameOrigins: ['https://docs.google.com'],
    embedHostnames: ['docs.google.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 720,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen',
    requiresPublicSharingWarning: true,
    sharingWarningText:
      "Members will need access. Turn off organization restrictions so 'Anyone with the link' can respond.",
    helpText:
      "Google Forms: paste the full docs.google.com/forms/... link (turn off 'Restrict to users in your organization' in Form Settings).",
    transform(url) {
      const cleanPath = stripGoogleAccountPrefix(url.pathname)

      const pubFormMatch = cleanPath.match(/^\/forms\/d\/e\/([a-zA-Z0-9_-]{10,160})(?:\/|$)/)
      if (pubFormMatch) {
        const formId = pubFormMatch[1]
        return {
          embedUrl: `https://docs.google.com/forms/d/e/${formId}/viewform?embedded=true`,
          pageUrl: `https://docs.google.com/forms/d/e/${formId}/viewform`,
        }
      }

      const editFormMatch = cleanPath.match(/^\/forms\/d\/([a-zA-Z0-9_-]{10,120})(?:\/|$)/)
      if (editFormMatch) {
        const formId = editFormMatch[1]
        return {
          embedUrl: `https://docs.google.com/forms/d/${formId}/viewform?embedded=true`,
          pageUrl: `https://docs.google.com/forms/d/${formId}/viewform`,
        }
      }

      return {
        error:
          'Could not find a Google Form ID. Open the form and copy the full https://docs.google.com/forms/d/e/.../viewform link.',
      }
    },
  },

  // 6. CANVA
  {
    id: 'canva',
    name: 'Canva',
    category: 'design',
    hostnames: ['canva.com', 'www.canva.com'],
    cspFrameOrigins: ['https://www.canva.com', 'https://canva.com'],
    embedHostnames: ['www.canva.com', 'canva.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen; clipboard-write',
    helpText:
      'Canva: click Share → Public view link or Embed, then paste either the design link (canva.com/design/...) or the Canva embed snippet.',
    transform(url) {
      // Matches /design/{ID}/{optional_token}/{view|edit|watch} or /design/{ID}/{optional_token}
      const match = url.pathname.match(
        /^\/design\/([a-zA-Z0-9_-]{6,64})(?:\/([a-zA-Z0-9_-]{6,80}))?(?:\/(view|edit|watch))?\/?$/
      )
      if (!match) {
        return {
          error:
            'Could not find a Canva design link. Paste a URL like https://www.canva.com/design/ID/.../view or Canva’s embed code.',
        }
      }

      const [, designId, token, mode] = match
      const finalMode = mode === 'watch' ? 'watch' : 'view'
      const basePath = token ? `/design/${designId}/${token}/${finalMode}` : `/design/${designId}/${finalMode}`

      return {
        embedUrl: `https://www.canva.com${basePath}?embed`,
        pageUrl: `https://www.canva.com${basePath}`,
      }
    },
  },

  // 7. YOUTUBE (reuses existing extractYouTubeVideoId & youtube-nocookie.com handling)
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'video',
    hostnames: [
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'youtu.be',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
    ],
    cspFrameOrigins: ['https://www.youtube-nocookie.com'],
    embedHostnames: ['www.youtube-nocookie.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_MEDIA,
    allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
    helpText:
      'YouTube: paste any watch, youtu.be, Shorts, Live, or embed link. Automatically uses privacy-enhanced youtube-nocookie.com.',
    transform(url) {
      const yt = extractYouTubeVideoId(url.toString())
      if (!yt.videoId) {
        return { error: yt.error || 'Could not find a valid 11-character YouTube video ID.' }
      }

      const startQuery = yt.startSeconds && yt.startSeconds > 0 ? `?start=${yt.startSeconds}` : ''
      const watchStart = yt.startSeconds && yt.startSeconds > 0 ? `&t=${yt.startSeconds}s` : ''

      return {
        embedUrl: `https://www.youtube-nocookie.com/embed/${yt.videoId}${startQuery}`,
        pageUrl: `https://www.youtube.com/watch?v=${yt.videoId}${watchStart}`,
        youtubeVideoId: yt.videoId,
        youtubeStartSeconds: yt.startSeconds,
      }
    },
  },

  // 8. VIMEO
  {
    id: 'vimeo',
    name: 'Vimeo',
    category: 'video',
    hostnames: ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'],
    cspFrameOrigins: ['https://player.vimeo.com'],
    embedHostnames: ['player.vimeo.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'autoplay; fullscreen; picture-in-picture; clipboard-write',
    helpText:
      'Vimeo: make sure video privacy allows embedding, then paste the Vimeo video link or iframe embed snippet.',
    transform(url) {
      const host = url.hostname.toLowerCase()
      let videoId: string | null = null
      let privacyHash: string | null = null

      if (host === 'player.vimeo.com') {
        const m = url.pathname.match(/^\/video\/(\d{4,15})(?:\/|$)/)
        if (m) videoId = m[1]
        const h = url.searchParams.get('h')
        if (h && /^[a-zA-Z0-9]{6,32}$/.test(h)) privacyHash = h
      } else {
        // vimeo.com/{id}, vimeo.com/{id}/{hash}, vimeo.com/channels/{c}/{id}, vimeo.com/manage/videos/{id}
        const directMatch = url.pathname.match(/^\/(\d{4,15})(?:\/([a-zA-Z0-9]{6,32}))?(?:\/|$)/)
        const nestedMatch = url.pathname.match(/\/videos?\/(\d{4,15})(?:\/([a-zA-Z0-9]{6,32}))?(?:\/|$)/)
        const channelMatch = url.pathname.match(/^\/channels\/[^/]+\/(\d{4,15})(?:\/|$)/)
        const m = directMatch || nestedMatch || channelMatch
        if (m) {
          videoId = m[1]
          if (m[2]) privacyHash = m[2]
        }
        const h = url.searchParams.get('h')
        if (!privacyHash && h && /^[a-zA-Z0-9]{6,32}$/.test(h)) privacyHash = h
      }

      if (!videoId) {
        return {
          error: 'Could not find a Vimeo video ID. Paste a link like https://vimeo.com/123456789 or Vimeo’s embed code.',
        }
      }

      const query = privacyHash ? `?h=${encodeURIComponent(privacyHash)}&dnt=1` : '?dnt=1'
      return {
        embedUrl: `https://player.vimeo.com/video/${videoId}${query}`,
        pageUrl: privacyHash ? `https://vimeo.com/${videoId}/${privacyHash}` : `https://vimeo.com/${videoId}`,
      }
    },
  },

  // 9. LOOM
  {
    id: 'loom',
    name: 'Loom',
    category: 'video',
    hostnames: ['loom.com', 'www.loom.com'],
    cspFrameOrigins: ['https://www.loom.com', 'https://loom.com'],
    embedHostnames: ['www.loom.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_MEDIA,
    allow: 'autoplay; fullscreen; picture-in-picture',
    helpText: "Loom: set video access to 'Anyone with the link can view', then paste the share link or embed code.",
    transform(url) {
      const m = url.pathname.match(/^\/(?:share|embed)\/([a-zA-Z0-9]{16,64})(?:\/|$)/)
      if (!m) {
        return {
          error: 'Could not find a Loom video ID. Paste a link like https://www.loom.com/share/VIDEO_ID.',
        }
      }
      const id = m[1]
      const sid = url.searchParams.get('sid')
      const safeSid = sid && /^[a-zA-Z0-9-]{8,64}$/.test(sid) ? `?sid=${encodeURIComponent(sid)}` : ''
      return {
        embedUrl: `https://www.loom.com/embed/${id}${safeSid}`,
        pageUrl: `https://www.loom.com/share/${id}${safeSid}`,
      }
    },
  },

  // 10. SPOTIFY
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'audio',
    hostnames: ['open.spotify.com'],
    cspFrameOrigins: ['https://open.spotify.com'],
    embedHostnames: ['open.spotify.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 352,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
    helpText: 'Spotify: paste any track, album, playlist, episode, or podcast show link from open.spotify.com.',
    transform(url) {
      const m = url.pathname.match(
        /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]{10,40})(?:\/|$)/
      )
      if (!m) {
        return {
          error:
            'Could not find a Spotify track, playlist, album, episode, or show ID. Paste a link from open.spotify.com.',
        }
      }
      const [, kind, id] = m
      return {
        embedUrl: `https://open.spotify.com/embed/${kind}/${id}`,
        pageUrl: `https://open.spotify.com/${kind}/${id}`,
      }
    },
  },

  // 11. SOUNDCLOUD
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    category: 'audio',
    hostnames: ['w.soundcloud.com', 'soundcloud.com', 'www.soundcloud.com'],
    cspFrameOrigins: ['https://w.soundcloud.com'],
    embedHostnames: ['w.soundcloud.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 300,
    sandbox: BASE_SANDBOX_MEDIA,
    allow: 'autoplay',
    helpText:
      'SoundCloud: paste a SoundCloud track/playlist link, or click Share → Embed on SoundCloud and paste the iframe snippet.',
    transform(url) {
      const host = url.hostname.toLowerCase()
      let targetScUrl: string | null = null
      let pageUrl = 'https://soundcloud.com'

      if (host === 'w.soundcloud.com') {
        const inner = url.searchParams.get('url')
        if (!inner) {
          return { error: 'SoundCloud player URL is missing the track URL parameter.' }
        }
        try {
          const parsedInner = new URL(inner)
          const innerHost = parsedInner.hostname.toLowerCase()
          if (
            parsedInner.protocol !== 'https:' ||
            (innerHost !== 'api.soundcloud.com' &&
              innerHost !== 'soundcloud.com' &&
              innerHost !== 'www.soundcloud.com')
          ) {
            return { error: 'SoundCloud embed parameter must point to soundcloud.com or api.soundcloud.com.' }
          }
          targetScUrl = `${parsedInner.origin}${parsedInner.pathname}`
          if (innerHost === 'soundcloud.com' || innerHost === 'www.soundcloud.com') {
            pageUrl = targetScUrl
          }
        } catch {
          return { error: 'Invalid SoundCloud player URL parameter.' }
        }
      } else {
        const segments = url.pathname.split('/').filter(Boolean)
        if (segments.length < 2) {
          return {
            error: 'Paste a full SoundCloud track or playlist link (e.g. https://soundcloud.com/artist/track).',
          }
        }
        targetScUrl = `https://soundcloud.com/${segments.map(encodeURIComponent).join('/')}`
        pageUrl = targetScUrl
      }

      const params = new URLSearchParams({
        url: targetScUrl,
        color: '#c86a1d',
        auto_play: 'false',
        hide_related: 'true',
        show_comments: 'false',
        show_user: 'true',
        show_reposts: 'false',
        show_teaser: 'false',
      })

      return {
        embedUrl: `https://w.soundcloud.com/player/?${params.toString()}`,
        pageUrl,
      }
    },
  },

  // 12. PADLET
  {
    id: 'padlet',
    name: 'Padlet',
    category: 'interactive',
    hostnames: ['padlet.com', 'www.padlet.com'],
    cspFrameOrigins: ['https://padlet.com'],
    embedHostnames: ['padlet.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 600,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen; clipboard-write',
    helpText:
      'Padlet: set visitor privacy to Public or Secret, then paste the Padlet board link or the embed code from Share → Embed.',
    transform(url) {
      const embedMatch = url.pathname.match(/^\/embed\/([a-zA-Z0-9_-]{4,64})\/?$/)
      if (embedMatch) {
        const id = embedMatch[1]
        return {
          embedUrl: `https://padlet.com/embed/${id}`,
          pageUrl: `https://padlet.com/embed/${id}`,
        }
      }

      const boardMatch = url.pathname.match(/^\/([a-zA-Z0-9_.-]{1,80})\/([a-zA-Z0-9_.-]{2,120})\/?$/)
      if (boardMatch) {
        const [, user, board] = boardMatch
        return {
          embedUrl: `https://padlet.com/${encodeURIComponent(user)}/${encodeURIComponent(board)}`,
          pageUrl: `https://padlet.com/${encodeURIComponent(user)}/${encodeURIComponent(board)}`,
        }
      }

      return {
        error: 'Could not find a Padlet board link. Paste a link like https://padlet.com/embed/ID or https://padlet.com/user/board.',
      }
    },
  },

  // 13. GENIALLY
  {
    id: 'genially',
    name: 'Genially',
    category: 'interactive',
    hostnames: ['view.genially.com', 'view.genial.ly', 'app.genially.com', 'genial.ly'],
    cspFrameOrigins: ['https://view.genially.com', 'https://view.genial.ly'],
    embedHostnames: ['view.genially.com', 'view.genial.ly'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen; clipboard-write',
    helpText: 'Genially: publish your creation as Public on the web, then paste the view link or embed code.',
    transform(url) {
      const host = url.hostname.toLowerCase()
      const segments = url.pathname.split('/').filter(Boolean)

      let creationId: string | null = null
      if (host === 'app.genially.com' && segments[0] === 'editor' && segments[1] && SAFE_ID_RE.test(segments[1])) {
        creationId = segments[1]
      } else if (segments[0] && SAFE_ID_RE.test(segments[0])) {
        creationId = segments[0]
      }

      if (!creationId) {
        return {
          error: 'Could not find a Genially creation ID. Paste a link like https://view.genially.com/CREATION_ID.',
        }
      }

      const targetHost = host === 'view.genial.ly' ? 'view.genial.ly' : 'view.genially.com'
      const slug = segments[1] && /^[a-zA-Z0-9_-]{1,120}$/.test(segments[1]) ? `/${segments[1]}` : ''
      const normalized = `https://${targetHost}/${creationId}${slug}`

      return {
        embedUrl: normalized,
        pageUrl: normalized,
      }
    },
  },

  // 14. FIGMA
  {
    id: 'figma',
    name: 'Figma',
    category: 'design',
    hostnames: ['figma.com', 'www.figma.com', 'embed.figma.com'],
    cspFrameOrigins: ['https://www.figma.com', 'https://embed.figma.com'],
    embedHostnames: ['www.figma.com', 'embed.figma.com'],
    defaultAspectRatio: '16:9',
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen; clipboard-write',
    helpText: "Figma: set file access to 'Anyone with the link can view', then paste the design, prototype, or board link.",
    transform(url) {
      const host = url.hostname.toLowerCase()
      const allowedKinds = '(?:file|design|proto|board|slides|deck)'

      // 1. Existing https://www.figma.com/embed?embed_host=...&url=...
      if ((host === 'www.figma.com' || host === 'figma.com') && url.pathname === '/embed') {
        const inner = url.searchParams.get('url')
        if (!inner) {
          return { error: 'Figma embed URL is missing its target url parameter.' }
        }
        try {
          const parsedInner = new URL(inner)
          const innerHost = parsedInner.hostname.toLowerCase()
          if (
            parsedInner.protocol !== 'https:' ||
            (innerHost !== 'www.figma.com' && innerHost !== 'figma.com') ||
            !new RegExp(`^\\/${allowedKinds}\\/[a-zA-Z0-9_-]{6,80}`).test(parsedInner.pathname)
          ) {
            return { error: 'Figma embed inner URL must be a valid https://www.figma.com file, design, proto, or board URL.' }
          }
          const cleanInner = `https://www.figma.com${parsedInner.pathname}`
          return {
            embedUrl: `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(cleanInner)}`,
            pageUrl: cleanInner,
          }
        } catch {
          return { error: 'Invalid Figma embed target URL.' }
        }
      }

      // 2. Newer https://embed.figma.com/(design|proto|board|slides|deck)/...
      if (host === 'embed.figma.com') {
        if (!new RegExp(`^\\/${allowedKinds}\\/[a-zA-Z0-9_-]{6,80}`).test(url.pathname)) {
          return { error: 'Invalid embed.figma.com URL path.' }
        }
        const cleanPath = url.pathname
        return {
          embedUrl: `https://embed.figma.com${cleanPath}?embed-host=share`,
          pageUrl: `https://www.figma.com${cleanPath}`,
        }
      }

      // 3. Normal https://www.figma.com/(file|design|proto|board|slides|deck)/{ID}/...
      if (!new RegExp(`^\\/${allowedKinds}\\/[a-zA-Z0-9_-]{6,80}`).test(url.pathname)) {
        return {
          error: 'Could not recognize that Figma link. Paste a file, design, prototype, slides, or FigJam board URL.',
        }
      }

      const cleanPage = `https://www.figma.com${url.pathname}`
      return {
        embedUrl: `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(cleanPage)}`,
        pageUrl: cleanPage,
      }
    },
  },

  // 15. TYPEFORM
  {
    id: 'typeform',
    name: 'Typeform',
    category: 'form',
    hostnames: ['form.typeform.com', '*.typeform.com'],
    cspFrameOrigins: ['https://*.typeform.com'],
    embedHostnames: ['form.typeform.com', '*.typeform.com'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 550,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen; clipboard-write',
    helpText: 'Typeform: publish your form and paste the form.typeform.com/to/... link or embed snippet.',
    transform(url) {
      const host = url.hostname.toLowerCase()
      const m = url.pathname.match(/^\/to\/([a-zA-Z0-9_-]{4,40})\/?$/)
      if (!m) {
        return {
          error: 'Could not find a Typeform ID. Paste a link like https://form.typeform.com/to/FORM_ID.',
        }
      }
      const formId = m[1]
      return {
        embedUrl: `https://${host}/to/${formId}?typeform-embed=embed-widget`,
        pageUrl: `https://${host}/to/${formId}`,
      }
    },
  },

  // 16. MICROSOFT FORMS
  {
    id: 'microsoft_forms',
    name: 'Microsoft Forms',
    category: 'form',
    hostnames: ['forms.office.com', 'forms.cloud.microsoft'],
    cspFrameOrigins: ['https://forms.office.com', 'https://forms.cloud.microsoft'],
    embedHostnames: ['forms.office.com', 'forms.cloud.microsoft'],
    defaultAspectRatio: 'tall',
    defaultHeightPx: 640,
    sandbox: BASE_SANDBOX_INTERACTIVE,
    allow: 'fullscreen',
    helpText:
      "Microsoft Forms: choose 'Anyone can respond' under Collect responses, then paste the form link or embed snippet.",
    transform(url) {
      const host = url.hostname.toLowerCase()

      // Short link: /r/{ID}
      const shortMatch = url.pathname.match(/^\/r\/([a-zA-Z0-9_-]{6,64})\/?$/)
      if (shortMatch) {
        const id = shortMatch[1]
        return {
          embedUrl: `https://${host}/r/${id}?embed=true`,
          pageUrl: `https://${host}/r/${id}`,
        }
      }

      // Standard ResponsePage.aspx?id=...
      if (/^\/pages\/responsepage\.aspx$/i.test(url.pathname)) {
        const formId = url.searchParams.get('id')
        if (!formId || !/^[a-zA-Z0-9_-]{10,200}$/.test(formId)) {
          return {
            error: 'Microsoft Forms link is missing a valid form ID parameter.',
          }
        }
        const embedParams = new URLSearchParams({ id: formId, embed: 'true' })
        const pageParams = new URLSearchParams({ id: formId })
        return {
          embedUrl: `https://${host}/Pages/ResponsePage.aspx?${embedParams.toString()}`,
          pageUrl: `https://${host}/Pages/ResponsePage.aspx?${pageParams.toString()}`,
        }
      }

      return {
        error:
          'Could not recognize that Microsoft Forms URL. Paste a link like https://forms.office.com/r/... or https://forms.office.com/Pages/ResponsePage.aspx?id=....',
      }
    },
  },
] as const

const PROVIDER_BY_ID = new Map<EmbedProviderId, EmbedProviderConfig>(
  EMBED_PROVIDERS.map((p) => [p.id, p])
)

export function getEmbedProvider(id: string | null | undefined): EmbedProviderConfig | null {
  if (!id) return null
  return PROVIDER_BY_ID.get(id as EmbedProviderId) ?? null
}

/** Human-readable list of supported platforms for error messages & UI hints. */
export function getSupportedPlatformNames(): string {
  return EMBED_PROVIDERS.map((p) => p.name).join(', ')
}

/** Unique list of CSP frame-src origins derived directly from the single allowlist config. */
export function getEmbedCspFrameSources(): string[] {
  const origins = new Set<string>()
  for (const provider of EMBED_PROVIDERS) {
    for (const origin of provider.cspFrameOrigins) {
      origins.add(origin)
    }
  }
  return Array.from(origins)
}

// ─────────────────────────────────────────────────────────────
// SNIPPET EXTRACTION & INPUT VALIDATION
// ─────────────────────────────────────────────────────────────

export interface ExtractedInputUrl {
  url: string | null
  wasHtmlSnippet: boolean
  strippedSuspiciousMarkup: boolean
  error?: string
}

/**
 * Safely extracts a candidate URL from either a plain URL or a pasted embed snippet.
 * - Strips <script> and <style> blocks BEFORE scanning for <iframe src="...">.
 * - Discards all tags, attributes, and event handlers (onload, onerror, onclick, etc.).
 * - Never returns raw HTML.
 */
export function extractUrlFromEmbedInput(rawInput: string): ExtractedInputUrl {
  if (!rawInput || typeof rawInput !== 'string') {
    return {
      url: null,
      wasHtmlSnippet: false,
      strippedSuspiciousMarkup: false,
      error: 'Please paste a supported https:// link or embed snippet.',
    }
  }

  const trimmed = rawInput.trim()
  if (!trimmed) {
    return {
      url: null,
      wasHtmlSnippet: false,
      strippedSuspiciousMarkup: false,
      error: 'Please paste a supported https:// link or embed snippet.',
    }
  }

  const looksLikeHtml = /<[a-z!/]/i.test(trimmed)
  if (!looksLikeHtml) {
    return {
      url: trimmed,
      wasHtmlSnippet: false,
      strippedSuspiciousMarkup: false,
    }
  }

  const hasSuspiciousMarkup =
    /<\s*(?:script|style|object|embed|svg|math|form)\b/i.test(trimmed) ||
    /\bon[a-z]+\s*=/i.test(trimmed)

  // 1. Completely remove <script>...</script> and <style>...</style> blocks so
  //    anything inside script strings cannot masquerade as an <iframe>.
  const withoutScripts = trimmed
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, ' ')
    .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, ' ')

  // 2. Extract ONLY the `src` attribute from the first <iframe ...> tag.
  const iframeMatch = withoutScripts.match(/<\s*iframe\b([^>]*)>/i)
  if (!iframeMatch) {
    return {
      url: null,
      wasHtmlSnippet: true,
      strippedSuspiciousMarkup: hasSuspiciousMarkup,
      error:
        'Arbitrary HTML cannot be embedded. Paste either a direct https:// link or a provider’s <iframe> embed snippet.',
    }
  }

  const attrs = iframeMatch[1] || ''
  const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i)
  const rawSrc = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').trim()

  if (!rawSrc) {
    return {
      url: null,
      wasHtmlSnippet: true,
      strippedSuspiciousMarkup: hasSuspiciousMarkup,
      error: 'Could not find a src URL inside the pasted <iframe> snippet.',
    }
  }

  // Decode ONLY standard `&amp;` entity commonly present in iframe query strings
  const decodedSrc = rawSrc.replace(/&amp;/gi, '&')

  return {
    url: decodedSrc,
    wasHtmlSnippet: true,
    strippedSuspiciousMarkup: hasSuspiciousMarkup,
  }
}

export interface ParsedEmbedSuccess {
  valid: true
  provider: EmbedProviderConfig
  embedUrl: string
  pageUrl: string
  wasHtmlSnippet: boolean
  strippedSuspiciousMarkup: boolean
  youtubeVideoId?: string
  youtubeStartSeconds?: number | null
}

export interface ParsedEmbedFailure {
  valid: false
  error: string
}

export type ParsedEmbedResult = ParsedEmbedSuccess | ParsedEmbedFailure

/**
 * Full validation & normalization pipeline (runs both in Admin Editor and Server Actions).
 */
export function parseAndValidateEmbedInput(rawInput: string): ParsedEmbedResult {
  const extracted = extractUrlFromEmbedInput(rawInput)
  if (!extracted.url) {
    return {
      valid: false,
      error: extracted.error || 'Please enter a valid https:// link or embed snippet.',
    }
  }

  const candidate = extracted.url.trim()
  const lower = candidate.toLowerCase()

  // Reject dangerous or non-https schemes explicitly
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('about:')
  ) {
    return {
      valid: false,
      error: 'Unsafe link scheme blocked. Only secure https:// URLs from supported platforms are allowed.',
    }
  }

  if (lower.startsWith('http://')) {
    return {
      valid: false,
      error: 'Only secure https:// URLs are allowed for embeds (http:// is not permitted).',
    }
  }

  if (!lower.startsWith('https://')) {
    return {
      valid: false,
      error: 'Please enter a full https:// URL (or paste an embed snippet with an https:// iframe src).',
    }
  }

  let parsedUrl: URL
  try {
    parsedUrl = new URL(candidate)
  } catch {
    return {
      valid: false,
      error: 'That link is not a valid https:// URL.',
    }
  }

  if (parsedUrl.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only secure https:// URLs are allowed for embeds.',
    }
  }

  // Reject credentials in URL (https://user:pass@host)
  if (parsedUrl.username || parsedUrl.password) {
    return {
      valid: false,
      error: 'URLs containing embedded credentials are not allowed.',
    }
  }

  const hostname = parsedUrl.hostname.toLowerCase()

  // Special friendly message for forms.gle short links
  if (hostname === 'forms.gle') {
    return {
      valid: false,
      error:
        'Short forms.gle links cannot be embedded directly. Open the link in your browser and paste the full https://docs.google.com/forms/... URL.',
    }
  }

  // Find matching provider from the allowlist
  const matchedProvider = EMBED_PROVIDERS.find((provider) => {
    const hostOk = provider.hostnames.some((pat) => matchesHostnamePattern(hostname, pat))
    if (!hostOk) return false
    if (provider.matchUrl) return provider.matchUrl(parsedUrl)
    return true
  })

  if (!matchedProvider) {
    return {
      valid: false,
      error: `The host "${hostname}" is not on the supported embed allowlist. Supported platforms: ${getSupportedPlatformNames()}.`,
    }
  }

  const transformed = matchedProvider.transform(parsedUrl)
  if ('error' in transformed) {
    return { valid: false, error: transformed.error }
  }

  // Defense-in-depth: verify the transformed embedUrl itself is https: and matches embedHostnames
  if (!isSafeStoredEmbedUrl(matchedProvider.id, transformed.embedUrl)) {
    return {
      valid: false,
      error: `Generated embed URL failed security verification for ${matchedProvider.name}.`,
    }
  }

  return {
    valid: true,
    provider: matchedProvider,
    embedUrl: transformed.embedUrl,
    pageUrl: transformed.pageUrl,
    wasHtmlSnippet: extracted.wasHtmlSnippet,
    strippedSuspiciousMarkup: extracted.strippedSuspiciousMarkup,
    youtubeVideoId: transformed.youtubeVideoId,
    youtubeStartSeconds: transformed.youtubeStartSeconds,
  }
}

/**
 * Render-time & server-save verification: confirms that a stored embed_url
 * is strictly https:// and hosted on an allowlisted embed hostname for the given provider.
 */
export function isSafeStoredEmbedUrl(providerId: string | null | undefined, embedUrl: string | null | undefined): boolean {
  if (!providerId || !embedUrl || typeof embedUrl !== 'string') return false
  const provider = getEmbedProvider(providerId)
  if (!provider) return false

  try {
    const parsed = new URL(embedUrl)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    const host = parsed.hostname.toLowerCase()
    return provider.embedHostnames.some((pat) => matchesHostnamePattern(host, pat))
  } catch {
    return false
  }
}

/**
 * Validates that a page URL ("Open in new tab" fallback) is strictly https://.
 */
export function isSafeHttpsUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export interface ValidatedEmbedBlockPayload {
  provider: EmbedProviderId | null
  embed_url: string
  page_url: string
  title: string | null
  aspect_ratio: EmbedAspectRatio
  height_px: number | null
  caption: string | null
  sharing_checked?: boolean
  youtube_video_id?: string | null
  youtube_start_seconds?: number | null
}

/**
 * Server-side sanitizer and validator for `type: 'embed'` course_blocks.content.
 * Strips all unknown fields and raw HTML, re-validates URLs against the allowlist,
 * and returns a specific readable error if invalid.
 */
export function validateAndNormalizeEmbedContent(
  rawContent: Record<string, unknown> | null | undefined
): { valid: true; content: ValidatedEmbedBlockPayload } | { valid: false; error: string } {
  const c = rawContent || {}
  const rawTitle = typeof c.title === 'string' ? c.title.trim().slice(0, 200) : ''
  const rawCaption = typeof c.caption === 'string' ? c.caption.trim().slice(0, 500) : ''
  const sharingChecked = Boolean(c.sharing_checked)

  const candidateUrl =
    typeof c.embed_url === 'string' && c.embed_url.trim()
      ? c.embed_url.trim()
      : typeof c.page_url === 'string' && c.page_url.trim()
      ? c.page_url.trim()
      : ''

  // Allow saving an unconfigured empty draft embed block (e.g., right after clicking "+ Embed")
  if (!candidateUrl) {
    const aspect: EmbedAspectRatio = isValidAspectRatio(c.aspect_ratio) ? c.aspect_ratio : '16:9'
    return {
      valid: true,
      content: {
        provider: null,
        embed_url: '',
        page_url: '',
        title: rawTitle || null,
        aspect_ratio: aspect,
        height_px: aspect === 'tall' ? clampEmbedHeight(c.height_px, DEFAULT_TALL_HEIGHT_PX) : null,
        caption: rawCaption || null,
        sharing_checked: sharingChecked,
      },
    }
  }

  // Re-run full allowlist validation & transform on the server!
  const parsed = parseAndValidateEmbedInput(candidateUrl)
  if (!parsed.valid) {
    return { valid: false, error: parsed.error }
  }

  // Preserve safe page_url if provided and valid https:// on same provider hostnames, else use transformed pageUrl
  let finalPageUrl = parsed.pageUrl
  if (typeof c.page_url === 'string' && c.page_url.trim()) {
    const pageCheck = parseAndValidateEmbedInput(c.page_url.trim())
    if (pageCheck.valid && pageCheck.provider.id === parsed.provider.id) {
      finalPageUrl = pageCheck.pageUrl
    }
  }

  const aspect: EmbedAspectRatio = isValidAspectRatio(c.aspect_ratio)
    ? c.aspect_ratio
    : parsed.provider.defaultAspectRatio

  const heightPx =
    aspect === 'tall'
      ? clampEmbedHeight(c.height_px, parsed.provider.defaultHeightPx ?? DEFAULT_TALL_HEIGHT_PX)
      : null

  const normalized: ValidatedEmbedBlockPayload = {
    provider: parsed.provider.id,
    embed_url: parsed.embedUrl,
    page_url: finalPageUrl,
    title: rawTitle || null,
    aspect_ratio: aspect,
    height_px: heightPx,
    caption: rawCaption || null,
    sharing_checked: sharingChecked,
  }

  if (parsed.provider.id === 'youtube' && parsed.youtubeVideoId) {
    normalized.youtube_video_id = parsed.youtubeVideoId
    normalized.youtube_start_seconds = parsed.youtubeStartSeconds ?? null
  }

  return { valid: true, content: normalized }
}
