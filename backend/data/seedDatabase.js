const fs = require('fs');
const path = require('path');

const productsFilePath = path.join(__dirname, 'products.json');

// Keeps the curated ~36 VedNidan official & flagship Ayurvedic products intact without bulk spam
function seedDatabase() {
  if (!fs.existsSync(productsFilePath)) {
    fs.writeFileSync(productsFilePath, JSON.stringify([], null, 2));
  }
  const products = JSON.parse(fs.readFileSync(productsFilePath, 'utf-8'));
  const curated = products.filter(p => (p.id >= 1 && p.id <= 35) || p.id >= 10201);
  fs.writeFileSync(productsFilePath, JSON.stringify(curated, null, 2));
  console.log(`Verified ${curated.length} curated VedNidan Healthcare products.`);
}

seedDatabase();
