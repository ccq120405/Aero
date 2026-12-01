import {
  resolveMember,
  type ProxyGroupView,
  type ProxyViewV1,
  type ResolvedProxyMember,
} from '@/types/proxy-view'

const INFO_NODE =
  /账户|剩余流量|套餐到期|到期时间|官网|客服|流量[:：]|到期[:：]/

const BUILTIN = new Set(['DIRECT', 'REJECT', 'PASS', 'GLOBAL', 'COMPATIBLE'])

const GROUP_TYPES = new Set([
  'selector',
  'urltest',
  'fallback',
  'loadbalance',
  'relay',
  'reject',
  'direct',
  'compatible',
  'pass',
])

export const isInfoNode = (name: string) => INFO_NODE.test(name.trim())

export const isBuiltinNode = (name: string) => {
  const trimmed = name.trim()
  return (
    BUILTIN.has(trimmed.toUpperCase()) ||
    trimmed === '直连' ||
    trimmed === '拒绝'
  )
}

export const isRealRegion = (member: ResolvedProxyMember) => {
  if (member.kind !== 'node') return false
  const { name, type } = member.node
  if (isInfoNode(name) || isBuiltinNode(name)) return false
  return !GROUP_TYPES.has(type.toLowerCase())
}

const described = (view: ProxyViewV1, group: ProxyGroupView) =>
  group.members.flatMap((member) => {
    try {
      const resolved = resolveMember(view, member)
      return resolved.kind === 'node' ? [resolved] : []
    } catch {
      return []
    }
  })

export const primaryRegionGroup = (view: ProxyViewV1) => {
  const groups = view.groups.filter((group) => group.name !== 'GLOBAL')
  const usable = groups.filter((group) =>
    described(view, group).some(isRealRegion),
  )
  return (
    usable.find((group) => group.type.toLowerCase() === 'selector') ??
    usable[0]
  )
}

export const realRegionMembers = (view: ProxyViewV1, group: ProxyGroupView) =>
  described(view, group).filter(isRealRegion)

export const subscriptionInfoLine = (view: ProxyViewV1) => {
  const names = view.groups.flatMap((group) =>
    described(view, group)
      .filter((member) => isInfoNode(member.node.name))
      .map((member) => member.node.name.trim()),
  )
  return [...new Set(names)].join('  ·  ')
}
