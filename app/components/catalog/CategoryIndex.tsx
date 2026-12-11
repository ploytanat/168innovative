import Image from "next/image"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import type { CategoryView } from "@/app/lib/types/view"
import { lineEnquiryUrl } from "@/app/lib/variants-text"

export type CategoryIndexItem = { category: CategoryView; count: number }

const COPY = {
  th: {
    models: (n: number) => `${n} รุ่น`,
    noImage: "ยังไม่มีรูป",
    askTitle: "ยังไม่เจอรุ่นที่ต้องการ?",
    askBody: "บอกขนาด วัสดุ และสีที่ต้องการ ทีมงานช่วยหารุ่นที่ใกล้เคียง พร้อมส่งตัวอย่างให้ทดสอบ",
    askLine: "สอบถามทาง LINE",
    askContact: "ส่งรายละเอียด",
    lineMessage: "สวัสดีครับ/ค่ะ กำลังหาบรรจุภัณฑ์ที่ยังไม่เจอในเว็บไซต์ ขอสอบถามรายละเอียดครับ/ค่ะ",
  },
  en: {
    models: (n: number) => `${n} ${n === 1 ? "model" : "models"}`,
    noImage: "No photo yet",
    askTitle: "Can't find the part you need?",
    askBody: "Tell us the size, material and colour. We will suggest the closest match and send samples to test.",
    askLine: "Ask on LINE",
    askContact: "Send details",
    lineMessage: "Hello, I'm looking for packaging I couldn't find on your website. Could you help?",
  },
} as const

/** Category index: equal photo tiles, stocked categories first with their model count; empty ones greyed and not linked. */
export default function CategoryIndex({ items, locale }: { items: CategoryIndexItem[]; locale: "th" | "en" }) {
  const t = COPY[locale]
  const prefix = locale === "en" ? "/en" : ""
  // Categories with products first (most models first); empty ones stay listed but greyed and not linked.
  const sorted = [...items].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || b.count - a.count)

  return (
    <>
      <ul className="category-index" role="list">
        {sorted.map(({ category, count }) => {
          const empty = count === 0
          const content = (
            <>
              <div className="category-index-media">
                {category.image?.src ? (
                  <Image
                    src={category.image.src}
                    alt={empty ? "" : category.image.alt || category.name}
                    fill
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                    className="object-cover"
                  />
                ) : (
                  <span className="category-index-noimage">{t.noImage}</span>
                )}
              </div>
              <div className="category-index-body">
                <h2 className="category-index-name">{category.name}</h2>
                {!empty && (
                  <p className="category-index-meta">
                    <span>{t.models(count)}</span>
                    <ArrowUpRight size={18} strokeWidth={1.75} aria-hidden="true" />
                  </p>
                )}
              </div>
            </>
          )
          return (
            <li key={category.id} className="category-index-item" data-empty={empty || undefined}>
              {empty ? (
                <div className="category-index-link">{content}</div>
              ) : (
                <Link href={`${prefix}/categories/${category.slug}`} prefetch={false} className="category-index-link">
                  {content}
                </Link>
              )}
            </li>
          )
        })}
      </ul>

      <aside className="category-index-ask" aria-label={t.askTitle}>
        <div>
          <h2>{t.askTitle}</h2>
          <p>{t.askBody}</p>
        </div>
        <div className="category-index-ask-actions">
          <a className="btn-primary-soft" href={lineEnquiryUrl(t.lineMessage)} target="_blank" rel="noopener noreferrer">{t.askLine}</a>
          <Link className="category-index-ask-secondary" href={`${prefix}/contact`}>{t.askContact}</Link>
        </div>
      </aside>
    </>
  )
}
