# Ciowayan — cadastral data

Study area: 臺東縣東河鄉藍寶段, near 都蘭遺址. Core parcels 27, 28 and 36; 26 and 38 are adjacent 臺東農場 holdings, not a definitive boundary of Ciowayan.

![Focused parcel map](ciowayan_parcels_2022.svg)

## Files

| File | Purpose |
|---|---|
| [ciowayan_parcels_2022.geojson](ciowayan_parcels_2022.geojson) | 15 study parcels; WGS84 longitude/latitude; legal flags |
| [ciowayan_parcels_2022.csv](ciowayan_parcels_2022.csv) | Matching attribute inventory |
| [ciowayan_parcels_2022.svg](ciowayan_parcels_2022.svg) | Focused map derived from the captured geometries |
| [dulan_cadaster_2022.geojson](dulan_cadaster_2022.geojson) | 179 parcels from the local capture; optional context for visualizer |
| [dulan_cadaster_2022.csv](dulan_cadaster_2022.csv) | Context attribute inventory |
| [legal-context.md](legal-context.md) | Legal timeline, case findings, ownership routes and sources |
| [verification.md](verification.md) | BigGIS workflow and checking subsequent registry changes |

## Provenance and limitations

- Source: BigGIS 111年度山坡地地籍圖 → 臺東縣; **2022 snapshot**, captured 2026-11-30 from PBF vector tiles. Data are not a current registry extract.
- Dataset VA18153; example endpoint: https://compute.geodac.tw/vectortiles/shp/VA18153/18/113943/219336.pbf
- [Saved BigGIS view](https://gis.ardswc.gov.tw/map/?share_frame=share_frame_1796055870909). Section code VB0161 (alternative V070161).
- Stable join key: 段號, e.g. VB016100360000. 地號 is a string (including subdivisions). CSV includes a row index from the export; do not use it as an identifier.
- 登記面積 is the registered area in m²; captured_geometry_area_m2 is a reconstructed geometry measurement. Do not treat the latter as a surveyed legal boundary. Tile capture extent may clip context polygons.
- The geometry is reconstructed from vector tiles. The context file is a partial local capture, not an inventory of the entire estate.
- No private owner names or browser capture/HAR are included.

## Visualizer integration

Render the focused GeoJSON or the optional context file; color by `legal_flag` first, then `farm_managed` and `公私別`. The 2024 dispute flag is historical, not proof of a pending case. `entrusted_2023_gazette` is an administrative management flag, not a transfer of title. `no_specific_case_identified` means no case was identified in this research, not proof of no dispute. `ciowayan_scope` distinguishes core_disputed from adjacent_context. `current_status_verified: false` is intentional. Preserve source year and dates for newer evidence separately.

## Core and adjacent parcels

| 地號 | 登記面積 (m²) | 2022 管理機關 / 公私別 | Legal / administrative flag |
| --- | --- | --- | --- |
| **27** | 4,650 | 臺東農場 / 公 | Reported disputed in 2024 |
| **28** | 4,220 | 臺東農場 / 公 | Reported disputed in 2024 |
| **36** | 10,692 | 臺東農場 / 公 | Reported disputed in 2024 |
| **Core subtotal** | **19,562** | **1.9562 ha** | 27 + 28 + 36 |
| 26 | 34,060 | 臺東農場 / 公 | Named in 2023 entrusted-management gazette |
| 38 | 14,830 | 臺東農場 / 公 | No specific legal action identified |
| **Five-parcel subtotal** | **68,452** | **6.8452 ha** | Not a claimed Ciowayan boundary |

## Surrounding candidates

| 地號 | 登記面積 (m²) | 2022 classification |
| --- | --- | --- |
| 24 | 7,827 | 公 — 財政部國有財產署 |
| 39 | 3,125 | 私 |
| 39-1 | 3,180 | 私 |
| 39-2 | 3,180 | 私 |
| 39-3 | 3,125 | 私 |
| 40 | 390 | 私 |
| 41 | 729 | 公 — 財政部國有財產署 |
| 42 | 1,939 | 私 |
| 35-1 | 3,005 | 私 |
| 52-2 | 2,053 | 私 |

All 15 parcels are zoned 風景區 in the snapshot. Parcel 27 is classified 丙種建築用地; the other 14 are 農牧用地. State ownership (中華民國), managing authority (國軍退除役官兵輔導委員會臺東農場), and entrusted management by a community association are distinct.

For precise areas reported in the Control Yuan investigation (19,562.82 m² for 27/28/36) and legal interpretation, see [legal-context.md](legal-context.md). The rounded snapshot subtotal is 19,562 m².
## Plot planner

These files feed the planner at https://benaxiong.github.io/ciawolan/sim/plot/ (code in `simulator/plot/` and `simulator/src/plot/`). It reads the two GeoJSON files directly, so updating them updates the site. Core = `ciowayan_scope: core_disputed`; "maybe later" = other `farm_managed` parcels (26, 38). Slope lines come from `simulator/src/plot/terrain.json`, made by `scripts/plot_terrain.py`.
