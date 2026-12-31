import { DatabaseSync } from 'node:sqlite';

const dbPath = process.env.DB_PATH;
if (!dbPath) {
  console.error('DB_PATH is required. Refusing to open a default database.');
  process.exit(2);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const all = (sql, params = []) => db.prepare(sql).all(...params);

const report = {
  mode: 'read-only',
  dbPath,
  integrity: all('PRAGMA integrity_check').map((row) => row.integrity_check),
  voidedBillRange: all(
    "SELECT invoice_no,status,void_reason,closed_at,total_amount FROM bills WHERE invoice_no BETWEEN 'INV-2612-1556' AND 'INV-2612-1559' ORDER BY invoice_no"
  ),
  kot755: all(
    "SELECT id,order_no,kitchen_status,delivery_status,created_at,updated_at FROM orders WHERE order_no='KOT-755'"
  ),
  staleOrders: all(
    "SELECT id,order_no,kitchen_status,delivery_status,created_at,updated_at,channel FROM orders WHERE order_no IN ('KOT-102','KOT-103','KOT-760','KOT-1002','KOT-1003','KOT-1004')"
  ),
  duplicateOrderNumberGroups: all(
    'SELECT order_no,count(*) AS record_count FROM orders GROUP BY order_no HAVING count(*)>1 ORDER BY record_count DESC,order_no'
  ),
};

report.ownerActions = [
  {
    item: 'INV-2612-1556 to INV-2612-1559',
    ownerOnly: true,
    reason: 'Missing or voided records require a verified backup; no repair or record creation was performed.',
  },
  {
    item: 'KOT-102/KOT-103',
    ownerOnly: true,
    reason: 'Stale status history requires audit/backup evidence before approval.',
  },
  {
    item: 'KOT-760/KOT-1002/KOT-1003/KOT-1004',
    ownerOnly: true,
    reason: 'Bulk Served identity and approval require the original audit log or verified backup.',
  },
];

console.log(JSON.stringify(report, null, 2));
