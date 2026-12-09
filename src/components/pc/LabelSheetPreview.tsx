import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ItemMaster, LabelLayout } from '../../types/inventory';
import { QRCodeSVG } from 'qrcode.react';

export type LabelStyle = 'indoor' | 'cut';

interface LabelSheetPreviewProps {
  items: { item: ItemMaster; printCount: number }[];
  layout: LabelLayout;
  pureQrOnly?: boolean;
  // 室内用：実線の枠で各ラベルを囲む（ハサミマークなし）。
  // 裁断用：ラベル自体に枠も線もなし。代わりにページの余白に
  // 裁断線（トンボ）を入れる。左右の余白に横の切断位置、
  // 上下の余白に縦の切断位置を示し、尺を当てて一刀で切れる。
  labelStyle?: LabelStyle;
}

export const LabelSheetPreview: React.FC<LabelSheetPreviewProps> = ({
  items,
  layout,
  pureQrOnly = false,
  labelStyle = 'indoor',
}) => {
  // Flatten items according to printCount
  const flattenedList: ItemMaster[] = [];
  items.forEach(({ item, printCount }) => {
    for (let i = 0; i < printCount; i++) {
      flattenedList.push(item);
    }
  });

  if (flattenedList.length === 0) {
    return (
      <div className="p-8 text-center text-slate-500 text-sm">
        印刷対象の品目が選択されていません
      </div>
    );
  }

  const is24 = layout === 'A-ONE-24';
  const is44 = layout === 'A-ONE-44';
  // 裁断用：ラベル自体に枠も線もなし。ページの余白に裁断線（トンボ）を入れる。
  // 室内用は実線の枠（角は直角で格子状）、破線・ハサミマークは付けない。
  const isCut = labelStyle === 'cut';

  // ─── A4実寸プレビュー ───
  // 画面のプレビューをA4実寸（210×297mm）の縮小表示にする。
  // 今までは画面幅いっぱいに広がっていたため、見た目と印刷結果が違い、
  // 印刷時に強制的に縮小されてレイアウトが変わって見えた。
  // 各ページを210mm幅で描き、容器幅に合わせて均一に縮小する。
  // 印刷時はzoomを外し、印刷可能幅いっぱい（190mm）で出す。
  const A4_WIDTH_PX = 794; // 210mm @96dpi
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(Math.min(1, w / A4_WIDTH_PX));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ─── 改ページ対策 ───
  // 印刷時にラベルがページの境目で切断され、QRが半分になる問題を防ぐ。
  // 1) JSでA4 1ページに入る枚数ずつに分割する（1ページ＝1つのdiv）。
  // 2) 各ラベルに break-inside: avoid を付け、1枚のラベルが
  //    2ページにまたがって切断されることをブラウザにも禁止させる。
  // 行数は実測の行高（24面 約25mm／44面 約30mm／サーマル 約29mm）から
  // 印刷可能高さ 277mm（A4 297mm − 上下余白 10mm×2）で割って保守的に決めた。
  // 万一行高が想定より大きくても、ラベルが切れることはなく
  // 行ごと次ページへ送られるだけ（最悪でも余分に1ページ増える）。
  const cols = is24 ? 3 : is44 ? 4 : 1;
  // 24面は1ページ8行（24枚）にした。実測の行高は約25mm（min-h 95px）で、
  // 8行＝約200mm＋行間・余白でも印刷可能高さ277mmに十分収まる。
  // 画面プレビューでも7行のあとに大きな余白があり、8行目が入ることを確認済み。
  // サーマルは1ページ7行にした。実測の行高は約29mm（min-h 110px）で、
  // 7行＝約203mm＋行間・余白で約235mmと277mmに余裕をもって収まる。
  // 8行だと約267mmで残り約10mmしかなく、文字折り返しで溢れる恐れがあるため7行まで。
  // 44面は従来どおり（36枚/頁で35件は1頁に収まるため行を増やしても頁数は変わらない）。
  const rowsPerPage = is24 ? 8 : is44 ? 9 : 7;
  const perPage = cols * rowsPerPage;
  const pages: ItemMaster[][] = [];
  for (let i = 0; i < flattenedList.length; i += perPage) {
    pages.push(flattenedList.slice(i, i + perPage));
  }

  // ─── 裁断線（トンボ）の位置 ───
  // 裁断用だけ、ページの余白に裁断線を入れる。線の位置はラベルの境界
  // （各行の上端・行間の中央・最下行の下端、各列の左端・列間の中央・
  // 最終列の右端）に合わせる。行の高さは内容で変わるため実測で求める。
  // 横線の位置はページ上端からのレイアウト px で持つ（% ではない）。
  // % にすると印刷時にページ高さが画面の 297mm から内容高さまで縮み
  // （@media print で min-height: 0）、横線が上へ圧縮されて
  // 行の境界からずれる。px なら画面・印刷どちらでも同じ位置。
  // 縦線はページ幅に対する割合（%）のまま。ページ幅は画面・印刷とも
  // 210mm で変わらず、印刷プレビューでも列の境界に合うことを確認済み。
  // ページに p-4 の余白を付け、その中に長さ14px・太さ2pxの黒線を置く
  // （borderで描くので印刷時も出る）。
  // cutMarks[pageIdx].h はレイアウト px、v はページ幅に対する割合（0〜1）。
  const [cutMarks, setCutMarks] = useState<Record<number, { h: number[]; v: number[] }>>({});
  const cutMarksRef = useRef(cutMarks);
  useLayoutEffect(() => {
    if (!isCut) return;
    const root = containerRef.current;
    if (!root) return;
    const measure = () => {
      const isPrint = window.matchMedia('print').matches;
      const next: Record<number, { h: number[]; v: number[] }> = {};
      root.querySelectorAll('.label-print-page').forEach((pageEl, pageIdx) => {
        const page = pageEl as HTMLElement;
        const pageRect = page.getBoundingClientRect();
        if (pageRect.width === 0 || pageRect.height === 0) return;
        const cells = Array.from(page.querySelectorAll('.label-print-cell')) as HTMLElement[];
        if (cells.length === 0) return;
        // 行：同じ top（四捨五入でグルーピング）のセルを1行とする。
        const rowTops = [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().top)))].sort(
          (a, b) => a - b
        );
        const rowBounds = rowTops.map((top) => {
          const cs = cells.filter((c) => Math.round(c.getBoundingClientRect().top) === top);
          return {
            top,
            bottom: Math.max(...cs.map((c) => c.getBoundingClientRect().bottom)),
          };
        });
        // 横線：ページ上端からのレイアウト px。画面の zoom を割って戻す。
        const zoom = pageRect.width / A4_WIDTH_PX;
        const hPx = [
          rowBounds[0].top,
          ...rowBounds.slice(1).map((r, i) => (rowBounds[i].bottom + r.top) / 2),
          rowBounds[rowBounds.length - 1].bottom,
        ].map((y) => (y - pageRect.top) / zoom);
        // 印刷中に再計測が走っても、印刷時のページ幅は auto のため
        // zoom が正しく求まらない。横線の位置は画面で測った値を保つ。
        const prevH = cutMarksRef.current[pageIdx]?.h;
        const h = isPrint && prevH && prevH.length === hPx.length ? prevH : hPx;
        // 列：同じ left のセルを1列とする。
        const colLefts = [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().left)))].sort(
          (a, b) => a - b
        );
        const colBounds = colLefts.map((left) => {
          const cs = cells.filter((c) => Math.round(c.getBoundingClientRect().left) === left);
          return {
            left,
            right: Math.max(...cs.map((c) => c.getBoundingClientRect().right)),
          };
        });
        const v = [
          colBounds[0].left,
          ...colBounds.slice(1).map((c, i) => (colBounds[i].right + c.left) / 2),
          colBounds[colBounds.length - 1].right,
        ].map((x) => (x - pageRect.left) / pageRect.width);
        next[pageIdx] = { h, v };
      });
      // 変わったときだけ state を更新する（毎レンダーの無限ループ防止）。
      if (JSON.stringify(next) !== JSON.stringify(cutMarksRef.current)) {
        cutMarksRef.current = next;
        setCutMarks(next);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [isCut, items, layout, pureQrOnly, scale]);

  return (
    <div className="bg-slate-900/50 p-4 rounded-3xl border border-slate-800 print:p-0 print:border-0 print:bg-transparent">
      <div ref={containerRef} style={{ '--page-scale': scale } as React.CSSProperties}>
        <div
          id="printable-label-sheet"
          className="print-container bg-white text-slate-900 p-4 sm:p-6 rounded-2xl shadow-2xl mx-auto overflow-hidden"
        >
          {pages.map((pageItems, pageIdx) => (
            <div
              key={pageIdx}
              className={`label-print-page-outer ${
                pageIdx > 0
                  ? 'mt-6 pt-6 border-t-2 border-dashed border-slate-300 print:mt-0 print:pt-0 print:border-t-0'
                  : ''
              }`}
            >
              <div className={`label-print-page relative ${isCut ? 'p-4' : ''}`}>
            {/* Printable Grid */}
            <div
              className={`grid gap-2 sm:gap-2.5 ${
                is24
                  ? 'grid-cols-2 sm:grid-cols-3'
                  : is44
                  ? 'grid-cols-2 sm:grid-cols-4'
                  : 'grid-cols-1 max-w-sm mx-auto'
              }`}
            >
              {pageItems.map((item, idx) => {
                const qrText = item.code;
                return (
                  <div
                    key={idx}
                    className={`label-print-cell relative p-2 flex items-center bg-white transition break-inside-avoid ${
                      isCut
                        ? ''
                        : 'border-[3px] border-solid border-slate-500'
                    } ${
                      pureQrOnly ? 'justify-center p-3' : 'gap-2'
                    } ${
                      is24 ? 'min-h-[95px]' : is44 ? 'min-h-[75px]' : 'min-h-[110px]'
                    }`}
                  >
                {/* Pure QR code */}
                <div className="shrink-0 bg-white p-0.5 flex flex-col items-center justify-center">
                  <QRCodeSVG
                    value={qrText}
                    size={pureQrOnly ? (is44 ? 58 : is24 ? 80 : 100) : (is44 ? 44 : is24 ? 56 : 72)}
                    level="M"
                    includeMargin={true}
                  />
                </div>

                {/* Info Text (Hidden when pureQrOnly is true) */}
                {!pureQrOnly && (
                  <div className="flex-1 min-w-0 leading-tight">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[9px] font-bold text-slate-500 truncate min-w-0">
                        {item.code}
                      </span>
                      {/* 保管箱バッジは白／黒の区別そのものなので絶対に切らない。
                          狭いときは品番コード側だけを省略する（コードは右下にも表示される）。
                          旧版：両方 truncate で「結束バンド（…」となり白／黒が判別不能だった。 */}
                      <span className="text-[8.5px] font-extrabold px-1 bg-slate-100 rounded text-blue-700 shrink-0 whitespace-nowrap">
                        {item.location}
                      </span>
                    </div>

                    <h5
                      className={`font-black text-slate-900 truncate mt-0.5 ${
                        is44 ? 'text-[11px]' : 'text-xs'
                      }`}
                    >
                      {item.name}
                    </h5>

                    {item.spec && (
                      <div className="text-[9.5px] font-mono font-bold text-amber-800 bg-amber-50/80 px-1 py-0.5 rounded truncate mt-0.5 border border-amber-200/50">
                        {item.spec}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-[9px] text-slate-600 truncate mt-0.5">
                      {item.supplier && (
                        <span className="font-bold text-blue-700 truncate">{item.supplier}</span>
                      )}
                      <span className="text-slate-400 font-mono text-[8px] truncate">{qrText}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
            </div>
            {/* 裁断線（トンボ）：裁断用だけ、ページの余白に切断位置を示す黒線を置く。
                ラベル自体には線を引かない。borderで描くので印刷時も出る。
                横線の位置はページ上端からのレイアウト px（印刷でもずれない）。
                縦線の位置はページ幅に対する割合（%）。 */}
            {isCut && cutMarks[pageIdx] && (
              <>
                {cutMarks[pageIdx].h.map((yPx, i) => (
                  <React.Fragment key={`h-${i}`}>
                    <span
                      className="absolute pointer-events-none"
                      style={{
                        left: 1,
                        top: yPx,
                        transform: 'translateY(-1px)',
                        width: 14,
                        height: 0,
                        borderTop: '2px solid #000',
                      }}
                    />
                    <span
                      className="absolute pointer-events-none"
                      style={{
                        right: 1,
                        top: yPx,
                        transform: 'translateY(-1px)',
                        width: 14,
                        height: 0,
                        borderTop: '2px solid #000',
                      }}
                    />
                  </React.Fragment>
                ))}
                {cutMarks[pageIdx].v.map((fx, i) => (
                  <React.Fragment key={`v-${i}`}>
                    <span
                      className="absolute pointer-events-none"
                      style={{
                        left: `${(fx * 100).toFixed(3)}%`,
                        transform: 'translateX(-1px)',
                        top: 1,
                        width: 0,
                        height: 14,
                        borderLeft: '2px solid #000',
                      }}
                    />
                    <span
                      className="absolute pointer-events-none"
                      style={{
                        left: `${(fx * 100).toFixed(3)}%`,
                        transform: 'translateX(-1px)',
                        bottom: 1,
                        width: 0,
                        height: 14,
                        borderLeft: '2px solid #000',
                      }}
                    />
                  </React.Fragment>
                ))}
              </>
            )}
            {/* ページ番号（複数ページのときに取り違えないため） */}
            {pages.length > 1 && (
              <div className="mt-2 text-right text-[10px] text-slate-400 select-none">
                {pageIdx + 1} / {pages.length} ページ
              </div>
            )}
              </div>
            </div>
          ))}
        </div>
        {/* 縮小率の表示：見た目がA4実寸の何%か分かるようにする */}
        <div className="mt-2 text-right text-[11px] text-slate-500 print:hidden">
          A4実寸の縮小表示（約{Math.round(scale * 100)}%）— 印刷時はA4用紙にそのまま出力されます
        </div>
      </div>
    </div>
  );
};
