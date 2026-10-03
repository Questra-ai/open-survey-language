# Intentional errors: fix max, rename the second Q1, remove optional quotes.
manyOf "Q1" {
  prompt = "Pick activities."
  min = 2
  max = 1
  choices = [
    { value = 1, label = "Walk" },
    { value = 2, label = "Read" }
  ]
}

oneOf "Q1" {
  prompt = "Would you join?"
  optional = "true"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No" }
  ]
}
