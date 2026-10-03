maxdiffPick "MD_INVALID" {
  prompt = "Which feature?"
  leftLabel = "Most important"
  rightLabel = "Least important"
  items = [{ value = "quiet", label = "Quiet space" }, { value = "quiet", label = "Quiet again" }]
}

conjointPick "CBC_INVALID" {
  prompt = "Which option?"
  profiles = [{ duration = "30", setting = "park" }, { duration = 60, setting = "unknown" }]
  tutorial = {
    attributes = [
      { name = "duration", label = "Duration", levels = [{ value = 30, label = "30 minutes" }, { value = 60, label = "60 minutes" }] },
      { name = "setting", label = "Setting", levels = [{ value = "park", label = "Park" }, { value = "studio", label = "Studio" }] }
    ]
    alternatives = [{ id = "A", label = "Option A" }, { id = "A", label = "Option B" }]
  }
}
