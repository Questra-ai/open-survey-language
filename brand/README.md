# OSL logo

The OSL logo is built from Questra's own logo outlines ([source/questra-outlines.json](source/questra-outlines.json)), so it reads as a sibling of the Questra mark without copying it.

```sh
npm run brand            # regenerates the SVGs and osl-parts.json in brand/logo/
npm run brand -- --png   # also the PNGs (needs: npx playwright install chromium)
```

## Files (`logo/`)

| File                                      | Use                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `osl.svg` / `.png`                        | Slate letters on transparent, for light backgrounds                         |
| `osl-reversed.svg` / `.png`               | Chalk letters on transparent, for dark backgrounds                          |
| `osl-on-white.*`, `osl-on-slate.*`        | The same, with the background included                                      |
| `osl-mark.*`, `osl-mark-reversed.*`       | The radio-button O on its own: favicons, extension and app icons            |
| `osl-stacked.*`, `osl-stacked-reversed.*` | O / S / L spelling out Open / Survey / Language                             |
| `osl-parts.json`                          | The letters as separate SVG fragments and their positions, for animating it |

PNGs are 2000 px wide (the marks 1024 px), with transparent backgrounds except the `on-*` files.

## Construction

- **O**: Questra's Q ring with the tail replaced by a smooth inner arc, plus a filled centre, so it reads as a selected radio button. Three form rows cut into its left side exactly where the Q's do. Each row starts with a round radio dot where Questra's has a checkbox square.
- **S and L**: drawn to the Q's cap height (2.63–282.74 in Questra's units) and stroke (about 44.5). The S has flat, horizontally cut terminals like Questra's lowercase s. The L's outer corner is rounded to echo the O.
- **Spacing**: 18 units from O to S (round to round) and 30 from S to L, in line with Questra's own gaps (27 from e to s, 31 from Q to u).
- **Stacked lockup lowercase**:
  - Questra's u, e, r and a, as drawn.
  - Derived: n (u turned 180°), p (a mirrored, with a descender) and g (a with a descender hook).
  - New: v and y, as diagonals at the same stroke.

## Colours

| Role             | Hex       | Note                                                                                                |
| ---------------- | --------- | --------------------------------------------------------------------------------------------------- |
| Accent           | `#ff5099` | Questra coral `#ff505d` (hue 355°) shifted 20° toward magenta, at the same saturation and lightness |
| Letters on light | `#103743` | Questra slate                                                                                       |
| Letters on dark  | `#fcfcf5` | Questra chalk                                                                                       |

The S is a stroked path. Convert it to an outline in a vector editor if a tool needs filled shapes only.
