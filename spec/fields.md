# Field catalog — working draft 0.1.0

Generated from the shared schema; normative with spec/README.md. Do not edit manually.

## matrix

Single choice per stable row: answer is a row-ID-to-column-value map. Literal pickOne subset; server owns requiredness and offered values.

| Field        | Required | Contract                                                                                                                                                            |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tags         | no       | Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules. |
| prompt       | yes      | Respondent-facing question text. Literal string in this lesson.                                                                                                     |
| instructions | no       | Optional respondent-facing answering guidance.                                                                                                                      |
| optional     | no       | Boolean. Inputs require a response by default; true permits no answer.                                                                                              |
| section      | no       | Plain grouping label. Does not create a nested block.                                                                                                               |
| page         | no       | Plain page label. The teaching runtime presents one question per step.                                                                                              |
| rows         | yes      | 1–20 stable string row IDs and literal labels, in authored order.                                                                                                   |
| cols         | yes      | 2–6 unique typed column values. Swipe uses first=left, second=right, optional third=additional choice.                                                              |
| answer       | yes      | This lesson supports one offered column per row: { kind = "pickOne" }.                                                                                              |

## maxdiffPick

One fixed MaxDiff task. Pick distinct most/least item values; the block ID is the stable task ID. No design generation.

| Field        | Required | Contract                                                                                                                                                            |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tags         | no       | Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules. |
| prompt       | yes      | Respondent-facing question text. Literal string in this lesson.                                                                                                     |
| instructions | no       | Optional respondent-facing answering guidance.                                                                                                                      |
| optional     | no       | Boolean. Inputs require a response by default; true permits no answer.                                                                                              |
| section      | no       | Plain grouping label. Does not create a nested block.                                                                                                               |
| page         | no       | Plain page label. The teaching runtime presents one question per step.                                                                                              |
| items        | yes      | Literal fixed task membership: at least two { value, label } items with unique typed codes. Authored order is preserved.                                            |
| leftLabel    | yes      | Label for the most (best) selection.                                                                                                                                |
| rightLabel   | yes      | Label for the least (worst) selection. Must differ from leftLabel.                                                                                                  |

## conjointPick

One fixed CBC task. Choose a supplied profile ID, or an explicit none choice if enabled. No design generation or analysis.

| Field             | Required | Contract                                                                                                                                                                  |
| ----------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tags              | no       | Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules.       |
| prompt            | yes      | Respondent-facing question text. Literal string in this lesson.                                                                                                           |
| instructions      | no       | Optional respondent-facing answering guidance.                                                                                                                            |
| optional          | no       | Boolean. Inputs require a response by default; true permits no answer.                                                                                                    |
| section           | no       | Plain grouping label. Does not create a nested block.                                                                                                                     |
| page              | no       | Plain page label. The teaching runtime presents one question per step.                                                                                                    |
| profiles          | yes      | Literal full attribute maps, one per alternative, in fixed authored order. Values must be declared levels in tutorial.attributes.                                         |
| includeNoneOption | no       | Boolean. Adds an explicit none choice; different from an optional unanswered question.                                                                                    |
| noneLabel         | no       | Literal label for the configured none option. Requires includeNoneOption = true.                                                                                          |
| display           | no       | Layout: "card" (default) or "table". Both show every attribute and preserve the same answer meaning.                                                                      |
| tutorial          | yes      | Tutorial-only metadata: attributes with typed levels/labels, and alternatives with stable IDs/labels matched to profiles by position. This is not a production QSL field. |

## metadata

Survey envelope. An anonymous block with a name and locale.

| Field  | Required | Contract                                        |
| ------ | -------- | ----------------------------------------------- |
| name   | yes      | Human-readable survey title.                    |
| locale | no       | Locale label, such as en-US. Defaults to en-US. |

## oneOf

Single select: answer is one choice value (string | number | boolean).

| Field        | Required | Contract                                                                                                                                                                  |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tags         | no       | Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules.       |
| prompt       | yes      | Question text with scalar ${Earlier.value}, ${Earlier.selected.label} or ${Earlier.answered} slots. References must precede this input; server resolves plain text.       |
| choices      | yes      | Literal static choices, or fromSelections referencing an earlier manyOf. Inherited typed codes are checked statically; the server resolves the respondent subset.         |
| instructions | no       | Guidance text with the same checked scalar piping slots as prompt.                                                                                                        |
| optional     | no       | Boolean. Inputs require a response by default; true permits no answer.                                                                                                    |
| section      | no       | Plain grouping label. Does not create a nested block.                                                                                                                     |
| page         | no       | Plain page label. The teaching runtime presents one question per step.                                                                                                    |
| when         | no       | Boolean predicate over earlier answers. Supports .value, .answered, ==, !=, &&, \|\|, ! and contains(array, literal). Checked at startup and executed by the demo server. |

## manyOf

Multiselect: answer is an array of choice values. Use min/max for selection counts.

| Field        | Required | Contract                                                                                                                                                                  |
| ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tags         | no       | Teaching-only list of inert presentation strings. presentation:swipe-cards requests a compatible renderer; unknown tags do nothing. Never code or validation rules.       |
| prompt       | yes      | Question text with checked earlier scalar answer slots, e.g. ${Q1.selected.label}.                                                                                        |
| choices      | yes      | Static choices. Every value is a stable string, number or boolean code; label is display text.                                                                            |
| instructions | no       | Optional respondent-facing answering guidance.                                                                                                                            |
| optional     | no       | Boolean. Inputs require a response by default; true permits no answer.                                                                                                    |
| section      | no       | Plain grouping label. Does not create a nested block.                                                                                                                     |
| page         | no       | Plain page label. The teaching runtime presents one question per step.                                                                                                    |
| min          | no       | Minimum selections, a nonnegative integer. Defaults to 0; required-response behavior still applies.                                                                       |
| max          | no       | Maximum selections, a positive integer. Defaults to the available choice count.                                                                                           |
| when         | no       | Boolean predicate over earlier answers. Supports .value, .answered, ==, !=, &&, \|\|, ! and contains(array, literal). Checked at startup and executed by the demo server. |

## terminationReason

Canonical termination reason declaration; disposition controls the terminal packet.

| Field       | Required | Contract                                                                      |
| ----------- | -------- | ----------------------------------------------------------------------------- |
| disposition | yes      | Required by this bounded authoring profile: complete, screenOut or overQuota. |
| label       | no       | Optional literal label for the reason.                                        |

## terminate

Named termination declaration. References a declared terminationReason; an optional when predicate must be boolean.

| Field   | Required | Contract                                                                                                                                                                  |
| ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| code    | yes      | Quoted name of a declared terminationReason.                                                                                                                              |
| when    | no       | Boolean predicate over earlier answers. Supports .value, .answered, ==, !=, &&, \|\|, ! and contains(array, literal). Checked at startup and executed by the demo server. |
| message | no       | Optional literal closing message. No interpolation in this bounded profile.                                                                                               |
