---
name: deep-research
description: "A question needs many sources: comparing tools, surveying options, or tracing a behavior across docs, code and issues."
---

# Deep research

1. **Split the question** into 2 to 5 sub-questions that can be answered on their own. Name the versions, platforms and dates that change the answer.
2. **Start one worker per sub-question** on the `opus` model, with one `group` name for all of them. If you cannot delegate, research the questions directly and skip step 3. Write each task message so it stands alone: the sub-question, why it matters, what to leave out, and that it edits nothing. Ask it to count a claim only once `web_fetch` read it on the page that owns it, and to answer in under 1000 words with each claim on its own line beside that URL and the saved path, then the conflicts and the gaps.
3. **End your turn.** One wake brings every report.
4. **Synthesize.** Where reports disagree, or a claim decides the answer, `read` the saved page the report cites and check it says what the report says.
5. **Answer** with each claim's URL, the conflicts between sources, and the gaps. A search that found nothing shows only what those queries found.
6. **Save** findings that a later decision or ticket waits on in the repo, as one Markdown file that cites each claim's source. Put it where the repo keeps such notes, and with no such place, pick one and say where.

For a single fact, skip this and use `web_search` and `web_fetch` yourself.
