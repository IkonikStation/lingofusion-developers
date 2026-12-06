import { Check, ClipboardCopy, X } from "lucide-react";
import { useEffect, useState } from "react";

export type CreateApiKeyPayload = {
  name: string;
  projectId: string;
  ownedBy: "you" | "service_account";
  scopes: string[];
  expiresAt: string;
  spendLimit: number;
};

type ProjectOption = {
  id: string;
  name: string;
};

type CreateApiKeyModalProps = {
  projects: ProjectOption[];
  permissionScopes: string[];
  busy: boolean;
  createdSecret: string;
  tc: (text: string) => string;
  onClose: () => void;
  onCreate: (payload: CreateApiKeyPayload) => Promise<void>;
  onCopy: (secret: string) => Promise<void>;
};

const READ_ONLY_SCOPES = ["Usage read access", "Logs read access"];

function computeExpirationDate(preset: string, customDate: string): string {
  if (preset === "never") return "";
  if (preset === "custom") return customDate;
  const days = preset === "30d" ? 30 : preset === "60d" ? 60 : preset === "90d" ? 90 : 365;
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

export function CreateApiKeyModal({
  projects,
  permissionScopes,
  busy,
  createdSecret,
  tc,
  onClose,
  onCreate,
  onCopy,
}: CreateApiKeyModalProps) {
  const [ownedBy, setOwnedBy] = useState<"you" | "service_account">("you");
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [expirationPreset, setExpirationPreset] = useState<"never" | "30d" | "60d" | "90d" | "365d" | "custom">("never");
  const [customExpiresAt, setCustomExpiresAt] = useState("");
  const [spendLimitMode, setSpendLimitMode] = useState<"none" | "hard">("none");
  const [spendLimit, setSpendLimit] = useState(50);
  const [permissionMode, setPermissionMode] = useState<"all" | "restricted" | "read_only">("all");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["Text translation", "Music generation"]);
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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const scopes =
      permissionMode === "all"
        ? [...permissionScopes]
        : permissionMode === "read_only"
          ? [...READ_ONLY_SCOPES]
          : selectedScopes.length
            ? selectedScopes
            : ["Text translation"];
    await onCreate({
      name: name.trim() || "Default API Key",
      projectId: projectId || projects[0]?.id || "",
      ownedBy,
      scopes,
      expiresAt: computeExpirationDate(expirationPreset, customExpiresAt),
      spendLimit: spendLimitMode === "hard" ? Math.max(0, Number(spendLimit) || 0) : 0,
    });
  };

  const handleCopy = async () => {
    await onCopy(createdSecret);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-[60] grid place-items-center bg-neutral-950/60 p-4 dark:bg-black/75"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section className="modal-panel w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#1e1e1e]">
        {createdSecret ? (
          <div>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                {tc("Save your key")}
              </h3>
              <button
                type="button"
                aria-label={tc("Close")}
                onClick={onClose}
                className="grid h-8 w-8 place-items-center rounded-lg text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
              {tc("Please save this secret key somewhere safe and accessible. For security reasons, you won't be able to view it again.")}
            </p>
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-neutral-300 bg-neutral-50 p-1.5 pl-3 dark:border-white/15 dark:bg-[#141414]">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-neutral-950 select-all dark:text-neutral-100">
                {createdSecret}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-neutral-950 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                {copied ? tc("Copied") : tc("Copy")}
              </button>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {tc("Done")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                {tc("Create new secret key")}
              </h3>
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

            {/* Owned by */}
            <div>
              <span className="mb-1.5 block text-sm font-medium text-neutral-800 dark:text-neutral-200">
                {tc("Owned by")}
              </span>
              <div
                role="group"
                aria-label={tc("Owned by")}
                className="inline-flex rounded-lg bg-neutral-100 p-1 dark:bg-[#141414]"
              >
                {(
                  [
                    ["you", "You"],
                    ["service_account", "Service account"],
                  ] as const
                ).map(([value, label]) => {
                  const active = ownedBy === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setOwnedBy(value)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? "bg-white text-neutral-950 shadow-sm dark:bg-[#2c2c2c] dark:text-white"
                          : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      {tc(label)}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                {ownedBy === "you"
                  ? tc("This API key is tied to your user and can make requests against the selected project.")
                  : tc("This API key is tied to the selected project as a service account rather than an individual user.")}
              </p>
            </div>

            {/* Name */}
            <label className="block">
              <span className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium text-neutral-800 dark:text-neutral-200">
                <span>{tc("Name")}</span>
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">{tc("Optional")}</span>
              </span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={tc("My Test Key")}
                autoFocus
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition placeholder:text-neutral-400 focus:border-neutral-600 dark:border-white/15 dark:bg-[#141414] dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-neutral-400"
              />
            </label>

            {/* Project */}
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-neutral-800 dark:text-neutral-200">
                {tc("Project")}
              </span>
              <select
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className="clean-select h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-600 dark:border-white/15 dark:bg-[#141414] dark:text-neutral-100 dark:focus:border-neutral-400"
              >
                {projects.map((project) => (
                  <option translate="no" key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>

            {/* Expiration */}
            <div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-neutral-800 dark:text-neutral-200">
                  {tc("Expiration")}
                </span>
                <select
                  value={expirationPreset}
                  onChange={(event) =>
                    setExpirationPreset(event.target.value as "never" | "30d" | "60d" | "90d" | "365d" | "custom")
                  }
                  className="clean-select h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-600 dark:border-white/15 dark:bg-[#141414] dark:text-neutral-100 dark:focus:border-neutral-400"
                >
                  <option value="never">{tc("Never")}</option>
                  <option value="30d">{tc("30 days")}</option>
                  <option value="60d">{tc("60 days")}</option>
                  <option value="90d">{tc("90 days")}</option>
                  <option value="365d">{tc("1 year")}</option>
                  <option value="custom">{tc("Custom date")}</option>
                </select>
              </label>
              {expirationPreset === "custom" && (
                <input
                  type="date"
                  value={customExpiresAt}
                  onChange={(event) => setCustomExpiresAt(event.target.value)}
                  className="mt-2 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-950 outline-none transition focus:border-neutral-600 dark:border-white/15 dark:bg-[#141414] dark:text-neutral-100 dark:focus:border-neutral-400"
                />
              )}
            </div>

            {/* Monthly spend limit */}
            <div>
              <span className="mb-1.5 block text-sm font-medium text-neutral-800 dark:text-neutral-200">
                {tc("Monthly spend limit")}
              </span>
              <div
                role="group"
                aria-label={tc("Monthly spend limit")}
                className="inline-flex rounded-lg bg-neutral-100 p-1 dark:bg-[#141414]"
              >
                {(
                  [
                    ["none", "No limit"],
                    ["hard", "Set hard limit"],
                  ] as const
                ).map(([value, label]) => {
                  const active = spendLimitMode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSpendLimitMode(value)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? "bg-white text-neutral-950 shadow-sm dark:bg-[#2c2c2c] dark:text-white"
                          : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      {tc(label)}
                    </button>
                  );
                })}
              </div>
              {spendLimitMode === "hard" && (
                <div className="relative mt-2">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-500">
                    $
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    step={1}
                    value={spendLimit}
                    onChange={(event) => setSpendLimit(Math.min(1000000, Math.max(1, Number(event.target.value) || 1)))}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-7 pr-12 text-sm text-neutral-950 outline-none transition focus:border-neutral-600 dark:border-white/15 dark:bg-[#141414] dark:text-neutral-100 dark:focus:border-neutral-400"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-500">
                    USD
                  </span>
                </div>
              )}
            </div>

            {/* Permissions */}
            <div>
              <span className="mb-1.5 block text-sm font-medium text-neutral-800 dark:text-neutral-200">
                {tc("Permissions")}
              </span>
              <div
                role="group"
                aria-label={tc("Permissions")}
                className="inline-flex rounded-lg bg-neutral-100 p-1 dark:bg-[#141414]"
              >
                {(
                  [
                    ["all", "All"],
                    ["restricted", "Restricted"],
                    ["read_only", "Read only"],
                  ] as const
                ).map(([value, label]) => {
                  const active = permissionMode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPermissionMode(value)}
                      className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? "bg-white text-neutral-950 shadow-sm dark:bg-[#2c2c2c] dark:text-white"
                          : "text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      {tc(label)}
                    </button>
                  );
                })}
              </div>
              {permissionMode === "restricted" && (
                <div className="mt-2.5 grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 dark:border-white/10 dark:bg-[#141414]">
                  {permissionScopes.map((scope) => (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-neutral-700 hover:bg-neutral-200/60 dark:text-neutral-300 dark:hover:bg-white/5"
                    >
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(scope)}
                        onChange={(event) =>
                          setSelectedScopes((current) =>
                            event.target.checked
                              ? [...current, scope]
                              : current.filter((item) => item !== scope),
                          )
                        }
                      />
                      <span className="truncate">{tc(scope)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Footer actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-white/10 dark:bg-[#2c2c2c] dark:text-neutral-200 dark:hover:bg-[#383838]"
              >
                {tc("Cancel")}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-neutral-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                {busy ? tc("Creating...") : tc("Create secret key")}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
