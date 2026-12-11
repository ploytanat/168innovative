import type { Metadata } from "next"

import PageIntro from "@/app/components/ui/PageIntro"
import { buildMetadata } from "@/app/config/seo"
import { getCategories } from "@/app/lib/api/categories"
import { getAllProductsByCategory } from "@/app/lib/api/products"
import CategoryIndex from "@/app/components/catalog/CategoryIndex"

export const metadata: Metadata = buildMetadata({
  locale: "en",
  title: "Product Categories",
  description:
    "Explore cosmetic packaging categories and plastic components with OEM and ODM support for sourcing, sampling, and production.",
  path: "/categories",
  keywords: ["product categories", "cosmetic packaging", "OEM / ODM packaging"],
})

export default async function CategoriesPage() {
  const locale = "en"
  const categories = await getCategories(locale)
  // Model counts per category (catalog groups + any live legacy products), fetched through the
  // shared throttled WordPress client and cached like the category pages themselves.
  const items = await Promise.all(
    categories.map(async (category) => ({
      category,
      count: (await getAllProductsByCategory(category.slug, locale)).length,
    }))
  )

  if (!categories.length) {
    return (
      <div className="catalog-page min-h-screen bg-transparent">
        <div className="mx-auto max-w-[1200px] px-5 pb-16">
          <PageIntro
            eyebrow="OEM / ODM"
            title="Product Categories"
            description="No product categories available at this time."
            breadcrumbs={[{ label: "Product Categories" }]}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="catalog-page min-h-screen bg-transparent">
      <div className="mx-auto max-w-[1200px] px-5 pb-16">
        <PageIntro
          eyebrow="OEM / ODM"
          title="Product Categories"
          description="Browse packaging types and plastic components with a cleaner path from sourcing to production."
          breadcrumbs={[{ label: "Product Categories" }]}
        />

        <div className="mt-10">
          <CategoryIndex items={items} locale="en" />
        </div>
      </div>
    </div>
  )
}
