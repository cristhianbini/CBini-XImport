import { orderTotal } from './pricing.js';

const $ = (id) => document.getElementById(id);
const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
function render() { $('total').textContent = `Total: ${fmt(orderTotal($('qty').value, $('price').value, $('coupon').value))}`; }
for (const id of ['qty', 'price', 'coupon']) $(id).addEventListener('input', render);
render();
fetch('./build.json').then((r) => r.json()).then((b) => { $('build').textContent = `versão ${b.version} · build ${b.builtAt}`; }).catch(() => {});
