export type TableStatus = 'free' | 'occupied' | 'reserved';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type OrderStatus = 'open' | 'sent' | 'preparing' | 'ready' | 'billed' | 'paid' | 'cancelled';
export type PaymentMethod = 'cash' | 'card' | 'jazzcash' | 'easypaisa';
export type StaffRole = 'admin' | 'waiter' | 'cashier';
export type KDSStatus = 'new' | 'preparing' | 'ready' | 'served';

export interface Settings {
  id: number;
  restaurant_name: string;
  address: string;
  phone: string;
  tax_percent: number;
  service_charge_percent: number;
  currency_symbol: string;
  receipt_footer: string;
  low_stock_alerts: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  display_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  category_id: string | null;
  description: string;
  image_url: string;
  available: boolean;
  is_combo: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

export interface ItemVariation {
  id: string;
  menu_item_id: string;
  name: string;
  price: number;
  display_order: number;
  created_at: string;
}

export interface ComboDeal {
  id: string;
  menu_item_id: string;
  name: string;
  special_price: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ComboDealItem {
  id: string;
  combo_deal_id: string;
  menu_item_id: string;
  quantity: number;
  created_at: string;
}

export interface RestaurantTable {
  id: string;
  table_number: number;
  name: string;
  seats: number;
  status: TableStatus;
  pos_x: number;
  pos_y: number;
  created_at: string;
  updated_at: string;
}

export interface Reservation {
  id: string;
  table_id: string | null;
  customer_name: string;
  customer_phone: string;
  party_size: number;
  reserved_for: string;
  notes: string;
  status: 'confirmed' | 'seated' | 'cancelled' | 'no_show';
  created_at: string;
}

export interface Staff {
  id: string;
  name: string;
  role: StaffRole;
  pin: string;
  active: boolean;
  phone: string;
  salary: number;
  shift_start: string;
  shift_end: string;
  created_at: string;
  updated_at: string;
}

export interface Attendance {
  id: string;
  staff_id: string;
  clock_in: string;
  clock_out: string | null;
  created_at: string;
}

export interface Order {
  id: string;
  order_number: number;
  order_type: OrderType;
  table_id: string | null;
  staff_id: string | null;
  status: OrderStatus;
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  discount_amount: number;
  discount_type: string | null;
  discount_value: number;
  total: number;
  customer_phone: string | null;
  customer_name: string | null;
  delivery_address: string | null;
  notes: string;
  kot_printed: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  menu_item_id: string;
  name: string;
  price: number;
  quantity: number;
  variation_name: string | null;
  notes: string;
  kds_status: KDSStatus;
  deal_id: string | null;
  deal_customization: DealCustomization[] | null;
  created_at: string;
}

export interface Payment {
  id: string;
  order_id: string;
  method: PaymentMethod;
  amount: number;
  staff_id: string | null;
  created_at: string;
}

export interface SplitBill {
  id: string;
  order_id: string;
  items: string[];
  subtotal: number;
  tax_amount: number;
  service_charge_amount: number;
  discount_amount: number;
  total: number;
  payment_method: PaymentMethod | null;
  paid: boolean;
  created_at: string;
}

export interface Cancellation {
  id: string;
  order_id: string;
  reason: string;
  staff_id: string | null;
  created_at: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  low_stock_threshold: number;
  cost_per_unit: number;
  supplier_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface InventoryTransaction {
  id: string;
  inventory_item_id: string;
  type: 'in' | 'out' | 'adjustment';
  quantity: number;
  reason: string;
  staff_id: string | null;
  created_at: string;
}

export interface Recipe {
  id: string;
  menu_item_id: string;
  inventory_item_id: string;
  quantity: number;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  items_supplied: string;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  loyalty_points: number;
  total_spent: number;
  visits: number;
  credit_limit: number | null; // <--- Ye line add karein
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  category: string;
  description: string;
  amount: number;
  created_at: string;
}

// Deal types
export interface DealItemOption {
  label: string;      // e.g. "Small", "Medium", "Large", "1L", "1.5L", "2.25L"
  extra_price: number; // 0 = free, positive = extra charge, negative = discount
}

export interface DealItem {
  id: string;
  deal_id: string;
  item_name: string;        // e.g. "Tikka Pizza"
  default_option: string;   // e.g. "Med"
  is_changeable: boolean;   // can customer change this?
  options: DealItemOption[]; // available options if changeable
  display_order: number;
}

export interface Deal {
  id: string;
  deal_number: number;
  name: string | null;
  description: string | null;
  base_price: number;
  image_url: string;
  available: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
}

// What customer selected for a deal item (stored in order_items.deal_customization)
export interface DealCustomization {
  deal_item_id: string;
  item_name: string;
  selected_option: string;
  extra_price: number;
}
export type KhataEntryType = 'debit' | 'credit';

export interface KhataEntry {
  id: string;
  customer_id: string;
  order_id: string | null;
  type: KhataEntryType;
  amount: number;
  method: PaymentMethod | null;
  notes: string;
  staff_id: string | null;
  created_at: string;
}