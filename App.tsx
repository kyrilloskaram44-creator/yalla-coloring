import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Callout, Closing, FileCard, Group, Header } from './ui';
import { ITEMS, type Item } from './photos';

const W = 900;
const H = 1200;

const SECTIONS = ['الصلاة', 'الكنيسة', 'القديسون', 'قصص الكتاب', 'المناسبات'];

const COLORS = ['#e94b3c', '#f2762e', '#f6c445', '#f7e04b', '#8bc34a', '#2e9e5b', '#1fa7a0',
    '#2b7fc4', '#2c4fa3', '#6b4fa3', '#a64fa3', '#d24b8a', '#f4a3c0', '#8b5e3c', '#c99a6b',
    '#f0d9b5', '#ffffff', '#bdbdbd', '#6d6d6d', '#2b2320', '#f6ecd9', '#b98a2f', '#e6c063',
    '#3f6b45', '#a8432f', '#5b7c99', '#9fd8c0', '#cbb489'];

const SIZES = [22, 40, 62];

type Stroke = { color: string; w: number; erase: boolean; region: number; pts: [number, number][] };

function assetUrl(u: string): string {
    try {
        const url = new URL(u, document.baseURI);
        url.search = window.location.search;
        return url.href;
    } catch {
        return u;
    }
}

function makeCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke) {
    ctx.save();
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.pts.length === 1) {
        const [x, y] = s.pts[0];
        ctx.beginPath();
        ctx.arc(x, y, s.w / 2, 0, Math.PI * 2);
        ctx.fill();
    } else {
        ctx.beginPath();
        ctx.moveTo(s.pts[0][0], s.pts[0][1]);
        for (let i = 1; i < s.pts.length; i += 1) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
        ctx.stroke();
    }
    ctx.restore();
}

function buildLabels(lum: Uint8ClampedArray): { labels: Int32Array; areas: Int32Array } {
    const n = W * H;
    const labels = new Int32Array(n);
    const areas: number[] = [0];
    const stack: number[] = [];
    let id = 0;
    for (let seed = 0; seed < n; seed += 1) {
        if (labels[seed] !== 0 || lum[seed * 4] < 128) continue;
        id += 1;
        stack.push(seed);
        while (stack.length) {
            const p = stack.pop() as number;
            if (labels[p] !== 0) continue;
            const y = Math.floor(p / W);
            const row = y * W;
            let x1 = p - row;
            while (x1 > 0 && labels[row + x1 - 1] === 0 && lum[(row + x1 - 1) * 4] >= 128) x1 -= 1;
            let x2 = p - row;
            while (x2 < W - 1 && labels[row + x2 + 1] === 0 && lum[(row + x2 + 1) * 4] >= 128) x2 += 1;
            let added = 0;
            for (let i = row + x1; i <= row + x2; i += 1) { labels[i] = id; added += 1; }
            areas[id] = (areas[id] || 0) + added;
            for (const ny of [y - 1, y + 1]) {
                if (ny < 0 || ny >= H) continue;
                const base = ny * W;
                let inSpan = false;
                for (let i = base + x1; i <= base + x2; i += 1) {
                    if (labels[i] === 0 && lum[i * 4] >= 128) {
                        if (!inSpan) { stack.push(i); inSpan = true; }
                    } else inSpan = false;
                }
            }
        }
    }
    return { labels, areas: Int32Array.from(areas) };
}

function regionCanvas(labels: Int32Array, id: number): HTMLCanvasElement {
    const c = makeCanvas();
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    const data = ctx.createImageData(W, H);
    for (let i = 0; i < labels.length; i += 1) {
        if (labels[i] === id) {
            data.data[i * 4] = 255;
            data.data[i * 4 + 1] = 255;
            data.data[i * 4 + 2] = 255;
            data.data[i * 4 + 3] = 255;
        }
    }
    ctx.putImageData(data, 0, 0);
    return c;
}

function Stage({ src, color, size, erase }: { src: string; color: string; size: number; erase: boolean }) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const paintRef = useRef<HTMLCanvasElement | null>(null);
    const strokeRef = useRef<HTMLCanvasElement | null>(null);
    const clipRef = useRef<HTMLCanvasElement | null>(null);
    const labelsRef = useRef<Int32Array | null>(null);
    const areasRef = useRef<Int32Array | null>(null);
    const maskRef = useRef<HTMLCanvasElement | null>(null);
    const maskId = useRef<number>(0);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const strokes = useRef<Stroke[]>([]);
    const drawing = useRef(false);
    const last = useRef<[number, number] | null>(null);
    const cache = useRef<Map<number, HTMLCanvasElement>>(new Map());
    const [ready, setReady] = useState(false);
    const [busy, setBusy] = useState(false);

    const composite = useCallback(() => {
        const cv = canvasRef.current;
        const paint = paintRef.current;
        const img = imgRef.current;
        if (!cv || !paint || !img) return;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(paint, 0, 0);
        const clip = clipRef.current;
        if (clip && maskRef.current) {
            const stroke = strokeRef.current;
            const cctx = clip.getContext('2d');
            if (stroke && cctx) {
                cctx.clearRect(0, 0, W, H);
                cctx.globalCompositeOperation = 'source-over';
                cctx.drawImage(stroke, 0, 0);
                cctx.globalCompositeOperation = 'destination-in';
                cctx.drawImage(maskRef.current, 0, 0);
                cctx.globalCompositeOperation = 'source-over';
                ctx.drawImage(clip, 0, 0);
            }
        }
        // the line art always stays on top: colour can never cover a line
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(img, 0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
    }, []);

    const maskFor = useCallback((id: number): HTMLCanvasElement | null => {
        if (!labelsRef.current) return null;
        const hit = cache.current.get(id);
        if (hit) return hit;
        const c = regionCanvas(labelsRef.current, id);
        if (cache.current.size > 8) {
            const first = cache.current.keys().next().value;
            if (first !== undefined) cache.current.delete(first);
        }
        cache.current.set(id, c);
        return c;
    }, []);

    const replay = useCallback(() => {
        const paint = paintRef.current;
        if (!paint) return;
        const pctx = paint.getContext('2d');
        if (!pctx) return;
        pctx.clearRect(0, 0, W, H);
        const stroke = strokeRef.current;
        const clip = clipRef.current;
        if (stroke && clip) {
            const sctx = stroke.getContext('2d');
            const cctx = clip.getContext('2d');
            strokes.current.forEach((s) => {
                const mask = maskFor(s.region);
                if (!sctx || !cctx || !mask) return;
                sctx.clearRect(0, 0, W, H);
                paintStroke(sctx, s);
                cctx.clearRect(0, 0, W, H);
                cctx.globalCompositeOperation = 'source-over';
                cctx.drawImage(stroke, 0, 0);
                cctx.globalCompositeOperation = 'destination-in';
                cctx.drawImage(mask, 0, 0);
                cctx.globalCompositeOperation = 'source-over';
                pctx.save();
                pctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
                pctx.drawImage(clip, 0, 0);
                pctx.restore();
            });
            if (sctx) sctx.clearRect(0, 0, W, H);
        }
        composite();
    }, [composite, maskFor]);

    useEffect(() => {
        let cancelled = false;
        setReady(false);
        setBusy(true);
        strokes.current = [];
        labelsRef.current = null;
        areasRef.current = null;
        cache.current.clear();
        maskRef.current = null;
        paintRef.current = makeCanvas();
        strokeRef.current = makeCanvas();
        clipRef.current = makeCanvas();
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const start = () => {
            if (cancelled) return;
            imgRef.current = img;
            try {
                const tmp = makeCanvas();
                const tctx = tmp.getContext('2d');
                if (tctx) {
                    tctx.drawImage(img, 0, 0, W, H);
                    const built = buildLabels(tctx.getImageData(0, 0, W, H).data);
                    labelsRef.current = built.labels;
                    areasRef.current = built.areas;
                }
            } catch {
                labelsRef.current = null;
                areasRef.current = null;
            }
            composite();
            setBusy(false);
            setReady(true);
        };
        img.onload = start;
        img.onerror = () => { if (!cancelled) { setBusy(false); setReady(false); } };
        img.src = assetUrl(src);
        return () => { cancelled = true; };
    }, [src, composite]);

    const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
        const box = e.currentTarget.getBoundingClientRect();
        return [(e.clientX - box.left) * (W / box.width), (e.clientY - box.top) * (H / box.height)];
    };

    const regionAt = (x: number, y: number): number => {
        const labels = labelsRef.current;
        const areas = areasRef.current;
        if (!labels) return 0;
        const px = Math.round(x);
        const py = Math.round(y);
        const seen = new Set<number>();
        let best = 0;
        let bestArea = 0;
        for (let dy = -10; dy <= 10; dy += 1) {
            for (let dx = -10; dx <= 10; dx += 1) {
                const nx = px + dx;
                const ny = py + dy;
                if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
                const id = labels[ny * W + nx];
                if (!id || seen.has(id)) continue;
                seen.add(id);
                const area = areas ? areas[id] : 0;
                if (area > bestArea) { bestArea = area; best = id; }
            }
        }
        return best;
    };

    const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const paint = paintRef.current;
        const stroke = strokeRef.current;
        if (!ready || !paint || !stroke) return;
        const p = point(e);
        const id = regionAt(p[0], p[1]);
        if (labelsRef.current && !id) return;
        const mask = id ? maskFor(id) : null;
        maskRef.current = mask;
        maskId.current = id;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        drawing.current = true;
        last.current = p;
        const sctx = stroke.getContext('2d');
        if (sctx) sctx.clearRect(0, 0, W, H);
        const s: Stroke = { color, w: size, erase, region: id, pts: [p] };
        strokes.current.push(s);
        if (sctx) paintStroke(sctx, s);
        composite();
    };

    const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!drawing.current) return;
        const stroke = strokeRef.current;
        if (!stroke) return;
        const p = point(e);
        const prev = last.current;
        if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 2) return;
        last.current = p;
        const s = strokes.current[strokes.current.length - 1];
        if (!s) return;
        s.pts.push(p);
        const sctx = stroke.getContext('2d');
        if (sctx) {
            sctx.save();
            sctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
            sctx.strokeStyle = s.color;
            sctx.lineWidth = s.w;
            sctx.lineCap = 'round';
            sctx.lineJoin = 'round';
            sctx.beginPath();
            sctx.moveTo(prev ? prev[0] : p[0], prev ? prev[1] : p[1]);
            sctx.lineTo(p[0], p[1]);
            sctx.stroke();
            sctx.restore();
        }
        composite();
    };

    const finish = () => {
        if (!drawing.current) return;
        drawing.current = false;
        last.current = null;
        const paint = paintRef.current;
        const stroke = strokeRef.current;
        const clip = clipRef.current;
        const mask = maskRef.current;
        if (!paint || !stroke || !clip || !mask) return;
        const pctx = paint.getContext('2d');
        const cctx = clip.getContext('2d');
        const s = strokes.current[strokes.current.length - 1];
        if (!pctx || !cctx || !s) return;
        cctx.clearRect(0, 0, W, H);
        cctx.globalCompositeOperation = 'source-over';
        cctx.drawImage(stroke, 0, 0);
        cctx.globalCompositeOperation = 'destination-in';
        cctx.drawImage(mask, 0, 0);
        cctx.globalCompositeOperation = 'source-over';
        pctx.save();
        pctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        pctx.drawImage(clip, 0, 0);
        pctx.restore();
        const sctx = stroke.getContext('2d');
        if (sctx) sctx.clearRect(0, 0, W, H);
        composite();
    };

    return <div className="cp-stage-wrap">
        <canvas
            ref={canvasRef}
            className="cp-stage"
            width={W}
            height={H}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onPointerLeave={finish}
            aria-label="صفحة التلوين — اسحب صباعك جوه المساحة"
        />
        {busy && <div className="cp-loading">بنجهّز الرسمة…</div>}
        <div className="cp-tools">
            <button type="button" className="cp-btn" onClick={() => { strokes.current.pop(); replay(); }}>رجوع خطوة</button>
            <button type="button" className="cp-btn" onClick={() => { strokes.current = []; replay(); }}>من الأول</button>
        </div>
    </div>;
}

function Home({ onSection }: { onSection: (s: string) => void }) {
    return <FileCard>
        <Header
            title="يلا نلوّن"
            fact="٣٠ رسمة تلوين · خمس أقسام"
            intro="اختار القسم، وبعدين الرسمة، ولوّن بإيدك. اللون بيمشي مع صباعك ومستحيل يخرج برّه الخط."
        />
        <Group label="اختار قسم" heading>
            <div className="cp-sections">
                {SECTIONS.map((s) => {
                    const items = ITEMS.filter((i) => i.section === s);
                    return <button type="button" key={s} className="cp-section" onClick={() => onSection(s)}>
                        <span className="cp-section-name">{s}</span>
                        <span className="cp-section-count">{items.length} رسمات</span>
                        <span className="cp-section-strip">
                            {items.slice(0, 3).map((i) => <img key={i.n} src={assetUrl(i.thumb)} alt="" />)}
                        </span>
                    </button>;
                })}
            </div>
        </Group>
        <Closing>الرسمات دي بتتفتح جوه التطبيق، وكل واحدة ليها مكانها في القسم بتاعها.</Closing>
    </FileCard>;
}

function SectionScreen({ section, onOpen, onBack }: { section: string; onOpen: (n: number) => void; onBack: () => void }) {
    const items = ITEMS.filter((i) => i.section === section);
    return <FileCard>
        <Header title={section} fact={`${items.length} رسمات`} intro="دوس على الرسمة اللي عايز تلوّنها." />
        <div className="cp-backrow"><button type="button" className="cp-btn cp-back" onClick={onBack}>رجوع للأقسام</button></div>
        <Group label="الرسمات" heading>
            <div className="cp-grid">
                {items.map((i) => <button type="button" key={i.n} className="cp-card" onClick={() => onOpen(i.n)}>
                    <img src={assetUrl(i.thumb)} alt={i.title} loading="lazy" />
                    <span className="cp-card-n">{i.n}</span>
                    <span className="cp-card-t">{i.title}</span>
                </button>)}
            </div>
        </Group>
        <Closing>التلوين بالسحب على الرسمة نفسها.</Closing>
    </FileCard>;
}

function DrawScreen({ item, onBack, onStep }: { item: Item; onBack: () => void; onStep: (delta: number) => void }) {
    const [color, setColor] = useState(COLORS[0]);
    const [size, setSize] = useState(SIZES[1]);
    const [erase, setErase] = useState(false);
    return <FileCard>
        <Header title={`${item.n}. ${item.title}`} fact={item.section} intro="اسحب صباعك جوه الرسمة. اللون بيتقصّ عند الخط." />
        <div className="cp-backrow"><button type="button" className="cp-btn cp-back" onClick={onBack}>رجوع للقسم</button></div>
        <Stage src={item.img} color={color} size={size} erase={erase} />
        <div className="cp-controls">
            <div className="cp-sizes" role="group" aria-label="مقاس القلم">
                {SIZES.map((s) => <button key={s} type="button"
                    className={s === size && !erase ? 'cp-size cp-on' : 'cp-size'}
                    onClick={() => { setSize(s); setErase(false); }}
                    aria-label={`مقاس ${s}`}><span style={{ width: s * 0.45, height: s * 0.45 }} /></button>)}
                <button type="button" className={erase ? 'cp-btn cp-erase cp-on' : 'cp-btn cp-erase'}
                    onClick={() => setErase((v) => !v)}>ممحاة</button>
            </div>
            <div className="cp-palette" role="group" aria-label="الألوان">
                {COLORS.map((c) => <button key={c} type="button"
                    className={c === color && !erase ? 'cp-sw cp-on' : 'cp-sw'}
                    style={{ background: c }}
                    onClick={() => { setColor(c); setErase(false); }}
                    aria-label={`لون ${c}`} />)}
            </div>
        </div>
        <div className="cp-nav">
            <button type="button" className="cp-btn" onClick={() => onStep(-1)}>اللي قبلها</button>
            <button type="button" className="cp-btn" onClick={() => onStep(1)}>اللي بعدها</button>
        </div>
        <Callout title="اللون محبوس جوه الخط" tone="note">جرّب تسحب بسرعة برّه الرسمة — الحركة بتقف عند الخط نفسه.</Callout>
        <Closing>لو عايز ترجع للرسمة بعدين، ارجع لنفس القسم.</Closing>
    </FileCard>;
}

export function App() {
    const [screen, setScreen] = useState<{ kind: 'home' } | { kind: 'section'; section: string } | { kind: 'draw'; n: number }>({ kind: 'home' });
    if (screen.kind === 'home') return <Home onSection={(s) => setScreen({ kind: 'section', section: s })} />;
    if (screen.kind === 'section') {
        return <SectionScreen section={screen.section}
            onBack={() => setScreen({ kind: 'home' })}
            onOpen={(n) => setScreen({ kind: 'draw', n })} />;
    }
    const item = ITEMS.find((i) => i.n === screen.n) || ITEMS[0];
    return <DrawScreen item={item}
        onBack={() => setScreen({ kind: 'section', section: item.section })}
        onStep={(delta) => {
            const list = ITEMS.filter((i) => i.section === item.section);
            const at = list.findIndex((i) => i.n === item.n);
            const next = list[(at + delta + list.length) % list.length];
            setScreen({ kind: 'draw', n: next.n });
        }} />;
}
