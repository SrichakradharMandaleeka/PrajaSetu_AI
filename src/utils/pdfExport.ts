import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

/**
 * Generates a PDF preserving Telugu Unicode glyph shaping by rendering an isolated
 * hex-styled print surface via the browser's text engine into a multi-page jsPDF document.
 * Falls back cleanly to window.print() if canvas rasterization is unavailable.
 */
export async function downloadComplaintDraftPdf(params: {
  title: string;
  englishDraft: string;
  teluguDraft: string;
}): Promise<void> {
  const { title, englishDraft, teluguDraft } = params;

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
    marginBottom: '24px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  });
  header.appendChild(
    makeEl(
      'div',
      { fontSize: '18px', fontWeight: '700', color: '#102A43', letterSpacing: '-0.01em' },
      'PrajaSetu AI — Formal Complaint Draft'
    )
  );
  header.appendChild(
    makeEl(
      'div',
      { fontSize: '11px', color: '#64748B' },
      new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date())
    )
  );
  container.appendChild(header);

  const meta = makeEl(
    'p',
    { fontSize: '11px', color: '#64748B', marginBottom: '20px', marginTop: '0' },
    `Category: ${title}. Please review and replace all bracketed placeholders [like this] with your verified details before submitting to an official authority.`
  );
  container.appendChild(meta);

  const addSection = (heading: string, body: string, isTelugu: boolean) => {
    const section = makeEl('div', {
      marginBottom: '26px',
      border: '1px solid #CBD5E1',
      borderRadius: '6px',
      padding: '20px 24px',
      backgroundColor: '#FFFFFF',
    });
    section.appendChild(
      makeEl(
        'h2',
        {
          fontSize: '13px',
          fontWeight: '700',
          color: '#102A43',
          marginTop: '0',
          marginBottom: '12px',
          paddingBottom: '8px',
          borderBottom: '1px solid #E2E8F0',
        },
        heading
      )
    );
    section.appendChild(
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
        body
      )
    );
    container.appendChild(section);
  };

  addSection('English Complaint Draft', englishDraft, false);
  addSection('తెలుగు ఫిర్యాదు నమూనా (Telugu Complaint Draft)', teluguDraft, true);

  container.appendChild(
    makeEl(
      'p',
      { fontSize: '10px', color: '#64748B', marginTop: '12px', marginBottom: '0' },
      'Disclaimer: PrajaSetu AI provides general legal information and procedural first-aid assistance. It does not replace a qualified lawyer, police authority, or formal legal advice.'
    )
  );

  document.body.appendChild(container);

  try {
    if (document.fonts && document.fonts.ready) {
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
      img.onerror = () => reject(new Error('Failed to render rendered draft image'));
      img.src = dataUrl;
    });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (img.height * imgWidth) / img.width;

    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(dataUrl, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 2) {
      position -= pageHeight;
      pdf.addPage();
      pdf.addImage(dataUrl, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    const safeSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'complaint';
    pdf.save(`prajasetu-${safeSlug}-draft.pdf`);
  } catch {
    window.print();
  } finally {
    document.body.removeChild(container);
  }
}
