import catalog from "../../shared/app-subscription-catalog.json" with { type: "json" };

export type AppModelPackage = "free" | "pro" | "ultra";
export type AppBillingInterval = "monthly" | "yearly";
type Feature = { key: string; name: string; unit: string; min: number; max: number; default: number; micros_per_unit: number; micros_by_model?: Record<AppModelPackage, number> };
export const appSubscriptionCatalog = { ...catalog, features: catalog.features as Feature[] };

export function quoteAppSubscription(model: AppModelPackage, billing: AppBillingInterval, quotas: Record<string, number>) {
  const pack = catalog.packages.find((p) => p.key === model);
  if (!pack || (billing !== "monthly" && billing !== "yearly")) throw new RangeError("Invalid subscription selection.");
  if (Object.keys(quotas).some((key) => !catalog.features.some((feature) => feature.key === key))) throw new RangeError("Unknown allowance.");

  const lines = appSubscriptionCatalog.features.map((feature) => {
    const amount = quotas[feature.key] ?? feature.default;
    if (!Number.isSafeInteger(amount) || amount < feature.min || amount > feature.max) throw new RangeError(`Invalid ${feature.name} allowance.`);
    const rate = feature.micros_by_model?.[model] ?? feature.micros_per_unit;
    return { ...feature, amount, monthlyCents: Math.ceil(amount * rate / 10_000) };
  });
  const monthlyCents = lines.reduce((total, line) => total + line.monthlyCents, pack.monthly_cents);
  const yearlyCents = Math.ceil(monthlyCents * 12 * (100 - catalog.yearlyDiscountPercent) / 100);
  return { pack, lines, monthlyCents, yearlyCents, totalCents: billing === "yearly" ? yearlyCents : monthlyCents, invoice: monthlyCents >= catalog.enterpriseMonthlyCents };
}
