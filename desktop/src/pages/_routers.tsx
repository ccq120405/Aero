import { createBrowserRouter, RouteObject } from 'react-router'

import Layout from './_layout'
import { navItems } from './_navigation'

const previewBase = '/pack/verge-ui'
const servedFromPackPreview =
  window.location.pathname === previewBase ||
  window.location.pathname.startsWith(`${previewBase}/`)

export const router = createBrowserRouter(
  [
    {
      path: '/',
      Component: Layout,
      children: navItems.map(
        (item) =>
          ({
            path: item.path,
            Component: item.Component,
          }) as RouteObject,
      ),
    },
  ],
  servedFromPackPreview ? { basename: previewBase } : undefined,
)
