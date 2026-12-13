// ====== KONFIGURASI SUPABASE (ganti dengan milik Anda) ======
const SUPABASE_URL = 'https://yvgakseboiutnflyxdtq.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl2Z2Frc2Vib2l1dG5mbHl4ZHRxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxMTg1NDIsImV4cCI6MjExMjY5NDU0Mn0.yDQgTbUD9lLYVWkkJetWkJ2EPLOLJSPMmU2HuUrfObs';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = s => document.querySelector(s);
const rp = n => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let products = [];
let cart = [];   // {id, name, price, qty, stock}
let user = null;

// ====== AUTH ======
async function login() {
  $('#loginMsg').textContent = '';
  const { data, error } = await db.auth.signInWithPassword({
    email: $('#email').value.trim(), password: $('#password').value
  });
  if (error) return $('#loginMsg').textContent = 'Login gagal: ' + error.message;
  user = data.user; startApp();
}
async function logout() { await db.auth.signOut(); location.reload(); }

async function startApp() {
  $('#loginView').hidden = true; $('#appView').hidden = false;
  $('#userInfo').textContent = user.email;
  $('#repDate').value = new Date().toISOString().slice(0, 10);
  await loadProducts();
  $('#search').focus();
}

// ====== PRODUK ======
async function loadProducts() {
  const { data, error } = await db.from('products').select('*').order('name');
  if (error) return alert('Gagal memuat produk: ' + error.message);
  products = data; renderProducts(); renderProductTable();
}

function renderProducts() {
  const q = $('#search').value.toLowerCase();
  const list = products.filter(p => p.name.toLowerCase().includes(q) || p.barcode.includes(q));
  $('#productGrid').innerHTML = list.map(p => `
    <button class="item ${p.stock <= 0 ? 'empty' : ''}" data-id="${p.id}">
      <b>${esc(p.name)}</b><small>${esc(p.category)} • stok ${p.stock}</small>
      <div class="price">${rp(p.price)}</div>
    </button>`).join('') || '<p>Produk tidak ditemukan.</p>';
}

function renderProductTable() {
  $('#prodBody').innerHTML = products.map(p => `
    <tr><td>${esc(p.barcode)}</td><td>${esc(p.name)}</td><td>${esc(p.category)}</td>
    <td>${rp(p.price)}</td><td>${p.stock}</td>
    <td><button class="btn small" data-edit="${p.id}">Edit</button>
        <button class="btn small" data-del="${p.id}">Hapus</button></td></tr>`).join('');
}

async function saveProduct() {
  const row = {
    barcode: $('#pBarcode').value.trim(), name: $('#pName').value.trim(),
    category: $('#pCat').value.trim(), price: +$('#pPrice').value, stock: +$('#pStock').value
  };
  if (!row.barcode || !row.name || row.price < 0) return $('#prodMsg').textContent = 'Lengkapi barcode, nama, dan harga.';
  const id = $('#pId').value;
  const { error } = id ? await db.from('products').update(row).eq('id', id)
                       : await db.from('products').insert(row);
  $('#prodMsg').textContent = error ? error.message : '';
  if (!error) { ['pId','pBarcode','pName','pCat','pPrice','pStock'].forEach(i => $('#' + i).value = ''); loadProducts(); }
}

// ====== KERANJANG ======
function addToCart(p) {
  const found = cart.find(i => i.id === p.id);
  if (found) { if (found.qty < p.stock) found.qty++; else alert('Stok tidak cukup'); }
  else if (p.stock > 0) cart.push({ id: p.id, name: p.name, price: p.price, qty: 1, stock: p.stock });
  renderCart();
}
function changeQty(id, d) {
  const it = cart.find(i => i.id === id); if (!it) return;
  it.qty += d;
  if (it.qty > it.stock) { it.qty = it.stock; alert('Stok tidak cukup'); }
  if (it.qty <= 0) cart = cart.filter(i => i.id !== id);
  renderCart();
}
const cartTotal = () => cart.reduce((s, i) => s + i.price * i.qty, 0);

function renderCart() {
  $('#cartBody').innerHTML = cart.map(i => `
    <tr><td>${esc(i.name)}<br><small>${rp(i.price)}</small></td>
    <td><span class="qty"><button data-q="-1" data-id="${i.id}">−</button>${i.qty}
        <button data-q="1" data-id="${i.id}">+</button></span></td>
    <td>${rp(i.price * i.qty)}</td>
    <td><button class="btn small" data-rm="${i.id}">✕</button></td></tr>`).join('');
  const total = cartTotal();
  $('#total').textContent = rp(total);
  $('#tax').textContent = rp(Math.round(total * 11 / 111));
  updateChange();
}
function updateChange() {
  const c = (+$('#paid').value || 0) - cartTotal();
  $('#change').textContent = rp(c > 0 ? c : 0);
}

// ====== PEMBAYARAN (RPC atomik) ======
async function pay() {
  $('#payMsg').textContent = '';
  if (!cart.length) return $('#payMsg').textContent = 'Keranjang kosong.';
  const total = cartTotal(), method = $('#method').value;
  const paid = method === 'tunai' ? +$('#paid').value : total;
  if (paid < total) return $('#payMsg').textContent = 'Uang diterima kurang.';
  $('#btnPay').disabled = true;
  const { data, error } = await db.rpc('checkout', {
    p_items: cart.map(i => ({ id: i.id, qty: i.qty })), p_paid: paid, p_method: method
  });
  $('#btnPay').disabled = false;
  if (error) return $('#payMsg').textContent = error.message;
  showReceipt(data, paid, method);
  cart = []; $('#paid').value = ''; renderCart(); loadProducts();
}

function showReceipt(r, paid, method) {
  const line = '-'.repeat(32);
  const items = cart.map(i => `${i.name.slice(0, 18).padEnd(18)} ${String(i.qty).padStart(2)}x ${String(i.price * i.qty).padStart(9)}`).join('\n');
  $('#receiptText').textContent =
`      KASIR MINI MARKET
${line}
${r.invoice_no}
${new Date().toLocaleString('id-ID')}
Kasir: ${user.email}
${line}
${items}
${line}
TOTAL     : ${rp(r.total)}
BAYAR (${method}): ${rp(paid)}
KEMBALI   : ${rp(r.change)}
${line}
   Terima kasih sudah berbelanja`;
  $('#receipt').showModal();
}

// ====== LAPORAN ======
async function loadReport() {
  const d = $('#repDate').value;
  const { data, error } = await db.from('transactions').select('*')
    .gte('created_at', d + 'T00:00:00+07:00').lte('created_at', d + 'T23:59:59+07:00')
    .order('created_at', { ascending: false });
  if (error) return alert(error.message);
  $('#repBody').innerHTML = data.map(t => `<tr><td>${esc(t.invoice_no)}</td>
    <td>${new Date(t.created_at).toLocaleTimeString('id-ID')}</td><td>${esc(t.method)}</td><td>${rp(t.total)}</td></tr>`).join('');
  $('#repTotal').textContent = `${data.length} transaksi • Omzet ${rp(data.reduce((s, t) => s + +t.total, 0))}`;
}

// ====== EVENT ======
$('#btnLogin').onclick = login;
$('#password').onkeydown = e => e.key === 'Enter' && login();
$('#btnLogout').onclick = logout;
$('#btnPay').onclick = pay;
$('#btnClear').onclick = () => { cart = []; renderCart(); };
$('#paid').oninput = updateChange;
$('#btnSaveProduct').onclick = saveProduct;
$('#btnReport').onclick = loadReport;
$('#search').oninput = renderProducts;
$('#search').onkeydown = e => {          // scanner barcode biasanya mengirim Enter
  if (e.key !== 'Enter') return;
  const q = e.target.value.trim();
  const p = products.find(x => x.barcode === q) || (products.filter(x => x.name.toLowerCase().includes(q.toLowerCase()))[0]);
  if (p) { addToCart(p); e.target.value = ''; renderProducts(); }
};
$('#productGrid').onclick = e => {
  const b = e.target.closest('[data-id]'); if (b) addToCart(products.find(p => p.id == b.dataset.id));
};
$('#cartBody').onclick = e => {
  const t = e.target;
  if (t.dataset.q) changeQty(+t.dataset.id, +t.dataset.q);
  if (t.dataset.rm) { cart = cart.filter(i => i.id != t.dataset.rm); renderCart(); }
};
$('#prodBody').onclick = async e => {
  const t = e.target;
  if (t.dataset.edit) {
    const p = products.find(x => x.id == t.dataset.edit);
    $('#pId').value = p.id; $('#pBarcode').value = p.barcode; $('#pName').value = p.name;
    $('#pCat').value = p.category; $('#pPrice').value = p.price; $('#pStock').value = p.stock;
  }
  if (t.dataset.del && confirm('Hapus produk ini?')) {
    const { error } = await db.from('products').delete().eq('id', t.dataset.del);
    if (error) alert('Tidak bisa dihapus (sudah dipakai transaksi): ' + error.message); else loadProducts();
  }
};
document.querySelectorAll('.tab').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
  ['kasir', 'produk', 'laporan'].forEach(n => $('#tab-' + n).hidden = n !== b.dataset.tab);
  if (b.dataset.tab === 'laporan') loadReport();
});

// Auto-login bila sesi masih aktif
db.auth.getSession().then(({ data }) => { if (data.session) { user = data.session.user; startApp(); } });
