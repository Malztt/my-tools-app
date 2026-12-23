import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Bundle pdf.worker locally into dist/ so every PDF tool works 100% offline
// from first boot without depending on unpkg.com or any external CDN.
pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { pdfjs };
