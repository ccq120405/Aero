const OPEN_OFFICIAL_SITE = "verge-open-official-site"

export const requestOpenOfficialSite = () => {
  window.dispatchEvent(new Event(OPEN_OFFICIAL_SITE))
}

export const onOpenOfficialSite = (listener: () => void) => {
  window.addEventListener(OPEN_OFFICIAL_SITE, listener)
  return () => window.removeEventListener(OPEN_OFFICIAL_SITE, listener)
}
