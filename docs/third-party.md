# Third-party licenses

State of 31 December 2026, from `package-lock.json`. Each package stays under its own license; the [license of this project](../LICENSE) does not change it.

## Part of the shop

| Package | Use | License |
|---|---|---|
| react, react-dom 19.3 | pages | MIT |
| react-router 8.5 | addresses and finished pages | MIT |
| three 0.188, with its meshoptimizer decoder | 3D | MIT |
| hono 5.0 | server routes | MIT |
| zod 4.6 | checks input | MIT |
| stripe 23.4 | payments | MIT |
| @anthropic-ai/sdk 1.25 | AI guide | Apache-2.0 |
| uqr 0.1 | QR code for the second sign-in step | MIT |
| Atkinson Hyperlegible Next | typeface, by the Braille Institute, served by the shop itself | OFL-1.1 |

The license texts of everything that reaches the browser are in [third-party-notices.txt](https://solvane.zahidul-islam.com/third-party-notices.txt), made at every build.

## Only for building and testing

| Group | License |
|---|---|
| Vite, Vitest, ESLint, typescript-eslint, esbuild, glTF Transform, meshoptimizer, type packages | MIT |
| Wrangler, Workers types | MIT or Apache-2.0 |
| TypeScript, Playwright, glTF Validator, sharp | Apache-2.0 |
| libvips, the image library that sharp brings along | LGPL-3.0-or-later |
| axe-core for Playwright | MPL-2.0 |

They are not sent to visitors. Blender (GPL) makes the models and is not part of the repository.

## Services

Cloudflare, Stripe, Resend and Anthropic are used under their own terms. Names of products and companies belong to their owners.

## Own work

3D models, product photos, logo, texts and the names of the products were made for this project. No pictures of people and no bought or downloaded models are used.
