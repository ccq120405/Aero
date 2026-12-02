import { Box, Button, TextField, Typography } from '@mui/material'
import { useEffect, useMemo, useState } from 'react'

import { BasePage } from '@/components/base'
import { useProfiles } from '@/hooks/use-profiles'
import { officialUrl as packedOfficialUrl } from '@/links'

const STORAGE_KEY = 'verge-official-sites'

const toSite = (raw: string | null | undefined, originOnly = false) => {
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

const readSavedSite = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    const raw = Array.isArray(parsed) ? parsed[0] : parsed
    return toSite(String(raw || ''))
  } catch {
    return ''
  }
}

const OfficialPage = () => {
  const fixed = toSite(packedOfficialUrl)
  const { profiles } = useProfiles()
  const fromSubscription = useMemo(() => {
    for (const item of profiles?.items || []) {
      const site = toSite(item?.home || '', true) || toSite(item?.url || '', true)
      if (site) return site
    }
    return ''
  }, [profiles?.items])
  const [saved, setSaved] = useState(() => (fixed ? '' : readSavedSite()))
  const current = fixed || saved || fromSubscription
  const [draft, setDraft] = useState(current)
  const [error, setError] = useState('')

  useEffect(() => {
    setDraft(current)
  }, [current])

  const saveSite = () => {
    if (fixed) return
    const site = toSite(draft)
    if (!site) {
      setError('请填写网站地址，例如 https://example.com')
      return
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify([site]))
    setSaved(site)
    setDraft(site)
    setError('')
  }

  const useSubscriptionSite = () => {
    if (fixed) return
    localStorage.removeItem(STORAGE_KEY)
    setSaved('')
    setDraft(fromSubscription)
    setError('')
  }

  return (
    <BasePage full title="官网" contentStyle={{ height: '100%', minHeight: 0 }}>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
        }}
      >
        {fixed ? (
          <Box sx={{ flex: '0 0 auto', px: 2, py: 1 }}>
            <Typography variant="body2" color="text.secondary">
              官网已由打包固定：{fixed}
            </Typography>
          </Box>
        ) : (
          <Box
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              gap: 1,
              alignItems: 'center',
              px: 2,
              py: 1,
            }}
          >
            <TextField
              fullWidth
              size="small"
              label="官网地址"
              placeholder="https://example.com"
              value={draft}
              error={Boolean(error)}
              onChange={(event) => {
                setDraft(event.target.value)
                setError('')
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveSite()
              }}
            />
            <Button variant="contained" onClick={saveSite} sx={{ flex: '0 0 auto' }}>
              保存
            </Button>
            {saved ? (
              <Button onClick={useSubscriptionSite} sx={{ flex: '0 0 auto' }}>
                使用订阅域名
              </Button>
            ) : null}
          </Box>
        )}
        {error ? (
          <Typography variant="body2" color="error" sx={{ px: 2, pb: 1 }}>
            {error}
          </Typography>
        ) : null}
        {current ? (
          <iframe
            key={current}
            title="官网"
            src={current}
            style={{
              width: '100%',
              flex: 1,
              minHeight: 0,
              border: 0,
              display: 'block',
              background: '#fff',
            }}
          />
        ) : (
          <Box sx={{ p: 3 }}>
            <Typography>
              {fixed
                ? '官网地址无效。'
                : '还没有官网地址。填写后保存，或导入带官网的订阅后会在这里打开。'}
            </Typography>
          </Box>
        )}
      </Box>
    </BasePage>
  )
}

export default OfficialPage
