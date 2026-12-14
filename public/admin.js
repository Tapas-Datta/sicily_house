'use strict';
let content, isSetup = false;
const view = $('#view'), editor = $('#editor');

/* ---------- sign in ---------- */
async function boot() {
  const s = await api('session');
  isSetup = s.setup;
  $('#auth').hidden = s.loggedIn; $('#shell').hidden = !s.loggedIn;
  $('#authHelp').textContent = isSetup ? 'First time here: create your admin password (at least 8 characters).' : 'Enter your admin password.';
  if (s.loggedIn) route();
}
$('#authForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#authError').textContent = '';
  try { await api(isSetup ? 'setup' : 'login', 'POST', { password: $('#password').value }); $('#password').value = ''; await boot(); }
  catch (err) { $('#authError').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await api('logout', 'POST', {}); boot(); });

async function guard(fn) {
  try { await fn(); }
  catch (err) { showToast(err.message); if (err.message === 'Please sign in.') { editor.close(); boot(); } }
}

/* ---------- photos ---------- */
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(file.name + ': please use JPG, PNG or WebP (not HEIC).');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise(done => canvas.toBlob(done, 'image/jpeg', .85));
}
const upload = async file => (await api('upload', 'POST', await shrink(file))).url;

function dropZone(el, onFiles, multiple) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp'; input.multiple = multiple; input.hidden = true;
  el.after(input);
  el.addEventListener('click', () => input.click());
  el.addEventListener('keydown', e => { if (e.key === 'Enter') input.click(); });
  input.addEventListener('change', () => { onFiles([...input.files]); input.value = ''; });
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
}

/* ---------- rooms and offers ---------- */
const FIELDS = {
  rooms: [['name','Room name'],['tag','Label on photo'],['price','Price per night (€)','number'],['units','How many of these rooms','number'],['guests','Max guests','number'],['size','Size'],['stepFree','Step-free access'],['desc','Description','area']],
  offers: [['name','Offer name'],['tag','Label on photo'],['price','Price text'],['desc','Description','area']]
};
const field = (key, label, type, value) => type === 'area'
  ? `<label class="wide">${label}<textarea name="${key}" rows="3">${esc(value)}</textarea></label>`
  : `<label>${label}<input name="${key}" type="${type || 'text'}" ${type === 'number' ? 'min="0" required' : ''} ${key === 'name' ? 'required' : ''} value="${esc(value)}"></label>`;

async function saveList(kind, list) { content[kind] = await api('content/' + kind, 'PUT', { value: list }); }

function listView(kind) {
  const one = kind === 'rooms' ? 'room' : 'offer';
  view.innerHTML = `<div class="head"><h1>${kind === 'rooms' ? 'Rooms <em>& photos</em>' : 'Offers'}</h1><button class="btn" id="add">+ Add ${one}</button></div><div class="grid">${content[kind].map((x, i) => {
    const img = kind === 'rooms' ? x.photos[0]?.url : x.img;
    return `<div class="card">${img ? `<img class="cover" src="${esc(img)}" alt="">` : '<div class="noimg"></div>'}<h3>${esc(x.name)}</h3><p class="muted">${kind === 'rooms' ? `€${x.price} / night · ${x.photos.length} photo(s)` : esc(x.price)} ${x.visible ? '' : '· <b>Hidden</b>'}</p><div class="row"><button class="btn small" data-act="edit" data-i="${i}">Edit</button><button class="btn small ghost" data-act="toggle" data-i="${i}">${x.visible ? 'Hide' : 'Show'}</button><button class="btn small ghost" data-act="up" data-i="${i}" aria-label="Move earlier">↑</button><button class="btn small red" data-act="delete" data-i="${i}">Delete</button></div></div>`;
  }).join('') || '<p>Nothing here yet.</p>'}</div>`;
  $('#add').onclick = () => edit(kind, -1);
  view.querySelectorAll('[data-act]').forEach(b => b.onclick = () => guard(async () => {
    const i = Number(b.dataset.i), list = structuredClone(content[kind]), act = b.dataset.act;
    if (act === 'edit') return edit(kind, i);
    if (act === 'delete') { if (!confirm(`Delete "${list[i].name}" and its uploaded photos? This cannot be undone.`)) return; list.splice(i, 1); }
    if (act === 'toggle') list[i].visible = !list[i].visible;
    if (act === 'up') { if (!i) return; [list[i - 1], list[i]] = [list[i], list[i - 1]]; }
    await saveList(kind, list); listView(kind); showToast('Saved');
  }));
}

function edit(kind, index) {
  const item = index < 0 ? { name: '', tag: '', desc: '', price: kind === 'rooms' ? 100 : '', units: 1, guests: 2, size: '', stepFree: 'No', visible: true, photos: [], img: '' } : structuredClone(content[kind][index]);
  let photos = kind === 'rooms' ? item.photos : (item.img ? [{ url: item.img }] : []);
  const many = kind === 'rooms';
  editor.innerHTML = `<form class="form"><h2 class="wide">${index < 0 ? 'Add' : 'Edit'} ${many ? 'room' : 'offer'}</h2>${FIELDS[kind].map(f => field(f[0], f[1], f[2], item[f[0]])).join('')}<div class="wide"><div class="drop" tabindex="0" id="drop"><b>${many ? 'Drop room photos here or click to choose' : 'Drop a photo here or click to choose'}</b><br><span class="muted">JPG, PNG or WebP. Large photos are resized automatically.</span></div><div class="photos" id="photos"></div></div><label class="check wide"><input type="checkbox" name="visible" ${item.visible ? 'checked' : ''}> Show on website</label><div class="row wide"><button class="btn" id="save">Save</button><button type="button" class="btn ghost" id="cancel">Cancel</button></div></form>`;
  const draw = () => {
    $('#photos').innerHTML = photos.map((p, i) => `<div class="photo"><img src="${esc(p.url)}" alt="">${many ? `<input data-cap="${i}" placeholder="Describe this photo" value="${esc(p.caption)}"><div class="row">${i ? `<button type="button" class="btn small ghost" data-main="${i}">Make main</button><button type="button" class="btn small ghost" data-left="${i}" aria-label="Move left">←</button>` : '<b>Main photo</b>'}<button type="button" class="btn small red" data-del="${i}">Remove</button></div>` : `<button type="button" class="btn small red" data-del="${i}">Remove</button>`}</div>`).join('');
  };
  draw();
  $('#photos').oninput = e => { if (e.target.dataset.cap) photos[e.target.dataset.cap].caption = e.target.value; };
  $('#photos').onclick = e => {
    const d = e.target.dataset;
    if (d.del) photos.splice(Number(d.del), 1);
    else if (d.main) photos.unshift(...photos.splice(Number(d.main), 1));
    else if (d.left) { const i = Number(d.left); [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]]; }
    else return;
    draw();
  };
  dropZone($('#drop'), files => guard(async () => {
    $('#save').disabled = true;
    try {
      for (const file of many ? files : files.slice(0, 1)) {
        showToast('Uploading ' + file.name + '…');
        const photo = { url: await upload(file), caption: '' };
        if (many) photos.push(photo); else photos = [photo];
        draw();
      }
      showToast('Uploaded. Click Save to publish.');
    } finally { $('#save').disabled = false; }
  }), many);
  $('#cancel').onclick = () => editor.close();
  editor.querySelector('form').onsubmit = e => {
    e.preventDefault();
    guard(async () => {
      const data = new FormData(e.target);
      FIELDS[kind].forEach(f => item[f[0]] = data.get(f[0]));
      item.visible = data.has('visible');
      if (many) item.photos = photos; else item.img = photos[0]?.url || '';
      const list = structuredClone(content[kind]);
      if (index < 0) list.push(item); else list[index] = item;
      await saveList(kind, list); editor.close(); listView(kind); showToast('Saved. Refresh the website to see it.');
    });
  };
  editor.showModal();
}

/* ---------- website text and images ---------- */
function contentView() {
  const labels = { hotelName: 'Hotel name', heroEyebrow: 'Small line above headline', heroTitle: 'Headline', heroAccent: 'Headline, gold part', heroText: 'Text under headline', heroImage: 'Main banner photo', introText: 'Introduction', poolImage: 'Relax section photo', diningImage: 'Dining photo', coastImage: 'Experiences photo', email: 'Email', phone: 'Phone', address: 'Address' };
  const s = { ...content.settings }; delete s.hotelName;
  view.innerHTML = `<h1>Website <em>content</em></h1><form class="card form">${Object.keys(s).map(k => k.endsWith('Image')
    ? `<div class="photo"><b>${labels[k]}</b><img data-preview="${k}" src="${esc(s[k])}" alt=""><button type="button" class="btn small ghost" data-change="${k}">Change photo</button></div>`
    : field(k, labels[k] || k, /Text$/.test(k) ? 'area' : 'text', s[k])).join('')}<div class="wide"><button class="btn">Save changes</button></div></form>`;
  view.querySelectorAll('[data-change]').forEach(button => {
    const hidden = document.createElement('div'); hidden.hidden = true; button.after(hidden);
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp'; input.hidden = true; button.after(input);
    button.onclick = () => input.click();
    input.onchange = () => guard(async () => { const k = button.dataset.change; s[k] = await upload(input.files[0]); view.querySelector(`[data-preview="${k}"]`).src = s[k]; showToast('Uploaded. Click Save changes.'); });
  });
  view.querySelector('form').onsubmit = e => {
    e.preventDefault();
    guard(async () => { new FormData(e.target).forEach((v, k) => s[k] = v); content.settings = await api('content/settings', 'PUT', { value: s }); showToast('Saved'); });
  };
}

/* ---------- bookings, requests, dashboard ---------- */
async function tableView(kind) {
  const rows = await api(kind), bookings = kind === 'bookings';
  const key = bookings ? 'ref' : 'id';
  const states = bookings ? ['Confirmed (demo)', 'Checked in', 'Checked out', 'Cancelled'] : ['New', 'In progress', 'Done'];
  view.innerHTML = `<div class="head"><h1>${bookings ? 'Bookings' : 'Guest <em>requests</em>'}</h1><input id="filter" placeholder="Search…" style="max-width:240px"></div><div class="table"><table><thead><tr><th>${bookings ? 'Reference' : 'Type'}</th><th>Guest</th><th>${bookings ? 'Stay' : 'Details'}</th>${bookings ? '<th>Total</th>' : ''}<th>Status</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(bookings ? r.ref : r.type)}</b></td><td>${esc(r.name)}<br><span class="muted">${esc(r.email)}</span></td><td>${bookings ? `${esc(r.room)}<br>${esc(r.checkin)} → ${esc(r.checkout)} · ${r.guests} guest(s)<br><span class="muted">${esc(r.extras)}</span>` : esc(r.details || '—')}</td>${bookings ? `<td>€${r.total}</td>` : ''}<td><select data-id="${esc(r[key])}" aria-label="Status">${states.map(x => `<option ${x === r.status ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td><button class="btn small red" data-del="${esc(r[key])}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6">Nothing yet.</td></tr>'}</tbody></table></div>`;
  $('#filter').oninput = e => view.querySelectorAll('tbody tr').forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
  view.querySelectorAll('select[data-id]').forEach(s => s.onchange = () => guard(async () => { await api(`${kind}/${s.dataset.id}`, 'PUT', { status: s.value }); showToast('Status updated'); }));
  view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => guard(async () => { if (!confirm('Delete this permanently?')) return; await api(`${kind}/${b.dataset.del}`, 'DELETE'); await tableView(kind); }));
}

async function dashboard() {
  const [bookings, requests] = await Promise.all([api('bookings'), api('requests')]);
  const live = bookings.filter(b => b.status !== 'Cancelled');
  const stat = (label, value) => `<div class="card stat"><span class="muted">${label}</span><b>${value}</b></div>`;
  view.innerHTML = `<h1>Welcome <em>back</em></h1><div class="grid">${stat('Active bookings', live.length)}${stat('Booking value (demo)', '€' + live.reduce((n, b) => n + b.total, 0))}${stat('New requests', requests.filter(r => r.status === 'New').length)}${stat('Room types', content.rooms.length)}</div><h2>Latest bookings</h2><div class="table"><table><tbody>${bookings.slice(0, 5).map(b => `<tr><td><b>${esc(b.ref)}</b></td><td>${esc(b.name)}</td><td>${esc(b.room)}</td><td>${esc(b.checkin)}</td><td>€${b.total}</td></tr>`).join('') || '<tr><td>No bookings yet.</td></tr>'}</tbody></table></div>`;
}

function route() {
  guard(async () => {
    const page = location.hash.slice(1) || 'dashboard';
    document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.hash === '#' + page));
    content = await api('content');
    if (page === 'rooms' || page === 'offers') listView(page);
    else if (page === 'content') contentView();
    else if (page === 'bookings' || page === 'requests') await tableView(page);
    else await dashboard();
  });
}
addEventListener('hashchange', () => { if (!$('#shell').hidden) route(); });
guard(boot);
