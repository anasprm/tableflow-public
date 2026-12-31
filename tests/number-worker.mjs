import { parentPort, workerData } from 'node:worker_threads';
import { generateInvoiceNo, generateOrderNo } from '../server/db.js';

try {
  const value = workerData.kind === 'invoice'
    ? generateInvoiceNo(workerData.restaurantId)
    : generateOrderNo(workerData.restaurantId);
  parentPort.postMessage({ value });
} catch (err) {
  parentPort.postMessage({ error: err.message });
}
