/**
 * DataType: the list shape of a choice question or grid, rebuilt by the
 * verifier from the element's own fields so that one walk checks the
 * choices, rows and columns of every kind.
 *
 * Discriminated by `kind`:
 *   - `radio`: one pick from a list of choices.
 *   - `checkbox`: several picks, with optional min/max.
 *   - `rank`: a ranking, with optional min/max.
 *   - `grid`: the rows and columns of `radioGrid`, `checkboxGrid`,
 *     `numberGrid` and `textGrid`; `columns` is absent on a grid with one
 *     cell per row.
 */
import type { ChoiceEntriesSource } from "./choice-source.ts";

export type DataType =
  | { kind: "radio"; choices: ChoiceEntriesSource }
  | {
      kind: "checkbox";
      choices: ChoiceEntriesSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "rank";
      choices: ChoiceEntriesSource;
      min?: number;
      max?: number;
    }
  | {
      kind: "grid";
      rows: ChoiceEntriesSource;
      columns?: ChoiceEntriesSource;
    };
