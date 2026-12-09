/**
 * 消耗実績・前回数量ヘルパー（現場改善 #3 / #4 / #6 の計算ロジック）
 *
 * ここは計算だけを行う。マスタや履歴の書き換えは一切しない。
 * 安全在庫の建議も「建議のみ」で、採用は呼び出し側 UI がユーザーの確認を経て行う。
 */
import type { InventoryLog, PendingInbound } from '../types/inventory';

export interface LastQuantity {
  quantity: number; // 入力数量（そのときの入力単位での値）
  unit: string; // 入力単位
  at: string; // ISO 日時
  source: 'LOG' | 'PENDING'; // 承認済み履歴 or 承認待ち
}

/**
 * 指定品目・指定種別の直近の入出庫数量を返す。
 * 承認済みログと承認待ちの両方を対象にし、新しい方を優先する。
 *
 * 注意：現場（destination）はログに構造化フィールドがなく、note は自由記述の
 * ため「同じ現場の前回を優先」は現状のデータでは確実に判定できない。
 * そのため直近 1 件を返す。現場フィールドが将来追加されれば、ここで
 * 現場一致を優先する条件を追加する。
 */
export function getLastTransactionQuantity(
  logs: InventoryLog[],
  pendings: PendingInbound[],
  itemCode: string,
  actionType: 'IN' | 'OUT'
): LastQuantity | null {
  let best: LastQuantity | null = null;
  for (const l of logs) {
    if (l.itemCode !== itemCode || l.type !== actionType) continue;
    if (!best || l.timestamp > best.at) {
      best = { quantity: l.quantity, unit: l.unit, at: l.timestamp, source: 'LOG' };
    }
  }
  for (const p of pendings) {
    if (p.itemCode !== itemCode || p.type !== actionType || p.status !== 'PENDING') continue;
    if (!best || p.scannedAt > best.at) {
      best = { quantity: p.quantity, unit: p.unit, at: p.scannedAt, source: 'PENDING' };
    }
  }
  return best;
}

export interface SafetyStockSuggestion {
  suggested: number; // 建議安全在庫（基準単位、切り上げ）
  dailyAvg: number; // 1日平均消耗（基準単位/日）
  totalOut: number; // 期間内の出庫合計（基準単位）
  outCount: number; // 期間内の出庫件数
  windowDays: number; // 集計期間（日）
  leadTimeDays: number; // 納期（日）
  periodStart: string; // ISO
  periodEnd: string; // ISO
}

/**
 * 過去 windowDays の出庫実績から安全在庫の建議値を計算する。
 * 建議値 = ceil(期間出庫合計 / windowDays × leadTimeDays)。
 * 建議のみ。呼び出し側が採用しない限り在庫マスタは変更しない。
 * 期間内に出庫実績がない場合は null を返す（建議不可）。
 */
export function suggestSafetyStock(
  logs: InventoryLog[],
  itemId: string,
  leadTimeDays: number,
  windowDays = 90,
  now: Date = new Date()
): SafetyStockSuggestion | null {
  const end = now.getTime();
  const start = end - windowDays * 24 * 60 * 60 * 1000;
  let totalOut = 0;
  let outCount = 0;
  for (const l of logs) {
    if (l.itemId !== itemId || l.type !== 'OUT') continue;
    const t = new Date(l.timestamp).getTime();
    if (Number.isNaN(t) || t < start || t > end) continue;
    totalOut += l.baseQuantity;
    outCount += 1;
  }
  if (outCount === 0 || totalOut <= 0) return null;
  const dailyAvg = totalOut / windowDays;
  const suggested = Math.ceil(dailyAvg * Math.max(1, leadTimeDays));
  return {
    suggested,
    dailyAvg,
    totalOut,
    outCount,
    windowDays,
    leadTimeDays: Math.max(1, leadTimeDays),
    periodStart: new Date(start).toISOString(),
    periodEnd: new Date(end).toISOString(),
  };
}

/**
 * 発注建議数（PurchaseOrderModal と同じ式：安全在庫×2 − 出庫後残量）。
 * 残量が安全在庫の 2 倍を上回る場合でも最低 1 を返す。
 */
export function suggestedOrderQuantity(safetyStock: number, remainingAfterOut: number): number {
  return Math.max(1, safetyStock * 2 - remainingAfterOut);
}
