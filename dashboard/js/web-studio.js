// dashboard/js/web-studio.js
// ============================================================
//  AI Web Studio dashboard view. Talks to /api/web-studio/* (wired into server.js).
//  Globals consumed from app.js: fetchJSON(url,opts), escapeHtml(s), timeAgo(ts).
//  Exposes globals used by app.js: loadWebStudio(), onWebStudioEvent(msg).
//  Inline onclick handlers (wsOpen/wsDelete) are global function declarations.
// ============================================================

const wsState = {
  sites: [], limit: 1, used: 0,
  currentId: null, currentSite: null, files: [], currentFile: null,
  plan: null, tab: 'content',
  editor: null, dirty: false, wired: false, aiEditing: false,

};

const WS_PUBLISH_PHASES = {
  build: 'Building the site…',
  deploy: 'Deploying files…',
  vhost: 'Configuring the web server…',
  cert: 'Requesting the TLS certificate…',
  tls: 'Enabling HTTPS…',
};



// ---------- entry / list mode ----------
function loadWebStudio() {
  if (!wsState.wired) {
    wsState.wired = true;
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on('wsCreateBtn', 'click', wsCreate);
    on('wsClonePreviewBtn', 'click', wsClonePreview);
    on('wsTrendBtn', 'click', wsTrends);
    on('wsAssistToggle', 'click', wsAssistToggle);
    on('wsAssistWrite', 'click', wsAssistWrite);
    on('wsType', 'change', () => {
      const row = document.getElementById('wsCheckoutRow');
      if (row) row.style.display = ((document.getElementById('wsType') || {}).value === 'Funnel') ? '' : 'none';
    });
    on('wsImportZipBtn', 'click', wsImportZip);
    on('wsImportGhBtn', 'click', wsImportGithub);
    on('wsUpdateZipBtn', 'click', wsUpdateZip);
    on('wsBackBtn', 'click', wsBack);
    on('wsSaveBtn', 'click', wsSave);
    on('wsBuildBtn', 'click', wsBuild);
    on('wsSaveTemplateBtn', 'click', wsSaveTemplate);
    on('wsAiEditBtn', 'click', wsAiEdit);
    on('wsRefreshPreview', 'click', wsRefreshPreview);
    on('wsFileList', 'change', (e) => wsLoadFile(e.target.value));
    on('wsTabContent', 'click', () => wsSwitchTab('content'));
    on('wsTabArticles', 'click', () => wsSwitchTab('articles'));
    on('wsTabCode', 'click', () => wsSwitchTab('code'));
    on('wsTabManage', 'click', () => wsSwitchTab('manage'));
    on('wsSaveContentBtn', 'click', wsSaveContent);
    on('wsDnsCheckBtn', 'click', wsDnsCheck);
    on('wsSetupHostingBtn', 'click', wsSetupHosting);
    on('wsPublishBtn', 'click', wsPublish);
    on('wsUnpublishBtn', 'click', wsUnpublish);
    on('wsExportZipBtn', 'click', (e) => { e.preventDefault(); wsExportZip(); });
    on('wsExportGhBtn', 'click', wsExportGithub);
    on('wsExportMode', 'change', wsExportModeChange);
    on('wsOptimizeBtn', 'click', wsOptimize);
    on('wsVerifyProvBtn', 'click', wsVerifyProvenance);
    on('wsSecurityScanBtn', 'click', wsRunSecurityScan);
  }
  if (!wsState.currentId) {
    const em = document.getElementById('wsEditorMode'); if (em) em.style.display = 'none';
    const lm = document.getElementById('wsListMode'); if (lm) lm.style.display = 'block';
  }
  wsFetchAndRenderSites();
  wsPopulateBrandKits();
  wsPopulateTemplates();
}

// Fill the "apply a saved brand kit" picker in the create form from /api/brand-kits.
async function wsPopulateBrandKits() {
  const sel = document.getElementById('wsBrandKit');
  if (!sel) return;
  const data = await fetchJSON('/api/brand-kits');
  const kits = (data && data.kits) || [];
  const cur = sel.value;
  sel.innerHTML = '<option value="">Brand kit: none (or clone a URL below)</option>'
    + kits.map((k) => `<option value="${escapeHtml(k.id)}">${escapeHtml(k.name)}</option>`).join('');
  if (cur) sel.value = cur;
}

// Fill the "start from a template" picker + the saved-templates library list from
// /api/web-studio/templates (built-ins + the operator's own saved templates).
async function wsPopulateTemplates() {
  const sel = document.getElementById('wsTemplate');
  const lib = document.getElementById('wsTemplatesLibrary');
  const data = await fetchJSON('/api/web-studio/templates');
  const templates = Array.isArray(data) ? data : [];
  if (sel) {
    const cur = sel.value;
    const builtins = templates.filter(t => t.builtin);
    const mine = templates.filter(t => !t.builtin);
    const opt = (t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${t.category ? ' — ' + escapeHtml(t.category) : ''}</option>`;
    sel.innerHTML = '<option value="">Template: none (from scratch)</option>'
      + (builtins.length ? `<optgroup label="Starters">${builtins.map(opt).join('')}</optgroup>` : '')
      + (mine.length ? `<optgroup label="Your templates">${mine.map(opt).join('')}</optgroup>` : '');
    if (cur) sel.value = cur;
  }
  // Library management: list the operator's OWN saved templates with a delete control (built-ins are
  // read-only and only appear in the picker above).
  if (lib) {
    const mine = templates.filter(t => !t.builtin);
    lib.innerHTML = mine.length
      ? `<span class="ws-hint" style="width:100%;">Your saved templates:</span>` + mine.map(t =>
          `<span class="ws-chip" style="display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border,#2a2a2a);border-radius:6px;padding:3px 8px;font-size:12px;">
             ${escapeHtml(t.name)}
             <button class="btn btn-sm btn-danger" style="padding:0 6px;line-height:1.4;" title="Delete template" onclick="wsDeleteTemplate('${escapeHtml(t.id)}')">&#10005;</button>
           </span>`).join('')
      : '';
  }
}

// Save the currently-open (built) site as a reusable template.
async function wsSaveTemplate() {
  if (!wsState.currentId) return;
  const name = window.prompt('Name this template:', (wsState.currentSite && wsState.currentSite.name) || 'My template');
  if (name == null || !name.trim()) return;
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/save-template`, { method: 'POST', body: { name: name.trim() } });
  if (r && r.error) { alert('Could not save template: ' + r.error); return; }
  await wsPopulateTemplates();
  alert('Template saved. It’s now in the "Start from a template" picker.');
}

async function wsDeleteTemplate(id) {
  if (!window.confirm('Delete this saved template? This cannot be undone.')) return;
  const r = await fetchJSON(`/api/web-studio/templates/${id}`, { method: 'DELETE' });
  if (r && r.error) { alert('Could not delete: ' + r.error); return; }
  await wsPopulateTemplates();
}

async function wsFetchAndRenderSites() {
  const data = await fetchJSON('/api/web-studio/sites');
  wsRenderSites(data || {});
}

function wsRenderSites(data) {
  wsState.sites = (data && data.sites) || [];
  wsState.limit = data ? data.limit : 1;          // null over the wire == unlimited (Enterprise)
  wsState.used = (data && data.used != null) ? data.used : wsState.sites.length;

  const limitTxt = (wsState.limit == null) ? 'unlimited' : wsState.limit;
  const badge = document.getElementById('wsLimitBadge');
  if (badge) badge.textContent = `${wsState.used} / ${limitTxt} sites`;

  const atLimit = (typeof wsState.limit === 'number') && wsState.used >= wsState.limit;
  const btn = document.getElementById('wsCreateBtn');
  if (btn) btn.disabled = atLimit;
  const hint = document.getElementById('wsCreateHint');
  if (hint) hint.textContent = atLimit ? 'Site limit reached for your plan — upgrade for more sites.' : '';

  const wrap = document.getElementById('wsSites');
  if (!wrap) return;
  if (!wsState.sites.length) {
    wrap.innerHTML = '<div class="empty-state">No sites yet. Describe one above to generate it.</div>';
    return;
  }
  wrap.innerHTML = wsState.sites.map((s) => `
    <div class="ws-site-card">
      <div>
        <div><strong>${escapeHtml(s.name)}</strong> <span class="ws-badge ${s.status}">${escapeHtml(s.status)}</span></div>
        <div class="ws-site-meta">${s.domain ? escapeHtml(s.domain) + ' &middot; ' : ''}${s.redesignedFrom ? 'redesigned from ' + escapeHtml(s.redesignedFrom) + ' &middot; ' : ''}${s.researchedFrom ? 'affiliate page (researched ' + escapeHtml(s.researchedFrom) + ') &middot; ' : ''}${s.chatEnabled ? '&#128172; chat &middot; ' : ''}${s.lastBuiltAt ? 'built ' + timeAgo(s.lastBuiltAt) : 'created ' + timeAgo(s.createdAt)}</div>
        ${['failed', 'build_failed', 'delete_failed', 'unpublish_failed'].includes(s.status) && s.error ? `<div class="ws-site-error">${escapeHtml(s.error)}</div>` : ''}
      </div>
      <div class="ws-row">
        <button class="btn" onclick="wsOpen('${s.id}')">Open</button>
        <button class="btn" onclick="wsDelete('${s.id}')">Delete</button>
      </div>
    </div>`).join('');
}

// ---------- Manage tab: the site's business dashboard (owner-scoped server-side) ----------
async function wsLoadManage() {
  const pane = document.getElementById('wsManagePane');
  if (!pane || !wsState.currentId) return;
  pane.innerHTML = '<div class="empty-state">Loading site overview…</div>';
  const [an, leadsR] = await Promise.all([
    fetchJSON(`/api/web-studio/sites/${wsState.currentId}/analytics?days=30`),
    fetchJSON(`/api/web-studio/sites/${wsState.currentId}/leads`),
  ]);
  const s = wsState.currentSite || {};
  const leads = (leadsR && leadsR.leads) || [];
  const liveUrl = s.domain ? `https://${s.domain}` : '';
  const stat = (v, label) => `<div class="an-stat"><div class="an-stat-value">${escapeHtml(String(v))}</div><div class="an-stat-label">${escapeHtml(label)}</div></div>`;
  const aiHits = (an && an.ok) ? an.botHits : '—';
  const views = (an && an.ok) ? an.pageviews : '—';
  const aiRefs = (an && an.ok) ? (an.aiReferrers || []).reduce((a, r) => a + r.count, 0) : '—';
  const leadRows = leads.length ? leads.slice(0, 25).map((l) => `
    <div class="an-feed-row">
      <strong>${escapeHtml(l.name || l.email)}</strong>
      <a href="mailto:${escapeHtml(l.email)}" class="an-path">${escapeHtml(l.email)}</a>
      <span class="an-path" title="${escapeHtml(l.message || '')}">${escapeHtml((l.message || '').slice(0, 90))}</span>
      <span class="an-time">${timeAgo(l.at)}</span>
    </div>`).join('') : '<div class="an-empty">No leads yet. The contact form on your site feeds this inbox automatically.</div>';
  // seclint-ok: the only interpolations are stat(v,label), which does escapeHtml(String(v)) and
  // escapeHtml(label) internally. Verified by reading the helper at line 187.
  // seclint-disable-next-line innerhtml-multiline
  pane.innerHTML = `
    <div class="an-stats" style="margin-top:10px;">
      ${stat(s.status || '—', 'Status')}${stat(s.domain || 'not set', 'Domain')}${stat(views, 'Pageviews (30d)')}${stat(aiHits, 'AI crawler hits')}${stat(aiRefs, 'AI-referred visits')}${stat(leads.length, 'Leads')}
    </div>
    <div class="an-card">
      <h3>&#128229; Lead inbox</h3>
      <div class="an-sub">Everyone who submitted your site&rsquo;s contact form — newest first (also in the operator CRM)</div>
      <div class="an-feed" style="max-height:32vh;">${leadRows}</div>
    </div>
    <div class="an-card">
      <h3>&#128736;&#65039; Quick actions</h3>
      <div class="ws-row" style="flex-wrap:wrap;gap:8px;margin-top:8px;">
        ${liveUrl ? `<a class="btn" href="${escapeHtml(liveUrl)}" target="_blank" rel="noopener">View live site</a>` : ''}
        <a class="btn" href="/api/web-studio/sites/${encodeURIComponent(wsState.currentId)}/export.zip">Download ZIP</a>
        <button class="btn" onclick="wsSwitchTab('content')">Edit content</button>
        <button class="btn" onclick="switchView('analytics')">Full analytics</button>
        <button class="btn" onclick="switchView('seo-agency')">Run SEO / AEO audit</button>
      </div>
    </div>`;
  // AEO panel: appended after the Manage markup so this does not have to edit that template.
  const aeoHost = document.createElement('div');
  aeoHost.className = 'ws-aeo';
  aeoHost.id = 'wsAeoPanel';
  aeoHost.innerHTML = '<div class="empty-state">Loading AEO score…</div>';
  pane.appendChild(aeoHost);
  wsLoadAeo();

}

// ---------- Guided brief (Assist mode) ----------
// Six structured questions → an assembled brief written INTO the normal brief textarea, so the
// operator reviews/edits before creating and the create flow itself is untouched. Zero model cost.
function wsAssistToggle() {
  const p = document.getElementById('wsAssistPanel');
  if (p) p.style.display = p.style.display === 'none' ? '' : 'none';
}

function wsAssistWrite() {
  const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
  const biz = val('wsAskBiz'), audience = val('wsAskAudience'), action = val('wsAskAction');
  const feel = val('wsAskFeel'), pages = val('wsAskPages'), avoid = val('wsAskAvoid');
  const hint = document.getElementById('wsAssistHint');
  if (!biz || !audience || !action) { if (hint) hint.textContent = 'Questions 1–3 are the essentials — fill those in at minimum.'; return; }
  const parts = [
    `Website for ${biz}.`,
    `Audience & offer: ${audience}.`,
    `The #1 goal: get visitors to ${action} — make that the primary call to action throughout.`,
  ];
  if (feel) parts.push(`Brand feel: ${feel}.`);
  if (pages) parts.push(`Pages: ${pages}.`);
  parts.push('Include a FAQ section answering the questions real customers ask before choosing a business like this.');
  if (avoid) parts.push(`Notes: ${avoid}.`);
  const ta = document.getElementById('wsBrief');
  if (ta) { ta.value = parts.join(' '); ta.focus(); }
  if (hint) hint.textContent = 'Brief written below — tweak anything, then hit Create.';
}

async function wsCreate() {
  const name = (document.getElementById('wsName').value || '').trim();
  const brief = (document.getElementById('wsBrief').value || '').trim();
  const siteType = (document.getElementById('wsType') || {}).value || '';
  const model = ((document.getElementById('wsModel') || {}).value || '').trim();
  const templateId = ((document.getElementById('wsTemplate') || {}).value || '').trim();
  const domain = ((document.getElementById('wsCreateDomain') || {}).value || '').trim();
  const cloneUrl = ((document.getElementById('wsCloneUrl') || {}).value || '').trim();
  const brandKitId = ((document.getElementById('wsBrandKit') || {}).value || '').trim();
  const redesignUrl = ((document.getElementById('wsRedesignUrl') || {}).value || '').trim();
  const maintainBranding = (document.getElementById('wsMaintainBranding') || {}).checked !== false;
  const researchUrl = ((document.getElementById('wsResearchUrl') || {}).value || '').trim();
  const affiliateUrl = ((document.getElementById('wsAffiliateUrl') || {}).value || '').trim();
  const checkoutUrl = siteType === 'Funnel' ? ((document.getElementById('wsCheckoutUrl') || {}).value || '').trim() : '';
  const features = {
    enableChat: !!(document.getElementById('wsFeatChat') || {}).checked,
    enableDarkMode: !!(document.getElementById('wsFeatDark') || {}).checked,
    theme: (document.getElementById('wsFeatDark') || {}).checked ? 'glass' : 'default',
    enableMotion: !!(document.getElementById('wsFeatMotion') || {}).checked,
  };
  const hint = document.getElementById('wsCreateHint');
  if (brief.length < 10) { if (hint) hint.textContent = 'Add a longer brief (at least 10 characters).'; return; }
  const btn = document.getElementById('wsCreateBtn');
  if (btn) btn.disabled = true;
  if (hint) hint.textContent = researchUrl ? 'Researching the product, then writing original affiliate copy…' : redesignUrl ? 'Reusing the existing site’s content + branding, then generating your redesign…' : (brandKitId || cloneUrl) ? 'Applying design + generating your site…' : 'Generating — the studio team is planning, writing and building your site…';
  const r = await fetchJSON('/api/web-studio/sites', { method: 'POST', body: { name, brief, siteType, domain, cloneUrl, brandKitId, redesignUrl, maintainBranding, researchUrl, affiliateUrl, checkoutUrl, features, model, templateId } });
  if (r && r.error) { if (hint) hint.textContent = `Could not create: ${r.error}`; if (btn) btn.disabled = false; return; }
  document.getElementById('wsName').value = '';
  document.getElementById('wsBrief').value = '';
  if (document.getElementById('wsCreateDomain')) document.getElementById('wsCreateDomain').value = '';
  if (document.getElementById('wsCloneUrl')) document.getElementById('wsCloneUrl').value = '';
  if (document.getElementById('wsRedesignUrl')) document.getElementById('wsRedesignUrl').value = '';
  if (document.getElementById('wsResearchUrl')) document.getElementById('wsResearchUrl').value = '';
  if (document.getElementById('wsAffiliateUrl')) document.getElementById('wsAffiliateUrl').value = '';
  ['wsFeatChat', 'wsFeatDark', 'wsFeatMotion'].forEach((id) => { const el = document.getElementById(id); if (el) el.checked = false; });
  const sw = document.getElementById('wsCloneSwatches'); if (sw) sw.innerHTML = '';
  await wsFetchAndRenderSites(); // shows the new "building" site; WS events flip its status
}

async function wsTrends() {
  const topic = ((document.getElementById('wsTrendTopic') || {}).value || '').trim();
  const hint = document.getElementById('wsTrendHint');
  const box = document.getElementById('wsTrendResults');
  if (hint) hint.textContent = 'Fetching trending topics…';
  const r = await fetchJSON(`/api/web-studio/trends${topic ? `?topic=${encodeURIComponent(topic)}` : ''}`);
  if (!r || r.error) { if (hint) hint.textContent = 'Could not fetch trends: ' + ((r && r.error) || 'error'); return; }
  const data = r.data || {};
  const labels = { google_trends: 'Google Trends', reddit: 'Reddit', hacker_news: 'Hacker News', google_news: 'Google News', youtube: 'YouTube', social: 'X / Social' };
  let html = '', total = 0;
  for (const [src, v] of Object.entries(data)) {
    if (!v.items || !v.items.length) continue;
    html += `<div style="margin:6px 0;"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-secondary,#9aa);margin-bottom:4px;">${escapeHtml(labels[src] || src)}</div><div style="display:flex;flex-wrap:wrap;gap:6px;">`;
    html += v.items.map((it) => `<button type="button" class="btn ws-trend-item" data-t="${escapeHtml(it.title)}" style="font-size:12px;padding:4px 10px;text-align:left;max-width:100%;">${escapeHtml(it.title.slice(0, 80))}</button>`).join('');
    html += '</div></div>';
    total += v.items.length;
  }
  if (box) { box.innerHTML = html || '<span class="ws-hint">No trending items found.</span>'; box.style.display = 'block'; box.querySelectorAll('.ws-trend-item').forEach((b) => b.addEventListener('click', () => wsAddTrendToBrief(b.getAttribute('data-t')))); }
  if (hint) hint.textContent = total ? `${total} ideas — click any to add it to your brief.` : 'No trending items found.';
}

function wsAddTrendToBrief(text) {
  const ta = document.getElementById('wsBrief');
  if (!ta || !text) return;
  ta.value = (ta.value ? ta.value.trim() + '\n' : '') + `Cover this trending topic: ${text}`;
  ta.focus();
}

async function wsClonePreview() {
  const url = ((document.getElementById('wsCloneUrl') || {}).value || '').trim();
  const hint = document.getElementById('wsCloneHint');
  const sw = document.getElementById('wsCloneSwatches');
  if (!url) { if (hint) hint.textContent = 'Enter a URL to clone its design from.'; return; }
  if (hint) hint.textContent = 'Reading the site…';
  if (sw) sw.innerHTML = '';
  const r = await fetchJSON('/api/web-studio/design-extract', { method: 'POST', body: { url } });
  if (!r || r.error) { if (hint) hint.textContent = 'Could not read that site: ' + ((r && r.error) || 'unknown error'); return; }
  const p = r.profile || {};
  if (sw && Array.isArray(p.swatches)) {
    // Only render strict #rrggbb values — don't depend on the server's guarantee at this DOM sink.
    sw.innerHTML = p.swatches.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).map((c) =>
      `<span title="${escapeHtml(c)}" style="width:16px;height:16px;border-radius:3px;border:1px solid rgba(0,0,0,.2);display:inline-block;background:${escapeHtml(c)};"></span>`).join('');
  }
  const fonts = [p.fonts && p.fonts.display, p.fonts && p.fonts.body].filter(Boolean).join(' / ');
  const secs = (p.sections || []).join(' → ');
  if (hint) hint.textContent = `Captured ${(p.swatches || []).length} colors${fonts ? `, fonts: ${fonts}` : ''}${secs ? `, structure: ${secs}` : ''}. Click Generate to apply.`;
}

async function wsDelete(id) {
  if (!window.confirm('Delete this site? This removes its workspace and any hosting.')) return;
  const r = await fetchJSON(`/api/web-studio/sites/${id}`, { method: 'DELETE' });
  if (r && r.pending) { alert('Deletion queued for approval (Auto-Mode is on). Approve it in Settings → Automation → Pending Approvals.'); return; }
  if (r && r.error) { alert('Delete failed: ' + r.error); return; }
  if (wsState.currentId === id) wsBack();
  await wsFetchAndRenderSites();
}

// ---------- import (host a site as-is) ----------
// Binary body: fetchJSON would JSON-stringify it, so this is a raw POST with cookie + Bearer auth.
async function wsUploadZip(url, file) {
  const headers = { 'Content-Type': 'application/zip' };
  const token = localStorage.getItem('ai-os-token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  try {
    const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers, body: await file.arrayBuffer() });
    return await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  } catch (e) { return { error: e.message }; }
}

// Only an imported site has files that a ZIP can replace.
function wsRenderUpdateZip(site) {
  const panel = document.getElementById('wsUpdateZipPanel');
  if (panel) panel.style.display = site.kind === 'imported' ? '' : 'none';
}

async function wsUpdateZip() {
  const site = wsState.currentSite;
  const fileEl = document.getElementById('wsUpdateZipFile');
  const btn = document.getElementById('wsUpdateZipBtn');
  const file = fileEl.files && fileEl.files[0];
  const hint = (t) => { if (wsState.currentId === site.id) document.getElementById('wsUpdateZipHint').textContent = t; };
  if (!file) { hint('Choose a .zip file first.'); return; }
  if (!window.confirm(`Replace all files of "${site.name}" with ${file.name}?\n\nChanges made here in the Code tab are replaced too.${site.published ? ' The live site stays as it is until you re-publish.' : ''}`)) return;
  btn.disabled = true;
  hint(`Uploading and checking ${file.name}…`);
  const r = await wsUploadZip(`/api/web-studio/sites/${site.id}/update-archive`, file);
  btn.disabled = false;
  if (r.error) { hint(`Not updated, the site is unchanged. ${r.error}`); return; }
  if (wsState.currentId !== site.id) return;
  fileEl.value = '';
  wsState.currentSite = r.site;
  wsState.currentFile = null; // the open file may be gone: Save must not write it back
  wsSetEditorStatus(r.site.status);
  hint(`Updated: ${r.files} files${r.before ? ` (before: ${r.before})` : ''}.`
    + (r.skippedCount ? ` ${r.skippedCount} skipped: ${r.skipped.join(', ')}${r.skippedCount > r.skipped.length ? '…' : ''}.` : '')
    + (r.site.published ? ' Check the preview, then press Re-publish to make it live.' : ' Check the preview, then publish it.'));
  wsRefreshPreview();
  await wsReloadFiles(true);
}

async function wsImportZip() {
  const fileEl = document.getElementById('wsImportFile');
  const file = fileEl && fileEl.files && fileEl.files[0];
  const hint = document.getElementById('wsImportHint');
  if (!file) { if (hint) hint.textContent = 'Choose a .zip file first.'; return; }
  if (hint) hint.textContent = `Uploading ${file.name}…`;
  const r = await wsUploadZip(`/api/web-studio/import/archive?name=${encodeURIComponent(file.name.replace(/\.zip$/i, ''))}`, file);
  if (r && r.error) { if (hint) hint.textContent = 'Import failed: ' + r.error; return; }
  if (hint) hint.textContent = 'Importing — the site will appear below and build automatically.';
  fileEl.value = '';
  await wsFetchAndRenderSites();
}

async function wsImportGithub() {
  const url = ((document.getElementById('wsImportRepo') || {}).value || '').trim();
  const token = ((document.getElementById('wsImportToken') || {}).value || '').trim();
  const hint = document.getElementById('wsImportHint');
  if (!url) { if (hint) hint.textContent = 'Enter a GitHub repo URL (https://github.com/owner/repo).'; return; }
  if (hint) hint.textContent = 'Cloning the repo…';
  const r = await fetchJSON('/api/web-studio/import/github', { method: 'POST', body: { url, token } });
  if (r && r.error) { if (hint) hint.textContent = 'Import failed: ' + r.error; return; }
  if (hint) hint.textContent = 'Importing — the site will appear below and build automatically.';
  document.getElementById('wsImportRepo').value = '';
  document.getElementById('wsImportToken').value = '';
  await wsFetchAndRenderSites();
}

// ---------- editor mode ----------
async function wsOpen(id) {
  const site = wsState.sites.find((s) => s.id === id);
  if (!site) return;
  wsState.currentId = id;
  wsState.currentSite = site;
  wsState.currentFile = null;
  document.getElementById('wsListMode').style.display = 'none';
  document.getElementById('wsEditorMode').style.display = 'block';
  document.getElementById('wsEditorTitle').textContent = site.name;
  wsSetEditorStatus(site.status);
  wsHint('');
  document.getElementById('wsUpdateZipHint').textContent = '';
  document.getElementById('wsUpdateZipFile').value = '';
  wsRenderUpdateZip(site);
  wsRenderPublishState(site);
  wsRenderProvenance(site);
  wsRenderSecurity(site);
  wsRefreshPreview();
  await wsReloadFiles(true);
  await wsLoadContent();
  wsSwitchTab('content');
}

// Content-provenance panel: the signed sidecar's summary + a verify action. Reads site.provenance
// (persisted on the site object). Honest framing — this is OUR Ed25519 credential, not C2PA.
function wsRenderProvenance(site) {
  const body = document.getElementById('wsProvenanceBody');
  const btn = document.getElementById('wsVerifyProvBtn');
  const vh = document.getElementById('wsProvVerifyHint');
  if (vh) vh.textContent = '';
  const p = site && site.provenance;
  if (!p) {
    if (body) body.textContent = 'No provenance record — imported sites, or sites built before provenance was enabled, carry none.';
    if (btn) btn.style.display = 'none';
    return;
  }
  const models = (p.models || []).filter((m) => m && m.model).map((m) => `${escapeHtml(m.agent)}: ${escapeHtml(m.model)}`).join(', ');
  const kid = (p.credential && p.credential.signature && p.credential.signature.public_key_id) || '—';
  if (body) body.innerHTML =
    `<div><span class="ws-badge ready">AI-generated &middot; signed</span></div>`
    + `<div style="margin-top:6px;font-size:13px;line-height:1.6;">`
    + `<div>Generator: ${escapeHtml(p.generator || 'AI OS Web Studio')}</div>`
    + `<div>Generated: ${escapeHtml(p.generatedAt || '—')}</div>`
    + (models ? `<div>Models: ${models}</div>` : '')
    + (p.designClonedFrom ? `<div>Design source: ${escapeHtml(p.designClonedFrom)}</div>` : '')
    + `<div>Key id: <code style="font-size:11px;">${escapeHtml(kid)}</code></div>`
    + `<div style="margin-top:4px;color:var(--text-secondary,#9aa);">Ed25519-signed sidecar at <code>/.well-known/aios-provenance.json</code> (C2PA-vocabulary-aligned; verifiable by AI OS via key-to-domain, not a C2PA Content Credentials check).</div>`
    + `</div>`;
  if (btn) btn.style.display = p.credential ? '' : 'none';
}

// Security panel: the report-only semgrep scan of the built output (reads site.security). The publish
// gate scans automatically; "Scan now" runs an on-demand re-scan. Findings only — nothing is patched.
function wsRenderSecurity(site) {
  const body = document.getElementById('wsSecurityBody');
  if (!body) return;
  const s = site && site.security;
  if (!s) { body.textContent = 'Not scanned yet — the publish gate scans the built output automatically, or scan now.'; return; }
  if (!s.available) { body.innerHTML = `<span style="color:var(--warning,#eab308);">Scanner unavailable${s.reason ? ' — ' + escapeHtml(s.reason) : ''}.</span> Publishing is not blocked.`; return; } // seclint-ok: s.reason is escaped inside the ternary
  const c = s.counts || {};
  const clean = !(c.error || c.warning || c.info);
  const head = clean
    ? '<span class="ws-badge ready">clean</span>'
    : `<span class="ws-badge ${c.error ? 'failed' : 'gated'}">${c.error || 0} error · ${c.warning || 0} warn · ${c.info || 0} info</span>`;
  const list = (s.findings || []).slice(0, 12).map((f) => {
    const col = f.severity === 'ERROR' ? '#ef4444' : (f.severity === 'WARNING' ? 'var(--warning,#eab308)' : '#6b7280');
    return `<div style="margin:4px 0;font-size:12px;"><span style="color:${col};font-weight:600;">${escapeHtml(f.severity || '')}</span> ${escapeHtml(f.title || '')}${f.file ? ` <code style="font-size:11px;">${escapeHtml(f.file)}${f.line ? ':' + f.line : ''}</code>` : ''}</div>`;
  }).join('');
  body.innerHTML = `<div>${head} <span class="ws-hint">scanned ${escapeHtml(s.scannedAt || '')}</span></div>` // seclint-ok: head is trusted server-derived markup (numeric counts); scannedAt escaped
    + (list || '<div class="ws-hint" style="margin-top:4px;">No findings.</div>')
    + ((s.findings || []).length > 12 ? `<div class="ws-hint">…and ${s.findings.length - 12} more</div>` : '');
}

async function wsRunSecurityScan() {
  const site = wsState.currentSite;
  const hint = document.getElementById('wsSecurityHint');
  if (!site) return;
  if (hint) hint.textContent = 'Scanning…';
  const r = await fetchJSON(`/api/web-studio/sites/${site.id}/security-scan`, { method: 'POST' });
  if (!r || r.error) { if (hint) hint.textContent = (r && r.error) || 'Scan failed.'; return; }
  if (hint) hint.textContent = '';
  site.security = r.security;
  wsRenderSecurity(site);
  wsRenderPublishState(site);
}

async function wsVerifyProvenance() {
  const site = wsState.currentSite;
  const vh = document.getElementById('wsProvVerifyHint');
  if (!site || !site.provenance || !site.provenance.credential) return;
  if (vh) vh.textContent = 'Verifying…';
  const r = await fetchJSON('/api/provenance/verify', { method: 'POST', body: { credential: site.provenance.credential } });
  if (r && r.error) { if (vh) vh.textContent = 'Verify failed: ' + r.error; return; }
  if (vh) vh.textContent = r.signature_valid
    ? `✓ Signature valid${r.key_trusted_for_origin ? ', key trusted for this origin' : ''}.`
    : `✗ Signature invalid (${(r.reasons || []).join('; ')}).`;
}

async function wsReloadFiles(openFirst) {
  if (!wsState.currentId) return;
  const data = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/files`);
  const files = (data && data.files) || [];
  wsState.files = files;
  const sel = document.getElementById('wsFileList');
  const keep = sel.value;
  sel.innerHTML = files.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
  if (!files.length) { document.getElementById('wsCurrentFile').textContent = 'No files'; return; }
  let next = (!openFirst && files.includes(keep)) ? keep : (files.find((f) => f.endsWith('index.astro')) || files[0]);
  sel.value = next;
  wsLoadFile(next);
}

async function wsLoadFile(p) {
  if (!p || !wsState.currentId) return;
  const data = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/file?path=${encodeURIComponent(p)}`);
  const content = (data && typeof data.content === 'string') ? data.content
    : (data && data.error ? `/* ${data.error} */` : '');
  document.getElementById('wsCurrentFile').textContent = p;
  wsGetEditor((ed) => {
    ed.setValue(content);
    wsState.currentFile = p;
    wsState.dirty = false;
  });
}

async function wsSave() {
  if (!wsState.currentId || !wsState.currentFile || !wsState.editor) return false;
  const content = wsState.editor.getValue();
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/file`,
    { method: 'PUT', body: { path: wsState.currentFile, content } });
  if (r && r.error) { wsHint(`Save failed: ${r.error}`); return false; }
  wsState.dirty = false; wsHint('Saved.');
  return true;
}

async function wsBuild() {
  if (wsState.currentFile) { const ok = await wsSave(); if (ok === false) return; }
  wsSetEditorStatus('building'); wsHint('Building…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/build`, { method: 'POST', body: {} });
  if (r && r.ok) { wsSetEditorStatus(r.status || 'ready'); wsHint('Built.'); wsRefreshPreview(); }
  else { wsSetEditorStatus('build_failed'); wsHint('Build failed — check the build log on the server.'); }
}

async function wsAiEdit() {
  const ta = document.getElementById('wsAiInstruction');
  const instruction = (ta.value || '').trim();
  if (instruction.length < 4) { wsHint('Describe the change first.'); return; }
  wsState.aiEditing = true;
  wsSetEditorStatus('building'); wsHint('AI is regenerating the site with your change…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/ai-edit`, { method: 'POST', body: { instruction } });
  if (r && r.error) { wsState.aiEditing = false; wsHint(`AI edit failed: ${r.error}`); return; }
  ta.value = '';
  // the web_studio_site WS event flips status; we refresh preview + files when it reports ready
}

function wsBack() {
  const em = document.getElementById('wsEditorMode'); if (em) em.style.display = 'none';
  const lm = document.getElementById('wsListMode'); if (lm) lm.style.display = 'block';
  wsState.currentId = null;
  wsFetchAndRenderSites();
}

function wsRefreshPreview() {
  if (!wsState.currentId) return;
  const f = document.getElementById('wsPreview');
  if (f) f.src = `/api/web-studio/sites/${wsState.currentId}/preview/index.html?t=${Date.now()}`;
}

function wsSetEditorStatus(status) {
  const el = document.getElementById('wsEditorStatus');
  if (!el) return;
  el.textContent = status || '';
  el.className = 'ws-badge ' + (status || '');
}
function wsHint(t) { const el = document.getElementById('wsEditorHint'); if (el) el.textContent = t || ''; }

// ---------- publish / custom domain ----------
function wsPublishHint(t) { const el = document.getElementById('wsPublishHint'); if (el) el.textContent = t || ''; }

function wsRenderPublishState(site) {
  const dom = document.getElementById('wsDomain');
  const unpub = document.getElementById('wsUnpublishBtn');
  const link = document.getElementById('wsLiveLink');
  const httpLink = document.getElementById('wsHttpLink');
  const pub = document.getElementById('wsPublishBtn');
  if (!dom) return;
  if (site.domain && document.activeElement !== dom) dom.value = site.domain;
  const isPub = !!(site.published && site.url);
  const isHosted = !!(site.hostingSetup && site.domain);
  if (unpub) unpub.style.display = isPub ? '' : 'none';
  if (link) {
    if (isPub) { link.style.display = ''; link.href = site.url; link.textContent = `Open ${site.domain} ↗`; }
    else { link.style.display = 'none'; }
  }
  if (httpLink) {
    if (isHosted && !isPub) { httpLink.style.display = ''; httpLink.href = `http://${site.domain}`; httpLink.textContent = `Open http://${site.domain} ↗`; }
    else { httpLink.style.display = 'none'; }
  }
  if (pub) pub.textContent = isPub ? 'Re-publish' : 'Publish with TLS';
  if (['delete_failed', 'unpublish_failed'].includes(site.status)) wsPublishHint(`The operation failed: ${site.error || 'check the server logs'}. The previous publication may still be live.`);
  else if (isPub) wsPublishHint(`Live (HTTPS) at ${site.url}`);
  else if (isHosted) wsPublishHint(`HTTP hosting live at http://${site.domain}. Publish to add HTTPS.`);
  else if (site.status === 'publish_failed') wsPublishHint('Publish failed: ' + (site.publishError || 'see server logs.'));
  else if (site.security && site.security.available && site.security.counts && site.security.counts.error > 0) wsPublishHint(`⚠ ${site.security.counts.error} error-severity security finding(s) — resolve before publishing if the gate is set to block.`);
}

async function wsSetupHosting() {
  const domain = (document.getElementById('wsDomain').value || '').trim();
  if (!domain) { wsPublishHint('Enter a domain first.'); return; }
  wsPublishHint('Setting up HTTP hosting…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/domain`, { method: 'POST', body: { domain } });
  if (r && r.error) { wsPublishHint('Hosting setup failed: ' + r.error); return; }
  wsPublishHint(r.served ? `Domain saved: ${domain}. The site remains published.` : `Domain reserved: ${domain}. Build and publish the site to make it live.`);
}

async function wsDnsCheck() {
  const domain = (document.getElementById('wsDomain').value || '').trim();
  if (!domain) { wsPublishHint('Enter a domain first.'); return; }
  wsPublishHint('Checking DNS…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/dns-check?domain=${encodeURIComponent(domain)}`);
  if (r && r.error) { wsPublishHint('DNS check: ' + r.error); return; }
  if (r && r.ok) {
    wsPublishHint('DNS OK' + (r.warning ? ' — ' + r.warning : (r.found && r.found.length ? ` — ${domain} → ${r.found.join(', ')}` : '')));
  } else {
    wsPublishHint('DNS not ready: ' + ((r && r.reason) || 'the domain does not point here yet.'));
  }
}

async function wsPublish() {
  const domain = (document.getElementById('wsDomain').value || '').trim();
  if (!domain) { wsPublishHint('Enter a domain to publish to.'); return; }
  if (!window.confirm(`Publish this site to ${domain} with HTTPS?\n\nMake sure ${domain}'s DNS A record already points to this server.`)) return;
  wsPublishHint('Starting publish…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/publish`, { method: 'POST', body: { domain } });
  if (r && r.pending) { wsPublishHint('Publish queued for approval (Auto-Mode is on) — approve it in Settings → Automation.'); return; }
  if (r && r.error) { wsPublishHint('Cannot publish: ' + r.error); return; }
  wsPublishHint('Publishing — building, deploying and issuing TLS… this can take a minute or two.');
}

async function wsUnpublish() {
  if (!window.confirm('Take this site offline? The TLS certificate is kept so re-publishing is fast.')) return;
  wsPublishHint('Unpublishing…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/unpublish`, { method: 'POST', body: {} });
  if (r && r.error) { wsPublishHint('Unpublish failed: ' + r.error); return; }
  wsPublishHint('Taken offline.');
}

// ---------- export (download ZIP / push to GitHub) ----------
function wsExportHint(t) { const el = document.getElementById('wsExportHint'); if (el) el.textContent = t || ''; }

function wsExportModeChange() {
  const isNew = ((document.getElementById('wsExportMode') || {}).value || 'new') === 'new';
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  show('wsExportRepoName', isNew);
  show('wsExportPrivateWrap', isNew);
  show('wsExportRepoUrl', !isNew);
}

async function wsExportZip() {
  if (!wsState.currentId) return;
  wsExportHint('Preparing ZIP…');
  try {
    const res = await fetch(`/api/web-studio/sites/${wsState.currentId}/export.zip`);
    if (!res.ok) { let e = {}; try { e = await res.json(); } catch {} wsExportHint('Export failed: ' + (e.error || res.status)); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const name = (((wsState.currentSite || {}).name) || 'site').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'site';
    const a = document.createElement('a');
    a.href = url; a.download = name + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    wsExportHint(`Downloaded ${name}.zip.`);
  } catch (e) { wsExportHint('Export failed: ' + e.message); }
}

async function wsExportGithub() {
  if (!wsState.currentId) return;
  const mode = (document.getElementById('wsExportMode') || {}).value || 'new';
  const token = ((document.getElementById('wsExportToken') || {}).value || '').trim();
  if (!token) { wsExportHint('A GitHub token (repo scope) is required.'); return; }
  const body = { mode, token };
  if (mode === 'new') {
    body.repoName = ((document.getElementById('wsExportRepoName') || {}).value || '').trim();
    body.private = !!(document.getElementById('wsExportPrivate') || {}).checked;
    if (!body.repoName) { wsExportHint('Enter a name for the new repo.'); return; }
  } else {
    body.repoUrl = ((document.getElementById('wsExportRepoUrl') || {}).value || '').trim();
    if (!body.repoUrl) { wsExportHint('Enter the existing repo URL.'); return; }
  }
  wsExportHint('Pushing to GitHub — creating commit…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/export/github`, { method: 'POST', body });
  document.getElementById('wsExportToken').value = ''; // clear the token field either way
  if (r && r.pending) { wsExportHint('GitHub push queued for approval (Auto-Mode is on). Approve it in Settings → Automation — you will re-enter the token there.'); return; }
  if (r && r.error) { wsExportHint('Export failed: ' + r.error); return; }
  const el = document.getElementById('wsExportHint');
  if (el) {
    el.textContent = `Pushed ${r.files} files to ${r.owner}/${r.repo} (branch ${r.branch}). `;
    if (r.commitUrl) el.innerHTML += `<a href="${escapeHtml(r.commitUrl)}" target="_blank" rel="noopener">View commit ↗</a> · <a href="${escapeHtml(r.repoUrl)}" target="_blank" rel="noopener">Open repo ↗</a>`;
  }
}

// ---------- optimize with AI OS (AEO score + agent suggestions) ----------
async function wsOptimize() {
  if (!wsState.currentId) return;
  const hint = document.getElementById('wsOptimizeHint');
  const box = document.getElementById('wsOptimizeResult');
  if (hint) hint.textContent = 'Scoring the built site + asking an AI OS agent…';
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/optimize`, { method: 'POST', body: {} });
  if (!r || r.error) { if (hint) hint.textContent = 'Could not optimize: ' + ((r && r.error) || 'error'); return; }
  const a = r.aeo || {};
  if (hint) hint.textContent = `AEO Readiness ${a.score}/100 (grade ${a.grade})${r.model ? ` · suggestions by ${r.model}` : ''}.`;
  const col = a.score >= 80 ? '#10b981' : a.score >= 50 ? '#f59e0b' : '#ef4444';
  let html = `<div style="font-size:28px;font-weight:700;color:${col};">${escapeHtml(a.score)}<span style="font-size:14px;color:var(--text-muted,#9aa);font-weight:400;">/100 &middot; grade ${escapeHtml(a.grade || '')}</span></div>`;
  if (r.crawlers && r.crawlers.blocked && r.crawlers.blocked.length) {
    html += `<div class="ws-hint" style="color:#ef4444;margin-top:4px;">&#9888; AI crawlers blocked in robots.txt: ${r.crawlers.blocked.map(escapeHtml).join(', ')}</div>`;
  }
  if (Array.isArray(a.recommendations) && a.recommendations.length) {
    html += '<div style="margin-top:8px;"><strong>Weak areas:</strong><ul style="margin:4px 0 0 18px;">'
      + a.recommendations.map((x) => `<li>${escapeHtml(x.area)} (${x.current}/${x.max}) &mdash; ${escapeHtml(x.tip)}</li>`).join('') + '</ul></div>';
  }
  if (r.suggestions) {
    html += `<div style="margin-top:10px;"><strong>AI OS suggestions:</strong><div style="white-space:pre-wrap;font-size:13px;margin-top:4px;line-height:1.5;">${escapeHtml(r.suggestions)}</div></div>`;
  }
  if (box) { box.innerHTML = html; box.style.display = 'block'; }
}

// ---------- live updates from the server ----------
function onWebStudioEvent(msg) {
  const ev = msg && msg.event;
  const d = (msg && msg.data) || {};
  const id = d.id || d.siteId;
  const view = document.getElementById('view-web-studio');
  if (!view || !view.classList.contains('active')) return;
  const inEditor = document.getElementById('wsEditorMode').style.display !== 'none';

  if (ev === 'web_studio_publish') {
    if (inEditor && id === wsState.currentId) wsPublishHint(WS_PUBLISH_PHASES[d.phase] || `${d.phase}…`);
    return;
  }

  if (inEditor && id && id === wsState.currentId) {
    if (d.status) wsSetEditorStatus(d.status);
    if (d.phase) wsHint(`Pipeline: ${d.phase}…`);
    if (d.status === 'ready' || d.status === 'gated') {
      wsRefreshPreview();
      // Only reload source files when an AI edit rewrote them — never clobber unsaved edits
      // on a plain build/publish completion.
      if (wsState.aiEditing) { wsState.aiEditing = false; wsHint('Updated by AI.'); wsReloadFiles(false); wsLoadContent(); }
    }
    if (['failed', 'build_failed', 'delete_failed', 'unpublish_failed'].includes(d.status)) wsHint(d.error || 'The operation failed. Review the site status before retrying.');
    // web_studio_site carries the full site object (has d.id) — reflect publish-state changes live.
    if (d.id === wsState.currentId) { wsState.currentSite = d; wsRenderPublishState(d); wsRenderProvenance(d); wsRenderSecurity(d); }
  } else if (!inEditor) {
    wsFetchAndRenderSites();
  }
}

// ---------- no-code Content editor (edit the plan's text -> re-render) ----------
function wsSwitchTab(tab) {
  wsState.tab = tab;
  const isContent = tab === 'content';
  const isCode = tab === 'code';
  const isManage = tab === 'manage';
  const pane = document.getElementById('wsContentPane');
  const arts = document.getElementById('wsArticlesPane');
  const mon = document.getElementById('wsEditorHost');
  const mgr = document.getElementById('wsManagePane');
  const saveBtn = document.getElementById('wsSaveContentBtn');
  const cur = document.getElementById('wsCurrentFile');
  const isArticles = tab === 'articles';
  if (pane) pane.style.display = isContent ? '' : 'none';
  if (arts) arts.style.display = isArticles ? '' : 'none';
  if (mon) mon.style.display = isCode ? '' : 'none';
  if (mgr) mgr.style.display = isManage ? '' : 'none';
  if (saveBtn) saveBtn.style.display = isContent ? '' : 'none';
  if (cur) cur.style.display = isCode ? '' : 'none';
  const tc = document.getElementById('wsTabContent'); if (tc) tc.classList.toggle('ws-tab-active', isContent);
  const ta = document.getElementById('wsTabArticles'); if (ta) ta.classList.toggle('ws-tab-active', isArticles);
  const tk = document.getElementById('wsTabCode'); if (tk) tk.classList.toggle('ws-tab-active', isCode);
  const tm = document.getElementById('wsTabManage'); if (tm) tm.classList.toggle('ws-tab-active', isManage);
  if (isArticles) { wsLoadArticles(); return; }
  if (isManage) { wsLoadManage(); return; }
  if (isCode) {
    // Code tab: open a file if none is loaded. The layout() call below was for Monaco, which
    // needed a remeasure when its container became visible; the textarea editor sizes itself with
    // CSS and exposes no layout(), so the guard makes this a no-op. Kept because a future editor
    // (e.g. CodeMirror) may need it again.
    if (!wsState.currentFile) { const sel = document.getElementById('wsFileList'); if (sel && sel.value) wsLoadFile(sel.value); }
    setTimeout(() => { if (wsState.editor && wsState.editor.layout) wsState.editor.layout(); }, 60);
  }
}

async function wsLoadContent() {
  wsState.plan = null;
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/content`);
  wsState.plan = (r && r.plan) || null;
  wsRenderContentForm(wsState.plan);
}

function wsCField(label, path, value, multiline) {
  const v = escapeHtml(value == null ? '' : value);
  const input = multiline
    ? `<textarea class="settings-input" rows="2" data-path="${path}">${v}</textarea>`
    : `<input type="text" class="settings-input" data-path="${path}" value="${v}" />`;
  return `<div class="ws-cfield"><label>${escapeHtml(label)}</label>${input}</div>`;
}

function wsRenderContentForm(plan) {
  const pane = document.getElementById('wsContentPane');
  if (!pane) return;
  if (!plan || !Array.isArray(plan.pages)) {
    pane.innerHTML = '<div class="empty-state">No editable content for this site yet (it predates the content editor, or was hand-edited in Code). Use the Code tab, or regenerate the site.</div>';
    return;
  }
  const out = [];
  out.push('<div class="ws-cgroup"><div class="ws-cgroup-title">Site</div>');
  out.push(wsCField('Brand / site name', 'siteName', plan.siteName));
  out.push(wsCField('Footer', 'footer', plan.footer));
  (plan.nav || []).forEach((n, i) => out.push(wsCField(`Nav label ${i + 1}`, `nav.${i}.label`, n.label)));
  out.push('</div>');
  (plan.pages || []).forEach((page, i) => {
    out.push(`<div class="ws-cgroup"><div class="ws-cgroup-title">Page: ${escapeHtml(page.title || page.path || '/')}</div>`);
    out.push(wsCField('Page title (SEO)', `pages.${i}.title`, page.title));
    out.push(wsCField('Page description (SEO)', `pages.${i}.description`, page.description, true));
    (page.sections || []).forEach((s, j) => {
      const base = `pages.${i}.sections.${j}`;
      out.push(`<div class="ws-cfield" style="border-top:1px dashed var(--border,#2a2a3a);padding-top:8px;margin-top:8px;"><label>${escapeHtml((s.type || 'section').toUpperCase())}</label></div>`);
      if (s.heading != null || s.type === 'answer' || s.type === 'sources' || s.type === 'comparison') out.push(wsCField('Heading', `${base}.heading`, s.heading));
      if (s.subheading != null) out.push(wsCField('Subheading', `${base}.subheading`, s.subheading, true));
      if (s.type === 'hero' || s.type === 'cta') {
        out.push(wsCField('Button text', `${base}.cta.label`, (s.cta || {}).label));
        out.push(wsCField('Button link', `${base}.cta.href`, (s.cta || {}).href));
      }
      if (s.type === 'features') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Feature ${k + 1} title`, `${base}.items.${k}.title`, it.title));
        out.push(wsCField(`Feature ${k + 1} text`, `${base}.items.${k}.body`, it.body, true));
      });
      if (s.type === 'prose') {
        if (Array.isArray(s.paragraphs)) s.paragraphs.forEach((p, k) => out.push(wsCField(`Paragraph ${k + 1}`, `${base}.paragraphs.${k}`, p, true)));
        else out.push(wsCField('Body', `${base}.body`, s.body, true));
      }
      if (s.type === 'contact') {
        out.push(wsCField('Body', `${base}.body`, s.body, true));
        out.push(wsCField('Email', `${base}.email`, s.email));
      }
      if (s.type === 'answer') {
        out.push(wsCField('Direct answer', `${base}.body`, s.body, true));
        if (![s.heading, s.body].some((v) => String(v ?? '').trim())) {
          out.push('<p class="ws-hint">Write the question people ask, ending with ?, then answer it in one or two sentences.</p>');
        }
        out.push(`<button class="btn btn-sm btn-danger" onclick="wsRemoveAnswerSection(${i}, ${j})">Remove</button>`);
      }
      if (s.type === 'sources') {
        (Array.isArray(s.items) ? s.items : []).forEach((it, k) => {
          out.push(wsCField(`Source ${k + 1} — title`, `${base}.items.${k}.title`, it && it.title));
          out.push(wsCField(`Source ${k + 1} — web address`, `${base}.items.${k}.url`, it && it.url));
          out.push(`<button class="btn btn-sm btn-danger" onclick="wsRemoveSourceItem(${i}, ${j}, ${k})">Remove source ${k + 1}</button>`);
        });
        out.push(`<button class="btn btn-sm" onclick="wsAddSourceItem(${i}, ${j})">Add source</button>`);
        out.push('<p class="ws-hint">List only sources this page really used. Start each address with https://, or it will not be a link.</p>');
        out.push(`<button class="btn btn-sm btn-danger" onclick="wsRemoveSourcesSection(${i}, ${j})">Remove sources block</button>`);
      }
      if (s.type === 'comparison') {
        (Array.isArray(s.columns) ? s.columns : []).forEach((c, k) => {
          out.push(wsCField(`Column ${k + 1}`, `${base}.columns.${k}`, c));
        });
        (Array.isArray(s.rows) ? s.rows : []).forEach((r, k) => {
          out.push(wsCField(`Row ${k + 1} — feature`, `${base}.rows.${k}.feature`, r && r.feature));
          (Array.isArray(r && r.values) ? r.values : []).forEach((v, m) => {
            out.push(wsCField(`Row ${k + 1} — value ${m + 1}`, `${base}.rows.${k}.values.${m}`, v));
          });
        });
        out.push(wsCField('Verdict (optional)', `${base}.verdict`, s.verdict, true));
        out.push(wsCField('Disclosure', `${base}.disclosure`, s.disclosure, true));
        if (!(typeof s.disclosure === 'string' ? s.disclosure.trim() : '')) {
          out.push('<p class="ws-hint">Required — without this the block will not appear on the page.</p>');
        }
        out.push(`<button class="btn btn-sm btn-danger" onclick="wsRemoveComparisonSection(${i}, ${j})">Remove</button>`);
      }
      if (s.type === 'testimonials') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Quote ${k + 1}`, `${base}.items.${k}.quote`, it.quote, true));
        out.push(wsCField(`Quote ${k + 1} — name`, `${base}.items.${k}.name`, it.name));
        out.push(wsCField(`Quote ${k + 1} — role`, `${base}.items.${k}.role`, it.role));
      });
      if (s.type === 'faq') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Question ${k + 1}`, `${base}.items.${k}.q`, it.q));
        out.push(wsCField(`Answer ${k + 1}`, `${base}.items.${k}.a`, it.a, true));
      });
      if (s.type === 'pricing') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Plan ${k + 1} — name`, `${base}.items.${k}.name`, it.name));
        out.push(wsCField(`Plan ${k + 1} — price`, `${base}.items.${k}.price`, it.price));
        out.push(wsCField(`Plan ${k + 1} — period`, `${base}.items.${k}.period`, it.period));
        (it.features || []).forEach((f, m) => out.push(wsCField(`Plan ${k + 1} — feature ${m + 1}`, `${base}.items.${k}.features.${m}`, f)));
        out.push(wsCField(`Plan ${k + 1} — button text`, `${base}.items.${k}.cta.label`, (it.cta || {}).label));
        out.push(wsCField(`Plan ${k + 1} — button link`, `${base}.items.${k}.cta.href`, (it.cta || {}).href));
      });
      if (s.type === 'stats') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Stat ${k + 1} — value`, `${base}.items.${k}.value`, it.value));
        out.push(wsCField(`Stat ${k + 1} — label`, `${base}.items.${k}.label`, it.label));
      });
      if (s.type === 'team') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Member ${k + 1} — name`, `${base}.items.${k}.name`, it.name));
        out.push(wsCField(`Member ${k + 1} — role`, `${base}.items.${k}.role`, it.role));
        out.push(wsCField(`Member ${k + 1} — bio`, `${base}.items.${k}.bio`, it.bio, true));
      });
      if (s.type === 'steps') (s.items || []).forEach((it, k) => {
        out.push(wsCField(`Step ${k + 1} — title`, `${base}.items.${k}.title`, it.title));
        out.push(wsCField(`Step ${k + 1} — text`, `${base}.items.${k}.body`, it.body, true));
      });
    });
    out.push(`<button class="btn btn-sm" onclick="wsAddAnswerBlock(${i})">Add answer block</button>`);
    out.push(`<button class="btn btn-sm" onclick="wsAddSourcesBlock(${i})">Add sources block</button>`);
    out.push(`<button class="btn btn-sm" onclick="wsAddComparisonBlock(${i})">Add comparison block</button>`);
    out.push('</div>');
  });
  // Dynamic pages: one template page + pasted rows → N static pages at build time. Inputs use
  // ids (not data-path), so wsCollectContent ignores them — wsDynApply owns plan.dynamic.
  const dyn = plan.dynamic || {};
  const csv = Array.isArray(dyn.items) && dyn.items.length
    ? (() => { const cols = Object.keys(dyn.items[0]); return [cols.join(','), ...dyn.items.map((it) => cols.map((c) => String(it[c] ?? '')).join(','))].join('\n'); })()
    : '';
  out.push(`<div class="ws-cgroup"><div class="ws-cgroup-title">Dynamic pages &mdash; one template, many pages</div>
    <div class="ws-cfield"><label>Template page (its text may use {{column}} placeholders)</label>
      <select class="settings-input" id="wsDynSource">${(plan.pages || []).map((p, i) => `<option value="${i}"${dyn._sourceIndex === i ? ' selected' : ''}>${escapeHtml(p.title || p.path)}</option>`).join('')}</select></div>
    <div class="ws-cfield"><label>Path prefix (pages land at /prefix/slug)</label><input type="text" class="settings-input" id="wsDynPrefix" value="${escapeHtml(dyn.pathPrefix || '')}" placeholder="e.g. areas" /></div>
    <div class="ws-cfield"><label>Rows &mdash; simple CSV, first line headers, must include a <b>slug</b> column (no quoted commas)</label>
      <textarea class="settings-input" id="wsDynCsv" rows="5" placeholder="slug,city,phone\nmesa,Mesa,480-555-0100\ntempe,Tempe,480-555-0101">${escapeHtml(csv)}</textarea></div>
    <div class="ws-row" style="gap:8px;">
      <button class="btn" onclick="wsDynApply()">Apply &amp; rebuild</button>
      ${plan.dynamic ? '<button class="btn" onclick="wsDynClear()">Remove dynamic pages</button>' : ''}
      <span class="ws-hint" id="wsDynHint">${plan.dynamic ? `${(dyn.items || []).length} dynamic page(s) active under /${escapeHtml(dyn.pathPrefix || '')}` : 'Example: a service-area page per city, a page per menu item, per product…'}</span>
    </div>
  </div>`);
  pane.innerHTML = out.join('');
}

function wsDynApply() {
  if (!wsState.plan) return;
  const hint = document.getElementById('wsDynHint');
  const prefix = ((document.getElementById('wsDynPrefix') || {}).value || '').trim();
  const csvText = ((document.getElementById('wsDynCsv') || {}).value || '').trim();
  const srcIdx = parseInt((document.getElementById('wsDynSource') || {}).value, 10) || 0;
  if (!prefix || !csvText) { if (hint) hint.textContent = 'A path prefix and at least one data row are required.'; return; }
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) { if (hint) hint.textContent = 'Need a header line plus at least one row.'; return; }
  const headers = lines[0].split(',').map((h) => h.trim());
  if (!headers.includes('slug')) { if (hint) hint.textContent = 'The header line must include a "slug" column.'; return; }
  const items = lines.slice(1).map((line) => {
    const cells = line.split(',');
    const row = {};
    headers.forEach((h, i) => { row[h] = (cells[i] || '').trim(); });
    return row;
  }).filter((r) => r.slug);
  if (!items.length) { if (hint) hint.textContent = 'No rows with a slug value found.'; return; }
  const template = JSON.parse(JSON.stringify((wsState.plan.pages || [])[srcIdx] || {}));
  delete template.path; // the expander assigns /prefix/slug
  wsState.plan.dynamic = { pathPrefix: prefix, template, items, _sourceIndex: srcIdx };
  wsSaveContent();
}

function wsDynClear() {
  if (!wsState.plan) return;
  delete wsState.plan.dynamic;
  wsSaveContent();
}

function wsSetByPath(obj, pathStr, value) {
  const parts = pathStr.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
    if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    cur = cur[k];
  }
  const last = parts[parts.length - 1];
  cur[/^\d+$/.test(last) ? Number(last) : last] = value;
}

function wsCollectContent() {
  const plan = JSON.parse(JSON.stringify(wsState.plan || {}));
  document.querySelectorAll('#wsContentPane [data-path]').forEach((el) => {
    wsSetByPath(plan, el.getAttribute('data-path'), el.value);
  });
  return plan;
}

function wsRedrawContent(plan) {
  // The "Dynamic pages" inputs have ids, not data-path, so wsCollectContent does not see them.
  // Carry them across the redraw, or rows that were pasted but not applied yet are lost.
  const typed = ['wsDynSource', 'wsDynPrefix', 'wsDynCsv'].map((id) => [id, (document.getElementById(id) || {}).value]);
  wsState.plan = plan;
  wsRenderContentForm(plan);
  typed.forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el && value != null) el.value = value;
  });
}

// Shared block-level add/remove for a whole section (docs/web-studio-redblue-gap.md items 4a-ii and
// 4d), reused by the answer and sources blocks rather than duplicated per block type. Neither saves
// nor rebuilds — both collect whatever is typed but not yet saved (wsCollectContent), mutate only
// the targeted page's sections, and redraw. Nothing reaches the server until the Save button is pressed.
function wsAddSectionBlock(pageIdx, section, afterHero) {
  const plan = wsCollectContent();
  const page = (plan.pages || [])[pageIdx];
  if (!page) return;
  const sections = (page.sections = page.sections || []);
  let at = sections.length;
  if (afterHero) {
    const heroAt = sections.findIndex((s) => s && s.type === 'hero');
    at = heroAt === -1 ? 0 : heroAt + 1;
  }
  sections.splice(at, 0, section);
  wsRedrawContent(plan);
  // The button is at the end of the page's fields and the block elsewhere: go to it.
  const field = document.querySelector(`#wsContentPane [data-path="pages.${pageIdx}.sections.${at}.heading"]`);
  if (field) field.focus();
}

function wsRemoveSection(pageIdx, sectionIdx, type) {
  const plan = wsCollectContent();
  const sections = ((plan.pages || [])[pageIdx] || {}).sections || [];
  if (sections[sectionIdx] && sections[sectionIdx].type === type) sections.splice(sectionIdx, 1);
  wsRedrawContent(plan);
}

function wsAddAnswerBlock(pageIdx) {
  wsAddSectionBlock(pageIdx, { type: 'answer', heading: '', body: '' }, true);
}

function wsRemoveAnswerSection(pageIdx, sectionIdx) {
  wsRemoveSection(pageIdx, sectionIdx, 'answer');
}

// Sources block (docs/web-studio-redblue-gap.md item 4d). Lands at the END of the page (unlike the
// answer block, which lands after the hero) — a citations list reads naturally as a closing section.
function wsAddSourcesBlock(pageIdx) {
  wsAddSectionBlock(pageIdx, { type: 'sources', heading: '', items: [{ title: '', url: '' }] }, false);
}

function wsRemoveSourcesSection(pageIdx, sectionIdx) {
  wsRemoveSection(pageIdx, sectionIdx, 'sources');
}

// Comparison block (docs/web-studio-redblue-gap.md item 4c). Lands at the END of the page, same
// rationale as `sources` — a comparison table reads as supporting/closing content, not an opening
// block. Seeded with 2 blank columns and 1 blank row of 2 blank values: enough structure to type
// into immediately without inventing any copy. No row/column-level add/remove UI here — the goal
// asks only for the block-level add/remove helpers above; an author wanting more columns/rows uses
// the Code tab, same as for pricing/testimonials today.
function wsAddComparisonBlock(pageIdx) {
  wsAddSectionBlock(pageIdx, { type: 'comparison', heading: '', columns: ['', ''],
    rows: [{ feature: '', values: ['', ''] }], verdict: '', disclosure: '' }, false);
}

function wsRemoveComparisonSection(pageIdx, sectionIdx) {
  wsRemoveSection(pageIdx, sectionIdx, 'comparison');
}

// Row-level add/remove for a sources block's items — no existing counterpart to reuse, since every
// other section type's items are fixed-length. Same collect-mutate-redraw discipline as above, plus
// a defensive no-op when the targeted section is stale or not actually type 'sources'.
function wsAddSourceItem(pageIdx, sectionIdx) {
  const plan = wsCollectContent();
  const section = (((plan.pages || [])[pageIdx] || {}).sections || [])[sectionIdx];
  if (!section || section.type !== 'sources') return;
  (section.items = Array.isArray(section.items) ? section.items : []).push({ title: '', url: '' });
  wsRedrawContent(plan);
  const field = document.querySelector(`#wsContentPane [data-path="pages.${pageIdx}.sections.${sectionIdx}.items.${section.items.length - 1}.title"]`);
  if (field) field.focus();
}

function wsRemoveSourceItem(pageIdx, sectionIdx, itemIdx) {
  const plan = wsCollectContent();
  const section = (((plan.pages || [])[pageIdx] || {}).sections || [])[sectionIdx];
  if (!section || section.type !== 'sources' || !Array.isArray(section.items) || itemIdx < 0 || itemIdx >= section.items.length) return;
  section.items.splice(itemIdx, 1);
  wsRedrawContent(plan);
}

async function wsSaveContent() {
  if (!wsState.plan) { wsHint('No editable content — use the Code tab.'); return; }
  const plan = wsCollectContent();
  wsHint('Saving content & rebuilding…'); wsSetEditorStatus('building');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/content`, { method: 'PUT', body: { plan } });
  if (r && r.error) { wsHint('Save failed: ' + r.error); wsSetEditorStatus('build_failed'); return; }
  wsState.plan = plan;
  wsSetEditorStatus(r.status || 'ready');
  wsHint('Saved & rebuilt.');
  wsRefreshPreview();
}

// ---------- file-type helper ----------
function wsLangForFile(p) {
  if (/\.astro$/.test(p)) return 'html';
  if (/\.css$/.test(p)) return 'css';
  if (/\.(mjs|cjs|js)$/.test(p)) return 'javascript';
  if (/\.json$/.test(p)) return 'json';
  if (/\.md$/.test(p)) return 'markdown';
  if (/\.ts$/.test(p)) return 'typescript';
  return 'plaintext';
}

// ---------- the code editor ----------
//
// MONACO WAS REMOVED HERE (2026-08-10), and this textarea is not a downgrade — it is what has
// actually been running all along.
//
// Monaco was loaded from cdn.jsdelivr.net and NEVER ONCE WORKED in this dashboard: its
// `editor.main.css` was blocked by our own CSP (`style-src 'self' 'unsafe-inline'
// fonts.googleapis.com`, no jsdelivr), so the AMD module hung, the retry loop expired after ~4s,
// and every load fell through to the fallback textarea. Nobody noticed, which is the most
// informative fact available about how much of monaco was needed.
//
// What the rest of this file asks an editor for is the whole reason it was safe to drop:
//   getValue() · setValue(v) · getModel() (may be null) · layout() (optional, guarded)
// That is a textarea that knows when it is dirty. Monaco was ~98MB of dependency, an AMD loader,
// a third-party origin and a CSP exemption to provide it.
//
// Removing it also removed a real bug elsewhere: monaco's loader installed an AMD `define`, and
// livekit-client's UMD wrapper prefers AMD over its global, so `window.LivekitClient` was never
// set and the LiveKit room silently never connected (fixed separately in 7883d72 by deferring the
// loader; with the loader gone the collision cannot recur at all).
//
// IF SYNTAX HIGHLIGHTING IS EVER WANTED: CodeMirror 6 is ~200KB as a vendored ESM module and needs
// no AMD loader, which fits the existing dashboard/vendor/*.esm.js + import-map pattern. Do NOT
// reach back for monaco to get it.
function wsGetEditor(cb) {
  if (wsState.editor) { cb(wsState.editor); return; }
  const host = document.getElementById('wsEditorHost');
  host.innerHTML = '<textarea id="wsEditorTa" style="width:100%;height:100%;min-height:380px;border:0;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;padding:8px;background:#1e1e1e;color:#eee;resize:none;" spellcheck="false"></textarea>';
  const ta = document.getElementById('wsEditorTa');
  ta.addEventListener('input', () => { wsState.dirty = true; });
  wsState.editor = {
    getValue: () => ta.value,
    setValue: (v) => { ta.value = v == null ? '' : v; },
    // Kept because wsLoadFile() calls it and acts only on a truthy model. Returning null is the
    // honest answer — there is no model object — and every caller already handles that.
    getModel: () => null,
  };
  cb(wsState.editor);
}

// ============================================================
//  Articles tab — the no-code content backend
//  Two views in one pane: a LIST of the site's articles, and an EDITOR for one of them. A site with
//  no plan (every imported site) cannot hold articles, so it gets the ADOPTION view instead, which
//  runs a dry run first and shows exactly what would be extracted before anything is written.
// ============================================================

const wsArt = { list: [], editing: null, hasPlan: false, prefix: '/article', dirty: false };

function wsArtPane() { return document.getElementById('wsArticlesPane'); }

async function wsLoadArticles() {
  const pane = wsArtPane();
  if (!pane) return;
  pane.innerHTML = '<div class="empty-state">Loading articles…</div>';
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/articles`);
  if (!r) { pane.innerHTML = '<div class="empty-state">Could not load articles.</div>'; return; }
  wsArt.list = r.articles || [];
  wsArt.hasPlan = !!r.hasPlan;
  wsArt.prefix = r.prefix || '/article';
  wsArt.hub = r.hub || null;
  wsArt.editing = null;
  if (!wsArt.hasPlan) { wsRenderAdopt(); return; }
  wsRenderArticleList();
}

function wsRenderArticleList() {
  const pane = wsArtPane();
  if (!pane) return;
  const rows = wsArt.list.map((a) => {
    const isVideo = a.kind === 'video';
    const path = (isVideo ? '/video' : wsArt.prefix) + '/' + a.slug;
    const size = isVideo
      ? (a.duration ? escapeHtml(a.duration) : 'video')
      : `${a.words ? a.words.toLocaleString() + ' words' : 'empty'}${a.readingMinutes ? ' &middot; ' + a.readingMinutes + ' min read' : ''}`;
    const tags = (a.tags || []).slice(0, 4).map((t) => `<span class="ws-art-tag">${escapeHtml(t)}</span>`).join('');
    return `
    <button type="button" class="ws-art-row" data-slug="${escapeHtml(a.slug)}">
      <span>
        <span class="ws-art-title">${isVideo ? '<span class="ws-art-kind">Video</span>' : ''}${a.featured ? '<span class="ws-art-kind ws-art-feat">Featured</span>' : ''}${escapeHtml(a.title)}</span>
        <span class="ws-art-meta">${escapeHtml(path)} &middot; ${size}
          ${a.category ? '&middot; ' + escapeHtml(a.category) : ''}</span>
        ${tags ? `<span class="ws-art-tags">${tags}</span>` : ''}
      </span>
      <span class="ws-art-badge ${a.draft ? 'draft' : 'live'}">${a.draft ? 'Draft' : 'Published'}</span>
    </button>`;
  }).join('');
  const nVid = wsArt.list.filter((a) => a.kind === 'video').length;
  const nArt = wsArt.list.length - nVid;
  pane.innerHTML = `
    <div class="ws-art-toolbar">
      <button class="btn btn-primary" id="wsArtNew">New article</button>
      <button class="btn" id="wsArtNewVideo">New video</button>
      <button class="btn" id="wsArtRefresh">Refresh</button>
      <button class="btn" id="wsArtSettings">Site content settings</button>
      <span class="ws-art-count">${nArt} article${nArt === 1 ? '' : 's'}${nVid ? ` &middot; ${nVid} video${nVid === 1 ? '' : 's'}` : ''}</span>
    </div>
    ${wsArt.list.length
      ? `<div class="ws-art-list">${rows}</div>`
      : '<div class="empty-state">No content yet. "New article" or "New video" creates the first entry.</div>'}`;
  const nb = document.getElementById('wsArtNew'); if (nb) nb.addEventListener('click', () => wsEditArticle(null));
  const nv = document.getElementById('wsArtNewVideo'); if (nv) nv.addEventListener('click', () => wsEditArticle(null, 'video'));
  const sb = document.getElementById('wsArtSettings'); if (sb) sb.addEventListener('click', wsRenderHubSettings);
  const rb = document.getElementById('wsArtRefresh'); if (rb) rb.addEventListener('click', wsLoadArticles);
  pane.querySelectorAll('.ws-art-row').forEach((el) => {
    el.addEventListener('click', () => wsEditArticle(el.getAttribute('data-slug')));
  });
}

async function wsEditArticle(slug, newKind) {
  const pane = wsArtPane();
  if (!pane) return;
  let article = { slug: '', title: '', excerpt: '', html: '', category: '', author: '', image: '', draft: false, publishedAt: '',
    kind: newKind === 'video' ? 'video' : 'article', tags: [], featured: false, source: null, youtubeId: '', videoUrl: '', duration: '' };
  if (slug) {
    pane.innerHTML = '<div class="empty-state">Loading…</div>';
    const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/articles/${encodeURIComponent(slug)}`);
    if (!r || !r.article) { wsHint('Could not load that article.'); wsRenderArticleList(); return; }
    article = r.article;
  }
  wsArt.editing = slug;
  wsArt.dirty = false;
  const date = article.publishedAt ? String(article.publishedAt).slice(0, 10) : '';
  const isVideo = article.kind === 'video';
  const src = article.source && typeof article.source === 'object' ? article.source : {};
  pane.innerHTML = `
    <div class="ws-art-toolbar">
      <button class="btn" id="wsArtBack">&larr; All content</button>
      <span class="ws-art-count">${slug ? escapeHtml(isVideo ? '/video' : wsArt.prefix) + '/' + escapeHtml(article.slug) : (isVideo ? 'New video' : 'New article')}</span>
    </div>
    <div class="ws-art-form">
      <div class="ws-art-grid2">
        <div><label for="wsArtKind">Type</label>
          <select class="settings-input" id="wsArtKind">
            <option value="article" ${isVideo ? '' : 'selected'}>Article</option>
            <option value="video" ${isVideo ? 'selected' : ''}>Video</option>
          </select>
          <div class="ws-hint">Articles live at ${escapeHtml(wsArt.prefix)}/&hellip;, videos at /video/&hellip;</div></div>
        <div><label style="display:flex;align-items:center;gap:6px;margin-top:22px;color:var(--text-secondary,#9aa);">
          <input type="checkbox" id="wsArtFeatured" ${article.featured ? 'checked' : ''} /> Featured on the Start here page</label></div>
      </div>
      <div><label for="wsArtTitle">Title</label>
        <input class="settings-input" id="wsArtTitle" value="${escapeHtml(article.title)}" placeholder="Title" /></div>
      <div id="wsArtVideoFields" class="ws-art-video" ${isVideo ? '' : 'hidden'}>
        <div class="ws-art-grid2">
          <div><label for="wsArtYoutube">YouTube URL or video ID</label>
            <input class="settings-input" id="wsArtYoutube" value="${escapeHtml(article.youtubeId)}" placeholder="https://youtu.be/…" /></div>
          <div><label for="wsArtDuration">Duration</label>
            <input class="settings-input" id="wsArtDuration" value="${escapeHtml(article.duration)}" placeholder="12:34" /></div>
        </div>
        <div><label for="wsArtVideoUrl">Or an MP4 file URL (https)</label>
          <input class="settings-input" id="wsArtVideoUrl" value="${escapeHtml(article.videoUrl)}" placeholder="https://cdn.example.com/video.mp4" />
          <div class="ws-hint">YouTube loads only when a visitor presses play, from the privacy-enhanced domain. Set a cover image below to avoid loading YouTube&rsquo;s thumbnail at all.</div></div>
      </div>
      <div class="ws-art-grid2">
        <div><label for="wsArtSlug">URL slug</label>
          <input class="settings-input" id="wsArtSlug" value="${escapeHtml(article.slug == null ? '' : String(article.slug))}"
            placeholder="${slug ? '' : 'derived from the title'}" />
          <div class="ws-hint">${slug ? 'Changing this changes a published URL.' : 'Leave blank to derive it from the title.'}</div></div>
        <div><label for="wsArtDate">Publish date</label>
          <input class="settings-input" id="wsArtDate" type="date" value="${escapeHtml(date == null ? '' : String(date))}" /></div>
      </div>
      <div class="ws-art-grid2">
        <div><label for="wsArtCategory">Category</label>
          <input class="settings-input" id="wsArtCategory" value="${escapeHtml(article.category == null ? '' : String(article.category))}" /></div>
        <div><label for="wsArtAuthor">Author</label>
          <input class="settings-input" id="wsArtAuthor" value="${escapeHtml(article.author == null ? '' : String(article.author))}" /></div>
      </div>
      <div><label for="wsArtImage">Cover image path</label>
        <input class="settings-input" id="wsArtImage" value="${escapeHtml(article.image == null ? '' : String(article.image))}" placeholder="/images/example.webp" /></div>
      <div><label for="wsArtTags">Tags</label>
        <input class="settings-input" id="wsArtTags" value="${escapeHtml((article.tags || []).join(', '))}" placeholder="ai, security, oregon" />
        <div class="ws-hint">Comma-separated, up to 10. Each tag gets its own page.</div></div>
      <div class="ws-art-grid2">
        <div><label for="wsArtSourceName">Originally published at (name)</label>
          <input class="settings-input" id="wsArtSourceName" value="${escapeHtml(src.name)}" placeholder="Optional" /></div>
        <div><label for="wsArtSourceUrl">Original URL</label>
          <input class="settings-input" id="wsArtSourceUrl" value="${escapeHtml(src.url)}" placeholder="https://…" /></div>
      </div>
      <div><label for="wsArtExcerpt">Excerpt / meta description</label>
        <textarea class="settings-input" id="wsArtExcerpt" rows="2"
          placeholder="Left blank, this is derived from the body.">${escapeHtml(article.excerpt == null ? '' : String(article.excerpt))}</textarea></div>
      <div><label for="wsArtBody">Body (HTML)</label>
        <textarea class="settings-input ws-art-body" id="wsArtBody"
          placeholder="&lt;p&gt;Your article…&lt;/p&gt;">${escapeHtml(article.html == null ? '' : String(article.html))}</textarea>
        <div class="ws-hint">Scripts, event handlers and unsafe links are stripped on save.</div></div>
      <div class="ws-art-actions">
        <label style="display:flex;align-items:center;gap:6px;color:var(--text-secondary,#9aa);">
          <input type="checkbox" id="wsArtDraft" ${article.draft ? 'checked' : ''} /> Draft (not published)
        </label>
        <button class="btn btn-primary" id="wsArtSave">Save &amp; rebuild</button>
        ${slug ? '<button class="btn ws-art-danger" id="wsArtDelete">Delete</button>' : ''}
      </div>
    </div>`;
  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
  on('wsArtBack', 'click', () => {
    if (wsArt.dirty && !confirm('Discard unsaved changes to this article?')) return;
    wsLoadArticles();
  });
  on('wsArtSave', 'click', wsSaveArticle);
  on('wsArtDelete', 'click', () => wsDeleteArticle(slug));
  ['wsArtTitle', 'wsArtSlug', 'wsArtBody', 'wsArtExcerpt', 'wsArtCategory', 'wsArtAuthor', 'wsArtImage', 'wsArtDate',
    'wsArtTags', 'wsArtSourceName', 'wsArtSourceUrl', 'wsArtYoutube', 'wsArtVideoUrl', 'wsArtDuration']
    .forEach((id) => on(id, 'input', () => { wsArt.dirty = true; }));
  on('wsArtDraft', 'change', () => { wsArt.dirty = true; });
  on('wsArtFeatured', 'change', () => { wsArt.dirty = true; });
  on('wsArtKind', 'change', () => {
    wsArt.dirty = true;
    const vf = document.getElementById('wsArtVideoFields');
    if (vf) vf.hidden = (document.getElementById('wsArtKind') || {}).value !== 'video';
  });
  const t = document.getElementById('wsArtTitle'); if (t) t.focus();
}

function wsArtValue(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }

async function wsSaveArticle() {
  const title = wsArtValue('wsArtTitle');
  if (!title) { wsHint('An entry needs a title.'); const t = document.getElementById('wsArtTitle'); if (t) t.focus(); return; }
  const draftEl = document.getElementById('wsArtDraft');
  const featEl = document.getElementById('wsArtFeatured');
  const kind = wsArtValue('wsArtKind') === 'video' ? 'video' : 'article';
  const sourceUrl = wsArtValue('wsArtSourceUrl');
  const body = {
    title,
    kind,
    slug: wsArtValue('wsArtSlug') || undefined,
    excerpt: wsArtValue('wsArtExcerpt'),
    html: (document.getElementById('wsArtBody') || {}).value || '',
    category: wsArtValue('wsArtCategory'),
    author: wsArtValue('wsArtAuthor'),
    image: wsArtValue('wsArtImage'),
    publishedAt: wsArtValue('wsArtDate') || undefined,
    draft: !!(draftEl && draftEl.checked),
    featured: !!(featEl && featEl.checked),
    // The editor now KNOWS these fields, so it sends them — including empty values, which is how a
    // user clears them. (Before this UI existed the editor omitted them and the model carried them
    // over, so ingest-set tags survived an edit; that carry-over still protects any older client.)
    tags: wsArtValue('wsArtTags').split(',').map((x) => x.trim()).filter(Boolean),
    source: sourceUrl ? { url: sourceUrl, name: wsArtValue('wsArtSourceName') || undefined } : null,
  };
  if (kind === 'video') {
    // youtubeUrl accepts a bare id or any YouTube URL; the server extracts the id. Empty fields are
    // sent as empty so a user can switch a video from YouTube to MP4 and back.
    const yt = wsArtValue('wsArtYoutube');
    if (yt) body.youtubeUrl = yt; else body.youtubeId = null;   // an empty field CLEARS the id
    body.videoUrl = wsArtValue('wsArtVideoUrl') || null;
    body.duration = wsArtValue('wsArtDuration') || null;
  }
  const editing = wsArt.editing;
  const btn = document.getElementById('wsArtSave');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  wsHint(editing ? 'Saving and rebuilding…' : 'Creating and rebuilding…');
  const url = editing
    ? `/api/web-studio/sites/${wsState.currentId}/articles/${encodeURIComponent(editing)}`
    : `/api/web-studio/sites/${wsState.currentId}/articles`;
  const r = await fetchJSON(url, { method: editing ? 'PUT' : 'POST', body });
  if (btn) { btn.disabled = false; btn.textContent = 'Save & rebuild'; }
  if (!r) { wsHint('Save failed.'); return; }
  if (r.error) { wsHint(r.error); return; }
  wsArt.dirty = false;
  wsHint(r.ok ? `Saved. ${r.path || ''}`.trim() : `Saved, but the build failed: ${r.error || 'unknown error'}`);
  if (r.slugChanged) wsHint(`Saved. The URL is now ${r.path} — the old one will 404.`);
  await wsLoadArticles();
  wsRefreshPreview();
}

async function wsDeleteArticle(slug) {
  if (!slug) return;
  if (!confirm(`Delete "${slug}"?\n\nThe page stops being published. The previous release stays on disk, so this can be rolled back.`)) return;
  wsHint('Deleting and rebuilding…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/articles/${encodeURIComponent(slug)}`, { method: 'DELETE' });
  if (!r) { wsHint('Delete failed.'); return; }
  if (r.error) { wsHint(r.error); return; }
  wsHint('Deleted. ' + (r.note || ''));
  await wsLoadArticles();
  wsRefreshPreview();
}

// ---------- site content settings (hub integration) ----------
// Newsletter, ingest auto-publish and Start-here copy. Site POLICY, so it lives here for the operator
// and is deliberately outside what a `content` service key can reach.
function wsRenderHubSettings() {
  const pane = wsArtPane();
  if (!pane) return;
  const h = wsArt.hub || {};
  const n = h.newsletter || {};
  pane.innerHTML = `
    <div class="ws-art-toolbar">
      <button class="btn" id="wsHubBack">&larr; All content</button>
      <span class="ws-art-count">Site content settings</span>
    </div>
    <div class="ws-art-form">
      <h4 style="margin:4px 0 0;">Newsletter signup</h4>
      <label style="display:flex;align-items:center;gap:6px;color:var(--text-secondary,#9aa);">
        <input type="checkbox" id="wsHubNlOn" ${n.enabled ? 'checked' : ''} /> Show a signup form under every article and video</label>
      <div class="ws-art-grid2">
        <div><label for="wsHubNlHeading">Heading</label>
          <input class="settings-input" id="wsHubNlHeading" value="${escapeHtml(n.heading)}" placeholder="Stay in touch" /></div>
        <div><label for="wsHubNlButton">Button</label>
          <input class="settings-input" id="wsHubNlButton" value="${escapeHtml(n.button)}" placeholder="Subscribe" /></div>
      </div>
      <div><label for="wsHubNlBlurb">Text</label>
        <input class="settings-input" id="wsHubNlBlurb" value="${escapeHtml(n.blurb)}" placeholder="Occasional emails from this site. One-click unsubscribe in every email." />
        <div class="ws-hint">Promise only what will happen. Web Studio does not email subscribers each time you publish &mdash; use a provider below for that.</div></div>
      <div><label for="wsHubNlAction">Newsletter provider form URL (optional)</label>
        <input class="settings-input" id="wsHubNlAction" value="${escapeHtml(n.action)}" placeholder="https://buttondown.com/api/emails/embed-subscribe/you" />
        <div class="ws-hint">Leave blank to collect subscribers in your CRM. They are kept separate from leads: &ldquo;All new leads&rdquo; sequences never reach them; a sequence with the <em>Newsletter signups</em> trigger does. Or paste a provider&rsquo;s form URL (https) &mdash; with RSS-to-email pointed at <code>/rss.xml</code>, subscribers get an email for every new post.</div></div>
      <h4 style="margin:14px 0 0;">Content from automations</h4>
      <label style="display:flex;align-items:center;gap:6px;color:var(--text-secondary,#9aa);">
        <input type="checkbox" id="wsHubAutoPub" ${h.ingestAutoPublish ? 'checked' : ''} /> Publish ingested items immediately</label>
      <div class="ws-hint">Off (recommended): items sent by n8n, scrapers or generators arrive as drafts until you review them here.</div>
      <h4 style="margin:14px 0 0;">Start here page</h4>
      <div><label for="wsHubStartTitle">Title</label>
        <input class="settings-input" id="wsHubStartTitle" value="${escapeHtml(h.startHereTitle)}" placeholder="Start here" /></div>
      <div><label for="wsHubStartIntro">Introduction</label>
        <input class="settings-input" id="wsHubStartIntro" value="${escapeHtml(h.startHereIntro)}" placeholder="The best place to begin." />
        <div class="ws-hint">The page lists every entry marked Featured, and only exists once something is.</div></div>
      <div class="ws-art-actions">
        <button class="btn btn-primary" id="wsHubSave">Save &amp; rebuild</button>
      </div>
    </div>`;
  const back = document.getElementById('wsHubBack'); if (back) back.addEventListener('click', wsRenderArticleList);
  const save = document.getElementById('wsHubSave'); if (save) save.addEventListener('click', wsSaveHubSettings);
}

async function wsSaveHubSettings() {
  const on = (id) => { const el = document.getElementById(id); return !!(el && el.checked); };
  const body = {
    newsletter: {
      enabled: on('wsHubNlOn'),
      heading: wsArtValue('wsHubNlHeading'),
      blurb: wsArtValue('wsHubNlBlurb'),
      button: wsArtValue('wsHubNlButton'),
      action: wsArtValue('wsHubNlAction') || null,
    },
    ingestAutoPublish: on('wsHubAutoPub'),
    startHereTitle: wsArtValue('wsHubStartTitle'),
    startHereIntro: wsArtValue('wsHubStartIntro'),
  };
  const btn = document.getElementById('wsHubSave');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  wsHint('Saving settings and rebuilding…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/hub-settings`, { method: 'PUT', body });
  if (btn) { btn.disabled = false; btn.textContent = 'Save & rebuild'; }
  if (!r) { wsHint('Save failed.'); return; }
  if (r.error && !r.settings) { wsHint(r.error); return; }
  if (r.settings) wsArt.hub = r.settings;
  wsHint(r.ok ? 'Settings saved.' : `Settings saved, but the build failed: ${r.error || 'unknown error'}`);
  wsRefreshPreview();
}

// ---------- adoption ----------
// An imported site is static files with no plan, so it cannot hold articles. Adoption gives it one
// by extracting its existing HTML. It REPLACES the site's design, so the dry run comes first and
// the real run is a separate, explicit click.
function wsRenderAdopt(result) {
  const pane = wsArtPane();
  if (!pane) return;
  const site = wsState.currentSite || {};
  const report = (result && result.report) || [];
  pane.innerHTML = `
    <div class="empty-state" style="text-align:left;">
      <p><strong>This site has no editable content model yet.</strong></p>
      <p>It was imported as static files, so Web Studio has no structured content to edit.
         <em>Adopting</em> it reads the existing HTML and turns each page and article into editable content.</p>
      <p class="ws-adopt-warn"><strong>Adoption keeps your content and replaces the site design</strong>
         with Web Studio templates. Nothing is published until you choose to publish.</p>
    </div>
    <div class="ws-art-toolbar">
      <label style="color:var(--text-secondary,#9aa);">Read from
        <select class="settings-input" id="wsAdoptSource" style="width:auto;display:inline-block;margin-left:6px;">
          <option value="workspace"${wsAdoptState.source === 'workspace' ? ' selected' : ''}>the imported files</option>
          <option value="live"${site.domain ? '' : ' disabled'}${wsAdoptState.source === 'live' ? ' selected' : ''}>what is live${site.domain ? ' (' + escapeHtml(site.domain) + ')' : ' — no domain'}</option>
        </select>
      </label>
      <button class="btn" id="wsAdoptPreview">Preview what would be adopted</button>
      ${result && !result.error ? '<button class="btn btn-primary" id="wsAdoptRun">Adopt this site</button>' : ''}
    </div>
    ${result ? wsAdoptSummary(result) : ''}
    ${report.length ? `<div class="ws-adopt-report">${report.map((r) => `
      <div class="${r.adopted ? (r.thin ? 'ws-adopt-warn' : '') : 'ws-adopt-skip'}">
        ${r.adopted ? '&#10003;' : '&#10007;'} ${escapeHtml(r.file)}
        ${r.adopted ? `&mdash; ${escapeHtml(r.kind)}${r.chars ? ', ' + r.chars.toLocaleString() + ' chars' : ''}${r.thin ? ' (thin)' : ''}`
          : `&mdash; ${escapeHtml(r.reason || 'skipped')}`}
      </div>`).join('')}</div>` : ''}`;
  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
  const srcSel = document.getElementById('wsAdoptSource');
  if (srcSel) srcSel.addEventListener('change', () => { wsAdoptState.source = srcSel.value; });
  on('wsAdoptPreview', 'click', () => wsAdopt(false));
  on('wsAdoptRun', 'click', () => wsAdopt(true));
}

function wsAdoptSummary(r) {
  if (r.error) return `<div class="empty-state ws-adopt-skip" style="text-align:left;"><strong>${escapeHtml(r.error)}</strong>
    ${r.detail ? '<br />' + escapeHtml(r.detail) : ''}</div>`;
  return `<div class="empty-state" style="text-align:left;">
    <strong>${r.articlesAdopted || 0} article${r.articlesAdopted === 1 ? '' : 's'}</strong> and
    <strong>${r.pagesAdopted || 0} page${r.pagesAdopted === 1 ? '' : 's'}</strong> would be adopted
    from ${escapeHtml(r.source || 'the site')}.
    ${r.skipped ? `<span class="ws-adopt-skip">${r.skipped} skipped.</span>` : ''}
    ${r.thin ? `<span class="ws-adopt-warn">${r.thin} very short.</span>` : ''}
    ${r.dryRun === false ? `<br /><em>${escapeHtml(r.note || '')}</em>` : ''}
  </div>`;
}

async function wsAdopt(confirmRun) {
  const sel = document.getElementById('wsAdoptSource');
  const source = sel ? sel.value : wsAdoptState.source;
  wsAdoptState.source = source;
  if (confirmRun && !confirm('Adopt this site?\n\nYour content is kept. The site DESIGN is replaced with Web Studio templates.\nThe current files are backed up, and nothing is published until you publish it.')) return;
  wsHint(confirmRun ? 'Adopting…' : 'Checking what can be adopted…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/adopt`, {
    method: 'POST', body: confirmRun ? { confirm: true, source } : { source },
  });
  if (!r) { wsHint('Adoption request failed.'); return; }
  wsHint(r.error ? r.error : (confirmRun ? 'Adopted. Nothing published yet — preview, then publish.' : 'Preview only — nothing was changed.'));
  if (confirmRun && !r.error) { await wsLoadArticles(); wsRefreshPreview(); return; }
  wsRenderAdopt(r);
}

// ============================================================
//  AEO / SEO compliance panel (rendered inside the Manage tab)
//  Scores the site's BUILT html with the same 8-dimension scorer as the public free audit, ranks
//  the dimensions losing the most points across the whole site, and offers the deterministic fixes.
//  It lives here rather than behind a fifth tab: the tab bar's min-content is already the pressure
//  that caused the editor grid's documented overflow.
// ============================================================

const wsAeo = { data: null, siteId: null, selected: new Set(), loading: false };

// Survives the panel re-render that follows every adoption preview.
const wsAdoptState = { source: 'workspace' };

function wsAeoHost() { return document.getElementById('wsAeoPanel'); }

async function wsLoadAeo() {
  const host = wsAeoHost();
  if (!host || !wsState.currentId) return;
  const id = wsState.currentId;
  wsAeo.loading = true;
  host.innerHTML = '<div class="empty-state">Scoring every page…</div>';
  const r = await fetchJSON(`/api/web-studio/sites/${id}/aeo`);
  if (wsState.currentId !== id) return; // another site was opened meanwhile: this answer is not about it
  wsAeo.loading = false;
  wsAeo.data = r;
  wsAeo.siteId = id;
  wsAeo.selected = new Set();
  wsRenderAeo();
}

function wsAeoBarMarkup(score) {
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  const tone = pct >= 80 ? 'good' : pct >= 60 ? 'ok' : 'bad';
  return `<div class="ws-aeo-bar"><span class="ws-aeo-fill ${tone}" style="width:${pct}%"></span></div>`;
}

// Report-only, never scored (docs/web-studio-redblue-gap.md item 6). A check that failed, or never ran,
// must say so: with no pages to list it would otherwise read as "all within budget".
function wsRenderPageWeight(host, pageWeight) {
  if (!host) return;
  const w = pageWeight || {};
  if (w.error || !Array.isArray(w.pages) || !w.pages.length) {
    host.innerHTML = '<div class="ws-hint">Page weight could not be measured. Re-score to try again.</div>';
    return;
  }
  const kb = (bytes) => Math.ceil((bytes || 0) / 1024); // up: 150.1 must not read as 150
  const rows = w.pages.filter((p) => p.overBudget).map((p) => `
    <div class="ws-aeo-page">
      <span class="ws-aeo-page-path">${escapeHtml(p.path)}</span>
      <span class="ws-aeo-page-score bad">${escapeHtml(String(kb(p.totalBytes)))} KB</span>
    </div>`).join('');
  host.innerHTML = `
    <div class="ws-hint">HTML + linked CSS/JS per page, budget ${escapeHtml(String(kb(w.budgetBytes)))} KB. Images and fonts are not counted.</div>
    <div class="ws-aeo-pages">${rows || '<div class="ws-hint">All pages are within budget.</div>'}</div>`;
}

// Report-only, never scored (docs/web-studio-redblue-gap.md item 3). Same defensive contract as
// wsRenderPageWeight: an error, a missing result, or a malformed one must never read as clean.
function wsRenderLinkAudit(host, linkAudit) {
  if (!host) return;
  const la = linkAudit || {};
  if (la.error || !Array.isArray(la.orphans) || !Array.isArray(la.brokenLinks)) {
    host.innerHTML = '<div class="ws-hint">Links could not be checked. Re-score to try again.</div>';
    return;
  }
  const CAP = 50;
  const orphans = la.orphans;
  const broken = la.brokenLinks;
  // No domain set: links written as full addresses could be the site's own, and were not checked.
  const hosts = Array.isArray(la.uncheckedHosts) ? la.uncheckedHosts : [];
  const hostNames = hosts.slice(0, 3).join(', ') + (hosts.length > 3 ? ` and ${hosts.length - 3} more` : '');
  const partial = la.tooLarge || hosts.length > 0;

  const orphanRows = orphans.slice(0, CAP).map((p) => `
    <div class="ws-aeo-page"><span class="ws-aeo-page-path">${escapeHtml(p)}</span></div>`).join('');

  const brokenRows = broken.slice(0, CAP).map((b) => {
    const from = Array.isArray(b.from) ? b.from : [];
    const fromText = from.slice(0, 5).map(escapeHtml).join(', ');
    return `<div class="ws-aeo-page">
      <span class="ws-aeo-page-path">${escapeHtml(String(b.target))}</span>
      <span class="ws-hint">linked from ${fromText}${from.length > 5 ? ` and ${from.length - 5} more` : ''}</span>
    </div>`;
  }).join('');

  host.innerHTML = `
    ${la.tooLarge ? '<div class="ws-hint">This site has too many pages to check them all, so orphan pages were not checked. The links below come only from the pages that were checked.</div>' : ''}
    ${hosts.length ? `<div class="ws-hint">This site has no domain set, so links written as full addresses were not checked (${escapeHtml(hostNames)}). If one of these is this site's own address, a page listed below may not be an orphan, and dead links can be missing. Set the domain, then re-score.</div>` : ''}
    <div class="ws-hint">Orphan pages (nothing on the site links to them)</div>
    ${orphans.length
      ? `<div class="ws-aeo-pages">${orphanRows}</div>${orphans.length > CAP ? `<div class="ws-hint">...and ${orphans.length - CAP} more</div>` : ''}`
      : (la.tooLarge ? '<div class="ws-hint">Not checked.</div>' : '<div class="ws-hint">No orphan pages found.</div>')}
    <div class="ws-hint" style="margin-top:8px;">Broken internal links</div>
    ${broken.length
      ? `<div class="ws-aeo-pages">${brokenRows}</div>${broken.length > CAP ? `<div class="ws-hint">...and ${broken.length - CAP} more</div>` : ''}`
      : (partial ? `<div class="ws-hint">None found ${la.tooLarge ? 'on the pages' : 'among the links'} that were checked.</div>` : '<div class="ws-hint">No broken internal links found.</div>')}`;
}

// Was every page read? The link audit is what knows. '' when it was; otherwise the end of a sentence.
function wsUnreadPages(linkAudit) {
  const la = linkAudit || { error: 'missing' };
  if (la.tooLarge) return 'some of its pages were not read. The result covers only the pages that were.';
  if (la.error) return 'there is no way to tell whether every page was read.';
  return '';
}

// Report-only, never scored (docs/web-studio-redblue-gap.md item 1c-ii). Any reported problem is
// shown first, even on a site that was otherwise fully read — auditGraph() can report a problem
// (e.g. "Too much structured data to check — stopped early") on a page that still counts as checked.
// When something was not checked, that is said above the list too: a partial list must never look complete.
function wsRenderSchemaAudit(host, pages, linkAudit) {
  if (!host) return;
  const list = Array.isArray(pages) ? pages : [];
  const rows = [];
  for (const p of list) {
    if (!p || !Array.isArray(p.schemaProblems)) continue;
    for (const problem of p.schemaProblems) rows.push({ path: p.path, problem });
  }
  let gap = wsUnreadPages(linkAudit);
  if (!gap && (!list.length || !list.every((p) => p && Array.isArray(p.schemaProblems)))) gap = 'the check has no result for some pages. Re-score to try again.';
  const CAP = 50;
  const shown = rows.slice(0, CAP).map((r) => `
    <div class="ws-aeo-page">
      <span class="ws-aeo-page-path">${escapeHtml(String(r.path))}</span>
      <span class="ws-hint">${escapeHtml(String(r.problem))}</span>
    </div>`).join('');
  const blocks = list.reduce((n, p) => n + (Number(p && p.schemaBlockCount) || 0), 0);
  const nothing = `${blocks > 0 ? 'No problems' : 'No structured data'} ${gap ? 'in what was checked' : 'found'}.`;
  host.innerHTML = `
    ${gap ? `<div class="ws-hint">This site could not be fully checked for structured data: ${escapeHtml(gap)}</div>` : ''}
    ${rows.length
      ? `<div class="ws-aeo-pages">${shown}</div>${rows.length > CAP ? `<div class="ws-hint">...and ${rows.length - CAP} more</div>` : ''}`
      : `<div class="ws-hint">${escapeHtml(nothing)}</div>`}`;
}

// What is typed in the questions box but not saved yet, per site: { text, error, saving }. The panel is
// redrawn from scratch by several buttons, so the box cannot be trusted to keep it.
const wsQuestionDrafts = new Map();

const WS_QUESTION_STATUS = { // in the order they are listed
  missing: ['Not found', 'bad'],
  mentioned: ['Mentioned, no direct answer', 'ok'],
  tooGeneral: ['Too general to check', 'ok'],
  answered: ['Likely answered', 'good'],
};

// Report-only, never scored (docs/web-studio-redblue-gap.md item 5).
function wsRenderQuestions(host, saved, coverage, linkAudit, draft) {
  if (!host) return;
  // Without the saved list the box would look empty, and saving it would erase that list.
  if (!Array.isArray(saved)) {
    host.innerHTML = '<div class="ws-hint">Your questions could not be loaded. Re-score to try again.</div>';
    return;
  }
  const { text, error, saving } = draft || {};
  const cov = coverage || { error: true };
  const order = Object.keys(WS_QUESTION_STATUS);
  const rows = (Array.isArray(cov.rows) ? cov.rows : []).filter((r) => r && order.includes(r.status))
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
    .map((r) => {
      const [label, tone] = WS_QUESTION_STATUS[r.status];
      const where = r.status === 'answered' ? `Matches "${r.matchedQuestion}" on ${r.page}`
        : r.status === 'mentioned' ? `Best page: ${r.page}` : '';
      return `<div class="ws-aeo-page">
      <span class="ws-aeo-question">${escapeHtml(String(r.question))}${where ? `<span class="ws-hint">${escapeHtml(where)}</span>` : ''}</span>
      <span class="ws-aeo-page-score ${tone}">${escapeHtml(label)}</span>
    </div>`;
    }).join('');
  const gap = wsUnreadPages(linkAudit);
  const failed = cov.error || (saved.length > 0 && !rows);
  host.innerHTML = `
    <div class="ws-hint">List the questions your site should answer, one per line. This compares words, not meaning, so read the page to be sure. To answer a question, add an answer block or an FAQ to a page.</div>
    <textarea class="settings-input ws-aeo-questions" id="wsQuestionsInput" rows="5" aria-label="Questions your site should answer, one per line" placeholder="Do you ship to Canada?">${escapeHtml(text == null ? saved.join('\n') : text)}</textarea>
    ${error ? `<div class="ws-site-error" role="alert">${escapeHtml(error)}</div>` : ''}
    <div class="ws-aeo-actions"><button class="btn" id="wsQuestionsSave" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : 'Save &amp; check'}</button></div>
    ${saved.length && gap ? `<div class="ws-hint">This site could not be fully checked for your questions: ${escapeHtml(gap)}</div>` : ''}
    ${saved.length && failed ? '<div class="ws-hint">Your questions could not be checked. Re-score to try again.</div>' : ''}
    ${rows ? `<div class="ws-aeo-pages" style="margin-top:8px;">${rows}</div>` : ''}`;
}

async function wsSaveQuestions() {
  const box = document.getElementById('wsQuestionsInput');
  const id = wsAeo.siteId; // the site this box belongs to, whatever is opened while it saves
  if (!box || !id) return;
  const sent = box.value;
  wsQuestionDrafts.set(id, { text: sent, saving: true });
  wsRenderAeo();
  const r = await fetchJSON(`/api/web-studio/sites/${id}/target-questions`, { method: 'PUT', body: { questions: sent.split('\n') } });
  const typed = wsQuestionDrafts.get(id).text; // may have changed while it was saving
  const ok = !!(r && r.ok);
  if (ok && typed === sent) wsQuestionDrafts.delete(id);
  else wsQuestionDrafts.set(id, { text: typed, error: ok ? '' : (r && r.error) || 'The questions could not be saved. Try again.' });
  if (wsAeo.siteId !== id || wsState.currentId !== id) return;
  if (ok) await wsLoadAeo(); else wsRenderAeo();
}

function wsRenderAeo() {
  const host = wsAeoHost();
  if (!host) return;
  // fetchJSON() answers [] when a read fails: that is no score, and must not be drawn as one.
  const d = Array.isArray(wsAeo.data) ? { error: 'The score could not be loaded.' } : wsAeo.data;
  if (!d) { host.innerHTML = '<div class="empty-state">Not scored yet.</div>'; return; }
  if (d.error) {
    host.innerHTML = `<div class="empty-state">${escapeHtml(d.error)}
      ${d.code === 'NO_BUILD' ? '<br /><span class="ws-hint">Build the site, then score it.</span>' : ''}
      <div style="margin-top:10px;"><button class="btn" id="wsAeoRetry">Try again</button></div></div>`;
    const b = document.getElementById('wsAeoRetry'); if (b) b.addEventListener('click', wsLoadAeo);
    return;
  }
  const s = d.summary || {};
  const weakest = (s.weakest || []).map((w) => `
    <div class="ws-aeo-dim"><span>${escapeHtml(w.dimension)}</span>
      <span class="ws-aeo-dim-loss">&minus;${escapeHtml(String(w.lostPoints))} pts <span class="ws-hint">(${escapeHtml(String(w.pctOfMax))}% of available)</span></span>
    </div>`).join('');

  const fixes = (d.fixes || []).map((f) => `
    <label class="ws-aeo-fix">
      <input type="checkbox" data-fix="${escapeHtml(f.id)}" ${wsAeo.selected.has(f.id) ? 'checked' : ''} />
      <span>
        <span class="ws-aeo-fix-issue">${escapeHtml(f.issue)}${f.review ? ' <span class="ws-aeo-review">review</span>' : ''}</span>
        <span class="ws-aeo-fix-path">${escapeHtml(f.path)}</span>
        <span class="ws-aeo-fix-why" title="${escapeHtml(f.reason)}">${escapeHtml(f.reason)}</span>
        <span class="ws-aeo-diff" title="${escapeHtml(String(f.after || ''))}"><s>${escapeHtml(String(f.before || '(empty)').slice(0, 120))}</s>
          <b>${escapeHtml(String(f.after || '').slice(0, 160))}</b></span>
      </span>
    </label>`).join('');

  const pages = (d.pages || []).slice().sort((a, b) => a.score - b.score).map((p) => `
    <div class="ws-aeo-page">
      <span class="ws-aeo-page-path">${escapeHtml(p.path)}</span>
      <span class="ws-aeo-page-score ${p.score >= 80 ? 'good' : p.score >= 60 ? 'ok' : 'bad'}">${escapeHtml(String(p.score))} ${escapeHtml(p.grade)}</span>
    </div>`).join('');

  const pct = Math.max(0, Math.min(100, Number(s.score) || 0));
  const tone = pct >= 80 ? 'good' : pct >= 60 ? 'ok' : 'bad';
  host.innerHTML = `
    <div class="ws-aeo-head">
      <div class="ws-aeo-score">
        <div class="ws-aeo-score-num">${escapeHtml(String(s.score ?? '—'))}<span class="ws-aeo-grade">${escapeHtml(s.grade || '')}</span></div>
        <div class="ws-aeo-bar"><span class="ws-aeo-fill ${tone}" style="width:${escapeHtml(String(pct))}%"></span></div>
        <div class="ws-hint">${escapeHtml(String(s.pages || 0))} pages &middot; ${escapeHtml(d.source || '')}</div>
      </div>
      <button class="btn" id="wsAeoRefresh">Re-score</button>
    </div>

    <h4 class="ws-aeo-h">Where the points are going</h4>
    <div class="ws-aeo-dims">${weakest || '<div class="ws-hint">Nothing significant is being lost.</div>'}</div>

    <h4 class="ws-aeo-h">Safe fixes${d.fixes && d.fixes.length ? ` (${d.fixes.length})` : ''}</h4>
    ${!d.fixable
      ? `<div class="ws-hint">${escapeHtml(d.fixableNote || 'Fixes cannot be written back for this site.')}</div>`
      : (d.fixes && d.fixes.length
        ? `<div class="ws-hint ws-aeo-note">These change only page titles and meta descriptions, using words already on the page.
             Nothing is invented — FAQ content and answer phrasing are left to you.</div>
           <div class="ws-aeo-fixes">${fixes}</div>
           <div class="ws-aeo-actions">
             <button class="btn" id="wsAeoAll">Select all</button>
             <button class="btn" id="wsAeoNone">Clear</button>
             <button class="btn btn-primary" id="wsAeoApply" disabled>Apply &amp; rebuild</button>
           </div>`
        : '<div class="ws-hint">No deterministic fixes available — the remaining gaps need a human.</div>')}

    <h4 class="ws-aeo-h">Pages, weakest first</h4>
    <div class="ws-aeo-pages">${pages}</div>

    <h4 class="ws-aeo-h">Page weight</h4>
    <div id="wsPageWeight"></div>

    <h4 class="ws-aeo-h">Links</h4>
    <div id="wsLinkAudit"></div>

    <h4 class="ws-aeo-h">Structured data</h4>
    <div id="wsSchemaAudit"></div>

    <h4 class="ws-aeo-h">Questions to answer</h4>
    <div id="wsQuestions"></div>`;
  wsRenderPageWeight(document.getElementById('wsPageWeight'), d.pageWeight);
  wsRenderLinkAudit(document.getElementById('wsLinkAudit'), d.linkAudit);
  wsRenderSchemaAudit(document.getElementById('wsSchemaAudit'), d.pages, d.linkAudit);
  wsRenderQuestions(document.getElementById('wsQuestions'), d.targetQuestions, d.questionCoverage, d.linkAudit, wsQuestionDrafts.get(wsAeo.siteId));

  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
  on('wsAeoRefresh', 'click', wsLoadAeo);
  on('wsAeoAll', 'click', () => { (d.fixes || []).forEach((f) => wsAeo.selected.add(f.id)); wsRenderAeo(); });
  on('wsAeoNone', 'click', () => { wsAeo.selected.clear(); wsRenderAeo(); });
  on('wsAeoApply', 'click', wsApplyAeoFixes);
  on('wsQuestionsInput', 'input', (e) => { wsQuestionDrafts.set(wsAeo.siteId, { ...wsQuestionDrafts.get(wsAeo.siteId), text: e.target.value }); });
  on('wsQuestionsSave', 'click', wsSaveQuestions);
  host.querySelectorAll('input[data-fix]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.getAttribute('data-fix');
      if (cb.checked) wsAeo.selected.add(id); else wsAeo.selected.delete(id);
      const apply = document.getElementById('wsAeoApply');
      if (apply) apply.disabled = wsAeo.selected.size === 0;
    });
  });
  const apply = document.getElementById('wsAeoApply');
  if (apply) apply.disabled = wsAeo.selected.size === 0;
}

async function wsApplyAeoFixes() {
  const ids = [...wsAeo.selected];
  if (!ids.length) return;
  if (!confirm(`Apply ${ids.length} fix${ids.length === 1 ? '' : 'es'}?\n\nThis edits page titles and meta descriptions, then rebuilds the site.`)) return;
  const btn = document.getElementById('wsAeoApply');
  if (btn) { btn.disabled = true; btn.textContent = 'Applying…'; }
  wsHint('Applying fixes and rebuilding…');
  const r = await fetchJSON(`/api/web-studio/sites/${wsState.currentId}/aeo/fix`, {
    method: 'POST', body: { ids },
  });
  if (btn) { btn.textContent = 'Apply & rebuild'; btn.disabled = false; }
  if (!r) { wsHint('Could not apply the fixes.'); return; }
  const okCount = (r.applied || []).filter((a) => a.ok).length;
  const skipped = (r.applied || []).filter((a) => !a.ok);
  if (r.error && !okCount) { wsHint(r.error); return; }
  wsHint(`Applied ${okCount} fix${okCount === 1 ? '' : 'es'}.`
    + (skipped.length ? ` ${skipped.length} skipped — ${skipped[0].reason || 'unchanged'}.` : '')
    + (r.ok === false ? ' The rebuild failed; the change is saved but not published.' : ''));
  await wsLoadAeo();
  wsRefreshPreview();
}
