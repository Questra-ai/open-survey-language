# Language lesson: inspect types, diagnostics and the compiled definition.
# The execution checkpoint validates and runs this connected flow.
metadata {
  name = "A connected authoring example"
  locale = "en-GB"
}

terminationReason "ineligible" {
  disposition = "screenOut"
  label = "Outside this example's eligibility"
}

oneOf "Eligible" {
  prompt = "Have you tried a local leisure activity?"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No" }
  ]
}

terminate "EligibilityExit" {
  code = "ineligible"
  when = Eligible.value == false
  message = "Thank you for your time."
}

manyOf "Activities" {
  prompt = "Which activities have you tried?"
  min = 1
  max = 3
  choices = [
    { value = "walking", label = "Walking" },
    { value = "cycling", label = "Cycling" },
    { value = "reading", label = "Reading" }
  ]
}

oneOf "Favourite" {
  prompt = "Which of your selected activities is your favourite?"
  when = Activities.answered
  choices = {
    kind = "fromSelections"
    sourceName = "Activities"
    order = "sourceOrder"
  }
}
