# Synthetic teaching profile. Startup validates every reachable dependent path.
metadata {
  name = "Connected QSL demo"
  locale = "en-US"
}
terminationReason "ineligible" {
  disposition = "screenOut"
}
terminationReason "inactive" {
  disposition = "screenOut"
}
terminationReason "finished" {
  disposition = "complete"
}

oneOf "Q1" {
  prompt = "Are you interested in local activities?"
  choices = [
    { value = true, label = "Yes" },
    { value = false, label = "No" }
  ]
}
terminate "EligibilityExit" {
  when = Q1.value == false
  code = "ineligible"
  message = "Thank you for your interest. This survey is for people interested in local activities."
}

manyOf "Q2" {
  prompt = "You answered ${Q1.selected.label}. Which activities have you tried?"
  min = 1
  max = 3
  choices = [
    { value = "walking", label = "Walking" },
    { value = "cycling", label = "Cycling" },
    { value = "reading", label = "Reading" },
    {
      value = "none"
      label = "None of these"
      exclusive = true
      terminate = {
        code = "inactive"
        message = "Thank you. No activity follow-up is needed."
      }
    }
  ]
}
# Equivalent named rule: the shortcut above runs first. Remove the choice's
# terminate object to demonstrate the same outcome through this predicate.
terminate "NoActivities" {
  when = contains(Q2.value, "none")
  code = "inactive"
  message = "Thank you. No activity follow-up is needed."
}

oneOf "Q3" {
  prompt = "Which of your selected activities is your favourite?"
  when = Q2.answered
  choices = {
    kind = "fromSelections"
    sourceName = "Q2"
    order = "sourceOrder"
  }
}
terminate "ThankYou" {
  code = "finished"
  message = "Thank you for sharing your favourite activity."
}
