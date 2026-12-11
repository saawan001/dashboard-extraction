import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './app';
import './styles.css';

const root = document.getElementById('app');
if (!root) throw new Error('Folio root element is missing.');
createRoot(root).render(<StrictMode><HashRouter><App /></HashRouter></StrictMode>);
