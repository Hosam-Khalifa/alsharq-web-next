/** Set at build time in next.config.ts. Both stay off on the live site until it is linked. */
export const crmLinked = process.env.NEXT_PUBLIC_CRM_LINKED === "true";
export const trialSite = process.env.NEXT_PUBLIC_TRIAL_SITE === "true";
