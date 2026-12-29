import { index, layout, route, type RouteConfig } from '@react-router/dev/routes'

export default [
  index('routes/start.tsx'),
  route(':lang', 'routes/language.tsx', [
    // The wall stays mounted while a product is open, so a product can come out of its frame and go back.
    layout('routes/shop.tsx', [index('routes/home.tsx'), route('products/:id', 'routes/product.tsx')]),
    route('guide', 'routes/guide.tsx'),
    route('about', 'routes/about.tsx'),
    route('privacy', 'routes/privacy.tsx'),
    route('checkout', 'routes/checkout.tsx'),
    route('order', 'routes/order.tsx'),
    route('*', 'routes/lost.tsx'),
  ]),
] satisfies RouteConfig
