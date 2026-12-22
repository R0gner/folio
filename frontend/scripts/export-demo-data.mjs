#!/usr/bin/env node
/**
 * Exports static JSON snapshots from a running Folio backend for GitHub Pages Demo Mode.
 * Zero external dependencies (Node 22 built-in fetch & fs).
 *
 * Usage:
 *   node frontend/scripts/export-demo-data.mjs --url http://127.0.0.1:8080 --out frontend/public/demo-api
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const baseUrl = getArg('--url', 'http://127.0.0.1:8080').replace(/\/+$/, '');
const outDir = path.resolve(getArg('--out', 'frontend/public/demo-api'));

const TIMEFRAMES = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

function formatIso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function rangeForTimeframe(tf) {
  const today = new Date();
  const to = formatIso(today);
  if (tf === 'MAX') return { from: undefined, to };
  const start = new Date(today);
  if (tf === '1M') start.setMonth(start.getMonth() - 1);
  else if (tf === '3M') start.setMonth(start.getMonth() - 3);
  else if (tf === 'YTD') start.setFullYear(start.getFullYear() - 1, 11, 31);
  else if (tf === '1Y') start.setFullYear(start.getFullYear() - 1);
  else if (tf === '3Y') start.setFullYear(start.getFullYear() - 3);
  else if (tf === '5Y') start.setFullYear(start.getFullYear() - 5);
  return { from: formatIso(start), to };
}

function buildQuery(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function fetchJson(apiPath) {
  const url = `${baseUrl}/api/v1${apiPath}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.json();
}

let writtenFiles = 0;
let totalBytes = 0;

function writeJson(relPath, data) {
  const fullPath = path.join(outDir, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const body = JSON.stringify(data);
  fs.writeFileSync(fullPath, body);
  writtenFiles += 1;
  totalBytes += Buffer.byteLength(body);
}

async function main() {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const health = await fetchJson('/health');
  writeJson('health.json', health);
  writeJson('auth-status.json', { authMode: 'none', authenticated: true });

  const filesResp = await fetchJson('/files');
  writeJson('files.json', filesResp);

  for (const file of filesResp.files ?? []) {
    const fid = encodeURIComponent(file.id);
    const fdir = `files/${fid}`;

    const accounts = await fetchJson(`/files/${fid}/accounts`);
    writeJson(`${fdir}/accounts.json`, accounts);

    // Full statement per cash account / depot (client pages it locally in demo mode)
    for (const owner of [...(accounts.accounts ?? []), ...(accounts.portfolios ?? [])]) {
      const oid = encodeURIComponent(owner.uuid);
      const ledger = await fetchJson(`/files/${fid}/accounts/${oid}/ledger?limit=1000`);
      writeJson(`${fdir}/ledger/${oid}.json`, ledger);
    }

    const holdings = await fetchJson(`/files/${fid}/holdings`);
    writeJson(`${fdir}/holdings.json`, holdings);

    const taxonomies = await fetchJson(`/files/${fid}/taxonomies`);
    writeJson(`${fdir}/taxonomies.json`, taxonomies);
    for (const tax of taxonomies.taxonomies ?? []) {
      const tid = encodeURIComponent(tax.id);
      writeJson(`${fdir}/holdings-grouped/${tid}.json`, await fetchJson(`/files/${fid}/holdings?groupBy=${tid}`));
      writeJson(`${fdir}/rebalancing/${tid}.json`, await fetchJson(`/files/${fid}/taxonomies/${tid}/rebalancing?includeNotHeld=false`));
    }

    writeJson(`${fdir}/attributes.json`, await fetchJson(`/files/${fid}/attributes`));
    writeJson(`${fdir}/plans-overview.json`, await fetchJson(`/files/${fid}/plans/overview`));

    const trades = await fetchJson(`/files/${fid}/trades`);
    writeJson(`${fdir}/trades.json`, trades);

    // Export all transactions (up to 1000 per page)
    const firstTx = await fetchJson(`/files/${fid}/transactions?limit=1000&offset=0`);
    const allTx = [...(firstTx.transactions ?? [])];
    while (allTx.length < (firstTx.totalCount ?? 0)) {
      const next = await fetchJson(
        `/files/${fid}/transactions?limit=1000&offset=${allTx.length}`,
      );
      if (!next.transactions || next.transactions.length === 0) break;
      allTx.push(...next.transactions);
    }
    writeJson(`${fdir}/transactions.json`, {
      ...firstTx,
      limit: allTx.length,
      offset: 0,
      transactions: allTx,
    });

    // Export timeframe-dependent views (overview, performance, dividends, taxonomy history)
    for (const tf of TIMEFRAMES) {
      const { from, to } = rangeForTimeframe(tf);
      const qs = buildQuery({ from, to });

      const overview = await fetchJson(`/files/${fid}/overview${qs}`);
      writeJson(`${fdir}/overview/${tf}.json`, overview);

      const perf = await fetchJson(`/files/${fid}/performance${qs}`);
      writeJson(`${fdir}/performance/${tf}.json`, perf);

      for (const part of ['calculation', 'monthly', 'contributors', 'securities', 'risk', 'wealth']) {
        const report = await fetchJson(`/files/${fid}/performance/${part}${qs}`);
        writeJson(`${fdir}/performance-${part}/${tf}.json`, report);
      }

      const divs = await fetchJson(`/files/${fid}/dividends${qs}`);
      writeJson(`${fdir}/dividends/${tf}.json`, divs);

      for (const tax of taxonomies.taxonomies ?? []) {
        const tid = encodeURIComponent(tax.id);
        const hist = await fetchJson(`/files/${fid}/taxonomies/${tid}/history${qs}`);
        writeJson(`${fdir}/taxonomy-history/${tid}/${tf}.json`, hist);
      }
    }

    // The day the "Biggest movers" tile asks for: the last one with prices.
    const { dayChangeDate: day } = (await fetchJson(`/files/${fid}/overview`)).kpis;
    if (day) {
      const before = new Date(`${day}T00:00:00Z`);
      before.setUTCDate(before.getUTCDate() - 1);
      const qs = buildQuery({ from: before.toISOString().slice(0, 10), to: day });
      writeJson(`${fdir}/performance-contributors/DAY.json`, await fetchJson(`/files/${fid}/performance/contributors${qs}`));
    }

    // Collect every referenced security UUID (open holdings + transactions + taxonomy positions)
    const secUuids = new Set();
    for (const h of holdings.holdings ?? []) {
      if (h.securityUuid) secUuids.add(h.securityUuid);
    }
    for (const tx of allTx) {
      if (tx.securityUuid) secUuids.add(tx.securityUuid);
    }

    for (const uuid of secUuids) {
      const detail = await fetchJson(
        `/files/${fid}/instruments/${encodeURIComponent(uuid)}`,
      );
      writeJson(`${fdir}/instruments/${encodeURIComponent(uuid)}.json`, detail);
    }
  }

  const kb = (totalBytes / 1024).toFixed(1);
  console.log(
    JSON.stringify({
      ok: true,
      outDir,
      filesWritten: writtenFiles,
      totalKb: Number(kb),
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
