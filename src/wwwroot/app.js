const $ = id => document.getElementById(id);
const key = location.hash.slice(1) || sessionStorage.getItem('room');
if (key) sessionStorage.setItem('room', key);
history.replaceState(null, '', '/');
const device = (/Android|iPhone|Mobile/.test(navigator.userAgent) ? 'Phone' : 'Desktop')
    + ' ' + Math.floor(1000 + Math.random() * 9000);
let file, target, job, socket, url;
const recent = [];
const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n/1024).toFixed(1)+' KiB' : (n/1048576).toFixed(1)+' MiB';
const send = data => socket.send(JSON.stringify(data));

function refresh() {
    $('send').disabled = !!job || !target || ($('drop').hidden ? !$('note').value : !file);
    $('send').textContent = target ? 'Send to ' + target.name + '  ↗' : 'Choose a device';
}
function mode(text) {
    $('drop').hidden = text;
    $('note').hidden = !text;
    $('files').setAttribute('aria-pressed', !text);
    $('texts').setAttribute('aria-pressed', text);
    refresh();
}
$('files').onclick = () => mode(false);
$('texts').onclick = () => mode(true);
$('note').oninput = refresh;
$('drop').onclick = () => $('input').click();
function select(f) {
    file = f?.size <= 268435456 ? f : null;
    $('filename').textContent = file?.name || (f ? 'File exceeds 256 MiB' : 'Drop a file here');
    $('hint').textContent = file ? size(file.size) + ' · click to replace' : 'or click to browse · up to 256 MiB';
    $('input').value = '';
    refresh();
}
$('input').onchange = e => select(e.target.files[0]);
document.ondragover = e => e.preventDefault();
document.ondrop = e => e.preventDefault();
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('over'); };
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => {
    e.preventDefault();
    $('drop').ondragleave();
    if (e.dataTransfer.files.length !== 1) return alert('Drop one file at a time.');
    select(e.dataTransfer.files[0]);
};

function row(title, subtitle, icon, clickable) {
    const el = document.createElement(clickable ? 'button' : 'div');
    el.className = 'row';
    el.innerHTML = '<i></i><div><b></b><small></small></div>';
    el.querySelector('i').textContent = icon;
    el.querySelector('b').textContent = title;
    el.querySelector('small').textContent = subtitle;
    return el;
}
function peers(list) {
    target = list.find(p => p.id === target?.id) || (list.length === 1 ? list[0] : null);
    $('count').textContent = list.length;
    $('peers').replaceChildren();
    for (const p of list) {
        const el = row(p.name, p === target ? 'Selected' : 'Available', p.name.startsWith('Phone') ? '▯' : '▭', true);
        el.setAttribute('aria-pressed', p === target);
        el.onclick = () => { target = p; peers(list); $('peers').children[list.indexOf(p)].focus(); };
        $('peers').append(el);
    }
    if (!list.length) $('peers').append(row('Waiting for devices', 'Scan the launcher QR or open its invite link.', '+'));
    refresh();
}
function renderHistory() {
    $('clear').hidden = !recent.length;
    $('history').replaceChildren(...recent);
    if (!recent.length) $('history').append(row('No transfers yet', 'This tab keeps the last 10 transfers.', '↕'));
}
$('clear').onclick = () => { recent.length = 0; renderHistory(); };
renderHistory();
peers([]);

function show(title, name, detail) {
    $('title').textContent = title;
    $('item').textContent = name;
    $('detail').textContent = detail;
    for (const id of ['accept','save','received','bar']) $(id).hidden = true;
    $('cancel').textContent = job ? 'Cancel' : 'Close';
    if (!$('modal').open) $('modal').showModal();
    refresh();
}
$('send').onclick = () => {
    if (job || !target) return;
    const text = $('drop').hidden;
    const blob = text ? new Blob([$('note').value]) : file;
    job = {blob, name: text ? 'Text message' : file.name, size: blob.size, peer: target.name, offset: 0};
    send({type:'offer', to:target.id, name:job.name, size:blob.size, text});
    show('Waiting for approval', job.name, target.name + ' · ' + size(blob.size));
};
function progress() {
    const seconds = Math.max(.001, (performance.now() - job.start) / 1000);
    $('bar').value = job.offset / (job.size || 1);
    $('detail').textContent = Math.floor($('bar').value * 100) + '% · ' + size(job.offset / seconds) + '/s';
}
function start() {
    show(job.blob ? 'Sending' : 'Receiving', job.name, '');
    job.start = performance.now();
    $('bar').hidden = false;
    progress();
}
$('accept').onclick = () => {
    if (!job || job.start) return;
    start();
    send({type:'accept'});
};
function closeModal() {
    if (job && socket.readyState === 1) send({type:'cancel'});
    job = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
    $('received').value = '';
    $('modal').close();
    refresh();
}
$('cancel').onclick = closeModal;
$('modal').oncancel = e => { e.preventDefault(); closeModal(); };

async function handle(event) {
    if (event.data instanceof ArrayBuffer) {
        if (!job?.chunks) return;
        job.chunks.push(event.data);
        job.offset += event.data.byteLength;
        progress();
        send({type:'ack'});
        return;
    }
    const m = JSON.parse(event.data);
    if (m.type === 'denied') {
        $('status').textContent = 'Invalid invite or room full';
        socket.onclose = null;
        socket.close();
    } else if (m.type === 'peers') {
        $('status').textContent = '●  ' + device + ' · Online';
        peers(m.list.filter(p => p.id !== m.self));
    } else if (m.type === 'offer') {
        if ($('modal').open) {
            if (job?.blob && !job.start) job = null;
            else { send({type:'cancel'}); return; }
        }
        job = {...m, peer:m.from, chunks:[], offset:0};
        show('Incoming from ' + m.from, m.name, size(m.size));
        $('accept').hidden = false;
        $('cancel').textContent = 'Decline';
    } else if (!job) return;
    else if (m.type === 'busy' || m.type === 'cancel') {
        if (m.type === 'busy' && !job.blob) return;
        job = null;
        show(m.type === 'busy' ? 'Device unavailable' : 'Transfer canceled', '', 'Try again when both devices are ready.');
    } else if (m.type === 'accept' || m.type === 'ack') {
        const current = job;
        if (!current.blob) return;
        if (m.type === 'accept') start();
        progress();
        if (current.size) {
            const data = await current.blob.slice(current.offset, current.offset + 65536).arrayBuffer();
            if (current !== job) return;
            current.offset += data.byteLength;
            socket.send(data);
        }
    } else if (m.type === 'done') {
        const j = job;
        job = null;
        const desc = (j.blob ? 'To ' : 'From ') + j.peer + ' · ' + size(j.size);
        recent.unshift(row(j.name, desc, j.blob ? '↗' : '↙'));
        recent.splice(10);
        renderHistory();
        show(j.blob ? 'Sent' : 'Received', j.name, desc + ' · 100%');
        if (j.blob) {
            if ($('drop').hidden) $('note').value = '';
            else select(null);
            refresh();
        } else if (j.text) {
            $('received').hidden = false;
            $('received').value = new TextDecoder().decode(j.chunks[0]);
        } else {
            $('save').hidden = false;
            $('save').href = url = URL.createObjectURL(new Blob(j.chunks, {type:'application/octet-stream'}));
            $('save').download = j.name.replace(/[\\/:*?"<>|]/g, '_');
        }
    }
}

function connect() {
    if (!key) { $('status').textContent = 'Open the full invite link'; return; }
    socket = new WebSocket('ws://' + location.host + '/socket');
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => send({key, name:device});
    socket.onmessage = event => handle(event).catch(() => {
        closeModal();
        show('Transfer failed', '', 'Check the file and try again.');
    });
    socket.onclose = () => {
        if (job) { job = null; show('Connection lost', '', 'Try again after reconnecting.'); }
        peers([]);
        $('status').textContent = 'Reconnecting…';
        setTimeout(connect, 2000);
    };
}
connect();
