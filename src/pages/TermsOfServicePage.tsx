import { FileText, Shield } from "lucide-react";
import { withBasePath } from "../lib/utils";

type TermsOfServicePageProps = {
  onNavigate: (page: string) => void;
};

type TermsSection = {
  id: string;
  number: number;
  title: string;
};

const sections: TermsSection[] = [
  { id: "introduction", number: 1, title: "Introduction" },
  { id: "eligibility-and-availability", number: 2, title: "Eligibility and availability" },
  { id: "user-accounts", number: 3, title: "User accounts" },
  { id: "personal-and-commercial-use", number: 4, title: "Personal and commercial use" },
  { id: "free-and-paid-plans", number: 5, title: "Free and Paid plans" },
  { id: "subscription-renewals", number: 6, title: "Subscription renewals" },
  { id: "subscription-cancellation", number: 7, title: "Subscription cancellation" },
  { id: "refund-policy", number: 8, title: "Refund policy" },
  { id: "usage-allowances-and-expiration", number: 9, title: "Usage allowances and expiration" },
  { id: "subscription-modifications", number: 10, title: "Subscription modifications" },
  { id: "exhaustion-of-usage-allowances", number: 11, title: "Exhaustion of usage allowances" },
  { id: "developer-api", number: 12, title: "Developer API" },
  { id: "api-credentials-and-security", number: 13, title: "API credentials and security" },
  { id: "developer-api-credits", number: 14, title: "Developer API credits" },
  { id: "automatic-api-top-ups", number: 15, title: "Automatic API top-ups" },
  { id: "pricing-changes", number: 16, title: "Pricing changes" },
  { id: "model-and-feature-availability", number: 17, title: "Model and feature availability" },
  { id: "translation-and-generated-content-accuracy", number: 18, title: "Translation and generated content accuracy" },
  { id: "ownership-of-user-content", number: 19, title: "Ownership of user content" },
  { id: "content-and-model-training", number: 20, title: "Content and model training" },
  { id: "local-and-cloud-processing", number: 21, title: "Local and cloud processing" },
  { id: "data-storage-and-privacy", number: 22, title: "Data storage and privacy" },
  { id: "account-deletion", number: 23, title: "Account deletion" },
  { id: "user-responsibility-and-content", number: 24, title: "User responsibility and content" },
  { id: "prohibited-activities", number: 25, title: "Prohibited activities" },
  { id: "account-suspension-and-termination", number: 26, title: "Account suspension and termination" },
  { id: "appeals", number: 27, title: "Appeals" },
  { id: "lingofusion-intellectual-property", number: 28, title: "LingoFusion intellectual property" },
  { id: "local-models-and-third-party-components", number: 29, title: "Local models and third-party components" },
  { id: "service-availability", number: 30, title: "Service availability" },
  { id: "disclaimer-of-warranties", number: 31, title: "Disclaimer of warranties" },
  { id: "limitation-of-liability", number: 32, title: "Limitation of liability" },
  { id: "external-services", number: 33, title: "External services" },
  { id: "governing-law", number: 34, title: "Governing law" },
  { id: "changes-to-these-terms", number: 35, title: "Changes to these Terms" },
  { id: "severability", number: 36, title: "Severability" },
  { id: "contact-information", number: 37, title: "Contact information" },
  { id: "acceptance", number: 38, title: "Acceptance" },
];

export function TermsOfServicePage({ onNavigate }: TermsOfServicePageProps) {
  const openPrivacy = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onNavigate("Privacy Policy");
  };

  return (
    <div translate="no" className="mx-auto max-w-6xl py-2 sm:py-6">
      {/* Legal document switcher */}
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-2 rounded-full border border-neutral-900 bg-neutral-900 px-3.5 py-1.5 text-xs font-semibold text-white dark:border-white dark:bg-white dark:text-neutral-950">
          <FileText className="h-3.5 w-3.5" />
          Terms of Service
        </span>
        <a
          href={withBasePath("/privacy")}
          onClick={openPrivacy}
          className="inline-flex items-center gap-2 rounded-full border border-neutral-200/90 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-600 transition hover:border-neutral-300 hover:text-neutral-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-400 dark:hover:border-white/20 dark:hover:text-white"
        >
          <Shield className="h-3.5 w-3.5" />
          Privacy Policy
        </a>
      </div>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_16rem]">
        {/* Main Document */}
        <article className="min-w-0">
          <header className="border-b border-neutral-200/80 pb-8 dark:border-white/[0.08]">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              LingoFusion Legal
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950 dark:text-white sm:text-4xl">
              Terms of Service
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
          </header>

          <div className="mt-8 space-y-10 text-[15px] leading-7 text-neutral-700 dark:text-neutral-300">
            {/* 1 */}
            <section id="introduction" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                1. Introduction
              </h2>
              <p>Welcome to LingoFusion.</p>
              <p>
                These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of LingoFusion, including its
                desktop applications, mobile applications, websites, developer APIs, models, downloadable components and
                associated services (collectively, the &ldquo;Services&rdquo;).
              </p>
              <p>
                Throughout these Terms, &ldquo;LingoFusion,&rdquo; &ldquo;we,&rdquo; &ldquo;us&rdquo; and &ldquo;our&rdquo;
                refer to the operator of the Services under the LingoFusion brand.
              </p>
              <p>
                By creating an account and accepting these Terms, you enter into an agreement with LingoFusion. If you
                do not agree to these Terms, you must not access Services requiring acceptance.
              </p>
            </section>

            {/* 2 */}
            <section id="eligibility-and-availability" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                2. Eligibility and availability
              </h2>
              <p>LingoFusion does not impose a universal minimum age requirement.</p>
              <p>
                Users who have not reached the age of majority in their jurisdiction must obtain permission from a
                parent or legal guardian before creating an account, accepting these Terms or making purchases.
              </p>
              <p>Parents and legal guardians are responsible for supervising authorized use by minors.</p>
              <p>Additional eligibility restrictions may apply where required by applicable laws or service providers.</p>
              <p>
                LingoFusion is intended to be available worldwide, subject to applicable laws, sanctions, export
                restrictions and technical availability.
              </p>
            </section>

            {/* 3 */}
            <section id="user-accounts" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                3. User accounts
              </h2>
              <p>Each individual may maintain one LingoFusion account.</p>
              <p>Users are responsible for:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Providing accurate account information.</li>
                <li>Maintaining the security of their account and authentication credentials.</li>
                <li>Reporting suspected unauthorized access.</li>
                <li>Preventing unauthorized use of their account.</li>
              </ul>
              <p>
                Creating additional accounts to circumvent usage allowances, billing requirements or account
                restrictions is prohibited.
              </p>
              <p>
                Account sharing is permitted, provided it is conducted securely, with trusted individuals and without
                violating these Terms.
              </p>
              <p>
                The account owner remains responsible for authorized activity conducted through their account, subject to
                applicable legal protections.
              </p>
            </section>

            {/* 4 */}
            <section id="personal-and-commercial-use" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                4. Personal and commercial use
              </h2>
              <p>
                Both Free and Paid users may use LingoFusion for personal, educational, professional and commercial
                purposes.
              </p>
              <p>A Paid subscription is not required solely because a user intends to use the Services commercially.</p>
              <p>Commercial use remains subject to applicable laws, intellectual property rights and these Terms.</p>
            </section>

            {/* 5 */}
            <section id="free-and-paid-plans" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                5. Free and Paid plans
              </h2>
              <p>LingoFusion provides two account classifications:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Free:</strong> Access to designated
                  features and usage allowances without a recurring subscription payment.
                </li>
                <li>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Paid:</strong> Access to additional
                  features and allowances according to the user&apos;s purchased subscription configuration.
                </li>
              </ul>
              <p>
                Subscription allowances may include text translation, transcription, voice synthesis, live translation,
                document translation, image translation, dubbing, model usage and other available Services.
              </p>
              <p>Available features, allowances and applicable prices are displayed before purchase.</p>
              <p>Model names do not represent subscription classifications.</p>
            </section>

            {/* 6 */}
            <section id="subscription-renewals" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                6. Subscription renewals
              </h2>
              <p>Paid subscriptions automatically renew monthly unless cancelled before the next renewal date.</p>
              <p>
                By purchasing a recurring subscription, you authorize LingoFusion and its payment processors to charge
                your selected payment method according to your approved subscription configuration.
              </p>
              <p>Applicable prices, taxes, billing currency and recurring charges will be disclosed before purchase.</p>
              <p>Subscription renewal dates are determined by each user&apos;s individual billing cycle.</p>
            </section>

            {/* 7 */}
            <section id="subscription-cancellation" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                7. Subscription cancellation
              </h2>
              <p>Users may cancel their subscription at any time.</p>
              <p>
                Cancellation prevents future automatic renewals. Existing Paid benefits ordinarily remain available
                until the end of the current billing period.
              </p>
              <p>Upon expiration, the account returns to the Free plan unless another subscription is purchased.</p>
              <p>Cancellation does not automatically entitle users to a refund, except where required by applicable law.</p>
            </section>

            {/* 8 */}
            <section id="refund-policy" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                8. Refund policy
              </h2>
              <p>Except where required by applicable law, all purchases are final and non-refundable.</p>
              <p>This includes:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Subscription payments.</li>
                <li>Additional usage allowances.</li>
                <li>Developer API credits.</li>
                <li>Unused subscription benefits.</li>
                <li>Partially consumed Services.</li>
                <li>Other digital purchases.</li>
              </ul>
              <p>
                LingoFusion does not provide discretionary refunds solely because a user changes their mind, does not
                use purchased allowances or cancels a subscription before its expiration.
              </p>
              <p>
                Nothing in this policy restricts legally required refunds, reimbursements, cancellations or other
                consumer remedies.
              </p>
            </section>

            {/* 9 */}
            <section id="usage-allowances-and-expiration" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                9. Usage allowances and expiration
              </h2>
              <p>Recurring usage allowances reset on the user&apos;s individual subscription renewal date.</p>
              <p>Unused allowances do not accumulate or carry forward into subsequent billing periods.</p>
              <p>
                Additional allowances purchased during a billing period remain available until the next renewal date, at
                which point they expire where legally permitted.
              </p>
              <p>
                Upon renewal, allowances reset to the quantities included in the user&apos;s active subscription
                configuration.
              </p>
              <p>Usage allowances do not represent withdrawable cash balances.</p>
            </section>

            {/* 10 */}
            <section id="subscription-modifications" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                10. Subscription modifications
              </h2>
              <p>Users may increase or decrease their subscription allowances.</p>

              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">
                Increasing allowances
              </h3>
              <p>When a user increases their subscription allowances:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>The applicable additional charge becomes payable immediately.</li>
                <li>Additional allowances become available following successful payment.</li>
                <li>The updated recurring subscription price applies beginning with the next renewal.</li>
              </ul>

              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">
                Decreasing allowances
              </h3>
              <p>When a user decreases their subscription allowances:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Existing purchased allowances remain available until the end of the current billing period.</li>
                <li>Reduced allowances take effect on the next renewal date.</li>
                <li>The recurring subscription price is adjusted accordingly.</li>
              </ul>

              <p>Applicable charges and updated recurring prices will be disclosed before confirmation.</p>
            </section>

            {/* 11 */}
            <section id="exhaustion-of-usage-allowances" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                11. Exhaustion of usage allowances
              </h2>
              <p>
                When a user exhausts an allocated usage allowance, access to the affected feature may be temporarily
                restricted.
              </p>
              <p>Access may resume when:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>The subscription renews.</li>
                <li>Additional allowances are purchased.</li>
                <li>The user selects another available feature or processing method with sufficient allowances.</li>
              </ul>
              <p>Consumer subscriptions do not automatically incur additional usage charges without the user&apos;s authorization.</p>
            </section>

            {/* 12 */}
            <section id="developer-api" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                12. Developer API
              </h2>
              <p>
                The LingoFusion developer API allows developers to integrate LingoFusion&apos;s capabilities into their
                own applications, websites, products and services.
              </p>
              <p>Developers may:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Create commercial and non-commercial products.</li>
                <li>Distribute products under their own branding.</li>
                <li>Charge their own customers for products and services.</li>
                <li>
                  Integrate LingoFusion without publicly identifying or crediting LingoFusion, except where disclosure
                  is legally or contractually required.
                </li>
              </ul>
              <p>
                Developers remain responsible for their products, customers, security practices and compliance with
                applicable laws.
              </p>
            </section>

            {/* 13 */}
            <section id="api-credentials-and-security" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                13. API credentials and security
              </h2>
              <p>Developers are responsible for protecting their API credentials and preventing unauthorized access.</p>
              <p>
                API keys must not be exposed publicly or distributed in a manner that compromises account security.
              </p>
              <p>Developers must promptly revoke compromised credentials and report suspected unauthorized activity.</p>
              <p>
                Developers are responsible for authorized usage associated with their API credentials, subject to
                applicable legal protections.
              </p>
            </section>

            {/* 14 */}
            <section id="developer-api-credits" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                14. Developer API credits
              </h2>
              <p>
                Developer API usage is charged according to the applicable published rates and the Services consumed.
              </p>
              <p>
                Purchased API credits may expire following 12 consecutive months without qualifying API usage, where
                permitted by applicable law.
              </p>
              <p>
                API credits are intended exclusively for purchasing eligible LingoFusion Services and are not
                transferable or redeemable for cash, except where legally required.
              </p>
              <p>
                When an account has insufficient credits, API requests may be rejected until additional credits are
                purchased or an authorized automatic top-up succeeds.
              </p>
            </section>

            {/* 15 */}
            <section id="automatic-api-top-ups" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                15. Automatic API top-ups
              </h2>
              <p>Developers may optionally enable automatic credit replenishment.</p>
              <p>The following settings may be configured:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Minimum balance threshold:</strong>{" "}
                  Starting at $5.
                </li>
                <li>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Target balance:</strong> Up to
                  $50,000.
                </li>
                <li>
                  <strong className="font-semibold text-neutral-950 dark:text-white">
                    Monthly automatic top-up spending limit:
                  </strong>{" "}
                  Configurable by the developer.
                </li>
              </ul>
              <p>
                When the available balance falls below the configured threshold, LingoFusion may automatically charge
                the authorized payment method to restore the balance to the selected target amount, subject to the
                configured spending limit.
              </p>
              <p>Automatic top-ups may be disabled or modified through the developer account settings.</p>
              <p>Applicable currency, taxes and payment conditions will be displayed during configuration.</p>
            </section>

            {/* 16 */}
            <section id="pricing-changes" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                16. Pricing changes
              </h2>
              <p>
                LingoFusion reserves the right to modify subscription prices, API rates and other service charges,
                subject to applicable laws and existing contractual obligations.
              </p>
              <p>
                Existing subscribers and developers will ordinarily receive at least 14 days&apos; advance notice of
                applicable price increases.
              </p>
              <p>
                Where applicable law requires a longer notice period or additional consent, those requirements will
                apply.
              </p>
              <p>Subscription price increases will not retroactively change charges for an already purchased billing period.</p>
              <p>
                Users who do not accept an upcoming subscription price increase may cancel their subscription before the
                applicable renewal.
              </p>
            </section>

            {/* 17 */}
            <section id="model-and-feature-availability" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                17. Model and feature availability
              </h2>
              <p>
                LingoFusion may introduce, update, replace, improve or discontinue models, features and service
                components.
              </p>
              <p>The permanent availability of any particular model or feature is not guaranteed.</p>
              <p>
                Where reasonably possible, LingoFusion will provide at least 30 days&apos; advance notice before
                permanently discontinuing an existing model or feature.
              </p>
              <p>Immediate changes or suspensions may occur when necessary due to:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Security vulnerabilities.</li>
                <li>Legal or regulatory requirements.</li>
                <li>Third-party provider discontinuation.</li>
                <li>Technical emergencies.</li>
                <li>Circumstances beyond LingoFusion&apos;s reasonable control.</li>
              </ul>
              <p>These changes remain subject to applicable consumer rights and contractual obligations.</p>
            </section>

            {/* 18 */}
            <section id="translation-and-generated-content-accuracy" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                18. Translation and generated content accuracy
              </h2>
              <p>
                LingoFusion uses advanced language models, automated processing systems and translation technologies to
                provide its Services.
              </p>
              <p>
                Translations, transcriptions, generated responses and other outputs may contain inaccuracies, omissions,
                misunderstandings or incorrect information.
              </p>
              <p>
                LingoFusion does not guarantee that every output will be accurate, complete, appropriate or suitable for
                a particular purpose.
              </p>
              <p>Users are responsible for independently reviewing and verifying important content, particularly:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Medical information.</li>
                <li>Legal documents.</li>
                <li>Financial information.</li>
                <li>Immigration documents.</li>
                <li>Official government records.</li>
                <li>Safety-critical instructions.</li>
                <li>Certified or legally binding translations.</li>
              </ul>
              <p>
                LingoFusion does not replace qualified translators, medical professionals, legal professionals or other
                licensed specialists.
              </p>
            </section>

            {/* 19 */}
            <section id="ownership-of-user-content" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                19. Ownership of user content
              </h2>
              <p>
                Users retain all existing ownership rights in the content they submit to LingoFusion, including text,
                documents, images, audio, video and other materials.
              </p>
              <p>
                As between LingoFusion and the user, the user also retains or receives any rights LingoFusion may have
                in translations and other outputs generated for that user, to the extent permitted by law.
              </p>
              <p>LingoFusion does not claim ownership of user-submitted content or resulting translations.</p>
              <p>
                Users grant LingoFusion only the limited permission necessary to process their content and provide the
                requested Services.
              </p>
              <p>Users must possess the necessary rights or permissions to submit and process third-party content.</p>
              <p>
                LingoFusion does not guarantee that generated outputs are unique, copyrightable or free from third-party
                rights.
              </p>
            </section>

            {/* 20 */}
            <section id="content-and-model-training" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                20. Content and model training
              </h2>
              <p>
                LingoFusion does not use customer-submitted content, translations, conversations, documents or other
                outputs to train or improve models through training without the user&apos;s explicit consent.
              </p>
              <p>LingoFusion does not sell customer-submitted content.</p>
              <p>Third-party processing arrangements must be consistent with these commitments.</p>
              <p>Any optional participation in model-training programmes must be based on informed and voluntary consent.</p>
            </section>

            {/* 21 */}
            <section id="local-and-cloud-processing" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                21. Local and cloud processing
              </h2>
              <p>LingoFusion provides both local and cloud-based processing capabilities.</p>

              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">Local processing</h3>
              <p>
                When a feature operates entirely through a local model, the content required for that processing is
                handled directly on the user&apos;s device.
              </p>
              <p>
                Local processing may remain available without an internet connection, depending on the selected feature,
                installed models and technical requirements.
              </p>

              <h3 className="pt-2 text-base font-semibold text-neutral-950 dark:text-white">Cloud processing</h3>
              <p>
                When a cloud-based feature is selected, necessary content may be securely transmitted to
                LingoFusion&apos;s infrastructure and authorized third-party processing providers for the purpose of
                fulfilling the requested service.
              </p>
              <p>Such transmission does not transfer ownership of the user&apos;s content.</p>
              <p>
                Temporary processing and retention may occur according to applicable security requirements, provider
                policies and data protection laws.
              </p>
            </section>

            {/* 22 */}
            <section id="data-storage-and-privacy" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                22. Data storage and privacy
              </h2>
              <p>
                LingoFusion is designed to store translation history, conversations, uploaded files and other personal
                content locally on the user&apos;s device rather than maintaining permanent server-side content
                archives.
              </p>
              <p>LingoFusion may process and retain essential information required to operate the Services, including:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Account information.</li>
                <li>Authentication records.</li>
                <li>Subscription configurations.</li>
                <li>Usage statistics.</li>
                <li>Transaction records.</li>
                <li>Billing information.</li>
                <li>Security and fraud-prevention records.</li>
              </ul>
              <p>Payments may be processed by Stripe or other authorized payment providers.</p>
              <p>
                Further information concerning personal data collection, processing, retention and user rights will be
                provided in the{" "}
                <a
                  href={withBasePath("/privacy")}
                  onClick={openPrivacy}
                  className="font-medium text-neutral-950 underline decoration-neutral-400 underline-offset-4 transition hover:decoration-neutral-950 dark:text-white dark:decoration-neutral-600 dark:hover:decoration-white"
                >
                  LingoFusion Privacy Policy
                </a>
                .
              </p>
            </section>

            {/* 23 */}
            <section id="account-deletion" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                23. Account deletion
              </h2>
              <p>
                Users may request permanent deletion of their LingoFusion account and associated personal information.
              </p>
              <p>
                Certain records may be retained where required by applicable laws, taxation requirements, accounting
                obligations, fraud prevention or legitimate legal claims.
              </p>
              <p>
                Account deletion may result in the loss of access to subscriptions, API credentials, usage allowances
                and other account-associated benefits, subject to applicable legal rights.
              </p>
              <p>
                Locally stored content remains under the user&apos;s control and may require separate deletion from the
                user&apos;s device.
              </p>
            </section>

            {/* 24 */}
            <section id="user-responsibility-and-content" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                24. User responsibility and content
              </h2>
              <p>
                LingoFusion is a technology platform intended to facilitate translation, communication, information
                processing and multilingual accessibility.
              </p>
              <p>
                Users remain responsible for the content they submit, generate, translate, distribute or otherwise use
                through the Services.
              </p>
              <p>
                LingoFusion does not prohibit content solely because it is offensive, explicit, controversial,
                politically sensitive or otherwise objectionable.
              </p>
              <p>
                However, processing remains subject to applicable laws, technical limitations, third-party provider
                restrictions and these Terms.
              </p>
              <p>LingoFusion does not guarantee that every model will process every submitted request.</p>
              <p>The availability of a translation or generated output does not constitute endorsement of its content.</p>
            </section>

            {/* 25 */}
            <section id="prohibited-activities" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                25. Prohibited activities
              </h2>
              <p>Users must not use the Services to:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Commit fraud or engage in unlawful payment activities.</li>
                <li>Obtain unauthorized access to systems, accounts or information.</li>
                <li>Exploit vulnerabilities or interfere with service security.</li>
                <li>Circumvent subscription restrictions or usage allowances.</li>
                <li>Manipulate billing, credit balances or account entitlements.</li>
                <li>Intentionally disrupt or damage the Services.</li>
                <li>Distribute malicious software through the platform.</li>
                <li>Infringe applicable intellectual property or privacy rights.</li>
                <li>Engage in activities prohibited by applicable laws.</li>
              </ul>
              <p>Good-faith security research should be conducted only through authorized testing arrangements.</p>
            </section>

            {/* 26 */}
            <section id="account-suspension-and-termination" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                26. Account suspension and termination
              </h2>
              <p>
                LingoFusion reserves the right to immediately restrict, suspend or terminate access where reasonably
                necessary in response to serious abuse, fraud, security threats, unlawful activity or material
                violations of these Terms.
              </p>
              <p>
                Advance notice may not be provided when immediate action is necessary to protect users, infrastructure,
                payment systems or the integrity of the Services.
              </p>
              <p>
                Account suspension or termination does not eliminate outstanding lawful payment obligations or mandatory
                consumer remedies.
              </p>
            </section>

            {/* 27 */}
            <section id="appeals" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                27. Appeals
              </h2>
              <p>
                Users who believe their account was incorrectly restricted, suspended or terminated may submit an appeal
                through LingoFusion&apos;s designated support channels.
              </p>
              <p>LingoFusion will review submitted appeals and may restore access where appropriate.</p>
              <p>Submitting an appeal does not guarantee account reinstatement.</p>
            </section>

            {/* 28 */}
            <section id="lingofusion-intellectual-property" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                28. LingoFusion intellectual property
              </h2>
              <p>
                The LingoFusion name, branding, logos, proprietary software, interfaces, source code, designs and
                associated technologies are protected by applicable intellectual property laws.
              </p>
              <p>Users receive permission to access and use the Services in accordance with these Terms.</p>
              <p>Except where expressly authorized or legally permitted, users must not:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Reverse-engineer proprietary LingoFusion software.</li>
                <li>Decompile or disassemble protected components.</li>
                <li>Redistribute unauthorized copies of proprietary software.</li>
                <li>Extract proprietary source code.</li>
                <li>Misrepresent ownership of LingoFusion&apos;s intellectual property.</li>
              </ul>
              <p>These restrictions do not limit rights granted under applicable open-source licences.</p>
              <p>
                Authorized developer API integrations may operate under independent branding without attribution to
                LingoFusion, subject to Section 12.
              </p>
            </section>

            {/* 29 */}
            <section id="local-models-and-third-party-components" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                29. Local models and third-party components
              </h2>
              <p>
                Certain downloadable models, software libraries, fonts and other components may be distributed under
                independent licences.
              </p>
              <p>
                Users must comply with applicable third-party licence conditions when using, modifying or redistributing
                those components.
              </p>
              <p>
                LingoFusion&apos;s proprietary software restrictions do not override rights expressly granted by
                applicable third-party licences.
              </p>
              <p>Relevant licence information and acknowledgements will be made available where required.</p>
            </section>

            {/* 30 */}
            <section id="service-availability" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                30. Service availability
              </h2>
              <p>LingoFusion does not guarantee uninterrupted, continuous or error-free availability.</p>
              <p>Services may become temporarily unavailable due to:</p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Scheduled or emergency maintenance.</li>
                <li>Software updates.</li>
                <li>Server outages.</li>
                <li>Network interruptions.</li>
                <li>Third-party provider issues.</li>
                <li>Security incidents.</li>
                <li>Circumstances beyond LingoFusion&apos;s reasonable control.</li>
              </ul>
              <p>
                LingoFusion may temporarily restrict access to individual features when necessary to maintain service
                reliability, security or legal compliance.
              </p>
              <p>Mandatory consumer remedies remain available where applicable.</p>
            </section>

            {/* 31 */}
            <section id="disclaimer-of-warranties" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                31. Disclaimer of warranties
              </h2>
              <p>
                To the extent permitted by applicable law, the Services are provided on an &ldquo;as available&rdquo;
                and &ldquo;as is&rdquo; basis.
              </p>
              <p>
                LingoFusion does not make additional guarantees concerning uninterrupted availability, translation
                accuracy, fitness for a particular purpose or compatibility with every device or operating environment.
              </p>
              <p>
                Nothing in these Terms excludes statutory warranties, legal guarantees or other protections that cannot
                lawfully be excluded.
              </p>
            </section>

            {/* 32 */}
            <section id="limitation-of-liability" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                32. Limitation of liability
              </h2>
              <p>
                To the maximum extent permitted by applicable law, LingoFusion shall not be responsible for losses
                arising solely from a user&apos;s misuse of the Services, unauthorized modification of software or
                reliance on unverified outputs.
              </p>
              <p>
                Where legally permitted, liability for indirect, incidental, consequential or special damages may be
                limited, including losses associated with:
              </p>
              <ul className="list-disc space-y-1.5 pl-6">
                <li>Incorrect translations or generated content.</li>
                <li>Lost profits or business opportunities.</li>
                <li>Business interruptions.</li>
                <li>Loss of locally stored data.</li>
                <li>Third-party service interruptions.</li>
              </ul>
              <p>
                Nothing in these Terms excludes or limits liability where such exclusion or limitation is prohibited by
                law, including applicable liability for LingoFusion&apos;s own acts or omissions, intentional
                misconduct, gross fault or bodily or moral injury.
              </p>
              <p>Users retain all mandatory legal rights and remedies.</p>
            </section>

            {/* 33 */}
            <section id="external-services" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                33. External services
              </h2>
              <p>
                Certain LingoFusion features depend on external processing providers, payment processors, software
                components and other third-party services.
              </p>
              <p>
                External service availability, technical capabilities and operating restrictions may change
                independently of LingoFusion.
              </p>
              <p>
                LingoFusion will take reasonable steps to maintain service continuity but cannot guarantee the permanent
                availability of third-party technologies.
              </p>
              <p>The use of external services does not remove LingoFusion&apos;s obligations under applicable law.</p>
            </section>

            {/* 34 */}
            <section id="governing-law" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                34. Governing law
              </h2>
              <p>These Terms are governed by the applicable laws of the Province of Quebec and Canada.</p>
              <p>
                International users retain the benefit of mandatory consumer protection, privacy and other legal rights
                applicable in their respective jurisdictions.
              </p>
              <p>Nothing in these Terms requires users to surrender rights that cannot lawfully be waived.</p>
              <p>
                Users may pursue disputes through courts or other competent authorities where permitted by applicable
                law.
              </p>
            </section>

            {/* 35 */}
            <section id="changes-to-these-terms" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                35. Changes to these Terms
              </h2>
              <p>
                LingoFusion may update these Terms to reflect changes in its Services, business operations, legal
                obligations, security requirements or technical capabilities.
              </p>
              <p>Significant changes will ordinarily be communicated at least 30 days before taking effect.</p>
              <p>
                Where applicable law requires specific notices, longer notice periods, cancellation rights or additional
                consent, LingoFusion will comply with those requirements.
              </p>
              <p>
                Users will be required to review and expressly accept significant revisions where continued access
                requires acceptance.
              </p>
              <p>
                Users who do not accept revised Terms may discontinue use of the Services and exercise any applicable
                cancellation or refund rights.
              </p>
              <p>Changes will not retroactively remove rights or alter completed transactions where prohibited by law.</p>
            </section>

            {/* 36 */}
            <section id="severability" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                36. Severability
              </h2>
              <p>
                If any provision of these Terms is determined to be unlawful, invalid or unenforceable, that provision
                will be ineffective to the extent required by applicable law.
              </p>
              <p>The remaining provisions will continue to apply where legally permissible.</p>
            </section>

            {/* 37 */}
            <section id="contact-information" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                37. Contact information
              </h2>
              <p>
                For questions concerning these Terms, account disputes, legal matters, privacy inquiries or suspension
                appeals, users may contact LingoFusion through its designated official support and legal channels.
              </p>
              <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-4 text-sm dark:border-white/[0.08] dark:bg-white/[0.03] space-y-1.5">
                <p>
                  <strong className="font-semibold text-neutral-950 dark:text-white">Legal contact:</strong> [To be
                  established]
                </p>
                <p>
                  <strong className="font-semibold text-neutral-950 dark:text-white">
                    Business contact information:
                  </strong>{" "}
                  [To be established]
                </p>
              </div>
            </section>

            {/* 38 */}
            <section id="acceptance" className="scroll-mt-24 space-y-3.5">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                38. Acceptance
              </h2>
              <p>
                By accepting these Terms and creating a LingoFusion account, you acknowledge that you have had an
                opportunity to review the agreement and agree to comply with its applicable provisions.
              </p>
              <p>
                If you are accepting these Terms on behalf of an organization, you confirm that you are authorized to do
                so.
              </p>
              <p>Your acceptance does not constitute a waiver of mandatory legal rights.</p>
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
            <nav aria-label="Terms of Service sections" className="space-y-1.5 text-xs">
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
