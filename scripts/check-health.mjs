import dns from "node:dns/promises";
import fs from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data", "platforms");

const CONCURRENCY = 6;
const HTTP_TIMEOUT_MS = 10000;
const TLS_TIMEOUT_MS = 6000;
const OPEN_PAGERANK_KEY = process.env.OPEN_PAGERANK_API_KEY || "";

const PARKED_PATTERNS = [
  /domain is for sale/i,
  /buy this domain/i,
  /this domain may be for sale/i,
  /sedoparking/i,
  /godaddy\.com\/domainsearch/i,
  /afternic\.com/i,
];

function getHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return null;
  }
}

async function checkDns(hostname) {
  try {
    await dns.lookup(hostname);
    return true;
  } catch {
    return false;
  }
}

function checkSsl(hostname) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: 443, servername: hostname, rejectUnauthorized: false },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (cert && cert.valid_to) {
            const iso = new Date(cert.valid_to).toISOString().slice(0, 10);
            resolve({ valid: socket.authorized, expiresAt: iso });
          } else {
            resolve({ valid: false, expiresAt: null });
          }
        } catch {
          resolve({ valid: false, expiresAt: null });
        } finally {
          socket.destroy();
        }
      },
    );
    socket.setTimeout(TLS_TIMEOUT_MS, () => {
      socket.destroy();
      resolve({ valid: false, expiresAt: null });
    });
    socket.on("error", () => {
      socket.destroy();
      resolve({ valid: false, expiresAt: null });
    });
  });
}

async function checkHttp(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": "AwesomeLaunchPlatformsBot/1.0 (+https://github.com/xioanchin/awesome-launch-platforms)",
        accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      },
    });
    const status = res.status;
    let parked = false;
    if (status >= 200 && status < 400) {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/html")) {
        const snippet = (await res.text()).slice(0, 6000);
        parked = PARKED_PATTERNS.some((rx) => rx.test(snippet));
      }
    }
    return { status, parked, error: null };
  } catch (err) {
    return { status: null, parked: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOpenPageRank(domains) {
  if (!OPEN_PAGERANK_KEY || domains.length === 0) return {};
  const results = {};
  const chunkSize = 100;
  for (let i = 0; i < domains.length; i += chunkSize) {
    const chunk = domains.slice(i, i + chunkSize);
    const params = chunk.map((d) => `domains[]=${encodeURIComponent(d)}`).join("&");
    try {
      const res = await fetch(
        `https://openpagerank.com/api/v1.0/getPageRank?${params}`,
        { headers: { "API-OPR": OPEN_PAGERANK_KEY } },
      );
      if (!res.ok) continue;
      const json = await res.json();
      for (const item of json.response || []) {
        if (item.domain && typeof item.page_rank_decimal === "number") {
          results[item.domain.toLowerCase()] = item.page_rank_decimal;
        }
      }
    } catch {
      // Ignore optional enrichment errors
    }
  }
  return results;
}

async function checkOne(platform, today) {
  const host = getHost(platform.url);
  if (!host) return platform;

  const dnsOk = await checkDns(host);
  let ssl = { valid: false, expiresAt: null };
  let http = { status: null, parked: false, error: "dns_failed" };

  if (dnsOk) {
    [ssl, http] = await Promise.all([checkSsl(host), checkHttp(platform.url)]);
  }

  let status = platform.status;
  let consecutiveFailures = platform.consecutive_failures || 0;

  if (dnsOk && http.status >= 200 && http.status < 400 && !http.parked) {
    status = "active";
    consecutiveFailures = 0;
  } else if (dnsOk && (http.status === 403 || http.status === 429)) {
    // Often bot-protection (Cloudflare, Reddit, etc.) — don't falsely mark offline
    status = "degraded";
    consecutiveFailures = 0;
  } else {
    consecutiveFailures += 1;
    status = consecutiveFailures >= 3 ? "offline" : "degraded";
  }

  return {
    ...platform,
    dns_ok: dnsOk,
    ssl_expires_at: ssl.expiresAt,
    http_status: http.status,
    status,
    consecutive_failures: consecutiveFailures,
    last_verified: today,
  };
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const files = (await fs.readdir(DATA_DIR)).filter((f) => f.endsWith(".json")).sort();
  const platforms = [];
  for (const file of files) {
    const raw = await fs.readFile(path.join(DATA_DIR, file), "utf8");
    platforms.push({ file, data: JSON.parse(raw) });
  }

  console.log(`Checking ${platforms.length} platforms (concurrency=${CONCURRENCY})...`);

  const updated = await runPool(platforms, CONCURRENCY, async ({ file, data }) => {
    const next = await checkOne(data, today);
    const label = next.status.toUpperCase().padEnd(8);
    console.log(`  [${label}] ${next.slug} (dns=${next.dns_ok}, http=${next.http_status ?? "err"})`);
    return { file, data: next };
  });

  if (OPEN_PAGERANK_KEY) {
    const hosts = [...new Set(updated.map((u) => getHost(u.data.url)?.replace(/^www\./, "")).filter(Boolean))];
    console.log(`Fetching Open PageRank for ${hosts.length} domains...`);
    const ranks = await fetchOpenPageRank(hosts);
    for (const item of updated) {
      const h = getHost(item.data.url)?.replace(/^www\./, "").toLowerCase();
      if (h && typeof ranks[h] === "number") {
        item.data.open_pagerank = ranks[h];
      }
    }
  }

  for (const { file, data } of updated) {
    await fs.writeFile(path.join(DATA_DIR, file), JSON.stringify(data, null, 2) + "\n", "utf8");
  }

  const summary = updated.reduce((acc, u) => {
    acc[u.data.status] = (acc[u.data.status] || 0) + 1;
    return acc;
  }, {});
  console.log("Done:", JSON.stringify(summary));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
