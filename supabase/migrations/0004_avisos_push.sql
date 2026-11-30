-- Avisos en el centro de notificaciones (Web Push) cuando otro cambia un viaje compartido.
-- Cada móvil guarda aquí su suscripción, junto a una clave suya que hace falta para cambiarla o quitarla:
-- el código del móvil se ve en la presencia del viaje, así que no basta para tocar su suscripción.
create table public.push_suscripciones (
  dispositivo text primary key,
  clave text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  actualizado timestamptz not null default now()
);
alter table public.push_suscripciones enable row level security;

-- Lo último que se avisó de cada viaje: el siguiente aviso cuenta lo cambiado desde entonces.
create table public.viajes_avisos (
  viaje text primary key references public.viajes (id) on delete cascade,
  datos jsonb not null,
  autor text,
  enviado timestamptz not null default now()
);
alter table public.viajes_avisos enable row level security;

create function public.guardar_suscripcion(p_dispositivo text, p_clave text, p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_dispositivo !~ '^[0-9a-f-]{36}$' or length(p_clave) < 32 or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Suscripción no válida';
  end if;
  insert into push_suscripciones (dispositivo, clave, endpoint, p256dh, auth)
  values (p_dispositivo, p_clave, p_endpoint, p_p256dh, p_auth)
  on conflict (dispositivo) do update
    set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, actualizado = now()
    where push_suscripciones.clave = excluded.clave;
  return found;
end $$;

create function public.borrar_suscripcion(p_dispositivo text, p_clave text)
returns void language sql security definer set search_path = public as $$
  delete from push_suscripciones where dispositivo = p_dispositivo and clave = p_clave;
$$;

revoke all on function public.guardar_suscripcion(text, text, text, text, text), public.borrar_suscripcion(text, text) from public;
grant execute on function public.guardar_suscripcion(text, text, text, text, text), public.borrar_suscripcion(text, text) to anon, authenticated;

-- Solo para la función rumbo-avisos. Si `p_autor` no tiene el viaje no avisa (null); si ya se avisó de un cambio
-- suyo hace menos de 30 segundos, tampoco (la app ya junta cada tanda de cambios en un aviso; esto es por si acaso).
-- Lo que no se avisó entra en el siguiente aviso. Devuelve lo que había en el último aviso,
-- lo que hay ahora y a qué móviles avisar (los que tienen el viaje, menos quien lo cambió).
create function public.preparar_aviso(p_viaje text, p_autor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ahora jsonb;
  antes jsonb;
  ultimo timestamptz;
  ultimo_autor text;
begin
  if p_autor is not null and not exists (select 1 from viajes_miembros where viaje = p_viaje and dispositivo = p_autor) then
    return null;
  end if;
  select datos into ahora from viajes where id = p_viaje;
  if ahora is null then return null; end if;
  select datos, enviado, autor into antes, ultimo, ultimo_autor from viajes_avisos where viaje = p_viaje for update;
  if ultimo > now() - interval '30 seconds' and ultimo_autor is not distinct from p_autor then return null; end if;
  insert into viajes_avisos (viaje, datos, autor) values (p_viaje, ahora, p_autor)
  on conflict (viaje) do update set datos = excluded.datos, autor = excluded.autor, enviado = now();
  return jsonb_build_object(
    'antes', antes,
    'ahora', ahora,
    'destinos', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
        from viajes_miembros m join push_suscripciones s using (dispositivo)
       where m.viaje = p_viaje and m.dispositivo is distinct from p_autor
    ), '[]'::jsonb)
  );
end $$;

-- Las suscripciones que el servicio de avisos ya no acepta (la app se desinstaló o se quitó el permiso).
create function public.borrar_suscripciones_caducadas(p_endpoints text[])
returns void language sql security definer set search_path = public as $$
  delete from push_suscripciones where endpoint = any (p_endpoints);
$$;

revoke all on function public.preparar_aviso(text, text), public.borrar_suscripciones_caducadas(text[]) from public, anon, authenticated;
grant execute on function public.preparar_aviso(text, text), public.borrar_suscripciones_caducadas(text[]) to service_role;
