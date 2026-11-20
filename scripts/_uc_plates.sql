select upper(regexp_replace(coalesce(plate,''), '[^A-Za-z0-9]', '', 'g')) as plate_norm,
  left(coalesce(image,''), 40) as image_prefix,
  jsonb_array_length(coalesce(gallery, '[]'::jsonb)) as gallery_n,
  status
from catalog_vehicles
where tenant_id = '68511b95-6a9e-4f18-a5b7-11a0a1d9a6c1'
order by 1;
