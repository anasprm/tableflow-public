import { db, initSchema, generateQrToken, generatePaymentToken, recalculateBill, round2 } from './db.js';
import { hashPassword, dateAfterUtcDays } from './auth.js';
import crypto from 'node:crypto';

function pad(n) {
  return String(n).padStart(2, '0');
}

function toSqlDateTime(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function seededRand(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function seedIfEmpty() {
  initSchema();
  const existing = db.prepare('SELECT COUNT(*) as c FROM restaurants').get();
  if (existing.c > 0) return;

  console.log('Seeding demo restaurant workspace: Harbour Road Kitchen...');

  const restResult = db.prepare(`
    INSERT INTO restaurants (
      name, slug, tagline, cuisine, address, phone, email,
      currency, currency_symbol, tax_rate, tax_label, split_tax,
      service_charge_rate, delivery_fee, free_delivery_min,
      upi_id, upi_name, accent_color, monthly_target, plan,
      logo_emoji, open_hours
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'Harbour Road Kitchen',
    'harbour-road-kitchen',
    'Coastal & North Indian dining, takeaway and delivery',
    'Coastal & North Indian',
    '42 MG Road, Fort Kochi, Kerala 682001',
    '+91 98470 42110',
    'hello@harbourroadkitchen.in',
    'INR',
    '₹',
    5,
    'GST',
    1,
    0,
    49,
    499,
    'harbourroad@okaxis',
    'Harbour Road Kitchen',
    '#c2410c',
    450000,
    'pro',
    '',
    '11:30 AM – 11:00 PM'
  );
  const rid = Number(restResult.lastInsertRowid);
  const trialStartedAt = new Date();
  db.prepare(`
    UPDATE restaurants
    SET licence_id = ?, billing_cycle = 'trial', licence_started_at = ?, licence_expires_at = ?
    WHERE id = ?
  `).run(crypto.randomUUID(), trialStartedAt.toISOString(), dateAfterUtcDays(7, trialStartedAt), rid);

  // Staff users
  const demoPass = hashPassword('demo1234');
  const insertUser = db.prepare(`
    INSERT INTO users (restaurant_id, name, email, password_hash, role, pin)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertUser.run(rid, 'Lakshmi Nair', 'owner@harbourroad.in', demoPass, 'owner', '1111');
  insertUser.run(rid, 'Deepak Menon', 'manager@harbourroad.in', demoPass, 'manager', '2222');
  insertUser.run(rid, 'Suresh Babu', 'kitchen@harbourroad.in', demoPass, 'kitchen', '3333');
  insertUser.run(rid, 'Divya Krishnan', 'waiter@harbourroad.in', demoPass, 'waiter', '4444');
  insertUser.run(rid, 'Kiran Thomas', 'cashier@harbourroad.in', demoPass, 'cashier', '5555');

  // Dining Tables
  const tableData = [
    ['T-01', 'Window Table 1', 'Main Hall', 2],
    ['T-02', 'Center Table 2', 'Main Hall', 4],
    ['T-03', 'Corner Table 3', 'Main Hall', 4],
    ['T-04', 'Counter Table 4', 'Main Hall', 6],
    ['T-05', 'Family Table 5', 'Main Hall', 6],
    ['T-06', 'Garden Table 6', 'Patio', 2],
    ['T-07', 'Patio Table 7', 'Patio', 4],
    ['T-08', 'Patio Table 8', 'Patio', 4],
    ['T-09', 'Terrace Table 9', 'Rooftop', 6],
    ['T-10', 'Terrace Table 10', 'Rooftop', 8],
  ];
  const tableIds = {};
  const insertTable = db.prepare(`
    INSERT INTO dining_tables (restaurant_id, code, name, zone, capacity, status, qr_token)
    VALUES (?, ?, ?, ?, ?, 'available', ?)
  `);
  for (const [code, name, zone, cap] of tableData) {
    const res = insertTable.run(rid, code, name, zone, cap, generateQrToken());
    tableIds[code] = Number(res.lastInsertRowid);
  }

  // Categories
  const categories = [
    ['Starters', 'Grilled and pan-fried starters', 'Flame', 1],
    ['Mains', 'Curries and gravies', 'Utensils', 2],
    ['Biryani & Rice', 'Biryani, ghee rice and fried rice', 'Soup', 3],
    ['Breads', 'Naan, parotta and appam', 'Cookie', 4],
    ['Drinks', 'Coolers, lassi and cold coffee', 'CupSoda', 5],
    ['Desserts', 'Cakes and puddings', 'IceCreamBowl', 6],
  ];
  const catIds = {};
  const insertCat = db.prepare(`
    INSERT INTO menu_categories (restaurant_id, name, description, icon, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const [name, desc, icon, order] of categories) {
    const res = insertCat.run(rid, name, desc, icon, order);
    catIds[name] = Number(res.lastInsertRowid);
  }

  // Menu Items (name, cat, desc, price, cost, dietary, spicy, bestseller, prep, stock, modifiers, image)
  const items = [
    ['Chilli Lotus Stem', 'Starters', 'Crisp lotus stem tossed in honey-chilli sauce and sesame.', 290, 92, 'vegan', 1, 1, 10, null,
      [{ name: 'Extra Spicy', price: 0 }, { name: 'Garlic Dip', price: 40 }],
      'https://images.unsplash.com/photo-1541014741259-de529411b96a?w=600&q=80'],
    ['Pepper Chicken', 'Starters', 'Chicken pan-fried with crushed black pepper and curry leaves.', 380, 145, 'non_veg', 1, 1, 14, null,
      [{ name: 'Extra Roasted Pepper', price: 30 }, { name: 'Mint Dip', price: 35 }],
      'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=600&q=80'],
    ['Paneer Tikka', 'Starters', 'Grilled cottage cheese cubes with mint chutney and onion.', 340, 118, 'veg', 0, 1, 12, null,
      [{ name: 'Extra Mint Chutney', price: 25 }, { name: 'Cheese Topping', price: 60 }],
      'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=600&q=80'],
    ['Squid Ghee Roast', 'Starters', 'Squid cooked in ghee and roasted red chilli paste.', 460, 190, 'non_veg', 1, 0, 15, 14,
      [{ name: 'Less Spicy', price: 0 }, { name: 'Add 2 Mini Appams', price: 80 }],
      'https://images.unsplash.com/photo-1559847844-5315695dadae?w=600&q=80'],
    ['Sev Puri', 'Starters', 'Crisp puris topped with potato, mango salsa and chutneys.', 260, 88, 'veg', 0, 0, 8, null,
      [{ name: 'Extra Sev', price: 20 }],
      'https://images.unsplash.com/photo-1626132647523-66f5bf380027?w=600&q=80'],

    ['Butter Chicken', 'Mains', 'Grilled chicken in spiced tomato and butter gravy.', 490, 175, 'non_veg', 0, 1, 18, null,
      [{ name: 'Extra Butter', price: 30 }, { name: 'Add Garlic Naan', price: 95 }],
      'https://images.unsplash.com/photo-1588166524941-3bf61a9c41db?w=600&q=80'],
    ['Fish Moilee', 'Mains', 'Kingfish cooked in mild coconut milk, ginger and green chilli.', 540, 215, 'non_veg', 0, 1, 20, 9,
      [{ name: 'Add 2 Appams', price: 80 }, { name: 'Extra Gravy', price: 60 }],
      'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=600&q=80'],
    ['Dal Makhani', 'Mains', 'Whole black lentils cooked with butter and cream.', 390, 95, 'veg', 0, 1, 10, null,
      [{ name: 'No Onion / Garlic', price: 0 }, { name: 'Extra Cream', price: 30 }],
      'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=600&q=80'],
    ['Cauliflower Korma', 'Mains', 'Roasted cauliflower in cashew and cardamom curry.', 410, 120, 'vegan', 0, 0, 16, null,
      [{ name: 'Add Herb Rice', price: 110 }],
      'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=600&q=80'],
    ['Kerala Beef Fry', 'Mains', 'Beef sautéed with shallots, coconut pieces and black pepper.', 520, 225, 'non_veg', 1, 0, 18, 12,
      [{ name: 'Extra Coconut', price: 35 }],
      'https://images.unsplash.com/photo-1606491956689-2ea866880c84?w=600&q=80'],

    ['Chicken Biryani', 'Biryani & Rice', 'Chicken cooked with Kaima rice, fried onions and raita.', 440, 155, 'non_veg', 1, 1, 15, null,
      [{ name: 'Add Boiled Egg', price: 35 }, { name: 'Extra Raita', price: 40 }, { name: 'Extra Masala', price: 50 }],
      'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=600&q=80'],
    ['Jackfruit Biryani', 'Biryani & Rice', 'Tender jackfruit layered with spiced basmati rice and mint.', 380, 125, 'veg', 0, 0, 15, 7,
      [{ name: 'Extra Raita', price: 40 }, { name: 'No Ghee', price: 0 }],
      'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=600&q=80'],
    ['Garlic Fried Rice', 'Biryani & Rice', 'Wok-fried rice with toasted garlic and mixed vegetables.', 290, 75, 'vegan', 0, 0, 11, null,
      [{ name: 'Add Fried Egg', price: 40 }, { name: 'Add Chilli Paneer', price: 110 }],
      'https://images.unsplash.com/photo-1603133872878-684f208fb84b?w=600&q=80'],
    ['Ghee Rice & Dal', 'Biryani & Rice', 'Ghee rice served with yellow dal tadka and papadam.', 310, 82, 'veg', 0, 0, 10, null,
      [{ name: 'Extra Papadam', price: 25 }],
      'https://images.unsplash.com/photo-1516684732162-798a0062be99?w=600&q=80'],

    ['Garlic Naan', 'Breads', 'Tandoor flatbread brushed with garlic butter.', 95, 22, 'veg', 0, 1, 6, null,
      [{ name: 'Extra Butter', price: 20 }, { name: 'Cheese Stuffing', price: 55 }],
      'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=600&q=80'],
    ['Coin Parotta (2 pcs)', 'Breads', 'Flaky layered griddle parottas.', 90, 20, 'veg', 0, 1, 7, null,
      [{ name: 'Add 1 Parotta', price: 45 }],
      'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=600&q=80'],
    ['Appam (2 pcs)', 'Breads', 'Rice and coconut hoppers with crisp edges.', 80, 18, 'vegan', 0, 0, 6, null,
      [{ name: 'Egg Appam', price: 45 }],
      'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=600&q=80'],

    ['Kokum Cooler', 'Drinks', 'Kokum syrup with lime and chilled soda.', 180, 38, 'vegan', 0, 1, 4, null,
      [{ name: 'Less Ice', price: 0 }, { name: 'Salt Rim', price: 0 }],
      'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=600&q=80'],
    ['Passionfruit Mojito', 'Drinks', 'Fresh passionfruit, mint, lime and soda.', 190, 44, 'vegan', 1, 0, 4, null,
      [{ name: 'No Chilli', price: 0 }],
      'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?w=600&q=80'],
    ['Cold Brew Tonic', 'Drinks', 'Chilled black coffee poured over citrus tonic water.', 210, 52, 'vegan', 0, 1, 3, null,
      [{ name: 'Vanilla Syrup', price: 30 }, { name: 'Oat Milk', price: 45 }],
      'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=600&q=80'],
    ['Mango Lassi', 'Drinks', 'Blended mango and thick yogurt.', 170, 46, 'veg', 0, 0, 4, null,
      [{ name: 'Extra Nuts', price: 25 }],
      'https://images.unsplash.com/photo-1546173159-315724a31696?w=600&q=80'],

    ['Cardamom Milk Cake', 'Desserts', 'Sponge cake soaked in cardamom milk and cream.', 280, 72, 'egg', 0, 1, 5, 10,
      [{ name: 'Extra Cream', price: 40 }],
      'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?w=600&q=80'],
    ['Chocolate Lava Cake', 'Desserts', 'Warm chocolate cake with coffee ice cream.', 310, 88, 'egg', 0, 0, 9, null,
      [{ name: 'Extra Scoop', price: 75 }],
      'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?w=600&q=80'],
    ['Coconut Panna Cotta', 'Desserts', 'Chilled coconut cream topped with jaggery caramel.', 240, 62, 'vegan', 0, 0, 5, 3,
      [{ name: 'Toasted Almonds', price: 30 }],
      'https://images.unsplash.com/photo-1488477181946-6428a0291777?w=600&q=80'],
  ];

  const menuItemMap = {};
  const insertItem = db.prepare(`
    INSERT INTO menu_items (
      restaurant_id, category_id, name, description, price, cost_price,
      dietary, is_spicy, is_bestseller, prep_minutes, stock_count, modifiers_json, image_url, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  items.forEach(([name, cat, desc, price, cost, dietary, spicy, best, prep, stock, mods, img], idx) => {
    const res = insertItem.run(
      rid,
      catIds[cat],
      name,
      desc,
      price,
      cost,
      dietary,
      spicy,
      best,
      prep,
      stock,
      JSON.stringify(mods || []),
      img,
      idx + 1
    );
    menuItemMap[name] = { id: Number(res.lastInsertRowid), name, price, cost };
  });

  // Promos
  const insertPromo = db.prepare(`
    INSERT INTO promos (restaurant_id, code, type, value, min_order, max_discount, channel, usage_count, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  insertPromo.run(rid, 'WELCOME15', 'percent', 15, 400, 200, 'all', 42);
  insertPromo.run(rid, 'FLAT100', 'flat', 100, 699, null, 'delivery', 28);
  insertPromo.run(rid, 'FREEDEL', 'flat', 49, 299, 49, 'delivery', 19);

  // Historical Paid Bills across the past 12 months (rich monthly revenue data!)
  const rand = seededRand(20261228);
  const allItems = Object.values(menuItemMap);
  const now = new Date();
  let invoiceSeq = 1;
  let orderSeq = 1;

  const insertBill = db.prepare(`
    INSERT INTO bills (
      restaurant_id, invoice_no, channel, table_id, customer_name, customer_phone, customer_address,
      status, subtotal, discount_type, discount_value, discount_amount, discount_label,
      tax_amount, apply_service_charge, service_charge, delivery_fee, tip_amount,
      total_amount, paid_amount, payment_method, guest_count, opened_at, closed_at, payment_token
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertOrder = db.prepare(`
    INSERT INTO orders (
      restaurant_id, order_no, bill_id, channel, source, table_id,
      customer_name, customer_phone, customer_address, delivery_status, kitchen_status,
      created_at, updated_at, ready_at, served_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertOrderItem = db.prepare(`
    INSERT INTO order_items (
      order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, cost_price, quantity, modifiers_json, item_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)
  `);
  const insertPayment = db.prepare(`
    INSERT INTO bill_payments (bill_id, restaurant_id, amount, method, reference, paid_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const sampleCustomers = [
    ['Karthik Subramanian', '+91 98471 10203', 'Panampilly Nagar, Kochi'],
    ['Divya Krishnan', '+91 94460 88211', 'Marine Drive, Ernakulam'],
    ['Nikhil Thomas', '+91 98950 55412', 'Edappally Toll, Kochi'],
    ['Shreya Varma', '+91 97451 22904', 'Kakkanad Infopark Rd'],
    ['Faisal Rahman', '+91 98462 77310', 'Vyttila Hub, Kochi'],
    ['Priya Joseph', '+91 99470 33198', 'Kadavanthra, Kochi'],
    ['Aditya Rao', '+91 98455 61209', 'Fort Kochi Beach Rd'],
    ['Neha Mathews', '+91 96330 44812', 'Kaloor Stadium Link'],
  ];

  const tableCodes = Object.keys(tableIds);
  const channels = ['dine_in', 'dine_in', 'dine_in', 'delivery', 'delivery', 'pickup'];
  const payMethods = ['upi_qr', 'upi_qr', 'upi_qr', 'card', 'card', 'cash', 'online'];
  const peakHours = [12, 13, 13, 14, 18, 19, 19, 20, 20, 20, 21, 21, 22];

  const customerStats = new Map();
  db.exec('BEGIN TRANSACTION;');
  try {

  for (let mOffset = 11; mOffset >= 0; mOffset--) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - mOffset, 1);
    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const maxDay = mOffset === 0 ? Math.max(1, now.getDate() - 1) : daysInMonth;

    // Growth curve: 10-table restaurant (~125-185 orders/mo -> ₹2.8L-₹4.3L/mo revenue)
    const growthMultiplier = 0.72 + (11 - mOffset) * 0.036;
    const baseOrders = Math.round((130 + rand() * 24) * growthMultiplier);
    const monthOrders = mOffset === 0 ? Math.max(85, Math.round((baseOrders * maxDay) / daysInMonth)) : baseOrders;

    for (let i = 0; i < monthOrders; i++) {
      const day = Math.min(maxDay, Math.max(1, Math.floor(rand() * maxDay) + 1));
      const hour = peakHours[Math.floor(rand() * peakHours.length)];
      const minute = Math.floor(rand() * 55);
      const opened = new Date(year, month, day, hour, minute, 0);
      const closed = new Date(opened.getTime() + (35 + Math.floor(rand() * 40)) * 60000);
      const ready = new Date(opened.getTime() + (12 + Math.floor(rand() * 14)) * 60000);
      const served = new Date(ready.getTime() + (3 + Math.floor(rand() * 8)) * 60000);

      const channel = channels[Math.floor(rand() * channels.length)];
      const isDineIn = channel === 'dine_in';
      const isDelivery = channel === 'delivery';
      const cust = sampleCustomers[Math.floor(rand() * sampleCustomers.length)];
      const tCode = isDineIn ? tableCodes[Math.floor(rand() * tableCodes.length)] : null;
      const tId = tCode ? tableIds[tCode] : null;
      const guests = isDineIn ? 2 + Math.floor(rand() * 4) : 1;

      // Pick 2–5 items per bill
      const itemCount = 2 + Math.floor(rand() * 4);
      const picked = [];
      let subtotal = 0;
      for (let j = 0; j < itemCount; j++) {
        const it = allItems[Math.floor(rand() * allItems.length)];
        const qty = 1 + (rand() > 0.65 ? 1 : 0);
        picked.push({ ...it, qty });
        subtotal += it.price * qty;
      }
      subtotal = round2(subtotal);

      // Scale historical order count for realistic monthly sales volume
      const discountType = rand() > 0.8 ? 'percent' : 'flat';
      const discountValue = discountType === 'percent' ? 10 : rand() > 0.82 ? 100 : 0;
      const discountAmount =
        discountType === 'percent'
          ? round2(subtotal * (discountValue / 100))
          : round2(Math.min(subtotal, discountValue));
      const taxable = Math.max(0, round2(subtotal - discountAmount));
      const taxAmount = round2(taxable * 0.05);
      const serviceCharge = 0;
      const deliveryFee = isDelivery && taxable < 499 ? 49 : 0;
      const tipAmount = isDineIn && rand() > 0.65 ? [50, 100, 150][Math.floor(rand() * 3)] : 0;
      const totalAmount = round2(taxable + taxAmount + serviceCharge + deliveryFee + tipAmount);

      const method = isDelivery
        ? rand() > 0.35
          ? 'upi_qr'
          : 'online'
        : payMethods[Math.floor(rand() * payMethods.length)];

      const ym = `${String(year).slice(-2)}${pad(month + 1)}`;
      const invNo = `INV-${ym}-${String(invoiceSeq++).padStart(4, '0')}`;
      const ordNo = `KOT-${orderSeq++}`;

      const billRes = insertBill.run(
        rid,
        invNo,
        channel,
        tId,
        isDineIn && rand() > 0.4 ? 'Walk-in Guest' : cust[0],
        isDineIn && rand() > 0.65 ? '' : cust[1],
        isDelivery ? cust[2] : '',
        'paid',
        subtotal,
        discountType,
        discountValue,
        discountAmount,
        discountAmount > 0 ? (discountType === 'percent' ? '10% Promo' : 'FLAT100') : '',
        taxAmount,
        0,
        serviceCharge,
        deliveryFee,
        tipAmount,
        totalAmount,
        totalAmount,
        method,
        guests,
        toSqlDateTime(opened),
        toSqlDateTime(closed),
        generatePaymentToken()
      );
      const bId = Number(billRes.lastInsertRowid);

      const ordRes = insertOrder.run(
        rid,
        ordNo,
        bId,
        channel,
        isDineIn ? (rand() > 0.45 ? 'qr_menu' : 'pos') : isDelivery ? 'online_delivery' : 'online_pickup',
        tId,
        isDineIn ? 'Walk-in Guest' : cust[0],
        isDelivery ? cust[1] : '',
        isDelivery ? cust[2] : '',
        isDineIn ? null : 'delivered',
        'served',
        toSqlDateTime(opened),
        toSqlDateTime(served),
        toSqlDateTime(ready),
        toSqlDateTime(served)
      );
      const oId = Number(ordRes.lastInsertRowid);

      for (const p of picked) {
        insertOrderItem.run(oId, bId, rid, p.id, p.name, p.price, p.cost, p.qty, 'served', toSqlDateTime(opened));
      }
      insertPayment.run(bId, rid, totalAmount, method, `${method.toUpperCase()}-${bId}`, toSqlDateTime(closed));

      // Aggregate customer stats
      if (!isDineIn || rand() > 0.6) {
        const key = cust[1];
        const prev = customerStats.get(key) || { name: cust[0], phone: cust[1], address: cust[2], count: 0, spent: 0, last: opened };
        prev.count += 1;
        prev.spent = round2(prev.spent + totalAmount);
        if (opened > prev.last) prev.last = opened;
        customerStats.set(key, prev);
      }
    }

    // Monthly expenses for last 12 months
    const monthStr = `${year}-${pad(month + 1)}`;
    const insertExp = db.prepare(`
      INSERT INTO expenses (restaurant_id, month, expense_date, category, description, amount)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertExp.run(rid, monthStr, `${monthStr}-01`, 'rent', 'Restaurant rent & maintenance', 42000);
    insertExp.run(rid, monthStr, `${monthStr}-05`, 'payroll', 'Kitchen, service & floor staff salaries', Math.round(68000 + (11 - mOffset) * 1200));
    insertExp.run(rid, monthStr, `${monthStr}-12`, 'ingredients', 'Fresh produce, seafood, dairy & dry spices', Math.round((34000 + rand() * 8000) * growthMultiplier));
    insertExp.run(rid, monthStr, `${monthStr}-18`, 'utilities', 'Electricity, cooking gas & internet', Math.round(11500 + rand() * 2500));
    insertExp.run(rid, monthStr, `${monthStr}-22`, 'delivery_ops', 'Eco packaging boxes & local rider payouts', Math.round(6500 + rand() * 3000));
    if (mOffset % 2 === 0) {
      insertExp.run(rid, monthStr, `${monthStr}-14`, 'marketing', 'Instagram reels & local dining promos', 4500);
    }
  }

  // Insert aggregated customers
  const insertCustomer = db.prepare(`
    INSERT INTO customers (restaurant_id, name, phone, email, address, order_count, total_spent, last_order_at)
    VALUES (?, ?, ?, '', ?, ?, ?, ?)
  `);
  for (const c of customerStats.values()) {
    insertCustomer.run(rid, c.name, c.phone, c.address, c.count, c.spent, toSqlDateTime(c.last));
  }
  db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  // --- LIVE ACTIVE SHIFT DATA (Today right now!) ---
  const minsAgo = (m) => toSqlDateTime(new Date(Date.now() - m * 60000));
  const ymNow = `${String(now.getFullYear()).slice(-2)}${pad(now.getMonth() + 1)}`;

  // Helper to create live open bill + orders + update table
  function createLiveScenario({ tableCode, channel, source, status, billRequested, guests, customerName, phone, address, instructions, deliveryStatus, kitchenStatus, minutesAgo, dishList, notes = '' }) {
    const tId = tableCode ? tableIds[tableCode] : null;
    const invNo = `INV-${ymNow}-${String(invoiceSeq++).padStart(4, '0')}`;
    const ordNo = `KOT-${orderSeq++}`;
    const openedAt = minsAgo(minutesAgo);

    const bRes = db.prepare(`
      INSERT INTO bills (
        restaurant_id, invoice_no, channel, table_id, customer_name, customer_phone, customer_address,
        status, delivery_fee, guest_count, opened_at, bill_requested_at, notes, payment_token
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rid,
      invNo,
      channel,
      tId,
      customerName || 'Walk-in Guest',
      phone || '',
      address || '',
      status,
      channel === 'delivery' ? 49 : 0,
      guests || 1,
      openedAt,
      billRequested ? minsAgo(2) : null,
      notes,
      generatePaymentToken()
    );
    const bId = Number(bRes.lastInsertRowid);

    const oRes = db.prepare(`
      INSERT INTO orders (
        restaurant_id, order_no, bill_id, channel, source, table_id,
        customer_name, customer_phone, customer_address, delivery_instructions,
        delivery_status, kitchen_status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rid,
      ordNo,
      bId,
      channel,
      source,
      tId,
      customerName || 'Walk-in Guest',
      phone || '',
      address || '',
      instructions || '',
      deliveryStatus || null,
      kitchenStatus,
      notes,
      openedAt,
      openedAt
    );
    const oId = Number(oRes.lastInsertRowid);

    const itemStatus = kitchenStatus === 'served' ? 'served' : kitchenStatus === 'ready' ? 'ready' : kitchenStatus === 'preparing' ? 'preparing' : 'pending';
    for (const [dishName, qty, itemNote = ''] of dishList) {
      const m = menuItemMap[dishName];
      if (!m) continue;
      db.prepare(`
        INSERT INTO order_items (
          order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, cost_price, quantity, modifiers_json, notes, item_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)
      `).run(oId, bId, rid, m.id, m.name, m.price, m.cost, qty, itemNote, itemStatus, openedAt);
    }

    recalculateBill(bId);

    if (tId) {
      db.prepare(`
        UPDATE dining_tables
        SET status = ?, active_bill_id = ?, current_guests = ?, seated_at = ?
        WHERE id = ?
      `).run(billRequested ? 'billing' : 'occupied', bId, guests || 2, openedAt, tId);
    }
    return { bId, oId, tId };
  }

  // Active Dine-In T-01 (New QR order just arrived!)
  const t1 = createLiveScenario({
    tableCode: 'T-01',
    channel: 'dine_in',
    source: 'qr_menu',
    status: 'open',
    guests: 2,
    customerName: 'Sneha & Kabir',
    kitchenStatus: 'new',
    minutesAgo: 3,
    dishList: [
      ['Chilli Lotus Stem', 1, 'Extra crispy'],
      ['Paneer Tikka', 1],
      ['Kokum Cooler', 2],
    ],
    notes: 'Ordered via table QR menu',
  });

  // Active Dine-In T-02 (Preparing in kitchen)
  const t2 = createLiveScenario({
    tableCode: 'T-02',
    channel: 'dine_in',
    source: 'pos',
    status: 'open',
    guests: 4,
    customerName: 'Walk-in Guest',
    kitchenStatus: 'preparing',
    minutesAgo: 14,
    dishList: [
      ['Pepper Chicken', 1],
      ['Butter Chicken', 2, 'Mild spice'],
      ['Garlic Naan', 4],
      ['Cold Brew Tonic', 2],
    ],
  });

  // Active Dine-In T-04 (Food served, customer REQUESTED BILL — ready to show Payment QR!)
  const t4 = createLiveScenario({
    tableCode: 'T-04',
    channel: 'dine_in',
    source: 'qr_menu',
    status: 'pending_payment',
    billRequested: true,
    guests: 5,
    customerName: 'Ramesh Family',
    kitchenStatus: 'served',
    minutesAgo: 46,
    dishList: [
      ['Squid Ghee Roast', 1],
      ['Fish Moilee', 1],
      ['Chicken Biryani', 2],
      ['Coin Parotta (2 pcs)', 2],
      ['Cardamom Milk Cake', 2],
      ['Mango Lassi', 3],
    ],
    notes: 'Requested QR payment at table',
  });

  // Active Online Delivery #1 (Preparing in kitchen)
  createLiveScenario({
    channel: 'delivery',
    source: 'online_delivery',
    status: 'pending_payment',
    customerName: 'Karthik Subramanian',
    phone: '+91 98471 10203',
    address: 'Flat 6B, Coral Heights, Panampilly Nagar',
    instructions: 'Ring bell once',
    deliveryStatus: 'preparing',
    kitchenStatus: 'preparing',
    minutesAgo: 11,
    dishList: [
      ['Chicken Biryani', 2],
      ['Dal Makhani', 1],
      ['Garlic Naan', 2],
    ],
  });

  // Active Online Delivery #2 (Just received — New!)
  createLiveScenario({
    channel: 'delivery',
    source: 'online_delivery',
    status: 'open',
    customerName: 'Divya Krishnan',
    phone: '+91 94460 88211',
    address: '14 Harbour View, Marine Drive',
    instructions: 'No plastic cutlery',
    deliveryStatus: 'pending',
    kitchenStatus: 'new',
    minutesAgo: 2,
    dishList: [
      ['Cauliflower Korma', 1],
      ['Appam (2 pcs)', 2],
      ['Coconut Panna Cotta', 1],
    ],
  });

  // Active Online Pickup (Ready on counter)
  createLiveScenario({
    channel: 'pickup',
    source: 'online_pickup',
    status: 'pending_payment',
    customerName: 'Nikhil Thomas',
    phone: '+91 98950 55412',
    deliveryStatus: 'ready',
    kitchenStatus: 'ready',
    minutesAgo: 21,
    dishList: [
      ['Kerala Beef Fry', 1],
      ['Coin Parotta (2 pcs)', 2],
    ],
  });

  // Active Patio T-07 (Served round 1, still dining)
  createLiveScenario({
    tableCode: 'T-07',
    channel: 'dine_in',
    source: 'qr_menu',
    status: 'open',
    guests: 3,
    customerName: 'Meenakshi & Friends',
    kitchenStatus: 'ready',
    minutesAgo: 19,
    dishList: [
      ['Sev Puri', 2],
      ['Jackfruit Biryani', 1],
      ['Passionfruit Mojito', 2],
    ],
  });

  // Reserve T-09 for evening VIP
  db.prepare("UPDATE dining_tables SET status = 'reserved', current_guests = 6 WHERE id = ?").run(tableIds['T-09']);

  // Live Alerts
  const insertAlert = db.prepare(`
    INSERT INTO alerts (restaurant_id, table_id, bill_id, type, message, resolved, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);
  insertAlert.run(rid, t4.tId, t4.bId, 'request_bill', 'Table T-04 requested their bill (QR Payment)', minsAgo(2));
  insertAlert.run(rid, t1.tId, t1.bId, 'new_qr_order', 'New QR menu order from Table T-01 (3 items)', minsAgo(3));
  insertAlert.run(rid, t2.tId, t2.bId, 'call_waiter', 'Table T-02 asked for waiter assistance (water refill)', minsAgo(5));

  console.log('Seed completed successfully.');
}
