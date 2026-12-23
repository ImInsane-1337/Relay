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
                const match = data.toString().match(/Join Relay: (http:\S+)/);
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
            await page.getByText(/Online/).waitFor();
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
        await a.setInputFiles('#input',{name:'Summer photos.zip',mimeType:'application/zip',buffer});
        await snap('selected');
        await a.click('#send');
        await b.getByText('Decline').tap();
        await a.getByText('Transfer canceled').waitFor();
        await a.click('#cancel');
        await a.locator('#send').evaluate(el => {el.click(); el.click();});
        await snap('waiting');
        await b.tap('#accept');
        await b.waitForSelector('#save');
        const download = b.waitForEvent('download');
        await b.click('#save');
        const file = await download;
        assert.equal(file.suggestedFilename(),'Summer photos.zip');
        assert(buffer.equals(fs.readFileSync(await file.path())));
        await snap('sent');
        await a.click('#cancel');
        await b.tap('#cancel');
        await snap('preview');
        await b.tap('#texts');
        await b.fill('#note','Return trip');
        await b.tap('#send');
        await a.click('#accept');
        await a.waitForSelector('#received');
        assert.equal(await a.inputValue('#received'),'Return trip');
        console.log('PASS desktop + mobile, text, reject/retry, binary equality, reverse send');
    } finally {
        server.kill();
        await browser?.close();
    }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
