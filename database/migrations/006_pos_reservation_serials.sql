-- 006: Nomor seri yang dicadangkan oleh reservasi POS.
--
-- Sebelumnya status 'reserved' pada inventory_serials hanya dipakai transfer barang dan
-- mewajibkan reserved_transfer_id terisi. Reservasi POS juga mencadangkan nomor seri
-- (status 'reserved') tetapi tidak terikat transfer, sehingga reserved_transfer_id NULL.
-- Constraint dilonggarkan: status 'reserved' boleh tanpa reserved_transfer_id, sedangkan
-- status selain 'reserved' tetap tidak boleh memiliki reserved_transfer_id.

ALTER TABLE inventory_serials
  DROP CONSTRAINT IF EXISTS inventory_serials_reservation_check;

ALTER TABLE inventory_serials
  ADD CONSTRAINT inventory_serials_reservation_check CHECK (
    status = 'reserved'
    OR (status <> 'reserved' AND reserved_transfer_id IS NULL)
  );

CREATE INDEX IF NOT EXISTS reservation_items_serial_idx
  ON reservation_items (serial_id)
  WHERE serial_id IS NOT NULL;
