---
"narumi-pi": patch
---

Prevent queued instructions from reaching a replacement request.
Recheck the workspace and session after reserving a writer so that a stale selection cannot start or switch Pi.
