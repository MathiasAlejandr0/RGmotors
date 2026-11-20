select status, count(*)::int n
from catalog_vehicles
where tenant_id = '68511b95-6a9e-4f18-a5b7-11a0a1d9a6c1'
group by 1 order by 2 desc;
