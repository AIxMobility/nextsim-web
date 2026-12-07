/**
 * 보고서 화면 (/report/?batch=<id>&lang=ko|en): report.json 을 받아 reportBuilder 로 HTML 을 만들고,
 * paged.js 로 A4 쪽을 나눈 뒤 위에 막대(언어 전환, PDF 저장)를 붙인다. PDF 는 브라우저 인쇄의 'PDF로 저장'이다.
 *
 * 홈페이지 견본(website/sample-report.html)은 같은 파일을 쓰고 <html> 의 data-report-* 로 바꾼다:
 *   source(저장된 report.json 주소, 있으면 서버에 묻지 않는다), css, logo, lang(기본 언어),
 *   stamp-ko / stamp-en(표지 위 견본 표시), note-ko / note-en(막대 설명), back(돌아갈 주소), pdf(내려받을 PDF, {lang} 자리).
 */
(async () => {
    'use strict';
    const params = new URLSearchParams(window.location.search);
    const page = document.documentElement.dataset;
    const source = page.reportSource || '';
    const batch = params.get('batch') || '';
    const status = document.getElementById('rp-status');
    const fail = (text) => { status.textContent = text; status.classList.add('is-error'); };
    if (!source && !/^[A-Za-z0-9_-]{1,80}$/.test(batch)) {
        fail('No report to show. Open this page from the report card in the Assistant panel.');
        return;
    }
    let data;
    try {
        const response = await fetch(source || `/api/agent/impact_report/${encodeURIComponent(batch)}`);
        if (!response.ok) {
            fail(response.status === 404 ? `There is no report for batch ${batch}. Make it again with /report in the Assistant panel.`
                : `The report could not be loaded (HTTP ${response.status}).`);
            return;
        }
        data = await response.json();
    } catch (error) {
        fail(`The report could not be loaded: ${error.message}`);
        return;
    }
    const languages = data.languages && data.languages.length ? data.languages : ['ko'];
    const wanted = params.get('lang') || page.reportLang;
    const lang = languages.includes(wanted) ? wanted : languages[0];
    const ko = lang !== 'en';
    document.documentElement.lang = lang;
    let built;
    try {
        built = window.NextSimReport.build(data, lang, { logo: page.reportLogo });
    } catch (error) {
        fail(`The report could not be built: ${error.message}`);
        console.error(error);
        return;
    }
    document.title = built.title;

    // 인쇄용 스타일: 머리글(쪽 위 왼쪽)에 보고서 이름을 넣는다. paged.js 가 이 <style> 을 읽어 @page 를 처리한다
    const css = await (await fetch(page.reportCss || 'report.css')).text();
    const style = document.createElement('style');
    style.textContent = css.replace('__RUNNING__', built.running.replace(/["\\]/g, '\\$&'));
    document.head.appendChild(style);

    status.remove();
    document.body.insertAdjacentHTML('afterbegin', built.html);
    const stamp = ko ? page.reportStampKo : page.reportStampEn;
    const coverTop = document.querySelector('.cover-top');
    if (stamp && coverTop) {
        const mark = document.createElement('p');
        mark.className = 'cover-stamp';
        mark.textContent = stamp;
        coverTop.append(mark);
    }
    // 쪽을 나누기 전에 제목(h3)·표 제목(.tcap)·장 머리를 바로 뒤의 표·그림과 한 덩어리(.keep)로 묶는다
    const wrap = (first, count) => {
        const box = document.createElement('div');
        box.className = 'keep';
        first.parentNode.insertBefore(box, first);
        let node = first;
        for (let i = 0; i < count && node; i++) { const next = node.nextElementSibling; box.appendChild(node); node = next; }
    };
    document.querySelectorAll('section h3').forEach((h) => { const next = h.nextElementSibling; wrap(h, next && next.classList.contains('tcap') ? 3 : 2); });
    document.querySelectorAll('section .tcap').forEach((c) => { if (!c.parentNode.classList.contains('keep')) wrap(c, 2); });
    document.querySelectorAll('.ch-head').forEach((h) => { const n = h.nextElementSibling; wrap(h, n && n.classList.contains('ch-lead') ? 3 : 2); });
    try {
        await document.fonts.load('700 10pt "Pretendard Variable"');
        await document.fonts.ready;
    } catch (error) { /* 글꼴이 없으면 대체 글꼴로 나눈다 */ }
    await window.PagedPolyfill.preview();

    // 위 막대: 제목, 언어 전환(두 언어로 만들었을 때), PDF 저장
    const bar = document.createElement('header');
    bar.className = 'rp-bar';
    const text = document.createElement('div');
    text.className = 'rp-bar__text';
    const title = document.createElement('p');
    title.className = 'rp-bar__title';
    title.textContent = built.title;
    const note = document.createElement('p');
    note.className = 'rp-bar__note';
    const pages = document.querySelectorAll('.pagedjs_page').length;
    note.textContent = page.reportPdf ? (ko ? `A4 ${pages}쪽` : `${pages} A4 pages`)
        : ko ? `A4 ${pages}쪽 · 인쇄 창에서 'PDF로 저장'을 고르면 PDF로 저장됩니다.`
            : `${pages} A4 pages · choose "Save as PDF" in the print dialog to save a PDF.`;
    text.append(title, note);
    const extra = ko ? page.reportNoteKo : page.reportNoteEn;
    if (extra) {
        const line = document.createElement('p');
        line.className = 'rp-bar__note';
        line.textContent = extra;
        text.append(line);
    }
    if (page.reportBack) {
        const back = document.createElement('a');
        back.className = 'rp-bar__back';
        back.href = page.reportBack;
        back.textContent = '← NextSIM Assistant';
        text.prepend(back);
    }
    const tools = document.createElement('div');
    tools.className = 'rp-bar__tools';
    if (languages.length > 1) {
        const switcher = document.createElement('nav');
        switcher.className = 'rp-bar__lang';
        switcher.setAttribute('aria-label', ko ? '보고서 언어' : 'Report language');
        languages.forEach((code) => {
            const link = document.createElement('a');
            link.href = source ? `?lang=${code}` : `?batch=${encodeURIComponent(batch)}&lang=${code}`;
            link.textContent = code === 'ko' ? '한국어' : 'English';
            if (code === lang) link.setAttribute('aria-current', 'true');
            switcher.append(link);
        });
        tools.append(switcher);
    }
    if (page.reportPdf) {
        // 미리 만들어 둔 PDF 를 내려받는다 (홈페이지 견본)
        const pdf = document.createElement('a');
        pdf.className = 'rp-bar__btn';
        pdf.href = page.reportPdf.replace('{lang}', lang);
        pdf.setAttribute('download', '');
        pdf.textContent = ko ? 'PDF 내려받기' : 'Download PDF';
        tools.append(pdf);
    } else {
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'rp-bar__btn';
        save.textContent = ko ? 'PDF로 저장' : 'Save as PDF';
        save.addEventListener('click', () => window.print());
        tools.append(save);
    }
    bar.append(text, tools);
    document.body.insertBefore(bar, document.body.firstChild);

    // 좁은 화면: A4 쪽(210mm)을 화면 폭에 맞게 줄인다 (인쇄에는 영향 없음)
    const sheets = document.querySelector('.pagedjs_pages');
    const fit = () => {
        if (!sheets) return;
        const scale = Math.min(1, (document.documentElement.clientWidth - 32) / 800);
        sheets.style.zoom = scale < 1 ? String(scale) : '';
    };
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('beforeprint', () => { if (sheets) sheets.style.zoom = ''; });
    window.addEventListener('afterprint', fit);
    document.documentElement.dataset.reportReady = String(pages);
})();
