import type {
  AssembledApp,
  QuantizationBitWidth,
  QuantizationOptions,
  QuantizationResult,
  QuantizedFileBreakdown,
  QuantizedTensorRecord,
} from '../types/automind';

const textEncoder = new TextEncoder();

function byteLength(str: string): number {
  return textEncoder.encode(str).length;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Exact IEEE-754 float32 -> float16 (half-precision) encoder & decoder
 * so FP16 quantization reflects genuine bit-level rounding.
 */
const f32Buf = new Float32Array(1);
const u32Buf = new Uint32Array(f32Buf.buffer);

function floatToHalf(val: number): number {
  f32Buf[0] = val;
  const x = u32Buf[0];
  const sign = (x >> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  let exp = (x >> 23) & 0xff;

  if (exp === 0xff) {
    return sign | 0x7c00 | (mantissa ? 1 : 0);
  }
  exp = exp - 127 + 15;
  if (exp >= 0x1f) {
    return sign | 0x7c00;
  }
  if (exp <= 0) {
    if (exp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >> (1 - exp);
    return sign | ((mantissa + 0x00001000) >> 13);
  }
  return sign | (exp << 10) | ((mantissa + 0x00001000) >> 13);
}

function halfToFloat(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;

  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 0x1f) {
    return f ? NaN : s ? -Infinity : Infinity;
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

export function quantizeNumericArray(
  values: number[],
  bitWidth: QuantizationBitWidth,
  symmetric: boolean,
  sourceFile: string,
  path: string,
  index: number
): QuantizedTensorRecord {
  const count = values.length;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < count; i++) {
    const v = values[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }

  let scale = 1;
  let zeroPoint = 0;
  let packedBytes: Uint8Array;
  const dequantized: number[] = new Array(count);

  if (bitWidth === 'fp16') {
    const u16 = new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      const h = floatToHalf(values[i]);
      u16[i] = h;
      dequantized[i] = halfToFloat(h);
    }
    packedBytes = new Uint8Array(u16.buffer);
  } else {
    const bits = bitWidth === 'int8' ? 8 : 4;
    const qMax = (1 << bits) - 1; // 255 for int8, 15 for int4

    if (symmetric) {
      const absMax = Math.max(Math.abs(min), Math.abs(max));
      const halfRange = (1 << (bits - 1)) - 1; // 127 or 7
      scale = absMax === 0 ? 1 : absMax / halfRange;
      zeroPoint = 1 << (bits - 1); // 128 or 8
    } else {
      const range = max - min;
      scale = range === 0 ? 1 : range / qMax;
      zeroPoint = range === 0 ? 0 : Math.round(-min / scale);
      zeroPoint = Math.max(0, Math.min(qMax, zeroPoint));
    }

    const quantizedInts = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const q = Math.max(0, Math.min(qMax, Math.round(values[i] / scale + zeroPoint)));
      quantizedInts[i] = q;
      dequantized[i] = (q - zeroPoint) * scale;
    }

    if (bitWidth === 'int8') {
      packedBytes = quantizedInts;
    } else {
      // Pack two 4-bit nibbles per byte (50% of INT8, 12.5% of FP32)
      const packedLen = Math.ceil(count / 2);
      packedBytes = new Uint8Array(packedLen);
      for (let i = 0; i < count; i += 2) {
        const hi = quantizedInts[i] & 0x0f;
        const lo = i + 1 < count ? quantizedInts[i + 1] & 0x0f : 0;
        packedBytes[i >> 1] = (hi << 4) | lo;
      }
    }
  }

  let sumSqErr = 0;
  let sumAbsErr = 0;
  let sumSqSig = 0;
  let maxAbsError = 0;
  for (let i = 0; i < count; i++) {
    const err = Math.abs(values[i] - dequantized[i]);
    sumSqErr += err * err;
    sumAbsErr += err;
    sumSqSig += values[i] * values[i];
    if (err > maxAbsError) maxAbsError = err;
  }

  const rmse = Math.sqrt(sumSqErr / count);
  const mae = sumAbsErr / count;
  const sqnrDb =
    sumSqErr === 0 ? 96.0 : Math.max(0, 10 * Math.log10((sumSqSig + 1e-12) / (sumSqErr + 1e-12)));

  return {
    id: `t_${index}`,
    sourceFile,
    path,
    count,
    min,
    max,
    scale,
    zeroPoint,
    bitWidth,
    originalBytes: count * 4, // FP32 baseline
    quantizedBytes: packedBytes.length,
    rmse,
    mae,
    maxAbsError,
    sqnrDb,
    sampleBefore: values.slice(0, 6),
    sampleAfter: dequantized.slice(0, 6).map((n) => Number(n.toFixed(5))),
    packedBase64: uint8ToBase64(packedBytes),
  };
}

/**
 * State-machine comment stripper that preserves string literals and regex/URLs.
 */
function stripCodeComments(code: string): string {
  let out = '';
  let i = 0;
  const n = code.length;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < n) {
    const ch = code[i];
    const next = i + 1 < n ? code[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }

    if (inDouble) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }

    if (inTemplate) {
      out += ch;
      if (ch === '\\' && i + 1 < n) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '`') inTemplate = false;
      i++;
      continue;
    }

    if (ch === "'" ) {
      inSingle = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function minifyCodeText(code: string): string {
  return code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .replace(/\s{2,}/g, ' ');
}

function internKeysRecursive(
  node: unknown,
  keyFreq: Map<string, number>,
  keyMap: Map<string, string>
): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => internKeysRecursive(item, keyFreq, keyMap));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if ((keyFreq.get(k) ?? 0) >= 2 && k.length > 3) {
        let token = keyMap.get(k);
        if (!token) {
          token = `$${keyMap.size}`;
          keyMap.set(k, token);
        }
        out[token] = internKeysRecursive(v, keyFreq, keyMap);
      } else {
        out[k] = internKeysRecursive(v, keyFreq, keyMap);
      }
    }
    return out;
  }
  return node;
}

function collectKeyFreqs(node: unknown, keyFreq: Map<string, number>) {
  if (Array.isArray(node)) {
    for (const item of node) collectKeyFreqs(item, keyFreq);
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      keyFreq.set(k, (keyFreq.get(k) ?? 0) + 1);
      collectKeyFreqs(v, keyFreq);
    }
  }
}

export function quantizeAssembledApp(
  assembled: AssembledApp,
  options: QuantizationOptions
): QuantizationResult {
  const tensors: QuantizedTensorRecord[] = [];
  const fileBreakdown: QuantizedFileBreakdown[] = [];
  const compactModules: Array<{
    id: string;
    name: string;
    layer: string;
    mimeType: string;
    content: unknown;
    isJson: boolean;
  }> = [];

  for (const piece of assembled.pieces) {
    const beforeBytes = byteLength(piece.content);
    let tensorsInFile = 0;
    let transformedContent: unknown = piece.content;
    let isJson = false;

    // Attempt JSON-aware tensor quantization & metadata pruning
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(piece.content);
      isJson = true;
    } catch {
      isJson = false;
    }

    if (isJson && parsedJson !== null) {
      const walkAndQuantize = (node: unknown, path: string): unknown => {
        if (Array.isArray(node)) {
          if (
            node.length >= 4 &&
            node.every((v) => typeof v === 'number' && Number.isFinite(v))
          ) {
            const record = quantizeNumericArray(
              node as number[],
              options.bitWidth,
              options.symmetric,
              piece.name,
              path || '$root',
              tensors.length
            );
            tensors.push(record);
            tensorsInFile += 1;
            return {
              $q: record.id,
              b: record.bitWidth,
              n: record.count,
              s: Number(record.scale.toPrecision(6)),
              z: record.zeroPoint,
              d: record.packedBase64,
            };
          }
          return node.map((item, idx) => walkAndQuantize(item, `${path}[${idx}]`));
        }

        if (node && typeof node === 'object') {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (options.pruneEmptyMetadata && (v === null || v === '' || v === undefined)) {
              continue;
            }
            out[k] = walkAndQuantize(v, path ? `${path}.${k}` : k);
          }
          return out;
        }
        return node;
      };

      transformedContent = walkAndQuantize(parsedJson, '');
    } else {
      // Code / text / markdown file processing
      let code = piece.content;

      // Quantize inline numeric array literals (>= 4 floats) inside JS/TS/config code
      const arrayLiteralRegex =
        /\[\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?(?:e[+-]?\d+)?){3,})\s*\]/gi;
      let matchIndex = 0;
      code = code.replace(arrayLiteralRegex, (fullMatch, inner) => {
        const nums = String(inner)
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n));
        if (nums.length < 4) return fullMatch;
        const record = quantizeNumericArray(
          nums,
          options.bitWidth,
          options.symmetric,
          piece.name,
          `inlineArray[${matchIndex++}]`,
          tensors.length
        );
        tensors.push(record);
        tensorsInFile += 1;
        return options.embedDequantizerShim
          ? `__dq("${record.packedBase64}","${record.bitWidth}",${record.count},${Number(
              record.scale.toPrecision(6)
            )},${record.zeroPoint})`
          : JSON.stringify(record.sampleAfter);
      });

      if (options.stripComments) {
        code = stripCodeComments(code);
      }
      if (options.minifyWhitespace) {
        code = minifyCodeText(code);
      }

      transformedContent = code;
    }

    const serializedPiece =
      typeof transformedContent === 'string'
        ? transformedContent
        : JSON.stringify(transformedContent);
    const afterBytes = byteLength(serializedPiece);
    const savingsPercent =
      beforeBytes > 0 ? Math.max(-100, ((beforeBytes - afterBytes) / beforeBytes) * 100) : 0;

    fileBreakdown.push({
      name: piece.name,
      layer: piece.layer,
      beforeBytes,
      afterBytes,
      savingsPercent,
      tensorsQuantized: tensorsInFile,
    });

    compactModules.push({
      id: piece.id,
      name: piece.name,
      layer: piece.layer,
      mimeType: piece.mimeType,
      content: transformedContent,
      isJson,
    });
  }

  // Optional JSON key dictionary interning across all modules
  const keyDictionary: Record<string, string> = {};
  let finalModules: unknown = compactModules;

  if (options.internJsonKeys) {
    const freqs = new Map<string, number>();
    collectKeyFreqs(compactModules, freqs);
    const keyMap = new Map<string, string>();
    finalModules = internKeysRecursive(compactModules, freqs, keyMap);
    for (const [original, shortToken] of keyMap.entries()) {
      keyDictionary[shortToken] = original;
    }
  }

  const generatedAt = new Date().toISOString();
  const quantizedPackage = {
    format: 'automind-quantized-v1',
    appName: assembled.appName,
    generatedAt,
    precision: options.bitWidth,
    symmetric: options.symmetric,
    keyDict: keyDictionary,
    edges: assembled.edges.map((e) => [e.fromId, e.toId, e.label]),
    modules: finalModules,
  };

  const quantizedPackageJson = JSON.stringify(quantizedPackage);

  // Build minified, self-contained quantized HTML with embedded runtime dequantizer shim
  const dequantizerShim = `function __dq(b64,bw,n,s,z){var r=atob(b64),b=new Uint8Array(r.length);for(var i=0;i<r.length;i++)b[i]=r.charCodeAt(i);var o=new Float32Array(n);if(bw==="fp16"){var u=new Uint16Array(b.buffer);for(var i=0;i<n;i++){var h=u[i],sg=(h&32768)>>15,ex=(h&31744)>>10,fr=h&1023;o[i]=ex===0?(sg?-1:1)*Math.pow(2,-14)*(fr/1024):ex===31?(fr?NaN:sg?-Infinity:Infinity):(sg?-1:1)*Math.pow(2,ex-15)*(1+fr/1024);}}else if(bw==="int8"){for(var i=0;i<n;i++)o[i]=(b[i]-z)*s;}else{for(var i=0;i<n;i++){var v=i%2===0?(b[i>>1]>>4)&15:b[i>>1]&15;o[i]=(v-z)*s;}}return Array.from(o);}`;

  const safePayload = quantizedPackageJson.replace(/<\/script/gi, '<\\/script');
  const quantizedHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${assembled.appName.replace(
    /</g,
    '&lt;'
  )} (Quantized ${options.bitWidth.toUpperCase()})</title><style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;padding:20px}main{max-width:960px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:20px}pre{background:#0f172a;color:#e2e8f0;padding:12px;border-radius:6px;overflow:auto;font-size:12px}</style></head><body><main><h1>${assembled.appName.replace(
    /</g,
    '&lt;'
  )}</h1><p id="q-info"></p><pre id="q-out"></pre></main><script>${
    options.embedDequantizerShim ? dequantizerShim : ''
  }window.AUTOMIND_QUANTIZED=${safePayload};(function(){var p=window.AUTOMIND_QUANTIZED;document.getElementById("q-info").textContent="Precision: "+p.precision.toUpperCase()+" · Modules: "+p.modules.length+" · Links: "+p.edges.length;document.getElementById("q-out").textContent=JSON.stringify(p,null,2);})();</script></body></html>`;

  const originalTotalBytes = assembled.pieces.reduce((acc, p) => acc + byteLength(p.content), 0);
  const quantizedTotalBytes = byteLength(quantizedPackageJson);
  const compressionRatio =
    quantizedTotalBytes > 0 ? originalTotalBytes / quantizedTotalBytes : 1;
  const spaceSavedPercent =
    originalTotalBytes > 0
      ? ((originalTotalBytes - quantizedTotalBytes) / originalTotalBytes) * 100
      : 0;

  // Estimate memory footprint: uncompressed JS objects/strings + FP32 tensors vs packed quantized payload
  const fp32TensorBytes = tensors.reduce((acc, t) => acc + t.originalBytes, 0);
  const qTensorBytes = tensors.reduce((acc, t) => acc + t.quantizedBytes, 0);
  const estimatedRamBeforeKb = Number(((originalTotalBytes * 2.4 + fp32TensorBytes) / 1024).toFixed(2));
  const estimatedRamAfterKb = Number(
    ((quantizedTotalBytes * 1.45 + qTensorBytes) / 1024).toFixed(2)
  );

  const overallRmse =
    tensors.length > 0
      ? Math.sqrt(tensors.reduce((acc, t) => acc + t.rmse * t.rmse, 0) / tensors.length)
      : 0;
  const overallMaxError =
    tensors.length > 0 ? Math.max(...tensors.map((t) => t.maxAbsError)) : 0;
  const averageSqnrDb =
    tensors.length > 0
      ? tensors.reduce((acc, t) => acc + t.sqnrDb, 0) / tensors.length
      : 0;

  return {
    options,
    generatedAt,
    originalTotalBytes,
    quantizedTotalBytes,
    compressionRatio,
    spaceSavedPercent,
    estimatedRamBeforeKb,
    estimatedRamAfterKb,
    tensors,
    overallRmse,
    overallMaxError,
    averageSqnrDb,
    keyDictionaryCount: Object.keys(keyDictionary).length,
    quantizedPackageJson,
    quantizedHtml,
    fileBreakdown,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
