(() => {
  // ============================================
  // Trefferliste – script.js (v10-hotfix)
  // Klassisches Weiß-Grün + X-Ankreuzen
  // ============================================

  const STORE_CURRENT = 'trefferliste.current';
  const STORE_SAVED   = 'trefferliste.saved';     // gesperrte Historie (read-only)
  const STORE_EDIT    = 'trefferliste.editables'; // bearbeitbare Kopien
  const SECRET        = 'TL_APP_SECRET_v1_🟢';    // optional: Integrität

  const qs  = (sel, el = document) => el.querySelector(sel);

  const $view         = qs('#view-container');
  const $btnNew       = qs('#btn-new');
  const $btnSave      = qs('#btn-save');
  const $btnHistory   = qs('#btn-history');
  const $btnCurrent   = qs('#btn-current');
  const $btnEditList  = qs('#btn-edit-list');

  let current = loadCurrent() || null;

  registerSW();

  if (!current) renderWelcome();
  else renderCurrent();

  // Neuer Parcour
  $btnNew.addEventListener('click', () => {
    const name = prompt('Neuer Parcour – Name eingeben:', defaultParcourName());
    if (name === null) return;
    current = createEmptyParcour((name || '').trim() || defaultParcourName());
    saveCurrent();
    renderCurrent();
  });

  // Speichern -> 1) gesperrte Kopie (Historie) 2) bearbeitbare Kopie (Edit-Liste)
  $btnSave.addEventListener('click', async () => {
    if (!current) return;
    const ok = confirm('Aktuellen Parcour speichern und sperren? In der Historie nur noch lesbar. Zusätzlich wird eine bearbeitbare Kopie angelegt.');
    if (!ok) return;

    // 1) Gesperrte (read-only) Kopie
    const lockedCopy = deepClone(current);
    lockedCopy.locked    = true;
    lockedCopy.total     = computeTotal(lockedCopy);
    lockedCopy.createdAt = new Date().toISOString();
    lockedCopy.signature = await signParcour(lockedCopy);

    const saved = loadSaved();
    saved.unshift(lockedCopy);
    saveSaved(saved);

    // 2) Bearbeitbare Kopie (neue ID, unlocked)
    const editableCopy = deepClone(current);
    editableCopy.id        = crypto.randomUUID();
    editableCopy.locked    = false;
    editableCopy.createdAt = new Date().toISOString();
    editableCopy.total     = computeTotal(editableCopy);
    editableCopy.signature = null;

    const edits = loadEditables();
    edits.unshift(editableCopy);
    saveEditables(edits);

    // aktuellen schließen
    localStorage.removeItem(STORE_CURRENT);
    current = null;

    renderHistory();
  });

  // Historie (gesperrt)
  $btnHistory.addEventListener('click', renderHistory);

  // Aktueller Parcour
  $btnCurrent.addEventListener('click', () => current ? renderCurrent() : renderWelcome());

  // Bearbeitbare Liste
  $btnEditList.addEventListener('click', renderEditList);

  // =====================
  // Views
  // =====================

  function renderWelcome() {
    $view.innerHTML = `
      <section class="card">
        <h2>Los geht's</h2>
        <p>Über <strong>Neuer Parcour</strong> erstellst du einen benennbaren Parcour. Pro Ziel (1–50) markierst du Treffer mit einem <strong>X</strong>. Punkte addieren sich automatisch.</p>
        <p class="notice">Nach <em>Speichern</em> erscheint der Parcour in <em>Gespielte Parcour&#39;s</em> (nur lesen) und zusätzlich in <em>Parcours bearbeiten</em> (weiter editierbar).</p>
      </section>
    `;
  }

  function renderCurrent() {
    if (!current) return renderWelcome();
    $view.innerHTML = '';

    const $card = document.createElement('section');
    $card.className = 'card';
    $card.innerHTML = `
      <div class="toolbar">
        <div class="name">Aktueller Parcour: <span id="pc-name">${escapeHtml(current.name)}</span></div>
        <div style="display:flex; gap:.5rem; margin-left:auto;">
          <button class="btn" id="btn-rename-current">Umbenennen</button>
        </div>
      </div>
      <div class="table-wrap"></div>
      <div class="total-row">
        <div>Gesamtpunkte</div>
        <div class="sum" id="sum">0</div>
      </div>
    `;
    $view.appendChild($card);

    // Rename (aktueller Parcour)
    qs('#btn-rename-current').addEventListener('click', () => {
      const newName = prompt('Neuer Name für aktuellen Parcour:', current.name);
      if (newName === null) return;
      const cleaned = (newName || '').trim();
      if (!cleaned) return alert('Name darf nicht leer sein.');
      current.name = cleaned;
      saveCurrent();
      qs('#pc-name').textContent = current.name;
    });

    const $wrap  = qs('.table-wrap', $card);
    const $table = document.createElement('table');
    $table.className = 'grid';
    $wrap.appendChild($table);

    const thead = document.createElement('thead');
    thead.innerHTML = `
      <tr>
        <th class="sticky-col" rowspan="2">Ziel</th>
        <th>Pfeil 1</th>
        <th>Pfeil 2</th>
        <th>Pfeil 3</th>
        <th>Out</th>
      </tr>
      <tr>
        <th><span class="header-sub">20 / 18 / 16</span></th>
        <th><span class="header-sub">14 / 12 / 10</span></th>
        <th><span class="header-sub">8 / 6 / 4</span></th>
        <th><span class="header-sub">0</span></th>
      </tr>
    `;
    $table.appendChild(thead);

    const tbody = document.createElement('tbody');
    $table.appendChild(tbody);

    for (let i = 0; i < 50; i++) {
      const row = current.rows[i];
      const tr = document.createElement('tr');

      const tdLabel = document.createElement('td');
      tdLabel.className = 'sticky-col row-label';
      tdLabel.textContent = String(i + 1);
      tr.appendChild(tdLabel);

      tr.appendChild(makeChoicesCell(i, 1, [20,18,16], row.arrow1, false));
      tr.appendChild(makeChoicesCell(i, 2, [14,12,10], row.arrow2, false));
      tr.appendChild(makeChoicesCell(i, 3, [8,6,4],   row.arrow3, false));
      tr.appendChild(makeOutCell(i, row.out, false));

      tbody.appendChild(tr);
    }

    updateSumUI();
  }

  // Gesperrte Historie (read-only + löschen)
  function renderHistory() {
    const saved = loadSaved();
    $view.innerHTML = `
      <section class="card">
        <div class="toolbar" style="margin-bottom:.75rem;">
          <h2 style="margin:0;">Gespielte Parcour&#39;s</h2>
          <div style="margin-left:auto;"></div>
          ${saved.length ? '<button class="btn" id="btn-delete-all-saved">Alle löschen</button>' : ''}
        </div>
        ${saved.length === 0 ? '<p>Noch nichts gespeichert.</p>' : ''}
        <div class="list" id="history-list"></div>
      </section>
    `;
    const $list = qs('#history-list');

    saved.forEach(pc => {
      const $item = document.createElement('div');
      $item.className = 'item';
      const date = new Date(pc.createdAt || Date.now());
      $item.innerHTML = `
        <div>
          <h3>${escapeHtml(pc.name)}</h3>
          <small>${date.toLocaleString()} • ${pc.total} Punkte • gesperrt</small>
        </div>
        <div style="display:flex; gap:.5rem;">
          <button class="btn" data-open="${pc.id}">Anzeigen</button>
          <button class="btn" data-del="${pc.id}">Löschen</button>
        </div>
      `;
      $list.appendChild($item);

      $item.querySelector('[data-open]').addEventListener('click', () => renderSaved(pc));
      $item.querySelector('[data-del]').addEventListener('click', () => {
        const ok = confirm(`Diesen gespeicherten Parcour löschen?\n\n${pc.name}`);
        if (!ok) return;
        deleteSavedById(pc.id);
        renderHistory();
      });
    });

    const btnDelAll = qs('#btn-delete-all-saved');
    if (btnDelAll) btnDelAll.addEventListener('click', () => {
      const ok = confirm('Wirklich ALLE gespeicherten Parcour\'s (Historie) löschen?');
      if (!ok) return;
      saveSaved([]);
      renderHistory();
    });
  }

  // Bearbeitbare Liste (editierbar + löschen + umbenennen)
  function renderEditList() {
    const edits = loadEditables();
    $view.innerHTML = `
      <section class="card">
        <div class="toolbar" style="margin-bottom:.75rem;">
          <h2 style="margin:0;">Parcours bearbeiten</h2>
          <div style="margin-left:auto;"></div>
          ${edits.length ? '<button class="btn" id="btn-delete-all-edit">Alle löschen</button>' : ''}
        </div>
        ${edits.length === 0 ? '<p>Keine bearbeitbaren Parcours vorhanden.</p>' : ''}
        <div class="list" id="edit-list"></div>
      </section>
    `;
    const $list = qs('#edit-list');

    edits.forEach(pc => {
      const $item = document.createElement('div');
      $item.className = 'item';
      const date = new Date(pc.createdAt || Date.now());
      $item.innerHTML = `
        <div>
          <h3>${escapeHtml(pc.name)}</h3>
          <small>${date.toLocaleString()} • ${pc.total} Punkte • bearbeitbar</small>
        </div>
        <div style="display:flex; gap:.5rem;">
          <button class="btn" data-edit="${pc.id}">Bearbeiten</button>
          <button class="btn" data-rename="${pc.id}">Umbenennen</button>
          <button class="btn" data-del-edit="${pc.id}">Löschen</button>
        </div>
      `;
      $list.appendChild($item);

      // Bearbeiten: in "current" laden und aus Edit-Liste entfernen
      $item.querySelector('[data-edit]').addEventListener('click', () => {
        const fresh = getEditableById(pc.id);
        if (!fresh) return;
        current = deepClone(fresh);
        current.locked = false;
        saveCurrent();
        deleteEditableById(pc.id);
        renderCurrent();
      });

      // Umbenennen (Edit-Liste)
      $item.querySelector('[data-rename]').addEventListener('click', () => {
        const fresh = getEditableById(pc.id);
        if (!fresh) return;
        const newName = prompt('Neuer Name:', fresh.name);
        if (newName === null) return;
        const cleaned = (newName || '').trim();
        if (!cleaned) return alert('Name darf nicht leer sein.');
        fresh.name = cleaned;
        upsertEditable(fresh);
        renderEditList(); // UI aktualisieren
      });

      // Löschen (Edit-Liste)
      $item.querySelector('[data-del-edit]').addEventListener('click', () => {
        const ok = confirm(`Diesen bearbeitbaren Parcour löschen?\n\n${pc.name}`);
        if (!ok) return;
        deleteEditableById(pc.id);
        renderEditList();
      });
    });

    const btnDelAll = qs('#btn-delete-all-edit');
    if (btnDelAll) btnDelAll.addEventListener('click', () => {
      const ok = confirm('Wirklich ALLE bearbeitbaren Parcours löschen?');
      if (!ok) return;
      saveEditables([]);
      renderEditList();
    });
  }

  // Read-only Einzelansicht (gesperrt)
  function renderSaved(pc) {
    $view.innerHTML = '';
    const $card = document.createElement('section');
    $card.className = 'card';
    $card.innerHTML = `
      <div class="toolbar">
        <div class="name">Gespielter Parcour (gesperrt): <span>${escapeHtml(pc.name)}</span></div>
        <span class="notice">Nur Ansicht – keine Bearbeitung möglich.</span>
        <div style="margin-left:auto;"></div>
        <button class="btn" id="btn-back-history">Zur Liste</button>
      </div>
      <div class="table-wrap"></div>
      <div class="total-row">
        <div>Gesamtpunkte</div>
        <div class="sum">${pc.total}</div>
      </div>
    `;
    $view.appendChild($card);

    const $wrap  = qs('.table-wrap', $card);
    const $table = document.createElement('table');
    $table.className = 'grid';
    $wrap.appendChild($table);

    const thead = document.createElement('thead');
    thead.innerHTML = `
      <tr>
        <th class="sticky-col" rowspan="2">Ziel</th>
        <th>Pfeil 1</th>
        <th>Pfeil 2</th>
        <th>Pfeil 3</th>
        <th>Out</th>
      </tr>
      <tr>
        <th><span class="header-sub">20 / 18 / 16</span></th>
        <th><span class="header-sub">14 / 12 / 10</span></th>
        <th><span class="header-sub">8 / 6 / 4</span></th>
        <th><span class="header-sub">0</span></th>
      </tr>
    `;
    $table.appendChild(thead);

    const tbody = document.createElement('tbody');
    $table.appendChild(tbody);

    for (let i = 0; i < 50; i++) {
      const row = pc.rows[i];
      const tr = document.createElement('tr');

      const tdLabel = document.createElement('td');
      tdLabel.className = 'sticky-col row-label';
      tdLabel.textContent = String(i + 1);
      tr.appendChild(tdLabel);

      tr.appendChild(makeChoicesCell(i, 1, [20,18,16], row.arrow1, true));
      tr.appendChild(makeChoicesCell(i, 2, [14,12,10], row.arrow2, true));
      tr.appendChild(makeChoicesCell(i, 3, [8,6,4],   row.arrow3, true));
      tr.appendChild(makeOutCell(i, row.out, true));

      tbody.appendChild(tr);
    }

    qs('#btn-back-history').addEventListener('click', renderHistory);
  }

  // =====================
  // Zellen & Interaktion
  // =====================

  function makeChoicesCell(rowIdx, arrowIdx, values, selectedVal, readOnly) {
    const td   = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'choice-group';
    values.forEach(val => {
      const btn = document.createElement('button');
      btn.className = 'choice';
      btn.type      = 'button';
      btn.dataset.row   = rowIdx;
      btn.dataset.arrow = arrowIdx;
      btn.dataset.val   = String(val);
      btn.title = `Ziel ${rowIdx + 1}: Pfeil ${arrowIdx} = ${val}`;
      btn.innerHTML = `<span>${val}</span><span class="xmark">✕</span>`;
      // Standard: X ausblenden, nur bei Auswahl zeigen (CSS)
      if (selectedVal === val) btn.classList.add('selected');
      if (!readOnly) btn.addEventListener('click', () => onChoiceClick(btn));
      else btn.disabled = true;
      wrap.appendChild(btn);
    });
    td.appendChild(wrap);
    return td;
  }

  function makeOutCell(rowIdx, isOut, readOnly) {
    const td   = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'choice-single';
    const btn = document.createElement('button');
    btn.className = 'choice';
    btn.type      = 'button';
    btn.dataset.row   = rowIdx;
    btn.dataset.arrow = 'out';
    btn.dataset.val   = '0';
    btn.title = `Ziel ${rowIdx + 1}: Out = 0`;
    btn.innerHTML = `<span>0</span><span class="xmark">✕</span>`;
    if (isOut) btn.classList.add('selected');
    if (!readOnly) btn.addEventListener('click', () => onOutClick(btn));
    else btn.disabled = true;
    wrap.appendChild(btn);
    td.appendChild(wrap);
    return td;
  }

  function onChoiceClick(btn) {
    if (!current || current.locked) return;
    const row   = Number(btn.dataset.row);
    const arrow = Number(btn.dataset.arrow);
    const val   = Number(btn.dataset.val);

    // Out deaktivieren, falls aktiv
    if (current.rows[row].out) {
      current.rows[row].out = false;
      const outBtn = document.querySelector(`button.choice[data-row="${row}"][data-arrow="out"]`);
      if (outBtn) outBtn.classList.remove('selected');
    }

    const already = current.rows[row][`arrow${arrow}`] === val;
    if (already) {
      current.rows[row][`arrow${arrow}`] = null;
      btn.classList.remove('selected');
    } else {
      current.rows[row][`arrow${arrow}`] = val;
      // andere Werte in derselben Pfeil-Spalte abwählen
      document.querySelectorAll(`button.choice[data-row="${row}"][data-arrow="${arrow}"]`)
        .forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    }

    saveCurrent();
    updateSumUI();
  }

  function onOutClick(btn) {
    if (!current || current.locked) return;
    const row = Number(btn.dataset.row);
    const newState = !current.rows[row].out;
    current.rows[row].out = newState;

    if (newState) {
      [1,2,3].forEach(a => current.rows[row][`arrow${a}`] = null);
      document.querySelectorAll(`button.choice[data-row="${row}"]:not([data-arrow="out"])`)
        .forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    } else {
      btn.classList.remove('selected');
    }

    saveCurrent();
    updateSumUI();
  }

  // =====================
  // Persistenz / Utils
  // =====================

  function computeTotal(pc) {
    return pc.rows.reduce((acc, r) => r.out ? acc : acc + (r.arrow1||0) + (r.arrow2||0) + (r.arrow3||0), 0);
  }

  function updateSumUI() {
    if (!current) return;
    const sumEl = qs('#sum');
    if (sumEl) sumEl.textContent = String(computeTotal(current));
  }

  function saveCurrent(){ if (current) localStorage.setItem(STORE_CURRENT, JSON.stringify(current)); }
  function loadCurrent(){ const raw = localStorage.getItem(STORE_CURRENT); return raw ? JSON.parse(raw) : null; }

  function saveSaved(list){ localStorage.setItem(STORE_SAVED, JSON.stringify(list)); }
  function loadSaved(){ const raw = localStorage.getItem(STORE_SAVED); try { return raw ? JSON.parse(raw) : []; } catch { return []; } }
  function deleteSavedById(id){ const list = loadSaved().filter(pc => pc.id !== id); saveSaved(list); }

  function saveEditables(list){ localStorage.setItem(STORE_EDIT, JSON.stringify(list)); }
  function loadEditables(){ const raw = localStorage.getItem(STORE_EDIT); try { return raw ? JSON.parse(raw) : []; } catch { return []; } }
  function getEditableById(id){ return loadEditables().find(pc => pc.id === id); }
  function deleteEditableById(id){ const list = loadEditables().filter(pc => pc.id !== id); saveEditables(list); }
  function upsertEditable(pc){
    const list = loadEditables();
    const idx = list.findIndex(x => x.id === pc.id);
    if (idx >= 0) list[idx] = pc; else list.unshift(pc);
    saveEditables(list);
  }

  function createEmptyParcour(name){
    return {
      id: crypto.randomUUID(),
      name,
      locked: false,
      createdAt: null,
      rows: Array.from({length:50}, () => ({ arrow1:null, arrow2:null, arrow3:null, out:false })),
      total: 0,
      signature: null
    };
  }

  function defaultParcourName(){
    const d = new Date(), pad = n => String(n).padStart(2,'0');
    return `Parcour ${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function deepClone(obj){ return JSON.parse(JSON.stringify(obj)); }

  async function signParcour(pc){
    const payload = JSON.stringify({ id:pc.id, name:pc.name, createdAt:pc.createdAt, total:pc.total, rows:pc.rows, locked:true });
    const enc = new TextEncoder(); const data = enc.encode(SECRET + payload);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
  }

  function escapeHtml(str){
    return String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  }

  function registerSW(){
    if ('serviceWorker' in navigator){
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(console.warn);
      });
    }
  }
})();










