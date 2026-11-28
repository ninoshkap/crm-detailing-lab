# The Detailing Lab · CRM

CRM de The Detailing Lab by Flash Carwash. Página estática (index.html) + Supabase (base de datos, inicio de sesión, fotos) desplegada en Vercel.

- `index.html`: la aplicación (mismo diseño y funciones del CRM original).
- `shim.js`: conecta la aplicación con Supabase (datos, usuarios, fotos y descargas).
- `config.js`: dirección y clave pública (anon) de Supabase. La seguridad la dan las reglas RLS.
- `supabase/schema.sql`: tablas, permisos por rol y almacenamiento de fotos (ya aplicado en detailing-lab-prod).
- `vercel.json`: redirige `/_blob/<id>` al almacenamiento de fotos de Supabase.

La primera persona que crea una cuenta en el CRM queda como propietaria (administradora).
