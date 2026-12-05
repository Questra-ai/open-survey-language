# `metadata` — Describe the study

[Specification overview](../README.md) · [Shared language rules](../language.md) · [Survey examples](../examples.md)

Names the study and its source locale, sets survey-wide respondent controls
(`progressBar` and `allowBack`), and words the built-in outcomes, in an
anonymous block.

## Fields

```hcl
metadata {
  name        = "Commuting habits"
  locale      = "en-GB"
  progressBar = { position = "top", showPercentage = true }
  allowBack   = true
  defaultOutcomes = {
    screenOut = { label = "Screened out", message = "Thank you for your time." }
    complete  = { message = "Thank you for completing the survey!" }
    overQuota = { message = "Thank you. We already have enough responses." }
  }
}
```

`name` is the study's name, [plain text](../language.md#plain-text) that can
be translated and is never piped. It is not an element name. `locale` is the source locale: the language the survey's text is
written in, `en-US` when left out. The target locales are those that have any
[translation](../language.md#translations). `progressBar` and `allowBack` are
optional [survey-wide controls](#progress-bar-and-navigation).
`defaultOutcomes` is optional and words the [built-in outcomes](#default-outcomes).

Like every element, it accepts [`annotations`](../language.md#annotations),
for survey-wide presentation data.

A survey has at most one `metadata` block, written at the top level. A second
one is an error, reported on that block; the first stays the survey's
metadata. A survey with none has no name, and its source locale is `en-US`.

```hcl invalid low
metadata {
  name = "Commuting habits"
}

metadata {
  name   = "Commuting habits, second wave" # error: a survey has one metadata block
  locale = "en-GB"
}
```

## Progress bar and navigation

Both `progressBar` and `allowBack` are optional: when omitted, the host uses
its own default.

- `progressBar` is `true` (show a progress bar), `false` (hide it), or an
  object `{ position, showPercentage }` that shows one with those options:
  - `position` is `"top"` or `"bottom"` (optional; omitted defers to the host).
  - `showPercentage` is `true` or `false` (optional; omitted defers to the host).
- `allowBack` is `true` (allow respondents to return to earlier pages) or
  `false` (disallow going back). An outer [`group`](group.md) or a
  [`page`](page.md) may override it for its own screens; see
  [back-navigation](../language.md#back-navigation).

```hcl
metadata {
  name        = "Commuting habits"
  locale      = "en-GB"
  progressBar = false
  allowBack   = false
}
```

```hcl invalid schema
metadata {
  name        = "Commuting habits"
  progressBar = { position = "left" } # error: position is "top" or "bottom"
}
```

## Default outcomes

`defaultOutcomes` gives the survey's wording for the
[built-in outcomes](outcome.md#built-in-outcomes). Its keys are `screenOut`,
`complete` and `overQuota`, each optional; any other key is an error, since
another way to end is a declared [`outcome`](outcome.md) with its own
wording. Each key takes two optional fields:

| Field     | What it is                                                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `label`   | A name for reporting the outcome. [Plain text](../language.md#plain-text): never piped and not translated, like an `outcome`'s `label`.                |
| `message` | The closing text the respondent reads. Content: it can pipe values, and it is translated, keyed `defaultOutcomes.<outcome>.message` under `@metadata`. |

A default message is the third choice for an exit's
[closing message](outcome.md#closing-message): an exit closes with its own
`message`, else the message of the declared outcome it ends with, else the
`defaultOutcomes` message for that outcome's disposition, else the host's own
wording. So `defaultOutcomes.screenOut.message` closes a terminate that names
no outcome, a choice that ends the survey with `terminate = true`, and a
declared outcome whose disposition is `screenOut` and that has no message of
its own. A respondent who finishes the survey reads
`defaultOutcomes.complete.message`, and one a quota ends reads
`defaultOutcomes.overQuota.message` unless the quota names a declared outcome
with a message.

```hcl invalid schema
metadata {
  name = "Commuting habits"
  defaultOutcomes = {
    qualityFail = { message = "Thank you." } # error: not a built-in outcome
  }
}
```

A translation file words a default message under `@metadata`, as it does the
`name`:

```json
{
  "format": "osl-translations/0",
  "locale": "fr",
  "translations": {
    "@metadata": {
      "name": "Habitudes de déplacement",
      "defaultOutcomes.screenOut.message": "Merci de votre temps."
    }
  }
}
```

## Outputs

None. Nothing reads `metadata` in an expression.

## Reference

- [Fields and mapping](../fields.md#metadata) and the
  [normalized schema](../schemas/metadata.json).
- [Resolving an exit's closing message](../../packages/osl-core/src/endings.ts).
- [all-resources.osl](../../examples/all-resources.osl) and
  [screening.osl](../../examples/screening.osl).
