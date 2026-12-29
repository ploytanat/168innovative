import { WP_API_URL as BASE } from "../config"
import { fetchWordPress } from "./fetch-wordpress"
import { readJson } from "./read-json"
import { parseProductColors } from "../product-colors"
import { parseVariantsText } from "../variants-text"
import { catalogText, type CatalogData } from "../catalog"
import catalogLabels from "../catalog-labels.json"
import legacyRedirects from "../../../data/catalog/legacy-redirects.json"

/** Legacy `product` slugs being retired (301 in next.config.ts); never list or index them. */
const RETIRED_SLUGS = new Set(legacyRedirects.map((r) => r.source.split("/").pop() as string))

/** Local dev only: read variants from the import CSV until WordPress has `variants_text`. */
function devPreviewVariants(slug: string): string | undefined {
  if (process.env.NODE_ENV !== "development") return undefined
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("fs") as typeof import("fs")
    const text = readFileSync(`${process.cwd()}/data/catalog/wp-import-products.csv`, "utf8")
    const line = text.split(/\r?\n(?=(?:update|create),)/).find(l => l.split(",")[2] === slug)
    if (!line) return undefined
    const cells: string[] = []
    for (const m of line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)) cells.push(m[1].replace(/^"|"$/g, "").replace(/""/g, '"'))
    return cells[10]
  } catch { return undefined }
}
// app/lib/api/products.ts

import { unstable_cache } from "next/cache"
import { mapFaqItems, normalizeRichText, pickLocalizedText } from "./acf"
import { getCategoryIdBySlug } from "./categories"
import { shouldIndexProduct } from "../seo/indexability"
import { Locale, WPProduct } from "../types/content"
import { ProductView, ProductSpecView } from "../types/view"

if (!BASE) throw new Error("WP_API_URL is not defined")

const PRODUCT_FIELDS =
  "id,slug,title,acf,featured_image_url,product_category,colour_images"

/* ─────────────────────────────
   Fetch helpers
───────────────────────────── */

// Tag the underlying fetches too: revalidateTag("products") must clear these, not only the
// unstable_cache wrappers, or a re-run wrapper would read the stale 6-hour fetch cache again.
const WP_FETCH_TAGS = ["products", "categories"]

async function fetchJSON<T>(
  url: string,
  fallback: T,
  label: string
): Promise<T> {
  try {
    const res = await fetchWordPress(url, { next: { revalidate: 21600, tags: WP_FETCH_TAGS } })
    if (!res) return fallback
    if (!res?.ok) {
      console.warn(`Fetch failed for ${label}: ${res.status} ${url}`)
      return fallback
    }
    return await readJson(res, fallback)
  } catch (error) {
    console.error(`Fetch failed for ${label}:`, error)
    return fallback
  }
}

/* ─────────────────────────────
   Safe JSON Parser
───────────────────────────── */

function safeParseJSON(value: unknown): Record<string, unknown> | null {
  if (!value) return null

  if (typeof value === "object") {
    return value as Record<string, unknown>
  }

  if (typeof value === "string") {
    const cleaned = value.trim()
    if (!cleaned) return null

    try {
      return JSON.parse(cleaned)
    } catch {
      console.warn("Invalid specs_json:", cleaned)
      return null
    }
  }

  return null
}

const SPEC_LABEL_MAP: Record<string, { th: string; en: string }> = {
  width_mm: { th: "ความกว้าง (มม.)", en: "Width (mm)" },
  height_mm: { th: "ความสูง (มม.)", en: "Height (mm)" },
  length_mm: { th: "ความยาว (มม.)", en: "Length (mm)" },
  diameter_mm: { th: "เส้นผ่านศูนย์กลาง (มม.)", en: "Diameter (mm)" },
  neck_size_mm: { th: "ขนาดคอ (มม.)", en: "Neck Size (mm)" },
  capacity_ml: { th: "ความจุ (มล.)", en: "Capacity (ml)" },
  shape: { th: "รูปทรง", en: "Shape" },
  color: { th: "สี", en: "Color" },
  cap_color: { th: "สีฝา", en: "Cap Color" },
  material: { th: "วัสดุ", en: "Material" },
  application: { th: "การใช้งาน", en: "Application" },
  usage: { th: "การใช้งาน", en: "Usage" },
}

function formatSpecLabel(key: string, locale: Locale) {
  const normalizedKey = key.trim().toLowerCase().replace(/\s+/g, "_")
  const mappedLabel = SPEC_LABEL_MAP[normalizedKey]?.[locale]

  if (mappedLabel) {
    return mappedLabel
  }

  return normalizedKey
    .replace(/[_-]+/g, " ")
    .replace(/\b(mm|ml|pp|pe|pet|hdpe|ldpe|as)\b/gi, (value) =>
      value.toUpperCase()
    )
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

/* ─────────────────────────────
   Category Map
───────────────────────────── */

const _getCategoryMap = unstable_cache(
  async (): Promise<Record<number, string>> => {
    const terms = await fetchJSON<{ id: number; slug: string }[]>(
      `${BASE}/wp-json/wp/v2/product_category?_fields=id,slug&per_page=100`,
      [],
      "product category map"
    )
    return Object.fromEntries(terms.map((t) => [t.id, t.slug]))
  },
  ["category-map-v5"],
  { revalidate: 21600, tags: ["categories"] }
)

/* ─────────────────────────────
   Homepage products (8 items)
───────────────────────────── */

const _getProductsRaw = unstable_cache(
  async (): Promise<WPProduct[]> =>
    fetchJSON<WPProduct[]>(
      `${BASE}/wp-json/wp/v2/product?per_page=100&_fields=${PRODUCT_FIELDS}`,
      [],
      "all products"
    ),
  ["products-home-v6"],
  { revalidate: 21600, tags: ["products"] }
)

/* ─────────────────────────────
   Category products (pagination + prefetch)
───────────────────────────── */


function _getProductsByCategoryBatch(
  categoryId: number,
  page: number,
  perPage: number
): Promise<{ data: WPProduct[]; totalPages: number; totalCount: number }> {
  return unstable_cache(
    async () => {
      try {
        const res = await fetchWordPress(
          `${BASE}/wp-json/wp/v2/product?product_category=${categoryId}&per_page=${perPage}&page=${page}&_fields=${PRODUCT_FIELDS}`,
          { next: { revalidate: 21600, tags: WP_FETCH_TAGS } }
        )

        if (!res?.ok) {
          console.error(
            `Fetch failed: category ${categoryId} page ${page} per_page ${perPage}`
          )
          return { data: [], totalPages: 1, totalCount: 0 }
        }

        const totalPages = Number(res.headers.get("X-WP-TotalPages") ?? 1)
        const totalCount = Number(res.headers.get("X-WP-Total") ?? 0)
        const data = await readJson<WPProduct[]>(res, [])

        return { data, totalPages, totalCount }
      } catch (error) {
        console.error(
          `Fetch failed: category ${categoryId} page ${page} per_page ${perPage}`,
          error
        )
        return { data: [], totalPages: 1, totalCount: 0 }
      }
    },
    [`products-category-${categoryId}-p${page}-pp${perPage}-v1`],
    { revalidate: 21600, tags: ["products"] }
  )()
}

/* ─────────────────────────────
   Single product
───────────────────────────── */

function _getProductRaw(slug: string): Promise<WPProduct[]> {
  return unstable_cache(
    async () =>
      fetchJSON<WPProduct[]>(
        `${BASE}/wp-json/wp/v2/product?slug=${slug}&_fields=${PRODUCT_FIELDS}`,
        [],
        `product ${slug}`
      ),
    [`product-single-${slug}-v2`],
    { revalidate: 21600, tags: ["products"] }
  )()
}

/* ─────────────────────────────
   Mapper
───────────────────────────── */

function mapWPToProductView(
  wp: WPProduct,
  locale: Locale,
  catMap: Record<number, string>
): ProductView {
  const parsedSpecs = safeParseJSON(wp.acf?.specs_json)

  const specs: ProductSpecView[] = parsedSpecs
    ? Object.entries(parsedSpecs).map(([key, value]) => ({
        label: formatSpecLabel(key, locale),
        value: Array.isArray(value) ? value.join(", ") : String(value),
      }))
    : []

  const categoryId = wp.product_category?.[0] ?? 0

  return {
    id: wp.id.toString(),
    slug: wp.slug,
    name: pickLocalizedText(locale, wp.acf?.name_th, wp.acf?.name_en, wp.title.rendered),
    description: pickLocalizedText(locale, wp.acf?.description_th, wp.acf?.description_en),
    image: {
      src: wp.featured_image_url ?? "/images/placeholder.webp",
      alt: pickLocalizedText(locale, wp.acf?.image_alt_th, wp.acf?.image_alt_en, wp.title.rendered),
    },
    colors: parseProductColors(Array.isArray(wp.colour_images) && wp.colour_images.length ? wp.colour_images : wp.acf?.color_variants_json, locale),
    categoryId: categoryId.toString(),
    categorySlug: catMap[categoryId] ?? "",
    specs,
    contentHtml: normalizeRichText(
      locale === "th" ? wp.acf?.content_th : wp.acf?.content_en
    ),
    applicationHtml: normalizeRichText(
      locale === "th" ? wp.acf?.application_th : wp.acf?.application_en
    ),
    faqItems: mapFaqItems(wp.acf?.faq_items, locale),
    price: undefined,
    catalog: parseVariantsText(
      wp.acf?.variants_text || devPreviewVariants(wp.slug),
      String(parsedSpecs?.model ?? parsedSpecs?.Model ?? wp.slug.toUpperCase()),
      wp.featured_image_url ?? "/images/placeholder.webp"
    ),
  }
}

/* ─────────────────────────────
   Sitemap Helper
───────────────────────────── */

export async function getAllProductsForSitemap() {
  const [products, catMap] = await Promise.all([
    fetchJSON<{ slug: string; modified: string; product_category: number[]; featured_image_url?: string | null }[]>(
      `${BASE}/wp-json/wp/v2/product?per_page=100&_fields=slug,modified,product_category,featured_image_url`,
      [],
      "products for sitemap"
    ),
    _getCategoryMap(),
  ])

  const groups = (await getCatalogGroups()).filter((g) => g.image).map((g) => ({
    slug: g.slug,
    modified: g.modified || new Date().toISOString(),
    categorySlug: g.category_slug,
  }))
  const groupSlugs = new Set(groups.map((g) => g.slug))

  return groups.concat(products
    .filter((p) => !groupSlugs.has(p.slug) && !RETIRED_SLUGS.has(p.slug) && p.featured_image_url)
    .map((p) => {
      const catId = p.product_category?.[0]
      const catSlug = catId ? catMap[catId] : null
      if (!catSlug) return null

      return {
        slug: p.slug,
        modified: p.modified,
        categorySlug: catSlug,
      }
    })
    .filter(
      (p): p is { slug: string; modified: string; categorySlug: string } =>
        p !== null
    ))
}

export async function getIndexableProductsForSitemap() {
  const [products, catMap] = await Promise.all([
    fetchJSON<Array<WPProduct & { modified: string }>>(
      `${BASE}/wp-json/wp/v2/product?per_page=100&_fields=${PRODUCT_FIELDS},modified`,
      [],
      "indexable products for sitemap"
    ),
    _getCategoryMap(),
  ])

  const groups = (await getCatalogGroups()).filter((g) => g.image).map((g) => ({
    slug: g.slug,
    modified: g.modified || new Date().toISOString(),
    categorySlug: g.category_slug,
    indexTh: g.catalog.seo?.index !== false && shouldIndexProduct(mapGroupToProductView(g, "th", catMap)),
    indexEn: g.catalog.seo?.index !== false && shouldIndexProduct(mapGroupToProductView(g, "en", catMap)),
  }))
  const groupSlugs = new Set(groups.map((g) => g.slug))

  return groups.concat(products
    .filter((wp) => !groupSlugs.has(wp.slug) && !RETIRED_SLUGS.has(wp.slug) && wp.featured_image_url)
    .map((wp) => {
      const categoryId = wp.product_category?.[0]
      const categorySlug = categoryId ? catMap[categoryId] : null

      if (!categorySlug) {
        return null
      }

      const thProduct = mapWPToProductView(wp, "th", catMap)
      const enProduct = mapWPToProductView(wp, "en", catMap)

      return {
        slug: wp.slug,
        modified: wp.modified,
        categorySlug,
        indexTh: shouldIndexProduct(thProduct),
        indexEn: shouldIndexProduct(enProduct),
      }
    })
    .filter(
      (
        product
      ): product is {
        slug: string
        modified: string
        categorySlug: string
        indexTh: boolean
        indexEn: boolean
      } => product !== null
    ))
}

/* ─────────────────────────────
   Public API
───────────────────────────── */

export async function getProducts(locale: Locale) {
  const [raw, catMap, groups] = await Promise.all([
    _getProductsRaw(),
    _getCategoryMap(),
    getCatalogGroups(),
  ])

  return mergeProducts(
    groups.map((g) => mapGroupToProductView(g, locale, catMap)),
    raw.map((wp) => mapWPToProductView(wp, locale, catMap))
  )
}

export async function getProductsByCategory(
  slug: string,
  locale: Locale,
  page: number = 1
) {
  const perPage = 15
  const all = await getAllProductsByCategory(slug, locale)
  const totalCount = all.length
  return {
    products: all.slice((page - 1) * perPage, page * perPage),
    totalPages: Math.max(1, Math.ceil(totalCount / perPage)),
    totalCount,
  }
}

export async function getAllProductsByCategory(slug: string, locale: Locale) {
  const [categoryId, catMap] = await Promise.all([
    getCategoryIdBySlug(slug),
    _getCategoryMap(),
  ])

  if (!categoryId) {
    return []
  }

  const groups = (await getCatalogGroups())
    .map((g) => mapGroupToProductView(g, locale, catMap))
    .filter((p) => p.categorySlug === slug || p.categorySlugs?.includes(slug))

  const firstBatch = await _getProductsByCategoryBatch(categoryId, 1, 100)
  let data = firstBatch.data

  if (firstBatch.totalPages > 1) {
    const remainingBatches = await Promise.all(
      Array.from({ length: firstBatch.totalPages - 1 }, (_, index) =>
        _getProductsByCategoryBatch(categoryId, index + 2, 100)
      )
    )

    data = data.concat(remainingBatches.flatMap((batch) => batch.data))
  }

  return mergeProducts(groups, data.map((wp) => mapWPToProductView(wp, locale, catMap)))
}

/* ─────────────────────────────
   168 Flexible Catalog groups (product_group CPT)
───────────────────────────── */

type CatalogGroupRow = {
  id: number | string
  slug: string
  modified?: string
  category_id?: number
  category_slug: string
  category_slugs?: string[]
  image: string
  catalog: CatalogData
}

/** Local dev only: draft groups built by scripts/build_dev_groups.py. */
function devCatalogGroups(): CatalogGroupRow[] {
  if (process.env.NODE_ENV !== "development") return []
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("fs") as typeof import("fs")
    return JSON.parse(readFileSync(`${process.cwd()}/data/catalog/dev-groups.json`, "utf8"))
  } catch { return [] }
}

const _getCatalogGroups = unstable_cache(
  async (): Promise<CatalogGroupRow[]> => {
    const all: CatalogGroupRow[] = []
    // Sequential pages (hostatom rate limits); the endpoint caps per_page at 100.
    for (let page = 1; page <= 20; page++) {
      const rows = await fetchJSON<CatalogGroupRow[]>(
        `${BASE}/wp-json/168-catalog/v1/groups?per_page=100&page=${page}`,
        [],
        `catalog groups p${page}`
      )
      if (!Array.isArray(rows)) break
      all.push(...rows)
      if (rows.length < 100) break
    }
    return all
  },
  ["catalog-groups-v3"],
  { revalidate: 21600, tags: ["products"] }
)

/** Published catalog groups; in local dev, draft rows fill in models not yet published. */
async function getCatalogGroups() {
  const live = await _getCatalogGroups()
  const slugs = new Set(live.map((g) => g.slug))
  return [...live, ...devCatalogGroups().filter((g) => !slugs.has(g.slug))]
}

async function getCatalogGroup(slug: string) {
  return (await getCatalogGroups()).find((g) => g.slug === slug)
}

/** Products without a real main photo are not shown anywhere (listings, detail, sitemap). */
const PLACEHOLDER_IMAGE = "/images/placeholder.webp"
function hasPhoto(p: Pick<ProductView, "image">) {
  return Boolean(p.image.src) && p.image.src !== PLACEHOLDER_IMAGE
}

/** Catalog groups first; legacy `product` posts only where no group has the same slug. */
function mergeProducts(groups: ProductView[], legacy: ProductView[]) {
  const slugs = new Set(groups.map((p) => p.slug))
  return [...groups, ...legacy.filter((p) => !slugs.has(p.slug) && !RETIRED_SLUGS.has(p.slug))].filter(hasPhoto)
}

function mapGroupToProductView(
  row: CatalogGroupRow,
  locale: Locale,
  catMap: Record<number, string>
): ProductView {
  const colors = catalogLabels.colors as Record<string, string[]>
  const forms = catalogLabels.forms as Record<string, string>
  // Swatch hex for known Thai colour names (all values need one for swatches to show).
  const data: CatalogData = {
    ...row.catalog,
    attributes: row.catalog.attributes.map((a) => a.id !== "color" ? a : {
      ...a,
      values: a.values.map((v) => ({ ...v, hex: v.hex || colors[v.label.th]?.[0] })),
    }),
  }
  // Spec values are single strings; translate known colour/format values on EN pages.
  const specValue = (value: string) =>
    locale === "en" ? colors[value]?.[1] || forms[value] || value : value
  const name = catalogText(data.name, locale) || data.model
  const categoryId =
    row.category_id ??
    Number(Object.entries(catMap).find(([, s]) => s === row.category_slug)?.[0] ?? 0)
  const image = row.image || "/images/placeholder.webp"
  return {
    id: String(row.id),
    slug: row.slug,
    modified: row.modified,
    name,
    description: catalogText(data.description, locale),
    image: { src: image, alt: name },
    categoryId: String(categoryId),
    categorySlug: row.category_slug,
    categorySlugs: row.category_slugs,
    specs: [
      { label: locale === "th" ? "รุ่น" : "Model", value: data.model },
      ...data.specs.map((s) => ({ label: catalogText(s.label, locale), value: specValue(s.value) })),
    ],
    faqItems: [],
    price: undefined,
    catalog: data.kind === "variable" ? data : undefined,
    card: {
      model: data.model,
      // Size and material only; the category already says what the product is.
      facts: data.specs
        .filter((s) => /^(size|material)$/i.test(s.label.en))
        .sort((a, b) => Number(/^material$/i.test(a.label.en)) - Number(/^material$/i.test(b.label.en)))
        .map((s) => (locale === "th" ? s.value.replace(/\bmm\b/, "มม.") : s.value))
        .join(" · "),
      colours: data.attributes.find((a) => a.id === "color")?.values.length ?? 0,
      formats: data.attributes.find((a) => a.id === "form")?.values.length ?? 0,
      swatches: (data.attributes.find((a) => a.id === "color")?.values ?? []).map((v) => ({
        name: catalogText(v.label, locale),
        hex: v.hex,
      })),
    },
    seo: data.seo && {
      title: catalogText(data.seo.title, locale),
      description: catalogText(data.seo.description, locale),
      index: data.seo.index,
    },
  }
}

export async function getProductBySlug(slug: string, locale: Locale) {
  const [group, raw, catMap] = await Promise.all([
    getCatalogGroup(slug),
    _getProductRaw(slug),
    _getCategoryMap(),
  ])

  const product = group
    ? mapGroupToProductView(group, locale, catMap)
    : raw.length ? mapWPToProductView(raw[0], locale, catMap) : null
  return product && hasPhoto(product) ? product : null
}

export async function getRelatedProducts(
  categorySlug: string,
  currentProductId: string,
  locale: Locale
) {
  const all = await getAllProductsByCategory(categorySlug, locale)
  return all
    .filter((p) => p.id !== currentProductId && p.slug !== currentProductId)
    .slice(0, 4)
}
