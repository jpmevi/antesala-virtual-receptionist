# Antesala, una recepcionista virtual

El cliente escribe o habla. La recepcionista responde con la información del negocio, busca un espacio libre y lo reserva. El dueño ve cómo se llena la agenda en la otra mitad de la pantalla y puede intervenir cuando quiera.

**[Pruébala en vivo](https://antesala-desk.vercel.app/es)** · [English version](README.md)

![La conversación a la izquierda y la agenda con la nueva reserva a la derecha](docs/home.webp)

> Proyecto de demostración. La clínica, el salón, el taller, sus personas y sus precios son inventados.

## Qué hace

- **Agenda desde una conversación**, en español o inglés, por texto o por voz. Los horarios propuestos aparecen marcados en la agenda y se pueden elegir con un clic.
- **Nunca reserva dos veces.** PostgreSQL rechaza dos citas para la misma persona a la misma hora, aunque lleguen juntas. La página de inicio te deja comprobarlo.
- **Responde con tu información.** Edita una respuesta, un precio o el horario y la siguiente respuesta ya lo usa.
- **Llama a una persona** cuando alguien lo pide, cuando no sabe la respuesta o cuando un paciente de la clínica describe una emergencia. Guarda silencio hasta que le devuelven la conversación.
- **Una agenda para el dueño.** Se arrastra para mover, y un formulario hace lo mismo desde el teclado o el celular.
- **Recordatorios** desde una función de AWS Lambda, por tu propio proveedor de SMS o chat.
- **Un reporte** que separa las conversaciones que llegaron fuera de horario.
- **Una copia privada por visitante**, que se borra después de 24 horas.

![El lado del dueño: conversaciones, chat y agenda](docs/desk.webp)

## Tecnología

Next.js 16, React 19, NestJS 12, TypeScript, PostgreSQL con Drizzle, AWS Lambda, Vitest y Playwright. Las respuestas vienen de un modelo de lenguaje o de reglas incluidas en el sistema.

## Cómo ejecutarlo

Necesitas Node.js 22 y Docker (o tu propio PostgreSQL).

```bash
docker compose up -d
npm install
cp .env.example .env
# Pon en SESSION_SECRET el resultado de: openssl rand -hex 32
npm run db:migrate
npm run dev            # http://localhost:3000
```

Funciona de inmediato con las reglas incluidas, sin costo. Para usar un modelo de lenguaje, configura `MODEL_BASE_URL`, `MODEL_API_KEY` y `MODEL_NAME` con cualquier servicio de chat que admita llamadas a funciones. Si el modelo falla a media conversación, responden las reglas.

## Publicarlo en Vercel y Neon

Necesita servidor y base de datos, así que un alojamiento estático como GitHub Pages no alcanza.

1. Crea una base de datos PostgreSQL en Neon.
2. Importa este repositorio en Vercel y elige `apps/web` como directorio raíz.
3. Conéctalos con la integración de Neon para Vercel, que pone `DATABASE_URL` (con pool) y `DATABASE_URL_UNPOOLED` (directa, para la actualización en vivo y las migraciones). Las sesiones se firman con una clave derivada de la contraseña de la base de datos, salvo que definas `SESSION_SECRET`.

Las migraciones se ejecutan en cada despliegue. La arquitectura, la seguridad, las pruebas y la función de recordatorios se explican en el [README en inglés](README.md#how-it-is-built).

## Licencia

[MIT](LICENSE), por Juan Pablo Meza.
