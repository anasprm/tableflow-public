import net from 'node:net';

/**
 * Pure Node.js ESC/POS raw thermal printer byte builder & TCP (port 9100) sender.
 * Zero native dependencies — supports 58mm (32 columns) and 80mm (48 columns).
 */

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export const CMD = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
  BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
  DOUBLE_ON: Buffer.from([GS, 0x21, 0x11]),
  DOUBLE_OFF: Buffer.from([GS, 0x21, 0x00]),
  FEED_3: Buffer.from([LF, LF, LF]),
  CUT_PARTIAL: Buffer.from([GS, 0x56, 0x42, 0x00]),
};

function sanitizeAscii(text) {
  // Replace INR symbol with "Rs." for raw ESC/POS printers lacking Unicode ROM pages
  return String(text ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/–|—/g, '-')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e\n]/g, '');
}

function moneyTxt(val) {
  const n = Number(val || 0);
  return `Rs.${n.toFixed(2)}`;
}

function padLine(left, right, width) {
  const l = sanitizeAscii(left);
  const r = sanitizeAscii(right);
  const maxLeft = Math.max(1, width - r.length - 1);
  const trimmedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
  const spaces = Math.max(1, width - trimmedLeft.length - r.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${r}\n`;
}

function sepLine(width, char = '-') {
  return `${char.repeat(width)}\n`;
}

export function buildReceiptEscPos(restaurant, bill, paperWidth = 80) {
  const width = Number(paperWidth) === 58 ? 32 : 48;
  const chunks = [CMD.INIT];
  const push = (b) => chunks.push(typeof b === 'string' ? Buffer.from(sanitizeAscii(b), 'ascii') : b);

  push(CMD.ALIGN_CENTER);
  push(CMD.BOLD_ON);
  push(CMD.DOUBLE_ON);
  push(`${restaurant?.name || 'TableFlow'}\n`);
  push(CMD.DOUBLE_OFF);
  push(CMD.BOLD_OFF);
  if (restaurant?.address) push(`${restaurant.address}\n`);
  if (restaurant?.phone) push(`Ph: ${restaurant.phone}\n`);
  if (restaurant?.gstin) push(`GSTIN: ${restaurant.gstin}\n`);
  push(sepLine(width, '='));

  push(CMD.ALIGN_LEFT);
  push(padLine(`Invoice: ${bill.invoice_no}`, bill.table?.code ? `Table ${bill.table.code}` : String(bill.channel || '').toUpperCase(), width));
  push(padLine(`Guest: ${bill.customer_name || 'Walk-in'}`, `${new Date().toLocaleDateString('en-IN')}`, width));
  push(sepLine(width));

  const items = (bill.items || []).filter((i) => i.item_status !== 'voided');
  for (const it of items) {
    let modSum = 0;
    for (const m of it.modifiers || []) modSum += Number(m.price || 0);
    const lineAmt = (Number(it.unit_price) + modSum) * Number(it.quantity);
    push(padLine(`${it.quantity}x ${it.name}`, moneyTxt(lineAmt), width));
  }
  push(sepLine(width));

  push(padLine('Subtotal', moneyTxt(bill.subtotal), width));
  if (Number(bill.discount_amount) > 0) {
    push(padLine('Discount', `-${moneyTxt(bill.discount_amount)}`, width));
  }
  if (restaurant?.split_tax) {
    const halfRate = Number(restaurant.tax_rate || 0) / 2;
    const halfTax = Number(bill.tax_amount || 0) / 2;
    push(padLine(`CGST (${halfRate}%)`, moneyTxt(halfTax), width));
    push(padLine(`SGST (${halfRate}%)`, moneyTxt(halfTax), width));
  } else {
    push(padLine(`${restaurant?.tax_label || 'Tax'} (${restaurant?.tax_rate || 0}%)`, moneyTxt(bill.tax_amount), width));
  }
  if (Number(bill.service_charge) > 0) {
    push(padLine('Service Charge', moneyTxt(bill.service_charge), width));
  }
  if (Number(bill.delivery_fee) > 0) {
    push(padLine('Delivery Fee', moneyTxt(bill.delivery_fee), width));
  }
  if (Number(bill.tip_amount) > 0) {
    push(padLine('Tip', moneyTxt(bill.tip_amount), width));
  }
  if (Math.abs(Number(bill.round_off || 0)) > 0.001) {
    const sign = Number(bill.round_off) >= 0 ? '+' : '';
    push(padLine('Round-off', `${sign}${moneyTxt(bill.round_off)}`, width));
  }
  push(sepLine(width, '='));
  push(CMD.BOLD_ON);
  push(padLine('TOTAL', moneyTxt(bill.total_amount), width));
  push(CMD.BOLD_OFF);
  push(sepLine(width));

  push(CMD.ALIGN_CENTER);
  if (restaurant?.upi_id) push(`UPI: ${restaurant.upi_id}\n`);
  push('Thank you for dining with us!\n');
  push(CMD.FEED_3);
  push(CMD.CUT_PARTIAL);

  return Buffer.concat(chunks);
}

export function buildKotEscPos(restaurant, order, paperWidth = 80) {
  const width = Number(paperWidth) === 58 ? 32 : 48;
  const chunks = [CMD.INIT];
  const push = (b) => chunks.push(typeof b === 'string' ? Buffer.from(sanitizeAscii(b), 'ascii') : b);

  push(CMD.ALIGN_CENTER);
  push(CMD.BOLD_ON);
  push(CMD.DOUBLE_ON);
  push(`KOT ${order.order_no}\n`);
  push(CMD.DOUBLE_OFF);
  push(`${order.table_code ? `TABLE ${order.table_code}` : String(order.channel || '').toUpperCase()}\n`);
  push(CMD.BOLD_OFF);
  push(sepLine(width, '='));

  push(CMD.ALIGN_LEFT);
  push(`Time: ${new Date().toLocaleTimeString('en-IN')}\n`);
  if (order.customer_name) push(`Guest: ${order.customer_name}\n`);
  push(sepLine(width));

  for (const it of (order.items || []).filter((i) => i.item_status !== 'voided')) {
    push(CMD.BOLD_ON);
    push(`${it.quantity} x ${it.name}\n`);
    push(CMD.BOLD_OFF);
    if ((it.modifiers || []).length > 0) {
      push(`   + ${it.modifiers.map((m) => m.name).join(', ')}\n`);
    }
    if (it.notes) push(`   NOTE: ${it.notes}\n`);
  }
  push(sepLine(width, '='));
  push(CMD.FEED_3);
  push(CMD.CUT_PARTIAL);

  return Buffer.concat(chunks);
}

export function buildTestEscPos(printer) {
  const width = Number(printer?.paper_width) === 58 ? 32 : 48;
  return Buffer.concat([
    CMD.INIT,
    CMD.ALIGN_CENTER,
    CMD.BOLD_ON,
    CMD.DOUBLE_ON,
    Buffer.from('TABLEFLOW PRINTER TEST\n', 'ascii'),
    CMD.DOUBLE_OFF,
    CMD.BOLD_OFF,
    Buffer.from(sepLine(width, '='), 'ascii'),
    Buffer.from(`Printer: ${sanitizeAscii(printer?.name || 'Thermal')}\n`, 'ascii'),
    Buffer.from(`Host: ${sanitizeAscii(printer?.host)}:${printer?.port || 9100}\n`, 'ascii'),
    Buffer.from(`Width: ${width === 32 ? '58mm (32 cols)' : '80mm (48 cols)'}\n`, 'ascii'),
    Buffer.from(`Time: ${sanitizeAscii(new Date().toLocaleString('en-IN'))}\n`, 'ascii'),
    Buffer.from(sepLine(width), 'ascii'),
    Buffer.from('Status: OK\n', 'ascii'),
    CMD.FEED_3,
    CMD.CUT_PARTIAL,
  ]);
}

export function sendRawTcpPrint({ host, port = 9100, payload, timeoutMs = 4000 }) {
  return new Promise((resolve, reject) => {
    if (!host || !String(host).trim()) {
      return reject(new Error('Printer host/IP is not configured.'));
    }
    const socket = new net.Socket();
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve({ bytesSent: payload.length });
    };
    socket.setTimeout(timeoutMs);
    socket.once('timeout', () => finish(new Error(`Printer timed out at ${host}:${port}`)));
    socket.once('error', (err) => finish(new Error(`Printer error (${host}:${port}): ${err.message}`)));
    socket.connect(Number(port) || 9100, String(host).trim(), () => {
      socket.write(payload, (writeErr) => {
        if (writeErr) return finish(writeErr);
        socket.end(() => finish(null));
      });
    });
  });
}
