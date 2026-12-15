# Price and floor-plan audit · 15 December 2026

## Can the prices support a purchase?

Use them for preliminary budgets and request current quotes before ordering. The public read returned 30 auto or confirmed observations across 15 materials, dated 9 February to 12 October 2026. Even the newest was 64 days old, outside the 30-day supplier window. No manual overrides or weekly rows were publicly visible. This check cannot establish what exists in private tables.

The [weekly run](https://github.com/Ngolo-kante/ZimEstimate/actions/runs/49424902526) completed with zero confirmed mappings, zero products priced and zero writes. The collector now warns when no mappings exist. The [admin review page](https://zimestimate.com/admin/price-matches) has suggestions for 17 of 30 materials. The other 13 need further sourcing. No mappings were approved or live prices changed during this audit.

The built-in catalogue provided 113 prices for 126 materials, dated 29 January through 6 November 2026. The BOQ uses reference pricing. Marketplace can prefer published observations. A synthetic 120 m² urban single-storey estimate with seven rooms, 3 m walls, common bricks and 42.5 cement priced all 96 material lines including optional items. Labour was excluded. Coverage does not establish accuracy.

Missing catalogue prices include cement-white, cement-ppc-surecem-325r, cement-ppc-supercast-high-strength, cement-khayah-mc-225, cement-khayah-watershield, cement-dangote-portland-325r, cement-dangote-portland-425n, stone-13mm, tile-fixings, tiles-harvey, truss-steel, cable-4 and cable-6.

## Priority supplier checks

These are advertised USD prices. Confirm specification, unit, stock and delivery before approving a match.

| Sample material spend | Catalogue unit price | Retail listing and decision |
|---|---|---|
| Cement $3,781.20 | $13.80 per 50 kg | [Supaset](https://www.zbms.co.zw/shop/building-materials/cement/supaset/) lists 42.5R at $16. Verify bag mass. |
| Kitchen units $2,997.50 | Project dependent | Obtain an itemised joinery quote. |
| Common bricks $2,564.32 | $0.11 each | [Red solid common](https://www.zbms.co.zw/shop/building-materials/bricks/solid-common/) lists $0.11. Resolve the catalogue cement brick description and sale unit first. |
| IBR $1,735.50 | $19.50 per 0.5 mm × 3 m sheet | [Galvanized IBR](https://www.zbms.co.zw/shop/roofing-materials/roof-coverings/sheets/galvanized/3-6m-12-feet-galvanized-ibr-steel-sheet/) lists $9 for 0.25 mm × 3.6 m. Removed this suggestion because length conversion cannot correct thickness. |
| Durawall $1,512 | $12 per 2.4 m panel | [Panel](https://www.zbms.co.zw/shop/precast-and-prestressed-concrete/durawall/panels/35cm-by-2-4m/) lists $4.60 for 35 cm × 2.4 m. Verify height and thickness. |

After owner confirmation, check the next weekly run for actual writes and inspect published units and dates.

## Plan checks

A roof plan area of 160 m² could override a stated 110 m² floor. The parser now excludes labelled non-house areas and prioritises explicit floor labels over generic area stamps. The perimeter fallback uses gross footprint. With 69.5 m² of detected rooms inside a stated 140 m² footprint, the assumed 1.4 to 1 rectangle is 14 m by 10 m with a 48 m perimeter.

These synthetic regression checks cover interpretation and arithmetic. Irregular buildings may have substantially different perimeters. Real scan accuracy remains unmeasured. Compare room areas, exterior lengths and openings against dimensioned drawings before relying on quantities.
