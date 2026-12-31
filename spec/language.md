# Shared language rules

[Specification overview](README.md) · [Element reference](README.md#supported-element-types) · [Survey examples](examples.md)

This page defines the rules every OSL element shares. Each
[element page](README.md#supported-element-types) defines that element's
fields, outputs and further rules. The generated [field catalog](fields.md),
[expression reference](expressions.md), [dynamic-field inventory](dynamic-fields.json)
and [diagnostics](diagnostics.md) list the same contract field by field.

## Text and normalized form

A survey is one `.osl` file. Its syntax is HCL2: blocks, `key = value`
attributes, quoted strings and heredocs, lists, objects, numbers, booleans,
`null`, and `#`, `//` or `/* */` comments. Attributes obey HCL's newline
rules. Text that HCL accepts is not necessarily valid OSL: every block, field
and expression is also checked against the rules below.

Each top-level block is an element, and nothing else is written at the top
level: an attribute outside any element is an unknown attribute. A block's
type is the element's kind and its one quoted label is its name:

```hcl
number "age" {
  integer = true
  prompt  = "How old are you?"
}
```

`metadata { … }` is the one element without a name, and a survey has at most
one of it: a second `metadata` block is an error. A name starts with an
ASCII letter, holds only letters, digits and underscores, and is at most 64
characters. Names are unique across the file, including inside pages, groups
and loops. Names are case-sensitive: `Q1` and `q1` are two names, and a
reference resolves only to a name written exactly as it is declared, so
`q1.value` does not read `Q1`. A name and a choice value are stable
identities; a label is wording and is not an identity.

Some syntax inside an element is written as nested blocks without being an
element: a `quota`'s `cell` blocks. `page`, `group` and `forEach` hold
elements as nested blocks. A field the element does not have is an unknown
attribute, and a block type that is not an element is an unknown element.

A compiler turns the file into the normalized form: an ordered list of
elements, each an object with its `kind` and, when named, its `name`; the
elements nested in a `page`, `group` or `forEach` are its `body`. Each
element's JSON Schema in [`schemas/`](schemas/) describes its normalized form.
The serializer writes canonical HCL back from it; it does not keep comments or
the original layout.

## Elements, answers and outputs

An element has **fields**, which are written in its block, and **outputs**,
which other elements read in expressions. A question collects an answer and
exposes it as `value`; other elements expose what they have to offer: a
`choiceList` its `choices`, a `pick` the items it gave the respondent, a `quota` whether each cell is full. Each element page lists its
outputs, and that list is closed: reading any other member is an error.

| Answer                                             | Elements                                              |
| -------------------------------------------------- | ----------------------------------------------------- |
| One value of the element's type                    | `text`, `number`, `date`, `time`                      |
| A list of values                                   | `textList`, `numberList`                              |
| One choice value, or a list of them                | `radio`; `checkbox` (in pick order), `rank`           |
| A record keyed by row value                        | `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid` |
| The items picked as most and least                 | `maxdiff`                                             |
| The chosen profile                                 | `conjoint`                                            |
| Each unit's key mapped to the marker applied to it | `textHighlight`                                       |
| `{ id, seconds }`, a reference the host resolves   | `recording`                                           |
| Ordered follow-up questions and replies            | [aiFollowUp](elements/aiFollowUp.md)                  |
| The outputs it declares                            | `custom`                                              |
| A value supplied from outside, or worked out       | `param`, `var`                                        |

The other elements collect nothing: `metadata`, `page`, `group` and `forEach`
for structure, `display` for content, `choiceList` and `table` for data,
`pick` for giving items and research designs, and `skip`, `terminate`, `quota` and `outcome`
for routing and outcomes. `answered` is true once an answer (or an opt-out) is
submitted; `presented` is true when the element was shown. A question that
`autoSet` answers is answered without being presented. Every `page` and every
presented element also exposes `elapsedSeconds`: the seconds spent on that
screen from render to submission across visits, or `null` when it was not
presented or its screen has not been submitted.

### Presented wording

Each built-in question with a `prompt` field exposes `.prompt` as a string
or `null`. Capture the wording in the language shown, with piping and
conditional text resolved, before applying visual styling. Until the question
is shown the output is `null`, even if an automatic answer exists. Showing
the question again replaces that wording. Later edits to other answers or a
language change alone do not rewrite it. Each loop pass keeps its own wording.

A `custom` element keeps its declared outputs. An `aiFollowUp` records the
wording of each question in its own `.turns` list.

## Expressions and references

An expression is written where a field takes one (`when`, `expression`,
`choices`, a `validation` rule and the others the
[dynamic-field inventory](dynamic-fields.json) lists) and inside every `${…}`
slot of content. It is made of literals, element references and their
members, arithmetic, comparison and logical operators, conditional
expressions, lists and objects, indexing, splats, `for` comprehensions over
lists and objects, and calls to the functions of the
[expression reference](expressions.md). Nothing else is in scope: a name that
is not an element, a comprehension variable or `session` is an undeclared
identifier, and a call to a function the reference does not list is an
unknown function. Both are errors. A field holds exactly one expression: text
left over after it, other than space and comments, is an error too, and so
are two expressions joined by a comma (`a, b`, where a list is `[a, b]`) and
an assignment (`a = 1`, where a comparison is `a == 1`).

A function is called with the number of arguments its signature gives. An
argument the signature writes as keywords, such as the `"and" | "or"` of
`formatList` and the unit of `dateDiff`, is one of those keywords written
literally. The functions that take a regular expression (`regex`, `regexall`
and `replace`) read it in the [portable pattern subset](#patterns), and a
literal pattern outside the subset is an error; unlike a `pattern` field,
these functions look for a match anywhere in their text.

An argument has the type its signature gives. A list parameter, such as
`items` in `length(items: any[])` or both arguments of `containsAny`, given a
value whose type is known and is not a list (a number, text, true or false, a
choice or a record) is an error: `contains(Q1.value, [6, 98])` with `Q1.value`
a number is one, and `contains([6, 98], Q1.value)` is the call with a list
first. The second argument of `contains` is one item of its first: a list
there is an error unless the first argument is a list of lists. Each
argument of `sum`, `min` and `max` is a list or a number, and a value of
another known type there is the same error. A `for` reads a list or a record,
and a collection of another known type is the same error. A value whose type
is unknown, such as a cell of a table that does not declare its columns, is
not checked. A list function such as `top` gives a list whatever it was
given.

### True or false

`&&`, `||` and `!` take true or false and give true or false. So do the test
of a conditional `c ? a : b` and the `if` of a `for`, and a condition field
(`when`, a validation `expression`, `disabled` and the other fields the
[dynamic-field inventory](dynamic-fields.json) types as true or false) reads
its whole as true or false. A value there of a known type that is not
exactly true or false is an error: a number, text, a list, a choice, a
record or a date, and also a value that may be null, such as the answer of a
question whose choices are `true` and `false`, which is null until it is
answered. The languages OSL is written out in disagree on which of these
values read as true and on what `&&` and `||` give, so only true or false in
and true or false out reads the same everywhere. Test the value explicitly:

| The value is            | Read it as true or false with                    |
| ----------------------- | ------------------------------------------------ |
| true, false or null     | `agree.value == true`                            |
| text, a choice, a date  | `email.value != null`                            |
| a number                | `visits.value != null && visits.value != 0`      |
| a list                  | `owned.value != null && length(owned.value) > 0` |
| the match of `regex`    | `regex("@", email.value) != null`                |
| whether it was answered | `email.answered`                                 |

A value that is never null needs no `!= null` test: the `.selected` of a
`checkbox` is `[]` when unanswered, so `length(owned.selected) > 0` is
enough. `==` and `!=` give true or false whatever they compare,
null included: `null == null` is true and null equals no other value, so
`visits.value != 0` alone is true for an unanswered `visits`. `&&` reads its
right operand only when its left one is true, and `||` only when its left
one is false, so `owned.value != null && length(owned.value) > 0` never
reads the length of null. A `var` with a declared `type` holds null when its
expression gives null: the `.value` of a `type = "boolean"` var whose
expression reads an unanswered answer is true, false or null, and is tested
with `== true`.

`==`, `!=`, `<`, `<=`, `>` and `>=` compare two values of one type: text
with text, a number with a number, true or false with true or false. A
comparison of values whose types are known and differ, such as a number with
text, is an error: a number never equals text, and no order holds between
them. Null compares with anything. A cell of a table that declares its
`columns` has its column's type, as `rows`, `lookupRow` and `lookupRows` give
it. A `conjoint`'s `.value` is the number of the chosen profile, null when the
none option was chosen, so the none option is tested with `.none`, never by
comparing `.value` with text. Comparing it with `0` where the conjoint offers a
none option is a `medium` warning: a design may number a profile 0, but the none
option is never 0.

```hcl invalid low
table "stores" {
  rows    = [{ code = "n1", region = "North" }, { code = "s1", region = "South" }]
  columns = { code = "text", region = "text" }
}

radio "region" {
  prompt  = "Where do you live?"
  choices = [{ value = 1, label = "North" }, { value = 2, label = "South" }]
}

var "nearby" {
  expression = [for s in rows(stores) : s.code if s.region == region.value]
}
```

A comparison, `.answered`, `.presented`, `contains`, `containsAny`,
`containsAll` and every other function that gives true or false need no
test. A value whose type is unknown is not checked, so the rule cannot catch
it: a cell of a table that does not declare its columns is one, and so is a
value read from a file. Compare such a value explicitly as well.

A conditional chooses a value; `&&` and `||` never do. Write
`email.answered ? email.value : ""` to pipe an answer that may be missing,
`Q2.value != null ? Q2.value : []` for a list that may be null, and
`visits.value != null ? visits.value : 0` for a number. A `${…}` slot that
holds a conditional is kept as the template directive it stands for,
`%{if email.answered}${email.value}%{endif}`, and its test is checked like
any other. A branch that is `null` shows nothing in text, as `""` does.

### Reading an answer

An answer is always read through `.value`. An element's name on its own is
the element, not its answer, and a function never takes an element in place
of one: `Q1 == 1`, `contains(Q2, 3)` and `length(Q2)` are errors that say to
write `Q1.value` and `Q2.value`. The same holds for a `var` and a `param`, and
for an element read through a loop pass (`pass.rating.value`, not
`pass.rating`). An element with no value, such as a `custom`, is read only
through its members.

```hcl invalid low
radio "Q1" {
  prompt  = "Have you visited before?"
  choices = [{ value = 1, label = "Yes" }, { value = 2, label = "No" }]
}

display "welcomeBack" {
  content = "Welcome back."
  when    = Q1 == 1 # error: write Q1.value == 1
}
```

A name on its own is written in three places only, where it means the element
itself: a `forEach`'s name is the list of its passes; a `table`'s name is the
first argument of `lookup`, `lookupRow`, `lookupRows`, `column` and `rows`;
and an `outcome`'s name is the `outcome` of a choice's inline `terminate`
written in a list expression. A field that names an element, such as
`mark.outcome`, `terminate.outcome`, `quota.outcome` and `skip.to`, is a
reference written as the bare name, never a quoted string; it must name an
element of the right kind.

A list is not broadcast: do not write `Q1.selected.label` on a `checkbox`;
`[for c in Q1.selected : c.label]` (or the splat `Q1.selected[*].label`) reads
every label. The same holds for [every other list](#fields-of-a-value).

### Fields of a value

Only a record has fields to read, as in `customer.value.segment` where
`customer` holds a table's row. Text, a number, and true or false have none; a
date or a time is text, so it has none either. The one thing read from text
this way is its `length`. A list has only its `length` too: its entries may be
records, but the list is not one. Reading a field from a value that can only be
one of these is an error, as is reading a field that a known record does not
have. A value whose type is unknown is not checked.

A field read from a list whose entries do have it, such as `Q1.selected.label`,
is a warning, not an error: some hosts read it from every entry and others give
no value, so write which is meant. The verifier gives both ways to write it.

A `for` inside a `for` gives a list of lists, one inner list per outer entry, so
each entry read from it is a list. Read the inner entries with a second `for`,
or one of them by index:

```hcl
var "drinks" {
  expression = [for row in [1, 2] : [for code in [11, 12] : { row = row, code = code }]]
}

var "codes" {
  expression = [for d in drinks.value : [for e in d : e.code]] # not d.code: each d is a list
}
```

The `item` of a `forEach` over a list of lists, such as the profiles of each
choice task, is a list in the same way: write `task.item[0].number`, not
`task.item.number`.

The label of a chosen answer is read from `.selected`, as in
`region.selected.label`, because `region.value` is the choice's value alone.
When later expressions need several facts about one thing, store them together
as a record in a `var`:

```hcl
radio "when" {
  prompt = "When did you last visit us?"
  choices = [
    { value = 1, label = "Last Friday" },
    { value = 2, label = "Last Saturday" }
  ]
}

var "visit" {
  expression = when.value == 1 ? { label = "on Friday", weekend = false } : { label = "on Saturday", weekend = true }
}

number "spend" {
  prompt = "How much did you spend ${visit.value.label}?"
}

display "weekendHours" {
  content = "We open at 10 at weekends."
  when    = visit.value.weekend
}
```

Holding only the label loses the rest:

```hcl invalid low
radio "when" {
  prompt = "When did you last visit us?"
  choices = [
    { value = 1, label = "Last Friday" },
    { value = 2, label = "Last Saturday" }
  ]
}

var "visit" {
  expression = when.value == 1 ? "on Friday" : "on Saturday"
}

display "weekendHours" {
  content = "We open at 10 at weekends."
  when    = visit.value.weekend == true # error: visit.value is text
}
```

### Lists and wording

`concat` is the one function that joins lists, and its result keeps the type
of its items, so `choices = concat(brands.choices, [ … ])` is a list of
choices. `join(items, separator)` joins values mechanically, for a code
passed elsewhere. A list a respondent reads is written with
`formatList(items, "and")` or `formatList(items, "or")`: the host writes it
by the rules of the language the respondent is taking the survey in,
conjunction included, so "Acme, Bolt and Cask" reads "Acme, Bolt et Cask" in
French. No translatable wording sits inside a `${…}` slot, so a translation's
slots match its source and a translator never edits one.

`shuffle` puts a list in a random order for each respondent.
[Random orders](#random-orders) says when that order is kept and how to
record it.

### Dates and the session

Dates and times are ISO 8601 text without a time zone, as a `date` or `time`
answer holds them. `today()` is the current date at day precision
(`2024-05-31`), dates at the same precision compare directly, and
`dateDiff(a, b, unit)` counts whole `years`, `months` or `days` from `a` to
`b`.

`session` holds exactly five fields: `session.device.type` (`desktop`,
`tablet` or `mobile`), `session.device.os` and `session.device.browser` (the
operating system and browser families), `session.locale` (the language the
respondent is taking the survey in) and `session.elapsedSeconds` (the time
since the respondent started, measured by the host and including time away
from the screen). Reading anything else from `session`, or `session` or
`session.device` as a whole, is an error. Each host says which fields it can
honour. Comparing `session.device.type` with any other text, such as
`"smartphone"`, is a `medium` warning, since the device is never that; a phone
is `mobile`.

### Scope

Any element outside a loop may be read from anywhere outside a loop, before or
after it is written: what it holds at that point is whatever has been
answered. Inside a `forEach` body the loop's own [handle](#loops) and the
body's elements are in scope as well. A `validation` or `confirmation` rule
reads the element's own proposed answer through its name. A choice's `when` cannot depend on its
own question's answer. Unknown names, wrong member use, references to values
that cannot exist yet, and wrong argument counts and types are checked
wherever they can be decided from the text.

## Files

A survey never holds a file's bytes and never says where they are stored. It
names a file with the function `file(name)`, and the host that runs the survey
maps the name to the bytes it stores for that survey.

```hcl
display "welcome" {
  content = "![Our logo](${file("logo.png").url}) Welcome. Read the [terms](${file("terms.pdf").url})."
}
display "passage" {
  content = "${file("passage.txt").text}"
}
table "segments" {
  from = file("segments.csv")
}
```

- `file()` takes exactly one argument, a string literal.
- `file("name")` is a file, and a member says what is wanted from it:

  | Form                        | Gives                                    |
  | --------------------------- | ---------------------------------------- |
  | `file("logo.png").url`      | A URL the host supplies, possibly signed |
  | `file("terms.txt").text`    | The file's contents as text              |
  | `file("regions.json").json` | The file's contents parsed into values   |

  `.url` is for images, video, audio and links in content and for passing a
  file to a component; `.text` pipes a passage kept in a file; `.json` reads
  reference data or settings. A host sets a size limit for reading contents
  and may refuse a content read.

- A bare `file("name")` is written only as [`table.from`](elements/table.md),
  with a fixed name. There the host reads the file's bytes; the normalized
  element stores the name. The host, not the language, checks the file's type
  and contents. A bare `file(…)` anywhere else is an error that says to add a
  member.
- A name is 1 to 255 characters and contains no `\` and no control character.
  A name MAY be a path: segments separated by `/`, as in
  `file("images/logo.png")`. Every segment MUST be non-empty and MUST NOT be
  `.` or `..`, so a name never starts or ends with `/` and never climbs out of
  the survey's files. Names are compared exactly, as whole strings.

**Every file name is known statically.** A host can therefore list the files a
survey needs, and refuse to run a survey whose file is missing, before any
respondent arrives. The string literal may contain `${…}` slots only where
every name it can produce is known: a slot MUST be `<loop>.item.value` or
`<loop>.item.label` of an enclosing `forEach` whose `over` is a finite static
list (a literal list, a `choiceList`, the choices, rows or columns of a
declared element, a selection from them, or a comprehension or conditional
over those). The call then names one file per item, or per combination of
items when it uses the items of nested loops.

```hcl
choiceList "brands" {
  choices = [{ value = "acme", label = "Acme" }, { value = "zenith", label = "Zenith" }]
}
forEach "eachBrand" {
  over = brands.choices
  display "pack" {
    # pack-acme.png and pack-zenith.png
    content = "![${eachBrand.item.label}](${file("pack-${eachBrand.item.value}.png").url})"
  }
}
```

Any other argument is an error: a missing or extra argument, an argument that
is not a string literal (an answer, a supplied value, a calculation), a slot
that is not such an item member, a loop whose list is not finite and static
(one that depends on a `param`, or what a `pick` gives), a label that is
itself templated, or a resulting name that breaks the name rule. A lookup into
an inline `table` is not enumerated. A file that is named but absent is the
host's condition, not a language error: the language does not know which
files exist.

## Content markup

A content field (a prompt, instructions, a label, a message, `display.content`
and every other field the [dynamic-field inventory](dynamic-fields.json) lists
with kind `content`, translations included) holds
[CommonMark](https://spec.commonmark.org/) with `${…}` slots. Content carries
meaning and discrete formatting; layout belongs to whatever renders the
survey.

As in every HCL quoted string, `$${` and `%%{` write a literal `${` and `%{`:
`"Type $${name} here"` reads "Type ${name} here", and holds no slot. The
normalized form keeps content as written, escapes included, so whatever
renders it writes the literal text the escape stands for. The same holds for
a string choice `value` and an inline table cell: the normalized form keeps
`$${` and `%%{` in them as written, and whatever reads the value reads the
literal `${` and `%{` they stand for. An expression field written as a
quoted string with no slot, such as `default = "Costs $${amount}"`, holds
its text with the escapes decoded.

Because `$${` is the escape, a dollar sign cannot stand directly before a slot:
`"Cost $${price.value}"` reads "Cost ${price.value}" and shows no price. The
same goes for a per cent sign directly before a directive, `%{if …}`,
`%{else}` or `%{endif}`. Write the sign as a slot of its own, `${"$"}` or
`${"%"}`:

```hcl
number "price" {
  prompt = "What did the ticket cost?"
}

display "receipt" {
  content = "You paid ${"$"}${price.value}. Members save 5${"%"}%{if price.value > 100} and get a free drink%{endif}."
}
```

A per cent sign before a slot (`5%${price.value}`) and a dollar sign before a
directive (`US$%{if …}`) need nothing, because neither makes an escape.
Several signs can share a slot: `${"$$"}${price.value}`.

The normalized form keeps such a sign as its own slot wherever it would
otherwise make an escape with what follows it, and nowhere else. This includes
a sign at the end of a branch: a sentence with `${big.value ? "20%" : "10%"}`
in it holds `%{if big.value}20${"%"}%{else}10${"%"}%{endif}`. So in content
`$${` and `%%{` are always literal text, and any other `${` or `%{` always
opens a slot or a directive.

An expression field written as a quoted string with a slot or a directive, such
as `expression = "Cost ${"$"}${price.value}"`, is held between backticks, as
`` `Cost ${"$"}${price.value}` ``, with the same slots as content. A literal
`${` is held there as `\${`. A `%{` followed by `if`, `else`, `endif`, `for` or
`endfor` is always a directive; any other `%{` is literal text, and a literal
`%{if` is held as `${"%"}{if`.

Raw HTML is not part of content, with three exceptions for what Markdown
cannot express:

| Allowed                    | Meaning                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `<u>…</u>`                 | Underline. No attributes.                                                                                     |
| `<br>`                     | Line break (`<br/>` is accepted). No attributes.                                                              |
| `<span style="…">…</span>` | Text colour. Exactly one attribute, a quoted `style` holding only `color` and `background-color` declarations |

Any other HTML tag, attribute or style property, an HTML comment, a
declaration or a processing instruction is an error. A `<u>` or `<span>` MUST
be closed and properly nested. A style value is a plain colour (`red`,
`#c00`, `rgb(200, 0, 0)`): letters, digits and `# ( ) , . % / -` only. A tag
MUST NOT contain a `${…}` slot. Extensions to CommonMark, such as tables, are
not part of content.

The check skips `${…}` slots and `%{…}` directives, fenced code blocks and
code spans, backslash-escaped `<`, and autolinks (`<https://example.com>`). A
`<` that does not begin a tag (`3 < 5`) is text. A tag inside an indented
code block is still reported; use a fenced block.

The image form, `![alternative text](url)`, means "embed this file here",
whatever the file's type: an image, a video or an audio clip. The alternative
text belongs to the placement, not to the file. A link, `[text](url)`, offers
the file or page without embedding it.

```hcl
display "clip" {
  content = "Watch the clip, then answer.\n\n![A person opening the box](${file("unboxing.mp4").url})"
}
```

Producing what the respondent sees is the host's job. A host that renders
HTML maps content as CommonMark does, with these points fixed:

| Content                                  | HTML                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Paragraphs, separated by a blank line    | `<p>`                                                                               |
| `**strong**`, `*emphasis*`, `` `code` `` | `<strong>`, `<em>`, `<code>`                                                        |
| Headings, lists, block quotes, `---`     | `<h1>`–`<h6>`, `<ul>`/`<ol>`/`<li>`, `<blockquote>`, `<hr>`                         |
| Fenced or indented code block            | `<pre><code>`                                                                       |
| `[text](url)`, `<https://example.com>`   | `<a href="url">`                                                                    |
| `![alt](url)`                            | The file embedded by its type: `<img src alt>`, or `<video>` / `<audio>` with `src` |
| `<u>`, `<br>`, the restricted `<span>`   | Themselves                                                                          |
| A slot value                             | Text, escaped by the host; a slot never introduces markup                           |

### Plain text

Six fields hold **plain text**, not content: `metadata.name`, a
`placeholder`, the `prefix` and `suffix` of `number` and `numberGrid`, an
`outcome`'s `label` and a `label` in
[`metadata.defaultOutcomes`](elements/metadata.md#default-outcomes). Plain text is shown as written. It is not Markdown and it
is never piped: a `${…}` slot, a `%{…}` directive or a bare expression in it is
an error, because nothing would evaluate it. The escapes `$${` and `%%{` write
a literal `${` and `%{`. Wording that pipes a value belongs in a content field,
such as `prompt` or `instructions`.

```hcl invalid parse
text "city" {
  prompt = "Which city do you live in?"
}

number "rent" {
  prompt = "What is your monthly rent in ${city.value}?"
  suffix = "a month in ${city.value}" # error: plain text is not piped
}
```

## Choices and groups

`radio`, `checkbox` and `rank` share these rules; a grid's `rows` and
`columns` follow them too ([Grids](#grids)).

`choices` is a literal list or any expression that produces a list of
choices, and nothing else:

```hcl
checkbox "Q7" {
  prompt  = "Which of these brands have you heard of?"
  choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
}

radio "Q8" {
  prompt  = "Which of these brands did you buy most recently?"
  choices = concat(Q7.shown, [{ value = 97, label = "None of them", locked = true }])
}
```

A shared list is `brands.choices`; earlier picks are `Q1.selected`; a subset
is a `for` with a condition; extra choices are added with `concat`. The order
an earlier question showed its choices in is its `shown` output, so
`[for c in Q1.shown : c if contains(Q1.value, c.value)]` carries picks forward
in the order they were seen. A list read from an element keeps each entry's
settings.

An entry of a literal list is a choice or a group:

- A **choice** is the entry with a `value`: `{ value, label }`, plus optional
  `locked`, `when`, `otherSpecify` and `terminate`, and on a `checkbox`
  `exclusive`. A value is a string, a number or a boolean, written as it is:
  an expression, such as `value = city.value`, is an error.
- A **group** is `{ key, label, order, locked, choices }`. `key` is a quoted
  identifier (`key = "domestic"`), never an expression; it names the
  group and addresses its heading in a translation file; `label` is the
  heading; `choices` holds one or more choices. A group holds choices only,
  never another group.

```hcl
radio "Q2" {
  prompt = "Which brand do you buy most often?"
  order  = "rotate"
  choices = [
    {
      key     = "domestic"
      label   = "Domestic brands"
      order   = "shuffle"
      choices = [{ value = 1, label = "Acme" }, { value = 2, label = "Bolt" }]
    },
    { value = 99, label = "None of these", locked = true }
  ]
}
```

Choice values are unique across the whole list, groups included, by type and
value: `1` and `"1"` are different values, and `null` is never a value. Group
keys are unique. A key a choice or group does not have is an unknown
attribute. A choice or group written literally inside an expression, such as
the "None of them" above, takes exactly the settings a literal list takes,
written the same way: `locked`, `exclusive`, `otherSpecify` and `terminate`
as `true` or `false` (or the record `otherSpecify` and `terminate` allow), and
`when` as a condition. The `outcome` of its `terminate` is a reference to an
outcome, checked as on a literal list.

| Setting         | Meaning                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locked = true` | Keeps the choice in its written position when the list is reordered. On a group, keeps the whole group in place.                                                                                                                                                                                                                                        |
| `when`          | Shows the choice only while the condition holds. It cannot depend on the question's own answer.                                                                                                                                                                                                                                                         |
| `otherSpecify`  | `true` or `{ prompt, required }`: a write-in that accompanies the choice. When the choice is picked, the write-in must be filled in unless `required = false`; `true` and `{ required = true }` mean the same. Its text is read as `selected.otherText`.                                                                                                |
| `terminate`     | `true`, or `{ outcome, message }` with both fields optional: picking the choice ends the survey. `outcome` names an outcome as a reference; without it the exit ends with the built-in outcome `screenOut`. `message` replaces the closing message for this exit; it is content and is translated (`choices.<value>.terminate.message`). Not on `rank`. |
| `exclusive`     | On a `checkbox` only: the choice excludes every other pick. "Don't know" and "None of these" are written this way.                                                                                                                                                                                                                                      |

`order` is one of four values; without it the list is shown in the order
written:

| `order`        | The entries are shown                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `shuffle`      | In a random order chosen for each respondent.                                                                        |
| `alphabetical` | Sorted by their labels as the respondent reads them, in the language the respondent is taking the survey in.         |
| `rotate`       | In the written order, starting from an entry chosen for each respondent and wrapping around: A B C D may be C D A B. |
| `flip`         | In the written order or fully reversed, chosen for each respondent: A B C D or D C B A.                              |

`order` applies to the list it is written on: the question's `order` arranges
the top-level entries and moves a group as one unit; a group's `order`
arranges only its own choices. A group inherits nothing from the question.
Locked entries keep their written positions at both levels and the others are
arranged in the remaining positions, and choices never move between groups.

### Random orders

Every random order is drawn for each respondent: a question's or group's
`order`, a grid's `rowOrder` and `columnOrder`, a `group` with
`randomize = true`, and `shuffle`. It holds while the respondent moves
forward. What happens when they [go back](#back-navigation) depends on where
the order is written:

- **Written where it is shown** (one of the settings above, or a `shuffle` in
  the question's or loop's own list), the survey takes no position. The host
  may keep the order or draw a new one, as it normally does. An answer always
  belongs to the item it was given for, whatever place that item moves to.
- **Stored first**, as a `shuffle` in a [`var`](elements/var.md) or the items
  of a [`pick`](elements/pick.md), it is drawn once and kept for the whole
  session. Going back does not draw it again; a `var`'s order is worked out
  again only when going back changes the list it is drawn from. The element's
  `value` is the order, in the respondent's record like any other value.

Store the order when the study asks for the same order after going back, for
one order shared by several questions, or for a record of the order each
respondent was given. Here the rows and the loop use one stored order:

```hcl
metadata {
  name = "Coffee shops"
}

choiceList "shops" {
  choices = [
    { value = 1, label = "Acme" },
    { value = 2, label = "Bolt" },
    { value = 3, label = "Cask" }
  ]
}

var "shopOrder" {
  expression = shuffle(shops.choices)
}

radioGrid "Q1" {
  prompt  = "How often do you visit each shop?"
  rows    = shopOrder.value
  columns = [{ value = 1, label = "Never" }, { value = 2, label = "Sometimes" }, { value = 3, label = "Often" }]
}

forEach "shop" {
  over = shopOrder.value

  text "Q2" {
    prompt = "What do you think of ${shop.item.label}?"
  }
}
```

An entry that keeps its place is added after the draw:
`choices = concat(shopOrder.value, [{ value = 97, label = "None of them" }])`.
A `group` with `randomize = true` has no stored form, so a survey cannot
require that its order is kept.

A choice question has no opt-out field: "Don't know" or "Prefer not to say" is
a choice (with `exclusive = true` on a `checkbox`).

## Typed inputs and validation

The typed inputs collect one value whose type is the element:
[`text`](elements/text.md), [`number`](elements/number.md),
[`date`](elements/date.md) and [`time`](elements/time.md), and several
unlabelled answers of one type: [`textList`](elements/textList.md) and
[`numberList`](elements/numberList.md). Besides `prompt`, `instructions`,
`when`, `default`, `disabled`, `autoSet` and `optional`, each accepts:

- `placeholder`: [plain text](#plain-text) shown in an empty box. It is
  translatable and is not an answer.
- `optOut`: a list of `{ value, label }` entries, such as
  `[{ value = "dk", label = "Don't know" }]`. Ticking one clears the answer,
  skips validation and confirmation, and satisfies a required question; its value is recorded
  in the `optOut` output and `value` stays null. Values are unique, by type
  and value, as choice values are.
- `validation`, `confirmation` and `messages`, described below.

Simple limits are plain fields, and each applies only where this table
allows. A field on another element is an unknown attribute.

| Field                                         | `text`, `textList`, `textGrid` | `number`, `numberList`, `numberGrid` | `date`, `time` |
| --------------------------------------------- | ------------------------------ | ------------------------------------ | -------------- |
| `format`, `pattern`, `minLength`, `maxLength` | Yes                            | No                                   | No             |
| `min`, `max`                                  | No                             | Yes                                  | Yes            |
| `integer`                                     | No                             | Yes                                  | No             |
| `validation`, `confirmation`, `messages`      | Yes                            | Yes                                  | Yes            |

On a [grid](#grids) these fields apply to each cell. On the list forms they
apply to each answer. How many answers a list takes is `minEntries` and
`maxEntries`, on `textList` and `numberList` only: `maxEntries` is required
and `minEntries` defaults to 1. On `number`, `numberList` and `numberGrid`,
`min` and `max` are number literals. On `date` and `time` they are the
earliest and latest allowed values, each a literal or an expression. `format`
is one of `email`, `phone` and `url`; a host checks the answer is well formed
by its own rules and cannot ignore the field. A host that shows a `format` may
also help the respondent type it.

An input mask, the annotation [`"osl/mask"`](#keys), helps a respondent type
and never checks the answer; a rule about the answer is a `format` or
`pattern`. An element has a mask or a rule, never both: a mask can let a
respondent type something the rule then refuses. A mask together with `format`
or `pattern` is a `low` finding located at the mask, on a grid and a list as
on `text`.

`validation` is a list of rules, each `{ expression, message }` with an
optional `message`. Every element that has `validation` takes this one form.
The expression is boolean and reads the proposed answer through the element's
own name; on a list it reads the whole list. A rule with a message shows it
when the rule fails.

`confirmation` is a list of one-time soft prompts, each `{ when, message }`
with both fields required. Every question except `aiFollowUp` accepts it. Built-in limits and
`validation` run first; once the submission is valid, any unprompted
`confirmation` rule whose boolean `when` holds in the same proposed-answer
scope keeps the respondent on the screen and shows `message`. Resubmitting
does not prompt for an already-shown rule again; if the respondent edits the
answer and triggers a different rule that has not yet prompted, that rule
prompts once. Each message is translatable, keyed `confirmation.<n>.message`.

`messages` replaces the wording of a built-in failure: `required` (no answer;
on a list, fewer answers than `minEntries`), `range` (outside `min`/`max`),
`length` (outside `minLength`/`maxLength`) and `format` (failing `format` or
`pattern`). The typed inputs, the choice questions `radio`, `checkbox` and
`rank`, the four [grids](#grids), the research questions `maxdiff`,
`conjoint`, `textHighlight` and `recording`, and `custom` accept it. On
`checkbox` and `rank`, `range` is a number of picks outside their
`min`/`max`; on `textHighlight`, a number of marked units outside its
`min`/`max`; on `recording`, a length outside `minSeconds`/`maxSeconds`; on a
grid each element's page says what `range` covers. A `numberGrid` also takes
`sum`, for a row or column whose cells do not add up to its `rowSum` or
`columnSum`. An element accepts only the keys whose failure can occur on it,
and its page lists them; any other key is an error. When a key is left out,
the host uses its own wording. Each message is translatable, as
`messages.required` and so on.

### Patterns

`pattern` is a regular expression the whole answer must match, as if written
`^(?:pattern)$`. It is limited to the subset that every mainstream regular
expression engine reads the same way, so a pattern that verifies behaves the
same on every host:

- literals: any character except `\ ^ $ . | ? * + ( ) [ ] { }`, which are
  written escaped (`\.`); `/` may also be escaped;
- character classes: `.` and bracket classes such as `[a-z0-9]` and `[^,]`.
  In a class, `\`, `[` and `]` are written escaped, and so is `-` unless it is
  the first or last member; `^` may be escaped. Doubled `&&`, `--`, `~~` and
  `||` are not allowed in a class;
- anchors: `^` and `$`;
- groups: `( … )` and `(?: … )`;
- alternation: `|`;
- quantifiers: `*`, `+`, `?`, `{n}`, `{n,}` and `{n,m}`, with counts up to
  1000, each after something it can repeat.

Anything else is an error, in particular lookahead and lookbehind,
backreferences, named groups, inline flags, lazy and possessive quantifiers,
shorthand classes such as `\d`, `\w` and `\s` (engines disagree on whether
they match non-ASCII characters; write `[0-9]`), and escapes such as `\b`,
`\n` and `A`. In HCL a backslash inside a quoted string is itself
escaped: `pattern = "[0-9]+\\.[0-9]{2}"`.
A tab, a line break and a carriage return are written with the HCL escapes
`\t`, `\n` and `\r`, which put the character itself in the pattern as a
literal: `"[^ \t\n\r]+"` matches a run of characters with no space, tab,
line break or carriage return in it, such as a word. Written `"\\n"`, the pattern holds the escape
`\n` instead, which is outside the subset.

A pattern is fixed when the survey is written, and `$` is the end anchor and
`{` starts a count, so a `${…}` slot or a `%{…}` directive is never part of
one: either, or an expression written as the `pattern`, is an error. To match
the characters `$` and `{`, escape them: `pattern = "\\$[0-9]+"`.

### Initial values, editability and auto-set

Every question except `aiFollowUp`, `maxdiff`, `conjoint`, `recording`, `textHighlight` and
`custom` accepts `default`, `disabled` and `autoSet`. Each is an expression in
the ordinary scope.

```hcl
radio "returning" {
  prompt  = "Have you taken this survey before?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
radio "preference" {
  prompt = "Which option do you prefer?"
  choices = [
    { value = "a", label = "First option" },
    { value = "b", label = "Second option" }
  ]
  default  = "a"
  disabled = returning.value == true
}
```

- **`default`** produces the question's value type. The host evaluates it
  once, when an unanswered instance of the question is first shown, and fills
  the answer in with it. A default is a draft, not a submitted answer: it does
  not set `answered`, and `value` stays null until the respondent submits. A
  null result leaves the question empty; zero and false are values. A default
  is never applied again over an answer, including one the respondent cleared
  or opted out of: a retry, a resume or a revisit of the same question keeps
  what the respondent left, and a new loop pass starts afresh. The host checks
  a default against the question's type, choices, limits and `validation`
  before using it, and never turns an invalid default into an answer.
- **`disabled`** is boolean. True stops the respondent changing the answer,
  its write-ins and its opt-outs; false or omitted allows it. Disabling does
  not hide the question, clear or change its value, mark it answered, relax
  its requiredness or validation, or change its `when`. A required disabled
  question needs a valid initial value for the respondent to continue; one
  that is always disabled, with no default and no `autoSet` that can answer
  it, is an error. The host decides editability from its own state and refuses
  a change made while the question is disabled.
- **`autoSet = { when, value }`** skips and answers the question: when `when`
  holds, the question is not shown and its answer is `value`, evaluated in the
  same scope; otherwise it is shown as usual. An auto-set answer is `answered`
  and not `presented`. `value` must be a valid answer; a default is not used
  on that path. The question's own `when` gates both asking and automatic
  answering. For a list with one automatic choice and several askable choices,
  use `length(items.value) >= 1` on the question and
  `length(items.value) == 1` on `autoSet.when`.

A `param`'s `default` is the value used when nothing is supplied from outside;
it is not an initial answer, and a `param` has no `disabled`. A choice's
`locked` keeps the choice in place when the list is reordered and has nothing
to do with `disabled`.

## Grids

A grid asks one question across several rows. The element says what each row
holds, so the answer's type follows from it:

| Element                                    | Each row holds                 | Value for a row                     |
| ------------------------------------------ | ------------------------------ | ----------------------------------- |
| [`radioGrid`](elements/radioGrid.md)       | One pick from the columns      | A column value                      |
| [`checkboxGrid`](elements/checkboxGrid.md) | Several picks from the columns | A list of column values             |
| [`numberGrid`](elements/numberGrid.md)     | A number in each cell          | A record of numbers keyed by column |
| [`textGrid`](elements/textGrid.md)         | Text in each cell              | A record of strings keyed by column |

`rows` and `columns` are lists like a question's
[choices](#choices-and-groups): a literal list of entries and groups, or an
expression. An entry has a `value` and a `label`, and may be `locked` or shown
only `when` a condition holds; a row may also carry its own `leftLabel` and
`rightLabel`, and a `checkboxGrid` column may be `exclusive`. A column of a
`radioGrid` or `checkboxGrid` may carry `terminate` (`true` or
`{ outcome, message }`, both optional, as on a choice): a respondent who picks
that column in any row exits. A row never takes `terminate`. `rowOrder` and
`columnOrder` take the same four orders as a question's `order`. A
`numberGrid` or `textGrid` may leave out `columns`, so each row holds one
cell.

Answers are read by row value: `Q3.value["taste"]`, and on the two pick grids
`Q3.selected["taste"].label`. A "Don't know" on a pick grid is a column. A
`numberGrid` or `textGrid` may have one `optOut` for the whole question;
ticking it clears every cell. A card sort is a `radioGrid` or `checkboxGrid`
with the `osl/widget` annotation `cardSort`.

## Pages, groups and survey order

A survey's order is the order its elements are written in. There is no
ordering field.

1. **A page sits where its `page` block is written.** Moving the block moves
   the page and everything on it.
2. **A presented element written outside any page is a page of its own**,
   where it is written. The presented elements are the questions (`text`,
   `number`, `date`, `time`, `textList`, `numberList`, `radio`, `checkbox`,
   `rank`, `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid`, `maxdiff`,
   `conjoint`, `recording`, `textHighlight`, `aiFollowUp`, `custom`) and `display`.
3. **The elements of a page are shown in the order they are written in it.**

A [`page`](elements/page.md) holds questions, `display`, `var` and `group`. It
never holds another page, at any depth, nor a `forEach`, routing, or another
data, design or declaration element. A page with no element in it shows
nothing. Nesting in a page, a group or a loop never changes how an element is
referenced: names stay flat.

`mark`, `skip`, `terminate` and `quota` take effect where they are written: after the
positions before them and before the positions after them. A `skip` may name a
page and lands on it; a `skip` to an element nested in a page goes to that
page. Data elements (`param`, `var`, `pick`) and declarations (`outcome`,
`choiceList`, `table`, `metadata`) are not pages, and where they are written
does not change the order. The verifier judges reachability at positions: a
page written after an unconditional `terminate`, or inside the span an
unconditional `skip` passes over, is unreachable with everything on it, and a
page whose `when` is the constant `false` never shows.

A [`group`](elements/group.md) orders and conditions its children; it never
decides screens. Outside a page, each child is a position of its own, one
after another in the group's order: a question or `display` is a page of its
own, and a nested page is that page. Inside a page, all the children are on
that page. `randomize = true` shuffles the children for each respondent:
outside a page that shuffles their positions, so shuffling sections A, B and
C is a group of pages; inside a page it shuffles them within that screen, so
shuffling Q5 to Q7 on one screen is a page holding a group. The elements of a
page keep their written order unless a group shuffles them.

### Back-navigation

`allowBack` (`true` or `false`) may be written on `metadata`, an outer
`group`, and `page`. For any screen, the nearest setting wins: the `page`'s
own `allowBack`, else the innermost enclosing `group` that sets `allowBack`,
else `metadata.allowBack`, else the host's default. Writing `allowBack` on a
`group` nested inside a `page` is an error, because back-navigation applies to
a whole screen.

A screen whose effective `allowBack` is `false` disables going back from that
screen and acts as a one-way boundary: later screens, even when their own
effective `allowBack` is `true`, cannot navigate back onto or across a screen
whose effective `allowBack` was `false`. When a respondent goes back to an
earlier screen, previously submitted answers on revisited screens stay filled
in, and [stored orders](#random-orders) stay as they were drawn; if changing an answer alters
downstream `when`, `autoSet`, `skip` or `forEach` paths, any element skipped on
the new path resets to its unanswered, unpresented state.

### Loops

A [`forEach`](elements/forEach.md) repeats its body once per item of `over`
and sits where it is written. Each pass shows its body in order, each child a
position of its own, so a body that should share one screen nests a `page`.
Passes never share a page, so a loop is never inside a page.

The loop's name is the list of its passes. A pass has `item`, `index` and the
body's elements, each with all its members. Inside the body, `<loop>.item` and
`<loop>.index` are the current pass and the body's elements are read by name;
anywhere else a pass is read by index (`<loop>[0].rating.value`) or with a
`for` over the list, and body names are not in scope. An index that can fall
outside the list, and inside the body a read of the answers of a pass that
may come later, are errors unless guarded; the
[`forEach`](elements/forEach.md#indexes) page lists the guards.

## Routing and outcomes

A [`skip`](elements/skip.md) jumps forward to a later question, `display` or
`page`, named by reference (`to = Q9`). The elements it passes over are shown
only when its `when` is false (never, when it has no `when`), so every tool
derives their visibility the same way. A skip into, out of or within a `group`
whose order is randomized is an error, because "further on" has no fixed
meaning there.

An outcome is never required. Every survey has three
[built-in outcomes](elements/outcome.md#built-in-outcomes), each named after
its disposition: a `terminate` with no `outcome` ends with `screenOut`, a
respondent who finishes the survey without an earlier outcome ends with `complete`,
and a quota or terminate that names `overQuota` ends with `overQuota`. They
are never declared, and an `outcome` named after one is an error; their
wording, a `label` and a `message` for each, is given in
[`metadata.defaultOutcomes`](elements/metadata.md#default-outcomes). A
declared [`outcome`](elements/outcome.md) states its `disposition`
(`complete`, `screenOut` or `overQuota`) once, with a reporting `label` that
is not translated and the closing `message` the respondent reads, which is.

The respondent reads, in order: the exit's own `message`, on a
[`terminate`](elements/terminate.md) or on a choice's or pick-grid column's
inline `terminate`; else the message of the outcome the exit ends with, when
that outcome is declared; else the message `metadata.defaultOutcomes` gives
that outcome's disposition; else the host's own wording. A declared outcome
with no message of its own therefore closes with the default for its
disposition. A choice or a pick-grid column can end the survey the same way
as a terminate with its inline `terminate`.

A [`quota`](elements/quota.md) holds named `cell` blocks, each with a `when`
and a required `limit`, counting respondents who complete. With an `outcome`
whose disposition is `overQuota`, the built-in `overQuota` or a declared one,
a respondent who matches a full cell ends over quota with it and reads the
declared outcome's message, else the default `overQuota` message; without one, the quota counts but never ends anyone and
`<quota>.<cell>.full` can be read to route. A respondent who matches no cell
carries on, uncounted; a study that wants such respondents removed says so
with a `terminate`. A cell's `limit` is a fixed count or a percentage of another
cell's planned count. `<quota>.<cell>.limit` reads the resulting integer.
By default counts span the study. A quota's optional [calendar period](elements/quota.md#calendar-periods)
gives each period independent counts.

### Conditions the routing decides

Everyone who reaches an element has come through the routing before it, and
that routing says something about their answers. Below, everyone who picks 1
at `Q8` is sent on to `Q14`, so no one who reaches `Q9` picked 1; `Q8` is
required and asked of everyone, so everyone who reaches `Q9` picked 2, 3, 4
or 5, and the `when` on `Q9` hides no one.

```hcl
radio "Q8" {
  prompt = "How familiar are you with annuities?"
  choices = [
    { value = 1, label = "Not at all familiar" },
    { value = 2, label = "Slightly familiar" },
    { value = 3, label = "Somewhat familiar" },
    { value = 4, label = "Very familiar" },
    { value = 5, label = "Extremely familiar" }
  ]
}

skip "Q8ToQ14" {
  when = Q8.value == 1
  to   = Q14
}

checkbox "Q9" {
  prompt  = "Which of these features have you heard of?"
  choices = [{ value = 1, label = "Guaranteed income" }, { value = 2, label = "Tax deferral" }]
  when    = contains([5, 4, 3, 2], Q8.value) # warning: Q8ToQ14 skips everyone it would hide
}

display "Q14" {
  content = "Thank you. Now a few questions about saving."
}
```

The verifier reports such a condition as a warning at the condition, and names
the routing that decides it. `condition-always-true` is a condition that holds
for everyone who reaches it: a `when` that hides no one, a skip that always
jumps, a terminate that ends everyone who reaches it, a validation rule that
every answer passes, a confirmation rule that prompts on every answer. `condition-always-false` is one that holds for no one: an
element or page that is never shown, a skip that never jumps, a terminate that
never ends anyone, a validation rule that refuses every answer, a confirmation
rule that never prompts. Leave a
condition that is always true out; an element that is never shown is a mistake
in the condition or in the routing before it.

The routing that counts:

- a `skip` that a respondent falls through: its `when` was false for them;
- a `terminate` before the element, and a choice with `terminate` on a
  question before it: they ended everyone they would end;
- the `when` of the page and the groups the element is in;
- a required question with no `when`, asked on every path to the element: it
  was presented and answered, and a `radio`'s or `checkbox`'s value is not
  null when the question shows at least one choice without a `when`; a
  `display` with no `when` was presented.

Where paths meet, at a skip's destination or after a conditional page or
group, only what holds on every path counts. What is known about an answer
ends where that question is asked: the elements of a page say nothing about
each other, since they are answered together, and each pass of a loop starts
with nothing known about the loop's own elements. A question with `autoSet`,
`default` or `disabled` can hold an answer the respondent did not pick, so
nothing is known about it.

Only answers with a fixed set of values are decided: the choice values of a
`radio` and a `checkbox`, a row of a `radioGrid` or `checkboxGrid` read with
a literal key (when its rows and columns are written out), `answered`,
`presented`, and literal values. Everything else, such as text, numbers,
tables, files, params, vars, picks, earlier passes of a loop and `session`, is
unknown, and a condition whose result depends on something unknown is not
reported. So is a comparison of values of different types (`1` and `"1"`),
an order comparison of anything but numbers, and `contains` on a missing
answer. The verifier tries every combination of the answers the condition and
the routing read, up to 4,096 combinations; past that the condition is not
judged. A `checkbox` with _n_ choices has 2<sup>_n_</sup> + 1 possible
answers, so one with 12 choices is past the limit on its own. The work is
also capped for each condition, by the combinations times the length of the
condition and of the routing it is checked against, and for the survey as a
whole; routing past the first cap is not used, and conditions past the second
are not judged. A limit can only leave a condition unreported, never report
one. A condition that
is decided without any routing, such as a comparison with a value that is not
a choice, is left to the other checks.

## Research designs

A research design (the versions of a MaxDiff or a conjoint and the tasks in
each) is data, built before fielding and held in a
[`table`](elements/table.md#research-designs) whose columns include `version`
and `task`. The language never builds one. The table's `versions` lists the
design one version at a time; a [`pick`](elements/pick.md) from it
(`from = claimDesign.versions`) gives each respondent one version, and a
`forEach` over that version's tasks (`over = claimSet.value[0].tasks`) shows
one screen per task, a [`maxdiff`](elements/maxdiff.md) or a
[`conjoint`](elements/conjoint.md). A `pick` gives items by least fill unless
it says `method = "random"`, and an item's count rises the moment a
respondent is given it, so the counts include respondents who later drop out,
while a screen-out releases the item. The values in a design must be values the question
that shows them declares. Both rules bind whoever fields the survey; the
verifier reads only the survey's own text and never a design file.

## Annotations

Every element, `page`, `group`, `forEach` and `metadata` included, accepts an
optional `annotations` attribute: presentation data that a host may use to
show the element differently, or ignore.

```hcl
radio "chest" {
  prompt  = "How does the jacket fit across the chest?"
  choices = [
    { value = "tight", label = "Too tight" },
    { value = "right", label = "About right" }
  ]
  annotations = {
    "osl/widget"     = "dropdown"
    "acme/component" = "mannequin"
    "acme/options"   = { zone = "chest", mirrored = false }
  }
}
```

**An annotation never changes what OSL defines.** A host that ignores every
annotation still runs a valid survey that collects the same data. If the
survey's wording would be wrong when a host ignores a setting, the setting is
not presentation and MUST NOT be an annotation: a prompt that says "highlight
what you like in green" is only true if the pen is green, so a marker's colour
is a field of `textHighlight`. Annotations are not translated, so nothing a
respondent reads belongs in one; a placeholder, a label or a message is a
field of the element.

Syntax inside an element that is not itself an element (choices, rows,
columns, quota cells, conjoint attributes) does not take annotations;
`annotations` there is an unknown attribute. Annotations are not inherited:
an annotation on a group, loop or page says nothing about the elements inside
it.

Annotations never change values, validation, logic or the data contract. They
are invisible to expressions: no output member exposes them, and a reference
inside an annotation string is not a reference. They do not affect answer
shapes, requiredness, choices, defaults, editability, ordering, routing,
quotas, which page an element is on or timing, and a translation file cannot
address them. A host ignores the annotations it does not understand and
presents the element in its usual way.

### Keys

A key is a non-empty string, namespaced as `namespace/name`, for example
`acme/component`: two or more `/`-separated segments, each starting with a
letter or digit and continuing with letters, digits, `.`, `_` or `-`. The
namespace says who defines the meaning (a host, a team, a tool), so that
independent consumers do not collide. HCL requires quotes around a key that
is not a plain identifier, so namespaced keys are always quoted.

- **A namespace is recommended, not required.** A key without one is valid and
  kept; the verifier reports it as a warning.
- **Every namespace is open except `osl/`.** There is no registry of
  namespaces, and a key in any other namespace never produces a diagnostic.
- **`osl/` is reserved** for the keys this specification defines. Any other
  key under `osl/` is an error located at the key, so a typo such as
  `osl/widgets` is not silently ignored. The namespace is matched without
  regard to case: `OSL/widget` is in it too, and is an error.

| Key             | Value                                                                                | Meaning                                                                                                                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `osl/widget`    | A widget name, or an object such as `{ name = "cardSort", props = { columns = 2 } }` | The control a host should use to present the element, if it has one. A host without it presents the element in its usual way and collects the same data.                                                                                                                       |
| `osl/multiline` | `true`                                                                               | A paragraph-sized box for a text answer. The answer is the same string either way.                                                                                                                                                                                             |
| `osl/mask`      | A mask name, such as `"phone"`                                                       | Helps a respondent type, for example by adding dashes and spaces, and never checks the answer. The stored value is the unformatted one, so a mask never changes the data. A rule about the answer is a `format` or `pattern`, and an element has a mask or a rule, never both. |

Only the key is checked. The verifier never inspects the value of a defined
key, so widget and mask names are recommendations rather than a closed list.
These widget names are recommended, so that hosts offering the same control
call it the same thing; in the object form, `name` is the widget and `props`
holds its options:

| Name       | On                | Presentation                                     |
| ---------- | ----------------- | ------------------------------------------------ |
| `dropdown` | A single choice   | The choices in a drop-down list                  |
| `slider`   | A number          | A slider between the allowed minimum and maximum |
| `cardSort` | A grid of picks   | The rows as cards, sorted into the columns       |
| `card`     | Conjoint profiles | Each profile as a card                           |
| `table`    | Conjoint profiles | The profiles side by side in a table             |

A widget never adds a rule. A limit on how many cards a column of a card sort
takes is a field of the grid, because it is a rule about the answer.

### Values

A value is a JSON-compatible literal: string, number, boolean, null, list or
object, nested as needed. Values are not checked beyond that. They are not
expressions and are not interpolated: a bare expression
(`"acme/hint" = age.value`) is an error, and so is a string holding an HCL
template sequence (`${…}` or `%{…}`), because in HCL that syntax means
"evaluate this". The escapes `$${` and `%%{` write a literal `${` and `%{`. A
value that merely looks like an expression, such as `"age.value > 1"`, is an
ordinary string. Numbers are JSON numbers; an integer beyond the IEEE 754 safe
range loses precision and is written as a string.

A compiler keeps every annotation in the normalized element exactly as
written, after escapes are decoded, with object keys in code-unit order;
`annotations = {}` is kept as an empty object. Adding, changing or removing an
annotation changes nothing else in the normalized survey, and produces the
same verifier findings apart from those about its own key.

## Translations

A survey is written in one **source locale**, `metadata.locale` (`en-US` when
it is left out). Translations supply its human-readable text in other
**target locales**, one translation file per locale. The target locales are
the locales that have any translation; they are not declared in the survey.
A locale is a BCP 47-shaped tag (`fr`, `fr-CA`, `zh-Hant`), compared exactly
as written.

Text for a locale falls back to each parent obtained by removing the last
subtag (`fr-CA` → `fr`), then to the source text. With translations for `fr`
and `fr-CA`, the `fr` text serves every field `fr-CA` does not translate and
counts as translated for it.

### Human-readable fields

A field is translatable exactly when its schema marks it as human-readable:
**content** (prompts, instructions, labels, messages, display content: text
that can pipe values) or [**plain text**](#plain-text) without piping
(`metadata.name`, a `placeholder`, the `prefix` and `suffix` of `number` and
`numberGrid`). The
[dynamic-field inventory](dynamic-fields.json) lists every such field of every
element. A field with empty source text is not translated. Names, choice
values, expressions, annotations, an `outcome`'s `label` and a
`label` in `metadata.defaultOutcomes` are never translated.

| Elements                                              | Human-readable fields                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `metadata`                                            | `name`, per built-in outcome: `defaultOutcomes.<outcome>.message`                                                                                                                                                                                                                                                                    |
| Every question except `aiFollowUp`                    | `prompt`, `instructions`, `validation.<n>.message`, `confirmation.<n>.message`, `messages.<failure>`                                                                                                                                                                                                                                 |
| Typed inputs                                          | `placeholder`, per opt-out: `optOut.<value>.label`; on `number`, `prefix` and `suffix`                                                                                                                                                                                                                                               |
| `radio`, `checkbox`, `rank`, `choiceList`             | per choice: `choices.<value>.label`, `.otherSpecify.prompt`, `.terminate.message`; per group: `choices.<key>.label`                                                                                                                                                                                                                  |
| `param`, `var`                                        | per choice: `choices.<value>.label`                                                                                                                                                                                                                                                                                                  |
| `radioGrid`, `checkboxGrid`, `numberGrid`, `textGrid` | per row and column: `rows.<value>.label`, `rows.<value>.leftLabel`, `rows.<value>.rightLabel`, `columns.<value>.label`; per group: `rows.<key>.label`, `columns.<key>.label`; on the pick grids, `columns.<value>.terminate.message`; on `numberGrid` and `textGrid`, `optOut.<value>.label`; on `numberGrid`, `prefix` and `suffix` |
| `maxdiff`                                             | `mostLabel`, `leastLabel`, per item: `items.<value>.label`                                                                                                                                                                                                                                                                           |
| `conjoint`                                            | `noneLabel`, per attribute: `attributes.<name>.label`, `attributes.<name>.levels.<value>.label`                                                                                                                                                                                                                                      |
| `textHighlight`                                       | `text` (keeping its unit keys), per marker: `markers.<value>.label`                                                                                                                                                                                                                                                                  |
| `recording`                                           | per opt-out: `optOut.<value>.label`                                                                                                                                                                                                                                                                                                  |
| `custom`                                              | as every question; its `props` are expressions and are not translated                                                                                                                                                                                                                                                                |
| `display`                                             | `content`                                                                                                                                                                                                                                                                                                                            |
| `terminate`, `outcome`                                | `message`                                                                                                                                                                                                                                                                                                                            |

`page`, `group`, `forEach`, `skip`, `quota`, `table` and `pick` have no
human-readable fields.

A **field key** addresses one human-readable field of one element: the
field's path inside the element, with list entries addressed by identity, not
position. A choice, row, column, item, marker or level is addressed by its
`value` (`choices.weekly.label`, `columns.1.label`, `choices.true.label`),
even inside a group; a group by its `key` (`choices.domestic.label` is the
group's heading); a conjoint attribute by its `name`
(`attributes.price.levels.10.label`); any other list entry by its zero-based
index (`validation.0.message`). A value is written as its string form, so `1`
and `"1"` give the same key; when two fields of one element would share a key
the element is an error and those fields are not translatable until the values
differ.

Choices that come from a `choiceList` are translated on the `choiceList`, not
on each question that uses it. A choice or group written literally inside a
list expression, such as the "None of them" in
`concat(Q7.shown, [{ value = 97, label = "None of them" }])`, is addressed by
the key it would have in a written-out list (`choices.97.label`,
`choices.97.terminate.message`), and so are literal entries in a grid's
`rows` and `columns`, a `maxdiff`'s `items` and a `conjoint`'s `attributes`
and `levels` (`items.9.label`, `attributes.price.levels.399.label`). Only text
written as a plain string is translatable there.

### Translation files

A translation file is a JSON document for one target locale, keyed by element
name and then by field key. Its name ends in `.translations.json`, for example
`survey.de.translations.json`.

```json
{
  "format": "osl-translations/0",
  "locale": "de",
  "source": "en",
  "translations": {
    "@metadata": { "name": "Aktivitäten vor Ort" },
    "frequency": {
      "prompt": "Wie oft nehmen Sie an Aktivitäten vor Ort teil?",
      "choices.weekly.label": "Jede Woche",
      "choices": { "rarely": { "label": "Selten" } }
    }
  }
}
```

| Member         | Required | Meaning                                                                                            |
| -------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `format`       | yes      | Exactly `osl-translations/0`: the format's name and its major version                              |
| `locale`       | yes      | The target locale this file supplies                                                               |
| `source`       | no       | The source locale the text was translated from; a mismatch with `metadata.locale` is a warning     |
| `translations` | yes      | Object of element name → field key → translated text; nested objects are equivalent to dotted keys |

The anonymous `metadata` block uses the element key `@metadata`. Nested
objects are equivalent to dotted keys: `"choices": { "walking": { "label":
"Marche" } }` and `"choices.walking.label": "Marche"` are the same entry. The
complete schema is [translation-file.json](schemas/translation-file.json).

`format` ends in the major version of the translation file format, a bare
non-negative integer: `osl-translations/0`. There is no minor version, patch
version or suffix: `osl-translations/0.1` and `osl-translations/v0` are
malformed. A reader MUST accept every file of a major version it supports,
MUST ignore members it does not recognise, MUST treat an absent optional
member as absent, and MUST NOT guess at a file of a major version it does not
support. A writer MUST NOT rely on a reader understanding an optional member.
An entry for an element or field the survey does not have is not an unknown
member: it is an orphaned entry, reported as a warning.

Any number of files combine into one catalog. Files apply in the order given,
each overriding earlier entries for the same locale, element and field key, so
**a later file takes precedence over an earlier one**. An entry with empty text
is ignored.

### Translated text

Translated text is content: Markdown with `${…}` slots, checked for its
[markup](#content-markup) and the [files](#files) it names like any other
content. It MUST keep the same set of `${…}` references as its source; they
are compared as expressions, so spacing, order and repetition do not matter,
and a translation that adds, drops or changes a reference is an error, because
it would change what is piped. A slot that is exactly one read of a file, such
as `${file("logo.png").url}`, is not compared, so a locale can show its own
file. Neither is a slot that holds only a constant, such as the sign in
`${"$"}${price.value}`, so a translation can put the sign where its language
wants it. Quoted text that itself has a slot or a directive is not a constant,
and is compared:

```json
{
  "welcome": {
    "content": "![Notre logo](${file(\"logo-fr.png\").url}) Bienvenue, ${firstName.value}."
  }
}
```

A translated [highlight passage](elements/textHighlight.md) MUST keep the same
set of unit keys as its source; a missing or extra key is an error that names
the unit. Plain text has no slots, so its translation has none.

### Translation diagnostics

| Condition                                                                 | Level   | Located at                   |
| ------------------------------------------------------------------------- | ------- | ---------------------------- |
| **Missing**: a target locale lacks a translation for fields of an element | warning | the element                  |
| **Orphaned**: an entry names no element, or no human-readable field of it | warning | the translation file by name |
| **Mismatched references** or highlight unit keys                          | error   | the translation file by name |
| A file for the source locale                                              | warning | the translation file         |
| A file's `source` differs from `metadata.locale`                          | warning | the translation file         |
| Two fields of an element share a field key                                | error   | the element                  |

A locale translated on some elements and missing on others is reported once
per element and target locale, naming the fields. A survey under translation
therefore still verifies. Without translation files no translation diagnostic
is produced.

## Verification and conformance

Verification is conservative static analysis of the survey's text: it is not
an execution of every path, a quota service, or proof that every expression
succeeds for every respondent. Supplied values, stored files, quota counts and
the counts behind a `pick` are the host's at run time. The [diagnostics](diagnostics.md)
page lists the levels and how editors show them.

A conforming tool uses the mappings, schemas and rules of this specification
and reports diagnostics with their source ranges. JSON Schema describes the
normalized form; the element pages and this page add the rules a schema cannot
express. Where this prose and the reference implementation disagree, that is a
defect to fix in both together.
