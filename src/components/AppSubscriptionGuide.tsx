import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { appSubscriptionCatalog, quoteAppSubscription } from "../data/appSubscriptionQuote";
import type { AppBillingInterval, AppModelPackage } from "../data/appSubscriptionQuote";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const quantity = new Intl.NumberFormat("en-US");
const money = (cents: number) => usd.format(cents / 100);
const panel = "rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900 sm:p-7";
const labelStyle = "text-sm font-semibold text-slate-900 dark:text-slate-100";
const note = "text-sm leading-relaxed text-slate-600 dark:text-slate-300";

export function AppSubscriptionGuide({ onApiPrices, initialModel = "free", initialBilling = "monthly" }: { onApiPrices: () => void; initialModel?: AppModelPackage; initialBilling?: AppBillingInterval }) {
  const [model, setModel] = useState<AppModelPackage>(initialModel);
  const [billing, setBilling] = useState<AppBillingInterval>(initialBilling);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [handoff, setHandoff] = useState(false);
  const values = Object.fromEntries(appSubscriptionCatalog.features.map((feature) => [feature.key, Number(draft[feature.key] || 0)]));
  const invalid = appSubscriptionCatalog.features.filter((feature) => !Number.isSafeInteger(values[feature.key]) || values[feature.key] < feature.min || values[feature.key] > feature.max);
  const quote = invalid.length ? null : quoteAppSubscription(model, billing, values);

  return (
    <section className="mx-auto max-w-6xl space-y-7 px-1 py-9 sm:py-14" aria-labelledby="app-plans-title">
      <header className="space-y-3">
        <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">LingoFusion desktop app</p>
        <h1 id="app-plans-title" className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-5xl">App subscriptions</h1>
        <p className={note}>Start with Free, or build a Paid plan around the features you use. API and Playground usage is billed separately.</p>
        <button type="button" onClick={onApiPrices} className="inline-flex items-center gap-2 rounded text-sm font-semibold text-blue-700 dark:text-blue-300">See API prices <ArrowRight size={15} aria-hidden="true" /></button>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <section className={panel} aria-labelledby="free-app-plan">
          <h2 id="free-app-plan" className="text-xl font-semibold">Free</h2>
          <p className="my-3 text-2xl font-semibold">{money(0)}<span className={note}> / month</span></p>
          <ul className="space-y-2">
            {appSubscriptionCatalog.freeFeatures.map((feature) => <li className="flex items-center gap-2 text-sm" key={feature.key}><Check size={15} aria-hidden="true" /><span>{quantity.format(feature.monthly_limit)} {feature.unit} of {feature.name.toLowerCase()} per month</span></li>)}
          </ul>
        </section>
        <section className={panel} aria-labelledby="paid-app-plan">
          <h2 id="paid-app-plan" className="text-xl font-semibold">Build a Paid plan</h2>
          <div className="my-5 grid gap-4 sm:grid-cols-2">
            <label className={labelStyle}>Model access<select value={model} onChange={(e) => { setModel(e.target.value as AppModelPackage); setHandoff(false); }} className="mt-2 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-600 dark:bg-slate-900">{appSubscriptionCatalog.packages.map((pack) => <option value={pack.key} key={pack.key}>{pack.name}{pack.key === "ultra" ? " (includes Pro)" : ""} · {money(pack.monthly_cents)}/mo</option>)}</select></label>
            <label className={labelStyle}>Billing<select value={billing} onChange={(e) => { setBilling(e.target.value as AppBillingInterval); setHandoff(false); }} className="mt-2 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-600 dark:bg-slate-900"><option value="monthly">Monthly</option><option value="yearly">Yearly · Save {appSubscriptionCatalog.yearlyDiscountPercent}%</option></select></label>
          </div>
          <fieldset>
            <legend className={labelStyle}>Monthly allowances</legend>
            <p className={`${note} mt-1`}>Set only the amounts you want. Allowances renew monthly, including on yearly billing.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {appSubscriptionCatalog.features.map((feature) => {
                const bad = invalid.some((x) => x.key === feature.key);
                const line = quote?.lines.find((x) => x.key === feature.key);
                return <label key={feature.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <span className={labelStyle}>{feature.name}</span>
                  <span id={`limit-${feature.key}`} className="mt-1 block text-xs text-slate-600 dark:text-slate-300">Up to {quantity.format(feature.max)} {feature.unit}</span>
                  <input type="number" inputMode="numeric" min={feature.min} max={feature.max} step={1} value={draft[feature.key] ?? "0"} aria-label={feature.name} aria-describedby={`limit-${feature.key}`} aria-invalid={bad || undefined} onChange={(e) => { setDraft((old) => ({ ...old, [feature.key]: e.target.value })); setHandoff(false); }} className="mt-2 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-600" />
                  {bad ? <span className="mt-1 block text-xs text-red-700 dark:text-red-300">Enter a whole number within the limit.</span> : <span className="mt-2 block text-xs text-slate-600 dark:text-slate-300">{money(line?.monthlyCents ?? 0)}/mo before yearly discount</span>}
                </label>;
              })}
            </div>
          </fieldset>
          <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700">
            <div aria-live="polite" aria-atomic="true">
              {quote ? <><p className="text-2xl font-semibold" data-testid="app-plan-total">{money(quote.totalCents)} USD<span className={note}> / {billing === "yearly" ? "year" : "month"}</span></p>{billing === "yearly" && <p className={note}>{money(Math.round(quote.yearlyCents / 12))}/mo equivalent, billed annually.</p>}{quote.invoice && <p className={note}>This configuration requires an enterprise invoice.</p>}</> : <p className={note}>Correct the highlighted amounts to see the total.</p>}
            </div>
            <button type="button" disabled={!quote} aria-expanded={handoff} aria-controls="app-plan-handoff" onClick={() => setHandoff(!handoff)} className="mt-4 rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">How to subscribe in the app</button>
            <p id="app-plan-handoff" hidden={!handoff} className={`${note} mt-3`}>Open the desktop app and go to <strong>Settings → Usage → Subscriptions</strong>. Select Paid, then review your model, allowances and final price before checking out.</p>
            <p className={`${note} mt-3`}>This is a price preview. You won’t be charged on this page.</p>
          </div>
        </section>
      </div>
    </section>
  );
}
