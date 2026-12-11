'use client'

import { useState } from 'react'
import type { ProductView } from '@/app/lib/types/view'
import { catalogText, matchingVariants, optionAvailable, selectedVariant } from '@/app/lib/catalog'
import { lineEnquiryUrl } from '@/app/lib/variants-text'
import ProductImageGallery from './ProductImageGallery'
import ProductSummary, { ProductDescription } from './ProductSummary'

export default function ProductPurchase({ product, locale }: { product: ProductView; locale: 'th' | 'en' }) {
  const [selection, setSelection] = useState<Record<string, string>>({})
  const th = locale === 'th'
  const data = product.catalog
  const variant = data ? selectedVariant(data, selection) : undefined
  // Images belong to a colour, not a format (ประกอบฝา / เฉพาะตัว / เฉพาะฝา share one photo).
  // Prefer the colour's own photo (set once per colour in WordPress); older data kept it on a variant.
  const colourImage = selection.color
    ? data?.attributes.find(a => a.id === 'color')?.values.find(v => v.id === selection.color)?.image ||
      data?.variants.find(v => v.visible && v.image && v.options.color === selection.color)?.image
    : undefined
  const previewImage = colourImage || variant?.image
  // Arrows step main photo -> each colour that has a photo, keeping the colour picker in sync.
  const colourSteps = (data?.attributes.find(a => a.id === 'color')?.values ?? [])
    .filter(v => v.image && optionAvailable(data!, {}, 'color', v.id)).map(v => v.id)
  const step = (delta: number) => {
    const steps = ['', ...colourSteps]
    const next = steps[(steps.indexOf(selection.color ?? '') + delta + steps.length) % steps.length]
    setSelection(prev => {
      const nextSel = { ...prev }
      if (next) nextSel.color = next; else delete nextSel.color
      // Drop a format that does not exist in the new colour.
      if (data && nextSel.form && !matchingVariants(data, nextSel).length) delete nextSel.form
      return nextSel
    })
  }
  const nav = colourSteps.length ? { prev: () => step(-1), next: () => step(1) } : undefined
  const picked = data?.attributes.filter(a => selection[a.id]).map(a => {
    const value = a.values.find(v => v.id === selection[a.id])
    return value ? { label: catalogText(a.label, locale), value: catalogText(value.label, locale), pantone: value.pantone } : null
  }).filter(Boolean) as { label: string; value: string; pantone?: string }[] | undefined
  const detail = picked?.map(p => `${p.label}: ${p.value}${p.pantone ? ` (Pantone ${p.pantone})` : ''}`).join(' / ') || ''
  const message = th
    ? `สนใจสินค้า ${product.name}${variant ? `\n${detail}\nรหัส: ${variant.sku}` : ''}\nขอสอบถามราคาและตัวอย่างครับ/ค่ะ`
    : `I'm interested in ${product.name}${variant ? `\n${detail}\nRef: ${variant.sku}` : ''}\nPlease send pricing and samples.`

  return <div className="product-detail-layout">
    <div className="product-detail-visual">
      <ProductImageGallery key={previewImage || product.id} src={previewImage || product.image.src}
        alt={`${product.image.alt}${detail ? ` — ${detail}` : ''}`} colors={data ? undefined : product.colors} nav={nav} />
      <ProductDescription product={product} locale={locale} />
    </div>
    <div className="product-purchase-side">
      <ProductSummary product={product} locale={locale} hideEnquiry={!!data} />
      {data && <div className="catalog-options">
        {data.attributes.map(a => {
          const current = a.values.find(v => v.id === selection[a.id])
          const swatches = a.values.every(v => v.hex)
          return <fieldset key={a.id} className="catalog-attr">
            <legend>{catalogText(a.label, locale)}{current && <>: <strong>{catalogText(current.label, locale)}</strong>{current.pantone && <small> · Pantone {current.pantone}</small>}</>}</legend>
            <div className={swatches ? 'catalog-swatches' : 'catalog-choices'}>{a.values.map(value => {
              const available = optionAvailable(data, selection, a.id, value.id)
              const name = catalogText(value.label, locale)
              return <label key={value.id} data-selected={selection[a.id] === value.id} data-disabled={!available} title={swatches ? `${name}${value.pantone ? ` · Pantone ${value.pantone}` : ''}` : undefined}>
                <input type="radio" name={`catalog-${a.id}`} value={value.id} checked={selection[a.id] === value.id} disabled={!available}
                  onChange={() => setSelection(prev => ({ ...prev, [a.id]: value.id }))} />
                {swatches ? <><span className="catalog-swatch" style={{ background: value.hex }} aria-hidden="true" /><span className="sr-only">{name}</span></> : <span>{name}</span>}
              </label>
            })}</div>
          </fieldset>
        })}
        <div className="catalog-selected">
          <p role="status">{variant ? <>{th ? 'สินค้าที่เลือก' : 'Selected'}: <strong>{data.model} / {picked?.map(p => p.value).join(' / ')}</strong></>
            : th ? 'เลือกสีและรูปแบบ แล้วกดสอบถามทาง LINE' : 'Pick a colour and format, then ask us on LINE.'}</p>
          {Object.keys(selection).length > 0 && <button type="button" className="catalog-reset" onClick={() => setSelection({})}>{th ? 'ล้างตัวเลือก' : 'Clear'}</button>}
        </div>
        <a className="catalog-enquire" href={lineEnquiryUrl(message)} target="_blank" rel="noopener noreferrer">
          {th ? 'สอบถามรายละเอียดสินค้าทาง LINE' : 'Ask about this product on LINE'}
        </a>
      </div>}
    </div>
  </div>
}
