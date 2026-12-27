// Origem de vendor/libs.js. Para gerar de novo: npm install && npm run vendor
export { initializeApp } from 'firebase/app';
export { getDatabase, ref, onValue, runTransaction, onDisconnect, set, goOffline, goOnline } from 'firebase/database';
export { html, svg, render, nothing } from 'lit-html';
export { keyed } from 'lit-html/directives/keyed.js';
export { default as qrcode } from 'qrcode-generator';
