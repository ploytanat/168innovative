"use client"

import { useState } from "react"

import type { ProductView } from "@/app/lib/types/view"

import Pagination from "../ui/Pagination"
import ProductGrid from "./Productgrid"

interface CategoryProductsSectionProps {
  slug: string
  locale: "th" | "en"
  basePath: string
  currentPage: number
  products: ProductView[]
  searchProducts: ProductView[]
  totalPages: number
  totalCount: number
}

export default function CategoryProductsSection({
  slug,
  locale,
  basePath,
  currentPage,
  products,
  searchProducts,
  totalPages,
  totalCount,
}: CategoryProductsSectionProps) {
  const [isSearching, setIsSearching] = useState(false)

  return (
    <section className="mt-6 md:mt-8">
      <ProductGrid
        products={products}
        searchProducts={searchProducts}
        categorySlug={slug}
        totalCount={totalCount}
        locale={locale}
        onSearchStateChange={setIsSearching}
      />
      {totalPages > 1 && !isSearching ? (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          basePath={basePath}
          locale={locale}
        />
      ) : null}
    </section>
  )
}
