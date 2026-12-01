'use client'

import React from 'react'
import {
  ExternalLink,
  CheckCircle2,
  Play,
  AlertCircle,
  FileCheck2,
  Globe,
  HardDrive,
  FileText,
  Presentation,
  Table2,
  ClipboardList,
  Palette,
  Video,
  Film,
  Music2,
  AudioLines,
  LayoutGrid,
  Sparkles,
  PenTool,
  ListChecks,
  FileSpreadsheet,
  Loader2,
  Copy,
  Check,
  Code2,
} from 'lucide-react'
import { sanitizeHtml } from '@/lib/sanitize'
import {
  getEmbedProvider,
  isSafeStoredEmbedUrl,
  isSafeHttpsUrl,
  clampEmbedHeight,
  DEFAULT_TALL_HEIGHT_PX,
  type EmbedProviderId,
} from '@/lib/embed-providers'
import type {
  CourseBlock,
  RichTextBlockContent,
  ImageTextBlockContent,
  ImageBlockContent,
  VideoBlockContent,
  LinkBlockContent,
  EmbedBlockContent,
  CodeBlockContent,
} from '@/lib/types'

interface LessonBlockRendererProps {
  blocks: CourseBlock[]
  /**
   * Set true when rendered in the member view,
   * enabling interactive "I've done this" confirmations for required links & embeds.
   */
  isMemberView?: boolean
  confirmedBlockIds?: Set<string>
  onConfirmBlock?: (blockId: string) => Promise<void>
  isConfirmingBlockId?: string | null
  /**
   * When true (used ONLY for the single-block inline live preview inside the admin editor),
   * renders the embed iframe immediately instead of waiting for a tap.
   * Defaults to false so member lessons never auto-load multiple third-party iframes at once.
   */
  autoLoadEmbeds?: boolean
}

export function EmbedProviderIcon({
  providerId,
  className = 'w-4 h-4',
}: {
  providerId: EmbedProviderId | string | null | undefined
  className?: string
}) {
  switch (providerId) {
    case 'google_drive':
      return <HardDrive className={`${className} text-amber-600 dark:text-amber-400`} />
    case 'google_docs':
      return <FileText className={`${className} text-blue-600 dark:text-blue-400`} />
    case 'google_slides':
      return <Presentation className={`${className} text-amber-600 dark:text-amber-400`} />
    case 'google_sheets':
      return <Table2 className={`${className} text-emerald-600 dark:text-emerald-400`} />
    case 'google_forms':
      return <ClipboardList className={`${className} text-purple-600 dark:text-purple-400`} />
    case 'canva':
      return <Palette className={`${className} text-cyan-600 dark:text-cyan-400`} />
    case 'youtube':
      return <Play className={`${className} text-red-600 dark:text-red-500`} />
    case 'vimeo':
      return <Video className={`${className} text-sky-600 dark:text-sky-400`} />
    case 'loom':
      return <Film className={`${className} text-indigo-600 dark:text-indigo-400`} />
    case 'spotify':
      return <Music2 className={`${className} text-emerald-600 dark:text-emerald-400`} />
    case 'soundcloud':
      return <AudioLines className={`${className} text-orange-600 dark:text-orange-400`} />
    case 'padlet':
      return <LayoutGrid className={`${className} text-pink-600 dark:text-pink-400`} />
    case 'genially':
      return <Sparkles className={`${className} text-violet-600 dark:text-violet-400`} />
    case 'figma':
      return <PenTool className={`${className} text-fuchsia-600 dark:text-fuchsia-400`} />
    case 'typeform':
      return <ListChecks className={`${className} text-stone-700 dark:text-stone-300`} />
    case 'microsoft_forms':
      return <FileSpreadsheet className={`${className} text-teal-600 dark:text-teal-400`} />
    default:
      return <Globe className={`${className} text-stone-600 dark:text-stone-400`} />
  }
}

export function LessonBlockRenderer({
  blocks,
  isMemberView = false,
  confirmedBlockIds = new Set(),
  onConfirmBlock,
  isConfirmingBlockId,
  autoLoadEmbeds = false,
}: LessonBlockRendererProps) {
  if (!blocks || blocks.length === 0) {
    return (
      <div className="py-12 text-center text-stone-500 dark:text-stone-400">
        <p className="text-sm italic">This lesson has no content blocks yet.</p>
      </div>
    )
  }

  // Ensure blocks are displayed in sequential position order
  const sortedBlocks = [...blocks].sort((a, b) => a.position - b.position)

  return (
    <div className="space-y-8 max-w-3xl mx-auto min-w-0 w-full">
      {sortedBlocks.map((block) => {
        switch (block.type) {
          case 'rich_text':
            return <RichTextBlock key={block.id} content={block.content as RichTextBlockContent} />

          case 'image_text':
            return <ImageTextBlock key={block.id} content={block.content as ImageTextBlockContent} />

          case 'image':
            return <ImageBlock key={block.id} content={block.content as ImageBlockContent} />

          case 'video':
            return <VideoBlock key={block.id} content={block.content as VideoBlockContent} />

          case 'link':
            return (
              <LinkButtonBlock
                key={block.id}
                blockId={block.id}
                content={block.content as LinkBlockContent}
                required={block.required}
                isMemberView={isMemberView}
                isConfirmed={confirmedBlockIds.has(block.id)}
                onConfirm={onConfirmBlock}
                isConfirming={isConfirmingBlockId === block.id}
              />
            )

          case 'embed':
            return (
              <EmbedBlock
                key={block.id}
                blockId={block.id}
                content={block.content as EmbedBlockContent}
                required={block.required}
                isMemberView={isMemberView}
                isConfirmed={confirmedBlockIds.has(block.id)}
                onConfirm={onConfirmBlock}
                isConfirming={isConfirmingBlockId === block.id}
                autoLoad={autoLoadEmbeds}
              />
            )

          case 'code':
            return <CodeBlock key={block.id} content={block.content as CodeBlockContent} />

          default:
            return null
        }
      })}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 1. RICH TEXT BLOCK
// ─────────────────────────────────────────────────────────────

function RichTextBlock({ content }: { content: RichTextBlockContent }) {
  if (!content || !content.html) return null

  const cleanHtml = sanitizeHtml(content.html)
  if (!cleanHtml.trim()) return null

  return (
    <div
      className="course-prose text-stone-800 dark:text-stone-200 leading-relaxed text-base font-sans min-w-0 break-words"
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  )
}

// ─────────────────────────────────────────────────────────────
// 2. IMAGE + TEXT BLOCK
// ─────────────────────────────────────────────────────────────

function ImageTextBlock({ content }: { content: ImageTextBlockContent }) {
  if (!content) return null

  const position = content.image_position || 'left'
  const cleanHtml = content.html ? sanitizeHtml(content.html) : ''

  // Position layouts:
  // - 'left': Image on left, text on right (desktop). On mobile, stacks top.
  // - 'right': Image on right, text on left (desktop). On mobile, stacks top.
  // - 'top': Image always on top.
  let containerClasses = 'flex flex-col gap-6 items-start'
  if (position === 'left') {
    containerClasses = 'flex flex-col sm:flex-row gap-6 items-start'
  } else if (position === 'right') {
    containerClasses = 'flex flex-col sm:flex-row-reverse gap-6 items-start'
  }

  const imageWidthClasses = position === 'top' ? 'w-full' : 'w-full sm:w-1/2 sm:shrink-0'

  return (
    <div className={containerClasses}>
      {content.image_url && (
        <figure className={imageWidthClasses}>
          <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-900 shadow-2xs">
            <img
              src={content.image_url}
              alt={content.alt_text || 'Course lesson illustration'}
              className="w-full h-auto object-cover max-h-[500px]"
              loading="lazy"
            />
          </div>
          {content.caption && (
            <figcaption className="mt-2 text-xs text-stone-500 dark:text-stone-400 italic text-center px-1">
              {content.caption}
            </figcaption>
          )}
        </figure>
      )}

      {cleanHtml && (
        <div
          className="course-prose flex-1 text-stone-800 dark:text-stone-200 leading-relaxed text-base font-sans min-w-0"
          dangerouslySetInnerHTML={{ __html: cleanHtml }}
        />
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 3. FULL-WIDTH IMAGE BLOCK
// ─────────────────────────────────────────────────────────────

function ImageBlock({ content }: { content: ImageBlockContent }) {
  if (!content || !content.image_url) return null

  return (
    <figure className="w-full my-4">
      <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-900 shadow-xs">
        <img
          src={content.image_url}
          alt={content.alt_text || 'Course lesson illustration'}
          className="w-full h-auto object-cover max-h-[700px]"
          loading="lazy"
        />
      </div>
      {content.caption && (
        <figcaption className="mt-2 text-xs text-stone-500 dark:text-stone-400 italic text-center">
          {content.caption}
        </figcaption>
      )}
    </figure>
  )
}

// ─────────────────────────────────────────────────────────────
// 4. VIDEO BLOCK (YouTube Privacy-Enhanced Embed)
// ─────────────────────────────────────────────────────────────

function VideoBlock({ content }: { content: VideoBlockContent }) {
  const [isPlaying, setIsPlaying] = React.useState(false)

  if (!content || !content.video_id) return null

  // Ensure video_id is strictly alphanumeric (11 characters) to prevent attribute injection
  const safeVideoId = content.video_id.replace(/[^a-zA-Z0-9_-]/g, '')
  if (safeVideoId.length !== 11) return null

  const startParam = content.start_seconds && content.start_seconds > 0 ? `&start=${content.start_seconds}` : ''
  const embedUrl = `https://www.youtube-nocookie.com/embed/${safeVideoId}?autoplay=1${startParam}`
  const directWatchUrl = `https://www.youtube.com/watch?v=${safeVideoId}`
  const thumbnailUrl = `https://i.ytimg.com/vi/${safeVideoId}/hqdefault.jpg`

  return (
    <div className="w-full my-4 space-y-2">
      {content.title && (
        <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 flex items-center gap-1.5">
          <Play className="w-4 h-4 text-red-600 dark:text-red-500 fill-current" />
          {content.title}
        </h4>
      )}

      {/* 16:9 Responsive aspect ratio with Click-to-Play Facade */}
      <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black shadow-md border border-stone-200 dark:border-stone-800">
        {isPlaying ? (
          <iframe
            src={embedUrl}
            title={content.title || 'YouTube video'}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="absolute inset-0 w-full h-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsPlaying(true)}
            aria-label={`Play video: ${content.title || 'YouTube video'}`}
            className="group absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer overflow-hidden focus:outline-hidden"
          >
            {/* Poster Thumbnail */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbnailUrl}
              alt={content.title || 'Video thumbnail'}
              loading="lazy"
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            {/* Dark gradient overlay */}
            <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 transition-colors" />
            {/* Play Button Icon */}
            <div className="relative z-10 w-14 h-14 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg transition-transform duration-200 group-hover:scale-110">
              <Play className="w-6 h-6 fill-current translate-x-0.5" />
            </div>
          </button>
        )}
      </div>

      {/* Fallback Watch on YouTube link */}
      <div className="flex justify-end pt-1">
        <a
          href={directWatchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 transition-colors"
        >
          <span>Watch on YouTube</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 5. LINK BUTTON BLOCK
// ─────────────────────────────────────────────────────────────

interface LinkButtonBlockProps {
  blockId: string
  content: LinkBlockContent
  required: boolean
  isMemberView: boolean
  isConfirmed: boolean
  onConfirm?: (blockId: string) => Promise<void>
  isConfirming?: boolean
}

function LinkButtonBlock({
  blockId,
  content,
  required,
  isMemberView,
  isConfirmed,
  onConfirm,
  isConfirming = false,
}: LinkButtonBlockProps) {
  const [hasTappedLink, setHasTappedLink] = React.useState(false)

  if (!content || !content.url) return null

  // Ensure URL is strictly http:// or https:// (auto-prepend https:// if scheme was omitted)
  let safeUrl: string | null = null
  const rawUrl = (content.url || '').trim()
  if (rawUrl) {
    const withScheme = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`
    try {
      const parsed = new URL(withScheme)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeUrl = parsed.toString()
      }
    } catch {
      safeUrl = null
    }
  }

  if (!safeUrl) return null

  return (
    <div className="my-6 p-5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 shadow-2xs space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          {required && (
            <div className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-3 h-3" />
              <span>Required before completing this lesson</span>
            </div>
          )}
          {content.description && (
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {content.description}
            </p>
          )}
        </div>

        {/* External Link Button */}
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setHasTappedLink(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-900 font-medium text-sm transition shadow-2xs shrink-0 cursor-pointer"
        >
          <span>{content.label || 'Open Resource'}</span>
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      {/* Required Confirmation Check for Members */}
      {required && (
        <div className="pt-3 border-t border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {isMemberView ? (
            isConfirmed ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 fill-emerald-100 dark:fill-emerald-950" />
                <span>You&apos;ve confirmed completion of this step.</span>
              </div>
            ) : hasTappedLink ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full animate-in fade-in">
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  Did you finish the test or task at the link?
                </span>
                <button
                  type="button"
                  disabled={isConfirming}
                  onClick={() => onConfirm && onConfirm(blockId)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 transition cursor-pointer disabled:opacity-50"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>{isConfirming ? 'Saving confirmation...' : "I've done this"}</span>
                </button>
              </div>
            ) : (
              <div className="text-xs text-amber-700 dark:text-amber-400 italic">
                Tap the link button above to open the test or resource.
              </div>
            )
          ) : (
            <div className="text-xs text-stone-500 dark:text-stone-400 italic">
              Member confirmation required: Members must open the link and tap &quot;I&apos;ve done this&quot; to finish the lesson.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 6. SAFE EMBED BLOCK (Allowlist-verified iframe, lazy tap-to-load)
// ─────────────────────────────────────────────────────────────

interface EmbedBlockProps {
  blockId: string
  content: EmbedBlockContent
  required: boolean
  isMemberView: boolean
  isConfirmed: boolean
  onConfirm?: (blockId: string) => Promise<void>
  isConfirming?: boolean
  autoLoad?: boolean
}

function EmbedBlock({
  blockId,
  content,
  required,
  isMemberView,
  isConfirmed,
  onConfirm,
  isConfirming = false,
  autoLoad = false,
}: EmbedBlockProps) {
  const [isLoaded, setIsLoaded] = React.useState(autoLoad)
  const [hasInteracted, setHasInteracted] = React.useState(false)
  const [frameReady, setFrameReady] = React.useState(false)
  const [frameError, setFrameError] = React.useState(false)
  const [timedOut, setTimedOut] = React.useState(false)

  // Reset frame states whenever embed_url changes (e.g., inside the live admin preview)
  React.useEffect(() => {
    setIsLoaded(autoLoad)
    setFrameReady(false)
    setFrameError(false)
    setTimedOut(false)
  }, [content?.embed_url, autoLoad])

  // Show a helpful fallback notice if the iframe hasn't finished loading within 6 seconds
  React.useEffect(() => {
    if (!isLoaded || frameReady || frameError) return
    const timer = window.setTimeout(() => {
      setTimedOut(true)
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [isLoaded, frameReady, frameError])

  if (!content || !content.provider || !content.embed_url) return null

  const provider = getEmbedProvider(content.provider)
  if (!provider) return null

  // Defense-in-depth render-time verification: NEVER render non-https or non-allowlisted URLs
  if (!isSafeStoredEmbedUrl(provider.id, content.embed_url)) {
    return null
  }

  const safePageUrl = isSafeHttpsUrl(content.page_url) ? content.page_url : content.embed_url
  const accessibleTitle = (content.title && content.title.trim()) || `${provider.name} embed`
  const aspectRatio = content.aspect_ratio || provider.defaultAspectRatio || '16:9'
  const tallHeightPx = clampEmbedHeight(content.height_px, provider.defaultHeightPx ?? DEFAULT_TALL_HEIGHT_PX)

  // Aspect ratio sizing
  let frameContainerClass = 'relative w-full max-w-full overflow-hidden'
  let frameContainerStyle: React.CSSProperties | undefined

  if (aspectRatio === 'tall') {
    frameContainerStyle = { height: `${tallHeightPx}px` }
  } else if (aspectRatio === '4:3') {
    frameContainerClass += ' aspect-[4/3]'
  } else if (aspectRatio === '1:1') {
    frameContainerClass += ' aspect-square'
  } else {
    frameContainerClass += ' aspect-video'
  }

  // Optional YouTube poster thumbnail when provider === 'youtube'
  const safeYoutubeId =
    provider.id === 'youtube' &&
    typeof content.youtube_video_id === 'string' &&
    /^[a-zA-Z0-9_-]{11}$/.test(content.youtube_video_id)
      ? content.youtube_video_id
      : null

  const showTroubleFallback = frameError || (isLoaded && !frameReady && timedOut)

  return (
    <div className="my-6 w-full max-w-full min-w-0 space-y-2.5">
      {/* Header: Title + Required badge */}
      {(content.title || required) && (
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          {content.title ? (
            <h4 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2 min-w-0 break-words">
              <EmbedProviderIcon providerId={provider.id} className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words">{content.title}</span>
            </h4>
          ) : (
            <div />
          )}

          {required && (
            <div className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 shrink-0">
              <AlertCircle className="w-3 h-3" />
              <span>Required before completing this lesson</span>
            </div>
          )}
        </div>
      )}

      {/* Main Embed Card (Sanctuary Stone tokens, responsive, never overflows) */}
      <div className="w-full max-w-full min-w-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xs">
        <div className={frameContainerClass} style={frameContainerStyle}>
          {isLoaded ? (
            <>
              <iframe
                src={content.embed_url}
                title={accessibleTitle}
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox={provider.sandbox}
                allow={provider.allow}
                allowFullScreen={provider.allow.includes('fullscreen')}
                onLoad={() => {
                  setFrameReady(true)
                  setFrameError(false)
                }}
                onError={() => {
                  setFrameError(true)
                  setFrameReady(true)
                }}
                className="absolute inset-0 w-full h-full border-0 block bg-white dark:bg-stone-950"
              />

              {/* Subtle loading overlay until iframe finishes loading */}
              {!frameReady && !showTroubleFallback && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--bg-surface)]/95 text-[var(--text-muted)] pointer-events-none">
                  <Loader2 className="w-5 h-5 animate-spin text-[var(--flame-accent)]" />
                  <span className="text-xs font-medium">Loading {provider.name}…</span>
                </div>
              )}

              {/* Friendly error / timeout fallback instead of a broken box */}
              {showTroubleFallback && (
                <div className="absolute inset-x-3 bottom-3 z-10 p-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 backdrop-blur-xs shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-[var(--flame-accent)] shrink-0 mt-0.5" />
                    <p className="text-xs text-[var(--text-ink)] leading-snug">
                      <span className="font-semibold">Having trouble?</span> Some files or networks block embedded frames. Open it in a new tab instead.
                    </p>
                  </div>
                  <a
                    href={safePageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setHasInteracted(true)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg bg-[var(--text-ink)] text-[var(--bg-surface)] text-xs font-semibold hover:opacity-90 transition shrink-0"
                  >
                    <span>Open in new tab</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </>
          ) : safeYoutubeId ? (
            /* YouTube click-to-play thumbnail facade */
            <button
              type="button"
              onClick={() => {
                setIsLoaded(true)
                setHasInteracted(true)
              }}
              aria-label={`Load ${accessibleTitle}`}
              className="group absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer overflow-hidden focus:outline-hidden bg-black"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://i.ytimg.com/vi/${safeYoutubeId}/hqdefault.jpg`}
                alt={accessibleTitle}
                loading="lazy"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/35 group-hover:bg-black/25 transition-colors" />
              <div className="relative z-10 flex flex-col items-center gap-2 px-4">
                <div className="w-14 h-14 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg transition-transform duration-200 group-hover:scale-110">
                  <Play className="w-6 h-6 fill-current translate-x-0.5" />
                </div>
                <span className="px-3 py-1 rounded-full bg-black/70 text-white text-xs font-semibold">
                  Tap to load YouTube video
                </span>
              </div>
            </button>
          ) : (
            /* Sanctuary Stone Lazy Placeholder Card (loads iframe strictly on tap) */
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-[var(--bg-subtle)]/70">
              <div className="w-12 h-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xs flex items-center justify-center mb-3">
                <EmbedProviderIcon providerId={provider.id} className="w-6 h-6" />
              </div>

              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {provider.name}
              </span>

              <p className="mt-1 text-sm sm:text-base font-semibold text-[var(--text-ink)] max-w-md break-words">
                {content.title || `Interactive ${provider.name} Content`}
              </p>

              <p className="mt-1 text-xs text-[var(--text-muted)] max-w-sm">
                Tap below to load this {provider.name} embed inside the lesson.
              </p>

              <button
                type="button"
                onClick={() => {
                  setIsLoaded(true)
                  setHasInteracted(true)
                }}
                className="mt-4 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--text-ink)] text-[var(--bg-surface)] text-sm font-semibold hover:opacity-90 active:scale-[0.99] transition shadow-xs cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Tap to load</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer Fallback Bar: Provider identity + Always-available Open in new tab */}
        <div className="px-3.5 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 text-[var(--text-muted)] min-w-0">
            <EmbedProviderIcon providerId={provider.id} className="w-3.5 h-3.5 shrink-0" />
            <span className="font-medium truncate">{provider.name}</span>
          </div>

          <a
            href={safePageUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setHasInteracted(true)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-subtle)] font-medium transition-colors"
          >
            <span>Open in new tab</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        </div>
      </div>

      {/* Optional Caption */}
      {content.caption && (
        <p className="text-xs text-[var(--text-muted)] italic text-center px-2">
          {content.caption}
        </p>
      )}

      {/* Required Confirmation Bar (reuses confirm_block RPC mechanism) */}
      {required && (
        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isMemberView ? (
            isConfirmed ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 fill-emerald-100 dark:fill-emerald-950 shrink-0" />
                <span>You&apos;ve confirmed completion of this step.</span>
              </div>
            ) : hasInteracted ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 w-full">
                <span className="text-xs text-[var(--text-muted)]">
                  Finished with this embedded activity? Confirm below (not automatically verified by the app).
                </span>
                <button
                  type="button"
                  disabled={isConfirming}
                  onClick={() => onConfirm && onConfirm(blockId)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>{isConfirming ? 'Saving confirmation...' : "I've done this"}</span>
                </button>
              </div>
            ) : (
              <div className="text-xs text-amber-700 dark:text-amber-400 italic">
                Tap &quot;Tap to load&quot; above or &quot;Open in new tab&quot; to complete this activity, then confirm below.
              </div>
            )
          ) : (
            <div className="text-xs text-[var(--text-muted)] italic">
              Member confirmation required: Members must load or open this embed and tap &quot;I&apos;ve done this&quot; to finish the lesson (not verified by the app).
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 7. CODE SNIPPET BLOCK (Plain escaped text only — never executed)
// ─────────────────────────────────────────────────────────────

function CodeBlock({ content }: { content: CodeBlockContent }) {
  const [copied, setCopied] = React.useState(false)

  if (!content || typeof content.code !== 'string' || !content.code.length) return null

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content.code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea')
      textarea.value = content.code
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      try {
        document.execCommand('copy')
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2000)
      } finally {
        document.body.removeChild(textarea)
      }
    }
  }

  return (
    <figure className="my-6 w-full max-w-full min-w-0 space-y-2">
      <div className="w-full max-w-full min-w-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xs">
        {/* Header Bar: Language Label & Copy Button */}
        <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] min-w-0">
            <Code2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{content.language?.trim() || 'Code'}</span>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition cursor-pointer shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Scrollable Monospace Code Body — Strictly React-escaped plain text */}
        <pre className="w-full max-w-full overflow-x-auto p-4 text-xs sm:text-[13px] leading-relaxed font-mono text-[var(--text-ink)] bg-[var(--bg-canvas)]/70 m-0">
          <code className="block whitespace-pre">{content.code}</code>
        </pre>
      </div>

      {content.caption && (
        <figcaption className="text-xs text-[var(--text-muted)] italic text-center px-2">
          {content.caption}
        </figcaption>
      )}
    </figure>
  )
}
