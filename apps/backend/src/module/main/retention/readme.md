# Retention

MAWIID-AI-BOOK §8: meetings are kept **90 days**, audit rows **365 days**. The agents service checks
once a day (`service_retention.tick`, one instance at a time through Redis, again after an hour when
a vault failed).

| When | Deleted for good | Kept |
|---|---|---|
| 90 days after the meeting ended (`room_closed_at`) | Transcript, translations, chat, recap, action items, both kinds of agenda, alerts, questions, Adel's flags, Azimuth's queries, members, the title, and in the main database the visits and the link to the vault | The empty room row, `ai_usage` (counts) and `audit` (ids) |
| 365 days after the room's last audit row | The audit chain, `ai_usage` and the room row | Nothing |

- One meeting is one transaction: all of it goes, or none and it is tried again. The links go first,
  so a meeting being retried cannot be opened.
- The deletion is recorded in the room's audit chain (`retention.meeting.delete`, counts only). The
  chain is removed whole, never row by row, so what is left always verifies.
- A meeting that never ended is left alone. A meeting a host deleted goes like the others.
- `RETENTION_MEETING_DAYS`, `RETENTION_AUDIT_DAYS`: whole days from 1 up; anything else is ignored.
- `bun run retention:check` lists what is due and deletes nothing.
- A new table that holds meeting content must be added to `purge_meeting`; `retention.test.ts` fails
  until it is.

Out of reach: recaps already downloaded, feedback emails, database backups, and the agenda copy each
browser keeps.
