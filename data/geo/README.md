# Algerian Wilayas & Communes Dataset

Copied from [`test-bit-sys/algeria-geo`](https://github.com/test-bit-sys/algeria-geo) at commit
`0440138d7148bcbd0e360bfe158b8535b46c66b1` (v1.3.0, 2026-12-22), MIT licensed
(see `LICENSE.algeria-geo`).

## Verified counts

| Entity | Count | Unique codes | Arabic (`name_ar`) | French (`name_fr`) |
|---|---:|---:|---:|---:|
| Wilayas | 69 | 69 | 69 non-empty | 69 non-empty |
| Communes | 1,541 | 1,541 | 1,541 non-empty | 1,541 non-empty |
| Dairas | 538 | 538 | 538 non-empty | 538 non-empty |

- Wilaya codes are contiguous `01`–`69` (2-digit ONS codes), including the 11 new
  wilayas `59`–`69`.
- Every commune references an existing wilaya (`wilaya_code`); all 69 wilayas have
  at least one commune (2–67 communes per wilaya, total 1,541).
- Every daira references an existing wilaya. **Gap:** the upstream `dairas.json`
  contains no daira with `wilaya_code = "16"` (Alger), although communes for
  wilaya 16 exist. This is an upstream data gap, not a parsing issue.
- Commune and daira codes are unique. Several commune names repeat across
  wilayas (e.g. `El Marsa`, `Aïn Beida`), so communes must be matched by code or
  by `(wilaya_code, name)`, not by name alone.

## Encoding

- JSON files: UTF-8 without BOM.
- CSV files: UTF-8 **with BOM** (`utf-8-sig`), so read them with `utf-8-sig`
  in Python when the first header name matters.

## Files

- `wilayas.json`, `communes.json`, `dairas.json` — normalized source JSON.
- `maps/algeria-69.svg`, `maps/algeria-69.geojson` — 69-wilaya boundary map assets.
- `exports/*.csv` — upstream CSV exports (wilayas, communes, dairas and the
  simplified 5-column commune table `algeria_communes_69_simple.csv`).
