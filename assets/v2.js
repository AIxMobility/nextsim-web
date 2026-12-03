/* NextSIM 사이트 (2026-12 개편) 스크립트: 홈 첫 화면 영상, 토론토 실행 그림, BibTeX 복사.
   한/영 전환 · 모바일 메뉴 · 소개 영상 대화 상자는 site.js 가 맡는다 (이 파일보다 먼저 읽는다). */

(function () {
    const root = document.documentElement;
    const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lang = () => (root.getAttribute('data-lang') === 'en' ? 'en' : 'ko');
    // 버튼 글자 · aria-label 은 언어를 바꾸면 다시 쓴다
    const relabel = [];
    new MutationObserver(() => relabel.forEach((fn) => fn())).observe(root, { attributes: true, attributeFilter: ['data-lang'] });

    // ------------------------------------------------------------ 첫 화면: micro | meso 영상 두 개
    // 소리 없이 반복 재생. 동작 줄이기 설정이면 멈춘 채로 시작한다. 버튼 하나로 둘을 함께 멈추고 다시 튼다.
    (function () {
        const vids = Array.from(document.querySelectorAll('video[data-hero-video]'));
        const btn = document.querySelector('[data-hero-toggle]');
        if (!vids.length) return;
        let paused = REDUCE;
        const play = (v) => { const p = v.play && v.play(); if (p && p.catch) p.catch(() => {}); };
        const TEXT = {
            ko: { play: '재생', pause: '일시정지', playAria: '첫 화면 영상 재생', pauseAria: '첫 화면 영상 일시정지' },
            en: { play: 'Play', pause: 'Pause', playAria: 'Play the hero videos', pauseAria: 'Pause the hero videos' }
        };
        const sync = () => {
            vids.forEach((v) => { if (paused && !v.paused) v.pause(); else if (!paused && v.paused) play(v); });
            if (btn) {
                const t = TEXT[lang()];
                btn.textContent = paused ? t.play : t.pause;
                btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
                btn.setAttribute('aria-label', paused ? t.playAria : t.pauseAria);
            }
        };
        vids.forEach((v) => { v.muted = true; v.loop = true; v.playsInline = true; });
        if (btn) btn.addEventListener('click', () => { paused = !paused; sync(); });
        relabel.push(() => { if (btn) { const t = TEXT[lang()]; btn.textContent = paused ? t.play : t.pause; btn.setAttribute('aria-label', paused ? t.playAria : t.pauseAria); } });
        sync();
    })();

    // ------------------------------------------------------------ 토론토 실행 그림
    // micro 구역 차량(0.2 초 기록, id 로 이어 보간)과 meso 링크 밀도(5 초 기록)를 캔버스에 그린다.
    // 화면 밖에 있거나 탭이 숨겨지면 멈추고, 동작 줄이기 설정이면 첫 장면만 그린다.
    (function () {
        const canvas = document.querySelector('canvas[data-run]');
        if (!canvas) return;
        const DATA_URL = canvas.getAttribute('data-run');
        const clockEl = document.querySelector('[data-run-clock]');
        const countEl = document.querySelector('[data-run-count]');
        const btn = document.querySelector('[data-run-toggle]');
        const s = { d: null, P: null, base: null, mesoLayer: null, mesoIdx: -1, paused: false, visible: false, tSim: 0, last: 0, raf: 0 };

        const fmt = (sec) => {
            sec = ((Math.floor(sec) % 86400) + 86400) % 86400;
            const p = (n) => String(n).padStart(2, '0');
            return p(Math.floor(sec / 3600)) + ':' + p(Math.floor(sec / 60) % 60) + ':' + p(sec % 60);
        };
        const offscreen = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

        function prep(raw) {
            const links = raw.links.map((l) => ({ id: String(l.id), micro: l.mode === 'micro', pts: l.pts }));
            const mesoLinks = links.filter((l) => !l.micro);
            const mesoIndex = new Map(mesoLinks.map((l, i) => [l.id, i]));
            const meso = (raw.meso || []).map((f) => {
                const dens = new Float32Array(mesoLinks.length).fill(-1);
                for (const id in f.links) {
                    const i = mesoIndex.get(String(id));
                    if (i !== undefined) dens[i] = f.links[id][0];
                }
                return { t: f.t, dens };
            });
            const micro = (raw.micro || []).map((f) => {
                const n = f.v.length;
                const ids = f.v.map((v) => v[0]);
                const xy = new Float32Array(n * 2);
                f.v.forEach((v, k) => { xy[2 * k] = v[1]; xy[2 * k + 1] = v[2]; });
                return { t: f.t, n, ids, xy, next: null };
            });
            for (let i = 0; i + 1 < micro.length; i++) {
                const m = new Map(micro[i + 1].ids.map((id, k) => [id, k]));
                micro[i].next = Int32Array.from(micro[i].ids, (id) => { const k = m.get(id); return k === undefined ? -1 : k; });
            }
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const l of links) if (l.micro) for (const p of l.pts) {
                if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
                if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
            }
            const hms = String((raw.window && raw.window.start) || '08:02:00').split(':').map(Number);
            return { links, mesoLinks, meso, micro, mb: [x0, y0, x1, y1], start: hms[0] * 3600 + hms[1] * 60 + (hms[2] || 0), dur: (raw.window && raw.window.seconds) || 60 };
        }

        function stroke(g, links, color, w) {
            const P = s.P;
            g.strokeStyle = color; g.lineWidth = w;
            g.beginPath();
            for (const l of links) {
                const pts = l.pts;
                for (let k = 0; k < pts.length; k++) {
                    const px = P.ox + pts[k][0] * P.k, py = P.oy - pts[k][1] * P.k;
                    if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
                }
            }
            g.stroke();
        }

        function layout() {
            const r = canvas.getBoundingClientRect();
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const W = Math.max(1, r.width), H = Math.max(1, r.height);
            canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
            const [x0, y0, x1, y1] = s.d.mb;
            const mw = Math.max(1, x1 - x0), mh = Math.max(1, y1 - y0);
            const k = W < 760 ? Math.min(W * 0.92 / mw, H * 0.8 / mh) : Math.min(W * 0.5 / mw, H * 0.74 / mh);
            const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
            s.P = { k: k * dpr, ox: (W / 2 - mx * k) * dpr, oy: (H / 2 + my * k) * dpr, dpr };
            s.base = offscreen(canvas.width, canvas.height);
            const g = s.base.getContext('2d');
            g.lineCap = 'round'; g.lineJoin = 'round';
            stroke(g, s.d.mesoLinks, 'rgba(240, 161, 42, 0.13)', 1 * dpr);
            stroke(g, s.d.links.filter((l) => l.micro), 'rgba(61, 179, 239, 0.72)', 1.5 * dpr);
            s.mesoLayer = offscreen(canvas.width, canvas.height);
            s.mesoIdx = -1;
        }

        function drawMeso(mi) {
            const g = s.mesoLayer.getContext('2d');
            g.clearRect(0, 0, s.mesoLayer.width, s.mesoLayer.height);
            g.lineCap = 'round'; g.lineJoin = 'round';
            const f = s.d.meso[mi];
            if (!f) return;
            const buckets = Array.from({ length: 8 }, () => []);
            s.d.mesoLinks.forEach((l, i) => {
                const v = f.dens[i];
                if (!(v > 0)) return;
                buckets[Math.min(7, Math.floor(Math.sqrt(Math.min(1, v / 130)) * 8))].push(l);
            });
            buckets.forEach((ls, b) => {
                if (!ls.length) return;
                const q = (b + 1) / 8;
                stroke(g, ls, 'rgba(240, 161, 42, ' + (0.2 + 0.8 * q).toFixed(2) + ')', (1.1 + 1.5 * q) * s.P.dpr);
            });
        }

        function draw() {
            const d = s.d;
            if (!d || !s.P) return;
            const g = canvas.getContext('2d'), t = s.tSim;
            let mi = 0;
            while (mi + 1 < d.meso.length && d.meso[mi + 1].t <= t) mi++;
            if (mi !== s.mesoIdx) { drawMeso(mi); s.mesoIdx = mi; }
            g.clearRect(0, 0, canvas.width, canvas.height);
            g.drawImage(s.base, 0, 0);
            g.drawImage(s.mesoLayer, 0, 0);
            if (!d.micro.length) return;
            let i = 0;
            while (i + 1 < d.micro.length && d.micro[i + 1].t <= t) i++;
            const f = d.micro[i], nf = d.micro[i + 1];
            const a = nf ? Math.min(1, Math.max(0, (t - f.t) / (nf.t - f.t))) : 0;
            const P = s.P, r = 2 * P.dpr;
            g.globalAlpha = REDUCE ? 1 : Math.max(0, Math.min(1, t / 0.4, (d.dur - t) / 0.4));
            g.fillStyle = '#cdeeff';
            g.beginPath();
            for (let k = 0; k < f.n; k++) {
                let x = f.xy[2 * k], y = f.xy[2 * k + 1];
                const j = f.next ? f.next[k] : -1;
                if (j >= 0) { x += (nf.xy[2 * j] - x) * a; y += (nf.xy[2 * j + 1] - y) * a; }
                const px = P.ox + x * P.k, py = P.oy - y * P.k;
                g.moveTo(px + r, py);
                g.arc(px, py, r, 0, 6.2832);
            }
            g.fill();
            g.globalAlpha = 1;
            if (clockEl) clockEl.textContent = fmt(d.start + t);
            if (countEl) countEl.textContent = f.n.toLocaleString(lang() === 'en' ? 'en-US' : 'ko-KR');
        }

        function step(now) {
            s.raf = 0;
            const run = !s.paused && s.visible && !document.hidden;
            if (run) {
                s.tSim += Math.min(0.1, (now - s.last) / 1000);
                if (s.tSim >= s.d.dur) s.tSim -= s.d.dur;
            }
            s.last = now;
            draw();
            if (run) s.raf = requestAnimationFrame(step);
        }

        function kick() {
            if (s.raf || !s.d) return;
            if (REDUCE) { draw(); return; }
            s.last = performance.now();
            s.raf = requestAnimationFrame(step);
        }

        const TEXT = { ko: { play: '재생', pause: '일시정지' }, en: { play: 'Play', pause: 'Pause' } };
        const syncBtn = () => {
            if (!btn) return;
            btn.textContent = s.paused ? TEXT[lang()].play : TEXT[lang()].pause;
            btn.setAttribute('aria-pressed', s.paused ? 'true' : 'false');
        };
        if (btn) btn.addEventListener('click', () => { s.paused = !s.paused; syncBtn(); kick(); });
        relabel.push(syncBtn);
        syncBtn();

        fetch(DATA_URL).then((r) => r.json()).then((raw) => { s.d = prep(raw); layout(); draw(); kick(); }).catch(() => {});
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (s.d) { layout(); draw(); } }).observe(canvas);
        if (typeof IntersectionObserver === 'function') new IntersectionObserver((es) => { s.visible = es[0].isIntersecting; kick(); }).observe(canvas);
        else s.visible = true;
        document.addEventListener('visibilitychange', kick);
    })();

    // ------------------------------------------------------------ 앱 화면 크게 보기
    // 앱 화면 그림(.shot, 홈 이야기 그림)은 자르지 않고 줄여서 싣기 때문에 좁은 화면에서는 글자가 읽히지 않는다.
    // 누르면 원래 크기로 연다: 넓은 화면에서는 창에 맞추고, 좁은 화면에서는 원래 크기 그대로 두어 손가락으로 밀어 본다.
    (function () {
        const imgs = Array.from(document.querySelectorAll('img.shot, .story__fig img'));
        if (!imgs.length || typeof HTMLDialogElement !== 'function') return;
        const TEXT = { ko: ['크게 보기', '닫기', '좌우로 밀어서 보세요'], en: ['View larger', 'Close', 'Swipe to look around'] };
        const ICON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6"/></svg>';
        const dlg = document.createElement('dialog');
        dlg.className = 'zoom';
        dlg.innerHTML = '<button type="button" class="zoom__close"><span data-t="1"></span> <span aria-hidden="true">✕</span></button>'
            + '<div class="zoom__pane"><img alt=""></div><p class="zoom__hint" data-t="2"></p>';
        document.body.appendChild(dlg);
        const pane = dlg.querySelector('.zoom__pane');
        const big = pane.querySelector('img');
        const label = () => {
            const t = TEXT[lang()];
            dlg.querySelectorAll('[data-t]').forEach((n) => { n.textContent = t[+n.dataset.t]; });
            dlg.setAttribute('aria-label', t[0]);
            document.querySelectorAll('.zoomable').forEach((b) => b.setAttribute('aria-label', `${t[0]}: ${b.querySelector('img').alt}`));
        };
        imgs.forEach((img) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'zoomable';
            // 언어별 그림(img.i18n-ko / img.i18n-en)은 감싸는 버튼이 대신 숨겨지도록 표시를 옮긴다
            ['i18n-ko', 'i18n-en'].forEach((c) => { if (img.classList.contains(c)) { img.classList.remove(c); btn.classList.add(c); } });
            img.replaceWith(btn);
            btn.append(img);
            btn.insertAdjacentHTML('beforeend', `<span class="zoomable__mark">${ICON}</span>`);
            btn.addEventListener('click', () => {
                big.src = img.currentSrc || img.src;
                big.width = img.naturalWidth || +img.getAttribute('width') || 0;
                big.height = img.naturalHeight || +img.getAttribute('height') || 0;
                big.alt = img.alt;
                dlg.showModal();
                // 원래 크기가 창보다 넓으면 가운데부터 보여 준다
                pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2;
                pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2;
            });
        });
        dlg.querySelector('.zoom__close').addEventListener('click', () => dlg.close());
        dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target === pane) dlg.close(); }); // 그림 바깥을 누르면 닫는다
        relabel.push(label);
        label();
    })();

    // ------------------------------------------------------------ 모듈: 첫 모듈이 첫 화면의 남은 높이를 채운다
    // v2.css 의 html[data-snap] .subnav + .mod 가 쓰는 --first-top (첫 모듈의 문서 위치). 제목 줄바꿈이
    // 화면 폭 · 글꼴 · 언어에 따라 달라지므로 그때마다 다시 잰다.
    (function () {
        const first = root.hasAttribute('data-snap') && document.querySelector('.subnav + .mod');
        if (!first) return;
        const set = () => root.style.setProperty('--first-top', `${Math.round(first.getBoundingClientRect().top + window.scrollY)}px`);
        set();
        window.addEventListener('resize', set);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(set);
        relabel.push(set);
    })();

    // ------------------------------------------------------------ 화면에 들어오는 내용이 차례로 떠오른다
    // <html data-reveal> 페이지에서, 넓고 충분히 높은 화면(v2.css 와 같은 조건)일 때만 한다. 동작 줄이기 설정이면 하지 않는다.
    // 제목 · 문단 · 그림 · 단계 하나하나가 따로 나타나므로 한 화면보다 긴 블록에도 쓸 수 있다.
    // 처음 열었을 때 이미 보이는 것은 그대로 두고, 한 번 나타난 것은 다시 숨기지 않는다.
    (function () {
        if (!root.hasAttribute('data-reveal') || REDUCE || typeof IntersectionObserver !== 'function') return;
        if (!matchMedia('screen and (min-width: 900px) and (min-height: 640px)').matches) return;
        const ITEMS = [
            // 홈
            '.story__split > *', '.story__text > *', '.story__h2', '.story__statement', '.pair > div',
            '.story > .wrap2 > .story__p', '.story__fig', '.run-fig', '.qs li', '.band__row',
            // 소개 페이지 · 모듈
            '.sec__head > *', '.sec__body > *', '.sec > :is(.video, .reqs, .mfig, .t15)', '.sec > .step > *',
            '.feats > *', '.models > *', '.mod__copy > *', '.mod > figure', '.next-page__link'
        ].join(', ');
        const shown = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight && r.bottom > 0; };
        const items = [];
        document.querySelectorAll(ITEMS).forEach((el) => {
            if (el.parentElement.closest('[data-rv]') || shown(el)) return;   // 감싸는 요소가 함께 움직이거나 이미 보인다
            el.setAttribute('data-rv', '');
            items.push(el);
        });
        if (!items.length) return;
        root.classList.add('reveal');
        const done = (el) => { el.removeAttribute('data-rv'); el.classList.remove('is-in'); el.style.removeProperty('--rv'); };
        const io = new IntersectionObserver((ents) => {
            // 함께 들어온 것은 문서 순서(위 → 아래, 왼쪽 → 오른쪽)로 90 ms 씩 늦춘다
            const inn = ents.filter((e) => e.isIntersecting).map((e) => e.target)
                .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
            inn.forEach((el, i) => {
                const k = Math.min(i, 5);
                io.unobserve(el);
                el.style.setProperty('--rv', String(k));
                el.classList.add('is-in');
                setTimeout(() => done(el), 1000 + k * 90);
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
        items.forEach((el) => io.observe(el));
    })();

    // ------------------------------------------------------------ Research: BibTeX 복사
    (function () {
        const btn = document.querySelector('[data-copy-bib]');
        const pre = document.getElementById(btn ? btn.getAttribute('data-copy-bib') : '');
        if (!btn || !pre) return;
        let copied = false;
        const TEXT = { ko: ['복사', '복사했습니다'], en: ['Copy', 'Copied'] };
        const sync = () => { btn.textContent = TEXT[lang()][copied ? 1 : 0]; };
        btn.addEventListener('click', () => {
            try { if (navigator.clipboard) navigator.clipboard.writeText(pre.textContent); } catch (e) { /* 클립보드 차단 */ }
            copied = true;
            sync();
        });
        relabel.push(sync);
        sync();
    })();
})();
