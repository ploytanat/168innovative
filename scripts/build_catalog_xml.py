"""Read-only XLSX -> draft WXR for 168 Flexible Catalog. No HTTP, deletes or CMS writes.

Requires openpyxl for typed reading only. Source workbooks are never saved.
"""
from pathlib import Path
import argparse
import collections
import csv
import hashlib
import json
import re
import xml.etree.ElementTree as ET
import openpyxl

WP = 'http://wordpress.org/export/1.2/'
ET.register_namespace('wp', WP)


def text(value):
    return '' if value is None else str(value)


def bilingual(th='', en=''):
    return {'th': th, 'en': en}


def table(workbook, sheet):
    rows = list(workbook[sheet].values)
    return [dict(zip(rows[0], row)) for row in rows[1:] if any(v is not None for v in row)]


def unique(rows, key):
    values = [row[key] for row in rows]
    if not all(values) or len(values) != len(set(values)):
        raise ValueError(f'Missing/duplicate {key}')


def add(node, name, value=''):
    element = ET.SubElement(node, '{' + WP + '}' + name[3:] if name.startswith('wp:') else name)
    element.text = str(value)
    return element


def make_xml(records):
    root = ET.Element('rss', version='2.0'); channel = add(root, 'channel')
    add(channel, 'title', '168 Catalog — REVIEW DRAFTS')
    add(channel, 'link', 'https://wb.168innovative.co.th')
    add(channel, 'description', 'Review required. Hidden drafts. Import with 168 Flexible Catalog preview.')
    add(channel, 'language', 'th'); add(channel, 'wp:wxr_version', '1.2')
    add(channel, 'wp:base_site_url', 'https://wb.168innovative.co.th')
    add(channel, 'wp:base_blog_url', 'https://wb.168innovative.co.th')
    for i, record in enumerate(records, 1):
        item = add(channel, 'item')
        add(item, 'title', record['title']); add(item, 'wp:post_id', i)
        add(item, 'wp:post_name', record['slug']); add(item, 'wp:post_type', record['type'])
        add(item, 'wp:status', 'draft'); add(item, 'wp:post_parent', 0)
        add(item, 'wp:comment_status', 'closed'); add(item, 'wp:ping_status', 'closed')
        meta = {'_168_import_key': record['key'], '_168_source': record['source'],
                '_168_catalog' if record['type'] == 'product_group' else '_168_variant': record['payload']}
        if record['type'] == 'product_group': meta['_168_catalog_visible'] = '0'
        if record.get('category'): meta['_168_category'] = record['category']
        else: meta['_168_group_key'] = record['group_key']
        for key, value in meta.items():
            m = add(item, 'wp:postmeta'); add(m, 'wp:meta_key', key)
            add(m, 'wp:meta_value', json.dumps(value, ensure_ascii=False, separators=(',', ':')) if isinstance(value, (dict, list)) else value)
    ET.indent(root)
    return ET.ElementTree(root)


def build(master_path, original_path, out):
    master = openpyxl.load_workbook(master_path, read_only=True, data_only=True)
    original = openpyxl.load_workbook(original_path, read_only=True, data_only=True)
    groups, variants, samples = (table(master, s) for s in ('Product_Groups', 'Product_Variants', 'Sample_Inventory'))
    unique(groups, 'Model key'); unique(variants, 'Variant ID'); unique(samples, 'Sample ID')
    group_ids = {g['Model key'] for g in groups}; variant_ids = {v['Variant ID'] for v in variants}
    for v in variants:
        if v['Model key'] not in group_ids: raise ValueError('Orphan variant')
    source_rows = {s.title: list(s.values) for s in original}
    for sample in samples:
        if sample['Variant ID'] not in variant_ids: raise ValueError('Orphan sample')
        row = source_rows[sample['Source sheet']][int(sample['Excel row']) - 1]
        for key, index in [('Raw code', 2), ('Material raw', 4), ('Detail raw', 5), ('Pantone raw', 6), ('Size raw', 7), ('Sample qty', 8)]:
            if text(sample[key]).strip() != text(row[index]).strip():
                raise ValueError(f'Source mismatch {sample["Sample ID"]}: {key}')
    source_refs = collections.Counter()
    sample_map = {s['Sample ID']: s for s in samples}
    for v in variants:
        refs = [s.strip() for s in text(v['Sample IDs']).split(',') if s.strip()]
        for ref in refs:
            if ref not in sample_map or sample_map[ref]['Variant ID'] != v['Variant ID']: raise ValueError('Sample/variant relationship mismatch')
            source_refs[ref] += 1
    if set(source_refs) != set(sample_map) or any(c != 1 for c in source_refs.values()): raise ValueError('Samples not reconciled exactly once')
    digest = hashlib.sha256(Path(master_path).read_bytes()).hexdigest()
    records, reviews = [], []
    raw_keys = [('Raw detail', 'รายละเอียดต้นฉบับ', 'Source detail'), ('Pantone raw', 'Pantone', 'Pantone'), ('Material raw', 'วัสดุ', 'Material'), ('Size raw', 'ขนาดต้นฉบับ', 'Source size')]
    for g in groups:
        model = text(g['Model key'])
        candidates = [v for v in variants if v['Model key'] == model]
        if len(candidates) != g['Variant count']: raise ValueError(f'Variant count mismatch {model}')
        tuples = [tuple(text(v[k]) for k, _, _ in raw_keys) for v in candidates]
        if len(tuples) != len(set(tuples)): raise ValueError(f'Ambiguous duplicate combination {model}')
        key = 'group:' + model
        slug = re.sub(r'[^a-z0-9-]+', '-', model.lower()).strip('-')
        # Non-Latin model codes retain identity in metadata; URL gets a deterministic hash.
        if not slug: slug = 'model-' + hashlib.sha256(model.encode()).hexdigest()[:12]
        slug = 'catalog-' + slug
        common = [k for k, _, _ in raw_keys if len({text(v[k]) for v in candidates}) == 1]
        specs = [{'label': bilingual(th, en), 'value': text(candidates[0][k])} for k, th, en in raw_keys if k in common and text(candidates[0][k]) not in ('', '-')]
        variable = len(candidates) > 1
        attrs = []
        if variable:
            # Do not promote color/form *suggestions* into confirmed facts. A composite
            # source option preserves each actual candidate; admin can refine after review.
            values = []
            for v in candidates:
                label = ' · '.join(text(v[k]) for k, _, _ in raw_keys if text(v[k]) not in ('', '-'))
                values.append({'id': v['Variant ID'], 'label': bilingual(label, label)})
            attrs = [{'id': 'source_option', 'label': bilingual('รายละเอียดตัวเลือก', 'Option details'), 'values': values}]
        payload = {'version': 1, 'model': model, 'kind': 'variable' if variable else 'simple', 'visible': False,
                   'name': bilingual(text(g['Name TH approved']), text(g['Name EN approved'])), 'description': bilingual(),
                   'product_type': bilingual(), 'sku': '', 'specs': specs, 'attributes': attrs, 'variants': [],
                   'seo': {'title': bilingual(), 'description': bilingual(), 'index': False}}
        source = {'workbook_sha256': digest, 'model_raw': g['Raw codes'], 'review_required': True,
                  'candidate_ids': [v['Variant ID'] for v in candidates], 'raw_candidates': candidates}
        records.append({'key': key, 'type': 'product_group', 'slug': slug, 'title': model, 'payload': payload, 'source': source})
        reviews.append({'model': model, 'kind': payload['kind'], 'candidate_count': len(candidates), 'name': 'REQUIRED', 'category': 'REQUIRED', 'media': 'UNVERIFIED', 'options': 'REVIEW', 'visibility': 'HIDDEN'})
        if variable:
            for v in candidates:
                variant = {'id': v['Variant ID'], 'sku': '', 'visible': False, 'options': {'source_option': v['Variant ID']}, 'image': '',
                           'specs': [{'label': bilingual(th, en), 'value': text(v[k])} for k, th, en in raw_keys if k not in common and text(v[k]) not in ('', '-')]}
                records.append({'key': 'variant:' + model + ':' + v['Variant ID'], 'type': 'product', 'slug': slug + '-' + v['Variant ID'].lower(), 'title': model + ' — ' + v['Variant ID'], 'payload': variant, 'group_key': key, 'source': {'candidate': v, 'review_required': True}})
    if len({(r['type'], r['slug']) for r in records}) != len(records): raise ValueError('Slug collision')
    out.mkdir(parents=True, exist_ok=True)
    make_xml(records).write(out / 'catalog-REVIEW-DRAFT.xml', encoding='utf-8', xml_declaration=True)
    pilot = [r for r in records if r['key'] == 'group:HL096W' or r.get('group_key') == 'group:HL096W']
    make_xml(pilot).write(out / 'pilot-HL096W-REVIEW-DRAFT.xml', encoding='utf-8', xml_declaration=True)
    with (out / 'review-required.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(reviews[0])); writer.writeheader(); writer.writerows(reviews)
    # Internal sample inventory is intentionally separate, never included in public catalog XML.
    with (out / 'sample-inventory-INTERNAL.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(samples[0])); writer.writeheader(); writer.writerows(samples)
    summary = {'groups': len(groups), 'candidate_variants': len(variants), 'simple_groups': sum(r['kind']=='simple' for r in reviews),
               'variable_groups': sum(r['kind']=='variable' for r in reviews), 'child_variant_posts': sum(r['type']=='product' for r in records),
               'xml_items': len(records), 'sample_rows': len(samples), 'source_rows_reconciled': len(source_refs), 'master_sha256': digest,
               'review_required': True, 'published': 0, 'media_downloads': 0}
    (out / 'validation-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))
    master.close(); original.close()
    return records, summary


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--master', type=Path, required=True); parser.add_argument('--original', type=Path, required=True); parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args(); build(args.master, args.original, args.out)
