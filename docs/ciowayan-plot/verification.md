# Registry verification and BigGIS workflow

## Verify changes since 2022

1. In [臺東地籍導航通](https://ttgis.taitung.gov.tw/m_public/), search 東河鄉 → 藍寶段 → 27, 28, 36 (then 26 and 38 if useful). Compare current parcel outline, area and available owner/management fields.
2. For reliable current registry information, request 第二類土地登記謄本 — 土地標示部 and 土地所有權部 — via [全國地政服務](https://www.land.nat.gov.tw/About) or the land office. Include 他項權利部 if registered third-party rights matter.
3. Also request <b>第二類地籍異動索引</b> for the same parcels; look for entries after 民國111年 (2022), and record the date, 登記原因, and 收件年字號. This records changes even if the current owner looks identical. [Taitung 地政電傳 system](https://pqt-taitungetw.land.nat.gov.tw/index.jsp) · [Official explanation of second-category change index](https://www.xinzhuang.land.ntpc.gov.tw/News_Content.aspx?n=8693&s=52902).
4. If a parcel was divided, merged or renumbered, follow the predecessor/successor references and obtain the latest 地籍圖; request 土地複丈 or registered survey documents if legal boundary accuracy is needed.
5. Check publicly available updates to management agreements or litigation separately from registry changes; these may not appear in the land register.

## Efficient BigGIS use

- Open [saved view](https://gis.ardswc.gov.tw/map/?share_frame=share_frame_1796055870909). Enable 111年度山坡地地籍圖 → 臺東縣 under 基礎圖層. Click directly inside a parcel to open 屬性資料, including 管理機關 and 登記面積.
- Right panel 圖層管理 → 向量圖層 → 111年度臺東縣地籍圖. Adjust 填滿透明度, keeping the outline visible. The default green fill is not ownership classification. Use current 地籍圖（國土測繪中心） as a geometry/number overlay.
- 公有土地（僅管理機關同意已開放者） is incomplete; absence of shading does not establish private ownership. 地號及土地利用查詢 failed during testing; use direct vector attributes instead.
- For bulk extraction: F12 → Network → Fetch/XHR, filter pbf, reload or toggle the layer, then Export HAR (sanitized). The downloaded HAR in this investigation contained the binary vector tiles. Do not share authentication headers or cookies.
- Save a map configuration using 網址分享.

The Taitung paid teletransmission system requires authentication; current parcel records were not retrieved.
