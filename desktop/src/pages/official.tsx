import { Box, Button, TextField, Typography } from '@mui/material'
import { useEffect, useMemo, useState } from 'react'

import { BasePage } from '@/components/base'
import { useProfiles } from '@/hooks/use-profiles'
import { openExternalUrl } from '@/utils/open-external-url'

import { onOpenOfficialSite } from './official-site'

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
  const { profiles } = useProfiles()
  const fromSubscription = useMemo(() => {
    for (const item of profiles?.items || []) {
      const site = toSite(item?.home || '', true) || toSite(item?.url || '', true)
      if (site) return site
    }
    return ''
  }, [profiles?.items])
  const [saved, setSaved] = useState(() => readSavedSite())
  const current = saved || fromSubscription
  const [draft, setDraft] = useState(current)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)

  useEffect(() => {
    setDraft(current)
  }, [current])

  const openSite = (site: string) => {
    if (!site) return
    void openExternalUrl(site)
      .then(() => setOpened(true))
      .catch(() => {
        window.open(site, '_blank', 'noopener')
        setOpened(true)
      })
  }

  useEffect(() => {
    if (!current) return undefined
    openSite(current)
    return onOpenOfficialSite(() => openSite(current))
  }, [current])

  const saveSite = () => {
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
    localStorage.removeItem(STORAGE_KEY)
    setSaved('')
    setDraft(fromSubscription)
    setError('')
  }

  return (
    <BasePage title="官网">
      <Box
        sx={{
          maxWidth: 560,
          display: 'grid',
          gap: 2,
          p: 0.5,
        }}
      >
        <Typography variant="body2" sx={{ opacity: 0.72 }}>
          {opened && current
            ? '已在浏览器中打开。'
            : '点击侧栏的官网，会在浏览器中打开这个地址。'}
          {saved ? ' 当前使用已保存的地址。' : ' 地址来自订阅，可以修改后保存。'}
        </Typography>
        <TextField
          fullWidth
          label="官网地址"
          placeholder="https://example.com"
          value={draft}
          error={Boolean(error)}
          helperText={error || ' '}
          onChange={(event) => {
            setDraft(event.target.value)
            setError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') saveSite()
          }}
        />
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" onClick={saveSite}>
            保存
          </Button>
          <Button
            variant="outlined"
            disabled={!toSite(draft)}
            onClick={() => openSite(toSite(draft))}
          >
            在浏览器打开
          </Button>
          {saved ? (
            <Button onClick={useSubscriptionSite}>使用订阅域名</Button>
          ) : null}
        </Box>
      </Box>
    </BasePage>
  )
}

export default OfficialPage
