import { index, layout, route, type RouteConfig } from '@react-router/dev/routes'

const pages = ['guide', 'about', 'privacy', 'help', 'terms', 'checkout', 'order', 'sign-in', 'sign-up', 'forgot', 'new-password', 'confirm', 'account', 'saved', 'messages']
const team = ['orders', 'order', 'returns', 'stock', 'messages', 'message', 'reviews', 'customers', 'customer', 'products', 'product', 'offers', 'settings', 'people', 'reports', 'activity', 'me']

export default [
  index('routes/start.tsx'),
  // Before ":lang", so the panel and the shop never load each other.
  route('staff', 'team/layout.tsx', [index('team/today.tsx'), ...team.map((p) => route(p, `team/${p}.tsx`, { id: `team-${p}` }))]),
  route(':lang', 'routes/language.tsx', [
    // The wall stays mounted while a product is open, so a product can come out of its frame and go back.
    layout('routes/shop.tsx', [index('routes/home.tsx'), route('products/:id', 'routes/product.tsx')]),
    ...pages.map((p) => route(p, `routes/${p}.tsx`)),
    route('*', 'routes/lost.tsx'),
  ]),
] satisfies RouteConfig
