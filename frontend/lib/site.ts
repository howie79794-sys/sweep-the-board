/** Canonical public origin; independent of the backend API origin. */
export const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://cooldown.gordon-berkshire.com"
).replace(/\/+$/, "")
