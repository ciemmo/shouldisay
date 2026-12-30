// src/app/privacy/page.tsx
// Privacy Policy page for ShouldISay (GDPR compliance)

import Link from "next/link";

export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-6 py-12">
      <header className="mb-12">
        <h1 className="text-3xl font-bold mb-4">Privacy Policy</h1>
        <p className="text-muted-foreground">
          <strong>Effective date:</strong> December 30, 2026{" "}
          <br />
          <strong>Last updated:</strong> December 30, 2026
        </p>
      </header>

      <article className="prose prose-lg max-w-none">
        <p>
          ShouldISay ("we", "us", "our") operates the ShouldISay website and
          service (the "Service"). This Privacy Policy explains how we collect,
          use, disclose, and protect your personal data when you use our
          Service.
        </p>
        <p>
          By using the Service, you agree to the collection and use of
          information in accordance with this policy.
        </p>

        <h2>1. Data Controller</h2>
        <p><strong>ShouldISay</strong></p>
        <p>Email: privacy@shouldisay.app</p>
        <p>
          If you have questions about this policy or wish to exercise your
          rights, contact us at the address above.
        </p>

        <h2>2. Information We Collect</h2>
        <h3>2.1 Account Data</h3>
        <p>
          When you create an account, we collect: email address, name
          (optional), profile image (optional), and password hash (we never
          store plaintext passwords).
        </p>

        <h3>2.2 Authentication &amp; Security Data</h3>
        <p>
          Two-factor authentication (TOTP) secrets (encrypted at rest), backup
          codes (hashed), login timestamps and IP addresses, failed login
          attempts and account lockout status, device fingerprints, browser,
          OS, and device type, session tokens and expiry times.
        </p>

        <h3>2.3 Analysis Data</h3>
        <p>
          When you submit text for tone analysis, we collect and process: the
          text you submit, a hash of the input text, analysis results (verdict,
          confidence, severity, categories, feedback), processing time and
          character count, model version used, and whether the analysis was
          part of a conversation.
        </p>

        <h3>2.4 Preferences</h3>
        <p>
          Theme (light/dark/system), language, email notification settings,
          default analysis options.
        </p>

        <h3>2.5 Subscription &amp; Billing Data</h3>
        <p>
          Subscription status and plan, Stripe customer ID and subscription ID
          (we do not store full payment card details), current period end
          date, cancel-at-period-end setting.
        </p>

        <h3>2.6 Usage Statistics</h3>
        <p>
          Number of analyses performed this month, characters processed this
          month, monthly reset date.
        </p>

        <h3>2.7 Feedback Data</h3>
        <p>
          If you provide feedback on analysis results: feedback type, original
          and edited text, category feedback, and metadata associated with the
          feedback.
        </p>

        <h3>2.8 Cookies &amp; Similar Technologies</h3>
        <p>
          We use cookies as described in our Cookie Policy. Categories:
          Necessary (required for site functionality), Analytics (help us
          understand usage), Marketing (inform you about new features). You can
          manage your cookie preferences via the cookie consent banner.
        </p>

        <h2>3. How We Use Your Data</h2>
        <p>
          We use your personal data to provide and maintain the Service,
          authenticate your account, communicate with you, send service-related
          and (if you consent) marketing communications, analyze usage to
          improve the Service, and comply with legal obligations.
        </p>
        <p>
          We do <strong>not</strong> sell your personal data to third parties.
          We do <strong>not</strong> use your submitted text to train AI models
          without your explicit consent.
        </p>

        <h2>4. Data Sharing &amp; Processors</h2>
        <p>
          We share data only with the following service providers:
        </p>
        <table>
          <thead>
            <tr>
              <th>Processor</th>
              <th>Purpose</th>
              <th>Data Shared</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Stripe</td>
              <td>Payment processing, subscription management</td>
              <td>Customer ID, subscription ID, payment status (no card details)</td>
            </tr>
            <tr>
              <td>Resend</td>
              <td>Transactional email</td>
              <td>Email address, name, email content</td>
            </tr>
            <tr>
              <td>GitHub / Google</td>
              <td>OAuth authentication (optional)</td>
              <td>Profile info per their terms</td>
            </tr>
            <tr>
              <td>Hosting provider</td>
              <td>Infrastructure (servers, database)</td>
              <td>All data, processed on our behalf</td>
            </tr>
          </tbody>
        </table>
        <p>
          All processors are bound by data processing agreements (DPAs) that
          restrict how they may use your data.
        </p>

        <h2>5. Data Retention</h2>
        <table>
          <thead>
            <tr>
              <th>Data Type</th>
              <th>Retention</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Account profile</td>
              <td>Until account deletion</td>
            </tr>
            <tr>
              <td>Analyses</td>
              <td>Until account deletion</td>
            </tr>
            <tr>
              <td>Subscription &amp; billing</td>
              <td>Until account deletion (tax law minimum)</td>
            </tr>
            <tr>
              <td>Audit logs</td>
              <td>24 months</td>
            </tr>
            <tr>
              <td>Sessions</td>
              <td>Until revoked or expired</td>
            </tr>
            <tr>
              <td>Verification / password reset tokens</td>
              <td>24 hours</td>
            </tr>
            <tr>
              <td>Usage stats</td>
              <td>Until account deletion</td>
            </tr>
          </tbody>
        </table>
        <p>
          You may request deletion of your account and all associated data at
          any time (see Section 7).
        </p>

        <h2>6. Your Rights (GDPR &amp; Similar Laws)</h2>
        <p>
          Depending on your jurisdiction, you may have the right to access,
          rectify, erase, restrict processing, receive data portability, object
          to processing, withdraw consent, and lodge a complaint with a
          supervisory authority.
        </p>
        <p><strong>How to Exercise Your Rights:</strong></p>
        <ul>
          <li>
            <strong>Access / export:</strong> Use the "Export My Data" button
            in Settings, or contact privacy@shouldisay.app
          </li>
          <li>
            <strong>Rectify:</strong> Edit your profile in Settings, or
            contact us
          </li>
          <li>
            <strong>Erase / delete:</strong> Use the "Delete Account" button
            in Settings (requires password confirmation)
          </li>
          <li>
            <strong>Withdraw consent:</strong> Adjust cookie preferences via
            the cookie banner, or email privacy@shouldisay.app
          </li>
          <li>
            <strong>Complaint:</strong> Contact privacy@shouldisay.app first;
            you may also contact your local data protection authority
          </li>
        </ul>
        <p>
          We respond to all verified requests within 30 days.
        </p>

        <h2>7. Account Deletion</h2>
        <p>
          You can delete your account at any time from the Settings page.
          Account deletion permanently removes your profile, analyses,
          subscription, usage stats, sessions, devices, audit logs, feedback
          events, and API keys.
        </p>

        <h2>8. Security</h2>
        <p>
          We implement appropriate technical and organizational measures,
          including bcrypt password hashing (12 rounds), AES-256-GCM encryption
          of TOTP secrets, PBKDF2-hashed backup codes, rate limiting, account
          lockout, security audit logging, HTTPS enforcement, and security
          headers.
        </p>

        <h2>9. Children's Privacy</h2>
        <p>
          The Service is not intended for individuals under 13. We do not
          knowingly collect personal data from children under 13.
        </p>

        <h2>10. International Data Transfers</h2>
        <p>
          Your data may be processed in the United States or other countries
          where our service providers operate. We ensure adequate safeguards
          are in place where required.
        </p>

        <h2>11. Changes to This Policy</h2>
        <p>
          We may update this Privacy Policy from time to time. Changes are
          posted on this page with an updated "Last updated" date. We will
          notify you of material changes via email or through the Service.
        </p>

        <h2>12. Contact</h2>
        <p>
          <strong>Privacy inquiries:</strong> privacy@shouldisay.app<br />
          <strong>Security concerns:</strong> security@shouldisay.app
        </p>

        <div className="mt-8 pt-6 border-t">
          <p className="text-sm text-muted-foreground">
            Related documents:&nbsp;
            <Link href="/terms" className="text-brand hover:underline">
              Terms of Service
            </Link>&nbsp;|&nbsp;
            <Link href="/" className="text-brand hover:underline">
              Return to home
            </Link>
          </p>
        </div>
      </article>
    </div>
  );
}
