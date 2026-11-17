require('dotenv').config();
const mysql = require('mysql2/promise');

const windows1252 = new TextDecoder('windows-1252');
const utf8 = new TextDecoder('utf-8', { fatal: true });
const byteByCharacter = new Map(
  Array.from({ length: 256 }, (_, byte) => [windows1252.decode(Uint8Array.of(byte)), byte])
);

function repair(value) {
  if (typeof value !== 'string' || !/^(?:à|Ã)[¸¹º»]/.test(value)) return value;
  const bytes = [];
  for (const character of value) {
    if (!byteByCharacter.has(character)) return value;
    bytes.push(byteByCharacter.get(character));
  }
  try {
    const decoded = utf8.decode(Uint8Array.from(bytes));
    return /[\u0e00-\u0e7f]/.test(decoded) ? decoded : value;
  } catch {
    return value;
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'solar_inspection',
    charset: 'utf8mb4'
  });

  try {
    const [categories] = await db.query(
      'SELECT id, category_name, description FROM inspection_categories'
    );
    const [items] = await db.query(
      'SELECT id, item_code, item_name, inspection_guidance, acceptance_criteria FROM inspection_items'
    );
    const categoryChanges = categories.map(row => ({
      row,
      category_name: repair(row.category_name),
      description: repair(row.description)
    })).filter(change => change.category_name !== change.row.category_name || change.description !== change.row.description);
    const itemChanges = items.map(row => ({
      row,
      item_name: repair(row.item_name),
      inspection_guidance: repair(row.inspection_guidance),
      acceptance_criteria: repair(row.acceptance_criteria)
    })).filter(change => change.item_name !== change.row.item_name ||
      change.inspection_guidance !== change.row.inspection_guidance ||
      change.acceptance_criteria !== change.row.acceptance_criteria);

    console.log(`${apply ? 'Applying' : 'Preview'}: ${categoryChanges.length} categories, ${itemChanges.length} checklist items`);
    for (const { row, item_name } of itemChanges) {
      console.log(`${row.item_code}: ${row.item_name} -> ${item_name}`);
    }
    if (!apply || (!categoryChanges.length && !itemChanges.length)) return;

    await db.beginTransaction();
    for (const change of categoryChanges) {
      await db.execute(
        'UPDATE inspection_categories SET category_name = ?, description = ? WHERE id = ?',
        [change.category_name, change.description, change.row.id]
      );
    }
    for (const change of itemChanges) {
      await db.execute(
        'UPDATE inspection_items SET item_name = ?, inspection_guidance = ?, acceptance_criteria = ? WHERE id = ?',
        [change.item_name, change.inspection_guidance, change.acceptance_criteria, change.row.id]
      );
    }
    await db.commit();
    console.log('Checklist text repaired successfully.');
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});