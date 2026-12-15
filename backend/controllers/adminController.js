const fs = require('fs');
const path = require('path');
const { supabase, isConfigured, pool, isPoolReady } = require('../config/supabase');
const {
  normalizeDoctorRecord,
  normalizeTherapistRecord,
  buildTherapyCatalog,
  sanitizePrice
} = require('../utils/catalogDefaults');
const {
  readPromotionsData,
  writePromotionsData,
  isPromotionCurrentlyValid,
  validatePromoCodeForScope
} = require('../utils/promotionsHelper');
const { readLogs: readWhatsappLogs } = require('../utils/whatsappService');

let pgCatalogColsReady = false;
async function ensurePgCatalogColumns() {
  if (!pool || !isPoolReady || !isPoolReady() || pgCatalogColsReady) return;
  try {
    await pool.query(`
      ALTER TABLE doctors
      ADD COLUMN IF NOT EXISTS registration_number VARCHAR(100),
      ADD COLUMN IF NOT EXISTS platform_cert_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS fee NUMERIC DEFAULT 499;
    `);
    await pool.query(`
      ALTER TABLE therapists
      ADD COLUMN IF NOT EXISTS registration_number VARCHAR(100),
      ADD COLUMN IF NOT EXISTS platform_cert_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS fee NUMERIC DEFAULT 799,
      ADD COLUMN IF NOT EXISTS therapy_catalog JSONB;
    `);
    await pool.query(`
      ALTER TABLE provider_accounts
      ADD COLUMN IF NOT EXISTS registration_number VARCHAR(100),
      ADD COLUMN IF NOT EXISTS platform_cert_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS fee NUMERIC;
    `);
    pgCatalogColsReady = true;
  } catch {
    // Non-fatal fallback
  }
}

const productsFilePath = path.join(__dirname, '../data/products.json');
const bookingsFilePath = path.join(__dirname, '../data/bookings.json');
const therapistBookingsFilePath = path.join(__dirname, '../data/therapist_bookings.json');
const ordersFilePath = path.join(__dirname, '../data/orders.json');
const usersFilePath = path.join(__dirname, '../data/users.json');
const accountsFilePath = path.join(__dirname, '../data/provider_accounts.json');
const doctorsFilePath = path.join(__dirname, '../data/doctors.json');
const therapistsFilePath = path.join(__dirname, '../data/therapists.json');

// Standard fallback doctor/therapist lists
const localDoctors = [
  { id: 101, name: "Dr. Vasudev Shashtri", specialty: "Nadi Pariksha & Pulse Diagnosis", rating: 4.9, experience: "22 years" },
  { id: 102, name: "Dr. Ananya Mishra", specialty: "Ayurvedic Skincare & Hair Care Expert", rating: 4.8, experience: "14 years" },
  { id: 103, name: "Dr. Raghavan Nair", specialty: "Panchakarma & Chronic Pain Specialist", rating: 4.9, experience: "18 years" }
];

const localTherapists = [
  { id: 201, name: "Vaidya Pradeep Sharma", specialty: "Panchakarma & Detox Specialist", rating: 4.9, experience: "25 years", therapies: ["Panchakarma", "Vamana", "Virechana", "Basti"] },
  { id: 202, name: "Vaidya Meera Kulkarni", specialty: "Abhyanga & Oil Therapy Expert", rating: 4.8, experience: "18 years", therapies: ["Abhyanga", "Shirodhara", "Pizhichil", "Elakizhi"] }
];

const readFileHelper = (filePath, defaultData = []) => {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 2));
    return defaultData;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (e) {
    return defaultData;
  }
};

const writeFileHelper = (filePath, data) => {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
};

// 1. GET /api/admin/stats — Comprehensive Revenue & Business Metrics
exports.getStats = async (req, res) => {
  try {
    const products = readFileHelper(productsFilePath);
    const bookings = readFileHelper(bookingsFilePath);
    const therapistBookings = readFileHelper(therapistBookingsFilePath);
    const orders = readFileHelper(ordersFilePath);

    // 1. Orders revenue (all received orders)
    const ordersRevenue = orders.reduce((sum, o) => sum + (parseFloat(o.total) || 0), 0);

    // 2. Doctor consultation fees received (₹499 each)
    const doctorRevenue = bookings.reduce((sum, b) => sum + (parseFloat(b.amount) || 499), 0);

    // 3. Therapist session fees received (₹799 each)
    const therapistRevenue = therapistBookings.reduce((sum, b) => sum + (parseFloat(b.amount) || 799), 0);

    // Total Grand Amount Received
    const totalRevenue = Math.round(ordersRevenue + doctorRevenue + therapistRevenue);

    return res.json({
      revenue: totalRevenue,
      totalRevenueReceived: totalRevenue,
      ordersRevenue: Math.round(ordersRevenue),
      doctorRevenue: Math.round(doctorRevenue),
      therapistRevenue: Math.round(therapistRevenue),
      ordersCount: orders.length,
      bookingsCount: bookings.length,
      therapistBookingsCount: therapistBookings.length,
      productsCount: products.length
    });
  } catch (error) {
    console.error('Error fetching admin stats:', error);
    res.status(500).json({ message: 'Error retrieving admin statistics: ' + error.message });
  }
};

// 2. GET /api/admin/bookings
exports.getBookings = async (req, res) => {
  try {
    const list = readFileHelper(bookingsFilePath);
    const formatted = list.map(b => ({
      id: b.id,
      doctorId: b.doctorId || b.doctor_id,
      doctorName: b.doctorName || b.doctor_name || 'Dr. Ayurvedic Specialist',
      doctorRegNo: b.doctorRegNo || b.doctorCertId || '',
      doctorCertId: b.doctorCertId || '',
      date: b.date,
      timeSlot: b.timeSlot || b.time_slot,
      patientName: b.patientName || b.patient_name,
      patientEmail: b.patientEmail || b.patient_email,
      patientPhone: b.patientPhone || '',
      symptom: b.symptom || 'General Consultation',
      amount: b.amount !== undefined ? b.amount : 499,
      promoCode: b.promoCode || '',
      paymentMethod: b.paymentMethod || 'UPI Direct',
      paymentStatus: b.paymentStatus || 'Paid',
      status: b.status || 'Scheduled',
      meetLink: b.meetLink || '',
      prescription: b.prescription || '',
      prescribedMedicines: b.prescribedMedicines || [],
      prescribedTherapies: b.prescribedTherapies || [],
      diagnosis: b.diagnosis || '',
      dosage: b.dosage || '',
      advice: b.advice || '',
      whatsappNotifications: b.whatsappNotifications || null,
      bookedAt: b.bookedAt || b.booked_at || new Date().toISOString()
    }));
    return res.json(formatted);
  } catch (error) {
    console.error('Error fetching doctor bookings:', error);
    res.status(500).json({ message: 'Error retrieving doctor bookings' });
  }
};

// 3. DELETE /api/admin/bookings/:id
exports.deleteBooking = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    if (!isConfigured) {
      let bookings = readFileHelper(bookingsFilePath);
      const initialLen = bookings.length;
      bookings = bookings.filter(b => b.id !== id);
      if (bookings.length === initialLen) return res.status(404).json({ message: 'Booking not found' });
      writeFileHelper(bookingsFilePath, bookings);
      return res.json({ success: true, message: 'Booking cancelled' });
    }

    const { error } = await supabase.from('bookings').delete().eq('id', id);
    if (error) throw error;
    res.json({ success: true, message: 'Booking cancelled successfully' });
  } catch (error) {
    console.error('Error deleting booking:', error);
    res.status(500).json({ message: 'Error cancelling booking' });
  }
};

// 4. GET /api/admin/therapist-bookings
exports.getTherapistBookings = async (req, res) => {
  try {
    const list = readFileHelper(therapistBookingsFilePath);
    const formatted = list.map(b => ({
      id: b.id,
      therapistId: b.therapistId || b.therapist_id,
      therapistName: b.therapistName || b.therapist_name || 'Vaidya Ayurvedic Therapist',
      therapistCertId: b.therapistCertId || '',
      therapistRegNo: b.therapistRegNo || '',
      therapistSnapshot: b.therapistSnapshot || null,
      date: b.date,
      timeSlot: b.timeSlot || b.time_slot,
      patientName: b.patientName || b.patient_name,
      patientEmail: b.patientEmail || b.patient_email,
      patientPhone: b.patientPhone || '',
      therapyType: b.therapyType || b.therapy_type || 'Panchakarma / Abhyanga',
      selectedTherapies: b.selectedTherapies || [],
      address: b.address || 'In-Clinic Session',
      amount: b.amount !== undefined ? b.amount : 799,
      promoCode: b.promoCode || '',
      paymentMethod: b.paymentMethod || 'UPI Direct',
      paymentStatus: b.paymentStatus || 'Paid',
      status: b.status || 'Confirmed',
      otpCode: b.otpCode || b.otp_code || '----',
      liveLocation: b.liveLocation || null,
      acceptedAt: b.acceptedAt || null,
      enRouteAt: b.enRouteAt || null,
      arrivedAt: b.arrivedAt || null,
      startedAt: b.startedAt || null,
      completedAt: b.completedAt || null,
      durationMinutes: b.durationMinutes || null,
      feedback: b.feedback || '',
      rating: b.rating || 5,
      patientRating: b.patientRating || null,
      patientFeedback: b.patientFeedback || '',
      whatsappNotifications: b.whatsappNotifications || null,
      bookedAt: b.bookedAt || b.booked_at || new Date().toISOString()
    }));
    return res.json(formatted);
  } catch (error) {
    console.error('Error fetching therapist bookings:', error);
    res.status(500).json({ message: 'Error retrieving therapist bookings' });
  }
};

// 5. DELETE /api/admin/therapist-bookings/:id
exports.deleteTherapistBooking = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    if (!isConfigured) {
      let bookings = readFileHelper(therapistBookingsFilePath);
      const initialLen = bookings.length;
      bookings = bookings.filter(b => b.id !== id);
      if (bookings.length === initialLen) return res.status(404).json({ message: 'Booking not found' });
      writeFileHelper(therapistBookingsFilePath, bookings);
      return res.json({ success: true, message: 'Therapist booking cancelled' });
    }

    const { error } = await supabase.from('therapist_bookings').delete().eq('id', id);
    if (error) throw error;
    res.json({ success: true, message: 'Therapist booking cancelled successfully' });
  } catch (error) {
    console.error('Error deleting therapist booking:', error);
    res.status(500).json({ message: 'Error cancelling therapist booking' });
  }
};

// 6. GET /api/admin/orders
exports.getOrders = async (req, res) => {
  try {
    const localOrders = readFileHelper(ordersFilePath, []);
    const byId = new Map();
    localOrders.forEach(o => byId.set(Number(o.id), o));

    if (isConfigured && supabase) {
      try {
        const { data: dbOrders, error } = await supabase
          .from('orders')
          .select('*')
          .order('ordered_at', { ascending: false });

        if (!error && Array.isArray(dbOrders)) {
          dbOrders.forEach(o => {
            const idNum = Number(o.id);
            const local = byId.get(idNum) || {};
            byId.set(idNum, {
              ...local,
              id: o.id,
              customerName: o.customer_name || local.customerName,
              customerEmail: o.customer_email || local.customerEmail,
              items: o.items || local.items || [],
              subtotal: parseFloat(o.subtotal || local.subtotal || 0),
              discount: parseFloat(o.discount || local.discount || 0),
              shipping: parseFloat(o.shipping || local.shipping || 0),
              total: parseFloat(o.total || local.total || 0),
              paymentMethod: local.paymentMethod || 'Online QR',
              paymentStatus: local.paymentStatus || 'Paid',
              paymentId: local.paymentId || '',
              cashCollectedAt: local.cashCollectedAt || null,
              status: local.status || o.status || 'Processing',
              orderedAt: o.ordered_at || local.orderedAt,
              shippingAddress: o.shipping_address || local.shippingAddress,
              shippingCity: o.shipping_city || local.shippingCity,
              shippingState: o.shipping_state || local.shippingState,
              shippingZip: o.shipping_zip || local.shippingZip,
              shippingPhone: o.shipping_phone || local.shippingPhone
            });
          });
        }
      } catch (sbErr) {
        console.warn('[Orders getOrders Supabase merge fallback]', sbErr.message);
      }
    }

    const merged = Array.from(byId.values()).sort((a, b) => new Date(b.orderedAt) - new Date(a.orderedAt));
    return res.json(merged);
  } catch (error) {
    console.error('Error fetching orders:', error);
    res.status(500).json({ message: 'Error retrieving orders list' });
  }
};

// 7. POST /api/admin/orders (Real checkout API)
exports.createOrder = async (req, res) => {
  try {
    const { 
      customerName, 
      customerEmail, 
      items, 
      subtotal, 
      discount, 
      shipping, 
      total,
      shippingAddress,
      shippingCity,
      shippingState,
      shippingZip,
      shippingPhone 
    } = req.body;

    if (!customerName || !customerEmail || !items || items.length === 0 || !shippingAddress || !shippingCity || !shippingState || !shippingZip || !shippingPhone) {
      return res.status(400).json({ message: 'Missing shipping details or cart items' });
    }

    const orderId = Date.now();

    const parsedSubtotal = Number(subtotal) || 0;
    const parsedDiscount = Number(discount || 0) || 0;
    const parsedShipping = Number(shipping || 0) || 0;
    const parsedTotal = Number(total) || Math.max(0, parsedSubtotal - parsedDiscount + parsedShipping);
    const payMethod = String(req.body.paymentMethod || 'UPI QR').trim();
    const isCod = payMethod.toLowerCase().includes('cash') || payMethod.toLowerCase().includes('cod');
    const finalPaymentId = req.body.paymentId || ((isCod ? 'COD-ORD-' : 'PAY-ORD-') + Math.random().toString(36).substring(2, 10).toUpperCase());
    const finalPaymentStatus = req.body.paymentStatus || (isCod ? 'Cash Due on Delivery' : 'Paid');

    // Always persist order locally first so checkout never fails on remote DB mismatch
    const orders = readFileHelper(ordersFilePath);
    const newOrder = {
      id: orderId,
      customerName: String(customerName).trim(),
      customerEmail: String(customerEmail).trim(),
      items,
      subtotal: parsedSubtotal,
      discount: parsedDiscount,
      shipping: parsedShipping,
      total: parsedTotal,
      paymentMethod: payMethod,
      paymentId: finalPaymentId,
      paymentStatus: finalPaymentStatus,
      status: "Processing",
      orderedAt: new Date().toISOString(),
      shippingAddress: String(shippingAddress).trim(),
      shippingCity: String(shippingCity).trim(),
      shippingState: String(shippingState).trim(),
      shippingZip: String(shippingZip).trim(),
      shippingPhone: String(shippingPhone).trim()
    };
    orders.push(newOrder);
    writeFileHelper(ordersFilePath, orders);

    // Optional non-fatal Supabase sync when configured
    if (isConfigured && supabase) {
      try {
        await supabase.from('orders').insert({
          id: orderId,
          customer_name: newOrder.customerName,
          customer_email: newOrder.customerEmail,
          items: newOrder.items,
          subtotal: newOrder.subtotal,
          discount: newOrder.discount,
          shipping: newOrder.shipping,
          total: newOrder.total,
          status: 'Pending',
          shipping_address: newOrder.shippingAddress,
          shipping_city: newOrder.shippingCity,
          shipping_state: newOrder.shippingState,
          shipping_zip: newOrder.shippingZip,
          shipping_phone: newOrder.shippingPhone
        });
      } catch (sbErr) {
        console.warn('[Supabase Sync order fallback]', sbErr.message);
      }
    }

    return res.status(201).json({ success: true, message: 'Order created successfully', order: newOrder });

  } catch (error) {
    console.error('Error creating order:', error);
    res.status(500).json({ message: 'Error saving checkout order' });
  }
};

// 8. PUT /api/admin/orders/:id/status
exports.updateOrderStatus = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { status, cashCollected } = req.body || {};
    if (!status && cashCollected !== true) {
      return res.status(400).json({ message: 'Status is required' });
    }

    const orders = readFileHelper(ordersFilePath, []);
    const order = orders.find(o => Number(o.id) === id);

    if (order) {
      const payStatLower = String(order.paymentStatus || '').toLowerCase();
      const payMethodLower = String(order.paymentMethod || '').toLowerCase();
      const isUnpaidCod =
        (payStatLower.includes('due') || payMethodLower.includes('cash') || payMethodLower.includes('cod')) &&
        !payStatLower.includes('collected') &&
        !payStatLower.includes('paid');

      if (status === 'Delivered' && isUnpaidCod && cashCollected !== true) {
        return res.status(400).json({
          success: false,
          message: `Collect Cash ₹${order.total || 0} before marking Cash on Delivery order as Delivered.`
        });
      }

      if (cashCollected === true) {
        order.paymentStatus = 'Cash Collected';
        order.cashCollectedAt = new Date().toISOString();
      }
      if (status) {
        order.status = status;
      }
      writeFileHelper(ordersFilePath, orders);
    }

    if (isConfigured && supabase && status) {
      try {
        await supabase.from('orders').update({ status }).eq('id', id);
      } catch (sbErr) {
        console.warn('[Supabase Sync order status fallback]', sbErr.message);
      }
    }

    if (!order && !isConfigured) {
      return res.status(404).json({ message: 'Order not found' });
    }

    return res.json({ success: true, message: 'Order status updated', order: order || { id, status } });
  } catch (error) {
    console.error('Error updating order status:', error);
    res.status(500).json({ message: 'Error updating order status' });
  }
};

// 9. Products CRUD (syncs PostgreSQL pool, Supabase REST, and local products.json together)
exports.createProduct = async (req, res) => {
  try {
    const { name, category, price, image, rating, reviewsCount, shortDescription, longDescription, isBestSeller, benefits, usageDirections, ingredients } = req.body;
    
    if (!name || !category || !price) {
      return res.status(400).json({ message: 'Product name, category, and price are required' });
    }

    const products = readFileHelper(productsFilePath, []);
    let maxLocalId = products.length > 0 ? Math.max(...products.map(p => Number(p.id) || 0)) : 10200;
    let maxDbId = 10200;

    if (pool) {
      try {
        const dbMax = await pool.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM products');
        if (dbMax.rows[0]) maxDbId = Number(dbMax.rows[0].max_id) || 0;
      } catch (e) {}
    } else if (isConfigured && supabase) {
      try {
        const { data: maxIdData } = await supabase.from('products').select('id').order('id', { ascending: false }).limit(1);
        if (maxIdData && maxIdData.length > 0) maxDbId = Number(maxIdData[0].id) || 0;
      } catch (e) {}
    }

    const nextId = Math.max(maxLocalId, maxDbId, 10200) + 1;
    const safeImage = (image && String(image).trim()) ? String(image).trim() : 'assets/vednidan-logo-clean.png';

    const newProduct = {
      id: nextId,
      name: String(name).trim(),
      category: String(category).trim(),
      price: parseFloat(price),
      originalPrice: Math.round(parseFloat(price) * 1.15),
      image: safeImage,
      rating: parseFloat(rating || 4.8),
      reviewsCount: parseInt(reviewsCount || 12),
      shortDescription: shortDescription || '',
      longDescription: longDescription || shortDescription || '',
      isBestSeller: !!isBestSeller,
      benefits: Array.isArray(benefits) ? benefits : [],
      usageDirections: usageDirections || '',
      ingredients: Array.isArray(ingredients) ? ingredients : []
    };

    // 1. Save to local JSON immediately (unshift so it is first)
    products.unshift(newProduct);
    writeFileHelper(productsFilePath, products);

    // 2. Sync to PostgreSQL pool directly if reachable
    if (pool) {
      try {
        await pool.query(
          `INSERT INTO products (id, name, category, price, image, rating, reviews_count, short_description, long_description, is_bestseller, benefits, usage_directions, ingredients)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name, category = EXCLUDED.category, price = EXCLUDED.price, image = EXCLUDED.image,
             short_description = EXCLUDED.short_description, long_description = EXCLUDED.long_description,
             is_bestseller = EXCLUDED.is_bestseller, benefits = EXCLUDED.benefits,
             usage_directions = EXCLUDED.usage_directions, ingredients = EXCLUDED.ingredients`,
          [
            newProduct.id, newProduct.name, newProduct.category, newProduct.price, newProduct.image,
            newProduct.rating, newProduct.reviewsCount, newProduct.shortDescription, newProduct.longDescription,
            newProduct.isBestSeller, newProduct.benefits, newProduct.usageDirections, newProduct.ingredients
          ]
        );
      } catch (poolErr) {
        console.warn('[Admin CreateProduct Pool Sync Notice]', poolErr.message);
      }
    }

    // 3. Also sync via Supabase REST if configured
    if (isConfigured && supabase) {
      try {
        await supabase.from('products').upsert({
          id: newProduct.id,
          name: newProduct.name,
          category: newProduct.category,
          price: newProduct.price,
          image: newProduct.image,
          rating: newProduct.rating,
          reviews_count: newProduct.reviewsCount,
          short_description: newProduct.shortDescription,
          long_description: newProduct.longDescription,
          is_bestseller: newProduct.isBestSeller,
          benefits: newProduct.benefits,
          usage_directions: newProduct.usageDirections,
          ingredients: newProduct.ingredients
        });
      } catch (sbErr) {}
    }

    res.status(201).json({ success: true, message: 'Product added successfully', product: newProduct });
  } catch (error) {
    console.error('Error creating product:', error);
    res.status(500).json({ message: 'Error adding new product' });
  }
};

exports.updateProduct = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const updates = req.body;

    const products = readFileHelper(productsFilePath, []);
    const index = products.findIndex(p => Number(p.id) === id);
    let updatedProduct = null;

    if (index !== -1) {
      products[index] = {
        ...products[index],
        ...updates,
        price: updates.price ? parseFloat(updates.price) : products[index].price,
        isBestSeller: updates.isBestSeller !== undefined ? !!updates.isBestSeller : products[index].isBestSeller
      };
      writeFileHelper(productsFilePath, products);
      updatedProduct = products[index];
    }

    const dbUpdates = {};
    if (updates.name) dbUpdates.name = updates.name;
    if (updates.category) dbUpdates.category = updates.category;
    if (updates.price) dbUpdates.price = parseFloat(updates.price);
    if (updates.image) dbUpdates.image = updates.image;
    if (updates.rating) dbUpdates.rating = parseFloat(updates.rating);
    if (updates.reviewsCount) dbUpdates.reviews_count = parseInt(updates.reviewsCount);
    if (updates.shortDescription !== undefined) dbUpdates.short_description = updates.shortDescription;
    if (updates.longDescription !== undefined) dbUpdates.long_description = updates.longDescription;
    if (updates.isBestSeller !== undefined) dbUpdates.is_bestseller = !!updates.isBestSeller;
    if (updates.benefits) dbUpdates.benefits = updates.benefits;
    if (updates.usageDirections !== undefined) dbUpdates.usage_directions = updates.usageDirections;
    if (updates.ingredients) dbUpdates.ingredients = updates.ingredients;

    if (pool && Object.keys(dbUpdates).length > 0) {
      try {
        const keys = Object.keys(dbUpdates);
        const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
        const vals = [...keys.map(k => dbUpdates[k]), id];
        const pgRes = await pool.query(`UPDATE products SET ${setClause} WHERE id = $${keys.length + 1} RETURNING *`, vals);
        if (pgRes.rows[0] && !updatedProduct) updatedProduct = pgRes.rows[0];
      } catch (poolErr) {}
    }

    if (isConfigured && supabase && Object.keys(dbUpdates).length > 0) {
      try {
        const { data: dbProduct } = await supabase.from('products').update(dbUpdates).eq('id', id).select('*').single();
        if (dbProduct && !updatedProduct) updatedProduct = dbProduct;
      } catch (sbErr) {}
    }

    if (!updatedProduct) return res.status(404).json({ message: 'Product not found' });
    res.json({ success: true, message: 'Product updated', product: updatedProduct });
  } catch (error) {
    console.error('Error updating product:', error);
    res.status(500).json({ message: 'Error updating product' });
  }
};

exports.deleteProduct = async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    let products = readFileHelper(productsFilePath, []);
    const prev = products.length;
    products = products.filter(p => Number(p.id) !== id);
    if (products.length !== prev) {
      writeFileHelper(productsFilePath, products);
    }

    if (pool) {
      try { await pool.query('DELETE FROM products WHERE id = $1', [id]); } catch (e) {}
    }
    if (isConfigured && supabase) {
      try { await supabase.from('products').delete().eq('id', id); } catch (e) {}
    }

    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Error deleting product:', error);
    res.status(500).json({ message: 'Error removing product' });
  }
};

// 10. NEW: GET /api/admin/users (Registered Customers list & Order aggregations — merges DB + local JSON)
exports.getUsersList = async (req, res) => {
  try {
    const localUsers = readFileHelper(usersFilePath, []);
    const localOrders = readFileHelper(ordersFilePath, []);
    const userByEmail = new Map();

    localUsers.forEach(u => {
      if (u && u.email) {
        userByEmail.set(u.email.toLowerCase().trim(), {
          id: u.id,
          name: u.name,
          phone: u.phone || '',
          phoneVerified: Boolean(u.phoneVerified),
          email: u.email,
          registeredAt: u.registeredAt
        });
      }
    });

    let orders = [...localOrders];

    if (isConfigured && supabase) {
      try {
        const { data: dbUsers } = await supabase.from('users').select('id, name, phone, phone_verified, email, registered_at');
        if (Array.isArray(dbUsers)) {
          dbUsers.forEach(u => {
            if (u && u.email) {
              const key = u.email.toLowerCase().trim();
              const existing = userByEmail.get(key) || {};
              userByEmail.set(key, {
                ...existing,
                id: u.id || existing.id,
                name: u.name || existing.name,
                phone: u.phone || existing.phone || '',
                phoneVerified: Boolean(u.phone_verified || existing.phoneVerified),
                email: u.email,
                registeredAt: u.registered_at || existing.registeredAt
              });
            }
          });
        }
        const { data: dbOrders } = await supabase.from('orders').select('id, customer_email, total');
        if (Array.isArray(dbOrders)) {
          dbOrders.forEach(o => {
            if (!orders.some(lo => Number(lo.id) === Number(o.id))) {
              orders.push(o);
            }
          });
        }
      } catch (dbErr) {
        console.warn('[Admin getUsersList DB merge fallback]', dbErr.message);
      }
    }

    const users = Array.from(userByEmail.values());

    // Aggregate statistics
    const userStats = users.map(user => {
      const userOrders = orders.filter(o => 
        (o.customerEmail || '').toLowerCase() === user.email.toLowerCase()
      );
      
      const totalSpend = userOrders.reduce((sum, o) => sum + parseFloat(o.total || o.total || 0), 0);

      return {
        id: user.id,
        name: user.name,
        phone: user.phone || '—',
        phoneVerified: Boolean(user.phoneVerified),
        email: user.email,
        registeredAt: user.registeredAt,
        ordersCount: userOrders.length,
        totalSpend: Math.round(totalSpend * 100) / 100
      };
    });

    // Sort users by spend descending
    userStats.sort((a, b) => b.totalSpend - a.totalSpend);
    res.json(userStats);

  } catch (error) {
    console.error('Error fetching admin users:', error);
    res.status(500).json({ message: 'Error loading user directories' });
  }
};

// 11. NEW: GET /api/admin/analytics (Monthly revenue and best sellers summary)
exports.getAnalytics = async (req, res) => {
  try {
    let orders = [];
    if (!isConfigured) {
      orders = readFileHelper(ordersFilePath);
    } else {
      const { data, error } = await supabase.from('orders').select('total, status, ordered_at, items');
      if (error) throw error;
      orders = data.map(o => ({
        total: parseFloat(o.total),
        status: o.status,
        orderedAt: o.ordered_at,
        items: o.items
      }));
    }

    const monthlyRevenue = {};
    const productSalesCount = {};

    orders.forEach(o => {
      const dateObj = new Date(o.orderedAt || o.ordered_at);
      if (isNaN(dateObj.getTime())) return;
      
      // Group by YYYY-MM
      const monthKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}`;
      
      // Sum revenue if Shipped or Delivered
      if (o.status === 'Delivered' || o.status === 'Shipped' || o.status === 'Pending') {
        monthlyRevenue[monthKey] = (monthlyRevenue[monthKey] || 0) + o.total;
      }

      // Count quantities of each item
      const itemsList = o.items || [];
      itemsList.forEach(item => {
        const name = item.name;
        const qty = parseInt(item.quantity || 1) || 1;
        productSalesCount[name] = (productSalesCount[name] || 0) + qty;
      });
    });

    // Format Monthly Revenue object to sorted list
    const revenueList = Object.keys(monthlyRevenue).map(month => ({
      month,
      revenue: Math.round(monthlyRevenue[month])
    })).sort((a, b) => b.month.localeCompare(a.month)); // Newest months first

    // Format Product Sales object to sorted list
    const salesList = Object.keys(productSalesCount).map(name => ({
      name,
      unitsSold: productSalesCount[name]
    })).sort((a, b) => b.unitsSold - a.unitsSold);

    res.json({
      revenueByMonth: revenueList,
      bestSellers: salesList
    });

  } catch (error) {
    console.error('Error fetching revenue analytics:', error);
    res.status(500).json({ message: 'Error retrieving analytics data' });
  }
};

// 12. Doctors CRUD
exports.getDoctors = async (req, res) => {
  try {
    let doctors = readFileHelper(doctorsFilePath, localDoctors);

    // Cross-merge with any registered provider accounts with role === 'doctor'
    const accounts = readFileHelper(accountsFilePath, []);
    accounts.filter(a => a.role === 'doctor').forEach(acc => {
      if (!doctors.some(d => d.id === acc.id || (d.email && acc.email && d.email.toLowerCase() === acc.email.toLowerCase()))) {
        doctors.push({
          id: acc.id,
          name: acc.name,
          email: acc.email,
          phone: acc.phone || '',
          qualification: acc.qualification || 'BAMS, Ayurvedic Physician',
          registrationNumber: acc.registrationNumber || '',
          platformCertId: acc.platformCertId || `VN-DOC-${acc.id}`,
          specialty: acc.specialty || 'General Ayurvedic Consultation',
          fee: acc.fee !== undefined ? acc.fee : 499,
          rating: acc.rating || 4.8,
          experience: acc.experience || '5 years',
          avatar: acc.avatar || 'assets/doctor_avatar.png'
        });
      }
    });

    res.json(doctors.map(normalizeDoctorRecord));
  } catch (e) {
    res.status(500).json({ message: 'Error fetching doctors' });
  }
};

exports.addDoctor = async (req, res) => {
  try {
    const { id, name, specialty, rating, experience, email, phone, qualification, registrationNumber, fee, password, meetLink } = req.body;
    if (!name || !specialty) return res.status(400).json({ message: 'Name and specialty are required' });

    const docId = id ? parseInt(id) : Date.now();
    const docEmail = (email && email.trim()) ? email.trim().toLowerCase() : `dr.${name.toLowerCase().replace(/[^a-z0-9]/g, '')}@vednidan.com`;
    const docPhone = (phone && phone.trim()) ? phone.trim() : '9876543210';
    const docQual = (qualification && qualification.trim()) ? qualification.trim() : 'BAMS, Ayurvedic Physician';
    const docRegNo = (registrationNumber && String(registrationNumber).trim()) ? String(registrationNumber).trim() : '';
    const platformCertId = `VN-DOC-${docId}`;
    const docFee = sanitizePrice(fee, 499);
    const docExp = experience || '10 years';
    const docRating = parseFloat(rating) || 4.8;
    const docMeetLink = meetLink ? String(meetLink).trim() : '';
    const plainPassword = (password && password.trim()) ? password.trim() : 'Password123';

    const newDoc = normalizeDoctorRecord({
      id: docId,
      name: name.trim(),
      email: docEmail,
      phone: docPhone,
      qualification: docQual,
      registrationNumber: docRegNo,
      platformCertId,
      meetLink: docMeetLink,
      fee: docFee,
      specialty: specialty.trim(),
      rating: docRating,
      experience: docExp,
      avatar: 'assets/doctor_avatar.png'
    });

    // Update local doctors.json
    const doctors = readFileHelper(doctorsFilePath, localDoctors);
    const existingIdx = doctors.findIndex(d => d.id === newDoc.id || (d.email && d.email.toLowerCase() === docEmail));
    if (existingIdx >= 0) {
      doctors[existingIdx] = { ...doctors[existingIdx], ...newDoc };
    } else {
      doctors.push(newDoc);
    }
    writeFileHelper(doctorsFilePath, doctors);

    // Auto-provision/sync provider account for Doctor portal login
    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(plainPassword, 10);
    const accounts = readFileHelper(accountsFilePath, []);
    const accIdx = accounts.findIndex(a => a.email.toLowerCase() === docEmail);
    const providerAccount = {
      id: newDoc.id,
      name: newDoc.name,
      email: docEmail,
      passwordHash,
      role: 'doctor',
      phone: docPhone,
      qualification: docQual,
      registrationNumber: docRegNo,
      platformCertId,
      fee: docFee,
      specialty: newDoc.specialty,
      experience: docExp,
      rating: docRating,
      status: 'active',
      createdAt: new Date().toISOString()
    };
    if (accIdx >= 0) {
      accounts[accIdx] = { ...accounts[accIdx], ...providerAccount };
    } else {
      accounts.push(providerAccount);
    }
    writeFileHelper(accountsFilePath, accounts);

    // Sync to PostgreSQL DB
    if (pool && isPoolReady && isPoolReady()) {
      try {
        await ensurePgCatalogColumns();
        await pool.query(`
          INSERT INTO doctors (id, name, email, phone, qualification, registration_number, platform_cert_id, fee, specialty, rating, experience)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, email = EXCLUDED.email, phone = EXCLUDED.phone,
            qualification = EXCLUDED.qualification, registration_number = EXCLUDED.registration_number,
            platform_cert_id = EXCLUDED.platform_cert_id, fee = EXCLUDED.fee,
            specialty = EXCLUDED.specialty, rating = EXCLUDED.rating, experience = EXCLUDED.experience
        `, [newDoc.id, newDoc.name, newDoc.email, newDoc.phone, newDoc.qualification, newDoc.registrationNumber, newDoc.platformCertId, newDoc.fee, newDoc.specialty, newDoc.rating, newDoc.experience]);

        await pool.query(`
          INSERT INTO provider_accounts (id, name, email, password_hash, role, specialty, qualification, registration_number, platform_cert_id, fee, experience, rating, phone, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, email = EXCLUDED.email, password_hash = EXCLUDED.password_hash,
            role = EXCLUDED.role, specialty = EXCLUDED.specialty, qualification = EXCLUDED.qualification,
            registration_number = EXCLUDED.registration_number, platform_cert_id = EXCLUDED.platform_cert_id,
            fee = EXCLUDED.fee, experience = EXCLUDED.experience, rating = EXCLUDED.rating, phone = EXCLUDED.phone, status = EXCLUDED.status
        `, [newDoc.id, newDoc.name, docEmail, passwordHash, 'doctor', newDoc.specialty, newDoc.qualification, newDoc.registrationNumber, newDoc.platformCertId, newDoc.fee, newDoc.experience, newDoc.rating, newDoc.phone, 'active']);
      } catch (dbErr) {
        console.warn('[Admin DB Sync addDoctor]', dbErr.message);
      }
    }

    return res.status(201).json({ success: true, doctor: newDoc });
  } catch (e) {
    console.error('Error adding doctor:', e);
    res.status(500).json({ message: 'Error saving doctor details' });
  }
};

exports.updateDoctor = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { name, email, phone, qualification, registrationNumber, fee, specialty, rating, experience, password, meetLink } = req.body;

    const doctors = readFileHelper(doctorsFilePath, localDoctors);
    const idx = doctors.findIndex(d => d.id === id);
    if (idx === -1) return res.status(404).json({ message: 'Doctor not found' });

    const { extractMeetUrl } = require('../utils/googleMeetService');
    const cleanMeetLink = meetLink !== undefined ? extractMeetUrl(meetLink) : (doctors[idx].meetLink || '');

    doctors[idx] = normalizeDoctorRecord({
      ...doctors[idx],
      name: name ? name.trim() : doctors[idx].name,
      email: email ? email.trim().toLowerCase() : doctors[idx].email,
      phone: phone !== undefined ? phone.trim() : doctors[idx].phone,
      qualification: qualification !== undefined ? qualification.trim() : doctors[idx].qualification,
      registrationNumber: registrationNumber !== undefined ? String(registrationNumber).trim() : (doctors[idx].registrationNumber || ''),
      platformCertId: doctors[idx].platformCertId || `VN-DOC-${id}`,
      meetLink: cleanMeetLink,
      fee: fee !== undefined && fee !== '' ? sanitizePrice(fee, doctors[idx].fee || 499) : (doctors[idx].fee !== undefined ? doctors[idx].fee : 499),
      specialty: specialty ? specialty.trim() : doctors[idx].specialty,
      rating: rating !== undefined ? parseFloat(rating) : doctors[idx].rating,
      experience: experience || doctors[idx].experience
    });
    writeFileHelper(doctorsFilePath, doctors);

    if (cleanMeetLink) {
      const allBookings = readFileHelper(bookingsFilePath, []);
      let modifiedBookings = false;
      allBookings.forEach(b => {
        if (Number(b.doctorId) === id && b.status === 'Scheduled' && !b.meetLink) {
          b.meetLink = cleanMeetLink;
          modifiedBookings = true;
        }
      });
      if (modifiedBookings) writeFileHelper(bookingsFilePath, allBookings);
    }

    // Sync provider account
    const accounts = readFileHelper(accountsFilePath, []);
    const accIdx = accounts.findIndex(a => a.id === id || (doctors[idx].email && a.email.toLowerCase() === doctors[idx].email.toLowerCase()));
    if (accIdx !== -1) {
      accounts[accIdx].name = doctors[idx].name;
      accounts[accIdx].email = doctors[idx].email;
      accounts[accIdx].phone = doctors[idx].phone;
      accounts[accIdx].qualification = doctors[idx].qualification;
      accounts[accIdx].registrationNumber = doctors[idx].registrationNumber;
      accounts[accIdx].platformCertId = doctors[idx].platformCertId;
      accounts[accIdx].fee = doctors[idx].fee;
      accounts[accIdx].specialty = doctors[idx].specialty;
      accounts[accIdx].experience = doctors[idx].experience;
      accounts[accIdx].rating = doctors[idx].rating;
      if (password && password.trim()) {
        const bcrypt = require('bcryptjs');
        accounts[accIdx].passwordHash = await bcrypt.hash(password.trim(), 10);
      }
      writeFileHelper(accountsFilePath, accounts);
    }

    if (pool && isPoolReady && isPoolReady()) {
      try {
        await ensurePgCatalogColumns();
        await pool.query(`
          UPDATE doctors SET
            name = COALESCE($1, name), email = COALESCE($2, email), phone = COALESCE($3, phone),
            qualification = COALESCE($4, qualification), registration_number = COALESCE($5, registration_number),
            platform_cert_id = COALESCE($6, platform_cert_id), fee = COALESCE($7, fee),
            specialty = COALESCE($8, specialty), rating = COALESCE($9, rating), experience = COALESCE($10, experience)
          WHERE id = $11
        `, [doctors[idx].name, doctors[idx].email, doctors[idx].phone, doctors[idx].qualification, doctors[idx].registrationNumber, doctors[idx].platformCertId, doctors[idx].fee, doctors[idx].specialty, doctors[idx].rating, doctors[idx].experience, id]);

        await pool.query(`
          UPDATE provider_accounts SET
            name = COALESCE($1, name), email = COALESCE($2, email), phone = COALESCE($3, phone),
            qualification = COALESCE($4, qualification), registration_number = COALESCE($5, registration_number),
            platform_cert_id = COALESCE($6, platform_cert_id), fee = COALESCE($7, fee),
            specialty = COALESCE($8, specialty), rating = COALESCE($9, rating), experience = COALESCE($10, experience)
          WHERE id = $11 OR email = $2
        `, [doctors[idx].name, doctors[idx].email, doctors[idx].phone, doctors[idx].qualification, doctors[idx].registrationNumber, doctors[idx].platformCertId, doctors[idx].fee, doctors[idx].specialty, doctors[idx].rating, doctors[idx].experience, id]);
      } catch (dbErr) {
        console.warn('[Admin DB Sync updateDoctor]', dbErr.message);
      }
    }

    return res.json({ success: true, doctor: doctors[idx] });
  } catch (e) {
    console.error('Error updating doctor:', e);
    res.status(500).json({ message: 'Error updating doctor details' });
  }
};

exports.deleteDoctor = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    let doctors = readFileHelper(doctorsFilePath, localDoctors);
    const idx = doctors.findIndex(d => d.id === id);
    if (idx === -1) return res.status(404).json({ message: 'Doctor not found' });
    const deletedDoc = doctors[idx];
    doctors.splice(idx, 1);
    writeFileHelper(doctorsFilePath, doctors);

    // Remove corresponding provider account
    let accounts = readFileHelper(accountsFilePath, []);
    accounts = accounts.filter(a => a.id !== id && (!deletedDoc.email || a.email.toLowerCase() !== deletedDoc.email.toLowerCase()));
    writeFileHelper(accountsFilePath, accounts);

    if (pool && isPoolReady && isPoolReady()) {
      try {
        await pool.query('DELETE FROM doctors WHERE id = $1', [id]);
        await pool.query('DELETE FROM provider_accounts WHERE id = $1 OR email = $2', [id, deletedDoc.email || '']);
      } catch (dbErr) {
        console.warn('[Admin DB Sync deleteDoctor]', dbErr.message);
      }
    }

    return res.json({ success: true });
  } catch (e) {
    console.error('Error deleting doctor:', e);
    res.status(500).json({ message: 'Error deleting doctor details' });
  }
};

// 13. Therapists CRUD
exports.getTherapists = async (req, res) => {
  try {
    let therapists = readFileHelper(therapistsFilePath, localTherapists);

    // Cross-merge with any registered provider accounts with role === 'therapist'
    const accounts = readFileHelper(accountsFilePath, []);
    accounts.filter(a => a.role === 'therapist').forEach(acc => {
      if (!therapists.some(t => t.id === acc.id || (t.email && acc.email && t.email.toLowerCase() === acc.email.toLowerCase()))) {
        therapists.push({
          id: acc.id,
          name: acc.name,
          email: acc.email,
          phone: acc.phone || '',
          qualification: acc.qualification || 'Certified Panchakarma Vaidya',
          registrationNumber: acc.registrationNumber || '',
          platformCertId: acc.platformCertId || `VN-TH-${acc.id}`,
          fee: acc.fee !== undefined ? acc.fee : 799,
          specialty: acc.specialty || 'General Ayurvedic Therapist',
          rating: acc.rating || 4.8,
          experience: acc.experience || '5 years',
          therapies: acc.therapies && acc.therapies.length ? acc.therapies : ["General Consultation", "Panchakarma", "Abhyanga"],
          therapyCatalog: acc.therapyCatalog || null,
          avatar: acc.avatar || 'assets/doctor_avatar.png'
        });
      }
    });

    res.json(therapists.map(normalizeTherapistRecord));
  } catch (e) {
    res.status(500).json({ message: 'Error fetching therapists' });
  }
};

exports.addTherapist = async (req, res) => {
  try {
    const { id, name, specialty, rating, experience, therapies, therapyCatalog, fee, registrationNumber, email, phone, qualification, password } = req.body;
    if (!name || !specialty) return res.status(400).json({ message: 'Name and specialty are required' });

    const thId = id ? parseInt(id) : Date.now();
    const thEmail = (email && email.trim()) ? email.trim().toLowerCase() : `therapist.${name.toLowerCase().replace(/[^a-z0-9]/g, '')}@vednidan.com`;
    const thPhone = (phone && phone.trim()) ? phone.trim() : '9876543212';
    const thQual = (qualification && qualification.trim()) ? qualification.trim() : 'Certified Panchakarma Vaidya';
    const thRegNo = (registrationNumber && String(registrationNumber).trim()) ? String(registrationNumber).trim() : '';
    const platformCertId = `VN-TH-${thId}`;
    const thFee = sanitizePrice(fee, 799);
    const normalizedCatalog = buildTherapyCatalog(therapyCatalog, therapies, null);
    const parsedTherapies = normalizedCatalog.map(item => item.name);
    const thExp = experience || '10 years';
    const thRating = parseFloat(rating) || 4.8;
    const plainPassword = (password && password.trim()) ? password.trim() : 'Password123';

    const newTherapist = normalizeTherapistRecord({
      id: thId,
      name: name.trim(),
      email: thEmail,
      phone: thPhone,
      qualification: thQual,
      registrationNumber: thRegNo,
      platformCertId,
      fee: thFee,
      specialty: specialty.trim(),
      rating: thRating,
      experience: thExp,
      therapies: parsedTherapies,
      therapyCatalog: normalizedCatalog,
      avatar: 'assets/doctor_avatar.png'
    });

    // Update local therapists.json
    const therapists = readFileHelper(therapistsFilePath, localTherapists);
    const existingIdx = therapists.findIndex(t => t.id === newTherapist.id || (t.email && t.email.toLowerCase() === thEmail));
    if (existingIdx >= 0) {
      therapists[existingIdx] = { ...therapists[existingIdx], ...newTherapist };
    } else {
      therapists.push(newTherapist);
    }
    writeFileHelper(therapistsFilePath, therapists);

    // Auto-provision/sync provider account for Therapist portal login
    const bcrypt = require('bcryptjs');
    const passwordHash = await bcrypt.hash(plainPassword, 10);
    const accounts = readFileHelper(accountsFilePath, []);
    const accIdx = accounts.findIndex(a => a.email.toLowerCase() === thEmail);
    const providerAccount = {
      id: newTherapist.id,
      name: newTherapist.name,
      email: thEmail,
      passwordHash,
      role: 'therapist',
      phone: thPhone,
      qualification: thQual,
      registrationNumber: thRegNo,
      platformCertId,
      fee: thFee,
      specialty: newTherapist.specialty,
      experience: thExp,
      therapies: parsedTherapies,
      therapyCatalog: newTherapist.therapyCatalog,
      rating: thRating,
      status: 'active',
      createdAt: new Date().toISOString()
    };
    if (accIdx >= 0) {
      accounts[accIdx] = { ...accounts[accIdx], ...providerAccount };
    } else {
      accounts.push(providerAccount);
    }
    writeFileHelper(accountsFilePath, accounts);

    // Sync to PostgreSQL DB
    if (pool && isPoolReady && isPoolReady()) {
      try {
        await ensurePgCatalogColumns();
        await pool.query(`
          INSERT INTO therapists (id, name, email, phone, qualification, registration_number, platform_cert_id, fee, specialty, rating, experience, therapies, therapy_catalog)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, email = EXCLUDED.email, phone = EXCLUDED.phone,
            qualification = EXCLUDED.qualification, registration_number = EXCLUDED.registration_number,
            platform_cert_id = EXCLUDED.platform_cert_id, fee = EXCLUDED.fee,
            specialty = EXCLUDED.specialty, rating = EXCLUDED.rating, experience = EXCLUDED.experience,
            therapies = EXCLUDED.therapies, therapy_catalog = EXCLUDED.therapy_catalog
        `, [newTherapist.id, newTherapist.name, newTherapist.email, newTherapist.phone, newTherapist.qualification, newTherapist.registrationNumber, newTherapist.platformCertId, newTherapist.fee, newTherapist.specialty, newTherapist.rating, newTherapist.experience, newTherapist.therapies, JSON.stringify(newTherapist.therapyCatalog)]);

        await pool.query(`
          INSERT INTO provider_accounts (id, name, email, password_hash, role, specialty, qualification, registration_number, platform_cert_id, fee, experience, rating, phone, therapies, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name, email = EXCLUDED.email, password_hash = EXCLUDED.password_hash,
            role = EXCLUDED.role, specialty = EXCLUDED.specialty, qualification = EXCLUDED.qualification,
            registration_number = EXCLUDED.registration_number, platform_cert_id = EXCLUDED.platform_cert_id,
            fee = EXCLUDED.fee, experience = EXCLUDED.experience, rating = EXCLUDED.rating, phone = EXCLUDED.phone,
            therapies = EXCLUDED.therapies, status = EXCLUDED.status
        `, [newTherapist.id, newTherapist.name, thEmail, passwordHash, 'therapist', newTherapist.specialty, newTherapist.qualification, newTherapist.registrationNumber, newTherapist.platformCertId, newTherapist.fee, newTherapist.experience, newTherapist.rating, newTherapist.phone, newTherapist.therapies, 'active']);
      } catch (dbErr) {
        console.warn('[Admin DB Sync addTherapist]', dbErr.message);
      }
    }

    return res.status(201).json({ success: true, therapist: newTherapist });
  } catch (e) {
    console.error('Error adding therapist:', e);
    res.status(500).json({ message: 'Error saving therapist details' });
  }
};

exports.updateTherapist = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { name, email, phone, qualification, registrationNumber, fee, specialty, rating, experience, therapies, therapyCatalog, password } = req.body;

    const therapists = readFileHelper(therapistsFilePath, localTherapists);
    const idx = therapists.findIndex(t => t.id === id);
    if (idx === -1) return res.status(404).json({ message: 'Therapist not found' });

    const nextCatalog = (Array.isArray(therapyCatalog) && therapyCatalog.length > 0) || therapies
      ? buildTherapyCatalog(therapyCatalog, therapies, therapists[idx].therapyPricing)
      : buildTherapyCatalog(therapists[idx].therapyCatalog, therapists[idx].therapies, therapists[idx].therapyPricing);

    therapists[idx] = normalizeTherapistRecord({
      ...therapists[idx],
      name: name ? name.trim() : therapists[idx].name,
      email: email ? email.trim().toLowerCase() : therapists[idx].email,
      phone: phone !== undefined ? phone.trim() : therapists[idx].phone,
      qualification: qualification !== undefined ? qualification.trim() : therapists[idx].qualification,
      registrationNumber: registrationNumber !== undefined ? String(registrationNumber).trim() : (therapists[idx].registrationNumber || ''),
      platformCertId: therapists[idx].platformCertId || `VN-TH-${id}`,
      fee: fee !== undefined && fee !== '' ? sanitizePrice(fee, therapists[idx].fee || 799) : (therapists[idx].fee !== undefined ? therapists[idx].fee : 799),
      specialty: specialty ? specialty.trim() : therapists[idx].specialty,
      rating: rating !== undefined ? parseFloat(rating) : therapists[idx].rating,
      experience: experience || therapists[idx].experience,
      therapies: nextCatalog.map(item => item.name),
      therapyCatalog: nextCatalog
    });
    writeFileHelper(therapistsFilePath, therapists);

    // Sync provider account
    const accounts = readFileHelper(accountsFilePath, []);
    const accIdx = accounts.findIndex(a => a.id === id || (therapists[idx].email && a.email.toLowerCase() === therapists[idx].email.toLowerCase()));
    if (accIdx !== -1) {
      accounts[accIdx].name = therapists[idx].name;
      accounts[accIdx].email = therapists[idx].email;
      accounts[accIdx].phone = therapists[idx].phone;
      accounts[accIdx].qualification = therapists[idx].qualification;
      accounts[accIdx].registrationNumber = therapists[idx].registrationNumber;
      accounts[accIdx].platformCertId = therapists[idx].platformCertId;
      accounts[accIdx].fee = therapists[idx].fee;
      accounts[accIdx].specialty = therapists[idx].specialty;
      accounts[accIdx].experience = therapists[idx].experience;
      accounts[accIdx].therapies = therapists[idx].therapies;
      accounts[accIdx].therapyCatalog = therapists[idx].therapyCatalog;
      accounts[accIdx].rating = therapists[idx].rating;
      if (password && password.trim()) {
        const bcrypt = require('bcryptjs');
        accounts[accIdx].passwordHash = await bcrypt.hash(password.trim(), 10);
      }
      writeFileHelper(accountsFilePath, accounts);
    }

    if (pool && isPoolReady && isPoolReady()) {
      try {
        await ensurePgCatalogColumns();
        await pool.query(`
          UPDATE therapists SET
            name = COALESCE($1, name), email = COALESCE($2, email), phone = COALESCE($3, phone),
            qualification = COALESCE($4, qualification), registration_number = COALESCE($5, registration_number),
            platform_cert_id = COALESCE($6, platform_cert_id), fee = COALESCE($7, fee),
            specialty = COALESCE($8, specialty), rating = COALESCE($9, rating), experience = COALESCE($10, experience),
            therapies = COALESCE($11, therapies), therapy_catalog = COALESCE($12, therapy_catalog)
          WHERE id = $13
        `, [therapists[idx].name, therapists[idx].email, therapists[idx].phone, therapists[idx].qualification, therapists[idx].registrationNumber, therapists[idx].platformCertId, therapists[idx].fee, therapists[idx].specialty, therapists[idx].rating, therapists[idx].experience, therapists[idx].therapies, JSON.stringify(therapists[idx].therapyCatalog), id]);

        await pool.query(`
          UPDATE provider_accounts SET
            name = COALESCE($1, name), email = COALESCE($2, email), phone = COALESCE($3, phone),
            qualification = COALESCE($4, qualification), registration_number = COALESCE($5, registration_number),
            platform_cert_id = COALESCE($6, platform_cert_id), fee = COALESCE($7, fee),
            specialty = COALESCE($8, specialty), rating = COALESCE($9, rating), experience = COALESCE($10, experience),
            therapies = COALESCE($11, therapies)
          WHERE id = $12 OR email = $2
        `, [therapists[idx].name, therapists[idx].email, therapists[idx].phone, therapists[idx].qualification, therapists[idx].registrationNumber, therapists[idx].platformCertId, therapists[idx].fee, therapists[idx].specialty, therapists[idx].rating, therapists[idx].experience, therapists[idx].therapies, id]);
      } catch (dbErr) {
        console.warn('[Admin DB Sync updateTherapist]', dbErr.message);
      }
    }

    return res.json({ success: true, therapist: therapists[idx] });
  } catch (e) {
    console.error('Error updating therapist:', e);
    res.status(500).json({ message: 'Error updating therapist details' });
  }
};

exports.deleteTherapist = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    let therapists = readFileHelper(therapistsFilePath, localTherapists);
    const idx = therapists.findIndex(t => t.id === id);
    if (idx === -1) return res.status(404).json({ message: 'Therapist not found' });
    const deletedT = therapists[idx];
    therapists.splice(idx, 1);
    writeFileHelper(therapistsFilePath, therapists);

    // Remove corresponding provider account
    let accounts = readFileHelper(accountsFilePath, []);
    accounts = accounts.filter(a => a.id !== id && (!deletedT.email || a.email.toLowerCase() !== deletedT.email.toLowerCase()));
    writeFileHelper(accountsFilePath, accounts);

    if (pool && isPoolReady && isPoolReady()) {
      try {
        await pool.query('DELETE FROM therapists WHERE id = $1', [id]);
        await pool.query('DELETE FROM provider_accounts WHERE id = $1 OR email = $2', [id, deletedT.email || '']);
      } catch (dbErr) {
        console.warn('[Admin DB Sync deleteTherapist]', dbErr.message);
      }
    }

    return res.json({ success: true });
  } catch (e) {
    console.error('Error deleting therapist:', e);
    res.status(500).json({ message: 'Error deleting therapist details' });
  }
};

// =========================================================
// NEW: Partner Accounts management
// =========================================================
exports.getProviderAccounts = async (req, res) => {
  try {
    if (pool && isPoolReady && isPoolReady()) {
      try {
        const result = await pool.query(`
          SELECT id, name, email, role, specialty, qualification, experience, rating, phone, therapies, created_at
          FROM provider_accounts ORDER BY id ASC
        `);
        if (result.rowCount > 0) {
          const formatted = result.rows.map(a => ({
            id: a.id,
            name: a.name,
            email: a.email,
            role: a.role,
            phone: a.phone || '',
            qualification: a.qualification || '',
            specialty: a.specialty || '',
            experience: a.experience || '',
            therapies: a.therapies || [],
            rating: a.rating ? parseFloat(a.rating) : 4.5,
            createdAt: a.created_at
          }));
          return res.json(formatted);
        }
      } catch (dbErr) {
        console.warn('[Admin getProviderAccounts DB fallback]', dbErr.message);
      }
    }

    const list = readFileHelper(accountsFilePath, []);
    const safe = list.map(a => ({
      id: a.id,
      name: a.name,
      email: a.email,
      role: a.role,
      phone: a.phone || '',
      qualification: a.qualification || '',
      registrationNumber: a.registrationNumber || '',
      platformCertId: a.platformCertId || `${a.role === 'doctor' ? 'VN-DOC' : 'VN-TH'}-${a.id}`,
      fee: a.fee !== undefined ? a.fee : (a.role === 'doctor' ? 499 : 799),
      specialty: a.specialty || '',
      experience: a.experience || '',
      therapies: a.therapies || [],
      therapyCatalog: a.therapyCatalog || [],
      rating: a.rating ? parseFloat(a.rating) : 4.5,
      createdAt: a.createdAt || new Date().toISOString()
    }));
    return res.json(safe);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Error fetching partner accounts' });
  }
};

exports.deleteProviderAccount = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (!isConfigured) {
      let accounts = readFileHelper(accountsFilePath, []);
      accounts = accounts.filter(a => a.id !== id);
      writeFileHelper(accountsFilePath, accounts);
      return res.json({ success: true });
    }
    const { error } = await supabase.from('provider_accounts').delete().eq('id', id);
    if (error) throw error;
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Error deleting account' });
  }
};

exports.resetProviderPassword = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const bcrypt = require('bcryptjs');
    const defaultHash = await bcrypt.hash('123456', 10);

    if (!isConfigured) {
      const accounts = readFileHelper(accountsFilePath, []);
      const idx = accounts.findIndex(a => a.id === id);
      if (idx === -1) return res.status(404).json({ message: 'Account not found' });
      accounts[idx].passwordHash = defaultHash;
      writeFileHelper(accountsFilePath, accounts);
      return res.json({ success: true, message: 'Password reset to 123456' });
    }

    const { error } = await supabase
      .from('provider_accounts')
      .update({ password_hash: defaultHash })
      .eq('id', id);

    if (error) throw error;
    res.json({ success: true, message: 'Password reset to 123456' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Error resetting password' });
  }
};

// GET /api/admin/consultation-logs
exports.getConsultationLogs = async (req, res) => {
  try {
    const consultationLogsFilePath = path.join(__dirname, '../data/consultation_logs.json');
    const logs = readFileHelper(consultationLogsFilePath, []);
    res.json(logs);
  } catch (error) {
    console.error('Error fetching consultation logs:', error);
    res.status(500).json({ message: 'Error retrieving AI consultation logs' });
  }
};

const adminConfigFilePath = path.join(__dirname, '../data/admin_config.json');

function getAdminConfig() {
  const defaultConfig = {
    adminId: 'admin',
    adminPassword: 'admin',
    clinicName: 'VedNidan Healthcare Control Center',
    upiId: '9772915042icici@ybl',
    controls: {
      aiDoctorEnabled: true,
      storeOrdersEnabled: true,
      doctorBookingEnabled: true,
      therapistBookingEnabled: true,
      maintenanceMode: false
    }
  };
  const saved = readFileHelper(adminConfigFilePath, null);
  if (!saved || typeof saved !== 'object') return defaultConfig;
  return {
    ...defaultConfig,
    ...saved,
    controls: { ...defaultConfig.controls, ...(saved.controls || {}) }
  };
}

// POST /api/admin/login
exports.adminLogin = async (req, res) => {
  try {
    const { adminId, password } = req.body || {};
    const cfg = getAdminConfig();
    if (String(adminId || '').trim() === cfg.adminId && String(password || '') === cfg.adminPassword) {
      return res.json({ success: true, adminId: cfg.adminId });
    }
    return res.status(401).json({ success: false, message: 'Invalid Admin Login ID or Password' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Login verification error' });
  }
};

// POST /api/admin/settings/credentials
exports.updateAdminCredentials = async (req, res) => {
  try {
    const { currentPassword, newAdminId, newPassword } = req.body || {};
    const cfg = getAdminConfig();

    if (currentPassword !== undefined && currentPassword !== '' && currentPassword !== cfg.adminPassword) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect' });
    }
    const cleanId = String(newAdminId || '').trim();
    const cleanPass = String(newPassword || '').trim();
    if (!cleanId || !cleanPass) {
      return res.status(400).json({ success: false, message: 'New Admin Login ID and Password are required' });
    }

    cfg.adminId = cleanId;
    cfg.adminPassword = cleanPass;
    writeFileHelper(adminConfigFilePath, cfg);
    res.json({ success: true, message: 'Admin credentials updated successfully!', adminId: cfg.adminId });
  } catch (error) {
    console.error('Error updating admin credentials:', error);
    res.status(500).json({ success: false, message: 'Failed to update admin credentials' });
  }
};

// POST /api/admin/settings/controls
exports.updateSystemControls = async (req, res) => {
  try {
    const { clinicName, upiId, controls } = req.body || {};
    const cfg = getAdminConfig();
    if (clinicName) cfg.clinicName = String(clinicName).trim();
    if (upiId) cfg.upiId = String(upiId).trim();
    if (controls && typeof controls === 'object') {
      cfg.controls = { ...cfg.controls, ...controls };
    }
    writeFileHelper(adminConfigFilePath, cfg);
    res.json({ success: true, message: 'System control settings saved!', config: { clinicName: cfg.clinicName, upiId: cfg.upiId, controls: cfg.controls } });
  } catch (error) {
    console.error('Error updating system controls:', error);
    res.status(500).json({ success: false, message: 'Failed to update system controls' });
  }
};

// GET /api/admin/public-config (Safe storefront payment & control settings)
exports.getPublicPaymentConfig = async (req, res) => {
  try {
    const cfg = getAdminConfig();
    res.json({
      success: true,
      upiId: cfg.upiId || process.env.UPI_ID || '9772915042icici@ybl',
      merchantName: 'VedNidan Healthcare',
      controls: cfg.controls
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to retrieve payment config' });
  }
};

// GET /api/admin/settings
exports.getSystemSettings = async (req, res) => {
  try {
    const accounts = readFileHelper(accountsFilePath, []);
    const products = readFileHelper(productsFilePath, []);
    const consultationLogs = readFileHelper(path.join(__dirname, '../data/consultation_logs.json'), []);
    const cfg = getAdminConfig();

    res.json({
      systemName: cfg.clinicName || "VedNidan Healthcare Control Center",
      version: "v2.6.0-production",
      environment: process.env.NODE_ENV || "development",
      databaseStatus: isConfigured ? "Connected (Supabase Cloud PostgreSQL)" : "Active (Local JSON Persistence Engine)",
      adminId: cfg.adminId,
      upiId: cfg.upiId,
      controls: cfg.controls,
      defaultCredentials: [
        { role: "Super Admin (Active)", portal: "/admin.html", defaultId: cfg.adminId, defaultPassword: cfg.adminPassword, notes: "Editable from System Settings above" },
        { role: "Ayurvedic Doctor (Default)", portal: "/provider.html", defaultId: "dr.vasudev@vednidan.com / 9876543210", defaultPassword: "Password123", notes: "Doctor portal diagnosis & appointment management" },
        { role: "Ayurvedic Therapist (Default)", portal: "/provider.html", defaultId: "therapist.meera@vednidan.com / 9876543212", defaultPassword: "Password123", notes: "Therapist portal Panchakarma & session management" }
      ],
      partnerAccountsCount: accounts.length,
      productsCount: products.length,
      aiConsultationsCount: consultationLogs.length,
      serverTime: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error fetching system settings:', error);
    res.status(500).json({ message: 'Error retrieving system settings' });
  }
};

// POST /api/admin/categories - Save a new custom product category
exports.addProductCategory = async (req, res) => {
  try {
    const { label, slug } = req.body || {};
    const cleanLabel = String(label || '').trim();
    const cleanSlug = (slug || cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();
    if (!cleanLabel || !cleanSlug) {
      return res.status(400).json({ message: 'Category name is required' });
    }

    const categoriesFilePath = path.join(__dirname, '../data/categories.json');
    const existing = readFileHelper(categoriesFilePath, []);
    if (!existing.some(c => c.slug === cleanSlug)) {
      existing.push({ slug: cleanSlug, label: cleanLabel });
      writeFileHelper(categoriesFilePath, existing);
    }

    res.status(201).json({ success: true, category: { slug: cleanSlug, label: cleanLabel }, categories: existing });
  } catch (error) {
    console.error('Error adding product category:', error);
    res.status(500).json({ message: 'Error saving custom category' });
  }
};

// =========================================================
// HOMEPAGE CIRCULAR SHOWCASE PROMOTIONS & DYNAMIC PROMO CODES
// =========================================================

// GET /api/admin/public-promotions (Public storefront slides & timer)
exports.getPublicPromotions = (req, res) => {
  try {
    const data = readPromotionsData();
    const activeSlides = (data.slides || [])
      .filter(isPromotionCurrentlyValid)
      .sort((a, b) => (Number(a.order) || 999) - (Number(b.order) || 999));
    res.json({
      success: true,
      autoSlideSeconds: data.autoSlideSeconds || 12,
      slides: activeSlides
    });
  } catch (error) {
    console.error('Error loading public promotions:', error);
    res.status(500).json({ success: false, message: 'Failed to load promotions' });
  }
};

// POST /api/admin/promotions/validate
exports.validatePromoCode = (req, res) => {
  try {
    const { code, scope } = req.body || {};
    const valid = validatePromoCodeForScope(code, scope || 'shop');
    if (!valid) {
      return res.status(404).json({ success: false, message: 'Invalid or expired promo code for this service.' });
    }
    res.json({ success: true, promo: valid });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Promo code check failed.' });
  }
};

// GET /api/admin/promotions (All slides for Admin management)
exports.getPromotions = (req, res) => {
  try {
    const data = readPromotionsData();
    res.json({ success: true, autoSlideSeconds: data.autoSlideSeconds || 12, slides: data.slides || [] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error loading promotions' });
  }
};

// POST /api/admin/promotions
exports.addPromotion = (req, res) => {
  try {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    if (!title) return res.status(400).json({ success: false, message: 'Slide title is required' });

    const data = readPromotionsData();
    const slides = data.slides || [];
    const highlightsRaw = Array.isArray(body.resultsHighlights)
      ? body.resultsHighlights
      : String(body.resultsHighlights || '').split('\n');

    const newSlide = {
      id: body.id || ('promo-' + Date.now()),
      badge: String(body.badge || 'Special Offer').trim(),
      category: String(body.category || 'festival').trim(),
      title,
      subtitle: String(body.subtitle || '').trim(),
      resultsHighlights: highlightsRaw.map(s => String(s || '').trim()).filter(Boolean),
      promoCode: String(body.promoCode || '').trim().toUpperCase(),
      discountPercent: Math.min(80, Math.max(0, Math.round(Number(body.discountPercent) || 0))),
      discountTarget: String(body.discountTarget || 'shop').trim(),
      validUntil: String(body.validUntil || '').trim(),
      ctaText: String(body.ctaText || 'Explore Offer').trim(),
      targetType: String(body.targetType || 'shop').trim(),
      targetValue: String(body.targetValue || '').trim(),
      imageUrl: String(body.imageUrl || 'assets/vednidan-logo-transparent.png').trim(),
      accentColor: String(body.accentColor || '#16a34a').trim(),
      isActive: body.isActive !== false,
      order: Number(body.order) || (slides.length + 1),
      createdAt: new Date().toISOString()
    };

    slides.push(newSlide);
    if (body.autoSlideSeconds) {
      data.autoSlideSeconds = Math.min(30, Math.max(5, Math.round(Number(body.autoSlideSeconds) || 12)));
    }
    data.slides = slides;
    writePromotionsData(data);
    res.status(201).json({ success: true, slide: newSlide, autoSlideSeconds: data.autoSlideSeconds });
  } catch (error) {
    console.error('Add promotion error:', error);
    res.status(500).json({ success: false, message: 'Failed to save promotion slide' });
  }
};

// PUT /api/admin/promotions/:id
exports.updatePromotion = (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const body = req.body || {};
    const data = readPromotionsData();

    // Special endpoint case to update carousel autoSlideSeconds globally
    if (targetId === 'config' && body.autoSlideSeconds !== undefined) {
      data.autoSlideSeconds = Math.min(30, Math.max(5, Math.round(Number(body.autoSlideSeconds) || 12)));
      writePromotionsData(data);
      return res.json({ success: true, autoSlideSeconds: data.autoSlideSeconds });
    }

    const idx = (data.slides || []).findIndex(s => String(s.id) === targetId);
    if (idx === -1) return res.status(404).json({ success: false, message: 'Promotion slide not found' });

    const existing = data.slides[idx];
    const highlightsRaw = body.resultsHighlights !== undefined
      ? (Array.isArray(body.resultsHighlights) ? body.resultsHighlights : String(body.resultsHighlights || '').split('\n'))
      : existing.resultsHighlights;

    data.slides[idx] = {
      ...existing,
      badge: body.badge !== undefined ? String(body.badge).trim() : existing.badge,
      category: body.category !== undefined ? String(body.category).trim() : existing.category,
      title: body.title !== undefined ? String(body.title).trim() : existing.title,
      subtitle: body.subtitle !== undefined ? String(body.subtitle).trim() : existing.subtitle,
      resultsHighlights: (highlightsRaw || []).map(s => String(s || '').trim()).filter(Boolean),
      promoCode: body.promoCode !== undefined ? String(body.promoCode).trim().toUpperCase() : existing.promoCode,
      discountPercent: body.discountPercent !== undefined ? Math.min(80, Math.max(0, Math.round(Number(body.discountPercent) || 0))) : existing.discountPercent,
      discountTarget: body.discountTarget !== undefined ? String(body.discountTarget).trim() : existing.discountTarget,
      validUntil: body.validUntil !== undefined ? String(body.validUntil).trim() : existing.validUntil,
      ctaText: body.ctaText !== undefined ? String(body.ctaText).trim() : existing.ctaText,
      targetType: body.targetType !== undefined ? String(body.targetType).trim() : existing.targetType,
      targetValue: body.targetValue !== undefined ? String(body.targetValue).trim() : existing.targetValue,
      imageUrl: body.imageUrl !== undefined ? String(body.imageUrl).trim() : existing.imageUrl,
      accentColor: body.accentColor !== undefined ? String(body.accentColor).trim() : existing.accentColor,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
      order: body.order !== undefined ? Number(body.order) : existing.order
    };

    if (body.autoSlideSeconds !== undefined) {
      data.autoSlideSeconds = Math.min(30, Math.max(5, Math.round(Number(body.autoSlideSeconds) || 12)));
    }

    writePromotionsData(data);
    res.json({ success: true, slide: data.slides[idx], autoSlideSeconds: data.autoSlideSeconds });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update promotion slide' });
  }
};

// DELETE /api/admin/promotions/:id
exports.deletePromotion = (req, res) => {
  try {
    const targetId = String(req.params.id || '').trim();
    const data = readPromotionsData();
    const before = (data.slides || []).length;
    data.slides = (data.slides || []).filter(s => String(s.id) !== targetId);
    if (data.slides.length === before) {
      return res.status(404).json({ success: false, message: 'Promotion slide not found' });
    }
    writePromotionsData(data);
    res.json({ success: true, message: 'Promotion slide removed' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete promotion slide' });
  }
};

// GET /api/admin/whatsapp-logs
exports.getWhatsappLogs = (req, res) => {
  try {
    res.json({ success: true, logs: readWhatsappLogs() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to retrieve WhatsApp notification logs' });
  }
};
