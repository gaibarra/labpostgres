export const escapeWorksheetHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

// Runs inside the standalone preview/print document. Measure the actual content,
// including wrapped names, before scaling; never truncate a parameter to fit.
export function fitCompactWorksheetPage() {
  const sheet = document.querySelector('.worksheet-sheet');
  const area = document.querySelector('.worksheet-area');
  const content = document.querySelector('.worksheet-content');
  if (!sheet || !area || !content) return;
  content.style.transform = 'none';
  let best = { columns: 4, scale: 0 };
  const fits = scale => {
    // Grow the unscaled width to keep the final text across the full page.
    content.style.width = `${Math.floor(area.clientWidth / scale)}px`;
    return content.scrollHeight * scale <= area.clientHeight - 2;
  };
  for (const columns of [4, 3, 2, 5, 6]) {
    content.style.columnCount = String(columns);
    let scale = 1;
    if (!fits(scale)) {
      let low = 0, high = 1;
      for (let step = 0; step < 14; step++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      scale = low;
    }
    if (scale > best.scale + 0.001) best = { columns, scale };
  }
  content.style.columnCount = String(best.columns);
  content.style.width = `${Math.floor(area.clientWidth / best.scale)}px`;
  content.style.transform = `scale(${best.scale})`;
  sheet.dataset.contentScale = String(best.scale);
  sheet.dataset.columns = String(best.columns);
  sheet.style.setProperty('--preview-scale', String(Math.min(1, window.innerWidth / sheet.offsetWidth)));
  document.documentElement.dataset.worksheetReady = 'true';
}

export function buildCompactWorksheetHtml({ title, headerHtml, studiesHtml }) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeWorksheetHtml(title)}</title>
  <style>
    @page { size: Letter portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: white; color: #111827; font-family: Arial, Helvetica, sans-serif; }
    .worksheet-sheet { width: 8.5in; height: calc(11in - 1px); padding: .35in; display: flex; flex-direction: column; transform-origin: top left; }
    .fixed-header { flex: none; border-bottom: 1px solid #94a3b8; padding-bottom: 7px; margin-bottom: 8px; }
    .row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .title-row { justify-content: center; font-size: 16px; font-weight: bold; margin-bottom: 5px; }
    .main-row { font-size: 13px; font-weight: bold; overflow-wrap: anywhere; }
    .main-row > * { min-width: 0; }
    .folio { flex-shrink: 0; max-width: 40%; }
    .meta-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 12px; margin-top: 6px; font-size: 10px; overflow-wrap: anywhere; }
    .lbl { font-weight: bold; }
    .worksheet-area { position: relative; flex: 1; min-height: 0; overflow: hidden; }
    .worksheet-content { width: 100%; column-count: 4; column-gap: 12px; transform-origin: top left; }
    .pkg-wrapper { margin-bottom: 7px; }
    .pkg-band { font-size: 10px; font-weight: bold; background: #eef2ff; border-bottom: 1px solid #94a3b8; padding: 4px; margin-bottom: 4px; break-after: avoid; overflow-wrap: anywhere; }
    .study-box { margin: 0 0 7px; }
    h4 { font-size: 11px; line-height: 1.2; margin: 0 0 3px; padding: 3px 4px; background: #f1f5f9; break-after: avoid; overflow-wrap: anywhere; }
    .param-container { padding: 0 4px; }
    .param-item { font-size: 10px; line-height: 1.2; margin-bottom: 4px; break-inside: avoid; overflow-wrap: anywhere; }
    .label { font-weight: 600; }
    .line { height: 10px; border-bottom: 1px dotted #64748b; }
    @media screen { html, body { overflow: hidden; } .worksheet-sheet { transform: scale(var(--preview-scale, 1)); } }
    @media print { .worksheet-sheet { transform: none; break-inside: avoid; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style></head><body><main class="worksheet-sheet">${headerHtml}<section class="worksheet-area"><div class="worksheet-content">${studiesHtml}</div></section></main>
  <script>
    const fitWorksheet = ${fitCompactWorksheetPage.toString()};
    window.addEventListener('load', async () => { await document.fonts.ready; fitWorksheet(); });
    window.addEventListener('resize', fitWorksheet);
    window.addEventListener('beforeprint', fitWorksheet);
  </script></body></html>`;
}
