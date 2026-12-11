"""catalog-review.xlsx -> draft WXR for the 168 Flexible Catalog plugin. Read-only: no HTTP, no CMS writes.

Sheets used: รุ่นสินค้า (one row per model) and ตัวเลือก (one row per colour/format variation).
Colour/format English labels come from app/lib/catalog-labels.json, shared with the website.

Usage: python scripts/build_catalog_from_review.py --out outputs/catalog-review-YYYY-MM-DD
"""
from pathlib import Path
import argparse
import csv
import hashlib
import json
import re
import sys

import openpyxl

sys.path.insert(0, str(Path(__file__).parent))
from build_catalog_xml import make_xml  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
LABELS = json.loads((ROOT / 'app/lib/catalog-labels.json').read_text(encoding='utf-8'))
PRODUCT_TYPES = {'spout': ('จุกซองพลาสติก', 'Plastic Spout Cap')}
PILOT = 'HL096W'
# Suspected duplicates of HL086 (same pink spout/cap rows, hidden in the sheet): keep out of search.
NOINDEX = {'HL0865', 'HL0866'}
# Titles get " | 168 Innovative" from the site template; keep the rest short enough for results pages.
TITLE_MAX, DESC_MAX = 48, 155


def size_text(size, unit):
    size = text(size)
    return f'{size} {unit}' if size not in ('', '-', 'None') else ''


def seo_block(code, model_row, colours, forms):
    """Bilingual SEO title/description from facts only (code, size, material, colours, formats).
    Wording avoids manufacturing claims: 168 Innovative sources and supplies, it does not produce."""
    material = text(model_row['material'])
    size_th, size_en = size_text(model_row['size_mm'], 'มม.'), size_text(model_row['size_mm'], 'mm')
    n = len(colours)
    form_th = [f['label']['th'] for f in forms]
    form_en = [f['label']['en'] for f in forms]
    brush = any('แปรง' in f for f in form_th)
    kind_th = 'จุกซองพร้อมหัวแปรง' if brush else 'จุกซองพลาสติก'
    kind_en = 'Spout Cap with Applicator' if brush else 'Plastic Spout Cap'

    def fit(parts, limit):
        out = ''
        for part in parts:
            if not part: continue
            candidate = (out + ' ' + part).strip()
            if len(candidate) > limit: break
            out = candidate
        return out

    title_th = fit([kind_th, code, size_th, material, f'{n} สี' if n > 1 else ''], TITLE_MAX)
    title_en = fit([code, kind_en, size_en, material, f'{n} Colours' if n > 1 else ''], TITLE_MAX)

    use_th = 'สำหรับบรรจุภัณฑ์ลิปและมาสคาร่า' if brush else 'สำหรับซองบรรจุภัณฑ์เครื่องสำอาง'
    use_en = 'for lip and mascara packaging' if brush else 'for cosmetic sachets and pouches'
    facts_th = ' '.join(x for x in [f'ขนาด {size_th}' if size_th else '', f'วัสดุ {material}' if material else ''] if x)
    facts_en = ', '.join(x for x in [size_en, material] if x)
    colour_th = f'มี {n} สี' if n > 1 else f'สี{colours[0]["label"]["th"]}'
    colour_en = f'{n} colours' if n > 1 else colours[0]['label']['en'].lower()
    cta_th, cta_en = 'ขอตัวอย่างและใบเสนอราคาได้', 'Request samples and a quote.'
    desc_th = [f'{kind_th}รุ่น {code} {facts_th} {use_th}'.replace('  ', ' ').strip(),
               f'{colour_th} {len(forms)} รูปแบบ ({" / ".join(form_th)})' if len(forms) > 1 else f'{colour_th} แบบ{form_th[0]}',
               cta_th]
    desc_en = [f'{code} {kind_en.lower()}{", " + facts_en + "," if facts_en else ""} {use_en}.',
               f'{colour_en[0].upper() + colour_en[1:]}; {len(forms)} formats: {", ".join(f.lower() for f in form_en)}.' if len(forms) > 1
               else f'{colour_en[0].upper() + colour_en[1:]}, {form_en[0].lower()}.',
               cta_en]
    # Drop the format list first if the description runs long.
    if len(' '.join(desc_th)) > DESC_MAX: desc_th[1] = f'{colour_th} {len(forms)} รูปแบบ' if len(forms) > 1 else colour_th
    if len(' '.join(desc_en)) > DESC_MAX: desc_en[1] = f'{colour_en[0].upper() + colour_en[1:]}, {len(forms)} formats.' if len(forms) > 1 else ''
    # Still long (many formats): drop the call to action rather than cutting mid-word.
    if len(' '.join(desc_th)) > DESC_MAX: desc_th[2] = ''
    if len(' '.join(x for x in desc_en if x)) > DESC_MAX: desc_en[2] = ''
    return {'title': bi(title_th, title_en),
            'description': bi(' '.join(x for x in desc_th if x), ' '.join(x for x in desc_en if x)),
            'index': code not in NOINDEX}


def text(value):
    return '' if value is None else str(value).strip()


def rows(workbook, sheet):
    values = list(workbook[sheet].values)
    return [dict(zip(values[0], r)) for r in values[1:] if any(v is not None for v in r)]


def ascii_id(english, thai):
    slug = re.sub(r'[^a-z0-9]+', '-', english.lower()).strip('-')
    return slug or 'v-' + hashlib.sha256(thai.encode()).hexdigest()[:10]


def bi(th, en):
    return {'th': th, 'en': en}


def fix_en(description):
    # Source drafts say "1 colours" / "1 formats".
    return re.sub(r'\b1 (colour|format)s\b', r'1 \1', description)


def build(workbook_path, out):
    wb = openpyxl.load_workbook(workbook_path, read_only=True, data_only=True)
    models, options = rows(wb, 'รุ่นสินค้า'), rows(wb, 'ตัวเลือก')
    records, reviews, unknown = [], [], set()
    codes = [text(m['code']) for m in models]
    if len(codes) != len(set(codes)) or not all(codes): raise ValueError('Missing/duplicate model code')
    for m in models:
        code, slug, category = text(m['code']), text(m['slug']), text(m['category'])
        if category not in PRODUCT_TYPES: raise ValueError(f'No product type for category {category} ({code})')
        if not re.fullmatch(r'[a-z0-9-]+', slug): raise ValueError(f'Bad slug {slug!r} ({code})')
        variants = [o for o in options if text(o['code']) == code]
        if not variants: raise ValueError(f'No variations for {code}')

        specs = [{'label': bi('วัสดุ', 'Material'), 'value': text(m['material'])},
                 {'label': bi('ขนาด', 'Size'), 'value': f"{text(m['size_mm'])} mm"}]
        specs = [s for s in specs if s['value'] not in ('', ' mm')]

        colors, forms, children = {}, {}, []
        for o in variants:
            color, form = text(o['สี']), text(o['รูปแบบ'])
            if color not in LABELS['colors']: unknown.add(('colour', color))
            if form not in LABELS['forms']: unknown.add(('format', form))
            color_en = (LABELS['colors'].get(color) or [None, color])[1]
            form_en = LABELS['forms'].get(form, form)
            cid, fid = ascii_id(color_en, color), ascii_id(form_en, form)
            pantone = text(o['Pantone (แสดงบนเว็บ)']).upper()
            value = colors.setdefault(cid, {'id': cid, 'label': bi(color, color_en)})
            if re.fullmatch(r'\d{3,4}C', pantone) and 'pantone' not in value: value['pantone'] = pantone
            forms.setdefault(fid, {'id': fid, 'label': bi(form, form_en)})
            children.append((o, {'color': cid, 'form': fid}))
        combos = [json.dumps(c, sort_keys=True) for _, c in children]
        if len(combos) != len(set(combos)): raise ValueError(f'Duplicate colour/format combination in {code}')

        variable = len(variants) > 1
        if not variable:
            only = next(iter(colors.values())), next(iter(forms.values()))
            specs += [{'label': bi('สี', 'Colour'), 'value': only[0]['label']['th']},
                      {'label': bi('รูปแบบ', 'Format'), 'value': only[1]['label']['th']}]
        attributes = [] if not variable else [
            {'id': 'color', 'label': bi('สี', 'Colour'), 'values': list(colors.values())},
            {'id': 'form', 'label': bi('รูปแบบ', 'Format'), 'values': list(forms.values())}]
        payload = {'version': 1, 'model': code, 'kind': 'variable' if variable else 'simple', 'visible': False,
                   'name': bi(text(m['name_th (ร่าง)']), text(m['name_en (ร่าง)'])),
                   'description': bi(text(m['description_th (ร่าง)']), fix_en(text(m['description_en (ร่าง)']))),
                   'product_type': bi(*PRODUCT_TYPES[category]), 'sku': '' if variable else text(variants[0]['variation_id']),
                   'specs': specs, 'attributes': attributes, 'variants': [],
                   'seo': seo_block(code, m, list(colors.values()), list(forms.values()))}
        image = text(m['รูปเดิมใน WP'])
        key = 'group:' + code
        records.append({'key': key, 'type': 'product_group', 'slug': slug, 'title': payload['name']['th'] or code,
                        'category': category, 'payload': payload,
                        'source': {'workbook': 'catalog-review.xlsx', 'status': text(m['สถานะ']), 'review': text(m['ต้องตรวจ']),
                                   'image_url': image if image.startswith('https://') else '', 'drive': text(m['รูป Drive'])}})
        hidden = 0
        if variable:
            for o, opts in children:
                vid = text(o['variation_id'])
                show = text(o['แสดงบนเว็บ']) == 'ใช่'
                hidden += not show
                records.append({'key': f'variant:{code}:{vid}', 'type': 'product', 'slug': vid.lower(),
                                'title': f"{code} — {o['สี']} / {o['รูปแบบ']}", 'group_key': key,
                                'payload': {'id': vid, 'sku': vid, 'visible': False, 'options': opts, 'image': '', 'specs': []},
                                'source': {'show_on_web': show, 'review': text(o['ต้องตรวจ'])}})
        reviews.append({'code': code, 'slug': slug, 'kind': payload['kind'], 'variations': len(variants), 'hidden_variations': hidden,
                        'status': text(m['สถานะ']), 'image': 'WP' if image.startswith('https://') else 'MISSING',
                        'review_note': text(m['ต้องตรวจ'])})
    if unknown: raise ValueError('Add English labels to app/lib/catalog-labels.json: ' + ', '.join(f'{k} {v}' for k, v in sorted(unknown)))
    if len({(r['type'], r['slug']) for r in records}) != len(records): raise ValueError('Slug collision')

    out.mkdir(parents=True, exist_ok=True)
    make_xml(records).write(out / 'catalog-DRAFT.xml', encoding='utf-8', xml_declaration=True)
    pilot = [r for r in records if r['key'] == 'group:' + PILOT or r.get('group_key') == 'group:' + PILOT]
    make_xml(pilot).write(out / f'pilot-{PILOT}.xml', encoding='utf-8', xml_declaration=True)
    with (out / 'review-required.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(reviews[0])); writer.writeheader(); writer.writerows(reviews)
    summary = {'groups': len(reviews), 'simple': sum(r['kind'] == 'simple' for r in reviews),
               'variable': sum(r['kind'] == 'variable' for r in reviews),
               'variant_posts': sum(r['type'] == 'product' for r in records), 'xml_items': len(records),
               'missing_images': sum(r['image'] == 'MISSING' for r in reviews), 'published': 0}
    (out / 'validation-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))
    return records


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--workbook', type=Path, default=ROOT / 'data/catalog/catalog-review.xlsx')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    build(args.workbook, args.out)
