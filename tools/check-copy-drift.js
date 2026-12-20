// Copy-drift guard: the public surface (README.md + dashboard/index.html) must mention every
// feature in the manifest below. This exists because the copy fell ~10 features behind the code
// in under a week of shipping (July 2026 sprint) — the numbers had drift guards (auto-research
// score.js), the FEATURES didn't. CI-gated.
//
// WHEN YOU SHIP A PUBLIC-SURFACE FEATURE (per .claude/commands/ship.md): add it to README.md,
// to the landing featureList JSON-LD, AND to this manifest in the same commit. When a feature
// is retired, remove it from all three.
const fs = require('fs');
const path = require('path');

const FEATURES = [
  { name: 'AI Web Studio',                 pattern: /AI Web Studio/i },
  { name: 'SEO + AEO agency',              pattern: /\bAEO\b/ },
  { name: 'AI-signal first-party analytics', pattern: /first-party.{0,60}analytics|analytics.{0,60}(AI.?crawler|GPTBot)|AI[- ]signal/is },
  { name: 'lead capture → CRM',            pattern: /lead[- ]capture|lead inbox|lead pipeline/i },
  { name: 'sales funnels',                 pattern: /funnel/i },
  { name: 'dynamic pages',                 pattern: /dynamic pages/i },
  { name: 'per-site Site Manager',         pattern: /site manager/i },
  { name: 'Open Knowledge Format bundles', pattern: /open knowledge format|\bOKF\b/i },
  { name: 'content provenance',            pattern: /provenance/i },
  { name: 'self-improve (Grok Build)',     pattern: /grok build/i },
  { name: 'custom domains + TLS',          pattern: /custom domain/i },
  { name: 'CRM',                           pattern: /\bCRM\b/ },
  { name: 'YouTube intelligence',          pattern: /youtube/i },
  { name: 'human-in-the-loop approval',    pattern: /human[- ]in[- ]the[- ]loop|approval gat/i },
  { name: 'operator oversight ledger',     pattern: /oversight ledger/i },
  { name: 'process-verified reasoning',    pattern: /process[- ]verified|verified[- ]steps/i },
  { name: 'automation authoring',          pattern: /automation[- ]authoring|author(s|ing)? (deterministic )?automations?/i },
  { name: 'LLM provider consultants',      pattern: /LLM [Cc]onsultant|provider consultant/i },
  { name: 'Communications Director',       pattern: /[Cc]ommunications [Dd]irector/ },
  { name: 'email nurture sequences',       pattern: /email sequence|nurture sequence|lead nurtur/i },
  { name: 'appointment booking',           pattern: /appointment/i },
  { name: 'CRM pipeline kanban',           pattern: /kanban|pipeline board/i },
  { name: 'Google Maps prospecting',       pattern: /local prospecting|maps prospect|business.profile prospect|prospecting/i },
  { name: 'Local SEO / GBP audit',         pattern: /local[- ]pack|GBP audit|google business profile.{0,40}audit|audit.{0,40}google business profile/i },
  { name: 'Knowledge & Records library',   pattern: /knowledge\s*&(amp;)?\s*records|company document library/i },
];

const SURFACES = ['README.md', 'dashboard/index.html'];

let failed = 0;
for (const surface of SURFACES) {
  const text = fs.readFileSync(path.join(__dirname, '..', surface), 'utf8');
  const missing = FEATURES.filter((f) => !f.pattern.test(text));
  if (missing.length) {
    failed++;
    console.error(`✗ ${surface} is missing: ${missing.map((m) => m.name).join(', ')}`);
  } else {
    console.log(`✓ ${surface}: all ${FEATURES.length} public features mentioned`);
  }
}

// Docs corpus (dashboard/docs/*.html) — AGGREGATE check: every feature must be documented
// SOMEWHERE across the docs, not on every page. ENFORCING since 2026-07-12 (the 7 features
// that had shipped ahead of their docs are now covered by analytics.html,
// web-studio-business.html, and agent-ready-sites.html) — shipping an undocumented feature
// fails CI like the surfaces above. Set false only for a deliberate, temporary grace period.
// (dashboard/blog/ is deliberately NOT audited — posts are topical marketing, not the
// reference surface; auditing them for feature mentions would just generate noise.)
const DOCS_ENFORCE = true;
const docsDir = path.join(__dirname, '..', 'dashboard', 'docs');
const docsCorpus = fs.readdirSync(docsDir).filter((f) => f.endsWith('.html'))
  .map((f) => fs.readFileSync(path.join(docsDir, f), 'utf8')).join('\n');
const undocumented = FEATURES.filter((f) => !f.pattern.test(docsCorpus));
if (undocumented.length) {
  const msg = `docs corpus (dashboard/docs) does not document: ${undocumented.map((m) => m.name).join(', ')}`;
  if (DOCS_ENFORCE) { failed++; console.error(`✗ ${msg}`); }
  else console.warn(`⚠ ${msg} (warn-only until DOCS_ENFORCE flips)`);
} else {
  console.log(`✓ docs corpus: all ${FEATURES.length} public features documented somewhere`);
}

// Agent Fleet table (README.md) — its per-tier Count cells plus the Total row must sum to the
// actual number of agent definitions in .claude/agents/. This drifted silently (70 vs. 73 real
// agents) because nothing checked the table's arithmetic against the filesystem.
const agentsDir = path.join(__dirname, '..', '.claude', 'agents');
const agentCount = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).length;
const readmeText = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8').replace(/\r/g, '');
const fleetTableMatch = readmeText.match(/\| Routing Tier \| Model\(s\) \| Effort \| Count \| Role \|\n(?:\|.*\|\n)+/);
if (!fleetTableMatch) {
  failed++;
  console.error('✗ Agent Fleet table not found in README.md (header row changed? update the regex in check-copy-drift.js)');
} else {
  const rows = fleetTableMatch[0].trim().split('\n').slice(2); // drop header + '---' separator
  let tierSum = 0;
  let totalRowValue = null;
  for (const row of rows) {
    const cells = row.split('|');
    const count = parseInt(cells[4].replace(/\*/g, '').trim(), 10);
    if (/\*\*Total\*\*/.test(cells[1])) {
      totalRowValue = count;
    } else {
      tierSum += count;
    }
  }
  if (tierSum !== agentCount || totalRowValue !== agentCount) {
    failed++;
    console.error(
      `✗ Agent Fleet table drift: tier rows sum to ${tierSum}, Total row says ${totalRowValue}, ` +
      `but .claude/agents/ has ${agentCount} agent files`
    );
  } else {
    console.log(`✓ Agent Fleet table: tier rows and Total both match ${agentCount} agents in .claude/agents/`);
  }
}

if (failed) {
  console.error('\nCopy drift detected — update the surface(s) above (and this manifest if a feature was retired).');
  process.exit(1);
}
