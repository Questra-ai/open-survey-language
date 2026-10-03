metadata {
  name = "A place for us"
  locale = "en-US"
}

matrix "ideas" {
  prompt = "Which ideas would you enjoy in your neighbourhood?"
  instructions = "Think about what you would personally use."
  rows = [
    { value = "garden", label = "A shared community garden" },
    { value = "repair", label = "A monthly repair workshop" },
    { value = "walk", label = "A weekly neighbourhood walk" }
  ]
  cols = [
    { value = false, label = "Not for me" },
    { value = true, label = "For me" }
  ]
  answer = { kind = "pickOne" }
  tags = ["presentation:swipe-cards"]
}

oneOf "updates" {
  prompt = "Would you like to hear about the next step?"
  choices = [{ value = true, label = "Yes" }, { value = false, label = "No" }]
}
