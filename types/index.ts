export type RoleCode = 'super_admin' | 'warehouse_admin' | 'supervisor' | 'counter_staff'

export interface SessionLocation {
  id: string
  code: string
  name: string
  type: 'warehouse' | 'counter'
}

export interface SessionUser {
  id: string
  email: string
  name: string
  phone: string | null
  role: RoleCode
  roleName: string
  roles: RoleCode[]
  permissions: string[]
  allLocations: boolean
  locations: SessionLocation[]
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface Paginated<T> {
  items: T[]
  meta: PaginationMeta
}

export interface CategoryRow {
  id: string
  code: string
  name: string
  description: string | null
  is_active: boolean
  product_count: number
  created_at: string
  updated_at: string
}

export interface UnitRow {
  id: string
  code: string
  name: string
  symbol: string
  is_active: boolean
  product_count: number
  created_at: string
  updated_at: string
}

export interface ProductVariant {
  id: string
  sku: string
  name: string
  attributes: Record<string, string>
  cost_price: number
  selling_price: number
  is_active: boolean
}

export type ProductStatus = 'active' | 'inactive' | 'discontinued'

export interface ProductRow {
  id: string
  sku: string
  name: string
  description: string | null
  is_serialized: boolean
  is_batch_tracked: boolean
  status: ProductStatus
  category_id: string
  category_code: string
  category_name: string
  category_active: boolean
  unit_id: string
  unit_code: string
  unit_name: string
  unit_symbol: string
  unit_active: boolean
  variants: ProductVariant[]
  /** Produk sudah memiliki riwayat batch sehingga flag serial/batch terkunci. */
  has_stock_history: boolean
  /** Produk masih memiliki stok fisik atau reservasi di salah satu lokasi. */
  has_stock: boolean
  created_at: string
  updated_at: string
}

export type LocationType = 'warehouse' | 'counter'

export interface LocationRow {
  id: string
  code: string
  name: string
  type: LocationType
  address: string | null
  phone: string | null
  is_active: boolean
  staff_count?: number
  created_at?: string
  updated_at?: string
}

export interface RoleRow {
  id: string
  code: RoleCode
  name: string
  description: string | null
  is_system: boolean
  permissions: string[]
}

export interface UserAssignment {
  role_id: string
  role_code: RoleCode
  role_name: string
  location_id: string | null
  location_code: string | null
  location_name: string | null
  is_primary: boolean
}

export interface UserRow {
  id: string
  name: string
  email: string
  phone: string | null
  is_active: boolean
  last_login_at: string | null
  created_at: string
  updated_at: string
  assignments: UserAssignment[]
}

export interface DashboardData {
  stats: {
    productsTotal: number
    productsActive: number
    productsInactive: number
    productsSerialized: number
    categoriesActive: number
    unitsActive: number
    usersTotal: number | null
    usersActive: number | null
    locationsTotal: number
    warehouses: number
    counters: number
    auditToday: number | null
  }
  inventory: InventorySummary | null
  locations: Array<{
    id: string
    code: string
    name: string
    type: LocationType
    address: string | null
    phone: string | null
    is_active: boolean
    staff_count: number
  }>
  recentProducts: Array<{
    id: string
    name: string
    sku: string
    status: ProductStatus
    is_serialized: boolean
    category_name: string
    variant_count: number
    created_at: string
    updated_at: string
  }>
  roleSummary: Array<{ role_code: RoleCode; role_name: string; total: number }>
  scope: { allLocations: boolean; locationCount: number }
  generatedAt: string
}

// ---------------------------------------------------------------------------
// Persediaan (Tahap 3)
// ---------------------------------------------------------------------------
export interface InventorySummary {
  total_on_hand: number
  total_reserved: number
  total_value: number
  low_stock_count: number
  out_of_stock_count: number
  stocked_rows?: number
  total_available?: number
  pending_transfers?: number
}

export type StockStatusKey = 'in_stock' | 'low' | 'out'

export interface InventoryRow {
  id: string
  variant_sku: string
  variant_name: string
  variant_active: boolean
  product_id: string
  product_sku: string
  product_name: string
  category_id: string
  category_name: string
  product_status: string
  is_serialized: boolean
  is_batch_tracked: boolean
  unit_symbol: string
  location_id: string
  location_code: string
  location_name: string
  location_type: LocationType
  qty_on_hand: number
  qty_reserved: number
  qty_available: number
  min_stock: number
  stock_value: number
}

export interface MovementRow {
  id: string
  variant_id: string
  location_id: string
  movement_type: string
  movement_label: string
  quantity_delta: number
  unit_cost: number
  value_delta: number
  reference_type: string | null
  reference_id: string | null
  reference_number: string | null
  serial_number: string | null
  notes: string | null
  created_at: string
  variant_sku: string
  variant_name: string
  product_name: string
  product_sku: string
  is_serialized: boolean
  is_batch_tracked: boolean
  location_code: string
  location_name: string
  batch_code: string | null
  actor_name: string | null
}

export type SerialStatus = 'in_stock' | 'reserved' | 'in_transit' | 'sold'

export interface SerialRow {
  id: string
  serial_number: string
  status: SerialStatus
  variant_id: string
  location_id: string | null
  received_at: string
  updated_at: string
  variant_sku: string
  variant_name: string
  product_name: string
  product_sku: string
  is_serialized: boolean
  is_batch_tracked: boolean
  location_code: string | null
  location_name: string | null
  batch_code: string | null
  expiry_date: string | null
  reserved_transfer_number: string | null
}

export interface SupplierRow {
  id: string
  code: string
  name: string
  contact_person: string | null
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  is_active: boolean
  receipt_count?: number
  created_at: string
  updated_at: string
}

export interface LocationOption {
  id: string
  code: string
  name: string
  type: LocationType
  accessible?: boolean
}

export interface VariantOption {
  id: string
  sku: string
  name: string
  cost_price: number
  selling_price: number
  product_id: string
  product_name: string
  product_sku: string
  is_serialized: boolean
  is_batch_tracked: boolean
  category_name: string
  unit_symbol: string
}

export interface VariantOptionsResponse {
  items: VariantOption[]
  locations: LocationOption[]
}

export interface ReceiptRow {
  id: string
  receipt_number: string
  location_id: string
  supplier_id: string | null
  receipt_date: string
  status: 'draft' | 'posted'
  notes: string | null
  total_cost: number
  created_by: string | null
  posted_by: string | null
  posted_at: string | null
  created_at: string
  updated_at: string
  location_code: string
  location_name: string
  supplier_code: string | null
  supplier_name: string | null
  created_by_name: string | null
  posted_by_name: string | null
  item_count: number
  total_quantity: number
}

export interface ReceiptItem {
  id: string
  receipt_id: string
  variant_id: string
  input_batch_code: string | null
  batch_code: string | null
  expiry_date: string | null
  quantity: number
  unit_cost: number
  line_total: number
  serial_numbers: string[]
  sort_order: number
  variant_sku: string
  variant_name: string
  product_sku: string
  product_name: string
  is_serialized: boolean
  is_batch_tracked: boolean
  batch_id: string | null
}

export interface ReceiptDetail extends Omit<ReceiptRow, 'item_count' | 'total_quantity'> {
  item_count: number
  total_quantity: number
  items: ReceiptItem[]
}

export type TransferStatus = 'requested' | 'approved' | 'in_transit' | 'received' | 'rejected' | 'cancelled'

export interface TransferRow {
  id: string
  transfer_number: string
  from_location_id: string
  to_location_id: string
  status: TransferStatus
  notes: string | null
  rejection_reason: string | null
  total_cost: number
  requested_by: string | null
  requested_at: string
  approved_by: string | null
  approved_at: string | null
  rejected_by: string | null
  rejected_at: string | null
  shipped_by: string | null
  shipped_at: string | null
  received_by: string | null
  received_at: string | null
  created_at: string
  updated_at: string
  from_code: string
  from_name: string
  from_type: LocationType
  to_code: string
  to_name: string
  to_type: LocationType
  requested_by_name: string | null
  approved_by_name: string | null
  rejected_by_name: string | null
  shipped_by_name: string | null
  received_by_name: string | null
  item_count: number
  total_quantity: number
}

export interface TransferLayer {
  id: string
  source_batch_id: string | null
  destination_batch_id: string | null
  batch_code: string
  unit_cost: number
  quantity: number
  expiry_date: string | null
}

export interface TransferItem {
  id: string
  variant_id: string
  quantity: number
  sort_order: number
  variant_sku: string
  variant_name: string
  product_sku: string
  product_name: string
  is_serialized: boolean
  is_batch_tracked: boolean
  serials: Array<{ serial_id: string; serial_number: string }>
  layers: TransferLayer[]
}

export interface TransferDetail extends Omit<TransferRow, 'item_count' | 'total_quantity'> {
  items: TransferItem[]
}

export type QrTargetType = 'serial' | 'variant' | 'batch'

export interface QrLabel {
  type: QrTargetType
  code: string
  title: string
  subtitle: string
  detail: string | null
  dataUrl: string
}
