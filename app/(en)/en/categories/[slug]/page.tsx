import type { Metadata } from "next"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { notFound } from "next/navigation"
import Script from "next/script"

import CategoryProductsSection from "@/app/components/product/CategoryProductsSection"
import FaqSection from "@/app/components/ui/FaqSection"
import PageIntro from "@/app/components/ui/PageIntro"
import RichTextSection from "@/app/components/ui/RichTextSection"
import { buildMetadata } from "@/app/config/seo"
import { SITE_URL } from "@/app/config/site"
import { getAllCategorySlugs, getCategoryBySlug } from "@/app/lib/api/categories"
import {
  getAllProductsByCategory,
} from "@/app/lib/api/products"
import { shouldIndexCategory } from "@/app/lib/seo/indexability"
import { buildBreadcrumbJsonLd, buildFaqJsonLd } from "@/app/lib/schema"
import type { Locale } from "@/app/lib/types/content"

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}

function normalizeText(value?: string) {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function parsePage(value?: string) {
  const page = Number(value ?? 1)
  return Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
}

export async function generateStaticParams() {
  const slugs = await getAllCategorySlugs()
  return slugs.map((slug) => ({ slug }))
}

export async function generateMetadata({
  params,
  searchParams,
}: Props): Promise<Metadata> {
  const { slug } = await params
  const currentPage = parsePage((await searchParams).page)
  const category = await getCategoryBySlug(slug, "en")

  if (!category) {
    return { title: "Category not found" }
  }

  const path =
    currentPage > 1
      ? `/categories/${slug}?page=${currentPage}`
      : `/categories/${slug}`
  const title =
    currentPage > 1
      ? `${category.seoTitle || category.name} - Page ${currentPage}`
      : category.seoTitle || category.name

  const metadata = buildMetadata({
    locale: "en",
    title,
    description:
      category.seoDescription ||
      category.description ||
      `Products in the ${category.name} category from 168 Innovative.`,
    path,
    keywords: [category.name, "168 Innovative", "product category"],
  })

  return {
    ...metadata,
    robots: {
      index: shouldIndexCategory(category, currentPage),
      follow: true,
    },
  }
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params
  const locale: Locale = "en"
  const currentPage = parsePage((await searchParams).page)

  const [category, allProducts] = await Promise.all([
    getCategoryBySlug(slug, locale),
    getAllProductsByCategory(slug, locale),
  ])

  if (!category) notFound()
  const pageSize = 16 // four full rows of four
  const catalogProducts = allProducts.map(product => ({ id: product.id, slug: product.slug, name: product.name, image: product.image, categoryId: product.categoryId, categorySlug: product.categorySlug, specs: product.specs, card: product.card, description: "", faqItems: [] }))
  const result = {
    products: catalogProducts.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    totalPages: Math.max(1, Math.ceil(allProducts.length / pageSize)),
    totalCount: allProducts.length,
  }
  const resolvedCategory = category
  const categoryUrl =
    currentPage > 1
      ? `${SITE_URL}/en/categories/${slug}?page=${currentPage}`
      : `${SITE_URL}/en/categories/${slug}`
  const faqPageId = resolvedCategory.faqItems?.length ? `${categoryUrl}#faq` : undefined
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: "Home", item: `${SITE_URL}/en` },
      { name: "Categories", item: `${SITE_URL}/en/categories` },
      { name: resolvedCategory.name, item: categoryUrl },
    ],
    { id: `${categoryUrl}#breadcrumb` }
  )
  const faqJsonLd = buildFaqJsonLd(resolvedCategory.faqItems, { pageId: faqPageId })
  const hasDistinctIntro =
    Boolean(resolvedCategory.introHtml) &&
    normalizeText(resolvedCategory.introHtml) !== normalizeText(resolvedCategory.description)
  const categoryIntroSection = hasDistinctIntro ? (
    <RichTextSection
      className="mt-12"
      title="Category Overview"
      html={resolvedCategory.introHtml ?? ""}
    />
  ) : null

  return (
    <div className="category-catalog-page min-h-screen bg-transparent">
      {faqJsonLd ? (
        <Script
          id="category-faq-jsonld-en"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      ) : null}
      <Script
        id="category-breadcrumb-jsonld-en"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <div className="mx-auto max-w-[1200px] px-5 pb-16">
        <PageIntro
          title={resolvedCategory.name}
          description={resolvedCategory.description}
          breadcrumbs={[
            { label: "Categories", href: "/en/categories" },
            { label: resolvedCategory.name },
          ]}
          actions={
            <Link
              href="/en/categories"
              className="inline-flex items-center gap-1.5 rounded border border-[#ececec] px-4 py-2 type-meta font-semibold text-[#263859] transition-colors hover:border-[#263859] hover:bg-[#263859] hover:text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              All Categories
            </Link>
          }
        />

        <CategoryProductsSection
          slug={slug}
          locale={locale}
          basePath={`/en/categories/${slug}`}
          currentPage={currentPage}
          products={result.products}
          searchProducts={catalogProducts}
          totalPages={result.totalPages}
          totalCount={result.totalCount}
        />

        <FaqSection
          className="mt-12"
          title="Frequently Asked Questions"
          items={resolvedCategory.faqItems}
        />
        {categoryIntroSection}
      </div>
    </div>
  )
}
