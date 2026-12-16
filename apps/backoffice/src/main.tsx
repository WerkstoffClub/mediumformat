import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import './theme/tokens.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* Without useTransitions={false}, v7 moves the caret to the end when editing a search box bound to the URL (Inventory). */}
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")} useTransitions={false}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
