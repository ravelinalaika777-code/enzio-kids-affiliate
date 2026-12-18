(() => {
  const STORAGE_KEY = 'enzio_kids_affiliate_hub_v1';
  const UNLOCK_SESSION_KEY = 'enzio_kids_unlocked_session';
  const UNLOCK_LOCAL_KEY = 'enzio_kids_unlocked_local';
  const DEFAULT_PIN_HASH = '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92'; // 123456
  let state = loadState();
  let currentAffFilter = 'creators';
  let currentLogMonth = 'all';
  let activeDrawerId = null;
  let syncTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.affiliates)) {
          parsed.settings = parsed.settings || {};
          parsed.settings.github = parsed.settings.github || { owner: '', repo: 'enzio-kids-affiliate', branch: 'main', path: 'database.json', token: '' };
          if (typeof parsed.settings.pinEnabled !== 'boolean') parsed.settings.pinEnabled = true;
          if (!parsed.settings.pinHash) parsed.settings.pinHash = DEFAULT_PIN_HASH;
          return parsed;
        }
      }
    } catch (e) {}
    return JSON.parse(JSON.stringify(window.INITIAL_DATA));
  }

  function persist(msg, skipSync = false) {
    state.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (msg) showToast(msg);
    if (!skipSync && isGitHubConfigured()) {
      setSyncStatus('busy', 'Menyiapkan sync...');
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => syncToGitHub(false), 1400);
    }
  }

  // Formatters
  const fmtRp = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');
  const fmtInt = (n) => Math.round(n || 0).toLocaleString('id-ID');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function cleanPhone(wa) {
    const digits = String(wa || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.startsWith('0') ? '62' + digits.slice(1) : digits;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // Derived metrics per affiliate
  function getAffStats(aff) {
    const logs = state.logs.filter((l) => l.username === aff.username);
    const totalGmv = logs.reduce((s, l) => s + (l.gmv || 0), 0);
    const totalPcs = logs.reduce((s, l) => s + (l.pcs || 0), 0);
    const totalOrders = logs.reduce((s, l) => s + (l.orders || 0), 0);
    const totalClicks = logs.reduce((s, l) => s + (l.clicks || 0), 0);
    const totalComm = logs.reduce((s, l) => s + (l.commission || 0), 0);
    const totalFee = logs.reduce((s, l) => s + (l.fee || 0), 0);
    const months = [...new Set(logs.map((l) => l.month))];
    const avgGmv = months.length ? totalGmv / months.length : 0;

    let tier = 'Tier D';
    if (aff.channel === 'Partner / Ad Network') {
      tier = 'Network';
    } else if (aff.avgViews > 0) {
      if (aff.avgViews >= 100000) tier = 'Tier S';
      else if (aff.avgViews >= 20000) tier = 'Tier A';
      else if (aff.avgViews >= 3000) tier = 'Tier B';
      else if (aff.avgViews >= 500) tier = 'Tier C';
    } else {
      if (avgGmv >= 5000000) tier = 'Tier S';
      else if (avgGmv >= 2000000) tier = 'Tier A';
      else if (avgGmv >= 800000) tier = 'Tier B';
      else if (avgGmv >= 300000) tier = 'Tier C';
    }

    const isIndirect = tier !== 'Network' && totalGmv > 0 && totalClicks <= 1;
    let group = 'Grup Umum';
    if (tier === 'Network') group = 'Skip (Platform)';
    else if (isIndirect) group = 'Pantau (Indirect)';
    else if (tier === 'Tier S') group = 'Japri 1-on-1';
    else if (tier === 'Tier A' || tier === 'Tier B' || months.length >= 3) group = 'Grup VIP';

    return { logs, totalGmv, totalPcs, totalOrders, totalClicks, totalComm, totalFee, months, avgGmv, tier, isIndirect, group };
  }

  function tierBadge(tier) {
    const map = { 'Tier S': 'tier-s', 'Tier A': 'tier-a', 'Tier B': 'tier-b', 'Tier C': 'tier-c', 'Tier D': 'tier-d', Network: 'tier-net' };
    return `<span class="badge ${map[tier] || 'tier-d'}">${esc(tier)}</span>`;
  }

  function enrichedAffiliates() {
    return state.affiliates
      .map((a) => ({ ...a, stats: getAffStats(a) }))
      .sort((a, b) => {
        const an = a.stats.tier === 'Network' ? 1 : 0;
        const bn = b.stats.tier === 'Network' ? 1 : 0;
        if (an !== bn) return an - bn;
        return b.stats.totalGmv - a.stats.totalGmv;
      });
  }

  // Navigation
  window.switchView = function (view) {
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    document.querySelectorAll('.nav-item, .mnav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'overview') renderOverview();
    if (view === 'affiliates') renderAffiliates();
    if (view === 'rekap') renderRekap();
    if (view === 'chat') renderChat();
    if (view === 'settings') renderSettings();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  function syncShell() {
    document.getElementById('sidebarStoreName').textContent = state.settings.storeName || 'Enzio Kids';
    document.title = (state.settings.storeName || 'Enzio Kids') + ' — Affiliate Hub';
    document.getElementById('linkSheet').href = state.settings.sheetUrl || '#';
    document.getElementById('linkDrive').href = state.settings.driveRoot || '#';
    const creatorCount = state.affiliates.filter((a) => a.channel !== 'Partner / Ad Network').length;
    document.getElementById('navAffCount').textContent = creatorCount;
  }

  // VIEW 1: OVERVIEW
  function renderOverview() {
    syncShell();
    const list = enrichedAffiliates();
    const creators = list.filter((a) => a.stats.tier !== 'Network');
    const netSet = new Set(list.filter((a) => a.stats.tier === 'Network').map((a) => a.username));

    const totalGmv = state.logs.reduce((s, l) => s + l.gmv, 0);
    const totalPcs = state.logs.reduce((s, l) => s + l.pcs, 0);
    const totalOrders = state.logs.reduce((s, l) => s + l.orders, 0);
    const totalComm = state.logs.reduce((s, l) => s + l.commission + (l.fee || 0), 0);
    const roas = totalComm ? (totalGmv / totalComm).toFixed(1) : '0.0';
    const vipCount = creators.filter((c) => ['Tier S', 'Tier A', 'Tier B'].includes(c.stats.tier)).length;
    const hattrickCount = creators.filter((c) => c.stats.months.length >= 3).length;

    document.getElementById('overviewKpis').innerHTML = `
      <div class="kpi">
        <div class="kpi-label">Total GMV Affiliate</div>
        <div class="kpi-val">${fmtRp(totalGmv)}</div>
        <div class="kpi-sub">${fmtInt(totalOrders)} pesanan masuk</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Produk Terjual</div>
        <div class="kpi-val">${fmtInt(totalPcs)} pcs</div>
        <div class="kpi-sub">dari ${state.logs.length} catatan AMS</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Estimasi Komisi</div>
        <div class="kpi-val">${fmtRp(totalComm)}</div>
        <div class="kpi-sub">ROAS rata-rata <strong>${roas}x</strong></div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Kreator Prioritas</div>
        <div class="kpi-val">${vipCount} VIP</div>
        <div class="kpi-sub">${hattrickCount} hattrick 3 bulan &middot; ${creators.length} total</div>
      </div>
    `;

    // Monthly bar chart
    const months = ['10 - Okt', '11 - Nov', '12 - Des'];
    const labels = { '10 - Okt': 'Oktober 2026', '11 - Nov': 'November 2026', '12 - Des': 'Desember 2026 (s.d. 18 Des)' };
    const mData = months.map((m) => {
      const ml = state.logs.filter((l) => l.month === m);
      const cr = ml.filter((l) => !netSet.has(l.username)).reduce((s, l) => s + l.gmv, 0);
      const nw = ml.filter((l) => netSet.has(l.username)).reduce((s, l) => s + l.gmv, 0);
      return { m, label: labels[m], cr, nw, total: cr + nw };
    });
    const maxTotal = Math.max(...mData.map((d) => d.total), 1);

    document.getElementById('monthlyChart').innerHTML = mData
      .map((d) => {
        const crW = (d.cr / maxTotal) * 100;
        const nwW = (d.nw / maxTotal) * 100;
        return `
          <div class="bar-row">
            <div class="bar-meta">
              <span>${d.label}</span>
              <strong>${fmtRp(d.total)}</strong>
            </div>
            <div class="bar-track">
              <div class="bar-seg-creator" style="width:${crW}%"></div>
              <div class="bar-seg-network" style="width:${nwW}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    // Priority alerts
    const ayana = creators.find((c) => c.username === 'ayanahijab89');
    const sardi = creators.find((c) => c.username === 'sardi639');
    const puteri = creators.find((c) => c.username === 'puterifathoni');
    const alerts = [];
    if (sardi) {
      alerts.push({
        cls: 'accent',
        title: `Lock ${sardi.name} (@${sardi.username}) — #1 Q4`,
        desc: `Total ${fmtRp(sardi.stats.totalGmv)} (Nov+Des). Ajak Kerja Sama 10–15% & kirim sample.`,
        id: sardi.id,
        action: 'Buka'
      });
    }
    if (ayana) {
      alerts.push({
        cls: 'warn',
        title: `Cek stok untuk @${ayana.username}`,
        desc: `Klik Des masih 6.008 tapi penjualan turun ke Rp 614.700. Cek stok BROWNIES SET.`,
        id: ayana.id,
        action: 'Detail'
      });
    }
    if (puteri) {
      alerts.push({
        cls: '',
        title: `Rising star: ${puteri.name} (@${puteri.username})`,
        desc: `Naik terus 3 bulan (602rb → 741rb → 910rb). Cocok masuk Grup VIP & sample.`,
        id: puteri.id,
        action: 'Chat'
      });
    }
    document.getElementById('priorityAlerts').innerHTML = alerts
      .map(
        (a) => `
      <div class="alert-item ${a.cls}">
        <div>
          <div class="alert-title">${esc(a.title)}</div>
          <div class="alert-desc">${esc(a.desc)}</div>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="openDrawer('${a.id}')">${a.action}</button>
      </div>
    `
      )
      .join('');

    // Top 6 creators
    document.getElementById('topCreatorsBody').innerHTML = creators
      .slice(0, 6)
      .map(
        (c) => `
      <tr>
        <td>
          <div class="creator-cell">
            <span class="creator-name">${esc(c.name)}</span>
            <span class="creator-user">@${esc(c.username)}</span>
          </div>
        </td>
        <td>${tierBadge(c.stats.tier)}</td>
        <td>${c.stats.months.length >= 3 ? '<span class="badge badge-ok">Hattrick 3 bln</span>' : `<span class="badge badge-soft">${c.stats.months.length} bln aktif</span>`}</td>
        <td class="num">${fmtInt(c.stats.totalPcs)} pcs</td>
        <td class="num"><strong>${fmtRp(c.stats.totalGmv)}</strong></td>
        <td><button class="link-btn" onclick="openDrawer('${c.id}')">Detail</button></td>
      </tr>
    `
      )
      .join('');
  }

  // VIEW 2: AFFILIATES
  function renderAffiliates() {
    const q = (document.getElementById('affSearch').value || '').trim().toLowerCase();
    const list = enrichedAffiliates().filter((a) => {
      if (q && !(a.name.toLowerCase().includes(q) || a.username.toLowerCase().includes(q) || a.niche.toLowerCase().includes(q))) return false;
      if (currentAffFilter === 'creators') return a.stats.tier !== 'Network';
      if (currentAffFilter === 'vip') return ['Tier S', 'Tier A', 'Tier B'].includes(a.stats.tier) && !a.stats.isIndirect;
      if (currentAffFilter === 'hattrick') return a.stats.tier !== 'Network' && a.stats.months.length >= 3;
      if (currentAffFilter === 'indirect') return a.stats.isIndirect;
      if (currentAffFilter === 'network') return a.stats.tier === 'Network';
      return true;
    });

    const body = document.getElementById('affTableBody');
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="7" class="empty-state">Tidak ada affiliate yang cocok dengan filter ini.</td></tr>';
      return;
    }

    body.innerHTML = list
      .map(
        (a) => `
      <tr onclick="openDrawer('${a.id}')">
        <td>
          <div class="creator-cell">
            <span class="creator-name">${esc(a.name)}</span>
            <span class="creator-user">@${esc(a.username)} &middot; ${a.stats.months.length} bln</span>
          </div>
        </td>
        <td>${tierBadge(a.stats.tier)}</td>
        <td>${a.stats.isIndirect ? '<span class="badge badge-warn">Indirect (0–1 klik)</span>' : `<span class="badge badge-soft">${esc(a.stats.group)}</span>`}</td>
        <td>${esc(a.niche)}</td>
        <td class="num"><strong>${fmtRp(a.stats.totalGmv)}</strong></td>
        <td class="num">${(a.videos || []).length || '<span class="muted">-</span>'}</td>
        <td>${a.wa ? '<span class="badge badge-ok">Ada WA</span>' : '<span class="muted">Belum diisi</span>'}</td>
      </tr>
    `
      )
      .join('');
  }

  // DRAWER
  window.openDrawer = function (id) {
    const aff = state.affiliates.find((a) => a.id === id);
    if (!aff) return;
    activeDrawerId = id;
    const st = getAffStats(aff);

    document.getElementById('drName').textContent = aff.name;
    document.getElementById('drUsername').textContent = '@' + aff.username + ' · ' + aff.channel;
    document.getElementById('drTierBadge').innerHTML = tierBadge(st.tier);

    const videosHtml = (aff.videos || []).length
      ? aff.videos
          .map(
            (v) => `
        <div class="video-item">
          <div>
            <div class="creator-name">${esc(v.title || 'Video Shopee')}</div>
            <div class="caption">${v.views ? fmtInt(v.views) + ' views' : ''}${v.sold ? ' · ' + fmtInt(v.sold) + ' pcs' : ''}${v.posted ? ' · ' + esc(v.posted) : ''}</div>
          </div>
          <div class="btn-row">
            ${v.url ? `<a href="${esc(v.url)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Tonton</a>` : ''}
            <button class="icon-btn" onclick="deleteVideo('${aff.id}','${v.id}')" title="Hapus">&times;</button>
          </div>
        </div>
      `
          )
          .join('')
      : '<p class="caption">Belum ada link video yang dicatat.</p>';

    const historyHtml = st.logs.length
      ? st.logs
          .map(
            (l) => `
        <tr>
          <td>${esc(l.month)}</td>
          <td class="num">${fmtInt(l.pcs)}</td>
          <td class="num">${fmtInt(l.clicks)}</td>
          <td class="num">${fmtRp(l.gmv)}</td>
          <td class="num">${fmtRp(l.commission)}</td>
        </tr>
      `
          )
          .join('')
      : '<tr><td colspan="5" class="caption">Belum ada riwayat penjualan.</td></tr>';

    document.getElementById('drawerBody').innerHTML = `
      <div class="stat-strip">
        <div><div class="s-lbl">Total GMV</div><div class="s-val">${fmtRp(st.totalGmv)}</div></div>
        <div><div class="s-lbl">Terjual</div><div class="s-val">${fmtInt(st.totalPcs)} pcs</div></div>
        <div><div class="s-lbl">Total Klik</div><div class="s-val">${fmtInt(st.totalClicks)}</div></div>
      </div>

      <div class="btn-row">
        <a href="${esc(aff.profileUrl || 'https://shopee.co.id/' + aff.username)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Buka Profil Shopee &nearr;</a>
        ${st.tier !== 'Network' ? `<button class="btn btn-primary btn-sm" onclick="jumpToChat('${aff.username}')">Buat Chat &rarr;</button>` : ''}
      </div>

      <div class="form-card">
        <h3>Data yang Bisa Anda Lengkapi</h3>
        <div class="field-row">
          <div class="field">
            <label>No. WhatsApp</label>
            <input type="text" id="edWa" value="${esc(aff.wa)}" placeholder="0812... atau 62812..." />
          </div>
          <div class="field">
            <label>Status Pipeline</label>
            <select id="edStatus">
              ${['1. Riset / Lead', '2. Dihubungi', '3. Negosiasi', '4. Deal / Kirim Sample', '5. Menunggu Konten', '6. Konten Tayang', '7. Aktif / Repeat', '8. Ditolak / Ghosting', '9. Blacklist']
                .map((s) => `<option ${aff.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Followers</label>
            <input type="number" id="edFollowers" value="${aff.followers || ''}" placeholder="Contoh: 15000" />
          </div>
          <div class="field">
            <label>Avg Views (10 video)</label>
            <input type="number" id="edViews" value="${aff.avgViews || ''}" placeholder="Kosong = ikut GMV" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Tipe Deal</label>
            <select id="edDeal">
              ${['Belum Deal', 'Commission-Only', 'Barter Sample', 'Reimburse', 'Hybrid', 'Ratecard', 'Retainer']
                .map((d) => `<option ${aff.deal === d ? 'selected' : ''}>${d}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>Kanal Utama</label>
            <select id="edChannel">
              ${['Shopee Video', 'Shopee Video & Live', 'Shopee Live', 'Sosmed -> Shopee', 'Grup Diskon', 'Partner / Ad Network']
                .map((ch) => `<option ${aff.channel === ch ? 'selected' : ''}>${ch}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label>Link Folder GDrive Kreator</label>
          <input type="url" id="edDrive" value="${esc(aff.driveUrl)}" placeholder="https://drive.google.com/drive/folders/..." />
        </div>
        <div class="field">
          <label>Catatan</label>
          <textarea id="edNote" rows="3">${esc(aff.note)}</textarea>
        </div>
        <button class="btn btn-primary" onclick="saveDrawer('${aff.id}')">Simpan Perubahan</button>
      </div>

      <hr class="divider" />

      <div class="form-card">
        <h3>Link Video &amp; Konten</h3>
        <div class="video-list">${videosHtml}</div>
        <div class="field-row">
          <div class="field"><input type="text" id="newVidTitle" placeholder="Judul / nama produk" /></div>
          <div class="field"><input type="url" id="newVidUrl" placeholder="Link video Shopee / TikTok" /></div>
        </div>
        <div class="field-row">
          <div class="field"><input type="number" id="newVidViews" placeholder="Views (opsional)" /></div>
          <div class="field"><button class="btn btn-secondary btn-full" onclick="addVideo('${aff.id}')">+ Tambah Video</button></div>
        </div>
      </div>

      <hr class="divider" />

      <div>
        <h3>Riwayat Performa Bulanan</h3>
        <table class="table">
          <thead><tr><th>Bulan</th><th class="num">Pcs</th><th class="num">Klik</th><th class="num">GMV</th><th class="num">Komisi</th></tr></thead>
          <tbody>${historyHtml}</tbody>
        </table>
      </div>
    `;

    document.getElementById('drawerOverlay').classList.add('open');
    document.getElementById('affDrawer').classList.add('open');
  };

  window.closeDrawer = function () {
    document.getElementById('drawerOverlay').classList.remove('open');
    document.getElementById('affDrawer').classList.remove('open');
    activeDrawerId = null;
  };

  window.saveDrawer = function (id) {
    const aff = state.affiliates.find((a) => a.id === id);
    if (!aff) return;
    aff.wa = document.getElementById('edWa').value.trim();
    aff.status = document.getElementById('edStatus').value;
    aff.followers = Number(document.getElementById('edFollowers').value) || 0;
    aff.avgViews = Number(document.getElementById('edViews').value) || 0;
    aff.deal = document.getElementById('edDeal').value;
    aff.channel = document.getElementById('edChannel').value;
    aff.driveUrl = document.getElementById('edDrive').value.trim();
    aff.note = document.getElementById('edNote').value.trim();
    persist('Data affiliate tersimpan');
    openDrawer(id);
    renderAffiliates();
    renderOverview();
  };

  window.addVideo = function (id) {
    const aff = state.affiliates.find((a) => a.id === id);
    if (!aff) return;
    const title = document.getElementById('newVidTitle').value.trim();
    const url = document.getElementById('newVidUrl').value.trim();
    const views = Number(document.getElementById('newVidViews').value) || 0;
    if (!title && !url) return showToast('Isi judul atau link video dulu');
    aff.videos = aff.videos || [];
    aff.videos.unshift({ id: 'vid-' + Date.now(), title: title || 'Video Konten', url, views, posted: new Date().toISOString().slice(0, 10) });
    persist('Video ditambahkan');
    openDrawer(id);
    renderAffiliates();
  };

  window.deleteVideo = function (affId, vidId) {
    const aff = state.affiliates.find((a) => a.id === affId);
    if (!aff) return;
    aff.videos = (aff.videos || []).filter((v) => v.id !== vidId);
    persist('Video dihapus');
    openDrawer(affId);
    renderAffiliates();
  };

  window.jumpToChat = function (username) {
    closeDrawer();
    switchView('chat');
    document.getElementById('chatAffSelect').value = username;
    updateChatPreview();
  };

  // VIEW 3: REKAP
  function renderRekap() {
    const monthOrder = ['10 - Okt', '11 - Nov', '12 - Des', '01 - Jan', '02 - Feb', '03 - Mar'];
    const present = [...new Set(state.logs.map((l) => l.month))].sort((a, b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
    let tRows = 0, tPcs = 0, tOrd = 0, tGmv = 0, tKom = 0;

    const rowsHtml = present
      .map((m) => {
        const ml = state.logs.filter((l) => l.month === m);
        const pcs = ml.reduce((s, l) => s + l.pcs, 0);
        const ord = ml.reduce((s, l) => s + l.orders, 0);
        const gmv = ml.reduce((s, l) => s + l.gmv, 0);
        const kom = ml.reduce((s, l) => s + l.commission + (l.fee || 0), 0);
        tRows += ml.length; tPcs += pcs; tOrd += ord; tGmv += gmv; tKom += kom;
        return `
        <tr>
          <td><strong>${esc(m)}</strong>${m === '12 - Des' ? ' <span class="caption">(s.d. 18 Des)</span>' : ''}</td>
          <td class="num">${ml.length}</td>
          <td class="num">${fmtInt(pcs)}</td>
          <td class="num">${fmtInt(ord)}</td>
          <td class="num">${fmtRp(gmv)}</td>
          <td class="num">${fmtRp(kom)}</td>
          <td class="num">${kom ? (gmv / kom).toFixed(1) + 'x' : '-'}</td>
        </tr>
      `;
      })
      .join('');

    document.getElementById('monthlySummaryBody').innerHTML =
      rowsHtml +
      `<tr class="total-row">
        <td>TOTAL</td>
        <td class="num">${tRows}</td>
        <td class="num">${fmtInt(tPcs)}</td>
        <td class="num">${fmtInt(tOrd)}</td>
        <td class="num">${fmtRp(tGmv)}</td>
        <td class="num">${fmtRp(tKom)}</td>
        <td class="num">${tKom ? (tGmv / tKom).toFixed(1) + 'x' : '-'}</td>
      </tr>`;

    // Per affiliate
    document.getElementById('perAffSummaryBody').innerHTML = enrichedAffiliates()
      .map((a) => {
        const spend = a.stats.totalComm + a.stats.totalFee;
        return `
        <tr style="cursor:pointer" onclick="openDrawer('${a.id}')">
          <td><strong>${esc(a.name)}</strong> <span class="caption">@${esc(a.username)}</span></td>
          <td>${tierBadge(a.stats.tier)}</td>
          <td class="num">${a.stats.months.length} bln</td>
          <td class="num">${fmtInt(a.stats.totalPcs)}</td>
          <td class="num">${fmtRp(a.stats.totalGmv)}</td>
          <td class="num">${fmtRp(a.stats.totalComm)}</td>
          <td class="num">${spend ? (a.stats.totalGmv / spend).toFixed(1) + 'x' : '-'}</td>
        </tr>
      `;
      })
      .join('');

    // Log table
    const tierMap = {};
    enrichedAffiliates().forEach((a) => (tierMap[a.username] = a.stats.tier));
    const filteredLogs = state.logs.filter((l) => currentLogMonth === 'all' || l.month === currentLogMonth);
    document.getElementById('logCountLabel').textContent = `${filteredLogs.length} baris ditampilkan`;
    document.getElementById('logTableBody').innerHTML = filteredLogs
      .map((l) => {
        const pct = l.gmv ? ((l.commission / l.gmv) * 100).toFixed(1) + '%' : '0%';
        return `
        <tr>
          <td>${esc(l.month)}</td>
          <td>${esc(l.username)}</td>
          <td>${tierBadge(tierMap[l.username] || 'Tier D')}</td>
          <td class="num">${fmtInt(l.pcs)}</td>
          <td class="num">${fmtInt(l.clicks)}</td>
          <td class="num">${fmtRp(l.gmv)}</td>
          <td class="num">${fmtRp(l.commission)}</td>
          <td class="num">${pct}</td>
          <td><button class="icon-btn" onclick="deleteLog('${l.id}')" title="Hapus">&times;</button></td>
        </tr>
      `;
      })
      .join('');

    // Samples
    const sb = document.getElementById('sampleTableBody');
    if (!state.samples.length) {
      sb.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada pengiriman sample tercatat. Klik <strong>+ Catat Sample</strong> saat mengirim produk ke affiliate.</td></tr>';
    } else {
      sb.innerHTML = state.samples
        .map(
          (s) => `
        <tr>
          <td><strong>@${esc(s.username)}</strong></td>
          <td>${esc(s.product)}</td>
          <td class="num">${fmtRp(s.cost)}</td>
          <td>${esc(s.date)}</td>
          <td>${esc(s.resi || '-')}</td>
          <td>
            <select onchange="updateSampleStatus('${s.id}', this.value)" style="padding:4px 8px;font-size:12px;">
              ${['Menunggu', 'Tayang', 'Ghosting'].map((st) => `<option ${s.status === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
          </td>
          <td><button class="icon-btn" onclick="deleteSample('${s.id}')" title="Hapus">&times;</button></td>
        </tr>
      `
        )
        .join('');
    }
  }

  window.deleteLog = function (id) {
    if (!confirm('Hapus baris log penjualan ini?')) return;
    state.logs = state.logs.filter((l) => l.id !== id);
    persist('Baris log dihapus');
    renderRekap();
    renderOverview();
  };

  window.updateSampleStatus = function (id, status) {
    const s = state.samples.find((x) => x.id === id);
    if (s) {
      s.status = status;
      persist('Status sample diperbarui');
    }
  };

  window.deleteSample = function (id) {
    state.samples = state.samples.filter((x) => x.id !== id);
    persist('Catatan sample dihapus');
    renderRekap();
  };

  // VIEW 4: CHAT & GRUP WA
  function renderChat() {
    const creators = enrichedAffiliates().filter((a) => a.stats.tier !== 'Network');
    const affSel = document.getElementById('chatAffSelect');
    const prevVal = affSel.value;
    affSel.innerHTML = creators
      .map((c) => `<option value="${esc(c.username)}">${esc(c.name)} (@${esc(c.username)}) — ${c.stats.tier}</option>`)
      .join('');
    if (prevVal && creators.some((c) => c.username === prevVal)) affSel.value = prevVal;

    const tplSel = document.getElementById('chatTplSelect');
    const prevTpl = tplSel.value;
    tplSel.innerHTML = state.templates.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    if (prevTpl) tplSel.value = prevTpl;

    updateChatPreview();

    // Groups
    const gwOk = Boolean(state.settings.waGateway && state.settings.waGateway.token);
    const badge = document.getElementById('gatewayStatusBadge');
    badge.textContent = gwOk ? 'Gateway Terhubung (' + state.settings.waGateway.provider + ')' : 'Mode Manual (Gratis & Aman)';

    const defs = [
      { key: 'vip', title: 'Grup VIP (Tier S/A/B & Hattrick)', members: creators.filter((c) => ['Japri 1-on-1', 'Grup VIP'].includes(c.stats.group)) },
      { key: 'umum', title: 'Grup Komunitas Umum', members: creators.filter((c) => c.stats.group === 'Grup Umum') },
      { key: 'live', title: 'Grup Khusus Shopee Live', members: creators.filter((c) => c.channel.includes('Live') && !c.stats.isIndirect) }
    ];

    document.getElementById('groupCards').innerHTML = defs
      .map((g) => {
        const cfg = (state.settings.groups && state.settings.groups[g.key]) || {};
        return `
        <div class="group-card">
          <div>
            <h3>${g.title}</h3>
            <span class="caption">${g.members.length} kreator disarankan &middot; ${cfg.inviteUrl ? 'Link aktif' : 'Link belum diisi'}</span>
          </div>
          <div class="group-members">
            ${g.members.map((m) => `<span class="member-chip" onclick="openDrawer('${m.id}')">@${esc(m.username)}</span>`).join('')}
          </div>
          <div class="btn-row">
            ${cfg.inviteUrl ? `<a href="${esc(cfg.inviteUrl)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Buka Grup &nearr;</a>` : `<button class="btn btn-secondary btn-sm" onclick="switchView('settings')">Isi Link Grup</button>`}
          </div>
        </div>
      `;
      })
      .join('');
  }

  function updateChatPreview() {
    const u = document.getElementById('chatAffSelect').value;
    const tid = document.getElementById('chatTplSelect').value;
    const prod = document.getElementById('chatProduct').value || 'produk kami';
    const comm = document.getElementById('chatCommission').value || '12%';
    const gKey = document.getElementById('chatGroupLink').value;
    const aff = enrichedAffiliates().find((a) => a.username === u);
    const tpl = state.templates.find((t) => t.id === tid);
    if (!aff || !tpl) return;

    const grpUrl = (state.settings.groups && state.settings.groups[gKey] && state.settings.groups[gKey].inviteUrl) || '[Isi link grup di Pengaturan]';
    const text = tpl.body
      .replaceAll('[NAMA]', aff.name)
      .replaceAll('[TOKO]', state.settings.storeName || 'Enzio Kids')
      .replaceAll('[ADMIN]', state.settings.adminName || 'Admin')
      .replaceAll('[PRODUK]', prod)
      .replaceAll('[KOMISI]', comm)
      .replaceAll('[ASET]', state.settings.driveAset || '')
      .replaceAll('[LINK_GRUP]', grpUrl);

    document.getElementById('chatPreview').value = text;
    document.getElementById('chatAffInfo').innerHTML =
      `<strong>${aff.stats.tier}</strong> &middot; GMV Q4: <strong>${fmtRp(aff.stats.totalGmv)}</strong> (${aff.stats.months.length} bln aktif)<br/>` +
      `WA: ${aff.wa ? esc(aff.wa) : '<span class="muted">Belum diisi — bisa chat lewat Shopee AMS</span>'}`;

    const hasWa = Boolean(cleanPhone(aff.wa));
    document.getElementById('btnOpenWa').textContent = hasWa ? 'Buka WhatsApp →' : 'Buka Profil Shopee →';
    document.getElementById('chatWaHint').textContent = hasWa
      ? 'Pesan akan langsung terisi otomatis saat WhatsApp terbuka.'
      : 'No. WA belum diisi. Klik Salin Pesan lalu tempel di menu Chat Shopee AMS.';
  }

  window.copyChatMessage = function () {
    navigator.clipboard.writeText(document.getElementById('chatPreview').value);
    showToast('Pesan disalin');
  };

  window.openWaDirect = function () {
    const u = document.getElementById('chatAffSelect').value;
    const aff = state.affiliates.find((a) => a.username === u);
    const phone = aff ? cleanPhone(aff.wa) : '';
    const msg = document.getElementById('chatPreview').value;
    if (phone) {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    } else {
      navigator.clipboard.writeText(msg);
      showToast('Pesan disalin — silakan tempel di Chat Shopee AMS');
      window.open('https://seller.shopee.co.id/portal/marketing/affiliate', '_blank', 'noopener');
    }
  };

  window.insertAssetLink = function () {
    const box = document.getElementById('bcMessage');
    box.value += (box.value ? '\n\n' : '') + 'Folder foto/video mentah: ' + (state.settings.driveAset || '');
  };

  window.copyAndOpenGroup = function () {
    const msg = document.getElementById('bcMessage').value.trim();
    if (!msg) return showToast('Tulis pesan broadcast dulu');
    navigator.clipboard.writeText(msg);
    const key = document.getElementById('bcTargetGroup').value;
    const url = state.settings.groups && state.settings.groups[key] && state.settings.groups[key].inviteUrl;
    if (url) {
      showToast('Pesan disalin — membuka grup WA');
      window.open(url, '_blank', 'noopener');
    } else {
      showToast('Pesan disalin! Link grup belum diisi di Pengaturan.');
    }
  };

  window.sendBroadcastAuto = async function () {
    const msg = document.getElementById('bcMessage').value.trim();
    if (!msg) return showToast('Tulis pesan broadcast dulu');
    const gw = state.settings.waGateway || {};
    if (!gw.token) return showToast('Isi API Token WA Gateway dulu di Pengaturan');
    const key = document.getElementById('bcTargetGroup').value;
    const gid = state.settings.groups && state.settings.groups[key] && state.settings.groups[key].groupId;
    if (!gid) return showToast('Isi Group ID (@g.us) grup ini dulu di Pengaturan');

    try {
      const fd = new FormData();
      fd.append('target', gid);
      fd.append('message', msg);
      const res = await fetch(gw.endpoint || 'https://api.fonnte.com/send', {
        method: 'POST',
        headers: { Authorization: gw.token },
        body: fd
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      showToast('Broadcast terkirim ke grup WA!');
    } catch (err) {
      showToast('Gagal kirim otomatis (' + err.message + '). Cek token/Group ID atau pakai Salin & Buka Grup.');
    }
  };

  // VIEW 5: SETTINGS
  function renderSettings() {
    const s = state.settings;
    document.getElementById('setStoreName').value = s.storeName || '';
    document.getElementById('setAdminName').value = s.adminName || '';
    document.getElementById('setStoreUrl').value = s.storeUrl || '';
    document.getElementById('setDriveAset').value = s.driveAset || '';
    document.getElementById('setSheetUrl').value = s.sheetUrl || '';
    document.getElementById('grpVipUrl').value = s.groups?.vip?.inviteUrl || '';
    document.getElementById('grpVipId').value = s.groups?.vip?.groupId || '';
    document.getElementById('grpUmumUrl').value = s.groups?.umum?.inviteUrl || '';
    document.getElementById('grpUmumId').value = s.groups?.umum?.groupId || '';
    document.getElementById('grpLiveUrl').value = s.groups?.live?.inviteUrl || '';
    document.getElementById('grpLiveId').value = s.groups?.live?.groupId || '';
    document.getElementById('gwProvider').value = s.waGateway?.provider || 'fonnte';
    document.getElementById('gwEndpoint').value = s.waGateway?.endpoint || 'https://api.fonnte.com/send';
    document.getElementById('gwToken').value = s.waGateway?.token || '';
    autoDetectGitHub();
    document.getElementById('ghOwner').value = s.github?.owner || '';
    document.getElementById('ghRepo').value = s.github?.repo || 'enzio-kids-affiliate';
    document.getElementById('ghBranch').value = s.github?.branch || 'main';
    document.getElementById('ghToken').value = s.github?.token || '';
    const ghBadge = document.getElementById('ghSyncBadge');
    if (ghBadge) ghBadge.textContent = isGitHubConfigured() ? `Terhubung: ${s.github.owner}/${s.github.repo}` : 'Belum terhubung (hanya lokal)';
    const pinCb = document.getElementById('setPinEnabled');
    if (pinCb) pinCb.checked = s.pinEnabled !== false;
    const p1 = document.getElementById('setPinNew'); if (p1) p1.value = '';
    const p2 = document.getElementById('setPinConfirm'); if (p2) p2.value = '';
  }

  window.saveSettings = function () {
    const s = state.settings;
    s.storeName = document.getElementById('setStoreName').value.trim() || 'Enzio Kids';
    s.adminName = document.getElementById('setAdminName').value.trim() || 'Admin';
    s.storeUrl = document.getElementById('setStoreUrl').value.trim();
    s.driveAset = document.getElementById('setDriveAset').value.trim();
    s.sheetUrl = document.getElementById('setSheetUrl').value.trim();
    s.groups = {
      vip: { name: 'Grup VIP', inviteUrl: document.getElementById('grpVipUrl').value.trim(), groupId: document.getElementById('grpVipId').value.trim() },
      umum: { name: 'Grup Umum', inviteUrl: document.getElementById('grpUmumUrl').value.trim(), groupId: document.getElementById('grpUmumId').value.trim() },
      live: { name: 'Grup Live', inviteUrl: document.getElementById('grpLiveUrl').value.trim(), groupId: document.getElementById('grpLiveId').value.trim() }
    };
    s.waGateway = {
      provider: document.getElementById('gwProvider').value,
      endpoint: document.getElementById('gwEndpoint').value.trim(),
      token: document.getElementById('gwToken').value.trim()
    };
    persist('Pengaturan tersimpan');
    syncShell();
  };

  window.exportBackup = function () {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `enzio-kids-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('Backup berhasil diunduh');
  };

  window.importBackup = function (ev) {
    const file = ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed.affiliates)) throw new Error('Format tidak valid');
        state = parsed;
        persist('Data berhasil dipulihkan');
        switchView('overview');
      } catch (e) {
        showToast('File backup tidak valid');
      }
    };
    reader.readAsText(file);
  };

  window.resetData = function () {
    if (!confirm('Kembalikan semua data ke data awal Q4 2026? Perubahan manual di browser ini akan terhapus.')) return;
    state = JSON.parse(JSON.stringify(window.INITIAL_DATA));
    persist('Data dikembalikan ke awal Q4 2026');
    switchView('overview');
  };

  // MODALS
  function openModal(title, html) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modalOverlay').classList.add('open');
    document.getElementById('appModal').classList.add('open');
  }

  window.closeModal = function () {
    document.getElementById('modalOverlay').classList.remove('open');
    document.getElementById('appModal').classList.remove('open');
  };

  window.openAddAffiliateModal = function () {
    openModal(
      'Tambah Affiliate Baru',
      `
      <div class="field-row">
        <div class="field"><label>Username Shopee *</label><input id="mAffUser" placeholder="tanpa @" /></div>
        <div class="field"><label>Nama Panggilan</label><input id="mAffName" placeholder="Contoh: Bunda Rina" /></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Kanal Utama</label>
          <select id="mAffChan"><option>Shopee Video</option><option>Shopee Video &amp; Live</option><option>Shopee Live</option><option>Sosmed -&gt; Shopee</option><option>Grup Diskon</option><option>Partner / Ad Network</option></select>
        </div>
        <div class="field"><label>Niche</label>
          <select id="mAffNiche"><option>Fashion Anak</option><option>Ibu &amp; Bayi</option><option>Parenting &amp; Mom</option><option>Fashion Muslim</option><option>Fashion Wanita (Mom)</option><option>Home &amp; Living</option><option>Lainnya</option></select>
        </div>
      </div>
      <div class="field-row">
        <div class="field"><label>No. WhatsApp</label><input id="mAffWa" placeholder="0812..." /></div>
        <div class="field"><label>Avg Views (opsional)</label><input id="mAffViews" type="number" placeholder="0" /></div>
      </div>
      <div class="field"><label>Catatan</label><textarea id="mAffNote" rows="2"></textarea></div>
      <button class="btn btn-primary" onclick="submitAddAffiliate()">Simpan Affiliate</button>
    `
    );
  };

  window.submitAddAffiliate = function () {
    const u = document.getElementById('mAffUser').value.trim().replace(/^@/, '');
    if (!u) return showToast('Username Shopee wajib diisi');
    if (state.affiliates.some((a) => a.username.toLowerCase() === u.toLowerCase())) return showToast('Username sudah ada di database');
    state.affiliates.unshift({
      id: 'AFF-' + Date.now(),
      username: u,
      name: document.getElementById('mAffName').value.trim() || u,
      profileUrl: 'https://shopee.co.id/' + u,
      channel: document.getElementById('mAffChan').value,
      niche: document.getElementById('mAffNiche').value,
      wa: document.getElementById('mAffWa').value.trim(),
      followers: 0,
      avgViews: Number(document.getElementById('mAffViews').value) || 0,
      status: '1. Riset / Lead',
      deal: 'Belum Deal',
      commissionPct: 0,
      ratecard: 0,
      driveUrl: '',
      note: document.getElementById('mAffNote').value.trim(),
      videos: []
    });
    persist('Affiliate ditambahkan');
    closeModal();
    syncShell();
    renderAffiliates();
    renderOverview();
  };

  window.openAddLogModal = function () {
    const opts = state.affiliates.map((a) => `<option value="${esc(a.username)}">${esc(a.name)} (@${esc(a.username)})</option>`).join('');
    openModal(
      'Input Penjualan (Shopee AMS)',
      `
      <div class="field-row">
        <div class="field"><label>Bulan</label>
          <select id="mLogMonth"><option>01 - Jan</option><option>02 - Feb</option><option>03 - Mar</option><option>04 - Apr</option><option>05 - Mei</option><option>06 - Jun</option><option>07 - Jul</option><option>08 - Agu</option><option>09 - Sep</option><option>10 - Okt</option><option>11 - Nov</option><option selected>12 - Des</option></select>
        </div>
        <div class="field"><label>Affiliate</label><select id="mLogUser">${opts}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Produk Terjual (pcs)</label><input id="mLogPcs" type="number" value="0" /></div>
        <div class="field"><label>Jumlah Pesanan</label><input id="mLogOrd" type="number" value="0" /></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Jumlah Klik</label><input id="mLogClicks" type="number" value="0" /></div>
        <div class="field"><label>GMV / Penjualan (Rp)</label><input id="mLogGmv" type="number" value="0" /></div>
      </div>
      <div class="field"><label>Estimasi Komisi (Rp)</label><input id="mLogKom" type="number" value="0" /></div>
      <button class="btn btn-primary" onclick="submitAddLog()">Simpan Penjualan</button>
    `
    );
  };

  window.submitAddLog = function () {
    state.logs.push({
      id: 'KOM-' + Date.now(),
      month: document.getElementById('mLogMonth').value,
      year: 2026,
      username: document.getElementById('mLogUser').value,
      pcs: Number(document.getElementById('mLogPcs').value) || 0,
      orders: Number(document.getElementById('mLogOrd').value) || 0,
      clicks: Number(document.getElementById('mLogClicks').value) || 0,
      gmv: Number(document.getElementById('mLogGmv').value) || 0,
      commission: Number(document.getElementById('mLogKom').value) || 0,
      fee: 0,
      payStatus: 'Otomatis Shopee',
      note: ''
    });
    persist('Data penjualan ditambahkan');
    closeModal();
    renderRekap();
    renderOverview();
  };

  window.openAddSampleModal = function () {
    const opts = state.affiliates
      .filter((a) => a.channel !== 'Partner / Ad Network')
      .map((a) => `<option value="${esc(a.username)}">${esc(a.name)} (@${esc(a.username)})</option>`)
      .join('');
    openModal(
      'Catat Pengiriman Sample',
      `
      <div class="field"><label>Affiliate</label><select id="mSmpUser">${opts}</select></div>
      <div class="field"><label>Produk Sample *</label><input id="mSmpProd" placeholder="Contoh: Setelan BROWNIES SET" /></div>
      <div class="field-row">
        <div class="field"><label>HPP + Ongkir (Rp)</label><input id="mSmpCost" type="number" value="0" /></div>
        <div class="field"><label>Tanggal Kirim</label><input id="mSmpDate" type="date" value="${new Date().toISOString().slice(0, 10)}" /></div>
      </div>
      <div class="field"><label>Ekspedisi &amp; No. Resi</label><input id="mSmpResi" placeholder="Contoh: J&T - JP12345" /></div>
      <button class="btn btn-primary" onclick="submitAddSample()">Simpan Sample</button>
    `
    );
  };

  window.submitAddSample = function () {
    const prod = document.getElementById('mSmpProd').value.trim();
    if (!prod) return showToast('Nama produk wajib diisi');
    state.samples.unshift({
      id: 'SMP-' + Date.now(),
      username: document.getElementById('mSmpUser').value,
      product: prod,
      cost: Number(document.getElementById('mSmpCost').value) || 0,
      date: document.getElementById('mSmpDate').value,
      resi: document.getElementById('mSmpResi').value.trim(),
      status: 'Menunggu'
    });
    persist('Pengiriman sample dicatat');
    closeModal();
    renderRekap();
  };

  // Event bindings
  document.querySelectorAll('.nav-item, .mnav-item').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  document.getElementById('affSearch').addEventListener('input', renderAffiliates);
  document.querySelectorAll('#affFilters .pill').forEach((p) =>
    p.addEventListener('click', () => {
      document.querySelectorAll('#affFilters .pill').forEach((x) => x.classList.remove('active'));
      p.classList.add('active');
      currentAffFilter = p.dataset.filter;
      renderAffiliates();
    })
  );
  document.querySelectorAll('#rekapTabs .sub-tab').forEach((t) =>
    t.addEventListener('click', () => {
      document.querySelectorAll('#rekapTabs .sub-tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      document.querySelectorAll('.rekap-pane').forEach((p) => p.classList.toggle('active', p.id === 'rekap-' + t.dataset.tab));
    })
  );
  document.querySelectorAll('#logMonthFilters .pill').forEach((p) =>
    p.addEventListener('click', () => {
      document.querySelectorAll('#logMonthFilters .pill').forEach((x) => x.classList.remove('active'));
      p.classList.add('active');
      currentLogMonth = p.dataset.month;
      renderRekap();
    })
  );
  document.querySelectorAll('#chatTabs .sub-tab').forEach((t) =>
    t.addEventListener('click', () => {
      document.querySelectorAll('#chatTabs .sub-tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      document.querySelectorAll('.chat-pane').forEach((p) => p.classList.toggle('active', p.id === 'chat-' + t.dataset.tab));
    })
  );
  ['chatAffSelect', 'chatTplSelect', 'chatProduct', 'chatCommission', 'chatGroupLink'].forEach((id) =>
    document.getElementById(id).addEventListener('input', updateChatPreview)
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      closeDrawer();
    }
  });

  // =========================================================================
  // PIN / LOCK SCREEN
  // =========================================================================
  async function sha256(str) {
    const s = String(str || '');
    if (window.crypto && window.crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Lightweight fallback if opened on insecure non-localhost file://
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 'fnv-' + (h >>> 0).toString(16);
  }

  function applyLockState() {
    const enabled = state.settings.pinEnabled !== false;
    const unlocked = sessionStorage.getItem(UNLOCK_SESSION_KEY) === '1' || localStorage.getItem(UNLOCK_LOCAL_KEY) === '1';
    const showLock = enabled && !unlocked;
    document.getElementById('lockScreen').classList.toggle('open', showLock);
    document.getElementById('appShell').classList.toggle('locked', showLock);
    if (showLock) setTimeout(() => document.getElementById('lockInput')?.focus(), 50);
  }

  window.handleUnlock = async function (ev) {
    ev.preventDefault();
    const input = document.getElementById('lockInput').value;
    const err = document.getElementById('lockError');
    const hashed = await sha256(input);
    const target = state.settings.pinHash || DEFAULT_PIN_HASH;
    if (hashed === target || (hashed.startsWith('fnv-') && input === '123456' && target === DEFAULT_PIN_HASH)) {
      err.textContent = '';
      document.getElementById('lockInput').value = '';
      sessionStorage.setItem(UNLOCK_SESSION_KEY, '1');
      if (document.getElementById('lockRemember').checked) {
        localStorage.setItem(UNLOCK_LOCAL_KEY, '1');
      }
      applyLockState();
      showToast('Selamat datang kembali');
    } else {
      err.textContent = 'PIN salah. Coba lagi.';
      document.getElementById('lockInput').select();
    }
  };

  window.lockApp = function () {
    sessionStorage.removeItem(UNLOCK_SESSION_KEY);
    localStorage.removeItem(UNLOCK_LOCAL_KEY);
    state.settings.pinEnabled = true;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    applyLockState();
  };

  window.savePinSettings = async function () {
    const enabled = document.getElementById('setPinEnabled').checked;
    const p1 = document.getElementById('setPinNew').value;
    const p2 = document.getElementById('setPinConfirm').value;
    if (p1 || p2) {
      if (p1.length < 4) return showToast('PIN minimal 4 karakter');
      if (p1 !== p2) return showToast('Konfirmasi PIN tidak cocok');
      state.settings.pinHash = await sha256(p1);
      document.getElementById('setPinNew').value = '';
      document.getElementById('setPinConfirm').value = '';
    }
    state.settings.pinEnabled = enabled;
    persist('Pengaturan PIN tersimpan');
  };

  // =========================================================================
  // GITHUB AUTO-SYNC DATABASE (database.json)
  // =========================================================================
  function isGitHubConfigured() {
    const g = state.settings.github || {};
    return Boolean(g.owner && g.repo && g.token);
  }

  function autoDetectGitHub() {
    state.settings.github = state.settings.github || { owner: '', repo: 'enzio-kids-affiliate', branch: 'main', path: 'database.json', token: '' };
    if (location.hostname.endsWith('.github.io')) {
      const owner = location.hostname.split('.')[0];
      const parts = location.pathname.split('/').filter(Boolean);
      if (!state.settings.github.owner && owner) state.settings.github.owner = owner;
      if (!state.settings.github.repo && parts[0]) state.settings.github.repo = parts[0];
    }
  }

  function setSyncStatus(mode, text) {
    const dot = document.getElementById('syncDot');
    const lbl = document.getElementById('syncText');
    if (dot) dot.className = 'sync-dot' + (mode ? ' ' + mode : '');
    if (lbl) lbl.textContent = text;
  }

  function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }

  function fromBase64Utf8(b64) {
    const bin = atob(b64.replace(/\n/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function sanitizedForGitHub() {
    const copy = JSON.parse(JSON.stringify(state));
    if (copy.settings?.waGateway) copy.settings.waGateway.token = '';
    if (copy.settings?.github) copy.settings.github.token = '';
    return copy;
  }

  window.syncToGitHub = async function (notify = true) {
    if (!isGitHubConfigured()) {
      setSyncStatus('', 'Tersimpan lokal');
      if (notify) showToast('Isi Username, Repo, dan Token GitHub dulu');
      return false;
    }
    const { owner, repo, branch = 'main', path = 'database.json', token } = state.settings.github;
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
    setSyncStatus('busy', 'Menyimpan ke GitHub...');
    try {
      let sha = null;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}&t=${Date.now()}`, { headers });
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      } else if (getRes.status !== 404) {
        throw new Error('HTTP ' + getRes.status);
      }
      const now = new Date();
      const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
      const body = {
        message: `Update database (${stamp} UTC)`,
        content: toBase64Utf8(JSON.stringify(sanitizedForGitHub(), null, 2)),
        branch
      };
      if (sha) body.sha = sha;
      const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(body) });
      if (!putRes.ok) {
        const errJson = await putRes.json().catch(() => ({}));
        throw new Error(errJson.message || 'HTTP ' + putRes.status);
      }
      const hhmm = now.toTimeString().slice(0, 5);
      setSyncStatus('ok', `Tersimpan GitHub · ${hhmm}`);
      if (notify) showToast('Database berhasil disimpan ke GitHub');
      return true;
    } catch (e) {
      setSyncStatus('err', 'Gagal sync (lokal aman)');
      if (notify) showToast('Gagal sync GitHub: ' + e.message);
      return false;
    }
  };

  window.pullFromGitHub = async function (notify = true) {
    autoDetectGitHub();
    const g = state.settings.github || {};
    const localTokens = {
      ghToken: g.token || '',
      ghOwner: g.owner || '',
      ghRepo: g.repo || 'enzio-kids-affiliate',
      ghBranch: g.branch || 'main',
      waToken: state.settings.waGateway?.token || ''
    };
    try {
      let remote = null;
      if (isGitHubConfigured()) {
        const apiUrl = `https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/${g.path || 'database.json'}?ref=${encodeURIComponent(g.branch || 'main')}&t=${Date.now()}`;
        const res = await fetch(apiUrl, { headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' } });
        if (res.ok) {
          const meta = await res.json();
          remote = JSON.parse(fromBase64Utf8(meta.content));
        }
      } else if (location.protocol.startsWith('http')) {
        const res = await fetch(`./database.json?t=${Date.now()}`);
        if (res.ok) remote = await res.json();
      }
      if (!remote || !Array.isArray(remote.affiliates)) {
        if (notify) showToast('Tidak menemukan database.json di GitHub');
        return;
      }
      const remoteTs = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
      const localTs = state.updatedAt ? Date.parse(state.updatedAt) : 0;
      if (notify || remoteTs > localTs) {
        remote.settings = remote.settings || {};
        remote.settings.github = { ...(remote.settings.github || {}), owner: localTokens.ghOwner || remote.settings.github?.owner || '', repo: localTokens.ghRepo, branch: localTokens.ghBranch, path: 'database.json', token: localTokens.ghToken };
        remote.settings.waGateway = { ...(remote.settings.waGateway || {}), token: localTokens.waToken };
        state = remote;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        if (isGitHubConfigured()) setSyncStatus('ok', 'Sinkron dengan GitHub');
        renderOverview();
        if (notify) showToast('Data terbaru berhasil ditarik dari GitHub');
      } else if (isGitHubConfigured()) {
        setSyncStatus('ok', 'Sinkron dengan GitHub');
      }
    } catch (e) {
      if (notify) showToast('Gagal menarik data: ' + e.message);
    }
  };

  window.saveAndSyncGitHub = async function () {
    state.settings.github = {
      owner: document.getElementById('ghOwner').value.trim(),
      repo: document.getElementById('ghRepo').value.trim() || 'enzio-kids-affiliate',
      branch: document.getElementById('ghBranch').value.trim() || 'main',
      path: 'database.json',
      token: document.getElementById('ghToken').value.trim()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const ok = await syncToGitHub(true);
    if (ok) renderSettings();
  };

  // =========================================================================
  // PDF REPORT DOWNLOAD
  // =========================================================================
  window.downloadPdfReport = function () {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast('Membuka mode cetak PDF...');
      window.print();
      return;
    }
    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const list = enrichedAffiliates();
      const creators = list.filter((a) => a.stats.tier !== 'Network');
      const networks = list.filter((a) => a.stats.tier === 'Network');
      const totalGmv = state.logs.reduce((s, l) => s + l.gmv, 0);
      const totalPcs = state.logs.reduce((s, l) => s + l.pcs, 0);
      const totalComm = state.logs.reduce((s, l) => s + l.commission + (l.fee || 0), 0);
      const roas = totalComm ? (totalGmv / totalComm).toFixed(1) + 'x' : '-';
      const todayStr = new Date().toISOString().slice(0, 10);

      // Header
      doc.setFillColor(194, 65, 12);
      doc.rect(0, 0, 595, 62, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(17);
      doc.text(`${state.settings.storeName || 'Enzio Kids'} — Laporan Affiliate Shopee`, 36, 30);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(`Periode Okt – Des 2026 (Des s.d. 18 Des)   |   Dicetak: ${todayStr}`, 36, 47);

      // KPI Strip
      const kpis = [
        ['Total GMV', fmtRp(totalGmv)],
        ['Produk Terjual', fmtInt(totalPcs) + ' pcs'],
        ['Estimasi Komisi', fmtRp(totalComm)],
        ['ROAS / VIP', `${roas}  ·  ${creators.filter((c) => ['Tier S', 'Tier A', 'Tier B'].includes(c.stats.tier)).length} VIP`]
      ];
      kpis.forEach(([lbl, val], i) => {
        const x = 36 + i * 132;
        doc.setFillColor(247, 246, 242);
        doc.setDrawColor(229, 226, 217);
        doc.roundedRect(x, 78, 124, 48, 4, 4, 'FD');
        doc.setTextColor(113, 113, 122);
        doc.setFontSize(8);
        doc.text(lbl.toUpperCase(), x + 10, 95);
        doc.setTextColor(24, 24, 27);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(val, x + 10, 113);
        doc.setFont('helvetica', 'normal');
      });

      // Rekap Bulanan
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(24, 24, 27);
      doc.text('1. Rekap Bulanan', 36, 148);
      const months = ['10 - Okt', '11 - Nov', '12 - Des'];
      const mRows = months.map((m) => {
        const ml = state.logs.filter((l) => l.month === m);
        const pcs = ml.reduce((s, l) => s + l.pcs, 0);
        const ord = ml.reduce((s, l) => s + l.orders, 0);
        const gmv = ml.reduce((s, l) => s + l.gmv, 0);
        const kom = ml.reduce((s, l) => s + l.commission + (l.fee || 0), 0);
        return [m === '12 - Des' ? '12 - Des (s.d. 18)' : m, ml.length, fmtInt(pcs), fmtInt(ord), fmtRp(gmv), fmtRp(kom), kom ? (gmv / kom).toFixed(1) + 'x' : '-'];
      });
      mRows.push(['TOTAL', state.logs.length, fmtInt(totalPcs), fmtInt(state.logs.reduce((s, l) => s + l.orders, 0)), fmtRp(totalGmv), fmtRp(totalComm), roas]);

      doc.autoTable({
        startY: 156,
        margin: { left: 36, right: 36 },
        head: [['Bulan', 'Baris', 'Terjual', 'Pesanan', 'Total GMV', 'Komisi', 'ROAS']],
        body: mRows,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 5, textColor: [24, 24, 27], lineColor: [229, 226, 217] },
        headStyles: { fillColor: [24, 24, 27], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
        didParseCell: (data) => {
          if (data.row.index === mRows.length - 1 && data.section === 'body') {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [242, 240, 234];
          }
        }
      });

      // Top Kreator Asli
      let y = doc.lastAutoTable.finalY + 20;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`2. Daftar Kreator Asli (${creators.length} Akun — Urut GMV Tertinggi)`, 36, y);
      doc.autoTable({
        startY: y + 8,
        margin: { left: 36, right: 36 },
        head: [['#', 'Kreator / Username', 'Tier', 'Grup', 'Bln', 'Pcs', 'GMV', 'Komisi']],
        body: creators.map((c, i) => [i + 1, `${c.name}\n@${c.username}`, c.stats.tier, c.stats.group, c.stats.months.length, fmtInt(c.stats.totalPcs), fmtRp(c.stats.totalGmv), fmtRp(c.stats.totalComm)]),
        theme: 'striped',
        styles: { fontSize: 7.8, cellPadding: 4, textColor: [24, 24, 27], valign: 'middle' },
        headStyles: { fillColor: [194, 65, 12], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 20, halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } }
      });

      // Partner / Network
      y = doc.lastAutoTable.finalY + 18;
      if (y > 720) { doc.addPage(); y = 40; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`3. Partner / Ad Network (${networks.length} Akun — Bukan Kreator Personal)`, 36, y);
      doc.autoTable({
        startY: y + 8,
        margin: { left: 36, right: 36 },
        head: [['Platform', 'Username', 'Bln', 'Pcs', 'GMV', 'Komisi']],
        body: networks.map((n) => [n.name, '@' + n.username, n.stats.months.length, fmtInt(n.stats.totalPcs), fmtRp(n.stats.totalGmv), fmtRp(n.stats.totalComm)]),
        theme: 'grid',
        styles: { fontSize: 7.8, cellPadding: 4, textColor: [63, 63, 70] },
        headStyles: { fillColor: [82, 82, 91], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 2: { halign: 'center' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } }
      });

      // Page numbers
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(113, 113, 122);
        doc.text(`Enzio Kids Affiliate Hub  ·  Halaman ${i} dari ${pageCount}`, 36, 822);
      }

      doc.save(`Enzio-Kids-Laporan-Affiliate-${todayStr}.pdf`);
      showToast('Laporan PDF berhasil diunduh');
    } catch (err) {
      showToast('Gagal membuat PDF (' + err.message + '), membuka cetak...');
      window.print();
    }
  };

  // Init
  autoDetectGitHub();
  setSyncStatus(isGitHubConfigured() ? 'ok' : '', isGitHubConfigured() ? 'Siap sync GitHub' : 'Tersimpan lokal');
  renderOverview();
  applyLockState();
  pullFromGitHub(false);
})();
