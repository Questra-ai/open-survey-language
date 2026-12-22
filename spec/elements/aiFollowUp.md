# `aiFollowUp` — Ask about a previous answer

[Specification overview](../README.md) · [Shared language rules](../language.md)

The host generates an open-ended question in response to what the respondent
said. For example, if the respondent says an ad felt staged, the follow-up
might ask which part gave that impression.

```hcl
text "reaction" {
  prompt = "What did you think of the ad?"
}

aiFollowUp "details" {
  question  = reaction.prompt
  answer    = reaction.value
  objective = "Understand what shaped the respondent's reaction."
  maxTurns  = 2
}

display "thanks" {
  when    = length(details.turns) > 0
  content = "Thank you for the additional feedback."
}
```

## Fields

`question` and `answer` are required string expressions describing the
exchange to follow up on. They may use literals, piping or earlier outputs,
including [presented wording](../language.md#presented-wording). They need
not come from the same element. The optional string expression `objective`
guides the follow-up and can include further context. Without it the goal is
general elaboration. These are expressions, so their literal text has no
separate translation keys.

`maxTurns` is a positive integer, defaulting to 1. It counts only generated
questions. The host may stop when the objective is met, including before the
first turn. Each subsequent question takes the earlier replies into account.
Skip the exchange if `when` is false or either required input resolves to
null or blank text. Each displayed question requires a reply unless
`optional` is true. If the respondent skips a reply, end the exchange.

The host provides generation and reports unsupported behavior when it cannot
do so. If generation times out, continue the survey with the turns already
shown. Keep the original answer unchanged.

## Outputs

- `turns` is the ordered list of follow-ups shown, empty if none were shown.
  Each entry contains `question` (the exact wording shown) and `answer`
  (the submitted string or null while unanswered or skipped).
- `presented` is true if at least one follow-up was shown.
- `answered` is true if at least one reply was submitted.
- `elapsedSeconds` follows the [usual screen timing rules](../language.md).

## Reference

[Fields and outputs](../fields.md#aifollowup) · [Normalized schema](../schemas/aiFollowUp.json) · [Output schema](../outputs/aiFollowUp.json)
