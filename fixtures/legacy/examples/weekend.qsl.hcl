metadata {
  name = "Weekend plans"
  locale = "en-US"
}

oneOf "Q1" {
  prompt = "Where would you spend a free afternoon?"
  choices = [
    { value = 1, label = "At a park" },
    { value = 2, label = "At a museum" },
    { value = 3, label = "At home" }
  ]
}

manyOf "Q2" {
  prompt = "Which activities would you enjoy?"
  instructions = "Choose one or two."
  min = 1
  max = 2
  choices = [
    { value = "walking", label = "Walking" },
    { value = "cycling", label = "Cycling" },
    { value = "reading", label = "Reading" },
    { value = "none", label = "None of these", exclusive = true }
  ]
}

oneOf "Q3" {
  prompt = "Would you like to do this again?"
  choices = { kind = "static", choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No" }
  ] }
}
