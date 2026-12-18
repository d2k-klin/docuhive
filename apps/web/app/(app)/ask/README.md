# Ask

Ask keeps spoken and typed questions in the same scoped chat.

| Path | Purpose |
| --- | --- |
| [page.tsx](page.tsx) | Session selection, filters, streamed answers, citations and tool results |
| [voice.tsx](voice.tsx) | Optional on-device recognition, editable dictation and local playback |

The [voice test](../../../tests/ui/voice.spec.ts) supplies browser doubles. Keep audio and interim transcripts outside API requests. Treat missing local capabilities as unavailable.
