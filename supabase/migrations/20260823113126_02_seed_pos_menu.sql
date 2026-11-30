/*
# Seed starter menu for Phase 2 ordering

1. New Data
- Adds three active categories: Mains, Drinks, and Desserts.
- Adds six available menu items with prices and descriptions.

2. Security
- No security changes. Existing RLS policies continue to protect the shared single-tenant menu tables.

3. Important Notes
- Inserts are conditional and safe to run more than once.
- Existing menu items and categories are not changed.
*/

INSERT INTO categories (name, display_order, active)
SELECT 'Mains', 1, true
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Mains');

INSERT INTO categories (name, display_order, active)
SELECT 'Drinks', 2, true
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Drinks');

INSERT INTO categories (name, display_order, active)
SELECT 'Desserts', 3, true
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Desserts');

INSERT INTO menu_items (name, price, category_id, description, available, display_order)
SELECT item.name, item.price, categories.id, item.description, true, item.display_order
FROM (VALUES
  ('Classic Burger', 850.00::numeric, 'Mains', 'Beef patty, lettuce, tomato, and house sauce', 1),
  ('Chicken Pasta', 950.00::numeric, 'Mains', 'Creamy pasta with grilled chicken and herbs', 2),
  ('Margherita Pizza', 1100.00::numeric, 'Mains', 'Tomato, mozzarella, basil, and olive oil', 3),
  ('Fresh Lemonade', 250.00::numeric, 'Drinks', 'Fresh lemon juice with mint', 1),
  ('Iced Tea', 220.00::numeric, 'Drinks', 'Chilled black tea with lemon', 2),
  ('Chocolate Brownie', 450.00::numeric, 'Desserts', 'Warm chocolate brownie with vanilla cream', 1)
) AS item(name, price, category_name, description, display_order)
JOIN categories ON categories.name = item.category_name
WHERE NOT EXISTS (SELECT 1 FROM menu_items WHERE menu_items.name = item.name);