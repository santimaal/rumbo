-- Claves del servidor que no salen de él, como las de Web Push (las crea la función rumbo-avisos la primera vez).
-- Sin políticas: desde la app no se pueden leer ni cambiar.
create table public.ajustes_privados (clave text primary key, valor text not null);
alter table public.ajustes_privados enable row level security;
