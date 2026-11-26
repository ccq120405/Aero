import DeleteOutlined from '@mui/icons-material/DeleteOutlined'
import {
  Box,
  Button,
  IconButton,
  TextField,
  Typography,
} from '@mui/material'
import { useEffect, useMemo, useRef, useState } from 'react'

import { BasePage } from '@/components/base'
import { useProfiles } from '@/hooks/use-profiles'
import { openExternalUrl } from '@/utils/open-external-url'

type FrameStatus = 'loading' | 'open' | 'blocked'

const STORAGE_KEY = 'verge-official-sites'

const toSite = (raw: string | null | undefined, originOnly: boolean) => {
  const value = String(raw || '').trim()
  if (!value) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username || url.password) return ''
    if (originOnly) return url.origin
    url.hash = ''
    const path = `${url.pathname}${url.search}`
    if (!path || path === '/') return url.origin
    return `${url.origin}${url.pathname.replace(/\/$/, '')}${url.search}`
  } catch {
    return ''
  }
}

const subscriptionSites = (
  items: Array<{ url?: string | null; home?: string | null }> | null | undefined,
) => {
  const found: string[] = []
  for (const item of items || []) {
    for (const raw of [item?.url, item?.home]) {
      const site = toSite(raw, true)
      if (site && !found.includes(site)) found.push(site)
    }
  }
  return found
}

const readSavedSites = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (!Array.isArray(parsed)) return null
    const sites = parsed
      .map((item) => toSite(String(item || ''), false))
      .filter((site, index, list) => site && list.indexOf(site) === index)
    return sites.length ? sites : null
  } catch {
    return null
  }
}

const siteLabel = (site: string) => {
  try {
    const url = new URL(site)
    const path = `${url.pathname}${url.search}`
    return path && path !== '/' ? `${url.host}${path}` : url.host
  } catch {
    return site
  }
}

const OfficialPage = () => {
  const { profiles } = useProfiles()
  const fromSubscription = useMemo(
    () => subscriptionSites(profiles?.items),
    [profiles?.items],
  )
  const [saved, setSaved] = useState<string[] | null>(() => readSavedSites())
  const sites = saved || fromSubscription
  const [active, setActive] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [status, setStatus] = useState<FrameStatus>('loading')
  const [copied, setCopied] = useState(false)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const current = sites.includes(active) ? active : sites[0] || ''

  useEffect(() => {
    setCopied(false)
    if (!current) {
      setStatus('blocked')
      return undefined
    }
    const controller = new AbortController()
    setStatus('loading')
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const query = new URLSearchParams({ url: current, host: window.location.host })
    fetch(`/pack/verge-frame?${query}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((data) => setStatus(data?.open ? 'open' : 'blocked'))
      .catch(() => setStatus('blocked'))
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [current])

  const openEditor = () => {
    setDraft(sites.length ? [...sites] : [''])
    setErrors([])
    setEditing(true)
  }

  const saveSites = () => {
    const next: string[] = []
    const nextErrors = draft.map((item) => {
      const value = item.trim()
      if (!value) return ''
      const site = toSite(value, false)
      if (!site) return '请填写网站地址'
      if (!next.includes(site)) next.push(site)
      return ''
    })
    if (nextErrors.some(Boolean)) {
      setErrors(nextErrors)
      return
    }
    if (next.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else localStorage.removeItem(STORAGE_KEY)
    setSaved(next.length ? next : null)
    setActive(next.includes(current) ? current : next[0] || '')
    setEditing(false)
  }

  const useSubscriptionSites = () => {
    localStorage.removeItem(STORAGE_KEY)
    setSaved(null)
    setActive(fromSubscription[0] || '')
    setEditing(false)
  }

  const markFrame = () => {
    const frame = frameRef.current
    if (!frame) return
    try {
      const href = frame.contentWindow?.location.href || ''
      if (!href || href === 'about:blank' || href.startsWith('chrome-error:')) setStatus('blocked')
    } catch {
      setStatus('open')
    }
  }

  const copyAddress = async () => {
    if (!current) return
    try {
      await navigator.clipboard.writeText(current)
    } catch {
      const input = document.createElement('textarea')
      input.value = current
      document.body.append(input)
      input.select()
      document.execCommand('copy')
      input.remove()
    }
    setCopied(true)
  }

  const openWithProxy = async () => {
    if (!current) return
    try {
      await openExternalUrl(current)
    } catch {
      window.open(current, '_blank', 'noopener')
    }
  }

  return (
    <BasePage full title="官网" contentStyle={{ height: '100%', minHeight: 0 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <Box sx={{ px: 2, py: 1.25, display: 'grid', gap: 1, flex: '0 0 auto' }}>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            {sites.map((site) => (
              <Button
                key={site}
                size="small"
                variant={site === current ? 'contained' : 'outlined'}
                onClick={() => setActive(site)}
                sx={{ maxWidth: 220, textTransform: 'none' }}
              >
                <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {siteLabel(site)}
                </Box>
              </Button>
            ))}
            <Button size="small" variant="outlined" onClick={openEditor}>
              编辑官网
            </Button>
            {saved ? (
              <Button size="small" onClick={useSubscriptionSites}>
                使用订阅域名
              </Button>
            ) : null}
          </Box>
          <Typography variant="body2" sx={{ opacity: 0.72 }}>
            {saved ? '已保存的官网地址' : '官网地址来自订阅域名，可以修改后保存'}
          </Typography>
          {editing ? (
            <Box sx={{ display: 'grid', gap: 1 }}>
              {draft.map((item, index) => (
                <Box key={index} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                  <TextField
                    fullWidth
                    size="small"
                    label={`官网 ${index + 1}`}
                    placeholder="https://example.com"
                    value={item}
                    error={Boolean(errors[index])}
                    helperText={errors[index] || ' '}
                    onChange={(event) => {
                      const next = [...draft]
                      next[index] = event.target.value
                      setDraft(next)
                    }}
                  />
                  <IconButton
                    aria-label="删除官网"
                    onClick={() => {
                      const next = draft.filter((_, itemIndex) => itemIndex !== index)
                      setDraft(next.length ? next : [''])
                      setErrors([])
                    }}
                  >
                    <DeleteOutlined fontSize="small" />
                  </IconButton>
                </Box>
              ))}
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button size="small" onClick={() => setDraft([...draft, ''])}>
                  添加官网
                </Button>
                <Button size="small" variant="contained" onClick={saveSites}>
                  保存
                </Button>
                <Button size="small" onClick={() => setEditing(false)}>
                  取消
                </Button>
              </Box>
            </Box>
          ) : null}
        </Box>
        {!current ? (
          <Box sx={{ p: 3 }}>
            <Typography>还没有官网地址。可以手动添加后保存。</Typography>
          </Box>
        ) : status === 'loading' ? (
          <Box sx={{ p: 3 }}>
            <Typography>正在打开官网…</Typography>
          </Box>
        ) : status === 'blocked' ? (
          <Box sx={{ p: 3, display: 'grid', gap: 1.5, justifyItems: 'start' }}>
            <Typography sx={{ fontWeight: 700 }}>{current}</Typography>
            <Typography>请复制到浏览器打开，或者用代理打开。</Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button variant="contained" onClick={() => void copyAddress()}>
                {copied ? '已复制' : '复制地址'}
              </Button>
              <Button variant="outlined" onClick={() => void openWithProxy()}>
                用代理打开
              </Button>
            </Box>
          </Box>
        ) : (
          <iframe
            key={current}
            ref={frameRef}
            title="官网"
            src={current}
            onLoad={markFrame}
            onError={() => setStatus('blocked')}
            style={{
              width: '100%',
              flex: 1,
              minHeight: 0,
              border: 0,
              display: 'block',
              background: '#fff',
            }}
          />
        )}
      </Box>
    </BasePage>
  )
}

export default OfficialPage
