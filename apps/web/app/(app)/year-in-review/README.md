# `apps/web/app/(app)/year-in-review`

**Overview.** Assemble a short presentation from the signed-in reader’s archive.

## What's here

| Path | What it is |
| --- | --- |
| [page.tsx](page.tsx) and [studio.tsx](studio.tsx) | Year selection, source review, personal highlights and presenting |
| [slides.tsx](slides.tsx) | Artwork, chart and standalone HTML download |

## Extending

Keep source metadata outside the slide tree. Test exports with synthetic document
titles and verify that unchecked suggestions stay out of the downloaded file.
