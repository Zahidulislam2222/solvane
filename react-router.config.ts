import type { Config } from '@react-router/dev/config'
import { productPaths } from './shared/paths'

// Every page is made at build time. There is no page server: only /api and the pages of products added in the panel run code.
export default {
  ssr: false,
  prerender: productPaths,
  routeDiscovery: { mode: 'initial' },
} satisfies Config
