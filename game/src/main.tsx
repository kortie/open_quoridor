import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
// Fonts are bundled (not fetched from Google) so the offline app renders them in airplane mode.
import '@fontsource/im-fell-english/400.css'
import '@fontsource/im-fell-english-sc/400.css'
import '@fontsource/nanum-myeongjo/400.css'
import '@fontsource/nanum-myeongjo/700.css'
import './styles/globals.css'
import { OFFLINE } from './config'

// The app build is a single fixed screen: lock the document so nothing can scroll.
if (OFFLINE) document.documentElement.classList.add('app-mode')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
