import { useEffect, useMemo, useRef, useState } from "react";
import { CreditOfferBanner } from "./components/CreditOfferBanner";
import { AuthModal } from "./components/AuthModal";
import { BlackFridayBanner } from "./components/BlackFridayBanner";
import { DashboardModal } from "./components/DashboardModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { AppSubscriptionGuide } from "./components/AppSubscriptionGuide";
import type { AuthUser } from "./data/auth";
import { getCurrentUser, signOut, subscribeAuth } from "./data/auth";
import { createContentTranslator, createTranslator, getLanguage } from "./data/i18n";
import {
  AUTO_TRANSLATION_ID,
  AUTO_TRANSLATION_NAME,
  dubbingModels,
  imageModels,
  latestModels,
  musicModels,
  pageSummaries,
  pdfModels,
  textModels,
  transcriptionModels,
  ttsModels,
} from "./data/pricing";
import {
  documentationPages,
  modelSlug,
  pageFromPath,
  withBasePath,
} from "./lib/utils";

// Pages
import { CapabilityDocsPage, isCapabilityGuide } from "./pages/CapabilityDocsPage";
import { CheckoutPage } from "./pages/CheckoutPage";
import { ContactSalesPage } from "./pages/ContactSalesPage";
import { DocsPage } from "./pages/DocsPage";
import { ModelDetailPage } from "./pages/ModelDetailPage";
import { ModelsPage } from "./pages/ModelsPage";
import { PlaygroundPage } from "./pages/PlaygroundPage";
import { PricingPage } from "./pages/PricingPage";
import { PrivacyPolicyPage } from "./pages/PrivacyPolicyPage";
import { TeamsPage } from "./pages/TeamsPage";
import { TermsOfServicePage } from "./pages/TermsOfServicePage";

const searchItems = Array.from(
  new Set([
    "API Prices",
    "Subscription Prices",
    "Terms of Service",
    "Privacy Policy",
    ...Object.keys(pageSummaries),
    ...latestModels,
    ...textModels.map((model) => model.model),
    ...ttsModels.map((model) => model.model),
    ...transcriptionModels.map((model) => model.model),
    ...dubbingModels.map((model) => model.model),
    ...musicModels.map((model) => model.model),
    ...imageModels.flatMap((model) => [model.size, model.model, model.label]),
    ...pdfModels.map((model) => model.model),
  ]),
);

import publicPages from "./data/public-pages.json";
import { stripBasePath } from "./lib/utils";
import { useLocale } from "./locales/context";

import { browserApi, getApiBaseUrl, shouldUseBrowserApi } from "./data/browserApi";

export default function App() {
  const [activePage, setActivePage] = useState(() => pageFromPath(window.location.pathname));
  const [playgroundQuery, setPlaygroundQuery] = useState(() => window.location.search);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [themePreference, setThemePreference] = useState<"system" | "light" | "dark">(() => {
    try {
      const saved = window.localStorage.getItem("lingofusion-theme");
      return saved === "light" || saved === "dark" ? saved : "system";
    } catch {
      return "system";
    }
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const theme = themePreference === "system" ? (systemDark ? "dark" : "light") : themePreference;
  const language = useLocale();
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [dashboardInitialTab, setDashboardInitialTab] = useState<string>("Overview");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser>(() => getCurrentUser());
  const [unlimitedBalance, setUnlimitedBalance] = useState(false);
  const [balanceUsd, setBalanceUsd] = useState<number>(0.0);
  const [toast, setToast] = useState<string | null>(null);
  const scrollProgressRef = useRef<HTMLSpanElement>(null);
  const t = useMemo(() => createTranslator(language), [language]);
  const tc = useMemo(() => createContentTranslator(language), [language]);
  const activeLanguage = getLanguage(language);
  const isSubscriptionPage = activePage === "Subscription Prices";

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      desktop.removeEventListener("change", closeOnDesktop);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileOpen]);

  const refreshLiveBalance = async () => {
    const ownerId = getCurrentUser().id;
    try {
      if (shouldUseBrowserApi()) {
        const dash = await browserApi<{ user?: { balance_usd: number }; account: { paidBalance: number; unlimitedBalance?: boolean } }>("/api/dashboard");
        if (getCurrentUser().id !== ownerId) return;
        setUnlimitedBalance(dash.account.unlimitedBalance === true);
        setBalanceUsd(Number((dash.user?.balance_usd ?? dash.account.paidBalance ?? 0).toFixed(6)));
        return;
      }
      const res = await fetch(`${getApiBaseUrl()}/api/dashboard`);
      if (res.ok) {
        const dash = await res.json();
        if (getCurrentUser().id !== ownerId) return;
        setUnlimitedBalance(dash.account?.unlimitedBalance === true);
        setBalanceUsd(Number((dash.user?.balance_usd ?? dash.account?.paidBalance ?? 0).toFixed(6)));
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeAuth((user) => {
      setCurrentUser(user);
      setUnlimitedBalance(false);
      void refreshLiveBalance();
    });
    const balanceStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; unlimited: boolean }>).detail;
      if (detail?.userId === getCurrentUser().id) setUnlimitedBalance(detail.unlimited === true);
    };
    window.addEventListener("lingofusion-balance-status", balanceStatus);
    return () => { unsubscribe(); window.removeEventListener("lingofusion-balance-status", balanceStatus); };
  }, []);

  useEffect(() => {
    refreshLiveBalance();
  }, [activePage, dashboardOpen, currentUser.id]);

  const navigate = (page: string, query?: Record<string, string | number | undefined>) => {
    const nextPage = page === "API Prices" ? "Pricing" : page;
    const nextPath =
      nextPage === "Subscription Prices"
        ? "/subscriptions"
        : nextPage === "Ultra Builder" || nextPage === "Ultra"
        ? "/subscriptions/ultra"
        : nextPage === "Models"
        ? "/models"
        : nextPage === "Playground"
        ? "/playground"
        : nextPage === "Checkout"
        ? "/checkout"
        : nextPage === "Teams"
        ? "/teams"
        : nextPage === "Contact Sales"
        ? "/contact-sales"
        : nextPage === "Terms of Service"
        ? "/terms"
        : nextPage === "Privacy Policy"
        ? "/privacy"
        : documentationPages.includes(nextPage)
        ? `/docs/${modelSlug(nextPage)}`
        : nextPage === AUTO_TRANSLATION_NAME || textModels.some((model) => model.model === nextPage)
        ? `/models/${modelSlug(nextPage)}`
        : "/";

    const search = query
      ? `?${new URLSearchParams(
          Object.entries(query)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, String(value)]),
        ).toString()}`
      : "";

    const deployedPath = `${withBasePath(nextPath)}${search}`;
    if (`${window.location.pathname}${window.location.search}` !== deployedPath) {
      window.history.pushState({}, "", deployedPath);
    }
    setActivePage(nextPage);
    if (nextPage === "Playground") setPlaygroundQuery(search);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(
        "curl https://api.lingofusion.dev/v1/responses -H 'Authorization: Bearer $LINGOFUSION_API_KEY'",
      );
      notify(`${t("copyQuickstart")} copied`);
    } catch {
      notify("Clipboard permission was blocked");
    }
  };

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
    document.body.style.background = theme === "dark" ? "#09090b" : "#ffffff";
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = activeLanguage.dir;
  }, [activeLanguage.dir, language]);

  useEffect(() => {
    const handlePopState = () => {
      setActivePage(pageFromPath(window.location.pathname));
      setPlaygroundQuery(window.location.search);
      setMobileOpen(false);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const route = stripBasePath(window.location.pathname).replace(/\/+$/, "") + "/";
    const publicPage = Object.prototype.hasOwnProperty.call(publicPages, route)
      ? publicPages[route as keyof typeof publicPages]
      : undefined;
    document.title = `${tc(publicPage?.[0] ?? activePage)} | LingoFusion Developers`;
    function updateMeta(attribute: "name" | "property", key: string, value: string) {
      let tag = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute(attribute, key);
        document.head.append(tag);
      }
      tag.content = value;
    }
    const description = tc(publicPage?.[1] ?? pageSummaries[activePage] ?? pageSummaries.Overview);
    updateMeta("name", "description", description);
    updateMeta("name", "robots", publicPage ? "index, follow" : "noindex, follow");
    const oldCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (publicPage) {
      const url = `https://ikonikstation.github.io/lingofusion-developers${route}`;
      const canonical = oldCanonical ?? document.createElement("link");
      canonical.rel = "canonical";
      canonical.href = url;
      if (!oldCanonical) document.head.append(canonical);
      updateMeta("property", "og:type", "website");
      updateMeta("property", "og:title", document.title);
      updateMeta("property", "og:description", description);
      updateMeta("property", "og:url", url);
    } else {
      oldCanonical?.remove();
      document.querySelectorAll('meta[property^="og:"]').forEach((tag) => tag.remove());
    }
    const structuredData = document.querySelector<HTMLScriptElement>('script[type="application/ld+json"]');
    if (structuredData) {
      const structuredUrl = JSON.parse(structuredData.textContent ?? "{}").url;
      if (structuredUrl !== document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href) structuredData.remove();
    }
  }, [activePage, playgroundQuery, tc]);

  useEffect(() => {
    if (isSubscriptionPage) return;
    let frame = 0;

    const updateProgress = () => {
      frame = 0;
      const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = scrollableHeight > 0 ? Math.min(Math.max(window.scrollY / scrollableHeight, 0), 1) : 0;
      if (scrollProgressRef.current) {
        scrollProgressRef.current.style.transform = `scaleX(${progress})`;
      }
    };

    const handleScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateProgress);
    };

    updateProgress();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll);
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [activePage, isSubscriptionPage]);

  useEffect(() => {
    if (isSubscriptionPage) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const elements = Array.from(document.querySelectorAll<HTMLElement>(".site-reveal"));

    if (reducedMotion || !("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("site-reveal-visible"));
      return;
    }

    elements.forEach((element) => element.classList.add("site-reveal-ready"));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("site-reveal-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [activePage, isSubscriptionPage]);

  return (
    <div className="min-h-screen bg-white text-neutral-950 selection:bg-neutral-900 selection:text-white dark:bg-[#09090b] dark:text-neutral-100 dark:selection:bg-neutral-100 dark:selection:text-neutral-950">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-black focus:outline focus:outline-2">Skip to content</a>
      {!isSubscriptionPage && (
        <div className="site-scroll-progress" aria-hidden="true">
          <span ref={scrollProgressRef} />
        </div>
      )}

      <Header
        activePage={activePage}
        isSubscriptionPage={isSubscriptionPage}
        theme={theme}
        mobileOpen={mobileOpen}
        searchItems={searchItems}
        unlimitedBalance={unlimitedBalance}
        balanceUsd={balanceUsd}
        currentUser={currentUser}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={() => {
          signOut();
          void refreshLiveBalance();
          setToast("Signed out successfully");
        }}
        onOpenSpendTracking={() => {
          setDashboardInitialTab("Spend Tracking");
          setDashboardOpen(true);
        }}
        t={t}
        tc={tc}
        onNavigate={navigate}
        onDashboard={(tab) => {
          setDashboardInitialTab(tab || "Overview");
          setDashboardOpen(true);
        }}
        themePreference={themePreference}
        onThemeChange={(value) => {
          setThemePreference(value);
          try {
            if (value === "system") window.localStorage.removeItem("lingofusion-theme");
            else window.localStorage.setItem("lingofusion-theme", value);
          } catch {
            // The selection still applies for this visit if storage is unavailable.
          }
        }}
        onToggleMobile={() => setMobileOpen((value) => !value)}
      />

      <div className="flex min-h-[calc(100vh-3.5rem)]">
        <Sidebar
          activePage={activePage}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileOpen}
          currentUser={currentUser}
          onOpenAuth={() => setAuthModalOpen(true)}
          t={t}
          tc={tc}
          onNavigate={navigate}
          onDashboard={(tab) => {
            setMobileOpen(false);
            setDashboardInitialTab(tab || "Overview");
            setDashboardOpen(true);
          }}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
          onCloseMobile={() => setMobileOpen(false)}
        />

        <main id="main-content" tabIndex={-1} className="site-main min-w-0 flex-1 overflow-hidden px-4 py-6 sm:px-8 sm:py-10 lg:px-12">
          <CreditOfferBanner userId={currentUser.id} onSignIn={() => setAuthModalOpen(true)} onClaim={() => void refreshLiveBalance()} />
          {activePage !== "Terms of Service" && activePage !== "Privacy Policy" && (
            <div className="mx-auto mb-6 max-w-7xl">
              <BlackFridayBanner
                showCta={activePage !== "Pricing"}
                onViewPricing={() => navigate("Pricing")}
              />
            </div>
          )}
          {isSubscriptionPage ? (
            <AppSubscriptionGuide onApiPrices={() => navigate("API Prices")} />
          ) : (
            <div
              className={`mx-auto grid max-w-7xl gap-10 ${
                activePage === "Pricing" ? "xl:grid-cols-[minmax(0,1fr)_15rem]" : ""
              }`}
            >
              <div key={activePage} className="page-enter min-w-0">
                {activePage === "Pricing" ? (
                  <PricingPage t={t} onDashboard={() => setDashboardOpen(true)} onOpenModel={navigate} />
                ) : activePage === "Ultra Builder" ? (
                  <AppSubscriptionGuide onApiPrices={() => navigate("API Prices")} initialModel="ultra" initialBilling={new URLSearchParams(window.location.search).get("billing") === "yearly" ? "yearly" : "monthly"} />
                ) : activePage === "Models" ? (
                  <ModelsPage onOpenModel={navigate} />
                ) : activePage === "Playground" ? (
                  <PlaygroundPage
                    key={playgroundQuery}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onOpenDashboard={() => setDashboardOpen(true)}
                    onNavigate={navigate}
                    unlimitedBalance={unlimitedBalance}
                    balanceUsd={balanceUsd}
                    onBalanceChange={setBalanceUsd}
                  />
                ) : activePage === "Checkout" ? (
                  <CheckoutPage onNavigate={navigate} onBalanceChange={setBalanceUsd} />
                ) : activePage === "Teams" ? (
                  <TeamsPage onNavigate={navigate} />
                ) : activePage === "Contact Sales" ? (
                  <ContactSalesPage onNavigate={navigate} />
                ) : activePage === "Terms of Service" ? (
                  <TermsOfServicePage onNavigate={navigate} />
                ) : activePage === "Privacy Policy" ? (
                  <PrivacyPolicyPage onNavigate={navigate} />
                ) : activePage === AUTO_TRANSLATION_NAME || textModels.some((model) => model.model === activePage) ? (
                  <ModelDetailPage
                    modelName={activePage}
                    onBack={() => navigate("Models")}
                    onCompare={() => {
                      navigate("Models");
                      window.setTimeout(
                        () => document.getElementById("compare-models")?.scrollIntoView({ behavior: "smooth" }),
                        120,
                      );
                    }}
                    onOpenPlayground={() => navigate("Playground", { model: activePage === AUTO_TRANSLATION_NAME ? AUTO_TRANSLATION_ID : activePage })}
                  />
                ) : isCapabilityGuide(activePage) ? (
                  <CapabilityDocsPage key={activePage} page={activePage} onNavigate={navigate} />
                ) : (
                  <DocsPage activePage={activePage} t={t} tc={tc} onNavigate={navigate} onCopy={copySnippet} />
                )}
              </div>

              {activePage === "Pricing" && (
                <aside className="hidden xl:block">
                  <div className="sticky top-24 border-l border-neutral-200/80 pl-5 dark:border-white/[0.08]">
                    <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      {t("onThisPage")}
                    </p>
                    <nav className="space-y-2 text-xs font-medium">
                      {[
                        ["product-demos", "Product Demos"],
                        ["text-models", t("textModels")],
                        ["tts-models", t("ttsModels")],
                        ["live-translate", "Live Translate"],
                        ["transcription-models", t("transcriptionModels")],
                        ["dubbing-models", t("dubbingModels")],
                        ["image-translation", t("imageTranslation")],
                        ["pdf-extraction-and-editing", t("pdfExtractionEditing")],
                        ["music-models", t("musicModels")],
                        ["billing-notes", t("billingNotes")],
                      ].map(([id, item]) => (
                        <a
                          key={id}
                          href={`#${id}`}
                          className="block text-neutral-500 transition hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
                        >
                          {item}
                        </a>
                      ))}
                    </nav>
                  </div>
                </aside>
              )}
            </div>
          )}

          <footer className="mx-auto mt-16 max-w-7xl border-t border-neutral-200/80 pt-6 pb-4 text-xs text-neutral-500 dark:border-white/[0.08] dark:text-neutral-400">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span>&copy; 2026 LingoFusion. All rights reserved.</span>
              <div className="flex items-center gap-5">
                <a
                  href={withBasePath("/terms")}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    navigate("Terms of Service");
                  }}
                  className={`transition hover:text-neutral-950 dark:hover:text-white ${
                    activePage === "Terms of Service" ? "font-semibold text-neutral-950 dark:text-white" : ""
                  }`}
                >
                  Terms of Service
                </a>
                <a
                  href={withBasePath("/privacy")}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    navigate("Privacy Policy");
                  }}
                  className={`transition hover:text-neutral-950 dark:hover:text-white ${
                    activePage === "Privacy Policy" ? "font-semibold text-neutral-950 dark:text-white" : ""
                  }`}
                >
                  Privacy Policy
                </a>
              </div>
            </div>
          </footer>
        </main>
      </div>

      {dashboardOpen && (
        <ErrorBoundary fallbackTitle="LingoFusion API Dashboard" onReset={() => setDashboardOpen(false)}>
          <DashboardModal
            tc={tc}
            initialTab={dashboardInitialTab}
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            onClose={() => setDashboardOpen(false)}
            onNotify={notify}
          />
        </ErrorBoundary>
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onNavigate={navigate}
        onSuccess={(user) => {
          void refreshLiveBalance();
          setToast(`Signed in with ${user.provider.charAt(0).toUpperCase() + user.provider.slice(1)}: ${user.email}`);
        }}
      />

      {toast && (
        <div className="toast-enter fixed bottom-4 left-4 right-4 z-50 rounded-xl border border-neutral-200/90 bg-white/95 px-4 py-3 text-xs font-semibold text-neutral-950 shadow-lg backdrop-blur-md dark:border-white/10 dark:bg-[#141417]/95 dark:text-neutral-100 sm:bottom-5 sm:left-auto sm:right-5">
          {toast}
        </div>
      )}
    </div>
  );
}
