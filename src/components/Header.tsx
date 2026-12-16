import {
  Apple,
  BarChart3,
  ChevronDown,
  ExternalLink,
  KeyRound,
  LogOut,
  Menu,
  PlusCircle,
  Search,
  User,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AuthUser } from "../data/auth";
import type { TranslationKey } from "../data/i18n";
import { formatUsd } from "../lib/utils";
import { ChallengeLauncher } from './Challenge';

type HeaderProps = {
  activePage: string;
  isSubscriptionPage: boolean;
  theme: "light" | "dark";
  themePreference: "system" | "light" | "dark";
  mobileOpen: boolean;
  searchItems: string[];
  balanceUsd?: number;
  unlimitedBalance?: boolean;
  currentUser?: AuthUser;
  onOpenAuth?: () => void;
  onSignOut?: () => void;
  onOpenSpendTracking?: () => void;
  t: (key: TranslationKey) => string;
  tc: (text: string) => string;
  onNavigate: (page: string) => void;
  onDashboard: (tab?: string) => void;
  onThemeChange: (theme: "system" | "light" | "dark") => void;
  onToggleMobile: () => void;
};

const navItems = [
  { label: "Overview", page: "Overview", href: "docs/overview/" },
  { label: "Models", page: "Models", href: "models/" },
  { label: "Pricing", page: "Pricing", href: "" },
  { label: "Subscriptions", page: "Subscription Prices", href: "subscriptions/" },
  { label: "Playground", page: "Playground", href: "playground/" },
  { label: "Docs", page: "Quickstart", href: "docs/quickstart/" },
] as const;

export function Header({
  activePage,
  isSubscriptionPage,
  themePreference,
  mobileOpen,
  searchItems,
  balanceUsd = 0,
  unlimitedBalance = false,
  currentUser,
  onOpenAuth,
  onSignOut,
  onOpenSpendTracking,
  t,
  tc,
  onNavigate,
  onDashboard,
  onThemeChange,
  onToggleMobile,
}: HeaderProps) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen && !searchOpen) return;

    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (searchOpen && searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setUserMenuOpen(false);
        setSearchOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [userMenuOpen, searchOpen]);

  const filteredSearch = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return searchItems.slice(0, 6);
    return searchItems
      .filter((item) => item.toLowerCase().includes(normalized))
      .slice(0, 8);
  }, [query, searchItems]);

  const navigate = (page: string) => {
    onNavigate(page);
    setSearchOpen(false);
    setQuery("");
  };

  const isCurrent = (page: string) => {
    if (page === "Pricing") return activePage === "Pricing" || activePage === "API Prices";
    if (page === "Subscription Prices") return isSubscriptionPage;
    if (page === "Models") return activePage === "Models";
    if (page === "Playground") return activePage === "Playground";
    if (page === "Quickstart") return activePage === "Quickstart" || activePage === "Overview";
    return activePage === page;
  };

  return (
    <header className="site-header sticky top-0 z-40 border-b border-neutral-200/80 bg-white/95 backdrop-blur-md dark:border-neutral-800/80 dark:bg-[#0d0d0d]/95">
      <div className="flex h-14 w-full items-center justify-between px-3 sm:px-4 lg:px-6">
        {/* Left: Mobile hamburger + Brand logo */}
        <div className="flex items-center gap-3 sm:gap-6">
          <button
            type="button"
            aria-label={mobileOpen ? t("closeNavigation") : t("openNavigation")}
            aria-expanded={mobileOpen}
            aria-controls="site-navigation"
            onClick={onToggleMobile}
            className="grid h-8 w-8 place-items-center rounded-md text-neutral-600 hover:text-neutral-900 lg:hidden dark:text-neutral-400 dark:hover:text-white"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => navigate("Overview")}
            className="site-header-brand group flex items-center gap-2.5 text-left transition"
          >
            <img
              src={`${import.meta.env.BASE_URL}assets/lingofusion-logo-square.png`}
              alt="LingoFusion"
              width="32"
              height="32"
              className="h-8 w-8 shrink-0 object-contain drop-shadow-sm transition group-hover:scale-105"
            />
            <div className="flex flex-col leading-none">
              <span className="text-[13.5px] font-bold tracking-tight text-neutral-900 dark:text-white">
                LingoFusion
              </span>
              <span className="mt-0.5 text-[10px] font-semibold tracking-wider text-neutral-500 uppercase dark:text-neutral-400">
                API
              </span>
            </div>
          </button>

          {/* Center/Left Nav links */}
          <nav aria-label="Developer portal" className="ml-4 hidden items-center gap-1 2xl:flex">
            {navItems.map((item) => {
              const active = isCurrent(item.page);
              return (
                <a
                  key={item.label}
                  href={`${import.meta.env.BASE_URL}${item.href}`}
                  aria-current={active && (item.page !== "Quickstart" || activePage === "Quickstart") ? "page" : undefined}
                  onClick={(event) => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    navigate(item.page);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-neutral-100 text-neutral-950 font-semibold dark:bg-neutral-800/80 dark:text-white"
                      : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>

        {/* Right: Live Balance, Search, Language, Theme, Dashboard */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Live Balance Indicator */}
          <button
            type="button"
            onClick={() => navigate("Playground")}
            title="Live Prepaid Balance (Click to open Playground & Deposit)"
            data-testid="header-live-balance"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/20"
          >
            <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden text-[11px] font-medium text-emerald-700/80 xl:inline dark:text-emerald-300/80">Balance:</span>
            <span className="font-sans tabular-nums tracking-tight" data-testid="header-balance-amount">
              {unlimitedBalance ? "∞" : `$${formatUsd(Number(balanceUsd) || 0)}`}
            </span>
            <PlusCircle className="h-3 w-3 text-emerald-600/80 dark:text-emerald-400/80" />
          </button>

          {/* Minimal Search bar */}
          <ChallengeLauncher compact onSignIn={onOpenAuth} className={activePage === 'Playground' ? 'challenge-header-on-playground' : ''} />
          <div ref={searchRef} className="relative hidden w-44 xl:block lg:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredSearch[0]) navigate(filteredSearch[0]);
                if (e.key === "Escape") setSearchOpen(false);
              }}
              placeholder="Search API reference..."
              aria-label="Search API reference"
              className="h-8 w-full rounded-md border border-neutral-200 bg-neutral-50/80 pl-8 pr-10 text-xs text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-neutral-400 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-600"
            />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-neutral-200 bg-white px-1 py-0.2 font-mono text-[9px] text-neutral-400 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-500">
              ⌘K
            </span>

            {searchOpen && (
              <div className="absolute right-0 top-10 w-full rounded-md border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-800 dark:bg-[#141414]">
                {filteredSearch.length ? (
                  filteredSearch.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => navigate(item)}
                      className="block w-full rounded px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    >
                      {tc(item)}
                    </button>
                  ))
                ) : (
                  <p className="px-3 py-2 text-xs text-neutral-500">No results found</p>
                )}
              </div>
            )}
          </div>

          {/* Theme switcher */}
          <select
            value={themePreference}
            onChange={(event) => onThemeChange(event.target.value as "system" | "light" | "dark")}
            className="h-8 rounded-md border border-neutral-200 bg-transparent px-2 text-xs text-neutral-600 outline-none dark:border-neutral-800 dark:text-neutral-400"
            aria-label="Color theme"
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>

          {/* User Account / Sign In */}
          {currentUser && currentUser.provider !== "guest" ? (
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                className="inline-flex h-8 items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50/80 pl-1.5 pr-2.5 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <div className="relative flex h-5 w-5 items-center justify-center overflow-hidden rounded-full bg-neutral-900 text-[10px] font-bold text-white dark:bg-white dark:text-neutral-950">
                  {currentUser.avatar ? (
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    currentUser.name.charAt(0).toUpperCase()
                  )}
                  {currentUser.provider === "google" && !currentUser.avatar && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-white ring-1 ring-neutral-200 dark:ring-neutral-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#4285F4]" />
                    </span>
                  )}
                  {currentUser.provider === "apple" && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-neutral-900 ring-1 ring-neutral-200 dark:bg-white dark:ring-neutral-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-neutral-950" />
                    </span>
                  )}
                </div>
                <span className="hidden max-w-[90px] truncate sm:inline">
                  <span translate="no">{currentUser.name.split(" ")[0]}</span>
                </span>
                <ChevronDown className="h-3 w-3 text-neutral-400" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 top-10 z-50 w-64 rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#141414]">
                    <div className="border-b border-neutral-100 px-3 py-2.5 dark:border-white/10">
                      <div className="mb-2 flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-900 font-bold text-white dark:bg-white dark:text-neutral-950">
                          {currentUser.avatar ? (
                            <img
                              src={currentUser.avatar}
                              alt={currentUser.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            currentUser.name.charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                            <span translate="no">{currentUser.name}</span>
                          </p>
                          <p className="truncate text-[11px] text-neutral-400">
                            <span translate="no">{currentUser.email}</span>
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between rounded-lg bg-neutral-50 px-2.5 py-1.5 text-xs dark:bg-white/[0.04]">
                        <span className="text-neutral-500">Balance</span>
                        <span className="font-sans font-bold text-emerald-600 dark:text-emerald-400">
                          {unlimitedBalance ? "∞" : `$${formatUsd(Number(balanceUsd) || 0)}`}
                        </span>
                      </div>
                    </div>

                    <div className="py-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onDashboard("API Keys");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-neutral-400" />
                        <span>API Keys & Dashboard</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          if (onOpenSpendTracking) {
                            onOpenSpendTracking();
                          } else {
                            onDashboard();
                          }
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10"
                      >
                        <BarChart3 className="h-3.5 w-3.5 text-neutral-400" />
                        <span>Spend Tracking & Usage</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          navigate("Playground");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10"
                      >
                        <PlusCircle className="h-3.5 w-3.5 text-neutral-400" />
                        <span>Add Prepaid Balance</span>
                      </button>
                    </div>

                    <div className="border-t border-neutral-100 pt-1 text-xs dark:border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onOpenAuth?.();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10"
                      >
                        <span>Switch account</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onSignOut?.();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-300/80 bg-white px-3 text-xs font-semibold text-neutral-800 shadow-2xs transition hover:bg-neutral-50 hover:border-neutral-400 dark:border-white/15 dark:bg-white/5 dark:text-neutral-100 dark:hover:bg-white/10"
            >
              <User className="h-3.5 w-3.5 text-neutral-500" />
              <span>Sign In</span>
            </button>
          )}

          {/* Dashboard Button */}
          <button
            type="button"
            onClick={() => onDashboard()}
            className="hidden h-8 items-center gap-1.5 rounded-full bg-neutral-950 lg:inline-flex px-3.5 text-xs font-medium text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <span>Dashboard</span>
            <ExternalLink className="h-3 w-3 opacity-70" />
          </button>
        </div>
      </div>
    </header>
  );
}
