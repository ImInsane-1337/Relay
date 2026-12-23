const $ = id => document.getElementById(id);
const key = location.hash.slice(1) || sessionStorage.getItem('room');
if (key) sessionStorage.setItem('room', key);
history.replaceState(null, '', '/');
const device = (/Android|iPhone|Mobile/.test(navigator.userAgent) ? 'Телефон' : 'ПК')
    + ' ' + Math.floor(1000 + Math.random() * 9000);
let file, target, job, socket, url;
const recent = [];
const size = n => n < 1024 ? n + ' Б' : n < 1048576 ? (n/1024).toFixed(1).replace('.',',')+' КиБ' : (n/1048576).toFixed(1).replace('.',',')+' МиБ';
const send = data => socket.send(JSON.stringify(data));

function refresh() {
    $('send').disabled = !!job || !target || ($('drop').hidden ? !$('note').value : !file);
    $('send').textContent = target ? 'Отправить → ' + target.name : 'Выберите устройство';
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
const emptyHint = $('hint').textContent;
function select(f) {
    file = f?.size <= 268435456 ? f : null;
    $('filename').textContent = file?.name || (f ? 'Файл больше 256 МиБ' : 'Перетащите файл сюда');
    $('hint').textContent = file ? size(file.size) + ' · нажмите для замены' : emptyHint;
    $('input').value = '';
    refresh();
}
$('input').onchange = e => select(e.target.files[0]);
document.addEventListener('paste', event => {
    if ($('drop').hidden || $('modal').open || job || event.defaultPrevented) return;
    const files = event.clipboardData?.files;
    if (files?.length !== 1 || !files[0].type.startsWith('image/')) return;
    event.preventDefault();
    select(files[0]);
});
document.ondragover = e => e.preventDefault();
document.ondrop = e => e.preventDefault();
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('over'); };
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => {
    e.preventDefault();
    $('drop').ondragleave();
    if (e.dataTransfer.files.length !== 1) return alert('Перетащите один файл за раз.');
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
        const el = row(p.name, p === target ? 'Выбрано' : 'Доступно', p.name.startsWith('Телефон') ? '▯' : '▭', true);
        el.setAttribute('aria-pressed', p === target);
        el.onclick = () => { target = p; peers(list); $('peers').children[list.indexOf(p)].focus(); };
        $('peers').append(el);
    }
    if (!list.length) $('peers').append(row('Ждём подключения', 'На другом устройстве отсканируйте QR-код или откройте ссылку из окна Relay.', '+'));
    refresh();
}
function renderHistory() {
    $('clear').hidden = !recent.length;
    $('history').replaceChildren(...recent);
    if (!recent.length) $('history').append(row('Передач пока нет', 'Здесь появятся последние 10 передач этой вкладки.', '↕'));
}
$('clear').onclick = () => { recent.length = 0; renderHistory(); };
renderHistory();
peers([]);

function show(title, name, detail) {
    $('title').textContent = title;
    $('item').textContent = name;
    $('detail').textContent = detail;
    for (const id of ['accept','save','received','bar']) $(id).hidden = true;
    $('cancel').textContent = job ? 'Отменить' : 'Закрыть';
    if (!$('modal').open) $('modal').showModal();
    refresh();
}
$('send').onclick = () => {
    if (job || !target) return;
    const text = $('drop').hidden;
    const blob = text ? new Blob([$('note').value]) : file;
    job = {blob, name: text ? 'Сообщение' : file.name, size: blob.size, peer: target.name, offset: 0};
    send({type:'offer', to:target.id, name:job.name, size:blob.size, text});
    show('Ждём подтверждения', job.name, target.name + ' · ' + size(blob.size));
};
function progress() {
    const seconds = Math.max(.001, (performance.now() - job.start) / 1000);
    $('bar').value = job.offset / (job.size || 1);
    $('detail').textContent = Math.floor($('bar').value * 100) + '% · ' + size(job.offset / seconds) + '/с';
}
function start() {
    show(job.blob ? 'Отправка' : 'Получение', job.name, '');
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
        $('status').textContent = 'Ссылка недействительна или комната заполнена';
        socket.onclose = null;
        socket.close();
    } else if (m.type === 'peers') {
        $('status').textContent = '●  ' + device + ' · В сети';
        peers(m.list.filter(p => p.id !== m.self));
    } else if (m.type === 'offer') {
        if ($('modal').open) {
            if (job?.blob && !job.start) job = null;
            else { send({type:'cancel'}); return; }
        }
        job = {...m, peer:m.from, chunks:[], offset:0};
        show('Запрос от устройства «' + m.from + '»', m.name, size(m.size));
        $('accept').hidden = false;
        $('cancel').textContent = 'Отклонить';
    } else if (!job) return;
    else if (m.type === 'busy' || m.type === 'cancel') {
        if (m.type === 'busy' && !job.blob) return;
        job = null;
        show(m.type === 'busy' ? 'Устройство недоступно' : 'Передача отменена', '', 'Повторите попытку, когда оба устройства будут готовы.');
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
        const desc = (j.blob ? 'Кому — ' : 'От кого — ') + j.peer + ' · ' + size(j.size);
        recent.unshift(row(j.name, desc, j.blob ? '↗' : '↙'));
        recent.splice(10);
        renderHistory();
        show(j.blob ? 'Отправлено' : 'Получено', j.name, desc + ' · 100%');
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
    if (!key) { $('status').textContent = 'Откройте полную ссылку приглашения'; return; }
    socket = new WebSocket('ws://' + location.host + '/socket');
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => send({key, name:device});
    socket.onmessage = event => handle(event).catch(() => {
        closeModal();
        show('Ошибка передачи', '', 'Проверьте файл и попробуйте ещё раз.');
    });
    socket.onclose = () => {
        if (job) { job = null; show('Соединение потеряно', '', 'Повторите попытку после восстановления связи.'); }
        peers([]);
        $('status').textContent = 'Восстанавливаем связь…';
        setTimeout(connect, 2000);
    };
}
connect();
