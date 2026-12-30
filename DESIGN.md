# Design

Values live once in `design/tokens.json`; this page explains their use and never repeats them.

- **Feel:** a quiet gallery. Plain walls, one object at a time, light that moves over a lens.
- **The one thing to remember:** the product steps out of its frame. Everything else stays still, so no second effect competes with it.
- **The frame:** a real picture frame drawn in two layers, back and front edge. The product rests slightly over the lower edge even before the click, which promises that it can come out.
- **Motion:** opening about 0.3 s, closing shorter. One small hint turn, once per visit. No endless spinning. Reduced motion: fades only.
- **Labels:** "View in 3D" and "Photos" in words with an icon. A drag sign appears once, then leaves.
- **Controls:** turn left, turn right, reset. Under the model, within thumb reach, at least 44 px.
- **Colors:** neutral room so lens colors look true; one accent for buying only. State is always written in words too.
- **Type:** one self-hosted open-licence family; numbers for size are large and lined up.
- **Goggle builder:** three groups in the order lens, frame, strap, each option a swatch with its name. The chosen names and the price stay in view on a phone while choosing. A change is quiet: the part changes colour, nothing flies in.
- **Parts:** frame card, stage, turn controls, colour choice, part choice, size drawing, lens facts, cart drawer, notice, order state. Reuse before adding.
- **States for every part:** normal, pressed, loading, sold out, empty, error, no 3D, slow connection.
- **Facts near the model:** frame width first, then lens, bridge and temple in mm; lens darkness and UV text as two separate lines; "illustrative values, not tested".
- **Panel (`/staff`):** the same tokens, but a workplace: plain lists, the next step as the one filled button, no motion. Reuse `app/team/kit.tsx`. English only. On a phone tables stack: class `is-stack`, and `data-label` on every cell whose value does not explain itself.
- **Phone first:** 360 px wide. The model never takes the page scroll. The sticky buy button never covers controls.
- **Target:** WCAG 2.2 AA.
