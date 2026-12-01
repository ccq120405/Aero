import { describe, expect, it } from 'vitest'

import type { ProxyViewV1 } from '@/types/proxy-view'
import { compareByDelay } from '@/utils/delay'
import {
  isBuiltinNode,
  isInfoNode,
  isRealRegion,
  primaryRegionGroup,
  subscriptionInfoLine,
} from '@/utils/subscription-nodes'

const node = (name: string, type = 'Vmess') =>
  ({
    kind: 'node',
    ref: { kind: 'node', name, recordId: name },
    node: { name, type },
  }) as const

describe('subscription nodes', () => {
  it('keeps region names and drops the notes mixed into a subscription', () => {
    expect(isInfoNode('剩余流量：86.53 GB')).toBe(true)
    expect(isInfoNode('套餐到期：2026-12-01')).toBe(true)
    expect(isInfoNode('官网：aero.example')).toBe(true)
    expect(isInfoNode('客服')).toBe(true)
    expect(isInfoNode('账户：demo')).toBe(true)
    expect(isInfoNode('香港 01')).toBe(false)
    expect(isBuiltinNode('DIRECT')).toBe(true)
    expect(isBuiltinNode('直连')).toBe(true)
    expect(isRealRegion(node('日本 01') as never)).toBe(true)
    expect(isRealRegion(node('DIRECT', 'Direct') as never)).toBe(false)
    expect(isRealRegion(node('官网', 'Direct') as never)).toBe(false)
  })

  it('uses the selector that contains real regions, not GLOBAL', () => {
    const view = {
      groups: [
        {
          name: 'GLOBAL',
          type: 'Selector',
          members: [{ kind: 'node', name: 'DIRECT', recordId: 'DIRECT' }],
        },
        {
          name: '节点选择',
          type: 'Selector',
          members: [
            { kind: 'node', name: '剩余流量：1 GB', recordId: 'info' },
            { kind: 'node', name: '香港 01', recordId: 'hk' },
            { kind: 'node', name: 'DIRECT', recordId: 'DIRECT' },
          ],
        },
      ],
      records: {
        info: { name: '剩余流量：1 GB', type: 'Direct' },
        hk: { name: '香港 01', type: 'Vmess' },
        DIRECT: { name: 'DIRECT', type: 'Direct' },
      },
    } as unknown as ProxyViewV1

    expect(primaryRegionGroup(view)?.name).toBe('节点选择')
    expect(subscriptionInfoLine(view)).toBe('剩余流量：1 GB')
  })

  it('puts timed-out regions after measured ones', () => {
    const names = [
      { name: '美国', delay: 10000 },
      { name: '日本', delay: 120 },
      { name: '香港', delay: 80 },
    ].sort((a, b) => compareByDelay(a.delay, b.delay, 5000))
    expect(names.map((item) => item.name)).toEqual(['香港', '日本', '美国'])
  })
})
