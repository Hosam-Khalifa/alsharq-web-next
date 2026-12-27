import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const crmLinked = Boolean(process.env.CRM_LINK_URL?.trim() && process.env.CRM_LINK_SECRET?.trim());
// Vercel branch previews are the trial copy. The live site on Hostinger never sets either value.
const trialSite = process.env.VERCEL_ENV === "preview" || process.env.TRIAL_SITE === "true";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_CRM_LINKED: String(crmLinked),
    NEXT_PUBLIC_TRIAL_SITE: String(trialSite),
  },
  ...(trialSite
    ? {
        headers: async () => [
          {
            source: "/:path*",
            headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
          },
        ],
      }
    : {}),
};

export default withNextIntl(nextConfig);
