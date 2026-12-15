# Measured plan checks · 15 December 2026

Four public UK drawings were checked locally. We compared the app's deterministic text and image readers against printed labels. The two surveys come from one design practice. Both were inspected during development. These results measure label extraction on this sample only. They do not establish the accuracy of AI room geometry, scanned Zimbabwean plans, quantities or costs.

| Input | Reference | Correct before | Correct after |
|---|---|---:|---:|
| [Measured survey 2023](https://planningregister.cherwell.gov.uk/Document/Download?fileName=DDC-2023-890-001-Measured+Survey.pdf&imageId=153065&isPlan=True&module=PLA&planId=143065&recordNumber=162373) | 10 area stamps | 8 | 10 |
| [Measured survey 2022](https://planningregister.cherwell.gov.uk/Document/Download?fileName=DDC-2022-035+-+001+-+Measured+Survey.pdf&imageId=106357&isPlan=True&module=PLA&planId=96357&recordNumber=153910) | 15 area stamps | 11 | 15 |
| [Malcolm Jack, page 4](https://malcolmjack.co.uk/wp-content/uploads/2023/07/Property-Schedule-4.pdf#page=4) | 8 dimension pairs | 2 | 7 |
| [Jacobs Steel, page 4](https://media.onthemarket.com/properties/5166205/614744997/document-0.pdf#page=4) | 7 dimension pairs | 1 | 7 |

Survey scores count the correct space and exact area, allowing a shortened compound name in the baseline. Three cupboard stamps below the existing 1 m² threshold are excluded. Area stamps check a scan and do not establish room shapes.

Image scores require both dimensions in metres for the correct room. The brochures give approximate sizes. Before the fix three additional pairs were wrong because the reader interpreted fragments of feet and inches as metres. After the fixes all fourteen returned pairs matched. Later changes recovered four rooms:

- the kitchen, whose metric line had merged with the imperial line below it through a tall multiplication sign;
- the dining room, printed over two lines ("Dining" / "Room") with 2.91 m read as "291m";
- two bedrooms printed as "4.7m into bay x 3.6m".

A wall misread as one tall letter is now ignored when grouping words into lines.

The scores above use cropped plan regions. On the full uncropped pages, as a person would upload them, the second brochure read its bathroom as 8.4 × 6.5 m. OCR had returned "8'4 x 6'5" as "84x65", and putting the decimal points back produced a 55 m² room. That bathroom's real size then went to the dining room. Sizes printed as written are now paired first, and a size that needed a decimal point restored only goes to a room no written size claimed. Full pages now read 6 of 8 and 7 of 7 rooms correctly, up from 2 and 4, with none wrong. The first image still misses the bathroom because OCR never reads its name. Avoid treating an omitted room as zero cost.

## Real uploads · 15 December 2026

The private plan samples were checked locally: 60 unique files from 101 uploads (28 PDF, 18 JPG and 14 PNG). They have no reference sizes, so every output that changed was checked against the drawing. No files or their contents leave the machine.

- Only 11 of the 60 print room sizes or areas as labels. Most Zimbabwean plans give dimension chains along the walls (3850, 5190), which this reader does not use.
- One ArchiCAD sheet gave 36 "rooms" from its door and window schedule. Each opening's width × height was paired with the room name in the next row, for example "Kitchen 0.8 × 1.4" from a window. Eight or more sizes on one baseline are now treated as a schedule. That sheet now gives none, and a second sheet lost a garage door it had read as a 5.4 × 2.1 m garage.
- A simple four-room PDF went from 2 to 4 rooms read, all correct.
- Two images lost the stray "[" and "|" around room names.
- No other output changed, and none got worse.

## Dimension chains · 15 December 2026

About 20 of the 60 uploads print dimension chains along the walls; 9 of those are PDFs with a text layer, which is what this reads (`dimensionChains.ts`). Of the 28 PDFs, 18 give a drawing scale from their chains. The chains never add or remove a room. They only replace the AI reader's estimate of a side with the printed figure for it, when that figure is within 15 %. A room sized from them is marked "Scaled from drawing", for the person to check.

Two drawings were sized room by room by hand from their chains (11 rooms in all). The AI reader's rooms were simulated around those sizes, four times each:

| Reader's estimate | Sides set exactly | Left as estimated | Set to a wrong figure |
|---|---|---|---|
| About 10 % out | 66 of 80 | 14 | 0 |
| About 30 % out | 0 of 80 | 65 | 15 |

The 15 wrong sides took a neighbouring room's figure, which was nearer the poor estimate than the room's own. Ten of them moved towards the true size and five away. Chains of window positions, which have no wall thicknesses between their figures, are not used. A rotated plan or one whose figures are drawn at 45° gives no chains.

## Repeat locally

Save the linked PDFs in order as zim-survey.pdf, zim-survey2.pdf, zim-real1.pdf and zim-real2.pdf in a separate directory. Set PLAN_BENCHMARK_DIR to its absolute path. Render the brochure pages with Poppler. The tests crop out the plan regions because the app normally reads only page one. They run the production image preparation and Tesseract reader. The surveys use PDF.js text and viewport positions.

```sh
export PLAN_BENCHMARK_DIR=/path/to/drawings
for i in 1 2; do
  pdftoppm -f 4 -l 4 -singlefile -scale-to 2400 -png "$PLAN_BENCHMARK_DIR/zim-real$i.pdf" "$PLAN_BENCHMARK_DIR/zim-full$i"
done
npm run test:unit -- src/lib/vision/measuredPlans.test.ts
```

Without this variable, CI skips the four external cases and runs offline regression examples. Rendering differences can change OCR. No source drawings or customer records are included.
