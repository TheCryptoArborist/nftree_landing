// Display only. This example never initiates a wallet action.
const example = document.getElementById('example');
function showSplit() {
  document.getElementById('projectFee').textContent = example.checked ? '2.75 SUI' : '3.75 SUI';
  document.getElementById('commission').textContent = example.checked ? '1 SUI' : '0 SUI';
}
example.addEventListener('change', showSplit);
window.addEventListener('pageshow', showSplit);
showSplit();
