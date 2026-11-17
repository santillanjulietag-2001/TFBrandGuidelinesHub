# Estado del proyecto

Última actualización: 14 de noviembre de 2026.

## Fases

| Fase | Estado |
|---|---|
| 1. Arquitectura | Aprobada |
| 2. Puesta en marcha local | Comprobada en local y publicada en un repositorio privado |
| 3. Admin base | Comprobada en local, con subida de un archivo por ficha |
| 4. Archivos, variantes, colores y tipografías | No empezada |

## Decisiones técnicas

- Prototipo personal. La marca visible es TheFork.
- Interfaz en inglés. El contenido podrá estar en varios idiomas más adelante.
- Vue 3, TypeScript, Vite, Vue Router, Pinia y Tailwind CSS.
- Node.js 22.18, Fastify y una API REST.
- SQLite, incluido en Node, a través de Drizzle. No hay Docker ni PostgreSQL en esta fase.
- Las consultas de Drizzle pasan por un adaptador propio. Cambiar a PostgreSQL más adelante no exige rehacer las pantallas.
- Archivos originales en `data/storage/`, fuera de la web pública. La base está en `data/hub.sqlite`.
- Ningún archivo subido se modifica. Una clave no se puede sobrescribir.
- La descarga futura saldrá por la API, después de comprobar el permiso.
- La contraseña del administrador se guarda solo como hash Argon2id. La contraseña en claro vive en `.env`, fuera de Git.
- La cookie de sesión se llama `tfhub_admin`. En local va sin `Secure`. Con `COOKIE_SECURE=true` lleva `Secure`.
- Un administrador al principio. La tabla de usuarios podrá admitir más.
- La descarga de tipografías nacerá desactivada. CMYK y Pantone serán manuales.
- El asistente de IA y `pgvector` quedan fuera de esta fase.

## Funcionalidad implementada

- Monorepo con `apps/web`, `apps/api`, `packages/db` y `packages/shared`.
- Pantalla local que comprueba la API y enlaza al panel de administración.
- Acceso de administrador con sesión de 7 días.
- Panel con cifras reales: fichas, publicadas, archivadas, pendientes de categoría, categorías, submarcas y versión simplificada.
- Árbol de categorías de TheFork: crear, reordenar, ocultar y borrar si no tiene hijos ni fichas.
- Fichas con nombre, descripción, uso, categoría, estado, etiquetas y un archivo adjunto.
- La primera pantalla del admin muestra las fichas y el botón para añadir una.
- API `GET /api/health` y rutas `/api/admin`.

## Comprobaciones

- Tests: 10 pruebas, todas correctas.
- TypeScript: correcto.
- ESLint: correcto.
- Build de la web y de la API: correcto.
- Navegador: inicio de sesión, reordenación de categorías y creación de una ficha de ejemplo.

## Repositorio

Privado, en la cuenta personal: https://github.com/santillanjulietag-2001/TFBrandGuidelinesHub

La base de datos, la carpeta `data/`, los archivos subidos y `.env` no forman parte del repositorio. Esta fase todavía no está subida.

## Errores conocidos

- Node avisa de que su SQLite integrado sigue marcado como experimental. Las pruebas funcionan con ese aviso. No cambia el archivo de la base.

## Próximos pasos

1. Esperar la aprobación de la fase 3 antes de subir archivos, variantes, colores y tipografías.
