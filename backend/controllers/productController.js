const fs = require('fs');
const path = require('path');
const { pool, supabase, isConfigured } = require('../config/supabase');

const productsFilePath = path.join(__dirname, '../data/products.json');

const DEFAULT_CATEGORIES = [
  { slug: 'vitality', label: 'Vitality & Energy' },
  { slug: 'digestion', label: 'Gut & Digestion' },
  { slug: 'pain-killer', label: 'Pain Killer & Relief' },
  { slug: 'skin', label: 'Skin Problems' },
  { slug: 'skincare', label: 'Skincare' },
  { slug: 'hair', label: 'Hair Problems' },
  { slug: 'haircare', label: 'Haircare' },
  { slug: 'immunity', label: 'Immunity Boosters' },
  { slug: 'brain', label: 'Brain & Memory' },
  { slug: 'heart', label: 'Heart & Cardiac Care' },
  { slug: 'pain', label: 'Joint & Pain Relief' },
  { slug: 'detox', label: 'Detox & Cleanse' },
  { slug: 'diabetes', label: 'Diabetes & Sugar Care' },
  { slug: 'respiratory', label: 'Respiratory & Lung Care' },
  { slug: 'stress', label: 'Stress & Sleep' },
  { slug: 'womens-health', label: "Women's Health" },
  { slug: 'healthcare', label: 'General Healthcare' }
];

let _cachedLocal = null;
let _cachedMtime = 0;

// Reads products.json efficiently and automatically reloads whenever file changes
const getLocalProducts = () => {
  try {
    const stat = fs.statSync(productsFilePath);
    if (_cachedLocal && stat.mtimeMs === _cachedMtime) {
      return _cachedLocal;
    }
    const jsonData = fs.readFileSync(productsFilePath, 'utf-8');
    _cachedLocal = JSON.parse(jsonData);
    _cachedMtime = stat.mtimeMs;
    return _cachedLocal;
  } catch (e) {
    console.error('[Products] Error reading products.json:', e.message);
    return [];
  }
};

// Sort so newly added Admin products (id > 10200) appear FIRST (newest first),
// followed immediately by core flagship products 1..8 and the rest in ascending order.
function sortProductsForStore(list) {
  return [...list].sort((a, b) => {
    const aNew = (a.id || 0) > 10200;
    const bNew = (b.id || 0) > 10200;
    if (aNew && !bNew) return -1;
    if (!aNew && bNew) return 1;
    if (aNew && bNew) return (b.id || 0) - (a.id || 0);
    return (a.id || 0) - (b.id || 0);
  });
}

function parseCategoriesList(catStr) {
  return String(catStr || '')
    .split(',')
    .map(c => c.trim().toLowerCase())
    .filter(Boolean);
}

function formatCategoryLabel(slug) {
  const found = DEFAULT_CATEGORIES.find(c => c.slug === slug.toLowerCase());
  if (found) return found.label;
  return slug
    .split(/[-_\s]+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function filterAndPaginate(allList, { page, limit, category, searchQuery, productType }) {
  let filtered = sortProductsForStore(allList);

  if (category !== 'all') {
    const target = category.toLowerCase().trim();
    filtered = filtered.filter(p => parseCategoriesList(p.category).includes(target));
  }
  if (productType !== 'all') {
    filtered = filtered.filter(p => (p.name || '').toLowerCase().includes(productType));
  }
  if (searchQuery) {
    filtered = filtered.filter(p =>
      (p.name || '').toLowerCase().includes(searchQuery) ||
      (p.shortDescription || '').toLowerCase().includes(searchQuery) ||
      (p.longDescription || '').toLowerCase().includes(searchQuery) ||
      (p.category || '').toLowerCase().includes(searchQuery) ||
      (Array.isArray(p.ingredients) ? p.ingredients.join(' ').toLowerCase().includes(searchQuery) : false)
    );
  }

  const totalProducts = filtered.length;
  const totalPages = Math.ceil(totalProducts / limit) || 1;
  const safePage = Math.max(1, Math.min(page, totalPages));
  const paginatedProducts = filtered.slice((safePage - 1) * limit, safePage * limit);

  return { products: paginatedProducts, page: safePage, limit, totalProducts, totalPages };
}

function mapDbRow(p) {
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    price: parseFloat(p.price),
    originalPrice: p.original_price ? parseFloat(p.original_price) : undefined,
    image: p.image,
    rating: parseFloat(p.rating || 4.5),
    reviewsCount: p.reviews_count || 10,
    shortDescription: p.short_description || '',
    longDescription: p.long_description || '',
    isBestSeller: !!p.is_bestseller,
    benefits: p.benefits || [],
    usageDirections: p.usage_directions || '',
    ingredients: p.ingredients || []
  };
}

let _legacyPrunedOnce = false;
async function pruneLegacySeededProductsOnce() {
  if (_legacyPrunedOnce) return;
  _legacyPrunedOnce = true;

  if (pool) {
    try {
      await pool.query('DELETE FROM products WHERE id > 35 AND id <= 10200');
    } catch (e) {
      // ignore if pool unreachable
    }
  }
  if (isConfigured && supabase) {
    try {
      await supabase.from('products').delete().gt('id', 35).lte('id', 10200);
    } catch (e) {
      // ignore if supabase unreachable
    }
  }
}

// Helper: fetch merged catalog from local JSON + PostgreSQL/Supabase (DB rows override/add by id)
async function getMergedCatalog() {
  await pruneLegacySeededProductsOnce();
  const map = new Map();
  getLocalProducts().forEach(p => {
    if (p && p.id != null) map.set(Number(p.id), p);
  });

  let loadedFromDb = false;
  if (pool) {
    try {
      const result = await pool.query('SELECT * FROM products');
      if (result.rows && result.rows.length > 0) {
        result.rows.forEach(r => {
          const mapped = mapDbRow(r);
          map.set(Number(mapped.id), mapped);
        });
        loadedFromDb = true;
      }
    } catch (dbErr) {
      // Quietly fall back
    }
  }

  if (!loadedFromDb && isConfigured && supabase) {
    try {
      const { data: sbRows, error } = await supabase.from('products').select('*');
      if (!error && Array.isArray(sbRows) && sbRows.length > 0) {
        sbRows.forEach(r => {
          const mapped = mapDbRow(r);
          map.set(Number(mapped.id), mapped);
        });
      }
    } catch (e) {}
  }

  return Array.from(map.values());
}

exports.getMergedCatalog = getMergedCatalog;

exports.getProductCategories = async (req, res) => {
  try {
    const categoryMap = new Map();
    DEFAULT_CATEGORIES.forEach(c => categoryMap.set(c.slug, c.label));

    // Merge custom categories saved by Admin
    const customCatPath = path.join(__dirname, '../data/categories.json');
    try {
      if (fs.existsSync(customCatPath)) {
        const customCats = JSON.parse(fs.readFileSync(customCatPath, 'utf-8'));
        if (Array.isArray(customCats)) {
          customCats.forEach(c => {
            if (c && c.slug) categoryMap.set(c.slug.toLowerCase().trim(), c.label || formatCategoryLabel(c.slug));
          });
        }
      }
    } catch (e) {}

    const productsList = await getMergedCatalog();
    productsList.forEach(p => {
      parseCategoriesList(p.category).forEach(slug => {
        if (!categoryMap.has(slug)) {
          categoryMap.set(slug, formatCategoryLabel(slug));
        }
      });
    });

    const categories = Array.from(categoryMap.entries()).map(([slug, label]) => ({ slug, label }));
    res.json({ categories });
  } catch (error) {
    console.error('[Product Categories] Error:', error);
    res.json({ categories: DEFAULT_CATEGORIES });
  }
};

exports.getAllProducts = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 12;
    const category = (req.query.category || 'all').toLowerCase().trim();
    const searchQuery = (req.query.search || '').toLowerCase().trim();
    const productType = (req.query.type || 'all').toLowerCase().trim();

    const catalog = await getMergedCatalog();
    const payload = filterAndPaginate(catalog, { page, limit, category, searchQuery, productType });
    return res.json(payload);
  } catch (error) {
    console.error('[Products] Unexpected error:', error);
    res.status(500).json({ message: 'Error retrieving products data' });
  }
};

exports.getProductById = async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const catalog = await getMergedCatalog();
    const product = catalog.find(p => Number(p.id) === id);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    return res.json(product);
  } catch (error) {
    console.error('[Product Detail] Error:', error);
    res.status(500).json({ message: 'Error retrieving product detail' });
  }
};
