import { getTranslations } from "next-intl/server";
import { trialSite } from "@/config/crm-link";
import type { Locale } from "@/types";

/** Shown on the trial copy only, never on the live site. */
export async function TrialNotice({ locale }: { locale: Locale }) {
  if (!trialSite) return null;
  const t = await getTranslations({ locale, namespace: "quote" });
  return (
    <p
      role="note"
      className="bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-950"
    >
      {t("trialNotice")}
    </p>
  );
}
