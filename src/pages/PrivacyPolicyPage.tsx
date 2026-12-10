import { FileText, Shield } from "lucide-react";
import { withBasePath } from "../lib/utils";

type PrivacyPolicyPageProps = {
  onNavigate: (page: string) => void;
};

const sections = [
  { id: "overview", number: 1, title: "Overview" },
  { id: "local-first-storage", number: 2, title: "Local-first data storage" },
  { id: "local-and-cloud-processing", number: 3, title: "Local and cloud processing" },
  { id: "content-and-model-training", number: 4, title: "Content and model training" },
  { id: "information-we-process", number: 5, title: "Essential operational information" },
  { id: "payment-processing", number: 6, title: "Payment processing" },
  { id: "account-deletion-and-retention", number: 7, title: "Account deletion and retention" },
  { id: "governing-law-and-rights", number: 8, title: "Governing law and user rights" },
  { id: "contact-information", number: 9, title: "Contact information" },
];

export function PrivacyPolicyPage({ onNavigate }: PrivacyPolicyPageProps) {
  const openTerms = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onNavigate("Terms of Service");
  };

  return (
    <div translate="no" className="mx-auto max-w-6xl py-2 sm:py-6">
      {/* Legal document switcher */}
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <a
          href={withBasePath("/terms")}
          onClick={openTerms}
          className="inline-flex items-center gap-2 rounded-full border border-neutral-200/90 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-400 dark:hover:border-white/20 dark:hover:text-white"
        >
          <FileText className="h-3.5 w-3.5" />
          Terms of Service
        </a>
        <span className="inline-flex items-center gap-2 rounded-full border border-neutral-900 bg-neutral-900 px-3.5 py-1.5 text-xs font-semibold text-white dark:border-white dark:bg-white dark:text-neutral-950">
          <Shield className="h-3.5 w-3.5" />
          Privacy Policy
        </span>
      </div>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_16rem]">
        {/* Main Document */}
        <article className="min-w-0">
          <header className="border-b border-neutral-200/80 pb-8 dark:border-white/[0.08]">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              LingoFusion Legal
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950 dark:text-white sm:text-4xl">
              Privacy Policy
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-600 dark:text-neutral-400">
              <span className="font-semibold text-neutral-900 dark:text-neutral-200">LingoFusion</span>
              <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">•</span>
              <span className="font-semibold text-neutral-900 dark:text-neutral-200">Version 1.0</span>
              <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">•</span>
              <span>
                <strong className="font-semibold text-neutral-900 dark:text-neutral-200">Effective date:</strong>{" "}
                [To be determined]
              </span>
            </div>

            <div className="mt-5 rounded-xl border border-neutral-200/90 bg-neutral-50/80 p-4 text-xs leading-6 text-neutral-600 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-neutral-400">
              This page summarizes LingoFusion&apos;s core privacy commitments as reflected in the{" "}
              <a
                href={withBasePath("/terms")}
                onClick={openTerms}
                className="font-semibold text-neutral-950 underline decoration-neutral-400 underline-offset-4 transition hover:decoration-neutral-950 dark:text-white dark:decoration-neutral-600 dark:hover:decoration-white"
              >
                LingoFusion Terms of Service
              </a>
              . The complete, standalone Privacy Policy document is being finalized and will be published here.
            </div>
          </header>

          <div className="mt-8 space-y-10 text-[15px] leading-7 text-neutral-700 dark:text-neutral-300">
            <section id="overview" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                1. Overview
              </h2>
              <p>
                LingoFusion is built around user ownership and local-first privacy. This Privacy Policy describes how
                LingoFusion handles personal data and user content across its desktop applications, mobile applications,
                websites, developer APIs, models, downloadable components and associated services (collectively, the
                &ldquo;Services&rdquo;).
              </p>
            </section>

            <section id="local-first-storage" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                2. Local-first data storage
              </h2>
              <p>
                LingoFusion is designed to store translation history, conversations, uploaded files and other personal
                content locally on the user&apos;s device rather than maintaining permanent server-side content
                archives.
              </p>
              <p>
                Users retain ownership of the content they submit and the outputs generated for them, as set out in
                Section 19 of the{" "}
                <a
                  href={withBasePath("/terms")}
                  onClick={openTerms}
                  className="font-medium text-neutral-950 underline decoration-neutral-400 underline-offset-4 transition hover:decoration-neutral-950 dark:text-white dark:decoration-neutral-600 dark:hover:decoration-white"
                >
                  Terms of Service
                </a>
                .
              </p>
            </section>

            <section id="local-and-cloud-processing" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                3. Local and cloud processing
              </h2>
              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">Local processing</h3>
              <p>
                When a feature operates entirely through a local model, the content required for that processing is
                handled directly on your device and does not need to be transmitted to LingoFusion servers.
              </p>

              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">Cloud processing</h3>
              <p>
                When a cloud-based feature is selected, necessary content may be securely transmitted to
                LingoFusion&apos;s infrastructure and authorized third-party processing providers solely to fulfill the
                requested service. Temporary processing and retention may occur according to applicable security
                requirements, provider policies and data protection laws.
              </p>
            </section>

            <section id="content-and-model-training" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                4. Content and model training
              </h2>
              <p>
                LingoFusion does not use customer-submitted content, translations, conversations, documents or other
                outputs to train or improve models through training without the user&apos;s explicit consent.
              </p>
              <p>LingoFusion does not sell customer-submitted content.</p>
              <p>
                Third-party processing arrangements must be consistent with these commitments, and any optional
                participation in model-training programmes must be based on informed and voluntary consent.
              </p>
            </section>

            <section id="information-we-process" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                5. Essential operational information
              </h2>
              <p>
                LingoFusion may process and retain essential information required to operate the Services, including:
              </p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Account information.</li>
                <li>Authentication records.</li>
                <li>Subscription configurations.</li>
                <li>Usage statistics.</li>
                <li>Transaction records.</li>
                <li>Billing information.</li>
                <li>Security and fraud-prevention records.</li>
              </ul>
            </section>

            <section id="payment-processing" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                6. Payment processing
              </h2>
              <p>
                Payments may be processed by Stripe or other authorized payment providers. Payment details are handled
                in accordance with the applicable payment processor&apos;s security standards and privacy practices.
              </p>
            </section>

            <section id="account-deletion-and-retention" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                7. Account deletion and retention
              </h2>
              <p>
                Users may request permanent deletion of their LingoFusion account and associated personal information.
              </p>
              <p>
                Certain records may be retained where required by applicable laws, taxation requirements, accounting
                obligations, fraud prevention or legitimate legal claims.
              </p>
              <p>
                Locally stored content remains under the user&apos;s control and may require separate deletion from the
                user&apos;s device.
              </p>
            </section>

            <section id="governing-law-and-rights" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                8. Governing law and user rights
              </h2>
              <p>
                LingoFusion operates under the applicable laws of the Province of Quebec and Canada. International users
                retain the benefit of mandatory privacy, data protection and consumer protection rights applicable in
                their respective jurisdictions.
              </p>
            </section>

            <section id="contact-information" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                9. Contact information
              </h2>
              <p>
                For privacy inquiries, data access or deletion requests, or legal questions, please contact LingoFusion
                through its designated official support and legal channels.
              </p>
              <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-4 text-sm dark:border-white/[0.08] dark:bg-white/[0.03] space-y-1.5">
                <p>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Privacy &amp; Legal contact:</strong>{" "}
                  [To be established]
                </p>
                <p>
                  <strong className="font-semibold text-neutral-950 dark:text-white">
                    Business contact information:
                  </strong>{" "}
                  [To be established]
                </p>
              </div>
            </section>

            <hr className="border-neutral-200/80 dark:border-white/[0.08]" />

            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              &copy; 2026 LingoFusion. All rights reserved.
            </p>
          </div>
        </article>

        {/* Sticky Table of Contents */}
        <aside className="hidden xl:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto border-l border-neutral-200/80 pl-5 pr-2 dark:border-white/[0.08]">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              On this page
            </p>
            <nav aria-label="Privacy Policy sections" className="space-y-1.5 text-xs">
              {sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="block truncate py-0.5 text-neutral-500 transition hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white"
                >
                  {section.number}. {section.title}
                </a>
              ))}
            </nav>
          </div>
        </aside>
      </div>
    </div>
  );
}
