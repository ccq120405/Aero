export const brandName = ""

const logos = import.meta.glob("./assets/image/brand-logo.png", {
  eager: true,
  import: "default",
  query: "?url",
})

export const brandLogo = String(logos["./assets/image/brand-logo.png"] || "")
