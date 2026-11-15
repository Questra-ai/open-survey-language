# Inspiration

OSL was partly inspired by the gaps in existing survey-authoring languages and
tools. Many survey platforms describe a questionnaire in their own format:
platform-specific XML with embedded scripts, or a proprietary export format,
such as those of Decipher and Qualtrics. These formats serve their platforms,
but they share some limits for people who write and review surveys:

- A definition is tied to one platform and does not move to another.
- Content, presentation and procedural code are mixed in one document.
- References between questions are plain text, so a broken pipe or condition is
  usually found only by running the survey.
- The formats are hard to review in a pull request and hard for tools to check.

OSL answers these with one declarative language in which every element and
answer is typed, references are checked before the survey is fielded, and the
definition is independent of the respondent interface. See the
[specification goals](../spec/README.md#goals).

OSL is an independent project. It is not affiliated with or endorsed by any
survey platform, it claims no compatibility with their formats, and it does not
read or write them. Decipher and Qualtrics are trademarks of their respective
owners; they are named here only to describe the kind of format that motivated
this work.
