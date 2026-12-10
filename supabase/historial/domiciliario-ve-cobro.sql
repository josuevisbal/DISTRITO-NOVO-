drop policy if exists domi_pagos on pagos;
create policy domi_pagos on pagos for select to authenticated
  using (
    mi_rol() = 'domicilio'
    and exists (
      select 1 from pedidos p
       where p.id = pedido_id
         and p.restaurante_id = mi_restaurante()
         and (p.domiciliario_id = auth.uid() or (p.domiciliario_id is null and p.estado = 'en_despacho'))
    )
  );
