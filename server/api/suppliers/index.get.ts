import { defineEventHandler } from 'h3'
import { listSuppliers } from '../../services/suppliers'
import { parseQuery } from '../../utils/http'
import { requirePermission } from '../../utils/rbac'
import { supplierListQuerySchema } from '../../utils/validators'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'suppliers:read')
  const query = parseQuery(event, supplierListQuerySchema)
  return await listSuppliers(query)
})
