const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');

async function run() {
    const server = spawn('dotnet', ['src/bin/Debug/net10.0/Relay.dll', '--local', 'true', '--port', '15437']);
    let browser;
    try {
        server.stderr.pipe(process.stderr);
        const link = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Startup timeout')), 20000);
            server.stdout.on('data', data => {
                const match = data.toString().match(/Ссылка Relay: (http:\S+)/);
                if (match) { clearTimeout(timer); resolve(match[1]); }
            });
        });
        browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || undefined});
        const a = await browser.newPage({viewport:{width:1220,height:840}});
        const b = await browser.newPage({viewport:{width:375,height:800}, hasTouch:true, isMobile:true,
            userAgent:'Mobile Android', reducedMotion:'reduce'});
        for (const page of [a,b]) {
            page.setDefaultTimeout(6000);
            page.on('pageerror', e => { throw e; });
            await page.goto(link);
            await page.getByText(/В сети/).waitFor();
            assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
        }
        const snap = async name => {
            if (process.env.CAPTURE) await a.screenshot({path:process.env.CAPTURE + '/' + name + '.png'});
        };
        await a.locator('#texts').press('Enter');
        await a.fill('#note','Привет! https://example.org/');
        await a.click('#send');
        await b.tap('#accept');
        await b.waitForSelector('#received');
        assert.equal(await b.inputValue('#received'),'Привет! https://example.org/');
        await b.tap('#cancel');
        await a.keyboard.press('Escape');
        await a.click('#files');
        await snap('start');
        const buffer = randomBytes(2097153);
        await a.setInputFiles('#input',{name:'Летние фото.zip',mimeType:'application/zip',buffer});
        await snap('selected');
        await a.click('#send');
        await b.getByText('Отклонить').tap();
        await a.getByText('Передача отменена').waitFor();
        await a.click('#cancel');
        await a.locator('#send').evaluate(el => {el.click(); el.click();});
        await snap('waiting');
        await b.tap('#accept');
        await b.waitForSelector('#save');
        const download = b.waitForEvent('download');
        await b.click('#save');
        const file = await download;
        assert.equal(file.suggestedFilename(),'Летние фото.zip');
        assert(buffer.equals(fs.readFileSync(await file.path())));
        await snap('sent');
        await a.click('#cancel');
        await b.tap('#cancel');
        await snap('preview');
        await b.tap('#texts');
        await b.fill('#note','Обратная передача');
        await b.tap('#send');
        await a.click('#accept');
        await a.waitForSelector('#received');
        assert.equal(await a.inputValue('#received'),'Обратная передача');
        await a.click('#cancel');
        await b.tap('#cancel');

        // A synthetic paste keeps the host clipboard untouched.
        const png = await a.locator('#drop').screenshot();
        const paste = () => a.evaluate(base64 => {
            const data = new DataTransfer();
            const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
            data.items.add(new File([bytes], 'screen.png', {type:'image/png'}));
            return document.dispatchEvent(new ClipboardEvent('paste', {
                clipboardData:data, bubbles:true, cancelable:true
            }));
        }, png.toString('base64'));
        await a.click('#texts');
        assert(await paste());
        await a.click('#files');
        assert.equal(await a.innerText('#filename'), 'Перетащите файл сюда');
        assert.equal(await paste(), false);
        assert.equal(await a.innerText('#filename'), 'screen.png');
        assert.match(await a.innerText('#hint'), /КиБ/);
        assert.equal(await b.locator('#modal').isVisible(), false);
        await a.click('#send');
        assert(await paste());
        await b.tap('#accept');
        const imageDownload = b.waitForEvent('download');
        await b.click('#save');
        const image = await imageDownload;
        assert.equal(image.suggestedFilename(), 'screen.png');
        assert(png.equals(fs.readFileSync(await image.path())));
        console.log('Проверены передача между устройствами, отказ и повтор, совпадение файлов, текст и вставка изображения');
    } finally {
        server.kill();
        await browser?.close();
    }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
