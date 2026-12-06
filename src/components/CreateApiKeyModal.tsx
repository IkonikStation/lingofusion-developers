import { Check, ChevronDown, ClipboardCopy, KeyRound, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";

export type CreateApiKeyPayload = {
  name: string;
  projectId: string;
  ownedBy: "personal" | "service";
  scopes: string[];
  expiresAt: string;
  spendLimit: number;
};

export type EditableApiKey = {
  id: string;
  name: string;
  projectId?: string;
  scopes?: string[];
  expiresAt?: string | null;
  spendLimitMicroCents?: number;
};

type ProjectOption = {
  id: string;
  name: string;
};

type CreateApiKeyModalProps = {
  mode?: "create" | "edit";
  initialKey?: EditableApiKey | null;
  projects: ProjectOption[];
  permissionScopes: string[];
  busy: boolean;
  createdSecret: string;
  tc: (text: string) => string;
  onClose: () => void;
  onSubmit: (payload: CreateApiKeyPayload) => Promise<void>;
  onCopy: (secret: string) => Promise<void>;
};

const READ_ONLY_SCOPES = ["Usage read access", "Logs read access"];

function computeExpirationDate(preset: string, customDate: string): string {
  if (preset === "never") return "";
  if (preset === "custom") return customDate;
  const days = preset === "30d" ? 30 : preset === "90d" ? 90 : 365;
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

function inferAccessMode(scopes: string[] | undefined, allScopes: string[]): "full" | "custom" | "read_only" {
  if (!Array.isArray(scopes) || !scopes.length || scopes.length >= allScopes.length) return "full";
  if (scopes.every((s) => READ_ONLY_SCOPES.includes(s))) return "read_only";
  return "custom";
}

export function CreateApiKeyModal({
  mode = "create",
  initialKey,
  projects,
  permissionScopes,
  busy,
  createdSecret,
  tc,
  onClose,
  onSubmit,
  onCopy,
}: CreateApiKeyModalProps) {
  const isEdit = mode === "edit" && Boolean(initialKey);
  const initialSpendDollars = initialKey?.spendLimitMicroCents
    ? Math.round(initialKey.spendLimitMicroCents / 100_000_000)
    : 0;

  const [name, setName] = useState(initialKey?.name ?? "");
  const [projectId, setProjectId] = useState(initialKey?.projectId || projects[0]?.id || "");
  const [accessMode, setAccessMode] = useState<"full" | "custom" | "read_only">(() =>
    isEdit ? inferAccessMode(initialKey?.scopes, permissionScopes) : "full",
  );
  const [selectedScopes, setSelectedScopes] = useState<string[]>(() =>
    Array.isArray(initialKey?.scopes) && initialKey.scopes.length
      ? initialKey.scopes
      : ["Text translation", "Music generation"],
  );
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(isEdit && (initialKey?.expiresAt || initialSpendDollars > 0)),
  );
  const [ownedBy, setOwnedBy] = useState<"personal" | "service">("personal");
  const [expirationPreset, setExpirationPreset] = useState<"never" | "30d" | "90d" | "365d" | "custom">(
    initialKey?.expiresAt ? "custom" : "never",
  );
  const [customExpiresAt, setCustomExpiresAt] = useState(initialKey?.expiresAt ?? "");
  const [hasSpendCap, setHasSpendCap] = useState(initialSpendDollars > 0);
  const [spendLimit, setSpendLimit] = useState(initialSpendDollars > 0 ? initialSpendDollars : 50);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!projectId && projects[0]?.id) {
      setProjectId(projects[0].id);
    }
  }, [projectId, projects]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  const handleFormSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const scopes =
      accessMode === "full"
        ? [...permissionScopes]
        : accessMode === "read_only"
          ? [...READ_ONLY_SCOPES]
          : selectedScopes.length
            ? selectedScopes
            : ["Text translation"];
    await onSubmit({
      name: name.trim() || "Default API Key",
      projectId: projectId || projects[0]?.id || "",
      ownedBy,
      scopes,
      expiresAt: computeExpirationDate(expirationPreset, customExpiresAt),
      spendLimit: hasSpendCap ? Math.max(0, Number(spendLimit) || 0) : 0,
    });
  };

  const handleCopy = async () => {
    await onCopy(createdSecret);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-[60] grid place-items-center bg-neutral-950/55 p-4 backdrop-blur-[2px] dark:bg-black/75"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section className="modal-panel w-full max-w-lg overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#121214]">
        {createdSecret ? (
          <div className="p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <Check className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                    {tc("Your API key is ready")}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {tc("Copy and store it now — it won't be displayed again.")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={tc("Close")}
                onClick={onClose}
                className="grid h-8 w-8 place-items-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-950 p-2 pl-3.5 dark:border-white/10">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-neutral-100 select-all">
                {createdSecret}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-neutral-950 transition hover:bg-neutral-200"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                {copied ? tc("Copied") : tc("Copy")}
              </button>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-neutral-950 px-5 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {tc("Done")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit}>
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-neutral-200/80 px-6 py-4 dark:border-white/[0.08]">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-white/10 dark:bg-white/[0.05] dark:text-neutral-200">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                    {isEdit ? tc("Edit API key") : tc("New API key")}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {isEdit
                      ? tc("Update label, project, access level, or limits.")
                      : tc("Generate a key for your LingoFusion workspace.")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={tc("Close")}
                onClick={onClose}
                disabled={busy}
                className="grid h-8 w-8 place-items-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="space-y-5 p-6">
              {/* Key label + Project in a compact 2-column row */}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 flex items-baseline justify-between text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    <span>{tc("Key label")}</span>
                    <span className="font-normal text-neutral-400 dark:text-neutral-500">{tc("Optional")}</span>
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={tc("e.g. Production app")}
                    autoFocus
                    className="h-10 w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition placeholder:text-neutral-400 focus:border-neutral-900 dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-white/40"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    {tc("Project")}
                  </span>
                  <select
                    value={projectId}
                    onChange={(event) => setProjectId(event.target.value)}
                    className="clean-select h-10 w-full rounded-xl border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-900 dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100 dark:focus:border-white/40"
                  >
                    {projects.map((project) => (
                      <option translate="no" key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Access level cards */}
              <div>
                <span className="mb-2 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  {tc("Access level")}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["full", "Full access", "All endpoints"],
                      ["custom", "Custom", "Pick scopes"],
                      ["read_only", "Read only", "Usage & logs"],
                    ] as const
                  ).map(([value, title, caption]) => {
                    const active = accessMode === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAccessMode(value)}
                        className={`rounded-xl border px-3 py-2.5 text-left transition ${
                          active
                            ? "border-neutral-950 bg-neutral-950/[0.04] dark:border-white/60 dark:bg-white/[0.08]"
                            : "border-neutral-200 bg-transparent hover:border-neutral-300 dark:border-white/10 dark:hover:border-white/20"
                        }`}
                      >
                        <p className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">{tc(title)}</p>
                        <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">{tc(caption)}</p>
                      </button>
                    );
                  })}
                </div>

                {accessMode === "custom" && (
                  <div className="mt-3 flex flex-wrap gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 dark:border-white/10 dark:bg-white/[0.02]">
                    {permissionScopes.map((scope) => {
                      const active = selectedScopes.includes(scope);
                      return (
                        <button
                          key={scope}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setSelectedScopes((current) =>
                              active ? current.filter((item) => item !== scope) : [...current, scope],
                            )
                          }
                          className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? "border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950"
                              : "border-neutral-300 bg-white text-neutral-600 hover:border-neutral-400 dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-300 dark:hover:border-white/30"
                          }`}
                        >
                          {tc(scope)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible optional limits & expiry */}
              <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((value) => !value)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-neutral-600 transition hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {tc("Optional limits & expiry")}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${showAdvanced ? "rotate-180" : ""}`}
                  />
                </button>

                {showAdvanced && (
                  <div className="space-y-3.5 border-t border-neutral-200/80 p-3.5 dark:border-white/[0.08]">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          {tc("Expiration")}
                        </span>
                        <select
                          value={expirationPreset}
                          onChange={(event) =>
                            setExpirationPreset(event.target.value as "never" | "30d" | "90d" | "365d" | "custom")
                          }
                          className="clean-select h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-950 outline-none dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100"
                        >
                          <option value="never">{tc("No expiry")}</option>
                          <option value="30d">{tc("30 days")}</option>
                          <option value="90d">{tc("90 days")}</option>
                          <option value="365d">{tc("1 year")}</option>
                          <option value="custom">{tc("Custom date")}</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1.5 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          {tc("Key type")}
                        </span>
                        <select
                          value={ownedBy}
                          onChange={(event) => setOwnedBy(event.target.value as "personal" | "service")}
                          className="clean-select h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-950 outline-none dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100"
                        >
                          <option value="personal">{tc("Personal key")}</option>
                          <option value="service">{tc("Service key")}</option>
                        </select>
                      </label>
                    </div>

                    {expirationPreset === "custom" && (
                      <input
                        type="date"
                        value={customExpiresAt}
                        onChange={(event) => setCustomExpiresAt(event.target.value)}
                        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-950 outline-none dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100"
                      />
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                        <input
                          type="checkbox"
                          checked={hasSpendCap}
                          onChange={(event) => setHasSpendCap(event.target.checked)}
                        />
                        <span>{tc("Set monthly spend cap")}</span>
                      </label>
                      {hasSpendCap && (
                        <div className="relative w-32">
                          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-neutral-500">
                            $
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={1000000}
                            step={1}
                            value={spendLimit}
                            onChange={(event) =>
                              setSpendLimit(Math.min(1000000, Math.max(1, Number(event.target.value) || 1)))
                            }
                            className="h-8 w-full rounded-lg border border-neutral-300 bg-white pl-6 pr-10 text-xs text-neutral-950 outline-none dark:border-white/15 dark:bg-white/[0.04] dark:text-neutral-100"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-neutral-500">
                            USD
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-neutral-200/80 bg-neutral-50/70 px-6 py-3.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-white/15 dark:bg-white/[0.05] dark:text-neutral-200 dark:hover:bg-white/10"
              >
                {tc("Cancel")}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {busy
                  ? isEdit
                    ? tc("Saving...")
                    : tc("Generating...")
                  : isEdit
                    ? tc("Save changes")
                    : tc("Generate key")}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
