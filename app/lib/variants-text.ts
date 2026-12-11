import type { CatalogData } from "./catalog"
import labels from "./catalog-labels.json"

/**
 * ACF textarea `variants_text` — one variation per line, columns separated by "|":
 *   สี | รูปแบบ | Pantone | URL รูป | ซ่อน
 * e.g. ขาว | ประกอบฝา | 4061C | https://.../HL080D-white.jpg
 * Lines starting with # are ignored. Only Pantone matching 123C / 1234C is shown.
 */
export function parseVariantsText(raw: unknown, model: string, image: string): CatalogData | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined
  const colors = new Map<string, string | undefined>()
  const forms = new Set<string>()
  const variants: CatalogData["variants"] = []
  const id = (s: string) => s.toLowerCase().replace(/\s+/g, "-")
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue
    const [color = "", form = "", pantoneRaw = "", img = "", hidden = ""] = line.split("|").map(s => s.trim())
    if (!color || !form) continue
    const pantone = /^\d{3,4}C$/i.test(pantoneRaw) ? pantoneRaw.toUpperCase() : undefined
    if (!hidden) {
      if (!colors.has(color) || pantone) colors.set(color, colors.get(color) || pantone)
      forms.add(form)
    }
    const safeImg = /^(https:\/\/|\/(?!\/))/.test(img) ? img : ""
    variants.push({
      id: `${id(color)}__${id(form)}`, sku: `${model}-${String(variants.length + 1).padStart(3, "0")}`,
      options: { color: id(color), form: id(form) }, visible: !hidden, image: safeImg || image, specs: [],
    })
  }
  if (!variants.length) return undefined
  const t = (s: string) => ({ th: s, en: s })
  return {
    version: 1, model, kind: "variable", visible: true,
    name: t(""), description: t(""), product_type: t(""), specs: [], sku: "",
    seo: { title: t(""), description: t(""), index: true },
    attributes: [
      { id: "color", label: { th: "สี", en: "Colour" }, values: [...colors].map(([c, p]) => ({ id: id(c), label: { th: c, en: COLORS[c]?.[1] || c }, pantone: p, hex: COLORS[c]?.[0] })) },
      { id: "form", label: { th: "รูปแบบ", en: "Format" }, values: [...forms].map(f => ({ id: id(f), label: { th: f, en: FORMS[f] || f } })) },
    ],
    variants,
  }
}

// Swatch colour + English label per Thai name; shared with scripts/build_catalog_from_review.py.
const COLORS = labels.colors as Record<string, string[]>
const FORMS = labels.forms as Record<string, string>

const LINE_OA_ID = process.env.NEXT_PUBLIC_LINE_OA_ID // e.g. @168innovative
export const LINE_FALLBACK_URL = "https://line.me/ti/p/~168innovative"

/** LINE OA link with a prefilled message; falls back to the plain LINE link. */
export function lineEnquiryUrl(message: string) {
  return LINE_OA_ID
    ? `https://line.me/R/oaMessage/${encodeURIComponent(LINE_OA_ID)}/?${encodeURIComponent(message)}`
    : LINE_FALLBACK_URL
}
