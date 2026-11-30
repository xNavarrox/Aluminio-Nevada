'use strict';
const $ = (selector, root = document) => root.querySelector(selector);
const app = $('#app');
const dialog = $('#dialog');
const tooltip = $('#context-tip');
const storageKey = 'sistema-gestion-vidrios-fase1-limpia-v1';
const pesos = new Intl.NumberFormat('es-MX', {style:'currency', currency:'MXN'});
const numberFormat = new Intl.NumberFormat('es-MX', {maximumFractionDigits:6});
const cash = cents => pesos.format((cents || 0) / 100);
const fmt = value => numberFormat.format(value);
const clean = value => String(value ?? '').trim();
const normalized = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const matches = (query, ...fields) => normalized(fields.flat().join(' ')).includes(normalized(query));
const dateISO = offset => {
  const date = new Date();
  date.setDate(date.getDate() + (offset || 0));
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
};
const dateMX = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date.split('-').reverse().join('/') : '—';
const pad = (value, size = 5) => String(value).padStart(size, '0');
const keyOf = array => array.reduce((max,item) => Math.max(max,item.id),0) + 1;
const byId = (array, id) => array.find(item => item.id === Number(id));
const sum = (array, value) => array.reduce((total, row) => total + value(row), 0);
const clone = value => JSON.parse(JSON.stringify(value));
const round = number => Math.round((number + Number.EPSILON) * 1e6) / 1e6;
function numeric(raw, name, {min = .000001, max = 1e6, integer = false} = {}) {
  const source = clean(raw).replace(',', '.');
  const value = Number(source);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(source) || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw Error(name + (integer ? ' requiere un número entero válido.' : ' requiere un número válido dentro del rango permitido.'));
  }
  return value;
}
function required(raw, name) {
  const value = clean(raw);
  if (!value) throw Error('Captura ' + name + '.');
  return value;
}
function cents(raw, name = 'Importe') {
  numeric(raw, name, {min:0,max:999999999.99});
  const [whole,decimal = ''] = clean(raw).replace(',','.').split('.');
  const digits = decimal.padEnd(3,'0');
  return Number(whole) * 100 + Number(digits.slice(0,2)) + Number(Number(digits[2]) >= 5);
}
function phone(raw) {
  const value = clean(raw);
  if (value && (!/^\+?[\d\s().-]+$/.test(value) || !/^\d{7,15}$/.test(value.replace(/\D/g, '')))) throw Error('El teléfono debe contener entre 7 y 15 dígitos.');
  return value;
}
const kinds = {cuadrado:'Por metro cuadrado', lineal:'Por metro lineal', unico:'Por cantidad', fijo:'Precio fijo'};
const sideTypes = {'2,2':'Completo (2 cabezales + 2 largueros)','2,1':'2 cabezales + 1 larguero','1,2':'1 cabezal + 2 largueros','2,0':'2 cabezales','0,2':'2 largueros','1,1':'1 cabezal + 1 larguero','1,0':'1 cabezal','0,1':'1 larguero'};
const glassTypes = ['Sin especificar','Claro','Tintex','Filtrasol','Satín','Reflecta','Espejo','Otro'];
const shapes = ['Rectangular','Circular','Medio punto','Descuadrado'];
const productionStates = ['Pendiente','En proceso','Listo','Entregado'];
const presentations = ['Pieza / accesorio','Hoja / placa','Perfil / barra','Medida / peso'];
const docTypes = ['Nota de trabajo','Presupuesto'];
const defaultDraft = () => ({client:'', type:docTypes[0], lines:[], origin:0, inputs:{}});
const blankSketch = () => ({title:'',client:'',notes:'',groups:[{id:1,title:'Conjunto 1',pieces:[]}],group:1,piece:0,record:0});
function emptyState() {
  return {
    version:1,
    lastJobId:0,
    settings:{business:'Sistema de gestión',contact:'',address:'',footer:'',logo:''},
    clients:[], workshops:[], jobs:[], docs:[], orders:[], vales:[], incidents:[],
    pdfs:[], sketches:[], materials:[], movements:[], remnants:[], contacts:[], staff:[], audit:[],
    draft:defaultDraft(),
    drawings:{cut:blankSketch(),design:blankSketch()}
  };
}
let persistent = true;
function loadState() {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored ? validateBackup(JSON.parse(stored)) : emptyState();
  } catch {
    persistent = false;
    return emptyState();
  }
}
let data = loadState();
let route = 'menu';
let renderedRoute;
const ui = {tabs:{}, filters:{}, selected:new Set(), cropLarge:false, cropMode:'cut', cropSection:'Medidas', cropCotas:'Todos', materialPreset:{}, noteEditing:-1};
let toastTimer;
function toast(message, fail = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('fail', fail);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}
function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
    persistent = true;
  } catch {
    persistent = false;
  }
  $('#storage-status').textContent = persistent ? 'Modo local' : 'Sesión en memoria';
}
function save(message, action, detail = '') {
  if (action) data.audit.unshift({time:new Date().toISOString(), action, detail});
  persist();
  render();
  if (message) toast(message + (persistent ? '' : ' Disponible durante esta sesión.'), !persistent);
}
function validateBackup(value) {
  const defaults = emptyState();
  if (!value || value.version !== 1 || Object.entries(defaults).some(([key, example]) =>
    Array.isArray(example) ? !Array.isArray(value[key]) || value[key].some(item => !item || typeof item !== 'object')
      : example && typeof example === 'object' && (!value[key] || typeof value[key] !== 'object'))) {
    throw Error('El archivo no corresponde a un respaldo de este prototipo.');
  }
  for (const [list, nested] of Object.entries({docs:['lines','payments','deliveries'],orders:['deliveries'],vales:['items'],staff:['history'],sketches:['revisions']})) {
    if (value[list].some(row => nested.some(key => !Array.isArray(row[key])))) throw Error('El respaldo contiene registros incompletos.');
  }
  if (!Array.isArray(value.draft.lines) || !value.draft.inputs || !['cut','design'].every(mode => validSketch(value.drawings[mode]))) throw Error('El respaldo contiene borradores inválidos.');
  return value;
}
function download(name, content, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content],{type}));
  const anchor = Object.assign(document.createElement('a'), {href:url,download:name});
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function chooseFile(accept, callback) {
  const input = Object.assign(document.createElement('input'), {type:'file',accept});
  input.addEventListener('change', async () => {
    if (!input.files[0]) return;
    try { await callback(input.files[0]); } catch (error) { toast(error.message,true); }
  }, {once:true});
  input.click();
}
const actionHelp = {
  'correct-doc':'Corrige las partidas del mismo folio. Al cambiar el trabajo principal se aplica la tarifa del catálogo.',
  'save-note':'Guarda las partidas del borrador. Las notas de trabajo también crean órdenes de producción.',
  'payments':'Consulta el saldo y registra un pago parcial o total de la nota.',
  'fill-payment':'Rellena el importe con el saldo actual. El pago se registra al confirmar el abono.',
  'account':'Consulta las notas, abonos y saldos del cliente por periodo.',
  'doc-pdf':'Guarda una vista del documento lista para imprimir o exportar como PDF.',
  'prepare-vale':'Agrega las órdenes seleccionadas a Vales para preparar la salida al proveedor.',
  'new-vale':'Indica el proveedor y cuántas piezas saldrán en el viaje.',
  'vale-return':'Registra cuántas piezas regresaron en buen estado y cuántas llegaron dañadas.',
  'deliver-doc':'Registra la entrega de las piezas pendientes de este documento.',
  'labels':'Crea etiquetas imprimibles para las piezas seleccionadas.',
  'find-remnant':'Busca sobrantes disponibles en los que quepan las medidas capturadas.',
  'alternate-cut':'Cambia la dirección del primer corte y recalcula el acomodo.',
  'sketch-save':'Guarda una revisión del croquis. Puedes volver a abrirla desde Croquis guardados.',
  'backup':'Descarga una copia de los registros, borradores y la biblioteca del prototipo.',
  'restore':'Abre un respaldo JSON para reemplazar los datos locales después de confirmar.',
  'staff-detail':'Abre el expediente completo y sus contactos de emergencia.'
};
function tipAttrs(message) {
  return message ? ' data-tip="' + escapeHTML(message) + '" aria-description="' + escapeHTML(message) + '"' : '';
}
let tipOwner, tipPending, tipTimer;
let tipPinned = false;
function hideTip() {
  clearTimeout(tipTimer);
  tipPending = null;
  if (tipOwner) {
    if (tipOwner.classList.contains('help-trigger')) tipOwner.setAttribute('aria-expanded','false');
    const rest = (tipOwner.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tooltip.id);
    if (rest.length) tipOwner.setAttribute('aria-describedby',rest.join(' '));
    else tipOwner.removeAttribute('aria-describedby');
    tipOwner = null;
  }
  tipPinned = false;
  if (!tooltip.hidden) {
    if (typeof tooltip.hidePopover === 'function' && tooltip.matches(':popover-open')) tooltip.hidePopover();
    tooltip.hidden = true;
  }
}
function showTip(control, pinned = false) {
  if (!control.isConnected) return;
  hideTip();
  tipOwner = control;
  tipPinned = pinned;
  if (control.classList.contains('help-trigger')) control.setAttribute('aria-expanded','true');
  const described = control.getAttribute('aria-describedby');
  control.setAttribute('aria-describedby',[described,tooltip.id].filter(Boolean).join(' '));
  tooltip.textContent = control.dataset.tip;
  tooltip.style.visibility = 'hidden';
  tooltip.hidden = false;
  if (typeof tooltip.showPopover === 'function') tooltip.showPopover();
  else (control.closest('dialog') || document.body).append(tooltip);
  const target = control.getBoundingClientRect(), bubble = tooltip.getBoundingClientRect();
  const offset = 8, margin = 10;
  const center = target.left + (target.width - bubble.width)/2;
  const left = Math.max(margin,Math.min(center,document.documentElement.clientWidth - bubble.width - margin));
  const above = target.top - bubble.height - offset;
  const below = target.bottom + offset;
  const top = above >= margin ? above : Math.min(below,window.innerHeight - bubble.height - margin);
  tooltip.style.left = left + 'px';
  tooltip.style.top = Math.max(margin,top) + 'px';
  tooltip.style.visibility = '';
}
function tipControl(event) { return event.target.closest?.('[data-tip]'); }
function tipStayedInside(control,event) {
  return event.relatedTarget instanceof Node && control.contains(event.relatedTarget);
}
function button(label, action, arg = '', cls = '') {
  return '<button type="button" class="' + cls + '" data-action="' + action + '" data-arg="' + escapeHTML(arg) + '"' +
    tipAttrs(actionHelp[action]) + '>' + escapeHTML(label) + '</button>';
}
function field(label, name, value = '', options = {}) {
  const {type = 'text', choices, required: need = false, wide = false, readonly = false, hint = '', help = '', placeholder = '', inputmode = ''} = options;
  const attrs = ' name="' + name + '"' + (need ? ' required' : '') + (readonly ? ' readonly' : '') +
    (placeholder ? ' placeholder="' + escapeHTML(placeholder) + '"' : '') + (inputmode ? ' inputmode="' + inputmode + '"' : '');
  let input = '<input type="' + type + '" autocomplete="off"' + attrs + ' value="' + escapeHTML(value) + '">';
  if (choices) input = '<select' + attrs + '>' + choices.map(option => {
    const [val, title] = Array.isArray(option) ? option : [option,option];
    return '<option value="' + escapeHTML(val) + '"' + (String(val) === String(value) ? ' selected' : '') + '>' + escapeHTML(title) + '</option>';
  }).join('') + '</select>';
  if (type === 'textarea') input = '<textarea autocomplete="off"' + attrs + '>' + escapeHTML(value) + '</textarea>';
  const fieldClass = 'field' + (type === 'checkbox' ? ' check' : '') + (wide && !help ? ' wide' : '');
  const content = type === 'checkbox'
    ? '<input type="checkbox" name="' + name + '"' + (value ? ' checked' : '') + (need ? ' required' : '') + '>' + escapeHTML(label)
    : '<span>' + escapeHTML(label) + (need ? ' *' : '') + '</span>' + input + (hint ? '<span class="fine">' + escapeHTML(hint) + '</span>' : '');
  const markup = '<label class="' + fieldClass + '">' + content + '</label>';
  if (!help) return markup;
  return '<div class="field-with-help' + (wide ? ' wide' : '') + (type === 'checkbox' ? ' check-help' : '') + '">' + markup +
    '<button type="button" class="help-trigger" aria-label="Ayuda: ' + escapeHTML(label) + '" aria-expanded="false" aria-controls="context-tip"' +
    tipAttrs(help) + '>?</button></div>';
}
function rateField(name,value) {
  return '<div class="stack compact" data-rate-field>' + field('Tarifa (MXN)',name,value,{inputmode:'decimal',readonly:true}) +
    '<div><button type="button" class="small" data-toggle-rate>Modificar tarifa</button></div>' +
    '<p class="callout" role="status" hidden>Vas a modificar la tarifa solo para este trabajo o proceso de la partida. El precio del catálogo se conserva.</p></div>';
}
function toggleRate(wrapper,editable) {
  const input = $('input',wrapper);
  input.readOnly = !editable;
  $('[role="status"]',wrapper).hidden = !editable;
  $('[data-toggle-rate]',wrapper).textContent = editable ? 'Bloquear tarifa' : 'Modificar tarifa';
  if (editable) { input.focus(); input.select(); }
}
function loadRate(input,price) {
  input.value = price == null ? '' : price/100;
  toggleRate(input.closest('[data-rate-field]'),false);
}
const fields = (...items) => '<div class="fields">' + items.join('') + '</div>';
const readForm = form => Object.fromEntries(new FormData(form));
const placeholder = (label, items) => [['',label], ...items];
const opts = (source, title = 'name') => source.map(row => [row.id,row[title]]);
const active = source => source.filter(row => row.active);
const searchField = (key, label, choices) => field(label,key,(ui.filters[route] || {})[key] ?? (choices ? (Array.isArray(choices[0]) ? choices[0][0] : choices[0]) : ''),{choices,type:'search',placeholder:choices ? '' : 'Buscar…'});
const filters = (...content) => '<div class="toolbar" data-filters>' + content.join('') + '</div>';
const pill = status => '<span class="pill ' + (/cancelad|baja|vencid|dañad|anulad|inactiv/i.test(status) ? 'bad' : /pagado|listo|entregad|cerrado|activo|generado|recibid|repuesta/i.test(status) ? 'good' : /pendiente|fuera|parcial|proceso/i.test(status) ? 'warn' : '') + '">' + escapeHTML(status) + '</span>';
const rowActions = (...actions) => '<span class="row-actions">' + actions.join('') + '</span>';
function table(headers, rows, empty = 'No hay registros para mostrar.') {
  return rows.length ? '<div class="table-wrap"><table><thead><tr>' + headers.map(h => '<th scope="col">' + escapeHTML(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(row => '<tr>' + row.map(c => '<td>' + (c ?? '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '<div class="empty">' + escapeHTML(empty) + '</div>';
}
const E = escapeHTML;
const pageHead = (title, desc = '', actions = '') => '<div class="page-head flow between"><div><h1>' + E(title) + '</h1>' + (desc ? '<p>' + E(desc) + '</p>' : '') + '</div><div class="flow">' + actions + '</div></div>';
const card = content => '<section class="card">' + content + '</section>';
const panel = content => '<section class="card pad stack">' + content + '</section>';
const actionsBar = (...contents) => '<div class="flow">' + contents.join('') + '</div>';
const kv = pairs => '<dl class="kv">' + pairs.map(([key,value]) => '<dt>' + E(key) + '</dt><dd>' + E(value || '—') + '</dd>').join('') + '</dl>';
function tabs(names) {
  const current = ui.tabs[route] || names[0];
  return '<div class="tabs" aria-label="Vistas">' + names.map(name => button(name,'tab',name).replace('<button','<button aria-pressed="' + (name === current) + '"')).join('') + '</div>';
}
function openDialog(title, body, {submit, caption='Guardar', extra='', wide=false} = {}) {
  hideTip();
  const wasOpen = dialog.open;
  dialog.style.width = wide ? 'min(920px,calc(100% - 24px))' : '';
  dialog.innerHTML = '<form class="modal" autocomplete="off"><header class="flow between"><h2 id="modal-title">' + E(title) + '</h2>' + button('Cerrar','close') + '</header>' +
    '<div class="modal-body stack">' + body + '</div><footer class="flow between"><div class="error" role="alert"></div><div class="flow">' +
    extra + (submit ? '<button type="submit" class="primary">' + E(caption) + '</button>' : '') + '</div></footer></form>';
  $('form', dialog).onsubmit = event => {
    event.preventDefault();
    if (!submit) return;
    try { submit(readForm(event.currentTarget), event.currentTarget); }
    catch (error) { $('.error', dialog).textContent = error.message; }
  };
  if (!wasOpen) dialog.showModal();
}
function confirmAction(title, message, submit, caption = 'Confirmar') {
  openDialog(title, '<p>' + E(message) + '</p>', {caption, submit:() => submit()});
}
function closeDialog() { hideTip(); if (dialog.open) dialog.close(); }
const sections = [
  ['inicio','Inicio'],['notas','Documentos'],['consulta','Consulta y cobros'],['pdfs','PDF guardados'],
  ['clientes','Clientes'],['trabajos','Catálogo de trabajos'],['produccion','Producción y vales'],
  ['croquis','Croquis'],['operacion','Pendientes y entregas']
];
const materialTabs = ['Existencias','Registrar entrada','Registrar salida','Movimientos y PDF','Sobrantes','Precios','Contactos','PDF'];
function nav(target) {
  if (!(target === 'menu' || target in pages)) return;
  if (route === 'croquis' && target !== 'croquis') cutPlacement = null;
  closeDialog();
  route = target;
  ui.selected.clear();
  render();
  window.scrollTo(0,0);
  const title = $('h1',app);
  title?.setAttribute('tabindex','-1');
  title?.focus({preventScroll:true});
  const sidebar = $('.side',app);
  const current = $('.nav-button[aria-current="page"]',app);
  if (sidebar && current && matchMedia('(max-width: 760px)').matches) {
    const outer = sidebar.getBoundingClientRect(), inner = current.getBoundingClientRect();
    if (inner.left < outer.left || inner.right > outer.right) {
      sidebar.scrollTo({left:sidebar.scrollLeft + inner.left - outer.left - 12,
        behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
  }
}
function navButton(key, name) {
  return button(name,'nav',key,'nav-button');
}
function render() {
  hideTip();
  const entering = route !== renderedRoute;
  renderedRoute = route;
  if (route === 'menu') {
    app.innerHTML = home();
    if (entering) $('.home',app)?.setAttribute('data-entering','');
    return;
  }
  const space = route === 'almacen' ? 'Control de almacén' : route === 'personal' ? 'Equipo de trabajo' : 'Trabajos y producción';
  const side = $('.side',app);
  if (side?.dataset.space !== space) {
    const items = route === 'almacen' ? [['almacen','Materiales']] : route === 'personal' ? [['personal','Personal']] : sections;
    app.innerHTML = '<aside class="side" data-space="' + E(space) + '"><nav aria-label="Menú principal">' + navButton('menu','Menú principal') + '</nav>' +
      '<div><div class="nav-label">' + E(space) + '</div><nav aria-label="' + E(space) + '">' +
      items.map(item => navButton(...item)).join('') + '</nav></div><div class="side-footer">' + navButton('admin','Respaldos y cambios') +
      '</div></aside><main class="page" id="main"></main>';
  }
  const page = $('#main',app);
  page.innerHTML = '<div class="page-content"' + (entering ? ' data-entering' : '') + '>' + pages[route]() + '</div>';
  app.querySelectorAll('.nav-button').forEach(control => {
    if (control.dataset.arg === route) control.setAttribute('aria-current','page');
    else control.removeAttribute('aria-current');
  });
  if (route === 'notas') refreshLine();
  if (route === 'almacen' && $('#movement-form')) refreshMovement();
  const positionForm = $('#sketch-position-form',app);
  if (positionForm) configurePositionForm(positionForm);
}
function home() {
  const modules = [
    ['documents','Trabajos y producción','Documentos, cobros, croquis y seguimiento de pedidos.','Abrir trabajos','inicio'],
    ['inventory','Entrada y salida de material','Existencias, movimientos, cortes y sobrantes.','Abrir materiales','almacen'],
    ['staff','Personal','Expedientes y contactos de emergencia del equipo.','Abrir personal','personal']
  ];
  return '<main class="home"><header class="home-head"><h1>Panel de taller</h1><p>Selecciona el área en la que vas a trabajar.</p></header>' +
    '<section class="home-areas" aria-labelledby="work-areas"><h2 id="work-areas">Áreas de trabajo</h2><div class="module-grid">' +
    modules.map(([icon,title,desc,label,link],i) => '<article class="card module"><span class="module-icon ' + icon +
      '" aria-hidden="true"></span><h3>' + E(title) + '</h3><p>' + E(desc) + '</p>' + button(label,'nav',link,i === 0 ? 'primary' : '') + '</article>').join('') +
    '</div></section><footer class="home-foot"><span class="fine">El almacenamiento depende de este navegador.</span>' +
    button('Respaldos y cambios','nav','admin','link') + '</footer></main>';
}
const metric = (label,value,css='',detail='') => '<div class="card ' + css + '"><div class="metric-label">' + E(label) + '</div><strong class="metric-value">' + E(value) + '</strong>' + (detail ? '<div class="fine">' + E(detail) + '</div>' : '') + '</div>';
const paymentSum = doc => sum(doc.payments, row => row.amount);
const balance = doc => Math.max(0, doc.total - paymentSum(doc));
const paymentState = doc => doc.type === docTypes[1] || doc.status === 'Cancelado' ? '—' : balance(doc) === 0 ? 'Pagado' : paymentSum(doc) ? 'Parcial' : 'Pendiente';
const noteFolio = doc => doc ? 'N' + pad(doc.id) : '—';
const valeFolio = vale => 'V' + pad(vale.id);
const staffFolio = row => 'E' + pad(row.id);
const sketchFolio = row => 'C' + pad(row.id,6);
const docRow = doc => [button(noteFolio(doc),'doc-detail',doc.id,'link'),E(doc.clientName),E(doc.type),pill(paymentState(doc)),cash(doc.total)];
function dashboard() {
  const chargeable = data.docs.filter(doc => doc.type === docTypes[0] && doc.status !== 'Cancelado');
  const due = chargeable.filter(doc => balance(doc) > 0);
  const pending = pendingRows();
  const clients = active(data.clients).length;
  const jobs = active(data.jobs).length;
  const missing = [!clients && 'un cliente', !jobs && 'un trabajo'].filter(Boolean);
  const draftCount = data.draft.lines.length;
  const captureTitle = draftCount ? 'Continúa tu borrador' : 'Preparar documento';
  const captureDetail = missing.length ? 'Para crear un documento, registra ' + missing.join(' y ') + '.' :
    draftCount ? draftCount + (draftCount === 1 ? ' partida en el borrador.' : ' partidas en el borrador.') : 'Captura una nota de trabajo o un presupuesto.';
  const captureActions = missing.length
    ? actionsBar(...(!clients ? [button('Clientes','nav','clientes', 'primary')] : []), ...(!jobs ? [button('Catálogo de trabajos','nav','trabajos',clients ? 'primary' : '')] : []))
    : button(draftCount ? 'Continuar documento' : 'Crear documento','nav','notas','primary');
  return '<div class="stack">' + pageHead('Tu operación, de un vistazo','Clientes, trabajos y documentos en un solo lugar.') +
    '<div class="cols3 metrics">' + metric('Clientes activos',clients) + metric('Trabajos en catálogo',jobs) + metric('Notas por cobrar',due.length) + '</div>' +
    '<div class="cols2 metrics">' + metric('Dinero por cobrar',cash(sum(due,balance)),'amber','Saldo de notas activas') + metric('Cobrado en notas pagadas',cash(sum(chargeable.filter(doc => !balance(doc)),doc => doc.total)),'green','Total de notas liquidadas') + '</div>' +
    panel('<div class="flow between"><div><h2>' + E(captureTitle) + '</h2><p>' + E(captureDetail) + '</p></div>' + captureActions + '</div>') +
    actionsBar(button('Ver pendientes · ' + pending.filter(row => row.late).length + ' vencidos · ' + pending.filter(row => row.type === 'Entrega lista').length + ' entregas listas','nav','operacion')) +
    card('<div class="toolbar between"><h2>Documentos recientes</h2>' + button('Consulta y cobros','nav','consulta') + '</div>' +
      table(['Folio','Cliente','Documento','Pago','Total MXN'],data.docs.slice(-5).reverse().map(docRow))) + '</div>';
}
function clientsPage() {
  const names = ['Clientes','Talleres destinatarios'];
  const workshop = ui.tabs.clientes === names[1];
  const source = workshop ? data.workshops : data.clients;
  const query = ui.filters.clientes || {};
  const rows = source.filter(row => matches(query.q,row.name,row.alias,row.phone) && (query.state === 'Todos' || row.active === (query.state !== 'Archivados')));
  return pageHead('Clientes', 'Contactos compartidos con el control de materiales.', button(workshop ? 'Nuevo taller' : 'Nuevo cliente',workshop ? 'edit-workshop' : 'edit-client','','primary')) +
    tabs(names) + card(filters(searchField('q',workshop ? 'Buscar taller' : 'Buscar por nombre, alias o teléfono'),searchField('state','Mostrar',['Activos','Archivados','Todos'])) +
    '<div data-results>' + table(workshop ? ['Taller','Estado','Acciones'] : ['Nombre','Alias','Teléfono','Estado','Acciones'],
      rows.map(row => [
        E(row.name), ...(workshop ? [] : [E(row.alias || '—'),E(row.phone || '—')]),pill(row.active ? 'Activo' : 'Archivado'),
        rowActions(button('Editar',workshop ? 'edit-workshop' : 'edit-client',row.id),
          ...(!workshop ? [button('Estado de cuenta','account',row.id)] : []),
          button(row.active ? 'Archivar' : 'Restaurar',workshop ? 'toggle-workshop' : 'toggle-client',row.id))
      ])) + '</div>');
}
function editContact(id, type) {
  const source = type === 'workshop' ? data.workshops : type === 'contact' ? data.contacts : data.clients;
  const term = type === 'workshop' ? 'taller' : type === 'contact' ? 'contacto de materiales' : 'cliente';
  const row = byId(source,id) || {};
  openDialog((row.id ? 'Editar ' : 'Nuevo ') + term, fields(
    field('Nombre','contactName',row.name,{required:true,wide:true}),
    ...(type === 'workshop' ? [] : [field('Alias','contactAlias',row.alias),field('Teléfono','contactPhone',row.phone,{type:'tel'})]),
    ...(type === 'contact' ? [field('Tipo','kind',row.kind || 'Proveedor',{choices:['Cliente','Proveedor','Otro']})] : [])
  ),{submit:f => {
    const name = required(f.contactName,'el nombre');
    if (source.some(other => other.id !== row.id && normalized(other.name) === normalized(name))) throw Error('Ya existe un registro con ese nombre.');
    const info = {name,alias:clean(f.contactAlias),phone:phone(f.contactPhone),kind:f.kind || '',active:row.active ?? true};
    if (row.id) Object.assign(row,info);
    else source.push({id:keyOf(source),...info});
    closeDialog();
    save('Registro guardado.', 'Guardar ' + term,name);
  }});
}
function toggleRecord(source,id,type) {
  const row = byId(source,id);
  if (!row) return;
  const action = row.active ? 'Archivar' : 'Restaurar';
  confirmAction(action + ' ' + type,action + ' ' + row.name + '.',() => { row.active = !row.active; closeDialog(); save('Estado actualizado.',action + ' ' + type,row.name); },action);
}
function jobsPage() {
  const q = ui.filters.trabajos || {};
  const archived = ui.tabs.trabajos === 'Archivados';
  const rows = data.jobs.filter(row => row.active !== archived && matches(q.q,row.name,row.thickness,kinds[row.type]) && (!q.type || q.type === 'Todos' || q.type === kinds[row.type]));
  return pageHead('Catálogo de trabajos','Precios y formas de cálculo disponibles para la captura.', actionsBar(button('Calculadora','calculator'),button('Nuevo trabajo','edit-job','','primary'))) +
    tabs(['Trabajos activos','Archivados']) + card(filters(searchField('q','Buscar trabajo o grosor'),searchField('type','Tipo de cálculo',['Todos',...Object.values(kinds)])) +
    '<div data-results>' + table(['Trabajo','Grosor','Tipo de cálculo','Precio base','Acciones'],rows.map(row => [
      E(row.name),row.thickness ? E(row.thickness + ' mm') : '—',E(kinds[row.type]),cash(row.price),rowActions(
        button('Editar','edit-job',row.id),button(row.active ? 'Archivar' : 'Restaurar','toggle-job',row.id),...(archived ? [button('Eliminar','delete-job',row.id,'danger')] : [])
      )])) + '</div>');
}
function editJob(id) {
  const row = byId(data.jobs,id) || {};
  openDialog(row.id ? 'Editar trabajo' : 'Nuevo trabajo',fields(
    field('Nombre','name',row.name,{required:true,wide:true}),field('Grosor (mm)','thickness',row.thickness,{inputmode:'decimal'}),
    field('Tipo de cálculo','type',row.type || 'cuadrado',{choices:Object.entries(kinds)}),
    field('Precio base (MXN)','price',row.price === undefined ? '' : row.price / 100,{required:true,inputmode:'decimal'})
  ),{submit:f => {
    const name = required(f.name,'el nombre del trabajo');
    const thickness = clean(f.thickness) ? String(numeric(f.thickness,'Grosor',{max:1000})) : '';
    const item = {name,thickness,type:f.type,price:cents(f.price),active:row.active ?? true};
    if (data.jobs.some(job => job.id !== row.id && normalized(job.name) === normalized(name) && job.thickness === thickness)) throw Error('El trabajo ya existe con este grosor.');
    if (row.id) Object.assign(row,item);
    else {
      data.lastJobId = Math.max(keyOf(data.jobs), (data.lastJobId || 0) + 1);
      data.jobs.push({id:data.lastJobId,...item});
    }
    closeDialog(); save('Trabajo guardado.','Guardar trabajo',name);
  }});
}
function measure(type,w,h,units,sides) {
  if (type === 'cuadrado') return [w*h,'m²'];
  if (type === 'lineal') {
    const [short,long] = (sides || '2,2').split(',').map(Number);
    return [short * Math.min(w,h) + long * Math.max(w,h),'ml'];
  }
  return type === 'fijo' ? [1,'P. único'] : [units,'ud'];
}
function calculateLine(values, processes = []) {
  const historical = values.savedJob?.id === Number(values.job) ? values.savedJob : null;
  const job = historical || byId(data.jobs,values.job) || values.savedJob;
  if (!job) throw Error('Selecciona un trabajo del catálogo.');
  const w = numeric(values.w,'Ancho'), h = numeric(values.h,'Alto');
  const pieces = numeric(values.pieces || '1','Piezas',{integer:true});
  const units = job.type === 'unico' ? numeric(values.units || '1','Cantidad por pieza',{integer:true}) : 1;
  const sides = values.sides || '2,2';
  const rate = values.rate === undefined || values.rate === '' ? job.price : cents(values.rate,'Precio base');
  const [quantity,unit] = measure(job.type,w,h,units,sides);
  const base = Math.round(round(quantity * rate * pieces));
  const applied = processes.map(process => {
    const [quantity,unit] = measure(process.type,w,h,process.units,process.sides);
    const count = processPieces(process,pieces);
    return {...process,quantity,unit,total:Math.round(round(quantity * process.rate * count))};
  });
  const total = base + sum(applied,process => process.total);
  if (total > 99999999999999 || !Number.isSafeInteger(total)) throw Error('El importe supera el límite de captura.');
  return {job:job.id,name:job.name,thickness:clean(values.thickness ?? job.thickness),type:job.type,rate,w,h,pieces,units,sides,glass:values.glass || glassTypes[0],
    shape:values.shape || shapes[0],notes:clean(values.notes),quantity,unit,base,processes:applied,total};
}
const jobChoices = jobs => jobs.map(job => [job.id,job.name + (job.thickness ? ' · ' + job.thickness + ' mm' : '')]);
function calculator() {
  const inputs = fields(
    field('Tipo de cálculo','type','cuadrado',{choices:Object.entries(kinds)}),field('Precio (MXN)','rate','',{required:true,inputmode:'decimal'}),
    field('Ancho (m)','w','',{required:true,inputmode:'decimal'}),field('Alto (m)','h','',{required:true,inputmode:'decimal'}),
    field('Lados','sides','2,2',{choices:Object.entries(sideTypes)}),field('Cantidad por pieza','units','1',{inputmode:'numeric'}),
    field('Piezas','pieces','1',{inputmode:'numeric'}));
  openDialog('Calculadora de trabajos',inputs + '<output id="calc-output" class="callout">Captura medidas y precio.</output>',{caption:'Calcular',submit:f => {
    const line = calculateLine({...f,savedJob:{id:0,name:'Cálculo',type:f.type,price:0}});
    $('#calc-output').textContent = fmt(line.quantity) + ' ' + line.unit + ' × ' + cash(line.rate) + ' × ' + line.pieces + ' pza = ' + cash(line.total);
    $('.error',dialog).textContent = '';
  }});
}
function notesPage() {
  const draft = data.draft;
  const input = draft.inputs;
  const job = input.savedJob || byId(data.jobs,input.job);
  const rate = input.rate != null && input.rate !== '' ? input.rate : (job ? job.price/100 : '');
  const jobOpts = active(data.jobs).filter(row => row.id !== job?.id);
  if (job) jobOpts.unshift(job);
  const contactOpts = active(data.clients).filter(row => String(row.id) !== String(draft.client));
  const savedContact = byId(data.clients,draft.client);
  if (savedContact) contactOpts.unshift(savedContact);
  return pageHead('Documentos','Prepara una nota de trabajo o un presupuesto.',button('Consulta y cobros','nav','consulta')) +
    '<div class="stack">' + panel('<div class="flow between"><h2>Preparar documento</h2><span class="fine">Borrador local' + (draft.origin ? ' · Copia de ' + noteFolio(byId(data.docs,draft.origin)) : '') + '</span></div>' +
    '<form id="note-meta">' + fields(field('Cliente','client',draft.client,{choices:placeholder('Selecciona un cliente',opts(contactOpts))}),field('Tipo de documento','type',draft.type,{choices:docTypes})) + '</form>') +
    '<div class="split">' + panel('<h2>' + (ui.noteEditing >= 0 ? 'Editar partida' : 'Cálculo de vidrio') + '</h2><form id="line-form" class="stack">' + fields(
      field('Trabajo','job',input.job,{choices:placeholder('Selecciona un trabajo',jobChoices(jobOpts)),required:true,wide:true}),
      field('Medida 1 · ancho (m)','w',input.w,{required:true,inputmode:'decimal'}),field('Medida 2 · alto (m)','h',input.h,{required:true,inputmode:'decimal'}),
      field('Piezas','pieces',input.pieces ?? '1',{required:true,inputmode:'numeric'}),rateField('rate',rate),
      field('Tipo de vidrio','glass',input.glass || glassTypes[0],{choices:glassTypes}),field('Grosor (mm)','thickness',job?.thickness,{readonly:true}),
      field('Configuración de lados','sides',input.sides || '2,2',{choices:Object.entries(sideTypes),wide:true,
        help:'El cálculo lineal toma la medida corta como cabezal y la larga como larguero.'}),
      field('Unidades por pieza','units',input.units || '1',{inputmode:'numeric'}),
      field('Observaciones','notes',input.notes,{type:'textarea',wide:true})) +
      actionsBar(button('Agregar proceso…','edit-process'),...(ui.noteEditing >= 0 ? [button('Cancelar edición','reset-line')] : [])) +
      '<div id="process-list" class="stack compact"></div>' +
      '<output id="line-preview" class="callout"></output><button type="submit" class="primary">' + (ui.noteEditing >= 0 ? 'Actualizar partida' : 'Agregar a documento') + '</button></form>') +
    panel('<div class="flow between"><h2>Partidas del documento</h2>' + button('Vaciar','empty-draft','','danger') + '</div>' +
      table(['Trabajo / medidas','Piezas','Importe','Acciones'],draft.lines.map((line,i) => [
        E(line.name) + '<div class="fine">' + E(lineDimensions(line)) + '</div>',E(line.pieces),cash(line.total),rowActions(button('Editar','edit-line',i),button('Quitar','remove-line',i))
      ]),'Agrega una partida para empezar.') +
      '<div class="flow between total"><span>Total MXN</span><span>' + cash(sum(draft.lines,line => line.total)) + '</span></div>' +
      actionsBar(button('Guardar documento','save-note','','primary'))) + '</div></div>';
}
function refreshLine() {
  const lineForm = $('#line-form');
  if (!lineForm) return;
  const input = data.draft.inputs;
  const output = $('#line-preview');
  const values = readForm(lineForm);
  const type = (input.savedJob || byId(data.jobs,values.job))?.type;
  lineForm.elements.sides.closest('.field-with-help').hidden = type !== 'lineal';
  lineForm.elements.units.closest('label').hidden = type !== 'unico';
  const pieces = Number(clean(values.pieces).replace(',','.'));
  $('#process-list').innerHTML = (input.processes || []).map((process,i) => '<div class="flow between fine">' +
    E(process.name + ' · ' + cash(process.rate) + (pieces > 0 ? ' · ' + processPieces(process,pieces) + ' pza' : '')) +
    actionsBar(button('Editar','edit-process',i,'small'),button('Quitar','remove-process',i,'small')) + '</div>').join('');
  try {
    const line = calculateLine({...values,savedJob:input.savedJob},input.processes);
    output.textContent = fmt(line.quantity) + ' ' + line.unit + ' × ' + cash(line.rate) + ' × ' + line.pieces + ' pza' +
      (line.processes.length ? ' + ' + cash(sum(line.processes,process => process.total)) + ' en procesos' : '') + ' = ' + cash(line.total);
  } catch {
    output.textContent = 'Selecciona un trabajo y captura las dos medidas para calcular.';
  }
}
function keepLine() {
  const form = $('#line-form');
  if (form) data.draft.inputs = {...data.draft.inputs,...readForm(form)};
}
function resetLine() {
  data.draft.inputs = {};
  ui.noteEditing = -1;
  save();
}
function processPieces(process,pieces) {
  return process?.count ? Math.min(process.count,pieces) : pieces;
}
function captureProcess(job,values,pieces,index = '') {
  if (!job) throw Error('Selecciona el trabajo del catálogo para cada proceso.');
  const rate = values['processRate'+index];
  const count = numeric(values['processCount'+index] || pieces,'Piezas del proceso',{integer:true,max:pieces});
  return {name:job.name,type:job.type,rate:rate ? cents(rate,'Tarifa del proceso') : job.price ?? job.rate,
    units:job.type === 'unico' ? numeric(values['processUnits'+index],'Unidades por pieza',{integer:true}) : 1,
    sides:values['processSides'+index],count:count === pieces ? 0 : count};
}
const savedLineJob = line => ({id:line.job,name:line.name,thickness:line.thickness,type:line.type,price:line.rate});
function processFields(process,pieces,index = '') {
  const options = placeholder('Selecciona un proceso',[
    ...(process ? [['saved',process.name + ' (actual)']] : []),
    ...jobChoices(active(data.jobs))
  ]);
  return fields(field('Trabajo del proceso','processJob'+index,process ? 'saved' : '',{choices:options,required:true,wide:true}),
    rateField('processRate'+index,process ? process.rate/100 : ''),
    field('Piezas del proceso','processCount'+index,processPieces(process,pieces),{inputmode:'numeric',
      hint:'Puedes aplicar el proceso a menos piezas de la partida.'}),
    field('Unidades por pieza','processUnits'+index,process?.units ?? '1',{inputmode:'numeric'}),
    field('Lados','processSides'+index,process?.sides || '2,2',{choices:Object.entries(sideTypes)}));
}
const processJob = (value,original) => value === 'saved' ? original : byId(data.jobs,value);
function showProcessFields(form,job,index) {
  form.elements['processUnits'+index].closest('label').hidden = job?.type !== 'unico';
  form.elements['processSides'+index].closest('label').hidden = job?.type !== 'lineal';
}
function loadProcess(form,original,pieces,index = '') {
  const value = form.elements['processJob'+index].value;
  const saved = value === 'saved' ? original : null;
  const job = processJob(value,original);
  loadRate(form.elements['processRate'+index],job?.price ?? job?.rate);
  form.elements['processUnits'+index].value = saved?.units ?? 1;
  form.elements['processSides'+index].value = saved?.sides || '2,2';
  form.elements['processCount'+index].value = processPieces(saved,pieces);
  showProcessFields(form,job,index);
}
function editProcess(argument) {
  keepLine();
  const input = data.draft.inputs;
  const pieces = numeric(input.pieces || '1','Piezas de la partida',{integer:true});
  const index = argument === '' ? -1 : Number(argument);
  const original = input.processes?.[index];
  openDialog(original ? 'Editar proceso del vidrio' : 'Agregar proceso al vidrio',processFields(original,pieces),
    {submit:f => {
      const process = captureProcess(processJob(f.processJob,original),f,pieces);
      if (original) input.processes[index] = process;
      else (input.processes ||= []).push(process);
      closeDialog(); save();
    }});
  const form = $('form',dialog);
  showProcessFields(form,original,'');
  form.elements.processJob.addEventListener('change',() => loadProcess(form,original,pieces));
}
function saveNote() {
  const draft = data.draft;
  const client = byId(data.clients,draft.client);
  if (!client || !client.active) throw Error('Selecciona un cliente activo.');
  if (!draft.lines.length) throw Error('Agrega al menos una partida.');
  if (ui.noteEditing >= 0) throw Error('Actualiza la partida que estás editando antes de guardar.');
  const doc = {id:keyOf(data.docs),client:client.id,clientName:client.name,type:draft.type,date:dateISO(),status:'Pendiente',
    lines:clone(draft.lines),total:sum(draft.lines,line => line.total),payments:[],deliveries:[],origin:draft.origin};
  data.docs.push(doc);
  if (doc.type === docTypes[0]) doc.lines.forEach((line,i) => data.orders.push(
    {id:keyOf(data.orders),doc:doc.id,line:i,state:'Pendiente',place:'Por definir',due:'',delivered:0,deliveries:[],prepared:false,labeled:0,ident:'',notes:''}));
  data.draft = defaultDraft();
  ui.noteEditing = -1;
  nav('consulta');
  save('Documento ' + noteFolio(doc) + ' guardado.','Guardar documento',noteFolio(doc));
}
function lineDimensions(line) { return fmt(line.w) + ' × ' + fmt(line.h) + ' m' + (line.thickness ? ' · ' + line.thickness + ' mm' : ''); }
function consultation() {
  const names = ['Documentos guardados','Historial de llegadas'];
  const arrivals = ui.tabs.consulta === names[1];
  const q = ui.filters.consulta || {};
  const arrivalOrders = arrivals ? new Map(data.orders.map(order => [order.doc + '|' + order.line,order])) : null;
  const docs = data.docs.filter(doc => matches(q.q,noteFolio(doc),doc.id,doc.clientName,doc.type,doc.lines.flatMap(line => [line.name,line.glass,lineDimensions(line)])) &&
    (!arrivals || (q.quotes || doc.type !== docTypes[1]) && (q.canceled || doc.status !== 'Cancelado')) &&
    (!q.type || q.type === 'Todos' || doc.type === q.type) && (!q.state || q.state === 'Todos' || [doc.status,paymentState(doc)].includes(q.state)) &&
    (!q.from || doc.date >= q.from) && (!q.to || doc.date <= q.to)).slice().reverse();
  return pageHead('Consulta y cobros','Consulta folios, genera documentos y registra pagos.',button('Preparar documento','nav','notas','primary')) + tabs(names) +
    card(filters(searchField('q','Buscar folio, cliente, vidrio o trabajo'),
      ...(!arrivals ? [searchField('type','Documento',['Todos',...docTypes]),searchField('state','Estado',['Todos','Pendiente','Generado','Cancelado','Parcial','Pagado'])] : []),
      field('Desde','from',q.from,{type:'date'}),field('Hasta','to',q.to,{type:'date'}),
      ...(arrivals ? [field('Incluir presupuestos','quotes',q.quotes,{type:'checkbox'}),field('Incluir cancelados','canceled',q.canceled,{type:'checkbox'})] : [])) +
    (arrivals ? '<div class="toolbar">' + actionsBar(button('Hoy','arrivals-period','today'),button('Esta semana','arrivals-period','week'),button('Todas las fechas','arrivals-period','all')) + '</div>' : '') + '<div data-results>' +
    (arrivals ? '<div class="toolbar fine">' + E(sum(docs,doc => doc.lines.length) + ' partidas · ' + sum(docs,doc => sum(doc.lines,line => line.pieces)) + ' piezas') + '</div>' +
    table(['Folio','Llegada','Cliente','Trabajo','Medidas','Vidrio','Piezas','Registro','Entrega al cliente'],docs.flatMap(doc => doc.lines.map((line,i) => {
      const order = arrivalOrders.get(doc.id + '|' + i);
      const last = order?.deliveries.at(-1);
      const deliveryStatus = order && doc.status !== 'Cancelado'
        ? pill(deliveryPending(order) ? order.delivered ? 'Entrega parcial' : 'Pendiente' : 'Entregado') +
          (last ? '<div class="fine">' + E(order.delivered + '/' + line.pieces + ' pza · ' + dateMX(last.date)) + '</div>' + button('Ver entregas','order-history',order.id,'link') : '')
        : '—';
      return [
        button(noteFolio(doc),'doc-detail',doc.id,'link'),dateMX(doc.date),E(doc.clientName),E([line.name,...(line.processes || []).map(process => process.name)].join(' + ')),
        E(lineDimensions(line)),E(line.glass),E(line.pieces),E(doc.type + (doc.origin ? ' · Copia de ' + noteFolio(byId(data.docs,doc.origin)) : '')) + ' ' + pill(doc.status),
        deliveryStatus
      ];
    }))) : table(['Folio','Cliente','Documento','Pago','Total','Fecha','Estado','Saldo','Acciones'],docs.map(doc => [
      ...docRow(doc),dateMX(doc.date),pill(doc.status),doc.type === docTypes[0] && doc.status !== 'Cancelado' ? cash(balance(doc)) : '—',
      rowActions(button('Detalle','doc-detail',doc.id),...(doc.type === docTypes[0] && doc.status !== 'Cancelado' ? [button('Abonos','payments',doc.id)] : []),
        button('PDF','doc-pdf',doc.id))
    ]))) + '</div>');
}
function documentLines(doc, correcting = false) {
  const headers = ['Trabajo','Medidas','Piezas','Precio','Importe'];
  if (correcting) headers.push('Acciones');
  return table(headers,doc.lines.map((line,i) => [
    E(line.name) + (line.glass && line.glass !== glassTypes[0] ? '<div class="fine">' + E(line.glass) + '</div>' : '') +
    (line.notes ? '<div class="fine">' + E(line.notes) + '</div>' : '') +
    (line.processes || []).map(process => '<div class="fine">+ ' + E(process.name) + ' · ' + cash(process.total) + '</div>').join(''),
    E(lineDimensions(line)),E(line.pieces),cash(line.rate),cash(line.total),
    ...(correcting ? [button('Corregir partida','correct-line',doc.id + '|' + i)] : [])
  ]));
}
function docDetail(id) {
  const doc = byId(data.docs,id);
  if (!doc) return;
  const orders = data.orders.filter(order => order.doc === doc.id);
  openDialog(doc.type + ' · ' + noteFolio(doc),
    kv([['Cliente',doc.clientName],['Fecha',dateMX(doc.date)],['Estado',doc.status],['Pago',paymentState(doc)],['Total',cash(doc.total)],
      ['Saldo',doc.type === docTypes[0] && doc.status !== 'Cancelado' ? cash(balance(doc)) : '—'],['Documento de origen',doc.origin ? noteFolio(byId(data.docs,doc.origin)) : '—']]) +
    documentLines(doc) + (orders.length ? '<p>' + E(sum(orders,order => order.delivered) + ' piezas entregadas de ' + sum(doc.lines,line => line.pieces)) + '</p>' : '') +
    actionsBar(button('Estados','doc-status',id),...(doc.status !== 'Cancelado' && doc.lines.length ? [button('Corregir','correct-doc',id)] : []),
      button('Generar / reimprimir PDF','doc-pdf',id),
      button('Resumen para WhatsApp','doc-share',id),
      ...(doc.type === docTypes[1] && doc.status !== 'Cancelado' ? [button('Convertir a nota','convert-doc',id)] : []),
      ...(doc.type === docTypes[0] && doc.status !== 'Cancelado' ? [button('Abonos y saldo','payments',id),button('Producción / etiquetas','open-production',id),
        ...(orders.some(deliveryPending) ? [button('Marcar entregado','deliver-doc',id)] : [])] : [])),
    {wide:true});
}
function correctDocument(id) {
  const doc = byId(data.docs,id);
  if (!doc || doc.status === 'Cancelado') return;
  if (doc.lines.length === 1) return correctDocumentLine(doc.id + '|0');
  openDialog('Corregir · ' + noteFolio(doc),'<p>Selecciona la partida que quieres corregir.</p>' + documentLines(doc,true),
    {wide:true,extra:button('Volver al detalle','doc-detail',id)});
}
function correctionProcessRow(index, process, pieces) {
  return '<section class="card pad stack compact" data-correction-process="' + index + '" data-process-count="' + E(process?.count || '') + '">' +
    '<div class="flow between"><h3>Proceso</h3><button type="button" class="small" data-correction-remove>Quitar proceso</button></div>' +
    processFields(process,pieces,index) + '</section>';
}
function correctDocumentLine(argument) {
  const [id,lineIndex] = argument.split('|').map(Number);
  const doc = byId(data.docs,id);
  const line = doc?.lines[lineIndex];
  if (!line || doc.status === 'Cancelado') return;
  const originalJob = savedLineJob(line);
  const replacementJobs = active(data.jobs).filter(job => String(job.id) !== String(line.job));
  const selectedJob = value => value === 'saved' ? originalJob : byId(replacementJobs,value);
  const originalProcesses = line.processes || [];
  let nextProcessIndex = originalProcesses.length;
  let synchronizedPieces = line.pieces;
  const paid = paymentSum(doc);
  const otherTotal = doc.total - line.total;
  const order = data.orders.find(row => row.doc === id && row.line === lineIndex);
  const thickness = job => job?.thickness || line.thickness || '';
  const calculate = (values,form) => {
    const job = selectedJob(values.job);
    if (!job) throw Error('Selecciona el trabajo principal.');
    const pieces = numeric(values.pieces,'Piezas de la partida',{integer:true});
    const processes = [...form.querySelectorAll('[data-correction-process]')].map(row => {
      const index = row.dataset.correctionProcess;
      return captureProcess(processJob(values['processJob'+index],originalProcesses[index]),values,pieces,index);
    });
    const corrected = calculateLine({...line,...values,job:job.id,savedJob:job,thickness:thickness(job)},processes);
    return {corrected,total:otherTotal + corrected.total};
  };
  openDialog('Corregir · ' + noteFolio(doc),
    '<h3>Partida ' + (lineIndex+1) + '</h3><p id="correction-job-rate" class="fine"></p>' +
    fields(field('Trabajo principal','job','saved',{required:true,wide:true,
      choices:[['saved',originalJob.name + ' (actual)'],...jobChoices(replacementJobs)],
      help:'El trabajo actual conserva su tarifa. Si lo reemplazas, se aplica el precio y la forma de cálculo del catálogo.'}),
      field('Ancho (m)','w',line.w,{required:true,inputmode:'decimal'}),field('Alto (m)','h',line.h,{required:true,inputmode:'decimal'}),
      field('Piezas','pieces',line.pieces,{required:true,inputmode:'numeric'}),rateField('rate',line.rate/100),
      field('Tipo de vidrio','glass',line.glass || glassTypes[0],{choices:[...new Set([...glassTypes,line.glass || glassTypes[0]])]}),
      field('Grosor (mm)','thickness',line.thickness,{readonly:true}),
      field('Configuración de lados','sides',line.sides || '2,2',{choices:Object.entries(sideTypes),wide:true}),
      field('Unidades por pieza','units',line.units ?? 1,{inputmode:'numeric'})) +
    '<div class="flow between"><h3>Procesos adicionales</h3><button type="button" data-correction-add>Agregar proceso</button></div>' +
    '<div class="stack compact" data-correction-processes>' + originalProcesses.map((process,i) => correctionProcessRow(i,process,line.pieces)).join('') + '</div>' +
    '<output class="callout" id="correction-preview"></output>',
    {wide:true,caption:'Guardar corrección',extra:button('Cancelar','doc-detail',id),submit:(values,form) => {
      const {corrected,total} = calculate(values,form);
      if (doc.type === docTypes[0] && total < paid) throw Error('El total corregido es menor que los abonos registrados (' + cash(paid) + ').');
      if (order && corrected.pieces !== line.pieces) {
        const committed = order.delivered + outside(order.id) + sum(openIncidents(order.id),row => row.qty);
        if (corrected.pieces < committed) throw Error('La cantidad debe cubrir las ' + committed + ' piezas entregadas, con proveedor o con incidencias abiertas.');
        order.labeled = Math.min(order.labeled || 0,corrected.pieces);
        if (order.delivered === corrected.pieces) {
          order.state = 'Entregado'; order.prepared = false;
        } else if (order.state === 'Entregado' || order.state === 'Listo' && corrected.pieces > line.pieces) {
          order.state = 'En proceso';
        }
      }
      doc.lines[lineIndex] = {...line,...corrected};
      doc.total = total;
      data.pdfs.filter(row => !row.bytes && row.type === doc.type && row.ref === noteFolio(doc)).forEach(row => { row.superseded = true; });
      closeDialog();
      save('Corrección guardada en ' + noteFolio(doc) + '.','Corregir documento',noteFolio(doc) + ' · Partida ' + (lineIndex+1));
      docDetail(id);
    }});
  const form = $('form',dialog);
  const syncProcessPieces = () => {
    const pieces = Number(clean(form.elements.pieces.value).replace(',','.'));
    if (!Number.isInteger(pieces) || pieces < 1 || pieces > 1e6 || pieces === synchronizedPieces) return;
    form.querySelectorAll('[data-correction-process]').forEach(row => {
      const preferred = row.dataset.processCount;
      const count = form.elements['processCount'+row.dataset.correctionProcess];
      count.value = preferred ? Math.min(Number(preferred),pieces) : pieces;
    });
    synchronizedPieces = pieces;
  };
  const updatePreview = () => {
    syncProcessPieces();
    const values = readForm(form);
    const job = selectedJob(values.job);
    $('#correction-job-rate',form).textContent = job ? 'Tarifa base ' + cash(job.price) + ' · ' + kinds[job.type] : 'Selecciona el trabajo principal';
    form.elements.sides.closest('label').hidden = job?.type !== 'lineal';
    form.elements.units.closest('label').hidden = job?.type !== 'unico';
    form.querySelectorAll('[data-correction-process]').forEach(row => {
      const index = row.dataset.correctionProcess;
      showProcessFields(form,processJob(values['processJob'+index],originalProcesses[index]),index);
    });
    const output = $('#correction-preview',form);
    try {
      const {corrected,total} = calculate(values,form);
      output.textContent = 'Partida ' + cash(corrected.total) + ' · Total del documento ' + cash(total) +
        (doc.type === docTypes[0] && total >= paid ? ' · Saldo ' + cash(total - paid) : '');
    } catch (error) { output.textContent = error.message; }
  };
  form.addEventListener('input',event => {
    if (event.target.name?.startsWith('processCount')) {
      const row = event.target.closest('[data-correction-process]');
      const count = clean(event.target.value).replace(',','.');
      row.dataset.processCount = Number(count) === synchronizedPieces ? '' : count;
    }
    updatePreview();
  });
  form.addEventListener('change',event => {
    if (event.target.name === 'job') {
      const job = selectedJob(event.target.value);
      loadRate(form.elements.rate,job?.price);
      form.elements.thickness.value = thickness(job);
      form.elements.sides.value = job?.type === originalJob.type ? line.sides || '2,2' : '2,2';
      form.elements.units.value = job?.type === originalJob.type ? line.units ?? 1 : 1;
    } else if (event.target.name?.startsWith('processJob')) {
      const row = event.target.closest('[data-correction-process]');
      const index = row.dataset.correctionProcess;
      row.dataset.processCount = event.target.value === 'saved' ? originalProcesses[index]?.count || '' : '';
      loadProcess(form,originalProcesses[index],synchronizedPieces,index);
    }
    updatePreview();
  });
  form.addEventListener('click',event => {
    if (event.target.closest('[data-correction-add]')) {
      const index = nextProcessIndex++;
      $('[data-correction-processes]',form).insertAdjacentHTML('beforeend',correctionProcessRow(index,null,synchronizedPieces));
      form.elements['processJob'+index].focus();
    } else if (event.target.closest('[data-correction-remove]')) {
      event.target.closest('[data-correction-process]').remove();
    } else return;
    updatePreview();
  });
  updatePreview();
  form.elements.w.focus();
}
function docStatus(id) {
  const doc = byId(data.docs,id);
  if (!doc) return;
  if (doc.status === 'Cancelado') throw Error('Este documento está cancelado.');
  openDialog('Estados · ' + noteFolio(doc),fields(field('Estado del documento','status',doc.status,{choices:['Pendiente','Generado','Cancelado']}),field('Motivo de cancelación','reason','',{wide:true})),
    {submit:f => {
      if (f.status === 'Cancelado') {
        required(f.reason,'el motivo de cancelación');
        const orders = data.orders.filter(order => order.doc === doc.id);
        if (paymentSum(doc) || orders.some(order => order.delivered || outside(order.id))) throw Error('El documento tiene abonos, entregas o piezas con proveedor.');
        doc.cancelReason = f.reason;
      }
      doc.status = f.status;
      closeDialog(); save('Estado actualizado.','Estado de documento',noteFolio(doc) + ' · ' + doc.status);
    }});
}
function convertQuote(id) {
  const doc = byId(data.docs,id);
  if (!doc || doc.type !== docTypes[1] || doc.status === 'Cancelado') return;
  const apply = () => {
    data.draft = {client:String(doc.client),type:docTypes[0],lines:clone(doc.lines),origin:doc.id,inputs:{}};
    ui.noteEditing = -1;
    nav('notas'); save('Presupuesto copiado a una nota de trabajo.');
  };
  if (data.draft.lines.length) confirmAction('Reemplazar borrador','Se reemplazarán las partidas del borrador actual.',apply,'Reemplazar'); else apply();
}
function payments(id) {
  const doc = byId(data.docs,id);
  if (!doc || doc.type !== docTypes[0] || doc.status === 'Cancelado') throw Error('El documento no admite abonos.');
  const history = table(['Fecha','Método','Referencia','Importe'],doc.payments.map(row => [dateMX(row.date),E(row.method),E(row.notes || '—'),cash(row.amount)]),'Todavía no se registran abonos.');
  const remaining = balance(doc);
  openDialog('Abonos y saldo · ' + noteFolio(doc),'<div class="cols2 metrics">' + metric('Total del documento',cash(doc.total)) + metric('Saldo pendiente',cash(remaining),'amber') + '</div>' + history +
    (remaining ? fields(field('Importe del abono (MXN)','amount','',{required:true,inputmode:'decimal'}),field('Fecha','date',dateISO(),{type:'date',required:true}),
      field('Método','method','Efectivo',{choices:['Efectivo','Transferencia','Tarjeta','Otro']}),field('Referencia u observaciones','notes','')) : ''),
    remaining ? {caption:'Registrar abono',extra:button('Liquidar saldo','fill-payment',id),submit:f => {
      const amount = cents(f.amount);
      if (!amount || amount > balance(doc)) throw Error('El abono debe ser mayor que cero y no puede superar el saldo.');
      doc.payments.push({date:f.date,amount,method:f.method,notes:clean(f.notes)});
      closeDialog(); save('Abono registrado.','Registrar abono',noteFolio(doc)); payments(id);
    }} : {});
}
function account(id, selection = {}) {
  const client = byId(data.clients,id);
  if (!client) return;
  const docs = data.docs.filter(doc => doc.client === client.id && doc.type === docTypes[0] && doc.status !== 'Cancelado' &&
    (!selection.from || doc.date >= selection.from) && (!selection.to || doc.date <= selection.to) &&
    (!selection.state || selection.state === 'Todos' || selection.state === paymentState(doc)));
  const content = table(['Folio','Fecha','Importe','Abonos','Saldo','Pago'],
    docs.map(doc => [E(noteFolio(doc)),dateMX(doc.date),cash(doc.total),cash(paymentSum(doc)),cash(balance(doc)),pill(paymentState(doc))]));
  ui.accountReport = {title:'Estado de cuenta · ' + client.name,type:'Estado de cuenta',ref:'Cliente ' + client.id,
    body:kv([['Cliente',client.name],['Periodo',(selection.from ? dateMX(selection.from) : 'Inicio') + ' a ' + (selection.to ? dateMX(selection.to) : 'hoy')]]) +
      content + '<p class="total">Saldo ' + cash(sum(docs,balance)) + '</p>'};
  openDialog('Estado de cuenta · ' + client.name,fields(field('Desde','from',selection.from,{type:'date'}),field('Hasta','to',selection.to,{type:'date'}),
    field('Pago','state',selection.state || 'Todos',{choices:['Todos','Pendiente','Parcial','Pagado']})) + content +
    '<div class="flow between total"><span>Saldo</span><span>' + cash(sum(docs,balance)) + '</span></div>',{wide:true,caption:'Aplicar filtros',
      extra:button('Guardar vista para PDF','account-pdf'),submit:f => {
        if (f.from && f.to && f.from > f.to) throw Error('La fecha inicial debe ser anterior a la fecha final.');
        account(id,f);
      }});
}
function shareDoc(id) {
  const doc = byId(data.docs,id);
  if (!doc) return;
  const content = [doc.type + ' ' + noteFolio(doc), 'Cliente: ' + doc.clientName,
    ...doc.lines.map(line => line.pieces + ' × ' + line.name + ' · ' + lineDimensions(line) + ' · ' + cash(line.total)),
    'Total: ' + cash(doc.total), ...(doc.type === docTypes[0] && doc.status !== 'Cancelado' ? ['Saldo: ' + cash(balance(doc))] : [])].join('\n');
  openDialog('Resumen para WhatsApp',field('Texto del resumen','share',content,{type:'textarea',readonly:true}),{
    extra:button('Copiar resumen','copy-share')
  });
}
const orderDoc = order => byId(data.docs,order.doc);
const orderLine = order => orderDoc(order)?.lines[order.line];
const deliveryPending = order => order.delivered < orderLine(order)?.pieces;
const orderFolio = id => 'P' + id;
const orderLabel = order => orderFolio(order.id) + ' · ' + (orderLine(order)?.name || '') + ' · ' + (orderDoc(order)?.clientName || '');
const validOrders = () => data.orders.filter(order => orderDoc(order)?.status !== 'Cancelado' && orderLine(order));
const openIncidents = id => data.incidents.filter(row => row.order === id && row.state === 'Abierta');
const itemOutside = item => item.qty - sum(item.returns,row => row.good + row.damaged);
const valeOutside = vale => vale.state === 'Cancelado' ? 0 : sum(vale.items,itemOutside);
const outside = id => sum(data.vales.filter(vale => vale.state !== 'Cancelado'),vale => sum(vale.items.filter(item => item.order === id),itemOutside));
const available = order => Math.max(0,orderLine(order).pieces - order.delivered - outside(order.id) - sum(openIncidents(order.id),row => row.qty));
const productionTabs = ['Producción','Vales','Etiquetas','Historial','Trabajos con proveedor','Historial del taller'];
function production() {
  const tab = ui.tabs.produccion || productionTabs[0];
  const q = ui.filters.produccion || {};
  const history = tab === 'Historial del taller';
  const states = ['Todos',...(history ? productionStates : productionStates.slice(0,-1))];
  const orders = validOrders().filter(order => matches(q.q,noteFolio(orderDoc(order)),order.doc,orderFolio(order.id),orderDoc(order).clientName,orderLine(order).name,orderLine(order).glass) &&
    (!states.includes(q.state) || q.state === 'Todos' || order.state === q.state) && (!q.place || q.place === 'Todos' || order.place === q.place));
  const vales = data.vales.filter(vale => matches(q.q,valeFolio(vale),vale.destination,vale.items.map(item => orderLabel(byId(data.orders,item.order)))));
  const rowContent = order => {
    const doc = orderDoc(order), line = orderLine(order);
    return [E(orderFolio(order.id)),button(noteFolio(doc),'doc-detail',doc.id,'link'),E(doc.clientName),E(line.name) +
      '<div class="fine">' + E(lineDimensions(line) + (order.ident ? ' · ' + order.ident : '')) + '</div>',E(line.pieces),E(outside(order.id)),E(order.delivered),pill(order.state),dateMX(order.due)];
  };
  let result;
  if (tab === 'Historial' || tab === 'Trabajos con proveedor') {
    const rows = vales.filter(vale => tab === 'Historial' || valeOutside(vale));
    result = table(['Vale','Taller','Salida','Regreso previsto','Piezas fuera','Estado','Acciones'],rows.slice().reverse().map(vale => [
      E(valeFolio(vale)),E(vale.destination),dateMX(vale.date),dateMX(vale.due),E(valeOutside(vale)),pill(vale.state),
      rowActions(button('Ver piezas','vale-detail',vale.id),...(valeOutside(vale) ? [button('Registrar regreso','vale-return',vale.id)] : []),button('PDF','vale-pdf',vale.id))
    ]));
    if (tab === 'Historial') result += '<div class="toolbar"><h3>Etiquetas guardadas</h3></div>' + pdfRows(data.pdfs.filter(row => row.type === 'Etiquetas' && matches(q.q,row.title,row.ref)));
  } else if (history) {
    result = table(['Orden','Nota','Cliente','Vidrio / medidas','Piezas','Fuera','Entregadas','Estado','Entrega','Acciones'],orders.filter(order => order.deliveries.length || data.vales.some(vale => vale.items.some(item => item.order === order.id))).map(order =>
      [...rowContent(order),button('Ver recorrido','order-history',order.id)]));
  } else {
    const bulk = tab === 'Vales' ? actionsBar(button('Preparar vale del viaje','new-vale','','primary'),button('Ver trabajos con proveedor','tab','Trabajos con proveedor')) :
      tab === 'Etiquetas' ? actionsBar(button('Generar etiquetas','labels','','primary')) :
        actionsBar(button('Enviar a Vales','prepare-vale'),button('Marcar proceso interno','mark-internal'),button('Generar etiquetas','labels'));
    const displayed = orders.filter(order => deliveryPending(order) &&
      (tab === 'Vales' ? order.prepared && available(order) > 0 : tab === 'Etiquetas' ? order.labeled < orderLine(order).pieces : true));
    result = '<div class="toolbar">' + bulk + '</div>' + table(['Sel.','Orden','Nota','Cliente','Vidrio / medidas','Piezas','Fuera','Entregadas','Estado','Entrega','Acciones'],displayed.map(order => [
      '<input type="checkbox" data-select-order="' + order.id + '" aria-label="Seleccionar orden ' + order.id + '"' + (ui.selected.has(order.id) ? ' checked' : '') + '>',
      ...rowContent(order),rowActions(...(tab === 'Producción' ? [button('Datos de la orden','edit-order',order.id),button('Entregar','deliver-order',order.id)] :
        tab === 'Etiquetas' ? [button('Etiquetar','labels',order.id)] : [button('Preparar vale','new-vale',order.id)]))
    ]));
  }
  return pageHead('Producción, vales y etiquetas','Da seguimiento a las piezas del taller y a los traslados con proveedores.') + tabs(productionTabs) +
    card(filters(searchField('q','Buscar folio, cliente, vidrio o trabajo'),searchField('state','Estado',states),
      searchField('place','Lugar de trabajo',['Todos','Por definir','Interno','Externo'])) + '<div data-results>' + result + '</div>');
}
function selectedOrders(id) {
  const rows = validOrders().filter(order => deliveryPending(order) && (id ? order.id === Number(id) : ui.selected.has(order.id)));
  if (!rows.length) throw Error('Selecciona al menos una orden.');
  return rows;
}
function editOrder(id) {
  const order = byId(data.orders,id);
  if (!order) return;
  openDialog('Datos de la orden · ' + orderFolio(order.id),kv([['Cliente',orderDoc(order)?.clientName]]) + fields(
    field('Referencia de taller (opcional)','ident',order.ident,{hint:'Por ejemplo, Puerta del baño o Vidrio V1.'}),
    field('Estado','state',order.state,{choices:order.state === 'Entregado' ? ['Entregado'] : productionStates.slice(0,-1)}),
    field('Lugar de trabajo','place',order.place,{choices:['Por definir','Interno','Externo']}),field('Fecha prometida','due',order.due,{type:'date'}),
    field('Notas de producción','notes',order.notes,{type:'textarea',wide:true})),
    {submit:f => {
      if (f.state === 'Listo' && (outside(order.id) || openIncidents(order.id).length)) throw Error('Primero registra el regreso o resuelve las incidencias abiertas.');
      Object.assign(order,f);
      closeDialog(); save('Orden actualizada.','Actualizar producción',orderFolio(order.id));
    }});
}
function prepareOrders(mode) {
  const orders = selectedOrders();
  if (orders.some(order => !available(order))) throw Error('Las órdenes deben tener piezas disponibles.');
  if (mode === 'internal' && orders.some(order => outside(order.id))) throw Error('Hay piezas con proveedor en la selección.');
  orders.forEach(order => {
    if (mode === 'internal') { order.place = 'Interno'; order.prepared = false; if (order.state === 'Pendiente') order.state = 'En proceso'; }
    else order.prepared = true;
  });
  if (mode !== 'internal') ui.tabs.produccion = 'Vales';
  save(mode === 'internal' ? 'Proceso interno registrado.' : 'Órdenes agregadas a Vales.','Preparar órdenes',orders.map(order => orderFolio(order.id)).join(', '));
}
function newVale(id) {
  const orders = selectedOrders(id);
  const eligible = orders.filter(order => available(order) > 0);
  if (!eligible.length) throw Error('La selección no tiene piezas disponibles.');
  openDialog('Preparar vale del viaje',fields(
    field('Taller destinatario','workshop','',{choices:placeholder('Selecciona un taller',opts(active(data.workshops)))}),
    field('O escribe otro destinatario','destination',''),field('Salida','date',dateISO(),{required:true,type:'date'}),
    field('Regreso previsto','due','',{type:'date'}),field('Mostrar nombres de clientes en el PDF','showClient',true,{type:'checkbox',wide:true,
      help:'Desmarca esta opción si el destinatario del vale no necesita conocer los nombres de clientes.'})) +
    eligible.map(order => '<section class="card pad stack compact"><h3>' + E(orderLabel(order)) + '</h3>' + fields(
      field('Piezas a enviar de ' + available(order),'qty' + order.id,available(order),{inputmode:'numeric'}),
      field('Proceso solicitado','process' + order.id,''),field('Costo adicional (MXN)','cost' + order.id,'0',{inputmode:'decimal'})) + '</section>').join(''),
    {caption:'Guardar vale y generar PDF',submit:f => {
      const destination = required(clean(f.destination) || byId(data.workshops,f.workshop)?.name,'el taller destinatario');
      if (f.due && f.due < f.date) throw Error('El regreso debe ser igual o posterior a la salida.');
      const items = eligible.map(order => ({order:order.id,qty:numeric(f['qty'+order.id],'Piezas',{integer:true,min:0,max:available(order)}),
        process:clean(f['process'+order.id]),cost:cents(f['cost'+order.id] || '0'),returns:[]})).filter(item => item.qty > 0);
      if (!items.length) throw Error('Incluye al menos una pieza.');
      const vale = {id:keyOf(data.vales),destination,date:f.date,due:f.due,showClient:!!f.showClient,state:'Fuera',items};
      data.vales.push(vale);
      items.forEach(item => {
        const order = byId(data.orders,item.order);
        order.prepared = false; order.place = 'Externo'; order.state = 'En proceso';
      });
      ui.selected.clear(); ui.tabs.produccion = 'Trabajos con proveedor';
      closeDialog(); save('Vale registrado.','Crear vale',valeFolio(vale)); valePDF(vale.id);
    }});
}
function valeDetail(id) {
  const vale = byId(data.vales,id);
  if (!vale) return;
  openDialog('Vale · ' + valeFolio(vale),kv([['Taller',vale.destination],['Estado',vale.state],['Salida',dateMX(vale.date)],['Regreso previsto',dateMX(vale.due)]]) +
    table(['Orden','Piezas enviadas','Aún fuera','Proceso','Regresos'],vale.items.map(item => [
      E(orderLabel(byId(data.orders,item.order))),E(item.qty),E(vale.state === 'Cancelado' ? 0 : itemOutside(item)),E(item.process || '—'),
      E(item.returns.map(row => dateMX(row.date) + ' · ' + row.good + ' buenas · ' + row.damaged + ' dañadas').join(' / ') || '—')
    ])) + actionsBar(button('Generar PDF','vale-pdf',id),button('Etiquetas del vale','vale-labels',id),
      ...(valeOutside(vale) ? [button('Registrar regreso','vale-return',id)] : []),
      ...(vale.state !== 'Cancelado' && vale.items.every(item => !item.returns.length) ? [button('Cancelar vale','cancel-vale',id,'danger')] : [])),{wide:true});
}
function returnVale(id) {
  const vale = byId(data.vales,id);
  if (!vale || !valeOutside(vale)) throw Error('El vale no tiene piezas fuera.');
  const waiting = vale.items.filter(item => itemOutside(item) > 0);
  openDialog('Registrar regreso · ' + valeFolio(vale),waiting.map(item => '<section class="card pad stack compact"><h3>' +
    E(orderLabel(byId(data.orders,item.order)) + ' · ' + itemOutside(item) + ' fuera') + '</h3>' + fields(
      field('Buenas','good' + item.order,itemOutside(item),{inputmode:'numeric'}),field('Dañadas','bad' + item.order,'0',{inputmode:'numeric'}),
      field('Observaciones','notes' + item.order,'',{wide:true})) + '</section>').join(''),{
    caption:'Registrar regreso',submit:f => {
      const returns = waiting.map(item => {
        const good = numeric(f['good'+item.order] || '0','Piezas buenas',{min:0,integer:true,max:itemOutside(item)});
        const damaged = numeric(f['bad'+item.order] || '0','Piezas dañadas',{min:0,integer:true,max:itemOutside(item)});
        const notes = clean(f['notes'+item.order]);
        if (good + damaged > itemOutside(item)) throw Error('El regreso supera las piezas fuera de la orden ' + orderFolio(item.order) + '.');
        return {item,good,damaged,notes};
      }).filter(row => row.good || row.damaged);
      if (!returns.length) throw Error('Captura por lo menos una pieza recibida.');
      returns.forEach(({item,good,damaged,notes}) => {
        item.returns.push({date:dateISO(),good,damaged,notes});
        if (damaged) data.incidents.push({id:keyOf(data.incidents),order:item.order,qty:damaged,reason:notes || 'Daño en regreso de ' + valeFolio(vale),cost:0,date:dateISO(),state:'Abierta'});
      });
      vale.state = valeOutside(vale) ? 'Regreso parcial' : 'Recibido';
      returns.forEach(({item}) => {
        const order = byId(data.orders,item.order);
        if (!outside(order.id) && !openIncidents(order.id).length) order.state = 'Listo';
      });
      closeDialog(); save('Regreso registrado.','Registrar regreso',valeFolio(vale));
    }});
}
function cancelVale(id) {
  const vale = byId(data.vales,id);
  if (!vale || vale.state === 'Cancelado' || vale.items.some(item => item.returns.length)) throw Error('El vale ya tiene regresos registrados.');
  confirmAction('Cancelar ' + valeFolio(vale),'Las piezas volverán a quedar disponibles para preparar otro vale.',() => {
    vale.state = 'Cancelado';
    vale.items.forEach(item => { const order = byId(data.orders,item.order); order.prepared = true; });
    closeDialog(); save('Vale cancelado.','Cancelar vale',valeFolio(vale));
  },'Cancelar vale');
}
function pendingRows() {
  const today = dateISO();
  const rows = validOrders().filter(order => order.state !== 'Entregado').flatMap(order => {
    const doc = orderDoc(order), line = orderLine(order);
    const base = {id:order.id,ref:noteFolio(doc),name:doc.clientName,detail:line.name + ' · ' + lineDimensions(line),date:order.due,action:'edit-order',label:'Ver orden'};
    if (order.state === 'Listo') return [{...base,type:'Entrega lista',action:'deliver-order',label:'Registrar entrega',late:!!order.due && order.due < today}];
    if (order.due) return [{...base,type:order.due < today ? 'Entrega vencida' : 'Entrega programada',late:order.due < today}];
    return [];
  });
  data.vales.filter(vale => valeOutside(vale)).forEach(vale => rows.push({id:vale.id,ref:valeFolio(vale),name:vale.destination,detail:valeOutside(vale) + ' piezas fuera',
    date:vale.due,type:vale.due && vale.due < today ? 'Regreso vencido' : 'Regreso de proveedor',late:!!vale.due && vale.due < today, action:'vale-return',label:'Registrar regreso'}));
  data.incidents.filter(row => row.state === 'Abierta').forEach(row => rows.push({id:row.id,ref:'I'+row.id,name:orderDoc(byId(data.orders,row.order))?.clientName || '',detail:row.reason,
    date:row.date,type:'Incidencia abierta',late:false,action:'inc-detail',label:'Ver incidencia'}));
  return rows.sort((a,b) => Number(b.late) - Number(a.late) || a.date.localeCompare(b.date));
}
function operation() {
  const names = ['Pendientes','Entregas','Incidencias'];
  const tab = ui.tabs.operacion || names[0];
  const q = ui.filters.operacion || {};
  const orders = validOrders().filter(order => deliveryPending(order) && matches(q.q,orderLabel(order),noteFolio(orderDoc(order))));
  let result;
  if (tab === 'Entregas') result = table(['Orden','Nota','Cliente','Vidrio / medidas','Piezas','Entregadas','Pendientes','Producción','Acciones'],orders.map(order => {
    const doc = orderDoc(order), line = orderLine(order);
    return [E(orderFolio(order.id)),E(noteFolio(doc)),E(doc.clientName),E(line.name + ' · ' + lineDimensions(line)),E(line.pieces),E(order.delivered),E(line.pieces-order.delivered),
      pill(order.state),rowActions(button('Registrar entrega','deliver-order',order.id),button('Historial','order-history',order.id))];
  }));
  else if (tab === 'Incidencias') result = '<div class="toolbar">' + button('Registrar incidente','new-inc','','primary') + '</div>' + table(
    ['Incidencia','Orden','Piezas','Motivo','Costo','Estado','Acciones'],data.incidents.filter(row => matches(q.q,row.reason,row.state,'I'+row.id,orderFolio(row.order))).map(row =>
      ['I'+row.id,orderFolio(row.order),E(row.qty),E(row.reason),cash(row.cost),pill(row.state),button('Detalle','inc-detail',row.id)]));
  else result = table(['Situación','Folio','Cliente / destino','Detalle','Fecha','Acciones'],pendingRows().filter(row => matches(q.q,row.type,row.ref,row.name,row.detail)).map(row =>
    [pill(row.type),E(row.ref),E(row.name),E(row.detail),dateMX(row.date),button(row.label,row.action,row.id)]),'No hay pendientes con los filtros actuales.');
  return pageHead('Pendientes y control operativo','Seguimiento de producción, entregas e incidencias.') + tabs(names) +
    card(filters(searchField('q','Buscar folio, cliente o detalle')) + '<div data-results>' + result + '</div>');
}
function delivery(id, whole = false) {
  const candidates = whole ? validOrders().filter(order => order.doc === Number(id)) : validOrders().filter(order => order.id === Number(id));
  const orders = candidates.filter(deliveryPending);
  if (!orders.length) throw Error('No hay piezas pendientes de entregar.');
  const blockers = orders.flatMap(order => [
    ...(outside(order.id) ? [orderFolio(order.id) + ' tiene piezas con proveedor'] : []),
    ...(openIncidents(order.id).length ? [orderFolio(order.id) + ' tiene incidencias abiertas'] : [])
  ]);
  const note = blockers.length ? '<div class="callout">' + E(blockers.join(' · ')) + '</div>' : '';
  openDialog(whole ? 'Marcar documento entregado' : 'Registrar entrega al cliente',note +
    fields(field('Recibió','receiver',orderDoc(orders[0]).clientName,{required:true,hint:'Cambia el nombre si recoge otra persona.'}),
      ...(!whole ? [field('Piezas a entregar','qty',available(orders[0]) || '',{inputmode:'numeric',required:true})] : [])),
    {caption:'Confirmar entrega',submit:f => {
      const receiver = required(f.receiver,'quién recibió');
      if (whole && blockers.length) throw Error('Registra el regreso y cierra las incidencias antes de completar el documento.');
      const amounts = orders.map(order => {
        const remaining = orderLine(order).pieces - order.delivered;
        const count = whole ? remaining : numeric(f.qty,'Piezas',{integer:true,max:remaining});
        if (count > available(order)) throw Error('La entrega supera las piezas disponibles.');
        return count;
      });
      orders.forEach((order,i) => {
        const entry = {date:dateISO(),qty:amounts[i],receiver};
        order.deliveries.push(entry);
        order.delivered += amounts[i];
        order.state = order.delivered === orderLine(order).pieces ? 'Entregado' : (outside(order.id) || openIncidents(order.id).length ? 'En proceso' : 'Listo');
        orderDoc(order).deliveries.push({...entry,order:order.id});
      });
      closeDialog(); save('Entrega registrada.','Registrar entrega',noteFolio(orderDoc(orders[0])));
    }});
}
function orderHistory(id) {
  const order = byId(data.orders,id);
  if (!order) return;
  const vales = data.vales.filter(vale => vale.items.some(item => item.order === order.id));
  openDialog('Recorrido · ' + orderFolio(order.id),'<h3>Entregas al cliente</h3>' + table(['Fecha','Piezas','Recibió','Observaciones'],order.deliveries.map(row =>
    [dateMX(row.date),E(row.qty),E(row.receiver),E(row.notes || '—')])) + '<h3>Vales de taller</h3>' + table(['Vale','Taller','Estado','Acciones'],vales.map(vale =>
      [E(valeFolio(vale)),E(vale.destination),pill(vale.state),button('Ver vale','vale-detail',vale.id)])),{wide:true});
}
function newIncident() {
  const orders = validOrders().filter(order => available(order));
  openDialog('Registrar incidente',fields(field('Orden','order','',{choices:placeholder('Selecciona una orden',orders.map(o => [o.id,orderLabel(o)])),required:true,wide:true}),
    field('Piezas afectadas','qty','1',{inputmode:'numeric',required:true}),field('Costo (MXN)','cost','0',{inputmode:'decimal'}),
    field('Motivo','reason','',{type:'textarea',wide:true,required:true})),{submit:f => {
      const order = byId(orders,f.order);
      if (!order) throw Error('Selecciona una orden con piezas disponibles.');
      const qty = numeric(f.qty,'Piezas',{max:available(order),integer:true});
      data.incidents.push({id:keyOf(data.incidents),order:order.id,qty,reason:required(f.reason,'el motivo'),cost:cents(f.cost || '0'),date:dateISO(),state:'Abierta'});
      order.state = 'En proceso';
      closeDialog(); save('Incidencia registrada.','Registrar incidencia',orderFolio(order.id));
    }});
}
function incidentDetail(id) {
  const row = byId(data.incidents,id);
  if (!row) return;
  openDialog('Incidencia I' + row.id,kv([['Orden',orderFolio(row.order)],['Piezas',row.qty],['Motivo',row.reason],['Costo',cash(row.cost)],['Estado',row.state],['Fecha',dateMX(row.date)]]) +
    (row.state === 'Abierta' ? actionsBar(button('Marcar repuesta','resolve-inc',id + '|Repuesta'),button('Descartar','resolve-inc',id + '|Descartada','danger')) : ''));
}
const materialFolio = row => 'M' + pad(row.id,6);
const remnantLabel = row => 'S' + pad(row.id,4) + ' · ' + (byId(data.materials,row.material)?.name || '') + ' · ' + fmt(row.w) + (row.h ? ' × ' + fmt(row.h) : '') + ' m';
const materialContacts = () => [
  ...active(data.clients).map(row => ['c'+row.id,row.name + ' (cliente)']),
  ...active(data.contacts).map(row => ['m'+row.id,row.name + ' (' + row.kind.toLowerCase() + ')'])
];
const contactName = key => key && (key.startsWith('c') ? byId(data.clients,key.slice(1)) : byId(data.contacts,key.slice(1)))?.name || '';
function warehouse() {
  const tab = ui.tabs.almacen || materialTabs[0];
  const query = ui.filters.almacen || {};
  const rows = data.materials.filter(row => matches(query.q,row.name,row.presentation,row.unit));
  let content;
  if (tab === 'Registrar entrada' || tab === 'Registrar salida') content = movementForm(tab === 'Registrar salida');
  else if (tab === 'Movimientos y PDF') {
    const list = data.movements.filter(row => matches(query.q,materialFolio(row),row.name,row.contact,row.notes) &&
      (!query.kind || query.kind === 'Todos' || row.kind === query.kind) && (!query.from || row.date >= query.from) && (!query.to || row.date <= query.to)).slice().reverse();
    ui.materialReport = {title:'Reporte de movimientos',type:'Reporte de materiales',ref:dateISO(),body:movementTable(list,false)};
    content = card(filters(searchField('q','Buscar folio, material o contacto'),searchField('kind','Movimiento',['Todos','Entrada','Salida','Ajuste']),
      field('Desde','from',query.from,{type:'date'}),field('Hasta','to',query.to,{type:'date'}),button('Guardar reporte para PDF','material-report')) +
      '<div data-results>' + movementTable(list,true) + '</div>');
  } else if (tab === 'Sobrantes') {
    const list = data.remnants.filter(row => matches(query.q,remnantLabel(row),row.owner) && (query.state === 'Todos' || !row.used));
    content = card(filters(searchField('q','Buscar material o propietario'),searchField('state','Mostrar',['Disponibles','Todos']),button('Registrar sobrante','new-remnant','','primary')) +
      '<div data-results>' + table(['Sobrante','Propiedad','Origen','Estado','Acciones'],list.map(row => [
        E(remnantLabel(row)),E(row.owner || 'Almacén'),E(row.origin || 'Registro manual'),pill(row.used ? 'Utilizado' : 'Disponible'),
        row.used ? '—' : button('Usar para corte','use-remnant',row.id)
      ])) + '</div>');
  } else if (tab === 'Precios') {
    content = card(filters(searchField('q','Buscar material')) + '<div data-results>' + table(['Material','Presentación','Precio completo','Tarifa de corte','Acciones'],rows.map(row =>
      [E(row.name),E(row.presentation),cash(row.price) + ' / ' + E(row.unit),row.proportional ? 'Proporcional al perfil' :
        row.cutPrice ? cash(row.cutPrice) + ' / ' + (row.presentation === presentations[2] ? 'm' : 'm²') : '—',button('Modificar precios','material-price',row.id)])) + '</div>');
  } else if (tab === 'Contactos') {
    const contacts = [...data.clients.map(row => ({...row,kind:'Cliente',shared:true})),...data.contacts].filter(row => matches(query.q,row.name,row.alias,row.phone,row.kind));
    content = card(filters(searchField('q','Buscar nombre, alias o teléfono'),button('Nuevo contacto','edit-material-contact','','primary')) + '<div data-results>' +
      table(['Nombre','Tipo','Alias','Teléfono','Estado','Acciones'],contacts.map(row => [
        E(row.name),E(row.kind),E(row.alias || '—'),E(row.phone || '—'),pill(row.active ? 'Activo' : 'Archivado'),
        rowActions(button('Editar',row.shared ? 'edit-client' : 'edit-material-contact',row.id),button(row.active ? 'Archivar' : 'Restaurar',row.shared ? 'toggle-client' : 'toggle-contact',row.id))
      ])) + '</div>');
  } else if (tab === 'PDF') {
    content = card(filters(searchField('q','Buscar comprobante o reporte')) + '<div data-results>' + pdfRows(
      data.pdfs.filter(row => ['Comprobante de materiales','Reporte de materiales','Croquis de material'].includes(row.type) && matches(query.q,row.title,row.ref))) + '</div>');
  } else {
    content = card(filters(searchField('q','Buscar material o presentación'),button('Nuevo material','edit-material','','primary')) +
      '<div data-results>' + table(['Material','Presentación','Unidad','Existencias','Medidas de origen','Acciones'],rows.map(row => [
        E(row.name),E(row.presentation),E(row.unit),E(fmt(row.stock)),E(row.w ? fmt(row.w) + (row.h ? ' × ' + fmt(row.h) : '') + ' m' : '—'),
        rowActions(button('Editar','edit-material',row.id),button('Ajustar saldo','adjust-material',row.id),
          button('Entrada','start-entry',row.id),button('Salida','start-exit',row.id))
      ])) + '</div>');
  }
  return pageHead('Entrada y salida de material','Existencias, movimientos, cortes y comprobantes del almacén.') + tabs(materialTabs) + content;
}
function editMaterial(id, priceOnly = false) {
  const row = byId(data.materials,id) || {};
  const form = fields(...(priceOnly ? [] : [
    field('Nombre','name',row.name,{required:true,wide:true}),field('Presentación','presentation',row.presentation || presentations[0],{choices:presentations}),
    field('Unidad de inventario','unit',row.unit || 'pieza',{choices:['pieza','m','m²','kg']}),
    field('Largo horizontal de origen (m)','w',row.w || '',{inputmode:'decimal'}),field('Ancho vertical de origen (m)','h',row.h || '',{inputmode:'decimal'}),
    ...(!row.id ? [field('Saldo inicial','stock','0',{inputmode:'decimal'})] : [])
  ]),field('Precio completo o por unidad (MXN)','price',(row.price || 0) / 100,{inputmode:'decimal'}),
    field('Tarifa de corte (MXN por m² o m)','cutPrice',(row.cutPrice || 0) / 100,{inputmode:'decimal'}),
    field('Cobrar cortes proporcionalmente al precio del perfil','proportional',row.proportional,{type:'checkbox',wide:true}));
  openDialog(priceOnly ? 'Modificar precios · ' + row.name : row.id ? 'Editar material' : 'Nuevo material',form,{
    submit:f => {
      const priceInfo = {price:cents(f.price || '0'),cutPrice:cents(f.cutPrice || '0'),proportional:!!f.proportional};
      if (priceOnly) Object.assign(row,priceInfo);
      else {
        const name = required(f.name,'el nombre del material');
        if (data.materials.some(other => other.id !== row.id && normalized(other.name) === normalized(name))) throw Error('Ya existe un material con ese nombre.');
        if (row.id && (row.stock || data.movements.some(movement => movement.material === row.id) || data.remnants.some(remnant => remnant.material === row.id)) &&
            (f.unit !== row.unit || f.presentation !== row.presentation)) throw Error('Los movimientos y existencias usan la presentación y unidad actuales.');
        const w = f.w ? numeric(f.w,'Largo') : 0, h = f.h ? numeric(f.h,'Ancho') : 0;
        const stock = row.id ? row.stock : numeric(f.stock || '0','Saldo inicial',{min:0,integer:f.unit === 'pieza'});
        const item = {name,presentation:f.presentation,unit:f.unit,w,h,stock,active:true,...priceInfo};
        if (row.id) Object.assign(row,item);
        else {
          const id = keyOf(data.materials);
          data.materials.push({id,...item});
          if (stock) logMovement({...item,id},{kind:'Ajuste',qty:stock,notes:'Saldo inicial',after:stock});
        }
      }
      closeDialog(); save(priceOnly ? 'Precios actualizados.' : 'Material guardado.','Guardar material',row.name || f.name);
    }});
}
const canCut = material => material?.unit === 'pieza' && [presentations[1],presentations[2]].includes(material.presentation);
function materialStart(id, exit, remnant = 0) {
  ui.materialPreset = {material:id,remnant,mode:remnant ? 'Corte' : 'Completo',layout:'A lo alto',cuts:[{}]};
  ui.tabs.almacen = exit ? 'Registrar salida' : 'Registrar entrada';
  nav('almacen');
}
function movementForm(exit) {
  const f = ui.materialPreset;
  const material = byId(data.materials,f.material);
  const profile = material?.presentation === presentations[2];
  const mode = exit && canCut(material) ? f.mode || 'Completo' : 'Completo';
  const remnantOpts = data.remnants.filter(row => !row.used && row.material === material?.id);
  const defectRefs = data.movements.filter(row => row.kind === 'Entrada' && !row.void && row.material === material?.id);
  const cuts = f.cuts || [{}];
  return '<div class="split"><form id="movement-form" class="card pad stack"><h2>Datos de la ' + (exit ? 'salida' : 'entrada') + '</h2>' + fields(
    field('Material','material',f.material,{choices:placeholder('Selecciona un material',opts(active(data.materials))),required:true,wide:true}),
    field('Fecha','date',f.date || dateISO(),{type:'date',required:true}),field(exit ? 'Cliente o destinatario' : 'Proveedor o contacto','contact',f.contact,{choices:placeholder('Sin contacto',materialContacts())}),
    ...(exit && canCut(material) ? [field('Forma de salida','mode',mode,{choices:['Completo','Corte']})] : []),
    ...(mode === 'Completo' ? [field('Cantidad' + (material ? ' (' + material.unit + ')' : ''),'qty',f.qty || '1',{required:true,inputmode:'decimal'}),
      ...(!exit ? [field('Costo unitario de entrada (MXN)','entryPrice',f.entryPrice || '',{inputmode:'decimal'})] : [])] : [
      field('Tomar material de','remnant',f.remnant || '0',{choices:[['0','Hoja o perfil completo'],...remnantOpts.map(row => [row.id,remnantLabel(row)])],wide:true}),
      field('Cobrar material completo · sobrantes del cliente','whole',f.whole,{type:'checkbox',wide:true,
        help:'Cobra la hoja o el perfil completo y asigna los sobrantes al cliente seleccionado.'}),
      ...(profile ? [] : [field('Primer corte','layout',f.layout || 'A lo alto',{choices:['A lo alto','A lo ancho','Un solo sobrante']}),
        field('Conservar sobrantes largos','join',f.join,{type:'checkbox',
          help:'Intenta unir áreas rectangulares contiguas del sobrante después de acomodar los cortes.'})])]),
    field(exit ? 'Revisión al entregar' : 'Revisión al recibir','condition',f.condition || 'Sin defectos visibles',{choices:['Sin defectos visibles','Con defecto']}),
    ...(f.condition === 'Con defecto' ? [field('Descripción del defecto','defect',f.defect,{required:true,wide:true}),
      ...(exit ? [field('Origen del defecto','defectOrigin',f.defectOrigin,{choices:['Sin determinar','Proveedor','Manejo interno','Otro']}),
        field('Entrada de referencia','source',f.source,{choices:placeholder('Sin referencia',defectRefs.map(row => [row.id,materialFolio(row) + ' · ' + dateMX(row.date)]))})] : [])] : []),
    field('Observaciones','notes',f.notes,{type:'textarea',wide:true})) +
    (mode === 'Corte' ? '<div class="stack compact"><h3>' + (profile ? 'Tramo de perfil' : 'Plan de cortes') + '</h3>' +
      (profile ? cuts.slice(0,1) : cuts).map((cut,i) => fields(field((profile ? 'Largo del tramo' : 'Corte ' + (i+1) + ' · largo') + ' (m)','cw'+i,cut.w,{required:true,inputmode:'decimal'}),
        ...(!profile ? [field('Ancho (m)','ch'+i,cut.h,{required:true,inputmode:'decimal'})] : []))).join('') +
      (!profile ? actionsBar(button('Otro corte','add-cut'),button('Quitar último','remove-cut'),button('Probar otro acomodo','alternate-cut')) : '') +
      actionsBar(button('Buscar sobrante compatible','find-remnant')) + '</div>' : '') +
    '<button type="submit" class="primary">Guardar ' + (exit ? 'salida' : 'entrada') + '</button></form>' +
    panel('<h2>' + (mode === 'Corte' ? 'Vista del corte' : 'Resumen del movimiento') + '</h2><div id="movement-preview" aria-live="polite"></div>' +
      (mode === 'Corte' ? actionsBar(button('Ver orden de corte','cut-order'),button('Guardar croquis para PDF','cut-pdf')) : '')) + '</div>';
}
function keepMovement() {
  const form = $('#movement-form');
  if (!form) return;
  const f = readForm(form);
  const old = ui.materialPreset;
  const cuts = (old.cuts || [{}]).map((cut,i) => ({w:f['cw'+i] ?? cut.w,h:f['ch'+i] ?? cut.h}));
  ui.materialPreset = {...old,...f,whole:!!f.whole,join:!!f.join,cuts};
}
function mergeRemnants(free,layout) {
  const joined = free.map(region => ({...region}));
  const axes = layout === 'A lo alto' ? [['y','h','x','w'],['x','w','y','h']] : [['x','w','y','h'],['y','h','x','w']];
  const same = (a,b) => Math.abs(a-b) < 1e-6;
  let changed;
  do {
    changed = false;
    merge: for (const [offset,size,cross,width] of axes) {
      for (let i=0;i<joined.length;i++) {
        for (let j=i+1;j<joined.length;j++) {
          const a = joined[i], b = joined[j];
          if (same(a[cross],b[cross]) && same(a[width],b[width]) &&
              (same(a[offset]+a[size],b[offset]) || same(b[offset]+b[size],a[offset]))) {
            a[offset] = Math.min(a[offset],b[offset]);
            a[size] = round(a[size]+b[size]);
            joined.splice(j,1);
            changed = true;
            break merge;
          }
        }
      }
    }
  } while (changed);
  return joined;
}
function rectanglePlan(w,h,cuts,layout,join = false) {
  if (layout === 'Un solo sobrante' && cuts.length > 1) throw Error('Elige A lo alto o A lo ancho para varios cortes.');
  const free = [{x:0,y:0,w,h}];
  const placed = [];
  const sequence = cuts.map((piece,i) => ({...piece,i})).sort((a,b) => b.w*b.h - a.w*a.h);
  const steps = [];
  sequence.forEach(piece => {
    const options = free.map((space,index) => {
      const fits = piece.w <= space.w + 1e-8 && piece.h <= space.h + 1e-8;
      const rotates = piece.h <= space.w + 1e-8 && piece.w <= space.h + 1e-8;
      return {space,index,rotated:!fits && rotates,valid:fits || rotates};
    }).filter(option => option.valid).sort((a,b) => a.space.w*a.space.h - b.space.w*b.space.h);
    if (!options.length) throw Error('El corte V' + (piece.i+1) + ' no cabe en el origen seleccionado.');
    const {space,index,rotated} = options[0];
    free.splice(index,1);
    const cw = rotated ? piece.h : piece.w, ch = rotated ? piece.w : piece.h;
    const {x,y} = space, rw = round(space.w - cw), rh = round(space.h - ch);
    placed.push({x,y,w:cw,h:ch,index:piece.i + 1,rotated});
    steps.push('V' + (piece.i+1) + ' · ' + fmt(cw) + ' × ' + fmt(ch) + ' m' + (rotated ? ' · girado' : ''));
    if (layout === 'A lo alto') free.push({x:round(x+cw),y,w:rw,h:space.h},{x,y:round(y+ch),w:cw,h:rh});
    else if (layout === 'A lo ancho') free.push({x,y:round(y+ch),w:space.w,h:rh},{x:round(x+cw),y,w:rw,h:ch});
    else if (rw && rh) free.push({x:round(x+cw),y:round(y+ch),w:rw,h:rh});
    else free.push({x:rw ? round(x+cw) : x,y:rh ? round(y+ch) : y,w:rw || space.w,h:rh || space.h,empty:!rw && !rh});
    for (let i=free.length-1;i>=0;i--) if (free[i].w <= 0 || free[i].h <= 0 || free[i].empty) free.splice(i,1);
  });
  return {w,h,placed:placed.sort((a,b) => a.index-b.index),rests:join ? mergeRemnants(free,layout) : free,steps};
}
function movementCalculation(exit,f) {
  const material = byId(data.materials,f.material);
  if (!material) throw Error('Selecciona un material registrado.');
  const remnant = byId(data.remnants,f.remnant);
  const cut = exit && f.mode === 'Corte' && canCut(material);
  const contact = contactName(f.contact);
  if (!cut) {
    const qty = numeric(f.qty || '1','Cantidad',{integer:material.unit === 'pieza'});
    if (exit && qty > material.stock + 1e-8) throw Error('La salida supera las existencias disponibles.');
    const rate = exit ? material.price : (f.entryPrice ? cents(f.entryPrice) : 0);
    return {material,qty,unit:material.unit,rate,amount:Math.round(round(qty*rate)),contact};
  }
  if (remnant && (remnant.used || remnant.material !== material.id)) throw Error('El sobrante seleccionado ya no está disponible.');
  if (!remnant && material.stock < 1) throw Error('No hay piezas completas disponibles.');
  if (remnant?.owner && (remnant.ownerKey ? remnant.ownerKey !== f.contact : remnant.owner !== contact)) throw Error('Selecciona el contacto propietario del sobrante.');
  if (f.whole && remnant) throw Error('El cobro completo aplica al material de origen completo.');
  if (f.whole && !contact) throw Error('Selecciona el cliente que conservará los sobrantes.');
  const w = remnant ? remnant.w : material.w, h = remnant ? remnant.h : material.h;
  if (!(w > 0)) throw Error('Configura el largo del material de origen.');
  const profile = material.presentation === presentations[2];
  let plan, billQty, unit, rate;
  if (profile) {
    const length = numeric(f.cuts?.[0]?.w,'Largo del tramo',{max:w});
    plan = {w,h:.22,placed:[{x:0,y:0,w:length,h:.22,index:1}],rests:w > length ? [{x:length,y:0,w:round(w-length),h:.22}] : [],
      steps:['Cortar un tramo de ' + fmt(length) + ' m desde el extremo del perfil.'],profile:true};
    billQty = length; unit = 'm'; rate = material.proportional ? material.price / material.w : material.cutPrice;
  } else {
    if (!(h > 0)) throw Error('Configura el ancho del material de origen.');
    const cuts = (f.cuts || [{}]).map(piece => ({w:numeric(piece.w,'Largo del corte'),h:numeric(piece.h,'Ancho del corte')}));
    plan = rectanglePlan(w,h,cuts,f.layout || 'A lo alto',f.join);
    billQty = sum(cuts,piece => piece.w*piece.h); unit = 'm²'; rate = material.cutPrice;
  }
  if (f.whole) { billQty = 1; unit = 'pieza'; rate = material.price; }
  if (remnant?.owner) rate = 0;
  return {material,qty:remnant ? 0 : 1,unit:material.unit,rate,amount:Math.round(round(billQty*rate)),plan,billQty,billUnit:unit,remnant,contact,
    owner:remnant?.owner || (f.whole ? contact : ''),ownerKey:remnant?.ownerKey || (f.whole ? f.contact : '')};
}
function planSVG(plan) {
  const scale = Math.min(630 / plan.w,350 / plan.h);
  const x = 40, y = 34;
  const shape = (r,label,fill,stroke) => '<rect x="' + (x+r.x*scale) + '" y="' + (y+r.y*scale) + '" width="' + r.w*scale +
    '" height="' + r.h*scale + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.5"/>' +
    (r.w*scale > 30 && r.h*scale > 18 ? '<text x="' + (x+(r.x+r.w/2)*scale) + '" y="' + (y+(r.y+r.h/2)*scale+4) + '" text-anchor="middle" fill="#162444" font-size="13">' + E(label) + '</text>' : '');
  return '<svg viewBox="0 0 710 ' + (plan.h*scale+68) + '" role="img" aria-label="Plano del corte y sobrantes">' +
    '<rect x="' + x + '" y="' + y + '" width="' + plan.w*scale + '" height="' + plan.h*scale + '" fill="#f6f7fb" stroke="#425574"/>' +
    plan.placed.map(r => shape(r,'V' + r.index,'#b8cef9','#3154a8')).join('') +
    plan.rests.map((r,i) => shape(r,'S' + (i+1),'#d9f0e5','#3c987e')).join('') +
    '<text x="' + x + '" y="20" fill="#243a5f" font-size="15">' + E(fmt(plan.w) + (!plan.profile ? ' × ' + fmt(plan.h) : '') + ' m de origen') + '</text></svg>';
}
function planSummary(result) {
  const plan = result.plan;
  if (!plan) return '';
  return '<div class="cut-view">' + planSVG(plan) + '</div><div class="list fine">' +
    plan.placed.map(piece => '<div>V' + piece.index + ' · ' + E(fmt(piece.w) + (plan.profile ? '' : ' × ' + fmt(piece.h)) + ' m')).map(line => line + '</div>').join('') +
    plan.rests.map((piece,i) => '<div>S' + (i+1) + ' · ' + E(fmt(piece.w) + (plan.profile ? '' : ' × ' + fmt(piece.h)) + ' m · ' + (result.owner || 'Almacén')) + '</div>').join('') + '</div>';
}
function refreshMovement() {
  const display = $('#movement-preview');
  if (!display) return;
  keepMovement();
  const f = ui.materialPreset;
  const material = byId(data.materials,f.material);
  try {
    const result = movementCalculation(ui.tabs.almacen === 'Registrar salida',f);
    display.innerHTML = '<div class="stack compact">' + (result.plan ? planSummary(result) : '<p>' + E(material.name) + '</p>') +
      '<p class="fine">Disponible: ' + E(fmt(material.stock) + ' ' + material.unit) + '</p>' +
      '<div class="flow between total"><span>Importe</span><span>' + cash(result.amount) + '</span></div></div>';
  } catch (error) {
    display.innerHTML = '<p>' + E(error.message) + '</p>' + (material ? '<p class="fine">Disponible: ' + E(fmt(material.stock) + ' ' + material.unit) + '</p>' : '');
  }
}
function logMovement(material,fields) {
  const row = {id:keyOf(data.movements),material:material.id,name:material.name,unit:material.unit,date:dateISO(),contact:'',qty:0,rate:0,
    amount:0,notes:'',void:false,condition:'Sin defectos visibles',after:material.stock,...fields};
  data.movements.push(row);
  return row;
}
function saveMovement() {
  keepMovement();
  const f = ui.materialPreset;
  const exit = ui.tabs.almacen === 'Registrar salida';
  const result = movementCalculation(exit,f);
  const {material,qty,amount,rate,remnant,plan} = result;
  const defect = f.condition === 'Con defecto' ? required(f.defect,'la descripción del defecto') : '';
  material.stock = round(material.stock + (exit ? -qty : qty));
  if (remnant) remnant.used = true;
  const row = logMovement(material,{kind:exit ? 'Salida' : 'Entrada',date:f.date,contact:result.contact,qty,amount,rate,notes:clean(f.notes),
    condition:f.condition,defect,defectOrigin:f.defectOrigin || '',source:Number(f.source || 0),plan:plan || null,
    billQty:result.billQty || qty,billUnit:result.billUnit || result.unit,remnant:remnant?.id || 0});
  if (plan) plan.rests.forEach(rest => data.remnants.push({id:keyOf(data.remnants),material:material.id,w:rest.w,h:plan.profile ? 0 : rest.h,
    owner:result.owner,ownerKey:result.ownerKey,origin:materialFolio(row),used:false}));
  ui.materialPreset = {};
  ui.tabs.almacen = 'Movimientos y PDF';
  save('Movimiento ' + materialFolio(row) + ' guardado.','Guardar ' + row.kind.toLowerCase(),materialFolio(row));
}
function movementTable(list,interactive) {
  return table(['Folio','Fecha','Movimiento','Material','Contacto','Cantidad','Importe',...(interactive ? ['Acciones'] : [])], list.map(row => [
    E(materialFolio(row)),dateMX(row.date),pill(row.void ? 'Anulado' : row.kind),E(row.name),E(row.contact || '—'),
    E(fmt(row.billQty ?? row.qty) + ' ' + (row.billUnit || row.unit)),cash(row.amount),
    ...(interactive ? [rowActions(button('Detalle','movement-detail',row.id),button('Comprobante','movement-pdf',row.id),
      ...(!row.void ? [button('Corregir','correct-movement',row.id)] : []))] : [])
  ]));
}
function movementDetail(id) {
  const row = byId(data.movements,id);
  if (!row) return;
  openDialog('Movimiento · ' + materialFolio(row),kv([['Material',row.name],['Movimiento',row.void ? 'Anulado' : row.kind],['Fecha',dateMX(row.date)],
    ['Contacto',row.contact],['Condición',row.condition],['Defecto',row.defect],['Origen del defecto',row.defectOrigin],
    ['Entrada de referencia',row.source ? materialFolio(byId(data.movements,row.source)) : ''],['Observaciones',row.notes],['Aclaración',row.correction],['Importe',cash(row.amount)]]) +
    (row.plan ? planSummary({plan:row.plan}) : ''),{extra:button('Guardar comprobante para PDF','movement-pdf',id)});
}
function adjustMaterial(id) {
  const material = byId(data.materials,id);
  if (!material) return;
  openDialog('Ajustar saldo · ' + material.name,fields(field('Saldo físico (' + material.unit + ')','stock',material.stock,{required:true,inputmode:'decimal'}),
    field('Motivo','reason','',{required:true,wide:true})),{submit:f => {
    const stock = numeric(f.stock,'Saldo físico',{min:0,integer:material.unit === 'pieza'});
    const reason = required(f.reason,'el motivo');
    const difference = round(stock - material.stock);
    material.stock = stock;
    logMovement(material,{kind:'Ajuste',qty:difference,notes:reason});
    closeDialog(); save('Ajuste registrado.','Ajustar saldo',material.name);
  }});
}
function correctMovement(id) {
  const row = byId(data.movements,id);
  const material = row && byId(data.materials,row.material);
  if (!material || row.void) return;
  openDialog('Corregir movimiento · ' + materialFolio(row),'<p>Registra una aclaración si el movimiento ocurrió. Selecciona anulación cuando el registro fue erróneo.</p>' +
    fields(field('Motivo','reason','',{required:true,wide:true}),field('Corrección','kind','Aclaración',{choices:['Aclaración','Anular registro']}),
      field('Nuevo saldo físico (opcional)','stock','',{inputmode:'decimal'})),{submit:f => {
      const reason = required(f.reason,'el motivo');
      if (f.kind === 'Anular registro') {
        const children = data.remnants.filter(remnant => remnant.origin === materialFolio(row));
        if (children.some(remnant => remnant.used)) throw Error('Se usó un sobrante de este movimiento. Registra una aclaración.');
        if (data.movements.some(other => other.source === row.id && !other.void)) throw Error('Otro movimiento usa esta entrada como referencia.');
        const stock = round(material.stock + (row.kind === 'Salida' ? row.qty : -row.qty));
        if (stock < 0) throw Error('La anulación dejaría existencias negativas.');
        material.stock = stock;
        row.void = true;
        const original = byId(data.remnants,row.remnant);
        if (original) original.used = false;
        children.forEach(remnant => { remnant.used = true; });
      } else if (f.stock) {
        const stock = numeric(f.stock,'Saldo físico',{min:0,integer:material.unit === 'pieza'});
        const qty = round(stock - material.stock);
        material.stock = stock;
        logMovement(material,{kind:'Ajuste',qty,notes:reason,source:row.id});
      }
      row.correction = reason;
      closeDialog(); save('Corrección registrada.','Corregir movimiento',materialFolio(row));
    }});
}
function newRemnant() {
  openDialog('Registrar sobrante existente',fields(
    field('Material','material','',{choices:placeholder('Selecciona un material',opts(data.materials.filter(canCut))),required:true,wide:true}),
    field('Largo (m)','w','',{required:true,inputmode:'decimal'}),field('Ancho (m), para hojas','h','',{inputmode:'decimal'}),
    field('Propietario','owner','',{choices:placeholder('Almacén',materialContacts()),wide:true})),
    {submit:f => {
      const material = byId(data.materials,f.material);
      if (!canCut(material)) throw Error('Selecciona una hoja o un perfil.');
      const w = numeric(f.w,'Largo'), h = material.presentation === presentations[1] ? numeric(f.h,'Ancho') : 0;
      data.remnants.push({id:keyOf(data.remnants),material:material.id,w,h,owner:contactName(f.owner),ownerKey:f.owner,origin:'Registro manual',used:false});
      closeDialog(); save('Sobrante registrado.','Registrar sobrante',material.name);
    }});
}
function findRemnant() {
  keepMovement();
  const f = ui.materialPreset;
  const candidates = data.remnants.filter(row => !row.used && row.material === Number(f.material) && (!row.owner || (row.ownerKey ? row.ownerKey === f.contact : row.owner === contactName(f.contact)))).filter(row => {
    try { movementCalculation(true,{...f,whole:false,remnant:row.id}); return true; } catch { return false; }
  });
  openDialog('Sobrantes compatibles',table(['Sobrante','Propiedad','Acciones'],candidates.map(row => [
    E(remnantLabel(row)),E(row.owner || 'Almacén'),button('Usar este sobrante','select-remnant',row.id)
  ]),'Captura las medidas para buscar un sobrante disponible y compatible.'));
}
const currentSketch = () => data.drawings[ui.cropMode];
const currentGroup = () => byId(currentSketch().groups,currentSketch().group) || currentSketch().groups[0];
const currentPiece = () => byId(currentGroup().pieces,currentSketch().piece);
const positionSides = ['Separado','Derecha','Izquierda','Arriba','Abajo'];
const horizontalJoin = side => side === 'Derecha' || side === 'Izquierda';
const positionAlignments = side => horizontalJoin(side) || side === 'Separado'
  ? ['Abajo','Centro','Arriba'] : ['Izquierda','Centro','Derecha'];
const sketchPlanes = ['Al frente','Detrás'];
const blankPiece = (id = 1) => ({id,name:'Vidrio '+id,label:'',w:1,h:.75,shape:'Rectangular',arc:0,edge:{},side:'Separado',reference:0,
  align:'Abajo',gap:0,offset:0,overlap:0,plane:'Al frente',features:[]});
function validSketch(sketch) {
  return !!(sketch && Array.isArray(sketch.groups) && sketch.groups.length && sketch.groups.every(group =>
    group && Array.isArray(group.pieces) && group.pieces.every(piece => piece && typeof piece.id === 'number' &&
      Number.isFinite(piece.w) && piece.w > 0 && Number.isFinite(piece.h) && piece.h > 0 && Array.isArray(piece.features) &&
      piece.features.every(feature => feature && typeof feature.type === 'string'))));
}
function positionReferences(pieces,piece) {
  if (piece.side === 'Separado' && pieces.some(row => row.side !== 'Separado' && row.reference === piece.id)) return [];
  const excluded = new Set([piece.id]);
  for (const id of excluded) {
    pieces.filter(row => row.side !== 'Separado' && row.reference === id).forEach(row => excluded.add(row.id));
  }
  return pieces.filter(row => !excluded.has(row.id));
}
function drawingPositions(pieces) {
  const byGlass = new Map(pieces.map(piece => [piece.id,piece]));
  const ordered = new Map();
  const path = new Set();
  function place(piece) {
    if (ordered.has(piece.id)) return ordered.get(piece.id);
    if (path.has(piece.id)) throw Error('La unión formaría un círculo. Un vidrio de la pareja debe quedar como referencia.');
    path.add(piece.id);
    let x,y;
    if (!positionSides.includes(piece.side)) throw Error('Posición inválida.');
    if (piece.side === 'Separado') {
      x = Math.max(-.35,...[...ordered.values()].map(item => item.x + item.w)) + .35; y = 0;
    } else {
      const parent = byGlass.get(piece.reference);
      if (!parent || parent === piece) throw Error('Selecciona otro vidrio como referencia.');
      const ref = place(parent);
      const horizontal = horizontalJoin(piece.side);
      const alignments = positionAlignments(piece.side);
      if (!alignments.includes(piece.align)) throw Error('Elige una alineación válida para ese lado.');
      if (!Number.isFinite(piece.gap) || piece.gap < 0 || piece.gap > 100 || !Number.isFinite(piece.offset) || Math.abs(piece.offset) > 100) {
        throw Error('Revisa la separación y el desfase.');
      }
      if (!Number.isFinite(piece.overlap) || piece.overlap < 0 || !sketchPlanes.includes(piece.plane)) throw Error('Traslape o plano inválido.');
      if (piece.overlap && piece.gap) throw Error('Usa separación o traslape para la misma unión.');
      const axis = horizontal ? 'w' : 'h';
      if (piece.overlap) {
        if (piece.shape !== 'Rectangular' || ref.shape !== 'Rectangular') throw Error('El traslape está disponible entre vidrios rectangulares.');
        if (piece.overlap >= Math.min(piece[axis],ref[axis])*100) throw Error('El traslape debe ser menor que las dos piezas en ese sentido.');
      }
      const gap = piece.gap - piece.overlap / 100;
      const across = horizontal ? 'h' : 'w';
      const delta = ref[across] - piece[across];
      const offset = (piece.align === alignments[0] ? 0 : piece.align === 'Centro' ? delta/2 : delta) + piece.offset;
      if (piece.overlap && Math.min(ref[across],offset + piece[across])-Math.max(0,offset) <= 1e-9) {
        throw Error('El desfase deja los vidrios sin contacto para el traslape.');
      }
      if (horizontal) {
        x = piece.side === 'Derecha' ? ref.x + ref.w + gap : ref.x - piece.w - gap;
        y = ref.y + offset;
      } else {
        x = ref.x + offset;
        y = piece.side === 'Arriba' ? ref.y + ref.h + gap : ref.y - piece.h - gap;
      }
    }
    const resolved = {...piece,x,y,overlap:piece.side === 'Separado' ? 0 : piece.overlap};
    ordered.set(piece.id,resolved);
    path.delete(piece.id);
    return resolved;
  }
  pieces.forEach(place);
  return pieces.map(piece => ordered.get(piece.id));
}
function drawingLayers(pieces) {
  const behind = new Map(pieces.map(piece => [piece.id,[]]));
  pieces.filter(piece => piece.overlap).forEach(piece => {
    if (piece.plane === 'Al frente') behind.get(piece.id).push(piece.reference);
    else behind.get(piece.reference).push(piece.id);
  });
  const drawn = new Set();
  const layers = [];
  while (layers.length < pieces.length) {
    const ready = pieces.filter(piece => !drawn.has(piece.id) && behind.get(piece.id).every(id => drawn.has(id)));
    if (!ready.length) throw Error('Las capas del traslape forman un ciclo.');
    ready.forEach(piece => { drawn.add(piece.id); layers.push(piece); });
  }
  return layers;
}
function drawingIntersection(a,b) {
  return {left:Math.max(a.x,b.x),right:Math.min(a.x+a.w,b.x+b.w),bottom:Math.max(a.y,b.y),top:Math.min(a.y+a.h,b.y+b.h)};
}
function drawingConflicts(pieces) {
  const conflicts = [];
  pieces.forEach((piece,i) => pieces.slice(i+1).forEach(other => {
    if (piece.overlap && piece.reference === other.id || other.overlap && other.reference === piece.id) return;
    const {left,right,bottom,top} = drawingIntersection(piece,other);
    if (right-left > 1e-9 && top-bottom > 1e-9) conflicts.push('V' + piece.id + ' con V' + other.id);
  }));
  return conflicts;
}
const cutBoards = ['Izquierda','Derecha','Arriba','Abajo'];
const cutCorners = ['Superior izquierda','Superior derecha','Inferior izquierda','Inferior derecha'];
const holeShapes = ['Rectángulo','Cuadrado','Círculo','Triángulo'];
const triangleDirections = ['Arriba','Derecha','Abajo','Izquierda'];
const notchType = 'Saque de esquina / borde';
let cutPlacement = null;
const isHardware = feature => feature.type === 'Clip' || feature.type === 'Bisagra';
const isPerforation = feature => feature.type === 'Perforación';
const isInsideCut = feature => feature.type === 'Recorte interior';
const isNotch = feature => feature.type === notchType;
const detailCode = feature => ({Perforación:'P',Clip:'CL',Bisagra:'BI','Recorte interior':'R',[notchType]:'S'})[feature.type] + (feature.number ?? feature.id);
const sideSign = edge => edge === 'Izquierda' || edge === 'Abajo' ? 1 : -1;
const borderOrigin = (edge,length) => sideSign(edge) === 1 ? 0 : length;
const hardwareEnds = edge => horizontalJoin(edge) ? ['Arriba','Abajo'] : ['Izquierda','Derecha'];
const glassEpsilon = 1e-9;
const cycleSides = points => points.map((point,i) => [point,points[(i+1)%points.length]]);
const polygonRect = ([x,y,X,Y]) => [[x,y],[X,y],[X,Y],[x,Y]];
function oldCutFeature(feature,piece) {
  if (isPerforation(feature) && feature.dx == null) return {...feature,refX:'Izquierda',refY:'Abajo',dx:feature.x,dy:feature.y,diameter:feature.size*10};
  if (isInsideCut(feature) && feature.dx == null) return {...feature,refX:'Izquierda',refY:'Abajo',dx:feature.x,dy:feature.y,orientation:'Arriba'};
  if (isHardware(feature) && !feature.from) {
    return {...feature,from:horizontalJoin(feature.edge) ? 'Abajo' : 'Izquierda',distance:horizontalJoin(feature.edge) ? feature.y : feature.x};
  }
  if (isNotch(feature) && !feature.kind) {
    const vertical = horizontalJoin(feature.edge);
    const size = vertical ? feature.height : feature.size, height = vertical ? feature.size : feature.height;
    const start = vertical ? feature.y-feature.height : feature.x;
    const length = (vertical ? piece.h : piece.w)*100;
    if (start > glassEpsilon && start+size < length-glassEpsilon) return {...feature,kind:'U',location:feature.edge,size,height,start};
    const upper = vertical ? start > glassEpsilon : feature.edge === 'Arriba';
    const left = vertical ? feature.edge === 'Izquierda' : start <= glassEpsilon;
    return {...feature,kind:'L',location:(upper ? 'Superior ' : 'Inferior ') + (left ? 'izquierda' : 'derecha'),start:0};
  }
  return feature;
}
function notchRect(feature,piece) {
  const a = feature.size/100, b = feature.height/100, start = feature.start/100;
  if (feature.kind === 'L') {
    const left = feature.location.endsWith('izquierda'), top = feature.location.startsWith('Superior');
    return [left ? 0 : piece.w-a,top ? piece.h-b : 0,left ? a : piece.w,top ? piece.h : b];
  }
  if (feature.location === 'Arriba') return [start,piece.h-b,start+a,piece.h];
  if (feature.location === 'Abajo') return [start,0,start+a,b];
  if (feature.location === 'Izquierda') return [0,start,b,start+a];
  return [piece.w-b,start,piece.w,start+a];
}
function outerGlassPoints(piece) {
  const {w,h} = piece;
  if (piece.shape === 'Descuadrado' && piece.edge?.base) {
    const {base,top,left,right,align} = piece.edge;
    const x = align === 'Inferior derecha' ? Math.max(0,top-base) : 0;
    const upper = align === 'Inferior derecha' ? x+base-top : 0;
    return [[x,0],[x+base,0],[upper+top,right],[upper,left]];
  }
  if (piece.shape === 'Medio punto') {
    const arc = (piece.arc || w*50)/100;
    return [[0,0],[w,0],...Array.from({length:513},(_,i) => {
      const angle = i*Math.PI/512;
      return [w/2*(1+Math.cos(angle)),h-arc+arc*Math.sin(angle)];
    })];
  }
  return polygonRect([0,0,w,h]);
}
function diskInGlass(piece,x,y,radius = 0) {
  if (piece.shape === 'Circular') return Math.hypot(x-piece.w/2,y-piece.h/2)+radius <= piece.w/2+glassEpsilon;
  return cycleSides(outerGlassPoints(piece)).every(([[a,b],[A,B]]) =>
    (A-a)*(y-b)-(B-b)*(x-a) >= (radius-glassEpsilon)*Math.hypot(A-a,B-b));
}
function featureCenter(feature,piece,segments = new Map()) {
  return ['X','Y'].map((axis,i) => {
    const length = i ? piece.h : piece.w;
    const key = feature['segment'+axis];
    const segment = key ? segments.get(key) : null;
    if (key && (!segment || horizontalJoin(segment.edge) !== !i)) throw Error(detailCode(feature) + ': la referencia ' + key + ' ya no está disponible en ese eje.');
    const edge = segment?.edge || feature['ref'+axis];
    if (!(i ? ['Arriba','Abajo'] : ['Izquierda','Derecha']).includes(edge)) throw Error('Selecciona los dos bordes de referencia.');
    const origin = segment ? segment.a[i] : borderOrigin(edge,length);
    return {edge,origin,position:origin+sideSign(edge)*feature['d'+axis.toLowerCase()]/100};
  });
}
function insideCutGeometry(feature,piece) {
  const axes = featureCenter(feature,piece);
  const [x,y] = axes.map(axis => axis.position);
  const w = feature.size/100, h = (['Círculo','Cuadrado'].includes(feature.shape) ? feature.size : feature.height)/100;
  const angle = -triangleDirections.indexOf(feature.orientation || 'Arriba')*Math.PI/2;
  const polygon = feature.shape === 'Triángulo' ? [[-w/2,-h/3],[w/2,-h/3],[0,2*h/3]].map(([a,b]) =>
    [x+a*Math.cos(angle)-b*Math.sin(angle),y+a*Math.sin(angle)+b*Math.cos(angle)]) : polygonRect([x-w/2,y-h/2,x+w/2,y+h/2]);
  return {feature,axes,x,y,polygon,radius:feature.shape === 'Círculo' ? w/2 : 0};
}
function cutSegments(piece,notches,interiors) {
  const segments = new Map();
  function add(feature,points,x,y) {
    for (const [a,b] of cycleSides(points)) {
      const vertical = Math.abs(a[0]-b[0]) < glassEpsilon;
      const horizontal = Math.abs(a[1]-b[1]) < glassEpsilon;
      if (!vertical && !horizontal) continue;
      if (isNotch(feature) && (vertical ? a[0] <= glassEpsilon || a[0] >= piece.w-glassEpsilon : a[1] <= glassEpsilon || a[1] >= piece.h-glassEpsilon)) continue;
      const low = vertical ? a[0] < x : a[1] < y;
      const edge = vertical ? low ? 'Derecha' : 'Izquierda' : low ? 'Arriba' : 'Abajo';
      const side = vertical ? low ? 'izquierdo' : 'derecho' : low ? 'inferior' : 'superior';
      segments.set(detailCode(feature) + ' · ' + side,{edge,a,b});
    }
  }
  notches.forEach(({feature,rect:[x,y,X,Y]}) => add(feature,polygonRect([x,y,X,Y]),(x+X)/2,(y+Y)/2));
  interiors.filter(item => !item.radius).forEach(({feature,polygon,x,y}) => add(feature,polygon,x,y));
  return segments;
}
function hardwareGeometry(feature,piece,segments) {
  const segment = feature.segment ? segments.get(feature.segment) : null;
  if (feature.segment && !segment) throw Error(detailCode(feature) + ': reubica el herraje antes de eliminar su borde de referencia.');
  const edge = segment?.edge || feature.edge;
  if (!cutBoards.includes(edge) || !hardwareEnds(edge).includes(feature.from)) throw Error('Elige un borde y un extremo de referencia compatibles.');
  const vertical = horizontalJoin(edge), length = vertical ? piece.h : piece.w;
  const origin = borderOrigin(feature.from,length);
  const distance = origin+sideSign(feature.from)*feature.distance/100;
  const cross = segment ? segment.a[vertical ? 0 : 1] : borderOrigin(edge,vertical ? piece.w : piece.h);
  return {feature,segment,edge,vertical,origin,length,point:vertical ? [cross,distance] : [distance,cross]};
}
function glassDetails(piece) {
  const features = piece.features.map(feature => oldCutFeature(feature,piece));
  const notches = features.filter(isNotch).map(feature => ({feature,rect:notchRect(feature,piece)}));
  const interiors = features.filter(isInsideCut).map(feature => insideCutGeometry(feature,piece));
  const segments = cutSegments(piece,notches,interiors);
  const holes = features.filter(isPerforation).map(feature => {
    const axes = featureCenter(feature,piece,segments);
    const [x,y] = axes.map(axis => axis.position);
    return {feature,axes,x,y,radius:(feature.diameter || 0)/2000};
  });
  const hardware = features.filter(isHardware).map(feature => hardwareGeometry(feature,piece,segments));
  return {features,notches,interiors,segments,holes,hardware};
}
function polygonDistance(point,a,b) {
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const t = Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy);
}
function cutTouchesDisk(cut,x,y,radius = 0) {
  if (cut.radius) return Math.hypot(x-cut.x,y-cut.y) <= cut.radius+radius+glassEpsilon;
  const sides = cycleSides(cut.polygon);
  return sides.every(([[a,b],[A,B]]) => (A-a)*(y-b)-(B-b)*(x-a) >= -glassEpsilon) ||
    sides.some(([a,b]) => polygonDistance([x,y],a,b) <= radius+glassEpsilon);
}
function cutCollision(a,b) {
  if (a.radius) return cutTouchesDisk(b,a.x,a.y,a.radius);
  if (b.radius) return cutTouchesDisk(a,b.x,b.y,b.radius);
  return [...cycleSides(a.polygon),...cycleSides(b.polygon)].every(([[x,y],[X,Y]]) => {
    const axis = ([u,v]) => u*(y-Y)+v*(X-x);
    const u = a.polygon.map(axis), v = b.polygon.map(axis);
    return Math.min(...u) <= Math.max(...v)+glassEpsilon && Math.min(...v) <= Math.max(...u)+glassEpsilon;
  });
}
function checkGlassDetails(piece) {
  const {features,notches,interiors,holes,hardware} = glassDetails(piece);
  if (notches.length > 12 || interiors.length > 30 || holes.length > 100 || hardware.length > 100) throw Error('Máximo por vidrio: 12 saques, 30 recortes interiores, 100 perforaciones y 100 herrajes.');
  if (notches.length && piece.shape !== 'Rectangular') throw Error('Los saques de borde se trabajan en vidrio rectangular.');
  if (hardware.length && ['Circular','Descuadrado'].includes(piece.shape)) throw Error('Los clips y bisagras necesitan un borde compatible. Usa vidrio rectangular o de medio punto.');
  features.filter(feature => feature.type.startsWith('Franja') || feature.type.startsWith('Línea')).forEach(feature => checkFeature(feature,piece));
  notches.forEach(({feature,rect:[x,y,X,Y]},i) => {
    const code = detailCode(feature);
    if (feature.size < .001 || feature.height < .001 || x < -glassEpsilon || y < -glassEpsilon ||
        X > piece.w+glassEpsilon || Y > piece.h+glassEpsilon || X-x >= piece.w-glassEpsilon || Y-y >= piece.h-glassEpsilon) {
      throw Error(code + ': el saque debe caber y conservar vidrio alrededor.');
    }
    if (feature.kind === 'U' && (feature.start <= 0 || (feature.start+feature.size)/100 >= (horizontalJoin(feature.location) ? piece.h : piece.w)-glassEpsilon)) {
      throw Error(code + ': el saque U debe quedar entre las esquinas. Usa L para recortar una esquina.');
    }
    const touches = notches.slice(0,i).some(({rect:[a,b,A,B]}) =>
      Math.min(X,A) >= Math.max(x,a)-glassEpsilon && Math.min(Y,B) >= Math.max(y,b)-glassEpsilon);
    if (touches) throw Error(code + ': los saques no pueden tocarse ni superponerse.');
  });
  interiors.forEach((cut,i) => {
    const {feature,x,y,radius,polygon} = cut;
    const code = detailCode(feature);
    if (feature.size < .001 || (!radius && feature.shape !== 'Cuadrado' && feature.height < .001) ||
        (radius ? !diskInGlass(piece,x,y,radius+2*glassEpsilon) : polygon.some(([a,b]) => !diskInGlass(piece,a,b,2*glassEpsilon)))) {
      throw Error(code + ': el recorte debe quedar totalmente dentro del vidrio y sin tocar el borde.');
    }
    if (notches.some(({rect}) => cutCollision(cut,{polygon:polygonRect(rect)}))) throw Error(code + ': el recorte toca o invade un saque.');
    if (interiors.slice(0,i).some(previous => cutCollision(cut,previous))) throw Error(code + ': el recorte toca o invade otro recorte.');
  });
  const inNotch = (x,y,radius = 0) => notches.some(({rect:[a,b,A,B]}) => {
    const dx = Math.max(a-x,0,x-A), dy = Math.max(b-y,0,y-B);
    return dx <= glassEpsilon && dy <= glassEpsilon || dx*dx+dy*dy < radius*radius-1e-12;
  });
  holes.forEach(({feature,x,y,radius},i) => {
    const code = detailCode(feature);
    if (!diskInGlass(piece,x,y,radius)) throw Error(code + ': el círculo debe quedar completamente dentro del vidrio.');
    if (inNotch(x,y,radius) || interiors.some(cut => cutTouchesDisk(cut,x,y,radius))) throw Error(code + ': la perforación invade un saque o un recorte.');
    if (holes.slice(0,i).some(other => (x-other.x)**2+(y-other.y)**2 < (radius+other.radius)**2-1e-12)) throw Error(code + ': la perforación se superpone con otra.');
  });
  hardware.forEach(({feature,point:[x,y],segment,edge,vertical}) => {
    const code = detailCode(feature);
    if (feature.distance < 0 || feature.distance > (vertical ? piece.h : piece.w)*100) throw Error(code + ': el centro debe quedar en el largo del borde.');
    if (segment) {
      if ([x,y].some((value,i) => value < Math.min(segment.a[i],segment.b[i])-glassEpsilon || value > Math.max(segment.a[i],segment.b[i])+glassEpsilon)) {
        throw Error(code + ': el centro debe quedar en el tramo seleccionado.');
      }
    } else if (inNotch(x,y) || piece.shape === 'Medio punto' && (edge === 'Arriba' || y > piece.h-(piece.arc || piece.w*50)/100+glassEpsilon)) {
      throw Error(code + ': coloca el herraje en un tramo recto disponible.');
    }
    if (interiors.some(cut => !feature.segment?.startsWith(detailCode(cut.feature) + ' ·') && cutTouchesDisk(cut,x,y))) {
      throw Error(code + ': el herraje invade un recorte.');
    }
  });
}
function cutOutline(piece,notches) {
  const xs = [...new Set([0,piece.w,...notches.flatMap(({rect}) => [rect[0],rect[2]])])].sort((a,b) => a-b);
  const ys = [...new Set([0,piece.h,...notches.flatMap(({rect}) => [rect[1],rect[3]])])].sort((a,b) => a-b);
  const edges = new Map();
  for (let i=1;i<xs.length;i++) for (let j=1;j<ys.length;j++) {
    const [x,X] = [xs[i-1],xs[i]], [y,Y] = [ys[j-1],ys[j]];
    if (notches.some(({rect:[a,b,A,B]}) => a < (x+X)/2 && (x+X)/2 < A && b < (y+Y)/2 && (y+Y)/2 < B)) continue;
    cycleSides(polygonRect([x,y,X,Y])).forEach(([a,b]) => {
      if (!edges.delete(b + '|' + a)) edges.set(a + '|' + b,[a,b]);
    });
  }
  if (!edges.size) throw Error('El contorno debe conservar vidrio alrededor del saque.');
  const links = new Map([...edges.values()].map(([a,b]) => [a.join(','),b]));
  const start = edges.values().next().value[0];
  const points = [];
  let next = start;
  do {
    points.push(next);
    next = links.get(next.join(','));
  } while (next && next.join(',') !== start.join(',') && points.length < edges.size);
  if (!next || points.length !== edges.size) throw Error('El contorno debe permanecer conectado.');
  return points;
}
function shapePath(piece,w,h,notches = []) {
  if (piece.shape === 'Rectangular' && notches.length) {
    return 'M' + cutOutline(piece,notches).map(([x,y]) => x*w/piece.w + ' ' + (h-y*h/piece.h)).join('L') + 'Z';
  }
  if (piece.shape === 'Circular') return 'M0 ' + h/2 + ' A ' + w/2 + ' ' + h/2 + ' 0 1 1 ' + w + ' ' + h/2 + ' A ' + w/2 + ' ' + h/2 + ' 0 1 1 0 ' + h/2 + 'Z';
  if (piece.shape === 'Medio punto') {
    const arc = Math.min(h,((piece.arc || piece.w*50)/100) / piece.h * h);
    return 'M0 ' + h + ' V' + arc + ' A' + w/2 + ' ' + arc + ' 0 0 1 ' + w + ' ' + arc + ' V' + h + 'Z';
  }
  if (piece.shape === 'Descuadrado' && piece.edge?.base) {
    const {base,top,left,right,align} = piece.edge;
    const offset = align === 'Inferior derecha' ? Math.max(0,top-base) : 0;
    const far = align === 'Inferior derecha' ? offset+base-top : 0;
    const bound = (offset+base) / piece.w * w;
    return 'M' + (offset / piece.w * w) + ' ' + h + ' H' + bound + ' L' + ((far+top)/piece.w*w) + ' ' +
      (h-right/piece.h*h) + ' L' + (far/piece.w*w) + ' ' + (h-left/piece.h*h) + 'Z';
  }
  return 'M0 0H' + w + 'V' + h + 'H0Z';
}
function featureDrawing(feature,piece,w,h) {
  const {type,orientation,edge} = feature;
  const px = w / piece.w / 100;
  const py = h / piece.h / 100;
  const horizontal = orientation === 'Horizontal';
  const fromTopOrRight = edge === 'Arriba' || edge === 'Derecha';
  if (type === 'Franja esmerilada' || type === 'Franja clara') {
    const band = feature.size * (horizontal ? py : px);
    const distance = feature.distance * (horizontal ? py : px);
    const x = horizontal ? 0 : (edge === 'Derecha' ? w-distance-band : distance);
    const y = horizontal ? (edge === 'Arriba' ? distance : h-distance-band) : 0;
    return '<rect x="' + x + '" y="' + y + '" width="' + (horizontal ? w : band) + '" height="' + (horizontal ? band : h) +
      '" fill="' + (type === 'Franja clara' ? '#eaf3ff' : 'url(#frost-hatch)') + '"/>';
  }
  const d = feature.distance * (horizontal ? py : px);
  const t = horizontal ? (edge === 'Arriba' ? d : h-d) : (fromTopOrRight ? w-d : d);
  const limit = horizontal ? w : h;
  const unit = horizontal ? px : py;
  const finish = feature.length ? (feature.start + feature.length) * unit : limit;
  let a = feature.start * unit, b = finish;
  if (feature.direction === 'Desde derecha' || feature.direction === 'Desde abajo') [a,b] = [limit-b,limit-a];
  const x1 = horizontal ? a : t, x2 = horizontal ? b : t, y1 = horizontal ? t : a, y2 = horizontal ? t : b;
  const offsets = {Arriba:[0,-6],Abajo:[0,13],Izquierda:[-9,-5],Derecha:[9,-5]};
  const [dx,dy] = offsets[feature.textPosition] || offsets.Abajo;
  return '<line x1="' + x1 + '" x2="' + x2 + '" y1="' + y1 + '" y2="' + y2 + '" stroke="#475d68" stroke-width="1.45"' +
    (feature.style === 'Punteada' ? ' stroke-dasharray="5 3"' : '') + '/>' +
    (feature.text ? cutText((x1+x2)/2+dx,(y1+y2)/2+dy,feature.text,'#475d68','middle') : '') +
    (feature.length ? cutText(x2+5,y2-5,'L: ' + fmt(feature.length) + ' cm','#475d68') : '');
}
function cutText(x,y,value,color,anchor = 'start') {
  return '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" fill="' + color + '" font-size="11">' + E(value) + '</text>';
}
function cutGuide(points,color) {
  return '<path d="M' + points.map(p => p.join(' ')).join('L') + '" fill="none" stroke="' + color + '" stroke-dasharray="3 3"/>';
}
function referenceGuide(feature,w,h,scale) {
  if (!feature.distance) return '';
  const distance = feature.distance*scale/100, label = fmt(feature.distance) + ' cm';
  if (feature.orientation === 'Horizontal') {
    const near = feature.edge === 'Arriba' ? 0 : h;
    const far = near === 0 ? distance : h-distance;
    return cutGuide([[w,near],[w+18,near],[w+18,far],[w,far]],'#607d85') +
      cutText(w+22,(near+far)/2,label,'#475d68');
  }
  const near = feature.edge === 'Izquierda' ? 0 : w;
  const far = near === 0 ? distance : w-distance;
  return cutGuide([[near,0],[near,-29],[far,-29],[far,0]],'#607d85') + cutText((near+far)/2,-34,label,'#475d68','middle');
}
function cutCross(x,y,color,size = 4) {
  return '<path d="M' + (x-size) + ' ' + y + 'h' + size*2 + 'M' + x + ' ' + (y-size) + 'v' + size*2 + '" fill="none" stroke="' + color + '"/>';
}
function cutTag(feature,markup,interactive) {
  return '<g' + (interactive ? ' data-cut-detail="' + E(feature.id) + '" role="button" tabindex="0" aria-label="' + E('Editar ' + detailCode(feature)) + '"' : '') + '>' + markup + '</g>';
}
function centerGuides(item,point,color) {
  return item.axes.map(({edge,origin},i) => {
    const {x,y,feature} = item;
    const [cx,cy] = point(x,y), [a,b] = i ? point(x,origin) : point(origin,y);
    const [tx,ty] = i ? [cx+8,(cy+b)/2] : [(cx+a)/2,cy+16];
    const name = feature['segment'+(i ? 'Y' : 'X')] || edge.toLowerCase();
    return cutGuide([[a,b],[cx,cy]],color) + cutText(tx,ty,detailCode(feature) + ' · ' + fmt(i ? feature.dy : feature.dx) + ' cm',color,i ? 'start' : 'middle') +
      cutText(tx,ty+13,'Desde ' + name,color,i ? 'start' : 'middle');
  }).join('');
}
function hardwareSilhouette(type) {
  const arc = (u,v,start,length,steps) => Array.from({length:steps+1},(_,i) => {
    const angle = start + length*i/steps;
    return [u+6*Math.cos(angle),v+6*Math.sin(angle)];
  });
  if (type === 'Clip') return [[0,-12],[22,-6],...arc(22,0,-Math.PI/2,Math.PI,32),[0,12]];
  return [[0,-16],[16,-16],...arc(22,-16,Math.PI,1.5*Math.PI,48),[22,10],...arc(22,16,-Math.PI/2,1.5*Math.PI,48),[0,16]];
}
function drawCutDetails(model,point,scale,showDimensions,interactive) {
  const comment = feature => feature.text ? ' · ' + feature.text : '';
  const notches = model.notches.map(({feature,rect:[a,b,A,B]}) => {
    const [x,y] = point(a,B), [X,Y] = point(A,b);
    return cutTag(feature,'<rect x="' + x + '" y="' + y + '" width="' + (X-x) + '" height="' + (Y-y) +
      '" fill="transparent" stroke="#a79478" stroke-dasharray="3 3"/>' +
      cutText((x+X)/2,(y+Y)/2,detailCode(feature) + ' · ' + feature.kind + comment(feature),'#85561c','middle') +
      (showDimensions ? cutText((x+X)/2,(y+Y)/2+13,fmt(feature.size) + ' × ' + fmt(feature.height) + ' cm','#85561c','middle') +
        (feature.kind === 'U' ? cutText((x+X)/2,(y+Y)/2+26,'Inicio ' + fmt(feature.start) + ' cm','#85561c','middle') : '') : ''),interactive);
  });
  const interiors = model.interiors.map(cut => {
    const {feature,x,y,radius,polygon} = cut;
    const [cx,cy] = point(x,y);
    const outline = radius ? '<circle cx="' + cx + '" cy="' + cy + '" r="' + radius*scale + '"' :
      '<polygon points="' + polygon.map(([a,b]) => point(a,b).join(',')).join(' ') + '"';
    const size = radius ? 'Ø ' + fmt(feature.size) + ' cm' : fmt(feature.size) + ' × ' + fmt(feature.shape === 'Cuadrado' ? feature.size : feature.height) + ' cm';
    return cutTag(feature,outline + ' fill="white" stroke="#85561c" stroke-width="1.5"/>' + cutText(cx,cy,detailCode(feature) + (showDimensions ? ' · ' + size : '') + comment(feature),'#85561c','middle') +
      (showDimensions ? centerGuides(cut,point,'#85561c') : ''),interactive);
  });
  const holes = model.holes.map(hole => {
    const {feature,x,y,radius} = hole;
    const [cx,cy] = point(x,y), label = detailCode(feature) + (feature.diameter == null ? '' : ' · Ø ' + fmt(feature.diameter) + ' mm') + comment(feature);
    const color = '#ad431d';
    return cutTag(feature,(showDimensions ? centerGuides(hole,point,color) : '') +
      '<circle cx="' + cx + '" cy="' + cy + '" r="' + Math.max(5,radius*scale) + '" fill="white" stroke="' + color + '" stroke-width="1.5"/>' +
      cutCross(cx,cy,color) + cutText(cx+(hole.axes[0].edge === 'Derecha' ? -9 : 9),cy-10,label,color,hole.axes[0].edge === 'Derecha' ? 'end' : 'start'),interactive);
  });
  const normals = {Izquierda:[1,0,0,-1],Derecha:[-1,0,0,-1],Arriba:[0,1,1,0],Abajo:[0,-1,1,0]};
  const directions = new Map();
  const planning = model.hardware.slice().sort((a,b) => {
    const fromEnd = h => {
      const axis = h.vertical ? 1 : 0, value = h.point[axis];
      const ends = h.segment ? [h.segment.a[axis],h.segment.b[axis]] : [0,h.length];
      return Math.min(Math.abs(value-ends[0]),Math.abs(value-ends[1]));
    };
    return fromEnd(a)-fromEnd(b);
  });
  for (const mark of planning) {
    const near = planning.find(other => directions.has(other.feature.id) && mark.edge === other.edge && mark.segment === other.segment &&
      Math.abs(mark.point[mark.vertical ? 1 : 0]-other.point[mark.vertical ? 1 : 0]) < Math.max(.14,34/scale));
    directions.set(mark.feature.id,near ? -directions.get(near.feature.id) : 1);
  }
  const hardware = model.hardware.map(({feature,point:[a,b],edge,vertical,origin}) => {
    const [x,y] = point(a,b), [nx,ny,tx,ty] = normals[edge];
    const factor = .65*directions.get(feature.id);
    const rotate = (u,v) => [x+factor*(nx*u+tx*v),y+factor*(ny*u+ty*v)];
    const polygon = hardwareSilhouette(feature.type).map(([u,v]) => rotate(u,v).join(',')).join(' ');
    const [cx,cy] = rotate(22,0), code = detailCode(feature), color = '#303c42';
    let guide = '';
    if (showDimensions) {
      const [ox,oy] = vertical ? point(a,origin) : point(origin,b);
      const lane = vertical ? x-nx*24 : y-ny*27;
      const points = vertical ? [[ox,oy],[lane,oy],[lane,y],[x,y]] : [[ox,oy],[ox,lane],[x,lane],[x,y]];
      const lx = vertical ? lane-3*nx : (ox+x)/2, ly = vertical ? (oy+y)/2-3 : lane-6;
      const anchor = vertical ? nx > 0 ? 'end' : 'start' : 'middle';
      guide = cutGuide(points,color) + cutText(lx,ly,code + ' · ' + fmt(feature.distance) + ' cm',color,anchor) +
        cutText(lx,ly+13,'Desde ' + feature.from.toLowerCase(),color,anchor);
    }
    const [lx,ly] = rotate(40,0);
    return cutTag(feature,guide + '<polygon points="' + polygon + '" fill="white" stroke="' + color + '" stroke-width="1.6"/>' +
      cutCross(cx,cy,color,3) + (!showDimensions || feature.text ? cutText(lx,ly+4,code + comment(feature),color,'middle') : ''),interactive);
  });
  return [...notches,...interiors,...holes,...hardware].join('');
}
function sketchDimension(start,end,label,color = '#7390b8') {
  const [x,y] = start, [x2,y2] = end;
  const vertical = x === x2;
  const ticks = vertical ? 'm-4 0h8' : 'm0 -4v8';
  const tx = (x+x2)/2 - (vertical ? 8 : 0), ty = (y+y2)/2 - (vertical ? 0 : 7);
  return '<path d="M' + start.join(' ') + 'L' + end.join(' ') + 'M' + start.join(' ') + ticks + 'M' + end.join(' ') + ticks +
    '" fill="none" stroke="' + color + '"/><text x="' + tx + '" y="' + ty + '"' +
    (vertical ? ' transform="rotate(-90 ' + tx + ' ' + ty + ')"' : '') +
    ' text-anchor="middle" fill="' + color + '" font-size="12">' + E(label) + '</text>';
}
function drawingJoins(pieces,position,prefix,selected,interactive) {
  const joins = pieces.filter(piece => piece.overlap || piece.side !== 'Separado' && piece.gap && (!interactive || piece.id === selected));
  let horizontalLane = 0, verticalLane = 0;
  return joins.map(piece => {
    const ref = byId(pieces,piece.reference);
    const horizontal = horizontalJoin(piece.side);
    const axis = horizontal ? 'x' : 'y', length = horizontal ? 'w' : 'h';
    const near = Math.min(piece[axis]+piece[length],ref[axis]+ref[length]);
    const far = Math.max(piece[axis],ref[axis]);
    let zone = '', label = 'Separación ' + fmt(piece.gap) + ' m';
    if (piece.overlap) {
      const {left,right,bottom,top} = drawingIntersection(piece,ref);
      const [x,y] = position(left,top), [x2,y2] = position(right,bottom);
      const front = piece.plane === 'Al frente' ? piece : ref;
      const back = front === piece ? ref : piece;
      const edge = (on,start,end) => on ? 'M' + start.join(' ') + 'L' + end.join(' ') : '';
      const atEdge = (a,b) => Math.abs(a-b) <= 1e-9;
      const border = edge(atEdge(left,back.x),[x,y],[x,y2]) + edge(atEdge(right,back.x+back.w),[x2,y],[x2,y2]) +
        edge(atEdge(top,back.y+back.h),[x,y],[x2,y]) + edge(atEdge(bottom,back.y),[x,y2],[x2,y2]);
      zone = '<g clip-path="url(#' + prefix + '-layout-' + piece.id + ')"><g clip-path="url(#' + prefix + '-layout-' + ref.id + ')">' +
        '<rect x="' + x + '" y="' + y + '" width="' + (x2-x) + '" height="' + (y2-y) + '" fill="url(#' + prefix + '-overlap)"/>' +
        '<path d="' + border + '" fill="none" stroke="#537383" stroke-dasharray="4 3"/></g></g>';
      label = 'Traslape ' + fmt(piece.overlap) + ' cm · V' + front.id + ' al frente';
    }
    let start,end;
    if (horizontal) {
      const y = position(0,Math.min(piece.y,ref.y))[1]+34+horizontalLane++*20;
      start = [position(Math.min(near,far),0)[0],y]; end = [position(Math.max(near,far),0)[0],y];
    } else {
      const x = position(Math.min(piece.x,ref.x),0)[0]-36-(verticalLane++%2)*18;
      start = [x,position(0,near)[1]]; end = [x,position(0,far)[1]];
    }
    return '<g class="sketch-join">' + zone + sketchDimension(start,end,label,'#865e32') + '</g>';
  }).join('');
}
function drawingSVG(group, selected = 0, interactive = false) {
  if (!group.pieces.length) return '<div class="empty">Agrega un vidrio para empezar el croquis.</div>';
  const pieces = drawingPositions(group.pieces);
  const details = new Map(pieces.map(piece => [piece.id,glassDetails(piece)]));
  const minX = Math.min(...pieces.map(p => p.x)), minY = Math.min(...pieces.map(p => p.y));
  const maxX = Math.max(...pieces.map(p => p.x+p.w)), maxY = Math.max(...pieces.map(p => p.y+p.h));
  const needsSideLabels = [...details.values()].some(model => model.hardware.length || model.features.some(feature => feature.type.startsWith('Línea')));
  const scale = Math.min((needsSideLabels ? 490 : 580)/(maxX-minX),380/(maxY-minY));
  const left = (750-(maxX-minX)*scale)/2;
  const position = (x,y) => [left+(x-minX)*scale,44+(maxY-y)*scale];
  const extraLanes = pieces.filter(piece => horizontalJoin(piece.side) && (piece.overlap || piece.gap)).length;
  const height = (maxY-minY)*scale+108+extraLanes*20;
  const prefix = 'g' + String(group.id).replace(/[^a-z\d_-]/gi,'');
  const outlines = new Map(pieces.map(piece => [piece.id,shapePath(piece,piece.w*scale,piece.h*scale,details.get(piece.id).notches)]));
  const clipped = pieces.map(piece => '<clipPath id="' + prefix + '-p' + piece.id + '"><path d="' + outlines.get(piece.id) + '"/></clipPath>').join('');
  const worldClips = pieces.some(piece => piece.overlap) ? pieces.map(piece =>
    '<clipPath id="' + prefix + '-layout-' + piece.id + '"><path transform="translate(' + position(piece.x,piece.y+piece.h).join(' ') + ')" d="' +
    outlines.get(piece.id) + '"/></clipPath>').join('') : '';
  const draw = piece => {
    const w = piece.w*scale, h = piece.h*scale;
    const [x,y] = position(piece.x,piece.y+piece.h);
    const dims = ui.cropCotas !== 'Seleccionado' || !interactive || selected === piece.id;
    const highlight = piece.id === selected && interactive;
    const label = piece.label || piece.name;
    const far = 12/scale;
    const blocked = (axis,line) => {
      const span = axis === 'x' ? 'w' : 'h';
      const across = axis === 'x' ? 'y' : 'x', measure = axis === 'x' ? 'h' : 'w';
      return pieces.some(other => other !== piece && line > other[axis] && line < other[axis]+other[span] &&
        Math.min(piece[across]+piece[measure],other[across]+other[measure]) > Math.max(piece[across],other[across]));
    };
    const widthLane = blocked('y',piece.y+piece.h+far) ? h+12 : -12;
    const heightLane = blocked('x',piece.x-far) ? w+19 : -12;
    const model = details.get(piece.id);
    return '<g transform="translate(' + x + ' ' + y + ')"' + (interactive ? ' data-piece="' + piece.id + '" data-cut-scale="' + scale + '" role="button" tabindex="0" aria-label="' + E('Seleccionar ' + piece.name) + '"' : '') + '>' +
      '<path d="' + outlines.get(piece.id) + '" fill="' + (highlight ? '#d5e5ff' : '#eaf3ff') + '" stroke="' + (highlight ? '#2e539e' : '#6281af') + '" stroke-width="' + (highlight ? 2.2 : 1.25) + '"/>' +
      '<g clip-path="url(#' + prefix + '-p' + piece.id + ')">' + model.features.filter(feature => feature.type.startsWith('Franja') || feature.type.startsWith('Línea'))
        .map(feature => featureDrawing(feature,piece,w,h)).join('') + '</g>' +
      '<text x="' + w/2 + '" y="' + h/2 + '" text-anchor="middle" fill="#203960" font-size="16" font-weight="700">' + E('V'+piece.id) + '</text>' +
      (label ? '<text x="' + w/2 + '" y="' + (h/2+17) + '" text-anchor="middle" fill="#314e7c" font-size="11">' + E(label) + '</text>' : '') +
      drawCutDetails(model,(a,b) => [a*scale,h-b*scale],scale,dims,interactive) +
      (dims ? model.features.filter(feature => feature.type.startsWith('Línea')).map(feature => referenceGuide(feature,w,h,scale)).join('') : '') +
      (dims ? sketchDimension([0,widthLane],[w,widthLane],fmt(piece.w) + ' m') +
        sketchDimension([heightLane,0],[heightLane,h],fmt(piece.h) + ' m') : '') + '</g>';
  };
  const conflicts = drawingConflicts(pieces);
  return '<svg class="sketch-svg" viewBox="0 0 750 ' + height + '" role="' + (interactive ? 'group' : 'img') + '" aria-label="Croquis de vidrios">' +
    '<defs><pattern id="frost-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(35)"><rect width="6" height="6" fill="#c5d6f0"/><path d="M0 0v6" stroke="#7691bd" stroke-width="1.5"/></pattern>' +
    '<pattern id="' + prefix + '-overlap" patternUnits="userSpaceOnUse" width="6" height="6"><circle cx="2" cy="2" r=".8" fill="#537383"/></pattern>' +
    clipped + worldClips + '</defs>' + drawingLayers(pieces).map(draw).join('') + drawingJoins(pieces,position,prefix,selected,interactive) + '</svg>' +
    (conflicts.length ? '<p class="callout">Revisa la superposición de ' + E(conflicts.join(', ')) + '.</p>' : '');
}
function positionEditor(group,piece) {
  const refs = positionReferences(group.pieces,piece);
  const referenceOptions = refs.length ? refs.map(ref => [ref.id,'V' + ref.id + ' · ' + ref.name]) : [['','Sin referencia']];
  return '<form id="sketch-position-form" class="stack">' + fields(
    field('Unión respecto a otro vidrio','side',piece.side,{choices:positionSides}),
    field('Vidrio de referencia','reference',piece.reference || refs[0]?.id,{choices:referenceOptions}),
    field('Alineación','align',piece.align,{choices:positionAlignments(piece.side)}),
    field('Separación (m)','gap',piece.gap,{inputmode:'decimal',hint:'0 m coloca los bordes juntos.'}),
    field('Desfase (m, + o −)','offset',piece.offset,{inputmode:'decimal'}),
    field('Traslape (cm)','overlap',piece.overlap,{inputmode:'decimal',help:'El traslape se mide en centímetros y conserva las medidas de cada vidrio.'}),
    field('Plano respecto a la referencia','plane',piece.plane,{choices:sketchPlanes})
  ) + '<p class="fine" data-position-help></p><p class="error" role="status" data-position-error hidden></p>' +
    '<button type="submit" class="primary">Aplicar posición</button></form>';
}
function configurePositionForm(form) {
  const {side,reference,align,gap,offset,overlap,plane} = form.elements;
  const piece = currentPiece();
  const pieces = currentGroup().pieces;
  const refs = positionReferences(pieces,piece);
  const options = refs.length ? refs.map(ref => [String(ref.id),'V' + ref.id + ' · ' + ref.name]) : [['','Sin referencia']];
  if (reference.options.length !== options.length || options.some(([value],i) => reference.options[i]?.value !== value)) {
    const previous = reference.value;
    reference.replaceChildren(...options.map(([value,label]) => new Option(label,value)));
    if (options.some(([value]) => value === previous)) reference.value = previous;
  }
  side.disabled = !refs.length;
  if (side.disabled) side.value = 'Separado';
  const allowed = positionAlignments(side.value);
  if (allowed.some((value,i) => align.options[i]?.value !== value)) {
    const previous = align.value;
    align.replaceChildren(...allowed.map(value => new Option(value,value)));
    align.value = allowed.includes(previous) ? previous : allowed[0];
  }
  const separate = side.value === 'Separado';
  if (separate) overlap.value = '0';
  const overlapping = Number(clean(overlap.value).replace(',','.')) > 0;
  if (overlapping) gap.value = '0';
  [reference,align,offset,overlap,plane].forEach(control => { control.disabled = separate; });
  gap.disabled = separate || overlapping;

  const isBase = piece.side === 'Separado' && pieces.some(row => row.side !== 'Separado' && row.reference === piece.id);
  $('[data-position-help]',form).textContent = isBase ? 'Este vidrio es la referencia. Selecciona su acompañante para editar o separar la unión.'
    : side.disabled ? 'Agrega otro vidrio al conjunto para configurar la unión.'
    : separate ? 'Separado acomoda el vidrio como pieza independiente, sin distancia de montaje asignada.'
    : overlapping ? 'El traslape pone la separación en cero. El plano indica qué vidrio queda al frente.'
    : horizontalJoin(side.value) ? 'El desfase positivo sube el vidrio y el negativo lo baja.'
    : 'El desfase positivo mueve el vidrio a la derecha y el negativo a la izquierda.';
}
function applySketchPosition(form,announce = false) {
  configurePositionForm(form);
  const piece = currentPiece(), group = currentGroup();
  const {side,reference,align,gap,offset,overlap,plane} = form.elements;
  const feedback = $('[data-position-error]',form);
  try {
    const next = {...piece,side:side.value,align:align.value,reference:0,overlap:0};
    if (next.side !== 'Separado') {
      const shift = clean(offset.value).replace(',','.');
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(shift) || Math.abs(Number(shift)) > 100) {
        throw Error('Desfase: escribe una medida válida de hasta 100 m.');
      }
      next.reference = Number(reference.value);
      next.gap = numeric(gap.value,'Separación',{min:0,max:100});
      next.offset = Number(shift);
      next.overlap = numeric(overlap.value,'Traslape',{min:0,max:10000});
      next.plane = plane.value;
    }
    const pieces = group.pieces.map(row => row.id === piece.id ? next : row);
    const drawing = drawingSVG({...group,pieces},piece.id,true);
    const changed = ['side','reference','align','gap','offset','overlap','plane'].some(key => next[key] !== piece[key]);
    Object.assign(piece,next);
    if (changed) persist();
    if (changed && next.side === 'Separado') configurePositionForm(form);
    $('[data-sketch-preview]',app).innerHTML = drawing;
    feedback.hidden = true;
    if (announce) toast('Posición guardada.');
  } catch (error) {
    feedback.textContent = error.message + ' Se conserva la última posición válida.';
    feedback.hidden = false;
  }
}
function croquisPage() {
  const doc = currentSketch(), group = currentGroup(), piece = currentPiece();
  const design = ui.cropMode === 'design';
  const names = ['Vidrio','Posición',design ? 'Diseño' : 'Cortes','Cliente/PDF'];
  const sub = names.includes(ui.cropSection) ? ui.cropSection : names[0];
  let editor = '<p>Agrega un vidrio para editar sus medidas y acabados.</p>';
  if (sub === 'Cliente/PDF') editor = '<p>Guarda una revisión, vuelve a abrir un croquis o intercámbialo como JSON.</p>' +
    actionsBar(button('Cliente / Guardar','sketch-save'),button('Croquis guardados','sketch-library'),button('Exportar JSON','sketch-export'),
      button('Abrir JSON','sketch-import'),button('Nuevo croquis','sketch-new'));
  else if (piece && sub === 'Vidrio') editor = '<form id="sketch-piece-form" class="stack">' + fields(
    field('Nombre en la lista','name',piece.name,{required:true,wide:true}),field('Texto bajo V#','label',piece.label,{wide:true}),
    field('Forma','shape',piece.shape,{choices:shapes,wide:true}),field(piece.shape === 'Circular' ? 'Diámetro (m)' : 'Ancho (m)','w',piece.w,{required:true,inputmode:'decimal'}),
    field('Alto (m)','h',piece.h,{inputmode:'decimal'}),
    ...(piece.shape === 'Medio punto' ? [field('Altura del arco (cm)','arc',piece.arc || '',{inputmode:'decimal'})] : []),
    ...(piece.shape === 'Descuadrado' ? [
      field('Ancho inferior (m)','base',piece.edge?.base || piece.w,{inputmode:'decimal'}),field('Ancho superior (m)','top',piece.edge?.top || piece.w,{inputmode:'decimal'}),
      field('Altura izquierda (m)','left',piece.edge?.left || piece.h,{inputmode:'decimal'}),field('Altura derecha (m)','right',piece.edge?.right || piece.h,{inputmode:'decimal'}),
      field('Esquina a 90°','square',piece.edge?.align || 'Inferior derecha',{choices:['Inferior derecha','Inferior izquierda'],wide:true})
    ] : [])) + '<button type="submit" class="primary">Aplicar medidas</button></form>';
  else if (piece && sub === 'Posición') editor = positionEditor(group,piece);
  else if (piece) {
    const line = 'Línea de referencia / escalón';
    const tools = design ? ['Franja esmerilada','Franja clara',line].map(type => button(type,'feature-add',type)) : [
      button('Nueva perforación (clic)','feature-place','Perforación'),button('Clip (clic)','feature-place','Clip'),button('Bisagra (clic)','feature-place','Bisagra'),
      button('Perforación por medidas','feature-add','Perforación'),button('Herraje por medidas','feature-add','Clip'),
      button('Recortes interiores','feature-add','Recorte interior'),button('Saques de esquina / borde','feature-add',notchType),button('Líneas de referencia / escalón','feature-add',line)
    ];
    editor = actionsBar(...tools) + table(['Detalle','Medida','Acciones'],piece.features.map(feature => [
      E(feature.type),E(featureSummary(feature,piece)),
      rowActions(button('Editar','feature-edit',feature.id),button('Quitar','feature-delete',feature.id))
    ]),'El vidrio todavía no tiene detalles.');
  }
  let preview;
  try { preview = drawingSVG(group,doc.piece,true); }
  catch (error) { preview = '<div class="empty">' + E(error.message) + '</div>'; }
  return pageHead('Croquis','Distribuye vidrios, define cortes y prepara diseños de esmerilado.',
    actionsBar(button('Cliente / Guardar','sketch-save','','primary'),button('Exportar PDF','sketch-pdf'),button('Croquis guardados','sketch-library'))) +
    '<div class="tabs">' + button('Croquis de corte','sketch-mode','cut').replace('<button','<button aria-pressed="' + !design + '"') +
    button('Diseño / esmerilado','sketch-mode','design').replace('<button','<button aria-pressed="' + design + '"') + '</div>' +
    (design ? '<div class="flow" style="margin-bottom:1rem">' + button('Copiar vidrios del corte actual','copy-sketch') + '</div>' : '') +
    '<div class="split' + (ui.cropLarge ? ' crop-large' : '') + '">' +
    '<div class="sketch-tools stack">' + panel('<div class="flow between"><h2>Vidrios y distribución</h2>' + button('+ Vidrio','piece-add','','primary') + '</div>' +
    '<div class="flow align-end"><div class="spread">' + field('Conjunto','group',group.id,{choices:opts(doc.groups,'title')}).replace('<select','<select id="sketch-group"') + '</div>' +
    button('+ Conjunto','group-add') + button('Gestionar','group-edit') + '</div>' +
    '<div class="flow piece-list">' + group.pieces.map(p => button('V' + p.id + ' · ' + p.name,'piece-select',p.id,'small').replace('<button','<button aria-pressed="' + (p.id === piece?.id) + '"')).join('') +
    (piece ? button('Quitar vidrio','piece-remove','','danger small') : '') + '</div><div class="tabs">' + names.map(name =>
      button(name,'sketch-section',name).replace('<button','<button aria-pressed="' + (name === sub) + '"')).join('') + '</div>' + editor) + '</div>' +
    panel('<div class="flow between"><h2>' + E(doc.title || group.title) + '</h2><div class="flow">' +
      button(ui.cropLarge ? 'Mostrar controles' : 'Ampliar vista','sketch-large') + button('Ajustar vista','sketch-fit') +
      field('Cotas','cotas',ui.cropCotas,{choices:['Todos','Seleccionado']}).replace('<select','<select id="sketch-dimensions"') + '</div></div>' +
      (cutPlacement && piece?.id === cutPlacement.piece ? '<div class="flow between"><p class="callout" role="status" data-cut-placement>' +
        E(cutPlacement.type === 'Perforación' ? 'Haz clic dentro de V' + piece.id + ' para ubicar el centro.' : 'Haz clic en el borde o en el tramo de V' + piece.id + ' para ubicar el herraje.') +
        '</p>' + button('Cancelar colocación','feature-cancel') + '</div>' : '') +
      '<div class="cut-view' + (cutPlacement ? ' placing-detail' : '') + '" data-sketch-preview>' + preview + '</div>' +
      '<p class="fine">Medidas del vidrio en metros. Distancias de corte en centímetros y diámetro de perforación en milímetros.</p>') + '</div>';
}
function updateSketchText(form) {
  const piece = currentPiece();
  if (!piece) return;
  piece.name = clean(form.elements.name.value) || piece.name;
  piece.label = clean(form.elements.label.value).slice(0,100);
  persist();
  const control = $('[data-action="piece-select"][data-arg="' + piece.id + '"]',app);
  if (control) control.textContent = 'V' + piece.id + ' · ' + piece.name;
  const preview = $('[data-sketch-preview]',app);
  if (preview) preview.innerHTML = drawingSVG(currentGroup(),piece.id,true);
}
function updatePiece(form) {
  const piece = currentPiece(), group = currentGroup();
  const next = {...piece};
  next.name = required(form.name,'el nombre'); next.label = clean(form.label).slice(0,100); next.shape = form.shape;
  next.w = numeric(form.w,'Ancho',{max:100});
  next.h = form.shape === 'Circular' ? next.w : numeric(form.h,'Alto',{max:100});
  next.arc = form.shape === 'Medio punto' && form.arc ? numeric(form.arc,'Altura del arco',{max:next.h*100}) : 0;
  if (next.shape === 'Medio punto' && (next.arc || next.w*50)/100 >= next.h) {
    throw Error('La altura del arco debe ser menor que el alto total del vidrio.');
  }
  if (form.shape === 'Descuadrado' && form.base) {
    next.edge = {base:numeric(form.base,'Ancho inferior',{max:100}),top:numeric(form.top,'Ancho superior',{max:100}),
      left:numeric(form.left,'Altura izquierda',{max:100}),right:numeric(form.right,'Altura derecha',{max:100}),align:form.square};
    next.w = Math.max(next.edge.base,next.edge.top);
    next.h = Math.max(next.edge.left,next.edge.right);
  }
  drawingPositions(group.pieces.map(p => p.id === piece.id ? next : p));
  checkGlassDetails(next);
  Object.assign(piece,next);
  save('Vidrio actualizado.');
}
function checkFeature(feature,piece) {
  const horizontal = feature.orientation === 'Horizontal';
  const band = feature.type.startsWith('Franja');
  if (!(horizontal ? ['Arriba','Abajo'] : ['Izquierda','Derecha']).includes(feature.edge)) throw Error('Elige un borde compatible con la orientación.');
  const axis = (horizontal ? piece.h : piece.w)*100, length = (horizontal ? piece.w : piece.h)*100;
  if (feature.distance >= axis || (band && feature.distance+feature.size > axis+1e-6)) throw Error('La franja o línea excede el vidrio.');
  if (!band && (feature.start >= length || feature.start+feature.length > length+1e-6 ||
      !(horizontal ? ['Desde izquierda','Desde derecha'] : ['Desde arriba','Desde abajo']).includes(feature.direction))) {
    throw Error('Revisa el inicio, longitud y sentido de la línea.');
  }
}
function chooseOptions(select,options) {
  const previous = select.value;
  if (select.options.length === options.length && options.every((value,i) => value === select.options[i].value)) return;
  select.replaceChildren(...options.map(value => new Option(value,value)));
  if (options.includes(previous)) select.value = previous;
}
function captureHardwareTarget(value,segments) {
  const name = value.startsWith('s|') ? value.slice(2) : '';
  const segment = segments.get(name);
  if (name && !segment) throw Error('El borde de referencia ya no está disponible.');
  return {edge:segment?.edge || value,segment:name};
}
function featureSummary(feature,piece) {
  const item = oldCutFeature(feature,piece);
  if (isPerforation(item) || isInsideCut(item)) {
    const size = isPerforation(item) ? item.diameter == null ? 'Ø sin indicar' : 'Ø ' + fmt(item.diameter) + ' mm' :
      item.shape === 'Círculo' ? 'Ø ' + fmt(item.size) + ' cm' : fmt(item.size) + ' × ' + fmt(item.shape === 'Cuadrado' ? item.size : item.height) + ' cm';
    return detailCode(item) + ' · ' + size + ' · ' + fmt(item.dx) + ' cm desde ' + (item.segmentX || item.refX.toLowerCase()) +
      ' · ' + fmt(item.dy) + ' cm desde ' + (item.segmentY || item.refY.toLowerCase());
  }
  if (isHardware(item)) return detailCode(item) + ' · ' + (item.segment || item.edge) + ' · ' + fmt(item.distance) + ' cm desde ' + item.from.toLowerCase();
  if (isNotch(item)) return detailCode(item) + ' · ' + item.kind + ' · ' + item.location + ' · ' + fmt(item.size) + ' × ' + fmt(item.height) +
    ' cm' + (item.kind === 'U' ? ' · inicio ' + fmt(item.start) + ' cm' : '');
  return [item.text,fmt(item.distance) + ' cm desde ' + item.edge.toLowerCase(),item.length ? 'L: ' + fmt(item.length) + ' cm' : ''].filter(Boolean).join(' · ');
}
function assertFeatureShape(type,piece) {
  if ((type === notchType || type.startsWith('Franja')) && piece.shape !== 'Rectangular') throw Error('Este detalle requiere un vidrio rectangular.');
  if (isHardware({type}) && ['Circular','Descuadrado'].includes(piece.shape)) throw Error('Los clips y bisagras se colocan en un vidrio rectangular o de medio punto.');
}
function startCutPlacement(type) {
  const piece = currentPiece();
  if (!piece) return;
  assertFeatureShape(type,piece);
  cutPlacement = {piece:piece.id,type};
  render();
}
function hardwareAtPoint(piece,x,y) {
  const {w,h} = piece;
  const medium = piece.shape === 'Medio punto';
  const top = medium ? h-(piece.arc || w*50)/100 : h;
  const {segments} = glassDetails(piece);
  const borders = [
    {edge:'Izquierda',a:[0,0],b:[0,top]}, {edge:'Derecha',a:[w,0],b:[w,top]},
    {edge:'Abajo',a:[0,0],b:[w,0]}, ...(!medium ? [{edge:'Arriba',a:[0,h],b:[w,h]}] : [])
  ];
  const candidates = [...borders,...[...segments].map(([segment,value]) => ({...value,segment}))];
  const target = candidates.map(c => ({...c,gap:polygonDistance([x,y],c.a,c.b)})).sort((a,b) => a.gap-b.gap)[0];
  const {edge,segment} = target, vertical = horizontalJoin(edge), axis = vertical ? 1 : 0;
  const from = vertical ? medium && !segment ? 'Abajo' : 'Arriba' : 'Izquierda';
  const length = vertical ? h : w;
  const coordinate = Math.max(Math.min(target.a[axis],target.b[axis]),Math.min(Math.max(target.a[axis],target.b[axis]),vertical ? y : x));
  return {edge,segment,from,distance:Math.round(Math.abs(borderOrigin(from,length)-coordinate)*10000)/100,gap:target.gap};
}
function placeCutDetail(event,svg) {
  const piece = currentPiece();
  const frame = svg.querySelector('[data-piece="' + cutPlacement.piece + '"]');
  const matrix = frame?.getScreenCTM();
  if (!piece || !frame || !matrix) return;
  const pointer = svg.createSVGPoint();
  pointer.x = event.clientX; pointer.y = event.clientY;
  const local = pointer.matrixTransform(matrix.inverse());
  const scale = Number(frame.dataset.cutScale), x = local.x/scale, y = piece.h-local.y/scale;
  const message = $('[data-cut-placement]',app);
  const type = cutPlacement.type;
  let preferred;
  if (type === 'Perforación') {
    const model = glassDetails(piece);
    const inSaques = model.notches.some(({rect:[a,b,A,B]}) => x >= a && x <= A && y >= b && y <= B);
    if (!diskInGlass(piece,x,y) || inSaques || model.interiors.some(cut => cutTouchesDisk(cut,x,y))) {
      message.textContent = 'Haz clic dentro del área de vidrio de V' + piece.id + '.';
      return;
    }
    preferred = {refX:'Izquierda',refY:'Abajo',dx:Math.round(x*10000)/100,dy:Math.round(y*10000)/100};
  } else {
    preferred = hardwareAtPoint(piece,x,y);
    const tolerance = 12/scale;
    if (x < -tolerance || x > piece.w+tolerance || y < -tolerance || y > piece.h+tolerance ||
        piece.shape === 'Medio punto' && preferred.gap > tolerance) {
      message.textContent = 'Haz clic cerca de un tramo recto de V' + piece.id + '.';
      return;
    }
  }
  cutPlacement = null;
  ui.cropSection = 'Cortes';
  render();
  editFeature(type,0,preferred);
}
function openCutDetail(target) {
  const glass = target.closest('[data-piece]');
  currentSketch().piece = Number(glass.dataset.piece);
  ui.cropSection = 'Cortes';
  render();
  const feature = byId(currentPiece().features,target.dataset.cutDetail);
  if (feature) editFeature(feature.type,feature.id);
}
function editFeature(type,id = 0,preferred = {}) {
  const piece = currentPiece();
  if (!piece) return;
  assertFeatureShape(type,piece);
  const saved = byId(piece.features,id);
  const row = saved ? oldCutFeature(saved,piece) : preferred;
  const {segments} = glassDetails(piece);
  const perforation = isPerforation({type}), hardware = isHardware({type}), notch = isNotch({type}), interior = isInsideCut({type});
  const band = type.startsWith('Franja'), line = type.startsWith('Línea');
  const exterior = piece.shape === 'Medio punto' ? cutBoards.filter(edge => edge !== 'Arriba') : cutBoards;
  const segmentsFor = vertical => [...segments].filter(([,value]) => horizontalJoin(value.edge) === vertical).map(([name]) => ['s|'+name,name]);
  const axisFields = axis => {
    const horizontal = axis === 'X';
    const refs = horizontal ? ['Izquierda','Derecha'] : ['Abajo','Arriba'];
    const value = row['segment'+axis] ? 's|'+row['segment'+axis] : row['ref'+axis] || refs[0];
    const label = horizontal ? 'horizontal' : 'vertical';
    return [
      field('Medir ' + label + 'mente desde','ref'+axis,value,{choices:[...refs,...(perforation ? segmentsFor(horizontal) : [])]}),
      field('Distancia ' + label + ' al centro (cm)','d'+axis.toLowerCase(),row['d'+axis.toLowerCase()] ?? (horizontal ? piece.w : piece.h)*50,{inputmode:'decimal',required:true})
    ];
  };
  const measures = (size,height) => [
    field('Ancho (cm)','size',row.size ?? size,{inputmode:'decimal',required:true}),
    field('Profundidad o alto (cm)','height',row.height ?? height,{inputmode:'decimal'})
  ];
  const orientation = row.orientation || 'Horizontal';
  const horizontal = orientation === 'Horizontal';
  const lineEdges = horizontal ? ['Abajo','Arriba'] : ['Izquierda','Derecha'];
  const lineDirections = horizontal ? ['Desde izquierda','Desde derecha'] : ['Desde abajo','Desde arriba'];
  let controls;
  if (perforation) controls = fields(
    field('Diámetro (mm, opcional)','diameter',row.diameter ?? '',{inputmode:'decimal',wide:true}),...axisFields('X'),...axisFields('Y'));
  else if (hardware) controls = fields(
    field('Figura','figure',type,{choices:['Clip','Bisagra']}),
    field('Borde o tramo','target',row.segment ? 's|'+row.segment : row.edge || 'Izquierda',
      {choices:[...exterior,...[...segments].map(([name]) => ['s|'+name,name])]}),
    field('Medir desde el extremo','from',row.from || '',{choices:cutBoards}),
    field('Distancia al centro (cm)','distance',row.distance ?? '',{required:true,inputmode:'decimal'}));
  else if (notch) controls = fields(
    field('Tipo de saque','kind',row.kind || 'L',{choices:[['L','L · Esquina'],['U','U · Borde']]}),
    field('Ubicación','location',row.location || cutCorners[0],{choices:row.kind === 'U' ? cutBoards : cutCorners}),
    ...measures(10,10),field('Inicio del saque U (cm)','start',row.start || 10,{inputmode:'decimal',
      hint:'Desde la izquierda en bordes horizontales y desde abajo en laterales.'}));
  else if (interior) controls = fields(
    field('Figura','shape',row.shape || 'Rectángulo',{choices:holeShapes}),
    field('Punta del triángulo','orientation',row.orientation || 'Arriba',{choices:triangleDirections}),
    ...measures(20,30),...axisFields('X'),...axisFields('Y'));
  else controls = fields(
    field('Orientación','orientation',orientation,{choices:['Horizontal','Vertical']}),
    field('Borde de referencia','edge',row.edge || lineEdges[0],{choices:lineEdges}),
    field('Distancia desde ese borde (cm)','distance',row.distance ?? 20,{inputmode:'decimal',required:true}),
    ...(band ? [field('Ancho de franja (cm)','size',row.size ?? 5,{inputmode:'decimal',required:true})] : [
      field('Sentido','direction',row.direction || lineDirections[0],{choices:lineDirections}),
      field('Inicio (cm)','start',row.start ?? 0,{inputmode:'decimal'}),
      field('Longitud (cm, 0 hasta la orilla)','length',row.length ?? 0,{inputmode:'decimal'}),
      field('Estilo','style',row.style || 'Continua',{choices:['Continua','Punteada']}),
      field('Posición del texto','textPosition',row.textPosition || 'Abajo',{choices:cutBoards}),
      field('Texto opcional','text',row.text,{wide:true})
    ]));
  const hint = perforation || interior ? 'Las distancias llegan al centro de la figura.' : hardware ? 'La figura representa el herraje. La cota indica la posición real de su centro.' : '';
  const buildCandidate = f => {
    const n = (key,label,min = 0,max = 10000) => numeric(f[key],label,{min,max});
    const sameKind = item => hardware ? isHardware(item) : item.type === type;
    const number = saved?.number ?? saved?.id ?? keyOf(piece.features.filter(sameKind).map(item => ({id:item.number ?? item.id})));
    const feature = {id:saved?.id ?? keyOf(piece.features),type,number,text:row.text};
    if (perforation || interior) {
      for (const axis of ['X','Y']) {
        const value = f['ref'+axis], isSegment = value.startsWith('s|');
        if (isSegment) feature['segment'+axis] = value.slice(2);
        feature['ref'+axis] = isSegment ? segments.get(value.slice(2))?.edge : value;
        const key = 'd'+axis.toLowerCase();
        feature[key] = n(key,'Distancia al centro',0,perforation ? 100000 : 10000);
      }
    }
    if (perforation) feature.diameter = clean(f.diameter) ? n('diameter','Diámetro',.001,100000) : null;
    else if (hardware) Object.assign(feature,captureHardwareTarget(f.target,segments),{type:f.figure,from:f.from,distance:n('distance','Distancia al centro')});
    else if (notch) Object.assign(feature,{kind:f.kind,location:f.location,size:n('size','Ancho',.001),
      height:n('height','Profundidad',.001),start:f.kind === 'U' ? n('start','Inicio',.001) : 0});
    else if (interior) {
      const size = n('size','Ancho',.001);
      Object.assign(feature,{shape:f.shape,orientation:f.orientation,size,height:['Cuadrado','Círculo'].includes(f.shape) ? size : n('height','Altura',.001)});
    } else {
      Object.assign(feature,{orientation:f.orientation,edge:f.edge,distance:n('distance','Distancia')});
      if (band) feature.size = n('size','Ancho de franja',.001);
      else if (line) Object.assign(feature,{start:n('start','Inicio'),length:n('length','Longitud'),direction:f.direction,
        style:f.style,textPosition:f.textPosition,text:clean(f.text).slice(0,80)});
    }
    const features = saved ? piece.features.map(item => item.id === saved.id ? feature : item) : [...piece.features,feature];
    const candidate = {...piece,features};
    checkGlassDetails(candidate);
    return candidate;
  };
  openDialog((saved && (perforation || hardware || notch || interior) ? detailCode(row) + ' · ' : '') + type + ' · V' + piece.id,
    (hint ? '<p>' + E(hint) + '</p>' : '') + controls +
    '<div class="cut-view cut-detail-preview" data-cut-form-preview></div><p class="error" role="status" data-cut-form-error hidden></p>',
    {wide:true,caption:saved ? 'Actualizar detalle' : 'Agregar detalle',submit:f => {
      piece.features = buildCandidate(f).features;
      closeDialog(); save('Detalle guardado.');
    }});
  const form = $('form',dialog);
  const updatePreview = () => {
    const feedback = $('[data-cut-form-error]',form);
    const preview = $('[data-cut-form-preview]',form);
    const drawing = candidate => drawingSVG({id:'editor',pieces:[{...candidate,side:'Separado',reference:0,overlap:0}]},candidate.id);
    try {
      preview.innerHTML = drawing(buildCandidate(readForm(form)));
      feedback.hidden = true;
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
      if (!preview.hasChildNodes()) {
        try { preview.innerHTML = drawing(piece); } catch { preview.textContent = 'Ajusta las medidas para ver el detalle.'; }
      }
    }
  };
  const sync = () => {
    const {target,from,kind,location,start,shape,height,orientation,edge,direction} = form.elements;
    if (hardware) chooseOptions(from,hardwareEnds(captureHardwareTarget(target.value,segments).edge));
    if (notch) {
      chooseOptions(location,kind.value === 'L' ? cutCorners : cutBoards);
      start.closest('label').hidden = kind.value === 'L';
    }
    if (interior) {
      orientation.closest('label').hidden = shape.value !== 'Triángulo';
      height.closest('label').hidden = ['Cuadrado','Círculo'].includes(shape.value);
    }
    if (line || band) {
      const horizontal = orientation.value === 'Horizontal';
      chooseOptions(edge,horizontal ? ['Abajo','Arriba'] : ['Izquierda','Derecha']);
      if (direction) chooseOptions(direction,horizontal ? ['Desde izquierda','Desde derecha'] : ['Desde abajo','Desde arriba']);
    }
    updatePreview();
  };
  sync();
  form.addEventListener('change',sync);
  form.addEventListener('input',event => { if (event.target.tagName === 'INPUT' || event.target.tagName === 'TEXTAREA') updatePreview(); });
}
function sketchGroup(edit) {
  const doc = currentSketch(), group = currentGroup();
  openDialog(edit ? 'Gestionar conjunto' : 'Nuevo conjunto',field('Nombre del conjunto','title',edit ? group.title : 'Conjunto ' + keyOf(doc.groups),{required:true}),
    {extra:edit && doc.groups.length > 1 ? button('Quitar conjunto','group-remove','','danger') : '',submit:f => {
      const title = required(f.title,'el nombre');
      if (edit) group.title = title;
      else { doc.group = keyOf(doc.groups); doc.groups.push({id:doc.group,title,pieces:[]}); doc.piece = 0; }
      closeDialog(); save('Conjunto guardado.');
    }});
}
function saveSketch() {
  const doc = currentSketch();
  if (!doc.groups.some(group => group.pieces.length)) throw Error('Agrega al menos un vidrio.');
  openDialog('Cliente / Guardar croquis',fields(field('Nombre del croquis','title',doc.title,{required:true,wide:true}),
    field('Cliente','client',doc.client || '',{choices:placeholder('Sin cliente',opts(data.clients))}),
    field('Notas','notes',doc.notes,{type:'textarea',wide:true})),{caption:'Guardar revisión',submit:f => {
      doc.groups.forEach(group => drawingPositions(group.pieces));
      doc.groups.forEach(group => group.pieces.forEach(checkGlassDetails));
      doc.title = required(f.title,'el nombre del croquis'); doc.client = f.client; doc.notes = clean(f.notes);
      let record = byId(data.sketches,doc.record);
      if (!record) { record = {id:keyOf(data.sketches),mode:ui.cropMode,revisions:[]}; data.sketches.push(record); doc.record = record.id; }
      record.revisions.push({date:dateISO(),snapshot:clone(doc)});
      closeDialog(); save(sketchFolio(record) + ' · revisión ' + record.revisions.length + ' guardada.','Guardar croquis',sketchFolio(record));
    }});
}
function sketchLibrary() {
  const matchesSearch = ui.sketchQuery || '';
  const reports = data.sketches.slice().reverse().flatMap(record => record.revisions.map((entry,i) => ({record,entry,rev:i+1})).reverse())
    .filter(({record,entry}) => matches(matchesSearch,sketchFolio(record),entry.snapshot.title,byId(data.clients,entry.snapshot.client)?.name));
  openDialog('Croquis guardados',fields(field('Buscar por título, folio o cliente','q',matchesSearch,{wide:true})) + table(
    ['Folio','Revisión','Nombre','Modo','Fecha','Acciones'],reports.map(({record,entry,rev}) => [
      E(sketchFolio(record)),E(rev),E(entry.snapshot.title),E(record.mode === 'cut' ? 'Corte' : 'Esmerilado'),dateMX(entry.date),button('Abrir revisión','sketch-load',record.id + '|' + rev)
    ])),{wide:true,caption:'Buscar',submit:f => { ui.sketchQuery = f.q; sketchLibrary(); }});
}
function importCutDetails(piece) {
  const features = [];
  const add = (type,fields,number) => features.push({id:features.length+1,type,number:number ?? features.length+1,...fields});
  const center = row => ({refX:row.ref_x,refY:row.ref_y,dx:Number(row.dist_x_cm),dy:Number(row.dist_y_cm)});
  (piece.saques || []).forEach(row => add(notchType,{kind:row.tipo,location:row.ubicacion,size:Number(row.ancho_cm),height:Number(row.profundidad_cm),
    start:Number(row.inicio_cm || 0)},row.id));
  (piece.interiores || []).forEach(row => add('Recorte interior',{...center(row),shape:row.forma,orientation:row.orientacion || 'Arriba',
    size:Number(row.ancho_cm),height:Number(row.alto_cm ?? row.ancho_cm)},row.id));
  (piece.perforaciones || []).forEach(row => add('Perforación',{...center(row),segmentX:row.segmento_x,segmentY:row.segmento_y,
    diameter:row.diametro_mm == null || row.diametro_mm === '' ? null : Number(row.diametro_mm)},row.id));
  (piece.herrajes || []).forEach(row => add(row.tipo,{edge:row.borde,segment:row.segmento,from:row.referencia,distance:Number(row.distancia_cm)},row.id));
  (piece.lineas_referencia || piece.referencias || []).forEach(row => add('Línea de referencia / escalón',{
    orientation:row.orientacion,edge:row.borde,distance:Number(row.distancia_cm),start:Number(row.inicio_cm || 0),length:Number(row.longitud_cm || 0),
    direction:row.sentido || (row.orientacion === 'Horizontal' ? 'Desde izquierda' : 'Desde abajo'),style:row.estilo || 'Continua',
    textPosition:row.texto_posicion || 'Abajo',text:clean(row.texto)
  },row.id));
  (piece.esmerilado || []).filter(row => row.tipo === 'Franja').forEach(row => add(row.acabado === 'Claro' ? 'Franja clara' : 'Franja esmerilada',{
    orientation:row.orientacion,edge:row.origen || (row.orientacion === 'Horizontal' ? 'Arriba' : 'Izquierda'),distance:Number(row.inicio),size:Number(row.medida)
  }));
  return features;
}
function importSketch() {
  chooseFile('.json,application/json',async file => {
    const parsed = JSON.parse(await file.text());
    if (validSketch(parsed.sketch)) {
      parsed.sketch.groups.forEach(group => {
        drawingPositions(group.pieces);
        group.pieces.forEach(checkGlassDetails);
      });
      parsed.sketch.record = 0;
      data.drawings[ui.cropMode] = parsed.sketch;
    } else if (Array.isArray(parsed.vidrios) || Array.isArray(parsed.conjuntos)) {
      const doc = blankSketch();
      doc.title = clean(parsed.titulo || parsed.nombre);
      doc.notes = clean(parsed.notas || parsed.observaciones);
      const sources = parsed.conjuntos?.length ? parsed.conjuntos : [{vidrios:parsed.vidrios || []}];
      doc.groups = sources.map((group,i) => {
        const ids = new Map((group.vidrios || []).map((piece,j) => [piece.id,Number.isInteger(piece.id) && piece.id > 0 ? piece.id : j+1]));
        const pieces = (group.vidrios || []).map((piece,j) => {
          const id = ids.get(piece.id) || j+1;
          const result = {...blankPiece(id),name:clean(piece.nombre) || 'Vidrio ' + id,label:clean(piece.texto),shape:shapes.includes(piece.forma) ? piece.forma : shapes[0],
            w:numeric(piece.ancho,'Ancho'),h:numeric(piece.alto,'Alto'),arc:Number(piece.arco_m || 0)*100,side:piece.lado || 'Separado',
            reference:ids.get(piece.referencia) || 0,align:piece.alineacion || 'Centro',gap:Number(piece.separacion || 0),offset:Number(piece.desfase || 0),
            overlap:Number(piece.traslape_cm || 0),plane:piece.plano || 'Al frente'};
          if (piece.descuadre) result.edge = {base:Number(piece.descuadre.base_m),top:Number(piece.descuadre.superior_m),
            left:Number(piece.descuadre.izquierda_m),right:Number(piece.descuadre.derecha_m),align:piece.descuadre.escuadra};
          result.features = importCutDetails(piece);
          checkGlassDetails(result);
          return result;
        });
        drawingPositions(pieces);
        return {id:i+1,title:group.nombre || group.titulo || 'Conjunto ' + (i+1),pieces};
      });
      doc.piece = doc.groups[0].pieces[0]?.id || 0;
      data.drawings[ui.cropMode] = doc;
    } else throw Error('El archivo no contiene un croquis reconocido.');
    cutPlacement = null; closeDialog(); save('Croquis importado.');
  });
}
const staffFields = [
  ['Laborales',[['name','Nombre completo'],['role','Puesto'],['start','Fecha de ingreso']]],
  ['Personales',[['cell','Celular personal'],['address','Dirección']]],
  ['Contactos de emergencia',[['emergency1','Nombre del contacto principal'],['relation1','Parentesco'],['phone1','Teléfono de emergencia'],
    ['emergency2','Nombre del segundo contacto'],['relation2','Parentesco'],['phone2','Teléfono del segundo contacto']]],
  ['Información de emergencia',[['conditions','Padecimientos relevantes'],['allergies','Alergias'],['hospital','Hospital de referencia'],['blood','Tipo de sangre'],['bloodSource','Declarado o comprobado']]]
];
function staffPage() {
  const q = ui.filters.personal || {};
  const staff = data.staff.filter(row => matches(q.q,row.name,row.role,staffFolio(row)) &&
    (!q.role || q.role === 'Todos' || q.role === row.role) && (q.state === 'Todos' || row.active === (q.state !== 'Inactivos')));
  return pageHead('Personal','Consulta expedientes y contactos de emergencia.',button('Registrar empleado','staff-edit','','primary')) +
    card(filters(searchField('q','Buscar por número, nombre o puesto'),searchField('role','Puesto',['Todos',...new Set(data.staff.map(row => row.role))]),
      searchField('state','Estado',['Activos','Inactivos','Todos'])) + '<div data-results>' +
      table(['N.º de empleado','Nombre','Puesto','Ingreso','Estado','Acciones'],staff.map(row => [
        E(staffFolio(row)),E(row.name),E(row.role),dateMX(row.start),pill(row.active ? 'Activo' : 'Inactivo'),
        rowActions(button('Consultar ficha','staff-detail',row.id),button('Editar','staff-edit',row.id),button('Historial','staff-history',row.id))
      ])) + '</div>');
}
function editStaff(id) {
  const row = byId(data.staff,id) || {};
  const groups = staffFields.map(([title,group]) => '<section class="card pad stack compact"><h3>' + E(title) + '</h3>' +
    fields(...group.map(([key,label]) => field(label,key,row[key] || (key === 'start' ? dateISO() : ''),{
      type:key === 'start' ? 'date' : ['cell','phone1','phone2'].includes(key) ? 'tel' : 'text',
      required:['name','role','start'].includes(key), choices:key === 'blood' ? ['','A+','A−','B+','B−','AB+','AB−','O+','O−'] : key === 'bloodSource' ? ['','Declarado','Comprobado'] : undefined
    }))) + '</section>').join('');
  openDialog(row.id ? 'Editar ficha · ' + staffFolio(row) : 'Registrar empleado',groups,{caption:'Guardar ficha',submit:f => {
    const name = required(f.name,'el nombre completo');
    const role = required(f.role,'el puesto');
    const item = {...Object.fromEntries(Object.entries(f).map(([key,val]) => [key,clean(val)])),name,role,cell:phone(f.cell),phone1:phone(f.phone1),phone2:phone(f.phone2)};
    if (item.start > dateISO()) throw Error('La fecha de ingreso no puede estar en el futuro.');
    if (item.phone1 && !item.emergency1 || item.phone2 && !item.emergency2) throw Error('Indica el nombre de cada contacto que tenga teléfono de emergencia.');
    if (item.blood && !item.bloodSource) throw Error('Indica si el tipo de sangre fue declarado o comprobado.');
    const staff = row.id ? row : {id:keyOf(data.staff),active:true,history:[]};
    Object.assign(staff,item);
    staff.history.unshift({date:dateISO(),action:row.id ? 'Edición' : 'Alta',reason:''});
    if (!row.id) data.staff.push(staff);
    closeDialog(); save('Ficha guardada.','Guardar ficha de personal',staffFolio(staff));
  }});
}
function staffDetail(id) {
  const row = byId(data.staff,id);
  if (!row) return;
  row.history.unshift({date:dateISO(),action:'Consulta',reason:''});
  data.audit.unshift({time:new Date().toISOString(),action:'Consultar expediente',detail:staffFolio(row)});
  persist();
  openDialog('Ficha · ' + staffFolio(row) + ' · ' + row.name,staffFields.map(([title,group]) => '<section class="card pad"><h3>' + E(title) + '</h3>' +
    kv(group.map(([key,label]) => [label,key === 'start' ? dateMX(row.start) : row[key] || 'No informado'])) + '</section>').join('') +
    actionsBar(button('Editar ficha','staff-edit',id),button('Historial de cambios','staff-history',id),button(row.active ? 'Dar de baja' : 'Reactivar','staff-toggle',id,row.active ? 'danger' : 'primary')));
}
function staffToggle(id) {
  const row = byId(data.staff,id);
  if (!row) return;
  const action = row.active ? 'Baja' : 'Reactivación';
  openDialog((row.active ? 'Dar de baja' : 'Reactivar') + ' · ' + staffFolio(row),
    field('Motivo laboral','reason','',{type:'textarea',required:true}),{caption:'Confirmar cambio',submit:f => {
      const reason = required(f.reason,'el motivo');
      row.active = !row.active; row.history.unshift({date:dateISO(),action,reason});
      closeDialog(); save('Estado de empleado actualizado.',action,staffFolio(row));
    }});
}
function staffHistory(id) {
  const row = byId(data.staff,id);
  if (row) openDialog('Historial · ' + staffFolio(row),table(['Fecha','Acción','Motivo'],row.history.map(event => [dateMX(event.date),E(event.action),E(event.reason || '—')])));
}
function pdfRows(rows) {
  return table(['Título','Tipo','Referencia','Fecha','Acciones'],rows.slice().reverse().map(row => [
    E(row.title) + (row.superseded ? '<div class="fine">Versión anterior</div>' : ''),E(row.type),E(row.ref || '—'),dateMX(row.date),rowActions(button(row.bytes ? 'Abrir PDF' : 'Abrir vista','open-pdf',row.id),
      button('Compartir','share-pdf',row.id))
  ]),'La biblioteca está vacía. Genera una vista imprimible o importa un PDF.');
}
function pdfPage() {
  const query = ui.filters.pdfs || {};
  const list = data.pdfs.filter(row => matches(query.q,row.title,row.ref,row.type) && (!query.type || query.type === 'Todos' || row.type === query.type));
  return pageHead('PDF guardados','Consulta los PDF importados y las vistas imprimibles guardadas.',button('Importar PDF anterior','import-pdf','','primary')) +
    card(filters(searchField('q','Buscar por folio o título'),searchField('type','Tipo',['Todos',...new Set(data.pdfs.map(row => row.type))])) +
      '<div data-results>' + pdfRows(list) + '</div>');
}
const receiptTags = new Set('div header section p h1 h2 h3 strong span dl dt dd table thead tbody tr th td img svg defs pattern rect path clipPath g text circle polygon line'.toLowerCase().split(' '));
const receiptAttrs = new Set('class scope alt src viewbox role aria-label id patternunits patterntransform width height d x y x1 y1 x2 y2 cx cy r rx fill stroke stroke-width stroke-dasharray transform clip-path text-anchor font-size font-weight points'.split(' '));
function safeReport(markup) {
  const template = document.createElement('template');
  template.innerHTML = clean(markup);
  template.content.querySelectorAll('*').forEach(node => {
    if (!receiptTags.has(node.localName.toLowerCase())) { node.remove(); return; }
    [...node.attributes].forEach(attribute => {
      const key = attribute.name.toLowerCase();
      const value = attribute.value;
      const cssFunction = /url\s*\(/i.test(value);
      if (!receiptAttrs.has(key) || (key === 'src' && !/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(value)) ||
          (cssFunction && !/^url\(#[a-z\d_-]+\)$/i.test(value))) node.removeAttribute(attribute.name);
    });
  });
  return template.innerHTML;
}
function saveReport(info) {
  const row = {id:keyOf(data.pdfs),date:dateISO(),title:info.title,type:info.type,ref:info.ref || '',body:info.body};
  data.pdfs.push(row);
  closeDialog(); save('Vista imprimible guardada.','Guardar vista imprimible',row.ref || row.title);
  openPDF(row.id);
}
function receipt(row) {
  const s = data.settings;
  const logo = /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(s.logo || '') ? '<img src="' + E(s.logo) + '" alt="" style="max-height:60px;max-width:110px">' : '';
  return '<article class="receipt"><header class="flow between"><div><strong>' + E(s.business) + '</strong>' +
    (s.address || s.contact ? '<p class="fine">' + E([s.address,s.contact].filter(Boolean).join(' · ')) + '</p>' : '') +
    '<h2>' + E(row.title) + '</h2><p class="fine">' + E([row.ref,dateMX(row.date)].filter(Boolean).join(' · ')) + '</p></div>' + logo +
    '</header>' + (row.superseded ? '<p class="callout">Versión anterior a la corrección del documento.</p>' : '') + safeReport(row.body) + (s.footer ? '<p class="fine" style="margin-top:1rem">' + E(s.footer) + '</p>' : '') + '</article>';
}
function openPDF(id) {
  const row = byId(data.pdfs,id);
  if (!row) return;
  if (row.bytes) {
    const blob = Uint8Array.from(atob(row.bytes),char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([blob],{type:'application/pdf'}));
    openDialog(row.title,'<p>PDF importado desde este navegador.</p><div class="flow"><a href="' + E(url) +
      '" target="_blank" rel="noopener">Abrir en una pestaña</a><a href="' + E(url) + '" download="' + E(row.title) + '">Descargar PDF</a></div>');
    setTimeout(() => URL.revokeObjectURL(url),300000);
    return;
  }
  openDialog(row.title,receipt(row),{wide:true,extra:button('Imprimir / Guardar como PDF','print-pdf',row.id,'primary')});
}
function printPDF(id) {
  const row = byId(data.pdfs,id);
  if (!row) return;
  $('#print-area').innerHTML = receipt(row);
  const oldTitle = document.title;
  document.title = row.title;
  try { window.print(); }
  finally { document.title = oldTitle; }
}
const base64File = file => new Promise((resolve,reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(Error('No se pudo leer el archivo.'));
  reader.readAsDataURL(file);
});
function importPDF() {
  chooseFile('.pdf,application/pdf',async file => {
    if (file.size > 2_000_000) throw Error('El prototipo admite PDF importados de hasta 2 MB.');
    if (!String(await file.slice(0,8).text()).startsWith('%PDF-')) throw Error('El archivo no tiene un encabezado PDF válido.');
    const bytes = (await base64File(file)).split(',')[1];
    const row = {id:keyOf(data.pdfs),date:dateISO(),title:file.name,type:'PDF importado',ref:'',bytes};
    data.pdfs.push(row);
    save('PDF importado.','Importar PDF',file.name);
  });
}
function docPDF(id) {
  const doc = byId(data.docs,id);
  if (!doc) return;
  if (doc.status === 'Pendiente') doc.status = 'Generado';
  saveReport({title:doc.type,type:doc.type,ref:noteFolio(doc),body:kv([['Cliente',doc.clientName],['Fecha',dateMX(doc.date)],['Estado',doc.status]]) +
    documentLines(doc) + '<p class="total">Total ' + cash(doc.total) + '</p>' +
    (doc.type === docTypes[0] && doc.status !== 'Cancelado' ? '<p>Abonos ' + cash(paymentSum(doc)) + ' · Saldo ' + cash(balance(doc)) + '</p>' : '')});
}
function valePDF(id) {
  const vale = byId(data.vales,id);
  if (!vale) return;
  saveReport({title:'Vale de salida a taller',type:'Vale',ref:valeFolio(vale),body:kv([['Taller',vale.destination],['Salida',dateMX(vale.date)],['Regreso',dateMX(vale.due)],['Estado',vale.state]]) +
    table(['Orden',...(vale.showClient ? ['Cliente'] : []),'Vidrio','Piezas','Proceso','Costo'],vale.items.map(item => {
      const order = byId(data.orders,item.order), line = orderLine(order);
      return [E(orderFolio(order.id)),...(vale.showClient ? [E(orderDoc(order).clientName)] : []),E(line.name + ' · ' + lineDimensions(line)),E(item.qty),E(item.process || '—'),cash(item.cost)];
    })) + '<p class="total">Recibió ____________________________________</p>'});
}
function labels(id, vale = null) {
  const orders = vale ? vale.items.map(item => byId(data.orders,item.order)).filter(Boolean) : selectedOrders(id);
  const orderQty = order => vale ? vale.items.find(item => item.order === order.id).qty : orderLine(order).pieces;
  openDialog('Generar etiquetas',fields(field('Formato','format','A4',{choices:['A4','Individual']}),
    field('Mostrar nombre del cliente','client',vale?.showClient ?? true,{type:'checkbox',wide:true})) +
    orders.map(order => field(orderLabel(order) + ' · copias','label' + order.id,Math.min(50,orderQty(order)),{inputmode:'numeric',required:true})).join(''),
    {caption:'Guardar etiquetas para PDF',submit:f => {
      const counts = orders.map(order => numeric(f['label'+order.id],'Copias',{integer:true,min:0,max:50}));
      if (!sum(counts, count => count)) throw Error('Captura al menos una copia.');
      if (sum(counts,count => count) > 100) throw Error('Genera hasta 100 etiquetas por operación.');
      const body = orders.map((order,i) => {
        const doc = orderDoc(order), line = orderLine(order);
        order.labeled = Math.min(orderQty(order),order.labeled + counts[i]);
        return Array.from({length:counts[i]},(_,j) => '<div><strong>' + E(noteFolio(doc) + ' · ' + orderFolio(order.id)) + '</strong><p>' +
          E(line.name + ' · ' + lineDimensions(line)) + '</p>' + (f.client ? '<p>' + E(doc.clientName) + '</p>' : '') + '<p>' + E((j+1) + ' de ' + counts[i]) + '</p></div>').join('');
      }).join('');
      ui.selected.clear();
      saveReport({title:'Etiquetas de producción',type:'Etiquetas',ref:vale ? valeFolio(vale) : orders.map(order => orderFolio(order.id)).join(', '),
        body:'<section class="' + (f.format === 'A4' ? 'label-sheet' : 'label-sheet individual-labels') + '">' + body + '</section>'});
    }});
}
function materialPDF(id) {
  const row = byId(data.movements,id);
  if (!row) return;
  saveReport({title:row.kind === 'Salida' ? 'Nota de compra' : 'Comprobante de ' + row.kind.toLowerCase(),type:'Comprobante de materiales',ref:materialFolio(row),
    body:kv([['Fecha',dateMX(row.date)],['Contacto',row.contact],['Condición',row.condition],['Defecto',row.defect],['Observaciones',row.notes]]) +
      movementTable([row],false) + (row.plan ? planSummary({plan:row.plan}) : '') + '<p class="total">Total ' + cash(row.amount) + '</p>'});
}
function sketchPDF() {
  const doc = currentSketch();
  const groups = doc.groups.filter(group => group.pieces.length);
  if (!groups.length) throw Error('Agrega al menos un vidrio para exportar.');
  groups.forEach(group => group.pieces.forEach(checkGlassDetails));
  const record = byId(data.sketches,doc.record);
  saveReport({title:doc.title || (ui.cropMode === 'cut' ? 'Croquis de corte' : 'Diseño / esmerilado'),type:'Croquis',ref:record ? sketchFolio(record) : 'Borrador',
    body:kv([['Cliente',byId(data.clients,doc.client)?.name],['Notas',doc.notes]]) + groups.map(group =>
      '<section><h3>' + E(group.title) + '</h3>' + drawingSVG(group) + table(['Vidrio','Forma','Medidas','Detalles'],group.pieces.map(piece =>
        [E('V'+piece.id + ' · ' + piece.name),E(piece.shape),E(fmt(piece.w) + ' × ' + fmt(piece.h) + ' m'),
          E(piece.features.map(feature => feature.type + ' · ' + featureSummary(feature,piece)).join(' / ') || '—')])) + '</section>').join('')});
}
function adminPage() {
  const names = ['Respaldos','Registro de cambios','Configuración PDF'];
  const tab = ui.tabs.admin || names[0];
  const filter = ui.filters.admin || {};
  let view;
  if (tab === names[1]) view = card(filters(searchField('q','Buscar acción o referencia')) + '<div data-results>' +
    table(['Fecha y hora','Acción','Referencia'],data.audit.filter(row => matches(filter.q,row.action,row.detail)).map(row => [
      E(new Date(row.time).toLocaleString('es-MX')),E(row.action),E(row.detail || '—')
    ]),'Todavía no hay cambios registrados.') + '</div>');
  else if (tab === names[2]) view = '<form class="card pad stack" id="pdf-settings">' + fields(
    field('Nombre comercial','business',data.settings.business,{required:true}),field('Datos de contacto','contact',data.settings.contact),
    field('Dirección','address',data.settings.address,{wide:true}),field('Pie de página','footer',data.settings.footer,{wide:true})) +
    actionsBar(button(data.settings.logo ? 'Cambiar logotipo' : 'Cargar logotipo','logo'),
      ...(data.settings.logo ? [button('Quitar logotipo','remove-logo')] : []),'<button class="primary" type="submit">Guardar configuración</button>') + '</form>';
  else view = '<div class="cols2">' + panel('<h2>Respaldo general</h2><p>Descarga un archivo JSON con los registros, borradores y biblioteca de este prototipo.</p>' +
    actionsBar(button('Crear respaldo general','backup','','primary'),button('Restaurar respaldo general','restore'))) + panel('<h2>Datos locales</h2>' +
    '<p>Comprueba el almacenamiento del navegador o vacía esta prueba para volver a empezar.</p>' + actionsBar(button('Comprobar instalación','diagnose'),
    button('Vaciar datos de prueba','clear-local','','danger'))) + '</div>';
  return pageHead('Respaldos y cambios','Gestiona los datos de prueba y la configuración de impresión.') + tabs(names) + view;
}
const pages = {inicio:dashboard,notas:notesPage,consulta:consultation,pdfs:pdfPage,clientes:clientsPage,trabajos:jobsPage,
  produccion:production,croquis:croquisPage,operacion:operation,almacen:warehouse,personal:staffPage,admin:adminPage};
const commands = {
  nav, close:closeDialog,
  tab:name => {
    ui.tabs[route] = name;
    ui.selected.clear();
    if (route !== 'produccion') ui.filters[route] = {};
    if (route === 'almacen') ui.materialPreset = {};
    render();
  },
  'edit-client':id => editContact(id,'client'), 'edit-workshop':id => editContact(id,'workshop'),
  'edit-material-contact':id => editContact(id,'contact'),
  'toggle-client':id => toggleRecord(data.clients,id,'cliente'), 'toggle-workshop':id => toggleRecord(data.workshops,id,'taller'),
  'toggle-contact':id => toggleRecord(data.contacts,id,'contacto'),
  account, 'account-pdf':() => saveReport(ui.accountReport), 'edit-job':editJob, calculator,
  'toggle-job':id => toggleRecord(data.jobs,id,'trabajo'),
  'delete-job':id => {
    const job = byId(data.jobs,id);
    if (!job || job.active) return;
    if (data.draft.lines.some(line => line.job === job.id)) throw Error('El trabajo figura en el borrador actual.');
    confirmAction('Eliminar trabajo archivado','Se eliminará ' + job.name + ' del catálogo. Los documentos guardados conservan su descripción y precio.',() => {
      data.lastJobId = Math.max(data.lastJobId || 0,job.id);
      data.jobs = data.jobs.filter(row => row.id !== job.id);
      closeDialog(); save('Trabajo eliminado.','Eliminar trabajo',job.name);
    },'Eliminar trabajo');
  },
  'edit-process':editProcess, 'remove-process':id => { keepLine(); data.draft.inputs.processes.splice(Number(id),1); save(); },
  'reset-line':resetLine,
  'edit-line':id => {
    const line = data.draft.lines[Number(id)];
    if (!line) return;
    data.draft.inputs = {...clone(line),rate:line.rate/100,savedJob:savedLineJob(line)};
    ui.noteEditing = Number(id);
    save();
  },
  'remove-line':id => {
    data.draft.lines.splice(Number(id),1);
    if (ui.noteEditing === Number(id)) resetLine();
    else { if (ui.noteEditing > Number(id)) ui.noteEditing--; save(); }
  },
  'empty-draft':() => confirmAction('Vaciar borrador','Se quitarán todas las partidas del documento en preparación.',() => {
    data.draft.lines = [];
    closeDialog(); resetLine();
  },'Vaciar partidas'),
  'save-note':saveNote, 'doc-detail':docDetail, 'doc-status':docStatus, 'correct-doc':correctDocument, 'correct-line':correctDocumentLine,
  'arrivals-period':period => {
    const q = ui.filters.consulta ||= {};
    const mondayOffset = -((new Date().getDay()+6)%7);
    q.from = period === 'all' ? '' : dateISO(period === 'week' ? mondayOffset : 0);
    q.to = period === 'all' ? '' : dateISO();
    render();
  },
  'convert-doc':convertQuote, 'doc-pdf':docPDF, 'doc-share':shareDoc, payments,
  'fill-payment':id => {
    const doc = byId(data.docs,id), input = $('[name="amount"]',dialog);
    if (doc && input) { input.value = (balance(doc)/100).toFixed(2); input.focus(); }
  },
  'copy-share':async () => {
    const field = $('[name="share"]',dialog);
    if (!field) return;
    field.select();
    try { await navigator.clipboard.writeText(field.value); toast('Resumen copiado.'); }
    catch { toast('El resumen está seleccionado para que lo copies.'); }
  },
  'open-production':id => { ui.tabs.produccion = 'Producción'; ui.filters.produccion = {q:noteFolio(byId(data.docs,id))}; nav('produccion'); },
  'edit-order':editOrder, 'prepare-vale':() => prepareOrders('vale'), 'mark-internal':() => prepareOrders('internal'),
  'new-vale':newVale, 'vale-detail':valeDetail, 'vale-return':returnVale, 'cancel-vale':cancelVale, 'vale-pdf':valePDF,
  'vale-labels':id => { const vale = byId(data.vales,id); if (vale) labels('',vale); },
  labels, 'deliver-order':id => delivery(id), 'deliver-doc':id => delivery(id,true),'order-history':orderHistory,
  'new-inc':newIncident,'inc-detail':incidentDetail,
  'resolve-inc':arg => {
    const [id,state] = arg.split('|'), incident = byId(data.incidents,id);
    if (!incident || incident.state !== 'Abierta') return;
    confirmAction('Cerrar incidencia I' + incident.id,'La incidencia quedará como ' + state.toLowerCase() + '.',() => {
      incident.state = state;
      closeDialog(); save('Incidencia cerrada.','Cerrar incidencia','I'+incident.id);
    },state === 'Repuesta' ? 'Marcar repuesta' : 'Descartar');
  },
  'edit-material':id => editMaterial(id),'material-price':id => editMaterial(id,true),
  'adjust-material':adjustMaterial,'start-entry':id => materialStart(id,false),'start-exit':id => materialStart(id,true),
  'material-report':() => saveReport(ui.materialReport),'movement-detail':movementDetail,'movement-pdf':materialPDF,'correct-movement':correctMovement,
  'new-remnant':newRemnant,'use-remnant':id => {
    const row = byId(data.remnants,id);
    if (row?.used || !row) return;
    materialStart(row.material,true,row.id);
    ui.materialPreset.contact = row.ownerKey;
    render();
  },
  'select-remnant':id => {
    const row = byId(data.remnants,id);
    if (!row || row.used) return;
    ui.materialPreset.remnant = row.id; ui.materialPreset.whole = false;
    closeDialog(); render();
  },
  'find-remnant':findRemnant,
  'add-cut':() => {
    keepMovement();
    const f = ui.materialPreset;
    if (f.cuts.length >= 24) throw Error('El prototipo admite hasta 24 cortes por hoja.');
    f.cuts.push({});
    render();
  },
  'remove-cut':() => { keepMovement(); if (ui.materialPreset.cuts.length > 1) { ui.materialPreset.cuts.pop(); render(); } },
  'alternate-cut':() => {
    keepMovement();
    const f = ui.materialPreset;
    f.layout = f.layout === 'A lo alto' ? 'A lo ancho' : 'A lo alto';
    render();
  },
  'cut-order':() => {
    keepMovement();
    const result = movementCalculation(true,ui.materialPreset);
    if (result.plan) openDialog('Orden de corte','<p>' + E(ui.materialPreset.layout || 'Corte de perfil') + '</p><ol>' + result.plan.steps.map(step => '<li>' + E(step) + '</li>').join('') + '</ol>' + planSummary(result));
  },
  'cut-pdf':() => {
    keepMovement();
    const result = movementCalculation(true,ui.materialPreset);
    if (result.plan) saveReport({title:'Croquis de material',type:'Croquis de material',ref:result.material.name,body:planSummary(result)});
  },
  'sketch-mode':mode => { cutPlacement = null; ui.cropMode = mode; ui.cropSection = 'Vidrio'; ui.cropLarge = false; render(); },
  'sketch-section':name => { cutPlacement = null; ui.cropSection = name; render(); },
  'sketch-large':() => { ui.cropLarge = !ui.cropLarge; render(); },
  'sketch-fit':() => { render(); },
  'group-add':() => sketchGroup(false), 'group-edit':() => sketchGroup(true),
  'group-remove':() => {
    const doc = currentSketch(), group = currentGroup();
    if (doc.groups.length < 2) return;
    confirmAction('Quitar conjunto','Se quitarán los vidrios de ' + group.title + '.',() => {
      doc.groups = doc.groups.filter(row => row.id !== group.id);
      doc.group = doc.groups[0].id; doc.piece = doc.groups[0].pieces[0]?.id || 0;
      closeDialog(); save('Conjunto eliminado.');
    },'Quitar conjunto');
  },
  'piece-add':() => {
    cutPlacement = null;
    const group = currentGroup(), doc = currentSketch();
    const piece = blankPiece(keyOf(group.pieces));
    group.pieces.push(piece); doc.piece = piece.id; ui.cropSection = 'Vidrio';
    save();
  },
  'piece-select':id => { cutPlacement = null; currentSketch().piece = Number(id); persist(); render(); },
  'piece-remove':() => {
    cutPlacement = null;
    const doc = currentSketch(), group = currentGroup(), piece = currentPiece();
    if (!piece) return;
    confirmAction('Quitar vidrio','Se quitará ' + piece.name + ' del conjunto.',() => {
      group.pieces = group.pieces.filter(row => row.id !== piece.id);
      group.pieces.filter(row => row.reference === piece.id).forEach(row => Object.assign(row,{reference:0,side:'Separado',align:'Abajo',overlap:0}));
      doc.piece = group.pieces[0]?.id || 0;
      closeDialog(); save();
    },'Quitar vidrio');
  },
  'feature-place':startCutPlacement,
  'feature-cancel':() => { cutPlacement = null; render(); },
  'feature-add':type => { if (cutPlacement) { cutPlacement = null; render(); } editFeature(type); },
  'feature-edit':id => {
    if (cutPlacement) { cutPlacement = null; render(); }
    const feature = byId(currentPiece()?.features || [],id);
    if (feature) editFeature(feature.type,id);
  },
  'feature-delete':id => {
    const piece = currentPiece();
    if (!piece) return;
    const features = piece.features.filter(row => row.id !== Number(id));
    checkGlassDetails({...piece,features});
    cutPlacement = null; piece.features = features; save('Detalle eliminado.');
  },
  'sketch-save':saveSketch,'sketch-pdf':sketchPDF,'sketch-library':sketchLibrary,'sketch-import':importSketch,
  'sketch-export':() => download('Croquis_vidrios.json',JSON.stringify({version:1,mode:ui.cropMode,sketch:currentSketch()},null,2)),
  'sketch-new':() => confirmAction('Nuevo croquis','Se limpiará el borrador del espacio actual.',() => {
    cutPlacement = null; data.drawings[ui.cropMode] = blankSketch(); closeDialog(); save();
  },'Crear croquis'),
  'sketch-load':arg => {
    const [id,rev] = arg.split('|'), record = byId(data.sketches,id), entry = record?.revisions[Number(rev)-1];
    if (!entry) return;
    const load = () => {
      cutPlacement = null;
      ui.cropMode = record.mode;
      data.drawings[record.mode] = clone(entry.snapshot);
      closeDialog(); save('Revisión abierta.');
    };
    if (data.drawings[record.mode].groups.some(group => group.pieces.length)) confirmAction('Abrir revisión','Esta revisión reemplazará el borrador del espacio.',load,'Abrir revisión');
    else load();
  },
  'copy-sketch':() => {
    if (!data.drawings.cut.groups.some(group => group.pieces.length)) throw Error('Agrega vidrios al croquis de corte.');
    const apply = () => {
      const next = clone(data.drawings.cut);
      next.record = 0; next.title = next.title ? next.title + ' · diseño' : '';
      next.groups.forEach(group => group.pieces.forEach(piece => { piece.features = piece.features.filter(feature => feature.type.startsWith('Línea')); }));
      data.drawings.design = next; closeDialog(); save('Vidrios copiados al diseño.');
    };
    if (data.drawings.design.groups.some(group => group.pieces.length)) confirmAction('Copiar vidrios','Se reemplazará el borrador de esmerilado.',apply,'Copiar vidrios'); else apply();
  },
  'staff-edit':editStaff,'staff-detail':staffDetail,'staff-toggle':staffToggle,'staff-history':staffHistory,
  'import-pdf':importPDF,'open-pdf':openPDF,'print-pdf':printPDF,
  'share-pdf':id => {
    const row = byId(data.pdfs,id);
    if (row) openDialog('Compartir documento',field('Referencia para compartir','share',[row.title,row.ref,dateMX(row.date)].filter(Boolean).join(' · '),{type:'textarea',readonly:true}),{
      extra:button('Copiar referencia','copy-share')
    });
  },
  backup:() => { download('Respaldo_vidrios_' + dateISO() + '.json',JSON.stringify(data,null,2)); toast('Respaldo preparado para descargar.'); },
  restore:() => chooseFile('.json,application/json',async file => {
    const candidate = validateBackup(JSON.parse(await file.text()));
    confirmAction('Restaurar respaldo general','La restauración reemplazará los datos de este navegador con el contenido del respaldo.',() => {
      data = candidate; ui.noteEditing = -1; ui.selected.clear();
      closeDialog(); save('Respaldo restaurado.','Restaurar respaldo',file.name);
    },'Restaurar respaldo');
  }),
  diagnose:() => {
    persist();
    openDialog('Comprobar instalación',kv([['Modo','Archivo HTML local'],['Almacenamiento',persistent ? 'Disponible' : 'Sesión en memoria'],
      ['Registros comerciales',data.docs.length + ' documentos · ' + data.clients.length + ' clientes'],
      ['Materiales',data.materials.length + ' materiales · ' + data.movements.length + ' movimientos'],['Personal',data.staff.length + ' expedientes']]));
  },
  'clear-local':() => confirmAction('Vaciar datos de prueba','Se borrarán todos los registros, borradores y archivos guardados en esta prueba.',() => {
    data = emptyState(); ui.noteEditing = -1; ui.selected.clear(); ui.filters = {}; ui.materialPreset = {};
    closeDialog(); save('Datos de prueba eliminados.');
  },'Vaciar datos de prueba'),
  logo:() => chooseFile('image/png,image/jpeg,image/webp',async file => {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 500000) throw Error('Usa un PNG, JPG o WebP de hasta 500 KB.');
    const form = $('#pdf-settings');
    if (form) Object.assign(data.settings,readForm(form));
    data.settings.logo = await base64File(file);
    save('Logotipo actualizado.');
  }),
  'remove-logo':() => { Object.assign(data.settings,readForm($('#pdf-settings')),{logo:''}); save('Logotipo retirado.'); }
};
async function execute(action,arg) {
  try { await commands[action]?.(arg); }
  catch (error) {
    if (dialog.open) $('.error',dialog).textContent = error.message;
    else toast(error.message,true);
  }
}
function updateFilter(element) {
  (ui.filters[route] ||= {})[element.name] = element.type === 'checkbox' ? element.checked : element.value;
  const results = $('[data-results]',app);
  if (!results) return;
  const template = document.createElement('template');
  template.innerHTML = pages[route]();
  const next = $('[data-results]',template.content);
  if (next) results.replaceChildren(...next.childNodes);
}
function stageLine(event) {
  const form = $('#line-form');
  if (!form) return;
  if (event.target.name === 'job') {
    const job = byId(data.jobs,event.target.value);
    const historical = data.draft.inputs.savedJob;
    if (historical && historical.id !== Number(event.target.value)) delete data.draft.inputs.savedJob;
    loadRate(form.elements.rate,job?.price);
    form.elements.thickness.value = job?.thickness || '';
  }
  keepLine(); persist(); refreshLine();
}
document.addEventListener('click',event => {
  const rateButton = event.target.closest('[data-toggle-rate]');
  if (rateButton) {
    const wrapper = rateButton.closest('[data-rate-field]');
    toggleRate(wrapper,$('input',wrapper).readOnly);
    return;
  }
  const help = event.target.closest('.help-trigger');
  if (help) {
    if (tipOwner === help && tipPinned) hideTip();
    else showTip(help,true);
    return;
  }
  const control = event.target.closest('[data-action]');
  if (control) execute(control.dataset.action,control.dataset.arg);
  const svg = event.target.closest('[data-sketch-preview] svg');
  if (svg) {
    const detail = event.target.closest('[data-cut-detail]');
    try {
      if (cutPlacement) { placeCutDetail(event,svg); return; }
      if (detail) { openCutDetail(detail); return; }
    } catch (error) { toast(error.message,true); return; }
  }
  const glass = event.target.closest('[data-piece]');
  if (glass) execute('piece-select',glass.dataset.piece);
});
document.addEventListener('pointerover',event => {
  const control = tipControl(event);
  if (!control || event.pointerType === 'touch' || tipStayedInside(control,event) || tipPinned || tipOwner === control) return;
  clearTimeout(tipTimer);
  tipPending = control;
  tipTimer = setTimeout(() => { if (tipPending === control) showTip(control); },350);
});
document.addEventListener('pointerout',event => {
  const control = tipControl(event);
  if (!control || tipStayedInside(control,event)) return;
  if (tipPending === control || tipOwner === control && !tipPinned && !control.matches(':focus-visible')) hideTip();
});
document.addEventListener('pointerdown',event => {
  if (tipControl(event) !== tipOwner) hideTip();
});
document.addEventListener('focusin',event => {
  const control = tipControl(event);
  if (control?.matches(':focus-visible')) showTip(control);
});
document.addEventListener('focusout',event => {
  if (tipOwner && tipControl(event) === tipOwner) hideTip();
});
document.addEventListener('scroll',() => hideTip(),{capture:true, passive:true});
window.addEventListener('resize',hideTip);
dialog.addEventListener('close',hideTip);
document.addEventListener('keydown',event => {
  if (event.key === 'Escape' && tipOwner) {
    event.preventDefault();
    hideTip();
    return;
  }
  if (event.key === 'Escape' && route === 'croquis' && cutPlacement && !dialog.open) {
    event.preventDefault(); execute('feature-cancel',''); return;
  }
  const detail = event.target.closest?.('[data-cut-detail]');
  if (detail && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    try { openCutDetail(detail); } catch (error) { toast(error.message,true); }
    return;
  }
  const glass = event.target.closest?.('[data-piece]');
  if (glass && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); execute('piece-select',glass.dataset.piece); }
  if (event.ctrlKey && event.key.toLowerCase() === 's' && ['notas','croquis'].includes(route) && !dialog.open) {
    event.preventDefault(); execute(route === 'notas' ? 'save-note' : 'sketch-save');
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'l' && $('[data-filters] input[type="search"]',app)) {
    event.preventDefault(); $('[data-filters] input[type="search"]',app).focus();
  }
});
app.addEventListener('input',event => {
  const element = event.target;
  if (element.closest('[data-filters]') && element.type === 'search') updateFilter(element);
  if (element.form?.id === 'line-form' && ['INPUT','TEXTAREA'].includes(element.tagName)) stageLine(event);
  if (element.form?.id === 'movement-form' && ['INPUT','TEXTAREA'].includes(element.tagName)) refreshMovement();
  if (element.form?.id === 'sketch-piece-form' && ['name','label'].includes(element.name)) updateSketchText(element.form);
  if (element.form?.id === 'sketch-position-form' && element.tagName === 'INPUT') applySketchPosition(element.form);
});
app.addEventListener('change',event => {
  const element = event.target;
  if (element.matches('[data-select-order]')) {
    const id = Number(element.dataset.selectOrder);
    if (element.checked) ui.selected.add(id); else ui.selected.delete(id);
  }
  if (element.closest('[data-filters]')) updateFilter(element);
  if (element.form?.id === 'note-meta') { Object.assign(data.draft,readForm(element.form)); persist(); }
  if (element.form?.id === 'line-form') stageLine(event);
  if (element.form?.id === 'movement-form') {
    keepMovement();
    if (element.name === 'material') { ui.materialPreset.remnant = 0; ui.materialPreset.mode = 'Completo'; }
    if (['material','mode','condition'].includes(element.name)) render(); else refreshMovement();
  }
  if (element.id === 'sketch-group') {
    cutPlacement = null;
    const doc = currentSketch();
    doc.group = Number(element.value);
    doc.piece = currentGroup().pieces[0]?.id || 0;
    persist(); render();
  }
  if (element.id === 'sketch-dimensions') { ui.cropCotas = element.value; render(); }
  if (element.form?.id === 'sketch-position-form') applySketchPosition(element.form);
  if (element.form?.id === 'sketch-piece-form' && element.name === 'shape') {
    try { updatePiece(readForm(element.form)); } catch (error) { toast(error.message,true); }
  }
});
app.addEventListener('submit',event => {
  event.preventDefault();
  const form = event.target;
  try {
    if (form.id === 'line-form') {
      keepLine();
      const input = data.draft.inputs;
      const job = input.savedJob || byId(data.jobs,input.job);
      const line = calculateLine({...input,thickness:job?.thickness},input.processes);
      if (ui.noteEditing >= 0) data.draft.lines[ui.noteEditing] = line;
      else data.draft.lines.push(line);
      resetLine();
      toast('Partida guardada en el borrador.');
    }
    if (form.id === 'movement-form') saveMovement();
    if (form.id === 'sketch-piece-form') updatePiece(readForm(form));
    if (form.id === 'sketch-position-form') applySketchPosition(form,true);
    if (form.id === 'pdf-settings') { Object.assign(data.settings,readForm(form)); save('Configuración guardada.','Configurar impresión'); }
  } catch (error) { toast(error.message,true); }
});
$('#storage-status').textContent = persistent ? 'Modo local' : 'Sesión en memoria';
render();
