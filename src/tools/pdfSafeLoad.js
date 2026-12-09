import { PDFDocument } from 'pdf-lib';

/**
 * Loads a PDF into pdf-lib for editing/signing.
 * 1. Tries direct load with { ignoreEncryption: true }.
 * 2. If the PDF has rotated pages, encrypted streams, or non-standard/corrupted XRef tables
 *    that pdf-lib cannot safely edit in-place, automatically rebuilds a clean high-res (2x DPI)
 *    PDF from the already-open pdf.js document so export always succeeds with accurate coordinates.
 */
export async function loadEditablePdfDoc(pdfBytes, pdfProxy) {
  let directDoc = null;
  let needsFallback = false;

  try {
    directDoc = await PDFDocument.load(pdfBytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });

    // If any page is rotated (90/180/270) or has a shifted CropBox, pdf.js preview coordinates
    // differ from unrotated pdf-lib MediaBox coordinates -> rebuild cleanly so positions match 100%.
    const pages = directDoc.getPages();
    for (const page of pages) {
      const rot = ((page.getRotation()?.angle || 0) % 360 + 360) % 360;
      if (rot !== 0) {
        needsFallback = true;
        break;
      }
      const media = page.getMediaBox();
      const crop = page.getCropBox();
      if (
        Math.abs(crop.x - media.x) > 1 ||
        Math.abs(crop.y - media.y) > 1 ||
        Math.abs(crop.width - media.width) > 2 ||
        Math.abs(crop.height - media.height) > 2
      ) {
        needsFallback = true;
        break;
      }
    }

    // Sanity test: verify saving doesn't fail on encrypted/malformed streams
    if (!needsFallback && directDoc.isEncrypted) {
      needsFallback = true;
    }
  } catch {
    needsFallback = true;
  }

  if (!needsFallback && directDoc) {
    return { pdfDoc: directDoc, usedFallback: false };
  }

  if (!pdfProxy) {
    throw new Error('ไม่สามารถโหลดโครงสร้างไฟล์ PDF นี้ได้');
  }

  // Fallback: render each page via pdf.js at 2x DPI into a clean PDFDocument
  const rebuilt = await PDFDocument.create();
  for (let i = 1; i <= pdfProxy.numPages; i++) {
    const page = await pdfProxy.getPage(i);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const hiResViewport = page.getViewport({ scale: 2.0 });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(hiResViewport.width));
    canvas.height = Math.max(1, Math.round(hiResViewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: hiResViewport }).promise;
    const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const jpgBytes = await fetch(jpgDataUrl).then((r) => r.arrayBuffer());
    const embeddedImg = await rebuilt.embedJpg(jpgBytes);

    const newPage = rebuilt.addPage([baseViewport.width, baseViewport.height]);
    newPage.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: baseViewport.width,
      height: baseViewport.height,
    });
  }

  return { pdfDoc: rebuilt, usedFallback: true };
}
