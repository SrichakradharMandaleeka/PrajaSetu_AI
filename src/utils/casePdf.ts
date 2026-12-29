import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { CaseDraft, ResolutionCase } from '../types';

export async function downloadCaseDraftPdf(
  caseRecord: ResolutionCase,
  draft: CaseDraft
): Promise<void> {
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  Object.assign(container.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '794px',
    backgroundColor: '#FFFFFF',
    color: '#172B4D',
    padding: '44px 48px',
    fontFamily: '"Public Sans", "Noto Sans Telugu", sans-serif',
    fontSize: '13px',
    lineHeight: '1.65',
    boxSizing: 'border-box',
  });

  const makeEl = (tag: string, styles: Partial<CSSStyleDeclaration>, text?: string) => {
    const el = document.createElement(tag);
    Object.assign(el.style, styles);
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const header = makeEl('div', {
    borderBottom: '2px solid #102A43',
    paddingBottom: '12px',
    marginBottom: '20px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  });
  header.appendChild(
    makeEl(
      'div',
      { fontSize: '18px', fontWeight: '700', color: '#102A43' },
      `PrajaSetu AI — ${draft.title}`
    )
  );
  header.appendChild(
    makeEl(
      'div',
      { fontSize: '11px', color: '#64748B' },
      `${caseRecord.id} · v${draft.version}`
    )
  );
  container.appendChild(header);

  const meta = makeEl(
    'p',
    { fontSize: '11px', color: '#64748B', marginTop: '0', marginBottom: '20px' },
    `Category: ${caseRecord.category} · Document Type: ${draft.documentType} · Please replace all bracketed placeholders [like this] with verified details before official submission.`
  );
  container.appendChild(meta);

  const addBlock = (label: string, content: string, isTelugu: boolean) => {
    const box = makeEl('div', {
      marginBottom: '24px',
      border: '1px solid #CBD5E1',
      borderRadius: '6px',
      padding: '20px 24px',
      backgroundColor: '#FFFFFF',
    });
    box.appendChild(
      makeEl(
        'h2',
        {
          fontSize: '13px',
          fontWeight: '700',
          color: '#102A43',
          marginTop: '0',
          marginBottom: '10px',
          paddingBottom: '6px',
          borderBottom: '1px solid #E2E8F0',
        },
        label
      )
    );
    box.appendChild(
      makeEl(
        'div',
        {
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          fontFamily: isTelugu
            ? '"Noto Sans Telugu", "Public Sans", sans-serif'
            : '"Public Sans", sans-serif',
          fontSize: isTelugu ? '13.5px' : '12.5px',
          lineHeight: isTelugu ? '1.8' : '1.65',
          color: '#172B4D',
        },
        content
      )
    );
    container.appendChild(box);
  };

  addBlock('English Version', draft.englishContent, false);
  addBlock('తెలుగు నమూనా (Telugu Version)', draft.teluguContent, true);

  container.appendChild(
    makeEl(
      'p',
      { fontSize: '10px', color: '#64748B', marginTop: '10px', marginBottom: '0' },
      'Prepared by PrajaSetu AI as procedural assistance only. Does not represent official submission or replace qualified legal counsel.'
    )
  );

  document.body.appendChild(container);
  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    const dataUrl = await toPng(container, {
      cacheBust: false,
      pixelRatio: 2,
      backgroundColor: '#FFFFFF',
      width: 794,
    });
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('PDF render error'));
      img.src = dataUrl;
    });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const ih = (img.height * pw) / img.width;
    let remaining = ih;
    let pos = 0;
    pdf.addImage(dataUrl, 'PNG', 0, pos, pw, ih);
    remaining -= ph;
    while (remaining > 2) {
      pos -= ph;
      pdf.addPage();
      pdf.addImage(dataUrl, 'PNG', 0, pos, pw, ih);
      remaining -= ph;
    }
    const slug = `${caseRecord.id}-${draft.title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    pdf.save(`${slug}.pdf`);
  } catch {
    window.print();
  } finally {
    document.body.removeChild(container);
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function downloadSingleDocumentPdf(params: {
  caseId: string;
  title: string;
  content: string;
  isTelugu: boolean;
}): Promise<void> {
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  Object.assign(container.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '794px',
    backgroundColor: '#FFFFFF',
    color: '#172B4D',
    padding: '44px 48px',
    fontFamily: params.isTelugu
      ? '"Noto Sans Telugu", "Public Sans", sans-serif'
      : '"Public Sans", sans-serif',
    fontSize: params.isTelugu ? '13.5px' : '12.5px',
    lineHeight: params.isTelugu ? '1.8' : '1.65',
    boxSizing: 'border-box',
  });

  const heading = document.createElement('h1');
  heading.textContent = `${params.caseId} — ${params.title}`;
  Object.assign(heading.style, {
    fontSize: '18px',
    fontWeight: '700',
    color: '#102A43',
    borderBottom: '2px solid #102A43',
    paddingBottom: '10px',
    marginTop: '0',
    marginBottom: '18px',
  });
  container.appendChild(heading);

  const body = document.createElement('div');
  body.textContent = params.content;
  Object.assign(body.style, {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  });
  container.appendChild(body);

  const footer = document.createElement('p');
  footer.textContent =
    'Prepared by PrajaSetu AI as draft assistance only. Replace any bracketed placeholders before official filing.';
  Object.assign(footer.style, {
    fontSize: '10px',
    color: '#64748B',
    marginTop: '24px',
    borderTop: '1px solid #E2E8F0',
    paddingTop: '10px',
  });
  container.appendChild(footer);

  document.body.appendChild(container);
  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    const dataUrl = await toPng(container, {
      cacheBust: false,
      pixelRatio: 2,
      backgroundColor: '#FFFFFF',
      width: 794,
    });
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('PDF render error'));
      img.src = dataUrl;
    });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const ih = (img.height * pw) / img.width;
    let remaining = ih;
    let pos = 0;
    pdf.addImage(dataUrl, 'PNG', 0, pos, pw, ih);
    remaining -= ph;
    while (remaining > 2) {
      pos -= ph;
      pdf.addPage();
      pdf.addImage(dataUrl, 'PNG', 0, pos, pw, ih);
      remaining -= ph;
    }
    const slug = `${params.caseId}-${params.title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    pdf.save(`${slug || 'prajasetu-draft'}.pdf`);
  } catch {
    window.print();
  } finally {
    document.body.removeChild(container);
  }
}

