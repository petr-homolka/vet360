export interface PracticeBackupPayload {
  exportedAt: string;
  practice: unknown;
  clients: unknown[];
  patients: unknown[];
  catalogItems: unknown[];
  calendarEvents: unknown[];
  extraModules?: Record<string, unknown[]>;
}

/**
 * Generates a self-contained, zero-dependency static HTML archive browser (`prohlizec.html`)
 * so the veterinarian can search all clients, animals, visits and withdrawals offline.
 */
export function buildStandaloneProhlizecHtml(payload: PracticeBackupPayload): string {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="cs">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Vetivo – Nouzový offline archiv praxe</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #F7F9F8; color: #15201C; margin: 0; padding: 24px; }
    .wrap { max-width: 1100px; margin: 0 auto; }
    .card { background: #fff; border: 1px solid #DCE5E0; border-radius: 12px; padding: 18px; margin-bottom: 16px; }
    input { width: 100%; padding: 10px 14px; border: 1px solid #BFCFC7; border-radius: 8px; font-size: 15px; box-sizing: border-box; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #DCE5E0; text-align: left; }
    th { background: #EFF4F1; font-size: 12px; text-transform: uppercase; color: #4A5E56; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #EFF4F1; }
    .warn { background: #FFFAEB; color: #B54708; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1 style="margin:0 0 6px 0; color:#0B6E4F;">Vetivo – Nouzový offline prohlížeč archivu</h1>
      <div id="meta" style="color:#4A5E56; font-size:14px;"></div>
    </div>
    <div class="card">
      <input id="q" type="search" placeholder="Hledat pacienta (jméno, UID, druh, čip) nebo majitele…" />
      <table>
        <thead>
          <tr><th>UID</th><th>Pacient / Druh</th><th>Majitel</th><th>Režim</th><th>Identifikátory</th></tr>
        </thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>
  <script>
    const DATA = ${safeJson};
    document.getElementById('meta').textContent =
      (DATA.practice?.name || 'Praxe') + ' · Exportováno: ' + DATA.exportedAt +
      ' · Klientů: ' + DATA.clients.length + ' · Pacientů: ' + DATA.patients.length;

    const clientMap = new Map(DATA.clients.map(c => [c.id, c]));
    const tbody = document.getElementById('rows');
    const qInput = document.getElementById('q');

    function render(filter) {
      const term = (filter || '').trim().toLowerCase();
      tbody.innerHTML = '';
      for (const p of DATA.patients) {
        const owner = clientMap.get(p.clientId);
        const hay = [p.uid, p.name, p.speciesName, owner?.displayName || '', JSON.stringify(p.externalIds || [])].join(' ').toLowerCase();
        if (term && !hay.includes(term)) continue;
        const tr = document.createElement('tr');
        const ext = (p.externalIds || []).map(e => e.type + ': ' + e.value).join(', ') || '—';
        tr.innerHTML =
          '<td><strong>' + p.uid + '</strong></td>' +
          '<td>' + p.name + '<br><small style="color:#4A5E56">' + p.speciesName + '</small></td>' +
          '<td>' + (owner?.displayName || '—') + '<br><small>' + (owner?.phone || '') + '</small></td>' +
          '<td><span class="badge ' + (p.isFoodProducing ? 'warn' : '') + '">' + (p.isFoodProducing ? 'Potravinové' : 'Nepotravinové') + '</span></td>' +
          '<td>' + ext + '</td>';
        tbody.appendChild(tr);
      }
    }
    qInput.addEventListener('input', () => render(qInput.value));
    render('');
  </script>
</body>
</html>`;
}
