import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data", "platforms");
const README_PATH = path.join(ROOT, "README.md");

const VALID_TIERS = new Set(["featured", "tier-1", "tier-2", "tier-3", "tier-4"]);
const VALID_SUBMISSION_TYPES = new Set(["manual", "api", "mcp", "hybrid"]);
const VALID_STATUSES = new Set(["active", "degraded", "offline", "unverified"]);

const validateOnly = process.argv.includes("--validate-only");

function escapeCell(value) {
  return String(value ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function normalizeHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function statusBadge(status) {
  switch (status) {
    case "active":
      return "🟢 Live";
    case "degraded":
      return "🟡 Check";
    case "offline":
      return "🔴 Offline";
    default:
      return "⚪ Unverified";
  }
}

function typeBadge(type) {
  switch (type) {
    case "mcp":
      return "🔌 MCP";
    case "api":
      return "⚡ API";
    case "hybrid":
      return "🔌 Hybrid";
    default:
      return "Manual";
  }
}

function formatAuthority(p) {
  if (typeof p.authority === "number") return String(p.authority);
  if (typeof p.open_pagerank === "number") return `OPR ${p.open_pagerank.toFixed(1)}`;
  return "—";
}

function validatePlatform(p, filename) {
  const errors = [];
  const required = [
    "name",
    "slug",
    "tier",
    "tagline",
    "primary_audience",
    "mau",
    "cost",
    "url",
    "submit_url",
    "submission_type",
    "status",
  ];

  for (const field of required) {
    if (p[field] === undefined || p[field] === null || String(p[field]).trim() === "") {
      errors.push(`${filename}: missing required field "${field}"`);
    }
  }

  if (p.slug && !/^[a-z0-9-]+$/.test(p.slug)) {
    errors.push(`${filename}: invalid slug "${p.slug}" (use lowercase letters, numbers, hyphens)`);
  }
  if (p.slug && filename !== `${p.slug}.json`) {
    errors.push(`${filename}: filename must match slug ("${p.slug}.json")`);
  }
  if (!VALID_TIERS.has(p.tier)) {
    errors.push(`${filename}: invalid tier "${p.tier}"`);
  }
  if (!VALID_SUBMISSION_TYPES.has(p.submission_type)) {
    errors.push(`${filename}: invalid submission_type "${p.submission_type}"`);
  }
  if (!VALID_STATUSES.has(p.status)) {
    errors.push(`${filename}: invalid status "${p.status}"`);
  }

  for (const urlField of ["url", "submit_url"]) {
    if (p[urlField]) {
      try {
        const parsed = new URL(p[urlField]);
        if (!["http:", "https:"].includes(parsed.protocol)) {
          errors.push(`${filename}: "${urlField}" must use http or https`);
        }
      } catch {
        errors.push(`${filename}: invalid URL in "${urlField}": ${p[urlField]}`);
      }
    }
  }

  return errors;
}

async function loadPlatforms() {
  const entries = await fs.readdir(DATA_DIR);
  const jsonFiles = entries.filter((f) => f.endsWith(".json")).sort();
  const platforms = [];
  const errors = [];
  const seenSlugs = new Set();
  const seenHosts = new Set();

  for (const file of jsonFiles) {
    const raw = await fs.readFile(path.join(DATA_DIR, file), "utf8");
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      errors.push(`${file}: invalid JSON (${err.message})`);
      continue;
    }

    errors.push(...validatePlatform(data, file));

    if (seenSlugs.has(data.slug)) {
      errors.push(`${file}: duplicate slug "${data.slug}"`);
    }
    seenSlugs.add(data.slug);

    const host = normalizeHost(data.url);
    if (host && seenHosts.has(host)) {
      errors.push(`${file}: duplicate domain "${host}"`);
    }
    if (host) seenHosts.add(host);

    platforms.push(data);
  }

  if (errors.length > 0) {
    console.error("Validation failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
    process.exit(1);
  }

  return platforms;
}

function renderFeaturedCard(p) {
  const lines = [
    `### ⭐ ${p.name} — ${p.featured_badge || "Featured Platform"}`,
    "",
    `> **Editor's Pick (Built by the maintainer)** · **Status:** ${statusBadge(p.status)} · **Submission:** ${typeBadge(p.submission_type)}`,
    "",
    `- **Tagline**: ${p.tagline}`,
    `- **Best For**: ${p.best_for || "AI tools, developer tools, SaaS"}`,
    `- **Primary Audience**: ${p.primary_audience}`,
    `- **MAU**: ${p.mau}`,
    `- **Submission Cost**: ${p.cost}`,
    `- **Submission Time**: ${p.submission_time || "Varies"}`,
    `- **SEO Authority**: ${p.authority != null ? `DA/DR ${p.authority}` : "—"}`,
    `- **Website**: [${p.url}](${p.url})`,
    `- **Submission Link**: [${p.submit_url}](${p.submit_url})`,
  ];
  if (p.tips) lines.push(`- **Tips**: ${p.tips}`);
  return lines.join("\n");
}

function renderTier1Card(p) {
  const lines = [
    `### ${p.name}`,
    `- **Status**: ${statusBadge(p.status)} · **Type**: ${typeBadge(p.submission_type)}`,
    `- **Tagline**: ${p.tagline}`,
    `- **Primary Audience**: ${p.primary_audience}`,
    `- **MAU**: ${p.mau}`,
    `- **Submission Cost**: ${p.cost}`,
    `- **Best For**: ${p.best_for || "Startups, SaaS"}`,
    `- **Submission Time**: ${p.submission_time || "Varies"}`,
    `- **SEO Authority**: ${p.authority != null ? `DA/DR ${p.authority}` : "—"}`,
    `- **Submission Link**: [${p.submit_url}](${p.submit_url})`,
  ];
  if (p.tips) lines.push(`- **Tips**: ${p.tips}`);
  return lines.join("\n");
}

function renderTable(items, mode) {
  if (items.length === 0) return "_No platforms in this section yet._";

  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));

  if (mode === "tier-2") {
    const header = [
      "| # | Name | Tagline | MAU | Cost | DA/DR | Status | Type | Submit |",
      "|---|------|---------|-----|------|-------|--------|------|--------|",
    ];
    const rows = sorted.map(
      (p, i) =>
        `| ${i + 1} | **${escapeCell(p.name)}** | ${escapeCell(p.tagline)} | ${escapeCell(p.mau)} | ${escapeCell(p.cost)} | ${formatAuthority(p)} | ${statusBadge(p.status)} | ${typeBadge(p.submission_type)} | [Submit](${p.submit_url}) |`,
    );
    return [...header, ...rows].join("\n");
  }

  if (mode === "tier-3") {
    const header = [
      "| # | Name | Tagline | Best For | MAU | Cost | Status | Type | Submit |",
      "|---|------|---------|----------|-----|------|--------|------|--------|",
    ];
    const rows = sorted.map(
      (p, i) =>
        `| ${i + 1} | **${escapeCell(p.name)}** | ${escapeCell(p.tagline)} | ${escapeCell(p.best_for || p.category)} | ${escapeCell(p.mau)} | ${escapeCell(p.cost)} | ${statusBadge(p.status)} | ${typeBadge(p.submission_type)} | [Submit](${p.submit_url}) |`,
    );
    return [...header, ...rows].join("\n");
  }

  const header = [
    "| # | Name | Category | Primary Audience | MAU | Cost | Status | Type | Submit |",
    "|---|------|----------|------------------|-----|------|--------|------|--------|",
  ];
  const rows = sorted.map(
    (p, i) =>
      `| ${i + 1} | **${escapeCell(p.name)}** | ${escapeCell(p.category || p.tagline)} | ${escapeCell(p.primary_audience)} | ${escapeCell(p.mau)} | ${escapeCell(p.cost)} | ${statusBadge(p.status)} | ${typeBadge(p.submission_type)} | [Submit](${p.submit_url}) |`,
  );
  return [...header, ...rows].join("\n");
}

function buildReadme(platforms) {
  const active = platforms.filter((p) => p.status !== "offline");
  const offline = platforms.filter((p) => p.status === "offline");

  const featured = active.filter((p) => p.tier === "featured" || p.featured);
  const tier1 = active.filter((p) => p.tier === "tier-1" && !p.featured);
  const tier2 = active.filter((p) => p.tier === "tier-2" && !p.featured);
  const tier3 = active.filter((p) => p.tier === "tier-3" && !p.featured);
  const tier4 = active.filter((p) => p.tier === "tier-4" && !p.featured);

  const verifiedCount = platforms.filter((p) => p.status === "active").length;
  const mcpCount = platforms.filter((p) => p.submission_type === "mcp" || p.submission_type === "api" || p.submission_type === "hybrid").length;
  const lastUpdated = new Date().toISOString().slice(0, 10);

  const parts = [
    "# Awesome Launch Platforms 🚀",
    "",
    `> A curated, structured, health-checked list of **${platforms.length} launch platforms** to promote your startup, SaaS, AI tool, or developer tool.`,
    "",
    `[![Awesome](https://awesome.re/badge.svg)](https://awesome.re) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) ![Platforms](https://img.shields.io/badge/Platforms-${platforms.length}-blue) ![Verified Live](https://img.shields.io/badge/Verified%20Live-${verifiedCount}-brightgreen) ![MCP%20%2F%20API%20Ready](https://img.shields.io/badge/MCP%20%2F%20API%20Ready-${mcpCount}-purple)`,
    "",
    "Every entry is stored as structured JSON in [`data/platforms/`](data/platforms/) so pull requests never conflict, dead links get flagged automatically by GitHub Actions, and tools can consume this dataset directly.",
    "",
    "## Table of Contents",
    "",
    "- [Featured #1: Best for AI Tools & Dev Tools](#featured-1-best-for-ai-tools--dev-tools)",
    "- [Tier 1: High-Impact Launch Platforms](#tier-1-high-impact-launch-platforms)",
    "- [Tier 2: Startup Platforms](#tier-2-startup-platforms)",
    "- [Tier 3: AI & Tool Platforms](#tier-3-ai--tool-platforms)",
    "- [Tier 4: Niche & Specialized Platforms](#tier-4-niche--specialized-platforms)",
    ...(offline.length > 0 ? ["- [Offline / Paused Platforms](#offline--paused-platforms)"] : []),
    "- [Launch Strategy Guide](#launch-strategy-guide)",
    "- [For Directory Owners: MCP & API Ready](#for-directory-owners-mcp--api-ready)",
    "- [Automated Health Checks](#automated-health-checks)",
    "- [Contributing](#contributing)",
    "- [License](#license)",
    "",
    "---",
    "",
    "## Featured #1: Best for AI Tools & Dev Tools",
    "",
    featured.map(renderFeaturedCard).join("\n\n"),
    "",
    "---",
    "",
    "## Tier 1: High-Impact Launch Platforms",
    "",
    "Major community platforms that can drive significant launch-day traffic and strong SEO authority.",
    "",
    tier1.map(renderTier1Card).join("\n\n"),
    "",
    "---",
    "",
    "## Tier 2: Startup Platforms",
    "",
    "Startup directories and review platforms for backlinks and steady referral traffic.",
    "",
    renderTable(tier2, "tier-2"),
    "",
    "---",
    "",
    "## Tier 3: AI & Tool Platforms",
    "",
    "Specialized directories focused on AI tools, agents, and apps.",
    "",
    renderTable(tier3, "tier-3"),
    "",
    "---",
    "",
    "## Tier 4: Niche & Specialized Platforms",
    "",
    "Platforms tailored to specific audiences, communities, and verticals.",
    "",
    renderTable(tier4, "tier-4"),
    "",
  ];

  if (offline.length > 0) {
    parts.push(
      "---",
      "",
      "## Offline / Paused Platforms",
      "",
      "These platforms failed 3 consecutive automated health checks and are paused until they recover.",
      "",
      renderTable(offline, "tier-2"),
      "",
    );
  }

  parts.push(
    "---",
    "",
    "## Launch Strategy Guide",
    "",
    "### The 7-Day Timeline",
    "",
    "**Day 1–2: Platform Blitz**",
    "- Submit to 20–40 relevant Tier 2 / Tier 3 platforms for SEO and backlink foundation",
    "- Tailor your tagline and description to each audience — avoid copy-paste",
    "",
    "**Day 3: Product Hunt Prep**",
    "- Prepare your tagline, gallery images/GIF, and first maker comment",
    "- Line up early feedback from real users",
    "",
    "**Day 4: Community Seeding**",
    "- Post on Hacker News (Show HN) around 9–10 AM ET",
    "- Share your build story on Indie Hackers",
    "",
    "**Day 5: Product Hunt Launch**",
    "- Launch at 12:01 AM PT and reply thoughtfully to every comment",
    "",
    "**Day 6–7: Follow-Up**",
    "- Share results and lessons learned in relevant subreddits (`r/SaaS`, `r/SideProject`)",
    "- Track live links, referral traffic, and signups so you know which directories actually convert",
    "",
    "### Optimization Tips",
    "",
    "1. **Customize Your Pitch**: Match each platform's audience and tone",
    "2. **Sharp Visuals**: Use clean 16:9 thumbnails and a short product demo",
    "3. **Timing Matters**: Launch Tuesday–Thursday for strongest engagement",
    "4. **Keep Listings Fresh**: Update pricing, features, and screenshots after major releases",
    "5. **Verify Live Links**: Check approval status and backlink health 2 weeks post-launch",
    "",
    "---",
    "",
    "## For Directory Owners: MCP & API Ready",
    "",
    "Want higher-quality, structured submissions directly from founders' AI tools without browser bots or CAPTCHA spam?",
    "",
    "Add your platform with `submission_type: \"mcp\"` (or `\"api\"`) and include your `mcp_url` / `api_docs_url` in your JSON file under `data/platforms/`. Those platforms automatically receive a **🔌 MCP** or **⚡ API** badge here.",
    "",
    "> **Coming next — Launch Platforms:** This open dataset will power the upcoming **Launch Platforms** unified MCP Hub and tracking dashboard, letting founders submit once, monitor live links/backlinks, and keep listings fresh across every connected directory.",
    "",
    "---",
    "",
    "## Automated Health Checks",
    "",
    "A weekly GitHub Action runs `npm run check-health` to verify:",
    "- **DNS resolution** (catches expired/dead domains)",
    "- **SSL certificate validity & expiry**",
    "- **HTTP uptime, latency & parked-page detection** (anti-flapping: only marks offline after 3 consecutive failures)",
    "- **Optional Open PageRank** score when `OPEN_PAGERANK_API_KEY` is configured as a repository secret",
    "",
    "To run checks and regenerate this README locally (Node 20+):",
    "",
    "```bash",
    "npm run validate",
    "npm run build",
    "npm run check-health",
    "```",
    "",
    "---",
    "",
    "## Contributing",
    "",
    "Contributions are welcome! Add a single JSON file in [`data/platforms/`](data/platforms/) and open a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md) for the exact template and guidelines.",
    "",
    "---",
    "",
    "## License",
    "",
    "This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.",
    "",
    "---",
    "",
    "**Happy Launching! 🎉**",
    "",
    `*Last Generated: ${lastUpdated} · Do not edit README.md directly — edit JSON files in \`data/platforms/\` and run \`npm run build\`.*`,
    "",
  );

  return parts.join("\n");
}

async function main() {
  const platforms = await loadPlatforms();
  console.log(`Validated ${platforms.length} platform entries with 0 errors.`);

  if (!validateOnly) {
    const readme = buildReadme(platforms);
    await fs.writeFile(README_PATH, readme, "utf8");
    console.log(`Generated ${README_PATH}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
