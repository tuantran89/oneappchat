# Security Policy

## Supported Versions

Security fixes are applied to the latest minor release on the `main` branch.

| Version | Supported |
| ------- | --------- |
| Latest (`1.x`) | Yes |
| Older releases | No (please upgrade to the latest release) |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Instead, report them privately using **GitHub Private Vulnerability Reporting**:

1. Go to the **Security** tab of this repository.
2. Click **Report a vulnerability**.
3. Provide as much detail as possible:
   - Affected component (`apps/desktop`, `apps/mobile`, `packages/shared`, or release/packaging scripts)
   - Steps to reproduce or proof-of-concept
   - Impact assessment and any suggested mitigation

### What to Expect

- **Acknowledgment:** Within 72 hours of receiving your report.
- **Triage & Fix:** We will investigate, confirm the severity, and prepare a fix in a private branch before public disclosure.
- **Disclosure:** Once a patched release is published, we will coordinate disclosure and credit you if desired.

## Security Practices for Users

- Always verify downloaded release installers against the `SHA256SUMS.txt` file attached to each GitHub Release.
- Never share your local session partitions, credential vault files, or LAN sync pairing tokens.
