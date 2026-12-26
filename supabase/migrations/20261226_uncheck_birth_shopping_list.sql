-- The birth packing list should start with nothing ticked.
update public.shopping_items i
set checked = false
from public.shopping_lists l
where l.id = i.list_id
  and l.family_id is not null
  and l.name = 'הכנות ללידה'
  and i.checked;
