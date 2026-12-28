import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { cleanExpiredImports } from './features/plan-editor/import/batch/browser'

const sweep = () => void cleanExpiredImports().catch(() => {})
sweep()
window.setInterval(sweep, 24 * 60 * 60 * 1000)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
