---
"narumi-pi": patch
---

Keep expanded thinking blocks attached during streaming updates so collapsed disclosures keep focus, selection, and scroll position.
Share one thinking serialization per transcript post between the transcript signature and the disclosure renderer, and track accumulated thinking characters with a running counter.
Apply the transcript character budget once at the turn boundary so streaming no longer drops transcript rows mid-answer.
Apply the same budget on abnormal turn exits and clear the deferral flag when resetting the conversation.
Apply the same budget to the persisted transcript copy so the workspace cache stays within it during streaming.
