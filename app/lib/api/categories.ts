import { WP_API_URL as BASE } from "../config"
import { fetchWordPress } from "./fetch-wordpress"
import { readJson } from "./read-json"
// lib/api/categories.ts

import { unstable_cache } from "next/cache";
import { mapFaqItems, normalizeRichText, pickLocalizedText } from "./acf";
import { Locale } from "../types/content";
import { CategoryView } from "../types/view";

const CATEGORY_FIELDS = "id,slug,name,image_url,acf";

if (!BASE) {
  throw new Error("WP_API_URL is not defined");
}

interface CategoryAcf {
  name_th?: string
  name_en?: string
  description_th?: string
  description_en?: string
  image_alt_th?: string
  image_alt_en?: string
  intro_html_th?: string
  intro_html_en?: string
  faq_items?: unknown
  seo_title_th?: string
  seo_title_en?: string
  seo_description_th?: string
  seo_description_en?: string
}

interface WPProductCategory {
  id: number
  slug: string
  name: string
  image_url?: string
  acf?: CategoryAcf
}

/* ================= Helper ================= */

async function fetchJSON<T>(
  url: string,
  fallback: T,
  label: string
): Promise<T> {
  const res = await fetchWordPress(url, { next: { revalidate: 21600 } });
  if (!res) return fallback;
  if (!res.ok) {
    console.warn(`Failed to fetch ${label}: HTTP ${res.status} ${url}`);
    return fallback;
  }
  return readJson(res, fallback);
}

/* ================= All Categories ================= */

export function getCategories(locale: Locale): Promise<CategoryView[]> {
  return unstable_cache(
    async () => {
      const data = await fetchJSON<WPProductCategory[]>(
        `${BASE}/wp-json/wp/v2/product_category?per_page=100&_fields=${CATEGORY_FIELDS}`,
        [],
        `categories (${locale})`
      );
      return data.map((wp) => mapCategory(wp, locale));
    },
    [`categories-${locale}-v3`],
    { revalidate: 21600, tags: ["categories"] }
  )();
}

export function getAllCategorySlugs(): Promise<string[]> {
  return unstable_cache(
    async () => {
      const data = await fetchJSON<Array<{ slug?: string }>>(
        `${BASE}/wp-json/wp/v2/product_category?_fields=slug&per_page=100`,
        [],
        "category slugs"
      );
      return data
        .map((item) => item.slug)
        .filter((slug): slug is string => Boolean(slug));
    },
    ["category-slugs-v1"],
    { revalidate: 21600, tags: ["categories"] }
  )();
}

/* ================= Single Category ================= */

/**
 * Throws when WordPress cannot answer (outage, rate limit, bad JSON) so unstable_cache does
 * not store it: caching that as "no such category" showed "ไม่พบหมวดสินค้า" for 6 hours.
 * A real empty answer (unknown slug) still resolves to null and is cached.
 */
function getCategoryRawBySlug(slug: string): Promise<WPProductCategory | null> {
  return unstable_cache(
    async () => {
      const url = `${BASE}/wp-json/wp/v2/product_category?slug=${slug}&per_page=1&_fields=${CATEGORY_FIELDS}`
      const res = await fetchWordPress(url, { next: { revalidate: 21600, tags: ["categories"] } })
      if (!res?.ok) throw new Error(`category ${slug} unavailable: ${res?.status ?? "no response"}`)
      const data = await readJson<WPProductCategory[] | null>(res, null)
      if (!Array.isArray(data)) throw new Error(`category ${slug}: unreadable response`)
      return data[0] ?? null
    },
    [`category-raw-${slug}-v2`],
    { revalidate: 21600, tags: ["categories"] }
  )();
}

export async function getCategoryIdBySlug(slug: string): Promise<number | null> {
  try {
    const category = await getCategoryRawBySlug(slug);
    return category?.id ?? null;
  } catch (error) {
    console.warn(error)
    return null
  }
}

export async function getCategoryBySlug(
  slug: string,
  locale: Locale
): Promise<CategoryView | null> {
  try {
    return await unstable_cache(
      async () => {
        const category = await getCategoryRawBySlug(slug);
        if (!category) return null;
        return mapCategory(category, locale);
      },
      [`category-${slug}-${locale}-v4`],
      { revalidate: 21600, tags: ["categories"] }
    )();
  } catch (error) {
    // WordPress unavailable: not found for this request only; the next request tries again.
    console.warn(error)
    return null
  }
}

/* ================= Mapper ================= */

/** The site title template already appends " | 168 Innovative"; drop it from WordPress SEO titles
 * so pages don't read "… | 168 Innovative | 168 Innovative". */
function stripBrandSuffix(title: string) {
  return title.replace(/\s*[|\-–—]\s*168\s*Innovative(\s*Co\.?,?\s*Ltd\.?)?\s*$/i, "").trim() || title
}

function mapCategory(wp: WPProductCategory, locale: Locale): CategoryView {
  return {
    id: String(wp.id),
    slug: wp.slug,

    name: pickLocalizedText(locale, wp.acf?.name_th, wp.acf?.name_en, wp.name),

    description: pickLocalizedText(
      locale,
      wp.acf?.description_th,
      wp.acf?.description_en
    ),

    image: wp.image_url
      ? {
          src: wp.image_url,
          alt: pickLocalizedText(
            locale,
            wp.acf?.image_alt_th,
            wp.acf?.image_alt_en,
            wp.name
          ),
        }
      : undefined,
    introHtml: normalizeRichText(
      locale === "th" ? wp.acf?.intro_html_th : wp.acf?.intro_html_en
    ),
    faqItems: mapFaqItems(wp.acf?.faq_items, locale),

    seoTitle: stripBrandSuffix(
      locale === "th"
        ? wp.acf?.seo_title_th ?? wp.name
        : wp.acf?.seo_title_en ?? wp.name
    ),

    seoDescription:
      locale === "th"
        ? wp.acf?.seo_description_th ?? ""
        : wp.acf?.seo_description_en ?? "",
  };
}
