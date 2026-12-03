/**
 * Portable roll-paper receipt printers (the small Bluetooth ones reps carry in the car).
 *
 * The receipt is drawn on a canvas and sent as a raster image (ESC/POS `GS v 0`). That keeps Arabic
 * shaping and right-to-left order correct on every printer, with no code-page tables to configure.
 *
 * Three ways to reach the printer, because these printers come in two kinds:
 *  - "ble":    Bluetooth Low Energy printers, straight from the browser (Web Bluetooth; Chrome/Edge, https or localhost).
 *  - "rawbt":  the free RawBT Android app, which talks to classic-Bluetooth printers (works from any page, http too).
 *  - "serial": a Bluetooth/USB printer that shows up as a COM port (Web Serial; desktop Chrome/Edge).
 */

export interface ReceiptLine {
  name: string;
  qty: string;
  price: string;
  total: string;
}

export interface ReceiptData {
  title: string;
  number?: string;
  date?: string;
  company?: { name?: string; phone?: string; phone2?: string; address?: string; logo?: string };
  customer?: string;
  rep?: string;
  lines: ReceiptLine[];
  /** Rows under the table: label + value; `bold` rows are drawn larger. */
  totals: { label: string; value: string; bold?: boolean }[];
  footer?: string;
}

export type PrinterMethod = "ble" | "rawbt" | "serial";
export type PaperWidth = 58 | 80;

export interface PrinterSettings {
  method: PrinterMethod;
  paper: PaperWidth;
  /** Name of the last paired printer, only for display. */
  deviceName?: string;
  /** Print right after a sale without asking. */
  auto: boolean;
}

const KEY = "tradeops.thermal";
export const DEFAULT_SETTINGS: PrinterSettings = { method: "ble", paper: 58, auto: true };

export const loadPrinterSettings = (): PrinterSettings => {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const savePrinterSettings = (s: PrinterSettings) => localStorage.setItem(KEY, JSON.stringify(s));

/** Printable dots across: 58 mm paper prints 384 dots, 80 mm paper prints 576 (203 dpi heads). */
export const dotsFor = (paper: PaperWidth) => (paper === 80 ? 576 : 384);

/* ------------------------------------------------------------------ drawing */

const FONT = "Tahoma, 'Segoe UI', Arial, sans-serif";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Splits text into lines that fit `maxWidth`, breaking between words (and inside a very long word). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of String(text ?? "").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const trial = line ? `${line} ${word}` : word;
      if (ctx.measureText(trial).width <= maxWidth) {
        line = trial;
        continue;
      }
      if (line) out.push(line);
      line = "";
      let rest = word;
      while (ctx.measureText(rest).width > maxWidth && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > maxWidth) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

/** Draws the receipt on a white canvas `width` dots wide; the height follows the content. */
export async function drawReceipt(data: ReceiptData, width: number): Promise<HTMLCanvasElement> {
  const pad = 8;
  const inner = width - pad * 2;
  const narrow = width < 500;
  const base = narrow ? 22 : 26;
  const logo = data.company?.logo ? await loadImage(data.company.logo) : null;

  // Two passes with the same drawing code: the first only measures the height.
  const paint = (ctx: CanvasRenderingContext2D | null): number => {
    let y = pad;
    const c = ctx ?? document.createElement("canvas").getContext("2d")!;
    const text = (s: string, size: number, opts: { bold?: boolean; align?: "right" | "left" | "center"; x?: number; max?: number } = {}) => {
      c.font = `${opts.bold ? "bold " : ""}${size}px ${FONT}`;
      c.direction = "rtl";
      const lines = wrap(c, s, opts.max ?? inner);
      for (const l of lines) {
        y += size;
        if (ctx) {
          const align = opts.align ?? "right";
          ctx.textAlign = align;
          ctx.fillStyle = "#000";
          const x = opts.x ?? (align === "right" ? width - pad : align === "left" ? pad : width / 2);
          ctx.fillText(l, x, y);
        }
        y += 6;
      }
    };
    const rule = (dashed = true) => {
      y += 4;
      if (ctx) {
        ctx.strokeStyle = "#000";
        ctx.lineWidth = 1;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(width - pad, y);
        ctx.stroke();
      }
      y += 8;
    };
    /** One row with a value on the left and a label on the right. */
    const pair = (label: string, value: string, size: number, bold = false) => {
      c.font = `${bold ? "bold " : ""}${size}px ${FONT}`;
      c.direction = "rtl";
      const valueWidth = c.measureText(value).width;
      const labelLines = wrap(c, label, Math.max(60, inner - valueWidth - 12));
      labelLines.forEach((l, i) => {
        y += size;
        if (ctx) {
          ctx.fillStyle = "#000";
          ctx.textAlign = "right";
          ctx.fillText(l, width - pad, y);
          if (i === 0) {
            ctx.textAlign = "left";
            ctx.fillText(value, pad, y);
          }
        }
        y += 6;
      });
    };

    if (logo) {
      const h = Math.min(90, logo.height * Math.min(1, inner / logo.width));
      const w = (logo.width / logo.height) * h;
      if (ctx) {
        ctx.drawImage(logo, (width - w) / 2, y, w, h);
      }
      y += h + 8;
    }
    const co = data.company;
    if (co?.name) text(co.name, base + 6, { bold: true, align: "center" });
    for (const s of [co?.phone, co?.phone2, co?.address]) if (s) text(s, base - 4, { align: "center" });
    rule(false);
    text(data.title, base + 2, { bold: true, align: "center" });
    if (data.number) pair("الرقم", data.number, base - 2);
    if (data.date) pair("التاريخ", data.date, base - 2);
    if (data.customer) pair("العميل", data.customer, base - 2);
    if (data.rep) pair("المندوب", data.rep, base - 2);
    rule();

    for (const l of data.lines) {
      text(l.name, base, { bold: true });
      pair(`${l.qty}  ×  ${l.price}`, l.total, base - 2);
    }
    rule();
    for (const t of data.totals) pair(t.label, t.value, t.bold ? base + 4 : base - 1, !!t.bold);
    if (data.footer) {
      rule();
      text(data.footer, base - 3, { align: "center" });
    }
    return y + pad + 24; // a little blank paper so the tear does not cut the last line
  };

  const height = Math.ceil(paint(null));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";
  paint(ctx);
  return canvas;
}

/* ------------------------------------------------------------------ ESC/POS */

/** Black/white by brightness; transparent pixels count as white. */
export function canvasToEscPos(canvas: HTMLCanvasElement, opts: { cut?: boolean } = {}): Uint8Array {
  const { width, height } = canvas;
  const px = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  const rowBytes = Math.ceil(width / 8);
  const out: number[] = [0x1b, 0x40]; // ESC @  reset
  const BAND = 96; // rows per image block: small blocks suit printers with a tiny buffer
  for (let y0 = 0; y0 < height; y0 += BAND) {
    const rows = Math.min(BAND, height - y0);
    out.push(0x1d, 0x76, 0x30, 0x00, rowBytes & 255, rowBytes >> 8, rows & 255, rows >> 8);
    for (let y = y0; y < y0 + rows; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < width) {
            const i = (y * width + x) * 4;
            const a = px[i + 3] / 255;
            const lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * a + 255 * (1 - a);
            if (lum < 150) b |= 0x80 >> bit;
          }
        }
        out.push(b);
      }
    }
  }
  out.push(0x1b, 0x64, 0x03); // feed 3 lines
  if (opts.cut) out.push(0x1d, 0x56, 0x42, 0x00); // partial cut; printers without a cutter ignore it
  return Uint8Array.from(out);
}

export async function receiptBytes(data: ReceiptData, paper: PaperWidth): Promise<Uint8Array> {
  return canvasToEscPos(await drawReceipt(data, dotsFor(paper)));
}

/* ---------------------------------------------------------------- transports */

/* Web Bluetooth / Web Serial are not in TypeScript's DOM lib; only what is used is declared. */
interface BleChar {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue(v: BufferSource): Promise<void>;
  writeValueWithoutResponse?(v: BufferSource): Promise<void>;
}
interface BleDevice {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{ getPrimaryServices(): Promise<{ getCharacteristics(): Promise<BleChar[]> }[]> }>;
    disconnect(): void;
  };
}
interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}
type Nav = {
  bluetooth?: { requestDevice(o: unknown): Promise<BleDevice>; getDevices?: () => Promise<BleDevice[]> };
  serial?: { requestPort(): Promise<SerialPortLike> };
};
const nav = () => navigator as unknown as Nav;

/** Services that cheap BLE receipt printers are known to expose for printing. */
const BLE_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "38eb4a80-c570-11e3-9507-0002a5d5c51b",
];

export const support = {
  ble: () => !!nav().bluetooth && window.isSecureContext,
  serial: () => !!nav().serial,
  rawbt: () => /android/i.test(navigator.userAgent),
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let bleDevice: BleDevice | null = null;
let bleChar: BleChar | null = null;
let serialPort: SerialPortLike | null = null;

/** Opens the browser's device picker; the printer must be switched on and not paired to another phone. */
export async function pairBle(): Promise<string> {
  const bt = nav().bluetooth;
  if (!bt) throw new Error("هذا المتصفح لا يدعم البلوتوث. استخدم Chrome على أندرويد أو Edge على الحاسوب، أو تطبيق RawBT.");
  if (!window.isSecureContext) throw new Error("البلوتوث من المتصفح يعمل فقط على https أو localhost. استخدم تطبيق RawBT بدلاً منه.");
  bleDevice = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  bleChar = null;
  await ensureBle();
  return bleDevice.name || "طابعة";
}

async function ensureBle(): Promise<BleChar> {
  if (!bleDevice) {
    // after a page reload: reuse a printer the browser already remembers (Chrome 122+), no picker needed
    const known = await nav().bluetooth?.getDevices?.().catch(() => [] as BleDevice[]);
    bleDevice = known?.[0] ?? null;
  }
  if (!bleDevice?.gatt) throw new Error("لم تُربط طابعة بعد. اضغط «ربط الطابعة».");
  if (bleChar && bleDevice.gatt.connected) return bleChar;
  const server = await bleDevice.gatt.connect();
  for (const service of await server.getPrimaryServices()) {
    for (const ch of await service.getCharacteristics()) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) {
        bleChar = ch;
        return ch;
      }
    }
  }
  throw new Error("هذه الطابعة لا تقبل الكتابة عبر البلوتوث LE. جرّب تطبيق RawBT.");
}

async function sendBle(bytes: Uint8Array) {
  const ch = await ensureBle();
  const chunk = 128;
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.slice(i, i + chunk);
    if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(part);
    else await ch.writeValue(part);
    await sleep(20); // cheap printers drop bytes when fed faster than they print
  }
}

export async function pairSerial(): Promise<string> {
  const s = nav().serial;
  if (!s) throw new Error("هذا المتصفح لا يدعم المنفذ التسلسلي. استخدم Chrome أو Edge على الحاسوب.");
  serialPort = await s.requestPort();
  return "طابعة (COM)";
}

async function sendSerial(bytes: Uint8Array) {
  if (!serialPort) throw new Error("لم تُربط طابعة بعد. اضغط «ربط الطابعة».");
  try {
    await serialPort.open({ baudRate: 9600 });
  } catch {
    /* already open */
  }
  const writer = serialPort.writable!.getWriter();
  try {
    const chunk = 512;
    for (let i = 0; i < bytes.length; i += chunk) {
      await writer.write(bytes.slice(i, i + chunk));
      await sleep(10);
    }
  } finally {
    writer.releaseLock();
  }
}

const toBase64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Hands the bytes to the RawBT app, which prints on the Bluetooth printer paired in Android. */
export const rawbtUrl = (bytes: Uint8Array) => `intent:base64,${toBase64(bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;

function sendRawbt(bytes: Uint8Array) {
  window.location.href = rawbtUrl(bytes);
}

/** Sends the bytes through the chosen method. Throws an Arabic message the UI can show. */
export async function sendToPrinter(bytes: Uint8Array, s: PrinterSettings = loadPrinterSettings()) {
  if (s.method === "rawbt") return sendRawbt(bytes);
  if (s.method === "serial") return sendSerial(bytes);
  return sendBle(bytes);
}

export async function pair(s: PrinterSettings): Promise<string> {
  if (s.method === "serial") return pairSerial();
  if (s.method === "ble") return pairBle();
  return "RawBT";
}

/** Draws and prints one receipt with the saved printer settings. */
export async function printReceipt(data: ReceiptData, settings: PrinterSettings = loadPrinterSettings()) {
  await sendToPrinter(await receiptBytes(data, settings.paper), settings);
}

export const testReceipt = (company?: ReceiptData["company"]): ReceiptData => ({
  title: "اختبار الطابعة",
  number: "TEST-1",
  date: new Date().toLocaleDateString("en-GB"),
  company,
  customer: "زبون تجريبي",
  lines: [
    { name: "منتج تجريبي بإسم طويل قليلاً لاختبار التفاف السطر", qty: "2 كرتونة", price: "$10.00", total: "$20.00" },
    { name: "منتج آخر", qty: "5 قطعة", price: "$1.50", total: "$7.50" },
  ],
  totals: [
    { label: "الإجمالي", value: "$27.50", bold: true },
    { label: "المدفوع", value: "$20.00" },
    { label: "المتبقي", value: "$7.50" },
  ],
  footer: "شكراً لتعاملكم معنا",
});
