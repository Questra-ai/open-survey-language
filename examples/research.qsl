metadata {
  name = "Your ideal afternoon"
  locale = "en-US"
}

# Fixed illustrative membership. Block IDs identify individual tasks.
# No balanced design, randomization, estimation, or statistical claim.
maxdiffPick "MD_T01" {
  prompt = "Which features matter most and least to you?"
  instructions = "Think about an afternoon activity you would enjoy."
  leftLabel = "Most important"
  rightLabel = "Least important"
  items = [
    { value = "quiet", label = "A quiet place to unwind" },
    { value = "outdoor", label = "Time outdoors" },
    { value = "nearby", label = "Close to home" },
    { value = "smallgroup", label = "A small, friendly group" }
  ]
}

maxdiffPick "MD_T02" {
  prompt = "Which features would shape your afternoon?"
  leftLabel = "Most important"
  rightLabel = "Least important"
  items = [
    { value = "quiet", label = "A quiet place to unwind" },
    { value = "creative", label = "A chance to make something" },
    { value = "flexible", label = "A flexible start time" },
    { value = "outdoor", label = "Time outdoors" }
  ]
}

conjointPick "CBC_T01" {
  prompt = "Which afternoon activity would you choose?"
  instructions = "Imagine these are the only options available."
  profiles = [
    { duration = 30, setting = "park", price = 0 },
    { duration = 60, setting = "studio", price = 10 }
  ]
  includeNoneOption = true
  noneLabel = "I would choose neither activity"
  display = "card"
  # Tutorial-only metadata: actual QSL normally gets this from an upstream cross.
  # IDs match profiles by position; they are scoped to this fixed task.
  tutorial = {
    attributes = [
      { name = "duration", label = "Duration", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] },
      { name = "setting", label = "Setting", levels = [{ value = "park", label = "Outdoor park" }, { value = "studio", label = "Indoor studio" }] },
      { name = "price", label = "Price", levels = [{ value = 0, label = "$0 · free" }, { value = 10, label = "$10" }] }
    ]
    alternatives = [{ id = "CBC1_A", label = "Option A" }, { id = "CBC1_B", label = "Option B" }]
  }
}

conjointPick "CBC_T02" {
  prompt = "And which of these activities would you choose?"
  instructions = "Choose the option you would prefer, even if neither is perfect."
  profiles = [
    { duration = 60, setting = "park", price = 10 },
    { duration = 30, setting = "studio", price = 0 }
  ]
  includeNoneOption = false
  display = "table"
  tutorial = {
    attributes = [
      { name = "duration", label = "Duration", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] },
      { name = "setting", label = "Setting", levels = [{ value = "park", label = "Outdoor park" }, { value = "studio", label = "Indoor studio" }] },
      { name = "price", label = "Price", levels = [{ value = 0, label = "$0 · free" }, { value = 10, label = "$10" }] }
    ]
    alternatives = [{ id = "CBC2_A", label = "Option A" }, { id = "CBC2_B", label = "Option B" }]
  }
}
