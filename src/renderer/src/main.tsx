import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ControlApp } from './ControlApp';
import { DaevanionApp } from './daevanion/DaevanionApp';
import './styles.css';

// The same page serves three windows: the transparent overlay, (with ?control) the ordinary taskbar window,
// and (with ?daevanion) the Daevanion optimizer.
const params = new URLSearchParams(window.location.search);
const root = document.getElementById('root');
if (root) {
  createRoot(root).render(<StrictMode>{params.has('daevanion') ? <DaevanionApp /> : params.has('control') ? <ControlApp /> : <App />}</StrictMode>);
}
