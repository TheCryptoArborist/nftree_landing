import { allocation, poolPrice } from './allocation.js';
import { suiPrice } from '../grove-market.js';
const example = document.getElementById('example');
function showSplit() {
  const split = allocation(poolPrice,example.checked);
  document.getElementById('projectFee').textContent = suiPrice(split.project);
  document.getElementById('commission').textContent = suiPrice(split.referral);
}
example.addEventListener('change', showSplit);
window.addEventListener('pageshow', showSplit);
showSplit();
