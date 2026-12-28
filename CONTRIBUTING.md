# Contributing to Awesome Launch Platforms

Thanks for helping keep this the most accurate, up-to-date launch directory list on GitHub!

Every platform lives in its own JSON file under `data/platforms/<slug>.json`. That way, pull requests never conflict with each other and our automated health checker can verify uptime, DNS, and SSL daily.

## How to Add a Platform

1. **Fork** this repository.
2. **Create a new file**: `data/platforms/<your-slug>.json` (lowercase, hyphens only, e.g., `my-directory.json`).
3. **Fill in the template**:

```json
{
  "name": "Example Directory",
  "slug": "example-directory",
  "tier": "tier-2",
  "tagline": "Short description of what the platform does",
  "category": "SaaS",
  "primary_audience": "Founders, indie hackers, early adopters",
  "mau": "100K",
  "cost": "Free",
  "best_for": "SaaS, web apps, dev tools",
  "submission_time": "2-3 days",
  "authority": 45,
  "authority_source": "reported",
  "dofollow": null,
  "url": "https://example.com",
  "submit_url": "https://example.com/submit",
  "submission_type": "manual",
  "mcp_url": null,
  "api_docs_url": null,
  "tips": "",
  "status": "unverified",
  "http_status": null,
  "dns_ok": null,
  "ssl_expires_at": null,
  "open_pagerank": null,
  "consecutive_failures": 0,
  "last_verified": null
}
```

### Field Notes

- **`tier`**:
  - `tier-1`: Major high-impact launch platforms
  - `tier-2`: Startup & SaaS launch platforms
  - `tier-3`: AI & tool directories
  - `tier-4`: Niche & specialized communities
- **`submission_type`**:
  - `manual`: Web form / community post
  - `api`: Offers a submission API/webhook
  - `mcp`: Offers an MCP server endpoint for direct AI submissions (gets an `MCP` badge!)
  - `hybrid`: Supports both manual and API/MCP
- **`mcp_url` / `api_docs_url`**: Optional, but recommended if your directory accepts automated or MCP-based submissions.

4. **Validate & regenerate `README.md`** (optional, Node 20+):

```bash
npm run validate
npm run build
```

*(Don't worry if you can't run it locally; GitHub Actions will also validate and keep the README synced after merge.)*

5. **Open a Pull Request** describing the platform.

If this directory helps you or your platform get discovered, please consider giving the repository a **Star** so more founders can find it!

## Submission Requirements

- Must be a legitimate, live launch platform or directory (not a paid submission agency, UI kit, or spam farm).
- Must have a working homepage and a clear way to submit products.
- No duplicate entries: check `data/platforms/` before adding.
