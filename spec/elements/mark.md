# `mark` — Record an outcome and continue

[Specification overview](../README.md) · [Shared language rules](../language.md)

A mark records the respondent's official [outcome](outcome.md) as soon as execution reaches it.
It takes effect after the preceding page is submitted and before the next page opens.
The respondent continues without seeing a closing message or an extra screen.

```hcl
number "age" {
  prompt = "How old are you?"
}

mark "coreComplete" {
  outcome = complete
}

text "feedback" {
  prompt   = "Anything else you would like to share?"
  optional = true
}
```

Here a respondent who closes the survey on the feedback question already counts as complete.
The recorded outcome persists when the respondent closes or resumes the survey. Reaching the
same mark again or finishing normally counts the respondent once. An explicit exit with the
same outcome ends navigation with its usual closing message and keeps that single count.

## Fields

- `outcome` is required. Write the bare name of a built-in or declared outcome. Its disposition determines how the respondent counts.
- `when` is an optional boolean expression. When it is false the survey continues with the respondent's outcome unchanged. Omitting it marks everyone who reaches this position.
- Like other elements, a mark accepts [annotations](../language.md#annotations).

## Outputs

A mark exposes no expression members.

[Fields and mapping](../fields.md#mark) · [Normalized schema](../schemas/mark.json)
