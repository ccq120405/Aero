import { selectNodeForGroup } from 'tauri-plugin-mihomo-api'

import {
  getProxyView,
  patchClashMode,
  patchVergeConfig,
  recordSelectedNode,
  syncTrayProxySelection,
} from '@/services/cmds'
import delayManager from '@/services/delay'
import { mutate } from '@/services/mutate'
import { showNotice } from '@/services/notice-service'
import { revalidateQueries } from '@/services/query-client'
import { classifyDelay, compareByDelay } from '@/utils/delay'
import {
  primaryRegionGroup,
  realRegionMembers,
} from '@/utils/subscription-nodes'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const loadRegionGroup = async () => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const view = await getProxyView()
    const group = primaryRegionGroup(view)
    const members = group ? realRegionMembers(view, group) : []
    if (group && members.length > 0) return { view, group, members }
    await wait(400)
  }
  return null
}

/** After a subscription import: system proxy on, rule mode, fastest real region. */
export const activateImportedSubscription = async () => {
  await patchVergeConfig({ enable_system_proxy: true })
  await patchClashMode('rule')
  showNotice.info('正在选择延迟最低的地区')

  const loaded = await loadRegionGroup()
  if (!loaded) return
  const { group, members } = loaded
  const timeout = 5000
  await delayManager.checkListDelay(members, group.name, timeout)

  const ranked = [...members].sort((left, right) =>
    compareByDelay(
      delayManager.getDelay(left.node.name, group.name),
      delayManager.getDelay(right.node.name, group.name),
      timeout,
    ),
  )
  const best = ranked.find(
    (member) =>
      classifyDelay(
        delayManager.getDelay(member.node.name, group.name),
        timeout,
      ) === 'measured',
  )
  if (!best) {
    showNotice.info('系统代理已打开。地区都超时了，可以稍后再点一个地区')
    return
  }

  await mutate(() => selectNodeForGroup(group.name, best.node.name), {
    id: `select-proxy-node:${group.name}`,
    errorNotice: false,
  })
  await recordSelectedNode(group.name, best.node.name)
  await syncTrayProxySelection().catch(() => {})
  await revalidateQueries([
    ['getVergeConfig'],
    ['getClashMode'],
    ['getRuntimeConfig'],
    ['getProxyView'],
    ['getSystemProxy'],
  ])
  showNotice.success(`已打开系统代理，当前地区 ${best.node.name}`)
}
