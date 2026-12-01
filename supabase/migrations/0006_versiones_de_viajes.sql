-- Historial de cada viaje compartido: cada vez que se guarda, se apunta esa versión. Sirve para ver qué ha cambiado
-- cada uno y deshacerlo desde la app. Se guardan los últimos 30 días; como la tabla de viajes, no se puede leer
-- directamente, solo con la función de abajo y conociendo el código del viaje.
create table public.viajes_versiones (
  viaje text not null references public.viajes (id) on delete cascade,
  version integer not null,
  datos jsonb not null,
  guardado timestamptz not null default now(),
  primary key (viaje, version)
);
alter table public.viajes_versiones enable row level security;

create function public.apuntar_version()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into viajes_versiones (viaje, version, datos) values (new.id, new.version, new.datos)
  on conflict (viaje, version) do update set datos = excluded.datos, guardado = now();
  -- Lo de hace más de 30 días se borra, pero siempre queda la versión anterior para poder comparar.
  delete from viajes_versiones
   where viaje = new.id and guardado < now() - interval '30 days' and version < new.version - 1;
  return new;
end $$;

create trigger apuntar_version
  after insert or update of datos on public.viajes
  for each row execute function public.apuntar_version();

-- Los viajes que ya existen empiezan su historial con la versión que tienen ahora.
insert into public.viajes_versiones (viaje, version, datos, guardado)
select id, version, datos, actualizado from public.viajes
on conflict do nothing;

-- Las últimas versiones de un viaje, de la más nueva a la más vieja (como mucho 40).
create function public.leer_versiones(p_id text, p_cuantas integer default 26)
returns table (version integer, datos jsonb, guardado timestamptz) language sql security definer set search_path = public as $$
  select version, datos, guardado from viajes_versiones
   where viaje = p_id
   order by version desc
   limit least(greatest(p_cuantas, 2), 40);
$$;

revoke all on function public.leer_versiones(text, integer) from public;
grant execute on function public.leer_versiones(text, integer) to anon, authenticated;
revoke all on function public.apuntar_version() from public, anon, authenticated;
