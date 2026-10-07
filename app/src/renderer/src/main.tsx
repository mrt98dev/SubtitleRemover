import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './i18n'
import './styles.css'

// Thả file ra ngoài dropzone không được làm cửa sổ điều hướng sang file đó.
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => e.preventDefault())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
