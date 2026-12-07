/**
 * 공사 영향 검토 보고서 양식 (Assistant /report). report.json(서버 assistant_report.collect + 해설) → 보고서 HTML.
 *
 *   NextSimReport.build(data, lang, { logo }) → { html, title, running }
 *   (logo: 로고 주소. 기본값은 /report/ 에서 본 앱 로고. 홈페이지 견본처럼 다른 곳에서 열 때 바꾼다)
 *
 * 본문 문장은 도구 값을 정해진 틀에 넣어 만든다 (모델 없음). 해설 상자(.comment)에만 Assistant 가 쓴 글이 들어가고,
 * 상자마다 "Assistant 작성 · 담당자 검토 전" 표시가 붙는다. 톤: 남색 한 가지 + 공사 구간·통제 시간에만 공사 주황,
 * 상태색(통과·확인·실패)은 판정에만, 서비스수준 색은 등급에만. 개조식(□ ○ -), Ⅰ → 1. 번호.
 * 판정이 '결론 보류'면 Ⅳ장은 참고용으로 표시하고 Ⅵ장은 "결론을 내리기 전에 할 일"이 된다.
 * 지도·그래프는 모두 여기서 SVG 로 그린다. 좌표는 네트워크 좌표(m, y 가 북쪽).
 */
(function (global) {
    'use strict';

    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const fmt = (n, d = 1) => (n === null || n === undefined || Number.isNaN(Number(n))) ? '–'
        : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const signed = (n, d = 1) => (n === null || n === undefined) ? '–' : (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n), d);
    const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ'];
    const LOS_EDGES = [['A', 0, 15], ['B', 15, 30], ['C', 30, 50], ['D', 50, 70], ['E', 70, 100], ['F', 100, 220], ['FF', 220, 340], ['FFF', 340, Infinity]];
    const CHECK_ORDER = ['scope', 'time', 'metrics', 'statistics', 'sanity', 'limits', 'los'];
    const C = { base: '#D3D9E2', work: '#E2661A', work2: '#F0A066', navy: '#17325C', navy2: '#2F5592', ink: '#1B2433', sub: '#566173', fail: '#B23A3A' };
    const niceMax = (v, floor) => { const x = Math.max(v || 0, floor); const step = x <= 40 ? 10 : x <= 120 ? 20 : x <= 300 ? 50 : 100; return Math.ceil(x / step) * step; };
    const mid = (p) => { const a = p[0], b = p[p.length - 1]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    function build(d, lang, options = {}) {
        const ko = lang !== 'en';
        const t = (k, e) => (ko ? k : e);
        const note = (d.commentary || {})[lang] || { summary: [], results: [], measures: [] };
        const checks = ((d.checklist || {})[lang] || []).slice().sort((a, b) => CHECK_ORDER.indexOf(a.item) - CHECK_ORDER.indexOf(b.item));
        const ev = d.event, sc = d.scenario || {}, an = d.analysis || {}, imp = d.impact || {}, tl = d.timeline || {};
        const SEEDS = (d.seeds || []).length;
        const hold = d.verdict === 'hold';

        // ------------------------------------------------------------ 이벤트의 이름들
        const KIND = {
            lane_closure: { ev: t('공사', 'the works'), zone: t('공사 구간', 'work zone'), work: t('차로 통제 공사', 'Lane closure works'),
                doc: t('공사 영향 검토 보고서', 'Work Zone Traffic Impact Review'), a: t('공사 전', 'Without works'), b: t('공사 중', 'With works') },
            incident: { ev: t('사고', 'the incident'), zone: t('사고 구간', 'incident link'), work: t('돌발 상황(사고)', 'Incident'),
                doc: t('사고 영향 검토 보고서', 'Incident Traffic Impact Review'), a: t('사고 전', 'Without incident'), b: t('사고 중', 'With incident') },
            speed_limit: { ev: t('속도 제한', 'the speed limit'), zone: t('속도 제한 구간', 'speed-limit link'), work: t('속도 제한', 'Speed limit'),
                doc: t('속도 제한 영향 검토 보고서', 'Speed Limit Traffic Impact Review'), a: t('제한 전', 'Without limit'), b: t('제한 중', 'With limit') },
        }[ev.kind] || null;
        const K = KIND || { ev: t('이벤트', 'the event'), zone: t('이벤트 구간', 'event link'), work: t('교통 통제', 'Traffic control'),
            doc: t('교통 영향 검토 보고서', 'Traffic Impact Review'), a: t('기준안', 'Baseline'), b: t('검토안', 'With event') };
        const DOC = K.doc;
        const place = ((d.title || {})[lang] || {}).place
            || (d.place && d.place.short ? t(`${d.place.short} 정류장 앞`, `Near ${d.place.short} stop`) : t(`링크 ${ev.linkId}`, `Link ${ev.linkId}`));
        const TITLE = ko ? `${place} ${K.work}` : `${K.work}, ${place}`;
        const DATE = ko ? `${d.date.y}. ${d.date.m}.` : `${MONTHS[d.date.m - 1]} ${d.date.y}`;
        const window_ = ev.untilEnd ? t(`${ev.start}부터 분석 끝(${ev.end})까지`, `from ${ev.start} to the end of the analysis (${ev.end})`)
            : t(`${ev.start}~${ev.end} (${Math.round((ev.endS - ev.beginS) / 60)}분)`, `${ev.start}–${ev.end} (${Math.round((ev.endS - ev.beginS) / 60)} min)`);
        const laneNums = (ev.lanes || []).map(i => i + 1);
        const half = (ev.laneCount || 1) / 2;
        const sideKo = laneNums.length && laneNums.every(n => n <= half) ? '중앙선 쪽' : laneNums.length && laneNums.every(n => n > half) ? '길가 쪽' : '';
        const sideEn = sideKo === '중앙선 쪽' ? 'median side' : sideKo === '길가 쪽' ? 'kerb side' : '';
        const kept = Math.max(0, (ev.laneCount || 0) - laneNums.length);
        const control = ev.kind === 'speed_limit'
            ? t(`제한속도 ${ev.speedKmh} km/h`, `speed limit ${ev.speedKmh} km/h`)
            : ev.closesAllLanes ? t(`전 차로(${ev.laneCount}개) ${ev.kind === 'incident' ? '막힘' : '통제'}`, `all ${ev.laneCount} lanes ${ev.kind === 'incident' ? 'blocked' : 'closed'}`)
                : t(`${laneNums.length}개 차로 ${ev.kind === 'incident' ? '막힘' : '통제'} (${laneNums.join('·')}차로${sideKo ? ', ' + sideKo : ''}), ${kept}개 차로 통행 유지`,
                    `${laneNums.length} of ${ev.laneCount} lanes ${ev.kind === 'incident' ? 'blocked' : 'closed'} (lane ${laneNums.join(', ')}${sideEn ? ', ' + sideEn : ''}), ${kept} kept open`);

        // ------------------------------------------------------------ 값
        const roles = d.roleLinks || [];
        const seg1 = roles.find(r => r.role === 'event') || { id: ev.linkId, lanes: ev.laneCount, length: ev.length, a: null, b: null, rank: 1 };
        const ups = roles.filter(r => r.role === 'upstream queue');
        const seg2 = ups[0] || null;
        const det = roles.filter(r => r.role === 'detour' && r.a && r.b);
        const dInc = det.map(r => r.b.vph - r.a.vph);
        const dMin = dInc.length ? Math.min(...dInc) : 0, dMax = dInc.length ? Math.max(...dInc) : 0;
        const evl = imp.eventLink || {};
        const queue = imp.queueReachM || 0;
        const rec = imp.recovery;   // null: 이벤트가 끝까지. recovered: true | false | null(늘어난 지체 거의 없음)
        const negligible = rec && rec.recovered === null;
        const zoneN = (d.scope && d.scope.zone || []).length;
        const noImpact = negligible || (!queue && zoneN <= 1 && !(evl.delta_delay_s > 5));
        const JN = (i) => i.name ? t(`${i.name} 교차로`, `${i.name} junction`) : t(`교차로 ${i.id}`, `Junction ${i.id}`);
        const IN = (d.intersections || []).map(i => ({ ...i, label: JN(i) }));
        const graded = IN.filter(i => i.signalised && i.a.los && i.b.los);
        const changed = graded.filter(i => i.a.los !== i.b.los);
        const worst = changed[0] || graded.slice().sort((x, y) => (y.b.delay - y.a.delay) - (x.b.delay - x.a.delay))[0] || null;
        const others = graded.filter(i => i !== worst);
        // 지표 이름의 단위 괄호는 판에 따라 (s) 또는 [s] 이다: [s] 로 맞춘다
        const kp = Object.fromEntries((d.kpis || []).map(k => [String(k.label).replace(/ \(([^)]*)\)$/, ' [$1]'), k]));
        const STATUS = { pass: t('통과', 'Passed'), warn: t('확인 필요', 'Check'), fail: t('실패', 'Failed') };
        const VERDICT = { ok: ['pass', t('결론 가능', 'Ready to report')], caution: ['warn', t('주의해서 보고', 'Report with care')],
            hold: ['fail', t('결론 보류', 'Do not conclude yet')] };
        const CHECK = { scope: t('영향권', 'Impact area'), time: t('시간대', 'Time pattern'), metrics: t('지표 세트', 'Metric set'),
            statistics: t('통계', 'Statistics'), sanity: t('이상 점검', 'Sanity'), limits: t('해석과 한계', 'Limits'), los: t('서비스수준', 'Level of service') };
        const [vClass, vText] = VERDICT[d.verdict] || VERDICT.caution;
        const count = (s) => checks.filter(c => c.status === s).length;
        const ROLE = { event: K.zone, 'upstream queue': t('상류 구간', 'upstream'), detour: t('우회 증가 구간', 'detour'), other: t('그 밖의 변화', 'other change') };
        const clock = (bin) => { if (!an.start) return `${bin * (an.binMin || 5)}′`;
            const [h, m] = an.start.split(':').map(Number); const total = h * 60 + m + bin * (an.binMin || 5);
            return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`; };
        const recoveryText = () => {
            if (negligible) return t(`${K.ev}로 늘어난 지체가 거의 없음`, `${K.ev} added almost no delay`);
            if (!rec) return t('통제가 분석 끝까지 이어져 회복 시각은 재지 않음', 'the control lasts to the end of the analysis, so recovery is not measured');
            if (rec.recovered === false) return t('분석이 끝날 때까지 지체가 해소되지 않음', 'the delay had not cleared when the analysis ended');
            return rec.afterMin ? t(`통제가 끝나고 ${rec.afterMin}분 뒤(${tl.recovered}) 해소됨`, `it cleared ${rec.afterMin} min after the control ended (${tl.recovered})`)
                : t(`통제가 끝나면(${tl.recovered || ev.end}) 곧 해소됨`, `it cleared as soon as the control ended (${tl.recovered || ev.end})`);
        };

        // ------------------------------------------------------------ 조각
        let tableNo = 0, figNo = 0, secNo = 0, chNo = 0, subNo = 0;
        const tables = [], figures = [], toc = [];
        const chapter = (title, lead, flag) => {
            const num = ROMAN[chNo++]; subNo = 0; const id = 'ch' + chNo;
            toc.push({ level: 1, id, num, text: title });
            return `<header class="ch-head" id="${id}"><span class="ch-num">${num}.</span><h2 class="ch-title" data-chapter="${num}. ${esc(title)}">${esc(title)}</h2></header>`
                + (lead ? `<p class="ch-lead">${flag || ''}${lead}</p>` : '');
        };
        const h3 = (text) => { const id = 's' + (++secNo); subNo++; toc.push({ level: 2, id, text: `${subNo}. ${text}` }); return `<h3 id="${id}">${subNo}. ${esc(text)}</h3>`; };
        const sq = (items) => `<ul class="sq">${items.filter(Boolean).map(it => Array.isArray(it)
            ? `<li>${it[0]}${it[1].length ? `<ul class="ci">${it[1].map(x => `<li>${x}</li>`).join('')}</ul>` : ''}</li>` : `<li>${it}</li>`).join('')}</ul>`;
        const nb = (text) => `<p class="note">※ ${text}</p>`;
        const tcap = (text, unit = '') => { tableNo++; tables.push({ id: 't' + tableNo, text });
            return `<p class="tcap" id="t${tableNo}">${ko ? `〈표 ${tableNo}〉` : `Table ${tableNo}.`} ${esc(text)}${unit ? `<span class="unit">${esc(unit)}</span>` : ''}</p>`; };
        const fig = (body, caption, src = '') => { figNo++; figures.push({ id: 'f' + figNo, text: caption });
            return `<figure id="f${figNo}">${body}<figcaption>${ko ? `[그림 ${figNo}]` : `Figure ${figNo}.`} ${esc(caption)}${src ? `<span class="src">${esc(src)}</span>` : ''}</figcaption></figure>`; };
        const labelTable = (rows) => `<table class="label">${rows.filter(Boolean).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>`;
        const dataTable = (cols, header, rows, opts = {}) => `<table class="data${opts.first ? ' first' : ''}"><colgroup>${cols.map(w => `<col style="width:${w}%">`).join('')}</colgroup>
<thead><tr>${header.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r, ri) => `<tr${opts.row ? ` class="${opts.row(ri) || ''}"` : ''}>${r.map((v, ci) => `<td class="${(opts.align || [])[ci] || 'l'}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        const los = (g) => g ? `<span class="los los-${g}">${g}</span>` : '–';
        const tag = (status, text) => `<span class="tag ${status}">${esc(text || STATUS[status])}</span>`;
        const comment = (title, body) => `<div class="comment"><p class="comment-head"><b>${t('해설', 'Commentary')} · ${esc(title)}</b><span>${t('NextSIM Assistant 작성 · 담당자 검토 전', 'Written by NextSIM Assistant · not yet reviewed')}</span></p>${body}</div>`;
        const kpis = (items, cls = '') => `<div class="kpis n${items.length} ${cls}">${items.map(it => `<div class="kpi${it.work ? ' work' : ''}"><p class="kpi-label">${esc(it.label)}</p>
<p class="kpi-value">${it.value}${it.unit ? `<span class="u">${esc(it.unit)}</span>` : ''}</p><p class="kpi-note">${it.note || ''}</p></div>`).join('')}</div>`;
        const arrow = (a, b) => `${a}<span class="arrow">→</span>${b}`;
        const s = (n, unitKo, unitEn) => ko ? `${n}${unitKo}` : `${n} ${unitEn}${n === 1 ? '' : 's'}`;

        // ------------------------------------------------------------ 지도 (SVG)
        const M = d.map || { links: [], nodes: {}, signals: [], buildings: [] };
        const pts = Object.fromEntries(M.links.map(l => [String(l.id), l.points]));
        const lanes = Object.fromEntries(M.links.map(l => [String(l.id), Math.max(1, l.lanes || 1)]));
        const nodes = M.nodes || {};
        const BLD = M.buildings || [];
        const evPts = pts[String(ev.linkId)] || [[0, 0], [1, 0]];
        const buildingPath = (P, box, filter = () => true) => BLD.filter(b => filter(b) && b.p.some(q => q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3]))
            .map(b => 'M' + b.p.map(P).join('L') + 'Z').join('');
        const credit = M.buildingSource === 'VWorld' ? t('건물 윤곽 © 국토교통부 VWorld', 'Building outlines © MOLIT VWorld')
            : M.buildingSource ? t(`건물 윤곽 © ${M.buildingSource}`, `Building outlines © ${M.buildingSource}`) : '';

        // 표지·뒷표지 그림: 남색 바탕에 건물 블록(높을수록 밝게), 실제 차로 폭의 도로, 신호교차로 불빛, 빛나는 공사 구간
        function coverArt({ w = 210, h = 297, s: sc_ = 0.2, at = [70, 95], dim = 1, id = 'a', glow = true }) {
            const [wx, wy] = mid(evPts);
            const ox = wx - at[0] / sc_, oy = wy + at[1] / sc_;
            const P = (q) => `${((q[0] - ox) * sc_).toFixed(2)} ${((oy - q[1]) * sc_).toFixed(2)}`;
            const box = [ox - 20, oy - h / sc_ - 20, ox + w / sc_ + 20, oy + 20];
            const tiers = [[0, 12, '#1A355E'], [12, 30, '#21416F'], [30, 1e9, '#2A4E82']];
            const blds = tiers.map(([a, b, c]) => `<path d="${buildingPath(P, box, (x) => x.h >= a && x.h < b)}" fill="${c}"/>`).join('');
            const line = (p, st) => `<polyline points="${p.map(P).join(' ')}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${st}/>`;
            const lw = (i) => Math.max(0.35, (lanes[i] || 1) * 3.3 * sc_);
            const deg = {};
            M.links.forEach(l => [l.from, l.to].forEach(n => { deg[n] = (deg[n] || 0) + 1; }));
            // 링크 끝은 교차로 가운데에 닿지 않는다: 링크가 3개 이상 모이는 노드까지 늘려 도로가 이어져 보이게 한다
            const ext = Object.fromEntries(M.links.map(l => { const p = l.points;
                const a_ = deg[l.from] >= 3 && nodes[l.from] ? [nodes[l.from]] : [], b_ = deg[l.to] >= 3 && nodes[l.to] ? [nodes[l.to]] : [];
                return [String(l.id), [...a_, ...p, ...b_]]; }));
            const ids = Object.keys(pts).filter(i => pts[i].some(q => q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3]));
            const casing = ids.map(i => line(ext[i], `stroke="#0C1D38" stroke-width="${(lw(i) + 0.7).toFixed(2)}"`)).join('');
            const roads = ids.slice().sort((a_, b_) => lanes[a_] - lanes[b_]).map(i => line(ext[i], `stroke="${lanes[i] >= 4 ? '#B9CCE8' : lanes[i] >= 2 ? '#7F9BC6' : '#5C79A6'}" stroke-width="${lw(i).toFixed(2)}" stroke-opacity="${lanes[i] >= 4 ? 0.95 : 0.85}"`)).join('');
            const sigs = (M.signals || []).filter(n => nodes[n]).map(n => { const [x, y] = P(nodes[n]).split(' ');
                return `<circle cx="${x}" cy="${y}" r="2.4" fill="#8FC1FF" fill-opacity="0.22"/><circle cx="${x}" cy="${y}" r="0.85" fill="#D6E8FF"/>`; }).join('');
            const impact = roles.filter(r => (r.role === 'upstream queue' || r.role === 'detour') && pts[r.id])
                .map(r => line(pts[r.id], `stroke="${r.role === 'detour' ? '#F4B37E' : '#F08A4B'}" stroke-width="${(lw(String(r.id)) + 0.4).toFixed(2)}" stroke-opacity="0.75"`)).join('');
            const [zx, zy] = P([wx, wy]).split(' ').map(Number);
            const ew = lw(String(ev.linkId));
            const work = (glow ? `<g filter="url(#glow-${id})">${line(evPts, `stroke="#FF7A2A" stroke-width="${(ew + 3).toFixed(2)}"`)}</g>` : '')
                + line(evPts, `stroke="#FF8A3D" stroke-width="${(ew + 0.8).toFixed(2)}"`)
                + [9, 16, 24].map((r, k) => `<circle cx="${zx}" cy="${zy}" r="${r}" fill="none" stroke="#FF8A3D" stroke-width="${0.35 - k * 0.08}" stroke-opacity="${0.8 - k * 0.22}"/>`).join('');
            return `<svg viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
<defs><filter id="glow-${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
<radialGradient id="vig-${id}" cx="${(at[0] / w).toFixed(2)}" cy="${(at[1] / h).toFixed(2)}" r="0.9"><stop offset="0.35" stop-color="#102542" stop-opacity="0"/><stop offset="1" stop-color="#102542" stop-opacity="0.85"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="#102542"/><g opacity="${dim}">${blds}${casing}${roads}${impact}${sigs}${work}</g>
<rect width="${w}" height="${h}" fill="url(#vig-${id})"/></svg>`;
        }
        let mapId = 0;
        function mapSvg({ focus, pad, w, h, draw, scaleM = 100 }) {
            const xs = focus.map(p => p[0]), ys = focus.map(p => p[1]);
            const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
            const k = Math.min(w / (x1 - x0), h / (y1 - y0));
            const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
            const X = (x) => (w / 2 + (x - cx) * k).toFixed(1), Y = (y) => (h / 2 - (y - cy) * k).toFixed(1);
            const line = (p, style) => `<polyline points="${p.map(q => `${X(q[0])},${Y(q[1])}`).join(' ')}" ${style}/>`;
            const vx0 = cx - w / 2 / k, vx1 = cx + w / 2 / k, vy0 = cy - h / 2 / k, vy1 = cy + h / 2 / k;
            const inView = (p) => p.some(q => q[0] >= vx0 - 50 && q[0] <= vx1 + 50 && q[1] >= vy0 - 50 && q[1] <= vy1 + 50);
            const blds = buildingPath((q) => `${X(q[0])} ${Y(q[1])}`, [vx0, vy0, vx1, vy1]);
            const roads = `<path d="${blds}" fill="#E8EBF0"/>` + Object.entries(pts).filter(([, p]) => inView(p))
                .map(([i, p]) => line(p, `fill="none" stroke="${C.base}" stroke-width="${(0.8 + 0.55 * lanes[i]).toFixed(1)}" stroke-linecap="round"`)).join('');
            // 축척 막대: 보이는 폭의 1/5 쯤의 둥근 값
            const target = (vx1 - vx0) / 5, bar_ = [20, 50, 100, 200, 500, 1000].reduce((a, b) => Math.abs(b - target) < Math.abs(a - target) ? b : a, scaleM);
            const bar = `<g transform="translate(14 ${h - 16})"><path d="M0 0h${(bar_ * k).toFixed(1)}" stroke="${C.ink}" stroke-width="1.6"/><path d="M0 -3v6M${(bar_ * k).toFixed(1)} -3v6" stroke="${C.ink}" stroke-width="1"/>
<text x="${(bar_ * k / 2).toFixed(1)}" y="-6" font-size="8.5" text-anchor="middle" fill="${C.ink}">${bar_} m</text></g>
<g transform="translate(${w - 18} 20)"><path d="M0 -11L5 4L0 1L-5 4Z" fill="${C.ink}"/><text y="16" font-size="8.5" font-weight="700" text-anchor="middle" fill="${C.ink}">N</text></g>`;
            const cid = 'clip' + (++mapId);
            return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${cid}"><rect width="${w}" height="${h}"/></clipPath></defs>
<rect width="${w}" height="${h}" fill="#FAFBFC"/><g clip-path="url(#${cid})">${roads}${draw({ X, Y, line })}</g>${bar}</svg>`;
        }
        const label = (x, y, text, opts = {}) => {
            const fs_ = opts.size || 9, wpx = [...String(text)].reduce((a, ch) => a + (/[ᄀ-퟿]/.test(ch) ? 1 : 0.6), 0) * fs_ + 8;
            const anchor = opts.anchor || 'start';
            const bx = anchor === 'end' ? x - wpx : anchor === 'middle' ? x - wpx / 2 : x;
            return `<rect x="${bx.toFixed(1)}" y="${(y - fs_ - 2).toFixed(1)}" width="${wpx.toFixed(1)}" height="${fs_ + 7}" rx="2" fill="#fff" fill-opacity="0.92"/>
<text x="${(bx + 4).toFixed(1)}" y="${(y + 1).toFixed(1)}" font-size="${fs_}" font-weight="${opts.weight || 600}" fill="${opts.color || C.ink}">${esc(text)}</text>`;
        };
        const nodeXY = (i) => i.xy || nodes[String(i.id)];
        const locationMap = (w, h) => mapSvg({
            focus: [...evPts, ...IN.map(nodeXY).filter(Boolean)], pad: IN.length ? 160 : 320, w, h,
            draw: ({ X, Y, line }) => {
                const e = line(evPts, `fill="none" stroke="${C.work}" stroke-width="7" stroke-linecap="round"`);
                const [mx, my] = mid(evPts);
                const ring = `<circle cx="${X(mx)}" cy="${Y(my)}" r="26" fill="none" stroke="${C.work}" stroke-width="1.2" stroke-dasharray="3 3"/>`;
                const sigs = IN.filter(nodeXY).map((i, k) => { const [x, y] = nodeXY(i); const px = +X(x), py = +Y(y);
                    const side = [[12, -10], [12, 16], [-12, 16], [-12, -10]][k % 4];
                    return `<circle cx="${px}" cy="${py}" r="5" fill="#fff" stroke="${C.navy}" stroke-width="2"/>${label(px + side[0], py + side[1], i.label, { anchor: side[0] < 0 ? 'end' : 'start', color: C.navy })}`; }).join('');
                return e + ring + sigs + label(+X(mx) - 34, +Y(my) - 30, K.zone, { anchor: 'end', color: '#B04A0C', weight: 700 });
            },
        });
        const roleColor = { event: C.work, 'upstream queue': C.work2, detour: C.navy2 };
        const mapRoles = roles.filter(r => roleColor[r.role] && pts[r.id]);
        const impactMap = (w, h) => mapSvg({
            focus: [...mapRoles.flatMap(r => pts[r.id]), ...IN.map(nodeXY).filter(Boolean)], pad: 45, w, h,
            draw: ({ X, Y, line }) => {
                const segs = mapRoles.slice().reverse().map(r => line(pts[r.id], `fill="none" stroke="${roleColor[r.role]}" stroke-width="${r.role === 'detour' ? 4.5 : 7}" stroke-linecap="round"`)).join('');
                const nums = mapRoles.map(r => { const [x, y] = mid(pts[r.id]); const c = roleColor[r.role];
                    return `<circle cx="${X(x)}" cy="${Y(y)}" r="7.5" fill="#fff" stroke="${c}" stroke-width="1.6"/><text x="${X(x)}" y="${(+Y(y) + 3.2).toFixed(1)}" font-size="8.5" font-weight="700" text-anchor="middle" fill="${C.ink}">${r.rank}</text>`; }).join('');
                const sigs = IN.filter(nodeXY).map(i => { const [x, y] = nodeXY(i); const px = +X(x), py = +Y(y);
                    const ch = i.a.los && i.b.los && i.a.los !== i.b.los;
                    const text = i.signalised && i.a.los ? `${i.name || i.id} ${i.a.los}→${i.b.los}` : `${i.name || i.id}`;
                    return `<rect x="${px - 5}" y="${py - 5}" width="10" height="10" rx="2" fill="${i.signalised ? C.navy : '#8A93A2'}"/>${label(px + 9, py - 6, text, { color: ch ? C.fail : C.navy, size: 8.5 })}`; }).join('');
                return segs + sigs + nums;
            },
        });

        // 시간대 그래프: 칸마다 차량당 지체. 통제 시간은 주황 띠
        function seriesSvg() {
            const series = imp.zoneDelaySeries || { base: [], event: [] };
            const n = Math.max(series.base.length, series.event.length);
            const w = 560, h = 185, L = 44, Rr = 16, T = 22, B = 30;
            const vals = [...series.base, ...series.event].filter(v => v !== null && v !== undefined);
            const ymax = niceMax(Math.max(0, ...vals), 20);
            const step = (w - L - Rr) / Math.max(1, n);
            const X = (i) => L + step * (i + 0.5), Y = (v) => T + (h - T - B) * (1 - v / ymax);
            const binS = (an.binMin || 5) * 60;
            const b0 = ev.beginS / binS, b1 = (ev.endS == null ? n * binS : ev.endS) / binS;
            const t0 = L + step * b0, t1 = L + step * Math.min(n, b1);
            const gridStep = ymax / 4;
            const grid = [0, 1, 2, 3, 4].map(k => { const v = gridStep * k; return `<path d="M${L} ${Y(v)}H${w - Rr}" stroke="#E5E8ED"/><text x="${L - 6}" y="${Y(v) + 3}" font-size="8.5" text-anchor="end" fill="${C.sub}">${fmt(v, 0)}</text>`; }).join('');
            const every = Math.ceil((n + 1) / 13);
            const ticks = Array.from({ length: n + 1 }, (_, i) => i % every ? '' : `<text x="${L + step * i}" y="${h - B + 14}" font-size="8.5" text-anchor="middle" fill="${C.sub}">${clock(i)}</text>`).join('');
            const pl = (arr, c, wd, dash = '') => {
                const segs = []; let cur = [];
                arr.forEach((v, i) => { if (v === null || v === undefined) { if (cur.length) segs.push(cur); cur = []; } else cur.push(`${X(i).toFixed(1)},${Y(v).toFixed(1)}`); });
                if (cur.length) segs.push(cur);
                return segs.map(sg => `<polyline points="${sg.join(' ')}" fill="none" stroke="${c}" stroke-width="${wd}" ${dash}/>`).join('')
                    + (n <= 24 ? arr.map((v, i) => v === null || v === undefined ? '' : `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" fill="${c}"/>`).join('') : '');
            };
            const peakI = series.event.reduce((best, v, i) => (v ?? -1) > (series.event[best] ?? -1) ? i : best, 0);
            const labels = series.event.map((v, i) => v === null || v === undefined || (n > 12 && i !== peakI) ? ''
                : `<text x="${X(i).toFixed(1)}" y="${(Y(v) - 7).toFixed(1)}" font-size="8.5" font-weight="700" text-anchor="middle" fill="${C.navy}">${fmt(v)}</text>`).join('');
            const band = ev.kind === 'speed_limit' ? t('속도 제한', 'Speed limit') : ev.kind === 'incident' ? t('사고', 'Incident') : t('차로 통제', 'Lane closure');
            return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
<rect x="${t0}" y="${T - 12}" width="${Math.max(2, t1 - t0)}" height="${h - T - B + 12}" fill="#FDEFE4"/><text x="${(t0 + t1) / 2}" y="${T - 2}" font-size="8.5" font-weight="700" text-anchor="middle" fill="#B04A0C">${band} ${ev.start}~${ev.end}</text>
${grid}${ticks}<text x="10" y="${T + (h - T - B) / 2}" font-size="8.5" fill="${C.sub}" transform="rotate(-90 10 ${T + (h - T - B) / 2})" text-anchor="middle">${t('차량당 지체 (초)', 'Delay per vehicle (s)')}</text>
${pl(series.base, '#9AA3B1', 1.6, 'stroke-dasharray="4 3"')}${pl(series.event, C.navy, 2.2)}${labels}</svg>`;
        }
        // 교차로 서비스수준: 등급 구간을 바탕에 깔고 전(○) → 중(●)을 잇는다
        function losSvg(rows) {
            const w = 560, rowH = 34, T = 26, L = 130, Rr = 64;
            const h = T + rowH * rows.length + 8;
            const xmax = niceMax(Math.max(...rows.flatMap(i => [i.a.delay || 0, i.b.delay || 0])) * 1.1, 60);
            const X = (v) => L + (w - L - Rr) * Math.min(v, xmax) / xmax;
            const tint = { A: '#EEF5F0', B: '#F1F6EC', C: '#F5F6E6', D: '#FBF4DF', E: '#FCEEE2', F: '#F9E6E1', FF: '#F5DEDE', FFF: '#F0DADD' };
            const bg = LOS_EDGES.filter(([, a]) => a < xmax).map(([g, a, b]) => { const bb = Math.min(b, xmax);
                return `<rect x="${X(a)}" y="${T - 4}" width="${X(bb) - X(a)}" height="${h - T}" fill="${tint[g]}"/><text x="${(X(a) + X(bb)) / 2}" y="${T - 9}" font-size="8.5" font-weight="700" text-anchor="middle" fill="${C.sub}">${g}</text>`
                    + (a ? `<text x="${X(a)}" y="${h + 6}" font-size="7.5" text-anchor="middle" fill="${C.sub}">${a}</text>` : ''); }).join('');
            const body = rows.map((i, k) => { const y = T + rowH * k + rowH / 2; const ch = i.a.los && i.b.los && i.a.los !== i.b.los; const c = ch ? C.fail : C.navy;
                return `<text x="${L - 10}" y="${y + 3}" font-size="9" font-weight="600" text-anchor="end" fill="${C.ink}">${esc(i.label)}</text>
<path d="M${X(i.a.delay)} ${y}H${X(i.b.delay)}" stroke="${c}" stroke-width="1.6"/>
<circle cx="${X(i.a.delay)}" cy="${y}" r="4" fill="#fff" stroke="#8A93A2" stroke-width="1.6"/><circle cx="${X(i.b.delay)}" cy="${y}" r="4.5" fill="${c}"/>
<text x="${Math.max(X(i.a.delay), X(i.b.delay)) + 8}" y="${y + 3}" font-size="8.5" font-weight="700" fill="${c}">${fmt(i.b.delay)}${t('초', ' s')} ${i.b.los || ''}</text>
<text x="${Math.min(X(i.a.delay), X(i.b.delay)) - 8}" y="${y + 3}" font-size="8" text-anchor="end" fill="${C.sub}">${fmt(i.a.delay)}</text>`; }).join('');
            return `<svg viewBox="0 0 ${w} ${h + 10}" xmlns="http://www.w3.org/2000/svg">${bg}${body}<text x="${w - 4}" y="${h + 6}" font-size="7.5" text-anchor="end" fill="${C.sub}">${t('접근로 평균 지체 (초/대)', 'Approach delay (s/veh)')}</text></svg>`;
        }

        // ------------------------------------------------------------ 문장 틀
        const worstText = worst && worst.a.los !== worst.b.los
            ? t(`${esc(worst.label)}의 서비스수준이 ${worst.a.los}에서 ${worst.b.los}로 낮아짐`, `${esc(worst.label)} dropped from level of service ${worst.a.los} to ${worst.b.los}`)
            : graded.length ? t(`주변 신호교차로 ${graded.length}곳의 서비스수준은 바뀌지 않음`, `the level of service of the ${graded.length} signalised junction${graded.length > 1 ? 's' : ''} nearby did not change`) : '';
        const zoneText = queue > 0 ? t(`${K.zone}과 상류 ${fmt(queue, 0)} m`, `the ${K.zone} and ${fmt(queue, 0)} m upstream`) : t(K.zone, `the ${K.zone}`);
        const verdictText = hold
            ? t('분석 신뢰도 점검에서 실패한 항목이 있어 결론을 보류함. 이 보고서의 영향 수치는 참고용임.',
                'An analysis check failed, so no conclusion is drawn yet. The impact figures in this report are for reference only.')
            : noImpact ? t(`${K.ev}로 인한 뚜렷한 교통 영향이 나타나지 않음.`, `No clear traffic impact of ${K.ev} was found.`)
                : t(`${K.ev}의 교통 영향은 ${zoneText}에 나타나고 ${recoveryText()}.`, `The impact of ${K.ev} shows on ${zoneText}, and ${recoveryText()}.`);
        const delayStr = evl.delay_a_s != null ? arrow(fmt(evl.delay_a_s), fmt(evl.delay_b_s)) : '–';
        const speedNote = seg1.a && seg1.b ? t(`통행속도 ${fmt(seg1.a.speed)}→${fmt(seg1.b.speed)} km/h`, `speed ${fmt(seg1.a.speed)}→${fmt(seg1.b.speed)} km/h`) : '';
        const kpiZone = { work: true, label: t(`${K.zone} 차량당 지체`, `Delay per vehicle, ${K.zone}`), value: delayStr, unit: t('초', 's'),
            note: `${signed(evl.delta_delay_s)}${t('초', ' s')}${speedNote ? ', ' + speedNote : ''}` };
        const kpiQueue = { work: true, label: t('상류 대기행렬', 'Queue upstream'), value: queue ? fmt(queue, 0) : '0', unit: 'm',
            note: queue ? (ups.length > 1 ? t(`상류 ${ups.length}개 구간까지`, `over ${ups.length} upstream links`) : t('바로 앞 구간까지', 'into the link upstream')) : t('상류로 번지지 않음', 'did not spread upstream') };
        const kpiJunction = worst
            ? { label: t('교차로 서비스수준', 'Junction level of service'), value: arrow(worst.a.los, worst.b.los), note: `${esc(worst.label)}, ${t('지체', 'delay')} ${fmt(worst.a.delay)}→${fmt(worst.b.delay)}${t('초', ' s')}` }
            : IN.length ? { label: t('교차로 지체', 'Junction delay'), value: arrow(fmt(IN[0].a.delay), fmt(IN[0].b.delay)), unit: t('초', 's'), note: `${esc(IN[0].label)} (${t('비신호', 'unsignalised')})` }
                : { label: t('회복', 'Recovery'), value: tl.recovered || '–', note: recoveryText() };
        const kpiDetour = det.length ? { label: t('우회 교통 증가', 'Detour traffic'), value: String(det.length), unit: t('개 구간', det.length > 1 ? 'links' : 'link'), note: t(`구간마다 시간당 +${dMin}~${dMax}대`, `+${dMin} to +${dMax} veh/h per link`) }
            : { label: t('우회 교통 증가', 'Detour traffic'), value: t('없음', 'None'), note: t('교통량이 크게 늘어난 구간 없음', 'no link carried clearly more traffic') };
        const keyResults = hold ? [
            t('분석 신뢰도 점검의 실패 항목을 먼저 고친 뒤 다시 분석해야 함 (Ⅴ장)', 'Fix the failed checks first and run the analysis again (chapter Ⅴ)'),
            ...checks.filter(c => c.status === 'fail').map(c => `${esc(CHECK[c.item])}: ${esc(c.finding)}`),
        ] : noImpact ? [
            t(`${K.zone}의 차량당 지체 변화는 ${signed(evl.delta_delay_s)}초로 작음`, `Delay per vehicle on the ${K.zone} changed by only ${signed(evl.delta_delay_s)} s`),
            t('대기행렬, 우회 교통, 교차로 서비스수준에 뚜렷한 변화가 없음', 'No clear change in queues, detours or junction level of service'),
        ] : [
            t(`${K.zone} 차량당 지체가 ${fmt(evl.delay_a_s)}초에서 ${fmt(evl.delay_b_s)}초로 늘었고${queue ? `, 대기행렬이 상류로 ${fmt(queue, 0)} m 이어짐` : ', 대기행렬은 상류로 번지지 않음'}`,
                `Delay per vehicle on the ${K.zone} rose from ${fmt(evl.delay_a_s)} s to ${fmt(evl.delay_b_s)} s${queue ? `; the queue reached ${fmt(queue, 0)} m upstream` : '; the queue did not spread upstream'}`),
            worstText ? (worst && worst.a.los !== worst.b.los && others.length ? `${worstText} ${t(`(나머지 ${others.length}곳은 등급 유지)`, `(the other ${others.length} kept their grade)`)}` : worstText) : '',
            tl.delayPeak ? t(`지체는 ${tl.delayStart}부터 늘어 ${tl.delayPeak}에 가장 컸고, ${recoveryText()}`, `Delay rose from ${tl.delayStart}, peaked at ${tl.delayPeak}, and ${recoveryText()}`) : '',
            det.length ? t(`우회 교통이 ${det.length}개 구간에서 시간당 ${dMin}~${dMax}대 늘어남`, `Detour traffic grew on ${det.length} link${det.length > 1 ? 's' : ''} by ${dMin}–${dMax} veh/h`) : '',
        ];

        // ------------------------------------------------------------ 요약
        const summary = () => { toc.push({ level: 1, id: 'summary', num: '', text: t('검토 결과 요약', 'Summary') }); return `
<section class="summary" id="summary"><h2 class="page-title" data-chapter="${t('검토 결과 요약', 'Summary')}">${t('검토 결과 요약', 'Summary')}</h2>
<div class="verdict ${vClass}"><div><p class="verdict-label">${t('검토 판정', 'Verdict')}</p><p class="verdict-value">${vText}</p></div>
<p class="verdict-text">${verdictText}
<small>${t(`판정 근거: 분석 신뢰도 점검 7개 항목 가운데 통과 ${count('pass')}개, 확인 필요 ${count('warn')}개, 실패 ${count('fail')}개 (Ⅴ장).`,
        `Basis: of the 7 analysis checks, ${count('pass')} passed, ${count('warn')} need a check and ${count('fail')} failed (chapter Ⅴ).`)}
${d.verdict === 'caution' ? t(' 확인 필요 항목은 보고할 때 함께 밝혀야 함.', ' Items marked Check must be stated with the result.') : ''}</small></p></div>
${labelTable([
        [t('검토 대상', 'Subject'), t(`${esc(TITLE)} (편도 ${seg1.lanes}차로, 연장 ${fmt(seg1.length)} m)`, `${esc(TITLE)} (${seg1.lanes} lanes, ${fmt(seg1.length)} m)`)],
        [t('통제 내용', 'Control'), `${esc(control)}, ${esc(window_)}`],
        [t('분석 방법', 'Method'), t(`교통 시뮬레이션(NextSIM), ${K.a}·${K.b} 각 ${SEEDS}회 반복 실행 짝 비교`, `Traffic simulation (NextSIM), ${SEEDS} paired runs each without and with ${K.ev}`)],
    ])}
<p class="tcap">${t('핵심 수치', 'Key figures')}</p>
${kpis([kpiZone, kpiQueue, kpiJunction, kpiDetour])}
<p class="tcap">${t('주요 결과', 'Main findings')}</p>
${sq(keyResults)}
${note.summary.length ? comment(t('검토 의견', 'Review opinion'), sq(note.summary.map(esc))) : ''}
<p class="tcap">${t('분석 신뢰도 점검', 'Analysis checks')} <span class="unit">${t('자세한 내용은 Ⅴ장', 'details in chapter Ⅴ')}</span></p>
<div class="checks">${checks.map(c => `<div class="check"><span class="dot ${c.status}"></span><b>${esc(CHECK[c.item])}</b>${STATUS[c.status]}</div>`).join('')}</div>
</section>`; };

        // ------------------------------------------------------------ 본문
        const KPI_ROWS = [['Trips completed', t('완료 통행', 'Trips completed'), t('대', 'veh'), 0], ['Still in network at end', t('분석 종료 시 남은 차량', 'Still on the road at the end'), t('대', 'veh'), 0],
            ['Mean travel time [s]', t('평균 통행시간', 'Mean travel time'), t('초', 's'), 1], ['Mean delay [s]', t('평균 지체', 'Mean delay'), t('초', 's'), 1],
            ['Mean speed [km/h]', t('평균 통행속도', 'Mean speed'), 'km/h', 1], ['VHT [veh·h]', t('총 통행시간', 'Vehicle hours'), t('대·시', 'veh·h'), 1],
            ['Total delay [veh·h]', t('총 지체', 'Total delay'), t('대·시', 'veh·h'), 1], ['Transit boardings', t('버스 승차', 'Bus boardings'), t('명', 'pax'), 0]];
        const sig = (k) => k && k.ci95 !== null && Math.abs(k.delta) > k.ci95;
        const borderline = KPI_ROWS.map(([key, name]) => [kp[key], name]).filter(([k]) => k && k.ci95 && Math.abs(Math.abs(k.delta) - k.ci95) <= 0.1 * k.ci95);
        const demandText = sc.sampleDemand ? t('도로 용량으로 만든 예시 수요', 'a sample demand made from road capacity')
            : sc.demandScale && sc.demandScale !== 1 ? t(`저장된 기종점 통행량의 ${Math.round(sc.demandScale * 100)}%`, `${Math.round(sc.demandScale * 100)}% of the saved OD demand`)
                : t('저장된 기종점 통행량', 'the saved OD demand');
        const meso = d.model || {};
        const tool = meso.mesoLinks
            ? [t(`${K.zone}과 앞뒤 구간은 차량 한 대씩 계산하는 미시 분석, 그 밖의 ${meso.mesoLinks}개 링크는 도로 구간 단위로 계산하는 중시 분석을 함께 씀`,
                `The ${K.zone} and the links around it run as micro simulation (each vehicle); the other ${meso.mesoLinks} links run as meso simulation (per road section)`),
                [t('차로 통제는 미시 분석 구간에서 차로 단위로 반영됨', 'Lane closures act lane by lane in the micro part')]]
            : t('모든 구간을 차량 한 대씩 계산하는 미시 분석으로 계산함', 'Every link runs as micro simulation (each vehicle)');
        const statWarn = checks.find(c => c.item === 'statistics' && c.status !== 'pass');
        const limits = [
            sc.sampleDemand || (sc.demandScale && sc.demandScale !== 1) ? t(`교통 수요가 현장 조사값이 아닌 ${demandText}이므로 절대값보다 ${K.a}·${K.b} 차이로 읽어야 함`, `The demand is ${demandText}, not counted traffic: read the differences, not the absolute values`)
                : t('교통 수요는 저장된 기종점 통행량이며 현장 조사로 맞춘 값인지는 이 보고서에서 확인하지 않음', 'The demand is the saved OD matrix; whether it matches counts is not checked here'),
            meso.zoneMeso ? t(`영향권 링크 ${meso.zoneMeso}개가 중시 분석이라 차로 단위 효과는 반영되지 않음`, `${meso.zoneMeso} links of the impact area run as meso, so lane-level effects are not modelled there`) : '',
            t(`${K.ev === '공사' ? '공사장' : ''} 안전(사고 위험), 보행자, 소음 등은 이 분석에 포함하지 않음`.trim(), 'Safety (crash risk), pedestrians and noise are not part of this analysis'),
        ];
        const more = [
            statWarn ? t('반복 실행 횟수를 늘려 네트워크 전체 지표의 차이를 확인함', 'Run more seeds to tell the network-wide differences apart') : '',
            sc.sampleDemand || (sc.demandScale && sc.demandScale !== 1) ? t('현장 교통량 조사값이 있으면 수요를 맞춘 뒤 다시 분석함', 'If traffic counts exist, match the demand to them and run again') : '',
            rec && rec.recovered === false ? t('분석 시간을 늘려 지체가 해소되는 시각을 확인함', 'Lengthen the analysis to see when the delay clears') : '',
            t('실제 일정(통제 시간·차로)이 정해지면 그 조건으로 다시 분석함', 'Once the real schedule (time, lanes) is fixed, run the analysis again with it'),
        ];
        const losRows = IN.filter(i => i.a.delay != null && i.b.delay != null);
        const ivWindow = t(`통제 시간대(${ev.start}~${ev.end}) 기준`, `during the control (${ev.start}–${ev.end})`);
        const flag = hold ? tag('fail', t('참고용', 'For reference only')) : '';
        const boardings = kp['Transit boardings'];

        const body = () => `<section class="body-start">
${chapter(t(`${K.ev === '공사' ? '공사' : '검토'} 개요`, 'Overview'), null)}
${h3(t('검토 목적', 'Purpose'))}
${sq([t(`${ev.kind === 'lane_closure' ? '도로 공사로 차로를 통제할 때' : ev.kind === 'incident' ? '돌발 상황으로 차로가 막힐 때' : '구간의 제한속도를 낮출 때'} ${K.zone}과 주변 교차로의 교통 소통 변화를 미리 예측함`,
        `Predict how traffic on the ${K.zone} and the junctions around it changes ${ev.kind === 'lane_closure' ? 'when lanes are closed for road works' : ev.kind === 'incident' ? 'when an incident blocks lanes' : 'when the speed limit is lowered'}`),
    t('우회 교통과 대중교통에 미치는 영향을 확인하고, 교통처리 대책 수립의 기초 자료로 씀', 'Check the effect on detours and public transport, as a basis for traffic management measures')])}
${h3(t('검토 대상', 'Subject'))}
${tcap(t('검토 대상', 'Subject'))}
${labelTable([
        [t('위치', 'Location'), t(`${d.place && d.place.stop ? esc(d.place.stop) + ' 정류장 부근, ' : ''}링크 ${ev.linkId} (편도 ${seg1.lanes}차로, 연장 ${fmt(seg1.length)} m)`,
            `${d.place && d.place.stop ? 'Near the ' + esc(d.place.stop) + ' stop, ' : ''}link ${ev.linkId} (${seg1.lanes} lanes, ${fmt(seg1.length)} m)`)],
        [t('통제 내용', 'Control'), esc(control)],
        [t('통제 시간', 'Time'), esc(window_)],
        (d.transit.stops || []).length ? [t('버스 정류장', 'Bus stops'), t(`${K.zone} 안: ${d.transit.stops.map(esc).join(', ')}`, `On the ${K.zone}: ${d.transit.stops.map(esc).join(', ')}`)] : null,
        (d.transit.lines || []).length ? [t('통과 버스', 'Bus lines'), `${s(d.transit.lines.length, '개 노선', 'line')} <span class="chips">${d.transit.lines.map(b => `<span>${esc(b)}</span>`).join('')}</span>`] : null,
    ])}
${h3(t('검토 범위', 'Scope'))}
${sq([t(`<b>공간</b> ${K.zone}과 주변 교차로 ${IN.length}곳, 우회 교통이 늘어나는 구간`, `<b>Space</b> the ${K.zone}, ${IN.length} junction${IN.length === 1 ? '' : 's'} nearby and links where detour traffic grows`),
        t(`<b>시간</b> ${an.start}~${an.end} (${an.minutes}분${sc.warmupMin ? `, 분석 전 준비 시간 ${sc.warmupMin}분 별도` : ''})`, `<b>Time</b> ${an.start}–${an.end} (${an.minutes} min${sc.warmupMin ? `, plus ${sc.warmupMin} min warm-up` : ''})`),
        t('<b>내용</b> 통행속도·지체·대기행렬, 교차로 서비스수준, 우회 교통, 대중교통', '<b>Content</b> speed, delay, queues, junction level of service, detours, public transport')])}
${fig(locationMap(560, 230), t(`${K.zone}과 주변 교차로 위치`, `The ${K.zone} and the junctions nearby`), credit)}
${h3(t('검토 절차', 'Procedure'))}
<div class="steps">${[[t('현황 분석', 'Baseline'), t('도로·교통량·교차로', 'roads, volumes, junctions')], [t('시나리오 구성', 'Scenarios'), `${K.a}·${K.b}`],
        [t('시뮬레이션', 'Simulation'), t(`각 ${SEEDS}회 반복 실행`, `${SEEDS} runs each`)], [t('영향 분석', 'Impact'), t('지체·서비스수준·우회', 'delay, LOS, detours')],
        [t('신뢰도 점검', 'Checks'), t('7개 항목', '7 items')]].map(([a, b]) => `<div class="step"><b>${a}</b><span>${b}</span></div>`).join('')}</div>

${chapter(t('교통 현황', 'Baseline traffic'), t(`${K.ev === '공사' ? '공사를 하지 않을 때' : '통제가 없을 때'}(기준안)의 시뮬레이션 결과로 대상 구간과 주변 교차로의 현황을 정리함.`, 'The situation on the link and the junctions nearby, from the simulation without the control (baseline).'))}
${h3(t('도로 및 교통 현황', 'Roads and traffic'))}
${tcap(t('대상 구간 도로와 교통 현황 (기준안)', 'Link and traffic (baseline)'))}
${dataTable([16, 11, 12, 13, 16, 16, 16], [t('구분', 'Section'), t('차로 수', 'Lanes'), t('연장', 'Length'), t('제한속도', 'Limit'), t('시간당 교통량', 'Volume'), t('평균 통행속도', 'Speed'), t('차량당 지체', 'Delay')],
        [seg1, seg2].filter(r => r && r.a).map(r => [r === seg1 ? esc(K.zone) : t('상류 구간', 'Upstream'), `${r.lanes}`, `${fmt(r.length)} m`, r.limit ? `${r.limit} km/h` : '–',
            `${r.a.vph} ${t('대/시', 'veh/h')}`, `${fmt(r.a.speed)} km/h`, `${fmt(r.a.delay)} ${t('초', 's')}`]),
        { align: ['l', 'c', 'r', 'r', 'r', 'r', 'r'], first: true, row: (i) => i === 0 ? 'work' : '' })}
${nb(t(`교통량 등은 현장 조사값이 아닌 시뮬레이션 기준안의 값임 (${SEEDS}회 반복 실행 평균, ${an.minutes}분 교통량을 시간당으로 환산).`, `Volumes are simulated baseline values, not counts (mean of ${SEEDS} runs, ${an.minutes}-minute volumes scaled to an hour).`))}
${IN.length ? `${h3(t('교차로 현황', 'Junctions'))}
${tcap(t(`주변 교차로 현황 (기준안, ${ivWindow})`, `Junctions nearby (baseline, ${ivWindow})`))}
${dataTable([34, 14, 18, 18, 16], [t('교차로', 'Junction'), t('접근로', 'Approaches'), t('시간당 교통량', 'Volume'), t('평균 지체', 'Delay'), t('서비스수준', 'LOS')],
        IN.map(i => [esc(i.label), `${i.approaches}`, `${fmt(i.a.vph, 0)} ${t('대/시', 'veh/h')}`, `${fmt(i.a.delay)} ${t('초/대', 's/veh')}`, i.signalised ? los(i.a.los) : t('비신호', 'unsignalised')]),
        { align: ['l', 'c', 'r', 'r', 'c'], first: true })}
${nb(t('교차로 이름은 가장 가까운 버스 정류장 이름을 따름. 판정 기준은 Ⅲ장. 비신호교차로는 등급을 매기지 않음.', 'Junctions are named after the nearest bus stop. Criteria in chapter Ⅲ. Unsignalised junctions are not graded.'))}` : ''}
${(d.transit.lines || []).length || (d.transit.stops || []).length ? `${h3(t('대중교통 현황', 'Public transport'))}
${labelTable([(d.transit.stops || []).length ? [t('정류장', 'Stops'), d.transit.stops.map(esc).join(', ')] : null,
        [t('통과 노선', 'Lines'), (d.transit.lines || []).length ? s(d.transit.lines.length, '개 노선', 'line') : t('없음', 'None')],
        boardings ? [t('버스 승차', 'Boardings'), t(`분석 시간 동안 ${fmt(boardings.a, 0)}명 (네트워크 전체)`, `${fmt(boardings.a, 0)} during the analysis (whole network)`)] : null])}` : ''}

${chapter(t('분석 방법', 'Method'), t(`교통 시뮬레이션으로 ${K.a}와 ${K.b}을 같은 조건에서 각각 ${SEEDS}회 실행하고, 같은 난수 번호끼리 짝지어 비교함.`,
        `${SEEDS} simulation runs each without and with ${K.ev} under the same conditions, compared pair by pair (same random seed).`))}
${h3(t('분석 도구', 'Tool'))}
${sq([t('NextSIM 교통 시뮬레이터 (KAIST AIxMobility Lab)', 'NextSIM traffic simulator (KAIST AIxMobility Lab)'), tool])}
${h3(t('분석 시나리오', 'Scenarios'))}
${tcap(t('분석 시나리오', 'Scenarios'))}
${dataTable([20, 40, 40], [t('구분', 'Item'), `${t('기준안', 'Baseline')} (${K.a})`, `${t('검토안', 'Option')} (${K.b})`], [
        [t('통제', 'Control'), t('없음', 'None'), `${esc(control)}, ${esc(window_)}`],
        [t('분석 시간', 'Analysis time'), `${an.start}~${an.end}`, t('같음', 'Same')],
        [t('교통 수요', 'Demand'), esc(demandText), t('같음', 'Same')],
        [t('반복 실행', 'Runs'), t(`${SEEDS}회 (난수 번호 ${d.seeds.join(', ')})`, `${SEEDS} (seeds ${d.seeds.join(', ')})`), t('같은 난수 번호로 각 1회', 'One per seed, same seeds')],
    ], { align: ['l', 'l', 'l'], first: true })}
${h3(t('평가 지표', 'Measures'))}
${tcap(t('평가 지표', 'Measures'))}
${dataTable([26, 74], [t('지표', 'Measure'), t('정의', 'Definition')], [
        [t('차량당 지체', 'Delay per vehicle'), t('자유 속도로 달렸을 때보다 더 걸린 시간의 차량 평균 (초)', 'Time lost against free-flow travel, averaged per vehicle (s)')],
        [t('평균 통행속도', 'Mean speed'), t('구간 길이 ÷ 평균 통행시간 (km/h)', 'Link length ÷ mean travel time (km/h)')],
        [t('대기행렬 길이', 'Queue reach'), t(`${K.zone}에서 상류로 지체가 크게 늘어난 구간이 이어진 거리 (m)`, `Distance upstream of the ${K.zone} over which delay rose clearly (m)`)],
        [t('교차로 서비스수준', 'Junction LOS'), t('신호교차로 접근로의 교통량 가중 평균 지체를 판정 기준에 적용한 등급', 'Grade of the volume-weighted approach delay of a signalised junction')],
        [t('우회 교통량', 'Detour traffic'), t('기준안보다 교통량이 크게 늘어난 구간의 증가량 (대/시)', 'Extra volume on links that carried clearly more traffic (veh/h)')],
        [t('회복 시각', 'Recovery'), t('늘어난 지체가 기준안 수준으로 돌아온 시각', 'When the extra delay was back to the baseline')],
    ], { align: ['l', 'l'], first: true })}
${h3(t('서비스수준 판정 기준', 'Level of service criteria'))}
${tcap(t('신호교차로 서비스수준 판정 기준', 'Signalised junction level of service'), t('단위: 초/대', 'unit: s/veh'))}
<table class="data first"><thead><tr><th>${t('등급', 'Grade')}</th>${LOS_EDGES.map(([g]) => `<th>${los(g)}</th>`).join('')}</tr></thead>
<tbody><tr><td class="c">${t('평균 제어지체', 'Control delay')}</td>${LOS_EDGES.map(([, a, b]) => `<td class="c">${b === Infinity ? t(`${a} 초과`, `> ${a}`) : a ? `${a}~${b}` : t(`${b} 이하`, `≤ ${b}`)}</td>`).join('')}</tr></tbody></table>
${nb(t('도로용량편람(국토교통부, 2013) 신호교차로 서비스수준 기준. 경계값은 \'이하\'로 읽음 (예: 30초는 B). 비신호교차로는 등급을 매기지 않고 지체만 보임.',
        'Korean Highway Capacity Manual (MOLIT, 2013), signalised junctions. Boundaries are inclusive (30 s is B). Unsignalised junctions show delay only.'))}
${h3(t('결과 판정', 'How results are judged'))}
${sq([t(`같은 난수 번호의 ${K.a}·${K.b} 결과를 짝지어 차이의 평균과 95% 신뢰구간을 구함`, 'Runs with the same seed are paired; the mean difference and its 95% confidence interval are computed'),
        t('95% 신뢰구간이 0을 포함하면 "뚜렷한 차이 없음"으로 판정함', 'If the 95% interval includes 0, the result is "no clear difference"'),
        t('결과를 쓰기 전에 분석 신뢰도 7개 항목을 점검함 (Ⅴ장)', 'Seven analysis checks are run before the results are written (chapter Ⅴ)')])}

</section><section class="ch-new">
${chapter(t('교통 영향 분석', 'Traffic impact'), hold ? t('분석 신뢰도 점검에서 실패한 항목이 있어 아래 결과는 참고용임. 결론은 Ⅴ장의 실패 항목을 고친 뒤 다시 분석해 냄.',
            'An analysis check failed, so the results below are for reference only. Draw conclusions after fixing the failed check (chapter Ⅴ) and running again.')
        : noImpact ? t(`${K.ev}로 인한 뚜렷한 교통 영향이 나타나지 않음.`, `No clear traffic impact of ${K.ev} was found.`)
            : `${verdictText.replace(/\.$/, '')}${worstText && worst && worst.a.los !== worst.b.los ? t(`. ${worstText}.`, `; ${worstText}.`) : '.'}`, flag)}
${h3(t('영향권', 'Impact area'))}
<div class="split">${fig(impactMap(400, 470) + `<p class="legend"><span><i style="background:${C.work}"></i>${esc(K.zone)}</span>${ups.length ? `<span><i style="background:${C.work2}"></i>${t('상류 대기 구간', 'Upstream queue')}</span>` : ''}${det.length ? `<span><i style="background:${C.navy2}"></i>${t('우회 교통 증가', 'Detour traffic')}</span>` : ''}${IN.length ? `<span><i class="dotl" style="background:${C.navy};border-radius:1px"></i>${t('교차로 (전→중 등급)', 'Junction (grade before→during)')}</span>` : ''}</p>`,
        t('영향권', 'Impact area'), t('번호는 부록 A의 구간 번호', 'numbers = sections in appendix A'))}
<div>${kpis([kpiZone, { work: true, label: t(`${K.zone} 통행속도`, `Speed, ${K.zone}`), value: seg1.a && seg1.b ? arrow(fmt(seg1.a.speed), fmt(seg1.b.speed)) : '–', unit: 'km/h', note: seg1.a && seg1.b ? `${signed(seg1.b.speed - seg1.a.speed)} km/h` : '' },
        { ...kpiQueue, work: false, note: seg2 && seg2.a && seg2.b ? t(`상류 구간 지체 ${fmt(seg2.a.delay)}→${fmt(seg2.b.delay)}초`, `upstream delay ${fmt(seg2.a.delay)}→${fmt(seg2.b.delay)} s`) : kpiQueue.note }, kpiDetour], 'col')}
${sq([zoneN > 1 ? t(`지체가 분명히 늘어난 구간은 ${K.zone}과 이어진 ${zoneN}개 링크임`, `Delay rose clearly on ${zoneN} links connected to the ${K.zone}`)
        : t(`시드별 짝 비교에서 지체가 분명히 늘어난 링크는 ${K.zone}뿐임`, `In the paired comparison only the ${K.zone} itself had clearly more delay`),
    (d.scope.elsewhere || []).length ? t(`떨어진 곳에서 달라진 링크 ${d.scope.elsewhere.length}개가 있으나 ${K.zone}과 이어지지 않음`, `${d.scope.elsewhere.length} link${d.scope.elsewhere.length > 1 ? 's' : ''} elsewhere changed, not connected to the ${K.zone}`)
        : t('떨어진 곳에서 달라진 링크는 없음', 'No link elsewhere changed clearly'),
    queue ? t(`대기행렬은 상류로 ${fmt(queue, 0)} m 이어짐`, `The queue reached ${fmt(queue, 0)} m upstream`) : ''])}</div></div>
${h3(t('시간대별 변화', 'Change over time'))}
${fig(seriesSvg() + `<p class="legend"><span><i style="background:${C.navy}"></i>${esc(K.b)}</span><span><i style="background:#9AA3B1"></i>${esc(K.a)}</span></p>`,
        t(`${K.zone}${ups.length ? '과 상류 구간' : ''}의 ${an.binMin || 5}분 단위 차량당 지체`, `Delay per vehicle on the ${K.zone}${ups.length ? ' and upstream' : ''}, per ${an.binMin || 5} minutes`))}
${sq(tl.delayPeak ? [t(`지체는 ${tl.delayStart}부터 늘어 ${tl.delayPeak}에 가장 컸음 (${K.a}보다 차량당 ${fmt(tl.peakExtraDelayS)}초 더 걸림)`, `Delay rose from ${tl.delayStart} and peaked at ${tl.delayPeak} (${fmt(tl.peakExtraDelayS)} s per vehicle more than without)`),
        t(`${recoveryText()}`, `${recoveryText().replace(/^./, c => c.toUpperCase())}`)]
        : [t(`${K.zone}에 늘어난 지체가 거의 없음`, `Almost no extra delay on the ${K.zone}`)])}
${losRows.length ? `${h3(t('교차로 서비스수준', 'Junction level of service'))}
${fig(losSvg(losRows), t(`교차로별 접근로 평균 지체와 서비스수준 (${K.a} ○ → ${K.b} ●, ${ivWindow})`, `Approach delay and level of service (${K.a} ○ → ${K.b} ●, ${ivWindow})`))}
${tcap(t('교차로 서비스수준 변화', 'Change in junction level of service'))}
${dataTable([30, 16, 11, 16, 11, 16], [t('교차로', 'Junction'), `${K.a} ${t('지체', 'delay')}`, t('등급', 'Grade'), `${K.b} ${t('지체', 'delay')}`, t('등급', 'Grade'), t('변화', 'Change')],
        losRows.map(i => [esc(i.label), `${fmt(i.a.delay)} ${t('초', 's')}`, i.signalised ? los(i.a.los) : '–', `${fmt(i.b.delay)} ${t('초', 's')}`, i.signalised ? los(i.b.los) : '–',
            !i.signalised ? t('비신호', 'unsignalised') : i.a.los === i.b.los ? t('유지', 'same') : `<span class="worse">${i.a.los} → ${i.b.los}</span>`]),
        { align: ['l', 'r', 'c', 'r', 'c', 'c'], first: true })}` : ''}
${det.length ? `${h3(t('우회 교통', 'Detour traffic'))}
${tcap(t('우회 교통이 늘어난 구간', 'Links with more traffic'), t('단위: 대/시', 'unit: veh/h'))}
${dataTable([12, 22, 16, 16, 34], [t('구간', 'Section'), t('차로 · 연장', 'Lanes · length'), K.a, K.b, t('증가', 'Increase')],
        det.map(r => [t(`구간 ${r.rank}`, `Section ${r.rank}`), `${r.lanes}${t('차로', ' lanes')} · ${fmt(r.length, 0)} m`, String(r.a.vph), String(r.b.vph),
            `<span class="inbar" style="width:${(Math.max(0, r.b.vph - r.a.vph) / (dMax || 1) * 26).toFixed(1)}mm"></span>+${r.b.vph - r.a.vph}`]),
        { align: ['l', 'l', 'r', 'r', 'l'], first: true })}
${sq([t(`우회 교통이 늘어난 구간은 ${det.length}곳이며 구간마다 시간당 ${dMin}~${dMax}대 늘었음`, `${det.length} link${det.length > 1 ? 's' : ''} carried ${dMin}–${dMax} veh/h more`),
        (() => { const dd = det.map(r => r.b.delay - r.a.delay); const mx = Math.max(...dd.map(Math.abs));
            return mx < 2 ? t('이 구간들의 차량당 지체 변화는 2초 안팎으로 작음', 'Their delay per vehicle changed by under 2 s')
                : t(`이 구간들의 차량당 지체 변화는 최대 ${fmt(mx)}초임`, `Their delay per vehicle changed by up to ${fmt(mx)} s`); })()])}` : ''}
${(d.transit.lines || []).length || boardings ? `${h3(t('대중교통', 'Public transport'))}
${sq([(d.transit.lines || []).length ? t(`${K.zone}을 지나는 버스는 ${d.transit.lines.length}개 노선임`, `${d.transit.lines.length} bus line${d.transit.lines.length > 1 ? 's' : ''} use the ${K.zone}`) : '',
        boardings ? t(`분석 시간 동안 전체 버스 승차는 ${K.a} ${fmt(boardings.a, 0)}명, ${K.b} ${fmt(boardings.b, 0)}명으로 ${sig(boardings) ? '<span class="worse">뚜렷한 차이가 있음</span>' : '뚜렷한 차이가 없음'}`,
            `Bus boardings over the analysis: ${fmt(boardings.a, 0)} without and ${fmt(boardings.b, 0)} with ${K.ev}, ${sig(boardings) ? '<span class="worse">a clear difference</span>' : 'no clear difference'}`) : ''])}` : ''}
${h3(t('네트워크 전체', 'Whole network'))}
${tcap(t(`네트워크 전체 지표 (${SEEDS}회 짝 비교)`, `Network-wide measures (${SEEDS} paired runs)`))}
${dataTable([30, 14, 14, 24, 18], [t('지표', 'Measure'), K.a, K.b, t('차이 (95% 구간)', 'Difference (95%)'), t('판정', 'Result')],
        KPI_ROWS.filter(([key]) => kp[key]).map(([key, n, u, dg]) => { const x = kp[key];
            return [`${n} (${u})`, fmt(x.a, dg), fmt(x.b, dg), `${signed(x.delta, dg)} (±${fmt(x.ci95, dg)})`, sig(x) ? `<span class="worse">${x.delta > 0 ? t('증가', 'up') : t('감소', 'down')}</span>` : t('뚜렷한 차이 없음', 'no clear difference')]; }),
        { align: ['l', 'r', 'r', 'r', 'c'], first: true })}
${borderline.length ? nb(t(`${borderline.map(([, n]) => n).join(', ')}의 차이는 95% 구간 경계에 걸친 값이므로 Ⅴ장의 통계 점검을 함께 봄.`, `The difference in ${borderline.map(([, n]) => n.toLowerCase()).join(', ')} sits on the edge of its 95% interval: read it with the statistics check in chapter Ⅴ.`)) : ''}
${note.results.length ? comment(t('결과 해석', 'Interpretation'), sq(note.results.map(esc))) : ''}

${chapter(t('분석 신뢰도', 'Analysis checks'), t('결과를 보고하기 전에 분석이 결론을 낼 만큼 갖춰졌는지 7개 항목으로 점검함. 점검은 분석 도구가 수행한 결과를 그대로 옮김.',
        'Before reporting, seven checks test whether the analysis can support a conclusion. They are copied as the analysis tool produced them.'))}
${h3(t('점검 결과', 'Results'))}
${tcap(t('분석 신뢰도 점검', 'Analysis checks'))}
${dataTable([16, 13, 71], [t('항목', 'Check'), t('결과', 'Result'), t('근거', 'Finding')],
        checks.map(c => [esc(CHECK[c.item]), tag(c.status), esc(c.finding)]), { align: ['l', 'c', 'l'], first: true })}
${nb(t('판정 규칙: 실패가 하나라도 있으면 "결론 보류", 확인 필요가 있으면 "주의해서 보고", 모두 통과하면 "결론 가능".', 'Rule: any Failed → "Do not conclude yet"; any Check → "Report with care"; all Passed → "Ready to report".'))}
<div class="verdict ${vClass}" style="margin-top:3mm"><div><p class="verdict-label">${t('검토 판정', 'Verdict')}</p><p class="verdict-value">${vText}</p></div>
<p class="verdict-text">${hold ? t('실패한 항목을 고치기 전에는 영향의 크기나 방향을 결론으로 쓰지 않음.', 'Neither the size nor the direction of the impact is concluded until the failed items are fixed.')
        : d.verdict === 'caution' ? t(`확인 필요 항목(${checks.filter(c => c.status === 'warn').map(c => CHECK[c.item]).join(', ')})은 결과를 읽을 때 함께 밝힘.`, `State the items marked Check (${checks.filter(c => c.status === 'warn').map(c => CHECK[c.item]).join(', ')}) together with the results.`)
            : t('모든 항목을 통과해 결과를 그대로 보고할 수 있음.', 'All checks passed: the results can be reported as they are.')}</p></div>
${h3(t('분석의 한계', 'Limits'))}
${sq(limits)}
${h3(t('추가 분석이 필요한 사항', 'Further analysis'))}
${sq(more)}

${chapter(hold ? t('결론을 내리기 전에 할 일', 'Before concluding') : t('교통처리 대책(안)', 'Traffic management measures (draft)'),
        hold ? t('결론을 보류한 이유를 해소하기 위한 작업임. 아래 내용은 Assistant의 해설이며 담당자가 정함.', 'Work needed before a conclusion can be drawn. The items below are Assistant commentary for the officer to decide.')
            : t('분석 결과를 바탕으로 검토할 교통처리 대책(안)임. 대책의 효과는 이 보고서에서 분석하지 않았으며, 시행 여부와 세부 내용은 담당 부서가 정함.',
                'Measures to consider, based on the results. Their effect was not analysed in this report; the responsible department decides on them.'))}
${note.measures.length ? comment(hold ? t('할 일', 'To do') : t('교통처리 대책(안)', 'Measures (draft)'), sq(note.measures.map(m => [`<b>${esc(m.title)}</b> ${esc(m.text)}`, []]))) : ''}
${!hold && ev.kind === 'lane_closure' ? sq([t('안전시설 설치계획(표지, 차단시설, 유도원 배치 등)은 「도로 공사장 교통관리지침」(국토교통부)에 따라 시공자가 별도로 작성하며 이 보고서의 범위가 아님',
        'The safety plan (signs, barriers, flaggers) follows the MOLIT work zone traffic management guideline, is written by the contractor and is outside this report')]) : ''}

${chapter(t('결론', 'Conclusion'), null)}
<div class="keep">${tcap(t('검토 결과', 'Results'))}
${dataTable([22, 78], [t('구분', 'Item'), t('결과', 'Result')], [
        [esc(K.zone), t(`차량당 지체 ${signed(evl.delta_delay_s)}초${speedNote ? ', ' + speedNote : ''}, 대기행렬 ${fmt(queue, 0)} m`, `Delay ${signed(evl.delta_delay_s)} s per vehicle${speedNote ? ', ' + speedNote : ''}, queue ${fmt(queue, 0)} m`)],
        IN.length ? [t('교차로', 'Junctions'), worstText ? worstText + (worst && worst.a.los !== worst.b.los && others.length ? t(`, 나머지 ${others.length}곳 유지`, `; the other ${others.length} unchanged`) : '') : t('신호교차로 없음 (지체만 보임)', 'No signalised junction (delay only)')] : null,
        [t('우회 교통', 'Detours'), det.length ? t(`${det.length}개 구간 시간당 ${dMin}~${dMax}대 증가`, `${det.length} link${det.length > 1 ? 's' : ''}, +${dMin} to +${dMax} veh/h`) : t('뚜렷한 증가 없음', 'No clear increase')],
        [t('시간적 영향', 'Over time'), recoveryText()],
        [t('네트워크 전체', 'Whole network'), KPI_ROWS.some(([key]) => sig(kp[key])) ? t(`뚜렷한 차이: ${KPI_ROWS.filter(([key]) => sig(kp[key])).map(([, n]) => n).join(', ')}`, `Clear difference: ${KPI_ROWS.filter(([key]) => sig(kp[key])).map(([, n]) => n.toLowerCase()).join(', ')}`) : t('주요 지표에서 뚜렷한 차이 없음', 'No clear difference in the main measures')],
        [t('분석 신뢰도', 'Checks'), `${vText}${count('warn') || count('fail') ? ` (${checks.filter(c => c.status !== 'pass').map(c => `${CHECK[c.item]} ${STATUS[c.status]}`).join(', ')})` : ''}`],
    ].filter(Boolean), { align: ['l', 'l'], first: true })}
<p class="closing">${hold ? t('분석 신뢰도 점검에서 실패한 항목이 있어 결론을 보류함. Ⅵ장의 할 일을 마친 뒤 다시 분석해 결론을 냄.', 'An analysis check failed, so the conclusion is held. Finish the work in chapter Ⅵ and run the analysis again.')
        : noImpact ? t(`계획한 통제 조건에서 ${K.ev}로 인한 뚜렷한 교통 영향은 나타나지 않음.`, `Under the planned control, ${K.ev} has no clear traffic impact.`)
            : t(`계획한 통제 조건에서 ${K.ev}의 교통 영향은 ${zoneText}에 나타나고 ${recoveryText()}.${note.measures.length ? ' Ⅵ장의 대책(안)을 함께 검토할 것을 권함.' : ''}`,
                `Under the planned control, the impact of ${K.ev} shows on ${zoneText}, and ${recoveryText()}.${note.measures.length ? ' The measures in chapter Ⅵ are recommended for review.' : ''}`)}</p></div>
</section>`;

        const appendix = () => { toc.push({ level: 1, id: 'app', num: '', text: t('부록', 'Appendix') }); return `<section class="appendix">
<header class="ch-head" id="app"><span class="ch-num"></span><h2 class="ch-title" data-chapter="${t('부록', 'Appendix')}">${t('부록', 'Appendix')}</h2></header>
<h3 id="appA">${t('A. 분석 구간 상세', 'A. Sections')}</h3>
${tcap(t('분석 구간 상세', 'Sections'))}
${dataTable([8, 18, 16, 8, 12, 19, 19], [t('구간', 'No.'), t('구분', 'Role'), t('링크 번호', 'Link'), t('차로', 'Lanes'), t('연장 (m)', 'Length (m)'), t('교통량 (대/시)', 'Volume (veh/h)'), t('차량당 지체 (초)', 'Delay (s/veh)')],
        roles.map(r => [String(r.rank), esc(ROLE[r.role] || r.role), String(r.id), String(r.lanes), fmt(r.length), r.a && r.b ? `${r.a.vph} → ${r.b.vph}` : '–', r.a && r.b ? `${fmt(r.a.delay)} → ${fmt(r.b.delay)}` : '–']),
        { align: ['c', 'l', 'c', 'c', 'r', 'r', 'r'], row: (i) => roles[i].role === 'event' ? 'work' : '' })}
${nb(t(`교통량과 지체는 분석 시간 전체(${an.start}~${an.end})의 ${SEEDS}회 평균, ${K.a} → ${K.b}.`, `Volume and delay over the whole analysis (${an.start}–${an.end}), mean of ${SEEDS} runs, ${K.a} → ${K.b}.`))}
${IN.length ? `${tcap(t('교차로 상세', 'Junctions'))}
${dataTable([30, 18, 52], [t('교차로', 'Junction'), t('노드 번호', 'Node'), t('이름의 기준 정류장 (거리)', 'Named after stop (distance)')], IN.map(i => [esc(i.label), String(i.id), i.stop ? `${esc(i.stop)} (${i.dist} m)` : '–']), { align: ['l', 'c', 'l'], first: true })}` : ''}
<h3 id="appB">${t('B. 실행 정보', 'B. Run details')}</h3>
${labelTable([
        [t('분석 도구', 'Tool'), t('NextSIM, Assistant 공사 영향 분석 (event_impact, analyze_impact)', 'NextSIM, Assistant event impact analysis (event_impact, analyze_impact)')],
        [t('네트워크', 'Network'), t(`${esc(d.network)} (노드 ${meso.nodes}개, 링크 ${meso.links}개, 신호교차로 ${meso.signals}곳)`, `${esc(d.network)} (${meso.nodes} nodes, ${meso.links} links, ${meso.signals} signals)`)],
        [t('시나리오', 'Scenario'), t(`시나리오 ${esc(sc.id)}${sc.name ? ` (${esc(sc.name)})` : ''}, ${an.start} 시작, ${an.minutes}분${sc.warmupMin ? `, 준비 시간 ${sc.warmupMin}분` : ''}`,
            `Scenario ${esc(sc.id)}${sc.name ? ` (${esc(sc.name)})` : ''}, from ${an.start}, ${an.minutes} min${sc.warmupMin ? `, ${sc.warmupMin} min warm-up` : ''}`)],
        [t('이벤트', 'Event'), esc(ev.label || '')],
        [t('반복 실행', 'Runs'), t(`난수 번호 ${d.seeds.join(', ')} (${K.a}·${K.b} 각 ${SEEDS}회, 총 ${SEEDS * 2}회)`, `Seeds ${d.seeds.join(', ')} (${SEEDS} each, ${SEEDS * 2} runs)`)],
        [t('실행 번호', 'Batch'), esc(d.batchId)],
    ])}
<h3 id="appC">${t('C. 판정 기준', 'C. Criteria')}</h3>
${tcap(t('영향 판정 기준', 'Impact criteria'))}
${dataTable([24, 76], [t('구분', 'Item'), t('기준', 'Criterion')], [
        [t('영향권', 'Impact area'), t(`같은 난수 번호끼리 짝지은 지체 차이의 95% 신뢰구간이 0을 벗어나고 ${K.zone}과 이어진 링크 (시작부터 회복까지)`, `Links connected to the ${K.zone} whose paired delay difference has a 95% interval above 0 (from the start to recovery)`)],
        [t('상류 대기행렬', 'Upstream queue'), t(`${K.zone}에서 진입 링크를 거슬러 올라가며 지체가 5초 이상 늘어난 링크가 이어지는 거리`, `Distance upstream of the ${K.zone} over linked feeders whose delay rose by 5 s or more`)],
        [t('우회 교통 증가', 'Detour traffic'), t('교통량이 10대 이상, 그리고 20% 이상 늘어난 구간', 'Links with at least 10 and 20% more vehicles')],
        [t('회복 시각', 'Recovery'), t(`${K.zone}과 상류 구간의 추가 지체가 90%까지 쌓인 ${an.binMin || 5}분 단위 시각`, `The ${an.binMin || 5}-minute step by which 90% of the extra delay on the ${K.zone} and upstream had occurred`)],
        [t('신뢰도 판정', 'Verdict'), t('7개 항목 가운데 실패가 있으면 결론 보류, 확인 필요가 있으면 주의해서 보고, 모두 통과면 결론 가능', 'Any Failed → do not conclude yet; any Check → report with care; all Passed → ready to report')],
    ], { align: ['l', 'l'], first: true })}
<h3 id="appD">${t('D. 용어', 'D. Terms')}</h3>
${labelTable([[t('지체', 'Delay'), t('자유롭게 달렸을 때보다 더 걸린 시간', 'Time lost against free-flow travel')],
        [t('서비스수준', 'Level of service'), t('교통 소통 상태를 A(원활)부터 FFF(극심한 정체)까지 나눈 등급', 'Grades of traffic conditions from A (free) to FFF (severe congestion)')],
        [t('미시·중시 분석', 'Micro and meso'), t('차량 한 대씩 계산하는 방식과 도로 구간 단위로 계산하는 방식', 'Simulating each vehicle, or each road section')],
        [t('난수 번호(시드)', 'Seed'), t('시뮬레이션의 우연 요소를 정하는 번호. 같은 번호끼리 비교하면 우연에 의한 차이가 줄어듦', 'Number that fixes the random parts of a run; pairing runs by seed reduces chance differences')],
        [t('95% 신뢰구간', '95% interval'), t('반복 실행 결과의 차이가 우연이 아닌지 판단하는 범위', 'Range used to tell a real difference from chance')]])}
</section>`; };

        // 본문을 먼저 만들어 목차·표·그림 목록을 채운다
        const bodyHtml = summary() + body() + appendix();

        const logo = options.logo || '../assets/logo/NextSIM_horizontal_color_on-dark.svg';
        const cover = `<section class="cover">
<div class="cover-art">${coverArt({ s: 0.21, at: [62, 92], id: 'front' })}</div>
<div class="cover-fade"></div>
<div class="cover-top"><p class="cover-kind">${esc(DOC)}</p></div>
<p class="cover-pin" style="left:${62 + 28}mm;top:${92 - 2}mm">${esc(K.zone)}</p>
<div class="cover-main"><h1>${esc(place)}<br><em>${esc(K.work)}</em></h1>
<div class="cover-foot"><div><p class="cover-date">${esc(DATE)}</p><p>${t('NextSIM Assistant 작성', 'Prepared with NextSIM Assistant')}</p></div>
<div class="cover-org"><img class="logo-white" src="${logo}" alt="NextSIM"><p>KAIST AIxMobility Lab</p></div></div>
${credit ? `<p class="cover-credit">${esc(credit)}</p>` : ''}</div>
</section>`;
        const backCover = `<section class="cover back">
<div class="cover-art">${coverArt({ s: 0.105, at: [25, 112], id: 'back', dim: 0.55, glow: false })}</div>
<div class="cover-fade back"></div>
<div class="back-main"><img class="logo-white" src="${logo}" alt="NextSIM"><p class="back-lab">KAIST AIxMobility Lab</p>
<dl class="back-facts"><dt>${t('보고서', 'Report')}</dt><dd>${esc(DOC)}</dd><dt>${t('대상', 'Subject')}</dt><dd>${esc(TITLE)}</dd>
<dt>${t('작성', 'Prepared')}</dt><dd>NextSIM Assistant, ${esc(DATE)}</dd><dt>${t('실행 번호', 'Batch')}</dt><dd>${esc(d.batchId)}</dd></dl>
<p class="back-note">${t('이 보고서의 수치는 교통 시뮬레이션 결과이며 현장 조사값이 아닙니다. 해설 상자의 내용은 NextSIM Assistant가 작성했으므로 담당자 검토를 거쳐 사용하십시오.',
            'The figures in this report come from traffic simulation, not field counts. The commentary boxes were written by NextSIM Assistant and need review by the responsible officer before use.')}</p>
${credit ? `<p class="cover-credit">${esc(credit)}</p>` : ''}</div>
</section>`;
        const tocLine = (cls, id, num, text) => `<li class="${cls}"><a href="#${id}">${num !== undefined ? `<span class="toc-num">${num ? num + '.' : ''}</span>` : ''}<span class="toc-text">${esc(text)}</span><span class="toc-lead"></span></a></li>`;
        const contents = `<section class="contents"><h2 class="page-title">${t('목차', 'Contents')}</h2>
<ol class="toc">${toc.map(x => x.level === 1 ? tocLine('toc1', x.id, x.num, x.text) : tocLine('toc2', x.id, undefined, x.text)).join('')}</ol>
<div class="toc-lists"><p class="toc-group">${t('표', 'Tables')}</p><ol class="toc">${tables.map((x, i) => tocLine('toc3', x.id, undefined, `${ko ? `〈표 ${i + 1}〉` : `Table ${i + 1}.`} ${x.text}`)).join('')}</ol>
<p class="toc-group">${t('그림', 'Figures')}</p><ol class="toc">${figures.map((x, i) => tocLine('toc3', x.id, undefined, `${ko ? `[그림 ${i + 1}]` : `Figure ${i + 1}.`} ${x.text}`)).join('')}</ol></div></section>`;

        return { html: cover + contents + bodyHtml + backCover, title: `${TITLE} ${ko ? DOC : '— ' + DOC}`, running: `${DOC} · ${TITLE}` };
    }

    global.NextSimReport = { build };
})(typeof window !== 'undefined' ? window : globalThis);
