import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import type { ChromeLocale } from './i18n/chrome.ts';
import './style.css';

// 15 §2: run language is immutable — fixed per run via server-rendered meta,
// never switched in-app.
const locale: ChromeLocale =
  document.querySelector<HTMLMetaElement>('meta[name="run-locale"]')?.content === 'pl' ? 'pl' : 'en';
const baseUrl = document.querySelector<HTMLMetaElement>('meta[name="api-base"]')?.content ?? 'http://127.0.0.1:3000';
const token = document.querySelector<HTMLMetaElement>('meta[name="api-token"]')?.content ?? '';

const root = document.getElementById('root');
if (root) createRoot(root).render(<App locale={locale} baseUrl={baseUrl} token={token} />);
