import { Html5Qrcode } from 'html5-qrcode';

/**
 * 写真（base64 data URL）から QR コード文字列を読み取る。
 * AI・Gemini 不要、オフライン可。
 *
 * 優先順位:
 * 1. ブラウザ原生的 BarcodeDetector（Chrome / Edge）
 * 2. 既存依存 html5-qrcode の静止画デコード（Safari でも可）
 *
 * どちらも使えない場合は null を返し、呼び出し元は次の照合層へ進む。
 */
export async function decodeQrFromImage(imageBase64: string): Promise<string | null> {
  const blob = dataUrlToBlob(imageBase64);
  if (!blob) return null;

  // 1. BarcodeDetector（ネイティブ、高速）
  try {
    const BD = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats: string[] }) => {
          detect: (src: ImageBitmap) => Promise<Array<{ rawValue: string }>>;
        };
      }
    ).BarcodeDetector;
    if (BD && typeof createImageBitmap === 'function') {
      const detector = new BD({ formats: ['qr_code'] });
      const bitmap = await createImageBitmap(blob);
      try {
        const codes = await detector.detect(bitmap);
        const text = codes?.[0]?.rawValue?.trim();
        if (text) return text;
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // ネイティブ検出に失敗 → フォールバックへ
  }

  // 2. html5-qrcode 静止画デコード（既存依存、Safari でも可）
  // scanFile はインスタンスメソッドのため、一時的な画面外要素を用意する。
  try {
    const file = new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' });
    const holderId = `qr-decode-holder-${Date.now()}`;
    const holder = document.createElement('div');
    holder.id = holderId;
    // display:none だと canvas 描画に失敗する場合があるため画面外に配置する
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;';
    document.body.appendChild(holder);
    try {
      const scanner = new Html5Qrcode(holderId);
      const text = await scanner.scanFile(file, /* showImage */ false);
      try {
        await scanner.clear();
      } catch {
        // ignore
      }
      return text?.trim() || null;
    } finally {
      holder.remove();
    }
  } catch {
    return null;
  }
}

/**
 * QR 内容から品目コードを抽出する。
 * 自社 QR 形式 `INV:v1:CODE` の場合のみコード部分を返す。
 * それ以外の文字列（URL 等）は品目コードとして扱わない。
 */
export function extractItemCodeFromQr(decodedText: string): string | null {
  const text = decodedText.trim();
  const m = text.match(/^INV:v1:(.+)$/i);
  if (!m) return null;
  const code = m[1].trim().toUpperCase();
  return code.length > 0 ? code : null;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const m = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!m) return null;
  try {
    const mime = m[1] || 'image/jpeg';
    const base64 = m[3] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}
