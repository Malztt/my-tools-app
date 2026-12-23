import { createRoot } from 'react-dom/client'
import './desktopBridge.js'
import './tools/pdfWorkerSetup.js'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <App />,
)
