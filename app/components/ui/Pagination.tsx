import Link from "next/link"
import type { ReactNode } from "react"

import { HOME } from "@/app/components/sections/home-theme"

interface Props {
  currentPage: number
  totalPages: number
  basePath: string
  locale?: "th" | "en"
}

function generatePages(current: number, total: number): (number | "...")[] {
  const delta = 2
  const pages: (number | "...")[] = []

  const start = Math.max(2, current - delta)
  const end = Math.min(total - 1, current + delta)

  pages.push(1)

  if (start > 2) pages.push("...")

  for (let i = start; i <= end; i += 1) {
    pages.push(i)
  }

  if (end < total - 1) pages.push("...")

  if (total > 1) pages.push(total)

  return pages
}

function PageLink({
  href,
  label,
  active = false,
}: {
  href: string
  label: ReactNode
  active?: boolean
}) {
  const style = active
    ? { background: HOME.leaf, color: HOME.surface, borderColor: HOME.leaf }
    : { background: HOME.surface, color: HOME.ink, borderColor: HOME.line }
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border px-3 py-2 type-meta font-semibold transition-colors hover:border-[#263859] hover:bg-[#263859] hover:text-white"
      style={style}
    >
      {label}
    </Link>
  )
}

function DisabledBadge({ label }: { label: ReactNode }) {
  return (
    <span
      className="inline-flex min-h-11 min-w-11 cursor-not-allowed items-center justify-center rounded border px-3 py-2 type-meta font-semibold"
      style={{ background: HOME.mist, color: HOME.inkSoft, borderColor: HOME.line }}
    >
      {label}
    </span>
  )
}

export default function Pagination({ currentPage, totalPages, basePath, locale = "en" }: Props) {
  if (totalPages <= 1) return null
  const prev = locale === "th" ? "ก่อนหน้า" : "Previous"
  const next = locale === "th" ? "ถัดไป" : "Next"

  const pages = generatePages(currentPage, totalPages)

  return (
    <nav
      className="mt-12 flex flex-wrap items-center justify-center gap-2"
      aria-label={locale === "th" ? "เปลี่ยนหน้า" : "Pagination"}
    >
      {currentPage > 1 ? (
        <PageLink href={`${basePath}?page=${currentPage - 1}`} label={prev} />
      ) : (
        <DisabledBadge label={prev} />
      )}

      <div className="inline-flex flex-wrap items-center justify-center gap-2">
        {pages.map((page, index) =>
          page === "..." ? (
            <span
              key={`ellipsis-${index}`}
              className="px-2 type-meta font-semibold"
              style={{ color: HOME.inkSoft }}
            >
              ...
            </span>
          ) : (
            <PageLink
              key={page}
              href={`${basePath}?page=${page}`}
              label={page}
              active={page === currentPage}
            />
          ),
        )}
      </div>

      {currentPage < totalPages ? (
        <PageLink href={`${basePath}?page=${currentPage + 1}`} label={next} />
      ) : (
        <DisabledBadge label={next} />
      )}
    </nav>
  )
}
