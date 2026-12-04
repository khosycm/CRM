# Taste

## Forms / Layout
- Marks required fields with a red asterisk `*` instead of the word "wajib". Confidence: 0.85
- Prefers form grids of at most 2 columns per row, with fields paired by semantic relation (e.g. Tempat Lahir | Tanggal Lahir), never cramming unrelated fields together, and long-input fields (addresses, notes) spanning full width. Confidence: 0.8

## Workflow
- Wants to run/testing the changes himself instead of the agent running offline verification ("uji nya oleh saya aja. kamu tidak perlu menguji secara offline"). Confidence: 0.7

## Error Handling
- Wants error handling treated with care: surface the real server/cause message instead of hardcoded generic text, because such messages have repeatedly misled him ("hati hati untuk catch error message ini beberapa kali memang menyesatkan"). Confidence: 0.6

## Design
- Prefers vivid, colorful accent palettes over muted/monochrome minimalism ("ambil color pallete yang berwarna ya supaya tidak boring") while still following the referenced design system. Confidence: 0.6
