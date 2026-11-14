# Estado del proyecto

Última actualización: 14 de noviembre de 2026.

## Fases

| Fase | Estado |
|---|---|
| 1. Arquitectura | Aprobada |
| 2. Puesta en marcha local | Comprobada en local y publicada en un repositorio privado |
| 3. Admin base | No empezada. Espera la aprobación explícita de la fase 2 |

## Decisiones técnicas

- Prototipo personal, solo con datos de ejemplo. Todavía no hay marca de ejemplo cargada.
- Interfaz en inglés. El contenido podrá estar en varios idiomas más adelante.
- Vue 3, TypeScript, Vite, Vue Router, Pinia y Tailwind CSS.
- Node.js 22.18, Fastify y una API REST.
- SQLite, incluido en Node, a través de Drizzle. No hay Docker ni PostgreSQL en esta fase.
- Las consultas de Drizzle pasan por un adaptador propio. Cambiar a PostgreSQL más adelante no exige rehacer las pantallas.
- Archivos originales en `data/storage/`, fuera de la web pública. La base está en `data/hub.sqlite`.
- Ningún archivo subido se modifica. Una clave no se puede sobrescribir.
- La descarga futura saldrá por la API, después de comprobar el permiso.
- Las contraseñas, cuando existan, se guardarán con hash Argon2id.
- Las cookies de sesión irán sin `Secure` en `http://localhost` y con `Secure` bajo HTTPS.
- Un administrador al principio. La tabla de usuarios podrá admitir más.
- La descarga de tipografías nacerá desactivada. CMYK y Pantone serán manuales.
- El asistente de IA y `pgvector` quedan fuera de esta fase.

## Funcionalidad implementada

- Monorepo con `apps/web`, `apps/api`, `packages/db` y `packages/shared`.
- Pantalla local que comprueba la API.
- API `GET /api/health`.
- Migración inicial y claves foráneas activas.
- Almacén local con prueba de que los bytes se leen igual que se escribieron.
- El servidor de desarrollo no entrega la carpeta `data/` aunque se conozca la ruta del disco.

## Comprobaciones

- Tests: 7 pruebas, todas correctas.
- TypeScript: correcto.
- ESLint: correcto.
- Build de la web y de la API: correcto.
- Navegador en `http://127.0.0.1:5173/`: la pantalla muestra que SQLite y el almacén local están listos.

## Repositorio

Privado, en la cuenta personal: https://github.com/santillanjulietag-2001/TFBrandGuidelinesHub

La base de datos, la carpeta `data/`, los archivos subidos y `.env` no forman parte del repositorio.

## Errores conocidos

- Node avisa de que su SQLite integrado sigue marcado como experimental. Las pruebas funcionan con ese aviso. No cambia el archivo de la base.

## Próximos pasos

1. Esperar la aprobación de la fase 2 antes de construir el panel de administración.
