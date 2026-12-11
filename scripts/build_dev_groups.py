"""Draft catalog XML -> data/catalog/dev-groups.json for local `npm run dev` previews only.

Mirrors the shape of GET /wp-json/168-catalog/v1/groups. Forces visible=true so drafts render
locally; never upload this file. Usage: python scripts/build_dev_groups.py <catalog.xml> [...]
"""
import json, sys
import xml.etree.ElementTree as ET
from pathlib import Path

WP = '{http://wordpress.org/export/1.2/}'


def records(path):
    for item in ET.parse(path).getroot().find('channel').findall('item'):
        meta = {m.find(WP + 'meta_key').text: m.find(WP + 'meta_value').text for m in item.findall(WP + 'postmeta')}
        yield item.find(WP + 'post_type').text, item.find(WP + 'post_name').text, meta


def build(paths):
    groups, children = {}, []
    for path in paths:
        for kind, slug, meta in records(path):
            if kind == 'product_group':
                data = json.loads(meta['_168_catalog']); data['visible'] = True
                source = json.loads(meta.get('_168_source') or '{}')
                groups[meta['_168_import_key']] = {'id': 'dev-' + slug, 'slug': slug, 'modified': '',
                    'category_slug': meta.get('_168_category', ''), 'image': source.get('image_url', ''), 'catalog': data}
            else:
                source = json.loads(meta.get('_168_source') or '{}')
                children.append((meta['_168_group_key'], json.loads(meta['_168_variant']), source.get('show_on_web', True)))
    for key, variant, show in children:
        variant['visible'] = show
        groups[key]['catalog']['variants'].append(variant)
    return list(groups.values())


if __name__ == '__main__':
    out = Path('data/catalog/dev-groups.json')
    out.write_text(json.dumps(build(sys.argv[1:]), ensure_ascii=False, indent=2), encoding='utf-8')
    print('wrote', out)
