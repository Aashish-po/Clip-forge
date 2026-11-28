# Security Policy

## Supported Versions

Security updates are applied to the latest active release branch and the `main` branch. Older pre-release tags do not receive backported patches.

| Version | Supported          |
| ------- | ------------------ |
| 1.0.x   | :white_check_mark: |
| 0.9.x   | :white_check_mark: |
| < 0.9   | :x:                |

## Reporting a Vulnerability

Please **do not** open public GitHub issues, pull requests, or discussions for security vulnerabilities.

### How to Report

1. **GitHub Private Vulnerability Reporting (Preferred):** Go to the **Security** tab of the ClipGrid repository and click **Report a vulnerability** to submit details privately.
2. **Email:** If you cannot use GitHub's advisory form, email `security@clipgrid.example.com` with the subject `[SECURITY] <short summary>`.

### What to Include

- Affected component or endpoint (e.g., frontend auth flow, FastAPI upload/processing routes, media storage, or webhook handlers).
- Step-by-step reproduction instructions, proof-of-concept request/payload, or screenshots.
- Potential impact (such as unauthorized media access, authentication bypass, SSRF, or remote code execution).

### Response & Disclosure Timeline

- **Acknowledgment:** Within **48 hours** of receiving your report.
- **Triage & Status Updates:** Initial severity assessment within **5 business days**, with progress updates at least every **7 days** until resolved.
- **If Accepted:** We will reproduce the issue, prepare and test a patch, coordinate a disclosure date with you once the fix is deployed, and credit you in the release notes (unless you prefer to remain anonymous).
- **If Declined:** We will provide a clear explanation if the behavior is intentional, non-exploitable, or outside the scope of ClipGrid's infrastructure.

## Scope & Safe Harbor

### In Scope

- Authentication, session management, and access control (`/auth/`, `/app`, `/reset`)
- API endpoints (`/api/`) and media upload/processing pipelines (`/media/`)
- Cross-site scripting (XSS), CSRF, SSRF, SQL/command injection, and exposed secrets

### Out of Scope

- Denial-of-Service (DoS/DDoS) or automated high-volume stress testing
- Missing rate limits or best-practice headers without a demonstrable exploit
- Vulnerabilities in third-party dependencies that are not exploitable within ClipGrid
- Social engineering or physical attacks

Please test only against accounts and media you own, and avoid accessing, modifying, or exfiltrating other users' data during research.
