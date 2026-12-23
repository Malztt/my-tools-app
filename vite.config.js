import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Strip unused 23-26 MB ONNX Runtime WASM fallbacks emitted by Vite's static
// `new URL("ort-wasm-*.wasm", import.meta.url)` scan inside prebuilt dependencies.
// Both @huggingface/transformers and @imgly/background-removal load WASM on demand
// from CDN into the permanent Browser/WebView Cache API on first use, saving ~49 MB in Portable .exe.
function excludeOnnxWasmFromBundle() {
  return {
    name: 'exclude-onnx-wasm-from-bundle',
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/ort-wasm-.*\.wasm$/i.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), excludeOnnxWasmFromBundle()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          utils: ['file-saver', 'jszip'],
          pdf: ['pdfjs-dist', 'pdf-lib'],
          ui: ['lucide-react', '@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
        },
      },
    },
  },
})
