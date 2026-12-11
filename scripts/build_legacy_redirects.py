"""Legacy `product` URLs -> new catalog-group URLs (301), for retiring the old WordPress products.

Inputs (snapshots, one GET each): data/catalog/source/legacy-products-*.json, product-categories-*.json
and catalog-review.xlsx. A legacy slug maps to the new model whose code appears in it as a whole token
(longest code wins); otherwise it falls back to its category page.
Outputs: data/catalog/legacy-redirects.json (read by next.config.ts) and a review CSV.

Only legacy products in --retire categories are redirected/hidden; other categories stay live until
their new catalog data is imported.

A model counts as a target only if it is published on the site (--published: a saved copy of
GET /wp-json/168-catalog/v1/groups). Unpublished models send their old URLs to the category page
instead of a 404; re-run after publishing more models to point those URLs at the product.

Usage: python scripts/build_legacy_redirects.py <legacy.json> <categories.json> --published <groups.json> [--retire all|spout,...] [--keep slug,...]
"""
import csv, json, re, sys
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent


def main(legacy_path, categories_path, retire, published_path, keep=frozenset()):
    legacy = json.loads(Path(legacy_path).read_text(encoding='utf-8'))
    cats = {c['id']: c['slug'] for c in json.loads(Path(categories_path).read_text(encoding='utf-8'))}
    wb = openpyxl.load_workbook(ROOT / 'data/catalog/catalog-review.xlsx', read_only=True, data_only=True)
    models = [(str(r[0]).strip(), str(r[2]).strip(), str(r[3]).strip()) for r in list(wb['รุ่นสินค้า'].values)[1:] if r[0]]
    by_len = sorted(models, key=lambda m: -len(m[0]))
    published = {g['slug'] for g in json.loads(Path(published_path).read_text(encoding='utf-8'))}
    unpublished = sorted(m[0] for m in models if m[2] not in published)
    models = [m for m in models if m[2] in published]
    by_len = sorted(models, key=lambda m: -len(m[0]))
    new_cats = {m[1] for m in models}
    redirects, review = [], []
    for p in legacy:
        cat = cats.get((p.get('product_category') or [0])[0])
        if not cat:
            review.append({'old': p['slug'], 'new': '', 'match': 'no category — unreachable, skipped'}); continue
        if p['slug'] in keep:
            review.append({'old': f'/categories/{cat}/{p["slug"]}', 'new': '', 'match': 'kept live (--keep)'}); continue
        if cat not in retire:
            review.append({'old': f'/categories/{cat}/{p["slug"]}', 'new': '', 'match': 'kept live (category not retired yet)'}); continue
        tokens = '-' + p['slug'].lower() + '-'
        hit = next((m for m in by_len if '-' + m[0].lower() + '-' in tokens), None)
        if hit and hit[2] == p['slug']:
            review.append({'old': p['slug'], 'new': f'/categories/{hit[1]}/{hit[2]}', 'match': 'same URL'}); continue
        # No new model: its category page, or the category index if that category has no new models yet.
        dest = f'/categories/{hit[1]}/{hit[2]}' if hit else (f'/categories/{cat}' if cat in new_cats else '/categories')
        redirects.append({'source': f'/categories/{cat}/{p["slug"]}', 'destination': dest})
        redirects.append({'source': f'/en/categories/{cat}/{p["slug"]}', 'destination': '/en' + dest})
        review.append({'old': f'/categories/{cat}/{p["slug"]}', 'new': dest, 'match': f'code {hit[0]}' if hit else ('category page (no new model)' if dest != '/categories' else 'category index (category has no new models yet)')})
    out = ROOT / 'data/catalog/legacy-redirects.json'
    out.write_text(json.dumps(redirects, ensure_ascii=False, indent=1), encoding='utf-8')
    with (ROOT / 'data/catalog/legacy-redirects-review.csv').open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=['old', 'new', 'match']); w.writeheader(); w.writerows(review)
    matched = sum(r['match'].startswith('code') for r in review)
    print(json.dumps({'legacy': len(legacy), 'to_product': matched, 'to_category': sum(r['match'].startswith('category') for r in review),
                      'unpublished_models_skipped': unpublished,
                      'kept_live': sum(r['match'].startswith('kept') for r in review),
                      'skipped': sum(r['match'].startswith(('no ', 'same')) for r in review), 'rules': len(redirects)}))


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('legacy'); parser.add_argument('categories')
    parser.add_argument('--published', required=True, help='saved JSON of /wp-json/168-catalog/v1/groups')
    parser.add_argument('--keep', default='', help='comma-separated legacy slugs to keep live (no redirect, not hidden)')
    parser.add_argument('--retire', default='all', help="comma-separated category slugs to retire, or 'all'")
    args = parser.parse_args()
    cats = json.loads(Path(args.categories).read_text(encoding='utf-8'))
    retire = {c['slug'] for c in cats} if args.retire == 'all' else set(args.retire.split(','))
    main(args.legacy, args.categories, retire, args.published, frozenset(filter(None, args.keep.split(','))))
