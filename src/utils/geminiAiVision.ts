import { ItemMaster, UnitConversion } from '../types/inventory';
import { OcrHelper } from './ocrHelper';
import { VisualKnowledgeService } from './visualKnowledgeService';
import { decodeQrFromImage, extractItemCodeFromQr } from './qrPhotoDecoder';

export interface RecognitionCandidate {
  item: ItemMaster;
  confidenceScore: number;
  reason: string;
}

export interface AiVisionResult {
  source: 'LEARNED_MEMORY' | 'IMAGE_MATCH' | 'GEMINI_AI' | 'LOCAL_OCR' | 'QR_CODE' | 'OCR_SPEC';
  matchedExistingItem?: ItemMaster;
  /** 自動採用できなかった場合の上位候補（手動選択用） */
  candidates?: RecognitionCandidate[];
  suggestedName?: string;
  suggestedSpec?: string;
  suggestedSupplier?: string;
  suggestedCategory?: string;
  suggestedBaseUnit?: string;
  suggestedConversions?: UnitConversion[];
  suggestedBoxName?: string;
  suggestedQuantity?: number;
  confidenceScore?: number; // 0 ~ 100
  rawAnalysis?: string;
  candidateTokens?: string[];
}

export class AiVisionService {
  /**
   * Gemini Multimodal AI 画像認識（型番・品名・メーカー・規格・数量・既存品目IDの高精度判定）
   */
  static async analyzeWithGemini(
    imageBase64: string,
    apiKey: string,
    existingItems: ItemMaster[] = []
  ): Promise<AiVisionResult | null> {
    try {
      if (!apiKey || !apiKey.trim().startsWith('AIza') || apiKey.trim().length < 20) {
        console.warn('Valid Google Gemini API Key (starts with AIzaSy...) required');
        return null;
      }

      const cleanKey = apiKey.trim();
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      const mimeType = imageBase64.match(/^data:(image\/\w+);base64,/)?.[1] || 'image/jpeg';

      // 既存の登録済み品目カタログをAIに参照情報として提供（最大80件）
      const inventoryCatalog = existingItems.slice(0, 80).map((i) => ({
        id: i.id,
        code: i.code,
        name: i.name,
        spec: i.spec || '',
        supplier: i.supplier || '',
        location: i.location || '',
        baseUnit: i.baseUnit || '個',
      }));

      const prompt = `
あなたは電気工事・制御盤製作・電設資材の在庫管理のエキスパートAIです。
提供された写真（部品本体、中継ボックス、端子台、圧着端子、結束バンド、電線、銘板ラベル、箱等）を精密に観察・分析してください。

【既存の登録済み品目マスタ一覧（ID付き）】:
${JSON.stringify(inventoryCatalog, null, 2)}

【指示】
1. 写真内の物品（または銘板・刻印文字）が、上記の【既存の登録済み品目マスタ】のいずれかに一致または同等品であるかを判定してください。一致する場合は、その品目の "matchedItemId" に対象の id を入れてください。
2. もし一致する登録品目がない場合（新規品目の場合）、写真から読み取れる文字（メーカー名、型番、定格、仕様）および外観特徴から、適切な「品名 (name)」「規格・型番 (spec)」「メーカー (supplier)」「分類 (category)」「基準単位 (baseUnit)」「おすすめ保管箱 (boxName)」を特定してください。
3. 特に電設業界の主要材料を正しく区別してください：
   - 中継端子ボックス・ジョイントボックス（例: BOXTM-2001, JB-100, TOGI, 東洋技研, 日東工業, 春日電機）➔ 品名: 中継端子ボックス, 分類: 制御盤パーツ, 単位: 個
   - 裸圧着端子・絶縁端子（例: R2-4, 1.25Y-3.5, ニチフ）➔ 品名: 裸圧着端子, 分類: 端子・圧着具, 単位: 個
   - 結束バンド・インシュロック（例: AB300, ヘラマンタイトン, パンドウイット）➔ 品名: インシュロック (結束バンド), 分類: 配線・電気資材, 単位: 本
   - 端子台（例: TX-10, TB-15, 東洋技研）➔ 品名: 端子台, 分類: 制御盤パーツ, 単位: 個
4. 抽出されたキーワード（型番、メーカー名、仕様、極数等）を "keywords" 配列として出力してください。

必ず以下の日本語JSON形式のみで出力してください（Markdownのバッククォート不要）:
{
  "matchedItemId": "一致する品目のid (なければ null)",
  "name": "品名",
  "spec": "規格・型番",
  "supplier": "メーカー名",
  "category": "分類",
  "baseUnit": "基準単位",
  "boxName": "おすすめ保管ボックス名",
  "suggestedQuantity": 1,
  "confidenceScore": 95,
  "keywords": ["抽出キーワード1", "キーワード2"],
  "summary": "AIの視覚判定理由"
}
`;

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${cleanKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType: mimeType,
                      data: base64Data,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        }
      );

      if (!response.ok) {
        console.warn('Gemini API request failed:', response.status, await response.text());
        return null;
      }

      const data = await response.json();
      const contentText =
        data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

      if (!contentText) return null;

      const parsed = JSON.parse(contentText);
      const matchedItem = parsed.matchedItemId
        ? existingItems.find((i) => i.id === parsed.matchedItemId || i.code === parsed.matchedItemId)
        : undefined;

      return {
        source: 'GEMINI_AI',
        matchedExistingItem: matchedItem || undefined,
        suggestedName: parsed.name,
        suggestedSpec: parsed.spec,
        suggestedSupplier: parsed.supplier,
        suggestedCategory: parsed.category || '制御盤パーツ',
        suggestedBaseUnit: parsed.baseUnit || '個',
        suggestedBoxName: parsed.boxName || '盤内資材 (D-01)',
        suggestedQuantity: Number(parsed.suggestedQuantity) || 1,
        confidenceScore: Number(parsed.confidenceScore) || 95,
        rawAnalysis: parsed.summary,
        candidateTokens: Array.isArray(parsed.keywords) ? parsed.keywords : [],
      };
    } catch (err) {
      console.error('Gemini AI Vision analysis error:', err);
      return null;
    }
  }

  /**
   * OCR テキストから型番らしいトークンを抽出する（正規化済み・重複なし）。
   * 型番は「英字と数字の両方を含む」と定義する。
   * 連結型番（ハイフン等あり）は 3 文字以上、単独トークンは 4 文字以上とし、
   * 短い文字列の偶然一致（例：M4、5A、日付 2026-12-09）を防ぐ。
   * ハイフン・下線・ドット・スラッシュの有無は正規化で吸収する。
   */
  private static extractModelTokens(rawText: string): string[] {
    if (!rawText) return [];
    const tokens = new Set<string>();
    const upper = rawText.toUpperCase();
    // ハイフン等で連結された型番（TM-1M8-M0、R2-4、AB-150-W 等）
    const linked = upper.match(/[A-Z0-9]+(?:[-_./][A-Z0-9]+)+/g) || [];
    for (const t of linked) {
      const norm = t.replace(/[-_./\s]/g, '');
      if (norm.length >= 3 && /[A-Z]/.test(norm) && /\d/.test(norm)) tokens.add(norm);
    }
    // 単独トークン（BOXTM401 等）
    for (const t of upper.split(/[^A-Z0-9]+/)) {
      if (t.length >= 4 && /[A-Z]/.test(t) && /\d/.test(t)) tokens.add(t);
    }
    return [...tokens];
  }

  private static normalizeCodeOrSpec(value: string): string {
    return value.toUpperCase().replace(/[-_./\s]/g, '');
  }

  /**
   * 品目マスタの code / spec と OCR 型番トークンの完全一致（正規化後イコール）。
   * 曖昧な部分一致・スコア推測は使わない。
   */
  private static findExactSpecMatches(items: ItemMaster[], rawText: string): ItemMaster[] {
    const tokenSet = new Set(this.extractModelTokens(rawText));
    if (tokenSet.size === 0) return [];
    const matched: ItemMaster[] = [];
    for (const item of items) {
      const codeNorm = this.normalizeCodeOrSpec(item.code || '');
      const specNorm = this.normalizeCodeOrSpec(item.spec || '');
      if (
        (codeNorm.length >= 3 && tokenSet.has(codeNorm)) ||
        (specNorm.length >= 3 && tokenSet.has(specNorm))
      ) {
        matched.push(item);
      }
    }
    return matched;
  }

  /**
   * 総合スマート認識エンジン（AI 不要でも完結する層構成）：
   * 0. QRコード（自社ラベル INV:v1:CODE、決定的）
   * 1. 学習記憶（写真特徴・ランク付き、1位と2位のマージン判定）
   * 2. 型番 OCR 完全一致（決定的）
   * 3. Gemini AI マルチモーダル視覚認識（有効な API キー設定時のみ）
   * 4. ローカル電工 OCR + 特徴トークンによる全データベース検索照合
   * 5. ローカル OCR フォールバック（推測）
   */
  static async smartRecognize(
    imageBase64: string,
    existingItems: ItemMaster[],
    apiKey?: string
  ): Promise<AiVisionResult> {
    // ─── TIER 0: QRコード（自社ラベル、決定的・最優先）───
    try {
      const qrText = await decodeQrFromImage(imageBase64);
      const qrCode = qrText ? extractItemCodeFromQr(qrText) : null;
      if (qrCode) {
        const qrItem = existingItems.find((i) => i.code.toUpperCase() === qrCode);
        if (qrItem) {
          const units = OcrHelper.inferUnits(qrItem.name, qrItem.spec || '', qrItem.baseUnit || '');
          return {
            source: 'QR_CODE',
            matchedExistingItem: qrItem,
            suggestedName: qrItem.name,
            suggestedSpec: qrItem.spec,
            suggestedSupplier: qrItem.supplier,
            suggestedCategory: qrItem.category,
            suggestedBaseUnit: qrItem.baseUnit,
            suggestedConversions: qrItem.unitConversions || units.conversions,
            suggestedBoxName: qrItem.location,
            confidenceScore: 99,
            rawAnalysis: `QRコード照合: ${qrCode}`,
            candidateTokens: [qrCode],
          };
        }
      }
    } catch {
      // QR 読み取り失敗は次の層へ（エラーにしない）
    }

    // ─── TIER 1: 学習記憶（写真特徴・ランク付き、マージン判定）───
    // 自動採用条件：1位スコア 55 点以上 かつ 2位との差 15 点以上。
    // 差が小さい場合は誤認防止のため自動採用せず、候補を提示して手動選択へ。
    const ranked = await VisualKnowledgeService.findRankedMatches(
      imageBase64,
      undefined,
      existingItems
    );
    const best = ranked[0];
    const second = ranked[1];
    if (best && best.score >= 55 && best.item) {
      const margin = second ? best.score - second.score : Number.POSITIVE_INFINITY;
      if (margin >= 15) {
        const entry = best.entry;
        const units = OcrHelper.inferUnits(entry.name, entry.spec || '', entry.baseUnit || '');
        return {
          source: 'LEARNED_MEMORY',
          matchedExistingItem: best.item,
          suggestedName: entry.name,
          suggestedSpec: entry.spec,
          suggestedSupplier: entry.supplier,
          suggestedCategory: entry.category || '制御盤パーツ',
          suggestedBaseUnit: entry.baseUnit || units.baseUnit,
          suggestedConversions: units.conversions,
          suggestedBoxName: entry.boxName || '盤内資材 (D-01)',
          confidenceScore: Math.max(95, Math.min(99, best.score)),
          rawAnalysis: `🧠 現場AI学習記憶と一致: ${entry.name}（Hamming距離 ${best.hammingDistance}/64）`,
          candidateTokens: entry.featureTokens,
        };
      }
      return {
        source: 'LEARNED_MEMORY',
        suggestedCategory: '制御盤パーツ',
        suggestedBaseUnit: '個',
        confidenceScore: best.score,
        rawAnalysis: '学習記憶の候補が複数接近しています。手動で選択してください。',
        candidateTokens: best.entry.featureTokens,
        candidates: ranked
          .filter((r) => r.item)
          .map((r) => ({
            item: r.item as ItemMaster,
            confidenceScore: r.score,
            reason: `スコア ${r.score}・Hamming距離 ${r.hammingDistance}/64`,
          })),
      };
    }

    // ─── OCR は1回だけ実行し、型番完全一致・ファジー照合・フォールバックで使い回す ───
    const ocrResult = await OcrHelper.recognizeImage(imageBase64);
    const ocrTokens = VisualKnowledgeService.extractTokens(ocrResult.rawText);
    const upperOcr = (ocrResult.rawText || '').toUpperCase();

    // ─── TIER 2: 型番 OCR 完全一致（決定的・AI不要）───
    const exactMatches = this.findExactSpecMatches(existingItems, ocrResult.rawText);
    if (exactMatches.length === 1) {
      const item = exactMatches[0];
      const units = OcrHelper.inferUnits(item.name, item.spec || '', item.baseUnit || '');
      return {
        source: 'OCR_SPEC',
        matchedExistingItem: item,
        suggestedName: item.name,
        suggestedSpec: item.spec,
        suggestedSupplier: item.supplier,
        suggestedCategory: item.category,
        suggestedBaseUnit: item.baseUnit,
        suggestedConversions: item.unitConversions || units.conversions,
        suggestedBoxName: item.location,
        confidenceScore: 98,
        rawAnalysis: `型番OCR完全一致: ${item.spec || item.code}`,
        candidateTokens: ocrTokens,
      };
    }
    if (exactMatches.length > 1) {
      return {
        source: 'OCR_SPEC',
        suggestedCategory: '制御盤パーツ',
        suggestedBaseUnit: '個',
        confidenceScore: 90,
        rawAnalysis: '型番が複数の品目に完全一致しました。手動で選択してください。',
        candidateTokens: ocrTokens,
        candidates: exactMatches.map((item) => ({
          item,
          confidenceScore: 98,
          reason: `型番完全一致: ${item.spec || item.code}`,
        })),
      };
    }

    // ─── TIER 3: Gemini 1.5 Multi-Modal AI 判定（APIキー設定時） ───
    // キー未設定の場合は静かにスキップし、エラーも出さない。
    if (apiKey && apiKey.trim().startsWith('AIza') && apiKey.trim().length > 20) {
      const aiResult = await this.analyzeWithGemini(imageBase64, apiKey.trim(), existingItems);
      if (aiResult) {
        const units = OcrHelper.inferUnits(
          aiResult.suggestedName || '',
          aiResult.suggestedSpec || '',
          aiResult.suggestedBaseUnit || ''
        );
        return {
          ...aiResult,
          suggestedBaseUnit: aiResult.suggestedBaseUnit || units.baseUnit,
          suggestedConversions: units.conversions,
        };
      }
    }

    // ─── TIER 4: ローカル電工 OCR + データベース全品目類似度照合 ───
    let bestMatchedItem: ItemMaster | null = null;
    let highestScore = 0;

    for (const item of existingItems) {
      let score = 0;
      const upperName = item.name.toUpperCase();
      const upperSpec = (item.spec || '').toUpperCase();
      const upperSup = (item.supplier || '').toUpperCase();
      const upperCode = item.code.toUpperCase();

      // 型番完全一致
      if (upperSpec.length >= 2 && upperOcr.includes(upperSpec)) {
        score += 60;
      }
      if (upperCode.length >= 2 && upperOcr.includes(upperCode)) {
        score += 50;
      }

      // 品名・メーカー
      if (upperName.length >= 2 && upperOcr.includes(upperName)) {
        score += 40;
      }
      if (upperSup.length >= 2 && upperOcr.includes(upperSup)) {
        score += 25;
      }

      // トークン一致
      for (const tok of ocrTokens) {
        if (upperSpec.includes(tok) || upperName.includes(tok) || upperSup.includes(tok)) {
          score += 15;
        }
      }

      if (score > highestScore) {
        highestScore = score;
        bestMatchedItem = item;
      }
    }

    if (bestMatchedItem && highestScore >= 50) {
      const units = OcrHelper.inferUnits(
        bestMatchedItem.name,
        bestMatchedItem.spec || '',
        bestMatchedItem.baseUnit || ''
      );
      return {
        source: 'IMAGE_MATCH',
        matchedExistingItem: bestMatchedItem,
        suggestedName: bestMatchedItem.name,
        suggestedSpec: bestMatchedItem.spec,
        suggestedSupplier: bestMatchedItem.supplier,
        suggestedCategory: bestMatchedItem.category,
        suggestedBaseUnit: bestMatchedItem.baseUnit,
        suggestedConversions: bestMatchedItem.unitConversions || units.conversions,
        suggestedBoxName: bestMatchedItem.location,
        confidenceScore: Math.min(98, Math.round(highestScore + 20)),
        rawAnalysis: `OCR型番・品名照合一致: ${bestMatchedItem.name}`,
        candidateTokens: ocrTokens,
      };
    }

    // ─── TIER 5: ローカル OCR フォールバック ───
    return {
      source: 'LOCAL_OCR',
      suggestedName: ocrResult.suggestedName || (upperOcr.includes('BOX') ? '中継端子ボックス' : undefined),
      suggestedSpec: ocrResult.suggestedSpec,
      suggestedSupplier: ocrResult.suggestedSupplier,
      suggestedCategory: ocrResult.suggestedCategory || '制御盤パーツ',
      suggestedBaseUnit: ocrResult.suggestedBaseUnit || '個',
      suggestedConversions: ocrResult.suggestedConversions,
      suggestedBoxName: ocrResult.suggestedBoxName || '盤内資材 (D-01)',
      confidenceScore: ocrResult.suggestedName ? 75 : 40,
      rawAnalysis: ocrResult.rawText,
      candidateTokens: ocrTokens,
    };
  }
}
