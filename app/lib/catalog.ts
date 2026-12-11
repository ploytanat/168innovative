export type CatalogText = { th: string; en: string }
export type CatalogAttribute = { id: string; label: CatalogText; values: { id: string; label: CatalogText; pantone?: string; hex?: string; image?: string }[] }
export type CatalogVariant = { id: string; sku: string; options: Record<string, string>; visible: boolean; image: string; specs: { label: CatalogText; value: string }[] }
export type CatalogData = {
  version: 1; model: string; kind: 'simple' | 'variable'; visible: boolean;
  name: CatalogText; description: CatalogText; product_type: CatalogText;
  specs: { label: CatalogText; value: string }[]; attributes: CatalogAttribute[];
  variants: CatalogVariant[]; sku: string;
  seo: { title: CatalogText; description: CatalogText; index: boolean };
}

export function catalogText(text: CatalogText, locale: 'th' | 'en') {
  return text[locale] || text.th || text.en
}

/** Actual, visible combinations only; never generates a Cartesian product. */
export function matchingVariants(data: CatalogData, selection: Record<string, string>) {
  if (!data.visible || data.kind !== 'variable') return []
  return data.variants.filter(v => v.visible && data.attributes.every(a =>
    a.values.some(value => value.id === v.options[a.id])) &&
    Object.keys(v.options).length === data.attributes.length &&
    Object.entries(selection).every(([key, value]) => !value || v.options[key] === value))
}

export function selectedVariant(data: CatalogData, selection: Record<string, string>) {
  if (!data.attributes.length || !data.attributes.every(a => selection[a.id])) return undefined
  const matches = matchingVariants(data, selection)
  return matches.length === 1 ? matches[0] : undefined
}

export function optionAvailable(data: CatalogData, selection: Record<string, string>, attribute: string, value: string) {
  return matchingVariants(data, { ...selection, [attribute]: value }).length > 0
}
