import React, { useEffect, useRef, useState } from 'react';
import { ItemMaster, LabelLayout } from '../../types/inventory';
import { QRCodeSVG } from 'qrcode.react';
import { Scissors } from 'lucide-react';

export type LabelStyle = 'indoor' | 'cut';

interface LabelSheetPreviewProps {
  items: { item: ItemMaster; printCount: number }[];
  layout: LabelLayout;
  pureQrOnly?: boolean;
  // 室内用：今までの破線枠＋ハサミマーク付きラベル。
  // 裁断用：ラベルごとの外枠なし、境界にだけ破線の裁断線を引く。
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
  // 裁断用：ラベルごとの外枠をなくし、境界にだけ破線の裁断線を引く。
  // グリッドの隙間を0にして、セル右・下の境界線とグリッド左・上の
  // 境界線で格子を描く（境界1本につき線は1本だけ。2重線にならない）。
  const isCut = labelStyle === 'cut';

  // ─── A4実寸プレビュー ───
  // 画面のプレビューをA4実寸（210×297mm）の縮小表示にする。
  // 今までは画面幅いっぱいに広がっていたため、見た目と印刷結果が違い、
  // 印刷時に強制的に縮小されてレイアウトが変わって見えた。
  // 各ページを210mm幅で描き、容器幅に合わせて均一に縮小する。
  // 印刷時はtransformを外し、印刷可能幅いっぱい（190mm）で出す。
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
              <div className="label-print-page relative">
            {/* Printable Grid */}
            <div
              className={`grid ${
                isCut
                  ? 'gap-0 border-l border-t border-dashed border-slate-500'
                  : 'gap-2 sm:gap-2.5'
              } ${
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
                        ? 'border-r border-b border-dashed border-slate-500'
                        : 'border-2 border-dashed border-slate-400/90 rounded-lg'
                    } ${
                      pureQrOnly ? 'justify-center p-3' : 'gap-2'
                    } ${
                      is24 ? 'min-h-[95px]' : is44 ? 'min-h-[75px]' : 'min-h-[110px]'
                    }`}
                  >
                {/* ✂️ Corner Cutting Mark Guide（室内用のみ。裁断用は境界線だけなので付けない） */}
                {!isCut && (
                  <span
                    className="absolute -top-2 -left-1 text-[10px] text-slate-400 bg-white px-0.5 leading-none select-none print:text-slate-500 flex items-center gap-0.5 pointer-events-none"
                    title="キリトリ線"
                  >
                    <Scissors className="w-2.5 h-2.5 text-slate-400 rotate-90" />
                  </span>
                )}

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
