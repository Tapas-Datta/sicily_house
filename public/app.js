'use strict';
let rooms = [], offers = [], settings = {};
const translations={en:{navRooms:'Rooms',navOffers:'Offers',navDining:'Dining & Spa',navExperiences:'Experiences',navEvents:'Events',navContact:'Contact',bookNow:'Book now'},it:{navRooms:'Camere',navOffers:'Offerte',navDining:'Ristorante & Spa',navExperiences:'Esperienze',navEvents:'Eventi',navContact:'Contatti',bookNow:'Prenota'},de:{navRooms:'Zimmer',navOffers:'Angebote',navDining:'Restaurant & Spa',navExperiences:'Erlebnisse',navEvents:'Events',navContact:'Kontakt',bookNow:'Buchen'}};

const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const photoOf = r => r.photos[0] ? r.photos[0].url : '';
const picture = (url, alt) => url ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy">` : '';

function render() {
  document.querySelectorAll('[data-c]').forEach(el => el.textContent = settings[el.dataset.c] || '');
  document.querySelectorAll('[data-bg]').forEach(el => {
    const url = settings[el.dataset.bg];
    if (!url) return;
    const shade = el.classList.contains('hero-image') ? 'linear-gradient(90deg,rgba(13,25,20,.62),rgba(13,25,20,.08)),' : '';
    el.style.backgroundImage = `${shade}url("${url}")`;
    el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center';
  });
  $('#roomCards').innerHTML = rooms.map(r => `<article class="hotel-card"><div class="card-photo" data-gallery="${r.id}">${r.tag ? `<span>${esc(r.tag)}</span>` : ''}${picture(photoOf(r), r.photos[0]?.caption || r.name)}<small>${r.photos.length} photo${r.photos.length === 1 ? '' : 's'}</small></div><div class="card-body"><h3>${esc(r.name)}</h3><p>${esc(r.desc)}</p><div class="card-actions"><button class="button button-dark button-small" data-room="${r.id}">Book this room</button><a class="card-action" href="#rooms" data-gallery="${r.id}">View photos ↗</a></div><div class="card-meta"><span>${esc(r.size)} · Up to ${r.guests} guests</span><b>€${r.price} / night</b></div></div></article>`).join('') || '<p class="muted">No rooms published yet.</p>';
  $('#roomCompare').innerHTML = rooms.map(r => `<tr><td>${esc(r.name)}</td><td>${r.guests}</td><td>${esc(r.size)}</td><td>${esc(r.stepFree)}</td><td>€${r.price}</td></tr>`).join('');
  $('#offerCards').innerHTML = offers.map(o => `<article class="hotel-card offer-card"><div class="card-photo">${o.tag ? `<span>${esc(o.tag)}</span>` : ''}${picture(o.img, o.name)}</div><div class="card-body"><h3>${esc(o.name)}</h3><p>${esc(o.desc)}</p><div class="card-meta"><span>Sample offer</span><b>${esc(o.price)}</b></div><a class="card-action" href="#request" data-request="${esc(o.name)}">Enquire about this offer ↗</a></div></article>`).join('');
}

const modal = $('#modal');
function openModal(html) { $('#modalBody').innerHTML = html; if (!modal.open) modal.showModal(); }
$('.modal-close').addEventListener('click', () => modal.close());
modal.addEventListener('click', e => { if (e.target === modal) modal.close(); });

function openGallery(id, index = 0) {
  const r = rooms.find(x => x.id === id);
  if (!r || !r.photos.length) return showToast('No photos for this room yet.');
  const p = r.photos[index];
  openModal(`<h3>${esc(r.name)}</h3><img class="gallery-main" src="${esc(p.url)}" alt="${esc(p.caption || r.name)}"><p class="muted">${esc(p.caption)}</p><div class="thumbs">${r.photos.map((x, i) => `<button class="${i === index ? 'on' : ''}" data-photo="${i}" data-of="${r.id}" aria-label="Photo ${i + 1}"><img src="${esc(x.url)}" alt=""></button>`).join('')}</div>`);
}

/* ---------- booking ---------- */
const stay = () => ({ checkin: $('#checkin').value, checkout: $('#checkout').value, guests: Number($('#guests').value) });
const ticket = b => `<div class="ticket"><b>${esc(b.ref)} · ${esc(b.status)}</b><br>Guest: ${esc(b.name)}<br>Room: ${esc(b.room)}<br>Dates: ${esc(b.checkin)} to ${esc(b.checkout)} · ${b.guests} guest(s)<br>Extras: ${esc(b.extras || 'None')}<br><b>Total: €${b.total}</b><br>Sample flexible rate: free cancellation until 7 days before arrival. No payment taken.</div>`;

async function search(preferred) {
  try {
    const query = stay();
    const result = await api('availability', 'POST', query);
    const list = result.rooms.sort((a, b) => (b.id === preferred) - (a.id === preferred));
    openModal(`<h3>Available rooms</h3><p class="muted">${esc(query.checkin)} to ${esc(query.checkout)} · ${result.nights} night(s) · ${query.guests} guest(s)</p>${list.map(r => `<div class="choice"><span><b>${esc(r.name)}</b><br>€${r.total} total</span><button class="button button-dark button-small" data-pick="${r.id}">Select</button></div>`).join('') || '<p>No room is free for these dates. Try other dates or fewer guests.</p>'}`);
  } catch (err) { showToast(err.message); }
}

function bookingForm(roomId) {
  const r = rooms.find(x => x.id === roomId), s = stay();
  openModal(`<h3>${esc(r.name)}</h3><p class="muted">${esc(s.checkin)} to ${esc(s.checkout)} · ${s.guests} guest(s)</p><form id="confirmForm" class="panel-form"><label>Your name<input name="name" required></label><label>Email<input name="email" type="email" required></label><label>Extras (optional)<input name="extras" placeholder="Spa, transfer, late checkout..."></label><button class="button button-dark">Confirm demo booking</button><p class="muted">Demo only. Do not enter real personal or payment data.</p></form>`);
  $('#confirmForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.target));
    try {
      const b = await api('book', 'POST', { ...s, ...form, roomId });
      openModal(`<h3>You're booked</h3>${ticket(b)}<p class="muted">Keep your reference. Find it any time under “My booking”.</p>`);
    } catch (err) { showToast(err.message); }
  });
}

function setDefaultDates() {
  const t = today(), start = addDays(t, 14);
  $('#checkin').min = t; $('#checkin').value = start;
  $('#checkout').min = addDays(start, 1); $('#checkout').value = addDays(start, 2);
}
$('#checkin').addEventListener('change', () => { const next = addDays($('#checkin').value, 1); $('#checkout').min = $('#checkout').value = next; });
$('#bookingForm').addEventListener('submit', e => { e.preventDefault(); search(); });

$('#lookupForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { $('#lookupResult').innerHTML = ticket(await api('lookup', 'POST', { ref: $('#bookingRef').value, email: $('#bookingEmail').value })); }
  catch (err) { $('#lookupResult').textContent = err.message + ' Sample: SH-2027-1042 and guest@example.com.'; }
});
$('#requestForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  try {
    await api('requests', 'POST', { type: $('#requestType').value, name: $('#requestName').value, email: $('#requestEmail').value, details: $('#requestDetails').value, marketing: $('#marketingConsent').checked });
    $('#requestResult').textContent = 'Thank you. Your request has reached the staff admin panel. No email was sent.';
    form.reset();
  } catch (err) { $('#requestResult').textContent = err.message; }
});

document.addEventListener('click', e => {
  const thumb = e.target.closest('[data-photo]');
  if (thumb) return openGallery(thumb.dataset.of, Number(thumb.dataset.photo));
  const gallery = e.target.closest('[data-gallery]');
  if (gallery) { e.preventDefault(); return openGallery(gallery.dataset.gallery); }
  const room = e.target.closest('[data-room]');
  if (room) return search(room.dataset.room);
  const pick = e.target.closest('[data-pick]');
  if (pick) return bookingForm(pick.dataset.pick);
  const req = e.target.closest('[data-request]');
  if (req) {
    e.preventDefault();
    const val = req.dataset.request.toLowerCase();
    const map = { meeting: 'Meeting enquiry', wedding: 'Wedding enquiry', job: 'Job application', gift: 'Gift voucher', spa: 'Spa treatment', table: 'Restaurant table', checkout: 'Late checkout' };
    const key = Object.keys(map).find(k => val.includes(k));
    $('#requestType').value = key ? map[key] : 'Other';
    if (!key) $('#requestDetails').value = 'Enquiry about: ' + req.dataset.request;
    $('#request').scrollIntoView({ behavior: 'smooth' });
  }
});

$('#language').addEventListener('change', e => { const dict = translations[e.target.value] || translations.en; document.documentElement.lang = e.target.value; document.querySelectorAll('[data-i18n]').forEach(el => el.textContent = dict[el.dataset.i18n]); showToast('Navigation language changed. Full translation is a future step.'); });
$('#mobileMenu').addEventListener('click', () => $('#mainNav').classList.toggle('open'));
$('#mainNav').addEventListener('click', e => { if (e.target.tagName === 'A') $('#mainNav').classList.remove('open'); });
$('#chatLauncher').addEventListener('click', () => { $('#chatPanel').hidden = false; $('#chatText').focus(); });
$('#closeChat').addEventListener('click', () => $('#chatPanel').hidden = true);
addEventListener('scroll', () => $('.site-header').classList.toggle('scrolled', scrollY > 30), { passive: true });
addEventListener('hashchange', () => { if (location.hash === '#privacy') showToast('Privacy and cookie policy placeholder. Add reviewed legal text before public use.'); });

/* ---------- assistant: guided booking + help ---------- */
function addChat(text,who,links=[]){
 const el=document.createElement('div');el.className='chat-bubble '+who;
 const copy=document.createElement('p');copy.textContent=text;copy.style.margin='0';el.appendChild(copy);
 if(links.length){const list=document.createElement('div');list.className='chat-links';links.forEach(item=>{const a=document.createElement('a');a.href=item.url;a.textContent=item.label;a.target='_blank';a.rel='noopener noreferrer';list.appendChild(a)});el.appendChild(list)}
 $('#chatMessages').appendChild(el);$('#chatMessages').scrollTop=$('#chatMessages').scrollHeight;
}
function assistantReply(question){
 const s=question.toLowerCase();
 const google=q=>'https://www.google.com/search?q='+encodeURIComponent(q);
 const images=q=>'https://www.google.com/search?tbm=isch&q='+encodeURIComponent(q);
 const links=[];
 let answer='I am the Sicily House AI demo assistant. I can guide you around the hotel, show sample room photos and share useful external links. I cannot access live hotel systems or verify real-time availability.';
 if(/photo|picture|image|show me|see.*(room|suite)|room.*(photo|picture)/i.test(s)){
   if(/room|suite|bedroom|hotel/i.test(s)){
     answer='Of course! Here are the sample room images used in this project. Select a room photo to view it larger, or open an image search for more visual inspiration.';
     rooms.forEach(r=>r.photos.forEach(p=>links.push({label:'View '+r.name+' photo',url:p.url})));
     links.push({label:'See more Sicily hotel room photos ↗',url:images('boutique hotel room Sicily Italy')});
   }else{
     const topic=question.replace(/\b(show|me|some|a|an|the|photo|photos|picture|pictures|image|images|of|please|can you|i want to see)\b/gi,'').trim()||'Sicily Italy';
     answer='Here are image results for “'+topic+'”. Open the image search link to browse photos. External images are not hosted or verified by this demo.';
     links.push({label:'See pictures: '+topic+' ↗',url:images(topic)});
   }
 }else if(/sicily|attraction|things to do|places to visit|excursion|guide|etna|taormina|palermo|catania/i.test(s)){
   answer='Explore Sicily with these external resources. They open in a new tab so you can browse current photos, maps and visitor information.';
   links.push({label:'Official Visit Sicily tourism website ↗',url:'https://www.visitsicily.info/en/'});
   links.push({label:'Find places on Google Maps ↗',url:'https://www.google.com/maps/search/'+encodeURIComponent(question+' Sicily Italy')});
   links.push({label:'See photos of Sicily ↗',url:images(question+' Sicily Italy')});
 }else if(/menu|food|restaurant|eat|dinner|lunch/i.test(s)){
   answer='The dining details in this hotel are sample content. Here are links to browse Sicilian food inspiration and local restaurants.';
   links.push({label:'Explore Sicilian food ↗',url:google('traditional Sicilian food dishes')});
   links.push({label:'Find restaurants in Sicily ↗',url:'https://www.google.com/maps/search/restaurants+in+Sicily/'});
   links.push({label:'View dining inspiration photos ↗',url:images('Sicilian restaurant food')});
 }else if(/map|direction|address|where are you|location/i.test(s)){
   answer='Sicily House is a fictional student project, so it has no real street address. You can explore the island using this map link.';
   links.push({label:'Open Sicily on Google Maps ↗',url:'https://www.google.com/maps/place/Sicily,+Italy/'});
 }else if(/room|june|availability|book|price|rate/i.test(s)){
   answer='Our sample rooms are ' + rooms.map(r => r.name + ' (€' + r.price + ')').join(', ') + ' per night. Type "book" and I will book one for you (demo).';
   links.push({label:'Browse rooms on this page ↗',url:location.href.split('#')[0]+'#rooms'});
   links.push({label:'View room photos ↗',url:images('boutique hotel room Sicily Italy')});
 }else if(/spa|wellness|massage|treatment/i.test(s)){
   answer='The Slow Spa Weekend is a sample package from €320. This project cannot make a real treatment reservation, but you can submit a demo request or browse spa inspiration.';
   links.push({label:'Request a spa treatment on this page ↗',url:location.href.split('#')[0]+'#request'});
   links.push({label:'See spa inspiration photos ↗',url:images('Sicily luxury hotel spa wellness')});
 }else if(/cancel|policy|refund/i.test(s)){
   answer='Sample flexible rate: free cancellation until 7 days before arrival. This is placeholder policy text only, not a real hotel policy. Always check the terms shown by a real booking provider.';
 }else if(/pay|payment|card/i.test(s)){
   answer='No payment is collected in this project. A hosted payment-provider checkout could be connected later; this demo never asks for or stores card details.';
 }else{
   answer='I can help with hotel rooms, photos, sample prices, spa, dining, local experiences and directions. For anything else, I can also give you a web search link so you can check current information yourself.';
   links.push({label:'Search the web for: '+question+' ↗',url:google(question)});
   links.push({label:'Find pictures for: '+question+' ↗',url:images(question)});
 }
 return {answer,links};
}

let flow = null;
function addChoices(labels) {
  const box = document.createElement('div'); box.className = 'chat-links';
  labels.forEach(label => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', () => { box.remove(); send(label); }); box.appendChild(b); });
  $('#chatMessages').appendChild(box); $('#chatMessages').scrollTop = $('#chatMessages').scrollHeight;
}
const say = text => addChat(text, 'bot');
async function bookingStep(q) {
  if (/^(cancel|stop)$/i.test(q)) { flow = null; return say('Booking stopped. Nothing was saved.'); }
  const d = flow.data;
  if (flow.step === 'checkin') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(q) || isNaN(Date.parse(q)) || q < today()) return say('Please type a future date like ' + addDays(today(), 14) + '.');
    d.checkin = q; flow.step = 'nights'; return say('How many nights? (1 to 30)');
  }
  if (flow.step === 'nights') {
    const n = parseInt(q, 10); if (!(n >= 1 && n <= 30)) return say('Please enter a number from 1 to 30.');
    d.checkout = addDays(d.checkin, n); flow.step = 'guests'; return say('How many guests?');
  }
  if (flow.step === 'guests') {
    d.guests = parseInt(q, 10);
    const found = await api('availability', 'POST', d);
    if (!found.rooms.length) { flow = null; return say('No room is free for that. Type "book" to try other dates.'); }
    flow.options = found.rooms; flow.step = 'room';
    say('These rooms are free:'); return addChoices(found.rooms.map(r => `${r.name} (€${r.total})`));
  }
  if (flow.step === 'room') {
    const r = flow.options.find(x => q.toLowerCase().includes(x.name.toLowerCase()));
    if (!r) return say('Please tap or type one of the room names.');
    d.roomId = r.id; flow.room = r; flow.step = 'name'; return say('What name is the booking for?');
  }
  if (flow.step === 'name') { d.name = q; flow.step = 'email'; return say('And your email? (use a test address)'); }
  if (flow.step === 'email') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q)) return say('That email does not look right. Please try again.');
    d.email = q; flow.step = 'confirm';
    say(`Please check: ${flow.room.name}, ${d.checkin} to ${d.checkout}, ${d.guests} guest(s), total €${flow.room.total}. Book it?`);
    return addChoices(['Yes, confirm', 'Cancel']);
  }
  if (!/^yes/i.test(q)) return say('Type "Yes, confirm" to book, or "Cancel".');
  const b = await api('book', 'POST', d); flow = null;
  say(`Booked (demo). Reference ${b.ref}: ${b.room}, ${b.checkin} to ${b.checkout}, total €${b.total}. No payment was taken. You can look it up under "My booking".`);
}
async function send(q) {
  addChat(q, 'user');
  try {
    if (flow) return await bookingStep(q);
    if (/\b(book|reserve|prenota|buchen)\b/i.test(q) && !/photo|picture|my booking/i.test(q)) { flow = { step: 'checkin', data: {} }; return say('I can book a demo stay for you. What is your check-in date? (YYYY-MM-DD). Type "cancel" at any time.'); }
    const result = assistantReply(q); addChat(result.answer, 'bot', result.links);
  } catch (err) { say(err.message); }
}
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); const q = $('#chatText').value.trim(); if (!q) return; $('#chatText').value = ''; send(q); });

async function start() {
  setDefaultDates();
  try {
    const data = await api('content');
    ({ settings, rooms, offers } = data);
    render();
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  } catch (err) { showToast(err.message); }
  const watch = new IntersectionObserver(list => list.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); watch.unobserve(x.target); } }), { threshold: .05 });
  document.querySelectorAll('.section-pad, .feature-image>div').forEach(el => { el.classList.add('reveal'); watch.observe(el); });
}
start();
