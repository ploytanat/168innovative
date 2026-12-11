import type { Metadata } from "next"

import PageIntro from "@/app/components/ui/PageIntro"
import { buildMetadata } from "@/app/config/seo"
import { getCategories } from "@/app/lib/api/categories"
import { getAllProductsByCategory } from "@/app/lib/api/products"
import CategoryIndex from "@/app/components/catalog/CategoryIndex"

export const metadata: Metadata = buildMetadata({
  locale: "th",
  title: "หมวดหมู่สินค้า",
  description:
    "รวมหมวดหมู่บรรจุภัณฑ์เครื่องสำอางและชิ้นส่วนพลาสติกสำหรับงาน OEM / ODM เพื่อให้ค้นหาสินค้าที่เหมาะกับแบรนด์ได้ง่ายขึ้น",
  path: "/categories",
  keywords: ["หมวดหมู่สินค้า", "บรรจุภัณฑ์เครื่องสำอาง", "OEM / ODM"],
})

export default async function CategoriesPage() {
  const locale = "th"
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
            title="หมวดหมู่สินค้า"
            description="ยังไม่มีหมวดหมู่สินค้าในขณะนี้"
            breadcrumbs={[{ label: "หมวดหมู่สินค้า" }]}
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
          title="หมวดหมู่สินค้า"
          description="เลือกหมวดสินค้าที่เหมาะกับแบรนด์ของคุณ พร้อมข้อมูลเบื้องต้นสำหรับการสั่งผลิตและการเลือกบรรจุภัณฑ์"
          breadcrumbs={[{ label: "หมวดหมู่สินค้า" }]}
        />

        <div className="mt-10">
          <CategoryIndex items={items} locale="th" />
        </div>
      </div>
    </div>
  )
}
